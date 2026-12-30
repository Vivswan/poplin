// A key that changes spelling between a signed address, a listing, a removal document, and a ticket leaves a published file unreachable, listed under another name, or undeleted.
// Every key the rules accept comes back the same from each step, by path and by host, bare and under a folder; every key they refuse is refused by its kind, and before any request where a folder takes it past the limit.

import { expect } from "bun:test";
import * as fc from "fast-check";

import type { ManifestFile, UploadId } from "../../packages/core/src/records/upload";
import { withPrefix } from "../../packages/core/src/storage/prefixed";
import { type S3Place, S3Store, type S3StoreOptions } from "../../packages/core/src/storage/s3/store";
import { createS3Tickets } from "../../packages/core/src/storage/s3/tickets";
import { type CheckedKey, type ListPage, type ObjectKey, type ObjectStore, parseObjectKey, sha256Of } from "../../packages/core/src/storage/storage";
import { type FakeS3, fakeS3 } from "../../packages/core/tests/storage/support/fake-s3";
import { objectKey } from "../../packages/core/tests/storage/support/storage-contract";
import { fuzzTarget } from "./config";

/** The longest key, in UTF-8 bytes, as the key rules and the bucket both take it. */
const MAX_KEY_BYTES = 1024;

/** The most bytes of a key another text is spliced into or appended to: short enough that no splice reaches the byte limit. */
const SHORT_KEY_BYTES = 256;

/** The moment every request is signed at. */
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

/** A key in the form the API takes, and nothing like a real one. */
const KEY = { id: "AKIAEXAMPLEEXAMPLE01", secret: "7".repeat(40) };

/** A bucket at a path-addressed endpoint with a port, as a server on this machine answers. */
const BY_PATH: S3Place = { endpoint: "http://127.0.0.1:9000", bucket: "example-sites", region: "us-east-1", addressing: "path" };

/** The same bucket addressed by its hostname. */
const BY_HOST: S3Place = { ...BY_PATH, endpoint: "https://s3.example.com", addressing: "host" };

/** The folder an install keeps its files under, where the store is seen through one. */
const FOLDER = "installs/one/";

/** An upload that ends a day after its tickets are signed. */
const UPLOAD = { id: "upload-of-the-fuzz" as UploadId, expires: NOW + 86_400_000 };

/** The bytes a ticket sends. */
const PAGE = new TextEncoder().encode("<p>a page</p>");

/** The options of every write: one content type, so the generated inputs are keys and bytes alone. */
const TEXT = { contentType: "text/plain" } as const;

/** A path segment or a query value as the signature's canonical form writes it: unreserved characters plain, every other byte an uppercase percent escape. Another spelling is signed under one name and sent under another. */
const CANONICAL_SEGMENT = /^(?:[A-Za-z0-9._~-]|%(?!2[DE]|3\d|4[1-9A-F]|5[0-9AF]|6[1-9A-F]|7[0-9AE])[0-9A-F]{2})*$/;

/** The characters a URL, a query string, a signature's canonical form, or an XML document treats specially: each one a character a key may hold. */
const SPECIALS = ["%", "+", " ", "'", "(", ")", "*", "!", "$", "&", "=", "@", ",", ";", ":", "?", "#", "[", "]", "<", ">", '"', "{", "}", "|", "^", "`"];

/** Text an XML document reads otherwise than as written unless it is escaped: an entity, a character reference, the listing's own tags, and the marks of a section and a comment. */
const XML_TOKENS = ["&amp;", "&lt;", "&gt;", "&quot;", "&apos;", "&#60;", "&#x3C;", "<Key>", "</Key>", "]]>", "<!--", "-->"];

/** Text that looks like an escape or a dot segment without being one, and characters outside ASCII in NFC: the byte order mark, a line separator, and two-, three-, and four-byte characters. */
const LOOKALIKES = [".", "..", "...", "%2e", "%2E", "%2F", "%25", "%zz", "%", "%c0%ae", "\ufeff", "\u2028", "\u00e9", "\u65e5\u672c", "\uff5e", "\u{1f600}"];

/** Characters of one, two, three, and four bytes, so a key padded with one lands on any byte count or just under it. */
const PAD_UNITS = ["x", "\u00e9", "\u65e5", "\u{1f600}"];

/** The most bytes a pad can fall short of the count it was asked for: one less than the widest unit. */
const PAD_SLACK_BYTES = Math.max(...PAD_UNITS.map((unit) => Buffer.byteLength(unit))) - 1;

/** A control character, or half a surrogate pair. */
const BAD_CHARACTERS = ["\0", "\t", "\n", "\r", "\u001b", "\u007f", "\u0085", "\ud83d", "\udc00"];

