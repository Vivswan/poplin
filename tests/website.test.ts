import { describe, expect, test } from "bun:test";
import { type DisposableTempDir, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCommand } from "../packages/cli/src/commands/line/parse-command";
import { publishedPins } from "../packages/core/src/records/release";
import { publishedRelease } from "../packages/core/src/records/update";
import { SKILL_LINE } from "../website/src/lib/agents";
import { newestRelease } from "../website/src/lib/changelog";
import { demoEntry } from "../website/src/lib/demo";
import { INSTALLS } from "../website/src/lib/installs";
import { SETUP_PROMPT } from "../website/src/lib/prompt";
import { providerRefusal } from "./support/install-words";
import { readPage } from "./support/markdown-page";

const ROOT = join(import.meta.dir, "..");

const NOW = Date.UTC(2026, 0, 1);

const COPY_PAGES = ["README.md", "docs/start/with-an-agent.md", "skills/poplin/README.md"];

const COPIED: readonly (readonly [what: string, line: string])[] = [
  ["the sentence to paste into an agent", SETUP_PROMPT],
  ["the line that installs the skill", SKILL_LINE],
];

const WEBSITE = join(ROOT, "website");

const BUILT = join(WEBSITE, "dist");

const SITE = { PAGES_ORIGIN: "https://site.example.com", PAGES_BASE_PATH: "/poplin/" };

const BUILD_SETTINGS = [
  "DEMO_URL",
  "DEMO_URL_NO_DOMAIN",
  "DASHBOARD_URL",
  "DASHBOARD_URL_NO_DOMAIN",
  "POPLIN_CHANGELOG",
  "POPLIN_RELEASE_PINS",
  "PAGES_ORIGIN",
  "PAGES_BASE_PATH",
];

const DEMO = "https://demo-page.example.com/";

const PAGES = ["index.html", "404.html"];

const DEMO_NO_DOMAIN = "https://demo-page.example.workers.dev/demo/";

const DASHBOARD = "https://dashboard.example.com/";

const DASHBOARD_NO_DOMAIN = "https://dashboard.example.workers.dev/";

const ADDRESSES = [DEMO, DEMO_NO_DOMAIN, DASHBOARD, DASHBOARD_NO_DOMAIN];

const WITH = { label: "With a domain", href: DEMO };

const WITHOUT = { label: "Without a domain", href: DEMO_NO_DOMAIN };

const WITH_LOGIN = { ...WITH, dashboard: DASHBOARD };

const WITHOUT_LOGIN = { ...WITHOUT, dashboard: DASHBOARD_NO_DOMAIN };

type Given = Parameters<typeof demoEntry>[0]["domain"];

const ENTRIES: readonly (readonly [what: string, domain: Given, noDomain: Given, entry: ReturnType<typeof demoEntry>])[] = [
  ["neither value", {}, {}, { kind: "none" }],
  ["two empty values", { demo: "" }, { demo: "" }, { kind: "none" }],
  ["the domain's alone", { demo: DEMO }, {}, { kind: "one", link: WITH }],
  ["the other's alone", {}, { demo: DEMO_NO_DOMAIN }, { kind: "one", link: WITHOUT }],
  ["both", { demo: DEMO }, { demo: DEMO_NO_DOMAIN }, { kind: "two", links: [WITH, WITHOUT] }],
  ["both, the domain's not https", { demo: "http://demo-page.example.com/" }, { demo: DEMO_NO_DOMAIN }, { kind: "one", link: WITHOUT }],
  ["both, the other's no address", { demo: DEMO }, { demo: "demo-page" }, { kind: "one", link: WITH }],
  ["both, neither https", { demo: "ftp://demo-page.example.com/" }, { demo: "demo-page" }, { kind: "none" }],
  ["an address with no closing slash", { demo: "https://demo-page.example.com" }, {}, { kind: "one", link: WITH }],
  [
    "both, with both dashboards",
    { demo: DEMO, dashboard: DASHBOARD },
    { demo: DEMO_NO_DOMAIN, dashboard: DASHBOARD_NO_DOMAIN },
    { kind: "two", links: [WITH_LOGIN, WITHOUT_LOGIN] },
  ],
  ["both, with one dashboard", { demo: DEMO }, { demo: DEMO_NO_DOMAIN, dashboard: DASHBOARD_NO_DOMAIN }, { kind: "two", links: [WITH, WITHOUT_LOGIN] }],
  [
    "both, with a dashboard that is not https",
    { demo: DEMO, dashboard: "http://dashboard.example.com/" },
    { demo: DEMO_NO_DOMAIN },
    { kind: "two", links: [WITH, WITHOUT] },
  ],
  ["a dashboard with no demo", { dashboard: DASHBOARD }, { demo: DEMO_NO_DOMAIN }, { kind: "one", link: WITHOUT }],
];

