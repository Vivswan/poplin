// `poplin install <provider>`: make a new install at a provider, through the one interface a provider gives. It only makes: where an install is, it says so and changes nothing.
//
//   words -> a plan -> the answers still open -> look for an install -> every row as the provider settles it -> wait for it to answer -> what it came to
//
// A dry run goes the same way and changes nothing. Nothing is kept on this computer, and the token is in no line and no value.
// A provider that needs one more answer once it has read the account says so before it makes anything: the answer is asked for, and the run starts again.

import type { Found, Installed, Run, Startable, Unanswered, Way, Whole } from "../../../../core/src/install/installer";
import { afterProgram, PROGRAM } from "../../commands/command-table";
import { exitCode } from "../../commands/exit-codes";
import { logIn } from "../../commands/install/login";
import { publishWays } from "../../commands/install/publish-ways";
import { problemLines } from "../../commands/problems";
import type { Io } from "../../commands/records";
import { showLine } from "../../commands/text";
import { askWhere, lookFor, STOPPED, settle } from "../ask";
import { type Retry, runCommand, type Show, stopped } from "../ends";
import { after, commandWords, NONE, poplinOf, render, STEP, updateLine } from "../line/command";
import { lacking, missingOf } from "../line/words";
import type { Commanded, InstallEnds, InstallRequest, Line, Next, Plan, Stop } from "../records";
import { changesIn, dryRunLines, followed, type FollowUp, heldStop, optionalLines, REFUSED_AS, refusedWords, repairAfter, rowValue, rowWording, runLines, runValue, UNCHANGED, type Unsettled, unusedLine, withThen } from "../report";
import { installAnswers } from "./answers";
import { installHelp } from "./help";
import { parseInstall } from "./parse";

/** What the look for an install is called while it runs. */
const LOOKING = "Checking the account for an install";

/** What a look found that a run goes on from, in the line that says so. Every other state is said by the stop or the question that follows it. */
const FOUND_WORDS: Readonly<Partial<Record<Found<unknown, unknown>["state"], string>>> = {
  none: "This account has no install",
  started: "This account has an incomplete install. A run resumes it.",
};

/** The command as it is typed after `poplin`, and what runs it again: this line. `--adopt` is on no line named next: it is a consent, given anew as a removal's proof is. */
const COMMAND = { name: afterProgram("install"), again: (line: Line) => render(STEP.install, line) } as const;

/** What a look came to that a run goes on from, with the place the provider was last asked about. */
interface Ground {
  readonly found: Startable<unknown>;
  readonly where: unknown;
}

/** What a run that worked through its rows came to: the exit code, and what `--json` prints. */
interface Ended {
  readonly code: number;
  readonly value: Readonly<Record<string, unknown>>;
}

/**
 * The stop of an install that is there: this command changes nothing of it, and says what goes on from it.
 *
 * A repair's dry run, which only reads, says whether the install needs mending: one that does not is logged in to, and one that does is mended.
 * Where the provider refuses that read, its own sentence says why, such as an install that answers at another place than the one named.
 *
 * @param line - the line at the place the provider was last asked about, which the repair it names carries
 */
async function standing(found: Whole<unknown>, line: Line, request: InstallRequest, ends: InstallEnds): Promise<Stop> {
  // The repair named next keeps the dry run of the install's line, so a dry run names no live command; after a check the provider refused, the repair's own dry run is what says why.
  const read = await request.provider.repair(found, line.at, { run: "dry-run", update: false, addUser: undefined, rotate: false }, ends.reach, () => undefined);
  // The table of what an installed poplin takes names the removal at the install's own place, the one the check resolved, with the run's dry run: every command printed is the one writer's.
  const at = !read.ok && read.why === "elsewhere" ? read.where : line.at;
  const remove = render(STEP.uninstall, { ...line, at });
  const there = { problem: "already_installed", exit: 1, version: found.version, address: found.address, newest: found.newest, remove } as const;
  const check = { ...line, dryRun: true };
  const wayOf = (way: Way) => render({ kind: "repair", poplin: way.poplin }, { ...check, update: way.update });
  if (!read.ok) return { ...there, mend: "unread", unread: refusedWords(read, wayOf), next: repairAfter(read, check) };

  if (!read.ready || changesIn(read.rows) > 0) return { ...there, mend: "something", next: render(STEP.repair, line) };

  return { ...there, mend: "nothing", next: render({ kind: "login", address: found.address }, line) };
}

