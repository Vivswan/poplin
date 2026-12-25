// The database of the person's own as the Worker is told of it and as a person names it: the variable and the secret read back, and each answer of the options held to its rule.
// Without these a value the install writes could be one the Worker refuses, an address the Worker cannot reach could be taken, or the token could be asked for on the line.

import { describe, expect, test } from "bun:test";
import type { Read } from "@poplin/core/src/install/installer";
import { databaseText, heldToken, readDatabaseAnswer, readDatabaseBinding, readDatabaseToken, readGivenToken, tokenQuestion, tokenShaped } from "../../../../../src/shared/install/pieces/database/own-database";

/** The one line an address that is no origin is answered with. */
const ORIGIN_LINE = "--database-url takes an origin, such as https://my-database-example.turso.io: a scheme and a host, with no path";

/** The one line an address at the installing machine is answered with. */
const LOCAL_LINE = "--database-url names this machine, which the Worker cannot reach: name the server by a hostname the internet resolves";

/** The one line an address that is an IP address is answered with. */
const IP_LINE = "--database-url names an IP address, which the Worker cannot reach: name the server by its hostname";

/** A database as a person names it. */
const NAMED = { url: "https://my-database-example.turso.io" } as const;

/** The options that name it, by the name without the dashes. */
const LIBSQL = [
  ["database", "libsql"],
  ["database-url", "https://my-database-example.turso.io"],
] as const;

/** A token, made up, and no secret of anybody's. */
const TOKEN = "example-database-token";

/** Read the options a test wrote by hand. */
function answerOf(flags: readonly (readonly [string, string | true])[], env: Readonly<Record<string, string>> = {}): ReturnType<typeof readDatabaseAnswer> {
  return readDatabaseAnswer({ flags: new Map(flags), env, work: "install" });
}

/** What a question's answer comes to, in one word. */
function cameTo(read: Read<string>): string {
  if (read.ok) return `done ${read.where}`;

  return read.why === "refused" ? `refused: ${read.refused}` : `asks ${read.open.map((question) => question.key).join(", ")}`;
}

describe("the Worker's variable and secret", () => {
  // Drift: the variable is written by the install and read by the Worker, two files apart. A value one writes and the other refuses leaves a Worker that cannot start, with no test between them.
  test("the value the install writes is the value the Worker reads, its secret reads back as the token, and a row names the database by its host", () => {
    const spelled = ["HTTPS://My-Database-Example.turso.io", "https://my-database-example.turso.io:443", "https://my-database-example.turso.io/"].map((url) => readDatabaseBinding({ url }));

    expect([readDatabaseBinding(NAMED), ...spelled, readDatabaseToken(TOKEN), databaseText(NAMED)]).toEqual([
      { ok: true, value: NAMED },
      { ok: true, value: NAMED },
      { ok: true, value: NAMED },
      { ok: true, value: NAMED },
      TOKEN,
      "my-database-example.turso.io",
    ]);
  });

  // Drift: the variable is text anybody who may write the Worker can set. One refused by the key that is wrong, and never by a value, is what the Worker shows.
  test.each([
    ["no variable", undefined, "absent"],
    ["text", "https://my-database-example.turso.io", "bad-shape"],
    ["an object with no key", {}, "bad-shape"],
    ["a key too many", { ...NAMED, token: "x" }, "bad-shape"],
    ["an address that is no text", { url: 7 }, "bad-url"],
    ["an address with a path", { url: "https://my-database-example.turso.io/v3" }, "bad-url"],
    ["an address with two slashes at its end", { url: "https://my-database-example.turso.io//" }, "bad-url"],
    ["an address over http, which would send the token in clear", { url: "http://sqld.example.com:8080" }, "bad-url"],
    ["an address of Turso's own scheme, which the Worker's fetch does not speak", { url: "libsql://my-database-example.turso.io" }, "bad-url"],
    ["an address that is an IP address, which the Worker cannot reach", { url: "https://203.0.113.5" }, "bad-url"],
    ["an address at the installing machine, which the Worker cannot reach", { url: "http://localhost:8080" }, "bad-url"],
  ])("refuses %s by its key alone", (_name, binding, refusal) => {
    expect<unknown>(readDatabaseBinding(binding)).toEqual({ ok: false, refusal });
  });

  test.each([
    ["no secret", undefined],
    ["a secret that is no text", 7],
    ["a token with a space", "two words"],
    ["a token of nothing", ""],
  ])("reads %s as no token", (_name, raw) => {
    expect(readDatabaseToken(raw)).toBeUndefined();
  });
});

