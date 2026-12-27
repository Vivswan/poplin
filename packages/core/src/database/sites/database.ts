// The sites' part of the database: how a site is read, listed, served, changed, trashed, restored, removed, and exported.
// The slice of `Database` that `methods.ts` beside this file implements, with the records its calls take and give; `../database.ts` joins the slices.

import type { TokenId } from "../../auth/tokens";
import type { PublicName, SiteName } from "../../names/names";
import type { Holder } from "../../records/fields";
import type { SettingValues } from "../../records/settings";
import type { Site, SiteAccess, SiteFolder } from "../../records/site";
import type { Totals } from "../../records/sizes";
import type { VersionContents } from "../../records/version-contents";
import type { SiteViews } from "../../records/views";
import type { SiteId } from "../../sites/ids";
import type { Done, Refused, Signed, Unchanged } from "../database";
import type { SettingsAndKey } from "../logins/database";
import type { RequestCounts } from "../views/database";

/** What a site is called now. */
export interface SiteNamed {
  /** Its name. */
  readonly name: SiteName;

  /** The title a listing shows it under: the typed one, else its page's own; `null` for a site with neither. */
  readonly title: string | null;
}

/** The site an id names, as it is now: the one that has the id, or the one that gave it up at a new link. */
export interface SiteNow extends SiteNamed {
  /** The id it has now. */
  readonly id: SiteId;
}

/**
 * What a new site is made from.
 *
 * `folder` is minted by the caller, so the site's files can be stored before the site is. `embeddable` is `true` when left out.
 * `title` is the one typed, and `page_title` the entry page's own, left out for a page with none.
 *
 * `bytes` is the sum of the sizes of the files of version 1 and `files` their count, both whole numbers from 0 up.
 */
export type NewSite = {
  readonly name: SiteName;
  readonly folder: SiteFolder;
  readonly title: string | null;
  readonly page_title?: string;
  readonly search_engines: boolean;
  readonly embeddable?: boolean;
  readonly expires: "never" | number;
  readonly bytes: number;
  readonly files: number;
} & SiteAccess;

/** The settings of a site that change on their own; a key left out stays as it is. `name` renames the site, whatever other sites are called. `title` is the typed title, and `null` takes it away, which leaves the page's own to show. */
export interface SiteDetails {
  readonly name?: SiteName;
  readonly title?: string | null;
  readonly search_engines?: boolean;
  readonly embeddable?: boolean;
  readonly expires?: "never" | number;
}

/** A site an address serves, its `versions` holding the live one alone, with what that version is known to hold. */
export interface ServedSite {
  readonly site: Site;
  readonly contents: VersionContents;
}

/** What a lookup for serving reads beside the site, in its own step. */
export interface ServedAlso {
  /** The site and the UTC day whose request counts are read. */
  readonly counts?: { readonly day: string; readonly site: SiteId };

  /** Whether the settings and the visitor key are read. */
  readonly settingsAndKey?: boolean;
}

/** What a lookup for serving found, and what it read beside the site. */
export interface ServedLookup {
  /** The site the address serves, as `findServed` gives it. */
  readonly served: ServedSite | undefined;

  /** The day's counts as `readRequests` gives them, when they were asked for. */
  readonly counts?: RequestCounts;

  /** The settings and the visitor key as `readSettingsAndKey` gives them, when they were asked for. */
  readonly settingsAndKey?: SettingsAndKey;
}

/** Where a visitor's hostname points: a site's id, or a public name. */
export type Address = { readonly id: SiteId } | { readonly public_name: PublicName };

/**
 * Where a page of a listing ended: the id of its last site, and the moment it is listed by. For a site that is when its content last changed, by a publish or by another version made live; for one in the trash, when it went there.
 *
 * A listing sorted by name also carries the last site's `name`, one sorted by access its `access`, and one sorted by title, as `title`, the key that site is ordered by.
 * The page after it starts behind that, and a listing asked without it throws `RangeError`.
 */
interface SitesCursor {
  readonly updated_at: number;
  readonly id: SiteId;
  readonly name?: string;
  readonly access?: SiteAccess["access"];
  readonly title?: string;
}

