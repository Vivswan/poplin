// Core's object store on a bucket behind the S3 API, which `fetch` reaches and Signature Version 4 signs: a bucket at AWS, or at any store that answers the same API.
//
//   head        HEAD, with the hash asked for
//   read        GET with Range; an etag given is looked at first, by a HEAD, since a 304 would carry no type, size, or hash; a 416 is followed by one HEAD for the same reason
//   write       PUT, the declared hash as the signed payload hash, so the bucket itself refuses bytes of another hash and nothing is buffered to check them here
//   delete      DELETE
//   deleteMany  POST ?delete, a thousand keys a call, with no answer for the keys removed; a foreign key XML cannot carry is refused after the rest went
//   list        GET ?list-type=2, with the keys URL-encoded so the XML carries any of them
//
// The bucket lists at most 1000 keys a call and takes a key of up to 1024 bytes: core's list limit and its longest key stay inside both.

import { md5 } from "@noble/hashes/legacy.js";
import { AwsClient } from "aws4fetch";
import { base64ToUint8Array, uint8ArrayToBase64, uint8ArrayToHex } from "uint8array-extras";

import {
  type ByteRange,
  type ByteSpan,
  bufferBody,
  checkListOptions,
  checkWriteOptions,
  type Etag,
  type ForeignKey,
  HashMismatch,
  type HeadResult,
  isSha256,
  type ListCursor,
  type ListOptions,
  type ListPage,
  MAX_KEY_BYTES,
  type ObjectInfo,
  type ObjectKey,
  type ObjectStore,
  readListed,
  type ReadOptions,
  type ReadResult,
  resolveRange,
  type WriteBody,
  type WriteOptions,
} from "../storage";
import { OUTSIDE_STORE_BUDGET } from "../../records/call-budget";
import { escapeXml, readError, readListing, readRemovalErrors } from "./xml";

/** The service the bucket's API is signed as. */
export const SERVICE = "s3";

