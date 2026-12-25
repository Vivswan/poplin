// The probe of a database of the person's own, against the libSQL server in memory and against answers a server gives: what it tells in fixed words, and what the records it hands over reach.
import { afterAll, describe, expect, test } from "bun:test";
import { LibsqlDriver } from "@poplin/core/src/database/libsql/driver";
import { OWN_SCHEMA, openDatabase } from "@poplin/core/src/database/open";
import type { Reach } from "@poplin/core/src/install/installer";
import { closeFakes, fakeLibsql } from "@poplin/core/tests/database/libsql/support/fake-libsql";
import { OWN_TABLES, ownRecords, tablesOf, writableOf } from "../../../../../src/shared/install/pieces/database/probe";
import { readStored, stepDatabase } from "../../../../../src/shared/install/upkeep/repair/settings";

// The servers in memory each keep a file of their own, which the file that made them removes once its cases ran.
afterAll(closeFakes);

/** The server the probe is told of, and the token it sends. */
const PLACE = { url: "https://my-database-example.turso.io", token: "token-of-the-probe-test" } as const;

/** The error a fetch rejects with once the run was stopped. */
const CANCEL = new DOMException("The operation was aborted.", "AbortError");

/** A reach whose fetch is the one given; nothing sleeps, and the clock stands at zero. */
function reachOf(fetch: (request: Request) => Promise<Response>): Reach {
  return { fetch: (input, init) => fetch(new Request(input, init)), fetchDespiteStop: (input, init) => fetch(new Request(input, init)), stopped: new AbortController().signal, now: () => 0, sleep: async () => undefined };
}

