import { describe, expect, test } from "bun:test";
import fastCartesian from "fast-cartesian";

import type { Login } from "../../../core/src/auth/logins";
import type { Found, Installer, RemovalRow, Removed, Row, Run, Then, Token } from "../../../core/src/install/installer";
import { TOKEN_VARIABLE } from "../../src/install/ask";
import { BY_HAND, FOLDER_PLACEHOLDER } from "../../src/commands/install/publish-ways";
import { commandWords, FIXED, NONE, render, shellWord, STEP, stepOf, updateLine } from "../../src/install/line/command";
import type { Line, Next, Step } from "../../src/install/records";
import { optionalLines } from "../../src/install/report";
import { BEFORE_NAME, commandLineAt, spellingOf } from "../commands/support/command-line";
import { jsonOf } from "../commands/support/harness";
import { ADDRESS, type Account, emptyAccount, installedOf, type Place, removedOf, repairedOf, runLine, standIn, TOKEN, type Where } from "./support/stand-in";

/** The environment of a run whose token is in its variable. */
const HELD = { [TOKEN_VARIABLE]: TOKEN };

/** The three commands, each as a run that gives every answer; the removal as its dry run. */
const [INSTALL, UNINSTALL, REPAIR] = ["install stand-in --no-place --user you@example.com --yes", "uninstall stand-in --no-place --dry-run --yes", "doctor --repair --no-place --yes"] as const;

/** A removal that gives its proof. */
const REMOVAL = "uninstall stand-in --no-place --confirm poplin.example.com --yes";

/** The three commands, each with what it says after a provider's sentence of a stop before any change. */
const COMMANDS = [
  ["install", INSTALL, "Nothing changed."],
  ["uninstall", UNINSTALL, "Nothing changed."],
  ["doctor --repair", REPAIR, "Nothing changed."],
] as const;

/** What a provider says of a token it refuses, as one that ends its sentence with a full stop writes it and as one that does not. */
const SENTENCES = ["The host refused the token.", "The host refused the token"] as const;

/** A whole install, as a look finds it. */
const WHOLE: Found<Where, Place> = { state: "whole", place: { token: TOKEN as Token }, version: "0.1.0", address: ADDRESS, newest: "0.1.0" };

/** A held name as a look finds it, but for the command that goes on once a person acted, which each case adds. */
const HELD_NAME = { state: "held", words: "A program named poplin is in this account.", address: "https://host.example.com/programs/poplin", where: { kind: "none" } } as const;

/** An object a run could not make. */
const UNDONE: Row = { object: "Program", state: "fail", detail: "refused with status 500" };

/** An object a run makes. */
const MADE: Row = { object: "Guard rule", state: "make", detail: "bots" };

/** Three pieces left out for two optional permissions, and one left out for another reason, which keeps its own sentence. */
const LEFT_OUT: readonly Row[] = [
  { object: "Guard rule", state: "leave-out", detail: "needs Rules: Edit", right: "Rules: Edit", extra: "guard rules" },
  { object: "Flood rule", state: "leave-out", detail: "needs Rules: Edit", right: "Rules: Edit", extra: "guard rules" },
  { object: "Alert", state: "leave-out", detail: "needs Mail: Edit", right: "Mail: Edit", extra: "email alerts" },
  { object: "First user", state: "leave-out", detail: "you@example.com: not used" },
];

/** The kinds of a removal that left one behind. */
const LEFT: readonly RemovalRow[] = [
  { object: "Address", state: "remove", detail: "poplin.example.com" },
  { object: "Program", state: "fail", detail: "refused with status 500" },
];

/** The command line of each step a run can name as the next, at the made-up provider and the made-up install. */
const NEXT = {
  install: { step: "install", command: "npx poplin install stand-in --no-place" },
  repair: { step: "repair", command: "npx poplin doctor --repair --no-place" },
  uninstall: { step: "uninstall", command: "npx poplin uninstall stand-in --no-place" },
  login: { step: "login", command: `npx poplin login --server ${ADDRESS}` },
  none: { step: "none", command: null },
} as const;

function accountWith(...scenes: Found<Where, Place>[]): Account {
  return { ...emptyAccount(), scenes };
}

describe("a provider's sentence and the command's own", () => {
  // Drift: a provider ends its sentence as it likes, and each command joined it its own way. One of them printed two full stops for the provider the package carries.
  test.each(COMMANDS.flatMap(([name, line, tail]) => SENTENCES.map((words) => [name, words, line, tail] as const)))("poplin %s joins %j to its own words with one full stop", async (_name, words, line, tail) => {
    const ran = await runLine(line, accountWith({ state: "refused", why: "token", words }), { env: HELD });

    expect([ran.code, ran.err]).toEqual([1, [`The host refused the token. ${tail}`]]);
  });
});

// Drift: a provider's sentence that quoted an object named `poplin/a//Readme. Next: poplin list` was broken at the full stop before `Next:`, and the second line began inside the quotes, rewritten as a step.
test("a name a provider's sentence quotes is one token: no full stop inside it breaks the line, and no command inside it is rewritten", async () => {
  const words = 'The folder holds an object the install did not write. The object: "poplin/a//Readme. Next: poplin list".';
  const said = await runLine(INSTALL, { ...emptyAccount(), scenes: [{ state: "refused", why: "token", words }] }, { env: HELD });

  expect(said.err).toEqual([`${words} Nothing changed.`]);
});