/** Which sites a listing holds. */
export interface SitesQuery {
  /** `true` lists the trash, `false` the sites outside it. */
  readonly trash: boolean;

  /** Only the sites this holder made; every site when absent. */
  readonly owner?: Holder;

  /** The most sites one page holds, from 1 to 100. */
  readonly limit: number;

  /** The `next` of the page before; absent for the first page. */
  readonly after?: SitesCursor;

  /** Only the sites whose name holds this text, or whose title does: the typed one, else the page's own; or whose public name does; or whose id is this text. Every site when absent. */
  readonly named?: string;

  /** Only the sites of this access; every site when absent. */
  readonly access?: SiteAccess["access"];

  /** Only the sites that delete themselves on a set day, or only those that never do; every site when absent. */
  readonly expires?: "set" | "never";

  /** What the listing is ordered by: the last change when absent, the name, the access from private to public, or the listed title (typed, else the page's, else the name) by its first 40 characters, capitals aside. Sites alike follow their ids. */
  readonly sort?: "updated" | "name" | "access" | "title";

  /** The direction: `desc` for the last change when absent, `asc` for a name, an access and a title. */
  readonly dir?: "asc" | "desc";
}

/** One page of a listing, the site whose content changed last first, or of the trash the site deleted last first; of sites listed by one moment the one with the greater id comes first. `next` is absent on the last page. */
export interface SitesPage {
  readonly sites: readonly Site[];
  readonly next?: SitesCursor;
}

/** What a screen that lists sites reads beside them. */
export interface SitesShown {
  /** The UTC day, such as `2026-11-13`, that the views of each site are read up to: that day and the six before it. */
  readonly day: string;

  /** Whether the note of each token that published a kept version is read. */
  readonly publishers: boolean;
}

/** One page of sites with what a screen shows beside them. */
export interface ShownSitesPage extends SitesPage {
  /** The install's settings, `undefined` before setup stored them. */
  readonly settings: SettingValues | undefined;

  /** The page views of every site of the page, zeros where nothing was counted. */
  readonly views: ReadonlyMap<SiteId, SiteViews>;

  /** The note of each token that published a kept version of a site of the page and has a note, removed or not; empty when none were asked for. */
  readonly publishers: ReadonlyMap<TokenId, string>;
}

/** One site with what a screen shows beside it. */
export interface ShownSite extends SettingsAndSite {
  /** The site's page views, zeros where nothing was counted or no site has the id. */
  readonly views: SiteViews;

  /** The note of each token that published a kept version of the site and has a note, removed or not; empty when none were asked for. */
  readonly publishers: ReadonlyMap<TokenId, string>;
}

/** Which sites a sweep is due to act on: the live ones whose expiry is at or before a moment, or the ones that went to the trash at or before a moment. */
export type DueSites = { readonly expiredBy: number } | { readonly trashedBy: number };

/** One page of every site, the trash included, in ascending order of id. `next` is the id to pass as `after`, absent on the last page. */
export interface ExportPage {
  readonly sites: readonly Site[];
  readonly next?: SiteId;
}

/** What an install holds of an id and a public name a site would take. */
export interface Taken {
  /** A site has the id as its id or as its public name. */
  readonly id: boolean;

  /** A site has the public name as its public name or as its id. */
  readonly publicName: boolean;
}

/** The settings and one site as one read gave them: the settings are `undefined` before setup stored them, the site when no site has the id. */
export interface SettingsAndSite {
  readonly settings: SettingValues | undefined;
  readonly site: Site | undefined;
}

/** A version number set aside for a publish. */
export interface Reserved {
  readonly kind: "reserved";
  readonly number: number;
}

/** One page of the folders removed sites left behind, in ascending order. `next` is the folder to pass as `after`, absent on the last page. */
export interface LeftoversPage {
  readonly folders: readonly SiteFolder[];
  readonly next?: SiteFolder;
}

/** The sites' part of `Database`, as `sites/methods.ts` implements it. */
export interface SiteDatabase {
  /** The site with this id, in the trash or not. */
  getSite(id: SiteId): Promise<Site | undefined>;

