import { describe, expect, test } from "bun:test";

import type { Installer } from "../../../../core/src/install/installer";
import { TOKEN_VARIABLE } from "../../../src/install/ask";
import { parseInstall } from "../../../src/install/first/parse";
import type { ParsedInstall, Plan } from "../../../src/install/records";
import { words } from "../../commands/support/command-line";
import { emptyAccount, standIn, TOKEN } from "../support/stand-in";

/** Two made-up providers: the second declares an option the first has not, so an option of one can be given to the other. */
const PROVIDERS: readonly Installer<unknown, unknown>[] = [
  standIn(emptyAccount()) as Installer<unknown, unknown>,
  { ...standIn(emptyAccount(), "other-host"), name: "Other Host", options: [{ flag: "--region", value: "<name>", about: "where it runs", variable: null }] } as Installer<unknown, unknown>,
];

/** The environment of a run whose token is in its variable. */
const HELD = { [TOKEN_VARIABLE]: TOKEN };

/** Every answer a run needs, as options. */
const ANSWERS = "--no-place --user you@example.com";

function parsed(line: string, env: Readonly<Record<string, string | undefined>> = {}, canAsk = false): ParsedInstall {
  return parseInstall(words(`poplin ${line}`).slice(1), PROVIDERS, env, canAsk, "linux");
}

/** The plan of a line, without its provider: the answers and how the run goes. */
function planOf(line: string, env: Readonly<Record<string, string | undefined>> = {}, canAsk = false): Omit<Plan, "provider"> | ParsedInstall {
  const read = parsed(line, env, canAsk);
  if (read.kind !== "plan") return read;

  const { provider: _provider, ...plan } = read.plan;

  return plan;
}

/** The lines and the exit of a refused line. */
function refusal(line: string, env: Readonly<Record<string, string | undefined>> = {}, canAsk = false): unknown {
  const read = parsed(line, env, canAsk);
  if (read.kind !== "stop") return read;

  if (read.stop.problem === "usage") return read.stop.lines;

  return read.stop.problem === "missing_answer" ? read.stop.missing.map((one) => one.key) : read.stop;
}

describe("a line that gives every answer", () => {
  const login = "you@example.com";
  const token = { from: "environment", token: TOKEN };
  const fixed = { json: false, asking: "never", login, token };
  const apply = { mode: "apply", adopt: "no", wait: true, login: "no" };

  test.each([
    ["without a place", `install stand-in ${ANSWERS}`, { ...fixed, where: { kind: "none" }, mode: apply }],
    ["under a place", "install stand-in --place example.com --user you@example.com", { ...fixed, where: { kind: "place", name: "example.com" }, mode: apply }],
    ["an option joined to its value", "install stand-in --place=example.com --user=You@Example.com", { ...fixed, where: { kind: "place", name: "example.com" }, mode: apply }],
    ["the shared options before the provider", "install --user you@example.com --json stand-in --no-place", { ...fixed, json: true, where: { kind: "none" }, mode: apply }],
    ["the provider's own option before the provider", "install --no-place stand-in --user you@example.com", { ...fixed, where: { kind: "none" }, mode: apply }],
    ["the provider's own second option", `install stand-in ${ANSWERS} --account second`, { ...fixed, where: { kind: "none", account: "second" }, mode: apply }],
    ["the provider's option of an install alone", `install stand-in ${ANSWERS} --alias mine`, { ...fixed, where: { kind: "none", alias: "mine" }, mode: apply }],
    ["a dry run", `install stand-in ${ANSWERS} --dry-run`, { ...fixed, where: { kind: "none" }, mode: { mode: "dry-run", adopt: "no" } }],
    ["a dry run of a run that adopts", `install stand-in ${ANSWERS} --dry-run --adopt`, { ...fixed, where: { kind: "none" }, mode: { mode: "dry-run", adopt: "yes" } }],
    ["every switch of a run", `install stand-in ${ANSWERS} --adopt --no-wait --log-in --yes`, { ...fixed, where: { kind: "none" }, mode: { mode: "apply", adopt: "yes", wait: false, login: "yes" } }],
    ["no login of this computer", `install stand-in ${ANSWERS} --no-log-in`, { ...fixed, where: { kind: "none" }, mode: apply }],
  ])("%s is read into one plan that asks nothing: without this a typed answer is dropped or read as another", (_name, line, plan) => {
    expect<unknown>(planOf(line, HELD)).toEqual(plan);
  });

  test("the variables answer what the options leave open, and an option wins over its variable: without this an agent that sets variables is asked", () => {
    const env = { ...HELD, POPLIN_USER: "env@example.com", POPLIN_PLACE: "example.org" };

    expect(planOf("install stand-in", env)).toMatchObject({ asking: "never", where: { kind: "place", name: "example.org" }, login: "env@example.com" });
    expect(planOf("install stand-in --no-place --user you@example.com", env)).toMatchObject({ where: { kind: "none" }, login: "you@example.com" });
    expect(planOf("install stand-in", { ...env, POPLIN_USER: "" })).toMatchObject({ kind: "stop" });
  });

  test("a token that is piped is read later, and makes the run one that asks nothing even on a terminal: without this a pipe would be asked a question", () => {
    expect(planOf(`install stand-in ${ANSWERS} --token-stdin`, {}, true)).toMatchObject({ asking: "never", token: { from: "stdin" }, mode: { mode: "apply", adopt: "no", login: "no" } });
  });
});

