// The driver on a libSQL server: the contract suite over the server in memory, and what the driver makes of a server's answers.
// The same suite runs on a real server when POPLIN_LIBSQL_URL names one and POPLIN_LIBSQL_DROP_ALL is 1, with POPLIN_LIBSQL_TOKEN beside them for a server that asks for a token.
// Every case of it begins by dropping everything that database holds, so the second variable names it as the suite's alone: a URL by itself, or any other value there, runs nothing.

import { describe, expect, test } from "bun:test";

import type { Statement } from "../../../src/database/driver";
import { LibsqlDriver, type LibsqlPlace } from "../../../src/database/libsql/driver";
import { describeDatabase } from "../support/database-contract";
import { fakeLibsql } from "./support/fake-libsql";
import { describeSqlDriver, sqlDatabaseOver } from "../support/sql-driver-contract";

/** Where the server in memory is said to be, and the token it asks for. */
const PLACE: LibsqlPlace = { url: "http://127.0.0.1:8080", token: "token-1" };

/** The address of a real server, where a variable names one. */
const LIVE_URL = process.env.POPLIN_LIBSQL_URL ?? "";

/** Whether that server's database is the suite's alone, to drop everything in before each case: 1 says so, as POPLIN_LIVE is said; nothing else does. */
const LIVE_DROP_ALL = process.env.POPLIN_LIBSQL_DROP_ALL === "1";

/** The real server's place, with its token where it asks for one; absent unless a variable names the server and another gives its database up. */
const LIVE: LibsqlPlace | undefined = LIVE_URL === "" || !LIVE_DROP_ALL ? undefined : { url: LIVE_URL, token: process.env.POPLIN_LIBSQL_TOKEN };

/** What a database holds that a wipe drops: its views, then its tables, which take their indexes and triggers along. */
const HELD = "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name";

/** Lets the tables go in any order: the foreign keys between them are checked at the end of the transaction, when none is left. */
const DEFER_KEYS: Statement = { sql: "PRAGMA defer_foreign_keys = ON", params: [] };

/** A statement's result as a server writes one that gave no rows. */
const RAN = { cols: [], rows: [], affected_row_count: 0 };

/** The condition the driver puts on a step after `step`. */
function standing(step: number): unknown {
  return { type: "and", conds: [{ type: "ok", step }, { type: "not", cond: { type: "is_autocommit" } }] };
}

/** A driver on a fresh server in memory. */
function inMemory(): LibsqlDriver {
  return new LibsqlDriver(PLACE, { fetch: fakeLibsql(PLACE.token).fetch });
}

/** A driver on the real server, with everything its database held dropped in one transaction. */
async function emptied(place: LibsqlPlace): Promise<LibsqlDriver> {
  const driver = new LibsqlDriver(place);
  const [held] = await driver.batch([{ sql: HELD, params: [] }]);
  const drops = (held?.rows ?? []).map((row): Statement => ({ sql: `DROP ${row.type === "view" ? "VIEW" : "TABLE"} "${String(row.name).replaceAll('"', '""')}"`, params: [] }));
  await driver.batch([DEFER_KEYS, ...drops]);

  return driver;
}

describeDatabase("libSQL over HTTP", sqlDatabaseOver(inMemory));
describeSqlDriver("libSQL over HTTP", inMemory);

if (LIVE !== undefined) {
  const onServer = (): Promise<LibsqlDriver> => emptied(LIVE);

  describeDatabase("libSQL over HTTP, on the server named", sqlDatabaseOver(onServer));
  describeSqlDriver("libSQL over HTTP, on the server named", onServer);
}

