// A store seen through one folder of another, held to the store contract and to the folder: without this one install's files could be read or listed as another's in a bucket they share.

import { describe, expect, test } from "bun:test";

import { MemoryStore } from "../../src/storage/memory";
import { withPrefix } from "../../src/storage/prefixed";
import type { ObjectKey } from "../../src/storage/storage";
import { bytesOf, describeObjectStore, objectKey, type StagedStore } from "./support/storage-contract";

const TEXT = { contentType: "text/plain" } as const;

/** A store in memory seen through one folder, with the door past it writing under that folder, as a console writing into the bucket would. */
function staged(): StagedStore {
  const inner = new MemoryStore();

  return { store: withPrefix(inner, "installs/one/"), putRaw: async (key) => inner.putRaw(`installs/one/${key}`, new Uint8Array(0)) };
}

describeObjectStore("withPrefix over a store in memory", staged);

describe("withPrefix", () => {
  // Drift: a bucket may hold the files of more than one install, each under its folder; a wrapper that read or listed outside its folder would show one install the other's files.
  test("every key is written under the folder, read back without it, and listed apart from the folders beside it", async () => {
    const inner = new MemoryStore();
    const store = withPrefix(inner, "installs/one/");
    await inner.write(objectKey("installs/two/site/v1/index.html"), bytesOf("other"), TEXT);
    await inner.write(objectKey("installs/one"), bytesOf("a file named like the folder"), TEXT);
    await store.write(objectKey("site/v1/index.html"), bytesOf("mine"), TEXT);
    await store.write(objectKey("site/v1/css/app.css"), bytesOf("{}"), TEXT);

    const whole = await store.list({ prefix: "" });
    const shallow = await store.list({ prefix: "site/v1/", shallow: true });
    const read = await store.read(objectKey("site/v1/index.html"));
    const text = read.kind === "found" ? await new Response(read.body).text() : read.kind;

    expect<unknown>((await inner.list({ prefix: "" })).objects.map((object) => object.key)).toEqual([
      "installs/one",
      "installs/one/site/v1/css/app.css",
      "installs/one/site/v1/index.html",
      "installs/two/site/v1/index.html",
    ]);
    expect<unknown>([whole.objects.map((object) => object.key), shallow.objects.map((object) => object.key), shallow.folders, text]).toEqual([
      ["site/v1/css/app.css", "site/v1/index.html"],
      ["site/v1/index.html"],
      ["site/v1/css/"],
      "mine",
    ]);
    expect(store.budget).toEqual(inner.budget);
  });

  // Drift: a folder that is no key would put a file where no address reaches it, and an empty one is the store itself; a key the folder takes past the longest key would be refused by the bucket under another error.
  test.each(["installs", "/installs/", "installs//one/", "../", "installs/./"])("the prefix %j is refused as no folder", (prefix) => {
    expect(() => withPrefix(new MemoryStore(), prefix)).toThrow(TypeError);
  });

  // Drift: a key the folder takes past 1024 bytes is one the bucket refuses under a code of its own, after the bytes were sent; refused here, nothing is sent.
  test("an empty prefix is the store as it is, and a key the folder takes past 1024 bytes is refused as too long", async () => {
    const inner = new MemoryStore();
    const store = withPrefix(inner, "installs/one/");
    const longest = "k".repeat(1024) as ObjectKey;
    await withPrefix(inner, "").write(objectKey("bare.txt"), bytesOf("x"), TEXT);

    expect((await inner.head(objectKey("bare.txt"))).kind).toBe("found");
    await expect(store.head(longest)).rejects.toThrow("too-long");
    await expect(store.write(longest, bytesOf("x"), TEXT)).rejects.toThrow(RangeError);
    expect<unknown>((await inner.list({ prefix: "" })).objects.map((object) => object.key)).toEqual(["bare.txt"]);
  });
});
