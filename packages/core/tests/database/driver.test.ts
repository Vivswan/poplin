import { describe, expect, test } from "bun:test";

import { type BatchOptions, readBatch, secondsToNextDay, type SqlDriver, type Statement } from "../../src/database/driver";
import { HOST_QUERY_BUDGET } from "../../src/records/call-budget";

/** What a statement answers on the driver below. */
const ONE_ROW = { rows: [{ n: 1 }], changes: 0 };

/** One batch as the driver below was asked for it. */
interface Asked {
  readonly statements: readonly Statement[];
  readonly options: BatchOptions | undefined;
}

/** A driver that keeps every batch it is asked for and answers one row a statement. */
function askedDriver(): { readonly driver: SqlDriver; readonly batches: Asked[] } {
  const batches: Asked[] = [];
  const driver: SqlDriver = {
    budget: HOST_QUERY_BUDGET,
    batch: async (statements, options) => {
      batches.push({ statements, options });

      return statements.map(() => ONE_ROW);
    },
  };

  return { driver, batches };
}

describe("readBatch", () => {
  // Drift: a read sent without the mark takes a libSQL server's write lock on every call. The builder writes its SELECT in lowercase, and one read opens with a line break: refused, each would fail the first screen that asks.
  test("a batch of statements that read goes to the driver marked read-only, whatever the case of the SELECT and the blank ahead of it, and answers what the driver answered", async () => {
    const { driver, batches } = askedDriver();
    const reads: Statement[] = [
      { sql: "SELECT 1", params: [] },
      { sql: 'select "id" from "sites" where "sites"."id" = ?', params: ["a"] },
      { sql: "SELECT day FROM (WITH RECURSIVE open(day) AS (SELECT 1) SELECT day FROM open)", params: [] },
      { sql: "\n  SELECT 2", params: [] },
    ];

    expect([await readBatch(driver, reads), batches]).toEqual([reads.map(() => ONE_ROW), [{ statements: reads, options: { readOnly: true } }]]);
  });

  // Drift: a write under the mark would run on a libSQL server inside a DEFERRED transaction, take the write lock late, and be refused as busy where another transaction wrote meanwhile.
  // The server cannot be asked to refuse it: core refuses it before any of the batch is sent. A WITH opens a write as well as a read (lang_with.html of SQLite), so one is refused whatever follows it.
  test.each([
    "INSERT INTO notes (id) VALUES (1)",
    "UPDATE notes SET id = 2",
    "DELETE FROM notes",
    "WITH chosen(id) AS (VALUES (1)) DELETE FROM notes WHERE id IN (SELECT id FROM chosen) RETURNING id",
    "WITH RECURSIVE open(day) AS (SELECT 1) SELECT day FROM open",
    "CREATE TABLE notes (id INTEGER)",
    "PRAGMA foreign_keys = ON",
  ])(
    "a read-only batch holding %s is refused with the statement named, and the driver is not asked",
    async (sql) => {
      const { driver, batches } = askedDriver();

      await expect(readBatch(driver, [{ sql: "SELECT 1", params: [] }, { sql: `${sql}\n  -- more`, params: [] }])).rejects.toThrow(`a read-only batch holds a statement that is no SELECT: ${sql}`);
      expect(batches).toEqual([]);
    },
  );
});

describe("secondsToNextDay", () => {
  // Drift: a day's allowance begins anew at midnight UTC whatever the clock of the machine says; a wait counted in local time, or one of zero seconds, would send a caller back too early.
  test.each([
    ["the first millisecond of a day", "2026-11-14T00:00:00.000Z", 86_400],
    ["an hour before midnight", "2026-11-14T23:00:00.000Z", 3600],
    ["half a second before midnight", "2026-11-14T23:59:59.500Z", 1],
    ["the last millisecond of a year", "2026-12-31T23:59:59.999Z", 1],
  ])("%s is %s: %d seconds to go", (_name, moment, seconds) => {
    expect(secondsToNextDay(Date.parse(moment))).toBe(seconds);
  });
});
