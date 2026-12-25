// A libSQL server's HTTP API in the Workers runtime, over the tests' own D1 database: the pipeline of core's hrana-pipeline.ts, as far as the Worker's driver sends it.
// bun's SQLite is not in workerd, so each statement runs on D1 by itself: BEGIN, COMMIT, and ROLLBACK, which D1 does not take, are answered as ran, and a batch here is no transaction.
// What a batch does as one transaction is the core suite's to hold, on the server in memory; what the Worker does on a server of the person's own is held here.
//
//   a value     an integer as a string of digits, a float, a text, or null, as the spec writes them; a blob is no value a column of poplin's holds

import { type Attempted, hranaPipeline, type StatementResult, type Stream, type Value, type WireStatement } from "@poplin/core/tests/database/libsql/support/hrana-pipeline";

/** The statements that open and close a transaction, which D1 refuses: answered as ran, and the stream's standing kept by them. */
const TRANSACTION = { begin: /^BEGIN\b/i, end: /^(COMMIT|ROLLBACK)\b/i } as const;

/** What a statement that opens or closes a transaction answers: nothing ran on D1. */
const NOTHING_RAN: StatementResult = { cols: [], rows: [], affected_row_count: 0, last_insert_rowid: null };

/** A server over a D1 database, reached through its `fetch`. `ran` holds every statement whose condition held, in order. */
export interface FakeLibsqlOverD1 {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly ran: readonly string[];
}

/** The value a cell holds, as D1 gives it, in the spec's writing. */
function carried(cell: unknown): Value {
  if (cell === null || cell === undefined) return { type: "null" };
  if (typeof cell === "number") return Number.isInteger(cell) ? { type: "integer", value: String(cell) } : { type: "float", value: cell };
  if (typeof cell === "string") return { type: "text", value: cell };

  throw new Error(`a cell of D1 holds a ${typeof cell}`);
}

/** The value a parameter binds, from the spec's writing. */
function bound(value: Value): string | number | null {
  switch (value.type) {
    case "null":
      return null;
    case "integer":
      return Number(value.value);
    case "float":
    case "text":
      return value.value;
    case "blob":
      throw new Error("a blob is no value a column of poplin's holds");
  }
}

/** Run one statement on the database: the rows of one that has columns, as the keys of its first row name them, and how many rows it changed. */
async function ran(database: D1Database, statement: WireStatement): Promise<StatementResult> {
  const answer = await database
    .prepare(statement.sql)
    .bind(...statement.args.map(bound))
    .all<Record<string, unknown>>();
  const names = Object.keys(answer.results[0] ?? {});

  return { cols: names.map((name) => ({ name, decltype: null })), rows: answer.results.map((row) => names.map((name) => carried(row[name]))), affected_row_count: answer.meta.changes, last_insert_rowid: null };
}

/** What became of a statement that was run: its result, or the failure D1 names, which carries no code. */
async function attempted(database: D1Database, statement: WireStatement): Promise<Attempted> {
  try {
    return { kind: "ran", result: await ran(database, statement) };
  } catch (error) {
    return { kind: "failed", error: { message: error instanceof Error ? error.message : String(error), code: null } };
  }
}

/** A stream for one pipeline: every statement on the one database, and the transaction's standing kept by hand, since D1 takes no BEGIN. */
function opened(database: D1Database, ledger: string[]): Stream {
  let inTransaction = false;

  return {
    inTransaction: () => inTransaction,
    run: async (statement) => {
      ledger.push(statement.sql);
      if (!TRANSACTION.begin.test(statement.sql) && !TRANSACTION.end.test(statement.sql)) return attempted(database, statement);

      inTransaction = TRANSACTION.begin.test(statement.sql);

      return { kind: "ran", result: NOTHING_RAN };
    },
    rollBack: () => {
      inTransaction = false;
    },
    end: () => undefined,
  };
}

/**
 * A server over the database given, which asks for the token given.
 *
 * @param database - the D1 database every statement runs on: the test's own, emptied before it
 */
export function fakeLibsqlOverD1(database: D1Database, token: string): FakeLibsqlOverD1 {
  const ledger: string[] = [];

  return { ran: ledger, fetch: hranaPipeline(token, () => opened(database, ledger)) };
}
