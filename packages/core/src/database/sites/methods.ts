// The database's methods over sites and their kept versions: the rung on `../methods.ts`.

import { and, asc, eq, sql as fragment, gt, inArray, isNull, lte, or, type SQL } from "drizzle-orm";
import * as v from "valibot";

import type { TokenId } from "../../auth/tokens";
import type { PublicName } from "../../names/names";
import { SITE_ID } from "../../records/fields";
import { SITE_DETAILS, SITE_FOLDER, type Site, type SiteAccess, type SiteFolder, siteFromRow } from "../../records/site";
import { type Totals, totalsFromRow } from "../../records/sizes";
import { dayOf, daysUpTo, KEPT_DAYS } from "../../records/views";
import type { SiteId } from "../../sites/ids";
import type { Done, Refused, Signed, Unchanged } from "../database";
import { readBatch, type Statement, type StatementResult } from "../driver";
import { READ_SETTINGS, READ_VISITOR_KEY, settingsIn, visitorKeyIn } from "../logins/statements";
import { changed, MAX_PAGE, Methods, MINT_ATTEMPTS, MOST_SITES_ASKED, requireDay, requirePage } from "../methods";
import { audit, earlierIds, leftovers, requestCounts, sites, totals } from "../schema";
import { AUDIT_COLUMNS, BUILD, built, CHANGED, insertFrom, written } from "../statements";
import { ALL_SITES, requestsIn, requestsOf, sumsMoved } from "../views/statements";
import type {
  Address,
  DueSites,
  ExportPage,
  LeftoversPage,
  Reserved,
  ServedAlso,
  ServedLookup,
  ServedSite,
  SettingsAndSite,
  ShownSite,
  ShownSitesPage,
  SiteDatabase,
  SiteDetails,
  SiteNamed,
  SiteNow,
  SitesPage,
  SitesQuery,
  SitesShown,
  Taken,
} from "./database";
import { servedIn } from "./served";
import {
  auditOfSite,
  done,
  isFree,
  keepEarlierId,
  LATER_FIELDS,
  LATER_SITE,
  moveLive,
  NAMED_FIELDS,
  NAMED_SITE,
  pageAsked,
  pageIn,
  pageWithBeside,
  publicNameOf,
  SHOWN_BESIDE,
  SITE_FIELDS,
  servedSite,
  setAccess,
  siteById,
  siteIn,
  sitesWhere,
  storedDetails,
  unreachable,
} from "./statements";

/** The two statements that move the live site with an id to the trash while a further condition holds for it: the move, and its audit entry. */
function trashing(holds: SQL | undefined, id: SiteId, signed: Signed): [move: Statement, entry: Statement] {
  return [built(BUILD.update(sites).set({ trashed_at: signed.at }).where(and(eq(sites.id, id), eq(sites.trashed, 0), holds))), auditOfSite(signed, "trash", id, {})];
}

/** The three statements that remove the site with an id for good while a condition holds for it: the read of it as it is, its audit entry, written while the site is still there to name, and the delete, only when the entry was. */
function deletion(holds: SQL | undefined, id: SiteId, signed: Signed): [before: Statement, entry: Statement, remove: Statement] {
  const entry = fragment`SELECT ${signed.at}, ${signed.by}, 'delete', ${sites.id}, ${sites.name}, '{}' FROM ${sites} WHERE ${holds}`;

  return [siteById(id), insertFrom(audit, AUDIT_COLUMNS, entry), built(BUILD.delete(sites).where(and(eq(sites.id, id), CHANGED)))];
}

/** One call names at most a page of sites or folders: each is a bound value of its statement, or a statement of its batch. */
function requireFew(named: readonly unknown[]): void {
  if (named.length > MAX_PAGE) throw new RangeError(`one call names at most ${MAX_PAGE} sites or folders, not ${named.length}`);
}

/**
 * The update of a live site's details that changes a row only where a detail differs, with the details as they were checked; `undefined` when no detail is asked.
 *
 * @param also - a further condition the site must meet
 * @throws {Error} a detail breaks its field rule
 */
function detailsUpdate(id: SiteId, details: SiteDetails, also?: SQL): { readonly update: Statement; readonly given: Readonly<Record<string, unknown>> } | undefined {
  const given = v.parse(SITE_DETAILS, details);
  const stored = storedDetails(given);
  const columns = Object.keys(stored) as (keyof typeof stored)[];
  if (columns.length === 0) return undefined;

  const differs = or(...columns.map((column) => fragment`${sites[column]} IS NOT ${stored[column] ?? null}`));

  return { update: built(BUILD.update(sites).set(stored).where(and(eq(sites.id, id), eq(sites.trashed, 0), also, differs))), given };
}