/** The stop a look that found no ground to start from is, and no install either. */
export function stopOf(found: Exclude<Found<unknown, unknown>, { readonly state: "none" | "started" | "leftover" | "choice" | "whole" }>, line: Line): Stop {
  if (found.state === "held") return heldStop(found, line, STEP.install);

  if (found.state === "blocked") return { problem: "blocked", exit: 1, blocked: found.blocked };

  if (found.why === "unreachable") return { problem: "unreachable", exit: 5, words: followed(found.words, `${UNCHANGED}.`) };

  // An install started for another place goes on there: the next step is this command at that place, which the words name for a person as the value names it for a program.
  if (found.why === "other_place") {
    const next = render(STEP.install, { ...line, at: found.where });

    return { problem: REFUSED_AS[found.why], exit: 1, words: followed(found.words, `${UNCHANGED}. Fix: ${commandWords(next)}`), next };
  }

  return { problem: REFUSED_AS[found.why], exit: 1, words: followed(found.words, `${UNCHANGED}.`) };
}

/** Decide whether a run takes what an earlier install left behind: the option said so, or a person is asked. */
async function adopted(found: Extract<Found<unknown, unknown>, { readonly state: "leftover" }>, request: InstallRequest, ends: InstallEnds, show: Show): Promise<Startable<unknown> | Stop> {
  const { state: _state, ...left } = found;
  const { adopt } = request.mode;
  if (adopt === "yes") return { ...left, state: "adopted" };

  if (adopt === "no") return { problem: "leftover", exit: 1, words: found.words, address: found.address };

  show.aside("warning", found.words);
  const use = await ends.screen.confirm("Reuse these resources and their data?", false);
  if (use === undefined) return STOPPED;

  return use ? { ...left, state: "adopted" } : { problem: "leftover", exit: 1, words: found.words, address: found.address };
}

/** Say what is switched off that a run does not stop for, and on a terminal let the person stop a run before it starts. */
async function noted(found: Startable<unknown>, request: InstallRequest, ends: InstallEnds, show: Show): Promise<Startable<unknown> | Stop> {
  for (const note of found.notes) {
    show.aside("warning", note.words);
    show.aside("plain", `  ${note.address}`);
  }

  if (found.notes.length === 0 || request.asking === "never" || request.mode.mode === "dry-run") return found;

  const on = await ends.screen.confirm("Continue anyway?", false);

  return on === true ? found : STOPPED;
}

/** Bring a state a run can go on from to its ground: what was left behind is taken or not, and what is switched off is said. */
async function grounded(found: Extract<Found<unknown, unknown>, { readonly state: "none" | "started" | "leftover" }>, request: InstallRequest, ends: InstallEnds, show: Show): Promise<Startable<unknown> | Stop> {
  const taken = found.state === "leftover" ? await adopted(found, request, ends, show) : found;

  return "problem" in taken ? taken : noted(taken, request, ends, show);
}

/**
 * Look for an install with the token, and bring what is found to ground a run can start from.
 *
 * @param placed - takes the place a person's answer chose, before the look at it
 */
async function look(request: InstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>, placed: (where: unknown) => void): Promise<Ground | Unsettled> {
  const looked = await lookFor(
    { ...request, work: "install" },
    ends,
    {
      looking: () => show.working(LOOKING),
      found: (found) => {
        const words = FOUND_WORDS[found.state];
        if (words !== undefined) show.line("note", words);
      },
      placed,
    },
    secrets,
  );
  // Every stop from here names its step at the place the look settled on.
  const line = { ...request.line, at: looked.where };
  if ("stop" in looked) return { stop: looked.stop, line };

  const { found, where } = looked;
  if (found.state === "whole") {
    show.working("Checking whether it needs a repair");

    return { stop: await standing(found, line, request, ends), line };
  }

  if (found.state !== "none" && found.state !== "started" && found.state !== "leftover") return { stop: stopOf(found, line), line };

  const ground = await grounded(found, request, ends, show);

  return "problem" in ground ? { stop: ground, line } : { found: ground, where };
}

