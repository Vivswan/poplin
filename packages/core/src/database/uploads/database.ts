// The uploads' part of the database: a staged publish from its first record to the site or the version it becomes, and the day's count of writes to the store.
// The slice of `Database` that `methods.ts` beside this file implements, with the records its calls take and give; `../database.ts` joins the slices.

import type { Holder } from "../../records/fields";
import type { Site, SiteAccess, SiteFolder } from "../../records/site";
import type { ManifestFile, Upload, UploadId, UploadPlan } from "../../records/upload";
import type { VersionContents } from "../../records/version-contents";
import type { SiteId } from "../../sites/ids";
import type { Done, Refused, Signed } from "../database";
import type { NewSite, SiteDetails } from "../sites/database";

/** What a site is made with beside its record: what its first version holds, and the site it is a copy of. */
export interface MadeWith {
  readonly contents?: VersionContents;
  readonly copiedFrom?: SiteId;
}

/** A publish that went live. `before` is the site as the same step read it before the version and any setting asked with it; `dropped` lists the versions no longer kept, whose files the caller removes. */
export interface Published extends Done {
  readonly before: Site;
  readonly dropped: readonly number[];
}

/** What a staged publish is recorded from when it begins. `number` is 1 for a new site, and otherwise the number `reserveVersion` set aside. */
export interface NewUpload {
  readonly id: UploadId;
  readonly folder: SiteFolder;
  readonly number: number;
  readonly owner: Holder;
  readonly plan: UploadPlan;
  readonly manifest: readonly ManifestFile[];
  readonly created_at: number;
}

/** What a pending upload is published with: the settings asked with it, which change with the version or not at all. */
export interface UploadedVersion {
  /** How many versions the site keeps at most, the live one included. */
  readonly keep: number;

  /** The access to set; absent to leave it as it is. */
  readonly access?: SiteAccess;

  /** The details to set; a key left out stays as it is. */
  readonly details: SiteDetails;

  /** The title of the version's entry page, which replaces the one of the version before; left out for a page with none. */
  readonly page_title?: string;

  /** What the version holds, worked out from the upload's manifest; nothing is known of it when left out. */
  readonly contents?: VersionContents;
}

/** The room a new upload must fit in. Each bound is checked with the upload itself counted, in the same step that records it. */
export interface UploadRoom {
  /** The most uploads its owner may have pending. */
  readonly own: number;

  /** The most bytes its folder may hold once it is live: the site's newest `staying` versions and every pending upload under the folder. */
  readonly folderBytes: number;

  /** How many of the folder's site's newest kept versions stay beside a new one. */
  readonly staying: number;

  /** The most bytes every kept version of every site and every pending upload may hold together. */
  readonly totalBytes: number;

  /** The most sites, the pending uploads of new sites counted as sites; `null` for no bound, as for an upload that makes no site. */
  readonly sites: number | null;

  /** The UTC day the upload's files are counted on, such as `2026-11-13`. */
  readonly day: string;

  /** The most files every upload begun on that day may declare together. An upload that is given up gives none back. */
  readonly dayFiles: number;

  /** How many times the upload writes to the store: once for each file it declares, and twice for each file of a copy, which is read and then written. They are counted on that day, when the upload begins. */
  readonly writes: number;

  /** The most times the store may be written to or listed on that day, the upload's own writes counted. */
  readonly dayWrites: number;
}

/** What an upload is measured against its room by: who began it, the folder it goes under, and the bytes and the files it declares. */
export type UploadSize = Pick<Upload, "owner" | "folder" | "bytes" | "files">;

/** Where a page of old uploads ended. */
interface UploadsCursor {
  readonly created_at: number;
  readonly id: UploadId;
}

/** One page of uploads, the oldest first. `next` is absent on the last page. */
export interface UploadsPage {
  readonly uploads: readonly Upload[];
  readonly next?: UploadsCursor;
}

/** The uploads' part of `Database`, as `uploads/methods.ts` implements it. */
export interface UploadDatabase {
  /**
   * Store a pending upload's site from a backup exactly as it was exported, and mark the upload finished, in one step: its id, folder, access, versions, owner, times, and place in or out of the trash.
   *
   * The site and all its versions are stored together or not at all, with one `imported` audit entry. Version numbers go on from above its highest kept version.
   *
   * @param site - the site, whose folder is the upload's; `contents` says what each of its versions holds, by the version's number, and nothing is known of a version left out
   * @returns the first of these that holds: `not_pending` when the upload is finished, abandoned, gone, or of another folder; `id_taken` when a site has the id as its id or its public name; `folder_taken` when a site has the folder;
   *   `name_taken` as in `changeAccess` or when the public name is the site's own id. Every refusal but `not_pending` leaves the upload pending
   * @throws {Error} the value is no site
   */
  importUploadAsSite(id: UploadId, site: Site, signed: Signed, contents?: ReadonlyMap<number, VersionContents>): Promise<Done | Refused<"id_taken" | "folder_taken" | "name_taken" | "not_pending">>;

  /**
   * Record a staged publish as pending, only while it fits the room it is given. It writes no audit entry: nothing a reader of any site sees has changed.
   *
   * The files it declares and the writes it makes are added to the counts of its day in the same step.
   *
   * @returns the first bound the upload does not fit, in the order `own`, `folder`, `total`, `sites`, `day`, `writes`; of uploads recorded at the same moment only those that fit together are kept.
   * `left` is how much of the day's bound was still free: files for `day_full`, writes for `writes_full`, and 0 for a day that is used up
   * @throws {Error} a value breaks its field rule, the manifest is empty or names a path twice, or the id or the folder and number are already an upload's
   */
  addUpload(
    upload: NewUpload,
    room: UploadRoom,
  ): Promise<{ readonly kind: "done" } | Refused<"own_full" | "folder_full" | "total_full" | "sites_full"> | (Refused<"day_full" | "writes_full"> & { readonly left: number })>;

