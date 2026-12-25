// A made-up provider and a bench for `poplin install` and `poplin doctor --repair`: the command runs in process against an account held in memory, and everything it printed and asked is kept.
//
// The provider is no real one: its options, its words, and its token's form are its own, so the command is proven to work through the interface alone.

import type { Login } from "../../../../core/src/auth/logins";
import type { Found, Given, Installed, Installer, Mend, Question, Reach, Read, Removable, Removal, RemovalRow, Removed, Repaired, Row, Run, Startable, Token, TokenForm, Unanswered, VariableOnly, Whole } from "../../../../core/src/install/installer";
import type { Io } from "../../../src/commands/records";
import { run } from "../../../src/commands/run";
import type { InstallEnds } from "../../../src/install/records";
import type { Pick as Choice, Screen } from "../../../src/local/screen";
import { words } from "../../commands/support/command-line";

/** A token of the made-up provider's form. */
export const TOKEN = "tok_k3f9x2ab";

/** The address of the made-up provider's form for a new token. */
export const FORM = "https://host.example.com/tokens/new?rights=chosen";

/** The address the made-up install's dashboard is at. */
export const ADDRESS = "https://poplin.example.com";

/** The rows a fresh install works through, in the order of the work. */
export const FRESH: readonly Row[] = [
  { object: "Store", state: "make", detail: "poplin-sites" },
  { object: "Records", state: "make", detail: "poplin" },
  { object: "Program", state: "make", detail: "poplin, to run 0.1.0" },
  { object: "Address", state: "leave", detail: "poplin.example.com" },
  { object: "Guard rule", state: "leave-out", detail: "needs Rules: Edit", right: "Rules: Edit", extra: "a guard rule" },
];

/** The rows a removal of a whole install works through, in the order removed. */
export const WHOLE: readonly RemovalRow[] = [
  { object: "Address", state: "remove", detail: "poplin.example.com" },
  { object: "Program", state: "remove", detail: "poplin" },
  { object: "Store", state: "remove", detail: "poplin-sites: 2 files, 15 B", count: 2, bytes: 15 },
  { object: "Records", state: "remove", detail: "poplin: 3 sites", count: 3 },
  { object: "Account token", state: "stay", detail: "delete it at Stand-In Host" },
];

/** Where the made-up provider puts an install: at a place of a name, or at none. `alias` is the name a person gave for an account that has none, which an install alone takes. */
export type Where = { readonly kind: "place"; readonly name: string; readonly account?: string; readonly alias?: string } | { readonly kind: "none"; readonly account?: string; readonly alias?: string };

/** What the made-up provider found: the token it looked with, which the command must hand back and never print. */
export interface Place {
  readonly token: Token;
}

/** What the account in memory holds, and what was done to it. */
export interface Account {
  /** What each look finds, in order; the last one stands for every look after it. */
  scenes: Found<Where, Place>[];

  /** What a run comes to, in place of the fresh rows. */
  installed: Installed | undefined;

  /** What the next runs stop for before they make anything, each once and in order: an answer of the provider's own. */
  unanswered: Unanswered<Where>[];

  /** What a run throws in place of working. */
  crash: Error | undefined;

  /** Whether the person stops the command once the install said its rows, which the install then returns as it stands. */
  stopsAfterRows?: true;

  /** Stops the command, as the person does: set by the run for the install that stops after its rows. */
  stop?: () => void;

  /** The place of each look, in order. */
  readonly finds: Where[];

  /** The work each look was for, in order. */
  readonly looks: string[];

  /** What each token a person was asked for was to be made for, in order: the work, and with which rights. */
  readonly tokensFor: string[];

  /** What each call of `install` was handed. */
  readonly runs: { readonly found: Startable<Place>; readonly where: Where; readonly login: Login; readonly run: Run }[];

  /** How many objects the runs made or changed. */
  changes: number;

  /** What a removal comes to, in place of the rows of a whole install; given the removal, so a test can refuse what was typed. */
  removed: ((removal: Removal) => Removed<Where>) | undefined;

  /** What each call of `remove` was handed. */
  readonly removals: { readonly found: Removable<Place>; readonly where: Where; readonly removal: Removal }[];

  /** What a repair comes to; one that leaves every row of the fresh install unless given. */
  repaired: Repaired<Where> | undefined;

