// A libSQL server's HTTP API, the part of it no runtime owns: the pipeline of docs/HRANA_3_SPEC.md of the libsql repository, as far as core's driver sends it, answered on streams a runtime opens.
// Two fakes serve it: core's over bun's SQLite (fake-libsql.ts beside this file), and one in a runtime without bun's SQLite, where each statement runs on the database that runtime has.
// It shares no code with the driver under test, and it checks the shape of what that driver sends, the subset of the spec it uses: a driver that drifts from that shape is refused here.
// Bounds the driver's own types keep are not checked: a step's index is any number here where the spec says a uint32, so an `ok` of an index no step has reads as not ran, and an integer's digits are checked, not their fit in 64 bits.
//
//   the route     POST /v3/pipeline with the bearer token the server was made with; another path answers 404, another token or none 401
//   a request     execute, batch, close; a body of any other shape answers 400, in sqld's words
//   a batch       steps in order, each under its condition: ok, not, and, is_autocommit, the ones a driver sends; a failed step answers its error in its place, and the steps after it go on
//   the stream    one the runtime opens for the pipeline; the close request drops the transaction it left open, and the stream ends with the pipeline
//   the turns     a step yields a microtask, which lets another pipeline advance a step, so two sent together run a step each in turn. The order is the fake's, so a test can see two streams overlap.
//
// It answers in shapes of its own that a driver must not lean on: the runtime's own error words and codes, no rowid of the last insert, no rows read or written, no baton.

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

/** A value as the spec writes it. */
export type Value = v.InferOutput<typeof VALUE>;

/** A statement as the wire carries it: its text, and the values of its positional parameters. */
export type WireStatement = v.InferOutput<typeof STATEMENT>;

type Condition = { type: "ok"; step: number } | { type: "not"; cond: Condition } | { type: "and"; conds: Condition[] } | { type: "is_autocommit" };

type Step = v.InferOutput<typeof STEP>;

type StreamRequest = v.InferOutput<typeof REQUEST>;

/** What a statement gave, as the spec writes it. */
export interface StatementResult {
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

/** What became of a statement that was run: its result, or its failure in the runtime's words. */
export type Attempted = Exclude<Outcome, { kind: "skipped" }>;

/** One stream of the server, as the runtime that holds the database runs it: what a pipeline's requests are answered on. */
export interface Stream {
  /** Whether the stream is inside a transaction: what `is_autocommit` reads. */
  readonly inTransaction: () => boolean;

  /** Run one statement whose condition held: its result, or its failure in the runtime's words. */
  readonly run: (statement: WireStatement) => Promise<Attempted>;

  /** Drop the transaction the stream left open, if any: what the close request asks. */
  readonly rollBack: () => void;

  /** End the stream with its pipeline, whatever it holds. */
  readonly end: () => void;
}

/** Whether a condition holds over what became of the steps so far; a step not yet run did not run. */
function holds(condition: Condition, outcomes: readonly Outcome[], stream: Stream): boolean {
  switch (condition.type) {
    case "ok":
      return outcomes[condition.step]?.kind === "ran";
    case "not":
      return !holds(condition.cond, outcomes, stream);
    case "and":
      return condition.conds.every((cond) => holds(cond, outcomes, stream));
    case "is_autocommit":
      return !stream.inTransaction();
  }
}

/** The steps of a batch in order, each run while its condition holds, answered in the spec's two lists. */
async function batched(stream: Stream, steps: readonly Step[]): Promise<{ step_results: (StatementResult | null)[]; step_errors: (Failure | null)[] }> {
  const outcomes: Outcome[] = [];
  for (const step of steps) {
    // A microtask a step, which lets another pipeline advance a step.
    await Promise.resolve();
    const due = step.condition === null || step.condition === undefined || holds(step.condition, outcomes, stream);
    outcomes.push(due ? await stream.run(step.stmt) : { kind: "skipped" });
  }

  return {
    step_results: outcomes.map((outcome) => (outcome.kind === "ran" ? outcome.result : null)),
    step_errors: outcomes.map((outcome) => (outcome.kind === "failed" ? outcome.error : null)),
  };
}

/** One request of the pipeline answered: its response, or the failure of an execute. */
async function answered(stream: Stream, request: StreamRequest): Promise<unknown> {
  if (request.type === "execute") {
    const outcome = await stream.run(request.stmt);
    if (outcome.kind === "failed") return { type: "error", error: outcome.error };

    return { type: "ok", response: { type: "execute", result: outcome.result } };
  }

  if (request.type === "batch") return { type: "ok", response: { type: "batch", result: await batched(stream, request.batch.steps) } };

  stream.rollBack();

  return { type: "ok", response: { type: "close" } };
}

/**
 * A libSQL server's pipeline on the streams a runtime opens: the `fetch` a driver reaches it through.
 *
 * @param token - the bearer the server asks for; absent for one that asks for none
 * @param open - a stream of the runtime's for one pipeline, opened once its body is read and ended once its requests are answered
 */
export function hranaPipeline(token: string | undefined, open: () => Stream): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method !== "POST" || new URL(request.url).pathname !== ROUTE) return new Response("not found", { status: 404 });
    if (token !== undefined && request.headers.get("authorization") !== `Bearer ${token}`) return new Response("Unauthorized", { status: 401 });

    const body = v.safeParse(PIPELINE, await request.json().catch(() => undefined));
    if (!body.success) return new Response("Cannot deserialize client message from JSON", { status: 400 });

    const stream = open();
    const results: unknown[] = [];
    try {
      for (const streamRequest of body.output.requests) results.push(await answered(stream, streamRequest));
    } finally {
      stream.end();
    }

    return Response.json({ baton: null, base_url: null, results });
  };
}