/** Log this computer in to the install that was made, when the person or the option says so; else say how. Answers what the value of the run gains: how the login went, and after one that worked, that nothing is left to run. */
async function offerLogin(login: "yes" | "no" | "ask", request: InstallRequest, address: string, io: Io, ends: InstallEnds, show: Show): Promise<Readonly<Record<string, unknown>>> {
  const wanted = login === "ask" ? await ends.screen.confirm("Log this machine in now?", true) : login === "yes";
  const next = render({ kind: "login", address }, request.line);

  if (wanted !== true) {
    show.line("plain", `Next: ${commandWords(next)}`);

    return {};
  }

  // The address and the code of the login are shown as lines of this command: with `--json` on stderr, so stdout holds the one value.
  const outcome = await logIn({ kind: "login", publisher: false, browser: true, json: false, server: address }, { ...io, screen: request.json ? { ...io.screen, line: io.screen.aside } : io.screen });
  if (!outcome.ok) {
    for (const line of problemLines(outcome.problem)) show.aside("error", line);

    show.aside("plain", `Next: ${commandWords(next)}`);

    return { login: { ok: false, problem: outcome.problem.code } };
  }

  for (const line of outcome.lines) showLine(show, line);

  for (const note of outcome.notes ?? []) show.aside("note", note);

  return { login: { ok: true }, next: NONE };
}

/** Wait for an install that was made whole to answer at its address, unless the run was told not to; `null` where nothing is waited for. */
async function waited(installed: Extract<Installed, { readonly ok: true }>, mode: InstallRequest["mode"], ends: InstallEnds, show: Show): Promise<boolean | null> {
  const { address } = installed;
  if (mode.mode === "dry-run" || !mode.wait || !installed.ready || address === undefined) return null;

  show.line("note", `Waiting for ${address} to respond`);
  show.working(`Waiting for ${address} to respond`);

  return installAnswers(address, ends);
}

/**
 * Say what to run after a run that worked through its rows.
 *
 * A dry run is followed by the run, and an install that was made by the login at its address.
 * A run that left something undone and got as far as writing where the install answers has made an install that is found whole: this command makes no change to it, and the repair finishes it.
 * So the account is looked in once more, and what is found there says which. Where the run did not use the first login, the repair that follows it lets that person in too.
 * Each of the three commands it names carries the line at the place of the run, so it runs as written where nothing can be asked.
 */
async function nextAfter(installed: Extract<Installed, { readonly ok: true }>, ground: Ground, request: InstallRequest, ends: InstallEnds): Promise<Next> {
  const line = { ...request.line, at: ground.where };
  // A release this CLI cannot place is installed by the newest poplin's command, as the block's own words say: this poplin would stop at the same block again.
  const poplin = installed.blocked.some((block) => block.what === "newer_release") ? "newest" : undefined;
  // A dry run that is ready names the run; one that is not names itself again.
  if (request.mode.mode === "dry-run") return render({ kind: "install", poplin }, { ...line, dryRun: !installed.ready });

  if (installed.ready && installed.unused !== undefined) return render(STEP.repair, { ...line, user: installed.unused });

  if (installed.ready) return installed.address === undefined ? NONE : render({ kind: "login", address: installed.address }, line);

  // A run that was stopped looks no further: the look would be aborted, and the rows it said, a cleanup that failed among them, are its report; the install again is the step.
  if (ends.reach.stopped.aborted) return render({ kind: "install", poplin }, line);

  const found = await request.provider.find(request.token, ground.where, ends.reach, "install");
  if (found.state !== "whole") return render({ kind: "install", poplin }, line);

  return render(STEP.repair, { ...line, user: installed.unused });
}

/**
 * Say what a run that left nothing undone is called: installed, with the note that its address gave no answer yet where it gave none.
 *
 * @param installed - the version the install runs, which is `undefined` where its program states none, and the address of its dashboard
 * @param answers - whether the install answered at its address; `null` for a run that did not wait
 */
