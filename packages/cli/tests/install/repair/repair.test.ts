import { describe, expect, test } from "bun:test";

import type { Found, Installer, Repaired, Row, Token } from "../../../../core/src/install/installer";
import { parseCommand } from "../../../src/commands/line/parse-command";
import { TOKEN_VARIABLE } from "../../../src/install/ask";
import { words } from "../../commands/support/command-line";
import { jsonOf } from "../../commands/support/harness";
import { ADDRESS, type Account, emptyAccount, FORM, type Place, repairedOf, runLine, standIn, TOKEN, type Where } from "../support/stand-in";

/** The environment of a run whose token is in its variable. */
const HELD = { [TOKEN_VARIABLE]: TOKEN };

/** A repair that gives every answer and asks nothing. */
const RUN = "doctor --repair --no-place --yes";

/** What the made-up provider found with the token. */
const PLACE: Place = { token: TOKEN as Token };

/** A whole install, as a look finds it. */
const WHOLE: Found<Where, Place> = { state: "whole", place: PLACE, version: "0.1.0", address: ADDRESS, newest: "0.2.0" };

/** Records an earlier install left behind. */
const LEFTOVER: Found<Where, Place> = { state: "leftover", place: PLACE, notes: [], words: "Records named poplin are in this account.", address: "https://host.example.com/records" };

/** What runs the command again, as the one JSON value names it: at the place of `RUN`, and of a line that gave no place. */
const [AGAIN, BARE] = [
  { step: "repair", command: "npx poplin doctor --repair --no-place" },
  { step: "repair", command: "npx poplin doctor --repair" },
];

/** The line that says which install was found. */
const FOUND = `poplin 0.1.0 is installed at ${ADDRESS}`;

/** The last lines of a run that left nothing undone, after the line that says what it is called. */
const ENDED = [`Dashboard: ${ADDRESS}`, "The account token was not stored"];

/** The rows of an install with one object missing, which a repair makes. */
const ONE_GONE: readonly Row[] = [
  { object: "Store", state: "leave", detail: "poplin-sites" },
  { object: "Guard rule", state: "make", detail: "bots" },
];

/** A permission the token lacks, as the provider says it. */
const LACKING = { what: "right_lacking", right: "Rules: Edit", words: "The token lacks a permission. Add this one: Rules: Edit", address: "https://host.example.com/tokens" } as const;

/** An account that holds a whole install, and what a repair of it comes to. */
function installed(repaired?: Repaired, scene: Found<Where, Place> = WHOLE): Account {
  return { ...emptyAccount(), scenes: [scene], repaired };
}

