// The one place the fuzz targets take their budget, their seed, and their failure reports from.
//
//   FUZZ_RUNS     runs of each property; 5000 by default, unlimited once FUZZ_SECONDS or FUZZ_TARGET_SECONDS is set
//   FUZZ_SECONDS  wall-clock budget of the whole directory, shared equally by its files and then by a file's properties; 15 by default
//                 a property goes past its share until ten of its runs have held, so a slow machine still checks it
//   FUZZ_TARGET_SECONDS  wall-clock budget of each file, in place of its share of FUZZ_SECONDS: for a run that gives every file a process of its own
//   FUZZ_SEED     replays the seed a failure printed
//   FUZZ_PATH     with FUZZ_SEED, jumps straight to the counterexample path a failure printed
//   FUZZ_REPORTS  a directory that receives one `<target>-<n>/report.md` per failing property
//
// A run that has not settled after five seconds is run once more, and fails its property when it is late again: an input that is slow fails, a moment the machine stood still does not.
// A budget ends between two runs: a run that began goes to its end, so nothing of it lands in the test after it.

import { test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as fc from "fast-check";

import { fuzzTargets, TARGET_SUFFIX } from "./plan";

const TARGET_COUNT = fuzzTargets(import.meta.dir).length;
const DEFAULT_RUNS = 5000;
const DEFAULT_SECONDS = 15;
const SECONDS = numberSetting("FUZZ_SECONDS", (seconds) => Number.isFinite(seconds) && seconds > 0, "a positive number");
const TARGET_SECONDS = numberSetting("FUZZ_TARGET_SECONDS", (seconds) => Number.isFinite(seconds) && seconds > 0, "a positive number");
const TIMED = SECONDS !== undefined || TARGET_SECONDS !== undefined;
const RUNS = numberSetting("FUZZ_RUNS", (runs) => Number.isSafeInteger(runs) && runs > 0, "a positive whole number") ?? (TIMED ? Number.MAX_SAFE_INTEGER : DEFAULT_RUNS);
const SEED = numberSetting("FUZZ_SEED", Number.isInteger, "a whole number");
const REPLAY_PATH = setting("FUZZ_PATH");
const REPORTS = setting("FUZZ_REPORTS");
const TARGET_BUDGET_MS = (TARGET_SECONDS ?? (SECONDS ?? DEFAULT_SECONDS) / TARGET_COUNT) * 1000;
const REPLAYABLE_NAME = /^[\w ,.-]+$/;
const HUNG_RUN_MS = 5000;
const FLOOR_RUNS = 10;
const TEST_TIMEOUT_SLACK_MS = 30_000;

/** Registers one property of a target as a test. The name goes into a shell replay command, so it holds only letters, digits, spaces, and `_ , . -`. */
type RegisterProperty = <Ts>(name: string, property: fc.Property<Ts>) => void;

/** What one run of a property answers once settled: held (`null`), skipped, or failed. */
type Outcome<Ts> = Awaited<ReturnType<fc.Property<Ts>["run"]>>;

function setting(variable: string): string | undefined {
  const value = process.env[variable];
  if (value === undefined || value === "") return undefined;

  return value;
}

function numberSetting(variable: string, accepts: (value: number) => boolean, wanted: string): number | undefined {
  const value = setting(variable);
  if (value === undefined) return undefined;

  const parsed = Number(value);
  if (!accepts(parsed)) throw new Error(`${variable} must be ${wanted}, got ${JSON.stringify(value)}`);

  return parsed;
}

function replay(): { seed?: number; path?: string } {
  if (SEED === undefined) return {};

  if (REPLAY_PATH === undefined) return { seed: SEED };

  return { seed: SEED, path: REPLAY_PATH };
}

/** Ends a check between two runs: a run asked for after the budget, once `FLOOR_RUNS` runs have held, is answered as an interrupt and never begun. */
function endsAfter<Ts>(budgetMs: number): fc.Plugin<Ts> {
  return () => {
    const end = Date.now() + budgetMs;
    let held = 0;
    const count = (outcome: Outcome<Ts>): Outcome<Ts> => {
      if (outcome === null) held += 1;

      return outcome;
    };

    return {
      decorateRun: (run) => (value, context) => {
        if (held >= FLOOR_RUNS && Date.now() >= end) return new fc.PreconditionFailure(true);

        const outcome = run(value, context);

        return outcome instanceof Promise ? outcome.then(count) : count(outcome);
      },
    };
  };
}

/** Gives a run that failed at or past `limitMs` one more run, whose answer stands. `began` is read before the limit's timer starts, so a run the limit ended is never read as early. */
function againWhenLate<Ts>(limitMs: number): fc.Plugin<Ts> {
  return () => ({
    decorateRun: (run) => (value, context) => {
      const began = performance.now();
      const outcome = run(value, context);
      const settled = (first: Outcome<Ts>): ReturnType<typeof run> => (first !== null && "error" in first && performance.now() - began >= limitMs ? run(value, context) : first);

      return outcome instanceof Promise ? outcome.then(settled) : settled(outcome);
    },
  });
}

/** Writes a failing property's report under `FUZZ_REPORTS`, where one is asked for; a report that cannot be written is said, and never hides the failure. */
function writeReport(folder: string, title: string, command: string, failure: string): void {
  if (REPORTS === undefined) return;

  const directory = join(REPORTS, folder);
  const report = [`# ${title}`, "", "```sh", command, "```", "", "```text", failure, "```", "", "Pin the counterexample as a case in the unit tests of the code that gets fixed.", ""];

  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "report.md"), report.join("\n"));
  } catch (cause) {
    console.error(`${title}: the report was not written: ${cause}`);
  }
}

