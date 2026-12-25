// The probe of a bucket of the person's own, at the install: whether the bucket answers the key, and whether it takes an upload's files straight.
//
//   1  a listing of one key under the folder                   missing: the endpoint, the region, the addressing, and the key hold; a head would answer 404 to no bucket and to no key alike
//   2  a ticket's PUT with the wrong hash                       refused by the bucket, which checks the hash itself; one taken fails the bucket, which checks nothing the Worker trusts it to
//   3  a ticket's PUT, read back, then the same PUT again       the first taken and read, the second refused: the bucket writes a key once
//   4  the probe's object deleted                               where one of its writes was taken, or may have been: an object it did not write is not its to remove; a stop of the run does not abort the delete, time alone bounds it
//
// 2 refused and 3's second write refused: an upload's files go to the bucket straight. That write taken: they pass through the Worker, which writes a key once itself. A dry run does 1 alone, and writes nothing.
// A key that may list and not write, write and not read, or write and not delete, is no key for the Worker: the bucket's row fails and says so. A status that answers none of the questions fails it too.
// A folder with an object named in a way no store of poplin's reads is refused: an install beside it would fail its every sweep. The look walks a folder that holds anything to its end for one; the probe reads its first key.
// The bucket's own words are never passed on: an error of the S3 API quotes the request, the key's id among them. Each failure is told in fixed words, by its status.

import { AFTER_STOP_MS, type Reach } from "@poplin/core/src/install/installer";
import type { UploadId } from "@poplin/core/src/records/upload";
import { withPrefix } from "@poplin/core/src/storage/prefixed";
import { S3Store } from "@poplin/core/src/storage/s3/store";
import { createS3Tickets } from "@poplin/core/src/storage/s3/tickets";
import { type ListPage, type ObjectKey, type ObjectStore, parseObjectKey, sha256Of } from "@poplin/core/src/storage/storage";
import type { Ticket } from "@poplin/core/src/storage/tickets";
import type { Mode } from "../../sync";
import { FOREIGN_FOLDER_WORDS, type NamedBucket, placeOf, type StorageKey } from "./own-bucket";

/** What the probe's object is named under the folder, before a part no other object has. */
const PROBE_NAME = "poplin-probe";

/** The bytes the probe writes; the hash of other bytes is what the bucket is to refuse. */
const PROBE_BYTES = new TextEncoder().encode("poplin probe\n");

/** The bytes whose hash the wrong ticket names. */
const OTHER_BYTES = new TextEncoder().encode("other bytes\n");

/** How long the probe's tickets live, in milliseconds: one minute, the probe takes seconds. */
const TICKET_LIFE = 60_000;

/** The status a bucket answers the second write of a key it holds, under `If-None-Match: *`. */
const ALREADY_THERE = 412;

/** The status of a write whose bytes are not the ones its hash names: 400, `BadDigest` at AWS, and at the stores of the API alike. */
const BAD_HASH = 400;

/** The status of a request the key may not make. */
const FORBIDDEN = 403;

/** The first status that is no success. */
const NOT_TAKEN = 300;

/** The first status of a failure of the bucket's own, or of a gateway before it, which may come after the write was committed. */
const SERVER_FAILURE = 500;

/** How the store's error names the status the bucket answered. */
const ANSWERED = /^the bucket answered (\d{3})\b/;

/** What a failure of the bucket is told in, by its status: fixed words, none of the bucket's. */
const WORDS = {
  "301": "the endpoint or the region is not the bucket's",
  "400": "the endpoint, the region, or the addressing is not the bucket's",
  "403": "the bucket refused the key",
  "404": "no bucket of that name answers at the endpoint",
  network: "no answer from the endpoint",
  other: "the bucket gave no usable answer",
  notStrict: "the bucket took a second signed upload for the same key",
  noHashCheck: "the bucket does not check the hash of a write: pick one that does",
  writeRefused: "the key may list the bucket and not write to it",
  readRefused: "the key may write to the bucket and not read from it",
  writeFailed: "the bucket did not take a signed write",
  writeUnsure: "the bucket, or a gateway before it, failed a signed write, which it may have taken",
  deleteRefused: "the key may write to the bucket and not delete from it; the probe's object is left under the folder as",
  deleteRefusedMaybe: "the bucket refused the probe's cleanup; its object, if the bucket took the write, is left under the folder as",
  deleteUnsure: "the probe's object may be left under the folder as",
  foreign: `the folder ${FOREIGN_FOLDER_WORDS}`,
} as const;

