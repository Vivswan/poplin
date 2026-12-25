// The contract every `ObjectStore` keeps, as test cases that take a store factory. Importing this file registers nothing.

import { describe, expect, test } from "bun:test";

import {
  type ByteRange,
  deletePrefix,
  HashMismatch,
  type ListOptions,
  type ListPage,
  MAX_LIST_LIMIT,
  type ObjectInfo,
  type ObjectKey,
  type ObjectStore,
  parseObjectKey,
  type ReadOptions,
} from "../../../src/storage/storage";

/** The options of a write whose content type the case does not look at. */
const TEXT = { contentType: "text/plain" } as const;

/** The SHA-256 of `<h1>hi</h1>` in base64, as `openssl dgst -sha256 -binary | base64` gives it. */
const HI_SHA256 = "5/u2+79M4pSRPrYrU/8Dp1RmSc/cDYJNnjorRUFQL38=";

/** Ten bytes, each naming its own offset, so a ranged read shows which bytes came back. */
const DIGITS = "0123456789";

/** An etag in no store's form, standing for a visitor's stale copy. */
const STALE_ETAG = "an-etag-no-store-issued";

/** Two neighbours around the seven files of `blog/`. U+FF5E sorts before U+1F600 in UTF-8 bytes and after it in UTF-16 units. */
const LISTED_KEYS = [
  "art/v1/index.html",
  "blog/v1/index.html",
  "blog/v1/notes/a.txt",
  "blog/v1/\uff5e",
  "blog/v1/\u{1f600}",
  "blog/v2/index.html",
  "blog/v2/style.css",
  "blog/v3/index.html",
  "blog2/v1/index.html",
] as const;

/** Half a surrogate pair: no UTF-8 holds it, so a store would keep another character in its place. */
const LONE_SURROGATE = "\ud83d";

/** Keys a person writes into their own bucket past the store, which the key rules refuse and every bucket takes: a console's folder marker, a Windows path, one of a folder inside it, and a control character. In UTF-8 byte order. */
const FOREIGN_KEYS = ["blog/v1/", "blog/v1/docs\\guide.html", "blog/v1/other/", "blog/v1/tab\t.txt"] as const;

/** A fresh store under test, and the bucket's own door beside it: `putRaw` stores an empty object under any key, as given to the store under test, the way a console or another tool writes past the store. */
export interface StagedStore {
  readonly store: ObjectStore;
  readonly putRaw: (key: string) => Promise<void>;
}

type StoreFactory = () => StagedStore | Promise<StagedStore>;

/** A fixture key; a string that is no key is a broken fixture, so it throws. */
export function objectKey(raw: string): ObjectKey {
  const parsed = parseObjectKey(raw);
  if (!parsed.ok) throw new Error(`fixture is not an object key: ${raw}`);

  return parsed.key;
}

/** The UTF-8 bytes of a fixture text. */
export function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** A key of exactly `bytes` bytes, in segments of at most 200: a bucket on a file system may refuse a segment over 255 bytes. */
export function keyOfBytes(bytes: number): ObjectKey {
  const segment = `${"k".repeat(199)}/`;
  const whole = Math.ceil(bytes / segment.length) - 1;

  return objectKey(`${segment.repeat(whole)}${"k".repeat(bytes - whole * segment.length)}`);
}

function streamOf(text: string): ReadableStream<Uint8Array> {
  return new Response(text).body as ReadableStream<Uint8Array>;
}

/** A read with its body drained to text, so one comparison covers the bytes and everything beside them. */
export async function readText(store: ObjectStore, key: ObjectKey, options?: ReadOptions): Promise<unknown> {
  const result = await store.read(key, options);
  if (result.kind !== "found") return result;

  return { kind: result.kind, info: result.info, span: result.span, text: await new Response(result.body).text() };
}

async function seed(store: ObjectStore, keys: readonly string[]): Promise<void> {
  for (const key of keys) await store.write(objectKey(key), bytesOf(key), TEXT);
}