/** The characters `encodeURIComponent` leaves that the signature's own encoding does not. They are encoded too, so the address on the wire is the one that was signed, whatever a server decodes first. */
const LEFT_PLAIN = /[!'()*]/g;

/** A count as a header or a document writes it: digits alone. */
const DIGITS = /^\d+$/;

/** The most keys one batch removal takes. */
const DELETE_BATCH = 1000;

/** A character outside XML 1.0's own set (www.w3.org/TR/xml/#charsets), which no document names, escaped or not: a batch removal cannot name a key that holds one. Only a foreign key can. */
const XML_LEAVES_OUT = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;

/** The type HTTP gives bytes of unknown type; it stands in for an object stored without one. */
const UNTYPED = "application/octet-stream";

/** What stands for the body in a signature when its hash is not sent. */
const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";

/** Asks the bucket to answer the hash it keeps beside an object. */
const CHECKSUM_ASKED = { "x-amz-checksum-mode": "ENABLED" } as const;

/** How the bucket says a key holds nothing. Any other code with a 404, such as `NoSuchBucket`, is a failure of the store, not an absence. A HEAD's 404 carries no body, so it is read as this. */
const NO_SUCH_KEY = "NoSuchKey";

/** How the bucket says the bytes of a put are not the ones the hash given with it names: the hash header's code, and the signed payload hash's. */
const HASH_MISMATCH_CODES: ReadonlySet<string> = new Set(["BadDigest", "XAmzContentSHA256Mismatch"]);

/** The header of a part of an object, `bytes 0-9/10`: the part's first and last byte, and the whole object's size. */
const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;

/** The quotes around an etag as the bucket writes it. */
const QUOTED = /^"(.*)"$/s;

/** A space in a key of a listing asked for URL-encoded, as the bucket encodes it. */
const PLUS = /\+/g;

/** A bucket's name: the characters that make a label of a hostname and a segment of a path alike. */
const BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** The schemes `fetch` reaches. */
const HTTP_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:"]);

/** What ends a folder's prefix, and what the bucket groups the keys of a shallow listing at. */
const FOLDER_END = "/";

/** The namespace of the bucket's documents. */
const NAMESPACE = "http://s3.amazonaws.com/doc/2006-03-01/";

/** The parameters every listing sends: `ListObjectsV2`, with its keys URL-encoded. */
const LISTING = { "list-type": "2", "encoding-type": "url" } as const;

/** Where a bucket is: the API's origin, the bucket's name, the region it is signed for, and where the name goes in an address. */
export interface S3Place {
  /** The origin the API answers at, with no path and no slash at its end: `https://s3.us-east-1.amazonaws.com`, or `http://127.0.0.1:9000`. */
  readonly endpoint: string;

  /** The bucket's name, as `BUCKET_NAME` takes it. */
  readonly bucket: string;

  /** The region the requests are signed for: `us-east-1`, or `auto` where the API takes any. */
  readonly region: string;

  /** Where the bucket's name goes: `path` puts the object at `<endpoint>/<bucket>/<key>`, `host` at `<scheme>://<bucket>.<host>/<key>`. A bucket with a dot in its name goes by path at AWS, whose certificate covers one label. */
  readonly addressing: "path" | "host";
}

/** What signs the requests: an access key id and its secret. */
export interface S3Key {
  readonly id: string;
  readonly secret: string;
}

/**
 * Turns a stream of known length into one the platform sends with that length. A plain stream goes chunked, which the bucket refuses.
 * The one host that has such a stream passes it here (developers.cloudflare.com/workers/runtime-apis/request/#set-the-content-length-header); the store buffers otherwise.
 */
export type FixedLength = (stream: ReadableStream<Uint8Array>, size: number) => ReadableStream<Uint8Array>;

/** What a store may be given beside its place and its key. */
export interface S3StoreOptions {
  /** What sends the signed requests, each a `Request`; the platform's `fetch` when left out. */
  readonly fetch?: (request: Request) => Promise<Response>;

  /** The clock the signatures are dated by, in milliseconds since the epoch; the platform's when left out. */
  readonly now?: () => number;

  /** How a stream body of known length is sent; buffered whole when left out. */
  readonly fixedLength?: FixedLength;
}

/** What a refused request says: its status, and the code and message of its XML body where it has one. */
interface Refusal {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

/** The body a put sends, and its length in bytes. */
interface SentBody {
  readonly body: BodyInit;
  readonly size: number;
}

/** The address of the bucket itself, with no slash at its end: where a listing and a batch removal go. */
function bucketUrl(place: S3Place): string {
  if (place.addressing === "path") return `${place.endpoint}/${place.bucket}`;

  const { protocol, host } = new URL(place.endpoint);

  return `${protocol}//${place.bucket}.${host}`;
}

/** A text percent-encoded as the signature's canonical form encodes it: every byte but the unreserved characters. */
function encoded(text: string): string {
  return encodeURIComponent(text).replace(LEFT_PLAIN, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Refuse a place no address can be built at.
 *
 * @throws {TypeError} the endpoint is not an http or https origin as `S3Place` takes it, the bucket's name holds a character no hostname or path takes, the region is empty, or the bucket's own address cannot be built, as with the name before an IP address
 */
export function checkPlace(place: S3Place): void {
  const endpoint = URL.canParse(place.endpoint) ? new URL(place.endpoint) : undefined;
  if (endpoint === undefined || endpoint.origin !== place.endpoint || !HTTP_SCHEMES.has(endpoint.protocol)) {
    throw new TypeError(`an endpoint is an http or https origin with no path and no slash at its end, not ${JSON.stringify(place.endpoint)}`);
  }

  if (!BUCKET_NAME.test(place.bucket)) throw new TypeError(`a bucket's name is 3 to 63 of a-z, 0-9, . and -, not ${JSON.stringify(place.bucket)}`);

  // The signer would guess a region from the hostname in place of an empty one, and sign for the wrong one in silence.
  if (place.region === "") throw new TypeError("a region is named: us-east-1, or auto where the API takes any");

  if (!URL.canParse(bucketUrl(place)))
    throw new TypeError(`no address can be built for the bucket ${JSON.stringify(place.bucket)} at ${JSON.stringify(place.endpoint)} by ${place.addressing}`);
}

/** A moment as a signature writes it: `20260102T030405Z`. */
export function datetimeOf(at: number): string {
  return new Date(at).toISOString().replace(/[:-]|\.\d{3}/g, "");
}

/**
 * The address of one object: the bucket's, then the key with each segment percent-encoded, so that a key is read back as it was written.
 *
 * @param key - the key, with any folder prefix already before it
 */
export function objectUrl(place: S3Place, key: string): string {
  return `${bucketUrl(place)}/${key.split(FOLDER_END).map(encoded).join(FOLDER_END)}`;
}

/** A query string from its parameters, each encoded as the signature encodes it, so the bucket reads back exactly what was signed. */
function queryOf(parameters: Readonly<Record<string, string>>): string {
  return Object.entries(parameters)
    .map(([name, value]) => `${name}=${encoded(value)}`)
    .join("&");
}

/** An etag without the quotes the bucket writes around it. */
function unquoted(etag: string): Etag {
  return etag.replace(QUOTED, "$1") as Etag;
}

/** A key or a folder of a listing asked for URL-encoded, read back: a space comes as a plus, everything else percent-encoded. */
function decodeListed(text: string): string {
  return decodeURIComponent(text.replace(PLUS, " "));
}

/** The whole object's size: what the header of a part names, else the body's own length; `undefined` where neither is there, or is no whole number. */
function sizeOf(headers: Headers): number | undefined {
  const part = CONTENT_RANGE.exec(headers.get("Content-Range") ?? "");
  const text = part === null ? headers.get("Content-Length") : part[3];
  if (text === null || text === undefined || !DIGITS.test(text)) return undefined;

  const size = Number(text);

  return Number.isSafeInteger(size) ? size : undefined;
}

/**
 * What the headers of an answer say about the object. The hash is kept only where it is the one hash of the whole bytes: a multipart upload's composite, `<hash>-<parts>`, is none, and the hash of a part is not read at all.
 *
 * @param whole - whether the answer is of the whole object; a part's hash, where the bucket sends one, is the part's
 * @throws {Error} the answer names no size or no etag
 */
function infoOf(key: ObjectKey, headers: Headers, whole: boolean): ObjectInfo {
  const size = sizeOf(headers);
  const etag = headers.get("ETag");
  if (size === undefined || etag === null) throw new Error("the bucket answered an object with no size or no etag");

  const info = { key, size, etag: unquoted(etag), contentType: headers.get("Content-Type") ?? UNTYPED };
  const sha256 = whole ? headers.get("x-amz-checksum-sha256") : null;
  if (sha256 === null || !isSha256(sha256)) return info;

  return { ...info, sha256 };
}

/**
 * The bytes a body holds: the part its header names on a 206, else the whole object.
 *
 * @returns `undefined` where the bucket answered the whole object to a range that selects a part of it; a range that selects none was answered before this
 */
function spanOf(headers: Headers, size: number, range: ByteRange | undefined): ByteSpan | undefined {
  const part = CONTENT_RANGE.exec(headers.get("Content-Range") ?? "");
  if (part !== null) {
    const offset = Number(part[1]);

    return { offset, length: Number(part[2]) - offset + 1 };
  }

  const span = range === undefined ? undefined : resolveRange(range, size);
  if (span !== undefined && (span === "unsatisfiable" || span.offset !== 0 || span.length !== size)) return undefined;

  return { offset: 0, length: size };
}

/** A range as the `Range` header writes it. */
function rangeHeader(range: ByteRange): string {
  if ("suffix" in range) return `bytes=-${range.suffix}`;

  if (range.length === undefined) return `bytes=${range.offset}-`;

  return `bytes=${range.offset}-${range.offset + range.length - 1}`;
}

/** The headers of a read: the hash asked for, and the range. */
function readHeaders(range: ByteRange | undefined): Record<string, string> {
  const headers: Record<string, string> = { ...CHECKSUM_ASKED };
  if (range !== undefined) headers.Range = rangeHeader(range);

  return headers;
}

/** The document of a batch removal: every key, and no answer asked for the ones removed. */
function deleteDocument(keys: readonly string[]): string {
  const objects = keys.map((key) => `<Object><Key>${escapeXml(key)}</Key></Object>`).join("");

  return `<?xml version="1.0" encoding="UTF-8"?><Delete xmlns="${NAMESPACE}"><Quiet>true</Quiet>${objects}</Delete>`;
}

/** Read what a refused request says, its body consumed. */
async function refusalOf(response: Response): Promise<Refusal> {
  const { code, message } = readError(await response.text());

  return { status: response.status, code, message };
}

/** The failure a refused request is thrown as. */
function failure(refusal: Refusal): Error {
  const detail = [refusal.code, refusal.message].filter((part) => part !== "").join(": ");

  return new Error(detail === "" ? `the bucket answered ${refusal.status}` : `the bucket answered ${refusal.status}, ${detail}`);
}

/**
 * Take a 404: the key holds nothing where the bucket's code says so, or where no code came, as with a HEAD.
 *
 * @throws {Error} the 404 carries another code, `NoSuchBucket` among them, which is a failure of the store and no absence
 */
async function requireNoSuchKey(response: Response): Promise<void> {
  const refusal = await refusalOf(response);
  if (refusal.code !== "" && refusal.code !== NO_SUCH_KEY) throw failure(refusal);
}

/**
 * An `ObjectStore` on a bucket behind the S3 API. A key written past the store, which the key rules refuse, is listed as foreign and goes with its folder.
 *
 * An etag is the bucket's own: for an object put in one piece, a hash of the bytes, which a rewrite of the same bytes keeps; a bucket that encrypts with its own keys may give every write a new one.
 *
 * A list cursor is the bucket's continuation token.
 */
export class S3Store implements ObjectStore {
  readonly budget = OUTSIDE_STORE_BUDGET;

  readonly keyBytes = MAX_KEY_BYTES;

  readonly #place: S3Place;

  readonly #client: AwsClient;

  readonly #fetch: (request: Request) => Promise<Response>;

  readonly #now: (() => number) | undefined;

  readonly #fixedLength: FixedLength | undefined;

  /**
   * @throws {TypeError} `checkPlace` refused the place
   */
  constructor(place: S3Place, key: S3Key, options: S3StoreOptions = {}) {
    checkPlace(place);
    this.#place = place;
    this.#client = new AwsClient({ accessKeyId: key.id, secretAccessKey: key.secret, service: SERVICE, region: place.region });
    // The platform's `fetch` is called as a function: called as a method of this store, it would refuse the receiver.
    this.#fetch = options.fetch ?? ((request) => fetch(request));
    this.#now = options.now;
    this.#fixedLength = options.fixedLength;
  }

  /** Sign one request and send it. The signature is dated by the store's clock where it has one, else by the platform's. */
  async #send(method: string, url: string, init: { readonly headers?: Record<string, string>; readonly body?: BodyInit } = {}): Promise<Response> {
    const aws = this.#now === undefined ? {} : { datetime: datetimeOf(this.#now()) };
    const request = await this.#client.sign(url, { method, headers: init.headers, body: init.body, aws });
    // Called through a local, so a platform `fetch` given as the option is called as a function, never as a method of this store.
    const send = this.#fetch;

    return send(request);
  }

  /**
   * Take an answer that says nothing beyond its status.
   *
   * @throws {Error} the status is no success
   */
  async #done(response: Response): Promise<void> {
    if (!response.ok) throw failure(await refusalOf(response));

    await response.body?.cancel();
  }

  /**
   * What a read given an etag answers from one HEAD: the key holds nothing, the object is unchanged, or the range selects no byte of the size the HEAD gave, where a GET would be refused and cost a HEAD after.
   *
   * @returns `undefined` where the bytes are needed: the etag differs and the range selects some
   */
  async #lookedFirst(key: ObjectKey, range: ByteRange | undefined, ifNoneMatch: string): Promise<ReadResult | undefined> {
    const head = await this.head(key);
    if (head.kind === "missing") return head;

    if (head.info.etag === ifNoneMatch) return { kind: "not-modified", info: head.info };

    if (range !== undefined && resolveRange(range, head.info.size) === "unsatisfiable") return { kind: "range-not-satisfiable", info: head.info };

    return undefined;
  }

  /** Answer a read without the object's bytes, by what the object is now: a 416 carries no type, size, or hash, and a range no size satisfies was never asked for. */
  async #lookedAgain(key: ObjectKey, kindOf: (info: ObjectInfo) => "not-modified" | "range-not-satisfiable"): Promise<ReadResult> {
    const head = await this.head(key);
    if (head.kind === "missing") return head;

    return { kind: kindOf(head.info), info: head.info };
  }

  /** The body a put sends. A stream goes as the host sends one of known length, else buffered whole and held to the length it declared. */
  async #sentBody(body: WriteBody): Promise<SentBody> {
    if (body instanceof Uint8Array) return { body: body as Uint8Array<ArrayBuffer>, size: body.byteLength };

    if (body instanceof ArrayBuffer) return { body, size: body.byteLength };

    // The size is read before the wait: a stream's length is fixed when the call begins.
    const { stream, size } = body;
    if (!Number.isSafeInteger(size) || size < 0) throw new Error(`a stream's size is a whole number of bytes, not ${size}`);

    if (this.#fixedLength !== undefined) return { body: this.#fixedLength(stream, size), size };

    return { body: await bufferBody({ stream, size }), size };
  }

  /** Remove up to a thousand keys in one call. */
  async #deleteBatch(keys: readonly string[]): Promise<void> {
    const body = new TextEncoder().encode(deleteDocument(keys));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
    // The bucket takes a batch removal only with the MD5 of its document. The Workers runtime's digest has MD5 and Node's and bun's do not, so the library serves wherever core runs.
    const headers = { "Content-Type": "application/xml", "Content-MD5": uint8ArrayToBase64(md5(body)), "x-amz-content-sha256": uint8ArrayToHex(digest) };

    const response = await this.#send("POST", `${bucketUrl(this.#place)}/?delete`, { headers, body });
    if (!response.ok) throw failure(await refusalOf(response));

    const kept = readRemovalErrors(await response.text());
    if (kept.length > 0)
      throw new Error(`the bucket kept ${kept.length} of ${keys.length} keys: ${kept.map(({ key, code }) => `${key} (${code})`).join(", ")}`);
  }

  /** Read what the store keeps about an object, without its bytes. */
  async head(key: ObjectKey): Promise<HeadResult> {
    const response = await this.#send("HEAD", objectUrl(this.#place, key), { headers: CHECKSUM_ASKED });
    if (response.status === 404) {
      await requireNoSuchKey(response);

      return { kind: "missing" };
    }

    await this.#done(response);

    return { kind: "found", info: infoOf(key, response.headers, true) };
  }

  /**
   * Read an object or a range of it, in one call. A read given an etag looks at the object first, by a HEAD: an etag that matches answers `not-modified` in that one call, with the whole info,
   * where a 304 of a conditional GET would carry none of it and cost the HEAD after. One that does not match costs the GET too, unless that HEAD's size already says the range selects no byte.
   * A range the object does not hold costs a second call the same way otherwise. So a file costs the store two calls at most, whatever serving asks, which a conditional GET answered 304 and read again would not keep.
   *
   * A ranged read answers `info` without `sha256`: this store reads no hash with a part, whatever the bucket sends; a whole read and `head` carry it.
   */
  async read(key: ObjectKey, options: ReadOptions = {}): Promise<ReadResult> {
    const { range, ifNoneMatch } = options;
    // A range no size satisfies is not asked for: the bucket may read `bytes=-0` as no range at all, and would answer the whole object. The etag decides first, as HTTP does.
    if (range !== undefined && resolveRange(range, Number.MAX_SAFE_INTEGER) === "unsatisfiable") {
      return this.#lookedAgain(key, (info) => (ifNoneMatch === info.etag ? "not-modified" : "range-not-satisfiable"));
    }

    if (ifNoneMatch !== undefined) {
      const answered = await this.#lookedFirst(key, range, ifNoneMatch);
      if (answered !== undefined) return answered;
    }

    const response = await this.#send("GET", objectUrl(this.#place, key), { headers: readHeaders(range) });
    if (response.status === 416) {
      await response.body?.cancel();

      return this.#lookedAgain(key, () => "range-not-satisfiable");
    }

    if (response.status === 404) {
      await requireNoSuchKey(response);

      return { kind: "missing" };
    }

    if (!response.ok) throw failure(await refusalOf(response));

    const info = infoOf(key, response.headers, range === undefined);
    // A bucket may answer a range that selects no byte with the whole object and 200 instead of a 416: an empty object asked for its last byte, as HTTP lets it. The size it answered with decides.
    if (range !== undefined && !response.headers.has("Content-Range") && resolveRange(range, info.size) === "unsatisfiable") {
      await response.body?.cancel();

      return { kind: "range-not-satisfiable", info };
    }

    const span = spanOf(response.headers, info.size, range);
    if (span === undefined) {
      await response.body?.cancel();

      throw new Error("the bucket answered the whole object to a range that selects a part of it");
    }

    return { kind: "found", info, span, body: response.body ?? new Blob([]).stream() };
  }

  /**
   * Store an object, replacing whatever the key held.
   *
   * The bucket itself checks the bytes against a hash given with them, and stores nothing that differs.
   *
   * @throws {Error} a stream body ended at another length than its `size`; nothing was stored
   * @throws {HashMismatch} the bytes are not the ones `options.sha256` names; nothing was stored
   * @throws {TypeError} `checkWriteOptions` refused the options; nothing was stored
   */
  async write(key: ObjectKey, body: WriteBody, options: WriteOptions): Promise<ObjectInfo> {
    const { contentType, sha256 } = checkWriteOptions(options);
    const sent = await this.#sentBody(body);
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "x-amz-content-sha256": sha256 === undefined ? UNSIGNED_PAYLOAD : uint8ArrayToHex(base64ToUint8Array(sha256)),
    };
    // The bucket keeps the hash it is given under this header, and answers it to `head`.
    if (sha256 !== undefined) headers["x-amz-checksum-sha256"] = sha256;

    const response = await this.#send("PUT", objectUrl(this.#place, key), { headers, body: sent.body });
    if (!response.ok) {
      const refusal = await refusalOf(response);
      if (sha256 !== undefined && HASH_MISMATCH_CODES.has(refusal.code)) throw new HashMismatch();

      throw failure(refusal);
    }

    await response.body?.cancel();
    const etag = response.headers.get("ETag");
    if (etag === null) throw new Error("the bucket stored the object and answered no etag");

    const info = { key, size: sent.size, etag: unquoted(etag), contentType };
    if (sha256 === undefined) return info;

    return { ...info, sha256 };
  }

  /** Remove an object. A key that holds none is not an error; a bucket that is not there is. */
  async delete(key: ObjectKey): Promise<void> {
    const response = await this.#send("DELETE", objectUrl(this.#place, key));
    if (response.status === 404) {
      await requireNoSuchKey(response);

      return;
    }

    if (!response.ok) throw failure(await refusalOf(response));

    // The delete went through once the status says so; its body is dropped without a wait, since one whose cancel never settles would hold a caller cleaning up past a stop.
    response.body?.cancel().catch(() => undefined);
  }

  /**
   * Remove any number of objects, under keys of the store and under foreign keys alike, a thousand per call. Keys that hold none are skipped.
   *
   * @throws {Error} the bucket kept some of the keys, which the failure names; the calls before may have removed theirs.
   *   Or a foreign key holds a character XML leaves out, so no batch removal can name it: every other key went first, and the failure names the ones that stay
   */
  async deleteMany(keys: readonly ObjectKey[], foreign: readonly ForeignKey[]): Promise<void> {
    const unnamed = foreign.filter((key) => XML_LEAVES_OUT.test(key));
    const all = [...keys, ...foreign.filter((key) => !XML_LEAVES_OUT.test(key))];
    for (let at = 0; at < all.length; at += DELETE_BATCH) await this.#deleteBatch(all.slice(at, at + DELETE_BATCH));

    if (unnamed.length > 0) throw new Error(`a batch removal cannot name ${unnamed.length} foreign keys, which hold a character XML leaves out: ${unnamed.map((key) => JSON.stringify(key)).join(", ")}`);
  }

  /**
   * List one page of the keys that start with a prefix. A page may hold fewer objects than the limit while more remain.
   *
   * The bucket lists in UTF-8 byte order, which the contract suite holds it to with keys the two UTF orders sort apart.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to `MAX_LIST_LIMIT`
   * @throws {TypeError} `prefix` holds a lone surrogate or is not in NFC
   */
  async list(options: ListOptions): Promise<ListPage> {
    const limit = checkListOptions(options);
    const asked: Record<string, string> = { ...LISTING, prefix: options.prefix, "max-keys": String(limit) };
    if (options.cursor !== undefined) asked["continuation-token"] = options.cursor;

    if (options.shallow === true) asked.delimiter = FOLDER_END;

    const response = await this.#send("GET", `${bucketUrl(this.#place)}/?${queryOf(asked)}`);
    if (!response.ok) throw failure(await refusalOf(response));

    const listing = readListing(await response.text());
    const read = readListed(listing.entries.map((entry) => ({ key: decodeListed(entry.key), size: entry.size, etag: unquoted(entry.etag) })));
    const folders = listing.folders.map(decodeListed);
    if (listing.next === undefined) return { ...read, folders, more: false };

    return { ...read, folders, more: true, cursor: listing.next as ListCursor };
  }
}