  /** What each call of `repair` was handed. */
  readonly repairs: { readonly found: Whole<Place>; readonly where: Where; readonly mend: Mend }[];

  /**
   * A wait the host asks for, which the call waits through its reach with the line that says so; no wait unless given: in which call, for how many seconds, and whether after the rows the call said, which is before them unless said.
   * In `find` it is each look after the first, as a token that shows two accounts is looked with again at the one chosen.
   */
  rests: { readonly in: "find" | "install" | "repair" | "remove"; readonly seconds: number; readonly afterRows?: true } | undefined;
}

/** How one command line is run. */
interface Options {
  /** The environment; empty unless given. */
  readonly env?: Readonly<Record<string, string | undefined>>;

  /** Whether a person is there to ask; nobody unless said. */
  readonly asks?: boolean;

  /** What the person answers each question with, in order: a line typed, yes or no, or `undefined` for a question they end. */
  readonly typed?: readonly (string | boolean | undefined)[];

  /** What standard input holds. */
  readonly stdin?: string;

  /** The machine's `process.platform`; this machine's own unless given. */
  readonly platform?: string;

  /** The status the install's address answers each question of the wait with, in order; the last one stands for every question after it. 401, an install that is up, unless given. */
  readonly statuses?: readonly number[];

  /** How long each question of the wait takes on the clock, in milliseconds; no time unless given. */
  readonly questionMs?: number;

  /** The providers the package carries, in place of the one made-up provider. */
  readonly providers?: readonly Installer<unknown, unknown>[];

  /** Whether the terminal has a progress line; none unless said. */
  readonly progress?: boolean;

  /** Whether the person stops the command during its first wait; they do not unless said. */
  readonly stops?: boolean;

  /** Whether the terminal makes a short text that opens an address; it makes none unless said. */
  readonly links?: boolean;

  /** Whether a browser starts where the command hands it an address; it does unless said. */
  readonly opens?: boolean;

  /** Whether the person stops the command while the browser starts; they do not unless said. */
  readonly stopsAtBrowser?: boolean;

  /** What the run reaches the world through, in place of the stand-in's own: a provider's fake world, for a run through the command and the provider together; the waits stay the stand-in's. */
  readonly reach?: Pick<Reach, "fetch" | "fetchDespiteStop" | "now">;

  /** What the new install answers a request of the login offer with; no answer unless given. */
  readonly answers?: (request: Request) => Response | undefined;
}

/** What the stand-in's form for a new token asks of a person at a place. Its link chooses the one right of the account: a place's right and the optional one are each a row to tick. */
function formAt(where: Where, rights: "needed" | "every"): TokenForm {
  const optional = rights === "every" ? [{ name: "Rules: Edit", chosen: false, optional: true }] : [];
  const place = where.kind === "place" ? [{ heading: where.name, rights: [{ name: "Places: Read", chosen: false, optional: false }, ...optional] }] : [];

  return {
    link: FORM,
    before: [...(where.kind === "place" ? ["Tick: Places > Read", ...optional.map(() => "Tick: Rules > Edit"), `Place: ${where.name}`] : []), "Account: yours"],
    compare: "Press Review. It should read:",
    summary: [...place, { heading: "Whole account", rights: [{ name: "Programs: Edit", chosen: true, optional: false }] }],
    after: ["Press Make > copy the token"],
    leftOut: rights === "every" || where.kind !== "place" ? [] : ["a guard rule"],
  };
}

/**
 * What one command printed and asked, and how it exited. `shown` holds every line and every question in the order shown, each line with where it went and its tone.
 *
 * `fetched` lists what the login offer asked for, `reached` what the wait asked for, `slept` how long each rest of the wait was, `worked` what the progress line was told to show, and `opened` each address handed to the browser.
 */
export interface Ran {
  readonly code: number;
  readonly out: string[];
  readonly err: string[];
  readonly asked: string[];
  readonly shown: string[];
  readonly fetched: string[];
  readonly reached: string[];
  readonly slept: number[];
  readonly worked: string[];
  readonly opened: string[];
}

/** What a line said of the account, beside the place. */
type Said = Pick<Where, "account" | "alias">;

