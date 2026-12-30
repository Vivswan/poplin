// A whole removal against an account at the fake API, after a real install of each kind made it.
// Without these a removal could take an object that is not poplin's, leave one that is, remove the Worker while a key or the files it is the record of stay, or run on a typed name that is another install's.

import { afterAll, describe, expect, test } from "bun:test";
import fastCartesian from "fast-cartesian";
import { type Login, parseLogin } from "@poplin/core/src/auth/logins";
import { type Found, type Installer, LAST_WORDS_MS, type Reach, type Removable, type Removal, type Removed, type Token } from "@poplin/core/src/install/installer";
import * as fc from "fast-check";
import type { Place, Where } from "../../../../../src/shared/install/first/find";
import { installer } from "../../../../../src/shared/install/first/installer";
import { INSTALL_KEYS, INSTALL_OBJECTS, KEY_KINDS } from "../../../../../src/shared/install/install-objects";
import { BUDGET_ALERT } from "../../../../../src/shared/install/pieces/alerts/budget-alert";
import { CERTIFICATE_ALERT } from "../../../../../src/with-domain/pieces/alerts/certificate-alert";
import { rightFor } from "../../../../../src/with-domain/zone-plug";
import { ACCOUNT, type Account, emptyAccount, TOKEN, ZONE } from "../../support/fake-install";
import { bucketOf, ownDatabaseOf, worldOf } from "../../support/fake-reach";
import { LibsqlDriver } from "@poplin/core/src/database/libsql/driver";
import { closeFakes } from "@poplin/core/tests/database/libsql/support/fake-libsql";
import { type Store, storeOf } from "../../support/fake-store";
import { stopOf as repairStop } from "../../../../../../../cli/src/install/repair/report";
import { jsonOf } from "../../../../../../../cli/tests/commands/support/harness";
import { emptyAccount as cliAccount, runLine } from "../../../../../../../cli/tests/install/support/stand-in";
import { lineAt } from "../../support/line";

// The servers in memory each keep a file of their own, which the file that made them removes once its cases ran.
afterAll(closeFakes);

/** The provider as the CLI's stop producers take it. */
const PROVIDER = installer as Installer<unknown, unknown>;

/** The token, in the form the provider takes. */
const KEY = installer.token(TOKEN) as Token;

/** The first login of every install the tests make. */
const LOGIN = loginOf("owner@example.com");

function loginOf(text: string): Login {
  const login = parseLogin(text);
  if (!login.ok) throw new Error(`the test's login was refused: ${text}`);

  return login.value;
}

/** The two kinds of install: where each is, and what a person types to remove it. */
const KINDS = {
  domain: { where: placeOf("domain", "example.com"), confirm: "poplin.example.com" },
  "no-domain": { where: placeOf("no-domain", true), confirm: "poplin.example.workers.dev" },
} as const;

/** A dry run, and a run that removes everything once the install's address was typed. */
const DRY: Removal = { run: "dry-run", data: "remove" };

/** The row of the account's subdomain, which a removal of either kind leaves. */
const SUBDOMAIN_STAYS = "Account subdomain | stay | left in place where the account has one: it is the account's own, and its other Workers may answer under it";

/** What both kinds end with: the login, the alert, the keys, the files, the Workflow, the Worker, and the database, then the login methods, the account's subdomain, and the token, which stay. */
const SHARED = [
  "Access application | remove | poplin open paths, poplin",
  "Access policy | remove | poplin open paths policy, poplin logins",
  "Budget alert | remove | poplin: usage charges reached 1 dollar",
  "Key | remove | poplin kept key",
  "Upload key | remove | poplin upload key",
  "R2 bucket | remove | poplin-sites (files: 2, 15 B) | 2 | 15",
  "Workflow | remove | poplin-jobs",
  "Worker | remove | poplin",
  "D1 database | remove | poplin (sites: 3) | 3",
  "Login method | stay | Cloudflare, One-time PIN, and Passkeys are login methods of the account, which its other applications may use, and are left in place",
  SUBDOMAIN_STAYS,
  "Account token | stay | delete it at Cloudflare: https://dash.cloudflare.com/profile/api-tokens",
];

/** Every row of a removal of each kind, in the order removed, with what each holds where that is counted. */
const ROWS: Readonly<Record<Kind, readonly string[]>> = {
  domain: [
    "Worker route | remove | *-poplin.example.com/*, *-page.example.com/*, poplin.example.com/*",
    "DNS record | remove | *.example.com, poplin.example.com",
    "Redirect rule | remove | poplin_https",
    "Redirect ruleset | remove | poplin redirect rule",
    "WAF rule | remove | poplin_outside_pages, poplin_bots, poplin_api",
    "WAF ruleset | remove | poplin guard rules",
    "Rate rule | remove | poplin_rate",
    "Rate ruleset | remove | poplin rate rule",
    ...SHARED.slice(0, 3),
    "Certificate alert | remove | poplin: certificates of every domain of the account",
    ...SHARED.slice(3, -3),
    "Bot settings | stay | AI crawler blocking and Bot Fight Mode are zone settings and keep their values",
    ...SHARED.slice(-3),
  ],
  "no-domain": ["Forwarder | remove | poplin-sites, poplin-private", ...SHARED],
};

/** The calls each kind sends, pinned: for a dry run, and for a run, with how many of the run's remove something. */
const CALLS: Readonly<Record<Kind, { readonly dry: number; readonly run: number; readonly removals: number }>> = {
  domain: { dry: 23, run: 51, removals: 28 },
  "no-domain": { dry: 16, run: 32, removals: 16 },
};

/** The calls a dry run sends over data that was left behind, before the count of the sites a database of poplin's holds. */
const LEFT_CALLS: Readonly<Record<Kind, number>> = { domain: 18, "no-domain": 12 };

/** An account that holds nothing. */
const NOTHING = { records: 0, routes: 0, rules: 0, rulesets: 0, applications: 0, policies: 0, alerts: 0, tokens: 0, workflows: 0, workers: 0, worker: false, buckets: 0, objects: 0, databases: 0 };

/** A kind of install. */
type Kind = keyof typeof KINDS;

/** What one find and one removal left behind: what it came to and told on the way, what was found, every call the removal sent, with the ones that are no read, and each wait with its line. */
interface Outcome {
  readonly done: Removed<Where>;
  readonly found: Found<Where, Place>["state"];
  readonly calls: number;
  readonly asked: string[];
  readonly writes: string[];
  readonly said: string[];
  readonly slept: number[];
  readonly told: string[];
}

/** Read a place from one option a test wrote by hand. */
function placeOf(flag: string, value: string | true): Where {
  const read = installer.read({ flags: new Map([[flag, value]]), env: {}, work: "install" });
  if (!read.ok) throw new Error(`the test's place was refused: ${JSON.stringify(read)}`);

  return read.where;
}

/** The install under the domain whose files are in a bucket of the person's own, as its install names it, with a made-up key. */
function ownPlace(): Where {
  const flags: readonly (readonly [string, string])[] = [["domain", "example.com"], ["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"], ["region", "us-east-1"]];
  const read = installer.read({ flags: new Map(flags), env: { POPLIN_STORAGE_KEY_ID: "AKIAEXAMPLE", POPLIN_STORAGE_KEY_SECRET: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" }, work: "install" });
  if (!read.ok) throw new Error(`the test's place was refused: ${JSON.stringify(read)}`);

  return read.where;
}

/** A run that removes, with what was typed and whether the data goes too. */
function applyOf(confirmed: string | undefined, data: "remove" | "keep" = "remove"): Removal {
  return { run: "apply", confirmed, data };
}

/**
 * An account an install of the kind was made in, whose bucket holds two files and whose database three sites.
 *
 * @param named - the name the install made the account's subdomain under, on an account that had none; left out, the account had its subdomain
 */
async function installedAccount(kind: Kind, changes: Partial<Account> = {}, named?: string, place: Where = KINDS[kind].where): Promise<Account> {
  const account: Account = { ...emptyAccount(), bindings: [], noWorker: true, ...(named === undefined ? {} : { subdomain: undefined }) };
  const where: Where = { ...place, subdomain: named === undefined ? undefined : { value: named, from: "line" } };
  const world = await worldOf(account, bucketOf(where));
  const found = await installer.find(KEY, where, world.reach, "install");
  if (found.state !== "none") throw new Error(`the test's install could not start: ${found.state}`);

  const made = await installer.install(found, where, LOGIN, "apply", world.reach, () => undefined);
  if (!made.ok || !made.ready) throw new Error(`the test's install was not made: ${JSON.stringify(made)}`);

  const objects = place.storage.kind === "r2" ? [{ key: "a/index.html", size: 10 }, { key: "b.css", size: 5 }] : [];

  return Object.assign(account, { objects, sites: 3 }, changes);
}

/** What a removal can start from; a test that finds anything else has made a mistake. */
function removable(found: Found<Where, Place>): Removable<Place> {
  if (found.state !== "whole" && found.state !== "started" && found.state !== "leftover" && found.state !== "none") throw new Error(`nothing to remove: ${found.state}`);

  return found;
}

function shown(done: Removed<Where>): string[] {
  if (!done.ok) return [`not run: ${done.why}`];

  return done.rows.map((row) => {
    const held = [row.count, row.bytes].filter((amount) => amount !== undefined);

    return [row.object, row.state, row.detail, ...held].join(" | ");
  });
}

/** The rows that leave a removal not done, and the ones that stay for a permission or for a hand, as `object | state`. */
function undoneRows(done: Removed<Where>): string[] {
  return done.ok ? done.rows.filter((row) => ["block", "fail", "not-run"].includes(row.state) || row.right !== undefined || row.byHand === true).map((row) => `${row.object} | ${row.state}`) : [];
}

/** The names of the bindings the install's Worker holds. */
function bindingNames(account: Account): string[] {
  return account.bindings.map((binding) => String(binding.name));
}

/** Find, then change the account, then remove: a call set to be refused meets the removal's own look alone, the look before it having answered. */
async function removedBehind(account: Account, change: Partial<Account>, removal: Removal): Promise<Removed<Where>> {
  delete account.refuse;
  delete account.refuseAs;
  const world = await worldOf(account);
  const found = await installer.find(KEY, KINDS.domain.where, world.reach, "remove");
  Object.assign(account, change);

  return installer.remove(removable(found), KINDS.domain.where, removal, world.reach, () => undefined);
}

/** Find, then remove, in one stand-in world. A question to the database is a read sent as a POST. */
async function removed(account: Account, kind: Kind, removal: Removal, where: Where = KINDS[kind].where): Promise<Outcome> {
  const world = await worldOf(account);
  const found = await installer.find(KEY, where, world.reach, "remove");
  const sought = world.asked.length;
  const said: string[] = [];
  const done = await installer.remove(removable(found), where, removal, world.reach, (row) => said.push(`${row.object} | ${row.state}`));
  const sent = world.asked.slice(sought);
  const writes = sent.filter((entry) => entry.method !== "GET" && !entry.path.endsWith("/query")).map((entry) => `${entry.method} ${entry.path}`);

  return { done, found: found.state, calls: sent.length, asked: world.asked.map((entry) => `${entry.method} ${entry.path}`), writes, said, slept: world.slept, told: world.told };
}

/** What the row of a bucket of the person's own says: the folders to remove by hand, since a removal touches nothing of theirs, or that the install has none; a dry run says the run will ask it. */
const OWN_LEFT = {
  planned:
    "your own bucket will be left as it is; once the run is through, remove the install's files yourself: its folders under that one (folder0000000001, folder0000000002, folder0000000003); " +
    "an adopted folder may hold others' folders of the same shape, which are not the install's",
  gone:
    "your own bucket is left as it is; the install's files are its folders under that one (folder0000000001, folder0000000002, folder0000000003): remove those folders yourself; " +
    "an adopted folder may hold others' folders of the same shape, which are not the install's",
  plannedNone: "your own bucket will be left as it is; the install has no folder under that one",
  goneNone: "your own bucket is left as it is; the install has no folder under that one",
} as const;

/**
 * The rows of a removal of an install under the domain whose files are in a bucket of the person's own: the domain's rows, with no bucket of poplin's and no upload key, and the person's bucket after the Worker,
 * the database counting the sites it has.
 */
function ownRows(left: keyof typeof OWN_LEFT, sites = 3): string[] {
  return ROWS.domain.flatMap((row) => {
    if (row.startsWith("Worker |")) return [row, `Bucket | stay | my-bucket at s3.example.com, under poplin/: ${OWN_LEFT[left]}`];
    if (row.startsWith("D1 database |")) return [row.replace("(sites: 3) | 3", `(sites: ${sites}) | ${sites}`)];

    return row.startsWith("Upload key") || row.startsWith("R2 bucket") ? [] : [row];
  });
}

// Drift: the bucket is the person's, with their other data beside the folder. A removal that listed it with the token, emptied it, or deleted it would need a right the install never asked for, or take what is not poplin's.
test("a removal of an install whose files are in a bucket of the person's own leaves the bucket as it is, names the folders to clear by hand or that it has none, removes no upload key, and sends nothing to the storage API", async () => {
  const account = await installedAccount("domain", {}, undefined, ownPlace());
  const dry = await removed(account, "domain", DRY);
  const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));

  expect([shown(dry.done), shown(run.done), run.done.ok && run.done.ready]).toEqual([ownRows("planned"), ownRows("gone"), true]);
  expect([dry.writes, [...dry.asked, ...run.asked].filter((call) => call.includes("/r2/")), left(account)]).toEqual([[], [], { ...NOTHING }]);

  const bare = await installedAccount("domain", { sites: 0 }, undefined, ownPlace());
  const bareDry = await removed(bare, "domain", DRY);
  const bareRun = await removed(bare, "domain", applyOf(KINDS.domain.confirm));

  expect([shown(bareDry.done), shown(bareRun.done), bareRun.done.ok && bareRun.done.ready, left(bare)]).toEqual([ownRows("plannedNone", 0), ownRows("goneNone", 0), true, { ...NOTHING }]);
});

/** Seed the database of an install with rows of the real schema: sites, each by its 12-character id and its 16-character folder, pending uploads by their folders, and removed sites' leftovers by theirs. */
async function seeded(store: Store, rows: { readonly sites?: readonly (readonly [string, string])[]; readonly pending?: readonly string[]; readonly leftovers?: readonly string[] }): Promise<void> {
  const owner = "owner@example.com";
  for (const [id, folder] of rows.sites ?? []) {
    await store.call("INSERT INTO sites (id, name, folder, access, search_engines, live_version, next_version, owner, created_at, updated_at) VALUES (?1, ?1, ?2, 'private', 0, 1, 2, ?3, 0, 0)", [id, folder, owner]);
  }

  for (const [nth, folder] of (rows.pending ?? []).entries()) {
    await store.call("INSERT INTO uploads (id, folder, number, owner, plan, manifest, bytes, files, created_at) VALUES (?1, ?2, 1, ?3, '{}', '{}', 0, 1, 0)", [`upload${String(nth + 1).padStart(10, "0")}`, folder, owner]);
  }

  for (const folder of rows.leftovers ?? []) await store.call("INSERT INTO leftovers (folder) VALUES (?1)", [folder]);
}

/** An install under the domain whose files are in a bucket of the person's own, and whose database is the real schema, seeded with the rows given. */
async function ownInstallOver(rows: Parameters<typeof seeded>[1]): Promise<Account> {
  const store = await storeOf(LOGIN);
  await seeded(store, rows);
  const account = await installedAccount("domain", {}, undefined, ownPlace());
  account.store = store;

  return account;
}

// Drift: a site's id and its folder are two names of the real schema, and the folder is where its files are: an instruction that named the ids sent a hand to folders that are not there, beside the files left behind.
// The folders of a pending upload and of a removed site are the install's too, and the schema records both until their files are gone.
test("the own bucket's instruction names the folders the real schema records: a site's folder, not its id, and the folders of a pending upload and of a removed site, read before the database goes", async () => {
  const account = await ownInstallOver({ sites: [["site00000001", "folder0000000001"]], pending: ["pending000000001"], leftovers: ["removed000000001"] });
  const dry = await removed(account, "domain", DRY);
  const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));
  const folders = (left: keyof typeof OWN_LEFT): string =>
    `Bucket | stay | my-bucket at s3.example.com, under poplin/: ${OWN_LEFT[left].replace("(folder0000000001, folder0000000002, folder0000000003)", "(folder0000000001, pending000000001, removed000000001)")}`;
  const bucket = (done: Removed<Where>): string[] => shown(done).filter((row) => row.startsWith("Bucket |"));

  expect([bucket(dry.done), bucket(run.done), run.done.ok && run.done.ready, left(account)]).toEqual([[folders("planned")], [folders("gone")], true, NOTHING]);
  expect([...shown(dry.done), ...shown(run.done)].some((row) => row.includes("site00000001"))).toBe(false);
});

