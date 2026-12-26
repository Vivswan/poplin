// Where a site's files sit in the bucket, how one folder of a version is listed, and how a version's or a site's files are removed.

import { stringToUint8Array } from "uint8array-extras";
import * as v from "valibot";

import type { Actor } from "../../auth/scopes";
import { POSITIVE } from "../../records/fields";
import type { SiteFolder } from "../../records/site";
import { type CheckedKey, deletePrefix, type ListCursor, MAX_LIST_LIMIT, type ObjectStore, parseObjectKey, sha256Of } from "../../storage/storage";
import { reachSite } from "../access/reach";
import { type Install, type Refused, refuse } from "../records";

/** What joins the segments of a path, and ends the prefix of a folder. */
const SEPARATOR = "/";

/** A folder key of the usual length, to measure a path against before the site's own folder is known. */
const ANY_FOLDER = "0".repeat(16) as SiteFolder;

/** The widest version number. A path is taken only when its key fits under it, so a site never stops taking a path as its versions grow. */
const WIDEST_VERSION = Number.MAX_SAFE_INTEGER;

/** The longest prefix a site's files can have, built once: every path of a long manifest is measured against it. */
const WIDEST_PREFIX = versionPrefix(ANY_FOLDER, WIDEST_VERSION);

/** What a page of one folder of a version may ask for. */
const FOLDER_QUERY = v.strictObject({
  version: POSITIVE,
  folder: v.optional(v.string(), ""),
  limit: v.optional(v.pipe(POSITIVE, v.maxValue(MAX_LIST_LIMIT)), MAX_LIST_LIMIT),
  cursor: v.optional(v.string()),
});

/** A path a publish takes, or the key rule it breaks. */
type CheckedFilePath = { readonly ok: true } | { readonly ok: false; readonly refusal: Extract<CheckedKey, { readonly ok: false }>["refusal"] };

/** One page of what one folder of a version holds, in the store's order. */
interface ListedFolder {
  /** A page that was answered, as every result of an action says. */
  readonly ok: true;

  /** The folders right in the folder, each by its path in the version, which `folder` takes to open it. */
  readonly folders: readonly string[];

  /** The files right in the folder, each by its path in the version, with its length in bytes. */
  readonly files: readonly { readonly path: string; readonly size: number }[];

  /** How many objects and folders right in the folder the page leaves out, their keys refused by the key rules: a folder counts once, however many keys it holds. */
  readonly foreign: number;

  /** What `cursor` takes to get the following page of this very listing; absent on the last. */
  readonly next?: string;

  /** How many files the whole version was published with. */
  readonly total: number;
}

/**
 * The prefix of every file of one version: `<folder>/v<number>/`.
 *
 * @returns a prefix that ends in `/`, so version 1 never covers version 10
 */
export function versionPrefix(folder: SiteFolder, number: number): string {
  return `${folder}/v${number}/`;
}

function keyUnder(prefix: string, path: string, keyBytes: number): CheckedKey {
  return parseObjectKey(`${prefix}${path}`, keyBytes);
}

/**
 * The key of one file of one version: `<folder>/v<number>/<path>`. This is the one place the key form is built.
 *
 * @param path - where the file sits in the site: segments joined by `/`, with none before the first
 * @param keyBytes - the longest key the store takes, `store.keyBytes`, for a path the store has not judged yet; the key rule alone, `MAX_KEY_BYTES`, for one an upload's manifest passed under the widest prefix
 * @returns the key, or the key rule the path breaks
 */
export function fileKey(folder: SiteFolder, number: number, path: string, keyBytes: number): CheckedKey {
  return keyUnder(versionPrefix(folder, number), path, keyBytes);
}

/**
 * Decide whether a publish takes a file at this path. Every publish asks this, and so does whatever lists files for one.
 *
 * The path is measured as the key of the longest prefix a site can have, against the store's own `keyBytes`, so a path that passes fits every site at every version in that store.
 *
 * @param path - where the file sits in the site: segments joined by `/`, with none before the first
 * @param keyBytes - the longest key the store takes, in UTF-8 bytes: `store.keyBytes`
 * @returns `ok`, or the first key rule the path breaks, of which `too-long` counts the prefix and the store's folder too
 */
export function checkFilePath(path: string, keyBytes: number): CheckedFilePath {
  const key = keyUnder(WIDEST_PREFIX, path, keyBytes);
  if (!key.ok) return key;

  return { ok: true };
}

/** The prefix of every file of a site, whatever the version: `<folder>/`. */
export function sitePrefix(folder: SiteFolder): string {
  return `${folder}/`;
}

/**
 * The key a folder of a version has: the prefix of everything in it, less the separator after it. This is the one rule that says whether a path names a folder, for one a caller asks for and for one a bucket names alike.
 *
 * @param top - the version's own prefix
 * @param folder - the folder's path in the version; the empty one a bucket names for a doubled slash right under the top breaks the empty-segment rule here, where `folderPrefix` reads it as the top a caller left out
 * @param keyBytes - the longest key the store takes, `store.keyBytes`; the separator's byte is kept out of the key's share, so the prefix fits a key, as a console's marker for the folder is one
 * @returns the key, or the key rule the path breaks
 */
function folderKey(top: string, folder: string, keyBytes: number): CheckedKey {
  return keyUnder(top, folder, keyBytes - SEPARATOR.length);
}

