// A libSQL server's HTTP API in memory, over bun's SQLite: the pipeline of docs/HRANA_3_SPEC.md of the libsql repository, as strict as sqld about what it takes.
// It shares no code with the driver under test, so a driver that drifts from the spec is refused here as the server would refuse it.
//
//   the route     POST /v3/pipeline with the bearer token the server was made with; another path answers 404, another token or none 401
//   a request     execute, batch, close; a body of any other shape answers 400, as sqld answers one
//   a batch       steps in order, each under its condition: ok, not, and, is_autocommit, the ones a driver sends; a failed step answers its error in its place, and the steps after it go on
//   the stream    one connection with foreign keys on, as sqld opens one; it ends with the pipeline, and a transaction left open is rolled back with it
//
// It answers in shapes of its own that a driver must not lean on: bun's own error words and codes, no rowid of the last insert, no rows read or written, no baton.

import { Database as Sqlite, type SQLQueryBindings } from "bun:sqlite";
import { base64ToUint8Array, uint8ArrayToBase64 } from "uint8array-extras";
import * as v from "valibot";

/** The one path the server answers a pipeline at. */
const ROUTE = "/v3/pipeline";

/** A value as the spec writes it: an integer's digits are checked, as sqld checks them before it answers anything. */
const VALUE = v.variant("type", [
  v.object({ type: v.literal("null") }),
  v.object({ type: v.literal("integer"), value: v.pipe(v.string(), v.regex(/^-?\d+$/)) }),
  v.object({ type: v.literal("float"), value: v.number() }),
  v.object({ type: v.literal("text"), value: v.string() }),
  v.object({ type: v.literal("blob"), base64: v.string() }),
]);

/** A statement: its text and the values of its positional parameters. */
const STATEMENT = v.object({ sql: v.string(), args: v.optional(v.array(VALUE), []) });

/** A step's condition, which nests. The spec's `error` and `or` are left out: sqld reads `error` of a skipped step the other way from the spec, and no driver here sends either. */
const CONDITION: v.GenericSchema<Condition> = v.lazy(() =>
  v.variant("type", [
    v.object({ type: v.literal("ok"), step: v.number() }),
    v.object({ type: v.literal("not"), cond: CONDITION }),
    v.object({ type: v.literal("and"), conds: v.array(CONDITION) }),
    v.object({ type: v.literal("is_autocommit") }),
  ]),
);

/** One step of a batch. */
const STEP = v.object({ condition: v.optional(v.nullable(CONDITION)), stmt: STATEMENT });

/** One request of a pipeline. */
const REQUEST = v.variant("type", [
  v.object({ type: v.literal("execute"), stmt: STATEMENT }),
  v.object({ type: v.literal("batch"), batch: v.object({ steps: v.array(STEP) }) }),
  v.object({ type: v.literal("close") }),
]);

/** A pipeline's body. */
const PIPELINE = v.object({ baton: v.nullable(v.string()), requests: v.array(REQUEST) });

type Value = v.InferOutput<typeof VALUE>;

type WireStatement = v.InferOutput<typeof STATEMENT>;

type Condition = { type: "ok"; step: number } | { type: "not"; cond: Condition } | { type: "and"; conds: Condition[] } | { type: "is_autocommit" };

type Step = v.InferOutput<typeof STEP>;

type StreamRequest = v.InferOutput<typeof REQUEST>;

/** What a statement gave, as the spec writes it. */
interface StatementResult {
  readonly cols: readonly { readonly name: string; readonly decltype: null }[];
  readonly rows: readonly (readonly Value[])[];
  readonly affected_row_count: number;
  readonly last_insert_rowid: null;
}

/** A failure, as the spec writes it. */
interface Failure {
  readonly message: string;
  readonly code: string | null;
}

/** What became of a step. */
type Outcome = { readonly kind: "ran"; readonly result: StatementResult } | { readonly kind: "failed"; readonly error: Failure } | { readonly kind: "skipped" };

/** A server in memory, reached through its `fetch`. */
export interface FakeLibsql {
  readonly fetch: (request: Request) => Promise<Response>;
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
function attempted(sqlite: Sqlite, statement: WireStatement): Exclude<Outcome, { kind: "skipped" }> {
  try {
    return { kind: "ran", result: ran(sqlite, statement) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof Error && "code" in error ? String(error.code) : null;

    return { kind: "failed", error: { message, code } };
  }
}

/** Whether a condition holds over what became of the steps so far; a step not yet run did not run. */
function holds(condition: Condition, outcomes: readonly Outcome[], sqlite: Sqlite): boolean {
  switch (condition.type) {
    case "ok":
      return outcomes[condition.step]?.kind === "ran";
    case "not":
      return !holds(condition.cond, outcomes, sqlite);
    case "and":
      return condition.conds.every((cond) => holds(cond, outcomes, sqlite));
    case "is_autocommit":
      return !sqlite.inTransaction;
  }
}

/** The steps of a batch in order, each run while its condition holds, answered in the spec's two lists. */
function batched(sqlite: Sqlite, steps: readonly Step[]): { step_results: (StatementResult | null)[]; step_errors: (Failure | null)[] } {
  const outcomes: Outcome[] = [];
  for (const step of steps) {
    const due = step.condition === null || step.condition === undefined || holds(step.condition, outcomes, sqlite);
    outcomes.push(due ? attempted(sqlite, step.stmt) : { kind: "skipped" });
  }

  return {
    step_results: outcomes.map((outcome) => (outcome.kind === "ran" ? outcome.result : null)),
    step_errors: outcomes.map((outcome) => (outcome.kind === "failed" ? outcome.error : null)),
  };
}

/** One request of the pipeline answered: its response, or the failure of an execute. */
function answered(sqlite: Sqlite, request: StreamRequest): unknown {
  if (request.type === "execute") {
    const outcome = attempted(sqlite, request.stmt);
    if (outcome.kind === "failed") return { type: "error", error: outcome.error };

    return { type: "ok", response: { type: "execute", result: outcome.result } };
  }

  if (request.type === "batch") return { type: "ok", response: { type: "batch", result: batched(sqlite, request.batch.steps) } };

  if (sqlite.inTransaction) sqlite.run("ROLLBACK");

  return { type: "ok", response: { type: "close" } };
}

/**
 * A server in memory with an empty database, which asks for the token given, and for none when absent.
 */
export function fakeLibsql(token?: string): FakeLibsql {
  const sqlite = new Sqlite(":memory:", { strict: true, safeIntegers: true });
  sqlite.run("PRAGMA foreign_keys = ON");

  return {
    async fetch(request) {
      if (request.method !== "POST" || new URL(request.url).pathname !== ROUTE) return new Response("not found", { status: 404 });
      if (token !== undefined && request.headers.get("authorization") !== `Bearer ${token}`) return new Response("Unauthorized", { status: 401 });

      const body = v.safeParse(PIPELINE, await request.json().catch(() => undefined));
      if (!body.success) return new Response("Cannot deserialize client message from JSON", { status: 400 });

      const results = body.output.requests.map((streamRequest) => answered(sqlite, streamRequest));
      if (sqlite.inTransaction) sqlite.run("ROLLBACK");

      return Response.json({ baton: null, base_url: null, results });
    },
  };
}
