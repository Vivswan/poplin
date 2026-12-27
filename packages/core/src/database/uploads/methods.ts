// The database's methods over uploads, the sites and versions published from them, and the day's writes to the store: the rung on `../sites/methods.ts`.

import { and, asc, eq, sql as fragment, lt, ne, notExists, or, type SQL } from "drizzle-orm";
import * as v from "valibot";

import type { PublicName } from "../../names/names";
import { NEW_SITE, SITE_DETAILS, type Site, type SiteAccess, siteToRow } from "../../records/site";
import { type ManifestFile, type Upload, type UploadId, uploadFromRow } from "../../records/upload";
import type { VersionContents } from "../../records/version-contents";
import type { Done, Refused, Signed } from "../database";
import { readBatch, type Statement, type StatementResult } from "../driver";
import { settingsIn } from "../logins/statements";
import { changed, MINT_ATTEMPTS, requireCount, requireDay, requirePage } from "../methods";
import { audit, declaredFiles, settings, sites, uploads, versions } from "../schema";
import type { NewSite, SiteDetails } from "../sites/database";
import { SiteMethods } from "../sites/methods";
import { contentsValues, versionsWithContents } from "../sites/served";
import {
  A_KEPT_VERSION,
  auditOfSite,
  done,
  dropOldVersions,
  insertSite,
  isFirstPending,
  isFree,
  OTHER,
  publicNameIsFree,
  publicNameOf,
  siteById,
  siteIn,
  sitesWhere,
  storedDetails,
  unreachable,
  VERSION_COLUMNS,
} from "../sites/statements";
import { AUDIT_COLUMNS, BUILD, bare, built, CHANGED, insertFrom, ONE, written } from "../statements";
import type { MadeWith, NewUpload, Published, UploadDatabase, UploadedVersion, UploadRoom, UploadSize, UploadsPage } from "./database";
import { filesUnderKeys, fileUnderKey, MANIFEST_KEY, manifestFromText, manifestKey, manifestToText } from "./manifest";
import {
  A_VERSION,
  AN_UPLOAD,
  addWrites,
  auditWithUpload,
  canPublish,
  filesOf,
  finishUpload,
  folderOf,
  hasAccess,
  roomOf,
  UPLOAD_FIELDS,
  uploadById,
  uploadIn,
  writesOf,
} from "./statements";

/** The most keys of a manifest one column of a statement reads: a function of the engine takes 32 arguments at most. */
const KEYS_PER_LIST = 32;

/** The largest whole number the engine counts with exactly: the bound of a day on an install that has stored no settings. */
const NO_BOUND = Number.MAX_SAFE_INTEGER;