// Drift: a dry run of a removal whose keys the token could not see said the Worker would not run, and in the same breath told the person to remove the folders once the run was through: the run leaves the Worker as
// the keys' record, and the files stay with it; a person who followed the preview deleted files a living Worker serves.
test("a dry run that keeps the Worker as the keys' record says the own bucket's files stay with it, and names no folder to remove, as the run after it says", async () => {
  const account = await installedAccount("domain", { tokensUnseen: true }, undefined, ownPlace());
  const dry = await removed(account, "domain", DRY);
  const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));
  const bucket = (done: Removed<Where>): string[] => shown(done).filter((row) => row.startsWith("Bucket |"));
  const named = "Bucket | stay | my-bucket at s3.example.com, under poplin/: your own bucket ";

  expect([bucket(dry.done), bucket(run.done), undoneRows(dry.done).includes("Worker | not-run"), undoneRows(run.done).includes("Worker | not-run")]).toEqual([
    [`${named}will be left as it is, the install's files with it`],
    [`${named}is left as it is, the install's files with it`],
    true,
    true,
  ]);
});

// Drift: the database is the only record of which folders of the person's bucket are the install's. A run that read none and went on deleted the record, and said done over an instruction that named nothing.
// The inventory is a list the run goes by, so it stops the run as any list does: an answer that is no list and no denial stops it before anything goes, and a denial holds the record.
test("a database that did not answer for the install's folders stops the removal with nothing changed; one that refused them is held as their record with the Worker, the bucket's row saying why; the run after each finishes", async () => {
  const unanswered = await ownInstallOver({ sites: [["site00000001", "folder0000000001"]] });
  Object.assign(unanswered, { refuse: `POST /accounts/${ACCOUNT}/d1/database/*`, refuseAs: { status: 400, code: 7500 }, refuseTimes: 1 });
  const before = left(unanswered);
  const stopped = await removed(unanswered, "domain", applyOf(KINDS.domain.confirm));

  expect([stopped.done, left(unanswered)]).toEqual([{ ok: false, why: "unreachable", words: "Cloudflare gave no valid response. Nothing changed." }, before]);

  // A token without the right to read the database: the row blocks for it, and the removal names the right to add.
  const denied = await ownInstallOver({ sites: [["site00000001", "folder0000000001"]] });
  Object.assign(denied, { refuse: `POST /accounts/${ACCOUNT}/d1/database/*`, refuseTimes: 1 });
  const held = await removed(denied, "domain", applyOf(KINDS.domain.confirm));
  const lead = "my-bucket at s3.example.com, under poplin/: the install's folders under that one could not be read from the database that records them:";

  expect([undoneRows(held.done), shown(held.done).filter((row) => row.startsWith("Bucket |")), held.done.ok && held.done.blocked.map((block) => ("right" in block ? block.right : block.what)), left(denied)]).toEqual([
    ["Bucket | block", "Worker | not-run", "D1 database | not-run"],
    [`Bucket | block | ${lead} the account token lacks ${rightFor("D1 database")}`],
    [rightFor("D1 database")],
    { ...NOTHING, worker: true, databases: 1 },
  ]);

  // A database the Worker binds whose tables are somebody else's recorded nothing the run can read: the record is held, with the reason.
  const foreign = await installedAccount("domain", { tables: ["invoices"] }, undefined, ownPlace());
  const strange = await removed(foreign, "domain", applyOf(KINDS.domain.confirm));

  expect([undoneRows(strange.done), shown(strange.done).filter((row) => row.startsWith("Bucket |")), strange.done.ok && strange.done.ready]).toEqual([
    ["Bucket | fail", "Worker | not-run", "D1 database | not-run"],
    [`Bucket | fail | ${lead} the database the Worker binds holds tables that are not poplin's`],
    false,
  ]);

  for (const account of [unanswered, denied]) {
    const again = await removed(account, "domain", applyOf(KINDS.domain.confirm));

    expect([again.done.ok && again.done.ready, shown(again.done).some((row) => row.includes("(folder0000000001)")), left(account)]).toEqual([true, true, NOTHING]);
  }

  // A database no Worker ever opened holds no table of poplin's and recorded no folder: nothing is held, and the row says there is none.
  const bare = await installedAccount("domain", { sites: undefined }, undefined, ownPlace());
  const none = await removed(bare, "domain", applyOf(KINDS.domain.confirm));

  expect([none.done.ok && none.done.ready, shown(none.done).filter((row) => row.startsWith("Bucket |")), left(bare)]).toEqual([true, [`Bucket | stay | my-bucket at s3.example.com, under poplin/: ${OWN_LEFT.goneNone}`], NOTHING]);
});

// Drift: the Worker reads its files until it is gone. A removal whose Worker stayed once told the person to remove the folders the Worker still serves from.
test("a removal of an install whose files are in a bucket of the person's own that could not remove the Worker says the files stay with the bucket, and names no folder to remove", async () => {
  const account = await installedAccount("domain", { refuse: `DELETE /accounts/${ACCOUNT}/workers/scripts/poplin`, refuseAs: { status: 400, code: 7000 } }, undefined, ownPlace());
  const stopped = await removed(account, "domain", applyOf(KINDS.domain.confirm));

  expect([shown(stopped.done).filter((row) => row.startsWith("Bucket") || row.startsWith("Worker |")), stopped.done.ok && stopped.done.ready]).toEqual([
    ["Worker | fail | refused with status 400 and codes 7000", "Bucket | stay | my-bucket at s3.example.com, under poplin/: your own bucket is left as it is, the install's files with it"],
    false,
  ]);
});

/** The resources a removal takes or leaves, as `left` counts them: the ones a listing that was not answered must leave alone. */
const RESOURCES = ["worker", "databases", "buckets", "objects", "tokens", "workflows"] as const;

/** What of the install stands in an account, by resource. */
type Standing = Readonly<Record<(typeof RESOURCES)[number], number | boolean>>;

/** Only the resources the table reads, of what an account holds. */
function standing(account: Account): Standing {
  const all = left(account);

  return { worker: all.worker ?? false, databases: all.databases ?? 0, buckets: all.buckets ?? 0, objects: all.objects ?? 0, tokens: all.tokens ?? 0, workflows: all.workflows ?? 0 };
}

/** A database of poplin's name, and the install's own key, as an account left without a Worker holds them. */
const [DATABASE, KEPT_KEY] = [
  { uuid: "database-9", name: "poplin" },
  { id: "token-kept", name: "poplin kept key", status: "active" },
];

/** What stands in each account a removal starts from, and what its run leaves by what the bucket listing answered. */
const REMOVALS: readonly {
  readonly scenario: string;
  readonly account: () => Promise<Account>;
  readonly confirm: string;
  readonly before: Standing;
  readonly taken: Standing;
  readonly denied: Came;
}[] = [
  {
    scenario: "a whole install on the bucket poplin made",
    account: () => installedAccount("domain"),
    confirm: KINDS.domain.confirm,
    before: { worker: true, databases: 1, buckets: 1, objects: 2, tokens: 2, workflows: 1 },
    taken: { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 },
    // The Worker says the files are in the bucket: a denied list blocks the bucket's row, the Worker stays as its record with the database behind it, and the rest goes.
    denied: { outcome: { ready: false }, after: { worker: true, databases: 1, buckets: 1, objects: 2, tokens: 0, workflows: 0 } },
  },
  {
    scenario: "a bucket of poplin's name with files and a database, and no Worker",
    account: async () => ({ ...emptyAccount(), bindings: [], noWorker: true, buckets: [{ name: "poplin-sites" }], objects: [{ key: "notes.txt", size: 3 }], databases: [DATABASE], tokens: [KEPT_KEY] }),
    confirm: "poplin-sites",
    before: { worker: false, databases: 1, buckets: 1, objects: 1, tokens: 1, workflows: 0 },
    taken: { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 },
    // With no Worker, the typed bucket's name is the word of a plan that saw the bucket; the run's own look, denied the list, plans the database alone and asks its name, so the word is refused before anything goes.
    denied: { outcome: { ok: false, why: "not_confirmed" }, after: { worker: false, databases: 1, buckets: 1, objects: 1, tokens: 1, workflows: 0 } },
  },
  {
    scenario: "a database and a Workflow of poplin's names, with no Worker and no bucket",
    account: async () => ({ ...emptyAccount(), bindings: [], noWorker: true, databases: [DATABASE], workflows: [{ name: "poplin-jobs", script_name: "poplin", script_deleted: true }], tokens: [KEPT_KEY] }),
    // No bucket goes, so the plan asks the database's name.
    confirm: "poplin",
    before: { worker: false, databases: 1, buckets: 0, objects: 0, tokens: 1, workflows: 1 },
    taken: { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 },
    denied: { outcome: { ready: true }, after: { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 } },
  },
];

/** What each removal of the table comes to: whether it ended, and what stands after. */
interface Came {
  readonly outcome: { readonly ready: boolean } | { readonly ok: false; readonly why: string };
  readonly after: Standing;
}

/** What the bucket listing answers the removal, after the look went through, and what the removal then comes to. */
const LISTINGS: readonly { readonly answer: string; readonly refuseAs: { readonly status: number; readonly code: number } | undefined; readonly came: (row: (typeof REMOVALS)[number]) => Came }[] = [
  { answer: "answers", refuseAs: undefined, came: (row) => ({ outcome: { ready: true }, after: row.taken }) },
  { answer: "is denied", refuseAs: { status: 403, code: 10_000 }, came: (row) => row.denied },
  { answer: "fails with 503", refuseAs: { status: 503, code: 10_000 }, came: (row) => ({ outcome: { ok: false, why: "unreachable" }, after: row.before }) },
  { answer: "times out with 408", refuseAs: { status: 408, code: 10_000 }, came: (row) => ({ outcome: { ok: false, why: "unreachable" }, after: row.before }) },
];

// Drift: an own-bucket install's Worker once went before its storage, so a removal that stopped at the Workflow left an account
// with no Worker, a stranger's bucket of poplin's name, and a stranger's token of the upload key's name: the retry took both as the install's.
// The Worker goes last of what it is the record of, and with it gone the typed confirmation names what the retry takes: the bucket, its objects, and the upload key's token; nothing of the three without it, and --keep-data keeps the bucket and its objects.
test("an own-bucket install beside a stranger's poplin-sites bucket and upload key: a removal stopped at the Workflow leaves them, and the retry takes them only under the typed poplin-sites confirmation, the bucket kept with --keep-data", async () => {
  const stranger = { id: "token-stranger", name: "poplin upload key", status: "active" };
  const strangers = { buckets: [{ name: "poplin-sites" }], objects: [{ key: "photos/album.jpg", size: 9 }], tokens: [stranger] };
  const account = await installedAccount("domain", strangers, undefined, ownPlace());
  account.tokens.push(...(await installedAccount("domain", {}, undefined, ownPlace())).tokens.filter((token) => token.name === "poplin kept key"));
  Object.assign(account, { refuse: `DELETE /accounts/${ACCOUNT}/workflows/poplin-jobs`, refuseAs: { status: 400, code: 7000 } });
  const stopped = await removed(account, "domain", applyOf(KINDS.domain.confirm));
  const afterStop = standing(account);
  delete account.refuse;
  const dry = await removed(account, "domain", DRY);
  const wrong = await removed(account, "domain", applyOf(`poplin@${ACCOUNT}`));
  const untouched = standing(account);
  const kept = await removed(account, "domain", applyOf("poplin-sites", "keep"));
  const afterKept = standing(account);
  const taken = await removed(account, "domain", applyOf("poplin-sites"));

  expect([stopped.done.ok && stopped.done.ready, afterStop, dry.found, wrong.done.ok ? "ran" : wrong.done.why, untouched]).toEqual([
    false,
    { worker: false, databases: 0, buckets: 1, objects: 1, tokens: 1, workflows: 1 },
    "leftover",
    "not_confirmed",
    { worker: false, databases: 0, buckets: 1, objects: 1, tokens: 1, workflows: 1 },
  ]);
  expect([kept.done.ok && kept.done.ready, afterKept, taken.done.ok && taken.done.ready, standing(account)]).toEqual([
    true,
    { worker: false, databases: 0, buckets: 1, objects: 1, tokens: 0, workflows: 0 },
    true,
    { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 },
  ]);
});

// Drift: a removal that started on a bucket list Cloudflare did not answer deleted the database around a bucket of files, once reporting done, once not ready; a 408 was read as a denial and did the same.
// Every list goes before the first deletion: one not answered stops the run with nothing changed, one denied leaves its own kind's row, and the rest goes. Each resource is read back, so no listing regression hides behind the one row a test reads.
for (const [row, { answer, refuseAs, came }] of fastCartesian([REMOVALS, LISTINGS])) {
  test(`${row.scenario}, where the bucket listing ${answer} during the removal: what goes and what stays, with whether the run is done`, async () => {
    const account = await row.account();
    const was = standing(account);
    const done = await removedBehind(account, refuseAs === undefined ? {} : { refuse: `GET /accounts/${ACCOUNT}/r2/buckets`, refuseAs }, applyOf(row.confirm));
    const outcome: Came["outcome"] = done.ok ? { ready: done.ready } : { ok: false, why: done.why };

    expect<unknown>({ was, outcome, after: standing(account) }).toEqual({ was: row.before, ...came(row) });
  });
}

