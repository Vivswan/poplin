// The built files of a release as an install reads them from the release's page.
// Without these a setting added to wrangler.jsonc could ship in a manifest no install can read, and a release with a large map, or none, could not be taken at all.

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { releaseDigest } from "@poplin/core/src/records/release";
import { bundleManifest, MAP_FILE, MODULE_FILE } from "../../../../src/shared/release/publish/bundle-manifest";
import { bundleAddress, MANIFEST_FILE } from "../../../../src/shared/release/publish/release-source";
import { checkedBundle } from "../../../../src/shared/release/update/bundle-files";

/** Turns a text into the bytes of a file. */
const ENCODER = new TextEncoder();

/** A built module and its map, as any bytes. */
const [MODULE, MAP] = [ENCODER.encode("export default {};"), ENCODER.encode('{"version":3}')];

/** The run's stop, as the platform's `fetch` throws it once the signal it was sent with aborts. */
const CANCEL = new DOMException("The operation was aborted.", "AbortError");

/** The repository's own configuration, which every release's manifest is written from. */
const CONFIG: unknown = Bun.JSONC.parse(await Bun.file(join(import.meta.dir, "..", "..", "..", "..", "..", "..", "..", "wrangler.jsonc")).text());

/** A release's page that holds the given files, and records what it was asked for. */
function pageOf(files: Readonly<Record<string, Uint8Array<ArrayBuffer>>>, asked: string[]): { readonly fetch: (url: string) => Promise<Response> } {
  return {
    fetch: async (url) => {
      asked.push(url);
      const file = Object.entries(files).find(([name]) => bundleAddress("0.3.0", name) === url)?.[1];

      return file === undefined ? new Response("no such file", { status: 404 }) : new Response(file);
    },
  };
}

/** Fetch and check release 0.3.0 from a page that holds a manifest's text and the two built files. */
async function checked(manifest: string): Promise<{ readonly answer: Awaited<ReturnType<typeof checkedBundle>>; readonly asked: string[] }> {
  const asked: string[] = [];
  const page = pageOf({ [MANIFEST_FILE]: ENCODER.encode(manifest), [MODULE_FILE]: MODULE, [MAP_FILE]: MAP }, asked);
  const answer = await checkedBundle(page, "0.3.0", { bundle: await releaseDigest(ENCODER.encode(manifest)), schema: 2 });

  return { answer, asked: asked.map((url) => url.slice(url.lastIndexOf("/") + 1)) };
}

