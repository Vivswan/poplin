import { describe, expect, test } from "bun:test";

import type { Found, Removal, RemovalRow, Removed, Token } from "../../../../core/src/install/installer";
import { TOKEN_VARIABLE } from "../../../src/install/ask";
import { jsonOf } from "../../commands/support/harness";
import { ADDRESS, type Account, accountQuestion, emptyAccount, FORM, type Place, removedOf, runLine, TOKEN, WHOLE, type Where } from "../support/stand-in";

/** The environment of a run whose token is in its variable. */
const HELD = { [TOKEN_VARIABLE]: TOKEN };

/** What the made-up provider found with the token. */
const PLACE: Place = { token: TOKEN as Token };

/** What a person types to remove the made-up install: its address without the scheme. */
const NAME = "poplin.example.com";

/** A whole install, as a look finds it. */
const INSTALL: Found<Where, Place> = { state: "whole", place: PLACE, version: "0.1.0", address: ADDRESS, newest: "0.1.0" };

/** What runs the command again at the place of every line here, as the one JSON value names it. */
const AGAIN = { step: "uninstall", command: "npx poplin uninstall stand-in --no-place" };

/** The line of a look that found the install. */
const FOUND = `poplin 0.1.0 is installed at ${ADDRESS}`;

/** The rows of a dry run as it printed them, in the plain look. */
const LISTED = [
  "would remove  Address               poplin.example.com",
  "would remove  Program               poplin",
  "would remove  Store                 poplin-sites: 2 files, 15 B",
  "would remove  Records               poplin: 3 sites",
  "unchanged     Account token         delete it at Stand-In Host",
];

/** The rows of a run as it printed them. */
const REMOVED = [
  "removed    Address               poplin.example.com",
  "removed    Program               poplin",
  "removed    Store                 poplin-sites: 2 files, 15 B",
  "removed    Records               poplin: 3 sites",
  "unchanged  Account token         delete it at Stand-In Host",
];

/** What a run says of the machines that are still logged in, once the install is gone. */
const LOGOUT = "Next: npx poplin logout on each machine with a stored login, to delete it";

/** The last lines of a run that removed everything. */
const DONE = ["The install is removed: 4 resource types removed, 1 unchanged", LOGOUT];

/** What a person is told before the name is typed. */
const WARNED = ["An uninstall cannot be undone", "Uninstall does not log machines out. Run npx poplin logout on each machine first."] as const;

/** A kind the token could not look for: it lacks the optional permission the kind is made with. */
const UNLOOKED: RemovalRow = { object: "Guard rule", state: "stay", detail: "the token lacks an optional permission, so this was not looked for. Add this one: Rules: Edit", right: "Rules: Edit" };

/** An account that holds a whole install; `removed` says what a removal comes to in place of the whole rows. */
function installed(removed?: (removal: Removal) => Removed<Where>): Account {
  return { ...emptyAccount(), scenes: [INSTALL], removed };
}

/** What each call of `remove` was handed, without the place. */
function handed(account: Account): Removal[] {
  return account.removals.map((call) => call.removal);
}

