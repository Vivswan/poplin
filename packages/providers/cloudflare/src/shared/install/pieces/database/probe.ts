// The probe of a database of the person's own, at the install and at a repair: whether the server answers the token, whose the database is, and the records as every reader of them takes them.
//
//   1  the names of its tables, in one read-only batch    missing: the address and the token hold
//                                                         an empty database, an earlier install's records (the ledger of schema steps), or tables that are not poplin's
//   2  the records                                        core's driver on the server, for the one reader of the ledger and the one runner of the steps the repair's settings module holds
//
// The server's own words are never passed on: a failed statement quotes it, and a refusal may quote the request.
// Each refusal is told in fixed words, by its status; an answer the driver could not read as a batch's is told as no usable answer.
// A statement's own failure is core's to name: the records say it is no refusal, and each reader of them tells it in its own fixed words.
// A stop of the run is passed on as the cancel it is: no words of the server answer it.
// A server that asks for no token takes one all the same (libsql-server's auth strategy Disabled, src/auth/user_auth_strategies/disabled.rs); one of another kind answers 404 at the pipeline's path
// (libsql-server's fallback handler, src/http/user/mod.rs).

import { readBatch } from "@poplin/core/src/database/driver";
import { LibsqlDriver, type LibsqlPlace } from "@poplin/core/src/database/libsql/driver";
import { isStamped } from "@poplin/core/src/database/open";
import type { Reach } from "@poplin/core/src/install/installer";
import type { Records, Untaken } from "../../upkeep/repair/settings";

/** The one question that tells whose a database is: the names of its tables. */
const TABLES = "SELECT name FROM sqlite_master WHERE type = 'table'";

/** How the names of the tables SQLite keeps for itself start, which it reserves. */
const ENGINE_TABLE_START = "sqlite_";

/** The tables the server keeps for itself, by name: libSQL's replication sequence and lock, and its table of WebAssembly functions (a database of Turso's lists the first and the last, turso-cli issue 584). */
const SERVER_TABLES: ReadonlySet<string> = new Set(["_litestream_seq", "_litestream_lock", "libsql_wasm_func_table"]);

/** How the driver's error names the status the server answered. */
const ANSWERED = /^the database answered (\d{3})\b/;

/** How the driver's own words begin where it could not read the server's answer as a batch's: no refusal of the server's, and no statement's own failure. */
const UNREAD_ANSWERS = [
  /^the database answered in a shape the driver does not read\b/,
  /^the database did not run the batch\b/,
  /^the database answered \d+ steps for \d+$/,
  /^the database committed a batch with a statement unrun$/,
  /^the batch did not stay one transaction\b/,
];

/** What a failure of the server is told in, by its status: fixed words, none of the server's. */
const WORDS = {
  "401": "the server refused the token",
  "403": "the server refused the token",
  "404": "no libSQL server answers at the address",
  network: "no answer from the server",
  other: "the server gave no usable answer",
} as const;

/** What the look found in the database: nothing, an earlier install's records, tables that are not poplin's, or no answer, with why. */
export type Tables = { readonly kind: "empty" } | { readonly kind: "held" } | { readonly kind: "foreign" } | { readonly kind: "unread"; readonly why: string };

/** Whether an error is the run's stop, which aborted the request: a person's, which no words of the server answer. */
function isCancel(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * The words a refusal of the server is told in: no answer, a status it answered, or an answer the driver could not read; `undefined` for an error that is no refusal of the server's, a failed statement's own, which core names.
 *
 * @throws the run's stop, which is no failure of the server
 */
function refusalWordsOf(error: unknown): string | undefined {
  if (isCancel(error)) throw error;

  if (error instanceof TypeError) return WORDS.network;

  const message = error instanceof Error ? error.message : "";
  const status = ANSWERED.exec(message)?.[1];
  if (status !== undefined) return status in WORDS ? WORDS[status as keyof typeof WORDS] : WORDS.other;

  // An answer that is no JSON fails as the body is read; one of another shape than a batch's, the driver refuses in its own words.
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

/** The install's records on the server, reached as the run reaches everything. */
export function ownRecords(place: LibsqlPlace, reach: Reach): Records {
  return { driver: new LibsqlDriver(place, { fetch: (request) => reach.fetch(request) }), refusal: refusedByServer };
}

/**
 * Read what the database holds, as the look for an install does before a run, and the install's own piece does before it writes.
 *
 * @returns empty; held by an earlier install's records, which the ledger of schema steps says; foreign, holding tables that are not poplin's; or unread with why, which stops the look: an unread database is not an empty one
 * @throws the run's stop: a cancel ends the run as a cancel, not as a database unread
 */
export async function tablesOf(place: LibsqlPlace, reach: Reach): Promise<Tables> {
  const { driver } = ownRecords(place, reach);

  try {
    const [answer] = await readBatch(driver, [{ sql: TABLES, params: [] }]);
    const names = (answer?.rows ?? []).flatMap((row) => (typeof row.name === "string" ? [row.name] : []));
    if (isStamped(names)) return { kind: "held" };

    const own = names.filter((name) => !name.startsWith(ENGINE_TABLE_START) && !SERVER_TABLES.has(name));

    return { kind: own.length === 0 ? "empty" : "foreign" };
  } catch (error) {
    return { kind: "unread", why: wordsOf(error) };
  }
}
