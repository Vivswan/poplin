// A libSQL server's HTTP API on a file of its own, over bun's SQLite: the pipeline of hrana-pipeline.ts beside this file, on streams that are connections to one file in WAL mode.
// It shares no code with the driver under test, so a driver that drifts from the spec is refused here as the server would refuse it.
//
//   the stream    a connection of its own with foreign keys on, as sqld opens one a stream; it ends with the pipeline, and a transaction left open is rolled back with it
//   the lock      the database is one file in WAL mode, so two streams at once are two connections under SQLite's own rules. A transaction that only reads goes on beside an open write
//                 and sees the rows before it. A BEGIN IMMEDIATE that meets the write lock is asked again when a transaction ends, while another stream is inside one.
//   the disk      a file outlives no run, so no connection syncs to it.
//
// It answers in shapes of its own that a driver must not lean on: bun's own error words and codes.
// It models no queue of writers, no timeout on the one holding the lock, and no baton, so no stream outlives its pipeline. A stream that is busy inside a transaction of its own, or
// while no other stream is inside one, is answered busy at once.
//
// Every server's file sits under one folder of the run, which each test file that makes servers removes through `closeFakes` from its `afterAll`: bun runs the files one after another.

import { Database as Sqlite, type SQLQueryBindings } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LRUCache } from "lru-cache";
import { base64ToUint8Array, uint8ArrayToBase64 } from "uint8array-extras";

import { type Attempted, hranaPipeline, type StatementResult, type Stream, type Value, type WireStatement } from "./hrana-pipeline";

/** The folder every server's file sits in, made with the first server of the process. */
let root: string | undefined;

/** How many servers the process made: each takes the next file. */
let made = 0;

/** How many databases are held open at once: enough for the cases that run together, few enough to hold no file handles to speak of. */
const HELD_MOST = 8;

/** The servers whose database is held open by a standing connection, as sqld's own holds it: a stream's connection then closes without a checkpoint. The one least used lets go first. */
const HELD = new LRUCache<Server, Sqlite>({ max: HELD_MOST, dispose: (standing) => standing.close() });

/** One stream's connection, and its number among the server's pipelines, counted from 1. */
interface Connection {
  readonly number: number;
  readonly sqlite: Sqlite;
}

/** A promise settled by hand. */
interface Settled {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

/** What one server keeps between its streams. */
interface Server {
  /** The database's file. */
  readonly file: string;

  /** The connections whose pipeline is running. */
  readonly open: Set<Connection>;

  /** Every statement run so far, in order. */
  readonly ran: RanStatement[];

  /** Settled when a transaction of any stream ends, then made anew: what a stream that is busy waits for. */
  ended: Settled;