describe("a line on a terminal", () => {
  test("holds each answer that was given and leaves the rest to ask, and --yes turns the asking off: without this a person is asked for what they typed", () => {
    const open = planOf("install stand-in", {}, true);

    expect(open).toMatchObject({ asking: "terminal", login: undefined, token: undefined, where: { known: false }, mode: { mode: "apply", adopt: "ask", wait: true, login: "ask" } });
    expect(planOf(`install stand-in ${ANSWERS} --adopt --no-log-in`, HELD, true)).toMatchObject({
      asking: "terminal",
      login: "you@example.com",
      token: TOKEN,
      where: { known: true, where: { kind: "none" } },
      mode: { mode: "apply", adopt: "yes", login: "no" },
    });
    expect(planOf(`install stand-in ${ANSWERS} --yes`, HELD, true)).toMatchObject({ asking: "never", mode: { adopt: "no", login: "no" } });
  });

  test("with no provider named it asks which, and with --yes or --json it does not: without this a script would hang on the question", () => {
    const picked = parsed("install --dry-run", {}, true);

    expect(parsed("install", {}, true)).toMatchObject({ kind: "pick", json: false });
    expect<unknown>(picked.kind === "pick" ? picked.named(PROVIDERS[0] as Installer<unknown, unknown>) : picked).toMatchObject({ kind: "plan", plan: { asking: "terminal", mode: { mode: "dry-run" }, provider: { id: "stand-in" } } });
    expect(parsed("install --json", {}, true)).toMatchObject({ kind: "list", json: true });
    expect(refusal("install --yes", {}, true)).toEqual(["provider"]);
  });
});