describe("what the probe tells of a server", () => {
  // Drift: a server's own error quotes the statement, and a refusal may quote the request; the probe tells each refusal in its own words, by the status alone, and a new status would otherwise reach the screen as the server wrote it.
  test.each([
    ["refuses the token", 401, "the server refused the token"],
    ["forbids the token", 403, "the server refused the token"],
    ["is no libSQL server", 404, "no libSQL server answers at the address"],
    ["fails", 503, "the server gave no usable answer"],
  ])("a server that %s is told in fixed words that hold nothing of its answer", async (_name, status, why) => {
    const answered = async (): Promise<Response> => new Response(`refused: bearer ${PLACE.token} at /v3/pipeline`, { status });

    expect(await tablesOf(PLACE, reachOf(answered))).toEqual({ kind: "unread", why });
  });

  test("a server that does not answer is told as such, and a stop of the run is passed on as the cancel it is", async () => {
    const silent = async (): Promise<Response> => Promise.reject(new TypeError("fetch failed"));
    const stopped = async (): Promise<Response> => {
      throw CANCEL;
    };

    expect(await tablesOf(PLACE, reachOf(silent))).toEqual({ kind: "unread", why: "no answer from the server" });
    await expect(tablesOf(PLACE, reachOf(stopped))).rejects.toBe(CANCEL);
  });

  // Drift: the look takes an empty database, asks before it takes an earlier install's records, and refuses somebody else's tables; a probe that read the tables another way would take a database the Worker then cannot open.
  // The server's own tables are known by their names: a table of a person's whose name starts as one of theirs is theirs, not the server's.
  test("an empty database, one holding an earlier install's records, and one holding tables that are not poplin's are told apart by their tables, with the server's own tables counted as none and a table named near one as somebody's", async () => {
    const server = (): ReturnType<typeof fakeLibsql> => fakeLibsql(PLACE.token);
    const [empty, held, foreign, engine, nearLibsql, nearLitestream] = [server(), server(), server(), server(), server(), server()];
    const create = (sql: string): { sql: string; params: [] } => ({ sql, params: [] });
    await openDatabase(new LibsqlDriver(PLACE, { fetch: held.fetch }), 0);
    await new LibsqlDriver(PLACE, { fetch: foreign.fetch }).batch([create("CREATE TABLE notes (id INTEGER PRIMARY KEY)")]);
    await new LibsqlDriver(PLACE, { fetch: engine.fetch }).batch([
      create("CREATE TABLE _litestream_seq (id INTEGER PRIMARY KEY, seq INTEGER)"),
      create("CREATE TABLE _litestream_lock (id INTEGER)"),
      create("CREATE TABLE libsql_wasm_func_table (name TEXT PRIMARY KEY, body TEXT)"),
    ]);
    await new LibsqlDriver(PLACE, { fetch: nearLibsql.fetch }).batch([create("CREATE TABLE libsql_users (id INTEGER PRIMARY KEY)")]);
    await new LibsqlDriver(PLACE, { fetch: nearLitestream.fetch }).batch([create("CREATE TABLE _litestream_notes (id INTEGER PRIMARY KEY)")]);
    const told = await Promise.all([empty, held, foreign, engine, nearLibsql, nearLitestream].map((one) => tablesOf(PLACE, reachOf(one.fetch))));

    expect(told).toEqual([{ kind: "empty" }, { kind: "held" }, { kind: "foreign" }, { kind: "empty" }, { kind: "foreign" }, { kind: "foreign" }]);
  });

  // Drift: an answer the driver cannot read as a batch's, a body that is no JSON or a stream the server refused, and a statement's own failure were thrown on in the driver's or the server's own words, which crashed the run.
  // Each reader tells them in its fixed words; a step that failed by its own statement stays a failed step, which the Worker reruns, and is no refusal of the server's.
  test("an answer that is no JSON, a stream the server refused, and a failed statement are told in fixed words by every reader, and a step that failed by its statement stays a failed step", async () => {
    const noJson = reachOf(async () => new Response("<html>gateway</html>", { status: 200 }));
    const refusedStream = reachOf(async () => Response.json({ baton: null, base_url: null, results: [{ type: "error", error: { message: "stream expired" } }] }));
    const unusable = { ok: false, failure: "server", why: "the server gave no usable answer" } as const;
    const noUsable = { ok: false, failure: "server", why: "the database gave no usable answer" } as const;
    const wrongLedger = fakeLibsql(PLACE.token);
    await new LibsqlDriver(PLACE, { fetch: wrongLedger.fetch }).batch([{ sql: "CREATE TABLE schema_steps (other_column INTEGER)", params: [] }]);
    const occupied = fakeLibsql(PLACE.token);
    await new LibsqlDriver(PLACE, { fetch: occupied.fetch }).batch([{ sql: "CREATE TABLE sites (id INTEGER PRIMARY KEY)", params: [] }]);

    expect([await tablesOf(PLACE, noJson), await readStored(ownRecords(PLACE, noJson)), await stepDatabase(ownRecords(PLACE, refusedStream), { mode: "plan", now: 0 })]).toEqual([
      { kind: "unread", why: "the server gave no usable answer" },
      { state: "unread", failure: unusable },
      { state: "unread", failure: unusable },
    ]);
    expect([await readStored(ownRecords(PLACE, reachOf(wrongLedger.fetch))), await stepDatabase(ownRecords(PLACE, reachOf(occupied.fetch)), { mode: "apply", now: 0 })]).toEqual([
      { state: "unread", failure: noUsable },
      { state: "failed", step: 1 },
    ]);
  });

  // Drift: the probe sends the token the person gave, and nothing else: a server that asks for another refuses, and the look says so in fixed words.
  test("the probe sends the token as the bearer, which a server that asks for another refuses", async () => {
    const server = fakeLibsql("another-token");

    expect(await tablesOf(PLACE, reachOf(server.fetch))).toEqual({ kind: "unread", why: "the server refused the token" });
  });
});