  /** The settings and the site with this id, in the trash or not, read together in one step: what an action on one site starts from. */
  getSiteWithSettings(id: SiteId): Promise<SettingsAndSite>;

  /**
   * The settings and the site with this id, in the trash or not, with its views and who published its versions, all read in one step.
   *
   * @returns what `getSiteWithSettings` gives and, beside it, what `readViews` and `getTokenNames` give for the site
   * @throws {RangeError} `day` is not a date
   */
  getShownSite(id: SiteId, shown: SitesShown): Promise<ShownSite>;

  /**
   * The name each of these ids' sites has now and the title it is listed under, in the trash or not, read in one step. An id that is no site's is left out.
   *
   * @param ids - the sites to name, at most 100 different ones
   * @throws {RangeError} more than 100 different ids are asked for
   */
  getSiteNames(ids: readonly SiteId[]): Promise<ReadonlyMap<SiteId, SiteNamed>>;

  /**
   * The site each of these ids belonged to before a new link, as it is now, in the trash or not, read in one step however many new links lie between. An id no site gave up, or one whose site is deleted, is left out.
   *
   * @param ids - the ids to look up, at most 100 different ones
   * @throws {RangeError} more than 100 different ids are asked for
   */
  getLaterSites(ids: readonly SiteId[]): Promise<ReadonlyMap<SiteId, SiteNow>>;

  /** The site holding this public name, in the trash or not. */
  getSiteByPublicName(name: PublicName): Promise<Site | undefined>;

  /**
   * Whether the install holds what a site from elsewhere would take, read in one step: its id, and its public name when it has one. A site in the trash holds its own too.
   *
   * @param publicName - the public name the site would take; left out for a site that is not public, and `publicName` is then `false`
   */
  findTaken(id: SiteId, publicName?: PublicName): Promise<Taken>;

  /**
   * The site an address serves at `now`.
   *
   * @returns the site with its live version alone, and what that version holds; `undefined` for an address of no site, of a site in the trash, or of a site past its expiry
   */
  findServed(address: Address, now: number): Promise<ServedSite | undefined>;

  /**
   * Find the site an address serves and, in the same one step, read what a request for it needs beside it: a day's request counts, the settings and the visitor key, or neither.
   *
   * @throws {RangeError} the day of the counts is not a date such as `2026-11-13`
   */
  findServedWith(address: Address, now: number, also: ServedAlso): Promise<ServedLookup>;

  /**
   * One page of the sites, or of the trash.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to 100
   */
  listSites(query: SitesQuery): Promise<SitesPage>;

  /**
   * One page of the sites, or of the trash, with the settings, the views of each site, and who published its versions, all read in one step.
   *
   * @returns the page `listSites` gives for the query, and beside it what `readSettings`, `readViews`, and `getTokenNames` give
   * @throws {RangeError} `limit` is not a whole number from 1 to 100, or `day` is not a date
   */
  listShownSites(query: SitesQuery, shown: SitesShown): Promise<ShownSitesPage>;