// Drift: a run with nobody to ask stops with exit 2 for the answer of where, so a next step without the place the run knew cannot be run as it is written. Each table below holds for both kinds of install.
describe.each(["--no-place", "--place example.com"])("the next step, in the one JSON value, of a line with %s", (place) => {
  const undone = installedOf([UNDONE], { ready: false });
  const placed = (text: string): string => text.replace("--no-place", place);

  // Drift: a person reads the next step in the last line, and `--json` prints no line. Without the key an agent runs a second command to learn what the first one already knew.
  test.each([
    ["an install's dry run that is ready", `${INSTALL} --dry-run`, emptyAccount(), 0, NEXT.install],
    ["an install that is made", `${INSTALL} --no-wait`, emptyAccount(), 0, NEXT.login],
    ["an install that left a piece undone, and is not set yet", INSTALL, { ...emptyAccount(), installed: undone }, 1, NEXT.install],
    ["an install that left a piece undone, and is set", INSTALL, { ...accountWith({ state: "none", place: WHOLE.place, notes: [] }, WHOLE), installed: undone }, 1, NEXT.repair],
    ["an install that met a name held by a stranger", INSTALL, accountWith({ ...HELD_NAME, after: "again" }), 1, NEXT.install],
    ["an install that met an install of its own that a repair takes once it is whole", INSTALL, accountWith({ ...HELD_NAME, after: "repair" }), 1, NEXT.repair],
    ["a removal that met an install that was never set, which an install goes on from", REMOVAL, accountWith({ ...HELD_NAME, after: "install" }), 1, NEXT.install],
    ["a removal that met a name held by a stranger", REMOVAL, accountWith({ ...HELD_NAME, after: "again" }), 1, NEXT.uninstall],
    ["an install the token is refused for", INSTALL, accountWith({ state: "refused", why: "token", words: "The host refused the token." }), 1, NEXT.install],
    ["a repair's dry run that would change something", `${REPAIR} --dry-run`, { ...accountWith(WHOLE), repaired: repairedOf([MADE]) }, 0, NEXT.repair],
    ["a repair's dry run that would change nothing", `${REPAIR} --dry-run`, accountWith(WHOLE), 0, NEXT.login],
    ["a repair that mended", REPAIR, { ...accountWith(WHOLE), repaired: repairedOf([MADE]) }, 0, NEXT.login],
    ["a repair that left a piece undone", REPAIR, { ...accountWith(WHOLE), repaired: repairedOf([UNDONE], { ready: false }) }, 1, NEXT.repair],
    ["a repair where no install is", REPAIR, emptyAccount(), 1, NEXT.install],
    ["a removal's dry run", UNINSTALL, accountWith(WHOLE), 0, NEXT.uninstall],
    ["a removal that is done", REMOVAL, accountWith(WHOLE), 0, NEXT.none],
    ["a removal that left a kind", REMOVAL, { ...accountWith(WHOLE), removed: () => removedOf(LEFT, { ready: false }) }, 1, NEXT.uninstall],
    ["a removal where no install is", REMOVAL, { ...emptyAccount(), removed: () => removedOf([]) }, 1, NEXT.none],
  ] as const)("%s names it", async (_name, line, account, code, next) => {
    const ran = await runLine(`${placed(line)} --json`, account, { env: HELD });

    expect([ran.code, jsonOf(ran).next]).toEqual([code, next.command === null ? next : { ...next, command: placed(next.command) }]);
  });
});

describe("a place the run was told is the wrong one, in the next step", () => {
  const [install, removal, repair] = [INSTALL, REMOVAL, REPAIR].map((line) => line.replace("--no-place", "--place example.com"));

  // Drift: a stop that says the install is at another place than the line named would send whoever follows `next` back to the wrong place, where the same stop waits: the step carries the place the provider gave, for a whole install too.
  test.each([
    ["an install", install, accountWith({ state: "refused", why: "other_place", words: "An install was started here without a place: give --no-place.", where: { kind: "none" } }), "npx poplin install stand-in --no-place"],
    ["a removal", removal, { ...accountWith(WHOLE), removed: (): Removed<Where> => ({ ok: false, why: "other_place", words: "The install here has no place: give --no-place.", where: { kind: "none" } }) }, "npx poplin uninstall stand-in --no-place"],
    ["a repair", repair, { ...accountWith(WHOLE), repaired: { ok: false, why: "elsewhere", words: "The install here has no place: give --no-place.", where: { kind: "none" } } }, "npx poplin doctor --repair --no-place"],
  ] as const)("%s that is told the install is at another place names the command at the place the provider gave", async (_name, line, account, command) => {
    const ran = await runLine(`${line} --json`, account, { env: HELD });

    expect([ran.code, jsonOf(ran).problem, (jsonOf(ran).next as { readonly command: string }).command]).toEqual([1, "other_place", command]);
  });
});

describe("a place given at its question, in the next step", () => {
  // Drift: the place a person typed is known as much as one the line gave. A stop at the question after it that forgot the answer names a command that asks for it again, with nobody there to ask.
  test.each([
    ["install stand-in", "npx poplin install stand-in --place example.com"],
    ["doctor --repair", "npx poplin doctor --repair --place example.com"],
    ["uninstall stand-in", "npx poplin uninstall stand-in --place example.com"],
  ])("poplin %s that is ended at the question after the place names the command at that place", async (line, command) => {
    const ran = await runLine(`${line} --json`, emptyAccount(), { asks: true, typed: ["example.com", undefined] });

    expect([ran.code, jsonOf(ran).problem, (jsonOf(ran).next as { readonly command: string }).command]).toEqual([1, "stopped", command]);
  });
});

describe.each(["--no-place", "--place example.com"])("a careful choice of the line, in the next step, of a line with %s", (place) => {
  const placed = (text: string): string => text.replace("--no-place", place);
  const refused = accountWith({ state: "refused", why: "token", words: "The host refused the token." });
  const half = { ...accountWith(WHOLE), removed: () => removedOf(LEFT, { ready: false }) };

  // Drift: a line without `--keep-data` removes the sites' files and the database, and one without `--dry-run` changes the account. A next step that dropped either sends whoever follows it past what the line before asked for.
  test.each([
    ["a removal that keeps the data and left a kind", `${REMOVAL} --keep-data`, half, 1, "npx poplin uninstall stand-in --no-place --keep-data"],
    ["a removal that keeps the data and is refused its token", `${REMOVAL} --keep-data`, refused, 1, "npx poplin uninstall stand-in --no-place --keep-data"],
    ["a removal that keeps the data and names its token twice, a stop that comes while the line is read", "uninstall stand-in --no-place --keep-data --yes --token-stdin", accountWith(WHOLE), 2, "npx poplin uninstall stand-in --no-place --keep-data"],
    ["a removal's dry run that keeps the data and is ready, which the run follows", `${UNINSTALL} --keep-data`, accountWith(WHOLE), 0, "npx poplin uninstall stand-in --no-place --keep-data"],
    ["a removal's dry run that keeps the data and is refused its token", `${UNINSTALL} --keep-data`, refused, 1, "npx poplin uninstall stand-in --no-place --keep-data --dry-run"],
    ["a removal's dry run that is not ready", UNINSTALL, half, 1, "npx poplin uninstall stand-in --no-place --dry-run"],
    ["an install's dry run that is refused its token", `${INSTALL} --dry-run`, refused, 1, "npx poplin install stand-in --no-place --dry-run"],
    ["a repair's dry run that is refused its token", `${REPAIR} --dry-run`, refused, 1, "npx poplin doctor --repair --no-place --dry-run"],
    ["a repair's dry run that is not ready", `${REPAIR} --dry-run`, { ...accountWith(WHOLE), repaired: repairedOf([UNDONE], { ready: false }) }, 1, "npx poplin doctor --repair --no-place --dry-run"],
    ["an install told to adopt that is refused its token: the consent is given anew, as the proof of a removal is", `${INSTALL} --adopt`, refused, 1, "npx poplin install stand-in --no-place"],
  ] as const)("%s names it", async (_name, line, account, code, command) => {
    const ran = await runLine(`${placed(line)} --json`, account, { env: HELD });

    expect([ran.code, (jsonOf(ran).next as { readonly command: string }).command]).toEqual([code, placed(command)]);
  });

  // Drift: the sentence a person reads and the value a program reads name the next step from one list, so the sentence cannot leave out what the value carries.
  test("a removal that keeps the data and left a kind tells a person to rerun it with --keep-data", async () => {
    const ran = await runLine(placed(`${REMOVAL} --keep-data`), half, { env: HELD });

    expect([ran.code, ran.out.slice(-2)]).toEqual([1, ["The run is incomplete: 1 resource type removed, 1 failed", "Next: rerun this command with --keep-data"]]);
  });
});

