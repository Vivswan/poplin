// The object store every product rule reads and writes through, with the key and byte-range rules its implementations share.

// `String.prototype.isWellFormed` is newer than the compile target, so this file names the library that types it.
/// <reference lib="es2024.string" />

import { compareUint8Arrays, uint8ArrayToBase64 } from "uint8array-extras";

/** The most objects one `list` call may ask for: no store is asked for a longer page. */
export const MAX_LIST_LIMIT = 1000;

/** The longest key a bucket takes, in UTF-8 bytes: the `keyBytes` of a store no folder takes a share of. A store's own bound is its `keyBytes`. */
export const MAX_KEY_BYTES = 1024;

/** What one page of a removal costs the store: a `list` and a `deleteMany`. Whatever reserves calls for a removal counts by it. */
export const REMOVAL_CALLS_PER_PAGE = 2;

/** What joins a key's segments, and what ends a folder's prefix. */
const KEY_SEPARATOR = "/";

/** A URL parser reads a literal backslash in a path as `/`, so no address names a key that holds one as written. */
const BACKSLASH = "\\";

/** The most UTF-8 bytes one UTF-16 unit of a string becomes. */
const MAX_BYTES_PER_UNIT = 3;

/** Segments a storage client or a URL parser would resolve away, as they read once percent-decoded. */
const DOT_SEGMENTS: ReadonlySet<string> = new Set([".", ".."]);

/** What starts a percent escape; a segment without one decodes to itself. */
const ESCAPE = "%";

/** Where a key has an empty segment: before a separator that starts it, between two in a row, or after one that ends it. */
const EMPTY_SEGMENT = /^\/|\/\/|\/$/;

/** How a segment that decodes to `.` or `..` starts: with a dot or with an escape. A key without such a start is not split to be searched. */
const DOT_SEGMENT_START = /(?:^|\/)[.%]/;

/** A character outside ASCII. Text without one is in NFC as it stands, so it is not normalised to be compared. */
const BEYOND_ASCII = /\P{ASCII}/u;

/** A control character, which the key rules refuse, or a surrogate left without its pair, which UTF-8 cannot carry. */
const UNSTORABLE_CHARACTER = /[\p{Cc}\p{Cs}]/u;

/** The two characters XML's character set leaves out of the plane (www.w3.org/TR/xml/#charsets): a bucket's batch removal names its keys in XML, and could name none that holds one. */
const XML_NONCHARACTER = /[\uFFFE\uFFFF]/;

/** A content type as poplin keeps one: printable ASCII with no space at either end, the one form every runtime stores and sends as it was given. Poplin takes no other, whatever a header could carry. */
const CONTENT_TYPE = /^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/;

/** A SHA-256 in base64, in its one spelling: 43 digits and a pad, the last digit carrying no bit past the 256th. Equal hashes are then equal texts. */
const SHA256_TEXT = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

/** Measures a key as the stores do. */
const UTF8 = new TextEncoder();

/** The budget of a store the host runs itself and counts among a thousand calls a request: a copy may fill a quarter, a removal walks 15 pages, and a run has 290, the host's 300 less the start of an instance. */
export const HOST_STORE_BUDGET: CallBudget = { pool: "host", request: 250, run: 290, removalPages: 15 };

/** The budget of a bucket reached by `fetch`, the smallest any store declares: 40 of the 50 outside calls the smallest host plan gives a request, and a run; a removal walks three pages, so a sweep step's five removals cost 30 and leave ten. */
export const OUTSIDE_STORE_BUDGET: CallBudget = { pool: "outside", request: 40, run: 40, removalPages: 3 };

declare const objectKeyBrand: unique symbol;
declare const foreignKeyBrand: unique symbol;
declare const etagBrand: unique symbol;
declare const listCursorBrand: unique symbol;