function placeQuestion(said: Said): Question<Where> {
  return {
    key: "where",
    name: "place",
    ask: "Your own place (example.com), or Enter for none:",
    give: "pass --place <name> or --no-place, or set POPLIN_PLACE",
    answer: (text) => readPlace(text, said),
  };
}

function readPlace(text: string, said: Said): Read<Where> {
  const extra = { ...(said.account === undefined ? {} : { account: said.account }), ...(said.alias === undefined ? {} : { alias: said.alias }) };
  if (text === "" || text === "none") return { ok: true, where: { kind: "none", ...extra } };

  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text)) return { ok: false, why: "refused", refused: `--place takes a name alone, such as example.com: ${JSON.stringify(text)}` };

  return { ok: true, where: { kind: "place", name: text, ...extra } };
}

/** Why a name for the account is refused, by one rule at the question, the option, and the variable; `undefined` for a name that is accepted. */
function aliasRefusal(alias: string): string | undefined {
  if (alias === "") return "The account needs a name";

  return alias.includes(" ") ? "The account's name is one word" : undefined;
}

/** The words of the place alone: none where the place is still open and only what was given beside it is known. */
function placePart(where: Where | Said): readonly string[] {
  if (!("kind" in where)) return [];

  return where.kind === "place" ? ["--place", where.name] : ["--no-place"];
}

/** Read the made-up provider's own options and variables: a place, none, or the question that is still open. */
function readGiven(given: Given): Read<Where, Said> {
  const [typed, alias] = [given.flags.get("account") ?? given.env.POPLIN_ACCOUNT, given.flags.get("alias") ?? given.env.POPLIN_ALIAS];
  const said = { account: typeof typed === "string" ? typed : undefined, alias: typeof alias === "string" ? alias : undefined };
  const refused = said.alias === undefined ? undefined : aliasRefusal(said.alias);
  if (refused !== undefined) return { ok: false, why: "refused", refused };

  if (given.flags.has("place") && given.flags.has("no-place")) return { ok: false, why: "refused", refused: "--place and --no-place are mutually exclusive" };

  if (given.flags.has("no-place")) return readPlace("none", said);

  const named = given.flags.get("place") ?? given.env.POPLIN_PLACE;
  // What the line gave beside the place goes with the question: a stop there repeats it, and the run that goes on asks for the place alone.
  if (typeof named !== "string" || named === "") return { ok: false, why: "open", open: [placeQuestion(said)], at: said };

  return readPlace(named, said);
}

/** The question a run asks, before it makes anything, of an account that has no name of its own: its answer is the place with the name. */
export function aliasQuestion(where: Where): Question<Where> {
  return {
    key: "alias",
    name: "account name (this account has none)",
    ask: "Name for the account (it has none):",
    give: "pass --alias <name> or set POPLIN_ALIAS",
    answer: (text) => {
      const refused = aliasRefusal(text);

      return refused === undefined ? { ok: true, where: { ...where, alias: text } } : { ok: false, why: "refused", refused };
    },
  };
}

/** The question a token that shows two accounts is asked: its answer is the place with the account chosen. */
export function accountQuestion(where: Where, ask = "Which account? 1) First  2) Second"): Question<Where> {
  return {
    key: "account",
    name: "account",
    ask,
    give: "pass --account <id> or set POPLIN_ACCOUNT",
    answer: (text) => {
      if (text !== "1" && text !== "2") return { ok: false, why: "refused", refused: "The input is not 1 or 2" };

      return { ok: true, where: { ...where, account: text === "1" ? "first" : "second" } };
    },
  };
}

/** What a run of the fresh rows comes to. */
export function installedOf(rows: readonly Row[], more: Partial<Pick<Extract<Installed, { readonly ok: true }>, "blocked" | "steps" | "ready">> = {}): Extract<Installed, { readonly ok: true }> {
  return { ok: true, rows, steps: more.steps ?? [], blocked: more.blocked ?? [], release: "0.1.0", address: ADDRESS, ready: more.ready ?? true, proof: "reads", unused: undefined };
}

/** What a repair of some rows comes to. */
export function repairedOf(rows: readonly Row[], more: Partial<Pick<Extract<Repaired<Where>, { readonly ok: true }>, "blocked" | "steps" | "ready">> = {}): Extract<Repaired<Where>, { readonly ok: true }> {
  return { ok: true, rows, steps: more.steps ?? [], blocked: more.blocked ?? [], address: ADDRESS, ready: more.ready ?? true };
}

