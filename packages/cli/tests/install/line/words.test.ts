// What a line hands its provider to read, by the work of its command.
// Without these an option of an install alone would still answer a repair or a removal through its variable: a value the install refuses would stop a repair for an answer it never reads.

import { expect, test } from "bun:test";

import { parseLogin } from "../../../../core/src/auth/logins";
import type { Installer } from "../../../../core/src/install/installer";
import { TOKEN_VARIABLE } from "../../../src/install/ask";
import { parseInstall } from "../../../src/install/first/parse";
import type { Parsed } from "../../../src/install/records";
import { parseUninstall } from "../../../src/install/remove/parse";
import { parseRepair } from "../../../src/install/repair/parse";
import { render, STEP } from "../../../src/install/line/command";
import { optionsOf } from "../../../src/install/line/words";
import { words } from "../../commands/support/command-line";
import { emptyAccount, standIn, TOKEN } from "../support/stand-in";

/** The one made-up provider, whose `--alias` is an option of an install alone, with the variable `POPLIN_ALIAS`. */
const PROVIDERS = [standIn(emptyAccount()) as Installer<unknown, unknown>];

/** The environment of a line whose token is in its variable, with a value for the install's own variable. */
function envOf(alias: string): Readonly<Record<string, string>> {
  return { [TOKEN_VARIABLE]: TOKEN, POPLIN_ALIAS: alias };
}

/** What a line that asks nothing came to: the place its provider read, or the stop it was refused with. */
function cameTo(parsed: Parsed<{ readonly asking: "never" | "terminal"; readonly where: unknown }>): unknown {
  if (parsed.kind === "plan") return parsed.plan.where;

  return parsed.kind === "stop" ? parsed.stop : parsed.kind;
}

test("the variable of an option of an install alone answers an install, and nothing on a repair or a removal, which a value the install refuses does not stop; a variable of an option of every work still answers them", () => {
  const install = ["stand-in", "--no-place", "--user", "you@example.com"];

  expect([cameTo(parseInstall(install, PROVIDERS, envOf("mine"), false, "linux")), cameTo(parseInstall(install, PROVIDERS, envOf("two words"), false, "linux"))]).toEqual([
    { kind: "none", alias: "mine" },
    { problem: "usage", exit: 2, lines: ["The account's name is one word"] },
  ]);
  // The place's variable is of options every work takes: it answers a repair as it did.
  expect([
    cameTo(parseRepair(["--repair", "--no-place"], PROVIDERS, envOf("two words"), false, "linux")),
    cameTo(parseUninstall(["stand-in", "--no-place", "--dry-run"], PROVIDERS, envOf("two words"), false, "linux")),
    cameTo(parseRepair(["--repair"], PROVIDERS, { ...envOf("two words"), POPLIN_PLACE: "example.com" }, false, "linux")),
  ]).toEqual([{ kind: "none" }, { kind: "none" }, { kind: "place", name: "example.com" }]);
});

/** The three lines: how each is read, the words before its options, and the value options of the command itself; the provider's own of that work are read off the provider. */
const LINES = [
  ["install", "install", ["stand-in"], [["--user", "<email>"]], (words: string[], env: Readonly<Record<string, string>>) => parseInstall(words, PROVIDERS, env, false, "linux")],
  ["doctor --repair", "repair", ["--repair"], [["--add-user", "<email>"]], (words: string[], env: Readonly<Record<string, string>>) => parseRepair(words, PROVIDERS, env, false, "linux")],
  ["uninstall", "remove", ["stand-in"], [["--confirm", "<text>"]], (words: string[], env: Readonly<Record<string, string>>) => parseUninstall(words, PROVIDERS, env, false, "linux")],
] as const;

/** Every value option of each line, with the line's reader: the command's own and the provider's of that work. */
const VALUED = LINES.flatMap(([command, work, lead, own, parse]) => {
  const provider = PROVIDERS[0];
  if (provider === undefined) throw new Error("no provider");

  const rows = [...own, ...optionsOf(provider, work).flatMap((row) => (row.value === null ? [] : [[row.flag, row.value] as const]))];

  return rows.map(([flag, value]) => [command, flag, value, [...lead], parse] as const);
});

