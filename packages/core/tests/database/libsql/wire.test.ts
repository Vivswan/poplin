// The writing of a value and the reading of an answer, held to the spec's own examples rather than to the fake, which could agree with the driver on a wrong one.

import { describe, expect, test } from "bun:test";

import type { SqlValue } from "../../../src/database/driver";
import { fromWire, readAnswer, toWire, type WireValue } from "../../../src/database/libsql/wire";

/** Each kind of value core binds, beside its writing on the wire. */
const VALUES: readonly (readonly [name: string, value: SqlValue, wire: WireValue])[] = [
  ["null", null, { type: "null" }],
  ["a text", "Turso", { type: "text", value: "Turso" }],
  ["a text of digits", "42", { type: "text", value: "42" }],
  ["a whole number", 42, { type: "integer", value: "42" }],
  ["a negative whole number", -7, { type: "integer", value: "-7" }],
  ["a number with a fraction", 1.5, { type: "float", value: 1.5 }],
  ["a whole number past 2^53, which the integer's digits cannot carry whole", 1e21, { type: "float", value: 1e21 }],
];

/** A statement's result as sqld 0.24 writes one, with the fields the driver does not read beside the ones it does. */
const FIRST_ROW = {
  cols: [
    { name: "id", decltype: "INTEGER" },
    { name: "text", decltype: null },
  ],
  rows: [[{ type: "integer", value: "1" }, { type: "text", value: "first" }]],
  affected_row_count: 0,
  last_insert_rowid: null,
  replication_index: null,
  rows_read: 1,
  rows_written: 0,
};

/** An answer to a pipeline of one batch and its close, with the batch's step results given. */
function answerWith(result: unknown): unknown {
  return { baton: null, base_url: null, results: [{ type: "ok", response: { type: "batch", result } }, { type: "ok", response: { type: "close" } }] };
}

describe("the wire", () => {
  // Drift: the spec carries an integer as a string of digits so none is lost, and a float as a number; a whole number sent as a float would be stored as REAL, a digit string read as text,
  // and a whole number past 2^53 written as digits is "1e+21", which the server refuses whole.
  test.each(VALUES)("%s goes as the spec writes it, and comes back as it went", (_name, value, wire) => {
    expect([toWire(value), fromWire(wire)]).toEqual([wire, value]);
  });

  // Drift: a step's result and error come as two lists; a failed step read from the wrong list would answer a statement that never ran, and a skipped one would be read as failed with no words.
  test("an answer's steps come back as ran, failed, or skipped, with the rows as records and the changes beside them", () => {
    const steps = { step_results: [FIRST_ROW, null, null], step_errors: [null, { message: "SQLite error: UNIQUE constraint failed: notes.id", code: "SQLITE_CONSTRAINT" }, null] };

    expect(readAnswer(answerWith(steps))).toEqual({
      ran: true,
      steps: [{ kind: "ran", result: { rows: [{ id: 1, text: "first" }], changes: 0 } }, { kind: "failed", message: "SQLite error: UNIQUE constraint failed: notes.id" }, { kind: "skipped" }],
    });
  });

  // Drift: an answer the driver does not read must stop at the boundary with what was wrong named, and never reach a row as `undefined` or a value of another kind.
  test.each([
    ["a blob among the values", answerWith({ step_results: [{ ...FIRST_ROW, rows: [[{ type: "blob", base64: "AQI=" }, { type: "text", value: "first" }]] }], step_errors: [null] })],
    ["an integer that is no string of digits", answerWith({ step_results: [{ ...FIRST_ROW, rows: [[{ type: "integer", value: "12ab" }, { type: "text", value: "first" }]] }], step_errors: [null] })],
    ["a column with no name", answerWith({ step_results: [{ ...FIRST_ROW, cols: [{ name: null }, { name: "text" }] }], step_errors: [null] })],
    ["a row shorter than its columns", answerWith({ step_results: [{ ...FIRST_ROW, rows: [[{ type: "integer", value: "1" }]] }], step_errors: [null] })],
    ["a step with both a result and an error", answerWith({ step_results: [FIRST_ROW], step_errors: [{ message: "failed all the same" }] })],
    ["more errors than results", answerWith({ step_results: [FIRST_ROW], step_errors: [null, null] })],
    ["a response to another kind of request", { results: [{ type: "ok", response: { type: "execute", result: FIRST_ROW } }] }],
    ["no results at all", { results: [] }],
    ["no JSON object at all", "not found"],
  ])("an answer with %s is refused, named", (_name, answer) => {
    expect(() => readAnswer(answer)).toThrow(/^the database answered in a shape the driver does not read: /);
  });
});
