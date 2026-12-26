import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { bundleAddress, bundleAsset, MANIFEST_FILE, projectReleases } from "../../../../src/shared/release/publish/release-source";

/** The workflow that takes a release's built files and adds them to its page. */
const RELEASE_WORKFLOW = join(import.meta.dir, "..", "..", "..", "..", "..", "..", "..", ".github", "workflows", "update-release.yml");

/** A digest of the published form. */
const DIGEST = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

/** One release as the website's file holds it. */
const PIN = { bundle: DIGEST, schema: 1 };

/** The website's file with one release. */
const ONE_RELEASE = JSON.stringify({ "0.3.1": PIN });

/** The run's stop, as the platform's `fetch` throws it once the signal it was sent with aborts. */
const CANCEL = new DOMException("The operation was aborted.", "AbortError");

/** What a source asked of the world: each address, in order. */
type Asked = string[];

function answering(asked: Asked, answer: () => Promise<Response>): (url: string) => Promise<Response> {
  return (url) => {
    asked.push(url);

    return answer();
  };
}

function body(status: number, text: string): () => Promise<Response> {
  return () => Promise.resolve(new Response(text, { status }));
}

describe("projectReleases", () => {
  const files: readonly { readonly name: string; readonly answer: () => Promise<Response>; readonly pins: unknown }[] = [
    { name: "200 with the file", answer: body(200, ONE_RELEASE), pins: { "0.3.1": PIN } },
    { name: "200 with a file that names no release", answer: body(200, "{}"), pins: {} },
    { name: "200 with a page that is not the file", answer: body(200, "<!doctype html><title>poplin</title>"), pins: undefined },
    { name: "200 with a list", answer: body(200, "[]"), pins: undefined },
    { name: "200 with a file above a megabyte", answer: body(200, `${" ".repeat(1_048_576)}{}`), pins: undefined },
    { name: "404 with the file as its body", answer: body(404, ONE_RELEASE), pins: undefined },
    { name: "503", answer: body(503, ""), pins: undefined },
    { name: "no answer in time", answer: () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")), pins: undefined },
    { name: "no answer at all", answer: () => Promise.reject(new Error("offline")), pins: undefined },
  ];

  // Drift: "no release" tells an install there is nothing to take, so only the file's own empty answer may read as it; a near miss read as "none" would hide a release that is out.
  test.each(files)("the website's $name is read as $pins, from the one file beside latest.json", async ({ answer, pins }) => {
    const asked: Asked = [];

    expect<unknown>([await projectReleases({ fetch: answering(asked, answer) }).pins(), asked]).toEqual([pins, ["https://vivswan.github.io/poplin/releases.json"]]);
  });

  // Drift: a stop during the fetch of the website's file was read as no answer, so an install a person stopped there said the website gave no valid response and exited 5 as `unreachable`,
  // where a stop at every other fetch of a run is the cancel it is.
  test.each([
    ["as the file is asked for", () => Promise.reject(CANCEL)],
    ["as the file is read", () => Promise.resolve(new Response(new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(CANCEL) })))],
  ])("the run's stop %s is passed on as the cancel it is, never read as no answer", async (_when, answer) => {
    await expect(projectReleases({ fetch: answer }).pins()).rejects.toBe(CANCEL);
  });

  // Drift: the workflow names the built files in its own words, the website's build and an install in code; apart, the website finds no built file on any release's page and stops.
  test("the release workflow attests and uploads the built Worker under the names its files are fetched by, from the folder the build wrote them to", () => {
    const workflow = readFileSync(RELEASE_WORKFLOW, "utf8").replaceAll(/\$\{\{ steps\.tree\.outputs\.version \}\}/g, "0.2.0").replaceAll(/\$\{\{ runner\.temp \}\}/g, "TEMP");
    const names = [MANIFEST_FILE, "worker.js", "worker.js.map"].map((file) => bundleAsset("0.2.0", file));
    const built = `TEMP/bundle/first/${bundleAsset("0.2.0", "worker")}`;

    expect({
      attested: names.map((name) => workflow.includes(`\n            TEMP/bundle/first/${name}\n`)),
      uploaded: [workflow.includes(`BUILT: ${built}\n`), workflow.includes(`gh release upload "$RELEASE_TAG" "$BUILT.json" "$BUILT.js" "$BUILT.js.map" --clobber`)],
      fetched: [MANIFEST_FILE, "worker.js"].map((file) => bundleAddress("0.2.0", file)),
    }).toEqual({
      attested: [true, true, true],
      uploaded: [true, true],
      fetched: ["https://github.com/Vivswan/poplin/releases/download/v0.2.0/poplin-0.2.0-worker.json", "https://github.com/Vivswan/poplin/releases/download/v0.2.0/poplin-0.2.0-worker.js"],
    });
  });
});