/** The whole install's standing before a removal of the table below, as `left` counts it. */
const WHOLE_LEFT = { ...NOTHING, records: 2, routes: 3, rules: 5, rulesets: 3, applications: 2, policies: 2, alerts: 2, tokens: 2, workflows: 1, worker: true, buckets: 1, objects: 2, databases: 1 };

/** What a listing the token may not read leaves of the bucket poplin made: its row blocked, and the Worker standing as its record with the database behind it. */
const FILES_HELD = { undone: ["R2 bucket | block", "Worker | not-run", "D1 database | not-run"], ready: false, stays: { buckets: 1, objects: 2, worker: true, databases: 1 } };

/** Each listing the look makes on a whole install under a domain, by the call that answers it, and what a run whose token may not read it comes to: the rows that did not go through or stay for the permission, whether the run is done, what stands. */
const LISTS: readonly { readonly list: string; readonly call: string | undefined; readonly change?: Partial<Account>; readonly undone: readonly string[]; readonly ready: boolean; readonly stays: Partial<typeof WHOLE_LEFT> }[] = [
  { list: "the Worker routes", call: `GET /zones/${ZONE}/workers/routes*`, undone: ["Worker route | block"], ready: false, stays: { routes: 3 } },
  { list: "the DNS records", call: `GET /zones/${ZONE}/dns_records*`, undone: ["DNS record | block"], ready: false, stays: { records: 2 } },
  { list: "the redirect rules", call: `GET /zones/${ZONE}/rulesets/phases/http_request_dynamic_redirect/entrypoint`, undone: ["Redirect rule | stay"], ready: true, stays: { rules: 1, rulesets: 1 } },
  { list: "the WAF rules", call: `GET /zones/${ZONE}/rulesets/phases/http_request_firewall_custom/entrypoint`, undone: ["WAF rule | stay"], ready: true, stays: { rules: 3, rulesets: 1 } },
  { list: "the rate rules", call: `GET /zones/${ZONE}/rulesets/phases/http_ratelimit/entrypoint`, undone: ["Rate rule | stay"], ready: true, stays: { rules: 1, rulesets: 1 } },
  { list: "the Access applications", call: `GET /accounts/${ACCOUNT}/access/apps*`, undone: ["Access application | block", "Access policy | not-run"], ready: false, stays: { applications: 2, policies: 2 } },
  { list: "the Access policies", call: `GET /accounts/${ACCOUNT}/access/policies*`, undone: ["Access policy | block"], ready: false, stays: { policies: 2 } },
  { list: "the alerts", call: `GET /accounts/${ACCOUNT}/alerting/v3/policies`, undone: ["Budget alert | stay", "Certificate alert | stay"], ready: true, stays: { alerts: 2 } },
  { list: "the account's tokens", call: `GET /accounts/${ACCOUNT}/tokens`, undone: ["Key | block", "Upload key | block", "Worker | not-run", "D1 database | not-run"], ready: false, stays: { tokens: 2, worker: true, databases: 1 } },
  { list: "the buckets", call: `GET /accounts/${ACCOUNT}/r2/buckets`, ...FILES_HELD },
  { list: "the bucket's objects", call: `GET /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects`, ...FILES_HELD },
  { list: "the Workflows", call: `GET /accounts/${ACCOUNT}/workflows*`, undone: ["Workflow | block"], ready: false, stays: { workflows: 1 } },
  { list: "the databases", call: `GET /accounts/${ACCOUNT}/d1/database*`, undone: ["D1 database | block"], ready: false, stays: { databases: 1 } },
  {
    list: "the account's tokens, a page that shows none of the install's keys",
    call: undefined,
    change: { tokensUnseen: true },
    undone: ["Key | stay", "Upload key | stay", "Worker | not-run", "D1 database | not-run"],
    ready: false,
    stays: { tokens: 2, worker: true, databases: 1 },
  },
];

// Drift: the Access applications' list, denied, once left both Access rows out and reported the run done with the applications and the policies standing; a bucket list answered 503 was once read as a denial.
// Every listing the look makes, denied and unanswered: a denied one leaves its own kind's row, the Worker where a key's or the files' row stayed, and nothing else; an unanswered one stops the run with nothing changed. Each resource is read back.
for (const { list, call, change, undone, ready, stays } of LISTS) {
  test(`a whole install under a domain whose token may not list ${list}: that kind's row says so, the rest goes, the Worker stays where the keys or the files did, and the run is done where only a permission is missing`, async () => {
    const account = await installedAccount("domain");
    const done = await removedBehind(account, change ?? { refuse: call }, applyOf(KINDS.domain.confirm));

    expect<unknown[]>([undoneRows(done), done.ok && done.ready, left(account)]).toEqual([undone, ready, { ...NOTHING, ...stays }]);
  });

  if (call === undefined) continue;

  test(`a whole install under a domain whose listing of ${list} Cloudflare does not answer: the removal stops before anything goes, and nothing changed`, async () => {
    const account = await installedAccount("domain");
    const done = await removedBehind(account, { refuse: call, refuseAs: { status: 503, code: 10_000 } }, applyOf(KINDS.domain.confirm));

    expect([done.ok ? "ran" : done.why, left(account)]).toEqual(["unreachable", WHOLE_LEFT]);
  });
}

/** An account with no Worker that holds what an install left: the bucket poplin made with a file, a database of poplin's name, and a token of the upload key's name. */
function leftoverAccount(): Account {
  return {
    ...emptyAccount(),
    bindings: [],
    noWorker: true,
    buckets: [{ name: "poplin-sites" }],
    objects: [{ key: "photos/album.jpg", size: 9 }],
    databases: [DATABASE],
    tokens: [{ id: "token-upload", name: "poplin upload key", status: "active" }],
  };
}

/** What stands in such an account before anything goes. */
const LEFTOVER_STANDS: Standing = { worker: false, databases: 1, buckets: 1, objects: 1, tokens: 1, workflows: 0 };

// Drift: a dry run whose look was denied the bucket list planned the database alone and asked its word; the run after it, its look answered, took the bucket, its file, and the upload key under that word, and with --keep-data the key.
// The word is the plan's: the dry run shows the word its rows ask, a run reads the word off the rows it is about to run, and a word of another plan is refused before anything goes.
test.each([
  ["removed", "remove", "poplin", { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 }],
  ["kept", "keep", undefined, { worker: false, databases: 1, buckets: 1, objects: 1, tokens: 0, workflows: 0 }],
] as const)(
  "a leftover bucket, database, and upload key, the bucket list denied through the dry run: the dry run asks the word of the plan it saw, the run refuses that word against its own plan and changes nothing, and the bucket's name goes through, the data %s",
  async (_data, data, asked, after) => {
    const [denied, control] = [leftoverAccount(), leftoverAccount()];
    // The look before the dry run and the dry run's own look are denied the list; the run's look, after them, reads the bucket.
    const dry = await removed(Object.assign(denied, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets`, refuseTimes: 2 }), "domain", { run: "dry-run", data });
    const wrong = await removed(denied, "domain", applyOf(dry.done.ok ? dry.done.confirm : undefined, data));
    const untouched = standing(denied);
    const right = await removed(denied, "domain", applyOf("poplin-sites", data));
    const seen = await removed(control, "domain", { run: "dry-run", data });
    const went = await removed(control, "domain", applyOf(seen.done.ok ? seen.done.confirm : undefined, data));

    expect([dry.found, dry.done.ok && dry.done.confirm, wrong.done.ok ? "ran" : wrong.done.why, untouched, right.done.ok && right.done.ready, standing(denied)]).toEqual(["leftover", asked, "not_confirmed", LEFTOVER_STANDS, true, after]);
    expect([seen.found, seen.done.ok && seen.done.confirm, went.done.ok && went.done.ready, standing(control)]).toEqual(["leftover", "poplin-sites", true, after]);
  },
);

// Drift: a word of one plan was taken by another that asked for none: the dry run saw the bucket and asked its name; the run's look, denied the list, planned the kept key and the Workflow alone and took the word for them.
test("a leftover bucket with a file, both keys, and a Workflow, the bucket list denied in the run's look alone: the dry run's word is refused by a plan that asks for none, and nothing goes; both looks answered, everything goes", async () => {
  const accountOf = (): Account => ({ ...leftoverAccount(), databases: [], workflows: [{ name: "poplin-jobs", script_name: "poplin", script_deleted: true }], tokens: [KEPT_KEY, { id: "token-upload", name: "poplin upload key", status: "active" }] });
  const [stale, control] = [accountOf(), accountOf()];
  const dry = await removed(stale, "domain", DRY);
  const before = left(stale);
  const refused = await removedBehind(stale, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets` }, applyOf(dry.done.ok ? dry.done.confirm : undefined));
  const went = await removedBehind(control, {}, applyOf("poplin-sites"));

  expect([dry.done.ok && dry.done.confirm, refused.ok ? "ran" : [refused.why, refused.words], left(stale), went.ok && went.ready, left(control)]).toEqual([
    "poplin-sites",
    ["not_confirmed", "The confirmation does not match: this plan asks for none. Nothing changed."],
    before,
    true,
    NOTHING,
  ]);
});

// Drift: a plan that takes nothing a name vouches for asked for the Worker's name all the same, which an agent with no Worker left could only invent.
test("a leftover Workflow and route, with no Worker, bucket, or database: the dry run asks for no word, and a run given none removes both", async () => {
  const account: Account = { ...emptyAccount(), bindings: [], noWorker: true, workflows: [{ name: "poplin-jobs", script_name: "poplin", script_deleted: true }], routes: [{ id: "route-1", pattern: "poplin.example.com/*", script: "poplin" }] };
  const dry = await removed(account, "domain", DRY);
  const run = await removed(account, "domain", applyOf(undefined));

  expect([dry.found, dry.done.ok && dry.done.confirm, run.done.ok && run.done.ready, left(account)]).toEqual(["none", undefined, true, NOTHING]);
});

// Drift: with the Worker gone, the bucket poplin made is what says a token of the upload key's name is the install's. A removal that took the bucket around a key it could not remove left the key for a hand, with nothing to vouch for it on the run after.
test("a leftover bucket with a file, a database, and an upload key, whose token Cloudflare refuses to delete once: the bucket and the database stay as the key's record, the rows say so, and the run after it removes all three", async () => {
  const account = Object.assign(leftoverAccount(), { refuse: `DELETE /accounts/${ACCOUNT}/tokens/*`, refuseTimes: 1 });
  const stopped = await removed(account, "domain", applyOf("poplin-sites"));
  const bucket = "R2 bucket | not-run | poplin-sites (matched by its name alone): a key could not be removed: the bucket stays as the record that it is this install's, and the run after it removes them together";
  const database = "D1 database | not-run | poplin (matched by its name alone): the bucket must be removed first";

  expect([undoneRows(stopped.done), shown(stopped.done).filter((row) => row.startsWith("R2 bucket") || row.startsWith("D1 database")), stopped.done.ok && stopped.done.ready, standing(account)]).toEqual([
    ["Upload key | block", "R2 bucket | not-run", "D1 database | not-run"],
    [bucket, database],
    false,
    LEFTOVER_STANDS,
  ]);

  const again = await removed(account, "domain", applyOf("poplin-sites"));

  expect([again.found, again.done.ok && again.done.ready, standing(account)]).toEqual(["leftover", true, { worker: false, databases: 0, buckets: 0, objects: 0, tokens: 0, workflows: 0 }]);
});

// Drift: a run that keeps the data once told the person to remove the install's folders all the same; then it named none, and the removal after it, of the database, left nothing to name them by.
// The row says what --keep-data keeps and names the folders, this being the last run that can; the repair's look after it sends the person to an install that names no storage, since no record establishes one.
test("a removal of an install whose files are in a bucket of the person's own that keeps the data names the folders it keeps; the leftover removal after it goes through, and the repair's look before that names an install with no storage", async () => {
  const account = await installedAccount("domain", {}, undefined, ownPlace());
  const kept = await removed(account, "domain", applyOf(KINDS.domain.confirm, "keep"));
  const row =
    "Bucket | keep | my-bucket at s3.example.com, under poplin/: your own bucket is left as it is, the install's files with it; its folders under that one (folder0000000001, folder0000000002, folder0000000003); " +
    "an adopted folder may hold others' folders of the same shape, which are not the install's";

  expect([shown(kept.done).filter((line) => line.startsWith("Bucket")), kept.done.ok && kept.done.ready, standing(account).databases]).toEqual([[row], true, 1]);

  const world = await worldOf(account);
  const found = await installer.find(KEY, KINDS.domain.where, world.reach, "repair");
  const stop = found.state === "leftover" ? repairStop(found, lineAt(PROVIDER, KINDS.domain.where, { dryRun: true })) : undefined;
  const reuse = "npx poplin install cloudflare --domain example.com --dry-run";

  const sentence = `To reuse them: ${reuse.replace(" --dry-run", "")} --adopt --dry-run, with the storage and database options the install had (none for the provider's own storage and database: clear any such variable left in the environment)`;

  expect([found.state, stop !== undefined && "next" in stop ? stop.next.command : undefined, stop !== undefined && "words" in stop && stop.words.endsWith(sentence)]).toEqual(["leftover", reuse, true]);

  const again = await removed(account, "domain", applyOf("poplin"));

  expect([again.found, again.done.ok && again.done.ready, standing(account).databases]).toEqual(["leftover", true, 0]);
});

// Drift: with --keep-data the folders are read too, so a database that refuses them holds the record as it does for a run that removes them; a keep path that swallowed the refusal would name no folder and say nothing.
test("a removal that keeps the data of an own-bucket install whose database refuses the folders' read for a right blocks the bucket's row and holds the Worker; the run after, with the right, names the folders and finishes", async () => {
  const denied = await ownInstallOver({ sites: [["site00000001", "folder0000000001"]] });
  Object.assign(denied, { refuse: `POST /accounts/${ACCOUNT}/d1/database/*`, refuseTimes: 1 });
  const held = await removed(denied, "domain", applyOf(KINDS.domain.confirm, "keep"));
  const lead = "my-bucket at s3.example.com, under poplin/: the install's folders under that one could not be read from the database that records them:";

  // The database is kept by choice, so its row is no `not-run`: the Worker alone waits on the bucket's row.
  expect([undoneRows(held.done), shown(held.done).filter((row) => row.startsWith("Bucket |")), left(denied).worker]).toEqual([
    ["Bucket | block", "Worker | not-run"],
    [`Bucket | block | ${lead} the account token lacks ${rightFor("D1 database")}`],
    true,
  ]);

  const again = await removed(denied, "domain", applyOf(KINDS.domain.confirm, "keep"));
  const kept =
    "Bucket | keep | my-bucket at s3.example.com, under poplin/: your own bucket is left as it is, the install's files with it; its folders under that one (folder0000000001); " +
    "an adopted folder may hold others' folders of the same shape, which are not the install's";

  expect([shown(again.done).filter((row) => row.startsWith("Bucket |")), again.done.ok && again.done.ready, left(denied)]).toEqual([[kept], true, { ...NOTHING, databases: 1 }]);
});

