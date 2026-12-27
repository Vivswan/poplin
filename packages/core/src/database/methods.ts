// What every concern's methods stand on: the driver their batches run on, the minting of a site's id, the budget the driver declares, and the bounds every rung keeps.
// `sql-database.ts` builds the database from one `methods.ts` per concern (sites, uploads, logins, upkeep, audit, views), each a rung on the one before it.

import type { QueryBudget } from "../records/call-budget";
import { mintSiteId, type SiteId } from "../sites/ids";
import type { SqlDriver, StatementResult } from "./driver";

/** How many ids are tried for one site before giving up; an id is about 62 random bits, so a second try is already a rare event. */
export const MINT_ATTEMPTS = 5;

/** The most rows one page of a listing holds. */
export const MAX_PAGE = 100;

/** The form of a day: a date such as `2026-11-13`, which sorts as text in the order of time. */
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The most sites one read of names or of views takes: a page of a listing or of the log. */
export const MOST_SITES_ASKED = 100;

export function requirePage(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE) throw new RangeError(`a page holds 1 to ${MAX_PAGE} rows, not ${limit}`);
}

export function requireCount(what: string, count: number): void {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError(`${what} is a whole number from 0 up, not ${count}`);
}

export function changed(result: StatementResult | undefined): boolean {
  return (result?.changes ?? 0) > 0;
}

export function requireDay(day: string): void {
  if (!DAY_PATTERN.test(day)) throw new RangeError(`a day is a date such as 2026-11-13, not ${JSON.stringify(day)}`);
}

/** The bottom rung: what every concern's methods hold of the database they run on. */
export class Methods {
  /** The most queries one request or one scheduled run may make, and the pool they draw on, as the driver declares them. */
  readonly budget: QueryBudget;

  /** The driver every rung's batches run on. */
  readonly #driver: SqlDriver;

  /** Makes a candidate site id; the default draws 12 random base36 characters. */
  readonly #mintId: () => SiteId;

  /**
   * @param driver - a database already at the current schema version
   * @param mintId - makes a candidate site id; the default draws 12 random base36 characters
   */
  constructor(driver: SqlDriver, mintId: () => SiteId = mintSiteId) {
    this.budget = driver.budget;
    this.#driver = driver;
    this.#mintId = mintId;
  }

  /** A getter and no field, so an instance's own keys stay `budget` alone, as before the rungs. */
  protected get driver(): SqlDriver {
    return this.#driver;
  }

  /** A getter, as `driver` is, for the same reason. */
  protected get mintId(): () => SiteId {
    return this.#mintId;
  }
}