describe("a repair with the account token", () => {
  test("an install with nothing to mend is said to need no repair, and the command exits with 0: without this a healthy install reads as a failure", async () => {
    const account = installed();
    const ran = await runLine(RUN, account, { env: HELD });

    expect(ran).toMatchObject({ code: 0, err: [], asked: [], fetched: [] });
    expect(ran.out).toEqual([
      FOUND,
      "unchanged  Store                 poplin-sites",
      "unchanged  Records               poplin",
      "unchanged  Program               poplin, to run 0.1.0",
      "unchanged  Address               poplin.example.com",
      "skipped    Guard rule            needs Rules: Edit",
      "1 optional row skipped: a guard rule. It needs a permission the account token lacks: add it, then rerun this command",
      "The install needs no repair",
      ...ENDED,
    ]);
    expect<unknown>(account.repairs).toEqual([{ found: WHOLE, where: { kind: "none" }, mend: { run: "apply", update: false, addUser: undefined } }]);
    expect(account.runs).toEqual([]);
  });

  test("the provider may be named or left out where the package carries one: without this the two forms the help shows drift apart", async () => {
    const [bare, named] = [installed(), installed()];
    const lines = [await runLine("doctor --repair --place example.com --yes", bare, { env: HELD }), await runLine("doctor stand-in --repair --place example.com --yes", named, { env: HELD })];

    expect(lines.map((ran) => ran.code)).toEqual([0, 0]);
    expect<unknown>([bare.repairs[0]?.where, named.repairs[0]?.where]).toEqual(Array(2).fill({ kind: "place", name: "example.com" }));
  });

  test("a value that reads like the provider's word is a value, and with two providers the word must be given: without this an account of that name sends the options to no provider", async () => {
    const account = installed();
    const valued = await runLine("doctor --repair --no-place --account stand-in --yes", account, { env: HELD });
    const two = [standIn(account), standIn(account, "other")] as Installer<unknown, unknown>[];
    const unnamed = await runLine("doctor --repair --yes", account, { env: HELD, providers: two });
    const help = await runLine("doctor other --repair --help", account, { providers: two });

    expect<unknown>([valued.code, account.repairs[0]?.where]).toEqual([0, { kind: "none", account: "stand-in" }]);
    expect([unnamed.code, unnamed.err]).toEqual([2, ["Missing provider", "Fix: poplin doctor --repair <provider>"]]);
    expect(help.out[0]?.split("\n")[0]).toBe("Usage: poplin doctor --repair other (--place <name> | --no-place) [options]");
  });

  test("a run that mends says so and exits with 0, and tells the person what the provider says is theirs to do: without this a mended login is not followed by where to log in", async () => {
    const account = installed(repairedOf(ONE_GONE, { steps: [{ text: "Pick a plan here:", address: `${ADDRESS}/plans` }, { text: "The login is ready. Open your dashboard and log in:", address: ADDRESS }] }));
    const ran = await runLine(RUN, account, { env: HELD });

    expect(ran.code).toBe(0);
    expect(ran.out.slice(1)).toEqual([
      "unchanged  Store                 poplin-sites",
      "created    Guard rule            bots",
      "Pick a plan here:",
      `  ${ADDRESS}/plans`,
      "The repair is complete",
      ...ENDED,
    ]);
    expect(account.changes).toBe(1);
    // A step at the dashboard's own address is left to the line that names the dashboard, and the JSON value keeps both steps.
    expect((jsonOf(await runLine(`${RUN} --json`, account, { env: HELD })).steps as unknown[]).length).toBe(2);
  });

  test("a dry run names what a run would change, changes nothing, and exits with 0 as the run after it would, with the repair as the next step: without this its words say ready while its exit and its value say failed", async () => {
    const account = installed(repairedOf(ONE_GONE));
    const dry = await runLine(`${RUN} --dry-run`, account, { env: HELD });
    const json = await runLine(`${RUN} --dry-run --json`, account, { env: HELD });
    const same = await runLine(`${RUN} --dry-run --json`, installed(), { env: HELD });

    expect([dry.code, json.code, account.changes, account.repairs.map((asked) => asked.mend.run)]).toEqual([0, 0, 0, ["dry-run", "dry-run"]]);
    expect(dry.out.slice(1)).toEqual([
      "unchanged     Store                 poplin-sites",
      "would create  Guard rule            bots",
      "A dry run does not test the account token's write permissions",
      "A run would create 1 resource",
    ]);
    expect(jsonOf(json)).toEqual({
      ok: true,
      run: "dry-run",
      ready: true,
      changes: 1,
      found: { state: "whole", version: "0.1.0", address: ADDRESS, newest: "0.2.0" },
      rows: [
        { object: "Store", will: "leave", detail: "poplin-sites" },
        { object: "Guard rule", will: "make", detail: "bots" },
      ],
      blocked: [],
      steps: [],
      next: AGAIN,
    });
    expect([same.code, jsonOf(same)]).toMatchObject([0, { ok: true, ready: true, changes: 0, next: { step: "login" } }]);
  });

  // Drift: the last lines said only to run the command again, which the same token is blocked at again.
  test("a run that leaves a piece undone names the permission and its page, says to add it and then run it again, and exits with 1: without this a token that lacks a permission looks like a repair that worked", async () => {
    const rows: Row[] = [{ object: "Guard rule", state: "block", detail: "bots: The token lacks a permission. Add this one: Rules: Edit", right: "Rules: Edit" }];
    const ran = await runLine(RUN, installed(repairedOf(rows, { ready: false, blocked: [LACKING] })), { env: HELD });

    expect(ran.code).toBe(1);
    expect(ran.out.slice(1)).toEqual([
      "blocked    Guard rule            bots: The token lacks a permission. Add this one: Rules: Edit",
      LACKING.words,
      `  ${LACKING.address}`,
      "The run is incomplete: 1 blocked",
      "Next: add the permission, then rerun this command",
      "The account token was not stored",
    ]);
  });

  // Drift: a dry run is followed by the run. A next step that dropped the user the line named would mend the install and add nobody, with no line to say so. Both kinds of install are held to it.
  test.each(["--no-place", "--place example.com"])("a dry run with %s that was given a user to add names the run with that user, as one word of a shell: without this an agent that follows `next` adds nobody", async (place) => {
    const line = `doctor --repair ${place} --yes --dry-run --json`;
    const dry = await runLine(`${line} --add-user new@example.com`, installed(repairedOf(ONE_GONE)), { env: HELD });
    const quoted = await runLine(`${line} --add-user o'brien@example.com`, installed(repairedOf(ONE_GONE)), { env: HELD, platform: "linux" });
    // No quote holds in both of Windows' shells, so there the line leaves the email out and names the option to add.
    const left = await runLine(`${line} --add-user o'brien@example.com`, installed(repairedOf(ONE_GONE)), { env: HELD, platform: "win32" });
    const undone = await runLine(`${line.replace(" --dry-run", "")} --add-user new@example.com`, installed(repairedOf(ONE_GONE, { ready: false })), { env: HELD });

    expect([dry, quoted, left, undone].map((ran) => [ran.code, jsonOf(ran).next])).toEqual([
      [0, { step: "repair", command: `npx poplin doctor --repair ${place} --add-user new@example.com` }],
      [0, { step: "repair", command: `npx poplin doctor --repair ${place} --add-user 'o'\\''brien@example.com'` }],
      [0, { step: "repair", command: `npx poplin doctor --repair ${place}`, add: "--add-user <email>" }],
      [1, { step: "repair", command: `npx poplin doctor --repair ${place} --add-user new@example.com` }],
    ]);
  });

  // Drift: a repair mends and an update is asked for. A line that lost --update on its way would mend and take no release, and one that gained it would change the code of an install nobody asked to update. Both kinds of install are held to it.
  test.each(["--no-place", "--place example.com"])("with %s, --update reaches the provider only where the line gives it, and every next step keeps it: after a dry run, a run not ready, and a line with an answer missing", async (place) => {
    const line = `doctor --repair ${place} --yes --json`;
    const [plain, asked] = [installed(repairedOf(ONE_GONE)), installed(repairedOf(ONE_GONE))];
    const dry = await runLine(`${line} --update --dry-run`, asked, { env: HELD });
    const run = await runLine(`${line} --update`, asked, { env: HELD });
    const undone = await runLine(`${line} --update`, installed(repairedOf(ONE_GONE, { ready: false })), { env: HELD });
    const lacking = await runLine(`${line} --update`, installed());
    await runLine(line, plain, { env: HELD });
    const next = { step: "repair", command: `npx poplin doctor --repair --update ${place}` };
    const [login, unplaced] = [{ step: "login", command: `npx poplin login --server ${ADDRESS}` }, { step: "repair", command: "npx poplin doctor --repair --update" }];

    expect([plain.repairs.map((one) => one.mend.update), asked.repairs.map((one) => [one.mend.run, one.mend.update])]).toEqual([[false], [["dry-run", true], ["apply", true]]]);
    expect([dry, run, undone, lacking].map((ran) => [ran.code, jsonOf(ran).next])).toEqual([[0, next], [0, login], [1, next], [2, unplaced]]);
  });

  test("the email of --add-user reaches the provider in its normal form, and text that is none is refused before any look: without this a typing slip is sent to the provider", async () => {
    const account = installed(repairedOf([{ object: "User", state: "make", detail: "lost@example.com" }]));
    const ran = await runLine(`${RUN} --add-user Lost@Example.com`, account, { env: HELD });
    const refused = await runLine(`${RUN} --add-user lost`, account, { env: HELD });

    expect<unknown>([ran.code, ran.out[1], account.repairs.map((asked) => asked.mend.addUser)]).toEqual([0, "created    User                  lost@example.com", ["lost@example.com"]]);
    expect(refused).toMatchObject({ code: 2, out: [], err: ["--add-user requires an email address"] });
    expect([account.finds.length, account.looks]).toEqual([1, ["repair"]]);
  });

  test("a row that quotes the token, as a provider's refusal may, is printed and written as JSON without it: without this the token lands in a log", async () => {
    const quoting = repairedOf([{ object: "Address", state: "fail", detail: `refused: bad token ${TOKEN}` }], { ready: false });
    const ran = await runLine("doctor --repair --no-place --token-stdin", installed(quoting), { stdin: `${TOKEN}\n` });
    const json = await runLine("doctor --repair --no-place --token-stdin --json", installed(quoting), { stdin: `${TOKEN}\n` });

    expect([ran.code, ran.out[1]?.startsWith("failed     Address               refused: bad token "), ran.out[1]?.includes(TOKEN)]).toEqual([1, true, false]);
    expect(JSON.stringify(jsonOf(json)).includes(TOKEN)).toBe(false);
  });

  test("on a terminal the place and the token are asked for, the token without being shown: without this a person must know the options before the first run", async () => {
    const account = installed();
    const ran = await runLine("doctor --repair", account, { asks: true, typed: ["example.com", true, TOKEN] });

    expect([ran.code, ran.asked]).toEqual([0, ["Your own place (example.com), or Enter for none:", "Open the form in your browser? [Y/n]", "Account token (hidden): [secret]"]]);
    // A repair makes less than an install, so the token it asks for is told as a repair's, and with the line's option as one with every permission.
    expect([account.tokensFor, ran.opened]).toEqual([["repair"], [FORM]]);
    expect<unknown>(account.repairs[0]?.where).toEqual({ kind: "place", name: "example.com" });
    const every = installed();
    await runLine("doctor --repair --all-permissions --dry-run", every, { asks: true, typed: ["example.com", false, TOKEN] });
    expect(every.tokensFor).toEqual(["repair, every right"]);
  });
});