// Drift: no upload key is made for a bucket of the person's own, so a token of that name in the account is somebody else's; a removal that went by the name alone would delete it.
test("a removal of an install whose files are in a bucket of the person's own leaves a token named like an upload key alone, and removes the install's own key", async () => {
  const stranger = { id: "token-stranger", name: "poplin upload key", status: "active" };
  const account = await installedAccount("domain", {}, undefined, ownPlace());
  account.tokens.push(stranger);
  const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));

  expect([shown(run.done).filter((row) => /^(Key|Upload key) \|/.test(row)), run.done.ok && run.done.ready, account.tokens]).toEqual([["Key | remove | poplin kept key"], true, [stranger]]);
});

// Drift: a removal that lost Cloudflare half-way leaves no Worker to say where the files were. The run after it once read the account as an install on the bucket poplin makes, and deleted a token of the upload key's name that no install of this kind made.
// Such an account is one with R2 switched off, as a rule: a listing of the buckets it refuses says only that none is read, and must not block the run after.
test("a removal of an install whose files are in a bucket of the person's own that lost Cloudflare at the Workflow is finished by the run after it, with R2 off, which leaves a token named like an upload key alone and says why", async () => {
  const stranger = { id: "token-stranger", name: "poplin upload key", status: "active" };
  const account = await installedAccount("domain", { refuse: `DELETE /accounts/${ACCOUNT}/workflows/poplin-jobs`, refuseAs: { status: 400, code: 7000 } }, undefined, ownPlace());
  account.tokens.push(stranger);
  const stopped = await removed(account, "domain", applyOf(KINDS.domain.confirm));
  Object.assign(account, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets`, refuseAs: { status: 400, code: 10_042 } });
  const again = await removed(account, "domain", applyOf(undefined));
  const unknown =
    "Upload key | stay | poplin upload key: with the Worker gone and the account's buckets not listed for the token, nothing says whether it is this install's or another's; " +
    `if it is this install's, delete it at Cloudflare: https://dash.cloudflare.com/${ACCOUNT}/api-tokens`;

  expect([stopped.done.ok && stopped.done.ready, again.found, shown(again.done).slice(0, 2), again.done.ok && again.done.ready, account.tokens, left(account)]).toEqual([
    false,
    "none",
    [unknown, "Workflow | remove | poplin-jobs"],
    true,
    [stranger],
    { ...NOTHING, tokens: 1 },
  ]);
});

/** What of poplin's an account still holds, by kind of object. */
function left(account: Account): Record<string, number | boolean> {
  return {
    records: account.records.length,
    routes: account.routes.length,
    rules: Object.values(account.rulesets).reduce((sum, ruleset) => sum + (ruleset?.rules.length ?? 0), 0),
    rulesets: Object.values(account.rulesets).filter((ruleset) => ruleset !== undefined).length,
    applications: account.applications.length,
    policies: account.policies.length,
    alerts: account.alerts.length,
    tokens: account.tokens.length,
    workflows: account.workflows.length,
    workers: account.workers.length,
    worker: account.noWorker !== true,
    buckets: account.buckets.length,
    objects: account.objects.length,
    databases: account.databases.length,
  };
}

/** Answer one call as Cloudflare does for an object that is no longer there. */
function gone(account: Account, call: string): void {
  Object.assign(account, { refuse: call, refuseAs: { status: 404, code: 10007 } });
}

/** Bind the install's Worker to another object under one of its names. */
function rebound(account: Account, name: string, to: Readonly<Record<string, unknown>>): void {
  Object.assign(account.bindings.find((binding) => binding.name === name) ?? {}, to);
}

// Drift: an answer to the folders' question that is no list of folders, a statement with no results, no word of itself, or rows without a folder, read as an install with no folder: the run said so and deleted the database that records them.
test.each([
  ["a statement with no word of itself", [{}]],
  ["a statement with no results", [{ success: true }]],
  ["a row with no folder", [{ success: true, results: [{}] }]],
] as const)("an answer to the folders' question that is %s holds the database as the record, names no folder, and leaves the database; the list itself lets the run finish", async (_name, answer) => {
  const account = await ownInstallOver({ sites: [["site00000001", "folder0000000001"]] });
  const real = account.store;
  if (real === undefined) throw new Error("the install has no store");

  account.store = { call: async (sql, params) => (sql.startsWith("SELECT folder FROM sites") ? answer : real.call(sql, params)) };
  const held = await removed(account, "domain", applyOf(KINDS.domain.confirm));
  const unread = "Bucket | fail | my-bucket at s3.example.com, under poplin/: the install's folders under that one could not be read from the database that records them: the database's answer named no folders of the shape the install writes";

  expect([undoneRows(held.done), shown(held.done).filter((row) => row.startsWith("Bucket |")), held.done.ok && held.done.ready, left(account).databases]).toEqual([["Bucket | fail", "Worker | not-run", "D1 database | not-run"], [unread], false, 1]);

  account.store = real;
  const again = await removed(account, "domain", applyOf(KINDS.domain.confirm));

  expect([again.done.ok && again.done.ready, left(account)]).toEqual([true, NOTHING]);
});

// Drift: the token's variable was checked for its shape before the look, so a stray one in the environment refused the removal of an install whose files are in R2, which never reads it.
test("a stray database token of no token's shape in the environment stops no removal of an install whose files are in R2: the install goes, whole", async () => {
  const read = installer.read({ flags: new Map([["domain", "example.com"]]), env: { POPLIN_DATABASE_TOKEN: "two words" }, work: "remove" });
  if (!read.ok) throw new Error(`the place was refused: ${JSON.stringify(read)}`);

  const account = await installedAccount("domain");
  const run = await removed(account, "domain", applyOf(KINDS.domain.confirm), read.where);

  expect([run.found, run.done.ok && run.done.ready, left(account)]).toEqual(["whole", true, NOTHING]);
});

describe.each(Object.keys(KINDS) as Kind[])("an install is removed, %s", (kind) => {
  // Drift: a dry run that lists a kind another way than the run removes it would promise a list no run works through, and a removal that misses a kind leaves it at Cloudflare for good.
  // The login methods are the account's: an application of the owner's own may offer them, so a removal that took them would lock its users out.
  test("a dry run lists every kind with what the data holds and removes nothing; the run after it removes the same rows in the same order, and leaves the account as it was before the install, but for the login methods, which stay", async () => {
    const account = await installedAccount(kind);
    const before = structuredClone(account);
    const dry = await removed(account, kind, DRY);

    expect([shown(dry.done), dry.writes, account, dry.calls]).toEqual([[...ROWS[kind]], [], before, CALLS[kind].dry]);
    expect(dry.done).toMatchObject({ ok: true, ready: true, blocked: [], confirm: KINDS[kind].confirm });

    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([shown(run.done), run.said, run.done.ok && run.done.ready]).toEqual([[...ROWS[kind]], ROWS[kind].map((row) => row.split(" | ").slice(0, 2).join(" | ")), true]);
    // Every write but one deletes; the one changes the Worker's settings, the record of the keys that went, over the bindings the look read.
    expect([left(account), run.calls, run.writes.length, run.writes.filter((call) => !call.startsWith("DELETE "))]).toEqual([NOTHING, CALLS[kind].run, CALLS[kind].removals, [`PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`]]);
    // Every list once, before the first deletion: a second read of a rule phase after routes and records went once failed with the run half done.
    expect(run.asked.filter((call) => call.startsWith("GET ") && call.includes("/rulesets/phases/")).length).toBe(kind === "domain" ? 3 : 0);
    expect(account.methods.map((method) => method.type)).toEqual(["cloudflare", "onetimepin", "passkeys"]);
  });

  // Drift: the files and the records are what a person cannot get back, so a run told to keep them must leave both whole, and a later run must still find and remove them.
  test("a run told to keep the data leaves the bucket with its files and the database; the run after it finds them left behind, takes the bucket's name as proof, and removes both; then nothing is found", async () => {
    const account = await installedAccount(kind);
    const kept = await removed(account, kind, applyOf(KINDS[kind].confirm, "keep"));

    expect([shown(kept.done).filter((row) => row.includes(" | keep | ")), kept.done.ok && kept.done.ready]).toEqual([["R2 bucket | keep | poplin-sites", "D1 database | keep | poplin"], true]);
    expect(left(account)).toEqual({ ...NOTHING, buckets: 1, objects: 2, databases: 1 });

    // A run that keeps what is left takes nothing a name vouches for, so it asks for no word.
    const still = await removed(account, kind, applyOf(undefined, "keep"));
    const byName = ["R2 bucket | keep | poplin-sites (matched by its name alone)", "D1 database | keep | poplin (matched by its name alone)"];

    expect([shown(still.done).slice(0, 2), left(account)]).toEqual([byName, { ...NOTHING, buckets: 1, objects: 2, databases: 1 }]);

    const again = await removed(account, kind, applyOf("poplin-sites"));
    const data = ["R2 bucket | remove | poplin-sites (files: 2, 15 B; matched by its name alone) | 2 | 15", "D1 database | remove | poplin (sites: 3; matched by its name alone; poplin's by its schema steps) | 3"];

    expect([again.found, shown(again.done).slice(0, 2), again.done.ok && again.done.confirm, left(account)]).toEqual(["leftover", data, "poplin-sites", NOTHING]);
    expect((await removed(account, kind, DRY)).found).toBe("none");
  });

  // Drift: a dry run once knew nothing of what a run keeps, so the list a person reads before the removal said their sites' files and records would go.
  test("a dry run told to keep the data lists the bucket and the database as kept, with what they hold, sends no change, and every other row is the row of a dry run that keeps nothing", async () => {
    const account = await installedAccount(kind);
    const dry = await removed(account, kind, { run: "dry-run", data: "keep" });
    const kept = ["R2 bucket | keep | poplin-sites (files: 2, 15 B) | 2 | 15", "D1 database | keep | poplin (sites: 3) | 3"];

    expect([shown(dry.done), dry.writes]).toEqual([ROWS[kind].map((row) => kept.find((one) => one.split(" | ")[0] === row.split(" | ")[0]) ?? row), []]);
    expect(dry.done).toMatchObject({ ok: true, ready: true });
  });

  // Drift: a run that keeps the data never reads what the bucket holds, and its dry run does, to count it. A dry run that failed on that read said not ready of a run that goes through.
  test("a dry run told to keep the data, where what the bucket holds cannot be read, lists the bucket as kept with no count and is ready, as the run after it is", async () => {
    const account = await installedAccount(kind, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects`, refuseAs: { status: 500, code: 10001 } });
    const dry = await removed(account, kind, { run: "dry-run", data: "keep" });
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm, "keep"));
    const files = (done: Removed<Where>): string[] => shown(done).filter((row) => row.startsWith("R2 bucket"));

    expect([files(dry.done), dry.done.ok && dry.done.ready, files(run.done), run.done.ok && run.done.ready]).toEqual([["R2 bucket | keep | poplin-sites"], true, ["R2 bucket | keep | poplin-sites"], true]);
  });

  // Drift: with no Worker, a database is poplin's by its name alone, and the name is a common one. One that holds tables and none of poplin's schema steps is somebody else's records, which no run may delete.
  test.each([
    ["tables that are not poplin's", { tables: ["invoices"] }, "D1 database | skip | poplin: matched by its name alone, and it holds tables that are not poplin's: left in place", { databases: 1, counted: 0, ready: true }],
    ["no table", { tables: [] }, "D1 database | remove | poplin (empty; matched by its name alone)", { databases: 0, counted: 0, ready: true }],
    ["poplin's schema steps", {}, "D1 database | remove | poplin (sites: 3; matched by its name alone; poplin's by its schema steps) | 3", { databases: 0, counted: 1, ready: true }],
    ["an answer that is no list of tables", { tables: "failed" }, "D1 database | fail | poplin (matched by its name alone): no answer from Cloudflare", { databases: 1, counted: 0, ready: false }],
  ] as const)("a database of poplin's name with no Worker, holding %s: the dry run and the run say which, and only poplin's or an empty one goes", async (_holds, holds, row, { databases, counted, ready }) => {
    const account = await installedAccount(kind);
    await removed(account, kind, applyOf(KINDS[kind].confirm, "keep"));
    Object.assign(account, holds);

    const dry = await removed(account, kind, DRY);
    const run = await removed(account, kind, applyOf("poplin-sites"));
    const files = "R2 bucket | remove | poplin-sites (files: 2, 15 B; matched by its name alone) | 2 | 15";

    expect([dry.found, shown(dry.done).slice(0, 2), dry.writes, dry.calls]).toEqual(["leftover", [files, row], [], LEFT_CALLS[kind] + counted]);
    expect([shown(run.done).slice(0, 2), run.done.ok && run.done.ready, left(account)]).toEqual([[files, row], ready, { ...NOTHING, databases }]);
  });

  // Drift: an account holds other people's work beside poplin's. A removal that went by kind, and not by poplin's names and marks, would take it; and a ruleset poplin made goes whole only while nothing but poplin's rules is in it.
  test("an object of each kind that is not poplin's stays: a record, a route, a rule with the ruleset it is in, an application, a policy, an alert, a token, a Workflow, a Worker, a bucket, and a database", async () => {
    const account = await installedAccount(kind);
    account.records.push({ id: "record-x", name: "www.example.com", comment: "the shop" });
    account.routes.push({ id: "route-x", pattern: "example.com/*", script: "shop" });
    for (const ruleset of Object.values(account.rulesets)) ruleset?.rules.push({ id: "rule-x", ref: "shop_rule" });

    account.applications.push({ id: "application-x", name: "wiki" });
    account.policies.push({ id: "policy-x", name: "wiki logins" });
    account.alerts.push({ id: "alert-x", name: "the shop is down" });
    account.tokens.push({ id: "token-x", name: "deploy key", status: "active" });
    account.workflows.push({ name: "shop-jobs", script_name: "shop" });
    account.workers.push({ id: "shop", tags: [] });
    account.buckets.push({ name: "photos" });
    account.databases.push({ uuid: "database-x", name: "shop" });
    const strangers = { ...NOTHING, records: 1, routes: 1, rules: kind === "domain" ? 3 : 0, rulesets: kind === "domain" ? 3 : 0, applications: 1, policies: 1, alerts: 1, tokens: 1, workflows: 1, workers: 1, buckets: 1, databases: 1 };
    const kept = ["Redirect ruleset | stay | poplin redirect rule", "WAF ruleset | stay | poplin guard rules", "Rate ruleset | stay | poplin rate rule"].map((row) => `${row}: it has rules that are not poplin's and is left in place`);
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([run.done.ok && run.done.ready, shown(run.done).filter((row) => row.includes(" | skip | ")), left(account)]).toEqual([true, [], strangers]);
    expect(shown(run.done).filter((row) => row.includes("ruleset | "))).toEqual(kind === "domain" ? kept : []);
  });

  // Drift: an install that was started and never set has no address, and one whose removal stopped half-way may have lost its Worker: each must still be removable, by a name a person can type.
  test("an install that was never finished is removed under the Worker's name with the account's; and what a removal that lost Cloudflare half-way left is removed by the run after it", async () => {
    const started = await installedAccount(kind);
    started.bindings = started.bindings.filter((binding) => binding.name !== "ZONE");
    const first = await removed(started, kind, applyOf(`poplin@${ACCOUNT}`));

    expect([first.found, first.done.ok && first.done.confirm, first.done.ok && first.done.ready, left(started)]).toEqual(["started", `poplin@${ACCOUNT}`, true, NOTHING]);

    const account = await installedAccount(kind, { refuse: `DELETE /accounts/${ACCOUNT}/workflows/poplin-jobs`, refuseAs: { status: 400, code: 7000 } });
    const stopped = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([shown(stopped.done).filter((row) => row.includes(" | fail | ")), stopped.done.ok && stopped.done.ready, left(account)]).toEqual([["Workflow | fail | refused with status 400 and codes 7000"], false, { ...NOTHING, workflows: 1 }]);

    delete account.refuse;
    const again = await removed(account, kind, applyOf(undefined));

    expect([again.found, shown(again.done)[0], again.done.ok && again.done.ready, left(account)]).toEqual(["none", "Workflow | remove | poplin-jobs", true, NOTHING]);
  });

  // Drift: every file is one call, so a bucket of many files meets Cloudflare's limit of calls. A removal that stopped at the first busy answer left the bucket, and a person had to run it again by hand.
  test("a removal Cloudflare asks to wait while it empties the bucket waits what each answer names, says so, and removes everything", async () => {
    const account = await installedAccount(kind, { refuse: `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects/*`, refuseAs: { status: 429, code: 971 }, refuseTimes: 3, refuseAfter: 20 });
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([shown(run.done), run.done.ok && run.done.ready, left(account)]).toEqual([[...ROWS[kind]], true, NOTHING]);
    expect([run.slept, run.told, run.writes.length]).toEqual([[20_000, 20_000, 20_000], Array.from({ length: 3 }, () => "Cloudflare asked to wait. Retrying in 20 s"), CALLS[kind].removals + 3]);
  });

  // Drift: a limit that does not lift must end the run, and as a row that says to run it again: a failed row reads as a fault of the install, and a rerun that did not go on from the files that are left would never finish a large bucket.
  test("a removal Cloudflare asks to wait for longer than five minutes leaves the bucket's row blocked with what went before it and the Worker as its record, and the run after it removes the rest", async () => {
    const account = await installedAccount(kind, { refuse: `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects/b.css`, refuseAs: { status: 429, code: 971 }, refuseAfter: 90 });
    const stopped = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const row = "R2 bucket | block | poplin-sites: removed 1 of the 2 files; then: Cloudflare asked to wait for more than 5 minutes";

    expect([shown(stopped.done).filter((line) => line.includes(" | block | ")), stopped.done.ok && [stopped.done.ready, stopped.done.blocked], stopped.slept]).toEqual([[row], [false, []], Array.from({ length: 5 }, () => 60_000)]);
    expect(left(account)).toEqual({ ...NOTHING, buckets: 1, objects: 1, worker: true, databases: 1 });

    delete account.refuse;
    const again = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([again.found, shown(again.done)[0], again.done.ok && again.done.ready, left(account)]).toEqual(["whole", "R2 bucket | remove | poplin-sites (files: 1, 5 B) | 1 | 5", true, NOTHING]);
  });

  // Drift: a removal that took the Worker around a bucket or a key it could not remove left them with nothing to say whose they were: the run after it took them by their names alone, or left them for a hand.
  test("a removal whose bucket Cloudflare refuses to delete leaves the Worker standing as the bucket's record, the database behind it, and the run after it, on the install that still stands, removes all three", async () => {
    const account = await installedAccount(kind, { refuse: `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites`, refuseAs: { status: 400, code: 10001 } });
    const stopped = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const worker =
      "Worker | not-run | poplin: a key or the sites' files could not be read or removed: the Worker stays as the record of what is this install's, for the run after it; " +
      "a key its record no longer names is left to your judgment, as its row says";

    expect([undoneRows(stopped.done), shown(stopped.done).filter((line) => line.startsWith("Worker |")), stopped.done.ok && stopped.done.ready, left(account)]).toEqual([
      ["R2 bucket | fail", "Worker | not-run", "D1 database | not-run"],
      [worker],
      false,
      { ...NOTHING, buckets: 1, worker: true, databases: 1 },
    ]);
    // The keys went, and the Worker's record of them with them: the run after reads a record that names none, and asks for no key it cannot see.
    expect(bindingNames(account).filter((name) => name === "KEPT_KEY" || name === "UPLOAD_KEY")).toEqual([]);

    delete account.refuse;
    const again = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const rows = shown(again.done).map((line) => line.split(" | ").slice(0, 2).join(" | "));

    expect([again.found, rows.slice(0, 3), again.done.ok && again.done.ready, left(account)]).toEqual(["whole", ["R2 bucket | remove", "Worker | remove", "D1 database | remove"], true, NOTHING]);
  });

  // Drift: a token that made none of the install's keys is shown none by Cloudflare's listing. A removal that read the empty page as no keys took the Worker and the bucket, and left both keys active with nothing to say whose they were.
  // A token a hand deleted while its binding stayed reads the same way on every run, so the row names the binding beside the token.
  test("a token listing that shows none of the keys the Worker's record names leaves each as a row for a hand, with its two ways out, the Worker and the database behind it; the keys it shows go, the record first", async () => {
    const account = await installedAccount(kind, { tokensUnseen: true });
    const unseen = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const page = `https://dash.cloudflare.com/${ACCOUNT}/api-tokens`;
    const key = (name: string, binding: string): string =>
      `${name}: not listed to this token: a token whose right is to list its own sees only the tokens it made; rerun with the token that made the keys, ` +
      `or delete it at Cloudflare: ${page}, and remove its ${binding} binding on the Worker's Bindings page, then rerun`;

    expect([undoneRows(unseen.done), shown(unseen.done).filter((line) => /^(Key|Upload key) \|/.test(line)), unseen.done.ok && unseen.done.ready, left(account), bindingNames(account).filter((name) => name.endsWith("_KEY"))]).toEqual([
      ["Key | stay", "Upload key | stay", "Worker | not-run", "D1 database | not-run"],
      [`Key | stay | ${key("poplin kept key", "KEPT_KEY")}`, `Upload key | stay | ${key("poplin upload key", "UPLOAD_KEY")}`],
      false,
      { ...NOTHING, tokens: 2, worker: true, databases: 1 },
      ["KEPT_KEY", "UPLOAD_KEY"],
    ]);

    // The kept key deleted by a hand, its binding kept: the record names it, the listing lacks it; the upload key is shown and goes, its binding dropped first.
    const byHand = await installedAccount(kind);
    byHand.tokens = byHand.tokens.filter((token) => token.name !== "poplin kept key");
    const one = await removed(byHand, kind, applyOf(KINDS[kind].confirm));

    expect([undoneRows(one.done), one.done.ok && one.done.ready, left(byHand), bindingNames(byHand).filter((name) => name.endsWith("_KEY"))]).toEqual([
      ["Key | stay", "Worker | not-run", "D1 database | not-run"],
      false,
      { ...NOTHING, buckets: 0, worker: true, databases: 1 },
      ["KEPT_KEY"],
    ]);
  });

  // Drift: the record is changed before a key goes. A run that deleted the keys first and then could not change the record left keys the record named and no listing showed, which every run after read as unseen and held, for good.
  test("a settings change Cloudflare refuses once holds both keys and the Worker, with no key deleted and the record whole, and the run after it finishes", async () => {
    const account = await installedAccount(kind, { refuse: `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`, refuseAs: { status: 400, code: 7000 }, refuseTimes: 1 });
    const held = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const record = (name: string): string => `${name}: the Worker's record of the keys could not be changed, so nothing of them went: refused with status 400 and codes 7000`;

    expect([undoneRows(held.done), shown(held.done).filter((line) => line.includes(" | fail | ")), held.done.ok && held.done.ready, left(account), bindingNames(account).filter((name) => name.endsWith("_KEY"))]).toEqual([
      ["Key | fail", "Upload key | fail", "Worker | not-run", "D1 database | not-run"],
      [`Key | fail | ${record("poplin kept key")}`, `Upload key | fail | ${record("poplin upload key")}`],
      false,
      { ...NOTHING, tokens: 2, worker: true, databases: 1 },
      ["KEPT_KEY", "UPLOAD_KEY"],
    ]);

    const again = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([again.done.ok && again.done.ready, left(account)]).toEqual([true, NOTHING]);

    // A token without the right to change the Worker's settings: the rows block for it, and the removal names the right to add.
    const lacking = await installedAccount(kind, { refuse: `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings` });
    const blocked = await removed(lacking, kind, applyOf(KINDS[kind].confirm));
    const right = rightFor("Worker variable");

    expect([undoneRows(blocked.done), shown(blocked.done).filter((line) => line.startsWith("Key |")), blocked.done.ok && blocked.done.blocked.map((block) => ("right" in block ? block.right : block.what)), left(lacking).tokens]).toEqual([
      ["Key | block", "Upload key | block", "Worker | not-run", "D1 database | not-run"],
      [`Key | block | poplin kept key: the Worker's record of the keys could not be changed, so nothing of them went: the account token lacks ${right}`],
      [right],
      2,
    ]);
  });

  // Drift: the record's change rides no wait, so a limit Cloudflare answers it with is answered at once; the row said the wait was outlasted, as if five minutes had passed, and a person waited for nothing.
  test("a settings change Cloudflare asks to wait for holds both keys with the words that say to wait, not that a wait was outlasted, in no wait of the run's own, and the run after it finishes", async () => {
    const account = await installedAccount(kind, { refuse: `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`, refuseAs: { status: 429, code: 971 } });
    const limited = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const record = (name: string): string => `${name}: the Worker's record of the keys could not be changed, so nothing of them went: Cloudflare asked to wait`;

    expect([undoneRows(limited.done), shown(limited.done).filter((line) => line.includes(" | block | ")), limited.slept, left(account).tokens]).toEqual([
      ["Key | block", "Upload key | block", "Worker | not-run", "D1 database | not-run"],
      [`Key | block | ${record("poplin kept key")}`, `Upload key | block | ${record("poplin upload key")}`],
      [],
      2,
    ]);

    delete account.refuse;
    const again = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([again.done.ok && again.done.ready, left(account)]).toEqual([true, NOTHING]);
  });

  // Drift: a token Cloudflare refused to delete after its binding went is one the record no longer names. A run after it that took it by its name alone would delete a token nothing vouches for; one that held the Worker for it would never finish.
  test("a token Cloudflare refuses to delete once, its binding gone, holds the Worker for that run; the run after it leaves the key for the person's judgment, visible in its row, and finishes", async () => {
    const account = await installedAccount(kind, { refuse: `DELETE /accounts/${ACCOUNT}/tokens/*`, refuseAs: { status: 400, code: 7000 }, refuseTimes: 1 });
    const held = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([undoneRows(held.done), held.done.ok && held.done.ready, left(account), bindingNames(account).filter((name) => name.endsWith("_KEY"))]).toEqual([
      ["Key | fail", "Worker | not-run", "D1 database | not-run"],
      false,
      { ...NOTHING, tokens: 1, worker: true, databases: 1 },
      [],
    ]);

    const again = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const unrecorded =
      "Key | stay | poplin kept key: the Worker's record of its keys does not name it, so nothing says whether it is this install's or another's; " +
      `if it is this install's, delete it at Cloudflare: https://dash.cloudflare.com/${ACCOUNT}/api-tokens`;

    expect([shown(again.done).filter((line) => line.startsWith("Key |")), again.done.ok && again.done.ready, left(account)]).toEqual([[unrecorded], true, { ...NOTHING, tokens: 1 }]);
  });

  // Drift: a bucket is listed, emptied, and deleted in the jurisdiction it was made in, which only the Worker's binding says.
  // A removal that asked the account's own jurisdiction saw no bucket there, took the Worker and the database, and left the bucket with every file.
  test("a bucket the Worker binds in a jurisdiction is listed, emptied, and removed there; one bound in a jurisdiction this removal cannot read stays, the Worker as its record, and its row says so", async () => {
    const account = await installedAccount(kind);
    rebound(account, "SITES", { jurisdiction: "eu" });
    Object.assign(account.buckets.find((bucket) => bucket.name === "poplin-sites") ?? {}, { jurisdiction: "eu" });
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([shown(run.done).filter((row) => row.startsWith("R2 bucket")), run.done.ok && run.done.ready, left(account)]).toEqual([["R2 bucket | remove | poplin-sites (in eu) (files: 2, 15 B) | 2 | 15"], true, NOTHING]);

    // A run that keeps the data is the last that knows where the bucket is, the Worker going with it: its row names the jurisdiction, where a bucket of the same name may stand in the account's own.
    const inEu = await installedAccount(kind);
    rebound(inEu, "SITES", { jurisdiction: "eu" });
    Object.assign(inEu.buckets.find((bucket) => bucket.name === "poplin-sites") ?? {}, { jurisdiction: "eu" });
    const keeping = await removed(inEu, kind, applyOf(KINDS[kind].confirm, "keep"));

    expect([shown(keeping.done).filter((row) => row.startsWith("R2 bucket")), keeping.done.ok && keeping.done.ready]).toEqual([["R2 bucket | keep | poplin-sites (in eu)"], true]);

    // The binding knows the jurisdiction without a listing: a token that may not list the buckets keeps the name whole.
    const unlisted = await installedAccount(kind, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets*` });
    rebound(unlisted, "SITES", { jurisdiction: "eu" });
    const keptUnlisted = await removed(unlisted, kind, applyOf(KINDS[kind].confirm, "keep"));

    expect([shown(keptUnlisted.done).filter((row) => row.startsWith("R2 bucket")), keptUnlisted.done.ok && keptUnlisted.done.ready]).toEqual([["R2 bucket | keep | poplin-sites (in eu)"], true]);

    // A Worker bound to a bucket of another name leaves poplin-sites whatever a listing says: a listing the token is denied blocks nothing.
    const other = await installedAccount(kind, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets*` });
    rebound(other, "SITES", { bucket_name: "photos" });
    const leaving = await removed(other, kind, applyOf(KINDS[kind].confirm));

    expect([shown(leaving.done).filter((row) => row.startsWith("R2 bucket")), leaving.done.ok && leaving.done.ready]).toEqual([["R2 bucket | skip | poplin-sites: not this install's: the Worker binds another"], true]);

    const beyond = await installedAccount(kind);
    rebound(beyond, "SITES", { jurisdiction: "mars" });
    const held = await removed(beyond, kind, applyOf(KINDS[kind].confirm));

    expect([undoneRows(held.done), shown(held.done).filter((row) => row.startsWith("R2 bucket")), held.done.ok && held.done.ready, left(beyond)]).toEqual([
      ["R2 bucket | fail", "Worker | not-run", "D1 database | not-run"],
      ["R2 bucket | fail | poplin-sites (in mars): the Worker binds it in a jurisdiction this removal cannot read"],
      false,
      { ...NOTHING, buckets: 1, objects: 2, worker: true, databases: 1 },
    ]);

    // A run that keeps the data touches no bucket, so a bucket beyond its reach holds nothing back.
    const kept = await removed(beyond, kind, applyOf(KINDS[kind].confirm, "keep"));

    expect([shown(kept.done).filter((row) => row.startsWith("R2 bucket")), kept.done.ok && kept.done.ready, left(beyond)]).toEqual([["R2 bucket | keep | poplin-sites (in mars)"], true, { ...NOTHING, buckets: 1, objects: 2, databases: 1 }]);
  });

  // Drift: the keys' record is a secret of the key's name. A binding of that name of another type vouched for a token of the name, and the removal deleted one nothing of the install's made.
  test.each([
    ["a key binding that is no secret", "UPLOAD_KEY", { type: "json", json: { enabled: false } }],
    ["a STORAGE variable of the wrong shape", "SITES", { name: "STORAGE", type: "plain_text", text: "hello" }],
  ] as const)("%s by the time of the run stops it as changed, with nothing removed; the look after it holds the Worker", async (_name, binding, to) => {
    const account = await installedAccount(kind);
    const world = await worldOf(account);
    const found = await installer.find(KEY, KINDS[kind].where, world.reach, "remove");
    rebound(account, binding, to);
    const changed = await installer.remove(removable(found), KINDS[kind].where, applyOf(KINDS[kind].confirm), world.reach, () => undefined);
    const after = await installer.find(KEY, KINDS[kind].where, world.reach, "remove");

    expect([changed, after.state, left(account).tokens]).toEqual([{ ok: false, why: "changed", words: "The account changed after it was checked. Rerun this command. Nothing changed." }, "held", 2]);
  });

  // Drift: a removal of an install that was never set, with a token R2 refuses to list, was blocked at the look, before the run could say the data stays. The removal's own plan decides, with the data choice in hand.
  test("an install that was never set, with the buckets not listed for the token, is removed with --keep-data, the bucket and the database kept; without it the bucket's row blocks, and the Worker stays as its record", async () => {
    const started = await installedAccount(kind, { refuse: `GET /accounts/${ACCOUNT}/r2/buckets` });
    started.bindings = started.bindings.filter((binding) => binding.name !== "ZONE");
    const blocked = await removed(started, kind, applyOf(`poplin@${ACCOUNT}`));

    expect([blocked.found, undoneRows(blocked.done), blocked.done.ok && blocked.done.ready, left(started).worker]).toEqual(["started", ["R2 bucket | block", "Worker | not-run", "D1 database | not-run"], false, true]);

    const dry = await removed(started, kind, { run: "dry-run", data: "keep" });
    const kept = await removed(started, kind, applyOf(`poplin@${ACCOUNT}`, "keep"));

    expect([dry.found, dry.done.ok && [dry.done.ready, dry.done.confirm], kept.done.ok && kept.done.ready, left(started)]).toEqual(["started", [true, `poplin@${ACCOUNT}`], true, { ...NOTHING, buckets: 1, objects: 2, databases: 1 }]);
  });

  // Drift: the wait is on the command's clock so that Ctrl-C ends it. A removal that went on after the person stopped it would remove what they meant to keep.
  test("a wait the person stopped ends the removal with that error, and no call is sent after it", async () => {
    const account = await installedAccount(kind, { refuse: `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects/*`, refuseAs: { status: 429, code: 971 }, refuseAfter: 20 });
    const world = await worldOf(account);
    const interrupted = new Error("the command was interrupted");
    const reach = { ...world.reach, sleep: () => Promise.reject(interrupted) };
    const found = removable(await installer.find(KEY, KINDS[kind].where, reach, "remove"));
    const sought = world.asked.length;
    const thrown = await installer.remove(found, KINDS[kind].where, applyOf(KINDS[kind].confirm), reach, () => undefined).catch((error: unknown) => error);
    const sent = world.asked.slice(sought).filter((entry) => entry.path.includes("/objects/"));

    expect([thrown, sent.length, world.asked.at(-1) === sent[0], left(account)]).toMatchObject([interrupted, 1, true, { buckets: 1, objects: 2 }]);
  });

  // Drift: a removal on the wrong account, or by a script gone wrong, is the worst a person can meet here. The typed name is the one proof, so it is compared where the removal is done.
  test("a run whose typed name is another install's removes nothing and sends no change; the address is taken with its scheme, a slash after it, and capitals", async () => {
    const account = await installedAccount(kind);
    const before = structuredClone(account);
    const wrong = await removed(account, kind, applyOf("poplin.example.org"));

    expect([wrong.done, wrong.writes, account]).toEqual([{ ok: false, why: "not_confirmed", words: `The confirmation does not match ${KINDS[kind].confirm}. Nothing changed.` }, [], before]);

    const typed = await removed(account, kind, applyOf(` HTTPS://${KINDS[kind].confirm.toUpperCase()}/ `));

    expect([typed.done.ok && typed.done.ready, left(account)]).toEqual([true, NOTHING]);
  });

  // Drift: the objects that point at the Worker differ by kind, so a removal told the other kind would leave them: it must refuse, and say which option names the install.
  test("an install of the other kind than the place names is refused whole, and nothing is removed", async () => {
    const account = await installedAccount(kind);
    const before = structuredClone(account);
    const other = kind === "domain" ? "no-domain" : "domain";
    const refused = await removed(account, kind, DRY, KINDS[other].where);

    expect([refused.done.ok, refused.done.ok ? "" : refused.done.why, refused.writes, account]).toEqual([false, "other_place", [], before]);
  });

  // Drift: a token that may not touch one kind must not stop the rest, the row must name the permission to add, and nothing Cloudflare said, which may repeat the token, may reach a row.
  test.each([
    ["the account's tokens", `GET /accounts/${ACCOUNT}/tokens`, ["Key | block", "Upload key | block", "Worker | not-run", "D1 database | not-run"], ["Account API Tokens: Edit"], { tokens: 2, worker: true, databases: 1 }],
    ["the Worker", `DELETE /accounts/${ACCOUNT}/workers/scripts/poplin`, ["Worker | block", "D1 database | not-run"], ["Workers Scripts: Edit"], { worker: true, databases: 1 }],
    ["the bucket's objects", `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects/*`, ["R2 bucket | block", "Worker | not-run", "D1 database | not-run"], ["Workers R2 Storage: Edit"], { buckets: 1, objects: 2, worker: true, databases: 1 }],
    ["the Access applications", `DELETE /accounts/${ACCOUNT}/access/apps/*`, ["Access application | block", "Access policy | not-run"], ["Access: Apps and Policies: Edit"], { applications: 2, policies: 2 }],
  ])("a token that may not touch %s leaves that row blocked with the permission to add, removes the rest, and no row holds the token", async (_what, refuse, undone, rights, stays) => {
    const account = await installedAccount(kind, { refuse });
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([undoneRows(run.done), run.done.ok && run.done.ready, run.done.ok && run.done.blocked.map((block) => (block.what === "right_lacking" ? block.right : block.what)), left(account)]).toEqual([undone, false, rights, { ...NOTHING, ...stays }]);
    expect(JSON.stringify(run.done).includes(TOKEN)).toBe(false);
  });

  // Drift: a Worker bound to another bucket or database does not own the ones of poplin's names, and an object deleted by hand while a run goes on is no failure.
  test.each([
    ["the Worker's bucket is another", (account: Account) => rebound(account, "SITES", { bucket_name: "photos" }), "R2 bucket | skip | poplin-sites: not this install's: the Worker binds another", { buckets: 1, objects: 2 }],
    ["the Worker's database is another", (account: Account) => rebound(account, "DB", { database_id: "database-x" }), "D1 database | skip | poplin: not this install's: the Worker binds another", { databases: 1 }],
    ["the Workflow of the name runs another Worker", (account: Account) => Object.assign(account.workflows[0] ?? {}, { script_name: "shop" }), "Workflow | skip | poplin-jobs: it runs the Worker shop, which is not poplin's", { workflows: 1 }],
    ["the bucket is gone when the run reaches it", (account: Account) => gone(account, `GET /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects`), "R2 bucket | gone | poplin-sites", { buckets: 1, objects: 2 }],
    ["the Workflow is gone when the run reaches it", (account: Account) => gone(account, `DELETE /accounts/${ACCOUNT}/workflows/poplin-jobs`), "Workflow | gone | poplin-jobs", { workflows: 1 }],
  ])("where %s, its row says so, it stays, and the run is done", async (_what, change, row, stays) => {
    const account = await installedAccount(kind);
    change(account);
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));

    expect([shown(run.done).filter((line) => line.startsWith(row.slice(0, row.indexOf(" | ")))).map((line) => line.split(" | ").slice(0, 3).join(" | ")), run.done.ok && run.done.ready, left(account)]).toEqual([[row], true, { ...NOTHING, ...stays }]);
  });

  // Drift: a Repair makes an alert only with an optional permission, so a token without it can neither list nor remove one: that is no failure of the removal. An install under a domain has two alerts, and one without has one.
  test("a token without the alerts' optional permission leaves each alert of the kind as a row that stays, names the permission, and the run is done", async () => {
    const account = await installedAccount(kind, { refuse: `GET /accounts/${ACCOUNT}/alerting/v3/policies` });
    const run = await removed(account, kind, applyOf(KINDS[kind].confirm));
    const stays = run.done.ok ? run.done.rows.filter((row) => row.right !== undefined).map((row) => `${row.object} | ${row.state} | ${row.right}`) : [];

    const alerts = kind === "domain" ? ["Budget alert", "Certificate alert"] : ["Budget alert"];

    expect([stays, run.done.ok && run.done.ready, run.done.ok && run.done.blocked, left(account)]).toEqual([alerts.map((alert) => `${alert} | stay | Notifications: Edit`), true, [], { ...NOTHING, alerts: alerts.length }]);
  });
});