// Every page of a listing, whatever sizes the store chooses: a page may be short, or empty, while more remain.
async function listEveryPage(store: ObjectStore, options: Omit<ListOptions, "cursor">, afterFirstPage?: () => Promise<unknown>): Promise<ListPage[]> {
  const pages: ListPage[] = [];
  let page = await store.list(options);
  await afterFirstPage?.();

  while (true) {
    pages.push(page);
    if (!page.more) return pages;

    page = await store.list({ ...options, cursor: page.cursor });
  }
}

function keysOf(pages: readonly ListPage[]): string[] {
  return pages.flatMap((page) => page.objects.map((object) => object.key));
}

function readingAndWriting(label: string, makeStore: StoreFactory): void {
  describe(`${label}: reading and writing`, () => {
    test("a key nothing was written to answers missing from head and read, so a first publish never needs a catch", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/index.html");

      expect<unknown>([await store.head(key), await store.read(key)]).toEqual([{ kind: "missing" }, { kind: "missing" }]);
    });

    // Drift: a page is its bytes and its content type; a store that drops the type serves a site as a download.
    test.each([
      ["a buffer", (): Uint8Array => bytesOf("<h1>hi</h1>")],
      ["an ArrayBuffer", (): ArrayBuffer => bytesOf("<h1>hi</h1>").buffer as ArrayBuffer],
      ["a sized stream", (): { stream: ReadableStream<Uint8Array>; size: number } => ({ stream: streamOf("<h1>hi</h1>"), size: 11 })],
    ] as const)("a write from %s reads back whole, with its content type, from head and read", async (_form, body) => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/index.html");
      const written = await store.write(key, body(), { contentType: "text/html; charset=utf-8" });
      const info = { key, size: 11, etag: written.etag, contentType: "text/html; charset=utf-8" };

      expect<unknown>([written, await store.head(key), await readText(store, key)]).toEqual([
        { ...info, etag: expect.any(String) },
        { kind: "found", info },
        { kind: "found", info, span: { offset: 0, length: 11 }, text: "<h1>hi</h1>" },
      ]);
    });

    // Drift: the manifest measures a path against `keyBytes`; a store that declared more bytes than it keeps would take a manifest and refuse a file of it after the upload began.
    test("a key of exactly keyBytes bytes, the longest the store declares, is written, listed, and read back whole", async () => {
      const { store } = await makeStore();
      const key = keyOfBytes(store.keyBytes);
      const written = await store.write(key, bytesOf("kept"), TEXT);
      const listed = await store.list({ prefix: "" });

      expect<unknown>([listed.objects.map((object) => object.key), await readText(store, key)]).toEqual([
        [key],
        { kind: "found", info: { key, size: 4, etag: written.etag, contentType: "text/plain" }, span: { offset: 0, length: 4 }, text: "kept" },
      ]);
    });

    test("an empty object reads back as an empty body, not as missing", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/empty.css");
      const written = await store.write(key, new Uint8Array(0), { contentType: "text/css" });

      expect<unknown>(await readText(store, key)).toEqual({
        kind: "found",
        info: { key, size: 0, etag: written.etag, contentType: "text/css" },
        span: { offset: 0, length: 0 },
        text: "",
      });
    });

    test("a stream that ends short of its declared size rejects and stores nothing, so a cut upload never becomes a site file", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/app.js");

      await expect(store.write(key, { stream: streamOf("short"), size: 9 }, TEXT)).rejects.toBeInstanceOf(Error);
      expect<unknown>(await store.head(key)).toEqual({ kind: "missing" });
    });

    // Drift: a stream's length is fixed as the call begins; a store that read the size again later would keep a cut upload another store refuses.
    test("a stream held to the size it declared when the write began: a size the caller lowers afterwards does not make a short stream whole", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/app.js");
      const body = { stream: streamOf("x"), size: 2 };
      const written = store.write(key, body, TEXT);
      body.size = 1;

      await expect(written).rejects.toBeInstanceOf(Error);
      expect<unknown>(await store.head(key)).toEqual({ kind: "missing" });
    });

    test("a rewrite with other bytes changes the etag and replaces bytes and type together", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/data");
      const first = await store.write(key, bytesOf("live: v1"), { contentType: "text/plain" });
      const second = await store.write(key, bytesOf("live: v2"), { contentType: "application/json" });

      expect(second.etag).not.toBe(first.etag);
      expect<unknown>(await readText(store, key)).toEqual({
        kind: "found",
        info: { key, size: 8, etag: second.etag, contentType: "application/json" },
        span: { offset: 0, length: 8 },
        text: "live: v2",
      });
    });

    // Drift: a store may replace a lone surrogate with another character; a store that took one would serve another content type than it was given.
    test("a write whose content type holds a lone surrogate is refused, and stores nothing", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/index.html");
      const write = (): Promise<unknown> => store.write(key, bytesOf("<h1>hi</h1>"), { contentType: `text/html${LONE_SURROGATE}` });

      await expect(write()).rejects.toBeInstanceOf(TypeError);
      await expect(write()).rejects.toThrow("lone surrogate");
      expect<unknown>(await store.head(key)).toEqual({ kind: "missing" });
    });

    // Drift: a content type goes out as a header; one with a line break would add a header of the publisher's choosing, an empty one would leave the browser to guess,
    // and one outside printable ASCII or with a space at an end is not the form poplin keeps: a runtime may change it on the way, and a retry comparing types would see another file.
    test.each([
      ["a line break", "text/html\r\nx-added: yes"],
      ["a lone line feed", "text/html\nx-added: yes"],
      ["a null character", "text/\u0000html"],
      ["nothing", ""],
      ["a character outside ASCII", "text/caf\u00e9"],
      ["a space at its end", "text/html "],
      ["a space at its start", " text/html"],
    ])("a write whose content type holds %s is refused, and stores nothing", async (_what, contentType) => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/index.html");

      await expect(store.write(key, bytesOf("<h1>hi</h1>"), { contentType })).rejects.toBeInstanceOf(TypeError);
      expect<unknown>(await store.head(key)).toEqual({ kind: "missing" });
    });

    // Drift: a store that checks the options and then reads them again after the body arrives would store what it never checked.
    test("a content type the caller changes while a write is under way is stored as it was when the call began", async () => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/index.html");
      const options = { contentType: "text/html" };
      const written = store.write(key, { stream: streamOf("<h1>hi</h1>"), size: 11 }, options);

      options.contentType = `text/html${LONE_SURROGATE}`;
      await written;
      const head = await store.head(key);

      expect(head.kind === "found" ? head.info.contentType : undefined).toBe("text/html");
    });

    // Drift: a publish skips a file only on the store's own hash of it; a store that kept no hash, or one it never checked, would let a file of other bytes stand for the declared one.
    test("a write with the hash of its bytes keeps the hash for head and read, and a write without one keeps none", async () => {
      const { store } = await makeStore();
      const [hashed, bare] = [objectKey("blog/v1/index.html"), objectKey("blog/v1/app.js")];
      const written = await store.write(hashed, { stream: streamOf("<h1>hi</h1>"), size: 11 }, { ...TEXT, sha256: HI_SHA256 });
      await store.write(bare, bytesOf("<h1>hi</h1>"), TEXT);
      const [head, read, other] = [await store.head(hashed), await store.read(hashed), await store.head(bare)];
      if (read.kind === "found") await read.body.cancel();

      expect([written.sha256, head.kind === "found" && head.info.sha256, read.kind === "found" && read.info.sha256]).toEqual([HI_SHA256, HI_SHA256, HI_SHA256]);
      expect(other.kind === "found" && "sha256" in other.info && other.info.sha256 !== undefined).toBe(false);
    });

    // Drift: the size alone told a damaged file from a whole one; bytes of the right length and another hash must store nothing and leave what the key held.
    test.each([
      ["a buffer", (): Uint8Array => bytesOf("<h1>ho</h1>")],
      ["a sized stream", (): { stream: ReadableStream<Uint8Array>; size: number } => ({ stream: streamOf("<h1>ho</h1>"), size: 11 })],
    ] as const)("a write from %s whose bytes have another hash than the one given rejects as a hash mismatch, and the key keeps what it held", async (_form, body) => {
      const { store } = await makeStore();
      const [fresh, held] = [objectKey("blog/v1/index.html"), objectKey("blog/v1/held.html")];
      await store.write(held, bytesOf("<h1>hi</h1>"), { ...TEXT, sha256: HI_SHA256 });

      await expect(store.write(fresh, body(), { ...TEXT, sha256: HI_SHA256 })).rejects.toBeInstanceOf(HashMismatch);
      await expect(store.write(held, body(), { ...TEXT, sha256: HI_SHA256 })).rejects.toBeInstanceOf(HashMismatch);
      expect<unknown>([await store.head(fresh), await readText(store, held)]).toEqual([
        { kind: "missing" },
        expect.objectContaining({ kind: "found", text: "<h1>hi</h1>", info: expect.objectContaining({ sha256: HI_SHA256 }) }),
      ]);
    });

    // Drift: a hash is compared as text; one spelled another way (hex, no pad, stray bits in its last digit) would never equal the store's own.
    test.each([
      ["hex", "e7fbb6fbbf4ce294913eb62b53ff03a7546649cfdc0d824d9e3a2b4541502f7f"],
      ["base64 without its pad", HI_SHA256.slice(0, -1)],
      ["base64 whose last digit carries bits past the hash", `${HI_SHA256.slice(0, -2)}9=`],
      ["nothing", ""],
    ])("a write whose hash is %s is refused, and stores nothing", async (_what, sha256) => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/index.html");

      await expect(store.write(key, bytesOf("<h1>hi</h1>"), { ...TEXT, sha256 })).rejects.toBeInstanceOf(TypeError);
      expect<unknown>(await store.head(key)).toEqual({ kind: "missing" });
    });
  });
}