/** An account that holds nothing of the product. */
export function emptyAccount(): Account {
  return {
    scenes: [{ state: "none", place: { token: TOKEN as Token }, notes: [] }],
    installed: undefined,
    unanswered: [],
    crash: undefined,
    finds: [],
    looks: [],
    tokensFor: [],
    runs: [],
    changes: 0,
    removed: undefined,
    removals: [],
    repaired: undefined,
    repairs: [],
    rests: undefined,
  };
}

/** What a removal of some rows comes to; the install's address is what a person types. */
export function removedOf(rows: readonly RemovalRow[], more: Partial<Pick<Extract<Removed<Where>, { readonly ok: true }>, "blocked" | "ready">> = {}): Extract<Removed<Where>, { readonly ok: true }> {
  return { ok: true, rows, blocked: more.blocked ?? [], confirm: new URL(ADDRESS).host, ready: more.ready ?? true };
}

/** The key options the stand-in refuses on the line, each with what to set instead. Its variables carry its id, so two stand-ins answer the same flag with different lines. */
function keyOptions(variable: string): VariableOnly[] {
  const fix = `Fix: set POPLIN_${variable}_KEY_ID and POPLIN_${variable}_SECRET`;
  const why = "a secret on the line lands in the shell's history";

  return [
    { flag: "--storage-key-id", work: "install", fix: `${fix}, or answer the questions` },
    { flag: "--storage-key-secret", work: "install", fix: `${fix}, or answer the questions: ${why}` },
    { flag: "--storage-key-secret", work: "repair", fix: `${fix} together, for a new key: ${why}` },
  ];
}

/**
 * The made-up provider over an account in memory.
 *
 * A dry run and a run say the same rows; only a run counts a change for each row it made or changed.
 */
export function standIn(account: Account, id = "stand-in"): Installer<Where, Place, Said> {
  const variable = id.toUpperCase().replaceAll("-", "_");
  const rested = async (reach: Reach, call: NonNullable<Account["rests"]>["in"], when: "before" | "after"): Promise<void> => {
    const { rests } = account;
    if (rests === undefined || rests.in !== call || (rests.afterRows === true) !== (when === "after") || (call === "find" && account.finds.length < 2)) return;

    await reach.sleep(rests.seconds * 1000, `Stand-In Host asked to wait. Retrying in ${rests.seconds} s`);
  };

  return {
    id,
    name: "Stand-In Host",
    about: "Installs on a place of your own or on the host's",
    options: [
      { flag: "--place", value: "<name>", about: "Your own place, such as example.com", variable: "POPLIN_PLACE" },
      { flag: "--no-place", value: null, about: "The address the host gives the account", variable: "POPLIN_PLACE=none" },
      { flag: "--account", value: "<id>", about: "Account id, if the token can access several accounts", variable: "POPLIN_ACCOUNT" },
      { flag: "--alias", value: "<name>", about: "Name to give the account, if it has none", variable: "POPLIN_ALIAS", work: "install" },
    ],
    usage: "(--place <name> | --no-place)",
    tokenHelp: { install: ["Programs: Edit", "Places: Read (--place)"], repair: ["Programs: Edit", "Places: Read (--place)"], remove: ["Programs: Edit", "Places: Read (--place)"] },
    secretVariables: [`POPLIN_${variable}_SECRET`],
    variableOnly: keyOptions(variable),
    token: (text) => (/^tok_[a-z0-9]{8}$/.test(text) ? (text as Token) : undefined),
    read: readGiven,
    placeWords: (where, work) => [
      ...placePart(where),
      ...(where.account === undefined ? [] : ["--account", where.account]),
      ...(work === "install" && where.alias !== undefined ? ["--alias", where.alias] : []),
    ],
    form: (where, work, rights) => {
      account.tokensFor.push(rights === "every" ? `${work}, every right` : work);

      return formAt(where, rights);
    },
    find: async (_token, where, reach, work) => {
      account.finds.push(where);
      account.looks.push(work);
      await rested(reach, "find", "before");
      const scene = account.scenes.length > 1 ? account.scenes.shift() : account.scenes[0];
      if (scene === undefined) throw new Error("the account has no scene");

      // A held name and a started install carry the place the command named next goes on at: the one asked, as a provider answers it where its own program says nothing more.
      return scene.state === "held" || scene.state === "started" ? { ...scene, where } : scene;
    },
    install: async (found, where, login, mode, reach, say) => {
      account.runs.push({ found, where, login, run: mode });
      if (account.crash !== undefined) throw account.crash;

      const open = account.unanswered.shift();
      if (open !== undefined) return open;

      await rested(reach, "install", "before");
      const installed = account.installed ?? installedOf(FRESH);
      if (!installed.ok) return installed;

      for (const row of installed.rows) say(row);

      if (account.stopsAfterRows === true) account.stop?.();

      await rested(reach, "install", "after");
      if (mode === "apply") account.changes += installed.rows.filter((row) => row.state === "make" || row.state === "change").length;

      return installed;
    },
    remove: async (found, where, removal, reach, say) => {
      account.removals.push({ found, where, removal });
      if (account.crash !== undefined) throw account.crash;

      await rested(reach, "remove", "before");
      const removed = account.removed?.(removal) ?? removedOf(WHOLE);
      if (!removed.ok) return removed;

      for (const row of removed.rows) say(row);

      await rested(reach, "remove", "after");
      if (removal.run === "apply") account.changes += removed.rows.filter((row) => row.state === "remove").length;

      return removed;
    },
    repair: async (found, where, mend, reach, say) => {
      account.repairs.push({ found, where, mend });
      await rested(reach, "repair", "before");
      const repaired = account.repaired ?? repairedOf(FRESH.map((row) => (row.state === "make" ? { ...row, state: "leave" } : row)));
      if (!repaired.ok) return repaired;

      for (const row of repaired.rows) say(row);

      await rested(reach, "repair", "after");
      if (mend.run === "apply") account.changes += repaired.rows.filter((row) => row.state === "make" || row.state === "change").length;

      return repaired;
    },
  };
}