describe("what a repair does not go on from", () => {
  const [install, bare] = ["npx poplin install stand-in --no-place", "npx poplin install stand-in"];
  const MAKE = { step: "install", command: install };

  // Drift: every state a look can find has one command that takes it. A state this command neither mends nor sends on would leave a person with no way on.
  // After data left behind the sentence names `--adopt`, and the next step does not hold it: a program that runs `next.command` would give a consent no person gave, and take up a database matched by its name alone.
  // An install started for another place is sent to the install at that place at once: a repair there would only stop again, as unfinished. Its line holds that place alone, never the one the repair named.
  test.each([
    ["nothing", { state: "none", place: PLACE, notes: [] }, 1, "no_install", `This account has no install. Nothing changed. Fix: ${install}`, MAKE],
    ["data left behind", LEFTOVER, 1, "no_install", `Records named poplin are in this account. To reuse them: ${install} --adopt`, MAKE],
    ["an install that was started", { state: "started", place: PLACE, notes: [] }, 1, "unfinished", `This account has an incomplete install. Nothing changed. Fix: ${install}`, MAKE],
    ["a token the provider refuses", { state: "refused", why: "token", words: "The host refused the token." }, 1, "token_refused", "The host refused the token. Nothing changed.", AGAIN],
    [
      "an install that was started for another place",
      { state: "refused", why: "other_place", words: "An install was started here for another place: give --place example.com.", give: "--place example.com" },
      1,
      "unfinished",
      `An install was started here for another place: give --place example.com. Fix: ${bare} --place example.com`,
      { step: "install", command: `${bare} --place example.com` },
    ],
    ["a provider that gives no answer", { state: "refused", why: "unreachable", words: "The host gave no answer." }, 5, "unreachable", "The host gave no answer. Nothing changed.", AGAIN],
  ] as const)("%s is said with what to run next, and nothing is repaired", async (_, scene, code, problem, line, next) => {
    const account = installed(undefined, scene);
    const ran = await runLine(RUN, account, { env: HELD });
    const json = await runLine(`${RUN} --json`, account, { env: HELD });

    // A person reads the `Fix:` on its own line; the value keeps the one sentence.
    expect([ran.code, ran.out, ran.err, account.repairs]).toEqual([code, [], line.split(/(?<=\.) (?=Fix: )/), []]);
    expect(jsonOf(json)).toEqual({ ok: false, problem, next, words: line, run: "apply", ready: false });
  });

  // Drift: each of these is the provider's own refusal of a repair it began. Worded as a failure with no code, a program could not tell a wrong option from a lost connection.
  // An install that answers elsewhere is the one stop whose next step holds no place: the place of the line is the wrong one, and the sentence names the option.
  test.each([
    ["the install answers elsewhere than the place named", "elsewhere", 1, "other_place", BARE],
    ["the install's records are of another version", "another", 1, "another_version", { step: "repair", command: "npx poplin@latest doctor --repair --no-place" }],
    ["the provider refuses the token at the install", "token", 1, "token_refused", AGAIN],
    ["the provider gives no answer", "unreachable", 5, "unreachable", AGAIN],
  ] as const)("a repair that stops because %s exits with its code, says that nothing changed, and names what goes on from it", async (_, why, code, problem, next) => {
    const ran = await runLine(`${RUN} --json`, installed({ ok: false, why, words: "The host says why." }), { env: HELD });

    expect([ran.code, jsonOf(ran)]).toEqual([code, { ok: false, problem, next, words: "The host says why. Nothing changed.", run: "apply", ready: false }]);
  });

  // Drift: `--update` is the person's own choice, said on the line that stopped. A next step that dropped it would mend where the person asked for the release, and one at another place would keep the wrong place with it.
  test.each([
    ["the install answers elsewhere than the place named", "elsewhere", "npx poplin doctor --repair --update"],
    ["the install's records are of another version", "another", "npx poplin@latest doctor --repair --update --no-place"],
    ["the provider refuses the token at the install", "token", "npx poplin doctor --repair --update --no-place"],
  ] as const)("a repair with --update that stops because %s names a next step that keeps --update, once", async (_, why, command) => {
    const ran = await runLine(`${RUN} --update --json`, installed({ ok: false, why, words: "The host says why." }), { env: HELD });

    expect(jsonOf(ran).next).toEqual({ step: "repair", command });
  });

  // Drift: a person who came to add a user is stopped at an install that is behind, and follows one of the two lines it names. A line that dropped the user would update and mend, and let nobody in. Both kinds of install are held to it.
  test.each(["--no-place", "--place example.com"])("a repair with %s that stops at an install that is behind names both ways on and the next step with the user of its line, as one word of a shell, and with --update once", async (place) => {
    const [asItIs, updated] = [`npx poplin@0.1.0 doctor --repair ${place}`, `npx poplin doctor --repair --update ${place}`];
    const behind: Repaired = { ok: false, why: "behind", words: "The install is behind.", ways: [`As it is: ${asItIs}`, `Updated: ${updated}`] };
    const line = `doctor --repair ${place} --yes --json`;
    const runs = [
      await runLine(line, installed(behind), { env: HELD }),
      await runLine(`${line} --update --add-user new@example.com`, installed(behind), { env: HELD }),
      await runLine(`${line} --add-user o'brien@example.com`, installed(behind), { env: HELD, platform: "linux" }),
      // No quote holds in both of Windows' shells, so there both lines leave the email out and the step names the option to add.
      await runLine(`${line} --add-user o'brien@example.com`, installed(behind), { env: HELD, platform: "win32" }),
    ];
    const quoted = "--add-user 'o'\\''brien@example.com'";
    const said = (user: string): string => `The install is behind. As it is: ${asItIs}${user}. Updated: ${updated}${user}. Nothing changed.`;

    expect(runs.map((ran) => [ran.code, jsonOf(ran).problem, jsonOf(ran).words, jsonOf(ran).next])).toEqual([
      [1, "another_version", said(""), { step: "repair", command: updated }],
      [1, "another_version", said(" --add-user new@example.com"), { step: "repair", command: `${updated} --add-user new@example.com` }],
      [1, "another_version", said(` ${quoted}`), { step: "repair", command: `${updated} ${quoted}` }],
      [1, "another_version", said(""), { step: "repair", command: updated, add: "--add-user <email>" }],
    ]);
  });

  // Drift: a person who came to add a user follows the next step of whatever stopped the repair. A stop that built its own line without the user would mend, or only run again, and let nobody in. Both kinds of install are held to it.
  describe.each(["--no-place", "--place example.com"])("a repair with %s that was given a user to add", (place) => {
    const held = { state: "held", words: "A program named poplin is in this account.", address: "https://host.example.com/programs/poplin" } as const;
    const refusal = (why: "elsewhere" | "another" | "token" | "unreachable" | "changed"): Account => installed({ ok: false, why, words: "The host says why." });

    test.each([
      ["a look the provider refuses the token of", () => installed(undefined, { state: "refused", why: "token", words: "The host refused the token." }), `npx poplin doctor --repair ${place}`],
      ["a look the provider gives no answer to", () => installed(undefined, { state: "refused", why: "unreachable", words: "The host gave no answer." }), `npx poplin doctor --repair ${place}`],
      ["a held name the same command goes on from", () => installed(undefined, { ...held, after: "again" }), `npx poplin doctor --repair ${place}`],
      ["a held name a repair goes on from", () => installed(undefined, { ...held, after: "repair" }), `npx poplin doctor --repair ${place}`],
      ["an install that answers elsewhere", () => refusal("elsewhere"), "npx poplin doctor --repair"],
      ["records of another version", () => refusal("another"), `npx poplin@latest doctor --repair ${place}`],
      ["a token the provider refuses at the install", () => refusal("token"), `npx poplin doctor --repair ${place}`],
      ["a provider that gives no answer", () => refusal("unreachable"), `npx poplin doctor --repair ${place}`],
      ["an install that changed since it was found", () => refusal("changed"), `npx poplin doctor --repair ${place}`],
    ] as const)("and stops at %s names a next step that keeps the user, as one word of a shell, or names the option where Windows holds no such word", async (_, account, command) => {
      const line = `doctor --repair ${place} --yes --json --add-user o'brien@example.com`;
      const [posix, windows] = [await runLine(line, account(), { env: HELD, platform: "linux" }), await runLine(line, account(), { env: HELD, platform: "win32" })];

      expect([jsonOf(posix).next, jsonOf(windows).next]).toEqual([
        { step: "repair", command: `${command} --add-user 'o'\\''brien@example.com'` },
        { step: "repair", command, add: "--add-user <email>" },
      ]);
    });
  });
});

