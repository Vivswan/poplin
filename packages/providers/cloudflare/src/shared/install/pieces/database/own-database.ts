// A database of the person's own, a libSQL server such as sqld or Turso, that an install keeps every record in, in place of the D1 database the install makes: what the Worker is told of it, and how a person names it.
//
//   DATABASE        a variable of the Worker, JSON: { url }
//   DATABASE_TOKEN  a secret of the Worker: the bearer token's text
//
//   url   an origin as the parser spells it: a scheme and a host, no path, no slash at its end, the scheme's own port left out, taken with a slash at its end or that port named
//         the server's pipeline answers under it (docs/HRANA_3_SPEC.md of the libsql repository)
//         Turso writes a database's address as libsql://, which its HTTP API answers under https:// (docs.turso.tech/sdk/http/reference): an address so written is read as https://
//
// The options and the variable a person names the server by are the install's alone: a repair and a removal read the Worker's own variable.
// The token has no option: a secret on a command line lands in the shell's history.
// It comes from one variable, or one question.
// Nothing here logs, and no answer carries the token.

import type { LibsqlPlace } from "@poplin/core/src/database/libsql/driver";
import type { Given, OptionRow, Question, Read, VariableOnly } from "@poplin/core/src/install/installer";
import * as v from "valibot";
import { saidOf, sourceOf } from "../own/answer";
import { hostOf, originRefusal, spelledOrigin } from "../own/origin";

/** The variable the token is read from. */
export const DATABASE_TOKEN_VARIABLE = "POPLIN_DATABASE_TOKEN";

/** The two places the records can be kept. */
const DATABASES = ["d1", "libsql"] as const;

/** The scheme Turso writes a database's address with for its own client, which the server's HTTP API answers under `https` for. */
const LIBSQL_SCHEME = "libsql://";

/** The scheme that address is read as. */
const HTTPS_SCHEME = "https://";

/** A token as a server takes it in a header: visible ASCII with no space. A token of Turso's is a JWT of some hundreds of characters. */
const TOKEN = /^[\x21-\x7e]{1,4096}$/;

/** The options a database is named by, each read with its variable. */
const ANSWERS = {
  database: { flag: "--database", variable: "POPLIN_DATABASE" },
  url: { flag: "--database-url", variable: "POPLIN_DATABASE_URL" },
} as const;

/** The options of the database, as the command's parser reads them and its help prints them. The token has none: its variable is named beside the first. */
export const DATABASE_OPTIONS: readonly OptionRow[] = [
  {
    ...ANSWERS.database,
    value: "<d1|libsql>",
    about: `Where the records are kept: d1, a database the install makes, or libsql, a libSQL server of your own (sqld or Turso), whose token ${DATABASE_TOKEN_VARIABLE} holds or a question asks`,
    work: "install",
  },
  { ...ANSWERS.url, value: "<url>", about: "Its address, such as https://my-database-example.turso.io (--database libsql)", work: "install" },
];

/** The option a person may reach for to give the token, which no command takes. */
const TOKEN_FLAG = "--database-token";

/** What to set instead of the token's option, and why it has none. */
const TOKEN_FIX = { set: `Fix: set ${DATABASE_TOKEN_VARIABLE}`, why: "a secret on the line lands in the shell's history" } as const;

/** The token's option with its lines: an install and a removal ask for what the variable lacks, and a repair takes it for a new token, asking for one to read the records with where the variable gives none. */
export const DATABASE_TOKEN_OPTIONS: readonly VariableOnly[] = [
  { flag: TOKEN_FLAG, work: "install", fix: `${TOKEN_FIX.set}, or answer the question: ${TOKEN_FIX.why}` },
  { flag: TOKEN_FLAG, work: "repair", fix: `${TOKEN_FIX.set}, for a new token: ${TOKEN_FIX.why}` },
  { flag: TOKEN_FLAG, work: "remove", fix: `${TOKEN_FIX.set}, or answer the question: ${TOKEN_FIX.why}` },
];

/** What a line of the run says of an answer it refuses. */
const WORDS = {
  database: `${ANSWERS.database.flag} takes d1 or libsql`,
  origin: `${ANSWERS.url.flag} takes an origin, such as https://my-database-example.turso.io: a scheme and a host, with no path`,
  ip: `${ANSWERS.url.flag} names an IP address, which the Worker cannot reach: name the server by its hostname`,
  local: `${ANSWERS.url.flag} names this machine, which the Worker cannot reach: name the server by a hostname the internet resolves`,
  scheme: `${ANSWERS.url.flag} takes an https address: the Worker sends the token with every request, and http would send it in clear`,
  needsLibsql: `needs ${ANSWERS.database.flag} libsql`,
  besideD1: `is set beside ${ANSWERS.database.flag} d1: unset it, or pass ${ANSWERS.database.flag} libsql`,
  besideD1Variable: `is set beside ${ANSWERS.database.variable}, which says d1: unset one of them, or set ${ANSWERS.database.variable} to libsql`,
  missing: `${ANSWERS.database.flag} libsql needs`,
  empty: "The input is empty",
  badToken: "The input holds a space or a character a token cannot",
  badVariable: "holds a space or a character a token cannot",
} as const;

