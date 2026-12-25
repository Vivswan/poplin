// An object store held in memory: the test double every core test runs against, and the demo's store, behaving as the store contract says. `save` hands out all it holds, so a host stopped at any moment goes on where it was.

import {
  bufferBody,
  type ByteSpan,
  checkBytes,
  checkWriteOptions,
  type Etag,
  type ForeignKey,
  type HeadResult,
  type ListOptions,
  type ListPage,
  listHeld,
  MAX_KEY_BYTES,
  type ObjectInfo,
  type ObjectKey,
  type ObjectStore,
  type ReadOptions,
  type ReadResult,
  resolveRange,
  type WriteBody,
  type WriteOptions,
} from "./storage";
import { HOST_STORE_BUDGET } from "../records/call-budget";

/** The type HTTP gives bytes of unknown type; it stands in for an object put without one. */
const UNTYPED = "application/octet-stream";

/** What the store keeps under one key: everything `head` answers but the key, and the bytes. */
interface Stored {
  readonly etag: Etag;
  readonly contentType: string;
  readonly sha256?: string;
  readonly bytes: Uint8Array;
}

/** One object as it is saved: what is kept under its key, and the key as the bucket holds it, a string. */
type SavedObject = Stored & { readonly key: string };

/** Everything a `MemoryStore` holds, as `save` hands it out. */
export interface SavedStore {
  /** Every object, in no order. */
  readonly objects: readonly SavedObject[];

  /** How many writes the store has taken: the next etag follows from it, so no etag is ever given twice. */
  readonly writes: number;
}

function infoOf(key: ObjectKey, stored: Stored): ObjectInfo {
  const info = { key, size: stored.bytes.length, etag: stored.etag, contentType: stored.contentType };
  if (stored.sha256 === undefined) return info;

  return { ...info, sha256: stored.sha256 };
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller): void {
      if (bytes.length > 0) controller.enqueue(bytes);

      controller.close();
    },
  });
}

/**
 * An `ObjectStore` that keeps its objects in this instance, or in what `save` hands out and a new store takes back. Its objects sit under the key as a bucket holds one, a string, so `putRaw` can hold what a person writes into a bucket past the store.
 *
 * It differs from a store that hashes the content in one stated way: every write gets a fresh etag, equal bytes included. An etag stays the same across a save, since a browser may hold a copy under it.
 *
 * A list cursor is the last key its page stands for, as `listHeld` makes it.
 */
export class MemoryStore implements ObjectStore {
  readonly budget = HOST_STORE_BUDGET;

  readonly keyBytes = MAX_KEY_BYTES;

  readonly #objects = new Map<string, Stored>();

  #writes: number;

  /** @param saved - what `save` handed out earlier; an empty store when left out */
  constructor(saved: SavedStore = { objects: [], writes: 0 }) {
    for (const { key, ...stored } of saved.objects) this.#objects.set(key, stored);

    this.#writes = saved.writes;
  }

  /**
   * Hand out everything the store holds now.
   *
   * @returns the objects and the count of writes; the bytes are the store's own, which no later write changes
   */
  save(): SavedStore {
    return { objects: [...this.#objects].map(([key, stored]) => ({ key, ...stored })), writes: this.#writes };
  }

  /**
   * Store bytes under any key, as the bucket's own door takes them past the store: what a console or another tool puts there. A listing names a key the key rules refuse as foreign.
   *
   * @param key - the key as the bucket holds it, under no rule
   */
  putRaw(key: string, bytes: Uint8Array): void {
    this.#writes += 1;
    this.#objects.set(key, { etag: `memory-${this.#writes}` as Etag, contentType: UNTYPED, bytes: new Uint8Array(bytes) });
  }

  /** Read what the store keeps about an object, without its bytes. */
  async head(key: ObjectKey): Promise<HeadResult> {
    const stored = this.#objects.get(key);
    if (stored === undefined) return { kind: "missing" };

    return { kind: "found", info: infoOf(key, stored) };
  }

  /** Read an object or a range of it; the body is a copy, so a later write never changes bytes already handed out. */
  async read(key: ObjectKey, options: ReadOptions = {}): Promise<ReadResult> {
    const stored = this.#objects.get(key);
    if (stored === undefined) return { kind: "missing" };

    const info = infoOf(key, stored);
    if (options.ifNoneMatch === info.etag) return { kind: "not-modified", info };

    let span: ByteSpan | "unsatisfiable" = { offset: 0, length: info.size };
    if (options.range !== undefined) span = resolveRange(options.range, info.size);

    if (span === "unsatisfiable") return { kind: "range-not-satisfiable", info };

    const bytes = stored.bytes.slice(span.offset, span.offset + span.length);

    return { kind: "found", info, span, body: streamOf(bytes) };
  }

  /**
   * Store an object, replacing whatever the key held.
   *
   * @throws {Error} a stream body ended at another length than its `size`; nothing was stored
   * @throws {HashMismatch} the bytes are not the ones `options.sha256` names; nothing was stored
   * @throws {TypeError} `checkWriteOptions` refused the options; nothing was stored
   */
  async write(key: ObjectKey, body: WriteBody, options: WriteOptions): Promise<ObjectInfo> {
    const { contentType, sha256 } = checkWriteOptions(options);
    const bytes = await bufferBody(body);
    await checkBytes(bytes, sha256);
    this.#writes += 1;

    const stored: Stored = { etag: `memory-${this.#writes}` as Etag, contentType, ...(sha256 === undefined ? {} : { sha256 }), bytes };
    this.#objects.set(key, stored);

    return infoOf(key, stored);
  }

  /** Remove an object. A key that holds none is not an error. */
  async delete(key: ObjectKey): Promise<void> {
    this.#objects.delete(key);
  }

  /** Remove any number of objects, under keys of the store and under foreign keys alike. Keys that hold none are skipped. */
  async deleteMany(keys: readonly ObjectKey[], foreign: readonly ForeignKey[]): Promise<void> {
    for (const key of [...keys, ...foreign]) this.#objects.delete(key);
  }

  /**
   * List one page of the keys that start with a prefix, always as many as the limit allows.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to `MAX_LIST_LIMIT`
   * @throws {TypeError} `prefix` holds a lone surrogate or is not in NFC
   */
  async list(options: ListOptions): Promise<ListPage> {
    return listHeld(
      [...this.#objects].map(([key, stored]) => ({ key, size: stored.bytes.length, etag: stored.etag })),
      options,
    );
  }
}