// Drift: commander takes the word after a value option as its value, an option among them. --prefix --no-domain once installed under the domain the environment named, into a folder named --no-domain/.
// One rule where the line is read: a value option followed by another option of the line, or by nothing, lacks its value, refused as commander refuses one at the end of the line; any other word is the value.
test.each(VALUED)("%s %s given the next option in place of its value is refused as missing", (_command, flag, value, lead, parse) => {
  expect(cameTo(parse([...lead, flag, "--yes"], envOf("mine")))).toEqual({ problem: "usage", exit: 2, lines: [`${flag} requires a value`, `Usage: ${flag} ${value}`] });
});

/** The user a repair's plan adds, or the stop. */
function addedUser(parsed: Parsed<{ readonly addUser: unknown }>): unknown {
  if (parsed.kind === "plan") return parsed.plan.addUser;

  return parsed.kind === "stop" ? parsed.stop : parsed.kind;
}

// Drift: a rule that refused every value beginning with a dash refused the folder -team/ and the address -user@example.com, which the install had taken; the next commands that named them failed as written.
// The word after the flag is a value unless it is an option of the line: a dash-leading value is read, and a command that names one spells it as one word, which reads the same.
// A value is an option of the line by its head before its first `=` too, as `--place=example.com` is one; a head that is no option of the line leaves the value as typed, `=` and all.
test.each([
  ["install stand-in --no-place --user you@example.com --alias -x", { kind: "none", alias: "-x" }],
  ["install stand-in --no-place --user you@example.com --alias=-x", { kind: "none", alias: "-x" }],
  ["install stand-in --no-place --user you@example.com --alias=--team=1", { kind: "none", alias: "--team=1" }],
  ["install stand-in --no-place --user you@example.com --alias --adopt extra", { problem: "usage", exit: 2, lines: ["--alias requires a value", "Usage: --alias <name>"] }],
  ["install stand-in --no-place --user you@example.com --alias=--adopt=1", { problem: "usage", exit: 2, lines: ["--alias requires a value", "Usage: --alias <name>"] }],
  ["install stand-in --no-place --user you@example.com --alias", { problem: "usage", exit: 2, lines: ["--alias requires a value", "Usage: --alias <name>"] }],
])("%s: a dash-leading value is read, and an option or nothing in a value's place is refused", (line, came) => {
  expect(cameTo(parseInstall(words(`poplin ${line}`).slice(1), PROVIDERS, envOf("mine"), false, "linux"))).toEqual(came);
});

// Drift: the line was read twice, once with the provider as a subcommand and once flat, and a value option of the command's own left without a value threw in the first reading, before the provider was known:
// the stop named `<provider>` and lost the place and the account the line gave. One reading knows them all.
test("a value option of the command's own at the end of the line is refused with the provider, the place, and every choice the line gave kept in its step", () => {
  const parsed = parseUninstall(words("poplin uninstall stand-in --keep-data --place example.com --account first --dry-run --confirm").slice(1), PROVIDERS, envOf("mine"), false, "linux");
  const line = parsed.kind === "stop" ? parsed.line : undefined;

  expect([cameTo(parsed), line?.provider?.id, line?.at, line?.dryRun, line?.keepData]).toEqual([
    { problem: "usage", exit: 2, lines: ["--confirm requires a value", "Usage: --confirm <text>"] },
    "stand-in",
    { kind: "place", name: "example.com", account: "first" },
    true,
    true,
  ]);
});

// Drift: a value option that took the next flag as its value named a folder after it in the step the refusal printed, `--alias=--dry-run`, and one at the end of the line named the terminator, `--alias=--/`;
// a person who ran that step installed under a folder nobody meant. A word refused gives the step nothing, and the flag taken as a value is read as the flag it is.
test.each([
  ["install stand-in --place example.com --user you@example.com --json --alias --dry-run", true],
  ["install stand-in --place example.com --user you@example.com --json --dry-run --alias", true],
  ["install stand-in --place example.com --user you@example.com --alias --json", false],
])("%s: the step a refused line prints parses back into a plan that names no alias beyond the environment's, and no place beyond the one typed", (line, dryRun) => {
  const parsed = parseInstall(words(`poplin ${line}`).slice(1), PROVIDERS, envOf("mine"), false, "linux");
  const step = parsed.kind === "stop" ? (render(STEP.install, parsed.line).command ?? "") : "";
  const again = parseInstall([...words(step).slice(2), "--user", "you@example.com", "--yes"], PROVIDERS, envOf("mine"), false, "linux");

  expect([cameTo(parsed), parsed.kind === "stop" && parsed.json, step, again.kind === "plan" ? [again.plan.where, again.plan.mode.mode] : again.kind]).toEqual([
    { problem: "usage", exit: 2, lines: ["--alias requires a value", "Usage: --alias <name>"] },
    true,
    `npx poplin install stand-in --place example.com --alias mine${dryRun ? " --dry-run" : ""}`,
    [{ kind: "place", name: "example.com", alias: "mine" }, dryRun ? "dry-run" : "apply"],
  ]);
});