// Drift: an install makes the account's subdomain where it had none, and the name is the account's from then on: its other Workers may answer under it. A removal that took it back would take their addresses with it.
test("a subdomain the install made stays: the removal lists it as left, and sends no call that changes it", async () => {
  const account = await installedAccount("domain", {}, "your-name");
  const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));
  const told = shown(run.done).filter((row) => row.startsWith("Account subdomain"));

  expect([told, run.writes.filter((call) => call.includes("/workers/subdomain")), account.subdomain, run.done.ok && run.done.ready]).toEqual([[SUBDOMAIN_STAYS], [], "your-name", true]);
});

describe("an account that changed between the look and the removal", () => {
  // Drift: a person reads the list and types the address, and that takes time. What the look found is then no proof of what stands.
  test.each<[string, Kind, (account: Account) => void]>([
    ["the install's Worker was replaced by one that is not poplin's", "domain", (account) => Object.assign(account, { bindings: [{ name: "SHOP", type: "plain_text", text: "shop" }] })],
    ["the install's Worker went", "no-domain", (account) => Object.assign(account, { noWorker: true, bindings: [] })],
  ])("where %s, nothing is removed and the run says to look again", async (_what, kind, change) => {
    const account = await installedAccount(kind);
    const world = await worldOf(account);
    const found = removable(await installer.find(KEY, KINDS[kind].where, world.reach, "remove"));
    change(account);
    const before = structuredClone(account);
    const sought = world.asked.length;
    const done = await installer.remove(found, KINDS[kind].where, applyOf(KINDS[kind].confirm), world.reach, () => undefined);

    expect([done, world.asked.slice(sought).filter((entry) => entry.method !== "GET"), account]).toEqual([{ ok: false, why: "changed", words: "The account changed after it was checked. Rerun this command. Nothing changed." }, [], before]);
  });

  test("where a Worker came to an account whose data was left behind, the data stays", async () => {
    const account = await installedAccount("no-domain");
    await removed(account, "no-domain", applyOf(KINDS["no-domain"].confirm, "keep"));
    const world = await worldOf(account);
    const found = removable(await installer.find(KEY, KINDS["no-domain"].where, world.reach, "remove"));
    Object.assign(account, { noWorker: false, bindings: [{ name: "SHOP", type: "plain_text", text: "shop" }] });
    const done = await installer.remove(found, KINDS["no-domain"].where, applyOf("poplin-sites"), world.reach, () => undefined);

    expect([found.state, done.ok ? "" : done.why, left(account)]).toEqual(["leftover", "changed", { ...NOTHING, worker: true, buckets: 1, objects: 2, databases: 1 }]);
  });
});