/** The methods over uploads. */
export class UploadMethods extends SiteMethods implements UploadDatabase {
  async importUploadAsSite(id: UploadId, site: Site, signed: Signed, contents: ReadonlyMap<number, VersionContents> = new Map()): Promise<Done | Refused<"id_taken" | "folder_taken" | "name_taken" | "not_pending">> {
    const row = siteToRow(site);
    const nextVersion = Math.max(...row.versions.map((version) => version.number)) + 1;
    const columns = [
      sites.id,
      sites.name,
      sites.folder,
      sites.access,
      sites.public_name,
      sites.title,
      sites.search_engines,
      sites.embeddable,
      sites.expires_at,
      sites.live_version,
      sites.next_version,
      sites.owner,
      sites.created_at,
      sites.updated_at,
      sites.trashed_at,
      sites.page_title,
    ];
    const identity = fragment`${row.id}, ${row.name}, ${row.folder}, ${row.access}, ${row.public_name}, ${row.title}, ${row.search_engines}, ${row.embeddable}, ${row.expires_at}`;
    const values = fragment`${identity}, ${row.live_version}, ${nextVersion}, ${row.owner}, ${row.created_at}, ${row.updated_at}, ${row.trashed_at}, ${row.page_title}`;
    const folderIsFree = notExists(BUILD.select(ONE).from(OTHER).where(eq(OTHER.folder, row.folder)));
    const free = and(isFree(row.id), folderIsFree, publicNameIsFree(row.public_name, row.id), isFirstPending(id, row.folder));
    // The live version is there already, made with the site, and takes its exported values and what it is said to hold.
    const exported = VERSION_COLUMNS.slice(1);
    const listed = fragment.join(exported.map((column) => fragment`j.value ->> ${fragment.raw(`'${column.name}'`)}`), fragment`, `);
    const taken = fragment.join(exported.slice(1).map((column) => fragment`${bare(column)} = excluded.${bare(column)}`), fragment`, `);
    const kept = fragment`SELECT ${row.folder}, ${listed} FROM json_each(${versionsWithContents(row.versions, contents)}) j WHERE ${CHANGED} ON CONFLICT (${bare(versions.folder)}, ${bare(versions.number)}) DO UPDATE SET ${taken}`;
    const idIsHeld = fragment`(EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.id} = ${row.id}) OR EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.public_name} = ${row.id}))`;
    const isHeld = fragment`SELECT ${idIsHeld} AS id_held, EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.folder} = ${row.folder}) AS folder_held`;

    // The upload is finished straight after the audit entry, so each statement up to the versions sees the one row the statement before it wrote.
    const results = await this.driver.batch([
      insertFrom(sites, columns, fragment`SELECT ${values} WHERE ${free}`),
      auditOfSite(signed, "imported", row.id, { versions: row.versions.length }),
      finishUpload(id),
      insertFrom(versions, VERSION_COLUMNS, kept),
      written(isHeld),
      siteById(row.id),
      uploadById(id),
    ]);
    const [held, made, waiting] = results.slice(-3);
    if (changed(results[0])) return done(made);

    const begun = uploadIn(waiting);
    if (begun?.state !== "pending" || begun.folder !== row.folder || begun.number !== 1) return { kind: "not_pending" };

    if (held?.rows[0]?.id_held === 1) return { kind: "id_taken" };

    if (held?.rows[0]?.folder_held === 1) return { kind: "folder_taken" };

    return { kind: "name_taken" };
  }

  async addUpload(upload: NewUpload, room: UploadRoom): ReturnType<UploadDatabase["addUpload"]> {
    requireDay(room.day);
    const manifest = manifestToText(upload.manifest);
    const bytes = upload.manifest.reduce((sum, file) => sum + file.size, 0);
    const row = { ...upload, state: "pending", plan: JSON.stringify(upload.plan), bytes, files: upload.manifest.length, dropped: "[]" };
    const checked = uploadFromRow(row);
    const { reading, fits } = roomOf(checked, room);
    // What the upload is measured against is read before it is recorded, so a refusal can say which room is full.
    const held = fragment`SELECT ${checked.id} AS id, ${checked.number} AS number, ${reading}`;
    const columns = [uploads.id, uploads.folder, uploads.number, uploads.owner, uploads.plan, uploads.manifest, uploads.bytes, uploads.files, uploads.created_at];
    const record = fragment`SELECT ${checked.id}, ${checked.folder}, ${checked.number}, ${checked.owner}, ${row.plan}, ${manifest}, ${checked.bytes}, ${checked.files}, ${checked.created_at} WHERE ${fits}`;
    const [files, writes] = [bare(declaredFiles.files), bare(declaredFiles.writes)];
    const added = fragment`${files} = ${files} + excluded.${files}, ${writes} = ${writes} + excluded.${writes}`;
    const counted = fragment`SELECT ${room.day}, ${checked.files}, ${room.writes} WHERE ${CHANGED} ON CONFLICT (${bare(declaredFiles.day)}) DO UPDATE SET ${added}`;

    const [before, inserted] = await this.driver.batch([
      written(held),
      insertFrom(uploads, columns, record),
      insertFrom(declaredFiles, [declaredFiles.day, declaredFiles.files, declaredFiles.writes], counted),
    ]);

    return changed(inserted) ? { kind: "done" } : this.#firstFull(before, checked, room, "writes_full");
  }