/**
 * A string that passed `parseObjectKey`; no other code can make one. The rules, one a line:
 * - 1 to 1024 UTF-8 bytes, in Unicode NFC, since a store may normalise keys to it and fold two spellings into one object.
 * - Segments joined by `/`, none empty (so no leading, trailing, or doubled slash) and none `.` or `..`.
 * - No control character, lone surrogate, U+FFFE, or U+FFFF, which XML leaves out.
 * - No backslash, which no address reaches: a URL parser reads a literal one in a path as `/`, and the serve refuses a path with a decoded one.
 * - `%` is an ordinary character, kept as written; the one escape refused is a segment that percent-decodes to `.` or `..` (`%2e`, `.%2E`), which a URL parser resolves away.
 * Whatever puts a key in a URL percent-encodes each segment, so no other escape can change the path.
 */
export type ObjectKey = string & { readonly [objectKeyBrand]: true };

/**
 * A key a bucket lists that the key rules refuse: one written past the store, by a console or another tool. Only a listing makes one, and only `deleteMany` takes one, so the folder it sits in can still be emptied.
 *
 * A console's folder is one: an empty object whose key ends in `/`, which the rules refuse as an empty segment.
 */
export type ForeignKey = string & { readonly [foreignKeyBrand]: true };

/**
 * A store's name for the bytes of one object, unquoted. Only a store makes one.
 *
 * It changes whenever a write changes the bytes. A write of the same bytes may keep it: a store may derive it from the content.
 */
export type Etag = string & { readonly [etagBrand]: true };

/** Where a listing stopped. It continues only a `list` call with the same prefix and the same `shallow`, on the store that made it. */
export type ListCursor = string & { readonly [listCursorBrand]: true };

/** Why a string is not an object key: `bad-character` is a control character or a lone surrogate, `noncharacter` is U+FFFE or U+FFFF, and `backslash` is one anywhere in the string. */
type KeyRefusal = "empty" | "too-long" | "bad-character" | "noncharacter" | "backslash" | "not-normalized" | "empty-segment" | "dot-segment";

/** A parsed key, or the first rule the string breaks. */
export type CheckedKey = { readonly ok: true; readonly key: ObjectKey } | { readonly ok: false; readonly refusal: KeyRefusal };

/** What a bucket says of one object it lists, under the key as the bucket holds it: what a store reads the objects and the foreign keys of a page from. */
export interface ListedObject {
  readonly key: string;
  readonly size: number;
  readonly etag: Etag;
}

/** What a listing tells about an object: enough to count its bytes and to delete it. */
interface ObjectSummary {
  /** The whole key, never the part after a listing prefix. */
  readonly key: ObjectKey;

  /** The whole object's length in bytes, also on a ranged read. */
  readonly size: number;

  /** What a visitor sends back as `ifNoneMatch` to ask whether the bytes have changed. */
  readonly etag: Etag;
}

/** Everything a store keeps about an object besides its bytes. */
export interface ObjectInfo extends ObjectSummary {
  /** The media type given at the write, served back as the `Content-Type` header. */
  readonly contentType: string;

  /** The SHA-256 of the bytes in base64, as the write that stored them declared it. An object written without one has none. */
  readonly sha256?: string;
}

/**
 * The bytes a read asks for, in the three forms an HTTP `Range` header has.
 *
 * `offset` alone runs to the end; `length` is cut at the end; `suffix` is the last so many bytes, the whole object when it has fewer.
 */
export type ByteRange = { readonly offset: number; readonly length?: number } | { readonly suffix: number };

/** The bytes a read returned: `length` bytes starting at `offset`, at least one except for an empty object read whole. */
export interface ByteSpan {
  readonly offset: number;
  readonly length: number;
}

/** How to narrow a read. With both set, `ifNoneMatch` is decided first, as HTTP does. */
export interface ReadOptions {
  /** The part of the object to return; the whole object when absent. */
  readonly range?: ByteRange;

  /** An etag in the store's unquoted form, as a visitor sent it; an equal one answers `not-modified`. */
  readonly ifNoneMatch?: string;
}

/** The answer to `head`. */
export type HeadResult = { readonly kind: "found"; readonly info: ObjectInfo } | { readonly kind: "missing" };