function rangedAndConditionalReads(label: string, makeStore: StoreFactory): void {
  describe(`${label}: ranged and conditional reads`, () => {
    // Drift: a browser resuming a download or seeking a video sends these; an off-by-one here corrupts the file it assembles.
    test.each([
      ["the first byte", { offset: 0, length: 1 }, { offset: 0, length: 1 }, "0"],
      ["the last byte", { offset: 9, length: 1 }, { offset: 9, length: 1 }, "9"],
      ["an open end", { offset: 7 }, { offset: 7, length: 3 }, "789"],
      ["a length past the end", { offset: 8, length: 50 }, { offset: 8, length: 2 }, "89"],
      ["a suffix", { suffix: 3 }, { offset: 7, length: 3 }, "789"],
      ["a suffix longer than the object", { suffix: 50 }, { offset: 0, length: 10 }, DIGITS],
    ] as ReadonlyArray<readonly [string, ByteRange, unknown, string]>)("%s returns exactly its bytes and says which", async (_name, range, span, text) => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/data.txt");
      const info = await store.write(key, bytesOf(DIGITS), TEXT);

      expect<unknown>(await readText(store, key, { range })).toEqual({ kind: "found", info, span, text });
    });

    test.each([
      ["an offset at the end", { offset: 10 }],
      ["an offset past the end", { offset: 11, length: 1 }],
      ["an empty suffix", { suffix: 0 }],
    ] as ReadonlyArray<readonly [string, ByteRange]>)("%s is not satisfiable and reports the size a 416 needs", async (_name, range) => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/data.txt");
      const info = await store.write(key, bytesOf(DIGITS), TEXT);

      expect<unknown>(await store.read(key, { range })).toEqual({ kind: "range-not-satisfiable", info });
    });

    // Drift: a 304 saves the body; answering it for a stale etag would pin a visitor to an old version of the site.
    test.each([
      ["the current etag", (info: ObjectInfo): ReadOptions => ({ ifNoneMatch: info.etag }), "not-modified"],
      ["the current etag, with a range the object holds", (info: ObjectInfo): ReadOptions => ({ ifNoneMatch: info.etag, range: { offset: 2, length: 3 } }), "not-modified"],
      ["the current etag, even with an unsatisfiable range", (info: ObjectInfo): ReadOptions => ({ ifNoneMatch: info.etag, range: { offset: 99 } }), "not-modified"],
      ["another etag, with a range the object holds", (): ReadOptions => ({ ifNoneMatch: STALE_ETAG, range: { offset: 2, length: 3 } }), "part"],
      ["another etag", (): ReadOptions => ({ ifNoneMatch: STALE_ETAG }), "found"],
    ] as const)("a read with if-none-match on %s", async (_name, options, kind) => {
      const { store } = await makeStore();
      const key = objectKey("blog/v1/data.txt");
      const info = await store.write(key, bytesOf(DIGITS), TEXT);
      const outcomes = { "not-modified": { kind: "not-modified", info }, found: { kind: "found", info, span: { offset: 0, length: 10 }, text: DIGITS }, part: { kind: "found", info, span: { offset: 2, length: 3 }, text: "234" } };

      expect<unknown>(await readText(store, key, options(info))).toEqual(outcomes[kind]);
    });
  });
}

