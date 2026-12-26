// How `poplin doctor --repair` words what it found and did: the install it found, its last lines, and one JSON value for a program.
// Each object's own line is the one `poplin install` prints for it.

import type { Found, Repaired, Run, Way, Whole } from "../../../../core/src/install/installer";
import type { Line as Shown } from "../../local/screen";
import { commandWords, render, STEP } from "../line/command";
import type { Line, Next, Stop } from "../records";
import { changesIn, dryRunLines, followed, type FollowUp, heldStop, optionalLines, REFUSED_AS, refusedWords, repairAfter, rowValues, runLines, runningWords, UNCHANGED } from "../report";

/** How far a line of a list stands in. */
const INDENT = "  ";

/** What each end of a repair that left nothing undone is called. */
const DONE = { same: "The install needs no repair", mended: "The repair is complete" } as const;

/** A repair that worked through its rows. */
type Mended = Extract<Repaired<unknown>, { readonly ok: true }>;

/** What a look found that a repair does not go on from, but the choice between places. */
type NotWhole = Exclude<Found<unknown, unknown>, { readonly state: "whole" | "choice" }>;

/**
 * What to run after a repair that worked through its rows: the login where the install is as it should be now; else the repair again, as the line has it, where a run has something to mend yet.
 * A row that says only the newest poplin's repair goes on (`after`) makes that the step, with the update it names: this poplin's repair would stop at the same row again. A dry run that is ready names the run.
 */
function nextOf(repaired: Mended, run: Run, line: Line): Next {
  const mended = repaired.ready && (run === "apply" || changesIn(repaired.rows) === 0);
  if (mended) return render({ kind: "login", address: repaired.address }, line);

  const newest = repaired.rows.map((row) => row.after).find((after) => after?.poplin === "newest");
  const again = { ...line, dryRun: line.dryRun && !repaired.ready };

  return newest === undefined ? render(STEP.repair, again) : render({ kind: "repair", poplin: "newest" }, { ...again, update: line.update || newest.update });
}

/** Say which install a look found: its version where it could be read, and where its dashboard is. */
export function foundWords(found: Whole<unknown>): string {
  return `${runningWords(found.version)} is installed at ${found.address}`;
}

/**
 * The stop of a look that found no whole install.
 * @param line - the repair's line, at the place the look settled on: the install named for an account with nothing, and the one that reuses data left behind, carry it in a repair's words, which name no
 *   storage and no database, since a repair reads neither and the person's environment holds its own
 * @returns why nothing is repaired: an account with no install or an unfinished one is sent to `poplin install`, which makes one and goes on with one, at the place the provider found.
 *   Where the install was started for another place, the sentence and the next step name one line: the install at that place.
 *   Where data was left behind, the sentence names `--adopt` and the storage and database options to pass, and the next step is the install without them: the consent is a person's to add, and the
 *   storage and the database theirs to know, with no stray variable of either left in the environment.
 *   Every install named keeps the dry run of the repair's line: a dry run names no live command
 */
export function stopOf(found: NotWhole, line: Line): Stop {
  const next = render({ kind: "install", wording: "repair" }, line);

  if (found.state === "none") return { problem: "no_install", exit: 1, words: `This account has no install. ${UNCHANGED}. Fix: ${commandWords(next)}`, next };

  if (found.state === "leftover") {
    const reuse = render({ kind: "install", adopt: true, wording: "repair" }, line);

    return {
      problem: "no_install",
      exit: 1,
      words: followed(found.words, `To reuse them: ${commandWords(reuse)}, with the storage and database options the install had (none for the provider's own storage and database: clear any such variable left in the environment)`),
      next,
    };
  }

  // The install goes on at the place the started Worker says, which is where its files go too, and which a repair's own line does not name.
  if (found.state === "started") {
    const finish = render(STEP.install, { ...line, at: found.where });

    return { problem: "unfinished", exit: 1, words: `This account has an incomplete install. ${UNCHANGED}. Fix: ${commandWords(finish)}`, next: finish };
  }

  if (found.state === "held") return heldStop(found, line, STEP.repair);

  if (found.state === "blocked") return { problem: "blocked", exit: 1, blocked: found.blocked };

  if (found.why === "unreachable") return { problem: "unreachable", exit: 5, words: followed(found.words, `${UNCHANGED}.`) };

  if (found.why === "other_place") {
    // A repair at the place it was started for would stop again: the install is not set, so the install goes on with it there.
    const finish = render(STEP.install, { ...line, at: found.where });

    return { problem: "unfinished", exit: 1, words: followed(found.words, `Fix: ${commandWords(finish)}`), next: finish };
  }

  return { problem: REFUSED_AS[found.why], exit: 1, words: followed(found.words, `${UNCHANGED}.`) };
}