describe("a dry run", () => {
  test("lists every kind with what the data holds, says what a run would remove, and hands the provider no run that removes: without this a person cannot see what goes before it goes", async () => {
    const account = installed();
    const ran = await runLine("uninstall stand-in --no-place --dry-run", account, { env: HELD });

    expect(ran).toMatchObject({ code: 0, err: [], asked: [] });
    expect(ran.out).toEqual([
      FOUND,
      ...LISTED,
      `A real run prompts for ${NAME}, or accepts --confirm ${NAME}`,
      WARNED[1],
      "A run would remove 4 resource types",
    ]);
    expect([handed(account), account.changes]).toEqual([[{ run: "dry-run", data: "remove" }], 0]);
  });

  test("with --json prints one value a program reads: each row under `will`, what the data holds, and what to type: without this an agent has to read the lines", async () => {
    const ran = await runLine("uninstall stand-in --no-place --dry-run --json", installed(), { env: HELD });

    expect([ran.code, ran.out.length]).toEqual([0, 1]);
    expect(jsonOf(ran)).toEqual({
      ok: true,
      run: "dry-run",
      ready: true,
      found: { state: "whole" },
      confirm: NAME,
      rows: [
        { object: "Address", will: "remove", detail: "poplin.example.com" },
        { object: "Program", will: "remove", detail: "poplin" },
        { object: "Store", will: "remove", detail: "poplin-sites: 2 files, 15 B", count: 2, bytes: 15 },
        { object: "Records", will: "remove", detail: "poplin: 3 sites", count: 3 },
        { object: "Account token", will: "stay", detail: "delete it at Stand-In Host" },
      ],
      blocked: [],
      unlooked: [],
      next: AGAIN,
    });
  });

  test("that meets a kind the token may not remove says so, names the page, and exits 1: without this a dry run calls a run ready that will stop", async () => {
    const blocked = [{ what: "right_lacking", right: "Programs: Edit", words: "the token lacks a permission. Add this one: Programs: Edit", address: "https://host.example.com/tokens" } as const];
    const rows: RemovalRow[] = [
      { object: "Address", state: "remove", detail: "poplin.example.com" },
      { object: "Program", state: "block", detail: "the token lacks a permission. Add this one: Programs: Edit", right: "Programs: Edit" },
      { object: "Store", state: "not-run", detail: "poplin-sites: the Program still stands" },
    ];
    const ran = await runLine("uninstall stand-in --no-place --dry-run", installed(() => removedOf(rows, { ready: false, blocked })), { env: HELD });

    expect(ran.code).toBe(1);
    expect(ran.out.slice(-3)).toEqual(["the token lacks a permission. Add this one: Programs: Edit", "  https://host.example.com/tokens", "A run would be incomplete: 1 blocked, 1 skipped. It would remove the other 1 resource type."]);
  });
});

