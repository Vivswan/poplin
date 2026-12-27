// The views' part of the database: the requests and page views a day counts, by site and for all sites together.
// The slice of `Database` that `methods.ts` beside this file implements, with the records its calls take and give; `../database.ts` joins the slices.

import type { CountedViews, SiteViews } from "../../records/views";
import type { SiteId } from "../../sites/ids";

/** The requests one UTC day has counted. */
export interface RequestCounts {
  /** The requests of the one site asked about. */
  readonly site: number;

  /** The requests of all sites together. */
  readonly all: number;
}

/** Rows of the database: how many it read, and how many it wrote. */
export interface RowsUsed {
  readonly read: number;
  readonly written: number;
}

/** What one UTC day has counted for all sites together: the requests, and the rows the database read and wrote as far as they were counted. */
export interface DayUse {
  readonly requests: number;
  readonly rows: RowsUsed;
}

/** Requests to add to a day's counts. */
export interface CountedRequests {
  /** The UTC date, such as `2026-11-13`. */
  readonly day: string;

  /** The site that answered them. */
  readonly site: SiteId;

  /** How many: a whole number of at least 1. */
  readonly requests: number;

  /** How many of them opened a page: a whole number from 0 to `requests`, and 0 when left out. */
  readonly views?: number;

  /** The rows the database read and wrote since they were last added to a day: whole numbers from 0, and none when left out. They are added to the day of all sites alone. */
  readonly rows?: RowsUsed;
}

/** The views' part of `Database`, as `views/methods.ts` implements it. */
export interface ViewDatabase {
  /**
   * Add requests, and the page views among them, to a day's count of one site and of all sites together. No audit entry is written.
   *
   * @returns both request counts after the addition
   * @throws {RangeError} `day` is not a date such as `2026-11-13`, `requests` is not a whole number of at least 1, `views` is not a whole number from 0 to `requests`, or a count of `rows` is not a whole number from 0
   */
  addRequests(counted: CountedRequests): Promise<RequestCounts>;

  /**
   * What a day has counted for all sites together, 0 where nothing was counted. It is one query.
   *
   * @param day - a UTC date, such as `2026-11-13`
   * @throws {RangeError} `day` is not such a date
   */
  readDayUse(day: string): Promise<DayUse>;

  /**
   * A day's counts so far, 0 where nothing was counted.
   *
   * @param day - a UTC date, such as `2026-11-13`
   * @param site - the site whose own count is read; without it only `all` is read, and `site` is 0
   * @throws {RangeError} `day` is not such a date
   */
  readRequests(day: string, site?: SiteId): Promise<RequestCounts>;

  /**
   * The page views counted for some sites: on one day, and over that day and the six before it.
   *
   * @param sites - the sites to read, at most 100
   * @param day - a UTC date, such as `2026-11-13`
   * @returns the counts of every site asked for, 0 where nothing was counted
   * @throws {RangeError} `day` is not such a date, or more than 100 sites are asked for
   */
  readViews(sites: readonly SiteId[], day: string): Promise<ReadonlyMap<SiteId, SiteViews>>;

  /**
   * The page views counted day by day, for all sites together and for some sites. It is one query: the days `sweepRunOut` has summed are read a stretch a site, and the days not summed yet each by its key.
   *
   * @param sites - the sites to read beside all sites together, at most 50
   * @param day - the last day read, a UTC date such as `2026-11-13`
   * @param count - how many days are read, that day included: a whole number from 1 to 365
   * @returns a count for every day, 0 where nothing was counted
   * @throws {RangeError} `day` is not such a date, `count` is not such a number, or more than 50 sites are asked for
   */
  readDailyViews(sites: readonly SiteId[], day: string, count: number): Promise<CountedViews>;

  /**
   * The page views counted week by week, for all sites together and for some sites. The weeks end on `day`, so the first holds the days before the first whole week and may be shorter.
   * It is one query, and its cost goes by the weeks: a week is the difference of two of the sums `sweepRunOut` keeps, and only the days not summed yet are read one by one.
   *
   * @param sites - the sites to read beside all sites together, at most 50
   * @param day - the last day read, a UTC date such as `2026-11-13`
   * @param count - how many days are read, that day included: a whole number from 1 to 365
   * @returns a count for every week under the day it starts on, 0 where nothing was counted
   * @throws {RangeError} `day` is not such a date, `count` is not such a number, or more than 50 sites are asked for
   */
  readWeeklyViews(sites: readonly SiteId[], day: string, count: number): Promise<CountedViews>;
}