/** The variable's shape: an object of its one key, whatever the key holds. */
const OWN_DATABASE_SHAPE = v.strictObject({ url: v.unknown() });

/** The variable's value: where the server answers. */
const OWN_DATABASE = v.strictObject({ url: v.pipe(v.string(), v.check((text) => urlRefusal(text) === undefined), v.transform(spelledOrigin)) });

/** The secret's text, read as a token. */
const DATABASE_TOKEN = v.pipe(v.string(), v.regex(TOKEN));

/** The value of the `DATABASE` variable, read. */
export type OwnDatabase = Readonly<v.InferOutput<typeof OWN_DATABASE>>;

/** The database as far as a line named it, where the database is refused: the line that goes on keeps it. */
export type PartlyDatabase = Partial<Readonly<Record<"url", string>>>;

/** Where the records go, as a line that goes on keeps it: the database poplin makes, a database of the person's own, or one of their own as far as its rule takes what the line named of it. */
export type KeptDatabase = DatabaseAnswer | { readonly kind: "libsql"; readonly named: PartlyDatabase };

/** A refusal of where the records go, with what the line that goes on keeps of it. */
export interface RefusedDatabase extends Refused {
  readonly kept?: KeptDatabase;
}

/** Where the records go, as a person said it or as a Worker's bindings say it: the database the install makes, or a database of their own. */
export type DatabaseAnswer = { readonly kind: "d1" } | { readonly kind: "libsql"; readonly database: OwnDatabase };

/** The variable, or why it names no database: `absent` for a Worker with no such variable, `bad-shape` for anything but an object of its one key, `bad-url` for an address the Worker cannot reach. */
export type ReadDatabase = { readonly ok: true; readonly value: OwnDatabase } | { readonly ok: false; readonly refusal: "absent" | "bad-shape" | "bad-url" };

/** An answer a person gave that is refused, in the one line that says why. */
interface Refused {
  readonly refused: string;
}

/** A refusal of one answer, as a read of the options answers it. */
function refusal<Where>(refused: string): Read<Where> {
  return { ok: false, why: "refused", refused };
}

/**
 * Read the `DATABASE` variable.
 *
 * @param binding - the variable as the runtime hands it over, of any type; `undefined` for a Worker with none
 * @returns the database, or a refusal the Worker can show that quotes no value; nothing throws
 */
export function readDatabaseBinding(binding: unknown): ReadDatabase {
  if (binding === undefined) return { ok: false, refusal: "absent" };

  if (!v.is(OWN_DATABASE_SHAPE, binding)) return { ok: false, refusal: "bad-shape" };

  const read = v.safeParse(OWN_DATABASE, binding);

  return read.success ? { ok: true, value: read.output } : { ok: false, refusal: "bad-url" };
}

/**
 * Read the Worker's secret as the token of the database.
 *
 * @param raw - the secret as the Worker was handed it, unchecked
 * @returns the token, or `undefined` for a secret that is absent, no text, or text of another shape than a token's
 */
export function readDatabaseToken(raw: unknown): string | undefined {
  const read = v.safeParse(DATABASE_TOKEN, raw);

  return read.success ? read.output : undefined;
}

/** Name a database of the person's own as every row does: by the host of its address, `my-database-example.turso.io`. */
export function databaseText(database: OwnDatabase): string {
  return hostOf(database.url);
}

/** The server as core's driver reaches it: its address and its token. */
export function placeOf(database: OwnDatabase, token: string): LibsqlPlace {
  return { url: database.url, token };
}

/** An address as a person typed it, read as the server's HTTP API answers it: Turso's own scheme as `https`, and spelled as the parser spells an origin. */
function urlOf(typed: string): string {
  const lowered = typed.toLowerCase();

  return spelledOrigin(lowered.startsWith(LIBSQL_SCHEME) ? `${HTTPS_SCHEME}${typed.slice(LIBSQL_SCHEME.length)}` : typed);
}

/** Why an address is refused: not an origin, an IP address, a local name, or a scheme that sends the token in clear; `undefined` for one the Worker can reach with the token kept to itself. */
function urlRefusal(url: string): keyof Pick<typeof WORDS, "origin" | "ip" | "local" | "scheme"> | undefined {
  const why = originRefusal(url);
  if (why !== undefined) return why;

  return new URL(url).protocol === HTTPS_SCHEME.slice(0, -2) ? undefined : "scheme";
}

/** Why an address is refused, in the line's words; `undefined` for one the rule takes. */
function urlWords(url: string): string | undefined {
  const why = urlRefusal(url);

  return why === undefined ? undefined : WORDS[why];
}

