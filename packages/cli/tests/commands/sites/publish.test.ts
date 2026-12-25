import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { answered, type LayoutInput, ORIGIN } from "../../../../app/tests/api/support/install";
import { planPublish } from "../../../src/commands/sites/publish";
import { word } from "../support/command-line";
import { type Bench, cleanUp, folderOf, isResend, jsonOf, loseAtFinish, openBench, type Ran, stateOf, unfinished, uploadGoneAtResend } from "../support/harness";

/** The pages of the fixture site. The test install takes files of at most 64 bytes. */
const PAGES = { "index.html": "<title>Field notes</title><h1>notes</h1>", "css/site.css": "body{}", ".env": "KEY=1" };

/** The progress line once both files of the fixture site were told arrived. */
const ALL_SENT = "Publishing notes: 2/2 files, 46 B of 46 B";

/** The line of a rest the install asked a second for, as the progress line shows it. */
const RESTING = "Rate limited by the install: resuming in 1 s (Ctrl-C cancels)";

/** The line of the first retry pause of the fixture's stylesheet, with each pause stretched by half, as the progress line shows it. */
const RETRYING = "Retrying css/site.css in 2 s, attempt 2 of 4 (Ctrl-C cancels)";

/** The refusal of a finish the install lacks the fixture's stylesheet for, as the publish says it. */
const MISSING = "The upload is missing a file: css/site.css";

/** The pages of a site with five stylesheets: more files than a show of two a page names at once. */
const FIVE_SHEETS = { "index.html": "<h1>notes</h1>", "a.css": "a{}", "b.css": "b{}", "c.css": "c{}", "d.css": "d{}", "e.css": "e{}" };

/** A file that meets a rest or a retry pause: the files the first finish lost, the request the fault answers, and what the progress line shows at the end of the pause, as the second finish begins, and at the end. */
interface Paused {
  readonly lost: readonly string[];
  readonly meets: (bench: Bench, request: Request) => boolean;
  readonly answer: () => Response;
  readonly waits: readonly number[];
  readonly during: string;
  readonly atFinish: string;
  readonly tail: readonly string[];
}

/** A publish whose finish finds files missing: which files are lost and at which finishes, how a show of the upload is answered in the install's place, and what the publish comes to. */
interface Lacking {
  readonly pages: Readonly<Record<string, string>>;
  readonly lost: readonly string[];
  readonly at: "first" | "every";
  readonly shown?: (missing: readonly string[]) => { readonly missing: readonly string[]; readonly more: boolean };
  readonly code: number;
  readonly err: readonly string[];
  readonly finishes: number;
  readonly resent: number;
  readonly stored: number;
}

/** The SHA-256 of a text's bytes in base64, by the runtime's own hash. */
function hashOf(text: string): string {
  return createHash("sha256").update(text).digest("base64");
}

/** The page a zone's rate rule answers with in the install's place: no JSON, and whatever headers the rule sends. */
function tooMany(headers: Readonly<Record<string, string>>): Response {
  return new Response("<html><title>Too many requests</title></html>", { status: 429, headers: { "Content-Type": "text/html", ...headers } });
}

/** Publish the fixture folder as a new site; answers its label. */
async function publishedLabel(bench: Bench, folder: string): Promise<string> {
  const made = jsonOf(await bench.run(`${word(folder)} --json`));

  return (made.site as { label: string }).label;
}

afterEach(cleanUp);