describe("a line that is refused", () => {
  test.each([
    ["both forms of one answer", "install stand-in --place example.com --no-place --user you@example.com", ["--place and --no-place are mutually exclusive"]],
    ["both forms of the login offer", `install stand-in ${ANSWERS} --log-in --no-log-in`, ["--log-in and --no-log-in are mutually exclusive"]],
    ["a dry run that logs in", `install stand-in ${ANSWERS} --dry-run --log-in`, ["--dry-run and --log-in are mutually exclusive"]],
    ["a dry run that does not log in", `install stand-in ${ANSWERS} --dry-run --no-log-in`, ["--dry-run and --no-log-in are mutually exclusive"]],
    ["a dry run that does not wait", `install stand-in ${ANSWERS} --dry-run --no-wait`, ["--dry-run and --no-wait are mutually exclusive"]],
    ["the token given twice", `install stand-in ${ANSWERS} --token-stdin`, [`${TOKEN_VARIABLE} and --token-stdin are mutually exclusive`]],
    ["an option twice", "install stand-in --no-place --no-place", ["--no-place is given twice"]],
    ["a shared option twice", `install stand-in ${ANSWERS} --yes --yes`, ["--yes is given twice"]],
    ["an email that is none", "install stand-in --no-place --user you", ["--user requires an email address"]],
    ["an email with nothing in it", 'install stand-in --no-place --user ""', ["--user requires an email address"]],
    ["a place the provider refuses", "install stand-in --place UPPER --user you@example.com", ['--place takes a name alone, such as example.com: "UPPER"']],
    ["an option with no value", "install stand-in --no-place --user", ["--user requires a value", "Usage: --user <email>"]],
    ["a repair", `install stand-in ${ANSWERS} --repair`, ["Unknown option --repair", "Fix: npx poplin doctor --repair stand-in --no-place"]],
    ["an update", `install stand-in ${ANSWERS} --update`, ["Unknown option --update", "Fix: npx poplin update"]],
    ["a force", `install stand-in ${ANSWERS} --force`, ["Unknown option --force", "Fix: remove the existing install first with npx poplin uninstall stand-in --no-place"]],
    ["the token as an argument", `install stand-in ${ANSWERS} --token=abc`, ["Unknown option --token", `Fix: pass --token-stdin or set ${TOKEN_VARIABLE}`]],
    ["a bucket key's id as an argument", `install stand-in ${ANSWERS} --storage-key-id=AKIAEXAMPLE`, ["Unknown option --storage-key-id", "Fix: set POPLIN_STAND_IN_KEY_ID and POPLIN_STAND_IN_SECRET, or answer the questions"]],
    [
      "a bucket key's secret as an argument",
      `install stand-in ${ANSWERS} --storage-key-secret=hush`,
      ["Unknown option --storage-key-secret", "Fix: set POPLIN_STAND_IN_KEY_ID and POPLIN_STAND_IN_SECRET, or answer the questions: a secret on the line lands in the shell's history"],
    ],
    ["a bucket key's id as an argument to the other provider", "install other-host --storage-key-id=AKIAEXAMPLE", ["Unknown option --storage-key-id", "Fix: set POPLIN_OTHER_HOST_KEY_ID and POPLIN_OTHER_HOST_SECRET, or answer the questions"]],
    ["a switch given a value", "install stand-in --no-place=true --user you@example.com", ["--no-place takes no value"]],
    ["the help given a value", "install stand-in --no-place --help=foo --user you@example.com", ["--help takes no value"]],
    ["the version given a value", "install stand-in --no-place --version=3 --user you@example.com", ["--version takes no value"]],
    ["an option nothing has, given a value", "install stand-in --no-place --loud=--dry-run --user you@example.com", ["Unknown option --loud", "See: poplin install stand-in --help"]],
    ["a stray given a value", `install stand-in ${ANSWERS} --repair=foo`, ["Unknown option --repair", "Fix: npx poplin doctor --repair stand-in --no-place"]],
    ["an option of another provider", `install stand-in ${ANSWERS} --region west`, ["--region is an option of other-host, not of stand-in"]],
    ["a provider's option given to the other", "install other-host --place example.com", ["--place is an option of stand-in, not of other-host"]],
    ["a provider's option with no provider named", "install --no-place", ["--no-place is an option of stand-in", "Usage: poplin install stand-in --no-place"]],
    ["a value that starts with a dash, unjoined", `install stand-in ${ANSWERS} --account --yes`, ["--account requires a value", "Usage: --account <id>"]],
    ["an option nothing has", `install stand-in ${ANSWERS} --loud`, ["Unknown option --loud", "See: poplin install stand-in --help"]],
    ["an option one letter off", `install stand-in ${ANSWERS} --dry-rum`, ["Unknown option --dry-rum", "Did you mean --dry-run?"]],
    ["a provider that is none", "install nowhere --yes", ['Unknown provider "nowhere"', "See: poplin install"]],
    ["a provider one letter off", "install stand-on", ['Unknown provider "stand-on"', "Did you mean poplin install stand-in?"]],
    ["a word too many", `install stand-in extra ${ANSWERS}`, ['Unexpected argument "extra"', "See: poplin install stand-in --help"]],
    ["a word after the terminator", `install stand-in ${ANSWERS} -- --no-place`, ['Unexpected argument "--no-place"', "See: poplin install stand-in --help"]],
    ["a second terminator", `install stand-in ${ANSWERS} -- --`, ['Unexpected argument "--"', "See: poplin install stand-in --help"]],
    ["an unknown option before the terminator", `install stand-in ${ANSWERS} --typo -- --`, ["Unknown option --typo", "See: poplin install stand-in --help"]],
    ["a word after a terminator a value option took", "install stand-in --no-place --user -- --version", ["--user requires a value", "Usage: --user <email>"]],
    ["a word before the provider", `install extra stand-in ${ANSWERS}`, ['Unexpected argument "extra"', "See: poplin install stand-in --help"]],
  ])("%s is refused with one line that says what to type: without this a contradiction would reach the run", (_name, line, lines) => {
    expect(refusal(line, HELD)).toEqual(lines);
    expect(parsed(line, HELD)).toMatchObject({ kind: "stop", stop: { exit: 2 } });
  });

  test("a token of the wrong form in the variable is refused before any request, and is not quoted: without this a mistyped token is sent, or printed", () => {
    const lines = refusal(`install stand-in ${ANSWERS}`, { [TOKEN_VARIABLE]: "not-a-token" });

    expect(lines).toEqual([`${TOKEN_VARIABLE} is not a Stand-In Host account token`]);
  });

  test.each([
    ["nothing given", "install stand-in --yes", {}, ["where", "user", "token"]],
    ["the place given", "install stand-in --no-place --yes", {}, ["user", "token"]],
    ["all but the token", `install stand-in ${ANSWERS} --yes`, {}, ["token"]],
    ["all but the login", "install stand-in --no-place", HELD, ["user"]],
    ["no terminal and no --yes", "install stand-in", {}, ["where", "user", "token"]],
  ])("a run that asks nothing names every missing answer, %s: without this an agent learns of one answer a run", (_name, line, env, missing) => {
    expect(refusal(line, env)).toEqual(missing);
    expect(parsed(line, env)).toMatchObject({ kind: "stop", stop: { exit: 2, problem: "missing_answer" } });
  });

  // Drift: another provider's value option, or the provider's own with no provider named, took the `--json` after it as its value, and the refusal came as prose with nothing on stdout: a flag of the line in a value's place
  // is the flag, whoever the option belongs to.
  test.each([
    ["another provider's option", `install stand-in ${ANSWERS} --region --json`, ["--region is an option of other-host, not of stand-in"]],
    ["the provider's option with no provider named", "install --place --json", ["--place is an option of stand-in", "Usage: poplin install stand-in --place"]],
  ])("the flag after %s is the flag, and the refusal answers in JSON", (_name, line, lines) => {
    expect(parsed(line, HELD)).toMatchObject({ kind: "stop", json: true, stop: { problem: "usage", lines } });
  });

  // Drift: the provider was read before a flag an option took re-entered the reading, and `--user --region other-host` named other-host, which the re-entered `--region` had taken as its value.
  test("the provider is read after every re-entry, so a word a re-entered flag takes names none", () => {
    expect([parsed("install --user --region other-host --json", HELD), parsed("install --user --place stand-in --help", HELD)]).toMatchObject([
      { kind: "stop", json: true, stop: { lines: ["--user requires a value", "Usage: --user <email>"] }, line: { provider: undefined } },
      { kind: "help", provider: undefined },
    ]);
  });

  test("a refusal keeps whether JSON was asked for, so the caller can answer in kind: without this an agent's refusal is prose alone", () => {
    expect(parsed("install stand-in --yes --json")).toMatchObject({ kind: "stop", json: true });
    expect(parsed("install stand-in --yes")).toMatchObject({ kind: "stop", json: false });
  });
});

describe("help and version", () => {
  test("--help is answered whatever else is on the line, for the provider the line names: without this a wrong line could not ask how to be right", () => {
    expect(parsed("install --help")).toEqual({ kind: "help", provider: undefined });
    expect(parsed("install stand-in --place --help")).toMatchObject({ kind: "help", provider: { id: "stand-in" } });
    expect(parsed("install --repair other-host --help")).toMatchObject({ kind: "help", provider: { id: "other-host" } });
    expect(parsed("install other-host --region stand-in --help")).toMatchObject({ kind: "help", provider: { id: "other-host" } });
    expect(parsed("install --user stand-in other-host --help")).toMatchObject({ kind: "help", provider: { id: "other-host" } });
    expect(parsed("install --version")).toEqual({ kind: "version" });
  });
});