/**
 * The answer to `read`. `body` holds exactly the bytes of `span` and can be consumed once.
 *
 * `range-not-satisfiable` means the range selects no byte of the object; `info.size` is what a 416 reply reports.
 */
export type ReadResult =
  | { readonly kind: "found"; readonly info: ObjectInfo; readonly span: ByteSpan; readonly body: ReadableStream<Uint8Array> }
  | { readonly kind: "not-modified"; readonly info: ObjectInfo }
  | { readonly kind: "range-not-satisfiable"; readonly info: ObjectInfo }
  | { readonly kind: "missing" };

/** The bytes to store. A stream carries its length up front: a store may refuse one of unknown length. */
export type WriteBody = Uint8Array | ArrayBuffer | { readonly stream: ReadableStream<Uint8Array>; readonly size: number };

/** What is stored beside the bytes, and what the bytes are held to. */
export interface WriteOptions {
  /** The media type. `isContentType` says which one a store keeps; it is kept as written, without trimming, case folding, or normalising. */
  readonly contentType: string;

  /** The SHA-256 the bytes must have, in base64 as `isSha256` takes it. The store checks the bytes against it as they arrive, and keeps it for `head` to answer. */
  readonly sha256?: string | undefined;
}

/** Which keys a listing returns, and how they are paged. */
export interface ListOptions {
  /** Any well-formed string in NFC, not a key: `""` lists the whole store, `"blog/"` one folder. */
  readonly prefix: string;

  /** The most objects and folders in one page, counted together: 1 to `MAX_LIST_LIMIT`, which is the default. */
  readonly limit?: number;

  /** The cursor of the previous page; absent for the first. */
  readonly cursor?: ListCursor;

  /** `true` lists one level: an object whose key holds a `/` after the prefix is left out, and the folder it lies in is named in its place. */
  readonly shallow?: boolean;
}

/**
 * One page of a listing.
 *
 * Order: `objects` ascend by the UTF-8 bytes of their keys, which is code point order, within a page and from one page to the next. `foreign` and `folders` ascend the same way, each among themselves.
 *
 * A page may hold fewer objects than the limit, even none, while more remain: only `more` says whether to go on.
 *
 * A listing is not a snapshot. Of what it lists, an object that no write touches during the listing appears exactly once, and a folder is named exactly once while no write touches an object in it.
 */
export type ListPage = {
  /** The objects of the page, each by its whole key, in UTF-8 byte order. */
  readonly objects: readonly ObjectSummary[];

  /** The keys under the prefix the key rules refuse, written past the store. A shallow listing folds one inside a folder into that folder, as it folds an object. */
  readonly foreign: readonly ForeignKey[];

  /** The folders of a shallow listing, each as the prefix of every key in it, its last `/` included. Empty for any other listing. */
  readonly folders: readonly string[];
} & ({ readonly more: false } | { readonly more: true; readonly cursor: ListCursor });

/** One row of a listing answered from memory: an object, or a folder of a shallow listing. `last` is the last key the row stands for, which the following page goes on after. */
type HeldRow = { readonly last: string } & ({ readonly object: ListedObject } | { readonly folder: string });

/** One page of what a store holds in memory, as a bucket answers it: the objects of the page under the keys as held, the folders of a shallow listing, and the cursor of the page after it, `undefined` on the last. */
export interface HeldPage {
  readonly listed: readonly ListedObject[];
  readonly folders: readonly string[];
  readonly next: ListCursor | undefined;
}

/**
 * The most calls a store may be asked in one piece of work, as the store declares it from what its host allows. Whatever pages its calls reads its bound here, and nowhere else.
 */
export interface CallBudget {
  /** The pool the store's calls draw from: `host`, the host's own services, which the database's calls share, so a run's bound holds the two together; `outside`, requests to the outside, which the database's calls do not touch. */
  readonly pool: "host" | "outside";

  /** The most calls one request may make to the store. A copy fills a request up to it. */
  readonly request: number;