/** What an access asked for a site comes to when it changed no row, from the read of the site after: there is none, it sits in the trash, it has that access already, or its public name is taken. */
function accessLeft(after: StatementResult | undefined, access: SiteAccess): Unchanged | Refused<"not_found" | "in_trash" | "name_taken"> {
  const site = siteIn(after);
  const refusal = unreachable(site);
  if (site === undefined || refusal !== undefined) return refusal ?? { kind: "not_found" };

  if (site.access === access.access && publicNameOf(site) === publicNameOf(access)) return { kind: "unchanged", site };

  return { kind: "name_taken" };
}

/** The methods over sites. */
export class SiteMethods extends Methods implements SiteDatabase {
  async getSite(id: SiteId): Promise<Site | undefined> {
    const [found] = await this.driver.batch([siteById(id)]);

    return siteIn(found);
  }

  async getSiteWithSettings(id: SiteId): Promise<SettingsAndSite> {
    const [stored, found] = await this.driver.batch([READ_SETTINGS, siteById(id)]);

    return { settings: settingsIn(stored), site: siteIn(found) };
  }

  async getShownSite(id: SiteId, shown: SitesShown): Promise<ShownSite> {
    requireDay(shown.day);
    const one = BUILD.select({ ...SITE_FIELDS, listed_by: fragment`${sites.id}`.as("listed_by") }).from(sites).where(eq(sites.id, id));
    const [stored, found] = await readBatch(this.driver, [READ_SETTINGS, pageWithBeside(fragment`${one}`, shown, false)]);
    const row = found?.rows[0];
    const beside = row === undefined ? undefined : v.parse(SHOWN_BESIDE, row);
    const publishers = new Map(Object.entries(beside?.publishers ?? {}) as [TokenId, string][]);

    return { settings: settingsIn(stored), site: siteIn(found), views: beside?.views ?? { today: 0, week: 0 }, publishers };
  }

  async getSiteNames(ids: readonly SiteId[]): Promise<ReadonlyMap<SiteId, SiteNamed>> {
    const asked = [...new Set(ids)];
    if (asked.length > MOST_SITES_ASKED) throw new RangeError(`the names of at most ${MOST_SITES_ASKED} sites are read at once, not of ${asked.length}`);

    if (asked.length === 0) return new Map();

    // Each id is a value bound to the statement, which the engine finds by its key. A database binds only so many, hence the bound above.
    const names = BUILD.select(NAMED_FIELDS).from(sites).where(inArray(sites.id, asked));
    const [found] = await readBatch(this.driver, [built(names)]);
    const named = (found?.rows ?? []).map((row) => v.parse(NAMED_SITE, row));

    return new Map(named.map(({ id, ...called }) => [id, called]));
  }

  async getLaterSites(ids: readonly SiteId[]): Promise<ReadonlyMap<SiteId, SiteNow>> {
    const asked = [...new Set(ids)];
    if (asked.length > MOST_SITES_ASKED) throw new RangeError(`at most ${MOST_SITES_ASKED} earlier ids are looked up at once, not ${asked.length}`);

    if (asked.length === 0) return new Map();

    // Each id is found by its key, and its site by the folder it keeps: one step, however many new links the site has had since.
    const later = BUILD.select(LATER_FIELDS).from(earlierIds).innerJoin(sites, eq(sites.folder, earlierIds.folder)).where(inArray(earlierIds.id, asked));
    const [found] = await readBatch(this.driver, [built(later)]);
    const sitesNow = (found?.rows ?? []).map((row) => v.parse(LATER_SITE, row));

    return new Map(sitesNow.map(({ earlier, ...site }) => [earlier, site]));
  }

  async getSiteByPublicName(name: PublicName): Promise<Site | undefined> {
    const [found] = await this.driver.batch([sitesWhere(eq(sites.public_name, name))]);

    return siteIn(found);
  }

  async findTaken(id: SiteId, publicName?: PublicName): Promise<Taken> {
    // A name left out is no site's.
    const nameHeld = publicName === undefined ? fragment`0` : fragment`NOT (${isFree(publicName)})`;
    const [found] = await this.driver.batch([written(fragment`SELECT NOT (${isFree(id)}) AS id_held, ${nameHeld} AS name_held`)]);

    return { id: found?.rows[0]?.id_held === 1, publicName: found?.rows[0]?.name_held === 1 };
  }

