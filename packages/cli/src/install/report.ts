// How `poplin install` words what it found and did: one line per object, the same words for a dry run and for a run but for the tense, and one JSON value for a program.
//
//   a dry run    would create   <object>   <detail>
//   a run        created        <object>   <detail>

import { splitOutsideQuotes } from "../commands/line/util";
import type { Login } from "../../../core/src/auth/logins";
import type { Blocked, Found, Installed, OptionRow, Repaired, Row, RowState, Run, Then, TokenForm, Way } from "../../../core/src/install/installer";
import { HELP_FLAG, VERSION_FLAG } from "../commands/command-table";
import { columns, countText, type StateWords, wordedRow } from "../commands/text";
import type { BlockRow, Line } from "../local/screen";
import { carefulWords, commandWords, FIXED, poplinOf, render, STEP } from "./line/command";
import type { Commanded, Line as Read, Next, Provider, Step, Stop } from "./records";

/** The word of each state in a dry run and in a run, and what kind of line it is. */
const STATES: Readonly<Record<RowState, StateWords>> = {
  make: { "dry-run": "would create", apply: "created", tone: "done" },
  change: { "dry-run": "would update", apply: "updated", tone: "done" },
  remove: { "dry-run": "would remove", apply: "removed", tone: "done" },
  leave: { "dry-run": "unchanged", apply: "unchanged", tone: "note" },
  "leave-out": { "dry-run": "would skip", apply: "skipped", tone: "warning" },
  block: { "dry-run": "blocked", apply: "blocked", tone: "error" },
  fail: { "dry-run": "failed", apply: "failed", tone: "error" },
  "not-run": { "dry-run": "would skip", apply: "skipped", tone: "warning" },
};

/** What the line of a piece the run never reached says: `after` where a row before it was blocked or failed, and `alone` where none was. The rows do not say which row a piece waits for, so the line names none. */
const UNREACHED = { alone: "not attempted", after: "not attempted after a blocked or failed row" } as const;

/** The states of a row that a later piece may wait for. */
const STOPS: ReadonlySet<RowState> = new Set(["block", "fail"]);

/** What the last lines of a run that used an account token say of it. */
const TOKEN_LINE = "The account token was not stored";

/** The states of an object that a run changes, or a dry run would. */
const CHANGES: ReadonlySet<RowState> = new Set(["make", "change", "remove"]);

/** What the line of an install that is there says of it, by whether it needs a repair. */
const STANDING = { nothing: " and needs no repair", something: " and needs a repair", unread: "" } as const;

/** The states of an object a run did not bring to what it should be. */
const UNDONE: ReadonlySet<RowState> = new Set(["block", "fail", "not-run"]);

/** The states a dry run counts in its last line, in the order it names them, each with its word there. */
const COUNTED: readonly (readonly [RowState, string])[] = [
  ["make", "create"],
  ["change", "update"],
  ["remove", "remove"],
  ["leave-out", "skip"],
];

/** What became of the rows a run left out for an optional permission, as the one line that speaks of them all says it. */
const LEFT_OUT = { "dry-run": "would be skipped", apply: "skipped" } as const satisfies Readonly<Record<Run, string>>;

/** How that line ends where the lines after it say what follows: a dry run speaks of the run, and a run that names a next step names it later. */
const BEFORE = { run: "before the run", next: "before the next step" } as const;

/** Where a provider's sentence ends and the lead of its hint starts: the hint goes on a line of its own. */
const LEAD_BREAK = /(?<=\.) (?=(?:Fix|See|Next): )/;

/** What a line that stands under another starts with. */
const INDENT = "  ";

/** How some parts are joined into one phrase: `a and b`, `a, b, and c`. */
const LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/** The sentence every stop before the first change ends in, on the screen and in the one JSON value alike. */
export const UNCHANGED = "Nothing changed";

/** What a help lists in place of the providers where the built package carries none. */
export const NO_PROVIDER = "none: this build of poplin includes no provider";

