// Fails a run when the Workers runtime logs an exception nothing caught or a warning of its own: Vitest sees what a test throws, and never what the runtime prints.

import type { Reporter, Vitest } from "vitest/node";

/** How the runtime begins a line about an exception no code caught, and one about a warning of its own. */
const FAULT = /^(?:uncaught exception|console warning);/;

/** The digits of a form boundary, which differ from one form to the next. */
const BOUNDARY = /(?<=boundary=)[0-9a-f]+/;

/** The lines that are no fault of the install or of a test, a boundary's digits left out. One is dropped from the log until a run has printed it `most` times. */
const KNOWN: readonly Known[] = [
  // The bucket's local simulation leaves a promise of its own unhandled when an upload is cut: twice for each of the three tests of tests/shared/storage/r2.test.ts that cut one.
  { line: "uncaught exception; source = Uncaught (in promise); stack = Error: Network connection lost.", most: 6 },

  // Cloudflare's SDK reads an empty form as text before a client's first form request: 32 times in a run of every test, measured with the files run one at a time.
  // hosts.test.ts, 3: the test that repairs from the Domain screen, and each of its two that repair where Cloudflare refuses.
  // request-budget.test.ts, 12: on each of its two placements, the day's first scheduled run, which uploads a release and repairs the login (2), the run after, which repairs it (1), the two starts of an update (2), and the Domain screen's repair (1).
  // sweep.test.ts, 15: the eight tests that put the login back, the three that upload a release (two over a binding, and the day's first run on a database reached by fetch),
  // the two cases of the test that writes the guard rules anew after an update, where the run's carry makes the API rule, the test whose repair Cloudflare does not answer at first, whose next run repairs,
  // and the test whose keeping of the alerts stops at its count, whose repair before it writes the login.
  // start.test.ts, 1: the test that writes the key there. worker.test.ts, 1: the test that uploads a release.
  {
    line:
      'console warning; message = Called .text() on an HTTP body which does not appear to be text. The body\'s Content-Type is "multipart/form-data; boundary=". ' +
      "The result will probably be corrupted. Consider checking the Content-Type header before interpreting entities as text.",
    most: 32,
  },

  // A job that is stopped is terminated in the middle of a step, which the Workflow's local simulation logs as its engine aborting: up to twice for each of the two instances the one test of tests/shared/jobs/workflow.test.ts that cancels a copy ends,
  // and once more for each, since the test's handle on an instance holds a call open inside its engine, which the abort breaks too.
  { line: /^uncaught exception; exception = workerd\/api\/actor-state\.c\+\+:\d+: failed: broken\.outputGateBroken; jsg\.Error: Aborting engine: User called terminate/, most: 6 },

  // A stop finds the chain's end by reading one id past it, which the simulation logs as an engine never started, twice, and as not found, once: in that same test.
  { line: /^uncaught exception; source = Uncaught \(in promise\); stack = Error: Engine was never started\n/, most: 2 },
  { line: /^uncaught exception; source = Uncaught \(in promise\); stack = Error: instance\.not_found\n/, most: 1 },

  // A job whose round fails for good ends by throwing, so Cloudflare shows the instance as errored: once from the simulation's stand-in for the step, once from the job's own `run`, in the one test of tests/shared/jobs/workflow.test.ts that fails a round.
  { line: /^uncaught exception; source = Uncaught \(in promise\); stack = Error: the bucket is away\n/, most: 2 },

  // A job at its last round that still has more to do ends by throwing a NonRetryableError, logged as the throw itself once, and as the engine aborting twice: the abort breaks the call the test holds open to wait for the instance's end.
  // Both in the one test of tests/shared/jobs/workflow-rounds.test.ts, which runs a job's last round.
  { line: /^uncaught exception; exception = workerd\/api\/actor-state\.c\+\+:\d+: failed: broken\.outputGateBroken; jsg\.Error: Aborting engine: A step threw a NonRetryableError/, most: 2 },
  { line: /^uncaught exception; source = Uncaught \(in promise\); stack = NonRetryableError: poplin: the job did not end in its rounds\n/, most: 1 },
];

/** A line the runtime may print, whole or by how it begins where the rest names a place in the runtime, and the most times one run may print it. */
interface Known {
  readonly line: string | RegExp;
  readonly most: number;
}

/** A Vitest reporter that turns a line of the runtime's log into an error of the run, as Vitest does with an error no test caught. */
export class RuntimeLog implements Reporter {
  /** How often this run has printed each known line. */
  readonly #seen = new Map<Known, number>();

  /** Whether Vitest has counted the run's errors, after which it reads no more of them. */
  #counted = false;

  /** Decide what becomes of one message written to the terminal: `true` when it is printed as it came. */
  #passes(vitest: Vitest, message: string): boolean {
    if (!FAULT.test(message)) return true;

    const printed = message.replace(BOUNDARY, "");
    const known = KNOWN.find((entry) => (typeof entry.line === "string" ? entry.line === printed : entry.line.test(printed)));
    const count = known === undefined ? 0 : (this.#seen.get(known) ?? 0) + 1;
    if (known !== undefined) this.#seen.set(known, count);
    if (known !== undefined && count <= known.most) return false;

    // Vitest reads its errors once, as the tests end, and the runtime may still be writing while it is stopped.
    process.exitCode = 1;
    if (this.#counted) return true;

    const why = known === undefined ? "the Workers runtime logged" : `the Workers runtime logged, more often than the ${known.most} times the tests account for,`;
    vitest.state.catchError(new Error(`${why} ${message}`), "Runtime Error");

    return false;
  }

  onInit(vitest: Vitest): void {
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);

      stream.write = ((...written: Parameters<typeof write>): boolean => {
        const [chunk] = written;
        if (typeof chunk === "string" && !this.#passes(vitest, chunk.trimEnd())) return true;

        return write(...written);
      }) as typeof stream.write;
    }
  }

  onTestRunStart(): void {
    this.#seen.clear();
    this.#counted = false;
  }

  onTestRunEnd(): void {
    this.#counted = true;
  }
}