/**
 * A screen that keeps what it is shown and answers from a list. A question with no answer left fails the test.
 *
 * @param links - whether it makes a short text that opens an address: one that does keeps the text with its address, and one that does not shows nothing
 */
function screenOf(ran: Ran, typed: (string | boolean | undefined)[], links: boolean): Screen {
  const answer = <Answer extends string | boolean>(question: string, kind: "string" | "boolean"): Answer | undefined => {
    ran.asked.push(question);
    ran.shown.push(`ask: ${question}`);
    if (typed.length === 0) throw new Error(`a question was asked that the test has no answer for: ${question}`);

    const next = typed.shift();
    if (next !== undefined && typeof next !== kind) throw new Error(`the answer ${JSON.stringify(next)} is not the kind the question takes: ${question}`);

    return next as Answer | undefined;
  };

  return {
    line: (tone, text) => {
      ran.out.push(text);
      ran.shown.push(`out ${tone}: ${text}`);
    },
    aside: (tone, text) => {
      ran.err.push(text);
      ran.shown.push(`err ${tone}: ${text}`);
    },
    block: (title, rows) => {
      ran.err.push(title, ...rows.map((row) => row.text));
      ran.shown.push(`block: ${title}`, ...rows.map((row) => `  ${row.faint === true ? "faint" : "row"}: ${row.text}`));
    },
    link: (text, address) => {
      if (!links) return false;

      ran.err.push(text, address);
      ran.shown.push(`link: ${text} -> ${address}`);

      return true;
    },
    ask: async (question, secret) => answer<string>(secret === undefined ? question : `${question} [secret]`, "string"),
    confirm: async (question, initial) => answer<boolean>(`${question} [${initial ? "Y/n" : "y/N"}]`, "boolean"),
    choose: async (question, picks: readonly Choice[]) => answer<string>(`${question} ${picks.map((pick) => pick.value).join("|")}`, "string"),
    working: (text) => void ran.worked.push(text),
    rest: () => undefined,
  };
}

/**
 * Run one command line against an account, through the command's own `run`.
 *
 * Every run is checked for the token in what it printed and asked before it is handed back. A request the login offer sends is kept in `fetched`, and gets no answer unless the run is given one.
 *
 * @param line - the words after `poplin`, such as `install stand-in --no-place`
 */