// Drift: a flag an option took as its value was read as missing at once, and its own value was left as a word: `--user --place example.com` retried at the environment's place, `--user --alias team` under the alias
// the environment named. The flag is a token again, and takes its own value from the next word.
test.each([
  ["install stand-in --user --place example.com --json", "npx poplin install stand-in --place example.com --alias mine"],
  ["install stand-in --no-place --user --alias team --json", "npx poplin install stand-in --no-place --alias team"],
])("%s: the flag an option took as its value is a token again, with its own value", (line, step) => {
  const parsed = parseInstall(words(`poplin ${line}`).slice(1), PROVIDERS, envOf("mine"), false, "linux");

  expect([cameTo(parsed), parsed.kind === "stop" && parsed.json, parsed.kind === "stop" ? render(STEP.install, parsed.line).command : ""]).toEqual([
    { problem: "usage", exit: 2, lines: ["--user requires a value", "Usage: --user <email>"] },
    true,
    step,
  ]);
});

// Drift: a flag joined by `=` to an option re-entered the reading as the flag: `--no-place=--dry-run` turned the dry run on, `--user=--` ended the options. A value joined by `=` is a value the person typed:
// a switch or an unknown option takes none, and a value option given a flag of the line that way is missing its value, with nothing re-entering.
test.each([
  ["install stand-in --no-place=--dry-run --user you@example.com", { problem: "usage", exit: 2, lines: ["--no-place takes no value"] }],
  ["install stand-in --no-place --yes=--json --user you@example.com", { problem: "usage", exit: 2, lines: ["--yes takes no value"] }],
  ["install stand-in --no-place --yes=--adopt --user you@example.com", { problem: "usage", exit: 2, lines: ["--yes takes no value"] }],
  ["install stand-in --no-place --user you@example.com --alias=--team", { kind: "none", alias: "--team" }],
])("%s: a value joined by `=` never re-enters the reading", (line, came) => {
  expect(cameTo(parseInstall(words(`poplin ${line}`).slice(1), PROVIDERS, envOf("mine"), false, "linux"))).toEqual(came);
});

// Drift: a flag joined by `=` to a value option re-entered the reading, so `--user=--alias team` named the alias `team` in the step, and `--user=--` ended the options and dropped the switches after it.
test.each([
  ["install stand-in --no-place --user=--alias team --json", "npx poplin install stand-in --no-place --alias mine"],
  ["install stand-in --no-place --user=-- --dry-run --json", "npx poplin install stand-in --no-place --alias mine --dry-run"],
])("%s: a value joined by `=` that spells a flag leaves the option missing its value, and the words after it are read as they are", (line, step) => {
  const parsed = parseInstall(words(`poplin ${line}`).slice(1), PROVIDERS, envOf("mine"), false, "linux");

  expect([cameTo(parsed), parsed.kind === "stop" && parsed.json, parsed.kind === "stop" ? render(STEP.install, parsed.line).command : ""]).toEqual([
    { problem: "usage", exit: 2, lines: ["--user requires a value", "Usage: --user <email>"] },
    true,
    step,
  ]);
});

// Drift: `--yes=--confirm=poplin-sites` on a removal re-entered the reading as the consent and the confirmed name, and removed the data; a value joined to a switch is one it does not take.
test("a confirmation joined to `--yes` is refused and grants no consent", () => {
  expect(cameTo(parseUninstall(["stand-in", "--no-place", "--yes=--confirm=poplin-sites"], PROVIDERS, envOf("mine"), false, "linux"))).toEqual({ problem: "usage", exit: 2, lines: ["--yes takes no value"] });
});