/**
 * What the probe found: a bucket the key may use, taking an upload's files straight, or not, with why where the probe found out, which a dry run does not;
 * or one the Worker cannot use, with why in fixed words, and the key of an object no store of poplin's reads where that is why.
 */
export type Probed =
  | { readonly ok: true; readonly direct: true }
  | { readonly ok: true; readonly direct: false; readonly why: string | undefined }
  | { readonly ok: false; readonly why: string }
  | { readonly ok: false; readonly why: string; readonly foreign: string };

/** What the look found under the folder: nothing, an object of somebody's, one named in a way no store of poplin's reads, with its key as the bucket lists it, or no answer, with why. */
export type Folder = { readonly kind: "empty" } | { readonly kind: "held" } | { readonly kind: "foreign"; readonly key: string } | { readonly kind: "unread"; readonly why: string };

/** Whether an error is the run's stop, which aborted the request: a person's, which no words of the bucket's answer. */
function isCancel(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** The status a thrown error names, as the words it is told in. */
function wordsOf(error: unknown): string {
  if (error instanceof TypeError) return WORDS.network;

  const status = error instanceof Error ? ANSWERED.exec(error.message)?.[1] : undefined;

  return status !== undefined && status in WORDS ? WORDS[status as keyof typeof WORDS] : WORDS.other;
}

/** The probe's own key for this run: a name no other object has, so what it removes is its own. */
function probeKey(): ObjectKey {
  const parsed = parseObjectKey(`${PROBE_NAME}-${crypto.randomUUID()}`);
  if (!parsed.ok) throw new Error(`the probe's key is no key: ${parsed.refusal}`);

  return parsed.key;
}

/** The store of the bucket's folder, reaching the bucket as the install reaches everything. */
function storeOf(bucket: NamedBucket, key: StorageKey, reach: Reach): ObjectStore {
  return withPrefix(new S3Store(placeOf(bucket), key, { fetch: (request) => reach.fetch(request), now: reach.now }), bucket.prefix);
}

/**
 * The store the probe's object is removed through: its requests the run's stop does not abort, each bounded by the time a step has after a stop, so a stopped run leaves no object of the probe's behind and still
 * has its time to report.
 */
function cleanupStoreOf(bucket: NamedBucket, key: StorageKey, reach: Reach): ObjectStore {
  return withPrefix(new S3Store(placeOf(bucket), key, { fetch: (request) => reach.fetchDespiteStop(request, { signal: AbortSignal.timeout(AFTER_STOP_MS) }), now: reach.now }), bucket.prefix);
}

/** Send one ticket's write, and answer its status; the body is dropped unread. */
async function put(reach: Reach, ticket: Ticket): Promise<number> {
  const response = await reach.fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body: PROBE_BYTES });
  const { status } = response;
  // The status is the answer, read before the body is dropped; the drop is not waited for, since a body whose cancel never settles would hold the probe past a stop, and a drop that fails says nothing of it.
  response.body?.cancel().catch(() => undefined);

  return status;
}

/**
 * How far the probe's writes went, set as each one answers: `none` taken; `possible`, one whose answer was lost or was a failure of the bucket's own, which it may have committed first; `confirmed`, one the
 * bucket said it took. What was taken or may have been is the probe's to remove, and nothing else is.
 */
interface Writes {
  wrote: "none" | "possible" | "confirmed";
}

/** The words of a write the bucket did not take: a refusal, or a failure of the bucket's own or a gateway's, after which the write may have been taken all the same. */
function failedWrite(status: number): string {
  return status >= SERVER_FAILURE ? WORDS.writeUnsure : WORDS.writeFailed;
}

