// `poplin uninstall <provider>`: remove an install from a provider, through the one interface a provider gives.
//
//   words -> a plan -> the answers still open -> look for an install -> the list of what would go -> the install's address, typed -> every row as the provider removes it
//
// A dry run ends at the list, and a run given its proof with `--confirm` skips it. The list is of a run with the same answers: data that a run keeps is listed as kept.
// The provider compares the proof before it removes anything.

import type { Found, Removable, Removal, RemovalRow, Removed, Run } from "../../../../core/src/install/installer";
import { afterProgram } from "../../commands/command-table";
import { exitCode } from "../../commands/exit-codes";
import type { Io } from "../../commands/records";
import { askToken, askWhere, type Browser, givenToken, lookFor } from "../ask";
import { type Retry, runCommand, type Show, stopped } from "../ends";
import { commandWords, render, STEP } from "../line/command";
import type { InstallEnds, Line, Stop } from "../records";
import { followed, heldStop, REFUSED_AS, runningWords, type Unsettled } from "../report";
import { uninstallHelp } from "./help";
import { parseUninstall } from "./parse";
import type { UninstallPlan, UninstallRequest } from "./records";
import { afterRemoval, listedLines, removalLine, removalRowValue, removalValue, removedLines, unlookedFix, unlookedWords, warningLines } from "./report";

/** The command as it is typed after `poplin`, and what runs it again: this line. */
const COMMAND = { name: afterProgram("uninstall"), again: (line: Line) => render(STEP.uninstall, line) } as const;

/** What the look for an install is called while it runs. */
const LOOKING = "Checking the account for an install";

/** What ends the line of every stop here. */
const UNTOUCHED = "Nothing changed.";

/** What a run that met nothing to remove says is there: nothing of an install, or with a run told to keep the data, the data alone. */
const NOTHING = { none: "This account has no install.", data: "Only the data remains, and --keep-data keeps it." } as const;

/** The states of a row that is nothing a removal does or was to do: it stays, is kept, or is not this install's. */
const UNTOUCHED_STATES: readonly RemovalRow["state"][] = ["stay", "keep", "skip"];

/** The stop of a run whose person ended a question, which is before any removal. */
const ENDED: Stop = { problem: "stopped", exit: 1, words: `Cancelled. ${UNTOUCHED}` };

/** What a removal starts from, with the place the provider was last asked about, and the line at it. */
interface Ground {
  readonly found: Removable<unknown>;
  readonly where: unknown;
  readonly line: Line;
}

/** The stop of a removal the provider refused: an install of another place is removed there, so that stop names this command at the place the provider gives, with the line's own choices. */
function refusedStop(removed: Extract<Removed<unknown>, { readonly ok: false }>, line: Line): Stop {
  if (removed.why === "unreachable") return { problem: "unreachable", exit: 5, words: removed.words };

  if (removed.why === "other_place") {
    const next = render(STEP.uninstall, { ...line, at: removed.where });

    return { problem: "other_place", exit: 1, words: followed(removed.words, `Fix: ${commandWords(next)}`), next };
  }

  return { problem: removed.why, exit: 1, words: removed.words };
}

/** A removal that worked through its rows. */
type Listed = Extract<Removed<unknown>, { readonly ok: true }>;

/**
 * Bring a plan to a request: read the token that is piped, or ask for each answer the plan lacks. The proof is asked for later, once the list was shown.
 * A stop holds the line at the place the run knew by then. `secrets` takes a secret reply, so no later line shows it.
 */
async function settled(plan: UninstallPlan, line: Line, ends: InstallEnds, browser: Browser, secrets: Set<string>): Promise<UninstallRequest | Unsettled> {
  const { provider, json } = plan;

  if (plan.asking === "never") {
    const token = await givenToken(plan.token, provider, ends.input);

    return typeof token === "object" ? { stop: token, line } : { provider, json, asking: "never", mode: plan.mode, where: plan.where, token, line };
  }

  const where = plan.where.known ? plan.where : await askWhere(plan.where.open, ends.screen, secrets, plan.where.at);
  if ("ended" in where) return { stop: ENDED, line: { ...line, at: where.at } };

  const at = { ...line, at: where.where };
  const token = plan.token ?? (await askToken({ provider, where: where.where, work: "remove", rights: plan.rights }, ends.screen, browser));

  return token === undefined ? { stop: ENDED, line: at } : { provider, json, asking: "terminal", mode: plan.mode, where: where.where, token, line: at };
}

