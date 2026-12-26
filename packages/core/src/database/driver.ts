// The one thing core asks of a SQLite database: run statements, in order, as one atomic unit, say so when its day of free use is over, and say what its host lets one piece of work ask of it.
// Every SQL text lives in core; a driver only carries it.
//
// A batch that only reads says so, through `readBatch`: a server that gives each transaction a connection then takes no write lock for it, and two page lookups at once take no turns.

import type { QueryBudget } from "../records/call-budget";

/** The milliseconds of one day. */
const DAY_MS = 86_400_000;

/** The milliseconds of one second. */
const SECOND_MS = 1000;

/** The first word of a statement that reads: a `SELECT`. A `WITH` opens a `DELETE`, an `UPDATE`, or an `INSERT` as well as a `SELECT`, so a read of core keeps its common table expression inside a subquery. */
const READS = /^\s*select\b/i;

/** A value SQLite stores, as a parameter is bound. */
export type SqlValue = string | number | null;

/** One SQL statement and the values of its `?1`, `?2`, ... parameters, in that order. */
export interface Statement {
  readonly sql: string;
  readonly params: readonly SqlValue[];
}

/** What one statement gave: the rows a `SELECT` returned, and how many rows an `INSERT`, `UPDATE`, or `DELETE` changed (0 for a `SELECT`). */
export interface StatementResult {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly changes: number;
}

/** What a caller says of a batch beside its statements. */
export interface BatchOptions {
  /** Every statement only reads, which `readBatch` has checked: a driver may run the batch without the database's write lock. A driver that has no such mode ignores it. */
  readonly readOnly?: true;
}

/** A SQLite database with foreign keys enforced. */
export interface SqlDriver {
  /** The most queries one request or one scheduled run may make, and the pool they draw on: the host's own for a database bound to the instance, the outside's for one reached by fetch. */
  readonly budget: QueryBudget;

  /**
   * Run statements in order as one transaction: every one takes effect, or none does.
   *
   * @returns one result per statement, in order
   * @throws {AllowanceSpent} the day's free allowance of the database is used up
   * @throws {Error} a statement failed, by a constraint or otherwise; nothing of the batch was kept
   */
  batch(statements: readonly Statement[], options?: BatchOptions): Promise<readonly StatementResult[]>;
}

/**
 * What a driver throws once the day's free allowance of its database is used up. Nothing of the batch was kept, and the same batch works again from the next midnight UTC.
 *
 * `spent` says which allowance ran out: with `writing` spent the database still answers a batch that changes nothing.
 */
export class AllowanceSpent extends Error {
  readonly spent: "reading" | "writing";

  constructor(spent: "reading" | "writing", options?: ErrorOptions) {
    super(`the day's free allowance of the database for ${spent} is used up`, options);
    this.name = "AllowanceSpent";
    this.spent = spent;
  }
}

/**
 * Run statements that only read as one read-only batch, which the driver may run without the database's write lock.
 *
 * @returns one result per statement, in order, as `batch` gives them
 * @throws {Error} a statement does not begin with `SELECT`, before the driver is asked: a write under the mark would take the write lock late on a server, and be refused as busy where another transaction wrote meanwhile
 */
export async function readBatch(driver: SqlDriver, statements: readonly Statement[]): Promise<readonly StatementResult[]> {
  // Async, so the refusal is the promise's rejection, where every caller catches a batch's failure.
  const writing = statements.find((statement) => !READS.test(statement.sql));
  if (writing !== undefined) throw new Error(`a read-only batch holds a statement that is no SELECT: ${writing.sql.trim().split("\n")[0]}`);

  return driver.batch(statements, { readOnly: true });
}

/**
 * Count the seconds to the next midnight UTC, when a day's allowance begins anew.
 *
 * @param now - the clock, in milliseconds since the epoch
 * @returns whole seconds, at least one: what a `Retry-After` header takes
 */
export function secondsToNextDay(now: number): number {
  return Math.max(1, Math.ceil((DAY_MS - (now % DAY_MS)) / SECOND_MS));
}