/** Send one ticket's write and note how far it went: taken on a success; possibly taken on a failure of the bucket's own, a gateway's, or an answer that was lost, since the bucket may have committed it first. */
async function written(reach: Reach, ticket: Ticket, writes: Writes): Promise<number> {
  try {
    const status = await put(reach, ticket);
    if (status < NOT_TAKEN) writes.wrote = "confirmed";
    else if (status >= SERVER_FAILURE && writes.wrote === "none") writes.wrote = "possible";

    return status;
  } catch (error) {
    if (writes.wrote === "none") writes.wrote = "possible";

    throw error;
  }
}

/** Read the probe's object back: a key that may write and not read serves nothing. A stop of the run is passed on. */
async function readBack(store: ObjectStore, object: ObjectKey): Promise<Probed | undefined> {
  try {
    return (await store.head(object)).kind === "found" ? undefined : { ok: false, why: WORDS.other };
  } catch (error) {
    if (isCancel(error)) throw error;

    const why = wordsOf(error);

    return { ok: false, why: why === WORDS["403"] ? WORDS.readRefused : why };
  }
}

/**
 * Try the bucket as an upload's files reach it: one ticket's PUT with the wrong hash, one with the right one, read back, and that one again.
 *
 * @returns whether the bucket refused the second write, which is what lets a file go to it straight; one that took the wrong hash fails the bucket, since the Worker trusts a bucket's check of a write's hash and
 *   such a bucket would keep wrong bytes unseen; a key that may not write or read, or a status that answers no question, fails the bucket too
 */
async function triedDirect(bucket: NamedBucket, key: StorageKey, reach: Reach, object: ObjectKey, store: ObjectStore, writes: Writes): Promise<Probed> {
  const tickets = createS3Tickets(placeOf(bucket), key, { now: reach.now, prefix: bucket.prefix });
  const file = { path: object, size: PROBE_BYTES.byteLength, content_type: "text/plain", sha256: await sha256Of(PROBE_BYTES) };
  // The probe's upload is no record's: its id names the probe alone, and it ends after the shortest ticket would, so its tickets are signed.
  const upload = { id: "probe" as UploadId, expires: reach.now() + TICKET_LIFE };
  const [wrong] = (await tickets.issue(upload, [{ file: { ...file, sha256: await sha256Of(OTHER_BYTES) }, key: object }])) ?? [];
  const [right] = (await tickets.issue(upload, [{ file, key: object }])) ?? [];
  if (wrong === undefined || right === undefined) return { ok: false, why: WORDS.other };

  const wrongHash = await written(reach, wrong, writes);
  if (wrongHash === FORBIDDEN) return { ok: false, why: WORDS.writeRefused };

  if (wrongHash < NOT_TAKEN) return { ok: false, why: WORDS.noHashCheck };

  if (wrongHash !== BAD_HASH) return { ok: false, why: failedWrite(wrongHash) };

  const taken = await written(reach, right, writes);
  if (taken === FORBIDDEN) return { ok: false, why: WORDS.writeRefused };

  if (taken >= NOT_TAKEN) return { ok: false, why: failedWrite(taken) };

  const unread = await readBack(store, object);
  if (unread !== undefined) return unread;

  const again = await written(reach, right, writes);
  if (again === ALREADY_THERE) return { ok: true, direct: true };

  return again < NOT_TAKEN ? { ok: true, direct: false, why: WORDS.notStrict } : { ok: false, why: again >= SERVER_FAILURE ? WORDS.writeUnsure : WORDS.other };
}

/** A listed key as the bucket holds it: a store under a folder lists its keys, the foreign ones too, without the folder, and a person finds the object in the bucket under the whole key. */
function underFolder(bucket: NamedBucket, key: string): string {
  return `${bucket.prefix}${key}`;
}

/**
 * Remove the probe's own object.
 *
 * @param wrote - how far the write went: a refused delete of a write the bucket said it took leaves the object for sure, and says the key may not delete; of one it may have taken, the refusal alone is known
 * @returns nothing once it is gone; a delete the bucket refused or did not answer fails the bucket, and names the object that may be left behind: only a refusal says the key may not delete
 */
