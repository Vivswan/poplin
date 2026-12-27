// The database's methods over the day's request counts and the views of sites: the rung on `../audit/methods.ts`.

import { and, eq, sql as fragment } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { type CountedViews, daysUpTo, MOST_SITES_COMPARED, type SiteViews, viewDays, weeksUpTo } from "../../records/views";
import type { SiteId } from "../../sites/ids";
import { AuditMethods } from "../audit/methods";
import { readBatch, type Statement } from "../driver";
import { MOST_SITES_ASKED, requireCount, requireDay } from "../methods";
import { requestCounts } from "../schema";
import { BUILD, bare, built, written } from "../statements";
import type { CountedRequests, DayUse, RequestCounts, RowsUsed, ViewDatabase } from "./database";
import { ALL_SITES, dailyViewsAsked, dailyViewsIn, requestsIn, requestsOf, weeklyViewsAsked, weeklyViewsIn } from "./statements";

/** The `request_counts` table as `c`, joined to the days and the sites a read of views names. */
const A_COUNT = alias(requestCounts, "c");

/** No rows of the database: what a site's own count holds, and a count that names none. */
const NO_ROWS: RowsUsed = { read: 0, written: 0 };

/** More requests on a day for a site, some of them page views, with the rows the database used, and the count of requests after them. */
function addRequests(counted: { readonly day: string; readonly site: string; readonly requests: number; readonly views: number; readonly rows: RowsUsed }): Statement {
  const { day, site, requests, views, rows } = counted;
  const added = {
    requests: fragment`${bare(requestCounts.requests)} + excluded.${bare(requestCounts.requests)}`,
    views: fragment`${bare(requestCounts.views)} + excluded.${bare(requestCounts.views)}`,
    rows_read: fragment`${bare(requestCounts.rows_read)} + excluded.${bare(requestCounts.rows_read)}`,
    rows_written: fragment`${bare(requestCounts.rows_written)} + excluded.${bare(requestCounts.rows_written)}`,
  };
  const row = { day, site, requests, views, rows_read: rows.read, rows_written: rows.written };
  const counts = BUILD.insert(requestCounts).values(row).onConflictDoUpdate({ target: [requestCounts.day, requestCounts.site], set: added });

  return built(counts.returning({ requests: requestCounts.requests }));
}

/** The methods over the day's request counts and the views of sites. */
export class ViewMethods extends AuditMethods implements ViewDatabase {
  async addRequests(counted: CountedRequests): Promise<RequestCounts> {
    requireDay(counted.day);
    if (!Number.isSafeInteger(counted.requests) || counted.requests < 1) throw new RangeError(`requests are counted in whole numbers from 1, not ${counted.requests}`);

    const views = counted.views ?? 0;
    if (!Number.isSafeInteger(views) || views < 0 || views > counted.requests) throw new RangeError(`views are counted in whole numbers from 0 to the requests, not ${views}`);

    const rows = counted.rows ?? NO_ROWS;
    requireCount("the rows read", rows.read);
    requireCount("the rows written", rows.written);

    const [site, all] = await this.driver.batch([
      addRequests({ day: counted.day, site: counted.site, requests: counted.requests, views, rows: NO_ROWS }),
      addRequests({ day: counted.day, site: ALL_SITES, requests: counted.requests, views, rows }),
    ]);

    return { site: requestsIn(site), all: requestsIn(all) };
  }

  async readViews(sites: readonly SiteId[], day: string): Promise<ReadonlyMap<SiteId, SiteViews>> {
    requireDay(day);
    if (sites.length > MOST_SITES_ASKED) throw new RangeError(`the views of at most ${MOST_SITES_ASKED} sites are read at once, not of ${sites.length}`);

    const views = new Map<SiteId, SiteViews>(sites.map((site) => [site, { today: 0, week: 0 }]));
    if (sites.length === 0) return views;

    // A site named twice is read once: its rows would be summed once for each naming.
    // Every row is found by its key: each site named is joined to each day of the week.
    const named = fragment`json_each(${JSON.stringify([...views.keys()])}) AS s CROSS JOIN json_each(${JSON.stringify(viewDays(day))}) AS d`;
    const sums = fragment`${A_COUNT.site} AS site, SUM(${A_COUNT.views}) AS week, SUM(CASE WHEN ${A_COUNT.day} = ${day} THEN ${A_COUNT.views} ELSE 0 END) AS today`;
    const counted = fragment`SELECT ${sums} FROM ${named} JOIN ${requestCounts} AS ${A_COUNT} ON ${A_COUNT.day} = d.value AND ${A_COUNT.site} = s.value GROUP BY ${A_COUNT.site}`;
    const [read] = await readBatch(this.driver, [written(counted)]);
    for (const row of read?.rows ?? []) views.set(row.site as SiteId, { today: Number(row.today), week: Number(row.week) });

    return views;
  }

  async readDailyViews(sites: readonly SiteId[], day: string, count: number): Promise<CountedViews> {
    requireDay(day);
    if (sites.length > MOST_SITES_COMPARED) throw new RangeError(`the views of at most ${MOST_SITES_COMPARED} sites are read day by day at once, not of ${sites.length}`);

    const days = daysUpTo(day, count);
    // A site named twice is read once.
    const asked = [...new Set(sites)];

    return dailyViewsIn(await readBatch(this.driver, [...dailyViewsAsked([ALL_SITES, ...asked], days)]), sites, days);
  }

  async readWeeklyViews(sites: readonly SiteId[], day: string, count: number): Promise<CountedViews> {
    requireDay(day);
    if (sites.length > MOST_SITES_COMPARED) throw new RangeError(`the views of at most ${MOST_SITES_COMPARED} sites are read week by week at once, not of ${sites.length}`);

    const weeks = weeksUpTo(day, count);
    // A site named twice is read once.
    const asked = [...new Set(sites)];

    return weeklyViewsIn(await readBatch(this.driver, [...weeklyViewsAsked([ALL_SITES, ...asked], weeks)]), sites, weeks);
  }

  async readDayUse(day: string): Promise<DayUse> {
    requireDay(day);
    const columns = { requests: requestCounts.requests, rows_read: requestCounts.rows_read, rows_written: requestCounts.rows_written };
    const [read] = await readBatch(this.driver, [built(BUILD.select(columns).from(requestCounts).where(and(eq(requestCounts.day, day), eq(requestCounts.site, ALL_SITES))))]);
    const row = read?.rows[0];

    return { requests: Number(row?.requests ?? 0), rows: { read: Number(row?.rows_read ?? 0), written: Number(row?.rows_written ?? 0) } };
  }

  async readRequests(day: string, site?: SiteId): Promise<RequestCounts> {
    requireDay(day);
    const ofSite = site === undefined ? [] : [requestsOf(day, site)];
    const read = await readBatch(this.driver, [requestsOf(day, ALL_SITES), ...ofSite]);

    return { site: requestsIn(read[1]), all: requestsIn(read[0]) };
  }
}
