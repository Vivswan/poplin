// The probe of a database of the person's own, at the install and at a repair: whether the server answers the token, whose the database is, whether the token writes, and the records as every reader of them takes them.
//
//   1  its tables and views, in one read-only batch       missing: the address and the token hold
//                                                         an empty database, an earlier install's records (the ledger of schema steps beside poplin's tables alone), or a table or a view that is not poplin's
//   2  a write the server must take, where the database    a scratch table made inside one transaction that is rolled back whole, so nothing stays, not even the schema's version: a token that
//      is empty or poplin's                                reads alone, as sqld and Turso issue, is refused before it is written onto the Worker, where the next write would fail
//   3  the records                                        core's driver on the server, for the one reader of the ledger and the one runner of the steps the repair's settings module holds
//
// The server's own words are never passed on: a failed statement quotes it, and a refusal may quote the request.
// Each refusal is told in fixed words, by its status; an answer the driver could not read as a batch's is told as no usable answer.
// A statement's own failure is core's to name: the records say it is no refusal, and each reader of them tells it in its own fixed words.
// A stop of the run is passed on as the cancel it is: no words of the server answer it.
// A server that asks for no token takes one all the same (libsql-server's auth strategy Disabled, src/auth/user_auth_strategies/disabled.rs); one of another kind answers 404 at the pipeline's path
// (libsql-server's fallback handler, src/http/user/mod.rs).
// A write a token may not run is answered by libsql-server before the batch runs, as a status of the whole request: src/hrana/http/request.rs hands the error up from the stream, and src/error.rs maps
// Forbidden, the token's missing right, to 403 and NotAuthorized to 401. Turso's hosted service runs that server, and its exact answer is not verified: the probe reads either status as the token's, and a
// statement the server failed as the database's own refusal.

import { readBatch, type SqlDriver } from "@poplin/core/src/database/driver";
import { LibsqlDriver, type LibsqlPlace } from "@poplin/core/src/database/libsql/driver";
import { isStamped } from "@poplin/core/src/database/open";
import type { Reach } from "@poplin/core/src/install/installer";
import type { Records, Untaken } from "../../upkeep/repair/settings";

/** The one question that tells whose a database is: the names and kinds of its tables and views. Triggers and indexes go with their tables, poplin's own among a held database's, and are not read. */
const TABLES = "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view')";

/** How the names of the tables SQLite keeps for itself start, which it reserves. */
const ENGINE_TABLE_START = "sqlite_";

/** The tables the server keeps for itself, by name: libSQL's replication sequence and lock, and its table of WebAssembly functions (a database of Turso's lists the first and the last, turso-cli issue 584). */
const SERVER_TABLES: ReadonlySet<string> = new Set(["_litestream_seq", "_litestream_lock", "libsql_wasm_func_table"]);

/** Every table poplin's schema steps make, first step to this code's: a database holding the ledger and no table outside this set is poplin's at some schema, one with a table beside them is somebody's; the probe's test pins the set to the steps. */
export const OWN_TABLES: ReadonlySet<string> = new Set([
  "schema_steps",
  "start_pieces",
  "sites",
  "versions",
  "earlier_ids",
  "tokens",
  "settings",
  "secrets",
  "totals",
  "audit",
  "request_counts",
  "view_sums",
  "declared_files",
  "uploads",
  "logins",
  "leftovers",
  "sweep_place",
  "update_check",
  "domain_check",
  "problems",
]);

/** How the scratch table of the write probe is named: poplin's own word and a fresh random part, so no table of anybody's stands under the name; the transaction is rolled back, so the name never stays. */
const SCRATCH_TABLE_START = "poplin_probe_";

/** A fresh name for the scratch table, from the runtime's own random source: the CLI's and the Worker's alike, with no module of Node's in the Worker's bundle. */
function scratchTable(): string {
  return `${SCRATCH_TABLE_START}${crypto.randomUUID().replaceAll("-", "")}`;
}

/** How the driver's error names the status the server answered. */
const ANSWERED = /^the database answered (\d{3})\b/;

/** The statuses a server answers a token it refuses with: not authorized, and forbidden. */
const TOKEN_REFUSED: ReadonlySet<string> = new Set(["401", "403"]);

/** How the driver's own words begin where it could not read the server's answer as a batch's: no refusal of the server's, and no statement's own failure. */
const UNREAD_ANSWERS = [
  /^the database answered in a shape the driver does not read\b/,
  /^the database did not run the batch\b/,
  /^the database answered \d+ steps for \d+$/,
  /^the database committed a batch with a statement unrun$/,
  /^the batch did not stay one transaction\b/,
  /^the trial did not run whole\b/,
];

/** What a failure of the server is told in, by its status: fixed words, none of the server's. */
const WORDS = {
  "401": "the server refused the token",
  "403": "the server refused the token",
  "404": "no libSQL server answers at the address",
  network: "no answer from the server",
  other: "the server gave no usable answer",
  readOnly: "the token can read the database but not write it",
  unwritten: "the database took no write with the token",
} as const;

/** What the look found in the database: nothing, an earlier install's records, tables that are not poplin's, or no answer, with why. */
export type Tables = { readonly kind: "empty" } | { readonly kind: "held" } | { readonly kind: "foreign" } | { readonly kind: "unread"; readonly why: string };

/** What the look found, and whether the token writes: the tables, or a database that took no write with the token, with why. */
export type Probed = Tables | { readonly kind: "unwritable"; readonly why: string };