describe("what one kind alone has", () => {
  // Drift: a rule is made only by a token with an optional permission, so a token without it can neither list nor remove it: that is no failure of the removal.
  // Its row says the permission it needs, as the row of a piece an install left out does: in the words of a row that is blocked, it read as a failure.
  test("with a domain, a token without a rule's optional permission leaves that row as one that stays, says and names the permission it needs, and the run is done", async () => {
    const account = await installedAccount("domain", { refuse: "GET /zones/zone-1/rulesets/phases/http_request_firewall_custom/entrypoint" });
    const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));
    const stays = run.done.ok ? run.done.rows.filter((row) => row.right !== undefined).map((row) => `${row.object} | ${row.state} | ${row.detail} | ${row.right}`) : [];

    expect([stays, run.done.ok && run.done.ready, run.done.ok && run.done.blocked, left(account)]).toEqual([["WAF rule | stay | needs Zone WAF: Edit | Zone WAF: Edit"], true, [], { ...NOTHING, rules: 3, rulesets: 1 }]);
  });

  // Drift: where the zone had rules of its own in a phase, poplin's rule went into the zone's ruleset. Only the name tells that ruleset from one poplin made, so one of another name must stay even when poplin's rule was the last in it.
  test("with a domain, a ruleset that is not under poplin's name is the zone's: poplin's rules go from it, and it stays with no row, empty as it then is", async () => {
    const account = await installedAccount("domain");
    for (const ruleset of Object.values(account.rulesets)) Object.assign(ruleset ?? {}, { name: "default" });

    const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));

    expect([shown(run.done).filter((row) => row.includes("ruleset | ")), run.done.ok && run.done.ready, left(account)]).toEqual([[], true, { ...NOTHING, rulesets: 3 }]);
  });

  // Drift: a removal that took the rules and left their rulesets reported itself done, so an account can hold the three with no rule and no Worker: the run after must still find and take them.
  test("with a domain, the empty rulesets of poplin's names that stand with nothing else of the install are removed", async () => {
    const account = await installedAccount("domain");
    await removed(account, "domain", applyOf(KINDS.domain.confirm));
    account.rulesets = {
      http_request_dynamic_redirect: { id: "set-a", name: "poplin redirect rule", rules: [] },
      http_request_firewall_custom: { id: "set-b", name: "poplin guard rules", rules: [] },
      http_ratelimit: { id: "set-c", name: "poplin rate rule", rules: [] },
    };
    const again = await removed(account, "domain", applyOf(undefined));
    const rows = ["Redirect ruleset | remove | poplin redirect rule", "WAF ruleset | remove | poplin guard rules", "Rate ruleset | remove | poplin rate rule"];

    expect([again.found, shown(again.done).slice(0, 3), again.done.ok && again.done.ready, left(account)]).toEqual(["none", rows, true, NOTHING]);
  });

  // Drift: the ruleset goes by a call of its own after its rules, so that call can be refused or find nothing where the rules' calls did not: the row must say which, and name the permission.
  test.each([
    ["a token that may not remove it", { status: 403, code: 10000 }, "Rate ruleset | block | the account token lacks Zone WAF: Edit", false],
    ["one that went before the run reached it", { status: 404, code: 10003 }, "Rate ruleset | gone | poplin rate rule", true],
  ])("with a domain, a ruleset's removal answered as for %s leaves its row saying so, and the rest is removed", async (_what, refuseAs, row, ready) => {
    const account = await installedAccount("domain", { refuse: "DELETE /zones/zone-1/rulesets/set-http_ratelimit", refuseAs });
    const run = await removed(account, "domain", applyOf(KINDS.domain.confirm));

    expect([shown(run.done).filter((line) => line.startsWith("Rate ruleset")), run.done.ok && run.done.ready, left(account)]).toEqual([[row], ready, { ...NOTHING, rulesets: 1 }]);
  });

  // Drift: the forwarders' names hold nothing of the account, and the install says where it answers. An account whose free address was renamed or taken away must still lose its install, forwarders and all.
  test("without a domain, an install whose account no longer has the free address it was made under is removed whole", async () => {
    const account = await installedAccount("no-domain", { subdomain: undefined });
    const run = await removed(account, "no-domain", applyOf(KINDS["no-domain"].confirm));

    expect([shown(run.done)[0], run.done.ok && run.done.ready, left(account)]).toEqual(["Forwarder | remove | poplin-sites, poplin-private", true, NOTHING]);
  });

  // Drift: a forwarder deleted by hand while the run goes on is gone, which must not keep its sibling from going.
  test("without a domain, a forwarder that went between the list and its removal is no failure, and the other goes too", async () => {
    const account = await installedAccount("no-domain");
    gone(account, `DELETE /accounts/${ACCOUNT}/workers/scripts/poplin-sites`);
    const run = await removed(account, "no-domain", applyOf(KINDS["no-domain"].confirm));

    expect([shown(run.done)[0], run.done.ok && run.done.ready, left(account)]).toEqual(["Forwarder | remove | poplin-sites, poplin-private", true, { ...NOTHING, workers: 1 }]);
  });

  // Drift: a Worker of a forwarder's name that lost poplin's tag is somebody's own by the only mark there is.
  test("without a domain, a Worker of a forwarder's name without poplin's tag stays, and its row says so", async () => {
    const account = await installedAccount("no-domain");
    Object.assign(account.workers.find((worker) => worker.id === "poplin-sites") ?? {}, { tags: [] });
    const run = await removed(account, "no-domain", applyOf(KINDS["no-domain"].confirm));

    const rows = ["Forwarder | remove | poplin-private", "Forwarder | skip | poplin-sites: a Worker with this name is not poplin's and is left in place"];

    expect([shown(run.done).slice(0, 2), run.done.ok && run.done.ready, left(account)]).toEqual([rows, true, { ...NOTHING, workers: 1 }]);
  });
});