/** What a look found that a removal goes on from, in the line that says so; `undefined` for a state the stop or the question that follows says. */
function foundWords(found: Found<unknown, unknown>): string | undefined {
  if (found.state === "whole") return `${runningWords(found.version)} is installed at ${found.address}`;

  if (found.state === "started") return "This account has an incomplete install";

  return found.state === "leftover" ? "This account has no install, only resources with poplin's names" : undefined;
}

/** The stop a look that found nothing a removal can start from is. */
export function stopOf(found: Extract<Found<unknown, unknown>, { readonly state: "held" | "blocked" | "refused" }>, line: Line): Stop {
  if (found.state === "held") return heldStop(found, line, STEP.uninstall);

  if (found.state === "blocked") return { problem: "blocked", exit: 1, blocked: found.blocked };

  if (found.why === "unreachable") return { problem: "unreachable", exit: 5, words: followed(found.words, UNTOUCHED) };

  // An install started for another place is removed there: the next step is this command at that place, which the words name for a person as the value names it for a program.
  if (found.why === "other_place") {
    const next = render(STEP.uninstall, { ...line, at: found.where });

    return { problem: REFUSED_AS[found.why], exit: 1, words: followed(found.words, `${UNTOUCHED} Fix: ${commandWords(next)}`), next };
  }

  return { problem: REFUSED_AS[found.why], exit: 1, words: followed(found.words, UNTOUCHED) };
}

/**
 * Look for an install with the token, and take what a removal can start from.
 *
 * @param placed - takes the place a person's answer chose, before the look at it
 */
async function look(request: UninstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>, placed: (where: unknown) => void): Promise<Ground | Unsettled> {
  const looked = await lookFor(
    { ...request, work: "remove" },
    ends,
    {
      looking: () => show.working(LOOKING),
      found: (found) => {
        const words = foundWords(found);
        if (words !== undefined) show.line(found.state === "whole" ? "note" : "warning", words);
      },
      placed,
    },
    secrets,
  );
  const line = { ...request.line, at: looked.where };
  if ("stop" in looked) return { stop: looked.stop, line };

  const { found, where } = looked;

  return found.state === "whole" || found.state === "started" || found.state === "leftover" || found.state === "none" ? { found, where, line } : { stop: stopOf(found, line), line };
}

/**
 * Ask the provider to list or to remove, and show each row as it is settled. A removal the provider did not start, and one that found nothing of an install, is a stop.
 *
 * @param show - shows each row: as a result, or beside it where the list only precedes the question of the proof
 * @param retry - takes the kind of run and the rows said so far, which a stop from outside the run's steps carries
 */
async function removal(ground: Ground, request: UninstallRequest, how: Removal, ends: InstallEnds, show: Pick<Show, "working" | "line">, retry: Retry): Promise<Listed | Stop> {
  const { line } = ground;
  const doing = how.run === "dry-run" ? "Planning the removal" : "Removing the install";
  show.working(doing);

  // The rows said so far are of this run, a listing before the proof or the removal itself: `run` says which, so a stop from outside names them as they are keyed.
  const rows: Record<string, unknown>[] = [];
  Object.assign(retry, { progress: { run: how.run, rows } });
  const removed = await request.provider.remove(ground.found, ground.where, how, ends.reach, (row: RemovalRow) => {
    rows.push(removalRowValue(row, how.run));
    const { tone, text, hang } = removalLine(row, how.run);
    show.line(tone, text, hang);
    show.working(doing);
  });
  if (!removed.ok) return refusedStop(removed, line);

  // A row a person must act on is a report, whatever else the run found: a stop that said nothing was there would lose it.
  if (removed.rows.some((row) => !UNTOUCHED_STATES.includes(row.state) || row.byHand === true)) return removed;

  // A kind the token could not look for may still be there, so the stop names it beside what is left, and a run's next step is this command with the permission added.
  const there = removed.rows.some((row) => row.state === "keep") ? NOTHING.data : NOTHING.none;
  const unlooked = unlookedWords(removed, how.run);
  const fix = unlookedFix(removed, how.run, line, request.provider, "them");
  const said = unlooked === undefined ? `${there} ${UNTOUCHED}` : followed(`${there} ${unlooked}`, UNTOUCHED);
  const words = fix === undefined ? said : `${said} ${fix}`;

  return { problem: "no_install", exit: 1, words, next: afterRemoval(removed, how.run, render(STEP.uninstall, line)) };
}

/** The proof a person gave once they saw what goes: the word typed, or none where the plan asks for no word; `ended` once they ended the question, or typed nothing. */
type Proof = { readonly typed: string | undefined } | "ended";