  /** The most calls one scheduled run may make to the store and to the outside together, with the database's where the pool is the host's. */
  readonly run: number;

  /** The list pages one removal of a folder walks before it leaves the rest to a later request or run, at two calls a page. */
  readonly removalPages: number;
}

/**
 * An object store: a bucket behind a provider's adapter, or memory in tests.
 *
 * Every answer the product acts on is a result variant. A method rejects only when the store itself fails, or where its `@throws` says so.
 *
 * What a call costs: `head`, `read`, `write`, and `list` are one request to the store each, and a `read` given an etag, or one whose range selects no byte of the object, may be two, the second to learn what it answers with.
 * Serving and the day's bound on writes are counted by this.
 */
export interface ObjectStore {
  /** The most calls the store takes from one request, one run, and one removal. */
  readonly budget: CallBudget;

  /** The longest key, in UTF-8 bytes: `MAX_KEY_BYTES` at a bucket, less its folder's prefix under `withPrefix`. Whatever measures a path against the store reads its bound here, and nowhere else. */
  readonly keyBytes: number;

  /** Read what the store keeps about an object, without its bytes. */
  head(key: ObjectKey): Promise<HeadResult>;

  /** Read an object, or the part of it `options.range` selects, unless `options.ifNoneMatch` names its current etag. */
  read(key: ObjectKey, options?: ReadOptions): Promise<ReadResult>;

  /**
   * Store an object, replacing whatever the key held.
   *
   * @throws {Error} a stream body ended at another length than its `size`; nothing was stored
   * @throws {HashMismatch} the bytes are not the ones `options.sha256` names; nothing was stored, and what the key held stays
   * @throws {TypeError} `checkWriteOptions` refused the options: `isContentType` refuses the content type, or `isSha256` the hash; nothing was stored
   */
  write(key: ObjectKey, body: WriteBody, options: WriteOptions): Promise<ObjectInfo>;

  /** Remove an object. A key that holds none is not an error. */
  delete(key: ObjectKey): Promise<void>;

  /** Remove any number of objects: ones under keys of the store, and ones under foreign keys a listing named. Keys that hold none are skipped, and a rejection may leave some removed. */
  deleteMany(keys: readonly ObjectKey[], foreign: readonly ForeignKey[]): Promise<void>;

  /**
   * List one page of the keys that start with a prefix. A key the key rules refuse is a foreign key of the page, never an object of it.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to `MAX_LIST_LIMIT`
   * @throws {TypeError} `prefix` holds a lone surrogate or is not in NFC
   */
  list(options: ListOptions): Promise<ListPage>;
}

/** What a write throws when its bytes are not the ones the hash it was given names. Nothing was stored. */
export class HashMismatch extends Error {
  constructor() {
    super("the bytes are not the ones the declared SHA-256 names");
    this.name = "HashMismatch";
  }
}

function isByteCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function isDotSegment(segment: string): boolean {
  if (!segment.includes(ESCAPE)) return DOT_SEGMENTS.has(segment);

  try {
    return DOT_SEGMENTS.has(decodeURIComponent(segment));
  } catch {
    // A malformed escape decodes to nothing, so a URL parser leaves the segment as it is.
    return false;
  }
}

function requireWellFormed(text: string, what: string): void {
  if (!text.isWellFormed()) throw new TypeError(`${what} holds a lone surrogate, which no store can keep`);
}

/**
 * Measure a text as every store measures a key.
 *
 * @returns how many bytes the text takes in UTF-8
 */
export function byteLength(text: string): number {
  return UTF8.encode(text).length;
}

/**
 * Decide whether a text fits in so many UTF-8 bytes. A text short enough to fit however its characters encode is not encoded to be measured.
 *
 * @returns `true` when `byteLength(text)` is at most `bytes`
 */
export function fitsBytes(text: string, bytes: number): boolean {
  return text.length * MAX_BYTES_PER_UNIT <= bytes || byteLength(text) <= bytes;
}