/** The address as the line gave it: the value as its rule reads it, or the line that refuses it; and whether the line's option or its variable gave it. `undefined` where the line gave none. */
function urlField(given: Given): (({ readonly value: string } | { readonly refused: string }) & { readonly from: "line" | "variable" }) | undefined {
  const typed = saidOf(given, ANSWERS.url);
  if (typed === undefined) return undefined;

  const from = sourceOf(given, ANSWERS.url);
  const value = urlOf(typed);
  const refused = urlWords(value);

  return refused === undefined ? { value, from } : { refused, from };
}

/**
 * Read where the records go from the options and the variables, once; an option outranks its variable.
 *
 * @returns the database the install makes where nothing says otherwise; an address given without `--database libsql`, and one that breaks its rule, is refused in one line
 */
export function readDatabaseAnswer(given: Given): DatabaseAnswer | RefusedDatabase {
  // A repair and a removal read the database from the Worker: an address left in their environment is no answer of theirs, and is read as none.
  if (given.work !== "install") return { kind: "d1" };

  const database = saidOf(given, ANSWERS.database) ?? DATABASES[0];
  if (!(DATABASES as readonly string[]).includes(database)) return { refused: WORDS.database };

  const url = urlField(given);
  if (database === "libsql") {
    if (url === undefined) return { refused: `${WORDS.missing} ${ANSWERS.url.flag} ${DATABASE_OPTIONS[1]?.value} (or ${ANSWERS.url.variable})`, kept: { kind: "libsql", named: {} } };

    return "refused" in url ? { refused: url.refused, kept: { kind: "libsql", named: {} } } : { kind: "libsql", database: { url: url.value } };
  }

  if (url === undefined) return { kind: "d1" };

  // A d1 said outright, on the line or in its variable, stands over an address the environment left: the line that goes on keeps d1, and the words say which to unset.
  if (url.from === "variable" && saidOf(given, ANSWERS.database) !== undefined) {
    return { refused: `${ANSWERS.url.variable} ${sourceOf(given, ANSWERS.database) === "line" ? WORDS.besideD1 : WORDS.besideD1Variable}`, kept: { kind: "d1" } };
  }

  // An address its rule takes names a database of the person's own, which the line that goes on carries with the database it needs; one it refuses leaves the database as the line said.
  const by = url.from === "line" ? ANSWERS.url.flag : ANSWERS.url.variable;

  return { refused: `${by} ${WORDS.needsLibsql}`, kept: "value" in url ? { kind: "libsql", named: { url: url.value } } : { kind: "d1" } };
}

/**
 * The token's variable as the environment holds it, trimmed, its shape unchecked: for a work that learns at its look whether it reads the records, which checks it there with `tokenShaped`.
 *
 * @returns the variable's text; `undefined` where the variable is not set or holds nothing
 */
export function heldToken(env: Given["env"]): string | undefined {
  const held = env[DATABASE_TOKEN_VARIABLE]?.trim() ?? "";

  return held === "" ? undefined : held;
}

/** Whether a text is of a token's shape: printable ASCII with no space, 4096 characters at most. */
export function tokenShaped(text: string): boolean {
  return TOKEN.test(text);
}

/**
 * Read the token from its variable, once, for a work that needs it.
 *
 * @returns the token; `undefined` where the variable is not set or holds nothing; a token with a space or a character a token cannot hold is refused in one line that quotes nothing of it
 */
export function readGivenToken(env: Given["env"]): string | undefined | Refused {
  const held = heldToken(env);
  if (held === undefined) return undefined;

  return tokenShaped(held) ? held : { refused: `${DATABASE_TOKEN_VARIABLE} ${WORDS.badVariable}` };
}

/** How the token is given with no question, as the question says it: set its variable; where the variable holds a text of no token's shape, set it to the token. */
export const TOKEN_GIVE = { set: `set ${DATABASE_TOKEN_VARIABLE}`, reset: `set ${DATABASE_TOKEN_VARIABLE} to the token: it ${WORDS.badVariable}` } as const;

/**
 * The question for the token, where the variable gave none.
 *
 * @param done - takes the token, and answers the place with it
 * @param give - how the token is given with no question: `set`, or `reset` where the variable holds a text of no token's shape
 */
export function tokenQuestion<Where>(done: (token: string) => Read<Where>, give: keyof typeof TOKEN_GIVE = "set"): Question<Where> {
  return {
    key: "database_token",
    name: "database token",
    ask: "Database token (hidden):",
    give: TOKEN_GIVE[give],
    secret: true,
    answer: (text) => {
      const typed = text.trim();
      if (typed === "") return refusal(WORDS.empty);

      return TOKEN.test(typed) ? done(typed) : refusal(WORDS.badToken);
    },
  };
}