/** Text that NFC spells otherwise: a letter and its combining mark, the Angstrom sign, a kana and its voicing mark. */
const UNNORMALIZED = ["e\u0301", "A\u030a", "\u212b", "\u304b\u3099"];

/** A segment a URL parser resolves away: written plain, or percent-encoded in either case, or half and half. */
const DOT_SEGMENTS = [".", "..", "%2e", "%2E", "%2e%2e", ".%2E", "%2e."];

/** Why the key rules refuse a string. */
type Refusal = Extract<CheckedKey, { ok: false }>["refusal"];

/** A string the key rules refuse, with the kind of its refusal. */
interface RefusedKey {
  readonly raw: string;
  readonly refusal: Refusal;
}

/** One way the store reaches the bucket: by path or by host, bare or under a folder. */
interface Setup {
  readonly place: S3Place;
  readonly folder: string;
}

/** What a shallow listing names, by key alone. */
interface Level {
  readonly objects: readonly string[];
  readonly folders: readonly string[];
}

/** Registers one property of this target under the fuzz budget. */
const property = fuzzTarget(import.meta.file);

/** A run of the characters a file name is usually made of. */
const runs = fc.stringMatching(/^[A-Za-z0-9_~-]{1,8}$/);

/** A few printable graphemes, in NFC. */
const graphemes = fc.string({ unit: "grapheme", minLength: 1, maxLength: 3 }).map((text) => text.normalize("NFC"));

/** One piece of a segment. */
const pieces = fc.oneof(
  { arbitrary: runs, weight: 4 },
  { arbitrary: fc.constantFrom(...SPECIALS), weight: 3 },
  { arbitrary: fc.constantFrom(...XML_TOKENS), weight: 1 },
  { arbitrary: fc.constantFrom(...LOOKALIKES), weight: 2 },
  { arbitrary: graphemes, weight: 2 },
);

/** One segment of a key, stitched from a few pieces. */
const segments = fc.array(pieces, { minLength: 1, maxLength: 4 }).map((parts) => parts.join(""));

/** A key the rules accept, of at most `SHORT_KEY_BYTES`. */
const shortKeys = fc
  .array(segments, { minLength: 1, maxLength: 6 })
  .map((parts) => parts.join("/"))
  .filter((raw) => parseObjectKey(raw).ok && Buffer.byteLength(raw) <= SHORT_KEY_BYTES);

/** A key the rules accept, of any length up to the limit; a counterexample shrinks toward a short one. */
const keys = fc.oneof({ withCrossShrink: true }, shortKeys, padded(shortKeys, fc.integer({ min: 0, max: MAX_KEY_BYTES })));

/** Every way the store reaches the bucket. */
const setups: fc.Arbitrary<Setup> = fc.record({ place: fc.constantFrom(BY_PATH, BY_HOST), folder: fc.constantFrom("", FOLDER) });

/** A setup and a key that fits under its folder. */
const fittingKeys = fc.tuple(setups, keys).filter(([setup, raw]) => fits(setup, raw));

/** A setup and two different keys that fit under its folder. */
const fittingPairs = fc.tuple(setups, keys, keys).filter(([setup, raw, other]) => raw !== other && fits(setup, raw) && fits(setup, other));

/** A key that fits alone and not under `FOLDER`: more than the limit less the folder, and at most the limit. */
const overlongUnderFolder = padded(shortKeys, fc.integer({ min: MAX_KEY_BYTES - Buffer.byteLength(FOLDER) + PAD_SLACK_BYTES + 1, max: MAX_KEY_BYTES }));

/** A string the rules refuse, one row for each kind, each built so that no earlier rule fires first. */
const refusedKeys: fc.Arbitrary<RefusedKey> = fc.oneof(
  fc.constant({ raw: "", refusal: "empty" as const }),
  spliced(shortKeys, ["\\"], "backslash"),
  padded(shortKeys, fc.integer({ min: MAX_KEY_BYTES + PAD_SLACK_BYTES + 1, max: 2 * MAX_KEY_BYTES })).map((raw) => ({ raw, refusal: "too-long" as const })),
  spliced(shortKeys, BAD_CHARACTERS, "bad-character"),
  spliced(shortKeys, ["\ufffe", "\uffff"], "noncharacter"),
  spliced(shortKeys, UNNORMALIZED, "not-normalized"),
  fc.oneof(
    shortKeys.map((key) => `/${key}`),
    shortKeys.map((key) => `${key}/`),
    fc.tuple(shortKeys, shortKeys).map(([first, second]) => `${first}//${second}`),
  ).map((raw) => ({ raw, refusal: "empty-segment" as const })),
  fc.tuple(shortKeys, fc.constantFrom(...DOT_SEGMENTS), fc.nat()).map(([key, dots, at]) => {
    const parts = key.split("/");
    const cut = at % (parts.length + 1);

    return { raw: [...parts.slice(0, cut), dots, ...parts.slice(cut)].join("/"), refusal: "dot-segment" as const };
  }),
);