const BUILDS: readonly {
  readonly what: string;
  readonly domain?: string;
  readonly noDomain?: string;
  readonly dashboard?: string;
  readonly dashboardNoDomain?: string;
  readonly bar: readonly string[];
  readonly menu: readonly string[];
  readonly scriptless: readonly string[];
  readonly home: readonly string[];
}[] = [
  { what: "no value", bar: [], menu: [], scriptless: [], home: [] },
  { what: "an https address", domain: DEMO, bar: [DEMO], menu: [], scriptless: [], home: [DEMO] },
  { what: "an address that is not https", domain: "http://demo-page.example.com/", bar: [], menu: [], scriptless: [], home: [] },
  { what: "a value that is no address", domain: "demo-page", bar: [], menu: [], scriptless: [], home: [] },
  { what: "the address without a domain alone", noDomain: DEMO_NO_DOMAIN, bar: [DEMO_NO_DOMAIN], menu: [], scriptless: [], home: [] },
  { what: "both addresses", domain: DEMO, noDomain: DEMO_NO_DOMAIN, bar: [], menu: [DEMO, DEMO_NO_DOMAIN], scriptless: [DEMO], home: [DEMO] },
  { what: "an https address, with its dashboard", domain: DEMO, dashboard: DASHBOARD, bar: [DEMO], menu: [], scriptless: [], home: [DEMO] },
  {
    what: "both addresses, with both dashboards",
    domain: DEMO,
    noDomain: DEMO_NO_DOMAIN,
    dashboard: DASHBOARD,
    dashboardNoDomain: DASHBOARD_NO_DOMAIN,
    bar: [],
    menu: [DEMO, DASHBOARD, DEMO_NO_DOMAIN, DASHBOARD_NO_DOMAIN],
    scriptless: [DEMO],
    home: [DEMO],
  },
];

const FIRST_RELEASE = `## 0.1.0 (2026-11-20)


### Features

* a folder becomes a site with one call ([1a2b3c4](https://github.com/example/poplin/commit/1a2b3c4))
`;

const LATER_RELEASE = `## [0.2.0](https://github.com/example/poplin/compare/v0.1.0...v0.2.0) (2026-12-04)


### Bug Fixes

* an empty folder is refused ([4f5e6d7](https://github.com/example/poplin/commit/4f5e6d7))

`;

const BUNDLE_DIGEST = "2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae";

const FIRST_NEWS = { version: "0.1.0", released: "2026-11-20", notes: "https://github.com/Vivswan/poplin/releases/tag/v0.1.0", schema: 1 };

const LATER_NEWS = { version: "0.2.0", released: "2026-12-04", notes: "https://github.com/Vivswan/poplin/releases/tag/v0.2.0", schema: 2 };

const FIRST_PIN = { bundle: BUNDLE_DIGEST, schema: 1 };

const LATER_PIN = { bundle: BUNDLE_DIGEST, schema: 2 };

const CHANGELOGS: readonly {
  readonly what: string;
  readonly changelog: string;
  readonly pins: Readonly<Record<string, object>> | undefined;
  readonly named: ReturnType<typeof publishedPins>;
  readonly foot: string;
  readonly latest: unknown;
  readonly read: ReturnType<typeof publishedRelease>;
}[] = [
  { what: "a changelog that names no version", changelog: "# Changelog\n", pins: {}, named: {}, foot: "poplin", latest: { version: null }, read: null },
  { what: "one version, its digests published", changelog: `# Changelog\n\n${FIRST_RELEASE}`, pins: { "0.1.0": FIRST_PIN }, named: { "0.1.0": FIRST_PIN }, foot: "poplin 0.1.0", latest: FIRST_NEWS, read: FIRST_NEWS },
  {
    what: "two versions, the digests of both published",
    changelog: `# Changelog\n\n${LATER_RELEASE}${FIRST_RELEASE}`,
    pins: { "0.2.0": LATER_PIN, "0.1.0": FIRST_PIN },
    named: { "0.2.0": LATER_PIN, "0.1.0": FIRST_PIN },
    foot: "poplin 0.2.0",
    latest: LATER_NEWS,
    read: LATER_NEWS,
  },
  {
    what: "two versions, the newer with no digest published",
    changelog: `# Changelog\n\n${LATER_RELEASE}${FIRST_RELEASE}`,
    pins: { "0.1.0": FIRST_PIN },
    named: { "0.1.0": FIRST_PIN },
    foot: "poplin 0.1.0",
    latest: FIRST_NEWS,
    read: FIRST_NEWS,
  },
  {
    what: "two versions, the newer with its schema alone and no digest of its built files",
    changelog: `# Changelog\n\n${LATER_RELEASE}${FIRST_RELEASE}`,
    pins: { "0.2.0": { schema: 2 }, "0.1.0": FIRST_PIN },
    named: { "0.1.0": FIRST_PIN },
    foot: "poplin 0.1.0",
    latest: FIRST_NEWS,
    read: FIRST_NEWS,
  },
  { what: "one version, in a build with no step that looks for digests", changelog: `# Changelog\n\n${FIRST_RELEASE}`, pins: undefined, named: {}, foot: "poplin", latest: { version: null }, read: null },
];