/**
 * The rows of a run as the command shows and values them: a row that says to run something after names the command, worded at the place of the run with the choices of its line, in its detail.
 *
 * @param nextOf - words what a row says to run after, as the command named next
 */
export function withThen(nextOf: (after: Then) => Commanded): (row: Row) => Row {
  return (row) => (row.after === undefined ? row : { ...row, detail: `${row.detail} (${commandWords(nextOf(row.after))})` });
}

/** How the last lines of a run are worded: what a run that left nothing undone is called, what to run after it, which goes on from what stands, what runs the same command again, and the repair of an install whose address stays silent. */
export interface Ending {
  readonly done: string;
  readonly next: Next;
  readonly again: Commanded;
  readonly repair: Commanded;
}

/** A stop that came while a plan's open answers were settled, with the line at the place the run knew by then: none while that was still to ask. */
export interface Unsettled {
  readonly stop: Stop;
  readonly line: Read;
}

/**
 * What follows once the token has the optional permissions a run's rows need: the run a dry run speaks of, the step the run's later lines name, this command run again, or another command, as a step names it.
 * It reads those pieces anew, and promises none of them.
 */
export type FollowUp = "run" | "next" | "again" | { readonly other: Commanded };

function plain(text: string): Line {
  return { tone: "plain", text };
}

/**
 * Put the command's own words after a sentence a provider said, which ends with a full stop or without one.
 *
 * @returns the two with one full stop between them
 */
export function followed(sentence: string, tail: string): string {
  return `${sentence.replace(/\.$/, "")}. ${tail}`;
}

/** Say `rerun this command` with each careful choice the line carried, so the sentence names what the next step's command line holds; with no line, the bare words. */
export function againWords(line?: Read): string {
  const choices = line === undefined ? [] : carefulWords(line);

  return choices.length === 0 ? "rerun this command" : `rerun this command with ${choices.join(" and ")}`;
}

/**
 * The stop of a name the install needs that another thing holds, with the command that goes on once the thing is back, which the provider's sentence names only as the install or the repair: the command's line is this command's.
 *
 * @param line - the line that stopped, whose choices the command that goes on keeps where it takes them: a dry run names no live command
 * @param own - the step of the command that stopped: the next step where the sentence names this same command
 */
export function heldStop(found: Extract<Found<unknown, unknown>, { readonly state: "held" }>, line: Read, own: Extract<Step, { readonly kind: "install" | "repair" | "uninstall" }>): Stop {
  // The place the provider found is the one its sentence speaks of: the next step is made of the same place, so the two never disagree.
  const at = { ...line, at: found.where };
  const again = render(own, at);
  const named = { again, install: render(STEP.install, at), repair: render(STEP.repair, at) };
  const next = named[found.after];

  return { problem: "name_held", exit: 1, words: found.words, address: found.address, next: next.step === again.step ? again : next };
}

/** Name the poplin an install runs: with its version, or with the words for one that could not be read. */
export function runningWords(version: string | undefined): string {
  return poplinOf(version ?? "(unknown version)");
}

/** The problem a look that the provider refused stops with, by why it was refused. */
export const REFUSED_AS = { token: "token_refused", no_domain: "no_domain", other_place: "other_place" } as const;

/**
 * What runs a repair again that the provider refused: the newest poplin's where the install's records are of another version, which this poplin would stop at again.
 * An install that is behind, with records this poplin does not read as they are, is one only a repair that updates goes on from, so that repair is named.
 *
 * @param line - the line the repair goes on from, with its choices; where the provider says the install answers elsewhere, the install's own place stands in, as the provider gives it
 */
export function repairAfter(refused: Extract<Repaired<unknown>, { readonly ok: false }>, line: Read): Extract<Next, { readonly step: "repair" }> {
  const at = { ...line, update: line.update || refused.why === "behind", at: refused.why === "elsewhere" ? refused.where : line.at };

  return render({ kind: "repair", poplin: refused.why === "another" ? "newest" : "this" }, at);
}

/**
 * The provider's words of a repair it refused, as the command says them: each way on from an install that is behind ends in its command, worded at the place of the run with the choices of its line.
 *
 * @param wayOf - words the repair a way names, as the command named next
 */