function doneWords(installed: Pick<Extract<Installed, { readonly ok: true }>, "release" | "address">, answers: boolean | null): string {
  const state = answers === false ? "is installed, but its URL does not respond yet" : "is installed";
  if (installed.release !== undefined) return `${poplinOf(installed.release)} ${state}`;

  // An install whose program states no release is updated at its own address once logged in, where a login of another install is refused: that update says what it can take.
  return `${PROGRAM} ${state}. Its version is unknown. To update it once logged in: ${updateLine(installed.address)}`;
}

/**
 * What follows once the token has the optional permissions the rows of a run need.
 *
 * A dry run changes nothing: the run after it reads those pieces. A run that left something undone, or did not use its first login, names a next step in its later lines, and that step reads them.
 * A second install changes nothing of an install that is made, so after every other run the repair at its place reads them.
 *
 * @param next - what the run names next
 * @param repair - the repair at the run's place
 */
function followUpOf(installed: Extract<Installed, { readonly ok: true }>, run: Run, next: Next, repair: Commanded): FollowUp {
  if (run === "dry-run") return "run";

  return !installed.ready || next.step === "repair" ? "next" : { other: repair };
}

/**
 * Say what a run that worked through its rows came to, and offer the login after one that left nothing undone. Whatever becomes of that login, a person at a terminal is then told the ways to publish: give the agent poplin, or run the command.
 *
 * A run that did not use the first login offers none: it ends with the repair that lets that person in.
 * The line of the optional rows stands under the rows it speaks of, before the wait for the install's address.
 */
async function ended(installed: Extract<Installed, { readonly ok: true }>, ground: Ground, request: InstallRequest, io: Io, ends: InstallEnds, show: Show): Promise<Ended> {
  const { mode } = request;
  const line = { ...request.line, at: ground.where };
  const repair = render(STEP.repair, line);
  const next = await nextAfter(installed, ground, request, ends);
  for (const shown of optionalLines(installed.rows, followUpOf(installed, mode.mode, next, repair))) show.line(shown.tone, shown.text);

  const answers = await waited(installed, mode, ends, show);
  const value = runValue(installed, mode.mode, ground.found.state, answers, next);
  const code = exitCode({ kind: value.ok === true ? "done" : "failed" });
  const done = doneWords(installed, answers);
  // What runs this line again is this line: the same place and the same choices, so a step that is another command, the newest poplin's among them, is told apart from it.
  const again = render(STEP.install, line);
  const lines = mode.mode === "dry-run" ? dryRunLines(installed, { next, again }) : runLines(installed, answers, { done, next, again, repair });

  const { unused } = installed;
  // Every command a line prints says itself what it leaves out for the person to add, the let-in line and a run's last line alike: nothing is said twice.
  // The step a run with an unused login names is the repair that lets them in: the let-in line names that command.
  const letIn = unused !== undefined && installed.ready && mode.mode === "apply" && next.step === "repair" ? [unusedLine(unused, next)] : [];
  for (const shown of [...lines, ...letIn]) show.line(shown.tone, shown.text);

  if (mode.mode === "dry-run" || value.ok !== true || installed.address === undefined || unused !== undefined) return { code, value };

  const login = await offerLogin(mode.login, request, installed.address, io, ends, show);
  for (const shown of publishWays(io.terminal)) show.line("plain", shown);

  return { code, value: { ...value, ...login } };
}

/**
 * Get an answer of the provider's own that a run stopped for before it made anything. A person is asked, after the line that says why the answer they gave was not taken.
 *
 * @returns the place to run at again; or the stop of a run that asks nothing, which names the option that gives the answer, or of a person who ended the question
 */
async function answered(open: Unanswered<unknown>, request: InstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>): Promise<{ readonly where: unknown } | Stop> {
  const { question, refused } = open;
  if (request.asking === "terminal") {
    if (refused !== undefined) show.aside("warning", refused);

    const read = await askWhere([question], ends.screen, secrets);

    return "ended" in read ? STOPPED : read;
  }

  return refused === undefined ? lacking([missingOf(question)]) : { problem: "answer_refused", exit: 1, words: `${followed(refused, `${UNCHANGED}.`)} Fix: ${question.give}` };
}