/**
 * Decide whether a string is an object key. This is the one place the key rules are enforced.
 *
 * @param keyBytes - the most bytes the key may have: the store's `keyBytes` for a key new to one store, or `MAX_KEY_BYTES`, the key rule alone, when left out
 * @returns the key, or the first rule it breaks
 */
export function parseObjectKey(raw: string, keyBytes: number = MAX_KEY_BYTES): CheckedKey {
  if (raw.length === 0) return { ok: false, refusal: "empty" };

  // First, so that a path with a backslash among other faults is refused for the backslash, the word the CLI prints.
  if (raw.includes(BACKSLASH)) return { ok: false, refusal: "backslash" };

  if (!fitsBytes(raw, keyBytes)) return { ok: false, refusal: "too-long" };

  if (UNSTORABLE_CHARACTER.test(raw)) return { ok: false, refusal: "bad-character" };

  if (XML_NONCHARACTER.test(raw)) return { ok: false, refusal: "noncharacter" };

  if (BEYOND_ASCII.test(raw) && raw.normalize("NFC") !== raw) return { ok: false, refusal: "not-normalized" };

  if (EMPTY_SEGMENT.test(raw)) return { ok: false, refusal: "empty-segment" };

  if (DOT_SEGMENT_START.test(raw) && raw.split(KEY_SEPARATOR).some(isDotSegment)) return { ok: false, refusal: "dot-segment" };

  return { ok: true, key: raw as ObjectKey };
}

/**
 * Read the objects a bucket listed as the objects and the foreign keys of a page: a key the rules refuse, which no key of the product can name, is foreign. This is the one place a listed key is judged.
 *
 * @param listed - what the bucket listed, in its order, which each answer keeps
 */
export function readListed(listed: Iterable<ListedObject>): Pick<ListPage, "objects" | "foreign"> {
  const objects: ObjectSummary[] = [];
  const foreign: ForeignKey[] = [];

  for (const { key, size, etag } of listed) {
    const parsed = parseObjectKey(key);
    if (parsed.ok) objects.push({ key: parsed.key, size, etag });
    else foreign.push(key as ForeignKey);
  }

  return { objects, foreign };
}

/**
 * Work out which bytes of an object a range selects. Every implementation's `read` answers by this rule.
 *
 * @param size - the whole object's length in bytes
 * @returns the span, or `unsatisfiable` when the range selects no byte, or when the range or `size` holds a number that is not a whole, safe byte count
 */
export function resolveRange(range: ByteRange, size: number): ByteSpan | "unsatisfiable" {
  if (!isByteCount(size)) return "unsatisfiable";

  if ("suffix" in range) {
    if (!isByteCount(range.suffix) || range.suffix === 0 || size === 0) return "unsatisfiable";

    const length = Math.min(range.suffix, size);

    return { offset: size - length, length };
  }

  if (!isByteCount(range.offset) || range.offset >= size) return "unsatisfiable";

  const rest = size - range.offset;
  if (range.length === undefined) return { offset: range.offset, length: rest };

  if (!isByteCount(range.length) || range.length === 0) return "unsatisfiable";

  return { offset: range.offset, length: Math.min(range.length, rest) };
}

/**
 * Decide whether text is a content type a file may be stored and served with. This is the one place that rule is written.
 *
 * @returns `false` for the empty string, for any character outside printable ASCII, a control character or a line break among them, and for a space at either end: poplin's own rule, which keeps a type as it was given on every runtime
 */
export function isContentType(text: string): boolean {
  return CONTENT_TYPE.test(text);
}

/**
 * Decide whether text is a SHA-256 as a file declares it and a store keeps it: the 32 bytes in base64, in the one spelling they have.
 *
 * @returns `false` for any other length, for a character outside the base64 alphabet, and for a last digit that carries bits a hash has not
 */
export function isSha256(text: string): boolean {
  return SHA256_TEXT.test(text);
}

/**
 * Work out the SHA-256 of bytes held in memory, with the platform's own digest.
 *
 * @returns the hash in base64, as `isSha256` takes it
 */