/** A folder for one build, gone with its scope. Under the website's folder astro prerenders into it directly, so the rename that moves its assets into place never crosses a mount, as one into the OS temp folder can. */
function siteFolder(): DisposableTempDir {
  mkdirSync(BUILT, { recursive: true });

  return mkdtempDisposableSync(join(BUILT, "poplin-website-"));
}

/** Builds the website into a folder, with the build settings it is given and no other. */
function build(outDir: string, settings: Record<string, string | undefined>): void {
  const inherited = Object.entries(process.env).filter(([name]) => !BUILD_SETTINGS.includes(name));
  const given = Object.entries(settings).filter(([, value]) => value !== undefined);
  const env = Object.fromEntries([...inherited, ...given]);
  const built = Bun.spawnSync(["bun", "run", "--cwd", WEBSITE, "build", "--outDir", outDir], { env, stdout: "pipe", stderr: "pipe" });

  if (built.exitCode !== 0) {
    throw new Error(`The website did not build: ${built.stderr.toString()}`);
  }
}

/** The links of one part of a page that name an address of the fixture or a value the build was given, in the order of the page. */
function givenLinks(html: string, part: "header nav" | "main", given: readonly string[]): string[] {
  const links: string[] = [];
  const anchors = new HTMLRewriter().on(`${part} a[href]`, { element: (anchor) => void links.push(anchor.getAttribute("href") ?? "") });
  anchors.transform(html);

  return links.filter((link) => [...ADDRESSES, ...given].some((value) => link.includes(value)));
}

/** The addresses a build may be given that a piece of a page holds whole, as a quoted value, in the order it holds them. */
function named(piece: string): string[] {
  const quoted = piece.replaceAll("&quot;", '"');

  return ADDRESSES.filter((address) => quoted.includes(`"${address}"`)).sort((one, other) => quoted.indexOf(one) - quoted.indexOf(other));
}

/** The addresses the top bar's menu is built holding, in its order: the menu's own links exist only once a browser opens it. */
function menuLinks(html: string): string[] {
  const held: string[] = [];
  const islands = new HTMLRewriter().on("header nav li:first-child astro-island[props]", { element: (island) => void held.push(island.getAttribute("props") ?? "") });
  islands.transform(html);

  return named(held.join(""));
}

/** The addresses the top bar links where no script runs, and so no menu opens. */
function scriptlessLinks(html: string): string[] {
  const held: string[] = [];
  const reader = new HTMLRewriter().on("header nav li:first-child noscript", { text: (chunk) => void held.push(chunk.text) });
  reader.transform(html);

  return named(held.join(""));
}

/** The address of the first link of the top bar. */
function firstLink(html: string): string | undefined {
  const links: string[] = [];
  const anchors = new HTMLRewriter().on("header nav a[href]", { element: (anchor) => void links.push(anchor.getAttribute("href") ?? "") });
  anchors.transform(html);

  return links[0];
}

/** The line of a page's footer that names the product and its newest version. */
function footLine(html: string): string {
  let line = "";
  const reader = new HTMLRewriter().on("footer p", {
    text: (chunk) => {
      line += chunk.text;
    },
  });
  reader.transform(html);

  return line.trim();
}

/** The words each element of a page that a selector finds holds, in the order of the page. */
function heldBy(html: string, selector: string): string[] {
  const held: string[] = [];
  const reader = new HTMLRewriter().on(selector, {
    element: () => void held.push(""),
    text: (chunk) => {
      held[held.length - 1] += chunk.text;
    },
  });
  reader.transform(html);

  return held.map((words) => words.trim());
}

