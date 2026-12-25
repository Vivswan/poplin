import { describe, expect, test } from "bun:test";

import { MemoryStore } from "../../src/storage/memory";
import { type ByteRange, deletePrefix, type ForeignKey, type ListOptions, type ListPage, type ObjectKey, parseObjectKey, resolveRange } from "../../src/storage/storage";
import { bytesOf, describeObjectStore, objectKey, readText, type StagedStore } from "./support/storage-contract";

/** A key of exactly the 1024 bytes the key rules accept. */
const LONGEST_KEY = "k".repeat(1024);

/** A store that counts the calls a removal spends, and lists one object a page so a small folder has many pages. */
class CountingStore extends MemoryStore {
  calls = 0;

  override async list(options: ListOptions): Promise<ListPage> {
    this.calls += 1;

    return super.list({ ...options, limit: 1 });
  }

  override async deleteMany(keys: readonly ObjectKey[], foreign: readonly ForeignKey[]): Promise<void> {
    this.calls += 1;

    return super.deleteMany(keys, foreign);
  }
}

/** A fresh store in memory, with its own door past the store. */
function staged(): StagedStore {
  const store = new MemoryStore();

  return { store, putRaw: async (key) => store.putRaw(key, new Uint8Array(0)) };
}

async function folderOfFifty(): Promise<CountingStore> {
  const store = new CountingStore();
  const keys = Array.from({ length: 50 }, (_unused, at) => `blog/v${at}/index.html`);
  for (const key of [...keys, "blog2/v1/index.html"]) await store.write(objectKey(key), bytesOf(key), { contentType: "text/plain" });

  return store;
}

describe("parseObjectKey", () => {
  // Drift: a key becomes a bucket path and part of a URL; one that two stores normalise differently would be written here and read nowhere.
  test.each([
    [".settings", { ok: true, key: ".settings" }],
    ["sites/blog/v1/index.html", { ok: true, key: "sites/blog/v1/index.html" }],
    ["sites/caf\u00e9/a b.html", { ok: true, key: "sites/caf\u00e9/a b.html" }],
    ["sites/.../x", { ok: true, key: "sites/.../x" }],
    ["sales/100%/a%2eb.html", { ok: true, key: "sales/100%/a%2eb.html" }],
    ["sites/%2e%2e%2e/%zz", { ok: true, key: "sites/%2e%2e%2e/%zz" }],
    ["sites/%252e%252e/x", { ok: true, key: "sites/%252e%252e/x" }],
    [LONGEST_KEY, { ok: true, key: LONGEST_KEY }],
    ["", { ok: false, refusal: "empty" }],
    [`${LONGEST_KEY}k`, { ok: false, refusal: "too-long" }],
    ["\u00e9".repeat(513), { ok: false, refusal: "too-long" }],
    ["sites/a\nb", { ok: false, refusal: "bad-character" }],
    ["sites/a\u0000", { ok: false, refusal: "bad-character" }],
    ["sites/\ud83d", { ok: false, refusal: "bad-character" }],
    ["sites/a\ufffe.html", { ok: false, refusal: "noncharacter" }],
    ["sites/\uffff", { ok: false, refusal: "noncharacter" }],
    ["sites/docs\\guide.html", { ok: false, refusal: "backslash" }],
    ["\\", { ok: false, refusal: "backslash" }],
    ["notes\\draft\t.txt", { ok: false, refusal: "backslash" }],
    [`${LONGEST_KEY}\\`, { ok: false, refusal: "backslash" }],
    ["sites/cafe\u0301/index.html", { ok: false, refusal: "not-normalized" }],
    ["/sites", { ok: false, refusal: "empty-segment" }],
    ["sites/", { ok: false, refusal: "empty-segment" }],
    ["sites//blog", { ok: false, refusal: "empty-segment" }],
    ["sites/../.settings", { ok: false, refusal: "dot-segment" }],
    ["./sites", { ok: false, refusal: "dot-segment" }],
    ["..", { ok: false, refusal: "dot-segment" }],
    ["a/%2e%2e/b", { ok: false, refusal: "dot-segment" }],
    ["a/%2E%2e/b", { ok: false, refusal: "dot-segment" }],
    ["a/.%2e/b", { ok: false, refusal: "dot-segment" }],
    ["a/%2E./b", { ok: false, refusal: "dot-segment" }],
    ["%2e/sites", { ok: false, refusal: "dot-segment" }],
    ["sites/%2E", { ok: false, refusal: "dot-segment" }],
  ] as ReadonlyArray<readonly [string, unknown]>)("decides %j", (raw, outcome) => {
    expect<unknown>(parseObjectKey(raw)).toEqual(outcome);
  });
});