/** Warn, then take the proof: what the person types once they saw what goes, or nothing where the plan asks for no word. */
async function typedProof(listed: Listed, ends: InstallEnds, show: Show): Promise<Proof> {
  for (const line of warningLines(listed)) show.aside(line.tone, line.text);
  if (listed.confirm === undefined) return { typed: undefined };

  const typed = await ends.screen.ask(`Type ${listed.confirm} to confirm:`);

  return typed === undefined || typed.trim() === "" ? "ended" : { typed };
}

/** Say what a removal came to: the list of a dry run, or the rows of a run, then the one JSON value, whose step keeps the dry run only where the run left something to do. */
function ended(removed: Listed, run: Run, ground: Ground, request: UninstallRequest, show: Show): number {
  const { line } = ground;
  const lines = run === "dry-run" ? listedLines(removed, request.mode.data) : removedLines(removed, line, request.provider);
  for (const shown of lines) show.line(shown.tone, shown.text, shown.hang);

  show.value(removalValue(removed, run, ground.found.state, render(STEP.uninstall, { ...line, dryRun: line.dryRun && !removed.ready })));

  return exitCode({ kind: removed.ready ? "done" : "failed" });
}

async function work(request: UninstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>, retry: Retry): Promise<number> {
  const { mode } = request;
  const command = { command: COMMAND, progress: { run: mode.mode } };
  // The run keeps `retry` at the latest place it resolved, a person's answer to the account question included: a stop from outside its steps names its step there.
  const placed = (where: unknown): void => {
    retry.line = { ...request.line, at: where };
    retry.progress ??= { run: mode.mode };
  };
  placed(request.where);
  const ground = await look(request, ends, show, secrets, placed);
  if ("stop" in ground) return stopped(ground.stop, show, { ...command, line: ground.line });

  // The place the look settled on: every step named from here carries it.
  placed(ground.where);
  const at = { ...command, line: ground.line };

  const remove = async (confirmed: string | undefined, data: "remove" | "keep"): Promise<number> => {
    const removed = await removal(ground, request, { run: "apply", confirmed, data }, ends, show, retry);

    return "problem" in removed ? stopped(removed, show, at) : ended(removed, "apply", ground, request, show);
  };
  // The line gave its proof, or none with nobody to type one: the run goes straight to the provider, which judges the word, absent or not, against its own plan.
  if (mode.mode === "apply" && mode.confirm.by !== "typing") return remove(mode.confirm.by === "flag" ? mode.confirm.typed : undefined, mode.data);

  // A person sees the list before the proof is asked for, also where the result is one JSON value: there it is shown beside the result.
  const beside = mode.mode === "apply" && request.json ? { working: show.working, line: show.aside } : show;
  const listed = await removal(ground, request, { run: "dry-run", data: mode.data }, ends, beside, retry);
  if ("problem" in listed) return stopped(listed, show, at);

  if (mode.mode === "dry-run") return ended(listed, "dry-run", ground, request, show);

  const proof = await typedProof(listed, ends, show);

  // A person who ends the question has seen the listing, a dry run's rows: the stop keeps that progress, not the run that never began.
  return proof === "ended" ? stopped(ENDED, show, { ...at, progress: retry.progress }) : remove(proof.typed, mode.data);
}

/** Settle a plan's open answers, then run it. The token is hidden from the moment it is read. */
async function planned({ plan, line }: { readonly plan: UninstallPlan; readonly line: Line }, io: Io, ends: InstallEnds, show: Show, secrets: Set<string>, retry: Retry): Promise<number> {
  const request = await settled(plan, line, ends, io, secrets);
  if ("stop" in request) return stopped(request.stop, show, { command: COMMAND, line: request.line, progress: { run: plan.mode.mode } });

  secrets.add(request.token);

  return work(request, ends, show, secrets, retry);
}

/**
 * Run the words after `poplin uninstall`.
 *
 * @param io - the machine's ends: where to print, the environment, and whether a person is there to ask
 * @param ends - the providers the package carries, the screen, standard input, and what a provider reaches the world through
 * @returns the exit code: 0 removed or a dry run that is ready, 1 nothing or not all was removed, 2 written wrong or an answer missing, 5 no answer. Nothing throws
 */
export function runUninstall(words: readonly string[], io: Io, ends: InstallEnds): Promise<number> {
  return runCommand({ ...COMMAND, parse: parseUninstall, help: uninstallHelp, json: (plan) => plan.json, run: planned }, words, io, ends);
}
