// A libSQL server's HTTP API in the Workers runtime, over the tests' own D1 database: the pipeline of docs/HRANA_3_SPEC.md of the libsql repository, as far as the Worker's driver sends it.
// bun's SQLite is not in workerd, so each statement runs on D1 by itself: BEGIN, COMMIT, and ROLLBACK, which D1 does not take, are answered as ran, and a batch here is no transaction.
// What a batch does as one transaction is the core suite's to hold, on the server in memory; what the Worker does on a server of the person's own is held here.
// The steps' conditions are evaluated here as core's fake evaluates them: that fake runs on bun's SQLite, which workerd does not have.
//
//   the route   POST /v3/pipeline with the bearer token the server was made with; another path answers 404, another token or none 401
//   a batch     steps in order, each under its condition: ok, not, and, is_autocommit; a failed step answers its error in its place, and the steps after it go on
//   a value     an integer as a string of digits, a float, a text, or null, as the spec writes them; a blob is no value a column of poplin's holds

/** The one path the server answers a pipeline at. */
const ROUTE = "/v3/pipeline";

/** The statements that open and close a transaction, which D1 refuses: answered as ran, and the stream's standing kept by them. */
const TRANSACTION = { begin: /^BEGIN\b/i, end: /^(COMMIT|ROLLBACK)\b/i } as const;

/** A value as the spec writes it. */
type Value = { readonly type: "null" } | { readonly type: "integer"; readonly value: string } | { readonly type: "float"; readonly value: number } | { readonly type: "text"; readonly value: string };

/** A step's condition, as the driver sends one. */
type Condition = { readonly type: "ok"; readonly step: number } | { readonly type: "not"; readonly cond: Condition } | { readonly type: "and"; readonly conds: readonly Condition[] } | { readonly type: "is_autocommit" };

/** One step of a batch. */
interface Step {
  readonly condition?: Condition | null;
  readonly stmt: { readonly sql: string; readonly args?: readonly Value[] };
}

/** One request of a pipeline, as the driver sends them: a batch, then the close. */
type StreamRequest = { readonly type: "batch"; readonly batch: { readonly steps: readonly Step[] } } | { readonly type: "close" };

/** What a statement gave, as the spec writes it. */
interface StatementResult {
  readonly cols: readonly { readonly name: string; readonly decltype: null }[];
  readonly rows: readonly (readonly Value[])[];
  readonly affected_row_count: number;
  readonly last_insert_rowid: null;
}

/** What became of a step. */
type Outcome = { readonly kind: "ran"; readonly result: StatementResult } | { readonly kind: "failed"; readonly message: string } | { readonly kind: "skipped" };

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
  }
}

/** Run one statement on the database: the rows of one that has columns, as the keys of its first row name them, and how many rows it changed. */
async function ran(database: D1Database, step: Step["stmt"]): Promise<StatementResult> {
  const answer = await database
    .prepare(step.sql)
    .bind(...(step.args ?? []).map(bound))
    .all<Record<string, unknown>>();
  const names = Object.keys(answer.results[0] ?? {});

  return { cols: names.map((name) => ({ name, decltype: null })), rows: answer.results.map((row) => names.map((name) => carried(row[name]))), affected_row_count: answer.meta.changes, last_insert_rowid: null };
}

/** Whether a condition holds over what became of the steps so far; a step not yet run did not run. */
function holds(condition: Condition, outcomes: readonly Outcome[], inTransaction: boolean): boolean {
  switch (condition.type) {
    case "ok":
      return outcomes[condition.step]?.kind === "ran";
    case "not":
      return !holds(condition.cond, outcomes, inTransaction);
    case "and":
      return condition.conds.every((cond) => holds(cond, outcomes, inTransaction));
    case "is_autocommit":
      return !inTransaction;
  }
}

/** The steps of a batch in order, each run while its condition holds, answered in the spec's two lists. */
async function batched(database: D1Database, steps: readonly Step[], ranSoFar: string[]): Promise<{ step_results: (StatementResult | null)[]; step_errors: ({ message: string } | null)[] }> {
  const outcomes: Outcome[] = [];
  let inTransaction = false;
  for (const step of steps) {
    const due = step.condition === null || step.condition === undefined || holds(step.condition, outcomes, inTransaction);
    if (!due) {
      outcomes.push({ kind: "skipped" });
      continue;
    }

    ranSoFar.push(step.stmt.sql);
    if (TRANSACTION.begin.test(step.stmt.sql) || TRANSACTION.end.test(step.stmt.sql)) {
      inTransaction = TRANSACTION.begin.test(step.stmt.sql);
      outcomes.push({ kind: "ran", result: { cols: [], rows: [], affected_row_count: 0, last_insert_rowid: null } });
      continue;
    }

    try {
      outcomes.push({ kind: "ran", result: await ran(database, step.stmt) });
    } catch (error) {
      outcomes.push({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    step_results: outcomes.map((outcome) => (outcome.kind === "ran" ? outcome.result : null)),
    step_errors: outcomes.map((outcome) => (outcome.kind === "failed" ? { message: outcome.message } : null)),
  };
}

/**
 * A server over the database given, which asks for the token given.
 *
 * @param database - the D1 database every statement runs on: the test's own, emptied before it
 */
export function fakeLibsqlOverD1(database: D1Database, token: string): FakeLibsqlOverD1 {
  const ranSoFar: string[] = [];

  return {
    ran: ranSoFar,
    async fetch(request) {
      if (request.method !== "POST" || new URL(request.url).pathname !== ROUTE) return new Response(null, { status: 404 });
      if (request.headers.get("authorization") !== `Bearer ${token}`) return new Response("Unauthorized", { status: 401 });

      const body = (await request.json()) as { readonly requests: readonly StreamRequest[] };
      const results: unknown[] = [];
      for (const streamRequest of body.requests) {
        if (streamRequest.type === "batch") results.push({ type: "ok", response: { type: "batch", result: await batched(database, streamRequest.batch.steps, ranSoFar) } });
        else results.push({ type: "ok", response: { type: "close" } });
      }

      return Response.json({ baton: null, base_url: null, results });
    },
  };
}