export async function sha256Of(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);

  return uint8ArrayToBase64(new Uint8Array(digest));
}

/**
 * Hold a body in memory: a copy of the bytes given, or a stream drained whole and held to the length it declared. The length is read before the first wait, as a stream's length is fixed when the call begins.
 *
 * @returns a fresh copy of the bytes, independent of the buffer given
 * @throws {Error} the stream held another number of bytes than its `size`
 */
export async function bufferBody(body: WriteBody): Promise<Uint8Array<ArrayBuffer>> {
  // A copy by construction: `slice` on a runtime's Buffer subclass shares the caller's memory.
  if (body instanceof Uint8Array) return new Uint8Array(body);

  if (body instanceof ArrayBuffer) return new Uint8Array(body.slice(0));

  const { stream, size } = body;
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (bytes.length !== size) throw new Error(`the stream held ${bytes.length} bytes, not the ${size} it declared`);

  return bytes;
}

/**
 * Hold bytes a store has in memory to the hash their write was given. A store that keeps its objects in memory calls it before it stores them.
 *
 * @param sha256 - the hash the write was given; none checks nothing
 * @throws {HashMismatch} the bytes have another hash
 */
export async function checkBytes(bytes: Uint8Array, sha256: string | undefined): Promise<void> {
  if (sha256 !== undefined && (await sha256Of(bytes)) !== sha256) throw new HashMismatch();
}

/**
 * Refuse what a store could not keep as written beside the bytes. Every implementation's `write` calls it first, and nowhere else decides this.
 *
 * @returns a copy of the options to store from, so a change the caller makes while the write is under way stores nothing unchecked
 * @throws {TypeError} `isContentType` refuses the content type, or `isSha256` the hash
 */
export function checkWriteOptions(options: WriteOptions): WriteOptions {
  const checked = { contentType: options.contentType, sha256: options.sha256 };
  requireWellFormed(checked.contentType, "the content type");

  if (!isContentType(checked.contentType)) throw new TypeError("the content type is not printable ASCII without a space at either end, the one form poplin keeps as written");

  if (checked.sha256 !== undefined && !isSha256(checked.sha256)) throw new TypeError("the hash is no SHA-256 in base64");

  return checked;
}

/**
 * Refuse a listing no store answers as asked. Every implementation's `list` calls it first, and nowhere else decides this.
 *
 * @returns the page limit, `MAX_LIST_LIMIT` when the options name none
 * @throws {TypeError} `prefix` holds a lone surrogate, which no store reads as written, or is not in NFC, the form every key has
 * @throws {RangeError} `limit` is not a whole number from 1 to `MAX_LIST_LIMIT`
 */
export function checkListOptions(options: ListOptions): number {
  requireWellFormed(options.prefix, "the list prefix");

  if (options.prefix.normalize("NFC") !== options.prefix) throw new TypeError("the list prefix is not in NFC, so no key starts with it");

  const limit = options.limit ?? MAX_LIST_LIMIT;
  const valid = Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIST_LIMIT;

  if (!valid) throw new RangeError(`a list limit is a whole number from 1 to ${MAX_LIST_LIMIT}, not ${limit}`);

  return limit;
}

/** A listing ascends by the UTF-8 bytes of its keys, which is not the order of a string comparison. */
function compareKeys(left: string, right: string): number {
  return compareUint8Arrays(UTF8.encode(left), UTF8.encode(right));
}

/** Fold sorted objects into the rows of one level under a prefix: an object right under it is a row, and the objects of one folder, which stand together, are one. */
function levelRows(sorted: readonly ListedObject[], prefix: string): HeldRow[] {
  const rows: HeldRow[] = [];

  for (const object of sorted) {
    const cut = object.key.indexOf(KEY_SEPARATOR, prefix.length);
    if (cut === -1) {
      rows.push({ last: object.key, object });
      continue;
    }

    const folder = object.key.slice(0, cut + 1);
    const before = rows.at(-1);
    if (before !== undefined && "folder" in before && before.folder === folder) rows.pop();

    rows.push({ last: object.key, folder });
  }

  return rows;
}