  async measureUpload(sized: UploadSize, room: UploadRoom): ReturnType<UploadDatabase["addUpload"]> {
    requireDay(room.day);
    const [before] = await readBatch(this.driver, [written(fragment`SELECT ${roomOf(sized, room).reading}`)]);

    return this.#firstFull(before, sized, room, "done");
  }

  async getUpload(id: UploadId): Promise<{ readonly upload: Upload; readonly manifest: readonly ManifestFile[] } | undefined> {
    const [found] = await this.driver.batch([built(BUILD.select({ ...UPLOAD_FIELDS, manifest: uploads.manifest }).from(uploads).where(eq(uploads.id, id)))]);
    const upload = uploadIn(found);
    if (upload === undefined) return undefined;

    return { upload, manifest: manifestFromText(String(found?.rows[0]?.manifest)) };
  }

  async getUploadFile(id: UploadId, path: string): Promise<{ readonly upload: Upload; readonly file: ManifestFile | undefined } | undefined> {
    // The engine reads one value out of the row: it walks no entry of the manifest.
    const file = fragment<string | null>`json_extract(${uploads.manifest}, '$.' || ${manifestKey(path)})`.as("file");
    const [found] = await this.driver.batch([built(BUILD.select({ ...UPLOAD_FIELDS, file }).from(uploads).where(eq(uploads.id, id)))]);
    const upload = uploadIn(found);
    if (upload === undefined) return undefined;

    const stored = found?.rows[0]?.file;
    if (typeof stored !== "string") return { upload, file: undefined };

    return { upload, file: fileUnderKey(stored, path) };
  }

  async getUploadFiles(id: UploadId, paths: readonly string[]): Promise<{ readonly upload: Upload; readonly files: readonly (ManifestFile | undefined)[] } | undefined> {
    // The engine reads one value out of the row for each key, and walks no other entry of the manifest. A key is written into the statement, which binds a hundred values at most, and is checked to be the letter and hex digits a key is made of.
    const keys = [...new Set(paths.map(manifestKey))];
    if (!keys.every((key) => MANIFEST_KEY.test(key))) throw new Error("a manifest key is not a letter and hex digits");

    const lists: Record<string, SQL.Aliased<string>> = {};
    for (let at = 0; at < keys.length; at += KEYS_PER_LIST) {
      const read = keys.slice(at, at + KEYS_PER_LIST).map((key) => fragment`json_extract(${uploads.manifest}, ${fragment.raw(`'$.${key}'`)})`);
      lists[`named_${at}`] = fragment<string>`json_array(${fragment.join(read, fragment`, `)})`.as(`named_${at}`);
    }

    const [found] = await this.driver.batch([built(BUILD.select({ ...UPLOAD_FIELDS, ...lists }).from(uploads).where(eq(uploads.id, id)))]);
    const upload = uploadIn(found);
    if (upload === undefined) return undefined;

    const row = found?.rows[0];

    return { upload, files: filesUnderKeys(Object.keys(lists).map((name) => String(row?.[name])), paths) };
  }