export function refusedWords(refused: Extract<Repaired<unknown>, { readonly ok: false }>, wayOf: (way: Way) => Commanded): string {
  if (refused.why !== "behind") return refused.words;

  return [refused.words, refused.ways.map((way) => `${way.words}: ${commandWords(wayOf(way))}`).join(". ")].join(" ");
}

/**
 * Say how the person of a first login the run did not use is let in: the line such a run ends with.
 *
 * @param next - the repair that lets them in, whose command the sentence names
 */
export function unusedLine(login: Login, next: Commanded): Line {
  return plain(`Add ${login} as a user: ${commandWords(next)}`);
}

/** How many objects a run changed, or with a dry run would. */
export function changesIn(rows: readonly Row[]): number {
  return rows.filter((row) => CHANGES.has(row.state)).length;
}

/**
 * The line that names what to run after a run that left something undone.
 *
 * @param blocked - what stops a piece until a person acts: a permission the token lacks is added before the command runs again
 * @param again - the command, as a sentence names it
 */
export function nextLine(blocked: readonly Blocked[], again: string): Line {
  const rights = blocked.filter((one) => one.what === "right_lacking").length;
  if (rights === 0) return plain(`Next: ${again}`);

  return plain(`Next: add the ${rights === 1 ? "permission" : "permissions"}, then ${again}`);
}

/** The lines of what stops a piece until a person acts: what it is, then the address to open, under it. */
export function blockedLines(blocked: readonly Blocked[]): Line[] {
  return blocked.flatMap((one) => [{ tone: "warning", text: one.words }, plain(`${INDENT}${one.address}`)]);
}

/**
 * Say once what the rows left out for an optional permission are, and what to do for them: each such row says the permission it needs, and no more.
 *
 * The line says what they need, and never that the permission makes them: a piece the token could not read may be left out for a reason of its own once it can.
 *
 * @param after - what follows once the token has the permissions
 * @returns the line, with the line of another command alone under it; none where no row was left out for a permission
 */
export function optionalLines(rows: readonly Row[], after: FollowUp): Line[] {
  const left = rows.filter((row) => row.state === "leave-out" && row.right !== undefined);
  if (left.length === 0) return [];

  const rights = new Set(left.map((row) => row.right)).size;
  const extras = [...new Set(left.flatMap((row) => row.extra ?? []))];
  const are = extras.length === 0 ? "" : `: ${LIST.format(extras)}`;
  const need = left.length === 1 ? "It needs" : "They need";
  const [permissions, them] = rights === 1 ? ["a permission", "it"] : [`${rights} permissions`, "them"];
  const skipped = LEFT_OUT[after === "run" ? "dry-run" : "apply"];
  const said = `${countText(left.length, "optional row")} ${skipped}${are}. ${need} ${permissions} the account token lacks: add ${them}`;

  if (after === "run" || after === "next") return [{ tone: "note", text: `${said} ${BEFORE[after]}` }];

  if (after === "again") return [{ tone: "note", text: `${said}, then ${againWords()}` }];

  return [{ tone: "note", text: `${said}, then run:` }, plain(`${INDENT}${commandWords(after.other)}`)];
}

/** Name what to run next in a sentence: the command that just ran as `rerun this command`, and another by its line. */
function nextWords(next: Next, again: Commanded): string {
  return next.command === null || next.command === again.command ? againWords() : `run ${commandWords(next)}`;
}

/** The commands that own an install that is there, each with what it is for: the repair among them where the install was read to need one, it and the removal at the place of the run with its choices. */
function ownerLines(stop: Extract<Stop, { readonly problem: "already_installed" }>): string[] {
  const out = stop.newest === undefined || stop.newest === stop.version ? "" : `(${stop.newest} is available)`;
  // The repair and the removal are the run's own steps, at its place with its choices; the check and the update are a logged-in computer's, which take no place.
  const rows = [
    ["check", FIXED.check, ""],
    ...(stop.next.step === "repair" ? [["repair", commandWords(stop.next), ""]] : []),
    ["update", FIXED.update, out],
    ["remove", commandWords(stop.remove), ""],
  ];

  return columns(rows).map((line) => `${INDENT}${line}`);
}