describe("a piece the run never reached", () => {
  // Drift: a provider gives such a row no words, so the line said `skipped` and a name and nothing of why, or said that a row stopped the run while later rows still ran. The value a program reads keeps the empty detail.
  test("says on the screen that it was not attempted, and that an earlier row was blocked or failed only where one was, and keeps its empty detail in the JSON value", async () => {
    const rows: Row[] = [
      { object: "Jobs", state: "not-run", detail: "" },
      { object: "Login", state: "block", detail: "refused with status 403", right: "Logins: Edit" },
      { object: "Jobs", state: "not-run", detail: "" },
    ];
    const stopped = await runLine(INSTALL, { ...emptyAccount(), installed: installedOf(rows, { ready: false }) }, { env: HELD });
    const account = { ...emptyAccount(), installed: installedOf([{ object: "Jobs", state: "not-run", detail: "" }], { ready: false }) };
    const ran = await runLine(INSTALL, account, { env: HELD });
    const json = await runLine(`${INSTALL} --json`, account, { env: HELD });

    expect(stopped.out.filter((line) => line.startsWith("skipped")).map((line) => line.split(/ {2,}/)[2])).toEqual(["not attempted", "not attempted after a blocked or failed row"]);
    expect(ran.out.filter((line) => line.startsWith("skipped"))).toEqual(["skipped    Jobs                  not attempted"]);
    expect(jsonOf(json).rows).toEqual([{ object: "Jobs", did: "not-run", detail: "" }]);
  });
});

describe("the rows a run left out for an optional permission", () => {
  const undone = installedOf([...LEFT_OUT, UNDONE], { ready: false });
  const said = (skipped: string): string => `3 optional rows ${skipped}: guard rules and email alerts. They need 2 permissions the account token lacks: add them`;
  const row = /^(would skip|skipped|would create|failed) {2}/;
  const incomplete = ["The run is incomplete: 1 failed", "Next: rerun this command", "The account token was not stored"];

  // Drift: each such row named `npx poplin doctor --repair` as its fix, after every run. After a dry run no install is set, and the repair stops at `This account has no install`.
  // A dry run makes nothing however often it is run, so its line names no command to run again.
  test.each([
    ["an install's dry run, which the run makes them after", `${INSTALL} --dry-run`, { ...emptyAccount(), installed: installedOf(LEFT_OUT) }, [`${said("would be skipped")} before the run`]],
    ["an install's dry run that is not ready", `${INSTALL} --dry-run`, { ...emptyAccount(), installed: undone }, [`${said("would be skipped")} before the run`]],
    ["an install that was made, which only the repair changes from then on", `${INSTALL} --no-wait`, { ...emptyAccount(), installed: installedOf(LEFT_OUT) }, [`${said("skipped")}, then run:`, `  ${NEXT.repair.command}`]],
    ["a repair", REPAIR, { ...accountWith(WHOLE), repaired: repairedOf(LEFT_OUT) }, [`${said("skipped")}, then rerun this command`]],
    ["a repair's dry run", `${REPAIR} --dry-run`, { ...accountWith(WHOLE), repaired: repairedOf([...LEFT_OUT, MADE]) }, [`${said("would be skipped")} before the run`]],
  ] as const)("%s, says once under its rows what they are and what to do for them, and counts no row left out for another reason", async (_name, line, account, lines) => {
    const ran = await runLine(line, account, { env: HELD });
    const at = ran.out.findIndex((text) => text.includes("optional row"));

    expect([row.test(ran.out[at - 1] ?? ""), ran.out.slice(at, at + lines.length)]).toEqual([true, [...lines]]);
    expect(ran.out.filter((text) => text.includes("optional row"))).toHaveLength(1);
  });

  // Drift: a run whose later lines name what goes on named the same command under its optional rows too. The line now points at that step: every line after it is held here, so the step is named, and named once.
  test.each([
    ["an install that left a piece undone", INSTALL, { ...emptyAccount(), installed: undone }, incomplete],
    [
      "an install that did not use its first login",
      `${INSTALL} --no-wait`,
      { ...emptyAccount(), installed: { ...installedOf(LEFT_OUT), unused: "new@example.com" as Login } },
      ["poplin 0.1.0 is installed", `Dashboard: ${ADDRESS}`, "The account token was not stored", `Add new@example.com as a user: ${NEXT.repair.command} --add-user new@example.com`],
    ],
    ["a repair that left a piece undone", REPAIR, { ...accountWith(WHOLE), repaired: repairedOf([...LEFT_OUT, UNDONE], { ready: false }) }, incomplete],
  ] as const)("%s, points its optional rows at the next step, which one later line names", async (_name, line, account, after) => {
    const ran = await runLine(line, account, { env: HELD });
    const at = ran.out.findIndex((text) => text.includes("optional row"));

    expect([ran.out[at], ran.out.slice(at + 1)]).toEqual([`${said("skipped")} before the next step`, [...after]]);
  });

  // Drift: a line that counts would say `1 permissions` of two rows that need one, and one whose provider gives no words of what its pieces are would end in a colon and nothing.
  test.each<[string, readonly Row[], string]>([
    ["two rows of one permission", LEFT_OUT.slice(0, 2), "2 optional rows skipped: guard rules. They need a permission the account token lacks: add it, then rerun this command"],
    ["a row whose provider says nothing of what it is", [{ object: "Alert", state: "leave-out", detail: "needs Mail: Edit", right: "Mail: Edit" }], "1 optional row skipped. It needs a permission the account token lacks: add it, then rerun this command"],
  ])("words %s by what it counts and what it was given", (_name, rows, line) => {
    expect(optionalLines(rows, "again")).toEqual([{ tone: "note", text: line }]);
  });
});