describe("a run", () => {
  test("on a terminal lists what goes, warns, takes the install's address typed, and removes: without this a removal starts before a person saw what it takes", async () => {
    const account = installed();
    const ran = await runLine("uninstall stand-in --no-place", account, { env: HELD, asks: true, typed: [NAME] });

    expect(ran).toMatchObject({ code: 0, asked: [`Type ${NAME} to confirm:`], err: WARNED });
    expect(ran.out).toEqual([FOUND, ...LISTED, ...REMOVED, ...DONE]);
    expect(ran.shown.slice(1, 9)).toEqual([...LISTED.map((line, at) => `out ${at === 4 ? "note" : "done"}: ${line}`), ...WARNED.map((line) => `err warning: ${line}`), `ask: Type ${NAME} to confirm:`]);
    expect([handed(account), account.changes]).toEqual([[{ run: "dry-run", data: "remove" }, { run: "apply", confirmed: NAME, data: "remove" }], 4]);
  });

  test("on a terminal with --json still shows the list before it asks, beside the one value: without this a person types the address of a removal they never saw", async () => {
    const account = installed();
    const ran = await runLine("uninstall stand-in --no-place --json", account, { env: HELD, asks: true, typed: [NAME] });

    expect([ran.code, ran.out.length, jsonOf(ran)]).toMatchObject([0, 1, { ok: true, run: "apply", rows: [{ did: "remove" }, { did: "remove" }, { did: "remove" }, { did: "remove" }, { did: "stay" }] }]);
    expect(ran.shown.slice(0, 8)).toEqual([...LISTED.map((line) => `err plain: ${line}`), ...WARNED.map((line) => `err plain: ${line}`), `ask: Type ${NAME} to confirm:`]);
  });

  // Drift: a person who ended the confirmation question had seen the listing, a dry run's rows, and the stop's value said a run that never began, with no rows: the listing's progress is the stop's.
  test("a confirmation question the person ends stops with the listing's progress: a dry run, its rows as they will be", async () => {
    const account = installed();
    const ran = await runLine("uninstall stand-in --no-place --json", account, { env: HELD, asks: true, typed: [undefined] });
    const value = jsonOf(ran);
    const rows = value.rows as Record<string, unknown>[];

    expect([ran.code, value.problem, value.run, rows.length > 0, rows.every((row) => "will" in row && !("did" in row))]).toEqual([1, "stopped", "dry-run", true, true]);
  });

  test("on a terminal asks for where the install is and for the token, hidden, before it looks: without this a person must know every option by heart", async () => {
    const account = installed();
    const ran = await runLine("uninstall stand-in", account, { asks: true, typed: ["example.com", true, TOKEN, NAME] });

    expect(ran.code).toBe(0);
    expect(ran.asked).toEqual(["Your own place (example.com), or Enter for none:", "Open the form in your browser? [Y/n]", "Account token (hidden): [secret]", `Type ${NAME} to confirm:`]);
    // A removal takes away all an install made, so the token it asks for is told as a removal's, and with the line's option as one with every permission.
    expect([account.tokensFor, ran.opened]).toEqual([["remove"], [FORM]]);
    expect([account.finds, account.looks]).toEqual([[{ kind: "place", name: "example.com" }], ["remove"]]);
    // The optional permissions add nothing to a removal: with them it takes away what it could not see without.
    expect(ran.err).toContain("--all-permissions also removes a guard rule");
    const every = installed();
    await runLine("uninstall stand-in --all-permissions --dry-run", every, { asks: true, typed: ["example.com", false, TOKEN] });
    expect(every.tokensFor).toEqual(["remove, every right"]);
  });

  test("whose plan asks for no word says so on a dry run, and asks nothing before it runs: without this a person is asked to type a name the plan does not go by", async () => {
    const noWord = (): Removed<Where> => ({ ...removedOf([{ object: "Address", state: "remove", detail: "poplin.example.com" }]), confirm: undefined });
    const dry = await runLine("uninstall stand-in --no-place --dry-run", installed(noWord), { env: HELD });
    const account = installed(noWord);
    const ran = await runLine("uninstall stand-in --no-place", account, { env: HELD, asks: true, typed: [] });

    expect(dry.out).toContain("A real run prompts for nothing: the plan needs no confirmation word, and its rows say what goes");
    expect([ran.code, ran.asked, handed(account)]).toEqual([0, [], [{ run: "dry-run", data: "remove" }, { run: "apply", confirmed: undefined, data: "remove" }]]);
  });

  // Drift: --yes once read as a proof; refused at the line, it then kept an agent from a plan that asks for no word. The provider judges: given none, the run goes where its plan asks for no word, and is refused where it names one.
  // Given none, the run goes straight to the provider as it does given --confirm: one call, no list of what would go before what went, or before a refusal.
  test.each([
    ["--yes", "--yes"],
    ["nobody to ask", ""],
  ])("given no proof, with %s, hands the provider none in one call, as --confirm does: a plan that names a word refuses it, a plan that asks for none runs", async (_how, flag) => {
    const words = `The confirmation does not match ${NAME}. Nothing changed.`;
    const refuse = (removal: Removal): Removed<Where> => (removal.run === "apply" && removal.confirmed !== NAME ? { ok: false, why: "not_confirmed", words } : removedOf(WHOLE));
    const named = installed(refuse);
    const refused = await runLine(`uninstall stand-in --no-place ${flag}`, named, { env: HELD });
    const refusedByFlag = await runLine("uninstall stand-in --no-place --confirm poplin.example.org", installed(refuse), { env: HELD });

    expect([refused.code, refused.err.at(-1), refused.out, handed(named), named.changes]).toEqual([1, words, refusedByFlag.out, [{ run: "apply", confirmed: undefined, data: "remove" }], 0]);

    const noWord = (): Removed<Where> => ({ ...removedOf([{ object: "Address", state: "remove", detail: "poplin.example.com" }]), confirm: undefined });
    const unnamed = installed(noWord);
    const ran = await runLine(`uninstall stand-in --no-place ${flag}`, unnamed, { env: HELD });
    const ranByFlag = await runLine("uninstall stand-in --no-place --confirm anything", installed(noWord), { env: HELD });

    expect([ran.code, ran.asked, ran.out, handed(unnamed), unnamed.changes]).toEqual([0, [], ranByFlag.out, [{ run: "apply", confirmed: undefined, data: "remove" }], 1]);
  });

  test("given its proof with --confirm asks nothing, lists nothing first, and hands the provider what was given: without this an agent cannot remove an install", async () => {
    const account = installed();
    const ran = await runLine(`uninstall stand-in --no-place --yes --confirm ${NAME} --keep-data`, account, { env: HELD });

    expect(ran).toMatchObject({ code: 0, asked: [], err: [] });
    expect(ran.out).toEqual([FOUND, ...REMOVED, ...DONE]);
    expect(handed(account)).toEqual([{ run: "apply", confirmed: NAME, data: "keep" }]);
  });

  test("whose proof the provider refuses removes nothing and exits 1, typed or given: without this a mistyped address, or another install's, starts a removal", async () => {
    const words = `The confirmation does not match ${NAME}. Nothing changed.`;
    const refuse = (removal: Removal): Removed<Where> => (removal.run === "apply" && removal.confirmed !== NAME ? { ok: false, why: "not_confirmed", words } : removedOf(WHOLE));
    const typed = installed(refuse);
    const given = installed(refuse);
    const asked = await runLine("uninstall stand-in --no-place", typed, { env: HELD, asks: true, typed: ["poplin.example.org"] });
    const flagged = await runLine("uninstall stand-in --no-place --confirm poplin.example.org --json", given, { env: HELD });

    expect([asked.code, asked.err.at(-1), typed.changes]).toEqual([1, words, 0]);
    expect([flagged.code, jsonOf(flagged), given.changes]).toEqual([1, { ok: false, problem: "not_confirmed", next: AGAIN, words, run: "apply", ready: false }, 0]);
  });

  test.each([
    ["ends the question", undefined],
    ["presses Enter at it", ""],
  ])("whose person %s removes nothing, and the provider is asked for no removal: without this Escape or an empty line at the last question is a yes", async (_what, typed) => {
    const account = installed();
    const ran = await runLine("uninstall stand-in --no-place", account, { env: HELD, asks: true, typed: [typed] });

    expect([ran.code, ran.err.at(-1), handed(account)]).toEqual([1, "Cancelled. Nothing changed.", [{ run: "dry-run", data: "remove" }]]);
  });

  // Drift: the list before the question was a dry run that knew nothing of --keep-data, so it said `would remove` for the data the run then kept.
  test("told to keep the data lists the data as kept before it asks, and in a dry run too: without this a person types the address under a list that says their sites go", async () => {
    const rows = (removal: Removal): Removed<Where> => removedOf(WHOLE.map((row) => (removal.data === "keep" && (row.object === "Store" || row.object === "Records") ? { ...row, state: "keep" } : row)));
    const account = installed(rows);
    const asked = await runLine("uninstall stand-in --no-place --keep-data", account, { env: HELD, asks: true, typed: [NAME] });
    const dry = await runLine("uninstall stand-in --no-place --keep-data --dry-run", installed(rows), { env: HELD });
    const kept = ["unchanged     Store                 poplin-sites: 2 files, 15 B", "unchanged     Records               poplin: 3 sites"];

    expect([asked.code, asked.out.slice(3, 5), asked.err]).toEqual([0, kept, [...WARNED]]);
    expect(handed(account)).toEqual([
      { run: "dry-run", data: "keep" },
      { run: "apply", confirmed: NAME, data: "keep" },
    ]);
    expect([dry.code, dry.out.slice(3, 5), dry.out.slice(-3)]).toEqual([
      0,
      kept,
      [`A real run prompts for ${NAME}, or accepts --confirm ${NAME}`, WARNED[1], "A run would remove 2 resource types"],
    ]);
  });

  // Drift: a kind made with an optional permission is not looked for by a token that lacks it. The run ended `the install is removed`, with nothing of the kinds that may still stand.
  test("whose token could not look for a kind says so in its last lines and in the one value, and still exits 0: without this an alert or a rule is left behind under a line that says all is gone", async () => {
    const rows = (): Removed<Where> => removedOf([...WHOLE, UNLOOKED, { ...UNLOOKED, object: "Alert" }]);
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, installed(rows), { env: HELD });
    const json = await runLine(`uninstall stand-in --no-place --confirm ${NAME} --json`, installed(rows), { env: HELD });
    const dry = await runLine("uninstall stand-in --no-place --dry-run", installed(rows), { env: HELD });
    const why = "the account token lacks Rules: Edit";

    // The permission is named once however many kinds lack it, and one line says what to do: the rows above it say which kinds were skipped.
    expect([ran.code, ran.out.slice(-3)]).toEqual([
      0,
      ["The install is removed: 4 resource types removed, 2 skipped, 1 unchanged", "Fix: add Rules: Edit and rerun this command, or delete Guard rule and Alert at Stand-In Host", LOGOUT],
    ]);
    // The sentence says to run the command again with the permission added, so the next step is that command: a program that goes by `next` alone would stop at `none`.
    expect([json.code, jsonOf(json)]).toMatchObject([0, { ok: true, ready: true, unlooked: ["Guard rule", "Alert"], next: AGAIN }]);
    expect([dry.code, dry.out.slice(-2)]).toEqual([0, [`Guard rule and Alert would be skipped: ${why}`, "A run would remove 4 resource types"]]);
    // A kind that was not looked for was skipped, and the row says so: `unchanged` would say the run read it. The value keeps the state a program reads.
    expect(ran.out.filter((line) => line.startsWith("skipped")).map((line) => line.split(/ {2,}/)[1])).toEqual(["Guard rule", "Alert"]);
    expect((jsonOf(json).rows as { did: string }[]).filter((row) => row.did === "stay")).toHaveLength(3);
  });

  test("told to keep the data where the data is all that is left says so and exits 1, as does a run that met only what is not the install's: without this a removal of nothing reads as done", async () => {
    const data: RemovalRow[] = [{ object: "Store", state: "keep", detail: "poplin-sites" }, { object: "Account token", state: "stay", detail: "delete it at Stand-In Host" }];
    const others: RemovalRow[] = [{ object: "Jobs", state: "skip", detail: "poplin-jobs: it runs another program" }, { object: "Account token", state: "stay", detail: "delete it at Stand-In Host" }];
    const kept = await runLine(`uninstall stand-in --no-place --confirm ${NAME} --keep-data`, installed(() => removedOf(data)), { env: HELD });
    const skipped = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, installed(() => removedOf(others)), { env: HELD });

    expect([kept.code, kept.err.at(-1)]).toEqual([1, "Only the data remains, and --keep-data keeps it. Nothing changed."]);
    expect([skipped.code, skipped.err.at(-1)]).toEqual([1, "This account has no install. Nothing changed."]);
  });

  // Drift: a token the run cannot call its own may be all an earlier removal left. A stop that said no install was there would lose the one row that tells a person what to do about it.
  test("that meets nothing to remove but a token a person must judge reports the row, not an account with no install", async () => {
    const token: RemovalRow = { object: "Upload key", state: "stay", detail: "poplin upload key: whose it is cannot be told; if it is this install's, delete it at Stand-In Host", byHand: true };
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME} --json`, installed(() => removedOf([token])), { env: HELD });

    expect([ran.code, jsonOf(ran)]).toMatchObject([0, { ok: true, run: "apply", rows: [{ object: "Upload key", did: "stay", byHand: true }] }]);
  });

  // Drift: a kind the token could not look for may be all that an earlier removal left. A line that said only the data is left, or no install, would call the account clean.
  test("that meets nothing to remove, and could not look for a kind, says which kind beside what is left: without this an alert a removal left behind is never named again", async () => {
    const data: RemovalRow[] = [{ object: "Store", state: "keep", detail: "poplin-sites" }, UNLOOKED];
    const kept = await runLine("uninstall stand-in --no-place --dry-run --keep-data", installed(() => removedOf(data)), { env: HELD });
    const none = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, installed(() => removedOf([UNLOOKED])), { env: HELD });
    const why = "the account token lacks Rules: Edit";

    expect([kept.code, kept.err.at(-1)]).toEqual([1, `Only the data remains, and --keep-data keeps it. Guard rule would be skipped: ${why}. Nothing changed.`]);
    expect([none.code, none.err.slice(-2)]).toEqual([1, [`This account has no install. Guard rule may still exist: ${why}. Nothing changed.`, "Fix: add Rules: Edit and rerun this command, or delete them at Stand-In Host"]]);

    const keeping = `uninstall stand-in --no-place --confirm ${NAME} --keep-data --json`;
    const nexts = await Promise.all([keeping, "uninstall stand-in --no-place --dry-run --keep-data --json"].map(async (line) => jsonOf(await runLine(line, installed(() => removedOf(data)), { env: HELD }))));

    // A run names this command again, with `--keep-data` in its sentence as on its line; a dry run's sentence names no next run, and neither does its value.
    expect(nexts.map((stop) => [stop.next, String(stop.words).includes("rerun this command with --keep-data")])).toEqual([
      [{ step: "uninstall", command: `${AGAIN.command} --keep-data` }, true],
      [{ step: "none", command: null }, false],
    ]);
  });

  test("that leaves a kind says so in the shape of a whole removal's last line, with how many were removed and how many failed, exits 1, and with --json writes each row under `did`: without this a half removal reads as a whole one", async () => {
    const rows: RemovalRow[] = [
      { object: "Address", state: "remove", detail: "poplin.example.com" },
      { object: "Program", state: "fail", detail: "refused with status 500" },
    ];
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, installed(() => removedOf(rows, { ready: false })), { env: HELD });
    const json = await runLine(`uninstall stand-in --no-place --confirm ${NAME} --json`, installed(() => removedOf(rows, { ready: false })), { env: HELD });

    expect([ran.code, ran.out.slice(-2)]).toEqual([1, ["The run is incomplete: 1 resource type removed, 1 failed", "Next: rerun this command"]]);
    expect(jsonOf(json)).toMatchObject({ ok: false, run: "apply", ready: false, rows: [{ object: "Address", did: "remove" }, { object: "Program", did: "fail", detail: "refused with status 500" }] });
  });

  // Drift: a provider that asks to wait is waited for on the command's clock. Told nowhere, the command looks hung; told on stdout, it breaks the one JSON value a program reads.
  test("that the provider asks to wait says why on stderr in a pipe and with --json, on the progress line of a terminal, where the work shows again after it; the rows and the value are those of a run that never waited", async () => {
    const line = `uninstall stand-in --no-place --confirm ${NAME}`;
    const waits = (): Account => ({ ...installed(), rests: { in: "remove", seconds: 20 } });
    const said = "Stand-In Host asked to wait. Retrying in 20 s";
    const terminal = await runLine(line, waits(), { env: HELD, progress: true });
    const [piped, json, plain] = [await runLine(line, waits(), { env: HELD }), await runLine(`${line} --json`, waits(), { env: HELD, progress: true }), await runLine(`${line} --json`, installed(), { env: HELD })];

    expect([piped.code, piped.err, piped.slept, piped.out]).toEqual([0, [said], [20_000], [FOUND, ...REMOVED, ...DONE]]);
    expect([terminal.code, terminal.err, terminal.worked.slice(1, 4)]).toEqual([0, [], ["Removing the install", `${said} (Ctrl-C cancels)`, "Removing the install"]]);
    expect([json.code, json.err, json.worked, json.out]).toEqual([0, [said], [], plain.out]);
  });

  // Drift: a kind the provider asked to wait for longer than the run waits is no fault of the install and needs no permission: a row that read failed, or a next step that named a permission, would send a person the wrong way.
  test("that a provider's wait outlasted shows the kind as blocked, counts it so, and names this command as the next step, with no permission to add", async () => {
    const rows: RemovalRow[] = [
      { object: "Program", state: "remove", detail: "poplin" },
      { object: "Store", state: "block", detail: "removed 1 of the 2 files; then: Stand-In Host asked to wait for more than 5 minutes" },
    ];
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, installed(() => removedOf(rows, { ready: false })), { env: HELD });
    const json = jsonOf(await runLine(`uninstall stand-in --no-place --confirm ${NAME} --json`, installed(() => removedOf(rows, { ready: false })), { env: HELD }));

    expect([ran.code, ran.out.slice(-3)]).toEqual([
      1,
      ["blocked    Store                 removed 1 of the 2 files; then: Stand-In Host asked to wait for more than 5 minutes", "The run is incomplete: 1 resource type removed, 1 blocked", "Next: rerun this command"],
    ]);
    expect([json.ok, json.blocked, json.next, (json.rows as unknown[])[1]]).toEqual([false, [], AGAIN, { object: "Store", did: "block", detail: rows[1]?.detail }]);
  });

  // Drift: the wait is the one place a removal stands still, so it is where a person presses Ctrl-C. A command that went on, or ended with a crash's words, would not say that a rerun goes on.
  test("that the person stops during a wait ends as cancelled, says to rerun, and shows no row after the wait", async () => {
    const account: Account = { ...installed(), rests: { in: "remove", seconds: 20 } };
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, account, { env: HELD, stops: true });

    expect([ran.code, ran.err, ran.out, account.changes]).toEqual([1, ["Stand-In Host asked to wait. Retrying in 20 s", "Cancelled", "Rerun to resume"], [FOUND], 0]);
  });

  // Drift: the stop of a wait a person ended was built from the line as given, before the run resolved its place: its next step named no provider and no account, and a rerun of it landed elsewhere.
  test("that the person stops during a wait names this command again at the place the run resolved, its provider and the account the line chose included", async () => {
    const account: Account = { ...installed(), rests: { in: "remove", seconds: 20 } };
    const ran = await runLine(`uninstall stand-in --no-place --account first --keep-data --confirm ${NAME} --json`, account, { env: HELD, stops: true });

    expect([ran.code, jsonOf(ran).problem, (jsonOf(ran).next as { readonly command: string }).command]).toEqual([1, "stopped", "npx poplin uninstall stand-in --no-place --account first --keep-data"]);
  });

  // Drift: the listing a person sees before the proof is a dry run; a wait ended during it carried its rows keyed as a dry run's under `run: "apply"`. The stop says which run said the rows.
  test("that the person stops during a wait in the listing before the proof carries that listing's rows as a dry run's, keyed `will`, with `run` saying so", async () => {
    const account: Account = { ...installed(), rests: { in: "remove", seconds: 20, afterRows: true } };
    const ran = await runLine("uninstall stand-in --no-place --json", account, { env: HELD, asks: true, stops: true });

    expect(jsonOf(ran)).toMatchObject({ ok: false, problem: "stopped", run: "dry-run", ready: false, rows: WHOLE.map(({ object, state, detail, ...held }) => ({ object, will: state, detail, ...held })) });
  });

  // Drift: a wait the person ended after the rows lost them from the one JSON value: a row that said what to remove by hand, the only word of it, went with the stop, and the run after it had nothing left to say it.
  test("that the person stops during a wait after the rows carries the rows said so far in the one JSON value, as a run's are", async () => {
    const account: Account = { ...installed(), rests: { in: "remove", seconds: 20, afterRows: true } };
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME} --json`, account, { env: HELD, stops: true });

    expect(jsonOf(ran)).toMatchObject({ ok: false, problem: "stopped", run: "apply", ready: false, rows: WHOLE.map(({ object, state, detail, ...held }) => ({ object, did: state, detail, ...held })) });
  });
});

