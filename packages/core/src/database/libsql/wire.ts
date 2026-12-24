// What goes over the wire to a libSQL server and back: the JSON of Hrana over HTTP, as docs/HRANA_3_SPEC.md of the libsql repository writes it.
//
//   a value       {"type": "integer", "value": "42"}, a string of digits so none is lost on the way; {"type": "float", "value": 1.5}; {"type": "text", "value": "..."}; {"type": "null"}
//   a statement   {"sql": "...", "args": [...]}, the values of ?1, ?2, ... in order
//   a step        a statement under a condition: that a step before it ran, or that the stream is outside a transaction, and "not" and "and" of those
//   an answer     one result per request of the pipeline: "ok" with the response, or "error" with the server's words
//
// A step's result and its error come as two lists with one slot each per step; here they become one outcome per step: ran, failed, or skipped.
// A blob is no value a column of poplin holds, so an answer that carries one is refused.

import * as v from "valibot";

import type { SqlValue, Statement, StatementResult } from "../driver";

/** The digits of a 64-bit integer as the spec writes them. */
const DIGITS = /^-?\d+$/;

/** A value as the spec writes it, but a blob. */
const VALUE = v.variant("type", [
  v.object({ type: v.literal("null") }),
  v.object({ type: v.literal("integer"), value: v.pipe(v.string(), v.regex(DIGITS)) }),
  v.object({ type: v.literal("float"), value: v.number() }),
  v.object({ type: v.literal("text"), value: v.string() }),
]);

/** A column of a result. Core reads every column by its name, so one with none, which the spec allows, is refused. */
const COLUMN = v.object({ name: v.string() });

/** What a statement gave: its columns, its rows as lists of values in the columns' order, and how many rows it changed. */
const STATEMENT_RESULT = v.object({ cols: v.array(COLUMN), rows: v.array(v.array(VALUE)), affected_row_count: v.number() });

/** A failure in the server's words. */
const FAILURE = v.object({ message: v.string() });

/** What a batch gave: one slot per step in each list; a step that ran fills the first, one that failed the second, one that was skipped neither. */
const BATCH_RESULT = v.object({ step_results: v.array(v.nullable(STATEMENT_RESULT)), step_errors: v.array(v.nullable(FAILURE)) });

/** The result of the batch request: the batch ran, or the server names why it did not. */
const RESULT = v.variant("type", [
  v.object({ type: v.literal("ok"), response: v.object({ type: v.literal("batch"), result: BATCH_RESULT }) }),
  v.object({ type: v.literal("error"), error: FAILURE }),
]);

/** The answer to a pipeline: the batch's result first, the close's after it. */
const ANSWER = v.object({ results: v.tupleWithRest([RESULT], v.unknown()) });

/** A value as the wire carries it. */
export type WireValue = v.InferOutput<typeof VALUE>;

/** One statement as the wire carries it: its text, and the values of `?1`, `?2`, ... in order. */
export interface WireStatement {
  readonly sql: string;
  readonly args: readonly WireValue[];
}

/** What a step runs under: that the step at an index ran, that the stream is outside a transaction, and `not` and `and` of those. */
export type Condition =
  | { readonly type: "ok"; readonly step: number }
  | { readonly type: "not"; readonly cond: Condition }
  | { readonly type: "and"; readonly conds: readonly Condition[] }
  | { readonly type: "is_autocommit" };

/** One step of a batch: a statement, run only while its condition holds; a step with none always runs. */
export interface Step {
  readonly condition?: Condition;
  readonly stmt: WireStatement;
}

/** One request to the pipeline: a batch of steps, then the close of the stream the server opened for it. */
export interface Pipeline {
  readonly baton: null;
  readonly requests: readonly [{ readonly type: "batch"; readonly batch: { readonly steps: readonly Step[] } }, { readonly type: "close" }];
}

/** What became of one step: it ran, it failed in the server's words, or its condition did not hold and it was skipped. */
export type Outcome = { readonly kind: "ran"; readonly result: StatementResult } | { readonly kind: "failed"; readonly message: string } | { readonly kind: "skipped" };

/** What the server answered to the batch: the outcome of each step, or why it ran none. */
export type BatchAnswer = { readonly ran: true; readonly steps: readonly Outcome[] } | { readonly ran: false; readonly message: string };

type Column = v.InferOutput<typeof COLUMN>;

type WireStatementResult = v.InferOutput<typeof STATEMENT_RESULT>;

type Failure = v.InferOutput<typeof FAILURE>;

/** Refuse an answer where it is read, with what was wrong named. */
function refuse(what: string): never {
  throw new Error(`the database answered in a shape the driver does not read: ${what}`);
}

/**
 * A value as the wire carries it.
 *
 * @returns a whole number as an integer and any other as a float, so that each is stored as it was bound; a whole number past 2^53 goes as a float, since its digits are not all its own
 */
export function toWire(value: SqlValue): WireValue {
  if (value === null) return { type: "null" };
  if (typeof value === "string") return { type: "text", value };
  if (Number.isSafeInteger(value)) return { type: "integer", value: String(value) };

  return { type: "float", value };
}

/** A statement as the wire carries it. */
export function toWireStatement(statement: Statement): WireStatement {
  return { sql: statement.sql, args: statement.params.map(toWire) };
}

/**
 * A value as it was stored, from the wire.
 *
 * @returns an integer's digits as a number, as every driver of core answers one
 */
export function fromWire(value: WireValue): SqlValue {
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

/** A row as a record keyed by its columns, in order; a later column of the same name wins, as it does in every driver of core. */
function recordOf(cols: readonly Column[], row: readonly WireValue[]): Readonly<Record<string, unknown>> {
  if (row.length > cols.length) refuse(`a row of ${row.length} values under ${cols.length} columns`);

  const record: Record<string, unknown> = {};
  for (const [at, col] of cols.entries()) {
    const value = row[at];
    if (value === undefined) refuse(`a row of ${row.length} values under ${cols.length} columns`);

    record[col.name] = fromWire(value);
  }

  return record;
}

/** A statement's result as core reads one. */
function resultOf(result: WireStatementResult): StatementResult {
  return { rows: result.rows.map((row) => recordOf(result.cols, row)), changes: result.affected_row_count };
}

/** What became of one step, from its two slots; a slot missing, or both filled, is no step the spec describes. */
function outcomeOf(result: WireStatementResult | null, error: Failure | null | undefined): Outcome {
  if (error === undefined || (result !== null && error !== null)) refuse("a step whose result and error are not paired");
  if (result !== null) return { kind: "ran", result: resultOf(result) };
  if (error !== null) return { kind: "failed", message: error.message };

  return { kind: "skipped" };
}

/**
 * Read the server's answer to a pipeline that sent one batch.
 *
 * @param json - the body of the answer, as JSON gave it
 * @throws {Error} the answer has another shape than the spec describes, with what was wrong named
 */
export function readAnswer(json: unknown): BatchAnswer {
  const parsed = v.safeParse(ANSWER, json);
  if (!parsed.success) refuse(v.summarize(parsed.issues));

  const [first] = parsed.output.results;
  if (first.type === "error") return { ran: false, message: first.error.message };

  const { step_results, step_errors } = first.response.result;
  if (step_results.length !== step_errors.length) refuse(`${step_results.length} step results beside ${step_errors.length} step errors`);

  return { ran: true, steps: step_results.map((result, at) => outcomeOf(result, step_errors[at])) };
}