// Drift: a repair's line may leave its one provider out, and a word after the terminator was then taken for a provider that is none; on an install's line, which must name one, the same word was an unknown provider.
// A word after the terminator is a word too many.
test.each([
  ["doctor --repair", (words: string[]) => parseRepair(words, PROVIDERS, envOf("mine"), false, "linux"), ["--repair", "--no-place", "--json", "--", "stand-in"]],
  ["install", (words: string[]) => parseInstall(words, PROVIDERS, envOf("mine"), false, "linux"), ["--json", "--", "stand-in"]],
])("a word after the terminator on %s is a word too many, not a provider", (name, parse, words) => {
  expect(cameTo(parse(words))).toEqual({ problem: "usage", exit: 2, lines: ['Unexpected argument "stand-in"', `See: poplin ${name} --help`] });
});

// Drift: a flag of the line joined to the value an option took, `--user --alias=--dry-run`, named the folder `--dry-run` in the step: a person who ran that step installed under it. The word the option took
// is the token it is, `--alias` with a value joined, and a value joined that spells a flag is no value and no switch: the alias is missing it, and the step keeps neither.
test("a flag joined to the value an option took is no value and no switch, and the step keeps neither the option nor the value", () => {
  const parsed = parseInstall(words("poplin install stand-in --place example.com --json --user --alias=--dry-run").slice(1), PROVIDERS, envOf("mine"), false, "linux");
  const step = parsed.kind === "stop" ? (render(STEP.install, parsed.line).command ?? "") : "";

  expect([cameTo(parsed), parsed.kind === "stop" && parsed.json, step]).toEqual([
    { problem: "usage", exit: 2, lines: ["--user requires a value", "Usage: --user <email>"] },
    true,
    "npx poplin install stand-in --place example.com --alias mine",
  ]);
});

// Drift: the first of two readings threw on a value option left without its value, and the stop that followed named `<provider>` where the line had named one; the help after a flag taken as a value was lost the same way.
test("a value missing, the help, and a flag given twice are each seen whatever stands before them on the line", () => {
  const twice = ["stand-in", "--no-place", "--user", "--help", "--user", "you@example.com"];

  expect([
    parseInstall(twice, PROVIDERS, envOf("mine"), false, "linux").kind,
    cameTo(parseInstall(["stand-in", "--no-place", "--user", "--dry-run", "--user", "you@example.com"], PROVIDERS, envOf("mine"), false, "linux")),
    cameTo(parseInstall(["stand-in", "--no-place", "--user", "you@example.com", "--user", "you@example.com"], PROVIDERS, envOf("mine"), false, "linux")),
  ]).toEqual(["help", { problem: "usage", exit: 2, lines: ["--user requires a value", "Usage: --user <email>"] }, { problem: "usage", exit: 2, lines: ["--user is given twice"] }]);
});

// Drift: with two providers that declare one switch, the switch given a value on the line of the second was said to be the first's alone; the line's own provider declares it, so it takes no value.
test("a switch two providers declare, given a value on the line of one, takes no value", () => {
  const two = [standIn(emptyAccount()), standIn(emptyAccount(), "other-host")] as Installer<unknown, unknown>[];

  expect(cameTo(parseRepair(["--repair", "other-host", "--no-place=oops"], two, envOf("mine"), false, "linux"))).toEqual({ problem: "usage", exit: 2, lines: ["--no-place takes no value"] });
});

test("a repair's line reads a dash-leading address, and the step that lets such a person in names it as one word, which reads back as the same address", () => {
  const login = parseLogin("-user@example.com");
  if (!login.ok) throw new Error("the address was not read");

  const step = render(STEP.repair, { provider: PROVIDERS[0], several: false, at: { kind: "none" }, dryRun: false, keepData: false, update: false, user: login.value, platform: "linux" }).command ?? "";

  const typed = addedUser(parseRepair(["--repair", "--no-place", "--add-user", "-user@example.com"], PROVIDERS, envOf("mine"), false, "linux"));
  const named = addedUser(parseRepair(words(step).slice(2), PROVIDERS, envOf("mine"), false, "linux"));

  expect([typed, step.endsWith("--add-user=-user@example.com"), named]).toEqual(["-user@example.com", true, "-user@example.com"]);
});
