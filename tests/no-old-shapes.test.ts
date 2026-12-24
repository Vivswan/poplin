// Scope: this catches accidental handling of an old stored shape in a package's code outside its tests and outside any `migrations/` folder, and a retired name or a name of the upgrade checks written anywhere else; deliberate hiding is out of scope.
// An import of a `migrations/` folder is refused by the lint settings, which `bun run lint` applies to the tree; this file plants each such import. A path written as a template is refused as a template, and its fix is the text the import rule reads.
// A retired word inside the specifier of an import of a package is spared: the string the lexer reads as the specifier of an import or a re-export, static or dynamic, on whatever line, whose text starts with neither `.` nor `/`.
// A module's path at npm is no shape of this repository, where `./legacy-settings` is exactly one, and so are `@poplin/core/src/legacy-settings` and `@/lib/legacy-settings`:
// a workspace import, `poplin` or `@poplin/...`, or one under an alias a tsconfig's `paths` maps to files of the repository, is spared nothing.

import { describe, expect, test } from "bun:test";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

import { parse } from "es-module-lexer/js";

import { plantedLint } from "./support/planted-lint";
import { plantedRepository, repositoryFiles } from "./support/repository-files";

/** The repository this file sits in. */
const ROOT = join(import.meta.dir, "..");

/** The only files outside a `migrations/` folder that may branch on a stored version; the lint settings name the same files as the only ones that may import from one. */
const DOORWAYS: readonly string[] = ["packages/core/src/database/open.ts"];

/** The files that count as source: the code under `packages`, at any depth, so a package moved a folder deeper is still read. */
const SOURCE_FILES = new Bun.Glob("packages/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}");

/** The folder of a package's tests, which state an old shape to prove it is refused; the names in them are read as text. */
const TESTS = "tests";

/** The manifest of a package, at any depth of `packages`. */
const MANIFEST = new Bun.Glob("packages/**/package.json");

/** The names stored data is stamped under: `shape`, and the version words a stamp could be called instead. */
const STAMP = String.raw`\b(?:shape|(?:schema|data|record|storage|format|layout)_?[vV]ersion|(?:SCHEMA|DATA|RECORD|STORAGE|FORMAT|LAYOUT)_VERSION)\b`;