/**
 * The rows of some options in a help text: each as it is typed, and what it means, with the variable that answers the same on a line of its own. The two flags every command takes end them.
 */
export function optionRows(rows: readonly OptionRow[]): [term: string, about: string][] {
  const own = rows.map((row): [string, string] => [row.value === null ? row.flag : `${row.flag} ${row.value}`, row.variable === null ? row.about : `${row.about}\nOr set ${row.variable}.`]);

  return [...own, [HELP_FLAG, ""], [VERSION_FLAG, ""]];
}

/**
 * Word the objects of an install, each as the run settles it.
 *
 * A piece the run never reached has no words of its own: its line says that it was not attempted, and that an earlier row was blocked or failed where one was. The JSON value keeps its empty detail.
 *
 * @param run - whether the rows are of a dry run or of a run: the state's word differs, and nothing else
 * @returns what words one row: the line, and what kind of line it is
 */
export function rowWording(run: Run): (row: Row) => Line {
  let stopped = false;

  return (row) => {
    stopped ||= STOPS.has(row.state);

    if (row.state !== "not-run" || row.detail !== "") return wordedRow(STATES, row, run);

    return wordedRow(STATES, { ...row, detail: stopped ? UNREACHED.after : UNREACHED.alone }, run);
  };
}

/**
 * One row of a run, as its JSON value holds it.
 *
 * @returns the object with its detail, its state under `will` in a dry run and under `did` in a run, and the permission it lacks where it names one
 */
export function rowValue(row: Row, run: Run): Readonly<Record<string, unknown>> {
  return { object: row.object, [run === "dry-run" ? "will" : "did"]: row.state, detail: row.detail, ...(row.right === undefined ? {} : { right: row.right }) };
}

/** The rows of a run, as its JSON value holds them, each as `rowValue` has it. */
export function rowValues(rows: readonly Row[], run: Run): Readonly<Record<string, unknown>>[] {
  return rows.map((row) => rowValue(row, run));
}

/**
 * Word what a dry run came to.
 *
 * @param ending - what to run after a dry run that would be incomplete, and what runs this dry run again: the same line, or the newest poplin's where only that goes on; left out, the same line is what to run
 * @returns the last lines: whether a run would go through, with what it would do counted, and what stops it when something does, with what to run then
 */
export function dryRunLines(installed: Pick<Extract<Installed, { readonly ok: true }>, "rows" | "blocked" | "ready">, ending?: Pick<Ending, "next" | "again">): Line[] {
  const count = (state: RowState): number => installed.rows.filter((row) => row.state === state).length;
  const proof = "A dry run does not test the account token's write permissions";

  if (!installed.ready) {
    const undone = [...UNDONE].filter((state) => count(state) > 0).map((state) => `${count(state)} ${STATES[state].apply}`);
    const incomplete = undone.length === 0 ? "A run would be incomplete until the steps above are done" : `A run would be incomplete: ${LIST.format(undone)}`;

    return [...blockedLines(installed.blocked), { tone: "error", text: `${incomplete}. Fix the above, then ${ending === undefined ? againWords() : nextWords(ending.next, ending.again)}.` }];
  }

  const parts = COUNTED.filter(([state]) => count(state) > 0).map(([state, word], at) => `${word} ${at === 0 ? countText(count(state), "resource") : count(state)}`);

  return [plain(proof), { tone: "done", text: `A run would ${parts.length === 0 ? "change nothing" : LIST.format(parts)}` }];
}

/**
 * Word what a run came to.
 *
 * @param answers - whether the install answered at its address once it was made; `null` for a run that did not wait
 * @param ending - what a run that left nothing undone is called, what to run after one that did, what runs this command again, and the repair at the run's place
 * @returns the last lines: what the run is called and the dashboard's address, what is not done and what only a person can do, or that nothing was changed by a run with no row.
 *   A run that never learned its address names none. One whose address gave no answer is told to log in once it does, and what to run if it does not, where the login is what follows it
 */