function listing(label: string, makeStore: StoreFactory): void {
  describe(`${label}: listing`, () => {
    // Drift: the storage cap and the removal of a site walk pages; a key skipped or repeated at a page edge miscounts or leaks files.
    test.each([1, 2, 3, 4, MAX_LIST_LIMIT])("pages of %d visit every key under the prefix exactly once, in UTF-8 byte order", async (limit) => {
      const { store } = await makeStore();
      await seed(store, LISTED_KEYS);

      const pages = await listEveryPage(store, { prefix: "blog/", limit });

      expect(keysOf(pages)).toEqual(LISTED_KEYS.slice(1, 8));
      expect(pages.every((page) => page.objects.length <= limit)).toBe(true);
    });

    // Drift: a listing is not a snapshot; a publish landing while the storage cap counts a site must not make it skip or count twice a file nothing touched.
    test("a write under the prefix between two pages: every key no write touched is still listed exactly once", async () => {
      const { store } = await makeStore();
      await seed(store, LISTED_KEYS);

      const pages = await listEveryPage(store, { prefix: "blog/", limit: 1 }, () => store.write(objectKey("blog/v4/index.html"), bytesOf("later"), TEXT));

      expect(keysOf(pages).filter((key) => key !== "blog/v4/index.html")).toEqual(LISTED_KEYS.slice(1, 8));
    });

    // Drift: a prefix is matched as text, not as a folder; a store that rounded it to a segment would list a site's neighbour or nothing.
    test.each([
      ["ends inside a segment", "blog/v1/n", ["blog/v1/notes/a.txt"]],
      ["nothing starts with", "trash/", []],
    ] as const)("a prefix that %s lists exactly the keys that start with it", async (_name, prefix, keys) => {
      const { store } = await makeStore();
      await seed(store, LISTED_KEYS);

      expect(keysOf(await listEveryPage(store, { prefix }))).toEqual([...keys]);
    });

    // Drift: a site's files are shown as a tree that is read one folder at a time; a store that listed what lies inside a folder, named a folder once for each file in it, or lost a row at a page's edge would show a tree the bucket does not hold.
    test.each([1, 2, 3, MAX_LIST_LIMIT])(
      "a shallow listing in pages of %d lists the objects right under the prefix and names each folder there once, both in UTF-8 byte order, with no page over its limit",
      async (limit) => {
        const { store } = await makeStore();
        // `notes` is a file and a folder at once: a key is a text, and one may go on where another ends.
        await seed(store, [...LISTED_KEYS, "blog/v1/notes", "blog/v1/notes/b.txt", "blog/v1/notes/deep/c.txt", "blog/v1/zebra/d.txt"]);

        const pages = await listEveryPage(store, { prefix: "blog/v1/", limit, shallow: true });
        const deep = await listEveryPage(store, { prefix: "blog/v1/", limit });

        expect([keysOf(pages), pages.flatMap((page) => page.folders)]).toEqual([
          ["blog/v1/index.html", "blog/v1/notes", "blog/v1/\uff5e", "blog/v1/\u{1f600}"],
          ["blog/v1/notes/", "blog/v1/zebra/"],
        ]);
        expect(pages.every((page) => page.objects.length + page.folders.length <= limit)).toBe(true);
        expect([keysOf(deep).length, deep.flatMap((page) => page.folders)]).toEqual([8, []]);
      },
    );

    // Drift: a person can write any key into their own bucket, by a console or another tool; a listing that threw on one would stop every listing under it, and one that dropped it would leave it behind when the folder goes.
    test.each([1, 2, 3, MAX_LIST_LIMIT])(
      "in pages of %d, keys written past the store that the key rules refuse are listed as foreign beside the objects, each in UTF-8 byte order, and a shallow listing folds one inside a folder into it",
      async (limit) => {
        const { store, putRaw } = await makeStore();
        await seed(store, LISTED_KEYS);
        for (const key of FOREIGN_KEYS) await putRaw(key);

        const pages = await listEveryPage(store, { prefix: "blog/", limit });
        const shallow = await listEveryPage(store, { prefix: "blog/v1/", limit, shallow: true });

        expect([keysOf(pages), pages.flatMap((page) => page.foreign)]).toEqual([LISTED_KEYS.slice(1, 8), [...FOREIGN_KEYS]]);
        expect([keysOf(shallow), shallow.flatMap((page) => page.foreign), shallow.flatMap((page) => page.folders)]).toEqual([
          ["blog/v1/index.html", "blog/v1/\uff5e", "blog/v1/\u{1f600}"],
          ["blog/v1/", "blog/v1/docs\\guide.html", "blog/v1/tab\t.txt"],
          ["blog/v1/notes/", "blog/v1/other/"],
        ]);
        expect([...pages, ...shallow].every((page) => page.objects.length + page.foreign.length + page.folders.length <= limit)).toBe(true);
      },
    );

    test("a listing carries each object's size and etag, and an empty prefix lists the whole store", async () => {
      const { store } = await makeStore();
      const style = await store.write(objectKey("art/v1/style.css"), bytesOf("{}"), TEXT);
      const page = await store.write(objectKey("blog/v1/index.html"), bytesOf("hello"), TEXT);

      expect<unknown>((await listEveryPage(store, { prefix: "" })).flatMap((listed) => listed.objects)).toEqual([
        { key: "art/v1/style.css", size: 2, etag: style.etag },
        { key: "blog/v1/index.html", size: 5, etag: page.etag },
      ]);
    });

    // Drift: a store may replace a lone surrogate and normalise to NFC, so such a prefix would list other keys on one store than on another.
    test.each([
      ["a lone surrogate", `blog/${LONE_SURROGATE}`, "lone surrogate"],
      ["text that is not NFC", "blog/cafe\u0301", "NFC"],
    ] as const)("a prefix holding %s is refused before anything is listed", async (_name, prefix, reason) => {
      const { store } = await makeStore();

      await expect(store.list({ prefix })).rejects.toBeInstanceOf(TypeError);
      await expect(store.list({ prefix })).rejects.toThrow(reason);
    });

    test.each([0, -1, 1.5, MAX_LIST_LIMIT + 1, Number.NaN])("a limit of %d is refused before anything is listed", async (limit) => {
      const { store } = await makeStore();

      await expect(store.list({ prefix: "", limit })).rejects.toBeInstanceOf(RangeError);
    });
  });
}