describe("the built website", () => {
  test.each(BUILDS)(
    "holds no copy of the demo, and links to the running one first in the top bar and from the home page, at https addresses only, as a menu when given both, each row with its dashboard ($what): without this a page has a dead link, or no demo or login",
    ({ what, domain, noDomain, dashboard, dashboardNoDomain, bar, menu, scriptless, home }) => {
      using site = siteFolder();
      build(site.path, { DEMO_URL: domain, DEMO_URL_NO_DOMAIN: noDomain, DASHBOARD_URL: dashboard, DASHBOARD_URL_NO_DOMAIN: dashboardNoDomain });
      const given = [domain, noDomain, dashboard, dashboardNoDomain].filter((value) => value !== undefined);
      const pages = PAGES.map((page) => readFileSync(join(site.path, page), "utf8"));

      expect(existsSync(join(site.path, "demo")), what).toBe(false);
      expect(pages.map((page) => givenLinks(page, "header nav", given))).toEqual(PAGES.map(() => [...bar]));
      expect(pages.map((page) => menuLinks(page))).toEqual(PAGES.map(() => [...menu]));
      expect(pages.map((page) => scriptlessLinks(page))).toEqual(PAGES.map(() => [...scriptless]));
      if (bar[0] !== undefined) expect(pages.map((page) => firstLink(page))).toEqual(PAGES.map(() => bar[0]));
      expect(givenLinks(pages[0] ?? "", "main", given)).toEqual([...home]);
    },
    120_000,
  );

  test.each(CHANGELOGS)(
    "names in releases.json every release whose digests and schema were found, and in latest.json and the footer the newest of those ($what): without this an install is told of a release with no attested built files, or of one never released",
    ({ what, changelog, pins, named, foot, latest, read }) => {
      using site = siteFolder();
      using source = mkdtempDisposableSync(join(tmpdir(), "poplin-changelog-"));
      const file = join(source.path, "CHANGELOG.md");
      const pinsFile = join(source.path, "release-pins.json");
      writeFileSync(file, changelog);
      writeFileSync(pinsFile, JSON.stringify(pins ?? {}));
      build(site.path, { ...SITE, POPLIN_CHANGELOG: file, POPLIN_RELEASE_PINS: pins === undefined ? undefined : pinsFile });

      const published = readFileSync(join(site.path, "latest.json"), "utf8");

      expect(JSON.parse(published), what).toEqual(latest);
      expect(publishedRelease(published), "what an install reads from the file").toEqual(read);
      expect(publishedPins(readFileSync(join(site.path, "releases.json"), "utf8")), "what an install reads as the releases it may take").toEqual(named);
      expect(footLine(readFileSync(join(site.path, "index.html"), "utf8")), what).toBe(foot);
      expect(existsSync(join(site.path, "changelog")), "the release notes are on the repository, not the site").toBe(false);
    },
    120_000,
  );

  test("links from under the first prompt to the folded part of Start: without this the link at the top leads nowhere, and the install is a scroll away again", () => {
    using site = siteFolder();
    build(site.path, {});
    const home = readFileSync(join(site.path, "index.html"), "utf8");

    expect(heldBy(home, '.hero a[href="#by-hand"]')).toHaveLength(1);
    expect(heldBy(home, 'section[aria-labelledby="start"] #by-hand')).toHaveLength(1);
  }, 120_000);
});

describe.each(COPIED)("%s", (_what, line) => {
  test.each(COPY_PAGES)("is on %s in the website's own words, alone in a block a person copies: without this a person copies one wording from the site and reads another on the page", (page) => {
    const blocks = readPage(readFileSync(join(ROOT, page), "utf8")).blocks.map((block) => block.text.trim());

    expect(blocks).toContain(line);
  });
});

describe("the home page's install lines", () => {
  test("are read by the command itself, the install and the login of each kind: without this the page shows a line the command refuses", () => {
    const read = INSTALLS.flatMap((install) => [install.line, install.login]).map((line) => parseCommand(line.split(" ").slice(2), NOW));

    expect(read.map((parsed) => (parsed.kind === "provider" ? parsed.command : parsed.kind))).toEqual(["install", "login", "install", "login"]);
    expect(read.flatMap((parsed) => (parsed.kind === "provider" ? [providerRefusal(parsed.command, parsed.words)] : []))).toEqual([undefined, undefined]);
    expect(providerRefusal("install", ["cloudflare", "--domain", "example.com", "--no-domain"])).toEqual(expect.any(String));
  });
});

describe("the top bar's demo entry", () => {
  test.each(ENTRIES)(
    "is nothing, one link, or a menu of two, from the https addresses among the build's values, each with its install's dashboard when that is one too (%s): without this the bar offers a dead link, a menu with one item, or a login that goes nowhere",
    (what, domain, noDomain, entry) => {
      expect(demoEntry({ domain, noDomain }), what).toStrictEqual(entry);
    },
  );
});

describe("the changelog", () => {
  test("names the version the release tooling records as the newest: without this latest.json tells installs of a version that was never released, or hides one that was", () => {
    const newest = newestRelease(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"));
    const manifest: Record<string, string> = JSON.parse(readFileSync(join(ROOT, ".release-please-manifest.json"), "utf8"));

    expect(newest?.version).toBe(manifest["."]);
  });
});