export function runLines(installed: Pick<Extract<Installed, { readonly ok: true }>, "rows" | "steps" | "blocked" | "address" | "ready">, answers: boolean | null, ending: Ending): Line[] {
  const { address } = installed;
  const silent: Line = { tone: "warning", text: `${address} has not responded yet. This can take a few more minutes.` };
  const answer = answers === false ? [silent] : [];
  const dashboard = address === undefined ? [] : [plain(`Dashboard: ${address}`)];
  const stored = plain(TOKEN_LINE);

  if (installed.ready && answers === false && address !== undefined) {
    const later = ending.next.step === "login" ? [`When it responds, log in: ${commandWords(ending.next)}`, `If it does not respond: ${commandWords(ending.repair)}`] : [];

    return [...answer, { tone: "warning", text: ending.done }, ...dashboard, ...later.map(plain), stored];
  }

  if (installed.ready) return [...answer, { tone: "done", text: ending.done }, ...dashboard, stored];

  const next = nextWords(ending.next, ending.again);
  if (installed.rows.length === 0) return [...answer, ...blockedLines(installed.blocked), { tone: "error", text: `${UNCHANGED}. Fix the above, then ${next}.` }, stored];

  const undone = [...UNDONE].flatMap((state) => {
    const count = installed.rows.filter((row) => row.state === state).length;

    return count === 0 ? [] : [`${count} ${STATES[state].apply}`];
  });
  const steps = installed.steps.flatMap((step) => [`${INDENT}${step.text}`, `${INDENT}${step.address}`]);
  const byHand = steps.length === 0 ? [] : [`Do these steps in a browser, then ${next}:`, ...steps];

  return [...answer, ...blockedLines(installed.blocked), ...byHand.map(plain), { tone: "error", text: `The run is incomplete${undone.length === 0 ? "" : `: ${LIST.format(undone)}`}` }, nextLine(installed.blocked, next), stored];
}

/**
 * Say what the provider's form for a new token opens with: how many of the permissions the token is to hold are chosen there already.
 *
 * @param provider - the provider's name, whose form it is
 */
export function formWords(provider: string, form: TokenForm): string {
  const rights = form.summary.flatMap((group) => group.rights);

  return `${provider}'s token form opens with ${rights.filter((right) => right.chosen).length} of ${countText(rights.length, "permission")} chosen.`;
}

/**
 * Word what a person does on the provider's form, in the order they meet it: each step under its number, and under the step that opens the form's summary every permission the summary is to show, grouped and named as it is there.
 *
 * @param every - the option that asks for the optional permissions too, with what they do for the work at hand: the last row says it before what they are for; no such row where the form leaves none out
 */
export function formRows(form: TokenForm, every: string): BlockRow[] {
  const step = (text: string, at: number): BlockRow & { readonly hang: number } => ({ text: `${at + 1}. ${text}`, hang: `${at + 1}. `.length });
  const compare = step(form.compare, form.before.length);
  const under = " ".repeat(compare.hang);
  const summary = form.summary.flatMap((group): BlockRow[] => [
    { text: `${under}${group.heading}` },
    ...group.rights.map((right) => ({ text: `${under}${INDENT}${right.optional ? `${right.name} (optional)` : right.name}`, faint: true })),
  ]);
  const more = form.leftOut.length === 0 ? [] : [{ text: "" }, { text: `${every} ${LIST.format(form.leftOut)}` }];

  return [...form.before.map(step), compare, ...summary, ...form.after.map((text, at) => step(text, form.before.length + 1 + at)), ...more];
}