  async getSiteByFolder(folder: Site["folder"]): Promise<Site | undefined> {
    const [found] = await this.driver.batch([sitesWhere(eq(sites.folder, folder))]);

    return siteIn(found);
  }

  async findServed(address: Address, now: number): Promise<ServedSite | undefined> {
    return (await this.findServedWith(address, now, {})).served;
  }

  async findServedWith(address: Address, now: number, also: ServedAlso): Promise<ServedLookup> {
    if (also.counts !== undefined) requireDay(also.counts.day);

    const addressed = "id" in address ? eq(sites.id, address.id) : eq(sites.public_name, address.public_name);
    const counts = also.counts === undefined ? [] : [requestsOf(also.counts.day, ALL_SITES), requestsOf(also.counts.day, also.counts.site)];
    const held = also.settingsAndKey === true ? [READ_SETTINGS, READ_VISITOR_KEY] : [];
    const [found, ...beside] = await readBatch(this.driver, [servedSite(addressed, now), ...counts, ...held]);
    const [all, ofSite] = counts.length === 0 ? [] : beside;
    const [stored, key] = held.length === 0 ? [] : beside.slice(counts.length);

    return {
      served: servedIn(found),
      ...(counts.length === 0 ? {} : { counts: { site: requestsIn(ofSite), all: requestsIn(all) } }),
      ...(held.length === 0 ? {} : { settingsAndKey: { settings: settingsIn(stored), key: visitorKeyIn(key) } }),
    };
  }

  async listSites(query: SitesQuery): Promise<SitesPage> {
    requirePage(query.limit);
    const [listed] = await readBatch(this.driver, [built(pageAsked(query).page)]);

    return pageIn(listed, query);
  }

  async listShownSites(query: SitesQuery, shown: SitesShown): Promise<ShownSitesPage> {
    requirePage(query.limit);
    requireDay(shown.day);
    const { page, descending } = pageAsked(query);
    const [stored, listed] = await readBatch(this.driver, [READ_SETTINGS, pageWithBeside(fragment`${page}`, shown, descending)]);
    const beside = (listed?.rows ?? []).slice(0, query.limit).map((row) => v.parse(SHOWN_BESIDE, row));
    const { sites: listedSites, next } = pageIn(listed, query);
    const views = new Map(listedSites.map((site, at) => [site.id, beside[at]?.views ?? { today: 0, week: 0 }]));
    const publishers = new Map(beside.flatMap((row) => Object.entries(row.publishers) as [TokenId, string][]));

    return { sites: listedSites, ...(next === undefined ? {} : { next }), settings: settingsIn(stored), views, publishers };
  }

  async changeAccess(id: SiteId, access: SiteAccess, signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash" | "name_taken">> {
    const publicName = publicNameOf(access);
    const [updated, , after] = await this.driver.batch([
      setAccess(id, access.access, publicName),
      auditOfSite(signed, "access", id, { access: access.access, public_name: publicName }),
      siteById(id),
    ]);

    return changed(updated) ? done(after) : accessLeft(after, access);
  }

  async changeAccessAndDetails(id: SiteId, access: SiteAccess, details: SiteDetails, signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash" | "name_taken">> {
    const publicName = publicNameOf(access);
    // The details change only once the site has the access asked, which the statement before them gave it or it had.
    const asked = detailsUpdate(id, details, and(eq(sites.access, access.access), fragment`${sites.public_name} IS ${publicName}`));
    if (asked === undefined) return this.changeAccess(id, access, signed);

    const [opened, , detailed, , after] = await this.driver.batch([
      setAccess(id, access.access, publicName),
      auditOfSite(signed, "access", id, { access: access.access, public_name: publicName }),
      asked.update,
      auditOfSite(signed, "details", id, asked.given),
      siteById(id),
    ]);

    return changed(opened) || changed(detailed) ? done(after) : accessLeft(after, access);
  }

  async changeDetails(id: SiteId, details: SiteDetails, signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash">> {
    const asked = detailsUpdate(id, details);
    if (asked === undefined) return this.#unchanged(id);

    const [updated, , after] = await this.driver.batch([asked.update, auditOfSite(signed, "details", id, asked.given), siteById(id)]);
    if (changed(updated)) return done(after);

    return this.#unchangedIn(after);
  }