describe("the removal's three invariants, over random accounts, answers, and refusals", () => {
  /** Each change a run sends, which a scenario may refuse: every deletion, and the one settings change, the record of the keys. */
  const CHANGES = [
    `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`,
    `DELETE /zones/${ZONE}/rulesets/*`,
    `DELETE /accounts/${ACCOUNT}/tokens/*`,
    `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites/objects/*`,
    `DELETE /accounts/${ACCOUNT}/r2/buckets/poplin-sites`,
    `DELETE /accounts/${ACCOUNT}/workers/scripts/poplin`,
    `DELETE /accounts/${ACCOUNT}/workflows/*`,
    `DELETE /accounts/${ACCOUNT}/d1/database/*`,
    `DELETE /accounts/${ACCOUNT}/access/apps/*`,
    `DELETE /accounts/${ACCOUNT}/access/policies/*`,
    `DELETE /zones/${ZONE}/workers/routes/*`,
    `DELETE /zones/${ZONE}/dns_records/*`,
    `DELETE /accounts/${ACCOUNT}/alerting/v3/policies/*`,
  ] as const;

  /**
   * How a refused call answers: as a token that lacks the permission, or as an answer that is no list and no denial, which the look reads as none.
   * Cloudflare's own 5xx answers go the same way once the client's retries are spent, slowly; the table above pins them, one listing at a time.
   */
  const ANSWERS = { denied: { status: 403, code: 10_000 }, unanswered: { status: 400, code: 10_000 } } as const;

  /** The account's objects, of which a scenario keeps the first few. */
  const OBJECTS = [{ key: "a/index.html", size: 10 }, { key: "b.css", size: 5 }] as const;

  /** The calls each listing of the look answers by. */
  const LISTING_CALLS = LISTS.flatMap((list) => (list.call === undefined ? [] : [list.call]));

  /** A few of the calls, none as a rule: a run that meets no refusal is the one most of the invariants are about, and one refusal on its way tells more than many at once. */
  function fewOf<Call extends string>(calls: readonly Call[]): fc.Arbitrary<Call[]> {
    return fc.oneof({ arbitrary: fc.constant([] as Call[]), weight: 3 }, { arbitrary: fc.subarray([...calls], { maxLength: 1 }), weight: 1 }, { arbitrary: fc.subarray([...calls]), weight: 1 });
  }

  /**
   * One scenario: an install, whole or with its Worker gone, on the bucket poplin made or on one of the person's own; what was left or stands beside it; whether the data stays;
   * how a refused call answers; which listings the dry run's look and the run's look are refused; and which changes the run is refused.
   */
  const SCENARIO = fc.record({
    worker: fc.constantFrom("stands", "gone"),
    storage: fc.constantFrom("r2", "own"),
    database: fc.boolean(),
    bucket: fc.boolean(),
    objects: fc.nat({ max: OBJECTS.length }),
    token: fc.boolean(),
    data: fc.constantFrom("remove", "keep"),
    answer: fc.constantFrom("denied", "unanswered"),
    tokensUnseen: fc.boolean(),
    dryRefused: fewOf(LISTING_CALLS),
    runRefused: fewOf(LISTING_CALLS),
    changesRefused: fewOf(CHANGES),
  });

  type Scenario = typeof SCENARIO extends fc.Arbitrary<infer Made> ? Made : never;

  /** What stands beside an own-bucket install of poplin's names, none of it the install's: a bucket with files, and a token of the upload key's name. */
  function strangersBeside(account: Account, scenario: Scenario, objects: Account["objects"]): void {
    if (scenario.token) account.tokens.push({ id: "token-stranger", name: "poplin upload key", status: "active" });

    if (scenario.bucket) Object.assign(account, { buckets: [...account.buckets, { name: "poplin-sites" }], objects });
  }

  /** What an install whose Worker went left behind: of its database, its bucket with its files, and its upload key, the ones the scenario keeps. */
  function leftBehind(account: Account, scenario: Scenario): void {
    Object.assign(account, { noWorker: true, bindings: [] });
    if (!scenario.database) account.databases = [];

    if (!scenario.bucket) Object.assign(account, { buckets: account.buckets.filter((bucket) => bucket.name !== "poplin-sites"), objects: [] });

    if (!scenario.token) account.tokens = account.tokens.filter((token) => token.name !== "poplin upload key");
  }

  /** The account of a scenario, after the install that made it and what happened since. */
  async function accountOf(scenario: Scenario): Promise<Account> {
    const account = await installedAccount("domain", {}, undefined, scenario.storage === "own" ? ownPlace() : KINDS.domain.where);
    const objects = OBJECTS.slice(0, scenario.objects).map((object) => ({ ...object }));
    if (scenario.storage === "own") strangersBeside(account, scenario, objects);
    else account.objects = objects;

    if (scenario.worker === "gone") leftBehind(account, scenario);

    if (scenario.tokensUnseen) account.tokensUnseen = true;

    return account;
  }

  /** The names of the tokens an account holds. */
  function tokenNames(account: Account): string[] {
    return account.tokens.map((token) => String(token.name));
  }

  /** An account as the invariants read it: what stands, the names of its tokens, and the Worker's bindings, its record of the keys. */
  interface Census {
    readonly stands: ReturnType<typeof left>;
    readonly tokens: readonly string[];
    readonly bindings: readonly string[];
  }

  function censusOf(account: Account): Census {
    return { stands: left(account), tokens: tokenNames(account), bindings: bindingNames(account) };
  }

  /**
   * (ii) The Worker never goes while a key its record named, or the files of the bucket it binds, stay; while it stands its record is true: a key binding it holds names a key that stands, since the record is changed before a key goes;
   * with the Worker gone, the bucket poplin made never goes while a token of the upload key's name stays.
   */
  function recordHeld(scenario: Scenario, before: Census, after: Census): void {
    if (before.stands.worker === true && after.stands.worker === false) workerWent(scenario, before, after);

    if (after.stands.worker === true) recordTrue(after);

    // With the Worker gone nothing records the keys: the bucket's standing stands in, and a listing that hides the key hides it from the run too.
    if (before.stands.worker === false && !scenario.tokensUnseen && before.stands.buckets === 1 && after.stands.buckets === 0) expect(after.tokens).not.toContain("poplin upload key");
  }

  /** The keys a Worker's record names, by the bindings it holds. */
  function recordedKeys(bindings: readonly string[]): readonly string[] {
    return KEY_KINDS.flatMap((kind) => (bindings.includes(INSTALL_KEYS[kind].binding) ? [INSTALL_KEYS[kind].name] : []));
  }

  /** A Worker that went took every key its record named, and on R2 the files it bound, unless they stay by choice. */
  function workerWent(scenario: Scenario, before: Census, after: Census): void {
    for (const name of recordedKeys(before.bindings)) expect(after.tokens).not.toContain(name);

    if (scenario.storage === "r2" && scenario.data === "remove") expect(after.stands.buckets).toBe(0);
  }

  /** A Worker that stands holds no binding of a key that went: the record is changed before a key goes, so a binding held names a key that stands. */
  function recordTrue(after: Census): void {
    for (const name of recordedKeys(after.bindings)) expect(after.tokens).toContain(name);
  }

  /** (iii) A run that is done left nothing a row of its own said goes; a row of a kind the census does not read is a mistake of the census. */
  function doneMeansGone(run: Removed<Where>, account: Account): void {
    if (!run.ok || !run.ready) return;

    expect(run.rows.filter((row) => row.state === "remove" && GONE[row.object]?.(account) !== true).map((row) => row.object)).toEqual([]);
  }

  /** The rules poplin makes in a phase, by the refs the install gives them. */
  const RULES = {
    "Redirect rule": { phase: "http_request_dynamic_redirect", refs: [INSTALL_OBJECTS.httpsRef] },
    "WAF rule": { phase: "http_request_firewall_custom", refs: [INSTALL_OBJECTS.outsideRef, INSTALL_OBJECTS.botsRef, INSTALL_OBJECTS.apiRef] },
    "Rate rule": { phase: "http_ratelimit", refs: [INSTALL_OBJECTS.rateRef] },
  } as const;

  /** Whether a phase of the zone still holds a rule of poplin's. */
  function holdsRule(account: Account, kind: keyof typeof RULES): boolean {
    const { phase, refs } = RULES[kind];

    return (account.rulesets[phase]?.rules ?? []).some((rule) => (refs as readonly string[]).includes(String(rule.ref)));
  }

  /** Whether the resource a row of the state `remove` names is gone from the account: every kind a removal under a domain can take. */
  const GONE: Readonly<Record<string, (account: Account) => boolean>> = {
    Worker: (account) => account.noWorker === true,
    "R2 bucket": (account) => !account.buckets.some((bucket) => bucket.name === "poplin-sites") && account.objects.length === 0,
    "D1 database": (account) => account.databases.length === 0,
    Key: (account) => !tokenNames(account).includes("poplin kept key"),
    "Upload key": (account) => !tokenNames(account).includes("poplin upload key"),
    Workflow: (account) => account.workflows.length === 0,
    "Access application": (account) => account.applications.length === 0,
    "Access policy": (account) => account.policies.length === 0,
    "Worker route": (account) => account.routes.length === 0,
    "DNS record": (account) => account.records.length === 0,
    "Redirect rule": (account) => !holdsRule(account, "Redirect rule"),
    "WAF rule": (account) => !holdsRule(account, "WAF rule"),
    "Rate rule": (account) => !holdsRule(account, "Rate rule"),
    "Redirect ruleset": (account) => account.rulesets[RULES["Redirect rule"].phase] === undefined,
    "WAF ruleset": (account) => account.rulesets[RULES["WAF rule"].phase] === undefined,
    "Rate ruleset": (account) => account.rulesets[RULES["Rate rule"].phase] === undefined,
    "Budget alert": (account) => !account.alerts.some((alert) => alert.name === BUDGET_ALERT.name),
    "Certificate alert": (account) => !account.alerts.some((alert) => alert.name === CERTIFICATE_ALERT.name),
  };

  // Drift: the answers to the look and the refusals of the deletions combine into more sequences than a table names, and one of them took something unconfirmed, took a record before what it vouched for, or said done over a step that failed.
  // The three rules, over every sequence at once: (i) nothing goes unless the word typed is the one the plan that runs asks; (ii) a record, the Worker or with it gone the bucket poplin made, never goes while a key or the files it vouches for stay;
  // (iii) a run that is done left nothing it meant to remove.
  test(
    "a dry run, then a run with its word, under any account, any answers to the look, and any refused changes: nothing goes on a word of another plan, no record goes before what it vouches for, and done means gone",
    async () => {
      await fc.assert(
        fc.asyncProperty(SCENARIO, async (scenario) => {
          const account = await accountOf(scenario);
          const refuseAs = ANSWERS[scenario.answer];
          const dry = await removedBehind(account, { refuse: scenario.dryRefused, refuseAs }, { run: "dry-run", data: scenario.data });
          const plan = await removedBehind(account, { refuse: scenario.runRefused, refuseAs }, { run: "dry-run", data: scenario.data });
          const before = censusOf(account);
          const typed = dry.ok ? dry.confirm : undefined;
          const run = await removedBehind(account, { refuse: [...scenario.runRefused, ...scenario.changesRefused], refuseAs }, applyOf(typed, scenario.data));
          const after = censusOf(account);

          // (i) A run that did not go changed nothing; a word that is not the one the run's own plan asks, none included either way, never goes.
          if (!run.ok) expect(after).toEqual(before);

          if (plan.ok && plan.confirm !== typed) expect(run).toMatchObject({ ok: false, why: "not_confirmed" });

          recordHeld(scenario, before, after);
          doneMeansGone(run, account);
        }),
        { numRuns: 60 },
      );
    },
    120_000,
  );
});