  async publishUploadAsSite(id: UploadId, draft: NewSite, signed: Signed, made: MadeWith = {}): Promise<Done | Refused<"name_taken" | "not_pending">> {
    const site = v.parse(NEW_SITE, draft);
    const [missingPage, bareFiles] = contentsValues(made.contents);
    const first = { bytes: site.bytes, files: site.files, missing_page: missingPage, bare_files: bareFiles };
    const publicName = publicNameOf(site);
    const detail = { access: site.access, public_name: publicName };
    // The first version, which the schema made with the site, is given its size and what it holds only when the site was made.
    const size = BUILD.update(versions).set(first).where(and(eq(versions.folder, site.folder), eq(versions.number, 1), CHANGED));
    const held = fragment`SELECT (EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.public_name} = ${publicName}) OR EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.id} = ${publicName})) AS held`;

    for (let attempt = 0; attempt < MINT_ATTEMPTS; attempt += 1) {
      const minted = this.mintId();
      // A copy's second entry follows the first, so it is written only when the site was made, and the upload is finished only after both.
      const copied = made.copiedFrom === undefined ? [] : [auditOfSite(signed, "duplicate", minted, { from: made.copiedFrom })];
      const answers = await this.driver.batch([
        insertSite(minted, site, signed, id),
        built(size),
        auditOfSite(signed, "create", minted, detail),
        ...copied,
        finishUpload(id),
        written(held),
        siteById(minted),
        uploadById(id),
      ]);
      const [inserted] = answers;
      const [taken, stored, waiting] = answers.slice(-3);
      if (changed(inserted)) return done(stored);

      if (uploadIn(waiting)?.state !== "pending") return { kind: "not_pending" };

      if (publicName !== null && taken?.rows[0]?.held === 1) return { kind: "name_taken" };
    }

    throw new Error(`no free site id in ${MINT_ATTEMPTS} tries`);
  }

