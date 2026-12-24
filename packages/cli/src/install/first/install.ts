// `poplin install <provider>`: make a new install at a provider, through the one interface a provider gives. It only makes: where an install is, it says so and changes nothing.
//
//   words -> a plan -> the answers still open -> look for an install -> every row as the provider settles it -> wait for it to answer -> what it came to
//
// A dry run goes the same way and changes nothing. Nothing is kept on this computer, and the token is in no line and no value.
// A provider that needs one more answer once it has read the account says so before it makes anything: the answer is asked for, and the run starts again.

import type { Found, Installed, Run, Startable, Unanswered, Whole } from "../../../../core/src/install/installer";
import { exitCode } from "../../commands/exit-codes";
import { logIn } from "../../commands/install/login";
import { publishWays } from "../../commands/install/publish-ways";
import { problemLines } from "../../commands/problems";
import type { Io } from "../../commands/records";
import { installAnswers } from "./answers";
import { askWhere, lookFor, STOPPED, settle } from "../ask";
import { showLine } from "../../commands/text";
import { runCommand, type Show, stopped } from "../ends";
import { installHelp } from "./help";
import { parseInstall } from "./parse";
import type { Careful, InstallEnds, InstallRequest, Next, Plan, Provider, Stop } from "../records";
import { carefulOf, carried, changesIn, dryRunLines, type FollowUp, followed, heldStop, letInNext, NEXT, optionalLines, placeOf, REFUSED_AS, refusedWords, repairAfter, rowWording, leftOutLines, runLines, runValue, UNCHANGED, unusedLine } from "../report";
import { lacking, missingOf } from "../words";

/** What the look for an install is called while it runs. */
const LOOKING = "Checking the account for an install";

/** What a look found that a run goes on from, in the line that says so. Every other state is said by the stop or the question that follows it. */
const FOUND_WORDS: Readonly<Partial<Record<Found<unknown, unknown>["state"], string>>> = {
  none: "This account has no install",
  started: "This account has an incomplete install. A run resumes it.",
};

/** The command as it is typed after `poplin`, what runs it again, and the careful choice it takes. `--adopt` is none: it is a consent, given anew as a removal's proof is, and a line without it changes nothing. */
const COMMAND = { name: "install", again: NEXT.install, careful: ["--dry-run"] } as const;

/** What follows the name of an install whose program states no release. Its own update is named with its address, where a login of another install is refused, and promises no release: that update says what it can take. */
const UNKNOWN_VERSION = "Its version is unknown. To update it once logged in: npx poplin update";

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
 * @param where - the place the provider was last asked about, which the repair it names carries
 */
async function standing(found: Whole<unknown>, where: unknown, request: InstallRequest, ends: InstallEnds): Promise<Stop> {
  const there = { problem: "already_installed", exit: 1, version: found.version, address: found.address, newest: found.newest } as const;
  const place = placeOf(request.provider, where);
  const read = await request.provider.repair(found, where, { run: "dry-run", update: false, addUser: undefined }, ends.reach, () => undefined);
  if (!read.ok) return { ...there, mend: "unread", unread: refusedWords(read, []), next: repairAfter(read, [], place, false, NEXT.repair) };

  if (!read.ready || changesIn(read.rows) > 0) return { ...there, mend: "something", next: NEXT.repair("this", [], place) };

  return { ...there, mend: "nothing", next: NEXT.login(found.address) };
}