/** Whether an error is the run's stop, which aborted the request: a person's, which no words of the server answer. */
export function isCancel(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** The status the server answered, where the driver's error names one; `undefined` for an error of another kind. */
export function statusAnswered(error: unknown): string | undefined {
  return error instanceof Error ? ANSWERED.exec(error.message)?.[1] : undefined;
}

/** The words of a server that gave no answer at all, which the platform's `fetch` throws as a TypeError; `undefined` for any other error. */
export function noAnswerOf(error: unknown): string | undefined {
  return error instanceof TypeError ? WORDS.network : undefined;
}

/**
 * The words a refusal of the server is told in: no answer, a status it answered, or an answer the driver could not read; `undefined` for an error that is no refusal of the server's, a failed statement's own, which core names.
 *
 * @throws the run's stop, which is no failure of the server
 */
function refusalWordsOf(error: unknown): string | undefined {
  if (isCancel(error)) throw error;

  const unanswered = noAnswerOf(error);
  if (unanswered !== undefined) return unanswered;

  const status = statusAnswered(error);
  if (status !== undefined) return status in WORDS ? WORDS[status as keyof typeof WORDS] : WORDS.other;

  // An answer that is no JSON fails as the body is read; one of another shape than a batch's, the driver refuses in its own words.
  const message = error instanceof Error ? error.message : "";

  return error instanceof SyntaxError || UNREAD_ANSWERS.some((start) => start.test(message)) ? WORDS.other : undefined;
}

/**
 * The words a failure of the server is told in, by its status; any other failure as no usable answer.
 *
 * @throws the run's stop, which is no failure of the server
 */
function wordsOf(error: unknown): string {
  return refusalWordsOf(error) ?? WORDS.other;
}

/** A refusal of the server, as a value in fixed words; `undefined` for an error that is no refusal of the server's, a statement's own failure, which core names. */
function refusedByServer(error: unknown): Untaken | undefined {
  const why = refusalWordsOf(error);

  return why === undefined ? undefined : { ok: false, failure: "server", why };
}

/** Core's driver on the server, reached as the run reaches everything. */
function driverOf(place: LibsqlPlace, reach: Reach): LibsqlDriver {
  return new LibsqlDriver(place, { fetch: (request) => reach.fetch(request) });
}

/** The install's records on the server, reached as the run reaches everything. */
export function ownRecords(place: LibsqlPlace, reach: Reach): Records {
  return { driver: driverOf(place, reach), refusal: refusedByServer };
}

/**
 * Read what the database holds, as the removal does before it reads the install's folders from it.
 *
 * @returns empty; held by an earlier install's records, which the ledger of schema steps says, beside poplin's tables alone; foreign, holding a table that is not poplin's; or unread with why, which stops the look:
 *   an unread database is not an empty one
 * @throws the run's stop: a cancel ends the run as a cancel, not as a database unread
 */
export async function tablesOf(place: LibsqlPlace, reach: Reach): Promise<Tables> {
  return tablesWith(driverOf(place, reach));
}

/**
 * Read what the database holds, and prove the token writes it where it is empty or poplin's, as the install's look, the install's own piece, and the repair's token probe do before anything is written:
 * the token is taken for an install, or written onto the Worker, only once a write went through with it.
 *
 * @returns what `tablesOf` finds; or unwritable with why, for a database that took no write with the token, which stops the look and the run alike
 * @throws the run's stop, as `tablesOf` does
 */
export async function writableOf(place: LibsqlPlace, reach: Reach): Promise<Probed> {
  const driver = driverOf(place, reach);
  const tables = await tablesWith(driver);
  if (tables.kind !== "empty" && tables.kind !== "held") return tables;

  const why = await unwrittenBy(driver);

  return why === undefined ? tables : { kind: "unwritable", why };
}

/**
 * Why the database took no write with the token; `undefined` once the scratch table was made inside the transaction the trial rolled back.
 *
 * A status that refuses a token, answered to a write by a server that answered the tables a moment ago, refuses the write alone: the token reads and may not write. A statement the server failed is the
 * database's own refusal of the write. Any other failure is told as the read's would be: no answer, no server, or no usable answer.
 *
 * @throws the run's stop
 */
async function unwrittenBy(driver: LibsqlDriver): Promise<string | undefined> {
  try {
    await driver.trial([{ sql: `CREATE TABLE "${scratchTable()}" ("probe")`, params: [] }]);

    return undefined;
  } catch (error) {
    const status = statusAnswered(error);
    if (status !== undefined && TOKEN_REFUSED.has(status)) return WORDS.readOnly;

    return refusalWordsOf(error) ?? WORDS.unwritten;
  }
}

/** What the database holds, as its tables say, read through the driver given. */
async function tablesWith(driver: SqlDriver): Promise<Tables> {
  try {
    const [answer] = await readBatch(driver, [{ sql: TABLES, params: [] }]);
    const objects = (answer?.rows ?? []).flatMap((row) => (typeof row.name === "string" && typeof row.type === "string" ? [{ name: row.name, type: row.type }] : []));
    // The engine's and the server's own names are tables; a view under one of them is somebody's all the same.
    const own = objects.filter(({ name, type }) => type !== "table" || (!name.startsWith(ENGINE_TABLE_START) && !SERVER_TABLES.has(name)));
    if (own.length === 0) return { kind: "empty" };

    // The ledger beside a table that is not poplin's, or beside a view, which poplin makes none of, is somebody's database that an install once wrote into, or a name taken for another use: no install writes beside it unasked.
    const poplins = isStamped(own.map(({ name }) => name)) && own.every(({ name, type }) => type === "table" && OWN_TABLES.has(name));

    return { kind: poplins ? "held" : "foreign" };
  } catch (error) {
    return { kind: "unread", why: wordsOf(error) };
  }
}