function fits(setup: Setup, raw: string): boolean {
  return Buffer.byteLength(setup.folder + raw) <= MAX_KEY_BYTES;
}

/** A key grown at its end toward a wanted byte count with whole characters of one unit: a shorter key lands on the count or up to `PAD_SLACK_BYTES` under it, and a longer one stays as it is. */
function padded(keys: fc.Arbitrary<string>, wanted: fc.Arbitrary<number>): fc.Arbitrary<string> {
  return fc.tuple(keys, fc.constantFrom(...PAD_UNITS), wanted).map(([key, unit, bytes]) => key + unit.repeat(Math.max(0, Math.floor((bytes - Buffer.byteLength(key)) / Buffer.byteLength(unit)))));
}

/** A key with a fragment put in between two of its characters, never inside one, so the fragment alone is what the rules refuse. */
function spliced(keys: fc.Arbitrary<string>, fragments: readonly string[], refusal: Refusal): fc.Arbitrary<RefusedKey> {
  return fc.tuple(keys, fc.constantFrom(...fragments), fc.nat()).map(([key, fragment, at]) => {
    const characters = Array.from(key);
    const cut = at % (characters.length + 1);

    return { raw: [...characters.slice(0, cut), fragment, ...characters.slice(cut)].join(""), refusal };
  });
}