describe("the options", () => {
  // Drift: each answer is read once, here. A default that moved, an address left with its slash, or a variable taken over its option would reach the Worker's variable.
  test.each([
    ["the database poplin makes, with nothing said", [], {}, { kind: "d1" }],
    ["a database of the person's own, by its options", LIBSQL, {}, { kind: "libsql", database: NAMED }],
    ["the same by its variables", [], { POPLIN_DATABASE: "libsql", POPLIN_DATABASE_URL: "https://my-database-example.turso.io" }, { kind: "libsql", database: NAMED }],
    ["an option over its variable", LIBSQL, { POPLIN_DATABASE_URL: "https://other.example.com" }, { kind: "libsql", database: NAMED }],
    ["an address with a slash at its end", [LIBSQL[0], ["database-url", "https://my-database-example.turso.io/"]], {}, { kind: "libsql", database: NAMED }],
    ["an address naming the scheme's own port, which the parser leaves out", [LIBSQL[0], ["database-url", "https://my-database-example.turso.io:443"]], {}, { kind: "libsql", database: NAMED }],
    ["an address in Turso's own scheme, read as https", [LIBSQL[0], ["database-url", "libsql://my-database-example.turso.io"]], {}, { kind: "libsql", database: NAMED }],
    ["an address with a port, of a sqld of one's own", [LIBSQL[0], ["database-url", "https://sqld.example.com:8443"]], {}, { kind: "libsql", database: { url: "https://sqld.example.com:8443" } }],
    ["a variable set to nothing as none given", [], { POPLIN_DATABASE: "" }, { kind: "d1" }],
  ] as const)("reads %s", (_name, flags, env, answer) => {
    expect(answerOf(flags, env)).toEqual(answer);
  });

  test.each([
    ["a database that is neither", [["database", "postgres"]], {}, "--database takes d1 or libsql"],
    ["an address with the database the install makes", [["database-url", "https://my-database-example.turso.io"]], {}, "--database-url needs --database libsql"],
    ["an address variable with the database the install makes", [], { POPLIN_DATABASE_URL: "https://my-database-example.turso.io" }, "POPLIN_DATABASE_URL needs --database libsql"],
    ["an address variable beside the database the line chose", [["database", "d1"]], { POPLIN_DATABASE_URL: "https://my-database-example.turso.io" }, "POPLIN_DATABASE_URL is set beside --database d1: unset it, or pass --database libsql"],
    [
      "an address variable beside a database variable that says d1",
      [],
      { POPLIN_DATABASE: "d1", POPLIN_DATABASE_URL: "https://my-database-example.turso.io" },
      "POPLIN_DATABASE_URL is set beside POPLIN_DATABASE, which says d1: unset one of them, or set POPLIN_DATABASE to libsql",
    ],
    ["libsql with nothing named", [["database", "libsql"]], {}, "--database libsql needs --database-url <url> (or POPLIN_DATABASE_URL)"],
    ["an address with a path", [LIBSQL[0], ["database-url", "https://my-database-example.turso.io/v3/pipeline"]], {}, ORIGIN_LINE],
    ["an address with two slashes at its end, a path", [LIBSQL[0], ["database-url", "https://my-database-example.turso.io//"]], {}, ORIGIN_LINE],
    ["an address over http, which would send the token in clear", [LIBSQL[0], ["database-url", "http://sqld.example.com:8080"]], {}, "--database-url takes an https address: the Worker sends the token with every request, and http would send it in clear"],
    ["an address with a login", [LIBSQL[0], ["database-url", "https://octocat:hush@my-database-example.turso.io"]], {}, ORIGIN_LINE],
    ["an address of another scheme", [LIBSQL[0], ["database-url", "wss://my-database-example.turso.io"]], {}, ORIGIN_LINE],
    ["an address of one label, which no Worker resolves", [LIBSQL[0], ["database-url", "https://sqld"]], {}, ORIGIN_LINE],
    ["an address that is an IP address", [LIBSQL[0], ["database-url", "https://203.0.113.5:8080"]], {}, IP_LINE],
    ["an address that is an IPv6 address", [LIBSQL[0], ["database-url", "https://[2001:db8::1]:8080"]], {}, IP_LINE],
    ["an address at localhost, which answers on the installing machine alone", [LIBSQL[0], ["database-url", "http://localhost:8080"]], {}, LOCAL_LINE],
    ["an address under localhost", [LIBSQL[0], ["database-url", "https://sqld.localhost"]], {}, LOCAL_LINE],
    ["an address of nothing", [LIBSQL[0], ["database-url", ""]], {}, ORIGIN_LINE],
  ] as const)("refuses %s in one line", (_name, flags, env, refused) => {
    expect(answerOf(flags, env)).toMatchObject({ refused });
  });

  // Drift: a refusal of the database carried the address as typed, which the step that named it was refused for in turn; and an address the rule refuses beside `--database d1` turned the step to `--database libsql`.
  test.each([
    ["libsql with nothing named", [["database", "libsql"]], { kind: "libsql", named: {} }],
    ["libsql with an address the rule refuses", [LIBSQL[0], ["database-url", "http://localhost:8080"]], { kind: "libsql", named: {} }],
    ["an address with no database", [["database-url", "https://my-database-example.turso.io"]], { kind: "libsql", named: { url: "https://my-database-example.turso.io" } }],
    ["an address the rule refuses with the database poplin makes", [["database", "d1"], ["database-url", "https://203.0.113.5"]], { kind: "d1" }],
    ["a database that is neither", [["database", "postgres"], ["database-url", "https://my-database-example.turso.io"]], undefined],
  ] as const)("a refusal of %s keeps the address the rule takes, and the database the line said where none is", (_name, flags, kept) => {
    expect((answerOf(flags, {}) as { readonly kept?: unknown }).kept).toEqual(kept);
  });

  // Drift: an address left in the environment beside `--database d1` on the line turned the line that goes on to `--database libsql`, so the step after the refusal changed where the records go.
  test("an address variable beside the database the line chose keeps that choice, and one beside no choice keeps the address it names", () => {
    const env = { POPLIN_DATABASE_URL: "https://my-database-example.turso.io" };
    const kept = (flags: readonly (readonly [string, string | true])[], more: Readonly<Record<string, string>> = {}): unknown => (answerOf(flags, { ...env, ...more }) as { readonly kept?: unknown }).kept;

    expect([kept([["database", "d1"]]), kept([], { POPLIN_DATABASE: "d1" }), kept([])]).toEqual([{ kind: "d1" }, { kind: "d1" }, { kind: "libsql", named: { url: "https://my-database-example.turso.io" } }]);
  });
});