describe("checkedBundle", () => {
  // Drift: the manifest is written by one file and read by another. A setting the writer learns and the reader refuses would ship a release no install can take by itself.
  test("the manifest of the repository's own wrangler.jsonc is read whole: every binding, the cron list, and observability", async () => {
    const manifest = await bundleManifest({ version: "0.3.0", schema: 2, config: CONFIG, files: { [MODULE_FILE]: MODULE, [MAP_FILE]: MAP } });
    const { answer, asked } = await checked(manifest);

    expect<unknown>([answer, asked]).toEqual([
      { ok: true, bundle: { libsql: true, s3: true, version: "0.3.0", deploy: (JSON.parse(manifest) as { deploy: unknown }).deploy, module: MODULE, map: MAP } },
      ["poplin-0.3.0-worker.json", "poplin-0.3.0-worker.js", "poplin-0.3.0-worker.js.map"],
    ]);
  });

  /** A manifest as a release run would write it, with its statement of the files replaced. */
  async function stating(files: (stated: Record<string, { sha256: string; bytes: number }>) => object, deploy: (stated: object) => unknown = (stated) => stated): Promise<string> {
    const written = JSON.parse(await bundleManifest({ version: "0.3.0", schema: 2, config: CONFIG, files: { [MODULE_FILE]: MODULE, [MAP_FILE]: MAP } })) as { files: Record<string, { sha256: string; bytes: number }>; deploy: object };

    return JSON.stringify({ ...written, files: files(written.files), deploy: deploy(written.deploy) });
  }

  // Drift: the map is for the log alone. A release whose map is too large to carry, or that has none, is still a release the install can take.
  test.each([
    { name: "a map above 16 MiB is not fetched, and the release is taken without it", files: (stated: Record<string, { sha256: string; bytes: number }>) => ({ ...stated, [MAP_FILE]: { ...stated[MAP_FILE], bytes: 16_777_217 } }) },
    { name: "a release that names no map is taken without one", files: (stated: Record<string, { sha256: string; bytes: number }>) => ({ [MODULE_FILE]: stated[MODULE_FILE] }) },
  ])("$name", async ({ files }) => {
    const { answer, asked } = await checked(await stating(files));

    expect<unknown>([answer.ok && [answer.bundle.module, answer.bundle.map], asked]).toEqual([[MODULE, undefined], ["poplin-0.3.0-worker.json", "poplin-0.3.0-worker.js"]]);
  });

  // Drift: a Worker that reads a libSQL database of the person's own says so in its manifest, and one of D1 alone says nothing. A reader that took silence for either would stand a D1-only Worker on such a database, or refuse every release before the key.
  test("a manifest that states no libSQL and no S3 is a release of D1 and R2 alone, and one that states either as anything but true is refused", async () => {
    const { libsql, s3, ...silent } = JSON.parse(await bundleManifest({ version: "0.3.0", schema: 2, config: CONFIG, files: { [MODULE_FILE]: MODULE, [MAP_FILE]: MAP } })) as { libsql: unknown; s3: unknown };
    const [alone, deniedDatabase, deniedBucket] = await Promise.all([checked(JSON.stringify(silent)), checked(JSON.stringify({ ...silent, libsql: false })), checked(JSON.stringify({ ...silent, s3: false }))]);

    expect(alone.answer).toMatchObject({ ok: true, bundle: { libsql: false, s3: false } });
    expect<unknown>([libsql, s3, deniedDatabase.answer, deniedBucket.answer]).toEqual([true, true, { ok: false, why: "needs_hand" }, { ok: false, why: "needs_hand" }]);
  });

  // Drift: a manifest whose digest matched is the project's own word. One this code cannot write an upload from must stop the update, never be guessed at.
  test.each([
    { name: "names no module", files: (stated: Record<string, unknown>) => ({ [MAP_FILE]: stated[MAP_FILE] }), deploy: (stated: object) => stated, why: "needs_hand", fetched: 1 },
    { name: "has no part for the upload", files: (stated: object) => stated, deploy: () => undefined, why: "needs_hand", fetched: 1 },
    { name: "names another main module", files: (stated: object) => stated, deploy: (stated: object) => ({ ...stated, main_module: "other.js" }), why: "needs_hand", fetched: 1 },
    { name: "states a binding of a kind this code does not know", files: (stated: object) => stated, deploy: (stated: object) => ({ ...stated, bindings: [{ name: "QUEUE", kind: "made" }] }), why: "needs_hand", fetched: 1 },
  ])("a manifest that $name is refused: $why", async ({ files, deploy, why, fetched }) => {
    const { answer, asked } = await checked(await stating(files, deploy));

    expect<unknown>([answer, asked.length]).toEqual([{ ok: false, why }, fetched]);
  });

  /** The run's stop as a file is asked for, which rejects the fetch, or as the file is read, which errors the body's stream. */
  const STOPS = {
    "asked for": () => Promise.reject(CANCEL),
    read: () => Promise.resolve(new Response(new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(CANCEL) }))),
  } as const;

  // Drift: a stop during the fetch of a release's file was read as no answer, so an install a person stopped there exited 5 as `unreachable`, where a stop at every other fetch of a run is the cancel it is.
  test.each([
    { stoppedAt: MANIFEST_FILE, as: "asked for", attempted: [MANIFEST_FILE] },
    { stoppedAt: MANIFEST_FILE, as: "read", attempted: [MANIFEST_FILE] },
    { stoppedAt: MODULE_FILE, as: "asked for", attempted: [MANIFEST_FILE, MODULE_FILE] },
    { stoppedAt: MODULE_FILE, as: "read", attempted: [MANIFEST_FILE, MODULE_FILE] },
    { stoppedAt: MAP_FILE, as: "asked for", attempted: [MANIFEST_FILE, MODULE_FILE, MAP_FILE] },
    { stoppedAt: MAP_FILE, as: "read", attempted: [MANIFEST_FILE, MODULE_FILE, MAP_FILE] },
  ] as const)("the run's stop as $stoppedAt is $as is the cancel it is, that fetch its last attempt, once", async ({ stoppedAt, as, attempted }) => {
    const manifest = await bundleManifest({ version: "0.3.0", schema: 2, config: CONFIG, files: { [MODULE_FILE]: MODULE, [MAP_FILE]: MAP } });
    const page = pageOf({ [MANIFEST_FILE]: ENCODER.encode(manifest), [MODULE_FILE]: MODULE, [MAP_FILE]: MAP }, []);
    const asked: string[] = [];
    const stopping = {
      fetch: (url: string): Promise<Response> => {
        asked.push(url);

        return url === bundleAddress("0.3.0", stoppedAt) ? STOPS[as]() : page.fetch(url);
      },
    };

    await expect(checkedBundle(stopping, "0.3.0", { bundle: await releaseDigest(ENCODER.encode(manifest)), schema: 2 })).rejects.toBe(CANCEL);
    expect(asked).toEqual(attempted.map((file) => bundleAddress("0.3.0", file)));
  });
});