/** The order a listing keeps: by the UTF-8 bytes of the keys. */
function byBytes(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

/** What a shallow listing under a prefix names, worked out from the keys alone: the objects right under it, and each folder there once, both in byte order. */
function level(held: readonly string[], prefix: string): Level {
  const under = held.filter((key) => key.startsWith(prefix)).sort(byBytes);
  const inFolder = (key: string): boolean => key.includes("/", prefix.length);

  return {
    objects: under.filter((key) => !inFolder(key)),
    folders: [...new Set(under.filter(inFolder).map((key) => key.slice(0, key.indexOf("/", prefix.length) + 1)))],
  };
}

function keysOf(page: ListPage): Level {
  return { objects: page.objects.map((object) => object.key), folders: page.folders };
}

/** The parts of some addresses that are not in the signature's canonical form: each path segment and each query value that `CANONICAL_SEGMENT` refuses. */
function offCanonical(hrefs: readonly string[]): string[] {
  return hrefs.flatMap((href) => {
    const url = new URL(href);
    const values = url.search.slice(1).split("&").map((pair) => pair.slice(pair.indexOf("=") + 1));

    return [...url.pathname.split("/"), ...values].filter((part) => !CANONICAL_SEGMENT.test(part));
  });
}

/** A store on a fresh bucket in memory, seen through the setup's folder, with the bucket beside it and the address of every request that went to it, refused ones included. */
function staged(setup: Setup): { readonly store: ObjectStore; readonly bucket: FakeS3; readonly sent: string[] } {
  const bucket = fakeS3({ accessKeyId: KEY.id, secret: KEY.secret, region: setup.place.region }, setup.place.bucket, () => NOW);
  const sent: string[] = [];
  const fetch: S3StoreOptions["fetch"] = (request) => {
    sent.push(request.url);

    return bucket.fetch(request);
  };

  return { store: withPrefix(new S3Store(setup.place, KEY, { fetch, now: () => NOW }), setup.folder), bucket, sent };
}

/** A read with its body drained to bytes, so one comparison covers the bytes and everything beside them. */
async function readBytes(store: ObjectStore, key: ObjectKey): Promise<unknown> {
  const result = await store.read(key);
  if (result.kind !== "found") return result;

  return { kind: result.kind, info: result.info, span: result.span, bytes: new Uint8Array(await new Response(result.body).arrayBuffer()) };
}

// Drift: a key spelled otherwise in the address, the listing's XML, the continuation token, or the removal document is a file unreachable, listed under another name, counted twice at a page's edge, or undeleted;
// an address or a query off the canonical form is signed under one name and sent under another, which a bucket that decodes first takes and another refuses.
property(
  "an accepted key is written, headed, read, listed bare, by its own prefix, shallow, and paged beside another, deleted, and batch deleted as the same key, in canonical addresses, by path and by host, bare and under a folder",
  fc.asyncProperty(fittingPairs, fc.uint8Array({ maxLength: 64 }), async ([setup, raw, other], bytes) => {
    const { store, bucket, sent } = staged(setup);
    const key = objectKey(raw);
    const parent = raw.slice(0, raw.lastIndexOf("/") + 1);

    const written = await store.write(key, bytes, TEXT);

    // One byte longer, so the two objects differ in size and etag and a listing is seen to give each its own.
    const second = await store.write(objectKey(other), new Uint8Array([...bytes, 0]), TEXT);

    const info = { key, size: bytes.length, etag: written.etag, contentType: TEXT.contentType };
    const both = [{ key, size: bytes.length, etag: written.etag }, { key: other, size: bytes.length + 1, etag: second.etag }].sort((left, right) => byBytes(left.key, right.key));
    const held = [...bucket.objects.keys()];
    const head = await store.head(key);
    const read = await readBytes(store, key);
    const bare = await store.list({ prefix: "" });
    const exact = await store.list({ prefix: raw });
    const first = await store.list({ prefix: "", limit: 1 });
    const next = first.more ? await store.list({ prefix: "", limit: 1, cursor: first.cursor }) : undefined;
    const underParent = await store.list({ prefix: parent, shallow: true });
    const top = await store.list({ prefix: "", shallow: true });
    await store.delete(key);
    const gone = await store.head(key);
    const kept = [...bucket.objects.keys()];
    await store.write(key, bytes, TEXT);
    await store.deleteMany([key, objectKey(other)], []);

    expect<unknown>([written, head, read]).toEqual([info, { kind: "found", info }, { kind: "found", info, span: { offset: 0, length: bytes.length }, bytes }]);
    expect<unknown>([bare.objects, bare.folders, exact.objects]).toEqual([both, [], both.filter((object) => object.key.startsWith(raw))]);
    expect<unknown>([first.objects, first.more, next?.objects, next?.more]).toEqual([[both[0]], true, [both[1]], false]);
    expect([keysOf(underParent), keysOf(top)]).toEqual([level([raw, other], parent), level([raw, other], "")]);
    expect<unknown>([held, gone, kept, [...bucket.objects.keys()]]).toEqual([[`${setup.folder}${raw}`, `${setup.folder}${other}`], { kind: "missing" }, [`${setup.folder}${other}`], []]);
    expect(offCanonical(sent)).toEqual([]);
  }),
);

// Drift: a ticket whose address spells the key otherwise than the canonical form, or leaves the folder out, is refused by the bucket or stores the file where no install serves it.
property(
  "an upload ticket for an accepted key names it in canonical segments and stores the file under that key, which head then finds with its hash, by path and by host, bare and under a folder",
  fc.asyncProperty(fittingKeys, async ([setup, raw]) => {
    const { store, bucket } = staged(setup);
    const key = objectKey(raw);
    const file: ManifestFile = { path: "page.html", size: PAGE.length, content_type: "text/html", sha256: await sha256Of(PAGE) };
    const bucketPath = setup.place.addressing === "path" ? `/${setup.place.bucket}` : "";
    const [ticket] = (await createS3Tickets(setup.place, KEY, { now: () => NOW, prefix: setup.folder }).issue(UPLOAD, [{ file, key }])) ?? [];
    if (ticket === undefined) throw new Error("the signer answered no ticket");

    const url = new URL(ticket.url);
    const sent = await bucket.fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body: PAGE });

    // The path is what this store spells; the query is the signer's own.
    expect<unknown>([offCanonical([`${url.origin}${url.pathname}`]), decodeURIComponent(url.pathname)]).toEqual([[], `${bucketPath}/${setup.folder}${raw}`]);
    expect<unknown>([sent.status, [...bucket.objects.keys()], await store.head(key)]).toEqual([
      200,
      [`${setup.folder}${raw}`],
      { kind: "found", info: { key, size: PAGE.length, etag: expect.any(String), contentType: file.content_type, sha256: file.sha256 } },
    ]);
  }),
);

// Drift: a loosened rule lets a key through that a bucket folds into another, resolves away, or cannot name in XML; a rule naming the wrong kind sends the publisher after the wrong fix.
property(
  "a key the rules refuse is refused by its kind, whatever accepted key it is built from",
  fc.property(refusedKeys, ({ raw, refusal }) => {
    expect<unknown>(parseObjectKey(raw)).toEqual({ ok: false, refusal });
  }),
);

// Drift: a key a folder takes past the limit, left for the bucket to refuse, is a request made and a file the install never writes.
property(
  "a key that fits alone and not under the folder is refused by the store under the folder before any request reaches the bucket",
  fc.asyncProperty(overlongUnderFolder, async (raw) => {
    const { store, sent } = staged({ place: BY_PATH, folder: FOLDER });

    await expect(store.write(objectKey(raw), PAGE, TEXT)).rejects.toBeInstanceOf(RangeError);
    expect(sent).toEqual([]);
  }),
);