/** The stop a look that found no ground to start from is, and no install either. */
function stopOf(found: Exclude<Found<unknown, unknown>, { readonly state: "none" | "started" | "leftover" | "choice" | "whole" }>, provider: Provider, careful: readonly Careful[], place: readonly string[]): Stop {
  if (found.state === "held") return heldStop(found, NEXT.install(provider, careful, place), provider, place, NEXT.repair);

  if (found.state === "blocked") return { problem: "blocked", exit: 1, blocked: found.blocked };

  if (found.why === "unreachable") return { problem: "unreachable", exit: 5, words: followed(found.words, `${UNCHANGED}.`) };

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

/** Look for an install with the token, and bring what is found to ground a run can start from. */
async function look(request: InstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>): Promise<Ground | Stop> {
  const looked = await lookFor(
    { ...request, work: "install" },
    ends,
    {
      looking: () => show.working(LOOKING),
      found: (found) => {
        const words = FOUND_WORDS[found.state];
        if (words !== undefined) show.line("note", words);
      },
    },
    secrets,
  );
  if ("problem" in looked) return looked;

  const { found, where } = looked;
  if (found.state === "whole") {
    show.working("Checking whether it needs a repair");

    return standing(found, where, request, ends);
  }

  if (found.state !== "none" && found.state !== "started" && found.state !== "leftover") return stopOf(found, request.provider, carefulOf(request.mode.mode), placeOf(request.provider, where));

  const ground = await grounded(found, request, ends, show);

  return "problem" in ground ? ground : { found: ground, where };
}

/** Log this computer in to the install that was made, when the person or the option says so; else say how. Answers what the value of the run gains: how the login went, and after one that worked, that nothing is left to run. */
async function offerLogin(login: "yes" | "no" | "ask", json: boolean, address: string, io: Io, ends: InstallEnds, show: Show): Promise<Readonly<Record<string, unknown>>> {
  const wanted = login === "ask" ? await ends.screen.confirm("Log this machine in now?", true) : login === "yes";

  if (wanted !== true) {
    show.line("plain", `Next: ${NEXT.login(address).command}`);

    return {};
  }

  // The address and the code of the login are shown as lines of this command: with `--json` on stderr, so stdout holds the one value.
  const outcome = await logIn({ kind: "login", publisher: false, browser: true, json: false, server: address }, { ...io, screen: json ? { ...io.screen, line: io.screen.aside } : io.screen });
  if (!outcome.ok) {
    for (const line of problemLines(outcome.problem)) show.aside("error", line);

    show.aside("plain", `Next: ${NEXT.login(address).command}`);

    return { login: { ok: false, problem: outcome.problem.code } };
  }

  for (const line of outcome.lines) showLine(show, line);

  for (const note of outcome.notes ?? []) show.aside("note", note);

  return { login: { ok: true }, next: NEXT.none() };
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
 * Each of the three commands it names carries the place of the run, so the line runs as written where nothing can be asked.
 */
async function nextAfter(installed: Extract<Installed, { readonly ok: true }>, ground: Ground, request: InstallRequest, ends: InstallEnds, platform: string): Promise<Next> {
  const { provider } = request;
  const place = placeOf(provider, ground.where);
  if (request.mode.mode === "dry-run") return NEXT.install(provider, carried(carefulOf("dry-run"), installed.ready), place);

  if (installed.ready && installed.unused !== undefined) return letInNext(installed.unused, place, platform);

  if (installed.ready) return installed.address === undefined ? NEXT.none() : NEXT.login(installed.address);

  const found = await provider.find(request.token, ground.where, ends.reach, "install");
  if (found.state !== "whole") return NEXT.install(provider, [], place);

  return installed.unused === undefined ? NEXT.repair("this", [], place) : letInNext(installed.unused, place, platform);
}

/**
 * Say what a run that left nothing undone is called: installed, with the note that its address gave no answer yet where it gave none.
 *
 * @param installed - the version the install runs, which is `undefined` where its program states none, and the address of its dashboard
 * @param answers - whether the install answered at its address; `null` for a run that did not wait
 */
function doneWords(installed: Pick<Extract<Installed, { readonly ok: true }>, "release" | "address">, answers: boolean | null): string {
  const state = answers === false ? "is installed, but its URL does not respond yet" : "is installed";
  if (installed.release !== undefined) return `poplin ${installed.release} ${state}`;

  return `poplin ${state}. ${[UNKNOWN_VERSION, ...(installed.address === undefined ? [] : ["--server", installed.address])].join(" ")}`;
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
function followUpOf(installed: Extract<Installed, { readonly ok: true }>, run: Run, next: Next, repair: Next): FollowUp {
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
  const repair = NEXT.repair("this", [], placeOf(request.provider, ground.where));
  const next = await nextAfter(installed, ground, request, ends, io.machine.platform);
  for (const line of optionalLines(installed.rows, followUpOf(installed, mode.mode, next, repair))) show.line(line.tone, line.text);

  const answers = await waited(installed, mode, ends, show);
  const value = runValue(installed, mode.mode, ground.found.state, answers, next);
  const code = exitCode({ kind: value.ok === true ? "done" : "failed" });
  const done = doneWords(installed, answers);
  const lines = mode.mode === "dry-run" ? dryRunLines(installed) : runLines(installed, answers, { done, next, again: NEXT.install(request.provider), repair });

  const { unused } = installed;
  const letIn = unused !== undefined && installed.ready && mode.mode === "apply" ? [unusedLine(unused, next)] : [];
  // A run that left a piece undone names the same repair in its last line, so what that line leaves out is said after it too.
  const leftOut = unused === undefined ? [] : leftOutLines(unused, next);
  for (const line of [...lines, ...letIn, ...leftOut]) show.line(line.tone, line.text);

  if (mode.mode === "dry-run" || value.ok !== true || installed.address === undefined || unused !== undefined) return { code, value };

  const login = await offerLogin(mode.login, request.json, installed.address, io, ends, show);
  for (const line of publishWays(io.terminal)) show.line("plain", line);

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

    return (await askWhere([question], ends.screen, secrets)) ?? STOPPED;
  }

  return refused === undefined ? lacking([missingOf(question)]) : { problem: "answer_refused", exit: 1, words: `${followed(refused, `${UNCHANGED}.`)} Fix: ${question.give}` };
}

/**
 * Work through the provider's install, each row shown as it is settled. A run that stops for an answer of the provider's own gets it, and runs again at the place the answer gave.
 *
 * @returns what the run came to, with the place it ran at; or the stop of a provider that gave no answer, or of an answer nobody gave
 */
async function installedAt(ground: Ground, request: InstallRequest, ends: InstallEnds, show: Show, secrets: Set<string>): Promise<{ readonly installed: Extract<Installed, { readonly ok: true }>; readonly ground: Ground } | Stop> {
  const { provider, mode } = request;
  const doing = mode.mode === "dry-run" ? "Planning the install" : "Installing";
  const worded = rowWording(mode.mode);
  let { where } = ground;

  for (;;) {
    show.working(doing);
    const installed = await provider.install(ground.found, where, request.login, mode.mode, ends.reach, (row) => {
      const { tone, text, hang } = worded(row);
      show.line(tone, text, hang);
      show.working(doing);
    });
    if (installed.ok) return { installed, ground: { ...ground, where } };

    if (installed.why === "unreachable") return { problem: "unreachable", exit: 5, words: installed.words };

    const next = await answered(installed, request, ends, show, secrets);
    if ("problem" in next) return next;

    ({ where } = next);
  }
}

/** Run a request: look, make or say what would be made, and say what it came to. `secrets` is what every line is shown without, which a secret reply on the way is added to. */
async function work(request: InstallRequest, io: Io, ends: InstallEnds, show: Show, secrets: Set<string>): Promise<number> {
  const { provider, mode } = request;
  const looked = await look(request, ends, show, secrets);
  const at = { command: COMMAND, careful: carefulOf(mode.mode), provider, place: placeOf(provider, request.where), run: mode.mode };
  if ("problem" in looked) return stopped(looked, show, at);

  const ran = await installedAt(looked, request, ends, show, secrets);
  if ("problem" in ran) return stopped(ran, show, at);

  const { code, value } = await ended(ran.installed, ran.ground, request, io, ends, show);
  show.value(value);

  return code;
}

/** Settle a plan's open answers, then run it. The token is hidden from the moment it is read. */
async function planned(plan: Plan, io: Io, ends: InstallEnds, show: Show, secrets: Set<string>): Promise<number> {
  const request = await settle(plan, ends, io, secrets);
  if ("stop" in request) return stopped(request.stop, show, { command: COMMAND, careful: carefulOf(plan.mode.mode), provider: plan.provider, place: request.place, run: plan.mode.mode });

  secrets.add(request.token);

  return work(request, io, ends, show, secrets);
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
