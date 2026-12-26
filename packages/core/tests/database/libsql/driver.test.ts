// The driver on a libSQL server: the contract suite over the test server on a file, and what the driver makes of a server's answers.
// The same suite runs on a real server when POPLIN_LIBSQL_URL names one and POPLIN_LIBSQL_DROP_ALL is 1, with POPLIN_LIBSQL_TOKEN beside them for a server that asks for a token.
// Every case of it begins by dropping everything that database holds, so the second variable names it as the suite's alone: a URL by itself, or any other value there, runs nothing.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";

import { signedBy } from "../../../src/actions/access/reach";
import { storeSettings } from "../../../src/actions/install/store-settings";
import { checkNow } from "../../../src/actions/update/check-update";
import type { Login } from "../../../src/auth/logins";
import type { Actor } from "../../../src/auth/scopes";
import { mintToken } from "../../../src/auth/tokens";
import type { SqlDriver, Statement, StatementResult } from "../../../src/database/driver";
import { LibsqlDriver, type LibsqlPlace } from "../../../src/database/libsql/driver";
import { OWN_SCHEMA } from "../../../src/database/open";
import { type Migrated, migrate } from "../../../src/migrations/migrate";
import { STEPS } from "../../../src/migrations/registry";
import { ADMIN, makeWorld } from "../../actions/support/actions-fixture";
import { describeDatabase } from "../support/database-contract";
import { begunSite, BY_ADA, DOCS, draft, NOW, REPORT, SETTINGS } from "../support/database-fixtures";
import { closeFakes, type FakeLibsql, fakeLibsql } from "./support/fake-libsql";
import { describeSqlDriver, sqlDatabaseOver } from "../support/sql-driver-contract";

/** Where the test server is said to be, and the token it asks for. */
const PLACE: LibsqlPlace = { url: "http://127.0.0.1:8080", token: "token-1" };

/** The address of a real server, where a variable names one. */
const LIVE_URL = process.env.POPLIN_LIBSQL_URL ?? "";

/** Whether that server's database is the suite's alone, to drop everything in before each case: 1 says so, as POPLIN_LIVE is said; nothing else does. */
const LIVE_DROP_ALL = process.env.POPLIN_LIBSQL_DROP_ALL === "1";

/** The real server's place, with its token where it asks for one; absent unless a variable names the server and another gives its database up. */
const LIVE: LibsqlPlace | undefined = LIVE_URL === "" || !LIVE_DROP_ALL ? undefined : { url: LIVE_URL, token: process.env.POPLIN_LIBSQL_TOKEN };

/** How long one case of this file may take before a hang fails it, with room for a disk stall. */
const CASE_BUDGET_MS = 30_000;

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

/** A driver on a fresh test server. */
function fresh(): LibsqlDriver {
  return new LibsqlDriver(PLACE, { fetch: fakeLibsql(PLACE.token).fetch });
}

/**
 * What the other streams ran between two statements of a stream: from its `from` to its `to`.
 *
 * @throws {Error} the stream did not run `from` and then `to`: then nothing can be said of what ran between them
 */
function between(server: FakeLibsql, stream: number, from: string, to: string): string[] {
  const first = server.ran.findIndex((step) => step.stream === stream && step.sql === from);
  const last = server.ran.findIndex((step) => step.stream === stream && step.sql === to);
  if (first === -1 || last <= first) throw new Error(`stream ${stream} ran no ${from} followed by ${to}`);

  return server.ran
    .slice(first, last)
    .filter((step) => step.stream !== stream)
    .map((step) => `${step.stream}: ${step.sql}`);
}

/** A driver on the real server, with everything its database held dropped in one transaction. */
async function emptied(place: LibsqlPlace): Promise<LibsqlDriver> {
  const driver = new LibsqlDriver(place);
  const [held] = await driver.batch([{ sql: HELD, params: [] }]);
  const drops = (held?.rows ?? []).map((row): Statement => ({ sql: `DROP ${row.type === "view" ? "VIEW" : "TABLE"} "${String(row.name).replaceAll('"', '""')}"`, params: [] }));
  await driver.batch([DEFER_KEYS, ...drops]);

  return driver;
}

// A stall of the disk can push any case on the fake's file past bun's default budget.
// The budget of the file still leaves the job room to report a case that hangs.
setDefaultTimeout(CASE_BUDGET_MS);
describeDatabase("libSQL over HTTP", sqlDatabaseOver(fresh));
describeSqlDriver("libSQL over HTTP", fresh);
afterAll(closeFakes);

if (LIVE !== undefined) {
  const onServer = (): Promise<LibsqlDriver> => emptied(LIVE);

  describeDatabase("libSQL over HTTP, on the server named", sqlDatabaseOver(onServer));
  describeSqlDriver("libSQL over HTTP, on the server named", onServer);
}