/**
 * Open a fuzz target: the properties of one test file, run under that file's share of the budget.
 *
 * @param file - the target's file name, `import.meta.file` of a `*.fuzz.test.ts`
 * @returns the function that registers one property; a failure throws fast-check's report, which carries the seed, the path, and the shrunk counterexample
 */
export function fuzzTarget(file: string): RegisterProperty {
  const target = basename(file, TARGET_SUFFIX);
  let registered = 0;

  return <Ts>(name: string, property: fc.Property<Ts>): void => {
    if (!REPLAYABLE_NAME.test(name)) throw new Error(`the property name cannot go into a replay command: ${name}`);

    registered += 1;
    const folder = `${target}-${registered}`;

    const check = async (): Promise<void> => {
      const share = TARGET_BUDGET_MS / registered;
      let details: fc.RunDetails<Ts> | undefined;
      const noted: fc.Plugin<Ts> = () => ({
        onAllRunsComplete: (read) => {
          details = read;
          if (read.interrupted) console.log(`${target}: ${name}: ${read.numRuns} runs in the time budget`);
        },
      });

      try {
        // `noted` keeps what the replay command needs, and the default reporter after it throws fast-check's report: the seed, the path, and the shrunk counterexample.
        await fc.assert<Ts>(property, { numRuns: RUNS, noDefaultPlugins: true, plugins: [endsAfter(share), againWhenLate(HUNG_RUN_MS), fc.timeout(HUNG_RUN_MS), noted, fc.defaultReporter({ includeErrorInReport: true })], ...replay() });
      } catch (thrown) {
        if (details === undefined) throw thrown;

        const failure = thrown instanceof Error ? thrown.message : String(thrown);
        const command = `FUZZ_SEED=${details.seed} FUZZ_PATH=${details.counterexamplePath ?? ""} bun test tests/fuzz/${target}${TARGET_SUFFIX} -t '${name}'`;
        writeReport(folder, `${target}: ${name}`, command, failure);

        throw new Error(`${failure}\n\nReplay: ${command}`);
      }
    };

    test(name, check, TARGET_BUDGET_MS + TEST_TIMEOUT_SLACK_MS);
  };
}
