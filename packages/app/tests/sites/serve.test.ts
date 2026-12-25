import { beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { Site } from "@poplin/core/src/records/site";
import { UNKNOWN_CONTENTS } from "@poplin/core/src/records/version-contents";
import { MemoryStore } from "@poplin/core/src/storage/memory";
import { withPrefix } from "@poplin/core/src/storage/prefixed";
import { parseObjectKey } from "@poplin/core/src/storage/storage";
import type { SiteAddresses } from "../../src/sites/addresses";
import { DEFAULT_ICON } from "../../src/sites/default-icon";
import { MOST_STORE_CALLS, serveSite } from "../../src/sites/serve";
import { type Install, labelHost, NOW, openInstall, publicAt, typedAt, typedHost } from "./support/install";
import { LAYOUTS, PATH_ADDRESSES } from "./support/layout";

const HTML = "text/html; charset=utf-8";
const SCRIPT = "text/javascript";
const LONGEST_NAME = "a".repeat(999);
const BINARY_SIZE = 1_000_000;
const BINARY = new Uint8Array(BINARY_SIZE).map((_byte, at) => (at * 31 + (at >> 8)) % 256);
const SAME_SITE_IMAGE = { "Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" };
const CROSS_SITE_SUBREQUEST = { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" };

const PLAIN_HEADERS = {
  "cache-control": "no-store",
  "content-security-policy": "frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=15552000",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};

const MISSING_ID = "000000000000";
const HOMES = ["hidden home", "report home", "shop home", "", "", ""];

const NOT_FOUND = { status: 404, body: "Not found\n", headers: { ...PLAIN_HEADERS, "content-type": "text/plain; charset=utf-8" } };
const NO_FILE = { ...NOT_FOUND, headers: { ...NOT_FOUND.headers, "cache-control": "public, max-age=86400" } };

const HARDENING = { "accept-ranges": "bytes", "referrer-policy": "no-referrer", "strict-transport-security": "max-age=15552000", "x-content-type-options": "nosniff" };
const BLOCKING = { "content-security-policy": "frame-ancestors https://*.example.com", vary: "Sec-Fetch-Site, Sec-Fetch-Mode, Sec-Fetch-Dest, Origin, Referer" };
const SITE_HEADERS = { ...HARDENING, ...BLOCKING, "x-robots-tag": "noindex" };
const SEALING = { "content-security-policy": "frame-ancestors 'none'", "cross-origin-resource-policy": "same-origin" };

/** The sites every case asks for. */
interface World {
  readonly install: Install;
  readonly report: Site;
  readonly secret: Site;
  readonly shop: Site;
  readonly sealed: Site;
  readonly trashed: Site;
  readonly expired: Site;
}

type Serving = Install["serving"];
type Typed = "p" | "u" | "no letter";
type Outcome = "file" | "to p" | "to u" | "404";
type Ask = (world: World) => Request;

let world: World;

function ask(host: string, path: string, headers: Record<string, string> = {}, method = "GET"): Request {
  return new Request(`https://${host}${path}`, { method, headers });
}

function withProof(world: World, extra: Record<string, string> = {}): Record<string, string> {
  return { ...world.install.ownerProof, ...extra };
}

async function whole(response: Response): Promise<{ status: number; body: string; headers: Record<string, string> }> {
  return { status: response.status, body: await response.text(), headers: Object.fromEntries([...response.headers].sort()) };
}

/** The headers of a file answer without the two that differ per object. */
function fixedHeaders(response: Response): Record<string, string> {
  const headers = Object.fromEntries([...response.headers].sort());
  delete headers.etag;
  delete headers["content-length"];

  return headers;
}

function prefixOf(site: Site): string {
  return `${site.folder}/v${site.live_version}/`;
}

async function buildWorld(addresses?: SiteAddresses): Promise<World> {
  const install = await openInstall(addresses);

  const report = await install.publish({
    name: "report",
    access: "unlisted",
    files: {
      "index.html": ["report home", HTML],
      "about.html": ["about page", HTML],
      "docs/index.html": ["docs folder", HTML],
      "notes/index.html": ["notes folder", HTML],
      "blog.html": ["blog page", HTML],
      "blog/index.html": ["blog folder", HTML],
      "app.js": ["let a = 1;", SCRIPT],
      "data.bin": [BINARY, "application/octet-stream"],
      LICENSE: ["license terms", "text/plain"],
      terms: ["terms file", "text/plain"],
      "terms.html": ["terms page", HTML],
      "digits.txt": ["0123456789", "text/plain"],
      "padded.html": ["padded page", " text/html "],
      "split.txt": ["split file", "text/plain\nx-added: yes"],
      [`${LONGEST_NAME}.html`]: ["longest page", HTML],
    },
  });
  const secret = await install.publish({ name: "secret", access: "private", files: { "index.html": ["hidden home", HTML], "app.js": ["let b = 2;", SCRIPT] } });
  const shop = await install.publish({ name: "shop", access: "public", search_engines: true, files: { "index.html": ["shop home", HTML] } });
  const sealed = await install.publish({ name: "sealed", access: "unlisted", embeddable: false, files: { "index.html": ["sealed home", HTML] } });
  const trashed = await install.publish({ name: "trashed", access: "unlisted", files: { "index.html": ["trashed home", HTML] } });
  const expired = await install.publish({ name: "expired", access: "unlisted", expires: NOW - 1, files: { "index.html": ["expired home", HTML] } });
  await install.database.trashSite(trashed.id, { as: "person", by: install.owner, at: NOW });

  return { install, report, secret, shop, sealed, trashed, expired };
}

function serve(request: Request, changes: Partial<Serving> = {}): Promise<Response> {
  return serveSite(request, { ...world.install.serving, ...changes });
}

function settingsWith(changes: Partial<Serving["settings"]>): Partial<Serving> {
  return { settings: { ...world.install.serving.settings, ...changes } };
}

beforeAll(async () => {
  world = await buildWorld();
});

describe("methods", () => {
  // Drift: a site would start answering writes or preflights, and a script of another origin would get a say.
  test.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])("%s is refused with 405 and the allowed methods, on a site and on no site alike", async (method) => {
    const onSite = await whole(await serve(ask(labelHost(world.report), "/", {}, method)));
    const onNone = await whole(await serve(ask("elsewhere.example.com", "/", {}, method)));
    const refusal = { status: 405, body: "Method not allowed\n", headers: { ...PLAIN_HEADERS, allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" } };

    expect([onSite, onNone]).toEqual([refusal, refusal]);
  });

  // Drift: a HEAD would carry the page, or cost a body read from the bucket.
  test("HEAD sends the headers of the file and no body, and never opens the object", async () => {
    const before = world.install.bodies.length;
    const response = await serve(ask(labelHost(world.report), "/about", {}, "HEAD"));

    expect({ ...(await whole(response)), opened: world.install.bodies.length - before }).toEqual({
      status: 200,
      body: "",
      headers: { ...SITE_HEADERS, "cache-control": "public, max-age=300, must-revalidate", "content-length": "10", "content-type": HTML, etag: expect.stringMatching(/^"v1-[0-9a-z]+"$/) },
      opened: 0,
    });
  });

  // Drift: a refusal to a HEAD would carry a body, which HTTP forbids.
  test("HEAD of nothing is the 404 without its body", async () => {
    expect(await whole(await serve(ask(labelHost(world.report), "/nothing.txt", {}, "HEAD")))).toEqual({ ...NO_FILE, body: "" });
  });
});

describe("not found", () => {
  const cases: readonly (readonly [string, Ask])[] = [
    ["a hostname outside the domain", () => ask("report-page.example.org", "/")],
    ["a hostname without the marker", () => ask("report.example.com", "/")],
    ["the domain itself", () => ask("example.com", "/")],
    ["a label that is no name", () => ask("a_b-page.example.com", "/")],
    ["a hostname one level deeper", (w) => ask(`www.${labelHost(w.report)}`, "/")],
    ["a public name no site holds", () => ask("nobody-page.example.com", "/")],
    ["the public name of a site that is not public", () => ask("report-page.example.com", "/")],
    ["a missing file of a private site, asked by the owner", (w) => ask(labelHost(w.secret), "/nothing.txt", withProof(w))],
  ];

  // Drift: one cause would get its own status, header, or wording, and a visitor could tell a private site from no site.
  test.each(cases)("%s answers the one 404", async (_why, request) => {
    expect(await whole(await serve(request(world)))).toEqual(NOT_FOUND);
  });
});

describe("a missing file", () => {
  const cases: readonly (readonly [string, Ask, string])[] = [
    ["an unlisted site", (w) => ask(labelHost(w.report), "/robots.txt"), "public, max-age=86400"],
    ["an unlisted site, as a page", (w) => ask(labelHost(w.report), "/nothing"), "public, max-age=86400"],
    ["a public site at its public name", () => ask("shop-page.example.com", "/robots.txt"), "public, max-age=86400"],
    ["a private site, under p with the owner's proof", (w) => ask(labelHost(w.secret), "/robots.txt", withProof(w)), "no-store"],
  ];

  // Drift: a browser would ask the Worker for a missing file on every page view, or would keep a 404 past the day a file was published in, or a 404 under p would be kept at all.
  test.each(cases)("of %s is the 404 with the cache rule %3$s", async (_why, request, cache) => {
    expect(await whole(await serve(request(world)))).toEqual({ ...NOT_FOUND, headers: { ...NOT_FOUND.headers, "cache-control": cache } });
  });
});

describe("access", () => {
  // The six outcomes of a row stand for the record states: private, unlisted, public, missing, trashed, expired.
  const table: readonly (readonly [Typed, boolean, readonly Outcome[]])[] = [
    ["u", false, ["to p", "file", "file", "to p", "to p", "to p"]],
    ["u", true, ["to p", "file", "file", "to p", "to p", "to p"]],
    ["no letter", false, ["to p", "file", "file", "to p", "to p", "to p"]],
    ["no letter", true, ["to p", "file", "file", "to p", "to p", "to p"]],
    ["p", false, ["404", "404", "404", "404", "404", "404"]],
    ["p", true, ["file", "to u", "to u", "404", "404", "404"]],
  ];

  // Drift: a private site's bytes would go out under the open letter or without the login's proof, a redirect would tell a real private id from a made-up one, or a name before the id would start to matter.
  test.each(table)("under %s, with the owner's proof %p, the six record states answer %j, whatever name is typed", async (letter, proven, outcomes) => {
    const sites = [world.secret, world.report, world.shop, { id: MISSING_ID, name: "nobody" }, world.trashed, world.expired];
    const names = (site: (typeof sites)[number]): (string | undefined)[] => [site.name, "other", undefined];
    const asked = sites.flatMap((site, at) => names(site).map((name) => ({ typed: { id: site.id, ...(name === undefined ? {} : { name }) }, outcome: outcomes[at] ?? "404", home: HOMES[at] ?? "" })));
    const before = world.install.keys.length;

    for (const { typed, outcome, home } of asked) {
      const response = await serve(ask(typedHost(typed, letter === "no letter" ? undefined : letter), "/index.html?x=1", proven ? world.install.ownerProof : {}));
      const moved = (to: "p" | "u"): unknown => ({ status: 302, body: "", headers: { ...PLAIN_HEADERS, location: `https://${typedHost(typed, to)}/index.html?x=1` } });
      const answers = { file: { status: 200, body: home }, "to p": moved("p"), "to u": moved("u"), "404": NOT_FOUND };
      const answered = await whole(response);

      expect<unknown>([typed, outcome === "file" ? { status: answered.status, body: answered.body } : answered]).toEqual([typed, answers[outcome]]);
    }

    expect(world.install.keys.length - before).toBe(asked.filter(({ outcome }) => outcome === "file").length);
  });

  // Drift: a request that came around the login would cost a database query, and a flood of them would be paid for by the install.
  test("under p, a request without the proof is refused before anything is looked up", async () => {
    const asked: unknown[] = [];
    const database = { findServed: async (address: unknown) => void asked.push(address) };

    expect([(await serve(ask(typedHost(world.secret, "p"), "/"), { database: database as never })).status, asked]).toEqual([404, []]);
  });

  // Drift: a redirect would drop the page or the query a link named, or carry a second slash into another host.
  test.each([
    ["/docs/page.html?x=1&y=%2F", "/docs/page.html?x=1&y=%2F"],
    ["//evil.example/", "//evil.example/"],
    ["/a\\b?q=a\\b", "/a/b?q=a\\b"],
  ])("a redirect to the other letter keeps the path and the query: %s", async (path, kept) => {
    const response = await serve(ask(typedHost(world.secret, "u"), path));

    expect([response.status, response.headers.get("Location")]).toEqual([302, `https://${labelHost(world.secret)}${kept}`]);
  });

  const open: readonly (readonly [string, Ask, string])[] = [
    ["an unlisted site at its label", (w) => ask(labelHost(w.report), "/"), "report home"],
    ["a public site at its label", (w) => ask(labelHost(w.shop), "/"), "shop home"],
    ["a public site at its public name", () => ask("shop-page.example.com", "/"), "shop home"],
  ];

  // Drift: a shared link would start asking for a login, or a public site would lose one of its two addresses.
  test.each(open)("%s opens without a session", async (_why, request, body) => {
    const response = await serve(request(world));

    expect([response.status, await response.text()]).toEqual([200, body]);
  });

  // Drift: a leaked address would keep working after the owner asked for a new one.
  test("after a new id the old address is gone and the new one serves", async () => {
    const install = await openInstall();
    const before = await install.publish({ name: "moved", access: "unlisted", files: { "index.html": ["moved home", HTML] } });
    const changed = await install.database.giveNewId(before.id, { as: "person", by: install.owner, at: NOW });
    if (changed.kind !== "done") throw new Error(`the id did not change: ${changed.kind}`);

    const old = await serveSite(ask(typedHost(before, "p"), "/", install.ownerProof), install.serving);
    const fresh = await serveSite(ask(labelHost(changed.site), "/"), install.serving);

    expect([await whole(old), fresh.status, await fresh.text()]).toEqual([NOT_FOUND, 200, "moved home"]);
  });

  // Drift: a rename is promised to break no link; an address that compared the name it carries would lose every label sent out before the rename.
  test("after a rename the address with the old name still serves, and so does the one with the new name", async () => {
    const install = await openInstall();
    const before = await install.publish({ name: "drafts", access: "unlisted", files: { "index.html": ["renamed home", HTML] } });
    const changed = await install.database.changeDetails(before.id, { name: "notes" as Site["name"] }, { as: "person", by: install.owner, at: NOW });
    if (changed.kind !== "done") throw new Error(`the name did not change: ${changed.kind}`);

    const old = await serveSite(ask(labelHost(before), "/"), install.serving);
    const fresh = await serveSite(ask(labelHost(changed.site), "/"), install.serving);

    expect([old.status, await old.text(), fresh.status, await fresh.text()]).toEqual([200, "renamed home", 200, "renamed home"]);
  });
});

describe("paths", () => {
  const found: readonly (readonly [string, readonly string[], string])[] = [
    ["/", ["index.html"], "report home"],
    ["/docs/", ["docs/index.html"], "docs folder"],
    ["/index.html", ["index.html"], "report home"],
    ["/app.js", ["app.js"], "let a = 1;"],
    ["/about", ["about.html"], "about page"],
    ["/about.html", ["about.html"], "about page"],
    ["/notes", ["notes.html", "notes/index.html"], "notes folder"],
    ["/LICENSE", ["LICENSE"], "license terms"],
    ["/terms", ["terms"], "terms file"],
    ["/terms.html", ["terms.html"], "terms page"],
    ["/blog", ["blog.html"], "blog page"],
    ["/blog/", ["blog/index.html"], "blog folder"],
    ["/docs/index", ["docs/index.html"], "docs folder"],
    ["/app.js?v=2", ["app.js"], "let a = 1;"],
    ["/%61bout", ["about.html"], "about page"],
    ["/docs/%2e%2e/app.js", ["app.js"], "let a = 1;"],
    [`/${LONGEST_NAME}`, [`${LONGEST_NAME}.html`], "longest page"],
  ];

  // Drift: a clean URL would cost a redirect hop or a read of a file the version is known not to hold, a file without an extension would be unreachable, or the order (the exact file, the page, the folder) would change.
  test.each(found)("%s is answered at once from the keys %j", async (path, keys, body) => {
    const before = world.install.keys.length;
    const response = await serve(ask(labelHost(world.report), path));

    expect({ status: response.status, body: await response.text(), keys: world.install.keys.slice(before) }).toEqual({
      status: 200,
      body,
      keys: keys.map((key) => `${prefixOf(world.report)}${key}`),
    });
  });

  const missing: readonly (readonly [string, readonly string[]])[] = [
    ["/nothing", ["nothing.html", "nothing/index.html"]],
    ["/nothing.txt", ["nothing.txt"]],
    ["/nothing/", ["nothing/index.html"]],
    ["/404.html", ["404.html"]],
    // The site holds a file named `terms`: a path that is only the start of that name is no file of it.
    ["/term", ["term.html", "term/index.html"]],
  ];

  // Drift: a miss would cost more reads than the published bound: two for a path without an extension and one otherwise, and none for a 404 page the version is known not to hold.
  test.each(missing)("%s is the 404 after reading only %j", async (path, keys) => {
    const before = world.install.keys.length;
    const response = await serve(ask(labelHost(world.report), path));

    expect({ ...(await whole(response)), keys: world.install.keys.slice(before) }).toEqual({ ...NO_FILE, keys: keys.map((key) => `${prefixOf(world.report)}${key}`) });
  });

  const hostile: readonly (readonly [string, (w: World) => string])[] = [
    ["an encoded slash climbing out", (w) => `/..%2f..%2f${prefixOf(w.secret)}index.html`],
    ["an encoded slash inside a segment", () => "/docs%2findex.html"],
    ["a twice-encoded dot segment", (w) => `/%252e%252e/%252e%252e/${prefixOf(w.secret)}index.html`],
    ["a twice-encoded dot", () => "/%252e/index.html"],
    ["an encoded backslash climbing out", (w) => `/..%5c..%5c${w.secret.folder}%5cv1%5cindex.html`],
    ["an encoded backslash", () => "/docs%5cindex.html"],
    ["an empty segment", () => "/docs//index.html"],
    ["a leading empty segment", () => "//index.html"],
    ["a control character", () => "/app%00.js"],
    ["a line break", () => "/app%0a.js"],
    ["a malformed escape", () => "/app%zz.js"],
    ["a lone percent sign", () => "/100%"],
    ["bytes that are not UTF-8", () => "/%c0%ae%c0%ae/index.html"],
    ["text that is not normalized", () => "/e%CC%81.html"],
    ["a key past the store's limit", () => `/${"a".repeat(1100)}.html`],
  ];

  // Drift: a path could name a key the store would refuse or resolve into another site's folder.
  test.each(hostile)("%s is the 404 after no read at all", async (_why, path) => {
    const before = world.install.keys.length;
    const response = await serve(ask(labelHost(world.report), path(world)));

    expect({ ...(await whole(response)), keys: world.install.keys.slice(before) }).toEqual({ ...NO_FILE, keys: [] });
  });

  const climbing: readonly (readonly [string, (w: World) => string])[] = [
    ["dot segments", (w) => `/../../${prefixOf(w.secret)}index.html`],
    ["encoded dot segments", (w) => `/%2e%2e/%2E%2E/${prefixOf(w.secret)}index.html`],
    ["half-encoded dot segments", (w) => `/.%2e/%2e./${prefixOf(w.secret)}index.html`],
    ["a backslash, which a URL reads as a slash", (w) => `/..\\..\\${prefixOf(w.secret)}index.html`],
  ];

  // Drift: a path a URL parser resolves would reach another site's folder: it must stay a path under this site's own live version.
  test.each(climbing)("%s aimed at another site's folder read only this site's folder and find nothing", async (_why, path) => {
    const before = world.install.keys.length;
    const response = await serve(ask(labelHost(world.report), path(world)));
    const keys = world.install.keys.slice(before);

    expect({ ...(await whole(response)), outside: keys.filter((key) => !key.startsWith(prefixOf(world.report))), reads: keys.length }).toEqual({ ...NO_FILE, outside: [], reads: 1 });
  });

  // Drift: an install on a bucket of the user's own keeps its files under a folder, which takes its share of the longest key; a path measured against the bare key rule alone would reach the store
  // as a key the folder takes past its bound, and the request would fail instead of finding nothing.
  test("under a folder of the bucket, the longest page's address names a key the folder takes past the store's bound and is the 404 after no read, where a page at the longest path a publish takes there is served", async () => {
    const inner = new MemoryStore();
    const store = withPrefix(inner, "installs/one/");
    // The site's folder and `/v1/` take 20 bytes: the longest page, 1004, fills the bare 1024 and passes the 1011 the folder leaves. A publish measures under the widest prefix, 35 bytes, and takes 976 there.
    const longest = `${"a".repeat(971)}.html`;
    const key = parseObjectKey(`${prefixOf(world.report)}${longest}`);
    if (!key.ok) throw new Error(`the test's own key was refused: ${key.refusal}`);

    await store.write(key.key, new TextEncoder().encode("longest under the folder"), { contentType: HTML });
    const asked = [spyOn(inner, "head"), spyOn(inner, "read")];
    const refused = await serve(ask(labelHost(world.report), `/${LONGEST_NAME}`), { store });
    const served = await serve(ask(labelHost(world.report), `/${longest}`), { store });

    expect({ refused: await whole(refused), served: [served.status, await served.text()], asked: asked.map((spy) => spy.mock.calls.length) }).toEqual({
      refused: NO_FILE,
      served: [200, "longest under the folder"],
      asked: [0, 1],
    });
  });
});

describe("a site's own 404 page", () => {
  const LOST = "<h1>lost</h1>";
  const OLDER_TAG = '"v0-lx2a"';
  const PAGE_CACHE = "public, max-age=300, must-revalidate";

  /** The sites of these cases: three that hold a `404.html`, one that holds none, and two that are no longer served. */
  interface Lost {
    readonly install: Install;
    readonly guide: Site;
    readonly store: Site;
    readonly vault: Site;
    readonly bare: Site;
    readonly gone: Site;
    readonly lapsed: Site;
  }

  type AskLost = (lost: Lost) => Request;

  let lost: Lost;

  const answer = (request: Request): Promise<Response> => serveSite(request, lost.install.serving);
  const proven = (extra: Record<string, string> = {}): Record<string, string> => ({ ...lost.install.ownerProof, ...extra });
  const byHead = (request: Request): Request => new Request(request.url, { method: "HEAD", headers: request.headers });
  const moved = (typed: Site, to: "p" | "u"): unknown => ({ status: 302, body: "", headers: { ...PLAIN_HEADERS, location: `https://${typedHost(typed, to)}/nothing.txt` } });

  /** What the site's 404 page goes out with: the headers of its home page, without the tag and the range offer, under the given cache rule. */
  const lostHeaders = async (home: Request, cache: string): Promise<Record<string, string>> => {
    const headers = fixedHeaders(await answer(home));
    delete headers["accept-ranges"];

    return { ...headers, "cache-control": cache, "content-length": String(LOST.length) };
  };

  beforeAll(async () => {
    const install = await openInstall();
    const files = { "index.html": ["home", HTML], "404.html": [LOST, HTML] } as const;

    const guide = await install.publish({ name: "guide", access: "unlisted", files: { ...files, "about.html": ["about page", HTML] } });
    const store = await install.publish({ name: "store", access: "public", search_engines: true, files });
    const vault = await install.publish({ name: "vault", access: "private", files });
    const bare = await install.publish({ name: "bare", access: "unlisted", files: { "index.html": ["home", HTML] } });
    const gone = await install.publish({ name: "gone", access: "unlisted", files });
    const lapsed = await install.publish({ name: "lapsed", access: "unlisted", expires: NOW - 1, files });
    await install.database.trashSite(gone.id, { as: "person", by: install.owner, at: NOW });

    lost = { install, guide, store, vault, bare, gone, lapsed };
  });

  const shown: readonly (readonly [string, AskLost, AskLost, string])[] = [
    ["an unlisted site", (l) => ask(labelHost(l.guide), "/nothing.txt"), (l) => ask(labelHost(l.guide), "/"), PAGE_CACHE],
    ["an unlisted site, at a path with no extension", (l) => ask(labelHost(l.guide), "/nothing"), (l) => ask(labelHost(l.guide), "/"), PAGE_CACHE],
    ["an unlisted site, at a path that is no file path", (l) => ask(labelHost(l.guide), "/docs%2fnothing"), (l) => ask(labelHost(l.guide), "/"), PAGE_CACHE],
    ["an unlisted site, asked for a part of a file", (l) => ask(labelHost(l.guide), "/nothing.txt", { Range: "bytes=0-1" }), (l) => ask(labelHost(l.guide), "/"), PAGE_CACHE],
    ["a public site at its label", (l) => ask(labelHost(l.store), "/nothing.txt"), (l) => ask(labelHost(l.store), "/"), PAGE_CACHE],
    ["a public site at its public name", () => ask("store-page.example.com", "/nothing.txt"), () => ask("store-page.example.com", "/"), PAGE_CACHE],
    ["a private site, under p with the owner's proof", (l) => ask(labelHost(l.vault), "/nothing.txt", proven()), (l) => ask(labelHost(l.vault), "/", proven()), "no-store"],
  ];

  // Drift: a visitor of a site with a 404 page would get the bare text, or the page would go out as a success, lose a page's hardening, or be kept past the publish that adds the file.
  test.each(shown)("a missing file of %s is its 404.html with status 404, a page's headers, no tag, and the cache rule %4$s", async (_why, request, home, cache) => {
    expect(await whole(await answer(request(lost)))).toEqual({ status: 404, body: LOST, headers: await lostHeaders(home(lost), cache) });
  });

  // Drift: a HEAD of a missing file would carry the page, cost a body read, or answer unlike the GET.
  test.each(shown)("a HEAD for a missing file of %s is the same answer without its body, and opens no object", async (_why, request, home, cache) => {
    const headers = await lostHeaders(home(lost), cache);
    const before = lost.install.bodies.length;
    const response = await answer(byHead(request(lost)));

    expect({ ...(await whole(response)), opened: lost.install.bodies.length - before }).toEqual({ status: 404, body: "", headers, opened: 0 });
  });

  // Drift: a method a site refuses would be answered with its 404 page.
  test("a refused method stays refused on a site with a 404 page", async () => {
    const response = await answer(ask(labelHost(lost.guide), "/nothing.txt", {}, "POST"));

    expect([response.status, await response.text()]).toEqual([405, "Method not allowed\n"]);
  });

  const hidden: readonly (readonly [string, AskLost, (lost: Lost) => unknown])[] = [
    ["a private site under u", (l) => ask(typedHost(l.vault, "u"), "/nothing.txt"), (l) => moved(l.vault, "p")],
    ["a private site under u, with the owner's proof", (l) => ask(typedHost(l.vault, "u"), "/nothing.txt", proven()), (l) => moved(l.vault, "p")],
    ["a private site under p, without the proof", (l) => ask(labelHost(l.vault), "/nothing.txt"), () => NOT_FOUND],
    ["an open site under p, without the proof", (l) => ask(typedHost(l.guide, "p"), "/nothing.txt"), () => NOT_FOUND],
    ["an open site under p, with the owner's proof", (l) => ask(typedHost(l.guide, "p"), "/nothing.txt", proven()), (l) => moved(l.guide, "u")],
    ["a site in the trash under u", (l) => ask(typedHost(l.gone, "u"), "/nothing.txt"), (l) => moved(l.gone, "p")],
    ["a site in the trash under p, with the owner's proof", (l) => ask(typedHost(l.gone, "p"), "/nothing.txt", proven()), () => NOT_FOUND],
    ["an expired site under u", (l) => ask(typedHost(l.lapsed, "u"), "/nothing.txt"), (l) => moved(l.lapsed, "p")],
    ["an expired site under p, with the owner's proof", (l) => ask(typedHost(l.lapsed, "p"), "/nothing.txt", proven()), () => NOT_FOUND],
    ["the public name of a site that is not public", () => ask("guide-page.example.com", "/nothing.txt"), () => NOT_FOUND],
    ["a subrequest of a page that is no site of the install", (l) => ask(labelHost(l.guide), "/nothing.txt", CROSS_SITE_SUBREQUEST), () => ({ ...NOT_FOUND, status: 403, body: "Forbidden\n" })],
  ];

  // Drift: a 404 page would tell a visitor who may not open a site that it exists: a private, trashed, or expired site would answer unlike no site at all.
  test.each(hidden)("%s answers as it does for a site without a 404 page, by GET and by HEAD, and reads nothing", async (_why, request, expected) => {
    const before = lost.install.keys.length;
    const got = await whole(await answer(request(lost)));
    const head = await whole(await answer(byHead(request(lost))));

    expect<unknown>({ got, head, reads: lost.install.keys.length - before }).toEqual({ got: expected(lost), head: { ...(expected(lost) as object), body: "" }, reads: 0 });
  });

  const real: readonly (readonly [string, string, string, readonly string[]])[] = [
    ["the 404 page asked for by its name", "/404.html", LOST, ["404.html"]],
    ["the 404 page asked for without its ending", "/404", LOST, ["404.html"]],
    ["a page asked for without its ending", "/about", "about page", ["about.html"]],
  ];

  // Drift: the 404 page would stop being a file of its own, or would stand in for a file the clean address still finds.
  test.each(real)("%s is a file like any other: 200 with a page's tag", async (_what, path, body, keys) => {
    const before = lost.install.keys.length;
    const response = await answer(ask(labelHost(lost.guide), path));

    expect([response.status, response.headers.get("ETag"), await response.text(), lost.install.keys.slice(before)]).toEqual([
      200,
      expect.stringMatching(/^"v1-[0-9a-z]+"$/),
      body,
      keys.map((key) => `${prefixOf(lost.guide)}${key}`),
    ]);
  });

  const reads: readonly (readonly [string, (lost: Lost) => Site, string, string, readonly string[]])[] = [
    ["a site with a 404 page", (l) => l.guide, "GET", "/nothing", ["nothing.html", "nothing/index.html", "404.html"]],
    ["a site with a 404 page, by HEAD", (l) => l.guide, "HEAD", "/nothing.txt", ["nothing.txt", "404.html"]],
    ["a site with a 404 page, at a path inside a folder",(l) => l.guide, "GET", "/docs/nothing.txt", ["docs/nothing.txt", "404.html"]],
    ["a site without one, asked for a folder's 404 page", (l) => l.bare, "GET", "/docs/404.html", ["docs/404.html"]],
  ];

  // Drift: a miss would cost more than one read past the file's own keys, a site without a 404 page would pay a read for it, or a folder's `404.html` would start to be looked for.
  test.each(reads)("a miss on %s reads the file's keys, and then the root 404.html once where the site holds one", async (_why, site, method, path, keys) => {
    const before = lost.install.keys.length;
    const response = await answer(ask(labelHost(site(lost)), path, {}, method));
    await response.body?.cancel();

    expect([response.status, lost.install.keys.slice(before)]).toEqual([404, keys.map((key) => `${prefixOf(site(lost))}${key}`)]);
  });

  const held: readonly (readonly [string, Record<string, string>, string, string | null])[] = [
    ["a GET that holds another version", { "If-None-Match": OLDER_TAG }, "GET", '"cache"'],
    ["a GET for a part of a file that holds another version", { "If-None-Match": OLDER_TAG, Range: "bytes=0-1" }, "GET", null],
    ["a HEAD that holds another version", { "If-None-Match": OLDER_TAG }, "HEAD", null],
    ["a GET that holds a tag that is no version", { "If-None-Match": '"memory-1"' }, "GET", null],
  ];

  // Drift: a visitor who holds a page the live version dropped would keep that version's styles beside the 404 page, or a request a found page tells nothing would be told to drop its cache.
  test.each(held)("%s gets the 404 page and is told what a page would tell it", async (_what, sent, method, signal) => {
    const response = await answer(ask(labelHost(lost.guide), "/nothing.txt", sent, method));

    expect([response.status, response.headers.get("Clear-Site-Data")]).toEqual([404, signal]);
  });

  // Drift: a 404.html stored as something other than a page would tell a browser to drop its files, which that file found by its own name never does.
  test("a 404.html that is no page is sent as stored, and tells a request that holds another version to drop nothing", async () => {
    const install = await openInstall();
    const site = await install.publish({ name: "plain", access: "unlisted", files: { "404.html": ["lost", "text/plain"] } });
    const response = await serveSite(ask(labelHost(site), "/nothing.txt", { "If-None-Match": OLDER_TAG }), install.serving);

    expect([response.status, response.headers.get("Content-Type"), response.headers.get("Clear-Site-Data"), await response.text()]).toEqual([404, "text/plain", null, "lost"]);
  });
});

describe("the icon of a site that holds none", () => {
  const DRAWING = "image/svg+xml";
  const ICON_LENGTH = String(new TextEncoder().encode(DEFAULT_ICON).length);
  const ICON_TAG = expect.stringMatching(/^"[0-9a-f]{64}"$/);

  /** The sites of these cases: each holds a drawing beside its home page, two hold an icon of their own, and two are no longer served. */
  interface Icons {
    readonly install: Install;
    readonly bare: Site;
    readonly lost: Site;
    readonly own: Site;
    readonly blank: Site;
    readonly open: Site;
    readonly vault: Site;
    readonly gone: Site;
    readonly lapsed: Site;
  }

  type AskIcons = (icons: Icons) => Request;

  /** An answer with what it cost the store: the keys it was asked for, without the site's folder, and the bodies it opened. */
  interface Costed {
    readonly status: number;
    readonly body: string;
    readonly headers: Record<string, string>;
    readonly calls: readonly string[];
    readonly opened: number;
  }

  let icons: Icons;

  const proven = (extra: Record<string, string> = {}): Record<string, string> => ({ ...icons.install.ownerProof, ...extra });
  const byHead = (request: Request): Request => new Request(request.url, { method: "HEAD", headers: request.headers });
  const moved = (typed: Site, to: "p" | "u"): unknown => ({ status: 302, body: "", headers: { ...PLAIN_HEADERS, location: `https://${typedHost(typed, to)}/favicon.ico` } });

  async function costed(site: Site, request: Request): Promise<Costed> {
    const [calls, opened] = [icons.install.keys.length, icons.install.bodies.length];
    const response = await serveSite(request, icons.install.serving);

    return { ...(await whole(response)), calls: icons.install.keys.slice(calls).map((key) => key.replace(prefixOf(site), "")), opened: icons.install.bodies.length - opened };
  }

  /** What poplin's icon goes out with: the headers of the drawing the site holds at the same address, with the icon's own tag and length, no offer of a part, and an hour where the drawing has a day. */
  async function iconHeaders(drawing: Request): Promise<Record<string, unknown>> {
    const ofDrawing = fixedHeaders(await serveSite(drawing, icons.install.serving));
    const kept = String(ofDrawing["cache-control"]).replace("max-age=86400", "max-age=3600");

    return { ...ofDrawing, "accept-ranges": "none", "cache-control": kept, "content-length": ICON_LENGTH, etag: ICON_TAG };
  }

  beforeAll(async () => {
    const install = await openInstall();
    const files = { "index.html": ["home", HTML], "mark.svg": ["<svg/>", DRAWING] } as const;
    const lostPage = { "404.html": ["<h1>lost</h1>", HTML] } as const;

    const bare = await install.publish({ name: "bare", access: "unlisted", files });
    const lost = await install.publish({ name: "lost", access: "unlisted", files: { ...files, ...lostPage } });
    const own = await install.publish({ name: "own", access: "unlisted", files: { ...files, ...lostPage, "favicon.ico": ["own icon", "image/x-icon"] } });
    const blank = await install.publish({ name: "blank", access: "unlisted", files: { ...files, "favicon.ico": ["", "image/x-icon"] } });
    const open = await install.publish({ name: "open", access: "public", search_engines: true, files });
    const vault = await install.publish({ name: "vault", access: "private", files: { ...files, ...lostPage } });
    const gone = await install.publish({ name: "gone", access: "unlisted", files });
    const lapsed = await install.publish({ name: "lapsed", access: "unlisted", expires: NOW - 1, files });
    await install.database.trashSite(gone.id, { as: "person", by: install.owner, at: NOW });

    icons = { install, bare, lost, own, blank, open, vault, gone, lapsed };
  });

  // Drift: the icon would lose a header every file of a site carries, or would be kept a day as a file is, so a site published with its own icon would show poplin's for a day more.
  test("goes out as a drawing with exactly the headers of a file of an unlisted site, but kept for an hour", async () => {
    expect(await whole(await serveSite(ask(labelHost(icons.bare), "/favicon.ico"), icons.install.serving))).toEqual({
      status: 200,
      body: DEFAULT_ICON,
      headers: { ...SITE_HEADERS, "accept-ranges": "none", "cache-control": "public, max-age=3600", "content-length": ICON_LENGTH, "content-type": DRAWING, etag: ICON_TAG },
    });
  });

  const shown: readonly (readonly [string, (icons: Icons) => Site, (path: string) => AskIcons])[] = [
    ["an unlisted site", (i) => i.bare, (path) => (i) => ask(labelHost(i.bare), path)],
    ["an unlisted site with a 404 page, which is not read", (i) => i.lost, (path) => (i) => ask(labelHost(i.lost), path)],
    ["a public site at its label", (i) => i.open, (path) => (i) => ask(labelHost(i.open), path)],
    ["a public site at its public name", (i) => i.open, (path) => () => ask("open-page.example.com", path)],
    ["a private site, under p with the owner's proof", (i) => i.vault, (path) => (i) => ask(labelHost(i.vault), path, proven())],
    ["an unlisted site, by a request that holds other tags", (i) => i.bare, (path) => (i) => ask(labelHost(i.bare), path, { "If-None-Match": '"other", "more"' })],
  ];

  // Drift: a site without an icon would show a blank tab again, the icon would cost a second call to the store, or it would go out unlike a file of the same site.
  test.each(shown)("%s gets poplin's icon whole, with the headers of a drawing of that site, at one call to the store", async (_why, site, at) => {
    const headers = await iconHeaders(at("/mark.svg")(icons));

    expect<unknown>(await costed(site(icons), at("/favicon.ico")(icons))).toEqual({ status: 200, body: DEFAULT_ICON, headers, calls: ["favicon.ico"], opened: 0 });
  });

  // Drift: a HEAD for the icon would answer unlike the GET it stands for.
  test.each(shown)("%s: a HEAD is the same answer without its body", async (_why, site, at) => {
    const headers = await iconHeaders(at("/mark.svg")(icons));

    expect<unknown>(await costed(site(icons), byHead(at("/favicon.ico")(icons)))).toEqual({ status: 200, body: "", headers, calls: ["favicon.ico"], opened: 0 });
  });

  const others: readonly (readonly [string, string, Record<string, string>])[] = [
    ["the same file under an escape", "/favicon%2Eico", {}],
    ["the same file with a query", "/favicon.ico?v=2", {}],
    ["a part of the icon, which is not followed", "/favicon.ico", { Range: "bytes=0-3" }],
  ];

  // Drift: the icon would depend on how the address of the one file is spelled, or a part of it would go out as if the store held it.
  test.each(others)("a request for %s gets the icon whole", async (_what, path, headers) => {
    const got = await costed(icons.bare, ask(labelHost(icons.bare), path, headers));

    expect([got.status, got.body, got.headers["accept-ranges"], got.headers["content-range"], got.calls]).toEqual([200, DEFAULT_ICON, "none", undefined, ["favicon.ico"]]);
  });

  const kept: readonly (readonly [string, (icons: Icons) => Site, string, string])[] = [
    ["a site with an icon of its own", (i) => i.own, "own icon", "8"],
    ["a site whose own icon is an empty file", (i) => i.blank, "", "0"],
  ];

  // Drift: poplin's icon would replace one a person published, or a person could no longer publish an empty file to show none.
  test.each(kept)("%s is answered its own file, as before", async (_why, site, body, length) => {
    const got = await costed(site(icons), ask(labelHost(site(icons)), "/favicon.ico"));

    expect([got.status, got.body, got.headers["content-type"], got.headers["content-length"], got.headers["accept-ranges"], got.calls]).toEqual([200, body, "image/x-icon", length, "bytes", ["favicon.ico"]]);
  });

  const plainMisses: readonly (readonly [string, readonly string[]])[] = [
    ["/sub/favicon.ico", ["sub/favicon.ico"]],
    ["/favicon.ico/", ["favicon.ico/index.html"]],
    ["/FAVICON.ICO", ["FAVICON.ICO"]],
    ["/favicon.png", ["favicon.png"]],
    ["/favicon", ["favicon.html", "favicon/index.html"]],
    ["/apple-touch-icon.png", ["apple-touch-icon.png"]],
  ];

  // Drift: poplin's icon would answer for a file a page names itself, in a folder or under another name, where a miss must stay a miss.
  test.each(plainMisses)("%s is no address of the icon: the 404 after reading only %j", async (path, calls) => {
    expect<unknown>(await costed(icons.bare, ask(labelHost(icons.bare), path))).toEqual({ ...NO_FILE, calls, opened: 0 });
  });

  // Drift: a folder's icon on a site with a 404 page would stop getting that page.
  test("a missing icon inside a folder of a site with a 404 page gets that page", async () => {
    const got = await costed(icons.lost, ask(labelHost(icons.lost), "/sub/favicon.ico"));

    expect([got.status, got.body, got.calls]).toEqual([404, "<h1>lost</h1>", ["sub/favicon.ico", "404.html"]]);
  });

  const hidden: readonly (readonly [string, AskIcons, (icons: Icons) => unknown])[] = [
    ["a private site under u", (i) => ask(typedHost(i.vault, "u"), "/favicon.ico"), (i) => moved(i.vault, "p")],
    ["a private site under u, with the owner's proof", (i) => ask(typedHost(i.vault, "u"), "/favicon.ico", proven()), (i) => moved(i.vault, "p")],
    ["a private site under p, without the proof", (i) => ask(labelHost(i.vault), "/favicon.ico"), () => NOT_FOUND],
    ["an open site under p, without the proof", (i) => ask(typedHost(i.bare, "p"), "/favicon.ico"), () => NOT_FOUND],
    ["an open site under p, with the owner's proof", (i) => ask(typedHost(i.bare, "p"), "/favicon.ico", proven()), (i) => moved(i.bare, "u")],
    ["a site in the trash under u", (i) => ask(typedHost(i.gone, "u"), "/favicon.ico"), (i) => moved(i.gone, "p")],
    ["a site in the trash under p, with the owner's proof", (i) => ask(typedHost(i.gone, "p"), "/favicon.ico", proven()), () => NOT_FOUND],
    ["an expired site under u", (i) => ask(typedHost(i.lapsed, "u"), "/favicon.ico"), (i) => moved(i.lapsed, "p")],
    ["an expired site under p, with the owner's proof", (i) => ask(typedHost(i.lapsed, "p"), "/favicon.ico", proven()), () => NOT_FOUND],
    ["no site under u", () => ask(typedHost({ id: MISSING_ID }, "u"), "/favicon.ico"), () => moved({ id: MISSING_ID } as Site, "p")],
    ["no site under p, with the owner's proof", () => ask(typedHost({ id: MISSING_ID }, "p"), "/favicon.ico", proven()), () => NOT_FOUND],
    ["the public name of a site that is not public", () => ask("bare-page.example.com", "/favicon.ico"), () => NOT_FOUND],
    ["a public name no site holds", () => ask("nobody-page.example.com", "/favicon.ico"), () => NOT_FOUND],
    ["a hostname that is no site address", () => ask("example.com", "/favicon.ico"), () => NOT_FOUND],
    ["a subrequest of a page that is no site of the install", (i) => ask(labelHost(i.bare), "/favicon.ico", CROSS_SITE_SUBREQUEST), () => ({ ...NOT_FOUND, status: 403, body: "Forbidden\n" })],
  ];

  // Drift: the icon would tell a visitor who may not open a site that it exists: a private, trashed, or expired site would answer unlike no site at all.
  test.each(hidden)("%s answers as it does for any other path, by GET and by HEAD, and reads nothing", async (_why, request, expected) => {
    const before = icons.install.keys.length;
    const got = await whole(await serveSite(request(icons), icons.install.serving));
    const head = await whole(await serveSite(byHead(request(icons)), icons.install.serving));

    expect<unknown>({ got, head, reads: icons.install.keys.length - before }).toEqual({ got: expected(icons), head: { ...(expected(icons) as object), body: "" }, reads: 0 });
  });

  const validators: readonly (readonly [string, (tag: string) => string, number])[] = [
    ["the icon's own tag", (tag) => tag, 304],
    ["its weak form", (tag) => `W/${tag}`, 304],
    ["the wildcard", () => "*", 304],
    ["a list that ends with the icon's tag", (tag) => `"other", ${tag}`, 304],
    ["another tag", () => '"other"', 200],
    ["the tag without its quotes", (tag) => tag.slice(1, -1), 200],
  ];

  // Drift: a browser that holds the icon would be sent it again on every check, or a tag of another file would confirm it.
  test.each(validators)("a request that holds %s is answered as a file's validator is, by GET and by HEAD, at one call to the store", async (_why, sent, status) => {
    const address = labelHost(icons.bare);
    const plain = await costed(icons.bare, ask(address, "/favicon.ico"));
    const { "content-length": _length, ...unchanged } = plain.headers;
    const held = { ...plain, status: 304, body: "", headers: unchanged };
    const headers = { "If-None-Match": sent(plain.headers.etag ?? "") };

    const got = await costed(icons.bare, ask(address, "/favicon.ico", headers));
    const head = await costed(icons.bare, ask(address, "/favicon.ico", headers, "HEAD"));

    expect([got, head]).toEqual(status === 304 ? [held, held] : [plain, { ...plain, body: "" }]);
  });
});

describe("ranges and validators", () => {
  const ranges: readonly (readonly [string, number, string, string | null])[] = [
    ["bytes=0-3", 206, "0123", "bytes 0-3/10"],
    ["bytes=7-", 206, "789", "bytes 7-9/10"],
    ["bytes=-3", 206, "789", "bytes 7-9/10"],
    ["bytes=0-", 206, "0123456789", "bytes 0-9/10"],
    ["bytes=4-99999999999999999999", 206, "456789", "bytes 4-9/10"],
    ["bytes=10-", 416, "Range not satisfiable\n", "bytes */10"],
    ["bytes=-0", 416, "Range not satisfiable\n", "bytes */10"],
    ["bytes=0-1,4-5", 200, "0123456789", null],
    ["bytes=5-2", 200, "0123456789", null],
    ["items=0-3", 200, "0123456789", null],
    ["bytes=", 200, "0123456789", null],
  ];

  // Drift: a resumed download or a media seek would get the wrong bytes, or a list of ranges would get a multipart body nobody wrote.
  test.each(ranges)("Range: %s answers %d", async (range, status, body, contentRange) => {
    const response = await serve(ask(labelHost(world.report), "/digits.txt", { Range: range }));

    expect([response.status, response.headers.get("Content-Range"), response.headers.get("Accept-Ranges"), await response.text()]).toEqual([
      status,
      contentRange,
      status === 416 ? null : "bytes",
      body,
    ]);
  });

  // Drift: a range checked against a validator nobody compared would splice two versions of a file together.
  test("a range sent with If-Range gets the whole file", async () => {
    const response = await serve(ask(labelHost(world.report), "/digits.txt", { Range: "bytes=0-3", "If-Range": '"another"' }));

    expect([response.status, await response.text()]).toEqual([200, "0123456789"]);
  });

  const validators: readonly (readonly [string, (etag: string) => string, number])[] = [
    ["the file's own tag", (etag) => etag, 304],
    ["its weak form", (etag) => `W/${etag}`, 304],
    ["a list holding it", (etag) => `"other", ${etag}`, 304],
    ["the wildcard", () => "*", 304],
    ["another tag", () => '"other"', 200],
    ["the tag without its quotes", (etag) => etag.slice(1, -1), 200],
  ];

  // Drift: a browser's revalidation would download the file again, or a stale copy would be confirmed.
  test.each(validators)("If-None-Match with %s answers as the validator says", async (_why, header, status) => {
    const host = labelHost(world.report);
    const first = await serve(ask(host, "/app.js"));
    const etag = first.headers.get("ETag") ?? "";
    const again = await serve(ask(host, "/app.js", { "If-None-Match": header(etag) }));
    const head = await serve(ask(host, "/app.js", { "If-None-Match": header(etag) }, "HEAD"));

    expect([again.status, head.status, await again.text()]).toEqual([status, status, status === 304 ? "" : "let a = 1;"]);
  });

  // Drift: a 304 would drop the cache rule or the validator, and the browser would keep the stale ones.
  test("a 304 carries the headers of the file and no body", async () => {
    const host = labelHost(world.report);
    const etag = (await serve(ask(host, "/app.js"))).headers.get("ETag") ?? "";

    expect(await whole(await serve(ask(host, "/app.js", { "If-None-Match": etag })))).toEqual({
      status: 304,
      body: "",
      headers: { ...SITE_HEADERS, "cache-control": "public, max-age=86400", "content-type": SCRIPT, etag },
    });
  });
});

describe("a page and the version it was published in", () => {
  /** A request for the report's home page that holds the given tag, as a browser sends one back. */
  const holding = (tag: string, method = "GET"): Request => ask(labelHost(world.report), "/", { "If-None-Match": tag }, method);

  /** The tag of the report's live version, as its home page carries it. */
  const liveTag = async (): Promise<string> => (await serve(ask(labelHost(world.report), "/"))).headers.get("ETag") ?? "";

  // Drift: a page would carry the tag of its file, and an unchanged page would cost a read of the bucket on every revalidation.
  test("every page of a site carries one tag, a file carries its own, and a first visit is told to drop nothing", async () => {
    const answers = await Promise.all(["/", "/about", "/docs/", "/app.js"].map((path) => serve(ask(labelHost(world.report), path))));
    const [home, about, docs, script] = answers.map((answer) => answer.headers.get("ETag"));

    expect<unknown>([home, about === home, docs === home, script === home, answers.map((answer) => answer.headers.get("Clear-Site-Data"))]).toEqual([
      expect.stringMatching(/^"v1-[0-9a-z]+"$/),
      true,
      true,
      false,
      [null, null, null, null],
    ]);
  });

  // Drift: a revalidation would read the bucket, or its 304 would overwrite the kept page's content type, drop its cache rule, or tell the browser to drop its files.
  test.each(["GET", "HEAD"])("a %s that holds the live version's tag gets the 304 with the page's headers, no content type, and no read of the bucket", async (method) => {
    const tag = await liveTag();
    const before = world.install.keys.length;
    const answers = [await serve(holding(tag, method)), await serve(holding(`W/${tag}`, method)), await serve(holding(`"other", ${tag}`, method))];
    const kept = { ...BLOCKING, "referrer-policy": "no-referrer", "strict-transport-security": "max-age=15552000", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" };
    const unchanged = { status: 304, body: "", headers: { ...kept, "cache-control": "public, max-age=300, must-revalidate", etag: tag } };

    expect({ answers: await Promise.all(answers.map(whole)), reads: world.install.keys.length - before }).toEqual({ answers: [unchanged, unchanged, unchanged], reads: 0 });
  });

  const others: readonly (readonly [string, string])[] = [
    ["an older version", '"v0-lx2a"'],
    ["a newer version, as after a rollback", '"v2-zzzzzzzz"'],
    ["the same number published at another moment, as after an import", '"v1-1"'],
    ["another version in its weak form", 'W/"v7-abc"'],
    ["another version beside a tag that is no version", '"memory-1", "v7-abc"'],
  ];

  // Drift: a visitor who holds an older page would keep that version's styles and scripts for a day beside the new page.
  test.each(others)("a request that holds the tag of %s gets the page again and is told to drop its cached files", async (_what, tag) => {
    const response = await serve(holding(tag));

    expect([response.status, response.headers.get("Clear-Site-Data"), response.headers.get("ETag"), await response.text()]).toEqual([200, '"cache"', await liveTag(), "report home"]);
  });

  const quiet: readonly (readonly [string, Ask])[] = [
    ["a tag that is no version", () => holding('"memory-1"')],
    ["a version without its quotes", () => holding("v0-lx2a")],
    ["a HEAD that holds another version", () => holding('"v0-lx2a"', "HEAD")],
    ["a file asked for with another version's tag", (w) => ask(labelHost(w.report), "/app.js", { "If-None-Match": '"v0-lx2a"' })],
    ["a part of a page asked for with another version's tag", (w) => ask(labelHost(w.report), "/", { "If-None-Match": '"v0-lx2a"', Range: "bytes=0-3" })],
    ["a missing file asked for with another version's tag", (w) => ask(labelHost(w.report), "/nothing.txt", { "If-None-Match": '"v0-lx2a"' })],
    ["a private site's address under the open letter", (w) => ask(typedHost(w.secret, "u"), "/", { "If-None-Match": '"v0-lx2a"' })],
  ];

  // Drift: the signal would go out on an answer that brings no page, and a browser would empty its cache on every image, or for a site it may not open.
  test.each(quiet)("%s is told to drop nothing", async (_what, request) => {
    const response = await serve(request(world));
    await response.body?.cancel();

    expect(response.headers.get("Clear-Site-Data")).toBeNull();
  });

  // Drift: a private site would lose the signal or the 304, and its owner would see old styles beside a new page or pay a bucket read on every open.
  test("a private site's page answers the same two ways under p: the 304 for the live tag, and the page with the signal for another", async () => {
    const page = (tag?: string): Request => ask(labelHost(world.secret), "/", withProof(world, tag === undefined ? {} : { "If-None-Match": tag }));
    const tag = (await serve(page())).headers.get("ETag") ?? "";
    const before = world.install.keys.length;
    const same = await serve(page(tag));
    const reads = world.install.keys.length - before;
    const other = await serve(page('"v0-lx2a"'));

    expect([same.status, same.headers.get("Cache-Control"), reads, other.status, other.headers.get("Clear-Site-Data"), other.headers.get("Cache-Control")]).toEqual([304, "private, no-cache", 0, 200, '"cache"', "private, no-cache"]);
  });

  // Drift: a tag made from the version's number alone would call a version gone back to, or a site imported again, unchanged.
  test("the tag changes when another version goes live and when the same number was published at another moment", async () => {
    const [first] = world.report.versions;
    if (first === undefined) throw new Error("the test's site has no version");

    const as = (changes: Partial<Site>): Partial<Serving> => ({ database: { findServed: async () => ({ site: { ...world.report, ...changes } as Site, contents: UNKNOWN_CONTENTS }) } });
    const records = [{}, { live_version: 2, versions: [first, { ...first, number: 2 }] }, { versions: [{ ...first, published_at: first.published_at + 1 }] }];
    const tags = await Promise.all(records.map(async (changes) => (await serve(holding('"none"', "HEAD"), as(changes))).headers.get("ETag")));

    expect(new Set(tags).size).toBe(3);
  });
});

describe("headers", () => {
  const cases: readonly (readonly [string, Ask, Partial<Serving["settings"]>, Record<string, string>])[] = [
    ["an unlisted page", (w) => ask(labelHost(w.report), "/"), {}, { ...SITE_HEADERS, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML }],
    ["an unlisted file", (w) => ask(labelHost(w.report), "/app.js"), {}, { ...SITE_HEADERS, "cache-control": "public, max-age=86400", "content-type": SCRIPT }],
    ["a private page", (w) => ask(labelHost(w.secret), "/", withProof(w)), {}, { ...SITE_HEADERS, "cache-control": "private, no-cache", "content-type": HTML }],
    ["a private file", (w) => ask(labelHost(w.secret), "/app.js", withProof(w)), {}, { ...SITE_HEADERS, "cache-control": "private, max-age=86400", "content-type": SCRIPT }],
    [
      "a public page that search engines may list, on an install that lets them in",
      () => ask("shop-page.example.com", "/"),
      { search_engines_allowed: true },
      { ...HARDENING, ...BLOCKING, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML },
    ],
    [
      "a public page that asks for search engines, on an install that keeps them out",
      () => ask("shop-page.example.com", "/"),
      {},
      { ...SITE_HEADERS, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML },
    ],
    [
      "an unlisted page, on an install that lets search engines in",
      (w) => ask(labelHost(w.report), "/"),
      { search_engines_allowed: true },
      { ...SITE_HEADERS, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML },
    ],
    [
      "a page of a site that may not be embedded",
      (w) => ask(labelHost(w.sealed), "/"),
      {},
      { ...SITE_HEADERS, ...SEALING, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML },
    ],
    [
      "a page while outside pages are allowed",
      (w) => ask(labelHost(w.report), "/"),
      { outside_pages: "allowed" },
      { ...HARDENING, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML, "x-robots-tag": "noindex" },
    ],
    [
      "a page that may not be embedded while outside pages are allowed",
      (w) => ask(labelHost(w.sealed), "/"),
      { outside_pages: "allowed" },
      { ...HARDENING, ...SEALING, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML, "x-robots-tag": "noindex" },
    ],
    ["a page without an extension in its address", (w) => ask(labelHost(w.report), "/about"), {}, { ...SITE_HEADERS, "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML }],
    ["a page whose stored type has spaces around it", (w) => ask(labelHost(w.report), "/padded.html"), {}, { ...SITE_HEADERS, "cache-control": "public, max-age=300, must-revalidate", "content-type": "text/html" }],
    ["a file whose stored type no header can carry", (w) => ask(labelHost(w.report), "/split.txt"), {}, { ...SITE_HEADERS, "cache-control": "public, max-age=86400", "content-type": "application/octet-stream" }],
    ["a file without an extension, under its stored type", (w) => ask(labelHost(w.report), "/LICENSE"), {}, { ...SITE_HEADERS, "cache-control": "public, max-age=86400", "content-type": "text/plain" }],
  ];

  // Drift: a header would go missing or a new one appear: a page framed from outside, a private file kept by a shared cache, an unlisted site indexed, a script of another origin let in, or a first visit told to drop its cache.
  test.each(cases)("%s goes out with exactly its headers", async (_why, request, settings, headers) => {
    const response = await serve(request(world), settingsWith(settings));

    expect([response.status, fixedHeaders(response)]).toEqual([200, headers]);
  });
});

describe("the embedding switch", () => {
  const ACCESSES = ["private", "unlisted", "public"] as const;
  const SWITCH = [true, false] as const;
  const OLDER_TAG = '"v0-lx2a"';
  const FRAMES = { on: "frame-ancestors https://*.example.com", off: "frame-ancestors 'none'" };

  /** One site of each access under each position of the switch, named by both. */
  type Sites = Readonly<Record<string, Site>>;

  /** The tags a request needs to hold a file of a site: the page's, the script's, and the default icon's. */
  interface Held {
    readonly page: string;
    readonly script: string;
    readonly icon: string;
  }

  /** An answer path of a served site: what is asked of it, beside the address and the login, and the status that proves the path was taken. */
  type Path = readonly [what: string, path: string, headers: (held: Held) => Record<string, string>, method: "GET" | "HEAD", status: number];

  let install: Install;
  let sites: Sites;

  const nameOf = (access: string, embeddable: boolean): string => `${access}-${embeddable ? "on" : "off"}`;
  const none = (): Record<string, string> => ({});

  const paths: readonly Path[] = [
    ["a page", "/", none, "GET", 200],
    ["a page, by HEAD", "/", none, "HEAD", 200],
    ["a script", "/app.js", none, "GET", 200],
    ["a part of a script", "/app.js", () => ({ Range: "bytes=0-3" }), "GET", 206],
    ["a script the request holds", "/app.js", (held) => ({ "If-None-Match": held.script }), "GET", 304],
    ["a script the request holds, by HEAD", "/app.js", (held) => ({ "If-None-Match": held.script }), "HEAD", 304],
    ["a page of the live version the request holds", "/", (held) => ({ "If-None-Match": held.page }), "GET", 304],
    ["a page for a request that holds another version, told to drop its files", "/", () => ({ "If-None-Match": OLDER_TAG }), "GET", 200],
    ["the site's own 404 page", "/nothing.txt", none, "GET", 404],
    ["the site's own 404 page, by HEAD", "/nothing.txt", none, "HEAD", 404],
    ["poplin's icon", "/favicon.ico", none, "GET", 200],
    ["poplin's icon the request holds", "/favicon.ico", (held) => ({ "If-None-Match": held.icon }), "GET", 304],
  ];

  const hosts = (site: Site): readonly string[] => (site.access === "public" ? [labelHost(site), `${site.name}-page.example.com`] : [labelHost(site)]);
  const proof = (site: Site): Record<string, string> => (site.access === "private" ? install.ownerProof : {});
  const get = (host: string, path: string, headers: Record<string, string>, method = "GET"): Promise<Response> => serveSite(ask(host, path, headers, method), install.serving);

  async function heldOf(host: string, site: Site): Promise<Held> {
    const [page = "", script = "", icon = ""] = await Promise.all(["/", "/app.js", "/favicon.ico"].map(async (path) => (await get(host, path, proof(site))).headers.get("ETag") ?? ""));

    return { page, script, icon };
  }

  beforeAll(async () => {
    install = await openInstall();
    const files = { "index.html": ["home", HTML], "app.js": ["window.secret = 1;", SCRIPT], "404.html": ["<h1>lost</h1>", HTML] } as const;
    const made: Record<string, Site> = {};
    for (const access of ACCESSES) {
      for (const embeddable of SWITCH) made[nameOf(access, embeddable)] = await install.publish({ name: nameOf(access, embeddable), access, embeddable, files });
    }

    sites = made;
  });

  const table = ACCESSES.flatMap((access) => SWITCH.map((embeddable) => [access, embeddable] as const));

  // Drift: a file of a site whose switch is off would go out on one answer path without the header, and a page of another site of the install would load it for a viewer who is logged in; or the kind of site would start to decide.
  test.each(table)("a %s site with the switch at %p answers every file, at each of its addresses, with the frame rule and the load rule of the switch alone", async (access, embeddable) => {
    const site = sites[nameOf(access, embeddable)] as Site;
    const rules = embeddable ? [FRAMES.on, null] : [FRAMES.off, "same-origin"];
    const got: unknown[] = [];
    const expected: unknown[] = [];

    for (const host of hosts(site)) {
      const held = await heldOf(host, site);
      for (const [what, path, headers, method, status] of paths) {
        const response = await get(host, path, { ...proof(site), ...headers(held) }, method);
        got.push([host, what, response.status, response.headers.get("Content-Security-Policy"), response.headers.get("Cross-Origin-Resource-Policy")]);
        expected.push([host, what, status, ...rules]);
      }
    }

    expect(got).toEqual(expected);
  });

  // Drift: the page told to drop its files would be built apart from the other answers and lose the rule.
  test("the page for a request that holds another version carries the signal beside the rule", async () => {
    const site = sites["private-off"] as Site;
    const response = await get(labelHost(site), "/", { ...install.ownerProof, "If-None-Match": OLDER_TAG });

    expect([response.headers.get("Clear-Site-Data"), response.headers.get("Cross-Origin-Resource-Policy")]).toEqual(['"cache"', "same-origin"]);
  });

  // Drift: a browser checks the load rule on a redirect too, so one on the move to the other letter would break an image another site names by a site's old address.
  test("an answer that is no file of the site carries no load rule: the move to the other letter, a refused method, and the 404 of a site with no 404 page", async () => {
    const site = sites["unlisted-off"] as Site;
    const bare = await install.publish({ name: "bare-off", access: "unlisted", embeddable: false, files: { "index.html": ["home", HTML] } });
    const answers = [await get(typedHost(site, "p"), "/app.js", install.ownerProof), await get(labelHost(site), "/app.js", {}, "POST"), await get(labelHost(bare), "/nothing.txt", {})];

    expect(answers.map((answer) => [answer.status, answer.headers.get("Cross-Origin-Resource-Policy")])).toEqual([
      [302, null],
      [405, null],
      [404, null],
    ]);
  });

  // Drift: the switch would start to answer for the install's setting: a site left embeddable would keep a frame rule that shuts outside pages out, or a sealed one would lose its own.
  test.each(SWITCH)("with outside pages allowed, a site with the switch at %p keeps the rules of the switch, and an embeddable one carries no frame rule", async (embeddable) => {
    const site = sites[nameOf("unlisted", embeddable)] as Site;
    const response = await serveSite(ask(labelHost(site), "/app.js"), { ...install.serving, settings: { ...install.serving.settings, outside_pages: "allowed" } });
    const rules = [response.headers.get("Content-Security-Policy"), response.headers.get("Cross-Origin-Resource-Policy"), response.headers.get("Vary")];

    expect(rules).toEqual(embeddable ? [null, null, null] : [FRAMES.off, "same-origin", null]);
  });
});

describe("other pages", () => {
  const requests: readonly (readonly [string, Record<string, string>, number, number])[] = [
    ["another site's image", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" }, 403, 200],
    ["another site's script", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "script" }, 403, 200],
    ["another site's fetch", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty" }, 403, 200],
    ["another site's frame", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe" }, 403, 200],
    ["a cross-site request that names no mode", { "Sec-Fetch-Site": "cross-site" }, 403, 200],
    ["a link followed from another site", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" }, 200, 200],
    ["a file of the same site", { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" }, 200, 200],
    ["another site of the install, which sends no referrer", SAME_SITE_IMAGE, 200, 200],
    ["another site of the install that names itself", { ...SAME_SITE_IMAGE, Origin: "https://shop-page.example.com" }, 200, 200],
    ["another site of the install, by its referrer", { ...SAME_SITE_IMAGE, Referer: "https://shop-page.example.com/" }, 200, 200],
    ["a page of the domain that is no site, by its referrer", { ...SAME_SITE_IMAGE, Referer: "https://www.example.com/page" }, 403, 200],
    ["a page of the domain that is no site, by its origin", { ...SAME_SITE_IMAGE, Origin: "https://www.example.com" }, 403, 200],
    ["the dashboard's hostname", { ...SAME_SITE_IMAGE, Origin: "https://poplin.example.com" }, 403, 200],
    ["a hostname that only ends like a site", { ...SAME_SITE_IMAGE, Origin: "https://homepage.example.com" }, 403, 200],
    ["a frame in a page of the domain that is no site", { "Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe", Referer: "https://www.example.com/" }, 403, 200],
    ["an origin that names a site beside a referrer that does not", { ...SAME_SITE_IMAGE, Origin: "https://shop-page.example.com", Referer: "https://www.example.com/" }, 200, 200],
    ["an opaque origin with no referrer", { ...SAME_SITE_IMAGE, Origin: "null" }, 200, 200],
    ["an opaque origin beside a referrer that is no site", { ...SAME_SITE_IMAGE, Origin: "null", Referer: "https://www.example.com/" }, 403, 200],
    ["a link followed from a page of the domain that is no site", { "Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", Referer: "https://www.example.com/" }, 200, 200],
    ["a file of the same site with a referrer from elsewhere", { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image", Referer: "https://www.example.com/" }, 200, 200],
    ["an address typed by hand", { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" }, 200, 200],
    ["a client that sends no such header", {}, 200, 200],
  ];

  // Drift: a page outside the install would load a site's files while the owner has them blocked, or the owner's own visit would be refused.
  test.each(requests)("%s answers by the outside_pages setting", async (_why, headers, blocked, allowed) => {
    const request = (): Request => ask(labelHost(world.report), "/app.js", headers);

    expect([(await serve(request())).status, (await serve(request(), settingsWith({ outside_pages: "allowed" }))).status]).toEqual([blocked, allowed]);
  });

  // Drift: the refusal would tell a private or missing site from an open one, or cost a query.
  test("the refusal is the same for every site address, and reads nothing", async () => {
    const before = world.install.keys.length;
    const refusal = { status: 403, body: "Forbidden\n", headers: { ...PLAIN_HEADERS, "content-type": "text/plain; charset=utf-8" } };
    const hosts = [labelHost(world.report), typedHost(world.secret, "u"), typedHost({ id: MISSING_ID, name: "secret" }, "u"), "shop-page.example.com"];
    const answers = await Promise.all(hosts.map(async (host) => whole(await serve(ask(host, "/", CROSS_SITE_SUBREQUEST)))));

    expect({ answers, reads: world.install.keys.length - before }).toEqual({ answers: hosts.map(() => refusal), reads: 0 });
  });
});

describe("the body", () => {
  // Drift: the handler would start buffering, decoding, or rewriting a site's files instead of handing the store's bytes on.
  test("a large binary file goes out as the very stream the store gave", async () => {
    const before = world.install.bodies.length;
    const response = await serve(ask(labelHost(world.report), "/data.bin"));
    const handedOut = world.install.bodies.slice(before);
    const same = response.body === handedOut[0];
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect({ streams: handedOut.length, same, length: response.headers.get("Content-Length"), equal: Buffer.compare(bytes, BINARY) === 0 }).toEqual({
      streams: 1,
      same: true,
      length: String(BINARY_SIZE),
      equal: true,
    });
  });
});

// A request that holds a file is told so without the store opening the file's body. Every other `If-None-Match` is answered as if the request sent none.
describe("If-None-Match on a file", () => {
  const OTHER = '"other"';
  const OLDER_VERSION = '"v0-lx2a"';
  const PART = "bytes=0-3";
  const PAST_THE_END = "bytes=99-";

  /** `held` is the 304 with the file's headers; `as none sent` is the answer to the same request without its `If-None-Match`. */
  type Outcome = "held" | "as none sent";

  /** One request: the site and path asked for, the header made from the store's tag of the file `tagOf`, and the part asked for. */
  interface Asked {
    readonly site: "guide" | "bare";
    readonly path: string;
    readonly tagOf: string;
    readonly sent: (own: string) => string;
    readonly range: string | undefined;
  }

  /** A request, its outcome, and what a GET costs: the keys the store is asked for, in order, and the bodies it opens. */
  type Row = readonly [why: string, asked: Asked, outcome: Outcome, calls: readonly string[], opened: number];

  /** An answer with what it cost the store: the keys it was asked for, without the site's folder, and the bodies it opened. */
  interface Answer {
    readonly status: number;
    readonly body: string;
    readonly headers: Record<string, string>;
    readonly calls: readonly string[];
    readonly opened: number;
  }

  type Sent = Asked["sent"];

  const own: Sent = (tag) => tag;
  const any: Sent = () => "*";
  const other: Sent = () => OTHER;
  const others: Sent = () => `${OTHER}, "more"`;

  const script = (sent: Sent, range?: string): Asked => ({ site: "guide", path: "/app.js", tagOf: "app.js", sent, range });
  const page = (sent: Sent): Asked => ({ site: "guide", path: "/about.html", tagOf: "about.html", sent, range: undefined });
  const missing = (site: Asked["site"], tagOf: string, sent: Sent): Asked => ({ site, path: "/nothing.txt", tagOf, sent, range: undefined });

  const ROWS: readonly Row[] = [
    ["a file's own tag", script(own), "held", ["app.js"], 0],
    ["its weak form", script((tag) => `W/${tag}`), "held", ["app.js"], 0],
    ["the wildcard", script(any), "held", ["app.js"], 0],
    ["a list that ends with the file's tag", script((tag) => `${OTHER}, W/${tag}`), "held", ["app.js"], 0],
    ["a list that holds the wildcard", script(() => `${OTHER} , *`), "held", ["app.js"], 0],
    ["another tag", script(other), "as none sent", ["app.js"], 1],
    ["the tag without its quotes", script((tag) => tag.slice(1, -1)), "as none sent", ["app.js"], 1],
    ["a list of other tags", script(others), "as none sent", ["app.js", "app.js"], 1],
    ["a version's tag, on a file that is no page", script(() => OLDER_VERSION), "as none sent", ["app.js"], 1],
    ["nothing but commas", script(() => ",,,"), "as none sent", ["app.js"], 1],
    ["a file's own tag and a part of it", script(own, PART), "held", ["app.js"], 0],
    ["a file's own tag and a part past its end, which the store may look up the size for", script(own, PAST_THE_END), "held", ["app.js", "app.js"], 0],
    ["the wildcard and a part past its end", script(any, PAST_THE_END), "held", ["app.js"], 0],
    ["another tag and a part of it", script(other, PART), "as none sent", ["app.js"], 1],
    ["another tag and a part past its end", script(other, PAST_THE_END), "as none sent", ["app.js", "app.js"], 0],
    ["a list of other tags and a part past its end, which the look at the file already answers", script(others, PAST_THE_END), "as none sent", ["app.js"], 0],
    ["a page, with the store's tag of it and a part past its end", { ...page(own), range: PAST_THE_END }, "as none sent", ["about.html", "about.html"], 0],
    ["a list of other tags and a part of it", script(others, PART), "as none sent", ["app.js", "app.js"], 1],
    ["a page, with the store's tag of it, which no page goes out with", page(own), "as none sent", ["about.html", "about.html"], 1],
    ["a page, with the wildcard", page(any), "held", ["about.html"], 0],
    ["a page, with the wildcard beside another version's tag", page(() => `${OLDER_VERSION}, *`), "held", ["about.html"], 0],
    ["a missing file, with the tag of the site's 404 page", missing("guide", "404.html", own), "as none sent", ["nothing.txt", "404.html"], 1],
    ["a missing file, with the wildcard", missing("guide", "404.html", any), "as none sent", ["nothing.txt", "404.html"], 1],
    ["a missing file, with a list that holds the tag of the site's 404 page", missing("guide", "404.html", (tag) => `${OTHER}, ${tag}`), "as none sent", ["nothing.txt", "404.html"], 1],
    ["a missing file of a site without a 404 page, with the wildcard", missing("bare", "index.html", any), "as none sent", ["nothing.txt"], 0],
    ["a missing file of a site without a 404 page, with another tag", missing("bare", "index.html", other), "as none sent", ["nothing.txt"], 0],
  ];

  let install: Install;
  let sites: Readonly<Record<Asked["site"], Site>>;

  /** The store's tag of a site's file, in quotes, as a file that is no page goes out with it. */
  async function storeTag(site: Site, file: string): Promise<string> {
    const key = parseObjectKey(`${prefixOf(site)}${file}`);
    const looked = key.ok ? await install.serving.store.head(key.key) : undefined;
    if (looked?.kind !== "found") throw new Error(`the test's site holds no ${file}`);

    return `"${looked.info.etag}"`;
  }

  async function answer(site: Site, path: string, method: string, headers: Record<string, string>): Promise<Answer> {
    const [calls, opened] = [install.keys.length, install.bodies.length];
    const response = await serveSite(new Request(`https://${labelHost(site)}${path}`, { method, headers }), install.serving);
    const prefix = prefixOf(site);

    return {
      status: response.status,
      body: await response.text(),
      headers: Object.fromEntries([...response.headers].sort()),
      calls: install.keys.slice(calls).map((key) => key.replace(prefix, "")),
      opened: install.bodies.length - opened,
    };
  }

  /** A row's request by a method, and the same request without its `If-None-Match`. */
  async function asking(asked: Asked, method: string): Promise<{ readonly got: Answer; readonly plain: Answer }> {
    const site = sites[asked.site];
    const part: Record<string, string> = asked.range === undefined ? {} : { Range: asked.range };
    const got = await answer(site, asked.path, method, { ...part, "If-None-Match": asked.sent(await storeTag(site, asked.tagOf)) });

    return { got, plain: await answer(site, asked.path, method, part) };
  }

  beforeAll(async () => {
    install = await openInstall();
    const files = { "index.html": ["home", HTML], "about.html": ["about page", HTML], "app.js": ["let a = 1;", "text/javascript"] } as const;

    sites = {
      guide: await install.publish({ name: "guide", access: "unlisted", files: { ...files, "404.html": ["<h1>lost</h1>", HTML] } }),
      bare: await install.publish({ name: "bare", access: "unlisted", files }),
    };
  });

  // Drift: a browser's check of a file it holds would open the file in the bucket again, or a tag that names another file would confirm a stale copy.
  test.each(ROWS)("%s: a GET", async (_why, asked, outcome, calls, opened) => {
    const { got, plain } = await asking(asked, "GET");
    const { "content-length": _length, ...kept } = (await answer(sites[asked.site], asked.path, "GET", {})).headers;

    expect(got).toEqual({ ...(outcome === "held" ? { status: 304, body: "", headers: kept } : plain), calls: [...calls], opened });
  });

  // Drift: a HEAD would answer a validator another way than the GET it stands for, or start opening files.
  test.each(ROWS)("%s: a HEAD, which opens no body", async (_why, asked, outcome) => {
    const { got, plain } = await asking(asked, "HEAD");
    const { "content-length": _length, ...kept } = plain.headers;

    expect(got).toEqual({ ...(outcome === "held" ? { ...plain, status: 304, headers: kept } : plain), opened: 0 });
  });
});

// What a day of requests can cost the store is counted from this bound, so it holds for every request, and no file is harder to reach for it.
describe("three calls to the store at most", () => {
  const LOST = "<h1>lost</h1>";
  const PAST_THE_END = "bytes=99-";
  const PART = "bytes=0-1";
  const FILES = {
    "index.html": ["home", HTML],
    "about.html": ["about page", HTML],
    "notes/index.html": ["notes folder", HTML],
    "app.js": ["let a = 1;", SCRIPT],
    "404.html": [LOST, HTML],
    LICENSE: ["license terms", "text/plain"],
    "raw/index.html": ["raw text", "text/plain"],
  } as const;

  /** The same files three times: on a site whose version says what it holds, on one made from no list of files, and on one with more files without an extension than a version keeps. */
  interface Bound {
    readonly install: Install;
    readonly known: Site;
    readonly unlisted: Site;
    readonly crowded: Site;
  }

  /** One request, and what it costs: the status, the body, and the keys the store was asked for, in order. */
  type Row = readonly [why: string, asked: readonly [site: keyof Omit<Bound, "install">, method: string, path: string, headers: Record<string, string>], status: number, body: string, keys: readonly string[]];

  let bound: Bound;

  beforeAll(async () => {
    const install = await openInstall();
    const many = Object.fromEntries(Array.from({ length: 700 }, (_file, at) => [`objects/${String(at).padStart(4, "0")}-without-an-extension`, ["x", "text/plain"]] as const));

    bound = {
      install,
      known: await install.publish({ name: "known", access: "unlisted", files: FILES }),
      unlisted: await install.publish({ name: "unlisted", access: "unlisted", files: FILES, unlisted_files: true }),
      crowded: await install.publish({ name: "crowded", access: "unlisted", files: { ...FILES, ...many } }),
    };
  });

  const rows: readonly Row[] = [
    ["a miss, then the site's own 404 page", ["known", "GET", "/nothing", {}], 404, LOST, ["nothing.html", "nothing/index.html", "404.html"]],
    ["the same miss by HEAD", ["known", "HEAD", "/nothing", {}], 404, "", ["nothing.html", "nothing/index.html", "404.html"]],
    ["a file without an extension, which its version names", ["known", "GET", "/LICENSE", {}], 200, "license terms", ["LICENSE"]],
    ["a folder's page, a part past its end", ["known", "GET", "/notes", { Range: PAST_THE_END }], 416, "Range not satisfiable\n", ["notes.html", "notes/index.html", "notes/index.html"]],
    ["a folder's page, a part of it, and two tags that are not its own", ["known", "GET", "/notes", { Range: PART, "If-None-Match": '"one", "two"' }], 206, "no", ["notes.html", "notes/index.html", "notes/index.html"]],
    ["a folder's page, a part past its end, and two tags that are not its own", ["known", "GET", "/notes", { Range: PAST_THE_END, "If-None-Match": '"one", "two"' }], 416, "Range not satisfiable\n", ["notes.html", "notes/index.html"]],
    ["a page of a site made from no list of files, read whole at its second key", ["unlisted", "GET", "/about", {}], 200, "about page", ["about", "about.html"]],
    ["a part of that page", ["unlisted", "GET", "/about", { Range: PART }], 206, "ab", ["about", "about.html"]],
    ["a folder's page there, at the third key, where a part is not followed", ["unlisted", "GET", "/notes", { Range: PAST_THE_END, "If-None-Match": '"one", "two"' }], 200, "notes folder", ["notes", "notes.html", "notes/index.html"]],
    ["a miss there, which has no call left for a 404 page", ["unlisted", "GET", "/nothing", {}], 404, "Not found\n", ["nothing", "nothing.html", "nothing/index.html"]],
    ["the same miss there by HEAD", ["unlisted", "HEAD", "/nothing", {}], 404, "", ["nothing", "nothing.html", "nothing/index.html"]],
    ["a path with an extension there, a part of it", ["unlisted", "GET", "/app.js", { Range: PART }], 206, "le", ["app.js"]],
    ["a miss on a site with too many files without an extension to keep", ["crowded", "GET", "/nothing", {}], 404, "Not found\n", ["nothing", "nothing.html", "nothing/index.html"]],
    ["a miss there at a path with an extension, which its 404 page answers", ["crowded", "GET", "/nothing.txt", {}], 404, LOST, ["nothing.txt", "404.html"]],
    ["a file without an extension there, a part of it", ["crowded", "GET", "/LICENSE", { Range: PART }], 206, "li", ["LICENSE"]],
  ];

  // Drift: a request that asked the store a fourth time would put a month of full days over what a host reads for free, and a site would pay for it by a file no address reaches.
  test.each(rows)("%s", async (_why, [site, method, path, headers], status, body, keys) => {
    const before = bound.install.keys.length;
    const response = await serveSite(ask(labelHost(bound[site]), path, headers, method), bound.install.serving);
    const asked = bound.install.keys.slice(before).map((key) => key.replace(prefixOf(bound[site]), ""));

    expect({ status: response.status, body: await response.text(), asked, within: asked.length <= MOST_STORE_CALLS }).toEqual({ status, body, asked: [...keys], within: true });
  });

  // Drift: a publish that stops keeping a version removes its files while requests for it are under way. A file that went between the look at it and its read took two calls, and the site's 404 page after it would be a fourth.
  test("a file that goes between the look at it and its read is the plain 404, and nothing more is asked of the store", async () => {
    const { store } = bound.install.serving;
    const gone: typeof store = { keyBytes: store.keyBytes, head: (key) => store.head(key), read: async (key) => ((await store.read(key, {})).kind === "found" ? { kind: "missing" } : { kind: "missing" }) };
    const before = bound.install.keys.length;
    const response = await serveSite(ask(labelHost(bound.known), "/notes", { "If-None-Match": '"one", "two"' }), { ...bound.install.serving, store: gone });
    const asked = bound.install.keys.slice(before).map((key) => key.replace(prefixOf(bound.known), ""));

    expect({ ...(await whole(response)), asked }).toEqual({ ...NO_FILE, asked: ["notes.html", "notes/index.html", "notes/index.html"] });
  });

  // Drift: a file read whole says it takes no ranges, or a client would ask for parts and get the whole file each time; and a request that holds the file is still told so.
  test("a file read whole at a third key says it takes no ranges, and one the request holds is answered 304 once it is read", async () => {
    const whole = await serveSite(ask(labelHost(bound.unlisted), "/raw"), bound.install.serving);
    const tag = whole.headers.get("ETag") ?? "";
    await whole.body?.cancel();
    const [calls, opened] = [bound.install.keys.length, bound.install.bodies.length];
    const held = await serveSite(ask(labelHost(bound.unlisted), "/raw", { "If-None-Match": tag }), bound.install.serving);

    expect([whole.status, whole.headers.get("Accept-Ranges"), held.status, held.headers.get("ETag"), await held.text(), bound.install.keys.length - calls, bound.install.bodies.length - opened]).toEqual([200, "none", 304, tag, "", 3, 1]);
  });
});

describe.each(LAYOUTS)("the same answers under %s", (_layout, addresses) => {
  let here: World;

  const at = (typed: { readonly id: string; readonly name?: string }, letter: "p" | "u"): string => typedAt(addresses, typed, letter);
  const answer = (request: Request, changes: Partial<Serving> = {}): Promise<Response> => serveSite(request, { ...here.install.serving, ...changes });

  beforeAll(async () => {
    here = await buildWorld(addresses);
  });

  // The six outcomes of a row stand for the record states: private, unlisted, public, missing, trashed, expired.
  const table: readonly (readonly ["p" | "u", boolean, readonly Outcome[]])[] = [
    ["u", false, ["to p", "file", "file", "to p", "to p", "to p"]],
    ["u", true, ["to p", "file", "file", "to p", "to p", "to p"]],
    ["p", false, ["404", "404", "404", "404", "404", "404"]],
    ["p", true, ["file", "to u", "to u", "404", "404", "404"]],
  ];

  // Drift: a layout would get an access rule of its own: a private site shown where no login stands, a move that tells a real private id from a made-up one or lands on another file, or a name before the id that starts to matter.
  test.each(table)("under %s, with the owner's proof %p, the six record states answer %j, whatever name is typed", async (letter, proven, outcomes) => {
    const sites = [here.secret, here.report, here.shop, { id: MISSING_ID, name: "nobody" }, here.trashed, here.expired];
    const names = (site: (typeof sites)[number]): (string | undefined)[] => [site.name, "other", undefined];
    const asked = sites.flatMap((site, index) => names(site).map((name) => ({ typed: { id: site.id, ...(name === undefined ? {} : { name }) }, outcome: outcomes[index] ?? "404", home: HOMES[index] ?? "" })));
    const before = here.install.keys.length;

    for (const { typed, outcome, home } of asked) {
      const response = await answer(ask(at(typed, letter), "/index.html?x=1", proven ? here.install.ownerProof : {}));
      const moved = (to: "p" | "u"): unknown => ({ status: 302, body: "", headers: { ...PLAIN_HEADERS, location: `https://${at(typed, to)}/index.html?x=1` } });
      const answers = { file: { status: 200, body: home }, "to p": moved("p"), "to u": moved("u"), "404": NOT_FOUND };
      const answered = await whole(response);

      expect<unknown>([typed, outcome === "file" ? { status: answered.status, body: answered.body } : answered]).toEqual([typed, answers[outcome]]);
    }

    expect(here.install.keys.length - before).toBe(asked.filter(({ outcome }) => outcome === "file").length);
  });

  // Drift: a request that came around the login would cost a database query under one layout, and a flood of them would be paid for by the install.
  test("under p, a request without the proof is refused before anything is looked up", async () => {
    const asked: unknown[] = [];
    const database = { findServed: async (address: unknown) => void asked.push(address) };

    expect([(await answer(ask(at(here.secret, "p"), "/"), { database: database as never })).status, asked]).toEqual([404, []]);
  });

  // Drift: a move would drop the page or the query a link named, carry what names the site twice, or carry a second slash into another host.
  test.each([
    ["/docs/page.html?x=1&y=%2F", "/docs/page.html?x=1&y=%2F"],
    ["//evil.example/", "//evil.example/"],
    ["/a\\b?q=a\\b", "/a/b?q=a\\b"],
    ["/", "/"],
  ])("a move to the other letter keeps the path and the query: %s", async (path, kept) => {
    const response = await answer(ask(at(here.secret, "u"), path));

    expect([response.status, response.headers.get("Location")]).toEqual([302, `https://${at(here.secret, "p")}${kept}`]);
  });

  // Drift: an address with nothing after what names the site would serve the home page where its relative links leave the site, lose its query on the way, or take more than one move to get there.
  test("an address with nothing after what names the site reaches the home page: at once where the site has a hostname of its own, else by one move to the same address and a slash", async () => {
    const typed = `https://${at(here.report, "u")}?x=1`;
    const expected = new URL(typed).pathname === "/" ? null : `https://${at(here.report, "u")}/?x=1`;
    const first = await answer(new Request(typed));
    const location = first.headers.get("Location");
    const landed = location === null ? first : await answer(new Request(new URL(location, typed)));

    expect([location === null ? null : new URL(location, typed).href, landed.status, await landed.text()]).toEqual([expected, 200, "report home"]);
  });

  const open: readonly (readonly [string, (w: World) => string, number, string])[] = [
    ["an unlisted site at its label", (w) => at(w.report, "u"), 200, "report home"],
    ["a public site at its label", (w) => at(w.shop, "u"), 200, "shop home"],
    ["a public site at its public name", () => publicAt(addresses, "shop"), 200, "shop home"],
    ["the public name of a site that is not public", () => publicAt(addresses, "report"), 404, "Not found\n"],
    ["a public name no site holds", () => publicAt(addresses, "nobody"), 404, "Not found\n"],
  ];

  // Drift: a shared link would start asking for a login, a public site would lose one of its two addresses, or a name would open a site that is not public.
  test.each(open)("%s answers without a session", async (_why, address, status, body) => {
    const response = await answer(ask(address(here), "/"));

    expect([response.status, await response.text()]).toEqual([status, body]);
  });

  const paths: readonly (readonly [string, number, readonly string[], string])[] = [
    ["/", 200, ["index.html"], "report home"],
    ["/docs/", 200, ["docs/index.html"], "docs folder"],
    ["/about", 200, ["about.html"], "about page"],
    ["/notes", 200, ["notes.html", "notes/index.html"], "notes folder"],
    ["/LICENSE", 200, ["LICENSE"], "license terms"],
    ["/app.js?v=2", 200, ["app.js"], "let a = 1;"],
    ["/docs/%2e%2e/app.js", 200, ["app.js"], "let a = 1;"],
    ["/nothing.txt", 404, ["nothing.txt"], "Not found\n"],
    ["/nothing", 404, ["nothing.html", "nothing/index.html"], "Not found\n"],
    ["/docs%2findex.html", 404, [], "Not found\n"],
  ];

  // Drift: what names the site would stay in the path a file is looked for under, so a layout would read keys no site holds, or read outside the site's own live version.
  test.each(paths)("%s answers %d from the keys %j of the site's own live version", async (path, status, keys, body) => {
    const before = here.install.keys.length;
    const response = await answer(ask(at(here.report, "u"), path));

    expect({ status: response.status, body: await response.text(), keys: here.install.keys.slice(before) }).toEqual({ status, body, keys: keys.map((key) => `${prefixOf(here.report)}${key}`) });
  });

  // Drift: a page would go out with a frame rule that names no host of its layout, so a site of the install could not frame another while outside pages are blocked, or a page outside could.
  test("a page goes out with exactly its headers, and the frame rule is the layout's own", async () => {
    const response = await answer(ask(at(here.report, "u"), "/"));

    expect([response.status, fixedHeaders(response)]).toEqual([
      200,
      { ...HARDENING, "content-security-policy": `frame-ancestors ${addresses.frameAncestors}`, vary: BLOCKING.vary, "x-robots-tag": "noindex", "cache-control": "public, max-age=300, must-revalidate", "content-type": HTML },
    ]);
  });

  const requesters: readonly (readonly [string, () => Record<string, string>, number])[] = [
    ["another site of the install that names itself", () => ({ ...SAME_SITE_IMAGE, Origin: new URL(`https://${publicAt(addresses, "shop")}`).origin }), 200],
    ["another site of the install, by its referrer", () => ({ ...SAME_SITE_IMAGE, Referer: `https://${publicAt(addresses, "shop")}/` }), 200],
    ["a hostname that is no site of either layout, by its origin", () => ({ ...SAME_SITE_IMAGE, Origin: "https://www.example.com" }), 403],
    ["a dashboard's hostname, by its referrer", () => ({ ...SAME_SITE_IMAGE, Referer: "https://poplin.example.net/sites" }), 403],
    ["a page of another site altogether", () => CROSS_SITE_SUBREQUEST, 403],
    ["a link followed from a page that is no site", () => ({ "Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", Referer: "https://www.example.com/" }), 200],
  ];

  // Drift: a layout would not know its own sites by their hostnames: a site's page could no longer load a file of another site of the install, or a page that is no site could.
  test.each(requesters)("a file asked for by %s answers %3$d while outside pages are blocked, and 200 once they are allowed", async (_why, headers, blocked) => {
    const request = (): Request => ask(at(here.report, "u"), "/app.js", headers());
    const allowed = { settings: { ...here.install.serving.settings, outside_pages: "allowed" as const } };

    expect([(await answer(request())).status, (await answer(request(), allowed)).status]).toEqual([blocked, 200]);
  });
});

describe("an address of the path layout with no slash after what names the site", () => {
  let paths: World;

  const answer = (request: Request, changes: Partial<Serving> = {}): Promise<Response> => serveSite(request, { ...paths.install.serving, ...changes });
  const moved = (location: string): unknown => ({ status: 302, body: "", headers: { ...PLAIN_HEADERS, location } });
  const SITES_HOST = "https://poplin-sites.example.net";
  const PRIVATE_HOST = "https://poplin-private.example.net";

  beforeAll(async () => {
    paths = await buildWorld(PATH_ADDRESSES);
  });

  const cases: readonly (readonly [string, (w: World) => Request, (w: World) => unknown])[] = [
    ["an unlisted site", (w) => ask(typedAt(PATH_ADDRESSES, w.report, "u"), ""), (w) => moved(`${SITES_HOST}/report--${w.report.id}/`)],
    ["an unlisted site, with a query", (w) => ask(typedAt(PATH_ADDRESSES, w.report, "u"), "?x=1&y=%2F"), (w) => moved(`${SITES_HOST}/report--${w.report.id}/?x=1&y=%2F`)],
    ["an unlisted site, by HEAD", (w) => ask(typedAt(PATH_ADDRESSES, w.report, "u"), "", {}, "HEAD"), (w) => moved(`${SITES_HOST}/report--${w.report.id}/`)],
    ["a site named by its id alone", (w) => ask(typedAt(PATH_ADDRESSES, { id: w.report.id }, "u"), ""), (w) => moved(`${SITES_HOST}/${w.report.id}/`)],
    ["a public name", () => ask(publicAt(PATH_ADDRESSES, "shop"), ""), () => moved(`${SITES_HOST}/shop/`)],
    ["a private site on the sites host", (w) => ask(typedAt(PATH_ADDRESSES, w.secret, "u"), ""), (w) => moved(`${SITES_HOST}/secret--${w.secret.id}/`)],
    ["no site on the sites host", () => ask(typedAt(PATH_ADDRESSES, { id: MISSING_ID, name: "secret" }, "u"), ""), () => moved(`${SITES_HOST}/secret--${MISSING_ID}/`)],
    ["a public name no site holds", () => ask(publicAt(PATH_ADDRESSES, "nobody"), ""), () => moved(`${SITES_HOST}/nobody/`)],
    ["a private site, with the owner's proof", (w) => ask(typedAt(PATH_ADDRESSES, w.secret, "p"), "", withProof(w)), (w) => moved(`${PRIVATE_HOST}/secret--${w.secret.id}/`)],
    ["a private site, without the proof", (w) => ask(typedAt(PATH_ADDRESSES, w.secret, "p"), ""), () => NOT_FOUND],
    ["a refused method", (w) => ask(typedAt(PATH_ADDRESSES, w.report, "u"), "", {}, "POST"), () => ({ ...NOT_FOUND, status: 405, body: "Method not allowed\n", headers: { ...NOT_FOUND.headers, allow: "GET, HEAD" } })],
    ["a subrequest of a page that is no site of the install", (w) => ask(typedAt(PATH_ADDRESSES, w.report, "u"), "", CROSS_SITE_SUBREQUEST), () => ({ ...NOT_FOUND, status: 403, body: "Forbidden\n" })],
  ];

  // Drift: a page opened without the slash resolves its relative links against the host, into other sites; and a move made after the lookup would tell a private or missing site from an open one, or pass the login.
  test.each(cases)("%s is moved to the same address and a slash, or refused as any address is, with no lookup and no read", async (_why, request, expected) => {
    const asked: unknown[] = [];
    const database = { findServed: async (address: unknown) => void asked.push(address) };
    const before = paths.install.keys.length;

    expect<unknown>({ answer: await whole(await answer(request(paths), { database: database as never })), asked, reads: paths.install.keys.length - before }).toEqual({ answer: expected(paths), asked: [], reads: 0 });
  });
});