// Drift: an uninstall stopped at its first DNS deletion went on through every kind, each call aborted and tried again by the SDK, 28 fetches past the time a stopped run has: the process would have ended before
// the value was written. The run through the command and the provider together, as a person meets it.
test("an uninstall stopped at its first DNS deletion ends as the cancel it is after that one call, its rows kept", async () => {
  const account = await installedAccount("domain");
  const world = await worldOf(account);
  const cli = cliAccount();
  let stoppedAt: number | undefined;
  const fetch: Reach["fetch"] = async (input, init) => {
    const request = new Request(input, init);
    if (request.method === "DELETE" && new URL(request.url).pathname.includes("/dns_records/")) {
      stoppedAt ??= world.asked.length;
      cli.stop?.();
    }

    return world.reach.fetch(input, init);
  };
  const ran = await runLine("uninstall cloudflare --domain example.com --confirm poplin.example.com --yes --json", cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN }, providers: [PROVIDER], reach: { ...world.reach, fetch } });
  const value = jsonOf(ran);

  expect([ran.code, value.problem, value.run, (value.rows as unknown[]).length >= 1, stoppedAt !== undefined && world.asked.length - stoppedAt]).toEqual([1, "stopped", "apply", true, 1]);
});

// Drift: a run with `--yes` and no `--confirm` was told the confirmation did not match the word, as if one had been typed; the words say that the plan asks a word, which, and the option that gives it.
test("an uninstall run with --yes and no --confirm stops before anything goes, in words that name the word the plan asks and the option that gives it", async () => {
  const account = await installedAccount("domain");
  const world = await worldOf(account);
  const before = left(account);
  const ran = await runLine("uninstall cloudflare --domain example.com --yes --json", cliAccount(), { env: { POPLIN_INSTALL_TOKEN: TOKEN }, providers: [PROVIDER], reach: world.reach });
  const value = jsonOf(ran);

  expect([ran.code, value.problem, left(account), JSON.stringify(value).includes("This plan asks for a confirmation word: rerun with --confirm poplin.example.com. Nothing changed.")]).toEqual([1, "not_confirmed", before, true]);
});

// Drift: the settings change that drops the key bindings was tried again by the SDK after the wait Cloudflare named, and a stop during that wait slept it through, twelve seconds past the time a stopped run has:
// the value was never written. The change is sent once, so the wait is its answer, and the stop ends the run at the next call.
test("an uninstall whose settings change Cloudflare asks to wait for, longer than a stopped run's time, ends as the cancel it is within that time once stopped", async () => {
  const account = await installedAccount("domain", { refuse: `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`, refuseAs: { status: 429, code: 10000 }, refuseAfter: 12 });
  const world = await worldOf(account);
  const cli = cliAccount();
  const fetch: Reach["fetch"] = async (input, init) => {
    const response = await world.reach.fetch(input, init);
    if (response.status === 429) cli.stop?.();

    return response;
  };
  const started = Date.now();
  const ran = await runLine("uninstall cloudflare --domain example.com --confirm poplin.example.com --yes --json", cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN }, providers: [PROVIDER], reach: { ...world.reach, fetch } });
  const took = Date.now() - started;
  const value = jsonOf(ran);

  expect([ran.code, value.problem, (value.rows as unknown[]).length >= 1, took < LAST_WORDS_MS, ran.slept]).toEqual([1, "stopped", true, true, []]);
});

describe("a removal of an install whose records are in a database of the person's own", () => {
  /** The database the install names, and its token, made up. */
  const OWN_DATABASE = { url: "https://my-database-example.turso.io" } as const;
  const TOKEN_GIVEN = "example-database-token";

  /** What the row of the database says, by what the run leaves: a run, a dry run, and the Worker staying as the record of what failed. */
  const LEFT = {
    gone: "my-database-example.turso.io: your own database is left as it is; the install's records are its tables: drop them yourself, or delete the database",
    planned: "my-database-example.turso.io: your own database will be left as it is; once the run is through, remove the install's records yourself: drop its tables, or delete the database",
    kept: "my-database-example.turso.io: your own database is left as it is, the install's records with it",
  } as const;

  /** The install under the domain whose records are in that database, with its files in the bucket poplin makes or in a bucket of the person's own; as a removal's line names it, with the token and without. */
  const PLACES = {
    install: readPlace([["domain", "example.com"], ["database", "libsql"], ["database-url", OWN_DATABASE.url]], { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN }),
    both: readPlace([["domain", "example.com"], ["database", "libsql"], ["database-url", OWN_DATABASE.url], ["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"], ["region", "us-east-1"]], {
      POPLIN_DATABASE_TOKEN: TOKEN_GIVEN,
      POPLIN_STORAGE_KEY_ID: "AKIAEXAMPLE",
      POPLIN_STORAGE_KEY_SECRET: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    }),
    tokened: readPlace([["domain", "example.com"]], { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN }, "remove"),
  } as const;

  /** Read a place from options and variables a test wrote by hand, as the work's line names it: an install's reads the database options, a removal's the token's variable as the environment holds it; a refusal is a mistake in the test. */
  function readPlace(flags: readonly (readonly [string, string])[], env: Readonly<Record<string, string>>, work: "install" | "remove" = "install"): Where {
    const read = installer.read({ flags: new Map(flags), env, work });
    if (!read.ok) throw new Error(`the test's place was refused: ${JSON.stringify(read)}`);

    return read.where;
  }

  /** An account an install was made in on the person's own database, with the server it was made against; the bucket poplin makes holds two files, as every account here. */
  async function ownAccount(place: Where = PLACES.install, changes: Partial<Account> = {}): Promise<{ readonly account: Account; readonly server: ReturnType<typeof ownDatabaseOf> }> {
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const server = ownDatabaseOf(OWN_DATABASE, TOKEN_GIVEN);
    const world = await worldOf(account, { ...bucketOf(place), ...server.meets });
    const found = await installer.find(KEY, place, world.reach, "install");
    if (found.state !== "none") throw new Error(`the test's install could not start: ${found.state}`);

    const made = await installer.install(found, place, LOGIN, "apply", world.reach, () => undefined);
    if (!made.ok || !made.ready) throw new Error(`the test's install was not made: ${JSON.stringify(made)}`);

    const objects = place.storage.kind === "r2" ? [{ key: "a/index.html", size: 10 }, { key: "b.css", size: 5 }] : [];

    return { account: Object.assign(account, { objects }, changes), server };
  }

  /** Find, then remove, in one stand-in world that meets the server. */
  async function removedOwn(account: Account, removal: Removal, where: Where, meets: Parameters<typeof worldOf>[1]): Promise<{ readonly done: Removed<Where>; readonly found: Found<Where, Place>; readonly asked: string[] }> {
    const world = await worldOf(account, meets);
    const found = await installer.find(KEY, where, world.reach, "remove");
    const done = await installer.remove(removable(found), where, removal, world.reach, () => undefined);

    return { done, found, asked: world.asked.map((entry) => `${entry.method} ${entry.path}`) };
  }

  /** The rows of a removal of such an install: the domain's rows, with the person's database after the Worker in place of the install's. */
  function ownRows(left: keyof typeof LEFT): string[] {
    return ROWS.domain.flatMap((row) => (row.startsWith("D1 database |") ? [`Database | stay | ${LEFT[left]}`] : [row]));
  }

  // Drift: the database is the person's, so a removal lists no D1 database, deletes none, and touches nothing of the server: a run that reached for the database poplin makes would skip a stranger's or delete the wrong one.
  test("a dry run and the run leave the database as it is and say what to remove by hand, list no D1 database, and send nothing to the D1 API or to the server", async () => {
    const { account, server } = await ownAccount();
    const ran = server.fake.ran.length;
    const dry = await removedOwn(account, DRY, KINDS.domain.where, server.meets);
    const run = await removedOwn(account, applyOf(KINDS.domain.confirm), KINDS.domain.where, server.meets);

    expect([dry.found.state, shown(dry.done), shown(run.done), run.done.ok && run.done.ready]).toEqual(["whole", ownRows("planned"), ownRows("gone"), true]);
    expect([[...dry.asked, ...run.asked].filter((call) => call.includes("/d1/")), server.fake.ran.length - ran, account.databases]).toEqual([[], 0, []]);
  });

  // Drift: data kept by choice stays with its records named; and where the Worker stays as the record of what failed, the records stay with it, where the dry run, which cannot know the refusal, promised the removal.
  test("a run that keeps the data says the records stay with the database; one that could not remove the Worker says they stay with it, after a dry run that promised the removal", async () => {
    const { account, server } = await ownAccount();
    const kept = await removedOwn(account, applyOf(KINDS.domain.confirm, "keep"), KINDS.domain.where, server.meets);
    const held = await ownAccount(PLACES.install, { refuse: `DELETE /accounts/${ACCOUNT}/workers/scripts/poplin`, refuseAs: { status: 400, code: 7000 } });
    const planned = await removedOwn(held.account, DRY, KINDS.domain.where, held.server.meets);
    const failed = await removedOwn(held.account, applyOf(KINDS.domain.confirm), KINDS.domain.where, held.server.meets);
    const database = (done: Removed<Where>): string[] => shown(done).filter((row) => row.startsWith("Database |"));

    expect([database(kept.done), database(planned.done), database(failed.done), undoneRows(failed.done)]).toEqual([
      [`Database | keep | ${LEFT.kept}`],
      [`Database | stay | ${LEFT.planned}`],
      [`Database | stay | ${LEFT.kept}`],
      ["Worker | fail"],
    ]);
  });

  /** Seed the server's database with the install's folders, as the real schema records them: a site's, a pending upload's, and a removed site's. */
  async function foldersIn(server: ReturnType<typeof ownDatabaseOf>): Promise<void> {
    const owner = "owner@example.com";
    await new LibsqlDriver({ ...OWN_DATABASE, token: TOKEN_GIVEN }, { fetch: server.fake.fetch }).batch([
      {
        sql: "INSERT INTO sites (id, name, folder, access, search_engines, live_version, next_version, owner, created_at, updated_at) VALUES (?1, ?1, ?2, 'private', 0, 1, 2, ?3, 0, 0)",
        params: ["site00000001", "folder0000000001", owner],
      },
      { sql: "INSERT INTO uploads (id, folder, number, owner, plan, manifest, bytes, files, created_at) VALUES (?1, ?2, 1, ?3, '{}', '{}', 0, 1, 0)", params: ["upload0000000001", "pending000000001", owner] },
      { sql: "INSERT INTO leftovers (folder) VALUES (?1)", params: ["removed000000001"] },
    ]);
  }

  // Drift: with the files in a bucket of the person's own too, the folders to clear by hand are recorded on the server: the look asks for the token to read them with, and the row names them from the server's answer.
  test("with the files in a bucket of the person's own too, the look asks for the token, the folders are read from the server through the question's answer, and a server that refuses the token holds the bucket's row and the Worker", async () => {
    const { account, server } = await ownAccount(PLACES.both);
    await foldersIn(server);
    const meets = { ...bucketOf(PLACES.both), ...server.meets };
    const world = await worldOf(account, meets);
    const asked = await installer.find(KEY, KINDS.domain.where, world.reach, "remove");
    const answered = asked.state === "choice" ? asked.question.answer(TOKEN_GIVEN) : undefined;
    if (answered?.ok !== true) throw new Error(`the look asked nothing: ${asked.state}`);

    const run = await removedOwn(account, applyOf(KINDS.domain.confirm), answered.where, meets);
    const bucket = (done: Removed<Where>): string[] => shown(done).filter((row) => row.startsWith("Bucket |"));
    const refusing = await ownAccount(PLACES.both);
    const refused = await removedOwn(refusing.account, applyOf(KINDS.domain.confirm), PLACES.tokened, { ...bucketOf(PLACES.both), ...ownDatabaseOf(OWN_DATABASE, "another-token").meets });
    const folders = "the install's files are its folders under that one (folder0000000001, pending000000001, removed000000001): remove those folders yourself; an adopted folder may hold others' folders of the same shape, which are not the install's";

    expect([asked.state === "choice" ? asked.question.key : asked.state, bucket(run.done), run.done.ok && run.done.ready, server.fake.ran.some((step) => step.sql.startsWith("SELECT folder FROM sites"))]).toEqual([
      "database_token",
      [`Bucket | stay | my-bucket at s3.example.com, under poplin/: your own bucket is left as it is; ${folders}`],
      true,
      true,
    ]);
    expect([bucket(refused.done), undoneRows(refused.done)]).toEqual([
      ["Bucket | fail | my-bucket at s3.example.com, under poplin/: the install's folders under that one could not be read from the database that records them: the server refused the token"],
      ["Bucket | fail", "Worker | not-run"],
    ]);
  });

  // Drift: the removal's form, where a permission is added, is named by the records the Worker binds, not by the line, which names no database: a link made of the line asked for the D1 right on an install that has no D1 database.
  test("a blocked row's way to the token form asks for no D1 right on an install whose records are in a database of the person's own, no R2 right on one whose files are in a bucket of theirs, and both on one on D1 and R2", async () => {
    const lacking = { refuse: `DELETE /accounts/${ACCOUNT}/workers/scripts/poplin`, refuseAs: { status: 403, code: 10000 } };
    const own = await ownAccount(PLACES.install, lacking);
    const made = await installedAccount("domain", lacking);
    const bucketed = await installedAccount("domain", lacking, undefined, ownPlace());
    const keysOf = (address: string): string[] => JSON.parse(decodeURIComponent(new URL(address).searchParams.get("permissionGroupKeys") ?? "[]")).map((right: { readonly key: string }) => right.key);
    const keys = (done: Removed<Where>): string[] => (done.ok ? done.blocked : []).flatMap((block) => keysOf(block.address));
    const blockedOwn = await removedOwn(own.account, applyOf(KINDS.domain.confirm), KINDS.domain.where, own.server.meets);
    const blockedMade = await removed(made, "domain", applyOf(KINDS.domain.confirm));
    const blockedBucketed = await removed(bucketed, "domain", applyOf(KINDS.domain.confirm));
    const rights = (done: Removed<Where>): readonly [boolean, boolean] => [keys(done).includes("d1"), keys(done).includes("workers_r2")];

    expect([undoneRows(blockedOwn.done).includes("Worker | block"), rights(blockedOwn.done), rights(blockedMade.done), undoneRows(blockedBucketed.done).includes("Worker | block"), rights(blockedBucketed.done)]).toEqual([
      true,
      [false, true],
      [true, true],
      true,
      [true, false],
    ]);
  });
});