describe("publish", () => {
  test("a folder becomes a new site, and --site makes the next version of it: without this the two commands could send the same request", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);

    const made = await bench.run(word(folder));
    const label = made.out[1]?.split(/ {2,}/)[1] ?? "";

    expect(made).toMatchObject({
      code: 0,
      out: ["uploaded  2 files, 46 B (1 skipped: hidden or node_modules)", `created   ${label}`, "private   login required", "", `https://${label}-p-poplin.example.com`],
      err: [],
      status: [],
    });
    expect(label).toMatch(/^notes--[0-9a-z]{12}$/);

    writeFileSync(join(folder, "index.html"), "<title>Second</title>");
    const updated = jsonOf(await bench.run(`${word(folder)} --site ${label} --unlisted --json`));

    expect(updated.site).toMatchObject({ label, created: false, live_version: 2, access: "unlisted", title: "Second", title_typed: false, files: 4 });
    expect(updated.before).toMatchObject({ live_version: 1, access: "private", title: "Field notes" });

    const human = await bench.run(`${word(folder)} --site ${label}`);

    expect(human.out).toEqual(["uploaded  2 files, 27 B (1 skipped: hidden or node_modules)", `updated   ${label}  version 3`, "unlisted  open to anyone with the URL", "", `https://${label}-u-poplin.example.com`]);
  });

  test("an update leaves a typed title alone, takes a new one only from --title, and --title \"\" goes back to the page's own: without this every update undoes set --title", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    const label = await publishedLabel(bench, folder);
    const titles: unknown[] = [];

    for (const command of [`set ${label} --title "Q3 sales"`, `${word(folder)} --site ${label}`, `${word(folder)} --site ${label} --title "Q4 sales"`, `${word(folder)} --site ${label} --title ""`, `${word(folder)} --site ${label}`]) {
      const { site } = jsonOf(await bench.run(`${command} --json`)) as { site: { title: string; title_typed: boolean } };
      titles.push([site.title, site.title_typed]);
    }

    expect(titles).toEqual([
      ["Q3 sales", true],
      ["Q3 sales", true],
      ["Q4 sales", true],
      ["Field notes", false],
      ["Field notes", false],
    ]);
  });

  test("the settings and the name typed go into the publish, and a typed title wins over the page's own: without this a flag is read and then dropped", async () => {
    const bench = await openBench();
    const page = join(folderOf("pages", { "report.html": "<title>The page</title>" }), "report.html");

    const { site } = jsonOf(await bench.run(`${word(page)} --name sales --public --title "Q3 sales" --search-engines on --embeddable off --expires never --json`));

    expect(site).toMatchObject({ name: "sales", public_name: "sales", access: "public", title: "Q3 sales", search_engines: true, embeddable: false, expires: "never", created: true });
    expect((site as { url: string }).url).toBe("https://sales-page.example.com");
  });

  // Drift: a publish refused for a taken public name hinted `poplin set <site> ...`, though the refused publish made no site to set.
  test("a new site whose public name another site holds is hinted with the publish's own flag, and no site is made", async () => {
    const bench = await openBench();
    await bench.run(`${word(folderOf("docs", { "index.html": "<title>Docs</title>" }))} --public`);
    const before = await stateOf(bench);

    const refused = await bench.run(`${word(folderOf("guide", { "index.html": "<title>Guide</title>" }))} --public --public-name docs`);

    expect([refused.code, refused.err]).toEqual([1, ["The public name is taken", "Fix: publish again with --public-name <public name>"]]);
    expect(await stateOf(bench)).toEqual(before);
  });

  test("--dry-run says what would be sent and calls no install, so it runs with no login and changes nothing", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    const before = await stateOf(bench);

    const human = await bench.run(`${word(folder)} --dry-run --unlisted`, { env: {} });
    const json = jsonOf(await bench.run(`${word(folder)} --dry-run --site k3f9x2ab71qz --json`, { env: {} }));

    expect(human).toMatchObject({
      code: 0,
      out: [
        "would create  notes",
        "would upload  2 files, 46 B (1 skipped: hidden or node_modules)",
        "  css/site.css  6 B   text/css",
        "  index.html    40 B  text/html",
        "Dry run: no request was sent",
      ],
    });
    expect(json).toEqual({
      dry_run: true,
      site: "k3f9x2ab71qz",
      page_title: "Field notes",
      count: 2,
      bytes: 46,
      skipped: 1,
      files: [
        { path: "css/site.css", size: 6, content_type: "text/css", sha256: hashOf(PAGES["css/site.css"]) },
        { path: "index.html", size: 40, content_type: "text/html", sha256: hashOf(PAGES["index.html"]) },
      ],
    });
    expect(bench.sent).toEqual([]);
    expect(await stateOf(bench)).toEqual(before);
  });

  // Drift: a file sent again after the finish found it missing was told arrived once more; only a clamp kept the progress line's count at the total.
  test("a publish the install says lacks a file sends that file again and finishes, and the progress counts the file once: without this a file lost after its upload fails every later finish", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    loseAtFinish(bench, "first", "site.css");

    const made = await bench.run(word(folder), { terminal: { asks: false, progress: true } });
    const counted = made.status.filter((line) => line.startsWith("Publishing notes:"));

    expect(made.code).toBe(0);
    expect(bench.sent.map((line) => line.split(" ")[0]).join(" ")).toBe("GET POST PUT PUT POST GET PUT POST");
    expect((await bench.install.keys()).length).toBe(2);
    expect([counted.length, counted.at(-1)]).toEqual([2, "Publishing notes: 2/2 files, 46 B of 46 B"]);
  });

  // Drift: the install names a page of its missing files a call. A loop of a fixed count of finishes recovered two pages' worth and ended a larger publish with files missing;
  // one with no bound would spin on a store that loses a file after every sending, or on a show that names none.
  test.each<[string, Lacking]>([
    [
      "five files lost once, shown two a page, all go again and the site is made",
      { pages: FIVE_SHEETS, lost: ["a.css", "b.css", "c.css", "d.css", "e.css"], at: "first", shown: (missing) => ({ missing: missing.slice(0, 2), more: missing.length > 2 }), code: 0, err: [], finishes: 4, resent: 5, stored: 6 },
    ],
    [
      "a file lost after every sending goes again twice, then the finish's refusal stands and the upload is given up",
      { pages: PAGES, lost: ["site.css"], at: "every", code: 1, err: [MISSING, "Nothing changed. Fix: publish again"], finishes: 3, resent: 2, stored: 0 },
    ],
    [
      "a show that names no file ends the upload at once with the finish's refusal",
      { pages: PAGES, lost: ["site.css"], at: "first", shown: () => ({ missing: [], more: false }), code: 1, err: [MISSING, "Nothing changed. Fix: publish again"], finishes: 1, resent: 0, stored: 0 },
    ],
  ])("a publish the install lacks files of is finished once a page while every file it lacks may still go again: %s", async (_name, row) => {
    const bench = await openBench();
    const folder = folderOf("notes", row.pages);
    loseAtFinish(bench, row.at, ...row.lost);
    const lose = bench.hook;
    bench.hook = async (request) => {
      if (row.shown === undefined || request.method !== "GET" || !/\/api\/uploads\/[^/]+$/.test(new URL(request.url).pathname)) return lose?.(request);

      const answered = await bench.install.api.fetch(request);
      const body = (await answered.json()) as { readonly missing: readonly string[] };

      return Response.json({ ...body, ...row.shown(body.missing) }, { status: answered.status });
    };

    const made = await bench.run(word(folder));
    const firstFinish = bench.sent.findIndex((line) => line.endsWith("/finish"));
    const afterFirstFinish = firstFinish === -1 ? [] : bench.sent.slice(firstFinish);
    const came = {
      code: made.code,
      err: made.err,
      finishes: bench.sent.filter((line) => line.endsWith("/finish")).length,
      resent: afterFirstFinish.filter((line) => line.startsWith("PUT ")).length,
      stored: (await bench.install.keys()).length,
    };

    expect(came).toEqual({ code: row.code, err: [...row.err], finishes: row.finishes, resent: row.resent, stored: row.stored });
  });

  // Drift: an upload in its last second is refused a ticket as `not_found` about `upload`, as one that ran out is. Read as a missing site, the person was sent to look for a label that was never made.
  test("a publish whose resent file is refused for its ticket, and refused a fresh one as the upload is gone, says the upload ran out and the publish starts over, gives the upload up, and changes no site", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>" });
    const before = await stateOf(bench);
    uploadGoneAtResend(bench);

    const failed = await bench.run(word(folder));
    const calls = bench.sent.map((line) => line.split(" ")[0]).join(" ");
    // The second run meets the same chain: the hook reads the resend off the requests of one run.
    bench.sent.length = 0;
    const asJson = await bench.run(`${word(folder)} --json`);

    expect([failed.code, failed.err, failed.status]).toEqual([1, ["The upload ran out or was given up", "Nothing changed. Fix: publish again from the top"], []]);
    expect([asJson.code, jsonOf(asJson).error]).toEqual([1, { code: "not_found", message: "The upload ran out or was given up", about: "upload", hint: "Nothing changed. Fix: publish again from the top" }]);
    expect([calls, (await unfinished(bench)).said, await stateOf(bench)]).toEqual(["GET POST PUT POST GET PUT POST DELETE", ["create abandoned", "create abandoned"], before]);
  });

  // Drift: a 5xx on a file is sent again up to three times, which is right for a fault and a flood for an install whose database is spent until midnight UTC.
  test("a file refused because the day's allowance is used up is sent once, and the person is told when the allowance is back", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<title>Field notes</title>" });
    const refused = { error: { code: "allowance_spent", message: "no", about: "writing" } };
    bench.hook = (request) => (request.method === "PUT" ? Response.json(refused, { status: 503, headers: { "Retry-After": "3600" } }) : undefined);

    const failed = await bench.run(word(folder));

    expect(bench.sent.filter((line) => line.startsWith("PUT ")).length).toBe(1);
    expect([failed.code, failed.err[0]]).toEqual([1, "The install's daily quota is exhausted: writing"]);
    expect(failed.err[1]).toEndWith("Fix: retry after 00:00 UTC");
  });

  test.each([
    ["a file that is never stored", (request: Request) => (request.method === "PUT" ? Response.json({ error: { code: "internal", message: "no" } }, { status: 500 }) : undefined), "Internal error on the install", 1],
    ["a file the install refuses", (request: Request) => (request.method === "PUT" ? Response.json({ error: { code: "size_mismatch", message: "no", about: "index.html" } }, { status: 400 }) : undefined), "A file changed during the upload: index.html", 1],
    ["a finish that is never answered", (request: Request) => (request.url.endsWith("/finish") ? new Response("<html>bad gateway</html>", { status: 502 }) : undefined), `The response is not from a poplin install: status 502 from ${ORIGIN}`, 5],
  ])("%s gives the upload up, changes no site, and says so: without this a failed publish leaves files and a pending upload behind", async (_name, hook, sentence, code) => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    const label = await publishedLabel(bench, folder);
    const before = await stateOf(bench);
    bench.sent.length = 0;
    bench.hook = hook;

    const failed = await bench.run(`${word(folder)} --site ${label} --public --json`);

    expect(failed.code).toBe(code);
    // A pipe is sent one line for each pause before a file is sent again; what the publish came to follows them.
    const said = failed.err.slice(failed.waits.length);

    expect(said[0]).toBe(sentence);
    expect(said[1]).toStartWith("Nothing changed. Fix: ");
    expect(jsonOf(failed)).toMatchObject({ error: { message: sentence.split(":")[0] } });
    expect(bench.sent.at(-1)).toStartWith("DELETE /api/uploads/");
    expect(await stateOf(bench)).toEqual(before);
  });

  test("a publish whose finish went through with its answer lost is reported as done: without this a live site is reported as a failure", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    let lost = false;

    bench.hook = async (request) => {
      if (lost || !request.url.endsWith("/finish")) return undefined;

      lost = true;
      await bench.install.api.fetch(request);

      throw new Error("the connection broke");
    };

    const made = await bench.run(word(folder));

    expect(made.code).toBe(0);
    expect(made.out[1]).toMatch(/^created {3}notes--[0-9a-z]{12}$/);
  });

  test.each([
    ["a path that is not there", "./nowhere-at-all", /^Cannot publish: ".*nowhere-at-all" does not exist$/],
    ["a folder with no index.html", "", /^Cannot publish: folder .* has no index\.html at its root$/],
  ])("%s is refused before any install is called", async (_name, path, sentence) => {
    const bench = await openBench();
    const target = path === "" ? folderOf("empty", { "page.html": "x" }) : path;

    const refused = await bench.run(word(target));

    expect(refused.code).toBe(1);
    expect(refused.err[0]).toMatch(sentence);
    expect(bench.sent).toEqual([]);
  });

  // Drift: the install never reads a site's pages, and a site without a domain sits under a path, as https://sites.example.net/notes--k3f9x2ab71qz/. Nothing but this refusal tells a person that "/css/site.css" opens the host's root there.
  test.each<[string, LayoutInput | undefined, number, string[], string[]]>([
    [
      "an install without a domain refuses it before anything is sent, and names the first file's first link",
      { kind: "path", sites_host: "sites.example.net", private_host: "private.example.net" },
      1,
      [
        'A link starting with "/" breaks on an install without a domain: /css/site.css in about.html',
        "Nothing was uploaded. Fix: link relative to the page, such as css/site.css or ../css/site.css",
      ],
      ["GET"],
    ],
    ["an install with a domain publishes it as it is", undefined, 0, [], ["GET", "POST", "PUT", "PUT", "PUT", "POST"]],
  ])("a folder whose pages link from the root: %s", async (_name, layout, code, err, methods) => {
    const bench = await openBench(layout);
    const folder = folderOf("notes", { "index.html": '<a href="/about.html">about</a>', "about.html": '<link href="/css/site.css"><img src="/logo.png">', "css/site.css": "body{}" });
    const before = await stateOf(bench);

    const ran = await bench.run(`${word(folder)} --json`);

    expect([ran.code, ran.err, bench.sent.map((line) => line.split(" ")[0])]).toEqual([code, err, methods]);
    expect(bench.sent[0]).toBe("GET /api/whoami");
    expect((jsonOf(ran).error as { code: string } | undefined)?.code).toBe(code === 0 ? undefined : "root_links");
    expect(isDeepStrictEqual(await stateOf(bench), before)).toBe(code !== 0);
  });

  // Drift: reading a typed address and checking the pages both need the install's layout; asked apart, every publish to an address costs the install one request more.
  test("a publish onto a site named by its address asks the install for its layout once", async () => {
    const bench = await openBench({ kind: "path", sites_host: "sites.example.net", private_host: "private.example.net" });
    const folder = folderOf("notes", PAGES);
    const label = await publishedLabel(bench, folder);
    bench.sent.length = 0;

    const updated = await bench.run(`${word(folder)} --site https://private.example.net/${label}/`);

    expect([updated.code, bench.sent.filter((line) => line === "GET /api/whoami")]).toEqual([0, ["GET /api/whoami"]]);
  });

  test("a publish whose first answer is lost says an upload may have begun, since there is no id to give it up by", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    const before = await stateOf(bench);
    bench.hook = async (request) => {
      if (request.method !== "POST") return undefined;

      await bench.install.api.fetch(request);

      return new Response("<html>bad gateway</html>", { status: 502 });
    };

    const lost = await bench.run(word(folder));

    expect(lost.code).toBe(5);
    expect(lost.err[0]).toBe(`The response is not from a poplin install: status 502 from ${ORIGIN}`);
    expect(lost.err[1]).toStartWith("No site changed. An upload the install started anyway expires within 24 h");
    expect(bench.sent).toEqual(["GET /api/whoami", "POST /api/uploads"]);
    expect(await stateOf(bench)).toEqual(before);
  });

  test("the progress line counts each file once up to the total and is cleared at the end, and where no progress is shown nothing is written", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);

    const piped = await bench.run(word(folder));
    const watched = await bench.run(word(folder), { terminal: { asks: true, progress: true } });

    expect(piped.status).toEqual([]);
    expect(watched.status[0]).toBe("Publishing notes");
    expect(watched.status.at(-2)).toBe("Publishing notes: 2/2 files, 46 B of 46 B");
    expect(watched.status.at(-1)).toBe("");
    expect(watched.out.length).toBe(5);
  });

  // Drift: the 429 here is the zone's and no code of this repository's: its page is no JSON, its rule counts every request to the zone, and nothing but these rows says what the upload makes of it.
  test.each<[string, (request: Request) => Response | undefined, number[], number]>([
    ["a zone's page that names a wait, three times", (request) => (request.method === "PUT" ? tooMany({ "Retry-After": "7" }) : undefined), [7000, 7000, 7000], 3],
    ["a zone's page that names none, three times", (request) => (request.method === "PUT" ? tooMany({}) : undefined), [2000, 4000, 8000], 3],
    ["the install's own refusal that names an hour", (request) => (request.method === "PUT" ? Response.json({ error: { code: "too_many_requests", message: "no" } }, { status: 429, headers: { "Retry-After": "3600" } }) : undefined), [60_000], 1],
    ["a finish the zone refuses", (request) => (request.url.endsWith("/finish") ? tooMany({ "Retry-After": "3" }) : undefined), [3000], 1],
  ])("an upload answered 429 by %s rests that long and goes through: without this a large publish on a zone that counts its requests is given up", async (_name, refuse, waits, times) => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>" });
    let left = times;

    bench.hook = (request) => {
      const refused = left === 0 ? undefined : refuse(request);
      if (refused !== undefined) left -= 1;

      return refused;
    };

    const made = await bench.run(word(folder), { terminal: { asks: false, progress: true } });

    expect([made.code, made.err, made.waits]).toEqual([0, [], waits]);
    expect(made.status.filter((line) => line.startsWith("Rate limited by the install"))).toEqual(waits.map((ms) => `Rate limited by the install: resuming in ${ms / 1000} s (Ctrl-C cancels)`));
    expect((await bench.install.keys()).length).toBe(1);
  });

  // Drift: the first request of a publish is a POST, which no runtime sends again when a kept connection turns out closed. Without these rows a publish behind a proxy that closes idle connections fails in milliseconds, or is begun over and over.
  test.each<[string, number, { readonly code: number; readonly begins: number; readonly stored: number }]>([
    ["once goes through", 1, { code: 0, begins: 2, stored: 1 }],
    ["twice is given up as unreachable", 2, { code: 5, begins: 2, stored: 0 }],
  ])("a publish whose begin is cut before any answer %s, and says in a line on stderr that it was sent again", async (_name, cuts, expected) => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>" });
    let left = cuts;

    bench.hook = (request) => {
      if (request.method !== "POST" || !request.url.endsWith("/api/uploads") || left === 0) return undefined;

      left -= 1;
      throw Object.assign(new TypeError("The socket connection was closed unexpectedly."), { code: "ECONNRESET" });
    };

    const made = await bench.run(word(folder));

    expect({ code: made.code, begins: bench.sent.filter((sent) => sent === "POST /api/uploads").length, stored: (await bench.install.keys()).length }).toEqual(expected);
    expect(made.err.filter((line) => line.includes("resending the request"))).toEqual(["Connection closed before a response: resending the request"]);
  });

  // Drift: a request whose name lookup fails never left, so its finish, which no cut connection may send twice, is safe to try again. Without this a publish in the minute after an install's records are made fails in milliseconds.
  test.each<[string, number, { readonly code: number; readonly finishes: number; readonly waits: number[]; readonly told: number; readonly sites: number }]>([
    ["once goes through after one pause, and the site is made", 1, { code: 0, finishes: 2, waits: [1000], told: 1, sites: 1 }],
    ["twice is given up as unreachable, after one pause and no more, and no site is made", 2, { code: 5, finishes: 2, waits: [1000], told: 1, sites: 0 }],
  ])("a publish whose finish never left %s, and says in a line on stderr that it is tried once more", async (_name, failures, expected) => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>" });
    let left = failures;

    bench.hook = (request) => {
      if (request.method !== "POST" || !request.url.endsWith("/finish") || left === 0) return undefined;

      left -= 1;
      throw Object.assign(new TypeError("getaddrinfo ENOTFOUND poplin.example.com"), { code: "ENOTFOUND" });
    };

    const made = await bench.run(word(folder));
    const told = made.err.filter((line) => line === "No connection to the install: retrying once in 1 s").length;

    const sites = ((await answered(bench.install.routes.sites.$get())).body.sites as unknown[]).length;

    expect({ code: made.code, finishes: bench.sent.filter((sent) => sent.endsWith("/finish")).length, waits: made.waits, told, sites }).toEqual(expected);
  });

  // Drift: four files are on their way at once; a rest of each lane's own would tell one refusal four times, and send three more requests into a full count.
  test("four uploads refused at once share one rest", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>", "a.css": "a{}", "b.css": "b{}", "c.css": "c{}" });
    let left = 4;

    bench.hook = (request) => {
      if (request.method !== "PUT" || left === 0) return undefined;

      left -= 1;

      return tooMany({ "Retry-After": "5" });
    };
    // The rest ends only once every lane has had its answer.
    bench.paused = () => new Promise((resolve) => setTimeout(() => resolve(undefined), 20));

    const made = await bench.run(word(folder));

    expect([made.code, made.waits, bench.sent.filter((line) => line.startsWith("PUT")).length]).toEqual([0, [5000], 8]);
  });

  // Drift: the lanes rest together but ask apart; a stop that ended one lane's rest alone would leave the others to rest and send for two minutes more after Ctrl-C.
  test("a rest the person stops ends every lane: no rest begins and no file is sent after it", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>", "a.css": "a{}", "b.css": "b{}", "c.css": "c{}", "d.css": "d{}" });
    const before = await stateOf(bench);
    let first = true;

    bench.hook = async (request) => {
      if (request.method !== "PUT") return undefined;

      // The first lane is refused at once; the others are still on their way when its rest is stopped.
      if (!first) await new Promise((resolve) => setTimeout(resolve, 20));
      first = false;

      return tooMany({});
    };
    bench.paused = async (ran) => (ran.waits.length === 1 ? "interrupted" : "over");

    const failed = await bench.run(word(folder));

    expect([failed.code, failed.waits, bench.sent.filter((line) => line.startsWith("PUT")).length]).toEqual([1, [2000], 4]);
    expect(await stateOf(bench)).toEqual(before);
  });

  // Drift: a file that arrives while another lane rests rewrites the one progress line; the line that says why nothing moves would be gone for the rest of the wait.
  test("a file that arrives during a rest is counted after it, so the line of the rest stays until the rest is over", async () => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>", "a.css": "a{}" });
    let first = true;

    bench.hook = async (request) => {
      if (request.method !== "PUT") return undefined;

      if (first) {
        first = false;

        return tooMany({ "Retry-After": "4" });
      }

      return undefined;
    };
    const shown: string[][] = [];
    // The rest ends only once the other lane's file has arrived; what the line showed until then is kept.
    bench.paused = (ran) =>
      new Promise((resolve) => {
        setTimeout(() => {
          shown.push([...ran.status]);
          resolve(undefined);
        }, 20);
      });

    const made = await bench.run(word(folder), { terminal: { asks: false, progress: true } });

    expect([made.code, shown, made.status[2]]).toEqual([0, [["Publishing notes", "Rate limited by the install: resuming in 4 s (Ctrl-C cancels)"]], "Publishing notes: 1/2 files, 14 B of 17 B"]);
  });

  // Drift: the next file told arrived writes the count over the line of a rest. The files sent again after a finish found them missing are told to no one, so the line of a wait on their way would stay on the terminal through the finish.
  // Taken off as each of them arrives, one lane would blank the retry pause another lane is still in: a rest is shared and waited out by every lane, a retry pause is one lane's own.
  test.each<[string, Paused]>([
    [
      "a rest on the file sent again after the finish lost it is taken off the terminal once the file is through, before the finish",
      { lost: ["site.css"], meets: isResend, answer: () => tooMany({ "Retry-After": "1" }), waits: [1000], during: RESTING, atFinish: "", tail: [ALL_SENT, RESTING, "", ""] },
    ],
    [
      "a rest in the first pass has the count written over it, and the file sent again after the finish leaves that count on the terminal",
      { lost: ["site.css"], meets: (_bench, request) => request.method === "PUT", answer: () => tooMany({ "Retry-After": "1" }), waits: [1000], during: RESTING, atFinish: ALL_SENT, tail: [ALL_SENT, ""] },
    ],
    [
      "a retry pause of one of two files sent again stays on the terminal while the other arrives, and is taken off once both are through, before the finish",
      {
        lost: ["site.css", "index.html"],
        meets: (bench, request) => isResend(bench, request) && request.url.includes("site.css"),
        answer: () => new Response("<html>bad gateway</html>", { status: 502 }),
        waits: [1500],
        during: RETRYING,
        atFinish: "",
        tail: [RETRYING, "", ""],
      },
    ],
  ])("%s", async (_name, row) => {
    const bench = await openBench();
    const folder = folderOf("notes", PAGES);
    loseAtFinish(bench, "first", ...row.lost);
    const lose = bench.hook;
    const during: (string | undefined)[] = [];
    const atFinish: (string | undefined)[] = [];
    let live: Ran | undefined;
    let met = false;
    let finishes = 0;
    bench.hook = (request) => {
      if (!met && row.meets(bench, request)) {
        met = true;

        return row.answer();
      }

      if (request.method === "POST" && request.url.endsWith("/finish")) finishes += 1;

      if (finishes === 2 && request.url.endsWith("/finish")) atFinish.push(live?.status.at(-1));

      return lose?.(request);
    };
    // The pause ends only once the other lane's file has arrived; what the line shows then is kept, as is what it shows as the second finish begins.
    bench.paused = (ran) =>
      new Promise((resolve) => {
        setTimeout(() => {
          live = ran;
          during.push(ran.status.at(-1));
          resolve(undefined);
        }, 20);
      });
    using _half = spyOn(Math, "random").mockReturnValue(0.5);

    const made = await bench.run(word(folder), { terminal: { asks: false, progress: true } });

    expect([made.code, made.waits, during, atFinish, made.status.slice(-row.tail.length)]).toEqual([0, [...row.waits], [row.during], [row.atFinish], [...row.tail]]);
  });

  // Drift: a zone that never lets up, or a person who stops the command, must end the upload; a rest with no bound would hang a script for good.
  test.each<[string, "over" | "interrupted", number[], number, number, string]>([
    ["never lets up", "over", [2000, 4000, 8000, 16_000, 32_000, 60_000], 7, 5, `The response is not from a poplin install: status 429 from ${ORIGIN}`],
    ["is stopped by the person during the first rest", "interrupted", [2000], 1, 1, "Cancelled. Nothing changed."],
  ])("an upload whose zone %s is given up after its rests and says why", async (_name, paused, waits, puts, code, line) => {
    const bench = await openBench();
    const folder = folderOf("notes", { "index.html": "<h1>notes</h1>" });
    const before = await stateOf(bench);
    bench.hook = (request) => (request.method === "PUT" ? tooMany({}) : undefined);
    bench.paused = async () => paused;

    const failed = await bench.run(word(folder));

    expect([failed.code, failed.err.slice(0, waits.length), failed.err[waits.length], failed.waits]).toEqual([code, waits.map((wait) => `Rate limited by the install: resuming in ${wait / 1000} s`), line, waits]);
    expect(bench.sent.filter((line) => line.startsWith("PUT")).length).toBe(puts);
    expect(bench.sent.at(-1)).toStartWith("DELETE /api/uploads/");
    expect(await stateOf(bench)).toEqual(before);
  });

  // Drift: a publish reads every file before it calls the install. A stop that the reading did not hear was answered only after the whole folder was hashed, and then as a plan the command went on to send.
  test("a publish whose stop came before its files are read plans nothing, and says that nothing was sent", async () => {
    const folder = folderOf("notes", PAGES);
    const request = { kind: "publish", path: folder, target: { kind: "create" }, settings: {}, dryRun: false, json: false } as const;

    const planned = await planPublish(request as never, AbortSignal.abort(new Error("stopped by the person")));
    const unstopped = await planPublish(request as never, new AbortController().signal);

    expect([planned.ok ? "a plan" : [planned.problem.code, planned.problem.about], unstopped.ok]).toEqual([["stopped", "nothing uploaded, no site changed"], true]);
  });
});