describe("whether the token writes", () => {
  /** What the write probe says of a token the server refuses a write to, and of a write the database itself refused. */
  const READ_ONLY = "the token can read the database but not write it";
  const UNWRITTEN = "the database took no write with the token";

  /** A server's answer to the trial where the database itself failed the scratch table: BEGIN ran, the CREATE failed, and ROLLBACK ran. */
  const RAN = { cols: [], rows: [], affected_row_count: 0, last_insert_rowid: null };
  const FAILED_WRITE = {
    baton: null,
    base_url: null,
    results: [{ type: "ok", response: { type: "batch", result: { step_results: [RAN, null, RAN], step_errors: [null, { message: "SQLITE_FULL: database or disk is full", code: "SQLITE_FULL" }, null] } } }, { type: "ok", response: { type: "close" } }],
  };

  const server = (): ReturnType<typeof fakeLibsql> => fakeLibsql(PLACE.token);
  const create = (sql: string): { sql: string; params: [] } => ({ sql, params: [] });

  /** The statements of the write the probe sent, as the server ran them. */
  const written = (one: ReturnType<typeof fakeLibsql>): string[] => one.ran.map((step) => step.sql).filter((sql) => sql.includes("poplin_probe_"));

  /** A fetch that answers the probe's write as given, and every other request as the server does. */
  const writesAnswered = (one: ReturnType<typeof fakeLibsql>, answer: () => Promise<Response>) => async (request: Request): Promise<Response> => ((await request.clone().text()).includes("poplin_probe_") ? answer() : one.fetch(request));

  /** What a probe must leave as it was: the schema's version, the page count, the tables, and the rows of the ledger where there is one. */
  const marks = async (fetch: (request: Request) => Promise<Response>): Promise<unknown[]> => {
    const driver = new LibsqlDriver(PLACE, { fetch });
    const read = await driver.batch([create("PRAGMA schema_version"), create("PRAGMA page_count"), create("SELECT name FROM sqlite_master ORDER BY name")], { readOnly: true });
    const tables = read[2]?.rows.map((row) => row.name) ?? [];
    const ledger = tables.includes("schema_steps") ? (await driver.batch([create("SELECT count(*) AS n FROM schema_steps")], { readOnly: true }))[0]?.rows[0]?.n : undefined;

    return [read[0]?.rows[0]?.schema_version, read[1]?.rows[0]?.page_count, tables, ledger];
  };

  // Drift: a token that reads alone, as sqld and Turso issue, answered the tables and was taken; the Worker's first write then failed. The probe makes a scratch table inside a transaction it rolls back, so a
  // database it asked about keeps its schema version and its pages, and an earlier install's rows; a committed probe moved the version on every look and dry run. Somebody else's database is never written into,
  // nor one holding the ledger beside a table that is not poplin's.
  test("an empty database and an earlier install's records take the scratch table and keep every mark they had; a database with a stranger's table, beside the ledger or alone, is not written into", async () => {
    const [empty, held, foreign, mixed, viewed, serverNamed, schemaViewed] = [server(), server(), server(), server(), server(), server(), server()];
    await openDatabase(new LibsqlDriver(PLACE, { fetch: held.fetch }), 0);
    await openDatabase(new LibsqlDriver(PLACE, { fetch: mixed.fetch }), 0);
    await new LibsqlDriver(PLACE, { fetch: mixed.fetch }).batch([create("CREATE TABLE invoices (id INTEGER PRIMARY KEY)")]);
    await new LibsqlDriver(PLACE, { fetch: foreign.fetch }).batch([create("CREATE TABLE notes (id INTEGER PRIMARY KEY)")]);
    // A view named as one of poplin's tables, which the first step would fail on; poplin makes no view, so any view is a stranger's: one under a server's own name too, and one beside poplin's tables.
    await new LibsqlDriver(PLACE, { fetch: viewed.fetch }).batch([create("CREATE VIEW sites AS SELECT 1 AS id")]);
    await new LibsqlDriver(PLACE, { fetch: serverNamed.fetch }).batch([create("CREATE VIEW _litestream_lock AS SELECT 1 AS id")]);
    await openDatabase(new LibsqlDriver(PLACE, { fetch: schemaViewed.fetch }), 0);
    await new LibsqlDriver(PLACE, { fetch: schemaViewed.fetch }).batch([create("CREATE VIEW extra AS SELECT 1 AS id")]);
    const before = await Promise.all([marks(empty.fetch), marks(held.fetch)]);
    const probed = await Promise.all([empty, held, foreign, mixed, viewed, serverNamed, schemaViewed].map((one) => writableOf(PLACE, reachOf(one.fetch))));

    const viewsWritten = [...written(viewed), ...written(serverNamed), ...written(schemaViewed)];

    expect([probed, await Promise.all([marks(empty.fetch), marks(held.fetch)]), written(empty).length, written(held).length, written(foreign), written(mixed), viewsWritten, before[1]?.[3]]).toEqual([
      [{ kind: "empty" }, { kind: "held" }, { kind: "foreign" }, { kind: "foreign" }, { kind: "foreign" }, { kind: "foreign" }, { kind: "foreign" }],
      before,
      1,
      1,
      [],
      [],
      [],
      OWN_SCHEMA,
    ]);
    expect(written(empty)[0]).toMatch(/^CREATE TABLE "poplin_probe_[0-9a-f]{32}" \("probe"\)$/);
  });

  // Drift: the write's refusals were read as one: a server that failed, or answered no JSON, read as a token that could not write, and a token that could not write read as a failed server.
  test.each([
    ["forbids the write, as libsql-server answers a token that reads alone", 403, READ_ONLY],
    ["answers the write as not authorized, the other status of a refused token", 401, READ_ONLY],
    ["fails at the write", 503, "the server gave no usable answer"],
    ["is no libSQL server at the write", 404, "no libSQL server answers at the address"],
  ])("a server that %s is told in the write's own fixed words, apart from the read's", async (_name, status, why) => {
    const one = server();
    const answered = writesAnswered(one, async () => new Response(`refused: bearer ${PLACE.token}`, { status }));

    expect(await writableOf(PLACE, reachOf(answered))).toEqual({ kind: "unwritable", why });
  });

  test("a write answered in no JSON, one the database itself failed, a server that stops answering at the write, and a stop of the run during it are each told apart", async () => {
    const noJson = writesAnswered(server(), async () => new Response("<html>gateway</html>", { status: 200 }));
    const failed = writesAnswered(server(), async () => Response.json(FAILED_WRITE));
    const silent = writesAnswered(server(), async () => Promise.reject(new TypeError("fetch failed")));
    const stopped = writesAnswered(server(), async () => {
      throw CANCEL;
    });

    expect(await Promise.all([writableOf(PLACE, reachOf(noJson)), writableOf(PLACE, reachOf(failed)), writableOf(PLACE, reachOf(silent))])).toEqual([
      { kind: "unwritable", why: "the server gave no usable answer" },
      { kind: "unwritable", why: UNWRITTEN },
      { kind: "unwritable", why: "no answer from the server" },
    ]);
    await expect(writableOf(PLACE, reachOf(stopped))).rejects.toBe(CANCEL);
  });

  // Drift: a table a schema step adds, missing from the probe's set, would make every database at that schema read as a stranger's.
  test("the tables the probe counts as poplin's are the ones this code's schema steps make, no more and no fewer", async () => {
    const one = server();
    await openDatabase(new LibsqlDriver(PLACE, { fetch: one.fetch }), 0);
    const [answer] = await new LibsqlDriver(PLACE, { fetch: one.fetch }).batch([create("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite@_%' ESCAPE '@'")], { readOnly: true });

    expect([...new Set(answer?.rows.map((row) => String(row.name)))].sort()).toEqual([...OWN_TABLES].sort());
  });
});