  /**
   * Measure an upload of a size against the room it is given, as `addUpload` measures one, and record nothing: no upload, and no count of its day.
   *
   * @returns what `addUpload` would answer of the room as it is read
   * @throws {RangeError} the day of the room is not a date
   */
  measureUpload(sized: UploadSize, room: UploadRoom): ReturnType<UploadDatabase["addUpload"]>;

  /** The upload with this id and its manifest, which is empty once the upload is finished or abandoned. */
  getUpload(id: UploadId): Promise<{ readonly upload: Upload; readonly manifest: readonly ManifestFile[] } | undefined>;

  /** The upload with this id and the one file of its manifest at `path`, `undefined` when the manifest names none there. The manifest itself is not read out. */
  getUploadFile(id: UploadId, path: string): Promise<{ readonly upload: Upload; readonly file: ManifestFile | undefined } | undefined>;

  /** The upload with this id and the files of its manifest at `paths`, in their order, `undefined` in the place of each the manifest names none at. One read, and the manifest itself is not read out. */
  getUploadFiles(id: UploadId, paths: readonly string[]): Promise<{ readonly upload: Upload; readonly files: readonly (ManifestFile | undefined)[] } | undefined>;

  /**
   * Make a pending upload's site, at version 1 under a fresh id, and mark the upload finished, in one step. The site belongs to whoever began the upload, whoever finishes it.
   *
   * @param draft - the site, whose folder is the upload's
   * @param made - `contents` is what version 1 holds, worked out from the upload's manifest; nothing is known of it when left out.
   *   `copiedFrom` is the site a copy was made of: it writes one `duplicate` audit entry more about the new site, in the same step
   * @returns `not_pending` when the upload is finished, abandoned, gone, or of another folder; `name_taken` when it is to be public and another site holds the public name or has it as its id
   * @throws {Error} the draft breaks a field rule, or its folder is already a site's
   */
  publishUploadAsSite(id: UploadId, draft: NewSite, signed: Signed, made?: MadeWith): Promise<Done | Refused<"name_taken" | "not_pending">>;

  /**
   * Record a pending upload as the next version of the site in its folder and make it live, with the settings asked with it, and mark the upload finished with the versions dropped.
   *
   * All of it is one step: when the version is refused no setting changes, and when the public name is taken no version is added. Each setting that changes writes its own audit entry.
   * The page's title comes with the version and writes none; the typed title changes only when the details name it.
   *
   * @returns the site after the publish and, read in the same step, as it was before; `stale_number` when a higher version is already kept; `name_taken` as in `changeAccess`; `not_pending` as in `publishUploadAsSite`
   * @throws {RangeError} `keep` is not a whole number from 1 up
   * @throws {Error} a detail breaks its field rule
   */
  publishUploadAsVersion(
    id: UploadId,
    version: UploadedVersion,
    signed: Signed,
  ): Promise<Published | Refused<"not_found" | "in_trash" | "name_taken" | "stale_number" | "not_pending">>;

  /** Record which of the versions a finished upload dropped still have files in the store, so a later removal goes on from there. */
  setUploadDropped(id: UploadId, dropped: readonly number[]): Promise<void>;

  /**
   * Give a pending upload up, so it takes no file and is never made live. Its manifest is dropped with it.
   *
   * @returns `false` when the upload is not pending
   */
  abandonUpload(id: UploadId): Promise<boolean>;

  /**
   * Remove the record of an upload that is finished or abandoned.
   *
   * @returns `false` when there is no such upload, or it is still pending
   */
  removeUpload(id: UploadId): Promise<boolean>;

  /**
   * One page of the uploads begun before a moment, whatever their state, the oldest first.
   *
   * @param query - the moment, how many uploads from 1 to 100, and the `next` of the page before
   * @throws {RangeError} `limit` is not a whole number from 1 to 100
   */
  listUploads(query: { readonly before: number; readonly limit: number; readonly after?: UploadsCursor }): Promise<UploadsPage>;

  /**
   * How many times the store was written to or listed on a UTC day so far, a declared file counted when its upload began, and the most the settings allow a day. It is one query.
   *
   * @param day - a UTC date, such as `2026-11-13`
   * @returns `undefined` before setup stored the settings
   * @throws {RangeError} `day` is not such a date
   */
  readStorageWrites(day: string): Promise<{ readonly writes: number; readonly most: number } | undefined>;

  /**
   * Count one write to the store, or one listing of it, on a UTC day, only while the day's count is under the settings' bound and `spare` more.
   * The check and the count are one step: of calls made at the same moment only as many are taken as the day has room for.
   *
   * @param spare - how many beyond the bound the day takes from this caller: a whole number from 0 up
   * @returns whether it was counted; an install whose settings are not stored has no bound
   * @throws {RangeError} `day` is not a date such as `2026-11-13`, or `spare` is not such a number
   */
  takeStorageWrite(day: string, spare: number): Promise<boolean>;

  /**
   * Add to a day's count of the times the store was written to or listed. No audit entry is written.
   *
   * @param writes - how many: a whole number of at least 1
   * @throws {RangeError} `day` is not a date such as `2026-11-13`, or `writes` is not such a number
   */
  addStorageWrites(day: string, writes: number): Promise<void>;
}