describe("what stops a removal before it starts", () => {
  // The install of another place is told with the fix under its sentence: the removal at that place, with the line's dry run, as the one JSON value names it.
  test.each<[string, Found<Where, Place>, (removal: Removal) => Removed<Where>, number, readonly string[]]>([
    ["an account that holds nothing of an install", { state: "none", place: PLACE, notes: [] }, () => removedOf([{ object: "Account token", state: "stay", detail: "delete it at Stand-In Host" }]), 1, ["This account has no install. Nothing changed."]],
    [
      "an install of another place than the one named",
      INSTALL,
      () => ({ ok: false, why: "other_place", words: "The install answers elsewhere. Nothing changed.", where: { kind: "place", name: "example.com" } }),
      1,
      ["The install answers elsewhere. Nothing changed.", "Fix: npx poplin uninstall stand-in --place example.com --dry-run"],
    ],
    ["a provider that gives no answer", INSTALL, () => ({ ok: false, why: "unreachable", words: "The host gave no usable answer. Nothing changed." }), 5, ["The host gave no usable answer. Nothing changed."]],
    ["a token the provider refuses", { state: "refused", why: "token", words: "The host refused the token." }, () => removedOf(WHOLE), 1, ["The host refused the token. Nothing changed."]],
  ])("%s ends the command with its sentence and its exit code, and nothing is removed: without this a person is not told why nothing happened", async (_what, scene, removed, code, lines) => {
    const account: Account = { ...emptyAccount(), scenes: [scene], removed };
    const ran = await runLine("uninstall stand-in --no-place --dry-run", account, { env: HELD });

    expect([ran.code, ran.err.slice(-lines.length), account.changes]).toEqual([code, [...lines], 0]);
  });

  // Drift: a person who chose the account at its question, and gave a word that is not the plan's, is sent on by a command that must land in the same account: one built before the choice lost it.
  test("a confirmation the provider refuses, after the account was chosen at its question, names this command again in that account", async () => {
    const words = "The confirmation does not match: poplin.example.com. Nothing changed.";
    const account: Account = { ...emptyAccount(), scenes: [{ state: "choice", question: accountQuestion({ kind: "none" }) }, INSTALL], removed: () => ({ ok: false, why: "not_confirmed", words }) };
    const ran = await runLine("uninstall stand-in --no-place --confirm wrong --json", account, { env: HELD, asks: true, typed: ["1"] });

    expect([ran.code, jsonOf(ran).problem, (jsonOf(ran).next as { readonly command: string }).command, account.changes]).toEqual([1, "not_confirmed", "npx poplin uninstall stand-in --no-place --account first", 0]);
  });

  // Drift: a program reads the problem, not the sentence. Told as a token that shows no such domain, it would send a person to the token's form in place of the option to give.
  test("an install that was started for another place than the one named stops the removal as other_place, with the provider's sentence, and nothing is removed", async () => {
    const account: Account = { ...emptyAccount(), scenes: [{ state: "refused", why: "other_place", words: "An install was started here for another place.", where: { kind: "place", name: "example.com" } }], removed: () => removedOf(WHOLE) };
    const ran = await runLine("uninstall stand-in --no-place --dry-run --json", account, { env: HELD });

    const next = { step: "uninstall", command: "npx poplin uninstall stand-in --place example.com --dry-run" };

    expect([ran.code, jsonOf(ran), account.changes]).toMatchObject([1, { ok: false, problem: "other_place", words: `An install was started here for another place. Nothing changed. Fix: ${next.command}`, next }, 0]);
  });

  test("a name the install needs that something else holds is said with its page, and nothing is asked of the provider's removal: without this a stranger's object is listed as poplin's", async () => {
    const account: Account = { ...emptyAccount(), scenes: [{ state: "held", words: "A program named poplin is in this account and is not poplin's.", address: "https://host.example.com/programs/poplin", after: "again", where: { kind: "none" } }] };
    const ran = await runLine(`uninstall stand-in --no-place --confirm ${NAME}`, account, { env: HELD });

    expect([ran.code, ran.err, account.removals]).toEqual([1, ["A program named poplin is in this account and is not poplin's.", "  https://host.example.com/programs/poplin", "Nothing changed", "Fix: npx poplin uninstall stand-in --no-place"], []]);
  });
});