/**
 * Work through the provider's install, each row shown as it is settled. A run that stops for an answer of the provider's own gets it, and runs again at the place the answer gave.
 *
 * @param retry - kept at the line each run is at, the answer's place included, with the rows it said so far: a stop from outside the run's steps names that place and carries those rows
 * @returns what the run came to, with the place it ran at; or the stop of a provider that gave no answer, or of an answer nobody gave, with the line at the place the run knew by then
 */
async function installedAt(ground: Ground, request: InstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>, retry: Retry): Promise<{ readonly installed: Extract<Installed, { readonly ok: true }>; readonly ground: Ground } | Unsettled> {
  const { provider, mode } = request;
  const doing = mode.mode === "dry-run" ? "Planning the install" : "Installing";
  const worded = rowWording(mode.mode);
  let { where } = ground;

  for (;;) {
    const line = { ...request.line, at: where };
    // A row that says to run something after names the repair at the place of this run, with the line's choices.
    const thenWorded = withThen((then) => after(then, line));
    const rows: Record<string, unknown>[] = [];
    Object.assign(retry, { line, progress: { run: mode.mode, rows } });
    show.working(doing);
    const installed = await provider.install(ground.found, where, request.login, mode.mode, ends.reach, (said) => {
      const row = thenWorded(said);
      rows.push(rowValue(row, mode.mode));
      const { tone, text, hang } = worded(row);
      show.line(tone, text, hang);
      show.working(doing);
    });
    if (installed.ok) return { installed: { ...installed, rows: installed.rows.map(thenWorded) }, ground: { ...ground, where } };

    if (installed.why === "unreachable") return { stop: { problem: "unreachable", exit: 5, words: installed.words }, line };

    const next = await answered(installed, request, ends, show, secrets);
    if ("problem" in next) return { stop: next, line };

    ({ where } = next);
  }
}

/** Run a request: look, make or say what would be made, and say what it came to. `secrets` is what every line is shown without, which a secret reply on the way is added to. */
async function work(request: InstallRequest, io: Io, ends: InstallEnds, show: Show, secrets: Set<string>, retry: Retry): Promise<number> {
  const { mode } = request;
  const at = { command: COMMAND, progress: { run: mode.mode } };
  // The place moves as the run resolves it; the progress, once the run began, keeps the rows it said.
  const reached = (where: unknown): void => {
    retry.line = { ...request.line, at: where };
    retry.progress ??= { run: mode.mode };
  };
  reached(request.where);
  const looked = await look(request, ends, show, secrets, reached);
  if ("stop" in looked) return stopped(looked.stop, show, { ...at, line: looked.line });

  // A stop carries the line at the place the run knew by then, a person's answers included: the step it names lands where the run was going.
  const ran = await installedAt(looked, request, ends, show, secrets, retry);
  if ("stop" in ran) return stopped(ran.stop, show, { ...at, line: ran.line });

  reached(ran.ground.where);

  const { code, value } = await ended(ran.installed, ran.ground, request, io, ends, show);
  show.value(value);

  return code;
}

/** Settle a plan's open answers, then run it. The token is hidden from the moment it is read. */
async function planned({ plan, line }: { readonly plan: Plan; readonly line: Line }, io: Io, ends: InstallEnds, show: Show, secrets: Set<string>, retry: Retry): Promise<number> {
  const request = await settle(plan, line, ends, io, secrets);
  if ("stop" in request) return stopped(request.stop, show, { command: COMMAND, line: request.line, progress: { run: plan.mode.mode } });

  secrets.add(request.token);

  return work(request, io, ends, show, secrets, retry);
}

/**
 * Run the words after `poplin install`.
 *
 * @param io - the machine's ends: where to print, the environment, and whether a person is there to ask
 * @param ends - the providers the package carries, the screen, standard input, and what a provider reaches the world through
 * @returns the exit code: 0 installed or a dry run that is ready, 1 nothing or not all was made, 2 written wrong or an answer missing, 5 no answer. Nothing throws
 */
export function runInstall(words: readonly string[], io: Io, ends: InstallEnds): Promise<number> {
  return runCommand({ ...COMMAND, parse: parseInstall, help: installHelp, json: (plan) => plan.json, run: planned }, words, io, ends);
}