  async giveNewId(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found" | "in_trash">> {
    for (let attempt = 0; attempt < MINT_ATTEMPTS; attempt += 1) {
      const next = this.mintId();
      const kept = daysUpTo(dayOf(signed.at), KEPT_DAYS);
      const days = JSON.stringify(kept);
      // The days are walked only once the id was given: the list of them stands behind a row that is there only then.
      const counted = fragment`(SELECT j.value FROM (SELECT 1 WHERE ${CHANGED}) AS given CROSS JOIN json_each(${days}) AS j)`;
      const [updated, , , after, before] = await this.driver.batch([
        built(BUILD.update(sites).set({ id: next }).where(and(eq(sites.id, id), eq(sites.trashed, 0), isFree(next)))),
        auditOfSite(signed, "new_id", next, { from: id }),
        keepEarlierId(id, next),
        siteById(next),
        siteById(id),
        built(BUILD.update(requestCounts).set({ site: next }).where(and(eq(requestCounts.site, id), fragment`${requestCounts.day} IN ${counted}`))),
        sumsMoved(id, next, kept[0] ?? dayOf(signed.at)),
      ]);
      if (changed(updated)) return done(after);

      const refusal = unreachable(siteIn(before));
      if (refusal !== undefined) return refusal;
    }

    throw new Error(`no free site id in ${MINT_ATTEMPTS} tries`);
  }

  async trashSite(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found" | "in_trash">> {
    const { moved, after } = await this.#trashWhere(undefined, id, signed);
    if (moved) return done(after);

    return unreachable(siteIn(after)) ?? { kind: "not_found" };
  }

  async listDueSites(due: DueSites, limit: number): Promise<readonly SiteId[]> {
    requirePage(limit);
    // Each condition is the one its index holds, so the engine walks the due sites alone and reads no site's row.
    const [dueBy, since] = "expiredBy" in due ? [sites.expires_at, and(lte(sites.expires_at, due.expiredBy), isNull(sites.trashed_at))] : [sites.trashed_at, lte(sites.trashed_at, due.trashedBy)];
    const [found] = await this.driver.batch([built(BUILD.select({ id: sites.id }).from(sites).where(since).orderBy(asc(dueBy), asc(sites.id)).limit(limit))]);

    return (found?.rows ?? []).map((row) => v.parse(SITE_ID, row.id));
  }

  async trashExpiredSites(ids: readonly SiteId[], signed: Signed): Promise<number> {
    requireFew(ids);
    if (ids.length === 0) return 0;

    const moved = await this.driver.batch(ids.flatMap((id) => trashing(lte(sites.expires_at, signed.at), id, signed)));

    return ids.filter((_id, at) => changed(moved[at * 2])).length;
  }

  async restoreSite(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found" | "not_in_trash">> {
    // An expiry that is not after the moment of the restore is dropped with it.
    const expiry = fragment<number | null>`CASE WHEN ${sites.expires_at} > ${signed.at} THEN ${sites.expires_at} END`;
    const restore = BUILD.update(sites).set({ trashed_at: null, expires_at: expiry }).where(and(eq(sites.id, id), eq(sites.trashed, 1)));
    const [updated, , after] = await this.driver.batch([built(restore), auditOfSite(signed, "restore", id, {}), siteById(id)]);
    if (changed(updated)) return done(after);

    return { kind: siteIn(after) === undefined ? "not_found" : "not_in_trash" };
  }