async function removed(store: ObjectStore, object: ObjectKey, wrote: "possible" | "confirmed"): Promise<Probed | undefined> {
  try {
    await store.delete(object);

    return undefined;
  } catch (error) {
    const why = wordsOf(error);
    if (why !== WORDS["403"]) return { ok: false, why: `${WORDS.deleteUnsure} ${object}: ${why}` };

    return { ok: false, why: `${wrote === "confirmed" ? WORDS.deleteRefused : WORDS.deleteRefusedMaybe} ${object}` };
  }
}

/**
 * Probe a bucket of the person's own.
 *
 * @param mode - `plan` reads whether the bucket answers and writes nothing; `apply` also tries the three signed writes, and removes what they wrote
 * @throws the run's stop, once what the probe wrote is removed, a stop during that removal included: a cancel ends the run as a cancel, not as a failure of the bucket. One whose cleanup failed ends on the
 *   bucket's failure instead, which names the object left, since that is what the person must learn
 */
export async function probeOwnBucket(bucket: NamedBucket, key: StorageKey, reach: Reach, mode: Mode): Promise<Probed> {
  const store = storeOf(bucket, key, reach);
  let page: ListPage;

  try {
    page = await store.list({ prefix: "", limit: 1 });
  } catch (error) {
    if (isCancel(error)) throw error;

    return { ok: false, why: wordsOf(error) };
  }

  // An install beside an object no store of poplin's reads, which a listing names as a foreign key, would fail its every sweep: such a folder is refused, not taken.
  const [foreign] = page.foreign;
  if (foreign !== undefined) return { ok: false, why: WORDS.foreign, foreign: underFolder(bucket, foreign) };

  if (mode === "plan") return { ok: true, direct: false, why: undefined };

  const object = probeKey();
  const writes: Writes = { wrote: "none" };
  let ended: Probed | { readonly cancelled: unknown };

  try {
    ended = await triedDirect(bucket, key, reach, object, store, writes);
  } catch (error) {
    ended = isCancel(error) ? { cancelled: error } : { ok: false, why: wordsOf(error) };
  }

  // What the probe wrote is removed whatever ended its writes, a cancel included: the cleanup's request is its own, which the stop does not abort.
  const left = writes.wrote === "none" ? undefined : await removed(cleanupStoreOf(bucket, key, reach), object, writes.wrote);
  if (left !== undefined) return left;

  if ("cancelled" in ended) throw ended.cancelled;

  // A stop during the cleanup itself is a stop all the same: the run ends as a cancel, not with a bucket that answered.
  reach.stopped.throwIfAborted();

  return ended;
}

/**
 * Read what the folder holds, as the look for an install does before a run: the install writes only under the folder, so one with a stranger's objects is taken only once a person said to.
 * A folder that holds anything is read to its end, since a person may say to take it: an object named in a way no store of poplin's reads refuses it wherever under it it stands.
 *
 * @returns the folder empty or held; foreign, with the key of the object no store of poplin's reads; or unread with why, which stops the look: an unread folder is not an empty one
 * @throws the run's stop: a cancel ends the run as a cancel, not as a folder unread
 */
export async function folderOf(bucket: NamedBucket, key: StorageKey, reach: Reach): Promise<Folder> {
  const store = storeOf(bucket, key, reach);

  try {
    let page = await store.list({ prefix: "", limit: 1 });
    // A page with nothing on it and more to come still says the folder holds something.
    if (page.objects.length === 0 && page.foreign.length === 0 && page.folders.length === 0 && !page.more) return { kind: "empty" };

    // A listing names a key no store of poplin's reads as a foreign key of its page: the pages are read until one names one, or to the end.
    while (page.foreign.length === 0 && page.more) page = await store.list({ prefix: "", cursor: page.cursor });
    const [foreign] = page.foreign;

    return foreign === undefined ? { kind: "held" } : { kind: "foreign", key: underFolder(bucket, foreign) };
  } catch (error) {
    if (isCancel(error)) throw error;

    return { kind: "unread", why: wordsOf(error) };
  }
}