/** Rule (b): a stamp compared, switched on, tested in a condition, or probed with `in`. */
const STAMP_BRANCHES: readonly RegExp[] = [
  new RegExp(String.raw`${STAMP}["'\])!]*(?:\s+as\s+\w+\s*\)?)?\s*(?:[=!]==?|<=?|>=?)(?!=)`),
  new RegExp(String.raw`(?:[=!]==?|<=?|(?<!=)>=?)\s*[\w.?!\[\]"']*${STAMP}`),
  new RegExp(String.raw`\bswitch\s*\([^)]*${STAMP}`),
  new RegExp(String.raw`\b(?:if|while)\s*\((?:[^()]|\([^()]*\))*\(?[^()]*${STAMP}`),
  new RegExp(String.raw`${STAMP}["'\])]*\s*\?(?![.:])`),
  /["'](?:shape)["']\s+in\b/,
];

/** A specifier of a package at npm: one that starts with neither `.` nor `/`, and names no package of this workspace, `poplin` or `@poplin/...`, whose path is a path of this repository. */
const PACKAGE_SPECIFIER = /^(?!poplin(?:\/|$)|@poplin\/)[^./]/;

/** A tsconfig of the repository, whose `paths` may map an alias to files of its own. */
const TSCONFIG = new Bun.Glob("**/tsconfig*.json");

/** The tsconfig a planted tree gives the demo package. */
const DEMO_TSCONFIG = "packages/demo/tsconfig.json";

/** The finding a planted import's retired word is named with. */
const NAMED = "retired-shape word: packages/demo/src/sites/planted.ts:2";

/** A source file the lexer reads as it is; one with JSX is not, since the lexer cannot tell its text from its code, so no import of it is spared. */
const LEXED_FILE = /\.(?:ts|mts|cts|js|mjs|cjs)$/;

/** Rule (c): the words code grows when it keeps a retired shape alive. `compat` spares `compatible` and `compatibility`, which a provider's own settings are named with; `v1` must stand as its own word or camel-case part. */
const RETIRED_WORDS: readonly RegExp[] = [/legacy/i, /deprecated/i, /backcompat/i, /backwards/i, /compat(?!ib)/i, /oldShape/i, /(?<![A-Za-z0-9])[vV]1(?![0-9])|(?<=[a-z])V1(?![0-9a-z])/, /fallback for old/i];

/** The files a retired name is looked for in: source, tests, the skill, the docs, and configuration. */
const TEXT_FILES = new Bun.Glob("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json,jsonc,md,yml,yaml,astro,toml}");

/** What is not read of them: what is installed or built, a folder whose name starts with a dot but for `.github`, and a `.d.ts` file, which is written from the configuration that is read itself. */
const UNREAD = /(?:^|\/)(?:node_modules|dist|\.(?!github\/)[^/]+)\/|\.d\.ts$/;

/** The setting `gallery` as it was written: given a value, or named to `poplin config`. The word alone is the preview's page of its samples. */
const GALLERY_SETTING = /\bgallery["']?\s*[:=]\s*(?:["'](?:on|off)["']|true\b|false\b|onOff\(|v\.boolean\()|\bconfig gallery\b/;

/** The gallery's address as it was written: the kind an address resolved to, the handler serving took, the name kept back from sites, and its hostname. */
const GALLERY_ADDRESS = /\bkind(?::| ===) ["']gallery["']|\bgallery\??: (?:async )?\(|\bGALLERY_NAME\b|\[["']gallery["']\]|\bgallery-(?:page\b|poplin\b|<)/;

/** Rule (d): the names of what the install no longer has. One written anywhere would describe, test, or configure something that is gone. */
const RETIRED_NAMES: readonly RegExp[] = [
  /\b(?:parse|apply|strip)Suffix\b|\bDEFAULT_SUFFIX\b/,
  /admin_hostname/,
  /\bzone_bots\b/,
  /\bZONE_SETTINGS\b/,
  /signed-everyone-out/,
  /\bprivate_sites\b/,
  GALLERY_SETTING,
  GALLERY_ADDRESS,
  /\bcache_(?:html|files)\b/,
  /\bPOPLIN_(?:VERSION|COPY_CONFIG)\b/,
  /\b(?:no_working|already_a|not_a)_login\b|\bconfig logins\b|\$\.logins\b/,
];

/** The places a retired name is rightly written, each with the one name it may hold: this guard holds them all. */
const NAMED_ON_PURPOSE: readonly Purpose[] = [
  { path: "tests/no-old-shapes.test.ts" },
  // The test that the binding refuses the old key.
  { path: "packages/providers/cloudflare/tests/shared/install/kind/zone-binding.test.ts", name: /admin_hostname/ },
  // The preview's page of its own samples, which it calls its gallery and switches by an option of that name.
  { path: "packages/demo/tests/preview/preview.test.ts", name: /gallery: false/ },
];

/** Rule (e): what the upgrade checks call an older version of poplin, and the paths of their files. One written outside a `migrations/` folder is code that knows of a version before its own. */
const OLDER_VERSION_NAMES: readonly RegExp[] = [
  /\b(?:lastRelease|openOlder|olderFrom|olderBuild|laterStep|addLaterStep|LATER_NAMES|upgradeFindings|EDITED_IN_PLACE)\b|\bcheckOut\(/,
  /(?<![A-Za-z])(?:older-build|later-step)|poplin-older|live:upgrade/,
  /\bthe (?:older build|last release)\b/i,
  /migrations\/(?:support\/|README\.md|upgrade|detector|frozen-steps|older|later-|record)/,
];

/** What a workflow that runs the upgrade checks says of them: the two builds in words, the scripts it runs, the folder the older build goes in, and the page that describes the checks. */
const IN_A_WORKFLOW = /the (?:older build|last release)|live:upgrade(?:-builds)?|poplin-older|migrations\/README\.md/i;

/** The places an older version is rightly named: the page that describes the live upgrade, whole, and the files that hold one name of it. */
const OLDER_ON_PURPOSE: readonly Purpose[] = [
  { path: "tests/no-old-shapes.test.ts" },
  { path: "packages/providers/cloudflare/live/README.md" },
  { path: ".github/workflows/checks.yml", name: IN_A_WORKFLOW },
  { path: ".github/workflows/release-gate.yml", name: IN_A_WORKFLOW },
  { path: ".github/workflows/live-upgrade.yml", name: IN_A_WORKFLOW },
  { path: ".github/workflows/live-install.yml", name: IN_A_WORKFLOW },
  { path: ".github/workflows/live-checks.yml", name: IN_A_WORKFLOW },
  { path: ".github/workflows/live-checks-account-address.yml", name: IN_A_WORKFLOW },
  // The two scripts a workflow runs the live upgrade by.
  { path: "packages/providers/cloudflare/package.json", name: /"live:upgrade(?:-builds)?": "bun migrations\/(?:older-build|upgrade)\.ts"/ },
  // The test that holds those workflows to their steps.
  { path: "packages/providers/cloudflare/tests/live/workflow.test.ts", name: /live:upgrade(?:-builds)?|the (?:older build|last release)|migrations\/older-from/i },
  // The ceiling of the helpers' folder.
  { path: "tests/layout.test.ts", name: /migrations\/support/ },
];

/** What a tsconfig may map: `paths` under `compilerOptions`, each key an alias pattern such as `@/*`, and the config it extends, a relative path or a package's. */
interface TsConfig {
  readonly extends?: string | readonly string[];
  readonly compilerOptions?: { readonly paths?: Readonly<Record<string, unknown>> };
}

/** What a `paths` key matches: one specifier whole, or every specifier that starts and ends as the key does around its `*`. */
type AliasMatch = { readonly exact: string } | { readonly prefix: string; readonly suffix: string };

/** The aliases the tsconfig files of one folder map, which govern the files that folder is the nearest such folder of; none where they map no `paths`. */
interface AliasFolder {
  readonly under: string;
  readonly matches: readonly AliasMatch[];
}

/** A place a name is rightly written: a file, whole or for the one name it may hold. */
interface Purpose {
  readonly path: string;
  readonly name?: RegExp;
}

/** A part of a line, by the characters it starts at and ends before. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** One import specifier: its span, and its text as the lexer resolved it. */
interface Specifier extends Span {
  readonly text: string;
}

function inMigrations(path: string): boolean {
  return path.split("/").includes("migrations");
}

/** Every source file of the repository: a package's code in `src`, its scripts, and any other folder but its tests, as a path from the root with forward slashes. */
function sourceFiles(root: string): string[] {
  return repositoryFiles(root).filter((path) => SOURCE_FILES.match(path) && !path.split("/").includes(TESTS));
}

/** Every package under `packages`, by the folder of its manifest, that holds no source file: none of its code would be read. */
function packagesUnread(root: string): string[] {
  const manifests = repositoryFiles(root).filter((path) => MANIFEST.match(path));
  const folders = manifests.map((path) => path.slice(0, path.lastIndexOf("/")));
  const read = sourceFiles(root);

  return folders.filter((folder) => !read.some((path) => path.startsWith(`${folder}/`)));
}

/** Every text file of the repository that is read, as a path from the root with forward slashes. */
function textFiles(root: string): string[] {
  return repositoryFiles(root).filter((path) => TEXT_FILES.match(path) && !UNREAD.test(path));
}

/** Every match of a pattern in a line, the first and each one after it, as where it starts and ends. */
function everyMatch(pattern: RegExp, line: string): Span[] {
  return [...line.matchAll(new RegExp(pattern, `${pattern.flags.replace("g", "")}g`))].map((match) => ({ start: match.index, end: match.index + match[0].length }));
}

/** Whether a name found in a file is one the file is listed to hold. A listed name must cover the find where it stands, so a longer old word beside it, or the same name once more on the line, is still named. */
function isNamedOnPurpose(places: readonly Purpose[], path: string, line: string, found: Span): boolean {
  const covers = (allowed: Span): boolean => allowed.start <= found.start && found.end <= allowed.end;

  return places.some((place) => place.path === path && (place.name === undefined || everyMatch(place.name, line).some(covers)));
}

/** Every name of a list written outside a `migrations/` folder and outside the places listed for it, as `<rule>: <path>:<line>`. */
function namesWritten(root: string, rule: string, patterns: readonly RegExp[], places: readonly Purpose[]): string[] {
  const found: string[] = [];

  for (const path of textFiles(root).filter((file) => !inMigrations(file))) {
    const lines = readFileSync(join(root, path), "utf8").split("\n");

    for (const [at, line] of lines.entries()) {
      const names = patterns.flatMap((pattern) => everyMatch(pattern, line));
      if (names.some((name) => !isNamedOnPurpose(places, path, line, name))) found.push(`${rule}: ${path}:${at + 1}`);
    }
  }

  return found;
}

/** The rules a file is held to, by name. A doorway is bound by the word rule alone. */
function rulesFor(path: string): readonly (readonly [rule: string, patterns: readonly RegExp[]])[] {
  const words = ["retired-shape word", RETIRED_WORDS] as const;
  if (DOORWAYS.includes(path)) return [words];

  return [["branches on a stamp", STAMP_BRANCHES], words];
}

/**
 * Every import specifier of a file, static or dynamic, wherever its line, as the span its text takes and the text the lexer resolved it to.
 * What the lexer reads as one: a string that only looks like an import, or is given to a method called `import`, is none.
 * A dynamic import of a template with holes is none either: the lexer resolves no text for it. A file the lexer cannot read has no specifier spared: every word in it is named, which is the safe side.
 */
function specifiers(text: string): Specifier[] {
  let imports: ReturnType<typeof parse>[0];
  try {
    [imports] = parse(text);
  } catch {
    return [];
  }

  return imports.flatMap((found) => (typeof found.specifier === "string" && !(found.type === "dynamic" && found.glob) ? [{ start: found.start, end: found.end, text: found.specifier }] : []));
}

/** What one `paths` key matches, by its shape: a key without `*` matches a specifier whole; one with a `*` matches by what stands before and after it; a bare `*` names no alias, since it would spare nothing repository-wide. */
function matchOf(key: string): AliasMatch | undefined {
  const star = key.indexOf("*");
  if (star === -1) return { exact: key };

  if (key === "*") return undefined;

  return { prefix: key.slice(0, star), suffix: key.slice(star + 1) };
}

/**
 * The `paths` keys a tsconfig maps, as TypeScript resolves them: its own `paths` whole, else those of the last base it extends that maps any, each base a relative path followed as far as the repository's files go.
 * A package's base is not read, a base already on the way is not read again, and `undefined` says the tsconfig maps none.
 */
function pathsOf(root: string, path: string, files: readonly string[], visited: ReadonlySet<string> = new Set()): readonly string[] | undefined {
  const config = Bun.JSONC.parse(readFileSync(join(root, path), "utf8")) as TsConfig;
  if (config.compilerOptions?.paths !== undefined) return Object.keys(config.compilerOptions.paths);

  const bases = typeof config.extends === "string" ? [config.extends] : (config.extends ?? []);
  const seen = new Set(visited).add(path);

  for (const base of [...bases].reverse()) {
    if (!base.startsWith(".")) continue;

    const named = posix.join(posix.dirname(path), base.replaceAll("\\", "/"));
    const found = [named, `${named}.json`].find((candidate) => files.includes(candidate) && !seen.has(candidate));
    const keys = found === undefined ? undefined : pathsOf(root, found, files, seen);
    if (keys !== undefined) return keys;
  }

  return undefined;
}

/** The import aliases the repository's tsconfig files map to files of their own, folder by folder: `@/` under the dashboard's. A specifier under one is a path of this repository, as a workspace import is. */
function pathAliases(root: string): readonly AliasFolder[] {
  const files = repositoryFiles(root);
  const folders = new Map<string, AliasMatch[]>();

  for (const path of files.filter((file) => TSCONFIG.match(file))) {
    const matches = folders.get(posix.dirname(path)) ?? [];
    folders.set(posix.dirname(path), matches);

    for (const key of pathsOf(root, path, files) ?? []) {
      const match = matchOf(key);
      if (match !== undefined) matches.push(match);
    }
  }

  return [...folders].map(([under, matches]) => ({ under, matches }));
}

/** Whether a specifier matches what a key names: the exact one whole, or one that starts and ends as the key does around its `*`. */
function matches(specifier: string, match: AliasMatch): boolean {
  if ("exact" in match) return specifier === match.exact;

  return specifier.length >= match.prefix.length + match.suffix.length && specifier.startsWith(match.prefix) && specifier.endsWith(match.suffix);
}

/** Whether a specifier of the file at `path` is under an alias of the nearest tsconfig folder above it. An ancestor's aliases reach no file a nearer tsconfig governs, whether or not that one maps any. */
function isAliased(specifier: string, path: string, folders: readonly AliasFolder[]): boolean {
  const above = folders.filter(({ under }) => under === "." || path.startsWith(`${under}/`));
  const nearest = above.reduce<AliasFolder | undefined>((deepest, folder) => (deepest !== undefined && deepest.under.length >= folder.under.length ? deepest : folder), undefined);

  return nearest?.matches.some((match) => matches(specifier, match)) ?? false;
}

/**
 * The spans of a file a retired word is spared in: its import specifiers that name a package, judged by the text the lexer resolved, which a dynamic import's quotes and an escape in a static one do not reach.
 * A specifier under one of `aliases` names files of the repository, and is spared nothing.
 */
function sparedSpans(text: string, path: string, aliases: readonly AliasFolder[]): Span[] {
  if (!LEXED_FILE.test(path)) return [];

  return specifiers(text).filter((found) => PACKAGE_SPECIFIER.test(found.text) && !isAliased(found.text, path, aliases));
}

/** Every place one rule's patterns match in a file, as `<rule>: <path>:<line>`, the line being where the match starts. A file is matched whole, so a statement broken over lines is seen. */
function ruleFindings(text: string, path: string, rule: string, patterns: readonly RegExp[], aliases: readonly AliasFolder[]): string[] {
  const found: string[] = [];
  const spared = rule === "retired-shape word" ? sparedSpans(text, path, aliases) : [];

  for (const pattern of patterns) {
    for (const match of text.matchAll(new RegExp(pattern, `${pattern.flags}g`))) {
      if (spared.some((span) => match.index >= span.start && match.index < span.end)) continue;

      found.push(`${rule}: ${path}:${text.slice(0, match.index).split("\n").length}`);
    }
  }

  return found;
}

/** Every place that breaks a rule, as `<rule>: <path>:<line>`. */
function violations(root: string): string[] {
  const found = new Set<string>();
  const aliases = pathAliases(root);

  for (const path of sourceFiles(root).filter((file) => !inMigrations(file))) {
    const text = readFileSync(join(root, path), "utf8");

    for (const [rule, patterns] of rulesFor(path)) {
      for (const finding of ruleFindings(text, path, rule, patterns, aliases)) found.add(finding);
    }
  }

  const retired = namesWritten(root, "retired name", RETIRED_NAMES, NAMED_ON_PURPOSE);
  const older = namesWritten(root, "older version", OLDER_VERSION_NAMES, OLDER_ON_PURPOSE);

  return [...found, ...retired, ...older].sort();
}

/** A tsconfig that maps the given `paths` entries, with a comment as one may carry. */
function tsconfigOf(paths: string): string {
  return `// The alias, with a comment as a tsconfig may carry.\n{ "compilerOptions": { "paths": { ${paths} } } }\n`;
}

describe("no old shapes outside migrations/", () => {
  test("drift: code that handles an old stored shape outside a migrations/ folder would outlive its step and never be deleted", () => {
    expect(violations(ROOT)).toEqual([]);
    expect(sourceFiles(ROOT)).toEqual(expect.arrayContaining([...DOORWAYS, "packages/core/src/migrations/registry.ts"]));
    expect(packagesUnread(ROOT)).toEqual([]);
    expect(textFiles(ROOT)).toEqual(expect.arrayContaining(["README.md", "tests/no-old-shapes.test.ts"]));
  });

  // Drift: a guard that matches nothing passes forever; each row is a violation planted in a throwaway tree that the guard must name.
  test.each([
    ["a shape compared", "if (record.shape === 1) return rename(record);", "branches on a stamp"],
    ["a shape compared from the right", "const old = 2 > site.shape;", "branches on a stamp"],
    ["a shape read by key and compared", 'const old = fields["shape"] !== SITE_SHAPE;', "branches on a stamp"],
    ["a shape asserted present and compared", "const title = record.shape! === 1 ? record.text : record.title;", "branches on a stamp"],
    ["a shape cast and compared", "const title = (record.shape as number) === 1 ? record.text : record.title;", "branches on a stamp"],
    ["a shape switched on", "switch (record.shape) {", "branches on a stamp"],
    ["a shape tested in a condition", "while (isOld(record.shape)) record = step(record);", "branches on a stamp"],
    ["a shape in a ternary", "const title = record.shape ? record.title : record.text;", "branches on a stamp"],
    ["a shape probed with in", 'const stamped = "shape" in record;', "branches on a stamp"],
    ["a stored version number compared", "if (settings.schemaVersion < SCHEMA_VERSION) upgradeSettings();", "branches on a stamp"],
    ["the word legacy", "const legacyTitle = record.text;", "retired-shape word"],
    ["the word deprecated", "/** @deprecated use title */", "retired-shape word"],
    ["the word backcompat", "function backcompat(record: Site): Site {", "retired-shape word"],
    ["the word backwards", "// kept for backwards readers", "retired-shape word"],
    ["the word compat", "const compatSecret = record.token;", "retired-shape word"],
    ["the word compat before a capital", "const compatMode = readMode(record);", "retired-shape word"],
    ["the word oldShape", "function fromOldShape(record: unknown): Site {", "retired-shape word"],
    ["the word v1", "type SiteV1 = { text: string };", "retired-shape word"],
    ["the word v1, lowercase", "const v1 = parseFirst(record);", "retired-shape word"],
    ["a fallback for old records", "// fallback for old records without a title", "retired-shape word"],
    ["the word in a module of this repository imported by its path", 'import { read } from "./legacy-settings";', "retired-shape word"],
    ["the word as a name imported from a package", 'import { legacy } from "@example/settings/current.js";', "retired-shape word"],
    ["the word in a string that only looks like an import", `const label = 'from "legacy"';`, "retired-shape word"],
    ["the word in a string given to a method called import", 'const row = await db.import("legacy");', "retired-shape word"],
    ["the word in a module of this repository loaded on demand by its path", 'const { read } = await import("./legacy-settings");', "retired-shape word"],
    ["the word in a module loaded on demand by an absolute path", 'const { read } = await import("/legacy-settings");', "retired-shape word"],
    ["the word in a template with a hole loaded on demand", ["const { read } = await import(`pkg/$", "{legacy}`);"].join(""), "retired-shape word"],
    ["the word in a module of this repository imported by an escaped path", 'import { read } from "\\u002e/legacy-settings";', "retired-shape word"],
    ["a marker read from a setting", "const marker = parseSuffix(raw.suffix);", "retired name"],
    ["an admin hostname read from a binding", "const host = binding.admin_hostname;", "retired name"],
    ["the zone's bot switches under their old key", "const bots = settings.zone_bots;", "retired name"],
    ["the zone values under their old binding", "const zone = env.ZONE_SETTINGS;", "retired name"],
    ["the old audit action of a sign-out", 'log("signed-everyone-out");', "retired name"],
    ["the setting of an install with no domain", 'const kind = settings.private_sites === "folders";', "retired name"],
    ["the users read under their old key", "const first = sql`json_extract(value, '$.logins[0]')`;", "retired name"],
    ["a refusal of a user under its old code", 'return refuse("no_working_login", "users");', "retired name"],
    ["the gallery's switch as a setting", "const VALUES = { gallery: v.boolean() };", "retired name"],
    ["the gallery as what an address resolves to", 'if (label === own) return { kind: "gallery" };', "retired name"],
    ["the gallery as a handler of serving", "const serving = { gallery: async (request) => page(request) };", "retired name"],
    ["the gallery's name kept back from sites", 'const OWN_NAMES = new Set(["gallery"]);', "retired name"],
    ["the gallery's hostname", 'const host = "gallery-page.example.com";', "retired name"],
    ["the gallery's hostname in a layout's picture", "//   gallery-<public word>.<domain>          the gallery", "retired name"],
    ["the cache time of HTML as a setting", "const seconds = settings.cache_html.count;", "retired name"],
    ["the cache time of other files as a setting", 'const kept = settings.cache_files === "off";', "retired name"],
    ["a comparison broken over lines", "const title = record.shape\n  === 1 ? record.text : record.title;", "branches on a stamp"],
    ["a condition broken over lines", "if (\n  isOld(record.shape)\n) record = step(record);", "branches on a stamp"],
    ["a retired word in the path of a workspace import, which looks like a package's", 'import { settings } from "@poplin/core/src/legacy-settings";', "retired-shape word"],
  ])("names %s", (_, line, rule) => {
    using tree = plantedRepository({ "packages/demo/src/sites/planted.ts": `// A planted file.\n${line}\n` });

    expect(violations(tree.path)).toEqual([`${rule}: packages/demo/src/sites/planted.ts:2`]);
  });

  // Drift: the dashboard's tsconfig maps `@/*` to its own files, so an import under it looks like a package's and is a path of this repository. The alias is read from the tree's tsconfig files, not named here:
  // by the shape of its key (one specifier whole; what stands before and after a `*`; the bare `*` maps everything and so names no alias), by the nearest tsconfig above a file alone, and through `extends` as TypeScript resolves it.
  test.each([
    ["an import under a prefix alias", { [DEMO_TSCONFIG]: tsconfigOf('"@/*": ["./src/*"]') }, 'import { read } from "@/lib/legacy-settings";', [NAMED]],
    ["an import of an alias that names one specifier whole", { [DEMO_TSCONFIG]: tsconfigOf('"legacy-settings": ["./src/settings.ts"]') }, 'import { read } from "legacy-settings";', [NAMED]],
    ["an import that starts and ends as a key does around its star", { [DEMO_TSCONFIG]: tsconfigOf('"#src/*.js": ["./src/*.ts"]') }, 'import { read } from "#src/legacy.js";', [NAMED]],
    ["an import that ends otherwise than the key does after its star", { [DEMO_TSCONFIG]: tsconfigOf('"#src/*.js": ["./src/*.ts"]') }, 'import { read } from "#src/legacy.ts";', []],
    ["an import of a package under a tsconfig whose bare star key maps everything", { [DEMO_TSCONFIG]: tsconfigOf('"*": ["./src/*"]') }, 'import { md5 } from "@noble/hashes/legacy.js";', []],
    ["an import under a prefix no tsconfig of the tree maps", {}, 'import { read } from "@/lib/legacy-settings";', []],
    [
      "an import under an alias the tsconfig takes from the base it extends",
      { [DEMO_TSCONFIG]: '{ "extends": "../config/base.json" }\n', "packages/config/base.json": tsconfigOf('"#src/*": ["./src/*"]') },
      'import { read } from "#src/legacy-settings";',
      [NAMED],
    ],
    ["an import under an alias another package's tsconfig maps", { "packages/other/tsconfig.json": tsconfigOf('"@/*": ["./src/*"]') }, 'import { read } from "@/lib/legacy-settings";', []],
    [
      "an import under an ancestor's alias, in a folder whose own tsconfig maps paths of its own, which TypeScript resolves as a package's",
      { [DEMO_TSCONFIG]: tsconfigOf('"@/*": ["./src/*"]'), "packages/demo/src/tsconfig.json": tsconfigOf('"#own/*": ["./*"]') },
      'import { read } from "@/lib/legacy-settings";',
      [],
    ],
    [
      "an import under an alias the first of two bases maps and the second replaces, which TypeScript resolves as a package's",
      { [DEMO_TSCONFIG]: '{ "extends": ["../config/first.json", "../config/second.json"] }\n', "packages/config/first.json": tsconfigOf('"@/*": ["./src/*"]'), "packages/config/second.json": tsconfigOf('"#src/*": ["./src/*"]') },
      'import { read } from "@/lib/legacy-settings";',
      [],
    ],
    [
      "an import under an alias the second of two bases maps",
      { [DEMO_TSCONFIG]: '{ "extends": ["../config/first.json", "../config/second.json"] }\n', "packages/config/first.json": tsconfigOf('"@/*": ["./src/*"]'), "packages/config/second.json": tsconfigOf('"#src/*": ["./src/*"]') },
      'import { read } from "#src/legacy-settings";',
      [NAMED],
    ],
    [
      "an import that looks like a package's, under a tsconfig whose bases extend each other in a ring and map nothing",
      { [DEMO_TSCONFIG]: '{ "extends": "../config/first.json" }\n', "packages/config/first.json": '{ "extends": "./second.json" }\n', "packages/config/second.json": '{ "extends": "./first.json" }\n' },
      'import { read } from "@/lib/legacy-settings";',
      [],
    ],
  ])("%s is read from the tsconfig files", (_, files, line, named) => {
    using tree = plantedRepository({ ...files, "packages/demo/src/sites/planted.ts": `// A planted file.\n${line}\n` });

    expect(violations(tree.path)).toEqual(named);
  });

  // Drift: a guard that reads one depth of `packages`, or the `src` folder alone, is blind in a provider's folder and in every script.
  test.each([
    ["a provider's source", "packages/providers/cloudflare/src/shared/worker/planted.ts"],
    ["a provider's scripts", "packages/providers/cloudflare/scripts/live/planted.ts"],
    ["a provider's live checks", "packages/providers/cloudflare/live/checks/planted.ts"],
    ["a provider's load profiles", "packages/providers/cloudflare/load/planted.ts"],
    ["a portable package's scripts", "packages/demo/scripts/planted.mts"],
    ["the walk of the demo", "packages/demo/walk/planted.walk.ts"],
    ["a settings file of a package", "packages/demo/planted.config.ts"],
    ["a package two folders deeper", "packages/group/kind/example/src/planted.ts"],
  ])("names an old shape read in %s", (_, path) => {
    using tree = plantedRepository({ [path]: "// A planted file.\nif (record.shape === 1) return rename(record);\nconst legacyTitle = record.text;\n" });

    expect(violations(tree.path)).toEqual([`branches on a stamp: ${path}:2`, `retired-shape word: ${path}:3`]);
  });

  test("drift: a package whose code is all unread is under no rule here, so every package a manifest names holds a file that is read", () => {
    using tree = plantedRepository({
      "packages/demo/package.json": "{}",
      "packages/demo/src/sites/site.ts": "",
      "packages/providers/example/package.json": "{}",
      "packages/providers/example/tests/site.test.ts": "",
      "packages/providers/notes.md": "",
    });

    expect(packagesUnread(tree.path)).toEqual(["packages/providers/example"]);
  });

  // Drift: a guard that names a provider's own setting would keep the code that states it out of the source, where its tests are.
  test.each([
    ["a provider's date of compatibility", 'const stated = { compatibility_date: config.compatibility_date, compatibility_flags: config.compatibility_flags };'],
    ["the word compatible", "// The two runners are compatible: the same cases run in both."],
    ["the word in the path of a package's module", 'import { md5 } from "@noble/hashes/legacy.js";'],
    ["the word in the path of a package's module loaded on demand, its path on the next line", 'const { md5 } = await import(\n  "@noble/hashes/legacy.js",\n);'],
  ])("names nothing for %s", (_, line) => {
    using tree = plantedRepository({ "packages/demo/src/sites/planted.ts": `// A planted file.\n${line}\n` });

    expect(violations(tree.path)).toEqual([]);
  });

  test("drift: an import of a migrations folder from outside one keeps a step alive after its release; every package's source is refused it, and a comment, a migrations folder, the doorway, and a test are not", () => {
    const leaks: readonly (readonly [leak: string, line: string, rule: string, what: string, file: string])[] = [
      ["a static import of a step", 'import { REGISTRY } from "../migrations/registry";', "noRestrictedImports", "../migrations", "packages/app/src/sites/planted.ts"],
      ["an import of the folder itself", 'import "./migrations";', "noRestrictedImports", "./migrations", "packages/cli/src/commands/planted.ts"],
      ["a dynamic import", 'const steps = await import("../../core/src/migrations/upgrade");', "noRestrictedImports", "../../core", "packages/providers/cloudflare/src/shared/worker/planted.ts"],
      ["a dynamic import behind a comment", 'const steps = await import(/* only here */ "../migrations/upgrade");', "noRestrictedImports", "../migrations", "packages/core/src/sites/planted.ts"],
      ["an import in single quotes", "import { REGISTRY } from '../migrations/registry';", "noRestrictedImports", "../migrations", "packages/dashboard/src/pages/planted.tsx"],
      ["an import by the package's name", 'import { REGISTRY } from "@poplin/core/src/migrations/registry";', "noRestrictedImports", "@poplin/core", "packages/app/src/api/planted.ts"],
      ["an import from the demo", 'import { REGISTRY } from "../../../core/src/migrations/registry";', "noRestrictedImports", "../../../core", "packages/demo/src/preview/planted.ts"],
      ["an import broken over lines", 'import { REGISTRY } from\n  "../migrations/registry";', "noRestrictedImports", "../migrations", "packages/app/src/login/planted.ts"],
      ["a require", 'const steps = require("./migrations/registry");', "noCommonJs", "require", "packages/cli/src/files/planted.ts"],
      ["an import from a package the settings do not name", 'import { REGISTRY } from "../migrations/registry";', "noRestrictedImports", "../migrations", "packages/other/src/sites/planted.ts"],
    ];
    const allowed = 'import { REGISTRY } from "../migrations/registry";\n// import { upgrade } from "./migrations/upgrade";\n';
    const core = `${allowed}import { Hono } from "hono";\n`;
    const refused = plantedLint({
      ...Object.fromEntries(leaks.map(([, line, , , file]) => [file, `// A planted file.\n${line}\n`])),
      "packages/app/src/sites/commented.ts": '// import { REGISTRY } from "../migrations/registry";\nexport const steps = "./migrations";\n',
      "packages/app/src/sites/migrations/helper.ts": allowed,
      "packages/providers/cloudflare/src/shared/database/migrations/helper.ts": allowed,
      "packages/app/tests/sites/planted.test.ts": allowed,
      "packages/core/tests/migrations/planted.test.ts": allowed,
      "packages/core/src/migrations/0001-rename-text.ts": core,
      "packages/core/src/sites/migrations/helper.ts": core,
      "packages/core/src/database/open.ts": core,
    });

    expect(refused).toEqual(
      [
        ...leaks.map(([, line, rule, what, file]) => `${rule}: ${file}:${1 + line.slice(0, line.indexOf(what)).split("\n").length}`),
        "noRestrictedImports: packages/core/src/database/open.ts:3",
        "noRestrictedImports: packages/core/src/migrations/0001-rename-text.ts:3",
        "noRestrictedImports: packages/core/src/sites/migrations/helper.ts:3",
      ].sort(),
    );
  });

  // Drift: a retired name lives on longest where no compiler reads it: a test that still passes, a page of the skill, a page of the docs.
  test.each([
    ["a test", "packages/demo/tests/planted.test.ts", 'expect(settings.private_sites).toBe("single-file");'],
    ["a page of the skill", "skills/demo/references/planted.md", "Run `poplin config gallery on` to list the public sites."],
    ["a page of the docs", "docs/planted.md", "| `zone_bots` | the zone's bot switches |"],
    ["the Worker's first settings", "packages/demo/wrangler.jsonc", '      "private_sites": "single-file",'],
    ["a page of the provider", "packages/demo/README.md", "Set the build variable `POPLIN_VERSION` to a version."],
  ])("names a retired name in %s", (_, path, line) => {
    using tree = plantedRepository({ [path]: `A planted file.\n${line}\n` });

    expect(violations(tree.path)).toEqual([`retired name: ${path}:2`]);
  });

  // Drift: code that names an older version outside a migrations folder is upgrade code no folder owns, and it stays after the release it was written for.
  test.each([
    ["the release a checkout descends from", "packages/demo/tests/planted.test.ts", "const from = lastRelease(root);"],
    ["the older build opened", "packages/demo/scripts/planted.ts", "const older = await openOlder(folder, env);"],
    ["a commit's tree", "packages/demo/tests/planted.test.ts", "await using tree = checkOut(root, ref);"],
    ["the step of the live upgrade", "packages/demo/scripts/planted.ts", "const step = addLaterStep(root);"],
    ["the script that builds the older build", "docs/planted.md", "Run `bun scripts/older-build.ts` first."],
    ["the script of the live upgrade", "packages/demo/package.json", '    "upgrade": "bun run live:upgrade",'],
    ["the older build in words", "docs/planted.md", "The older build is installed first."],
    ["the last release in words", "skills/demo/references/planted.md", "An install of the last release is updated."],
    ["an import of the upgrade check's helpers", "packages/demo/tests/planted.test.ts", 'import { part } from "../../../tests/migrations/support/trees";'],
  ])("names %s outside a migrations folder", (_, path, line) => {
    using tree = plantedRepository({ [path]: `A planted file.\n${line}\n` });

    expect(violations(tree.path)).toEqual([`older version: ${path}:2`]);
  });

  // Drift: an allow-list by file alone would let any upgrade code into a file that rightly holds one name of it.
  test("a file listed for one name of the upgrade checks is still named for another, and for the same one a second time on its line; a migrations folder holds them all, and core's steps and a word that only holds one are no such name", () => {
    const words = "# The older build is built first, then `live:upgrade` runs.\n";
    const code = "const older = await openOlder(folder, env);\n";
    using tree = plantedRepository({
      "packages/providers/cloudflare/package.json": '    "live:upgrade": "bun migrations/upgrade.ts",\n    "older": "bun migrations/older.ts"\n    "live:upgrade": "bun migrations/upgrade.ts", "again": "bun migrations/upgrade.ts"\n',
      "packages/providers/cloudflare/migrations/older.ts": "const from = lastRelease(root);\n",
      "tests/migrations/upgrade.test.ts": "await using tree = checkOut(root, lastRelease(root));\n",
      "packages/demo/tests/database/schema.test.ts": 'import { STEPS } from "../../src/migrations/registry";\n',
      "packages/providers/cloudflare/tests/live/workflow.test.ts": 'const commands = ["live:upgrade", "bun scripts/older-build.ts"];\n',
      "docs/planted.md": "The folder-builder writes a new site directory.\nFolder-builder is its name.\n",
      ".github/workflows/live-upgrade.yml": `${words}${code}`,
      ".github/workflows/other.yml": words,
    });

    expect(violations(tree.path)).toEqual([
      "older version: .github/workflows/live-upgrade.yml:2",
      "older version: .github/workflows/other.yml:1",
      "older version: packages/providers/cloudflare/package.json:2",
      "older version: packages/providers/cloudflare/package.json:3",
      "older version: packages/providers/cloudflare/tests/live/workflow.test.ts:1",
    ]);
  });

  // Drift: an allow-list by file alone would let any old name back into a file that rightly holds one.
  test("a file listed for one retired name is still named for another, and the word gallery alone is no setting", () => {
    using tree = plantedRepository({
      "packages/providers/cloudflare/tests/shared/install/kind/zone-binding.test.ts": 'const refused = { admin_hostname: "dashboard.example.com" };\nconst old = { zone_bots: "on" };\n',
      "packages/demo/src/sites/names.ts": 'const OWN_PATHS = ["/gallery"];\nconst host = { samples, gallery: flags.gallery };\n',
    });

    expect(violations(tree.path)).toEqual(["retired name: packages/providers/cloudflare/tests/shared/install/kind/zone-binding.test.ts:2"]);
  });

  test("drift: the rules bind everything but the places named; a guard that fired on those, or on current-shape code, would be switched off", () => {
    const oldShapeCode = 'import { REGISTRY } from "../migrations/registry";\nif (record.shape < 2) return fromLegacy(record);\n';
    const currentShapeCode = [
      "// An S3-compatible bucket.",
      "const SCHEMA = v.strictObject({ shape: v.literal(SITE_SHAPE), revision: REVISION });",
      "const stamped = { ...fields, shape: kind.shape, revision };",
      'type Draft<Rec> = Omit<Rec, "shape" | "revision">;',
      "interface Stamped { readonly shape?: number }",
      "const shapes = records.map((record) => record.shape);",
      "if (site.live_version === version.number) return version;",
      "const reshaped = version > 1;",
    ].join("\n");
    using tree = plantedRepository({
      "packages/demo/src/migrations/0001-rename-text.ts": oldShapeCode,
      "packages/demo/src/sites/migrations/helper.ts": oldShapeCode,
      "packages/providers/cloudflare/src/shared/database/migrations/helper.ts": oldShapeCode,
      "packages/providers/cloudflare/migrations/older.ts": oldShapeCode,
      "packages/providers/cloudflare/tests/shared/database/planted.test.ts": oldShapeCode,
      "packages/core/src/database/open.ts": oldShapeCode,
      "packages/demo/src/sites/current.ts": currentShapeCode,
      "packages/demo/tests/planted.test.ts": oldShapeCode,
      "packages/demo/README.md": oldShapeCode,
    });

    expect(violations(tree.path)).toEqual(["retired-shape word: packages/core/src/database/open.ts:2"]);
  });

  // Drift: a checkout that held two local notes failed here on their old names, every run, while a fresh clone passed.
  test("a file git is told to leave out is not read: a local note and a build folder are no part of the repository, a new file not yet added is", () => {
    const old = "const legacyTitle = record.text;\nconst bots = settings.zone_bots;\n";
    using tree = plantedRepository(
      {
        "packages/demo/src/sites/added.ts": old,
        "packages/demo/src/sites/note.ts": old,
        "packages/demo/src/built/bundle.ts": old,
        "NOTES.md": old,
        "built/page.md": old,
      },
      { excluded: ["/NOTES.md", "note.ts"], ignored: ["built/"] },
    );

    expect(violations(tree.path)).toEqual([
      "retired name: packages/demo/src/sites/added.ts:2",
      "retired-shape word: packages/demo/src/sites/added.ts:1",
    ]);
  });
});

describe("the files a guard of the tree reads", () => {
  test("a file the index still holds and the disk does not is left out, one under a folder that is a file now too: without this a guard run between a delete and its commit stops on a file that is gone", () => {
    using tree = plantedRepository({ "kept.ts": "", "docs/new page.md": "" }, { deleted: ["gone.ts", "kept.ts/under.ts"] });

    expect(repositoryFiles(tree.path)).toEqual(["docs/new page.md", "kept.ts"]);
  });

  test("a folder that is no repository and a repository with no file are each refused in plain words: a listing that came back empty would read as a tree with nothing wrong in it", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "no-repository-"));
    using empty = plantedRepository({});

    expect(() => repositoryFiles(folder.path)).toThrow(/`git ls-files .*` failed in /);
    expect(() => repositoryFiles(empty.path)).toThrow("git lists no file in");
  });
});