/**
 * Page everything a store holds in memory as a bucket would, before its keys are judged. A bucket in memory answers by it, so that it lists a key written past the store as a bucket does.
 *
 * A cursor is the last key its page stands for: the key of its last object, or the last key in its last folder.
 *
 * @param held - what the store keeps about each object, in any order; an object may hold more than its listing, and its listing alone is answered
 * @returns the page, always as full as the limit allows
 * @throws {TypeError} `checkListOptions` refused the prefix
 * @throws {RangeError} `checkListOptions` refused the limit
 */
export function pageHeld(held: Iterable<ListedObject>, options: ListOptions): HeldPage {
  const limit = checkListOptions(options);
  const { prefix, cursor } = options;
  const sorted = [...held].filter(({ key }) => key.startsWith(prefix) && (cursor === undefined || compareKeys(key, cursor) > 0));
  sorted.sort((left, right) => compareKeys(left.key, right.key));

  const rows: readonly HeldRow[] = options.shallow === true ? levelRows(sorted, prefix) : sorted.map((object) => ({ last: object.key, object }));
  const page = rows.slice(0, limit);
  const listed = page.flatMap((row) => ("object" in row ? [{ key: row.object.key, size: row.object.size, etag: row.object.etag }] : []));
  const folders = page.flatMap((row) => ("folder" in row ? [row.folder] : []));
  const last = page.at(-1);
  if (last === undefined || rows.length <= limit) return { listed, folders, next: undefined };

  return { listed, folders, next: last.last as ListCursor };
}

/**
 * Answer a listing from everything a store holds in memory: the page `pageHeld` gives, its keys read by `readListed`. Every implementation that holds its objects there lists by it, so each pages a level alike.
 *
 * @param held - what the store keeps about each object, in any order, as `pageHeld` takes it
 * @throws {TypeError} `checkListOptions` refused the prefix
 * @throws {RangeError} `checkListOptions` refused the limit
 */
export function listHeld(held: Iterable<ListedObject>, options: ListOptions): ListPage {
  const page = pageHeld(held, options);
  const read = readListed(page.listed);
  if (page.next === undefined) return { ...read, folders: page.folders, more: false };

  return { ...read, folders: page.folders, more: true, cursor: page.next };
}

/**
 * Remove everything under a folder, foreign keys included, a page at a time, for at most `maxPages` pages. A page costs two store calls: one `list` and one `deleteMany`.
 *
 * @param prefix - the folder, ending in `/`, so that `blog/` never reaches into `blog2/`
 * @param maxPages - the most pages to walk, a whole number from 1
 * @returns how many keys the pages held, objects and foreign keys together, and whether the page limit stopped the walk with keys left; a caller calls again, in a later request, while `more` is true
 * @throws {TypeError} `prefix` does not end in `/`, or `list` refuses it
 * @throws {RangeError} `maxPages` is not a whole number from 1
 */
export async function deletePrefix(store: ObjectStore, prefix: string, maxPages: number): Promise<{ readonly removed: number; readonly more: boolean }> {
  if (!prefix.endsWith(KEY_SEPARATOR)) throw new TypeError(`a folder prefix ends in ${KEY_SEPARATOR}, so it cannot match a longer folder name`);

  if (!(Number.isInteger(maxPages) && maxPages >= 1)) throw new RangeError(`a page limit is a whole number from 1, not ${maxPages}`);

  let removed = 0;
  let page = await store.list({ prefix });

  for (let walked = 1; ; walked += 1) {
    await store.deleteMany(
      page.objects.map((object) => object.key),
      page.foreign,
    );
    removed += page.objects.length + page.foreign.length;

    if (!page.more) return { removed, more: false };

    if (walked === maxPages) return { removed, more: true };

    page = await store.list({ prefix, cursor: page.cursor });
  }
}