describe("LibsqlDriver", () => {
  // Drift: the server promises no atomicity of a batch; the steps the driver sends spell it. A chain that let a statement run after a failed one, or committed after one, would keep half a change on a real server.
  // A read-only batch begun IMMEDIATE would take the server's write lock for a read.
  test.each([
    ["that may write", "BEGIN IMMEDIATE", undefined],
    ["marked read-only", "BEGIN DEFERRED", { readOnly: true } as const],
  ])("a batch %s goes to the pipeline as %s, each statement and COMMIT under the step before it and the transaction standing, ROLLBACK under COMMIT unrun, then close", async (_name, begin, options) => {
    const sent: Request[] = [];
    const server = fakeLibsql(PLACE.token);
    const driver = new LibsqlDriver(PLACE, {
      fetch: (request) => {
        sent.push(request.clone());

        return server.fetch(request);
      },
    });

    await driver.batch([{ sql: "SELECT ?1 AS n", params: [1] }], options);

    expect(sent.map((request) => [request.method, request.url, request.headers.get("authorization")])).toEqual([["POST", "http://127.0.0.1:8080/v3/pipeline", "Bearer token-1"]]);
    expect(await sent[0]?.json()).toEqual({
      baton: null,
      requests: [
        {
          type: "batch",
          batch: {
            steps: [
              { stmt: { sql: begin, args: [] } },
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

  // Drift: a trial that committed would leave its statements' marks, the schema's version among them, on a database a probe only asks about; one whose ROLLBACK stood under a condition would leave the
  // transaction open on the stream after a failed statement, and the server's write lock with it.
  test("a trial goes to the pipeline as BEGIN IMMEDIATE, each statement under the step before it, and ROLLBACK under no condition, then close; it answers each statement and leaves nothing, not even the schema's version", async () => {
    const sent: Request[] = [];
    const server = fakeLibsql(PLACE.token);
    const driver = new LibsqlDriver(PLACE, {
      fetch: (request) => {
        sent.push(request.clone());

        return server.fetch(request);
      },
    });
    const version = async (): Promise<unknown> => (await driver.batch([{ sql: "PRAGMA schema_version", params: [] }], { readOnly: true }))[0]?.rows[0]?.schema_version;
    const tables = async (): Promise<unknown[]> => (await driver.batch([{ sql: "SELECT name FROM sqlite_master WHERE type = 'table'", params: [] }], { readOnly: true }))[0]?.rows.map((row) => row.name) ?? [];
    const before = [await version(), await tables()];
    const tried = await driver.trial([{ sql: "CREATE TABLE probe (n INTEGER)", params: [] }, { sql: "INSERT INTO probe (n) VALUES (?1) RETURNING n", params: [7] }]);

    expect([tried, await version(), await tables()]).toEqual([[{ rows: [], changes: 0 }, { rows: [{ n: 7 }], changes: 1 }], ...before]);
    expect(await sent[2]?.json()).toEqual({
      baton: null,
      requests: [
        {
          type: "batch",
          batch: {
            steps: [
              { stmt: { sql: "BEGIN IMMEDIATE", args: [] } },
              { condition: standing(0), stmt: { sql: "CREATE TABLE probe (n INTEGER)", args: [] } },
              { condition: standing(1), stmt: { sql: "INSERT INTO probe (n) VALUES (?1) RETURNING n", args: [{ type: "integer", value: "7" }] } },
              { stmt: { sql: "ROLLBACK", args: [] } },
            ],
          },
        },
        { type: "close" },
      ],
    });
  });

  // Drift: a trial read its statements' outcomes alone, so a ROLLBACK the server failed read as a clean trial, and a BEGIN it failed, with the statements skipped, was thrown as a committed batch with a statement unrun.
  test.each([
    ["ROLLBACK", [RAN, RAN, null], [null, null, { message: "cannot rollback - no transaction is active", code: "SQLITE_ERROR" }], /cannot rollback/],
    ["BEGIN", [null, null, RAN], [{ message: "database is locked", code: "SQLITE_BUSY" }, null, null], /database is locked/],
    ["no step, one skipped", [RAN, null, RAN], [null, null, null], /did not run whole/],
  ])("a trial whose server fails %s is thrown as that step's failure, the first in order", async (_name, results, failures, thrown) => {
    const batch = { type: "ok", response: { type: "batch", result: { step_results: results, step_errors: failures } } };
    const answered = async (): Promise<Response> => Response.json({ baton: null, base_url: null, results: [batch, { type: "ok", response: { type: "close" } }] });
    const driver = new LibsqlDriver(PLACE, { fetch: answered });

    await expect(driver.trial([{ sql: "CREATE TABLE probe (n INTEGER)", params: [] }])).rejects.toThrow(thrown);
  });

  test("a trial whose statement fails is thrown in the server's words, with the transaction ended, and nothing of the statements before it stays; a trial of no statement sends nothing", async () => {
    const sent: Request[] = [];
    const server = fakeLibsql(PLACE.token);
    const driver = new LibsqlDriver(PLACE, {
      fetch: (request) => {
        sent.push(request.clone());

        return server.fetch(request);
      },
    });

    await expect(driver.trial([{ sql: "CREATE TABLE probe (n INTEGER)", params: [] }, { sql: "INSERT INTO nowhere (n) VALUES (1)", params: [] }])).rejects.toThrow(/no such table: nowhere/);
    expect(server.ran.map((one) => one.sql)).toEqual(["BEGIN IMMEDIATE", "CREATE TABLE probe (n INTEGER)", "INSERT INTO nowhere (n) VALUES (1)", "ROLLBACK"]);
    // The next batch takes the write lock at once: the trial's stream holds no transaction.
    expect(await driver.batch([{ sql: "SELECT name FROM sqlite_master WHERE type = 'table'", params: [] }])).toEqual([{ rows: [], changes: 0 }]);
    expect([await driver.trial([]), sent.length]).toEqual([[], 2]);
  });

  // Drift: a read-only batch begun IMMEDIATE would wait for the write lock: two page lookups at once would take turns, and a lookup beside a publish would wait for the publish to end.
  // A read transaction begins at its first SELECT, so two readers overlap when the second's SELECT falls between the first's SELECT and COMMIT.
  // The unmarked pair is the control: on the same server a second batch that may write waits, and reads the rows the first wrote.
  test("two read-only batches read at once, one reads beside another stream's open write and sees the rows before it, and a batch that may write waits for the write to end", async () => {
    const server = fakeLibsql(PLACE.token);
    const driver = new LibsqlDriver(PLACE, { fetch: server.fetch });
    await driver.batch([{ sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY)", params: [] }]);
    const writes = [1, 2, 3].map((id): Statement => ({ sql: "INSERT INTO notes (id) VALUES (?1)", params: [id] }));
    const count: Statement = { sql: "SELECT count(*) AS n FROM notes", params: [] };
    const read = (): Promise<readonly StatementResult[]> => driver.batch([count], { readOnly: true });

    const [, [beside]] = await Promise.all([driver.batch(writes), read()]);
    await driver.batch([{ sql: "DELETE FROM notes", params: [] }]);
    const [[first], [second]] = await Promise.all([read(), read()]);
    const [, [after]] = await Promise.all([driver.batch(writes), driver.batch([count])]);

    expect([beside?.rows, first?.rows, second?.rows, after?.rows]).toEqual([[{ n: 0 }], [{ n: 0 }], [{ n: 0 }], [{ n: 3 }]]);
    const writing = (stream: number): string[] => between(server, stream, "BEGIN IMMEDIATE", "COMMIT");

    expect([writing(2).includes(`3: ${count.sql}`), between(server, 5, count.sql, "COMMIT").includes(`6: ${count.sql}`), writing(7)]).toEqual([true, true, []]);
  });

  // Drift: the read of a site by its folder decides whether a file stored after its upload ran out is deleted. Marked, it would read the rows before an open publish, and a file of live
  // version 1 would go. The case needs the publish to hold the write lock first: the fake runs pipelines in the order sent, where a server takes two requests in either order.
  test("the read of a site by its folder, sent beside a publish of that folder, waits for the publish and sees the site", async () => {
    const database = await sqlDatabaseOver(fresh)();
    await database.initSettings(SETTINGS, BY_ADA);
    const begun = await begunSite(database, draft(REPORT, "public", DOCS));

    const [published, found] = await Promise.all([database.publishUploadAsSite(begun.id, begun.site, BY_ADA), database.getSiteByFolder(begun.site.folder)]);

    expect([published.kind, found?.folder]).toEqual(["done", begun.site.folder]);
  });

  // Drift: a change of the users is stored only while it keeps a login that works, judged from the settings as read. Marked, that read beside an open removal of a user would answer the users
  // before it, and a change keeping the removed user alone would be stored: no login would work.
  test("a change of the users sent beside the removal of one of them is judged by the users after the removal, and refused where it keeps none that works", async () => {
    const [ada, bo] = [ADMIN.holder as Login, "bo@example.com" as Login];
    const world = await makeWorld({ users: [ada, bo] }, fresh());
    const { record } = await mintToken({ scope: "admin", note: "a test", now: world.clock.now });
    await world.install.database.addToken(record, signedBy(ADMIN, world.clock.now));
    const byToken: Actor = { scope: "admin", holder: record.id };

    const [removed, stored] = await Promise.all([world.install.database.removeLogin(bo, signedBy(ADMIN, world.clock.now)), storeSettings(world.install, byToken, { users: [bo] })]);

    expect([removed.kind, stored, (await world.install.database.readSettings())?.users]).toEqual(["done", { ok: false, code: "no_working_user", about: "users" }, [ada]]);
  });

  // Drift: a press keeps the website's answer unless it names the kept release; marked, its read beside the daily asking's write would answer none, and the release the asking kept would stay.
  // The asking's write goes out the moment the press reads, so the read meets it open.
  test("a press whose website answers no release, reading as the daily asking keeps one, waits for the asking and leaves none kept", async () => {
    const inner = fresh();
    const release = { version: "0.2.0", released: "2026-12-01", notes: "https://example.com/releases/tag/v0.2.0", schema: OWN_SCHEMA };
    let asking: Promise<unknown> | undefined;
    const racing: SqlDriver = {
      budget: inner.budget,
      batch: (statements, options) => {
        if (asking === undefined && statements.length === 1 && statements[0]?.sql.includes('from "update_check"')) asking = world.install.database.keepUpdateCheck({ checked_at: world.clock.now, news: release });

        return inner.batch(statements, options);
      },
    };
    const world = await makeWorld({}, racing);
    const none = { fetch: async () => new Response(JSON.stringify({ version: null })) };

    const pressed = await checkNow(world.install, ADMIN, none, { takeMinute: async () => ({ ok: true }) });
    // The read the wrapper matches is the one the press makes: the asking was staged, or the case says nothing.
    if (asking === undefined) throw new Error("the press read the kept check in no batch the wrapper matched");
    await asking;

    expect([pressed, (await world.install.database.readUpdateCheck())?.news]).toEqual([{ ok: true, news: null }, null]);
  });

  // Drift: an older build whose read of the ledger ran marked beside a newer build's open step would answer current at the version before the step, for a database the step moved on.
  // The wrapper sends the step before the earlier build starts, since the fake runs pipelines in the order sent and the read must meet the step open.
  test("an older build whose read of the ledger meets a newer build's step open waits for the step, and answers that the database is newer", async () => {
    const inner = fresh();
    // The earlier build knows every step but the last, so the newer one has one step to apply whatever the registry holds.
    const [older, newer] = [STEPS.slice(0, -1), STEPS];
    await migrate(inner, older, NOW);
    let read: Promise<Migrated> | undefined;
    const stepping: SqlDriver = {
      budget: inner.budget,
      batch: (statements, options) => {
        const sent = inner.batch(statements, options);
        // The batch that applies a step holds its stamp, an INSERT, where a read of the ledger holds SELECT statements alone.
        if (read === undefined && statements.some((statement) => statement.sql.startsWith("INSERT"))) read = migrate(inner, older, NOW);

        return sent;
      },
    };

    const upgraded = await migrate(stepping, newer, NOW);
    if (read === undefined) throw new Error("the upgrade applied no step the wrapper matched");

    expect([upgraded, await read]).toEqual([
      { kind: "current", version: newer.length, applied: newer.slice(older.length).map((step) => step.description) },
      { kind: "newer", stored: newer.length, current: older.length, message: `the database is at schema version ${newer.length} and this poplin knows up to ${older.length}: update poplin` },
    ]);
  });

  // Drift: no statement of core ends a transaction; one that did would leave the steps after it unrun with no failure named by any, and read as a batch that ran, it would answer rows never read.
  // What the statement itself committed stays: the server cannot take it back.
  test("a statement that ends the transaction leaves the steps after it unrun, and the batch is thrown as not one transaction", async () => {
    await expect(fresh().batch([{ sql: "COMMIT", params: [] }, { sql: "SELECT 1 AS n", params: [] }])).rejects.toThrow("the batch did not stay one transaction");
  });

  // Drift: a write with RETURNING answers rows and a count both on the server; a fake that answered the rows alone would let a statement read as a write of nothing.
  test("a write with RETURNING answers its rows and how many rows it changed", async () => {
    const driver = fresh();
    await driver.batch([{ sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)", params: [] }]);
    const [result] = await driver.batch([{ sql: "INSERT INTO notes (id, text) VALUES (?1, ?2) RETURNING id", params: [7, "kept"] }]);

    expect(result).toEqual({ rows: [{ id: 7 }], changes: 1 });
  });

  // Drift: a whole number sent as a float is stored as REAL in a column that takes any type, and read back by another client as 1.0.
  test("a whole number is stored as an integer and one with a fraction as a real, and each comes back as it went", async () => {
    const [result] = await fresh().batch([{ sql: "SELECT typeof(?1) AS whole, typeof(?2) AS fraction, ?1 AS back, ?2 AS fraction_back", params: [3, 1.5] }]);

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
    await expect(fresh().batch([{ sql: "SELECT X'0102' AS b", params: [] }])).rejects.toThrow("the database answered in a shape the driver does not read");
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