function deleting(label: string, makeStore: StoreFactory): void {
  describe(`${label}: deleting`, () => {
    test("deleting a key that holds nothing is not an error, and deleting one that does leaves its neighbours", async () => {
      const { store } = await makeStore();
      await seed(store, ["blog/v1/index.html", "blog/v1/style.css"]);

      await store.delete(objectKey("art/v1/index.html"));
      await store.delete(objectKey("blog/v1/index.html"));

      expect(keysOf(await listEveryPage(store, { prefix: "" }))).toEqual(["blog/v1/style.css"]);
    });

    // Drift: a store may take only so many keys per delete call; emptying a large site must not stop there or fail on a key already gone.
    test("delete-many removes more keys than one store call takes, skips a missing one, and touches nothing else", async () => {
      const { store } = await makeStore();
      const doomed = Array.from({ length: MAX_LIST_LIMIT + 1 }, (_unused, at) => `blog/v1/file-${at}`);
      await seed(store, [...doomed, "blog/v2/index.html"]);

      await store.deleteMany([...doomed, "blog/v1/never-written"].map(objectKey), []);
      await store.deleteMany([], []);

      expect(keysOf(await listEveryPage(store, { prefix: "" }))).toEqual(["blog/v2/index.html"]);
    });

    // Drift: removing a site must take every version of it and no file of a site whose name only starts the same way.
    test("delete-prefix removes a folder larger than one page, counts what it removed, and leaves the folders beside it", async () => {
      const { store } = await makeStore();
      const doomed = Array.from({ length: MAX_LIST_LIMIT + 1 }, (_unused, at) => `blog/v${at}/index.html`);
      const kept = ["art/v1/index.html", "blog2/v1/index.html"];
      await seed(store, [...doomed, ...kept]);

      const outcomes = [await deletePrefix(store, "blog/", 15), await deletePrefix(store, "blog/", 15)];

      expect(outcomes).toEqual([
        { removed: MAX_LIST_LIMIT + 1, more: false },
        { removed: 0, more: false },
      ]);
      expect(keysOf(await listEveryPage(store, { prefix: "" }))).toEqual(kept);
    });

    // Drift: the sweep empties a removed site's folder page by page; a foreign key left behind keeps the folder, and a page of foreign keys alone that counted as empty would end the removal with them still there.
    test("delete-prefix takes the foreign keys under a folder with its objects and counts them, a page of foreign keys alone included, and delete-many takes both kinds in one call", async () => {
      const { store, putRaw } = await makeStore();
      await seed(store, LISTED_KEYS);
      for (const key of FOREIGN_KEYS) await putRaw(key);

      const first = await deletePrefix(store, "blog/", 15);
      await putRaw("blog/v9/");
      const again = await deletePrefix(store, "blog/", 15);
      const kept = await listEveryPage(store, { prefix: "" });
      await putRaw("art/v1/");
      const art = await store.list({ prefix: "art/" });
      await store.deleteMany(
        art.objects.map((object) => object.key),
        art.foreign,
      );
      const left = await listEveryPage(store, { prefix: "" });

      expect([first, again, keysOf(kept), kept.flatMap((page) => page.foreign)]).toEqual([{ removed: 11, more: false }, { removed: 1, more: false }, ["art/v1/index.html", "blog2/v1/index.html"], []]);
      expect([art.foreign, keysOf(left), left.flatMap((page) => page.foreign)]).toEqual([["art/v1/"], ["blog2/v1/index.html"], []]);
    });

    // Drift: a prefix without its slash also starts the keys of every longer folder name, and an empty one starts every key in the bucket.
    test.each(["blog", ""])("delete-prefix refuses the prefix %j, which is no folder, before anything is removed", async (prefix) => {
      const { store } = await makeStore();
      await seed(store, ["blog/v1/index.html", "blog2/v1/index.html"]);

      await expect(deletePrefix(store, prefix, 1)).rejects.toBeInstanceOf(TypeError);
      expect(keysOf(await listEveryPage(store, { prefix: "" }))).toEqual(["blog/v1/index.html", "blog2/v1/index.html"]);
    });
  });
}

/**
 * Register the contract every `ObjectStore` keeps. Each implementation's test file calls it with its own factory.
 *
 * @param makeStore - returns an empty store and the door past it, called once per case
 */
export function describeObjectStore(label: string, makeStore: StoreFactory): void {
  readingAndWriting(label, makeStore);
  rangedAndConditionalReads(label, makeStore);
  listing(label, makeStore);
  deleting(label, makeStore);
}