export async function runLine(line: string, account: Account, options: Options = {}): Promise<Ran> {
  const ran: Ran = { code: -1, out: [], err: [], asked: [], shown: [], fetched: [], reached: [], slept: [], worked: [], opened: [] };
  const typed = [...(options.typed ?? [])];
  const statuses = [...(options.statuses ?? [401])];
  const stop = new AbortController();
  account.stop = () => stop.abort();
  let clock = 0;
  const sleep = async (milliseconds: number): Promise<void> => {
    ran.slept.push(milliseconds);
    clock += milliseconds;
    if (options.stops !== true) return;

    stop.abort();

    throw new Error("the command was interrupted");
  };
  /** The stand-in's own reach: the install's address answers each question of the wait by the statuses given. */
  const ownReach: Reach = {
      // A rule in front of the install turns away a question with no token header at all, whatever a header holds, before the install answers: the stand-in has one, so the wait is seen to send a token that is none.
    fetch: async (input, init) => {
      ran.reached.push(String(input));
      clock += options.questionMs ?? 0;
      if (!new Headers(init?.headers).has("Authorization")) return new Response(null, { status: 403 });

      return new Response(null, { status: statuses.length > 1 ? statuses.shift() : statuses[0] });
    },
    fetchDespiteStop: async (input) => {
      ran.reached.push(String(input));

      return new Response(null, { status: 200 });
    },
    stopped: stop.signal,
    now: () => clock,
    sleep,
  };
  /** A reach the test gave, as the command's own ends hold one: each request stopped with the run, one made after the stop refused unsent, and the stop itself beside it. */
  const givenReach = (given: NonNullable<Options["reach"]>): Reach => ({
    fetch: async (input, init) => {
      // Every attempt is counted, the ones the stop refuses unsent among them, so a test sees what the SDK tried.
      ran.reached.push(input instanceof Request ? input.url : String(input));
      const signal = init?.signal == null ? stop.signal : AbortSignal.any([init.signal, stop.signal]);
      signal.throwIfAborted();

      return given.fetch(input, { ...init, signal });
    },
    fetchDespiteStop: given.fetchDespiteStop,
    stopped: stop.signal,
    // One clock for the command and the world it reaches: the world's, moved on by what the stand-in's waits took, so a wait the command times by its clock ends as it would.
    now: () => given.now() + clock,
    // The waits are the command's own, which the person stops as they stop the stand-in's.
    sleep,
  });
  const ends: InstallEnds = {
    providers: async () => options.providers ?? [standIn(account) as Installer<unknown, unknown>],
    screen: screenOf(ran, typed, options.links ?? false),
    input: async () => options.stdin ?? "",
    reach: options.reach === undefined ? ownReach : givenReach(options.reach),
    sleep,
  };
  const io: Io = {
    out: (text) => {
      ran.out.push(text);
      ran.shown.push(`out: ${text}`);
    },
    screen: ends.screen,
    fetch: async (input, init) => {
      ran.fetched.push(input);
      const answer = options.answers?.(new Request(input, init));
      if (answer !== undefined) return answer;

      throw new TypeError("no network in this test");
    },
    machine: { env: options.env ?? {}, platform: options.platform ?? process.platform, home: "/nowhere" },
    terminal: { asks: options.asks ?? false, progress: options.progress ?? false },
    timeoutMs: 2000,
    computer: "test-computer",
    open: async (address) => {
      ran.opened.push(address);
      // The stop comes while the command waits for the browser, not before.
      if (options.stopsAtBrowser === true) await Promise.resolve().then(() => stop.abort());

      return options.opens ?? true;
    },
    pause: async () => "over",
    stopped: stop.signal,
  };

  const code = await run(words(`poplin ${line}`), io, undefined, () => ends);
  const printed = [...ran.out, ...ran.err, ...ran.asked].join("\n");
  if (printed.includes(TOKEN)) throw new Error(`the token was printed: ${printed.replaceAll(TOKEN, "<the token>")}`);

  if (typed.length > 0) throw new Error(`answers were left over: ${JSON.stringify(typed)}`);

  return { ...ran, code };
}