  /** How many streams the server has opened. */
  streams: number;
}

/** A statement the server ran, with the number of the stream that sent it. */
interface RanStatement {
  readonly stream: number;
  readonly sql: string;
}

/** A server on a file, reached through its `fetch`. `ran` holds every statement it ran, in order: each step whose condition held, after any wait for the write lock, with the number of its stream. */
export interface FakeLibsql {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly ran: readonly RanStatement[];
}

/** The value a cell holds, as bun gives it, in the spec's writing. */
function carried(cell: unknown): Value {
  if (cell === null) return { type: "null" };
  if (typeof cell === "bigint") return { type: "integer", value: cell.toString() };
  if (typeof cell === "number") return { type: "float", value: cell };
  if (typeof cell === "string") return { type: "text", value: cell };
  if (cell instanceof Uint8Array) return { type: "blob", base64: uint8ArrayToBase64(cell) };

  throw new Error(`a cell of SQLite holds a ${typeof cell}`);
}

/** The value a parameter binds, from the spec's writing. */
function bound(value: Value): SQLQueryBindings {
  switch (value.type) {
    case "null":
      return null;
    case "integer":
      return BigInt(value.value);
    case "float":
    case "text":
      return value.value;
    case "blob":
      return base64ToUint8Array(value.base64);
  }
}

/** What one of SQLite's two counts of changed rows stands at: `changes()` for the last write, `total_changes()` for the connection's life. */
function counted(sqlite: Sqlite, count: "changes" | "total_changes"): number {
  using prepared = sqlite.prepare(`SELECT ${count}()`);

  return Number(prepared.values()[0]?.[0] ?? 0);
}

/** Run one statement on the connection: the rows of one that has columns, and how many rows it changed, which a write with RETURNING has beside its rows. */
function ran(sqlite: Sqlite, statement: WireStatement): StatementResult {
  using prepared = sqlite.prepare(statement.sql);
  const args = statement.args.map(bound);
  if (prepared.columnNames.length === 0) return { cols: [], rows: [], affected_row_count: prepared.run(...args).changes, last_insert_rowid: null };

  const before = counted(sqlite, "total_changes");
  const rows = prepared.values(...args).map((row) => row.map(carried));
  const cols = prepared.columnNames.map((name) => ({ name, decltype: null }));
  // `changes()` keeps the last write's count across a read, so a read is told from a write by the total standing still.
  const changed = counted(sqlite, "total_changes") === before ? 0 : counted(sqlite, "changes");

  return { cols, rows, affected_row_count: changed, last_insert_rowid: null };
}

/** What became of a statement that was run: its result, or the failure bun names. */
function attempted(sqlite: Sqlite, statement: WireStatement): Attempted {
  try {
    return { kind: "ran", result: ran(sqlite, statement) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof Error && "code" in error ? String(error.code) : null;

    return { kind: "failed", error: { message, code } };
  }
}

/** Whether another stream of the server is inside a transaction: the one that may hold the write lock a busy stream met. */
function anotherInTransaction(server: Server, connection: Connection): boolean {
  for (const other of server.open) if (other !== connection && other.sqlite.inTransaction) return true;

  return false;
}

/** Tell every stream waiting on a transaction that one ended. */
function transactionEnded(server: Server): void {
  server.ended.resolve();
  server.ended = Promise.withResolvers();
}

/**
 * Run one statement on the stream.
 *
 * A statement outside a transaction that the write lock refused, a BEGIN IMMEDIATE, is asked again each time another stream's transaction ends, while one is open; SQLite does not say
 * whose lock it was, so the next end is the one waited for. One refused inside a transaction is answered as refused: a read that would write after another write has no snapshot to go on.
 */
async function stepped(server: Server, connection: Connection, statement: WireStatement): Promise<Attempted> {
  const wasInside = connection.sqlite.inTransaction;
  let outcome = attempted(connection.sqlite, statement);
  while (!wasInside && outcome.kind === "failed" && outcome.error.code === "SQLITE_BUSY" && anotherInTransaction(server, connection)) {
    await server.ended.promise;
    outcome = attempted(connection.sqlite, statement);
  }

  server.ran.push({ stream: connection.number, sql: statement.sql });
  if (wasInside && !connection.sqlite.inTransaction) transactionEnded(server);

  return outcome;
}

/** Drop the transaction a stream left open, if any. */
function rolledBack(server: Server, connection: Connection): void {
  if (!connection.sqlite.inTransaction) return;

  connection.sqlite.run("ROLLBACK");
  transactionEnded(server);
}

/**
 * A connection to a file of the fake, the one path any is opened through, so no connection syncs to the disk.
 *
 * Foreign keys are on, as sqld turns them on for a stream's connection.
 * SQLite checkpoints the WAL when the last connection to a file closes.
 * Letting a held connection go would otherwise make the next case wait for a sync of the disk.
 */
function connected(file: string): Sqlite {
  const sqlite = new Sqlite(file, { strict: true, safeIntegers: true });
  sqlite.run("PRAGMA foreign_keys = ON");
  sqlite.run("PRAGMA synchronous = OFF");

  return sqlite;
}

/** A connection that holds a database open: SQLite counts it among the file's WAL clients from its first read, so it reads the schema once. */
function standing(file: string): Sqlite {
  const sqlite = connected(file);
  using read = sqlite.prepare("SELECT count(*) FROM sqlite_master");
  read.values();

  return sqlite;
}

/** End a stream with its pipeline: a transaction left open is rolled back, and its connection closed. */
function closed(server: Server, connection: Connection): void {
  try {
    rolledBack(server, connection);
  } finally {
    connection.sqlite.close();
    server.open.delete(connection);
  }
}

/** Open a stream for one pipeline, with the server's database held open: a connection of its own, run as the pipeline asks. */
function opened(server: Server): Stream {
  if (HELD.get(server) === undefined) HELD.set(server, standing(server.file));

  server.streams += 1;
  const connection: Connection = { number: server.streams, sqlite: connected(server.file) };
  server.open.add(connection);

  return {
    inTransaction: () => connection.sqlite.inTransaction,
    run: (statement) => stepped(server, connection, statement),
    rollBack: () => rolledBack(server, connection),
    end: () => closed(server, connection),
  };
}

/** A new, empty database file in WAL mode: the mode is kept in the file, so every connection to it after this one opens it so. */
function freshFile(): string {
  root ??= mkdtempSync(join(tmpdir(), "poplin-libsql-fake-"));
  made += 1;
  const file = join(root, `${made}.sqlite`);
  const sqlite = connected(file);
  sqlite.run("PRAGMA journal_mode = WAL");
  sqlite.close();

  return file;
}

/** Let go of every database held open and remove every server's file. The test file that made the servers calls it after its last case. */
export function closeFakes(): void {
  HELD.clear();
  if (root !== undefined) rmSync(root, { recursive: true, force: true });
  root = undefined;
}

/**
 * A server with an empty database of its own, which asks for the token given, and for none when absent.
 */
export function fakeLibsql(token?: string): FakeLibsql {
  const server: Server = { file: freshFile(), open: new Set(), ran: [], ended: Promise.withResolvers(), streams: 0 };

  return { ran: server.ran, fetch: hranaPipeline(token, () => opened(server)) };
}