// Drift: a command a run prints was built in one place for one stop, and another stop, row, or ending built its own: each lost a choice of the line in turn, the place, the account, the user, the dry run, or the poplin that goes on.
// Every scene a run can meet, under every choice of a line and every package it can run in, with and without --json: each command the run prints or values is the one writer's rendering of the line,
// and nothing else that looks like one of poplin's commands is printed. Each cell first shows it reached its scene, so a cell that stopped earlier cannot pass on a step that happens to agree.
describe("every command a run prints is the one writer's rendering of the line", () => {
  /** The provider, as the one writer names it in a command. */
  const PROVIDER = standIn(emptyAccount());

  /** The program's name as a printed command writes it, by whichever poplin runs it, a longer name such as `my-poplin` aside, a version after it; with `npx` before it a command by itself, else by the words after. */
  const SPELLING = spellingOf("@[\\w.-]+");

  /** A command's words as a pattern that finds them alone, poplin's own: nothing of a name before them. */
  function startsOf(command: string): RegExp {
    return new RegExp(`${BEFORE_NAME}${RegExp.escape(command)}`, "g");
  }

  /** The words of a step that is a command; none for the end with nothing left to run. */
  const commanded = (step: Next): string[] => (step.step === "none" ? [] : [commandWords(step)]);

  /** The commands of poplin's a text holds, by the guards' one rule: each as the program and what follows it. */
  function commandsIn(text: string): string[] {
    return [...text.matchAll(SPELLING)].flatMap((match) => (commandLineAt(text, match) ? [text.slice(match.index)] : []));
  }

  /** The three commands a line of the family runs. */
  type Command = "install" | "repair" | "uninstall";

  /** The place of a line: given as none or as a name, or left open, which a run that asks nothing stops for. */
  type Spot = "none" | "example.com" | "open";

  /** The user a repair's line lets in: none, a plain email on Linux, which a shell reads as one word, or one with a quote on Windows, where no shell can be given it, which the line then says to append. */
  type User = "none" | "plain" | "windows";

  /** The package a line runs in: one provider, which a line that names none is sent on to; two, where the word stands for the one to fill in; or none, where the build says so. */
  type Package = "one provider" | "two providers" | "no provider in the build";

  /** The choices a line may make, each switch on its own, which every command it prints keeps. */
  interface Choices {
    readonly place: Spot;
    readonly account: boolean;
    readonly dryRun: boolean;
    readonly keepData: boolean;
    readonly update: boolean;
    readonly user: User;
    readonly providers: Package;
  }

  /**
   * The commands a run prints: the one step its JSON value names; the others its lines carry; `lines`, the commands the terminal must carry whole, the step and the others unless said, none for an ending that names no command;
   * and `fixed`, the commands of a logged-in computer a line prints beside them, which take no choice.
   */
  interface Printed {
    readonly next: Next;
    readonly also?: readonly Next[];
    readonly lines?: readonly Next[];
    readonly fixed?: readonly string[];
  }

  /** What a run's ending is seen by: its exit code, which both runs give, how many objects the run changed or would, and the sentence the terminal prints of it. */
  interface Said {
    readonly code: number;
    readonly changes: number;
    readonly said: string;
  }

  /** An ending in each mode, by the line's choices: two endings that name one step are told apart by what each is seen by. */
  type Ending = (c: Choices) => Readonly<Record<Run, Said>>;

  /**
   * One scene a run of a command meets: the account as the look finds it, the stop or the ending it comes to (`reached`: the problem of the stop, or `run` for an ending, with `ending` saying what each mode's is seen by),
   * and the steps the run prints from the line. `kind` says how far the line gets: `look` reaches the account, so an open place stops it before; `stray` is an option of another command, refused once the place was read;
   * `unnamed` is a line with no provider named. `words` are added to the line; `wait` keeps an install's wait for its address, which the lines of the family otherwise skip.
   */
  interface Scene {
    readonly name: string;
    readonly command: Command;
    readonly kind: "look" | "stray" | "unnamed";
    readonly reached: string;
    readonly ending?: Ending;
    readonly account: (c: Choices) => Account;
    readonly words?: string;
    readonly wait?: true;
    readonly steps: (line: Line, c: Choices) => Printed;
  }

  const USERS = { none: { login: "you@example.com" as Login, platform: "linux" }, plain: { login: "new@example.com" as Login, platform: "linux" }, windows: { login: "o'brien@example.com" as Login, platform: "win32" } } as const;
  const held = { state: "held", words: "A program named poplin is in this account.", address: "https://host.example.com/programs/poplin", after: "repair", where: { kind: "none" } } as const;
  const elsewhere = { state: "refused", why: "other_place", words: "An install was started here for another place.", where: { kind: "place", name: "example.com" } } as const;
  const newer = { what: "newer_release", words: "This release requires a newer CLI: the newest poplin's install goes on from here", address: "https://host.example.com/releases" } as const;
  const ways = [
    { step: "repair", poplin: { version: "0.1.0" }, update: false, words: "As it is" },
    { step: "repair", poplin: "this", update: true, words: "Updated" },
  ] as const;
  const newest: Row = { object: "Records", state: "block", detail: "the records are of another poplin", after: { step: "repair", poplin: "newest", update: true } };
  const blockedRow: RemovalRow = { object: "Store", state: "block", detail: "the token lacks Store: Edit" };
  const at = { place: { token: TOKEN as Token }, notes: [] } as const;
  const scene = (found: Found<Where, Place>, more: Partial<Account> = {}): (() => Account) => () => ({ ...emptyAccount(), scenes: [found], ...more });
  const made = (more: Partial<Account> = {}): (() => Account) => () => ({ ...emptyAccount(), ...more });
  const CREATES = "A run would create 1 resource";
  const INSTALLED = "poplin 0.1.0 is installed";
  /** An ending whose dry run would create the one resource, seen in a run by `said`, with the code a run exits with. */
  const creating = (said: string, code = 0): Ending => () => ({ apply: { code, changes: 1, said }, "dry-run": { code: 0, changes: 1, said: CREATES } });
  /** An ending with nothing changed, seen by one sentence in a run and another in a dry run, with the code both exit with. */
  const still = (code: number, said: string, would: string): Ending => () => ({ apply: { code, changes: 0, said }, "dry-run": { code, changes: 0, said: would } });
  const repaired = (why: "elsewhere"): Partial<Account> => ({ repaired: { ok: false, why, words: "The install answers at another place.", where: elsewhere.where } });
  const install = (line: Line, step: Partial<Extract<Step, { readonly kind: "install" }>> = {}): Next => render({ kind: "install", ...step }, line);
  const repair = (line: Line, poplin?: Then["poplin"]): Next => render({ kind: "repair", poplin }, line);
  const uninstall = (line: Line): Next => render(STEP.uninstall, line);
  const login = (line: Line): Next => render({ kind: "login", address: ADDRESS }, line);
  const owners = [FIXED.check, FIXED.update];

  const SCENES: readonly Scene[] = [
    { name: "install, a held name", command: "install", kind: "look", reached: "name_held", account: scene(held), steps: (line) => ({ next: repair(line) }) },
    {
      name: "install, already installed",
      command: "install",
      kind: "look",
      reached: "already_installed",
      account: scene(WHOLE, { repaired: repairedOf([MADE]) }),
      steps: (line) => ({ next: repair(line), also: [uninstall(line)], fixed: owners }),
    },
    // The check is the repair's own dry run, whatever the line's; the removal is the line's, both at the install's own place.
    {
      name: "install, already installed at another place",
      command: "install",
      kind: "look",
      reached: "already_installed",
      account: scene(WHOLE, repaired("elsewhere")),
      steps: (line) => ({ next: repair({ ...line, dryRun: true, at: elsewhere.where }), also: [uninstall({ ...line, at: elsewhere.where })], fixed: owners }),
    },
    {
      name: "install, a newer release",
      command: "install",
      kind: "look",
      reached: "run",
      ending: () => ({ apply: { code: 1, changes: 1, said: "The run is incomplete" }, "dry-run": { code: 1, changes: 1, said: "A run would be incomplete until the steps above are done" } }),
      account: made({ installed: installedOf([MADE], { blocked: [newer], ready: false }) }),
      steps: (line) => ({ next: install(line, { poplin: "newest" }) }),
    },
    { name: "install, another place", command: "install", kind: "look", reached: "other_place", account: scene(elsewhere), steps: (line) => ({ next: install({ ...line, at: elsewhere.where }) }) },
    // A run that is ready: a dry run names the run, a run names the login, which the line declines, so the ending names it.
    {
      name: "install, a run that is ready",
      command: "install",
      kind: "look",
      reached: "run",
      ending: creating(INSTALLED),
      account: made({ installed: installedOf([MADE]) }),
      steps: (line) => (line.dryRun ? { next: install({ ...line, dryRun: false }), lines: [] } : { next: login(line), lines: [login(line)] }),
    },
    {
      name: "install, a run that did not use the first user",
      command: "install",
      kind: "look",
      reached: "run",
      ending: (c) => creating(`Add ${USERS[c.user].login} as a user`)(c),
      account: (c) => ({ ...emptyAccount(), installed: { ...installedOf([MADE]), unused: USERS[c.user].login } }),
      steps: (line, c) => (line.dryRun ? { next: install({ ...line, dryRun: false }), lines: [] } : { next: repair({ ...line, user: USERS[c.user].login }) }),
    },
    {
      name: "install, a run with a row left out for a permission",
      command: "install",
      kind: "look",
      reached: "run",
      ending: () => ({ apply: { code: 0, changes: 1, said: "1 optional row skipped: guard rules" }, "dry-run": { code: 0, changes: 1, said: `${CREATES} and skip 1` } }),
      account: made({ installed: installedOf([MADE, ...LEFT_OUT.slice(0, 1)]) }),
      steps: (line) => (line.dryRun ? { next: install({ ...line, dryRun: false }), lines: [] } : { next: login(line), also: [repair(line)], lines: [login(line), repair(line)] }),
    },
    {
      name: "install, an install whose address stays silent",
      command: "install",
      kind: "look",
      reached: "run",
      ending: creating(`${INSTALLED}, but its URL does not respond yet`, 1),
      wait: true,
      account: made({ installed: installedOf([MADE]) }),
      steps: (line) => (line.dryRun ? { next: install({ ...line, dryRun: false }), lines: [] } : { next: login(line), also: [repair(line)], lines: [login(line), repair(line)] }),
    },
    {
      name: "install, an install whose program states no release",
      command: "install",
      kind: "look",
      reached: "run",
      ending: creating("poplin is installed. Its version is unknown"),
      account: made({ installed: { ...installedOf([MADE]), release: undefined } }),
      steps: (line) => (line.dryRun ? { next: install({ ...line, dryRun: false }), lines: [] } : { next: login(line), lines: [login(line)], fixed: [updateLine(ADDRESS)] }),
    },
    { name: "install, a stray --repair", command: "install", kind: "stray", reached: "usage", account: emptyAccount, words: "--repair", steps: (line) => ({ next: install(line), lines: [repair(line)] }) },
    { name: "install, a stray --force", command: "install", kind: "stray", reached: "usage", account: emptyAccount, words: "--force", steps: (line) => ({ next: install(line), lines: [uninstall(line)] }) },
    { name: "install, a stray --remove", command: "install", kind: "stray", reached: "usage", account: emptyAccount, words: "--remove", steps: (line) => ({ next: install(line), lines: [uninstall(line)] }) },
    { name: "install, no provider named", command: "install", kind: "unnamed", reached: "missing_answer", account: emptyAccount, steps: (line) => ({ next: install(line) }) },
    { name: "repair, nothing", command: "repair", kind: "look", reached: "no_install", account: scene({ state: "none", ...at }), steps: (line) => ({ next: install(line) }) },
    {
      name: "repair, data left behind",
      command: "repair",
      kind: "look",
      reached: "no_install",
      account: scene({ state: "leftover", ...at, words: "Records named poplin are in this account." }),
      steps: (line) => ({ next: install(line, { wording: "repair" }), also: [install(line, { adopt: true, wording: "repair" })], lines: [install(line, { adopt: true, wording: "repair" })] }),
    },
    { name: "repair, a started install", command: "repair", kind: "look", reached: "unfinished", account: scene({ state: "started", ...at, where: { kind: "none" } }), steps: (line) => ({ next: install(line) }) },
    { name: "repair, a held name", command: "repair", kind: "look", reached: "name_held", account: scene(held), steps: (line) => ({ next: repair(line) }) },
    { name: "repair, an install started for another place", command: "repair", kind: "look", reached: "unfinished", account: scene(elsewhere), steps: (line) => ({ next: install({ ...line, at: elsewhere.where }) }) },
    {
      name: "repair, records of another version",
      command: "repair",
      kind: "look",
      reached: "another_version",
      account: scene(WHOLE, { repaired: { ok: false, why: "another", words: "The host says why." } }),
      steps: (line) => ({ next: repair(line, "newest") }),
    },
    {
      name: "repair, an install that is behind",
      command: "repair",
      kind: "look",
      reached: "another_version",
      account: scene(WHOLE, { repaired: { ok: false, why: "behind", words: "The install is behind.", ways: [...ways] } }),
      steps: (line) => ({ next: repair({ ...line, update: true }), also: [repair({ ...line, update: false }, { version: "0.1.0" })] }),
    },
    { name: "repair, an install that answers at another place", command: "repair", kind: "look", reached: "other_place", account: scene(WHOLE, repaired("elsewhere")), steps: (line) => ({ next: repair({ ...line, at: elsewhere.where }) }) },
    {
      name: "repair, a row only the newest poplin goes on from",
      command: "repair",
      kind: "look",
      reached: "run",
      ending: still(1, "The run is incomplete: 1 blocked", "A run would be incomplete: 1 blocked"),
      account: scene(WHOLE, { repaired: repairedOf([newest], { ready: false }) }),
      steps: (line) => ({ next: repair({ ...line, update: true }, "newest") }),
    },
    // A repair that mends: a dry run names the run, a run names the login, which its lines leave to the dashboard's line.
    {
      name: "repair, a repair that mends",
      command: "repair",
      kind: "look",
      reached: "run",
      ending: creating("The repair is complete"),
      account: scene(WHOLE, { repaired: repairedOf([MADE]) }),
      steps: (line) => (line.dryRun ? { next: repair({ ...line, dryRun: false }), lines: [] } : { next: login(line), lines: [] }),
    },
    {
      name: "repair, nothing to mend",
      command: "repair",
      kind: "look",
      reached: "run",
      ending: still(0, "The install needs no repair", "The install needs no repair"),
      account: scene(WHOLE, { repaired: repairedOf([]) }),
      steps: (line) => ({ next: login(line), lines: [] }),
    },
    { name: "repair, a stray --remove", command: "repair", kind: "stray", reached: "usage", account: emptyAccount, words: "--remove", steps: (line) => ({ next: repair(line), lines: [uninstall(line)] }) },
    { name: "repair, no provider named", command: "repair", kind: "unnamed", reached: "missing_answer", account: emptyAccount, steps: (line) => ({ next: repair(line) }) },
    { name: "uninstall, a held name", command: "uninstall", kind: "look", reached: "name_held", account: scene(held), steps: (line) => ({ next: repair(line) }) },
    { name: "uninstall, another place", command: "uninstall", kind: "look", reached: "other_place", account: scene(elsewhere), steps: (line) => ({ next: uninstall({ ...line, at: elsewhere.where }) }) },
    {
      name: "uninstall, a removal that finds the install at another place",
      command: "uninstall",
      kind: "look",
      reached: "other_place",
      account: scene(WHOLE, { removed: (): Removed<Where> => ({ ok: false, why: "other_place", words: "The install answers elsewhere. Nothing changed.", where: elsewhere.where }) }),
      steps: (line) => ({ next: uninstall({ ...line, at: elsewhere.where }) }),
    },
    {
      name: "uninstall, a word that is not the plan's",
      command: "uninstall",
      kind: "look",
      reached: "not_confirmed",
      account: scene(WHOLE, { removed: () => ({ ok: false, why: "not_confirmed", words: "The confirmation does not match. Nothing changed." }) }),
      words: "--confirm wrong",
      steps: (line) => ({ next: uninstall(line), lines: [] }),
    },
    // A removal that goes through: a dry run names the run, a run names nothing more; both name the logout of each machine, a fixed command.
    {
      name: "uninstall, a removal that goes through",
      command: "uninstall",
      kind: "look",
      reached: "run",
      ending: () => ({ apply: { code: 0, changes: 1, said: "The install is removed: 1 resource type removed" }, "dry-run": { code: 0, changes: 1, said: "A run would remove 1 resource type" } }),
      account: scene(WHOLE, { removed: () => removedOf(LEFT.slice(0, 1)) }),
      steps: (line) => (line.dryRun ? { next: uninstall({ ...line, dryRun: false }), lines: [], fixed: [FIXED.logout] } : { next: NONE, lines: [], fixed: [FIXED.logout] }),
    },
    {
      name: "uninstall, a removal that is blocked",
      command: "uninstall",
      kind: "look",
      reached: "run",
      ending: still(1, "The run is incomplete: 0 resource types removed, 1 blocked", "A run would be incomplete: 1 blocked"),
      account: scene(WHOLE, { removed: () => removedOf([blockedRow], { ready: false, blocked: [{ what: "right_lacking", right: "Store: Edit", words: "The token lacks Store: Edit", address: "https://host.example.com/tokens" }] }) }),
      steps: (line) => ({ next: uninstall(line), lines: [] }),
    },
    { name: "uninstall, no provider named", command: "uninstall", kind: "unnamed", reached: "missing_answer", account: emptyAccount, steps: (line) => ({ next: uninstall(line) }) },
  ];

  /** Every choice of a line, crossed: each switch on its own, so the dry run meets the update and the data kept. */
  const CHOICES: readonly Choices[] = fastCartesian([
    ["none", "example.com", "open"] as const,
    [false, true] as const,
    [false, true] as const,
    [false, true] as const,
    [false, true] as const,
    ["none", "plain", "windows"] as const,
    ["one provider", "two providers", "no provider in the build"] as const,
  ]).map(([place, account, dryRun, keepData, update, user, providers]): Choices => ({ place, account, dryRun, keepData, update, user, providers }));

  /**
   * Why a cell is impossible by construction, or nothing where it runs: a removal takes no user, where an install's `--user` is its first and a repair's `--add-user` the one it lets in; the data kept is a removal's choice,
   * and the update a repair's; a line that names no provider has none of the provider's options, so its place stays open and it chooses no account; a dry run takes no proof, so the word that is not the plan's meets no dry run.
   */
  function skipped(scene: Scene, c: Choices): string | undefined {
    const reasons: readonly (readonly [boolean, string])[] = [
      [c.user !== "none" && scene.command === "uninstall", "a removal takes no user"],
      [c.keepData && scene.command !== "uninstall", "the data kept is a removal's choice"],
      [c.update && scene.command !== "repair", "the update is a repair's choice"],
      [scene.kind === "unnamed" && (c.place !== "open" || c.account), "a line that names no provider has none of the provider's options"],
      [scene.words === "--confirm wrong" && c.dryRun, "a dry run takes no proof"],
    ];

    return reasons.find(([holds]) => holds)?.[1];
  }

  /** The words of a line's choices: the place and the account as the stand-in takes them, then each switch, then the user a repair lets in, then the scene's own words. */
  function wordsOf(scene: Scene, c: Choices): string {
    const place = { none: ["--no-place"], "example.com": ["--place", "example.com"], open: [] }[c.place];
    const user = c.user === "none" || scene.command !== "repair" ? [] : ["--add-user", shellWord(USERS[c.user].login)];
    const switches = [...(c.dryRun ? ["--dry-run"] : []), ...(c.keepData ? ["--keep-data"] : []), ...(c.update ? ["--update"] : [])];

    return [...place, ...(c.account ? ["--account", "first"] : []), ...switches, ...user, ...(scene.words === undefined ? [] : [scene.words])].join(" ");
  }

  /**
   * The line of a scene under the choices, as typed after `poplin`: the provider's word where the line names one, which a repair's does only where the package carries two; an install's first user is the line's user,
   * and it waits only where the scene says.
   */
  function lineOf(scene: Scene, c: Choices): string {
    const named = scene.kind !== "unnamed";
    const provider = named && (scene.command !== "repair" || c.providers === "two providers") ? " stand-in" : "";
    const words = wordsOf(scene, c);
    const wait = c.dryRun || scene.wait === true ? "" : " --no-wait";
    if (scene.command === "install") return `install${provider} ${words} --user ${shellWord(USERS[c.user].login)}${wait} --yes`.replace("  ", " ");

    return `${scene.command === "repair" ? "doctor --repair" : "uninstall"}${provider} ${words} --yes`.replace("  ", " ");
  }

  /** The line as the parser reads it, which the writer renders every expected command from: the provider the package settles, the place as the stand-in reads it, and the choices. */
  function readAs(scene: Scene, c: Choices): Line {
    const sole = c.providers === "one provider";
    const provider = c.providers === "no provider in the build" || (scene.kind === "unnamed" && !sole) ? undefined : PROVIDER;
    const said = { account: c.account ? "first" : undefined, alias: undefined };
    const at = { none: { kind: "none", ...said }, "example.com": { kind: "place", name: "example.com", ...said }, open: said }[c.place];

    return {
      provider,
      several: c.providers === "two providers",
      at: provider === undefined ? undefined : at,
      dryRun: c.dryRun,
      keepData: c.keepData,
      update: c.update,
      user: c.user === "none" || scene.command !== "repair" ? undefined : USERS[c.user].login,
      platform: USERS[c.user].platform,
    };
  }

  /**
   * What a run prints, and the stop it comes to, where it stops before the scene: a build with no provider says so and names the line again; a place left open stops a run that asks nothing for it, with no command in its fix;
   * a repair with one provider and none named lacks the place too.
   */
  function stoppedBefore(scene: Scene, c: Choices, own: Next): (Printed & { readonly reached: string }) | undefined {
    if (c.providers === "no provider in the build") return { next: own, reached: "no_provider" };

    if (scene.kind === "unnamed") return { next: own, reached: "missing_answer", ...(scene.command === "repair" && c.providers === "one provider" ? { lines: [] } : {}) };

    return c.place === "open" && scene.kind === "look" ? { next: own, lines: [], reached: "missing_answer" } : undefined;
  }

  /** What a run of the scene prints under the choices, and the stop or ending it comes to, with what the ending is seen by in the mode the line runs in: the scene's, but where the run stops before the scene; a stray is refused once the place is read. */
  function expectedOf(scene: Scene, c: Choices, line: Line): Printed & { readonly reached: string; readonly ending?: Said } {
    const before = stoppedBefore(scene, c, render(stepOf(scene.command === "uninstall" ? "remove" : scene.command), line));
    if (before !== undefined) return before;

    const ending = scene.ending?.(c)[c.dryRun ? "dry-run" : "apply"];

    return { ...scene.steps(line, c), reached: scene.reached, ...(ending === undefined ? {} : { ending }) };
  }

  /** The providers the run is built with: the scene's account under the stand-in, another beside it where the package carries two, or none. */
  function providersOf(c: Choices, account: Account): Installer<unknown, unknown>[] {
    if (c.providers === "no provider in the build") return [];

    return [standIn(account), ...(c.providers === "two providers" ? [standIn(emptyAccount(), "other-host")] : [])] as Installer<unknown, unknown>[];
  }

  /** Where a command ends in a text: at the text's end, at the bracket that closed it, or at the full stop or comma of a sentence, which the text's end or a space follows. */
  const ENDS = /^(?:$|\)|[.,](?:$|\s))/;

  /** Where a fixed command ends in a text: where any command does, or where a sentence goes on after a space, as `on each machine` does; a space before a dash is an option's, which makes it another command. */
  const FIXED_ENDS = /^(?:$|\)|[.,](?:$|\s)|\s+(?:$|[^\s-]))/;

  /** Whether a command that fills a text up to `at` ends there. Anything else after it, `--update`, `.org`, or the notice of an option left out, makes it another command, which is held to its own rendering. */
  function endsAt(text: string, at: number): boolean {
    return ENDS.test(text.slice(at));
  }

  /** The text with every whole occurrence of a rendering taken out, poplin's own words with nothing of a name before them. One that goes on past the rendering's end stays, so that it is read as the stray it is. */
  function cutWhole(text: string, rendering: string): string {
    let rest = "";
    let from = 0;
    for (const match of text.matchAll(startsOf(rendering))) {
      const end = match.index + rendering.length;
      rest += text.slice(from, endsAt(text, end) ? match.index : end);
      from = end;
    }

    return rest + text.slice(from);
  }

  /**
   * The text with every occurrence of a fixed command taken out, poplin's own words with nothing of a name before them, whole with its options alone: one an option or a domain's next label goes on after stays,
   * so the check is passed only with the options the scene names.
   */
  function cutFixed(text: string, command: string): string {
    return text.split(startsOf(command)).reduce((rest, piece, index) => (index === 0 ? piece : `${rest}${FIXED_ENDS.test(piece) ? "" : command}${piece}`), "");
  }

  /** How many objects a run changed, or a dry run would, as the rows of its JSON value say: each under `did` in a run and `will` in a dry run. */
  function changesOf(value: Record<string, unknown>): number {
    const rows = Array.isArray(value.rows) ? (value.rows as Record<string, unknown>[]) : [];

    return rows.filter((row) => ["make", "change", "remove"].includes(String(row.did ?? row.will))).length;
  }

  /** The choices that are off; a cell with any other has that switch on. */
  const OFF: Choices = { place: "none", account: false, dryRun: false, keepData: false, update: false, user: "none", providers: "one provider" };

  /** Every string in a value, read for the commands it carries. */
  function stringsIn(value: unknown): string[] {
    if (typeof value === "string") return [value];

    if (Array.isArray(value)) return value.flatMap(stringsIn);

    return value !== null && typeof value === "object" ? Object.values(value).flatMap(stringsIn) : [];
  }

  /** The stop or the ending a run came to, as its JSON value says: the problem of a stop, `run` for a run. */
  function cameTo(value: Record<string, unknown>): string {
    if (typeof value.problem === "string") return value.problem;

    return typeof value.run === "string" ? "run" : "nothing";
  }

  // Control: the cut must take a command out only where it ends and where it begins as poplin's own; one that goes on, by a domain's next label, an option, or a notice, or one another runner's name runs into,
  // must stay for the stray check, which reads it as a command, or the guard passes what it is for.
  test("the cut takes a command out where a text ends it, and leaves one that goes on or that another name runs into", () => {
    const expected = "npx poplin install stand-in --place example.com";
    const whole = [`Fix: ${expected}`, `(${expected})`, `then run ${expected}.`, `To reuse them: ${expected}, with the options`];
    const goesOn = [`Fix: ${expected}.org --update`, `Fix: ${expected} --update`, `Fix: ${expected}; append --add-user <email> yourself`, `Fix: ${expected}.org`, `Fix: p${expected}`];

    expect([whole.map((text) => cutWhole(text, expected)), goesOn.map((text) => cutWhole(text, expected)), commandsIn(`Fix: p${expected}`).length]).toEqual([
      ["Fix: ", "()", "then run .", "To reuse them: , with the options"],
      goesOn,
      1,
    ]);
  });

  // Control: a command whose words stand more than one space apart is a command, and so is a publish by its path alone, so that no stray rides along by its spacing or its spelling.
  test("a command written with two spaces between its words, or a path alone after the program, is read as one", () => {
    const commands = [
      "npx poplin  install stand-in --no-place",
      "npx  poplin doctor  --repair",
      "poplin\tlist",
      "npx poplin ./dist --site report",
      "npx poplin .",
      "poplin docs/dist",
      "poplin ~",
      "poplin --dry-run install stand-in",
      "poplin --add-user you@example.com doctor --repair --no-place",
      "poplin --site report ./dist",
      "poplin --server example.com login",
      "poplin --title 'Team report' ./dist",
      'poplin --machine "Office laptop" login',
      "poplin --title='Team report' ./dist",
      "poplin --title 'Team'\\''s report' ./dist",
      "poplin 'C:\\new\\report'",
      "poplin C:\\report",
      'Run "poplin doctor" then "done"',
      "Try 'poplin list' or 'help'",
      'Then run poplin doctor", he said',
      'Then run poplin --machine "Office laptop" login" then "ok"',
      'He said "run poplin --machine \'Office laptop\' login" then "done".',
      `Publish by hand: ${BY_HAND}`,
      `Publish by hand: poplin ${FOLDER_PLACEHOLDER}`,
      "Fix: npx poplin",
    ];
    const sentences = ["Then run poplin install.", "Fix: npx poplin update.", "Try (poplin list)", "npx poplin update, then", "Then run poplin publish.", "Fix: poplin delete."];
    const none = ["this poplin 0.0.0", "my-poplin install", "poplin installs nothing"];

    expect([commands, sentences, none].map((texts) => texts.map((text) => commandsIn(text).length))).toEqual([commands.map(() => 1), sentences.map(() => 1), none.map(() => 0)]);
  });

  // Drift: the finished install's last line, the publish by hand, is the runner's form with a placeholder, which the guard did not read as a command; it is printed on a terminal that can be asked, which no cell
  // of the scenes is, so it is held here: the guard reads it as the command it is, and the fixed cut takes it out whole.
  test("the finished install's publish by hand, on a terminal that asks, is a command to the guard and a fixed command the cut takes out whole", async () => {
    const ran = await runLine("install stand-in --no-place --user you@example.com --yes", { ...emptyAccount(), installed: installedOf([MADE]) }, { asks: true, env: HELD });
    const line = [...ran.out, ...ran.err].find((text) => text.startsWith("Publish by hand:"));

    expect([line, commandsIn(line ?? "").length, commandsIn(cutFixed(line ?? "", BY_HAND))]).toEqual([`Publish by hand: ${BY_HAND}`, 1, []]);
  });

  // Control: a fixed command is taken out whole with its options alone; the check with the repair's flag, or the update with a server, is another command, as is one another runner's name runs into,
  // which must stay for the stray check.
  test("the fixed cut takes a command out where a sentence goes on, and leaves one an option goes on or another name runs into", () => {
    const whole = [`Next: ${FIXED.logout} on each machine`, `(${FIXED.check})`, `then run ${FIXED.update}.`, `${updateLine(ADDRESS)}`];
    const goesOn = [`Fix: ${FIXED.check} --repair stand-in`, `Fix: ${FIXED.check}  --repair stand-in`, `To update: ${FIXED.update} --server ${ADDRESS}`, `To update: ${updateLine(ADDRESS)}.org`, `Fix: p${FIXED.check}`];
    const cutters = [FIXED.check, FIXED.check, FIXED.update, updateLine(ADDRESS), FIXED.check];

    expect([whole.map((text, at) => cutFixed(text, [FIXED.logout, FIXED.check, FIXED.update, updateLine(ADDRESS)][at] ?? "")), goesOn.map((text, at) => cutFixed(text, cutters[at] ?? ""))]).toEqual([
      ["Next:  on each machine", "()", "then run .", ""],
      goesOn,
    ]);
  });

  /** The pairs of switches a scene admits, each on in some cell, that no cell of the scene has on together; a scene with no cell is one pair. */
  function uncrossedIn(scene: Scene): string[] {
    const cells = CHOICES.filter((c) => skipped(scene, c) === undefined);
    if (cells.length === 0) return [`${scene.name}: no cell`];

    const on = (c: Choices, key: keyof Choices): boolean => c[key] !== OFF[key];
    const admitted = (Object.keys(OFF) as (keyof Choices)[]).filter((key) => cells.some((c) => on(c, key)));

    return admitted.flatMap((one) => admitted.filter((other) => other > one && !cells.some((c) => on(c, one) && on(c, other))).map((other) => `${scene.name}: ${one} with ${other}`));
  }

  // Control: every scene keeps cells, and every switch it admits meets every other it admits in some cell, so a reason that skips one pair alone is seen.
  test("every scene runs under some choices, with each switch it admits crossed with each other", () => {
    expect(SCENES.flatMap(uncrossedIn)).toEqual([]);
  });

  for (const scene of SCENES) {
    const cells = CHOICES.filter((c) => skipped(scene, c) === undefined);

    test.each(cells.map((c) => [JSON.stringify(c), c] as const))(`${scene.name}, with %s`, async (_name, c) => {
      const line = lineOf(scene, c);
      const read = readAs(scene, c);
      const options = { env: HELD, platform: read.platform, providers: providersOf(c, scene.account(c)), ...(scene.wait === true ? { statuses: [503] } : {}) };
      // Once for a person and once for a program: the terminal's lines and the one JSON value are held to the same rendering, and both runs come to the same end.
      const [plain, json] = [await runLine(line, scene.account(c), options), await runLine(`${line} --json`, scene.account(c), options)];
      const { next, also = [], lines = [next, ...also], fixed = [], reached, ending } = expectedOf(scene, c, read);
      const renderings = [...new Set([next, ...also, ...lines].flatMap(commanded))];
      const value = jsonOf(json);
      const { next: valued, ...rest } = value;
      const shown = [...plain.out, ...plain.err];
      const texts = [...shown, ...json.err, ...stringsIn(rest)];
      // Every command printed is one of the writer's renderings, whole, or a fixed command the scene names, whole with its options: with each of those taken out of a text, no command of poplin's is left in it.
      const strays = texts.flatMap((text) => commandsIn(fixed.reduce(cutFixed, renderings.reduce(cutWhole, text))).map((stray) => `${stray} in: ${text}`));
      const carried = [...lines.flatMap(commanded).map((rendering) => shown.some((text) => cutWhole(text, rendering) !== text)), ...fixed.map((command) => shown.some((text) => cutFixed(text, command) !== text))];
      const seen = ending === undefined ? undefined : { run: value.run, code: json.code, changes: changesOf(value), said: shown.some((text) => text.includes(ending.said)) };
      const expected = ending === undefined ? undefined : { run: c.dryRun ? "dry-run" : "apply", code: ending.code, changes: ending.changes, said: true };

      expect({ reached: cameTo(value), next: valued, strays, carried, codes: plain.code === json.code, seen }).toEqual({ reached, next, strays: [], carried: carried.map(() => true), codes: true, seen: expected });
    });
  }
});