describe("the words of a repair", () => {
  test.each([
    ["doctor --dry-run", "--dry-run requires --repair"],
    ["doctor --update", "--update requires --repair"],
    ["doctor --add-user you@example.com", "--add-user requires --repair"],
    ["doctor --token-stdin", "--token-stdin requires --repair"],
  ])("%s is refused, since the option means something in a repair alone: without this a person believes a check added a user", (line, message) => {
    expect(parseCommand(words(`poplin ${line}`))).toMatchObject({ kind: "usage-error", message });
  });

  test("a line of doctor is a repair exactly when it carries --repair, and its other words are handed on as typed: without this the plain check changes, or a repair is read by the wrong parser", () => {
    expect(parseCommand(words("poplin doctor --json"))).toMatchObject({ kind: "doctor", json: true });
    expect(parseCommand(words("poplin doctor stand-in --repair --place example.com --json"))).toEqual({ kind: "provider", command: "repair", words: ["stand-in", "--repair", "--place", "example.com", "--json"] });
  });

  test.each([
    ["--server https://poplin.example.com", ["Unknown option --server", "Fix: remove --server"]],
    ["--user you@example.com", ["Unknown option --user", "Fix: add a user with --add-user <email>"]],
    ["--storage-key-secret=hush", ["Unknown option --storage-key-secret", "Fix: set POPLIN_STAND_IN_KEY_ID and POPLIN_STAND_IN_SECRET together, for a new key: a secret on the line lands in the shell's history"]],
    ["--storage-key-id=AKIAEXAMPLE", ["Unknown option --storage-key-id", "See: poplin doctor --repair --help"]],
    ["--no-place --alias mine", ["Unknown option --alias", "See: poplin doctor --repair --help"]],
    ["--place example.com --no-place", ["--place and --no-place are mutually exclusive"]],
  ])("a repair with %s is refused with a line that says what to type: without this a wrong option is ignored", async (options, err) => {
    const account = installed();
    const ran = await runLine(`doctor --repair --yes ${options}`, account, { env: HELD });

    expect([ran.code, ran.err, account.finds]).toEqual([2, err, []]);
  });

  test("a run that asks nothing names each answer it lacks, with the option that gives it: without this an agent's run hangs on a question", async () => {
    const ran = await runLine("doctor --repair --yes --json", installed());

    expect(ran.err).toEqual([
      "Missing place",
      "Fix: pass --place <name> or --no-place, or set POPLIN_PLACE",
      "Missing account token",
      "Fix: pass --token-stdin or set POPLIN_INSTALL_TOKEN",
    ]);
    expect([ran.code, jsonOf(ran)]).toEqual([2, { ok: false, problem: "missing_answer", next: BARE, missing: ["where", "token"] }]);
  });

  test("the help of a repair lists its own options, the provider's, and how the token is given: without this --repair has options no help shows", async () => {
    const ran = await runLine("doctor --repair --help", installed());
    const [help = ""] = ran.out;
    // `poplin help doctor --repair` is the same page: a page only `--help` reaches is out of the reach of `help`.
    expect((await runLine("help doctor --repair", installed())).out).toEqual(ran.out);

    expect([ran.code, help.split("\n")[0]]).toEqual([0, "Usage: poplin doctor --repair (--place <name> | --no-place) [options]"]);
    expect(["--add-user <email>", "--update", "--dry-run", "--token-stdin", "--place <name>", "POPLIN_INSTALL_TOKEN", "  - Programs: Edit"].filter((part) => !help.includes(part))).toEqual([]);
  });
});