describe("resolveRange", () => {
  // Drift: a Range header is a visitor's input; a number no store can seek to must become a 416, never a slice at a wrong offset.
  test.each([
    [{ offset: -1 }, 10],
    [{ offset: 1.5 }, 10],
    [{ offset: Number.NaN }, 10],
    [{ offset: 0, length: 0 }, 10],
    [{ offset: 0, length: -3 }, 10],
    [{ suffix: -2 }, 10],
    [{ suffix: 2.5 }, 10],
    [{ offset: 0 }, 0],
    [{ suffix: 4 }, 0],
    [{ offset: 0 }, Number.NaN],
    [{ suffix: 1 }, Number.POSITIVE_INFINITY],
    [{ offset: 0 }, 0.5],
    [{ suffix: 1 }, -1],
    [{ offset: 0, length: 1 }, Number.MAX_SAFE_INTEGER + 1],
  ] as ReadonlyArray<readonly [ByteRange, number]>)("%j of %d bytes selects nothing", (range, size) => {
    expect(resolveRange(range, size)).toBe("unsatisfiable");
  });
});

describe("MemoryStore", () => {
  // Drift: a test that edits a buffer it already wrote would otherwise change the stored site with no write and no new etag.
  test.each([
    ["a plain Uint8Array", (): Uint8Array => bytesOf("kept")],
    ["a Buffer, whose slice shares memory", (): Uint8Array => Buffer.from("kept")],
  ] as const)("what the caller wrote as %s and what it was handed are copies: changing either afterwards changes nothing stored", async (_form, body) => {
    const store = new MemoryStore();
    const key = objectKey("blog/v1/data.txt");
    const bytes = body();
    const written = await store.write(key, bytes, { contentType: "text/plain" });
    const handedOut = await store.read(key);

    bytes.fill(0);
    if (handedOut.kind === "found") new Uint8Array(await new Response(handedOut.body).arrayBuffer()).fill(0);

    expect<unknown>(await readText(store, key)).toEqual({
      kind: "found",
      info: { key, size: 4, etag: written.etag, contentType: "text/plain" },
      span: { offset: 0, length: 4 },
      text: "kept",
    });
  });

  // Drift: the demo's host is stopped at any moment and goes on from a save; a browser's cached copy of a file would answer for another if an etag changed across the save or came round again.
  // The marker goes in before the file that is then deleted, so the highest etag ever issued is a deleted one: a store that counted its writes from the saved objects would issue it again.
  test("a store opened from a save holds the same objects under the same etags, a foreign key among them, and its next write gets an etag no object ever had", async () => {
    const first = new MemoryStore();
    const kept = await first.write(objectKey("site/v1/index.html"), bytesOf("<h1>one</h1>"), { contentType: "text/html" });
    first.putRaw("site/v1/", new Uint8Array(0));
    const gone = await first.write(objectKey("site/v1/old.css"), bytesOf("a {}"), { contentType: "text/css" });
    await first.delete(gone.key);

    const second = new MemoryStore(first.save());
    const next = await second.write(objectKey("site/v2/index.html"), bytesOf("<h1>two</h1>"), { contentType: "text/html" });

    expect(await second.head(kept.key)).toEqual({ kind: "found", info: kept });
    expect(await readText(second, kept.key)).toEqual(await readText(first, kept.key));
    expect(await second.read(kept.key, { ifNoneMatch: kept.etag })).toEqual({ kind: "not-modified", info: kept });
    expect([kept.etag, gone.etag]).not.toContain(next.etag);
    expect<unknown>([(await first.head(next.key)).kind, (await second.list({ prefix: "" })).foreign]).toEqual(["missing", ["site/v1/"]]);
  });
});

describe("deletePrefix", () => {
  test("a page limit of three spends three lists and three deletes a call, and calls repeated while more remain empty the folder and nothing beside it", async () => {
    const store = await folderOfFifty();
    const first = await deletePrefix(store, "blog/", 3);
    const spent = store.calls;

    let outcome = first;
    let removed = first.removed;

    while (outcome.more) {
      outcome = await deletePrefix(store, "blog/", 3);
      removed += outcome.removed;
    }

    const left = await store.list({ prefix: "" });

    expect<unknown>([first, spent, removed, left.objects.map((object) => object.key)]).toEqual([{ removed: 3, more: true }, 6, 50, ["blog2/v1/index.html"]]);
  });

  // Drift: the walk stops when its page count meets the limit; a limit it can never meet would walk a whole bucket in one request.
  test.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("a page limit of %d is refused before anything is listed", async (maxPages) => {
    const store = await folderOfFifty();

    await expect(deletePrefix(store, "blog/", maxPages)).rejects.toBeInstanceOf(RangeError);
    expect(store.calls).toBe(0);
  });
});

describeObjectStore("MemoryStore", staged);