  async publishUploadAsVersion(
    id: UploadId,
    version: UploadedVersion,
    signed: Signed,
  ): Promise<Published | Refused<"not_found" | "in_trash" | "name_taken" | "stale_number" | "not_pending">> {
    if (!Number.isSafeInteger(version.keep) || version.keep < 1) throw new RangeError(`a site keeps at least 1 version, not ${version.keep}`);

    const access = version.access?.access ?? null;
    const publicName = version.access === undefined ? null : publicNameOf(version.access);
    const settings = [...this.#accessWith(id, version.access, signed), ...this.#detailsWith(id, { access, publicName, details: version.details }, signed)];
    const inFolder = fragment`${sites.folder} = ${folderOf(id)}`;
    // The version takes the size its upload declared, only while the upload can be published and its site has the access asked with it.
    const publishable = fragment`${AN_UPLOAD.id} = ${id} AND ${hasAccess(id, access, publicName)} AND ${canPublish(id)}`;
    const [missingPage, bareFiles] = contentsValues(version.contents);
    const size = fragment`${AN_UPLOAD.bytes}, ${AN_UPLOAD.files}, ${missingPage}, ${bareFiles}`;
    const uploaded = fragment`SELECT ${AN_UPLOAD.folder}, ${AN_UPLOAD.number}, ${signed.at}, ${signed.by}, ${size} FROM ${uploads} ${AN_UPLOAD} WHERE ${publishable}`;
    const number = fragment<number>`(SELECT ${uploads.number} FROM ${uploads} WHERE ${uploads.id} = ${id})`;
    const entry = fragment`SELECT ${signed.at}, ${signed.by}, 'publish', ${sites.id}, ${sites.name}, json_object('version', ${sites.live_version}) FROM ${sites} WHERE ${inFolder} AND ${CHANGED}`;
    // The upload is finished with the versions beyond the highest kept, which the statement after it drops.
    const highest = fragment`(SELECT ${A_KEPT_VERSION.number} FROM ${versions} ${A_KEPT_VERSION} WHERE ${A_KEPT_VERSION.folder} = ${uploads.folder} ORDER BY ${A_KEPT_VERSION.number} DESC LIMIT ${version.keep})`;
    const dropped = fragment<string>`(SELECT json_group_array(${A_VERSION.number}) FROM ${versions} ${A_VERSION} WHERE ${A_VERSION.folder} = ${uploads.folder} AND ${A_VERSION.number} NOT IN ${highest})`;
    const isHeld = fragment`SELECT (EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.public_name} = ${publicName} AND ${sites.folder} <> ${folderOf(id)}) OR EXISTS (SELECT 1 FROM ${sites} WHERE ${sites.id} = ${publicName})) AS held`;
    // The site is read first, as it was before any setting asked with the version.
    const results = await this.driver.batch([
      sitesWhere(inFolder),
      ...settings,
      insertFrom(versions, VERSION_COLUMNS, uploaded),
      built(BUILD.update(sites).set({ live_version: number, page_title: version.page_title ?? null, updated_at: signed.at }).where(and(inFolder, CHANGED))),
      insertFrom(audit, AUDIT_COLUMNS, entry),
      built(BUILD.update(uploads).set({ state: "finished", manifest: "{}", dropped }).where(and(eq(uploads.id, id), CHANGED))),
      dropOldVersions(folderOf(id), version.keep),
      sitesWhere(inFolder),
      uploadById(id),
      written(isHeld),
    ]);
    const before = siteIn(results[0]);
    const [inserted, , , , , after, finished, held] = results.slice(settings.length + 1);
    const upload = uploadIn(finished);
    if (changed(inserted) && upload !== undefined && before !== undefined) return { ...done(after), before, dropped: upload.dropped };

    if (upload?.state !== "pending") return { kind: "not_pending" };

    const refusal = unreachable(siteIn(after));
    if (refusal !== undefined) return refusal;

    return { kind: held?.rows[0]?.held === 1 ? "name_taken" : "stale_number" };
  }

  async setUploadDropped(id: UploadId, dropped: readonly number[]): Promise<void> {
    const finished = and(eq(uploads.id, id), eq(uploads.state, "finished"));
    await this.driver.batch([built(BUILD.update(uploads).set({ dropped: JSON.stringify(dropped) }).where(finished))]);
  }

  async abandonUpload(id: UploadId): Promise<boolean> {
    const pending = and(eq(uploads.id, id), eq(uploads.state, "pending"));
    const [abandoned] = await this.driver.batch([built(BUILD.update(uploads).set({ state: "abandoned", manifest: "{}" }).where(pending))]);

    return changed(abandoned);
  }

  async removeUpload(id: UploadId): Promise<boolean> {
    const [removed] = await this.driver.batch([built(BUILD.delete(uploads).where(and(eq(uploads.id, id), ne(uploads.state, "pending"))))]);

    return changed(removed);
  }

  async listUploads(query: { readonly before: number; readonly limit: number; readonly after?: { readonly created_at: number; readonly id: UploadId } }): Promise<UploadsPage> {
    requirePage(query.limit);

    // One row more than the page shows whether another page follows.
    const beyond = fragment`(${uploads.created_at}, ${uploads.id}) > (${query.after?.created_at ?? -1}, ${query.after?.id ?? ""})`;
    const page = BUILD.select(UPLOAD_FIELDS).from(uploads).where(and(lt(uploads.created_at, query.before), beyond)).orderBy(asc(uploads.created_at), asc(uploads.id)).limit(query.limit + 1);
    const [listed] = await this.driver.batch([built(page)]);
    const listedUploads = (listed?.rows ?? []).slice(0, query.limit).map(uploadFromRow);
    const last = listedUploads.at(-1);
    if (last === undefined || (listed?.rows.length ?? 0) <= query.limit) return { uploads: listedUploads };

    return { uploads: listedUploads, next: { created_at: last.created_at, id: last.id } };
  }

  async readStorageWrites(day: string): Promise<{ readonly writes: number; readonly most: number } | undefined> {
    requireDay(day);
    const [read] = await this.driver.batch([written(fragment`SELECT (SELECT ${settings.value} FROM ${settings} WHERE ${settings.id} = 1) AS value, ${writesOf(day)} AS writes`)]);
    const stored = settingsIn(read);
    if (stored === undefined) return undefined;

    return { writes: Number(read?.rows[0]?.writes), most: stored.max_storage_writes_per_day };
  }

  async takeStorageWrite(day: string, spare: number): Promise<boolean> {
    requireDay(day);
    requireCount("the writes a day takes beyond its bound", spare);
    // The check and the count are one statement, so no two requests pass the bound together. An install that has stored no settings has no bound.
    const most = fragment`COALESCE((SELECT ${settings.value} ->> 'max_storage_writes_per_day' FROM ${settings} WHERE ${settings.id} = 1), ${NO_BOUND})`;
    const [taken] = await this.driver.batch([addWrites(day, 1, fragment`${writesOf(day)} < ${most} + ${spare}`)]);

    return changed(taken);
  }

  async addStorageWrites(day: string, writes: number): Promise<void> {
    requireDay(day);
    if (!Number.isSafeInteger(writes) || writes < 1) throw new RangeError(`a count of writes is a whole number of at least 1, not ${writes}`);

    await this.driver.batch([addWrites(day, writes, fragment`true`)]);
  }

  /** The first bound of its room an upload does not fit, from the reading taken before it; the day's bounds are read last. One that fits them all comes to `otherwise`: `writes_full` when the database did not record it, `done` when it was only measured. */
  async #firstFull(before: StatementResult | undefined, sized: UploadSize, room: UploadRoom, otherwise: "writes_full" | "done"): ReturnType<UploadDatabase["addUpload"]> {
    const measured = before?.rows[0];
    if (Number(measured?.own) >= room.own) return { kind: "own_full" };

    if (Number(measured?.folder_bytes) + sized.bytes > room.folderBytes) return { kind: "folder_full" };

    if (Number(measured?.total_bytes) + sized.bytes > room.totalBytes) return { kind: "total_full" };

    if (room.sites !== null && Number(measured?.sites) >= room.sites) return { kind: "sites_full" };

    const [day] = await readBatch(this.driver, [written(fragment`SELECT ${filesOf(room.day)} AS files, ${writesOf(room.day)} AS writes`)]);
    const [declared, spent] = [Number(day?.rows[0]?.files), Number(day?.rows[0]?.writes)];
    if (declared + sized.files > room.dayFiles) return { kind: "day_full", left: Math.max(0, room.dayFiles - declared) };

    return otherwise === "writes_full" || spent + room.writes > room.dayWrites ? { kind: "writes_full", left: Math.max(0, room.dayWrites - spent) } : { kind: "done" };
  }