/**
 * The stop of a repair that changed nothing, in the provider's own words. The repair that goes on from records of another version keeps the line's choices and its place;
 * the one that goes on at an install that answers elsewhere keeps the choices, at the place the provider gives.
 */
export function unmended(repaired: Extract<Repaired<unknown>, { readonly ok: false }>, line: Line): Stop {
  // Every command the stop names is this line's, with its choices and its user: the ways on from an install that is behind, and the step after records of another version.
  const wayOf = (way: Way) => render({ kind: "repair", poplin: way.poplin }, { ...line, update: way.update });
  const words = followed(refusedWords(repaired, wayOf), `${UNCHANGED}.`);
  if (repaired.why === "unreachable") return { problem: "unreachable", exit: 5, words };

  if (repaired.why === "token") return { problem: "token_refused", exit: 1, words };

  if (repaired.why === "another" || repaired.why === "behind") {
    const next = repairAfter(repaired, line);

    return { problem: "another_version", exit: 1, words: repaired.why === "another" ? `${words} Fix: ${commandWords(next)}` : words, next };
  }

  // The install that answers elsewhere is repaired there: the words name the step for a person as the value names it for a program.
  if (repaired.why === "elsewhere") {
    const next = repairAfter(repaired, line);

    return { problem: "other_place", exit: 1, words: `${words} Fix: ${commandWords(next)}`, next };
  }

  return { problem: "changed", exit: 1, words };
}

/** What follows once the token has the optional permissions the rows of a repair need: the run after a dry run, the repair its later lines name where it left something undone, and else this command run again. */
function followUpOf(repaired: Mended, run: Run): FollowUp {
  if (run === "dry-run") return "run";

  return repaired.ready ? "again" : "next";
}

/**
 * Word what a repair came to.
 *
 * @param line - the repair's line at the place the look settled on, which every step named keeps: its update, its user, its dry run
 * @returns the last lines: what the rows left out for an optional permission are, then of a dry run whether a run would go through and what it would do, and of a run what only a person can do and whether anything is left undone
 */
export function repairedLines(repaired: Mended, run: Run, line: Line): Shown[] {
  const optional = optionalLines(repaired.rows, followUpOf(repaired, run));
  const same = changesIn(repaired.rows) === 0;
  if (run === "dry-run" && repaired.ready && same) return [...optional, { tone: "done", text: DONE.same }];

  // The step named next is the line's own repair, or the newest poplin's where a row says only that goes on; what runs this line again is this line.
  const ending = { next: nextOf(repaired, run, line), again: render(STEP.repair, line) };
  if (run === "dry-run") return [...optional, ...dryRunLines(repaired, ending)];

  // What a person is told to do after a run that mended everything stands before its last lines. A step at the dashboard's own address is left to the line that names the dashboard; the JSON value keeps it.
  const told = repaired.ready ? repaired.steps.filter((step) => step.address !== repaired.address).flatMap((step): Shown[] => [step.text, `${INDENT}${step.address}`].map((text) => ({ tone: "plain", text }))) : [];

  return [...optional, ...told, ...runLines(repaired, null, { done: same ? DONE.same : DONE.mended, ...ending, repair: ending.again })];
}

/**
 * The JSON value of a repair that worked through its rows.
 *
 * @param found - the install the repair went on from
 * @param line - the repair's line at the place of the install, whose update and user the step named next keeps: without them, the run after a dry run would take no release and add nobody.
 *   A user whose email this machine's shell cannot be given safely is left out of the words, and named as what to add
 * @returns `ok` and `ready` are whether the command exits with 0: nothing is left undone, or a run would leave nothing. `changes` is how many objects were changed or would be.
 *   Each row's state is under `will` in a dry run and under `did` in a run
 */
export function repairedValue(repaired: Mended, run: Run, found: Whole<unknown>, line: Line): Readonly<Record<string, unknown>> {
  return {
    ok: repaired.ready,
    run,
    ready: repaired.ready,
    changes: changesIn(repaired.rows),
    found: { state: found.state, version: found.version ?? null, address: found.address, newest: found.newest ?? null },
    rows: rowValues(repaired.rows, run),
    blocked: repaired.blocked,
    steps: repaired.steps,
    next: nextOf(repaired, run, line),
  };
}