describe("the records on a server", () => {
  // Drift: the install runs the schema steps through the one runner core has, and a repair reads the settings through the one reader: a database stepped by hand here would diverge from the Worker's own at its first start.
  test("the steps bring an empty database to this code's schema, in a dry run read only; a database at the schema is current, and its settings read as none until the Worker stores them", async () => {
    const server = fakeLibsql(PLACE.token);
    const records = ownRecords(PLACE, reachOf(server.fetch));
    const planned = await stepDatabase(records, { mode: "plan", now: 0 });
    const wrote = server.ran.filter((step) => /^(CREATE|INSERT)/i.test(step.sql)).length;
    const applied = await stepDatabase(records, { mode: "apply", now: 0 });
    const again = await stepDatabase(records, { mode: "apply", now: 0 });

    expect([planned, wrote, applied, again, await readStored(records)]).toEqual([{ state: "behind", from: 0 }, 0, { state: "behind", from: 0 }, { state: "current" }, { state: "none" }]);
    expect(server.ran.some((step) => step.sql.startsWith("INSERT INTO schema_steps"))).toBe(true);
  });

  // Drift: a server that refuses is a call the records did not take, in fixed words; a statement's own failure is core's to name, and is thrown on as the API's reader throws one on.
  test("a server that refuses the token answers every reader as unread in fixed words, and a step beyond this code's schema as another poplin's", async () => {
    const refusing = fakeLibsql("another-token");
    const refused = ownRecords(PLACE, reachOf(refusing.fetch));
    const later = fakeLibsql(PLACE.token);
    const driver = new LibsqlDriver(PLACE, { fetch: later.fetch });
    await openDatabase(driver, 0);
    await driver.batch([{ sql: "INSERT INTO schema_steps (step, version, name, description, applied_at, fingerprint) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params: [OWN_SCHEMA + 1, "9.9.9", "later", "a later step", 0, "0".repeat(64)] }]);

    expect([await stepDatabase(refused, { mode: "plan", now: 0 }), await readStored(refused), await stepDatabase(ownRecords(PLACE, reachOf(later.fetch)), { mode: "apply", now: 0 })]).toEqual([
      { state: "unread", failure: { ok: false, failure: "server", why: "the server refused the token" } },
      { state: "unread", failure: { ok: false, failure: "server", why: "the server refused the token" } },
      { state: "another" },
    ]);
  });
});