/** The words of a stop that is one message: its first line says what it is, and the rest stand under it. */
function stopWords(stop: Exclude<Stop, { readonly problem: "missing_answer" | "blocked" }>, provider: Provider | undefined): string[] {
  if (stop.problem === "usage" || stop.problem === "no_provider") return [...stop.lines];

  // The data has a page to delete it at where the provider keeps it; data in a place of the person's own has none, and the words say the ways out.
  if (stop.problem === "leftover") return [stop.words, ...(stop.address === undefined ? [] : ["To reuse them with their data, rerun with --adopt. For a fresh install, delete them here first:", `${INDENT}${stop.address}`]), UNCHANGED];

  if (stop.problem === "name_held") return [stop.words, `${INDENT}${stop.address}`, UNCHANGED, `Fix: ${commandWords(stop.next)}`];

  // A name the sentence quotes, an object's in a bucket, is one token: a full stop and a lead inside it break no line.
  if (stop.problem !== "already_installed") return splitOutsideQuotes(stop.words, LEAD_BREAK);

  const owners = provider === undefined ? [] : ownerLines(stop);

  const way = stop.mend === "unread" ? [`The repair check failed: ${stop.unread}`, `Next: ${commandWords(stop.next)}`] : [`Next: ${commandWords(stop.next)}`];

  return [`${runningWords(stop.version)} is already installed at ${stop.address}${STANDING[stop.mend]}. ${UNCHANGED}.`, ...way, ...owners];
}

/**
 * Word why a command stopped before its work was done.
 *
 * @param provider - the provider the line names, when the command got as far as one
 * @returns the lines for a person, the first of which says what it is
 */
export function stopLines(stop: Stop, provider: Provider | undefined): Line[] {
  if (stop.problem === "missing_answer") return stop.missing.flatMap((one): Line[] => [{ tone: "error", text: `Missing ${one.name}` }, plain(`Fix: ${one.give}`)]);

  if (stop.problem === "blocked") return [...blockedLines(stop.blocked), { tone: "error", text: UNCHANGED }];

  return stopWords(stop, provider).map((text, at) => (at === 0 ? { tone: "error", text } : plain(text)));
}

/**
 * The JSON value of a command that stopped before its work was done.
 *
 * @param again - what runs the command that stopped again: the next step of every stop that names no other
 * @returns `ok` false, the problem's code, what a program needs of it (the answers that are missing, the install that is there and whether it needs mending, or what blocks), and what to run next
 */
export function stopValue(stop: Stop, again: Commanded): Readonly<Record<string, unknown>> {
  const said = { ok: false, problem: stop.problem, next: "next" in stop ? stop.next : again };

  if (stop.problem === "usage" || stop.problem === "no_provider") return { ...said, words: stop.lines };

  if (stop.problem === "missing_answer") return { ...said, missing: stop.missing.map((one) => one.key) };

  if (stop.problem === "blocked") return { ...said, blocked: stop.blocked };

  if (stop.problem === "leftover" || stop.problem === "name_held") return { ...said, words: stop.words, address: stop.address };

  if (stop.problem !== "already_installed") return { ...said, words: stop.words };

  const unread = stop.mend === "unread" ? { unread: stop.unread } : {};

  return { ...said, found: { version: stop.version ?? null, address: stop.address, newest: stop.newest ?? null, mend: stop.mend, ...unread } };
}

/**
 * The JSON value of a dry run or a run that worked through its rows.
 *
 * @param found - what the look for an install found, which the run went on from
 * @param answers - whether the install answered at its address once it was made; `null` for a dry run and for a run that did not wait
 * @param next - what to run after this run
 * @returns the same value for both, but for `run` and the key of each row's state: `will` in a dry run, `did` in a run. `ok` is whether the command exits with 0
 */
export function runValue(installed: Extract<Installed, { readonly ok: true }>, run: Run, found: string, answers: boolean | null, next: Next): Readonly<Record<string, unknown>> {
  return {
    ok: installed.ready && answers !== false,
    run,
    ready: installed.ready,
    found: { state: found },
    release: installed.release ?? null,
    address: installed.address ?? null,
    answers,
    token: { proof: installed.proof },
    rows: rowValues(installed.rows, run),
    blocked: installed.blocked,
    steps: installed.steps,
    next,
  };
}