  /** The statements that set the access asked with an upload, and their audit entry; none when no access is asked. */
  #accessWith(id: UploadId, access: SiteAccess | undefined, signed: Signed): Statement[] {
    if (access === undefined) return [];

    const publicName = publicNameOf(access);
    // A public name is free for a site when no site in another folder has it, and none has it as its id.
    const freeFor = (name: PublicName): SQL | undefined =>
      and(notExists(BUILD.select(ONE).from(OTHER).where(and(eq(OTHER.public_name, name), ne(OTHER.folder, sites.folder)))), notExists(BUILD.select(ONE).from(OTHER).where(eq(OTHER.id, name))));
    const differs = or(ne(sites.access, access.access), fragment`${sites.public_name} IS NOT ${publicName}`);
    const asked = and(fragment`${sites.folder} = ${folderOf(id)}`, differs, publicName === null ? undefined : freeFor(publicName), canPublish(id));

    return [
      built(BUILD.update(sites).set({ access: access.access, public_name: publicName }).where(asked)),
      auditWithUpload(signed, "access", id, { access: access.access, public_name: publicName }),
    ];
  }

  /** The statements that set the details asked with an upload, only once its site has the access asked with it, and their audit entry; none when no detail is asked. */
  #detailsWith(
    id: UploadId,
    asked: { readonly access: string | null; readonly publicName: string | null; readonly details: SiteDetails },
    signed: Signed,
  ): Statement[] {
    const given = v.parse(SITE_DETAILS, asked.details);
    const stored = storedDetails(given);
    const columns = Object.keys(stored) as (keyof typeof stored)[];
    if (columns.length === 0) return [];

    const differs = or(...columns.map((column) => fragment`${sites[column]} IS NOT ${stored[column] ?? null}`));
    const ready = and(fragment`${sites.folder} = ${folderOf(id)}`, differs, hasAccess(id, asked.access, asked.publicName), canPublish(id));

    return [built(BUILD.update(sites).set(stored).where(ready)), auditWithUpload(signed, "details", id, given)];
  }
}