/**
 * The prefix of everything in one folder of a version: the folder's key and the separator after it, so no folder reaches outside its version.
 *
 * @param top - the version's own prefix
 * @param folder - the folder's path in the version; empty for the version's top
 * @param keyBytes - the longest key the store takes, `store.keyBytes`
 * @returns the prefix, or `undefined` for a path no file can lie under
 */
function folderPrefix(top: string, folder: string, keyBytes: number): string | undefined {
  if (folder === "") return top;

  const key = folderKey(top, folder, keyBytes);

  return key.ok ? `${key.key}${SEPARATOR}` : undefined;
}

/**
 * Mark the listing of one prefix: what the `next` of each of its pages starts with, so the `next` of one listing is told from a cursor of another.
 *
 * @returns the SHA-256 of the prefix in base64, which is as long for every prefix and names no folder
 */
async function listingMark(prefix: string): Promise<string> {
  return sha256Of(stringToUint8Array(prefix));
}

/**
 * List one page of what one folder of a kept version of a site holds, from the store: one listing a call, of that folder alone and of nothing inside its folders.
 * @param request - `site` is a reference to the site and `version` one of its kept versions; `folder` is the folder's path in the version, segments joined by `/`, and the version's top when left out;
 *   `limit` is 1 to 1000, of folders and files together; `cursor` is the `next` of the page before, of the same site, version, and folder
 * @returns the page, for the site's owner or an admin; a folder the version does not hold has neither folders nor files.
 *   An object right in the folder under a key no publish writes, or a folder whose own path breaks a key rule, is counted in `foreign` and shown nowhere.
 *   `no_such_version` for a version the site does not keep, or `bad_argument` naming the key that was refused: `folder` for a path no file can lie under,
 *   and `cursor` for one without this listing's mark, or with nothing after it: the `next` of another folder, of another version, or of the files before an import stored them anew. What follows the mark is the store's to judge
 * @throws {Error} the store failed, or refused the cursor
 */
export async function listFolder(
  install: Install,
  actor: Actor,
  request: v.InferInput<typeof FOLDER_QUERY> & { readonly site: string },
): Promise<ListedFolder | Refused<"not_set_up" | "bad_argument" | "not_found" | "not_allowed" | "no_such_version">> {
  const { site: reference, ...query } = request;
  const asked = v.safeParse(FOLDER_QUERY, query);
  if (!asked.success) return refuse("bad_argument", v.getDotPath(asked.issues[0])?.split(".")[0] ?? "query");

  const { version, folder, limit, cursor } = asked.output;
  const reached = await reachSite(install, actor, reference);
  if (!reached.ok) return reached;

  const kept = reached.site.versions.find((one) => one.number === version);
  if (kept === undefined) return refuse("no_such_version");

  const top = versionPrefix(reached.site.folder, version);
  const prefix = folderPrefix(top, folder, install.store.keyBytes);
  if (prefix === undefined) return refuse("bad_argument", "folder");

  const mark = await listingMark(prefix);
  // What the store itself gave, after the mark: nothing where the cursor is of another listing, or is the mark alone.
  const continued = cursor?.startsWith(mark) ? cursor.slice(mark.length) : "";
  if (cursor !== undefined && continued === "") return refuse("bad_argument", "cursor");

  const paging = cursor === undefined ? {} : { cursor: continued as ListCursor };
  const page = await install.store.list({ prefix, limit, shallow: true, ...paging });
  const named = page.folders.map((held) => held.slice(top.length, -SEPARATOR.length));
  // A bucket names a folder after any key under it, a Windows path written past the store among them: one the key rules refuse counts once among the foreign, however many keys it holds.
  const folders = named.filter((path) => folderKey(top, path, install.store.keyBytes).ok);
  const listed = {
    folders,
    files: page.objects.map((object) => ({ path: object.key.slice(top.length), size: object.size })),
    foreign: page.foreign.length + named.length - folders.length,
    total: kept.files,
  };
  if (!page.more) return { ok: true, ...listed };

  return { ok: true, ...listed, next: `${mark}${page.cursor}` };
}

/** Walk one prefix a page at a time while the budget lasts, and answer whether it is empty. A page costs two store calls. */
async function emptyPrefix(store: ObjectStore, prefix: string, budget: { pages: number }): Promise<boolean> {
  while (budget.pages > 0) {
    budget.pages -= 1;

    const { more } = await deletePrefix(store, prefix, 1);
    if (!more) return true;
  }

  return false;
}

/**
 * Remove everything under each prefix, foreign keys included, in order, as far as `maxPages` list pages go over all of them: two store calls a page.
 *
 * @param maxPages - the most pages to walk, a thousand keys each; the pages the store's budget gives one removal when left out
 * @returns the prefixes that may still hold objects: the store failed there, or the pages ran out. Empty when all went
 */
export async function removeFiles(store: ObjectStore, prefixes: readonly string[], maxPages: number = store.budget.removalPages): Promise<readonly string[]> {
  const left: string[] = [];
  const budget = { pages: maxPages };

  for (const prefix of prefixes) {
    try {
      if (!(await emptyPrefix(store, prefix, budget))) left.push(prefix);
    } catch {
      left.push(prefix);
    }
  }

  return left;
}