describe("the token", () => {
  // Drift: a variable with a space in it is refused in a line that never quotes it; a quoted one would print a secret.
  test("reads the variable, nothing for one that is not set or holds nothing, and refuses one with a space in it without quoting it", () => {
    expect([readGivenToken({ POPLIN_DATABASE_TOKEN: ` ${TOKEN} ` }), readGivenToken({}), readGivenToken({ POPLIN_DATABASE_TOKEN: "" }), readGivenToken({ POPLIN_DATABASE_TOKEN: "two words" })]).toEqual([
      TOKEN,
      undefined,
      undefined,
      { refused: "POPLIN_DATABASE_TOKEN holds a space or a character a token cannot" },
    ]);
  });

  // Drift: a repair and a removal learn at the look whether the records are read: the variable goes to the look as the environment holds it, and a shape check before the look refused runs that never read it.
  test("holds the variable as the environment has it, trimmed, for the look to check; and tells a token's shape apart from a text with a space or a character a token cannot hold", () => {
    expect([heldToken({ POPLIN_DATABASE_TOKEN: ` ${TOKEN} ` }), heldToken({ POPLIN_DATABASE_TOKEN: "two words" }), heldToken({}), heldToken({ POPLIN_DATABASE_TOKEN: " " })]).toEqual([TOKEN, "two words", undefined, undefined]);
    expect([tokenShaped(TOKEN), tokenShaped("two words"), tokenShaped("")]).toEqual([true, false, false]);
  });

  // Drift: the token's question is the one the command hides what is typed at. One asked without that mark shows the secret.
  test("asks the token with what is typed hidden, by its rule, and names the variable that gives it, or says to set it anew where it holds a text of no token's shape", () => {
    const question = tokenQuestion((token): Read<string> => ({ ok: true, where: token }));
    const anew = tokenQuestion((token): Read<string> => ({ ok: true, where: token }), "reset");

    expect([question.key, question.name, question.ask, question.give, question.secret]).toEqual(["database_token", "database token", "Database token (hidden):", "set POPLIN_DATABASE_TOKEN", true]);
    expect([anew.give, anew.secret]).toEqual(["set POPLIN_DATABASE_TOKEN to the token: it holds a space or a character a token cannot", true]);
    expect([cameTo(question.answer(` ${TOKEN} `)), cameTo(question.answer("")), cameTo(question.answer("two words"))]).toEqual([`done ${TOKEN}`, "refused: The input is empty", "refused: The input holds a space or a character a token cannot"]);
  });
});