  /** Set who may open a site. Going public claims the public name; leaving public frees it. `name_taken` when another site holds the public name or has it as its id, in the trash or not. */
  changeAccess(id: SiteId, access: SiteAccess, signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash" | "name_taken">>;

  /**
   * Set a site's name, title, search-engines flag, embeddable flag, or expiry. A new name changes neither the id nor the public name.
   *
   * @throws {Error} a value breaks its field rule
   */
  changeDetails(id: SiteId, details: SiteDetails, signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash">>;

  /**
   * Set who may open a site and its details together, in one step: the details change only once the site has the access asked, so a refused access leaves all of it as it was.
   * Each of the two that changes writes its own audit entry.
   *
   * @returns `unchanged` when the site already has the access and the details; the refusals as in `changeAccess`
   * @throws {Error} a detail breaks its field rule
   */
  changeAccessAndDetails(id: SiteId, access: SiteAccess, details: SiteDetails, signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash" | "name_taken">>;

  /** Give a site a new id. The old id names no site from then on, and is kept as an earlier id of the site; the public name, the folder, the request counts of the year up to `signed.at`, and everything else stay with the site. */
  giveNewId(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found" | "in_trash">>;

  /** Move a site into the trash. It keeps its public name. */
  trashSite(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found" | "in_trash">>;

  /**
   * The ids of the sites a sweep is due to act on, the one due longest first, each found through an index: a site that is not due costs nothing.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to 100
   */
  listDueSites(due: DueSites, limit: number): Promise<readonly SiteId[]>;

  /**
   * Move sites into the trash, each only while it is live and its expiry is at or before `signed.at`, and each with its audit entry: the check and the move of a site are one step, and all of them one query.
   *
   * @param ids - the sites, at most 100
   * @returns how many went; a site that is gone, in the trash already, or given a later expiry or none stays, and is not counted
   * @throws {RangeError} more than 100 sites are named
   */
  trashExpiredSites(ids: readonly SiteId[], signed: Signed): Promise<number>;

  /** Take a site out of the trash. An expiry that is not after `signed.at` becomes `"never"` in the same step, so the site is served again and no sweep trashes it for that expiry. */
  restoreSite(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found" | "not_in_trash">>;

  /**
   * Remove a site for good, from the trash or not. Its public name is free again, and its folder is a leftover from the same step on.
   *
   * @returns `site` is the site as it was, whose folder the caller empties and then forgets
   */
  deleteSite(id: SiteId, signed: Signed): Promise<Done | Refused<"not_found">>;

  /**
   * Remove sites for good, as `deleteSite` removes one, each only while it sits in the trash since `trashedBy` or before: the check and the removal of a site are one step, and all of them one query.
   *
   * @param ids - the sites, at most 100
   * @returns each site that went, as it was, whose folder the caller empties and then forgets; a site that is gone, was restored, or went to the trash later stays, and is not among them
   * @throws {RangeError} more than 100 sites are named
   */
  deleteSatOutSites(ids: readonly SiteId[], signed: Signed, trashedBy: number): Promise<readonly Site[]>;

  /**
   * One page of the leftovers: the folders of removed sites that are not known to be empty. A folder a site is stored into again is no leftover.
   *
   * @param query - how many folders, from 1 to 100, and the `next` of the page before
   * @throws {RangeError} `limit` is not a whole number from 1 to 100
   */
  listLeftovers(query: { readonly limit: number; readonly after?: SiteFolder }): Promise<LeftoversPage>;

  /**
   * Forget leftovers, once the bucket holds nothing under their folders, all in one query. A folder that is none changes nothing, and no folder asks nothing of the database.
   *
   * @param folders - the folders, at most 100
   * @throws {RangeError} more than 100 folders are named
   */
  forgetLeftovers(folders: readonly SiteFolder[]): Promise<void>;

  /** Set aside the next version number of a site. No two calls get the same number; a number never used is simply skipped. It writes no audit entry: nothing a reader of the site sees has changed. */
  reserveVersion(id: SiteId): Promise<Reserved | Refused<"not_found" | "in_trash">>;

  /**
   * Make a kept version the live one.
   *
   * @param target - the version's number, or `"previous"` for the highest kept version below the live one
   */
  setLiveVersion(id: SiteId, target: number | "previous", signed: Signed): Promise<Done | Unchanged | Refused<"not_found" | "in_trash" | "no_such_version">>;

  /** How many sites the install has and what all their kept versions hold: at every moment the counts and sums over every site, the trash included. */
  readTotals(): Promise<Totals>;

  /**
   * One page of every site as it is stored, for a backup. Tokens, the visitor key, and the audit log are in no page.
   *
   * @param query - how many sites, from 1 to 100, and the `next` of the page before
   * @throws {RangeError} `limit` is not a whole number from 1 to 100
   */
  exportSites(query: { readonly limit: number; readonly after?: SiteId }): Promise<ExportPage>;

  /** The site whose files sit under this folder, in the trash or not. */
  getSiteByFolder(folder: SiteFolder): Promise<Site | undefined>;
}