  async deleteSite(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found">> {
    return (await this.#deleteWhere(eq(sites.id, id), id, signed)) ?? { kind: "not_found" };
  }

  async deleteSatOutSites(ids: readonly SiteId[], signed: Signed, trashedBy: number): Promise<readonly Site[]> {
    requireFew(ids);
    if (ids.length === 0) return [];

    const removed = await this.driver.batch(ids.flatMap((id) => deletion(and(eq(sites.id, id), lte(sites.trashed_at, trashedBy)), id, signed)));

    return ids.flatMap((_id, at) => (changed(removed[at * 3 + 2]) ? [done(removed[at * 3]).site] : []));
  }

  async listLeftovers(query: { readonly limit: number; readonly after?: SiteFolder }): Promise<LeftoversPage> {
    requirePage(query.limit);

    // One row more than the page shows whether another page follows.
    const page = BUILD.select({ folder: leftovers.folder }).from(leftovers).where(gt(leftovers.folder, query.after ?? "")).orderBy(asc(leftovers.folder)).limit(query.limit + 1);
    const [listed] = await this.driver.batch([built(page)]);
    const folders = (listed?.rows ?? []).slice(0, query.limit).map((row) => v.parse(SITE_FOLDER, row.folder));
    const last = folders.at(-1);
    if (last === undefined || (listed?.rows.length ?? 0) <= query.limit) return { folders };

    return { folders, next: last };
  }

  async forgetLeftovers(folders: readonly SiteFolder[]): Promise<void> {
    requireFew(folders);
    if (folders.length === 0) return;

    // A statement a folder: a list of them in one statement is read a row a folder more.
    await this.driver.batch(folders.map((folder) => built(BUILD.delete(leftovers).where(eq(leftovers.folder, folder)))));
  }

  async reserveVersion(id: SiteId): Promise<Reserved | Refused<"not_found" | "in_trash">> {
    const reserve = BUILD.update(sites).set({ next_version: fragment`${sites.next_version} + 1` }).where(and(eq(sites.id, id), eq(sites.trashed, 0)));
    const number = BUILD.select({ number: fragment<number>`${sites.next_version} - 1`.as("number") }).from(sites).where(eq(sites.id, id));
    const [updated, reserved, after] = await this.driver.batch([built(reserve), built(number), siteById(id)]);
    if (changed(updated)) return { kind: "reserved", number: Number(reserved?.rows[0]?.number) };

    return unreachable(siteIn(after)) ?? { kind: "not_found" };
  }

  async setLiveVersion(
    id: SiteId,
    target: number | "previous",
    signed: Signed,
  ): Promise<Done | Unchanged | Refused<"not_found" | "in_trash" | "no_such_version">> {
    // The audit entry names the version the site is at after the move.
    const entry = fragment`SELECT ${signed.at}, ${signed.by}, 'live_version', ${sites.id}, ${sites.name}, json_object('version', ${sites.live_version}) FROM ${sites} WHERE ${sites.id} = ${id} AND ${CHANGED}`;
    const [updated, , after] = await this.driver.batch([moveLive(id, target, signed.at), insertFrom(audit, AUDIT_COLUMNS, entry), siteById(id)]);
    if (changed(updated)) return done(after);

    const site = siteIn(after);
    const refusal = unreachable(site);
    if (site === undefined || refusal !== undefined) return refusal ?? { kind: "not_found" };

    if (site.live_version === target) return { kind: "unchanged", site };

    return { kind: "no_such_version" };
  }

  async readTotals(): Promise<Totals> {
    const kept = { sites: totals.sites, trashed_sites: totals.trashed_sites, bytes: totals.bytes, files: totals.files };
    const [read] = await readBatch(this.driver, [built(BUILD.select(kept).from(totals).where(eq(totals.id, 1)))]);

    return totalsFromRow(read?.rows[0]);
  }

  async exportSites(query: { readonly limit: number; readonly after?: SiteId }): Promise<ExportPage> {
    requirePage(query.limit);

    // One row more than the page shows whether another page follows.
    const page = BUILD.select(SITE_FIELDS).from(sites).where(gt(sites.id, query.after ?? "")).orderBy(asc(sites.id)).limit(query.limit + 1);
    const [listed] = await readBatch(this.driver, [built(page)]);
    const listedSites = (listed?.rows ?? []).slice(0, query.limit).map(siteFromRow);
    const last = listedSites.at(-1);
    if (last === undefined || (listed?.rows.length ?? 0) <= query.limit) return { sites: listedSites };

    return { sites: listedSites, next: last.id };
  }

  /** Move the live site with an id to the trash while a further condition holds for it, with its audit entry: whether it moved, and the read of the site after. */
  async #trashWhere(holds: SQL | undefined, id: SiteId, signed: Signed): Promise<{ readonly moved: boolean; readonly after: StatementResult | undefined }> {
    const [updated, , after] = await this.driver.batch([...trashing(holds, id, signed), siteById(id)]);

    return { moved: changed(updated), after };
  }

  /** Remove the site with an id for good while a condition holds for it, with its audit entry; `undefined` when it does not hold. */
  async #deleteWhere(holds: SQL | undefined, id: SiteId, signed: Signed): Promise<Done | undefined> {
    const [before, , deleted] = await this.driver.batch(deletion(holds, id, signed));

    return changed(deleted) ? done(before) : undefined;
  }

  async #unchanged(id: SiteId): Promise<Unchanged | Refused<"not_found" | "in_trash">> {
    const [found] = await readBatch(this.driver, [siteById(id)]);

    return this.#unchangedIn(found);
  }

  #unchangedIn(result: StatementResult | undefined): Unchanged | Refused<"not_found" | "in_trash"> {
    const site = siteIn(result);
    const refusal = unreachable(site);
    if (site === undefined || refusal !== undefined) return refusal ?? { kind: "not_found" };

    return { kind: "unchanged", site };
  }
}