describe("LibsqlDriver", () => {
  // Drift: the server promises no atomicity of a batch; the steps the driver sends spell it. A chain that let a statement run after a failed one, or committed after one, would keep half a change on a real server.
  test("a batch goes to the pipeline as BEGIN IMMEDIATE, each statement and COMMIT under the step before it and the transaction standing, ROLLBACK under COMMIT unrun, then close", async () => {
    const sent: Request[] = [];
    const server = fakeLibsql(PLACE.token);
    const driver = new LibsqlDriver(PLACE, {
      fetch: (request) => {
        sent.push(request.clone());

        return server.fetch(request);
      },
    });

    await driver.batch([{ sql: "SELECT ?1 AS n", params: [1] }]);

    expect(sent.map((request) => [request.method, request.url, request.headers.get("authorization")])).toEqual([["POST", "http://127.0.0.1:8080/v3/pipeline", "Bearer token-1"]]);
    expect(await sent[0]?.json()).toEqual({
      baton: null,
      requests: [
        {
          type: "batch",
          batch: {
            steps: [
              { stmt: { sql: "BEGIN IMMEDIATE", args: [] } },
              { condition: standing(0), stmt: { sql: "SELECT ?1 AS n", args: [{ type: "integer", value: "1" }] } },
              { condition: standing(1), stmt: { sql: "COMMIT", args: [] } },
              { condition: { type: "not", cond: { type: "ok", step: 2 } }, stmt: { sql: "ROLLBACK", args: [] } },
            ],
          },
        },
        { type: "close" },
      ],
    });
  });

  // Drift: no statement of core ends a transaction; one that did would leave the steps after it unrun with no failure named by any, and read as a batch that ran, it would answer rows never read.
  // What the statement itself committed stays: the server cannot take it back.
  test("a statement that ends the transaction leaves the steps after it unrun, and the batch is thrown as not one transaction", async () => {
    await expect(inMemory().batch([{ sql: "COMMIT", params: [] }, { sql: "SELECT 1 AS n", params: [] }])).rejects.toThrow("the batch did not stay one transaction");
  });

  // Drift: a write with RETURNING answers rows and a count both on the server; a fake that answered the rows alone would let a statement read as a write of nothing.
  test("a write with RETURNING answers its rows and how many rows it changed", async () => {
    const driver = inMemory();
    await driver.batch([{ sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)", params: [] }]);
    const [result] = await driver.batch([{ sql: "INSERT INTO notes (id, text) VALUES (?1, ?2) RETURNING id", params: [7, "kept"] }]);

    expect(result).toEqual({ rows: [{ id: 7 }], changes: 1 });
  });

  // Drift: a whole number sent as a float is stored as REAL in a column that takes any type, and read back by another client as 1.0.
  test("a whole number is stored as an integer and one with a fraction as a real, and each comes back as it went", async () => {
    const [result] = await inMemory().batch([{ sql: "SELECT typeof(?1) AS whole, typeof(?2) AS fraction, ?1 AS back, ?2 AS fraction_back", params: [3, 1.5] }]);

    expect(result?.rows).toEqual([{ whole: "integer", fraction: "real", back: 3, fraction_back: 1.5 }]);
  });

  // Drift: an empty batch is a request for nothing; sent, it would open and close a transaction on the server for no statement.
  test("an empty batch sends nothing and answers nothing", async () => {
    const sent: Request[] = [];
    const driver = new LibsqlDriver(PLACE, {
      fetch: async (request) => {
        sent.push(request);

        return new Response("never asked", { status: 500 });
      },
    });

    expect([await driver.batch([]), sent]).toEqual([[], []]);
  });

  // Drift: the server names a call it did not take by its status alone, with no batch in the body; read on, it would be a shape error far from its cause. Named, a wrong token says 401.
  test.each([
    ["another token", { ...PLACE, token: "token-2" }],
    ["no token", { url: PLACE.url }],
  ])("a server that refuses the call for %s is thrown with its status", async (_name, place) => {
    const driver = new LibsqlDriver(place, { fetch: fakeLibsql(PLACE.token).fetch });

    await expect(driver.batch([{ sql: "SELECT 1", params: [] }])).rejects.toThrow("the database answered 401");
  });

  // Drift: a blob is no value a column of poplin holds; one read as a row would carry a shape no statement of core reads.
  test("a value the driver does not read is refused at the answer, named", async () => {
    await expect(inMemory().batch([{ sql: "SELECT X'0102' AS b", params: [] }])).rejects.toThrow("the database answered in a shape the driver does not read");
  });

  // Drift: an answer that carries no batch, or another batch than was sent, is a fault of the server; read as results, it would answer rows for statements that never ran.
  test.each([
    ["a refusal of the call", () => new Response("busy", { status: 503 }), "the database answered 503: busy"],
    ["a result that is an error", () => Response.json({ results: [{ type: "error", error: { message: "the stream is gone" } }] }), "the database did not run the batch: the stream is gone"],
    ["another count of steps", () => Response.json({ results: [{ type: "ok", response: { type: "batch", result: { step_results: [], step_errors: [] } } }] }), "the database answered 0 steps for 4"],
    [
      "a statement unrun under a COMMIT that ran",
      () => Response.json({ results: [{ type: "ok", response: { type: "batch", result: { step_results: [RAN, null, RAN, null], step_errors: [null, null, null, null] } } }] }),
      "the database committed a batch with a statement unrun",
    ],
  ])("an answer that is %s is thrown as that", async (_name, answer, message) => {
    const driver = new LibsqlDriver(PLACE, { fetch: async () => answer() });

    await expect(driver.batch([{ sql: "SELECT 1", params: [] }])).rejects.toThrow(message);
  });
});
