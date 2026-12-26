// A whole install against an account at the fake API, a release published from the repository's own Worker configuration, and an install that answers.
// Without these a dry run could promise what a run does not make, a first upload could lose a binding, a run that stopped could not be run again, or one kind of install could gain a piece the other lacks.

import { dequal } from "dequal";
import { afterAll, describe, expect, test } from "bun:test";
import { type Login, parseLogin } from "@poplin/core/src/auth/logins";
import { type Found, type Installed, type Installer, LAST_WORDS_MS, type Reach, type Read, type Run, type Startable, type Token, type TokenForm, type Unanswered } from "@poplin/core/src/install/installer";
import type { Place, Where } from "../../../../src/shared/install/first/find";
import { installer } from "../../../../src/shared/install/first/installer";
import { ACCOUNT, type Account, emptyAccount, KEY_VALUE_START, TOKEN } from "../support/fake-install";
import { after } from "../../../../../../cli/src/install/line/command";
import { withThen } from "../../../../../../cli/src/install/report";
import { lineAt } from "../support/line";
import { ownBucketOf, ownDatabaseOf, readOnlyOf, RELEASE, worldOf } from "../support/fake-reach";
import { closeFakes } from "@poplin/core/tests/database/libsql/support/fake-libsql";
import { LibsqlDriver } from "@poplin/core/src/database/libsql/driver";
import { OWN_SCHEMA } from "@poplin/core/src/database/open";
import { SqlDatabase } from "@poplin/core/src/database/sql-database";
import { migrate } from "../../../../../../core/src/migrations/migrate";
import { STEPS } from "../../../../../../core/src/migrations/registry";
import { defaultSettings } from "@poplin/core/src/records/settings";
import { jsonOf } from "../../../../../../cli/tests/commands/support/harness";
import { emptyAccount as cliAccount, runLine } from "../../../../../../cli/tests/install/support/stand-in";
import { type Store, storeOf } from "../support/fake-store";

// The servers in memory each keep a file of their own, which the file that made them removes once its cases ran.
afterAll(closeFakes);

/** The first login of every install here. */
const LOGIN = loginOf("owner@example.com");

/** The two users a database that was kept holds, the first of them first. */
const KEPT_USERS = [loginOf("first@example.com"), loginOf("second@example.com")] as const;

/** The token, in the form the provider takes. */
const KEY = tokenOf(TOKEN);

/** The two kinds of install: where each goes, and the dashboard's address. */
const KINDS = {
  domain: { where: placeOf({ flags: [["domain", "example.com"]] }), address: "https://poplin.example.com" },
  "no-domain": { where: placeOf({ flags: [["no-domain", true]] }), address: "https://poplin.example.workers.dev" },
} as const;

/** The options that put the files in a bucket of the person's own, by the name without the dashes. */
const OWN_BUCKET_FLAGS = [
  ["storage", "s3"],
  ["bucket", "my-bucket"],
  ["endpoint", "https://s3.example.com"],
  ["region", "us-east-1"],
] as const;

/** That bucket as the install reads it. */
const OWN_BUCKET = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/" } as const;

/** A key of that bucket, made up. */
const KEY_GIVEN = { id: "AKIAEXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" } as const;

/** The variables that give it. */
const KEY_ENV = { POPLIN_STORAGE_KEY_ID: KEY_GIVEN.id, POPLIN_STORAGE_KEY_SECRET: KEY_GIVEN.secret } as const;

/** An install under the domain whose files go to that bucket. */
const ON_OWN_BUCKET = { where: placeOf({ flags: [["domain", "example.com"], ...OWN_BUCKET_FLAGS], env: KEY_ENV }), address: "https://poplin.example.com" } as const;

/** A dry run, and a run. */
const [DRY, APPLY]: readonly [Run, Run] = ["dry-run", "apply"];

/** The optional rules of an install under a domain, each as its row says and carries it: the permission it needs, that permission, and what it is for, in the few words the token's form has for it. */
const LACKING = [
  ["Redirect rule", "Single Redirect: Edit", "http redirect"],
  ["WAF rule", "Zone WAF: Edit", "edge rules"],
  ["Rate rule", "Zone WAF: Edit", "edge rules"],
  ["Bot settings", "Bot Management: Edit", "bot blocking"],
].map(([object, right, extra]) => `${object} | needs ${right} | ${right} | ${extra}`);

/** What the row of an alert that is left out says and carries after a run: the permission as every other optional piece's, then that the install makes its alerts by itself too. */
const ITSELF = "needs Notifications: Edit, or wait a day: the install creates it | Notifications: Edit | alerts";

/** The Worker's own pieces of a new install, which both kinds make after the account's subdomain. */
const OWN = ["R2 bucket | make | poplin-sites", "D1 database | make | poplin", `Worker | make | poplin, runs ${RELEASE}`, "Cron trigger | make | */15 * * * *"];

/** A name for the subdomain of an account that has none. */
const NAMED = "your-name";

/** The call that gives an account its subdomain. */
const NAMING = `PUT /accounts/${ACCOUNT}/workers/subdomain`;

/** The call that gives the Worker its cron trigger. */
const SCHEDULING = `PUT /accounts/${ACCOUNT}/workers/scripts/poplin/schedules`;

/** What the row of a call Cloudflare refuses for the missing subdomain says, in place of its codes. */
const SET_ONE = "this account has no workers.dev subdomain. Set one under Workers & Pages in the Cloudflare dashboard";

/** The call that makes the install's bucket. */
const BUCKET_CREATE = `POST /accounts/${ACCOUNT}/r2/buckets`;

/** What Cloudflare refuses that call with while it still holds the name of a bucket that was removed. */
const NAME_HELD = { status: 409, code: 10073 };

/** The line a person is shown at each wait for that name. */
const HELD_WAIT = "Cloudflare still holds the bucket name poplin-sites after a removal. Retrying in 15 s";

/** The login, the variables, and the keys, which both kinds make alike; `host` and `sites` are what the login stands in front of. */
function shared(host: string, sites: string): string[] {
  return [
    "Login method | leave | Cloudflare",
    "Login method | make | One-time PIN",
    "Login method | make | Passkeys",
    `Access application | make | poplin: ${host}, ${sites}`,
    "Access policy | make | poplin logins",
    `Access application | make | poplin open paths: ${host}/api`,
    "Access policy | make | poplin open paths policy",
    "Worker variable | make | ACCESS",
    "Worker variable | make | ACCOUNT_ID",
    "Worker variable | make | FIRST_SETTINGS",
    "Worker variable | make | ZONE",
    "Key | make | poplin kept key",
    "Upload key | make | poplin upload key",
    "Worker logs | leave | enabled",
  ];
}

/**
 * Every row of a new install of a kind, in the order of the work.
 *
 * @param subdomain - the account's subdomain, and whether the run leaves it or makes it
 */
function rowsOf(kind: keyof typeof KINDS, subdomain: { readonly name: string; readonly state: "leave" | "make" } = { name: "example", state: "leave" }): string[] {
  const { name, state } = subdomain;
  const first = [`Account subdomain | ${state} | ${name}.workers.dev`, ...OWN];

  if (kind === "domain")
    return [
      ...first,
      "workers.dev route | change | disabled",
      "Public word | leave | page (public sites answer at <name>-page.example.com)",
      "DNS record | make | *.example.com",
      "DNS record | make | poplin.example.com",
      "Worker route | make | *-page.example.com/*",
      "Worker route | make | *-poplin.example.com/*",
      "Worker route | make | poplin.example.com/*",
      ...shared("poplin.example.com", "*-p-poplin.example.com"),
      "Redirect rule | make | https redirect",
      "WAF rule | make | API rule",
      "WAF rule | make | bots rule: also stops every method but GET and HEAD, and the paths *.php, /.env, /.env.*, /.git/, /wp-admin/, /cgi-bin/, /phpmyadmin",
      "WAF rule | make | outside pages rule",
      "Rate rule | make | rate rule",
      "Bot settings | change | zone bot switches",
      "Budget alert | make | poplin: usage charges reached 1 dollar",
      "Certificate alert | make | poplin: certificates of every domain of the account",
      "Workflow | make | poplin-jobs",
    ];

  return [
    ...first,
    `workers.dev route | change | enabled: poplin.${name}.workers.dev`,
    `Forwarder | make | poplin-private: https://poplin-private.${name}.workers.dev (private sites)`,
    `Forwarder | make | poplin-sites: https://poplin-sites.${name}.workers.dev (unlisted and public sites)`,
    ...shared(`poplin.${name}.workers.dev`, `poplin-private.${name}.workers.dev`),
    "Budget alert | make | poplin: usage charges reached 1 dollar",
    "Workflow | make | poplin-jobs",
  ];
}

/** Every row of a new install of each kind on an account that has its subdomain. */
const ROWS: Readonly<Record<keyof typeof KINDS, readonly string[]>> = { domain: rowsOf("domain"), "no-domain": rowsOf("no-domain") };

/** The calls each kind sends, pinned: to find an install, for a dry run, and for a run, with how many of the run's change something. */
const CALLS: Readonly<Record<keyof typeof KINDS, { readonly find: number; readonly dry: number; readonly run: number; readonly writes: number }>> = {
  domain: { find: 6, dry: 23, run: 55, writes: 26 },
  "no-domain": { find: 5, dry: 15, run: 41, writes: 20 },
};

function loginOf(text: string): Login {
  const login = parseLogin(text);
  if (!login.ok) throw new Error(`the test's login was refused: ${login.refusal}`);

  return login.value;
}

function tokenOf(text: string): Token {
  const token = installer.token(text);
  if (token === undefined) throw new Error("the test's token was refused");

  return token;
}

/** Read a place from options and variables a test wrote by hand; a refusal is a mistake in the test. */
function placeOf(given: { readonly flags?: readonly (readonly [string, string | true])[]; readonly env?: Readonly<Record<string, string>> }): Where {
  const read = installer.read({ flags: new Map(given.flags ?? []), env: given.env ?? {}, work: "install" });
  if (!read.ok) throw new Error(`the test's place was refused: ${JSON.stringify(read)}`);

  return read.where;
}

/** What the look says of data that was left behind: no mark says who made it. */
const BY_NAME = "It is matched by name only.";

/** What a row says of a database of poplin's name that somebody else filled. */
const OTHERS_TABLES = "matched by its name alone, and it holds tables that are not poplin's";

/** An account with nothing of poplin's in it, and no Worker. */
function fresh(changes: Partial<Account> = {}): Account {
  return { ...emptyAccount(), bindings: [], noWorker: true, ...changes };
}

/** The rows as the command shows them: a row that says to run something after carries the step, which the one formatter words, so a producer that drops the step shows here. */
function shown(done: Installed | Unanswered<Where>): string[] {
  if (!done.ok) return [`not run: ${done.why}`];

  return done.rows.map(withThen((then) => after(then, lineAt(undefined, undefined)))).map((row) => `${row.object} | ${row.state} | ${row.detail}`);
}

/** What a run can go on from; a test that finds anything else has made a mistake. */
function startable(found: Found<Where, Place>): Startable<Place, Where> {
  if (found.state === "leftover") return { ...found, state: "adopted" };

  if (found.state !== "none" && found.state !== "started") throw new Error(`nothing to go on from: ${found.state}`);

  return found;
}

/** What one find and one run left behind: what was found, what the run came to and told on the way, and every call of each. */
interface Outcome {
  readonly done: Installed | Unanswered<Where>;
  readonly found: Found<Where, Place>;
  readonly calls: { readonly find: number; readonly run: number; readonly writes: string[] };
  readonly world: Awaited<ReturnType<typeof worldOf>>;
  readonly said: string[];
}

/** Find, then run, in one stand-in world, at the place of the kind unless another is given. */
async function installed(account: Account, kind: keyof typeof KINDS, run: Run, meets: Parameters<typeof worldOf>[1] = {}, where: Where = KINDS[kind].where): Promise<Outcome> {
  const world = await worldOf(account, meets);
  const found = await installer.find(KEY, where, world.reach, "install");
  const sought = world.asked.length;
  const said: string[] = [];
  const done = await installer.install(startable(found), where, LOGIN, run, world.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));
  const sent = world.asked.slice(sought);

  return { done, found, world, said, calls: { find: sought, run: sent.length, writes: sent.filter((entry) => entry.method !== "GET").map((entry) => `${entry.method} ${entry.path}`) } };
}

describe.each(Object.keys(KINDS) as (keyof typeof KINDS)[])("a new install, %s", (kind) => {
  // Drift: a dry run that reads a piece another way than the run makes it would promise a list no run works through.
  test("a dry run lists the rows the run after it works through, the same objects in the same order, sends no change, and both send the pinned number of calls", async () => {
    const account = fresh();
    const before = structuredClone(account);
    const dry = await installed(account, kind, DRY);

    expect([shown(dry.done), dry.calls, account]).toEqual([[...ROWS[kind]], { find: CALLS[kind].find, run: CALLS[kind].dry, writes: [] }, before]);

    const run = await installed(account, kind, APPLY);

    expect(run.done.ok && dry.done.ok ? [run.done.rows, run.said] : []).toEqual(dry.done.ok ? [dry.done.rows, [...ROWS[kind]]] : []);
    expect([run.calls.find, run.calls.run, run.calls.writes.length]).toEqual([CALLS[kind].find, CALLS[kind].run, CALLS[kind].writes]);
    expect(run.done).toMatchObject({ ok: true, ready: true, blocked: [], release: RELEASE, address: KINDS[kind].address, proof: "reads" });
    expect(dry.done).toMatchObject({ ok: true, ready: true, blocked: [], release: RELEASE, address: KINDS[kind].address });
  });

  // Drift: a first upload has nothing to inherit, so a binding left out of it is one the Worker starts without, and one named `inherit` is refused.
  test("the first upload states the bucket, the database by its id, the Workflow, the Worker's name, its place, and the limiter, inherits nothing, and carries the release's version; the Worker then holds every variable and both keys", async () => {
    const account = fresh();
    const { calls } = await installed(account, kind, APPLY);
    const [upload] = account.uploads as { metadata: { bindings: unknown[]; annotations: unknown; main_module: string }; files: string[] }[];

    expect(calls.writes.filter((call) => call.includes("/workers/scripts/poplin"))[0]).toBe(`PUT /accounts/${ACCOUNT}/workers/scripts/poplin`);
    expect([account.uploads.length, upload?.files, upload?.metadata.main_module, upload?.metadata.annotations]).toEqual([1, ["worker.js", "worker.js.map"], "worker.js", { "workers/tag": RELEASE, "workers/message": `poplin ${RELEASE}, by its install` }]);
    expect(upload?.metadata.bindings).toEqual([
      { type: "r2_bucket", bucket_name: "poplin-sites", name: "SITES" },
      { type: "d1", database_id: "made-0", name: "DB" },
      { type: "workflow", workflow_name: "poplin-jobs", class_name: "PoplinJobs", name: "JOBS" },
      { type: "plain_text", text: "poplin", name: "WORKER_NAME" },
      { name: "INSTALL_PLACE", type: "plain_text", text: kind === "domain" ? "example.com" : "none" },
      { type: "ratelimit", namespace_id: "1001", simple: { limit: 1_000_000, period: 60 }, name: "MINUTE_LIMITS" },
      { name: "RELEASE", type: "plain_text", text: RELEASE },
    ]);
    const variables = ["ACCESS: json", "ACCOUNT_ID: plain_text", "FIRST_SETTINGS: json", "INSTALL_PLACE: plain_text", "RELEASE: plain_text", "WORKER_NAME: plain_text", "ZONE: json"];
    const bound = ["DB: d1", "JOBS: workflow", "KEPT_KEY: secret_text", "MINUTE_LIMITS: ratelimit", "SITES: r2_bucket", "UPLOAD_KEY: secret_text"];

    expect(account.bindings.map((binding) => `${binding.name}: ${binding.type}`).sort()).toEqual([...variables, ...bound].sort());
    expect([account.buckets, account.databases.length, account.crons, account.address, account.workflows]).toEqual([
      [{ name: "poplin-sites" }],
      1,
      ["*/15 * * * *"],
      { enabled: kind === "no-domain", previews_enabled: false },
      [{ name: "poplin-jobs", script_name: "poplin", class_name: "PoplinJobs" }],
    ]);
  });

  // Drift: an install that could not be run twice would leave a person with half an install and no way on but to delete it by hand.
  // The Worker that stands was uploaded by the run before, from the same release: a row that called its code unchecked would send a person looking for a fault there is none of.
  test("a run that stops at one piece says which, and the run after it goes on from what stands: nothing is made twice, the Worker is told with the release it runs, and the install is then found whole, with its version", async () => {
    const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    const stopped = await installed(account, kind, APPLY);

    expect([shown(stopped.done).slice(3), stopped.done.ok && stopped.done.ready]).toEqual([[`Worker | make | poplin, runs ${RELEASE}`, "Cron trigger | fail | */15 * * * *: refused with status 400 and codes 10001"], false]);

    delete account.refuse;
    const again = await installed(account, kind, APPLY);
    const stood = ["Account subdomain | leave | example.workers.dev", "R2 bucket | leave | poplin-sites", "D1 database | leave | poplin", `Worker | leave | poplin, runs ${RELEASE}`, "Cron trigger | change | */15 * * * *"];

    expect([again.found.state, shown(again.done).slice(0, 5), shown(again.done).slice(6), again.done.ok && again.done.ready]).toEqual(["started", stood, ROWS[kind].slice(6), true]);
    expect([account.uploads.length, account.buckets.length, account.databases.length, again.done.ok && again.done.release]).toEqual([1, 1, 1, RELEASE]);

    const world = await worldOf(account);

    expect(await installer.find(KEY, KINDS[kind].where, world.reach, "install")).toMatchObject({ state: "whole", version: RELEASE, address: KINDS[kind].address, newest: RELEASE });
    expect(world.asked.filter((entry) => entry.method !== "GET")).toEqual([]);
  });

  // Drift: a resumed install read and made poplin-sites in the account's own jurisdiction, whatever the Worker's binding named: beside a bucket bound by another name or in another jurisdiction, it made a second bucket,
  // which the Worker never read and no removal took.
  test("a run that goes on with a Worker whose bucket is bound by another name in another jurisdiction reads and leaves that bucket there; one bound beyond the API's jurisdictions fails the bucket's row, named, and makes none", async () => {
    const started = async (bucket: Readonly<Record<string, unknown>>): Promise<Account> => {
      const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
      await installed(account, kind, APPLY);
      delete account.refuse;
      account.bindings = account.bindings.map((binding) => (binding.name === "SITES" ? { ...binding, ...bucket } : binding));

      return account;
    };
    const bound = await started({ bucket_name: "photos", jurisdiction: "eu" });
    bound.buckets = [{ name: "photos", jurisdiction: "eu" }];
    const again = await installed(bound, kind, APPLY);
    const listed = again.world.asked.filter((entry) => entry.method === "GET" && entry.path.includes("/r2/buckets")).map((entry) => [entry.jurisdiction, entry.path.includes("name_contains=photos")]);

    expect([again.found.state, shown(again.done).filter((row) => row.startsWith("R2 bucket |")), again.done.ok && again.done.ready, listed, bound.buckets]).toEqual([
      "started",
      ["R2 bucket | leave | photos (in eu)"],
      true,
      [["eu", true], ["eu", true]],
      [{ name: "photos", jurisdiction: "eu" }],
    ]);

    // The bucket poplin made in a jurisdiction is read and left there, and its row says where it is: a bucket of the same name may stand in the account's own.
    const inEu = await started({ jurisdiction: "eu" });
    inEu.buckets = [{ name: "poplin-sites", jurisdiction: "eu" }];
    const resumed = await installed(inEu, kind, APPLY);

    expect([shown(resumed.done).filter((row) => row.startsWith("R2 bucket |")), resumed.done.ok && resumed.done.ready, resumed.calls.writes.includes(BUCKET_CREATE), inEu.buckets]).toEqual([
      ["R2 bucket | leave | poplin-sites (in eu)"],
      true,
      false,
      [{ name: "poplin-sites", jurisdiction: "eu" }],
    ]);

    const beyond = await started({ jurisdiction: "mars" });
    const stopped = await installed(beyond, kind, APPLY);

    expect([shown(stopped.done).filter((row) => row.startsWith("R2 bucket |")), stopped.done.ok && stopped.done.ready, stopped.calls.writes.includes(BUCKET_CREATE), beyond.buckets.length]).toEqual([
      ["R2 bucket | fail | poplin-sites (in mars): the Worker binds it in a jurisdiction this install cannot read"],
      false,
      false,
      1,
    ]);

    // poplin makes buckets under its own name alone, which its removal takes: a bucket of another name the account lacks is nothing a resume makes, and the row says the two ways out.
    const lacking = await started({ bucket_name: "photos", jurisdiction: "eu" });
    const unmade = await installed(lacking, kind, APPLY);
    const ways = "photos (in eu): the Worker binds a bucket the account does not have: make it yourself, or bind SITES to the bucket poplin makes on the Worker's Bindings page, then rerun";

    expect([shown(unmade.done).filter((row) => row.startsWith("R2 bucket |")), unmade.done.ok && unmade.done.ready, unmade.calls.writes.includes(BUCKET_CREATE), lacking.buckets]).toEqual([
      [`R2 bucket | fail | ${ways}`],
      false,
      false,
      [{ name: "poplin-sites" }],
    ]);
  });

  // Incident: an install right after a removal found no bucket of the name, was refused the name with 409 and code 10073, and stopped. A person who removes an install and makes it anew meets the same.
  test("a bucket name Cloudflare still holds after a removal is waited for on the command's clock, with the line that says why, and the install is made whole; one still held after 180 s fails the bucket's row, and the run after it goes on", async () => {
    const waited = await installed(fresh({ refuse: BUCKET_CREATE, refuseAs: NAME_HELD, refuseTimes: 2 }), kind, APPLY);
    const made = waited.calls.writes.filter((call) => call === BUCKET_CREATE).length;

    expect([shown(waited.done), waited.world.slept, waited.world.told, made, waited.calls.run]).toEqual([[...ROWS[kind]], [15_000, 15_000], [HELD_WAIT, HELD_WAIT], 3, CALLS[kind].run + 2]);

    const account = fresh({ refuse: BUCKET_CREATE, refuseAs: NAME_HELD });
    const stopped = await installed(account, kind, APPLY);
    const rows = ["Account subdomain | leave | example.workers.dev", "R2 bucket | fail | poplin-sites: refused with status 409 and codes 10073"];

    expect([shown(stopped.done).slice(0, 2), stopped.done.ok && stopped.done.ready, stopped.world.slept, account.buckets]).toEqual([rows, false, Array.from({ length: 12 }, () => 15_000), []]);

    delete account.refuse;
    const again = await installed(account, kind, APPLY);

    expect([shown(again.done), again.done.ok && again.done.ready, again.world.slept]).toEqual([[...ROWS[kind]], true, []]);
  });

  // Drift: no API switches Access on, so a run that called such an install done would hand over a dashboard nobody can log in to.
  test("on an account whose Access is off the login's rows are blocked, in the dry run as in the run, the rest is made, and the person is told what to switch on", async () => {
    const account = fresh({ accessOff: true });
    const dry = await installed(account, kind, DRY);
    const run = await installed(account, kind, APPLY);
    const off = "block | Access is off for the account";
    const login = [`Login method | ${off}`, `Access application | ${off}`, `Access policy | ${off}`, "Access application | block | poplin open paths: Access is off for the account"];
    const blocked = [...login, "Worker variable | block | ACCESS: written once the Access application exists"];

    expect(dry.found).toMatchObject({ state: "none", notes: [{ what: "login_off", address: `https://one.dash.cloudflare.com/${ACCOUNT}` }] });
    expect(shown(run.done)).toEqual(shown(dry.done));
    expect(shown(run.done).filter((row) => row.includes(" | block | "))).toEqual(blocked);
    expect(run.done).toMatchObject({ ok: true, ready: false, blocked: [{ what: "login_off" }], steps: [{ address: `https://one.dash.cloudflare.com/${ACCOUNT}` }] });
    expect(account.bindings.map((binding) => binding.name).sort()).toEqual(["ACCOUNT_ID", "DB", "FIRST_SETTINGS", "INSTALL_PLACE", "JOBS", "KEPT_KEY", "MINUTE_LIMITS", "RELEASE", "SITES", "UPLOAD_KEY", "WORKER_NAME", "ZONE"]);
  });

  // Drift: the login methods are the account's. One made beside the owner's own, or an application that offers every method of the account, would leave a user to choose among logins that are not theirs.
  test("an account with its own method that mails a code keeps it under its own name, gets passkeys beside it, and the guarded application offers those two and the account's own and no other", async () => {
    const theirs = { id: "their-code", name: "Email login", type: "onetimepin", config: {} };
    const account = fresh({ methods: [...emptyAccount().methods, theirs] });
    const { done } = await installed(account, kind, APPLY);
    const guarded = account.applications.find((application) => application.name === "poplin");
    const passkeys = account.methods.find((method) => method.type === "passkeys");

    expect([shown(done).filter((row) => row.startsWith("Login method")), done.ok && done.ready]).toEqual([["Login method | leave | Cloudflare", "Login method | leave | One-time PIN", "Login method | make | Passkeys"], true]);
    expect([account.methods.filter((method) => method.type === "onetimepin"), passkeys]).toEqual([[theirs], { id: "made-2", name: "Passkeys", type: "passkeys", config: { login_page_auto_prompt: false } }]);
    expect([guarded?.allowed_idps, guarded?.auto_redirect_to_identity]).toEqual([["method-cloudflare", "their-code", "made-2"], false]);
  });

  // Drift: a token made before the methods were part of an install may read them and make none. A run that stopped there, or called the install done, would leave users who cannot log in and no word of the permission.
  test("a token that may not make a login method is blocked at that row, which names the permission: the rest of the install is made, and the application offers the method that stands", async () => {
    const account = fresh({ refuse: `POST /accounts/${ACCOUNT}/access/identity_providers`, refuseMessage: "Authentication error" });
    const { done } = await installed(account, kind, APPLY);
    const right = "Access: Organizations, Identity Providers, and Groups: Edit";
    const rows = shown(done);

    const blocked = `Login method | block | One-time PIN: refused with status 403 and codes 10000. The account token lacks ${right}`;

    expect(rows.filter((row) => row.startsWith("Login method"))).toEqual(["Login method | leave | Cloudflare", blocked, "Login method | not-run | Passkeys"]);
    const offered = account.applications.find((application) => application.name === "poplin")?.allowed_idps;

    expect([rows.filter((row) => !row.startsWith("Login method")), account.methods, offered]).toEqual([ROWS[kind].filter((row) => !row.startsWith("Login method")), emptyAccount().methods, ["method-cloudflare"]]);
    expect(done).toMatchObject({ ok: true, ready: false, blocked: [{ what: "right_lacking", right }] });
  });

  // Drift: passkeys are new at Cloudflare. An account it makes none for must still get a whole install, whose users log in with the code alone.
  test("an account Cloudflare makes no passkeys for is whole with the email code alone: the passkeys' row is left out and says why, and the application offers the code beside the account's own method", async () => {
    const account = fresh({ noPasskeys: true });
    const { done } = await installed(account, kind, APPLY);
    const left = "Login method | leave-out | Passkeys: Cloudflare refused to add this login method: refused with status 400 and codes 12000. Users log in with an email code.";

    expect([shown(done).filter((row) => row.startsWith("Login method")), done.ok && done.ready, done.ok && done.blocked]).toEqual([["Login method | leave | Cloudflare", "Login method | make | One-time PIN", left], true, []]);
    expect(account.applications.find((application) => application.name === "poplin")?.allowed_idps).toEqual(["method-cloudflare", "made-1"]);
  });

  // Drift: every account comes with the method of its own members, so one without it had it removed. A run that made it, or stopped for it, would undo what the owner chose or leave no install.
  test("an account with no login method of its own members gets none: that row is left out and says so, the install is whole, and the application offers the code and the passkeys", async () => {
    const account = fresh({ methods: [] });
    const { done } = await installed(account, kind, APPLY);
    const left = "Login method | leave-out | Cloudflare: the account has none; users log in with an email code";

    expect([shown(done).filter((row) => row.startsWith("Login method")), done.ok && done.ready, done.ok && done.blocked]).toEqual([[left, "Login method | make | One-time PIN", "Login method | make | Passkeys"], true, []]);
    expect([account.methods.map((method) => method.type), account.applications.find((application) => application.name === "poplin")?.allowed_idps]).toEqual([["onetimepin", "passkeys"], ["made-0", "made-1"]]);
  });

  // Drift: a database of poplin's name may hold an earlier install's records, so a run takes it only once a person said to, and then leaves what it holds.
  test("data left behind is found as such, and a run that was told to use it leaves the database as it is and makes the rest", async () => {
    const account = fresh({ databases: [{ uuid: "database-9", name: "poplin" }] });
    const { found, done } = await installed(account, kind, APPLY);
    const [upload] = account.uploads as { metadata: { bindings: { name: string; database_id?: string }[] } }[];

    const words = `This account has a D1 database named poplin but no poplin Worker. It may hold an earlier install's sites and records. ${BY_NAME}`;
    const bound = upload?.metadata.bindings.find((binding) => binding.name === "DB")?.database_id;

    expect(found).toMatchObject({ state: "leftover", words, address: `https://dash.cloudflare.com/${ACCOUNT}/workers/d1` });
    expect([shown(done)[2], done.ok && done.ready, account.databases, bound]).toEqual(["D1 database | leave | poplin (empty; matched by its name alone)", true, [{ uuid: "database-9", name: "poplin" }], "database-9"]);
  });

  // Drift: the name is a common one. A database that holds tables and none of poplin's schema steps is somebody else's records: a run that took it would let the Worker write its schema beside them, and a later removal would delete all of it.
  // Its row is the run's first, on an account with no subdomain and a name given for one: nothing is made beside such a database, the account's subdomain neither.
  test.each([
    ["tables that are not poplin's", { tables: ["invoices"] }, [], [`D1 database | block | poplin: ${OTHERS_TABLES}: not reused, but an install needs a database with this name`], false, 0],
    ["an answer that is no list of tables", { tables: "failed" }, [], ["D1 database | fail | poplin: no answer from Cloudflare"], false, 0],
    [
      "poplin's schema steps, beside a bucket of the name",
      "records",
      ["poplin-sites"],
      [`Account subdomain | make | ${NAMED}.workers.dev`, "R2 bucket | leave | poplin-sites (matched by its name alone)", "D1 database | leave | poplin (matched by its name alone; poplin's by its schema steps)"],
      true,
      1,
    ],
  ] as const)("a database of poplin's name left behind with %s: the dry run and the run say which, and only poplin's is used", async (_holds, holds, buckets, rows, ready, uploads) => {
    // A database of poplin's is read for the settings it holds, so this one holds the records of an install whose user is the first login.
    const held = holds === "records" ? { store: await storeOf(LOGIN) } : holds;
    const account = fresh({ subdomain: undefined, databases: [{ uuid: "database-9", name: "poplin" }], buckets: buckets.map((name) => ({ name })), ...held });
    const named: Where = { ...KINDS[kind].where, subdomain: { value: NAMED, from: "line" } };
    const dry = await installed(account, kind, DRY, {}, named);
    const run = await installed(account, kind, APPLY, {}, named);

    expect([shown(dry.done).slice(0, rows.length), dry.done.ok && dry.done.ready]).toEqual([[...rows], ready]);
    expect([shown(run.done).slice(0, rows.length), run.done.ok && run.done.ready, account.uploads.length, account.buckets.length]).toEqual([[...rows], ready, uploads, uploads]);
    expect(account.subdomain).toBe(ready ? NAMED : undefined);
  });

  // Drift: the key's value and the token are secrets of the run. A row, a step, or a block that held one would print it.
  test("no row, step, or block of a run holds the token or the value of a key it made", async () => {
    const { done } = await installed(fresh(), kind, APPLY);
    const told = JSON.stringify(done);

    expect([told.includes(TOKEN), told.includes(KEY_VALUE_START), done.ok]).toEqual([false, false, true]);
  });
});

/** What the Direct uploads row says: on a dry run, that the run decides; on the run, what the probe found. */
const DIRECT = {
  planned: "decided by the install: on where the bucket writes a key once, off where it writes one twice; one that takes a signed upload with the wrong hash is refused",
  on: "on: an upload's files go to the bucket straight",
} as const;

/** The bucket's words at the head of its rows. */
const BUCKET_WORDS = "my-bucket at s3.example.com, under poplin/";

/**
 * Every row of a new install under the domain whose files go to a bucket of the person's own: the domain's rows, with the bucket's own in place of the install's bucket and its upload key, and the variable that names the bucket.
 *
 * @param variable - the state of the bucket's variable: the first upload states it, so a run finds it in place and a dry run would make it
 */
function ownRows(direct: string, variable: "make" | "leave"): string[] {
  return rowsOf("domain").flatMap((row) => {
    if (row === "R2 bucket | make | poplin-sites") return [`Bucket | leave | ${BUCKET_WORDS}`, `Direct uploads | make | ${direct}`];

    if (row === "Worker variable | make | FIRST_SETTINGS") return [row, `Worker variable | ${variable} | STORAGE`];

    // A dry run's row says the run tries the key first; the run's says it was written.
    if (row === "Upload key | make | poplin upload key") return [`Storage key | make | STORAGE_KEY${variable === "make" ? ": written once the bucket takes a write, a read, and a delete with the key" : ""}`];

    return [row];
  });
}

/** The bucket of the person's own in memory, taking the key given or another. */
function ownBucket(key: { readonly id: string; readonly secret: string } = KEY_GIVEN): ReturnType<typeof ownBucketOf> {
  return ownBucketOf(OWN_BUCKET, key);
}

describe("a new install whose files go to a bucket of the person's own", () => {
  // Drift: the newest published Worker kept its files in R2 alone, and the install uploaded it with STORAGE and no SITES: a Worker that builds its store on SITES as it starts, and fails its first storage
  // operation. The manifest states what its Worker serves, and the install, new or going on from a standing Worker, holds the release to the bucket before anything is made.
  test("a newest release of R2 alone stops a new install on a bucket of the person's own before anything is made; a standing Worker's release of R2 alone stops its resume, with the way past it by the newest release", async () => {
    const own = ownBucket();
    const block = (why: string): string => `Bucket | block | ${BUCKET_WORDS}: ${why}`;
    const r2Only = (named: string, way: string): string => block(`${named} keeps its files in the bucket poplin makes alone: ${way}`);
    const [removeAndRerun, newerRelease] = ["remove the Worker at Cloudflare, then run the install again", "a bucket of your own needs a newer release"];
    // A new install: the newest release's manifest says what its Worker serves; the account stands as it was, and Cloudflare is sent no change.
    const fresh1 = fresh();
    const looked = await worldOf(fresh1, { ...own.meets, r2Only: true });
    const found = await installer.find(KEY, ON_OWN_BUCKET.where, looked.reach, "install");
    const before = structuredClone(fresh1);
    const said: string[] = [];
    const done = await installer.install(startable(found), ON_OWN_BUCKET.where, LOGIN, APPLY, looked.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));
    const writes = looked.asked.filter((entry) => entry.method !== "GET").length;

    expect([said, done.ok && done.ready, dequal(fresh1, before), writes]).toEqual([[r2Only(`the newest release ${RELEASE}`, newerRelease)], false, true, 0]);

    // A resume: the Worker stood from a run that stopped after its first upload. At the newest release, now of R2 alone, the way is a newer release; at an older release of R2 alone, with a newest that
    // serves the bucket, the way is to remove the Worker and install again; at an older one that serves it, the resume goes on.
    const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    const stopped = await installed(account, "domain", APPLY, own.meets, ON_OWN_BUCKET.where);
    delete account.refuse;
    const atNewest = await installed(account, "domain", APPLY, { ...own.meets, r2Only: true }, ON_OWN_BUCKET.where);
    const release = account.bindings.find((binding) => binding.name === "RELEASE");
    if (release === undefined || release.type !== "plain_text") throw new Error("the test's Worker states no release");

    release.text = "0.0.9";
    const older = (page: "whole" | "r2"): Parameters<typeof worldOf>[1] => ({ ...own.meets, older: { "0.0.9": { schema: OWN_SCHEMA, page } } });
    const olderR2 = await installed(account, "domain", APPLY, older("r2"), ON_OWN_BUCKET.where);
    const goesOn = await installed(account, "domain", APPLY, older("whole"), ON_OWN_BUCKET.where);

    // The hold comes before anything is read: the blocked resume on D1 lists no D1 database.
    const d1Reads = atNewest.world.asked.slice(atNewest.calls.find).filter((entry) => entry.path.includes("/d1/")).length;

    expect([stopped.done.ok && stopped.done.ready, atNewest.found.state, atNewest.said, d1Reads, olderR2.said, goesOn.done.ok && goesOn.done.ready, goesOn.done.ok && goesOn.done.release]).toEqual([
      false,
      "started",
      [r2Only(`the standing Worker's release ${RELEASE}`, newerRelease)],
      0,
      [r2Only("the standing Worker's release 0.0.9", removeAndRerun)],
      true,
      "0.0.9",
    ]);
  });

  // Drift: the bucket is the person's, so the install makes none at Cloudflare, mints no key for one, and asks the token for no right to one; the Worker is told the bucket and given its key in the one change with the variables.
  // A row, a call, or a binding of the install's own bucket here would make an install that pays for a bucket nobody reads, or a token form that asks for a right nobody uses.
  // The bucket is asked as an S3 bucket answers: a listing by the look and by the probe, the probe's three signed writes and its removal on the run, and nothing on a dry run but the listings.
  test("a dry run and the run list the bucket as the person's with the way an upload goes, make no bucket and no upload key, write the bucket and its key onto the Worker, and send nothing to the storage API", async () => {
    const account = fresh();
    const own = ownBucket();
    const dry = await installed(account, "domain", DRY, own.meets, ON_OWN_BUCKET.where);
    const run = await installed(account, "domain", APPLY, own.meets, ON_OWN_BUCKET.where);
    const sent = [...dry.world.asked, ...run.world.asked].map((entry) => entry.path);
    const [upload] = account.uploads as { metadata: { bindings: { name: string }[] } }[];
    const storage = account.bindings.find((binding) => binding.name === "STORAGE");

    expect([shown(dry.done), shown(run.done), run.done.ok && run.done.ready, dry.calls.writes]).toEqual([ownRows(DIRECT.planned, "make"), ownRows(DIRECT.on, "leave"), true, []]);
    expect([own.fake.asked, [...own.fake.objects.keys()]]).toEqual([["list", "list", "list", "list", "put", "put", "head", "put", "delete"], []]);
    expect([account.buckets, account.tokens.map((token) => token.name), sent.filter((path) => path.includes("/r2/")), upload?.metadata.bindings.map((binding) => binding.name).includes("SITES")]).toEqual([[], ["poplin kept key"], [], false]);
    expect(account.bindings.map((binding) => `${binding.name}: ${binding.type}`).sort()).toEqual(
      [
        ...["ACCESS: json", "ACCOUNT_ID: plain_text", "DB: d1", "FIRST_SETTINGS: json", "INSTALL_PLACE: plain_text", "JOBS: workflow", "KEPT_KEY: secret_text", "MINUTE_LIMITS: ratelimit"],
        ...["RELEASE: plain_text", "STORAGE: json", "STORAGE_KEY: secret_text", "WORKER_NAME: plain_text", "ZONE: json"],
      ],
    );
    expect([storage?.json, JSON.stringify([dry.done, run.done]).includes(KEY_GIVEN.secret)]).toEqual([{ ...OWN_BUCKET, direct_uploads: true }, false]);
  });

  // Drift: a resumed install once skipped the look into its folder: an object named in a way the install cannot read, put there after the first run, was taken, and the install failed its every sweep. Its own objects hold the folder, which stops no resume.
  // Told to pick another folder, as a fresh install is, a resume looped: the install goes on in its own folder alone, so the object is named and goes.
  test("a run that stopped after its first upload is refused on its rerun once the folder holds an object the install cannot read, named to be moved, and goes on over plain objects without being asked to adopt them", async () => {
    const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    const own = ownBucket();
    const stopped = await installed(account, "domain", APPLY, own.meets, ON_OWN_BUCKET.where);
    delete account.refuse;
    own.fake.objects.set("poplin/a.txt", { bytes: new Uint8Array(1), type: null, etag: '"a"', sha256: undefined });
    const plain = await installer.find(KEY, ON_OWN_BUCKET.where, (await worldOf(account, own.meets)).reach, "install");
    own.fake.objects.set("poplin/b//file.txt", { bytes: new Uint8Array(2), type: null, etag: '"f"', sha256: undefined });
    const foreign = await installer.find(KEY, ON_OWN_BUCKET.where, (await worldOf(account, own.meets)).reach, "install");

    const words = `${BUCKET_WORDS} holds an object named in a way the install cannot read, which it did not write: move or delete it, then rerun this command. The object: "poplin/b//file.txt"`;

    expect([stopped.done.ok && stopped.done.ready, plain.state, foreign]).toEqual([false, "started", { state: "refused", why: "unreachable", words }]);
  });

  // Drift: after a removal that kept the data, the folder holds the install's files beside the records left behind, and the look told the person to pick an empty folder: an install that adopted the records there pointed them at an empty folder.
  // Beside records, the folder is where they say the files are; with none, the folder is somebody's, and the words say the ways out as before.
  test("a folder that holds objects beside a database left behind is found as a leftover whose words say to adopt the records and the folder together, and without the database to pick another folder or adopt", async () => {
    const own = ownBucket();
    own.fake.objects.set("poplin/a.txt", { bytes: new Uint8Array(1), type: null, etag: '"a"', sha256: undefined });
    const beside = await installer.find(KEY, ON_OWN_BUCKET.where, (await worldOf(fresh({ databases: [{ uuid: "database-9", name: "poplin" }] }), own.meets)).reach, "install");
    const alone = await installer.find(KEY, ON_OWN_BUCKET.where, (await worldOf(fresh(), own.meets)).reach, "install");
    const wordsOf = (found: Found<Where, Place>): string => (found.state === "leftover" ? found.words : found.state);

    expect([beside.state, wordsOf(beside).endsWith(`${BUCKET_WORDS} holds objects under the folder, where the records left behind say the install's files are: rerun with --adopt to take the records and the folder together.`)]).toEqual(["leftover", true]);
    expect([alone.state, wordsOf(alone).includes("Pick an empty folder with --prefix, or rerun with --adopt")]).toEqual(["leftover", true]);

    // An object the install cannot read, beside records: the folder is still the records' own, so the object is named to move, as for a resumed install; alone, the person picks another folder.
    own.fake.objects.set("poplin/z//foreign", { bytes: new Uint8Array(1), type: null, etag: '"z"', sha256: undefined });
    const foreignBeside = await installer.find(KEY, ON_OWN_BUCKET.where, (await worldOf(fresh({ databases: [{ uuid: "database-9", name: "poplin" }] }), own.meets)).reach, "install");
    const foreignAlone = await installer.find(KEY, ON_OWN_BUCKET.where, (await worldOf(fresh(), own.meets)).reach, "install");
    const refusedWith = (found: Found<Where, Place>): string => (found.state === "refused" ? found.words : found.state);

    expect([refusedWith(foreignBeside), refusedWith(foreignAlone).endsWith("holds an object named in a way the install cannot read: pick an empty folder with --prefix")]).toEqual([
      `${BUCKET_WORDS} holds an object named in a way the install cannot read, which it did not write: move or delete it, then rerun this command. The object: "poplin/z//foreign"`,
      true,
    ]);
  });

  // Drift: the schema steps ran into the empty database of the person's own before the bucket of theirs was probed, so a bucket that took no write left the database stamped, and the same line run again
  // found a leftover and asked for --adopt.
  test("a bucket whose key may list and not write stops a run on both own pieces before the subdomain is made and the database is stamped, and the same line runs again as new once the bucket takes the key", async () => {
    const account = fresh({ subdomain: undefined });
    const own = ownBucket();
    const database = ownDatabase();
    const both = placeOf({ flags: [["domain", "example.com"], ["subdomain", "my-name"], ...OWN_BUCKET_FLAGS, ...OWN_DATABASE_FLAGS], env: { ...KEY_ENV, ...TOKEN_ENV } });
    const refusing = async (request: Request): Promise<Response> => (request.method === "PUT" ? new Response(null, { status: 403 }) : own.fake.fetch(request));
    const readOnly = { ...database.meets, bucket: { origins: [OWN_BUCKET.endpoint], fetch: refusing } };
    const stopped = await installed(account, "domain", APPLY, readOnly, both);
    const [ran, unmade] = [database.fake.ran.length, account.subdomain];
    const again = await installed(account, "domain", APPLY, { ...database.meets, ...own.meets }, both);
    const told = (outcome: Outcome): string[] => shown(outcome.done).filter((row) => row.startsWith("Bucket |") || row.startsWith("Database") || row.startsWith("Account subdomain"));

    expect([told(stopped), stopped.calls.writes, unmade, again.found.state, again.done.ok && again.done.ready, account.subdomain, told(again)[0]]).toEqual([
      [`Bucket | fail | ${BUCKET_WORDS}: the key may list the bucket and not write to it`],
      [],
      undefined,
      "none",
      true,
      "my-name",
      "Account subdomain | make | my-name.workers.dev",
    ]);
    // The stopped run ran no step: the first row the run after it tells of the database's steps goes from schema 0.
    expect([database.fake.ran.slice(ran).some((statement) => /schema_steps/i.test(statement.sql)), shown(again.done).includes(`Database steps | make | ${DATABASE_WORDS}: schema 0 to ${OWN_SCHEMA}`)]).toEqual([true, true]);
  });

  // Drift: a bucket that refuses the key would otherwise be taken for an empty folder, and the run would go on to write onto a Worker that can serve nothing.
  // The bucket's own words quote the request, the key's id among them, so the line carries fixed words.
  test("a bucket that refuses the key stops the look in fixed words, before anything is made", async () => {
    const account = fresh();
    const own = ownBucket({ id: "AKIAOTHER", secret: "another-secret" });
    const world = await worldOf(account, own.meets);
    const found = await installer.find(KEY, ON_OWN_BUCKET.where, world.reach, "install");

    expect([found, account.uploads.length, JSON.stringify(found).includes(KEY_GIVEN.id)]).toEqual([{ state: "refused", why: "unreachable", words: `${BUCKET_WORDS} could not be read: the bucket refused the key` }, 0, false]);
  });

  // Drift: a key that may list the bucket and not write to it would otherwise be written onto a Worker that serves nothing, with the row saying the bucket was lax.
  test("a bucket whose key may list and not write fails its row in fixed words, and the run makes no Worker", async () => {
    const account = fresh();
    const own = ownBucket();
    const refusing = async (request: Request): Promise<Response> => (request.method === "PUT" ? new Response(null, { status: 403 }) : own.fake.fetch(request));
    const readOnly = { bucket: { origins: [OWN_BUCKET.endpoint], fetch: refusing } };
    const run = await installed(account, "domain", APPLY, readOnly, ON_OWN_BUCKET.where);

    expect([shown(run.done).filter((row) => row.startsWith("Bucket |")), run.done.ok && run.done.ready, account.uploads.length]).toEqual([[`Bucket | fail | ${BUCKET_WORDS}: the key may list the bucket and not write to it`], false, 0]);
  });

  // Drift: a folder that holds objects is somebody's. An install that went on over it unasked would adopt an occupied folder without consent; adopted, the run goes on over it, and removes only what it wrote.
  test("a folder that holds objects is found as a leftover with the ways out and no page to clear it at, and a run that adopts it goes on", async () => {
    const account = fresh();
    const own = ownBucket();
    own.fake.objects.set("poplin/notes/old.txt", { bytes: new TextEncoder().encode("old"), type: "text/plain", etag: '"old"', sha256: undefined });
    const run = await installed(account, "domain", APPLY, own.meets, ON_OWN_BUCKET.where);
    const found = run.found.state === "leftover" ? { words: run.found.words, address: run.found.address } : run.found;

    expect([found, shown(run.done).filter((row) => row.startsWith("Bucket |")), run.done.ok && run.done.ready]).toEqual([
      { words: `${BUCKET_WORDS} holds objects that are no install's. Pick an empty folder with --prefix, or rerun with --adopt to take the folder as it is: the install writes beside them and removes only what it wrote.`, address: undefined },
      [`Bucket | leave | ${BUCKET_WORDS}`],
      true,
    ]);
  });

});

/** An account an uninstall left its data in: the bucket and the database, which holds two users and settings that are not the ones an install starts with, and no Worker. */
async function keptData(changes: Partial<Account> = {}): Promise<Omit<Account, "store"> & { store: Store }> {
  const [first, second] = KEPT_USERS;
  const store = await storeOf(first);
  const signed = { as: "person", by: first, at: 1 } as const;
  await store.database.addLogin(second, signed);
  await store.database.changeSettings({ block_bots: "off", outside_pages: "allowed" }, signed);

  return { ...fresh({ databases: [{ uuid: "database-9", name: "poplin" }], buckets: [{ name: "poplin-sites" }], ...changes }), store };
}

/** The emails the login's policy lets through, and the address each alert is mailed to. */
function usersAt(account: Account): { readonly login: string[]; readonly alerts: string[] } {
  const policy = account.policies.find((candidate) => candidate.name === "poplin logins") as { readonly include?: readonly { readonly email: { readonly email: string } }[] } | undefined;
  const alerts = account.alerts as { readonly mechanisms: { readonly email: readonly { readonly id: string }[] } }[];

  return { login: (policy?.include ?? []).map((rule) => rule.email.email), alerts: alerts.flatMap((alert) => alert.mechanisms.email.map((mail) => mail.id)) };
}

describe.each(Object.keys(KINDS) as (keyof typeof KINDS)[])("an install on the data an uninstall kept, %s", (kind) => {
  const [first, second] = KEPT_USERS;
  const unused = `First user | leave-out | ${LOGIN}: not used. The database already has its 2 users, and only they can log in: ${first} and ${second}.`;
  const alerts = kind === "domain" ? [first, first] : [first];

  // Drift: the Worker stores its first settings only in a database that holds none. Mended to the first login a person typed, Cloudflare would let in an email the install turns away, and send no code to the users it knows.
  test("the login, the alerts, and the rules are mended to the users and the settings the database holds, a row and the answer say that --user was not used, and a repair then finds nothing to change", async () => {
    const account = await keptData();
    const dry = await installed(account, kind, DRY);
    const run = await installed(account, kind, APPLY);
    const rows = shown(run.done);

    // A question to the database is sent as a POST, and each one here only reads.
    expect([shown(dry.done), dry.calls.writes.filter((call) => !call.endsWith("/query"))]).toEqual([rows, []]);
    expect(rows.slice(1, 4)).toEqual(["R2 bucket | leave | poplin-sites (matched by its name alone)", "D1 database | leave | poplin (matched by its name alone; poplin's by its schema steps)", unused]);
    expect([usersAt(account), run.done.ok && run.done.ready]).toEqual([{ login: [first, second], alerts }, true]);
    // The command ends with the repair that lets the person in, and offers no login, by this: the dry run says it as the run does.
    expect([dry.done, run.done].map((done) => done.ok && done.unused)).toEqual([LOGIN, LOGIN]);
    expect(account.bindings.find((binding) => binding.name === "FIRST_SETTINGS")?.json).toEqual({ users: first });
    // The stored settings say to leave the bot switches alone and to let outside pages in: the defaults would set the one and write a rule for the other.
    const followed = kind === "domain" ? ["Bot settings | leave-out | zone bot switches: the zone-wide bot switches are set to off"] : [];

    expect([rows.filter((row) => row.startsWith("Bot settings") || row.includes("outside pages")), account.switches]).toEqual([followed, { ai_bots_protection: "disabled", fight_mode: false }]);

    const world = await worldOf(account);
    const found = await installer.find(KEY, KINDS[kind].where, world.reach, "install");
    const mended = found.state === "whole" ? await installer.repair(found, KINDS[kind].where, { run: DRY, update: false, addUser: undefined, rotate: false }, world.reach, () => undefined) : undefined;

    expect(mended?.ok === true ? mended.rows.filter((row) => row.state !== "leave" && row.state !== "leave-out") : mended).toEqual([]);
  });

  // Drift: a database somebody else left under poplin's name holds their users, and the run mends the login to them. A row that counts them and names nobody lets a stranger in unseen; one that named a hundred would hide the rest of the run.
  test("a database that holds more than five users has its first five named in the row, and the rest counted", async () => {
    const account = await keptData();
    const more = ["third", "fourth", "fifth", "sixth", "seventh"].map((name) => loginOf(`${name}@example.com`));
    for (const login of more) await account.store.database.addLogin(login, { as: "person", by: first, at: 2 });

    const rows = shown((await installed(account, kind, DRY)).done).filter((row) => row.startsWith("First user"));

    const named = `${first}, ${second}, third@example.com, fourth@example.com, fifth@example.com, and 2 more`;

    expect(rows).toEqual([`First user | leave-out | ${LOGIN}: not used. The database already has its 7 users, and only they can log in: ${named}.`]);
  });

  // Drift: a person who types their own email again is a user already, and the database may hold others somebody else put there. With no row, the run lets them in and names nobody.
  test("a first login that is one of the stored users is told beside every user the database lets in, and every stored user is let in", async () => {
    const account = await keptData();
    const world = await worldOf(account);
    const found = await installer.find(KEY, KINDS[kind].where, world.reach, "install");
    const done = await installer.install(startable(found), KINDS[kind].where, second, APPLY, world.reach, () => undefined);

    const told = `First user | leave | ${second}: already a user. The database already has its 2 users, and only they can log in: ${first} and ${second}.`;

    expect([shown(done).filter((row) => row.startsWith("First user")), usersAt(account), done.ok && done.unused]).toEqual([[told], { login: [first, second], alerts }, undefined]);
  });

  // Drift: a run that stopped after its upload is found as one that was started, with no word that its database was kept. Finished to the typed login, it would be the same wrong install by two runs.
  test("a run on kept data that stopped after its upload is finished to the stored users by the run after it", async () => {
    const account = await keptData({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    await installed(account, kind, APPLY);
    delete account.refuse;
    const again = await installed(account, kind, APPLY);

    expect([again.found.state, shown(again.done).slice(2, 4), usersAt(account), again.done.ok && again.done.ready]).toEqual(["started", ["D1 database | leave | poplin", unused], { login: [first, second], alerts }, true]);
  });

  // Drift: the users are what the run mends to. A database whose users cannot be read must not be finished as if it held none, with no word of it.
  test("records at another schema are said to be unread in the database's row and the first login is used; a read the database refuses stops the run before anything is made", async () => {
    const other = await keptData();
    await other.store.call("UPDATE schema_steps SET fingerprint = ?1", ["of another build"]);
    const { done } = await installed(other, kind, APPLY);
    const unread =
      "D1 database | leave | poplin (matched by its name alone; poplin's by its schema steps; its schema does not match this CLI, so its users were not read and --user is used. " +
      "When the install responds, the repair syncs the login to its stored users) (npx poplin doctor --repair)";

    expect([shown(done)[2], shown(done).filter((row) => row.startsWith("First user")), usersAt(other).login]).toEqual([unread, [], [LOGIN]]);

    const refused = await keptData();
    const { call } = refused.store;
    refused.store = {
      ...refused.store,
      call: async (sql, params) => {
        if (/\bsettings\b/.test(sql)) throw new Error("You do not have permission to perform this operation.");

        return call(sql, params);
      },
    };
    const stopped = await installed(refused, kind, APPLY);

    expect([shown(stopped.done), stopped.done.ok && stopped.done.ready, refused.uploads.length]).toEqual([["D1 database | fail | poplin: refused with status 400 and codes 7500"], false, 0]);
  });

  // Drift: a database that holds no settings is one the Worker stores its first ones in, so the first login is then the user, and no row says otherwise.
  test("a database of poplin's schema that holds no settings yet takes the first login, as a new one does", async () => {
    const account = await keptData();
    await account.store.call("DELETE FROM settings", []);
    const { done } = await installed(account, kind, APPLY);
    const said = shown(done).filter((row) => row.startsWith("D1 database") || row.startsWith("First user"));

    expect([await account.store.database.readSettings(), said]).toEqual([undefined, ["D1 database | leave | poplin (matched by its name alone; poplin's by its schema steps)"]]);
    expect([usersAt(account).login, account.bindings.find((binding) => binding.name === "FIRST_SETTINGS")?.json]).toEqual([[LOGIN], { users: LOGIN }]);
  });
});

// Drift: a run that stopped after its upload has made records and routes under a domain, or forwarders without one. Gone on with as the other kind, or removed as it, those stay in the account, and no command has a row for them.
test.each([
  ["domain", "no-domain", "POST /zones/zone-1/workers/routes", "This account has an incomplete install under example.com. Pass --domain example.com --storage r2 --database d1."],
  ["no-domain", "domain", `PUT /accounts/${ACCOUNT}/workers/scripts/poplin-private`, "This account has an incomplete install without a domain. Pass --no-domain --storage r2 --database d1."],
] as const)("a run that stopped after its upload, %s, is gone on with and removed as that kind alone: a look for the other kind (%s) is refused and changes nothing, and its own kind removes what it made", async (kind, other, refuse, words) => {
  const account = fresh({ refuse, refuseAs: { status: 400, code: 10001 } });
  const stopped = await installed(account, kind, APPLY);
  delete account.refuse;
  const made = { records: account.records.length, forwarders: account.workers.length };
  const world = await worldOf(account);
  const looked = await installer.find(KEY, KINDS[other].where, world.reach, "install");

  // The refusal carries the install's own place, whole: the words of the command that goes on are the CLI's, read off it.
  expect([stopped.done.ok && stopped.done.ready, looked, world.asked.filter((entry) => entry.method !== "GET")]).toMatchObject([false, { state: "refused", why: "other_place", words, where: { kind, storage: { kind: "r2" } } }, []]);
  expect(made).toEqual(kind === "domain" ? { records: 2, forwarders: 0 } : { records: 0, forwarders: 1 });

  const own = await installer.find(KEY, KINDS[kind].where, world.reach, "install");
  const removed = own.state === "started" ? await installer.remove(own, KINDS[kind].where, { run: "apply", confirmed: `poplin@${ACCOUNT}`, data: "remove" }, world.reach, () => undefined) : undefined;

  expect([own.state, removed?.ok === true && removed.ready, account.records.length, account.workers.length, account.noWorker]).toEqual(["started", true, 0, 0, true]);
});

// Drift: the token a repair asks for has no storage permission, and an install's and a removal's have it. A look that read the buckets for every work blocks a repair on its own token, and one that read them for none misses the bucket a removal takes.
// A removal's look is not blocked either: whether a run goes on without the list is its own plan's to decide, which knows whether the data stays (remove.test pins both ways).
test.each(["domain", "no-domain"] as const)("a run that stopped after its upload, %s, is found started by a repair's look and a removal's with a token that may not list the buckets, which an install's look is blocked for", async (kind) => {
  const account = fresh({ refuse: kind === "domain" ? "POST /zones/zone-1/workers/routes" : `PUT /accounts/${ACCOUNT}/workers/scripts/poplin-private`, refuseAs: { status: 400, code: 10001 } });
  await installed(account, kind, APPLY);
  account.refuse = `GET /accounts/${ACCOUNT}/r2/buckets`;
  delete account.refuseAs;
  const world = await worldOf(account);
  const looks = [];

  for (const work of ["repair", "install", "remove"] as const) looks.push((await installer.find(KEY, KINDS[kind].where, world.reach, work)).state);

  expect([looks, world.asked.filter((entry) => entry.method !== "GET")]).toEqual([["started", "blocked", "started"], []]);
});

// Drift: Cloudflare gives a new account no subdomain, and takes no cron trigger in an account without one, also for a Worker that answers under a domain. An install that made its Worker first stopped at the trigger, and so did every run after it.
describe.each(Object.keys(KINDS) as (keyof typeof KINDS)[])("an account with no workers.dev subdomain, %s", (kind) => {
  const named: Where = { ...KINDS[kind].where, subdomain: { value: NAMED, from: "line" } };

  test("a run that was given no name makes nothing and asks for one, a dry run alike: the question names its option, says what the name is for at that kind of install, and takes a name by the rule of an install without a domain", async () => {
    const account = fresh({ subdomain: undefined });
    const before = structuredClone(account);
    const runs = [await installed(account, kind, DRY), await installed(account, kind, APPLY)];
    const [question] = runs.flatMap(({ done }) => (!done.ok && done.why === "answer" ? [done.question] : []));
    const long = "a".repeat(37);
    const hint = kind === "domain" ? "Cloudflare requires one, and no address of the install uses it" : "every address of the install is under it";

    expect(runs.map(({ done, calls, said }) => [done, calls.writes, said])).toMatchObject([
      [{ ok: false, why: "answer", refused: undefined }, [], []],
      [{ ok: false, why: "answer", refused: undefined }, [], []],
    ]);
    expect(account).toEqual(before);
    expect([question?.key, question?.name, question?.give]).toEqual(["subdomain", "workers.dev subdomain (this account has none)", "pass --subdomain <name> or set POPLIN_SUBDOMAIN"]);
    expect(question?.ask).toBe(`workers.dev subdomain (this account has none; ${hint}):`);
    expect([question?.answer(" Your-Name "), question?.answer(" "), question?.answer(long), question?.answer("-name")]).toEqual([
      { ok: true, where: named },
      { ok: false, why: "refused", refused: "A workers.dev subdomain needs a name, such as your-name" },
      { ok: false, why: "refused", refused: `${long} is not a workers.dev subdomain: use at most 36 letters, digits, and hyphens, with no hyphen first or last` },
      { ok: false, why: "refused", refused: "-name is not a workers.dev subdomain: use at most 36 letters, digits, and hyphens, with no hyphen first or last" },
    ]);
  });

  test("a run that was given a name makes the subdomain with its first change, then the whole install, with one call more than on an account that has one; its dry run lists the same rows and sends no change", async () => {
    const account = fresh({ subdomain: undefined });
    const before = structuredClone(account);
    const dry = await installed(account, kind, DRY, {}, named);
    const rows = rowsOf(kind, { name: NAMED, state: "make" });

    expect([shown(dry.done), dry.calls, account]).toEqual([rows, { find: CALLS[kind].find, run: CALLS[kind].dry, writes: [] }, before]);

    const run = await installed(account, kind, APPLY, {}, named);
    const [first] = run.world.asked.filter((entry) => entry.method !== "GET");

    expect([run.said, run.done.ok && run.done.ready, account.subdomain]).toEqual([rows, true, NAMED]);
    expect([`${first?.method} ${first?.path}`, first?.body]).toEqual([NAMING, { subdomain: NAMED }]);
    expect([run.calls.run, run.calls.writes.length]).toEqual([CALLS[kind].run + 1, CALLS[kind].writes + 1]);
  });

  test("a name Cloudflare gives no account makes nothing and tells no row: the run asks for another in one line, and the name given next is made, and the install with it", async () => {
    const account = fresh({ subdomain: undefined, takenNames: [NAMED] });
    const refused = await installed(account, kind, APPLY, {}, named);
    const next = !refused.done.ok && refused.done.why === "answer" ? refused.done.question.answer("another-name") : undefined;

    expect(refused.done).toMatchObject({ ok: false, why: "answer", refused: `${NAMED}.workers.dev is taken. Choose another name.` });
    // The fake refuses the name as a conflict, which Cloudflare's SDK sends again by itself: the one call may be sent more than once.
    expect([refused.said, [...new Set(refused.calls.writes)], account.buckets, account.databases, account.uploads, account.subdomain]).toEqual([[], [NAMING], [], [], [], undefined]);

    const again = next?.ok === true ? await installed(account, kind, APPLY, {}, next.where) : undefined;

    expect([again?.said[0], again?.done.ok === true && again.done.ready, account.subdomain]).toEqual(["Account subdomain | make | another-name.workers.dev", true, "another-name"]);
  });

  // Drift: the fix must reach the installs that are stopped there already: the same command, run again, has to go on from the Worker that stands.
  test.each([
    ["makes the subdomain under the name it is given", NAMED, undefined, "make"],
    ["leaves the one a person set by hand meanwhile, and needs no name", undefined, "set-by-hand", "leave"],
  ] as const)("an install that stopped at its cron trigger for the missing subdomain is gone on with by the same command: the run %s, makes the trigger and the rest, and the install is whole", async (_what, given, byHand, state) => {
    // The account as the run of an earlier poplin left it: the Worker uploaded, no trigger, and no subdomain. That run read no subdomain, so here the account loses its own once this run has read it, and the trigger meets the account without one.
    const account = fresh();
    const stopped = await installed(account, kind, APPLY, { website: (address) => void (address.endsWith("worker.js") && Object.assign(account, { subdomain: undefined })) });
    account.subdomain = byHand;
    const look = await worldOf(account);
    const repairs = await installer.find(KEY, KINDS[kind].where, look.reach, "repair");
    const unnamed = await installed(account, kind, DRY);
    const again = await installed(account, kind, APPLY, {}, { ...KINDS[kind].where, subdomain: given === undefined ? undefined : { value: given, from: "line" } });
    const name = given ?? byHand ?? "";
    const stood = [`Account subdomain | ${state} | ${name}.workers.dev`, "R2 bucket | leave | poplin-sites", "D1 database | leave | poplin", `Worker | leave | poplin, runs ${RELEASE}`, "Cron trigger | change | */15 * * * *"];

    expect([shown(stopped.done).at(-1), stopped.done.ok && stopped.done.ready]).toEqual([`Cron trigger | fail | */15 * * * *: ${SET_ONE}`, false]);
    // A repair's look finds the start as it did before a run made a subdomain: it reads none, and stops for none.
    expect([repairs.state, look.asked.filter((entry) => entry.path.includes("/workers/subdomain"))]).toEqual(["started", []]);
    expect(!unnamed.done.ok && unnamed.done.why).toBe(byHand === undefined ? "answer" : false);
    expect([again.found.state, shown(again.done).slice(0, 5), shown(again.done).slice(5), again.done.ok && again.done.ready]).toEqual(["started", stood, rowsOf(kind, { name, state }).slice(5), true]);
    expect([account.uploads.length, account.crons, account.address, account.subdomain]).toEqual([1, ["*/15 * * * *"], { enabled: kind === "no-domain", previews_enabled: false }, name]);

    const world = await worldOf(account);

    expect(await installer.find(KEY, KINDS[kind].where, world.reach, "install")).toMatchObject({ state: "whole", version: RELEASE });
  });
});

// Drift: a run goes on with a Worker that stands and uploads none. Only the release its code states says whether it is the one this run would have uploaded, and a row that says nothing of one that is behind leaves the install behind unseen.
// The repair its row names is of this install alone, by its place: a bare update would run on whichever install the machine is logged in to.
test.each([
  ["an older release", "0.2.0", `Worker | leave | poplin, runs 0.2.0; ${RELEASE} is available: once the install is complete, the repair that updates deploys it (npx poplin@latest doctor --repair --update)`, "0.2.0"],
  ["a newer release", "0.4.0", "Worker | leave | poplin, runs 0.4.0", "0.4.0"],
  ["no release", undefined, "Worker | leave | poplin, version unknown", undefined],
] as const)("a run that goes on with a Worker whose code states %s leaves it, and its row names the release it runs, the repair that takes one that is behind to the newest, or that the version is unknown", async (_what, stated, row, release) => {
  const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
  await installed(account, "domain", APPLY);
  delete account.refuse;
  const others = account.bindings.filter((binding) => binding.name !== "RELEASE");
  account.bindings = stated === undefined ? others : [...others, { name: "RELEASE", type: "plain_text", text: stated }];
  const again = await installed(account, "domain", APPLY);

  expect([shown(again.done)[3], again.done.ok && again.done.release, again.done.ok && again.done.ready, account.uploads.length]).toEqual([row, release, true, 1]);
});

describe("what stops a run before it changes anything", () => {
  // Drift: the release is read first, so a website that is down, or a release this code cannot place, must leave the account as it was.
  // The account has no subdomain, and the run is given a name for it: the subdomain is the run's first change, and it too waits for the release.
  test.each([
    ["the project's website gives no answer", (address: string) => (address.endsWith("releases.json") ? new Response("down", { status: 503 }) : undefined), { ok: false, why: "unreachable" }],
    ["a website that names no release", (address: string) => (address.endsWith("releases.json") ? new Response("{}") : undefined), { ok: true, ready: false, rows: [], blocked: [{ what: "no_release" }] }],
    ["the release's module is not the one that was published", (address: string) => (address.endsWith("worker.js") ? new Response("export default 1;\n") : undefined), { ok: true, ready: false, rows: [], blocked: [{ what: "bad_release" }] }],
  ] as const)("%s: nothing is made, the account's subdomain neither", async (_, website, outcome) => {
    const account = fresh({ subdomain: undefined });
    const before = structuredClone(account);
    const { done, calls } = await installed(account, "domain", APPLY, { website }, { ...KINDS.domain.where, subdomain: { value: NAMED, from: "line" } });

    expect(done).toMatchObject(outcome);
    expect([calls.writes, account]).toEqual([[], before]);
  });

  // Drift: an install without a domain answers under the account's subdomain, and the login takes no hostname of more than 63 characters. A subdomain the account has is never changed: its other Workers answer under it.
  test("an account whose subdomain is too long for an install without a domain is told so, and nothing is made; under a domain the same account is installed, and the subdomain left", async () => {
    const long = "a".repeat(37);
    const account = fresh({ subdomain: long });
    const { done, calls } = await installed(account, "no-domain", APPLY);

    expect(done).toMatchObject({ ok: true, ready: false, rows: [], address: undefined, blocked: [{ what: "no_address", address: `https://dash.cloudflare.com/${ACCOUNT}/workers-and-pages` }] });
    expect([calls.writes, account.uploads]).toEqual([[], []]);

    const under = await installed(account, "domain", APPLY);

    expect([shown(under.done)[0], under.done.ok && under.done.ready, account.subdomain]).toEqual([`Account subdomain | leave | ${long}.workers.dev`, true, long]);
  });

  // Drift: the subdomain is the first thing a run reads. A token that may not read it must be told the permission, where "no answer from Cloudflare" would send a person to wait.
  test.each(Object.keys(KINDS) as (keyof typeof KINDS)[])("a token that may not read the account's subdomain is blocked before anything is made, %s, and the block names the permission", async (kind) => {
    const account = fresh({ refuse: `GET /accounts/${ACCOUNT}/workers/subdomain`, refuseMessage: "Authentication error" });
    const { done, calls } = await installed(account, kind, APPLY);
    const right = "Workers Scripts: Edit";

    expect(done).toMatchObject({ ok: true, ready: false, rows: [], blocked: [{ what: "right_lacking", right, words: `Account subdomain: The account token lacks ${right}` }] });
    expect([calls.writes, account.uploads]).toEqual([[], []]);
  });

  // Drift: a refusal of that read for anything else is Cloudflare's answer, not its silence. Told as no answer from Cloudflare or the project's website, it would hide which read failed, and exit as a network failure does.
  test("a read of the account's subdomain that Cloudflare refuses for no missing permission is a row that failed, as any other piece's, and nothing is made", async () => {
    const { done, calls } = await installed(fresh({ refuse: `GET /accounts/${ACCOUNT}/workers/subdomain`, refuseAs: { status: 400, code: 10001 } }), "domain", APPLY);

    expect([shown(done), done.ok && done.ready, calls.writes]).toEqual([["Account subdomain | fail | refused with status 400 and codes 10001"], false, []]);
  });

  // Drift: a token without a needed permission stops the pieces after the one it is refused at, and the run must name the permission, as a block too.
  test("a token that may not read the records is blocked at them: the row and the block name the permission, and nothing after the row is run", async () => {
    const { done } = await installed(fresh({ refuse: "GET /zones/zone-1/dns_records", refuseMessage: "Authentication error" }), "domain", DRY);
    const rows = shown(done).slice(7);

    expect(rows[0]).toBe("DNS record | block | refused with status 403 and codes 10000. The account token lacks DNS: Edit");
    expect([...new Set(rows.slice(1).map((row) => row.split(" | ")[1]))]).toEqual(["not-run"]);
    expect(done).toMatchObject({ ok: true, ready: false, blocked: [{ what: "right_lacking", right: "DNS: Edit" }] });
  });

  // Drift: an optional piece the token has no permission for is no failure: the install works without it, and the run is whole.
  // Its row says the permission it needs and no more. It named the repair as its fix, which stops at an account with no install: what makes the piece is the command's to say, which knows the run.
  // The row carries the permission, and what the piece is, for the command's one line. A permission carried on such a row once counted as a block, and the run was not ready.
  test.each([
    ["domain", [...LACKING, `Budget alert | ${ITSELF}`, `Certificate alert | ${ITSELF}`]],
    ["no-domain", [`Budget alert | ${ITSELF}`]],
  ] as const)("a token without the optional permissions leaves those pieces out of a new install, %s, in the dry run as in the run, each row with its permission, and the run is ready", async (kind, optional) => {
    const refuse = ["GET /zones/zone-1/rulesets*", `GET /accounts/${ACCOUNT}/alerting*`, "GET /zones/zone-1/bot_management"];
    const account = fresh({ refuse });
    const dry = await installed(account, kind, DRY);
    const run = await installed(account, kind, APPLY);
    const left = run.done.ok ? run.done.rows.filter((row) => row.state === "leave-out").map((row) => `${row.object} | ${row.detail} | ${row.right} | ${row.extra}`) : [];

    const states = (done: Installed | Unanswered<Where>): string[][] => shown(done).map((row) => row.split(" | ").slice(0, 2));

    expect([left, states(run.done), run.done.ok && [run.done.ready, run.done.blocked]]).toEqual([[...optional], states(dry.done), [true, []]]);
  });
});

describe("the provider's own answers", () => {
  // Drift: each answer is read once, here. A pair of options that contradict, or text that is no domain, that passed would reach a request.
  test.each([
    ["a domain by its option", { flags: [["domain", "Example.com"]] }, { kind: "domain", domain: "example.com", account: undefined }],
    ["none by its option", { flags: [["no-domain", true]] }, { kind: "no-domain", account: undefined }],
    ["a domain by the variable", { env: { POPLIN_DOMAIN: "example.com" } }, { kind: "domain", domain: "example.com", account: undefined }],
    ["none by the variable", { env: { POPLIN_DOMAIN: "none" } }, { kind: "no-domain", account: undefined }],
    ["an option over its variable", { flags: [["no-domain", true]], env: { POPLIN_DOMAIN: "example.com" } }, { kind: "no-domain", account: undefined }],
    ["an account by its option, which a command named next repeats", { flags: [["no-domain", true], ["account", ACCOUNT]] }, { kind: "no-domain", account: { value: ACCOUNT, from: "line" } }],
    ["an account by the variable, which the next run's environment holds too", { flags: [["domain", "example.com"]], env: { POPLIN_ACCOUNT: ACCOUNT } }, { kind: "domain", domain: "example.com", account: { value: ACCOUNT, from: "variable" } }],
    ["a subdomain by its option, in lowercase, which an install named next repeats", { flags: [["no-domain", true], ["subdomain", "Your-Name"]] }, { kind: "no-domain", account: undefined, subdomain: { value: NAMED, from: "line" } }],
    ["a subdomain by the variable, left to the environment", { flags: [["domain", "example.com"]], env: { POPLIN_SUBDOMAIN: NAMED } }, { kind: "domain", domain: "example.com", account: undefined, subdomain: { value: NAMED, from: "variable" } }],
    ["a subdomain variable that is set to nothing as none given", { flags: [["no-domain", true]], env: { POPLIN_SUBDOMAIN: "" } }, { kind: "no-domain", account: undefined, subdomain: undefined }],
    [
      "a bucket of the person's own by its options, with its key from the variables",
      { flags: [["no-domain", true], ...OWN_BUCKET_FLAGS], env: KEY_ENV },
      { kind: "no-domain", account: undefined, subdomain: undefined, storage: { kind: "s3", bucket: OWN_BUCKET }, storageKey: KEY_GIVEN },
    ],
    ["a new key from the variables alone, as a repair takes it", { flags: [["domain", "example.com"]], env: KEY_ENV }, { kind: "domain", domain: "example.com", account: undefined, storageKey: KEY_GIVEN }],
  ] as const)("reads %s", (_, given, where) => {
    const read = placeOf(given);
    const { account, subdomain, storage, storageKey, database, databaseToken } = read;
    const shown = read.kind === "domain" ? { kind: read.kind, domain: read.layout.domain, account, subdomain, storage, storageKey, database, databaseToken } : read;

    expect<unknown>(shown).toEqual({ storage: { kind: "r2" }, storageKey: undefined, database: { kind: "d1" }, databaseToken: undefined, ...where });
  });

  // Drift: the key is asked for at the terminal and named to a program, by the same questions. One left out of the list a program sees stops that program one answer at a time; one asked with the place's own question would be the place's answer.
  test("with a bucket of the person's own and no key, the key's question is open beside the place's, is asked once the place is answered, and asks the secret after the id", () => {
    const open = (given: Parameters<typeof placeOf>[0]): string[] => {
      const read = installer.read({ flags: new Map(given.flags ?? []), env: given.env ?? {}, work: "install" });

      return read.ok || read.why !== "open" ? [] : read.open.map((question) => `${question.key}: ${question.give}`);
    };
    const read = installer.read({ flags: new Map(OWN_BUCKET_FLAGS), env: {}, work: "install" });
    const [place] = read.ok || read.why !== "open" ? [] : read.open;
    const asked = place?.answer("example.com");
    const [id] = asked === undefined || asked.ok || asked.why !== "open" ? [] : asked.open;
    const idGiven = id?.answer(KEY_GIVEN.id);
    const [secret] = idGiven === undefined || idGiven.ok || idGiven.why !== "open" ? [] : idGiven.open;
    const whole = secret?.answer(KEY_GIVEN.secret);

    expect([open({ flags: OWN_BUCKET_FLAGS }), open({ flags: [["no-domain", true], ...OWN_BUCKET_FLAGS] }), open({ flags: OWN_BUCKET_FLAGS, env: { POPLIN_STORAGE_KEY_ID: KEY_GIVEN.id } })]).toEqual([
      ["where: pass --domain <name> or --no-domain, or set POPLIN_DOMAIN", "storage_key: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET"],
      ["storage_key: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET"],
      ["where: pass --domain <name> or --no-domain, or set POPLIN_DOMAIN", "storage_key_secret: set POPLIN_STORAGE_KEY_SECRET"],
    ]);
    const placed = whole?.ok && whole.where.kind === "domain" ? [whole.where.layout.domain, whole.where.storageKey] : whole;

    expect<unknown>([id?.key, id?.secret, secret?.key, secret?.secret, placed]).toEqual(["storage_key", undefined, "storage_key_secret", true, ["example.com", KEY_GIVEN]]);
  });

  // Drift: a repair's line names no bucket, so no question can ask for the other half of the key; dropped, a half would leave the Worker's key as it was with the run saying nothing.
  // A removal reads no key at all: half a key in the environment stopped an uninstall's dry run on a usage error about a key it never uses.
  test.each([
    ["the id alone", { POPLIN_STORAGE_KEY_ID: KEY_GIVEN.id }, "POPLIN_STORAGE_KEY_ID is set and POPLIN_STORAGE_KEY_SECRET is not: the key's two variables are set together"],
    ["the secret alone", { POPLIN_STORAGE_KEY_SECRET: KEY_GIVEN.secret }, "POPLIN_STORAGE_KEY_SECRET is set and POPLIN_STORAGE_KEY_ID is not: the key's two variables are set together"],
  ])("refuses %s of the key where no bucket is named, for an install and a repair, in one line that quotes no value, with the place kept beside the refusal; a removal reads past it", (_name, env, refused) => {
    const readFor = (work: "install" | "repair" | "remove"): ReturnType<typeof installer.read> => installer.read({ flags: new Map([["domain", "example.com"]]), env, work });
    const [install, repair, remove] = [readFor("install"), readFor("repair"), readFor("remove")];
    const kept = (read: ReturnType<typeof installer.read>): unknown => (!read.ok && read.why === "refused" && read.at !== undefined && "kind" in read.at ? { ...read, at: read.at.kind } : read);

    expect([kept(install), kept(repair), remove.ok, JSON.stringify([install, repair, remove]).includes(KEY_GIVEN.secret)]).toEqual([{ ok: false, why: "refused", refused, at: "domain" }, { ok: false, why: "refused", refused, at: "domain" }, true, false]);
  });

  test.each([
    ["both options", { flags: [["domain", "example.com"], ["no-domain", true]] }, "--domain and --no-domain are mutually exclusive"],
    ["a domain option with no name", { flags: [["domain", true]] }, "--domain requires a domain name, such as example.com"],
    ["a domain option with an empty name, which is not the word for none", { flags: [["domain", ""]] }, "--domain requires a domain name, such as example.com"],
    ["text that is no domain", { flags: [["domain", "not a domain"]] }, "not a domain is not a domain name"],
    ["an account that is no id", { flags: [["no-domain", true], ["account", "mine"]] }, "--account requires an account id: 32 lowercase hex characters"],
    ["a subdomain option with an empty name", { flags: [["no-domain", true], ["subdomain", ""]] }, "A workers.dev subdomain needs a name, such as your-name"],
  ] as const)("refuses %s", (_, given, refused) => {
    expect(installer.read({ flags: new Map<string, string | true>(given.flags), env: {}, work: "install" })).toMatchObject({ ok: false, why: "refused", refused });
  });

  // Drift: a refusal of the place itself, a domain that is none or both forms of one answer, dropped the account and the storage from the step the refusal named.
  test.each([
    ["a domain that is none", [["domain", "not a domain"]], "not a domain is not a domain name"],
    ["both forms of the place", [["domain", "example.com"], ["no-domain", true]], "--domain and --no-domain are mutually exclusive"],
    ["a domain with no name", [["domain", true]], "--domain requires a domain name, such as example.com"],
  ] as const)("a refusal of %s keeps the answers beside the place, the key excluded", (_name, flags, refused) => {
    const read = installer.read({ flags: new Map<string, string | true>([...flags, ["account", "0123456789abcdef0123456789abcdef"], ...OWN_BUCKET_FLAGS]), env: KEY_ENV, work: "install" });

    expect(read).toMatchObject({ ok: false, why: "refused", refused, at: { account: { value: "0123456789abcdef0123456789abcdef", from: "line" }, storage: { kind: "s3", bucket: { bucket: "my-bucket" } }, storageKey: undefined } });
  });

  // Drift: a refusal of one answer beside the place dropped the place and the other answers from the step the refusal named, and a person who ran that step landed where the environment said.
  test("a refusal of one answer beside the place keeps the place and every other answer the rules take beside it", () => {
    const read = installer.read({ flags: new Map<string, string | true>([["no-domain", true], ["account", "mine"], ["subdomain", "team"]]), env: {}, work: "install" });

    expect(read).toEqual({
      ok: false,
      why: "refused",
      refused: "--account requires an account id: 32 lowercase hex characters",
      at: { kind: "no-domain", account: undefined, subdomain: { value: "team", from: "line" }, storage: { kind: "r2" }, storageKey: undefined, database: { kind: "d1" }, databaseToken: undefined },
    });
  });

  // Drift: the provider asks nothing itself. A run that may not ask must be able to name the option, and one that may must get a place from what was typed.
  test("with neither option the one open question names its option and its variable, and takes a domain, or nothing for none", () => {
    const read = installer.read({ flags: new Map(), env: {}, work: "install" });
    const [question] = read.ok || read.why !== "open" ? [] : read.open;

    expect([question?.key, question?.name, question?.give]).toEqual(["where", "domain", "pass --domain <name> or --no-domain, or set POPLIN_DOMAIN"]);
    expect([question?.answer(""), question?.answer(" example.com ")]).toMatchObject([{ ok: true, where: { kind: "no-domain" } }, { ok: true, where: { kind: "domain", layout: { domain: "example.com" } } }]);
    expect(question?.answer("no domain")).toEqual({ ok: false, why: "refused", refused: "no domain is not a domain name" });
    // A variable set to nothing must not read as the word for none: a run would then install at another kind of address than the person meant.
    expect(installer.read({ flags: new Map(), env: { POPLIN_DOMAIN: "" }, work: "install" })).toMatchObject({ ok: false, why: "open" });
  });

  // Drift: an install makes the bucket, which no repair does, so its token needs one permission more than the Domain screen's: ten with a domain, six without.
  test("the token form of an install opens with the repair's permissions and the storage one, each chosen by the link, and lists them as Cloudflare's summary does; text that is no token is refused", () => {
    const [domain, none] = [installer.form(KINDS.domain.where, "install", "needed"), installer.form(KINDS["no-domain"].where, "install", "needed")];
    const names = (form: TokenForm): string[] => form.summary.flatMap((group) => group.rights.map((right) => right.name));
    const keys = (form: TokenForm): string[] => (JSON.parse(new URL(form.link).searchParams.get("permissionGroupKeys") ?? "[]") as { key: string }[]).map((chosen) => chosen.key);
    const linked = (name: string): { name: string; chosen: boolean; optional: boolean } => ({ name, chosen: true, optional: false });

    // The two groups are the ones Cloudflare's summary page showed for this link, in its names and its order: a person holds the two side by side before the token is made.
    expect(domain.summary).toEqual([
      { heading: "example.com", rights: ["Zone: Read", "DNS: Edit", "Workers Routes: Edit", "Zone Settings: Read"].map(linked) },
      {
        heading: "Entire <your account> account",
        rights: ["Access: Apps and Policies: Edit", "Workers Scripts: Edit", "Access: Organizations, Identity Providers, and Groups: Edit", "D1: Edit", "Workers R2 Storage: Edit", "API Tokens: Edit"].map(linked),
      },
    ]);
    expect(none.summary).toEqual([{ heading: "Entire <your account> account", rights: domain.summary[1]?.rights ?? [] }]);
    expect([keys(domain), keys(none).includes("workers_r2")]).toEqual([["zone", "dns", "workers_routes", "access", "workers_scripts", "access_acct", "zone_settings", "d1", "workers_r2", "account_api_tokens"], true]);
    // The steps are what a person does, in the order they meet it: the zone's step names the domain, and an install without one has none.
    expect([domain.before, domain.compare, domain.after]).toEqual([["Account Resources: Include > your account", "Zone Resources: Include > Specific zone > example.com"], "Continue to summary. It should read:", ["Create Token > copy the token"]]);
    expect([none.before, new URL(none.link).searchParams.has("zoneId")]).toEqual([["Account Resources: Include > your account"], false]);
    // A repair makes no bucket, so the token it asks for needs no storage permission. A removal takes the bucket away, so it asks for an install's.
    const mending = [installer.form(KINDS.domain.where, "repair", "needed"), installer.form(KINDS["no-domain"].where, "repair", "needed")];
    expect(mending.map((form) => [names(form).length, names(form).includes("Workers R2 Storage: Edit"), keys(form).includes("workers_r2")])).toEqual([[9, false, false], [5, false, false]]);
    expect(installer.form(KINDS.domain.where, "remove", "needed")).toMatchObject({ link: domain.link, summary: domain.summary, before: domain.before });
    // The help of each kind of work lists what a run of that work is told it needs, a permission a line, in the name of its row on the form: a repair's list that held the bucket's permission asked for a wider token than the run takes.
    const listed = (work: "install" | "repair" | "remove"): string[] => installer.tokenHelp[work].filter((line) => !line.includes("optional")).map((line) => line.replace(/ \((--domain|--storage r2|--database d1)\)$/, ""));
    const rows = (work: "install" | "repair" | "remove"): string[] => names(installer.form(KINDS.domain.where, work, "needed")).map((name) => (name === "API Tokens: Edit" ? "Account API Tokens: Edit" : name));
    expect((["install", "repair", "remove"] as const).map((work) => [...listed(work)].sort())).toEqual((["install", "repair", "remove"] as const).map((work) => rows(work).sort()));
    expect([listed("repair").includes("Workers R2 Storage: Edit"), installer.tokenHelp.install.filter((line) => line.length > 74)]).toEqual([false, []]);
    // The bucket's permission is of an install whose files go to the bucket the install makes: the help marks it with the option, and the form of an install on a bucket of the person's own asks for none.
    const own = installer.form(ON_OWN_BUCKET.where, "install", "needed");
    expect([installer.tokenHelp.install.includes("Workers R2 Storage: Edit (--storage r2)"), names(own).includes("Workers R2 Storage: Edit"), keys(own).includes("workers_r2"), names(own).length]).toEqual([true, false, false, 9]);
    expect([domain, none].map((form) => new URL(form.link).searchParams.get("name"))).toEqual(["poplin install", "poplin install"]);
    expect([installer.token("short"), installer.token("has a space in it, so it is none"), installer.token(TOKEN)]).toEqual([undefined, undefined, KEY]);
  });

  // Drift: Cloudflare's page on token template links names no key for an optional permission, and its form drops a key it does not know without a word: a link that carried one would open a form that lacks it, with nothing saying so.
  test("a token form asked for every permission keeps the link of the needed ones, and says each optional one as a row to add and as a line of its group, marked optional", () => {
    const [needed, every] = [installer.form(KINDS.domain.where, "install", "needed"), installer.form(KINDS.domain.where, "install", "every")];
    const added = (form: TokenForm): string[][] => form.summary.map((group) => group.rights.flatMap((right) => (right.optional && !right.chosen ? [right.name] : [])));

    expect([every.link, every.leftOut, needed.leftOut.length]).toEqual([needed.link, [], 4]);
    expect(every.before).toEqual(["Add more: Zone > Single Redirect: Edit", "Add more: Zone > Zone WAF: Edit", "Add more: Zone > Bot Management: Edit", "Add more: Account > Notifications: Edit", ...needed.before]);
    // Every row a person adds stands under every row the link chose, in its own group: the form puts a new row last.
    expect(added(every)).toEqual([["Single Redirect: Edit", "Zone WAF: Edit", "Bot Management: Edit"], ["Notifications: Edit"]]);
    expect<unknown>(every.summary.map((group, at) => group.rights.slice(0, needed.summary[at]?.rights.length))).toEqual(needed.summary.map((group) => group.rights));
    expect(every.summary.map((group) => group.rights.length)).toEqual([7, 7]);
    // An install without a domain has one optional permission, and no row of a zone.
    const none = installer.form(KINDS["no-domain"].where, "repair", "every");
    expect([none.before, added(none), installer.form(KINDS["no-domain"].where, "repair", "needed").leftOut.length]).toEqual([["Add more: Account > Notifications: Edit", "Account Resources: Include > your account"], [["Notifications: Edit"]], 1]);
  });

  // Drift: a removal leaves the bot settings as they are, so a token asked for their permission is wider than the run takes, and its help would name a permission no removal uses.
  test("the token of a removal is asked for no permission of what a removal leaves: its form, with every permission, and its help have the three optional ones a removal uses", () => {
    const [install, removal] = [installer.form(KINDS.domain.where, "install", "every"), installer.form(KINDS.domain.where, "remove", "every")];
    const optional = (form: TokenForm): string[] => form.summary.flatMap((group) => group.rights.flatMap((right) => (right.optional ? [right.name] : [])));
    const helped = (work: "install" | "remove"): string[] => installer.tokenHelp[work].filter((line) => line.includes("optional")).map((line) => line.replace(/ \(.*\)$/, ""));

    expect([optional(install), optional(removal)]).toEqual([["Single Redirect: Edit", "Zone WAF: Edit", "Bot Management: Edit", "Notifications: Edit"], ["Single Redirect: Edit", "Zone WAF: Edit", "Notifications: Edit"]]);
    expect([removal.before.includes("Add more: Zone > Bot Management: Edit"), installer.form(KINDS.domain.where, "remove", "needed").leftOut.length]).toEqual([false, 3]);
    expect([helped("install").sort(), helped("remove").sort()]).toEqual([optional(install).sort(), optional(removal).sort()]);
  });
});

// Drift: a stop inside an SDK call was a dropped connection, which the SDK tried again and the provider turned into "unreachable": an S3 install stopped at the zone lookup after the Worker upload exited 5, its seven
// rows dropped. The run through the command and the provider together, as a person meets it.
describe("a run a person stops, through the command and the provider together", () => {
  const LINE = "install cloudflare --domain example.com --storage s3 --bucket my-bucket --endpoint https://s3.example.com --region us-east-1 --user owner@example.com --yes --json";

  test("an install stopped during the zone lookup after the Worker upload ends as the cancel it is, its rows kept, and sends nothing after the call the stop aborted", async () => {
    const account = fresh();
    const own = ownBucket();
    const world = await worldOf(account, own.meets);
    const cli = cliAccount();
    let uploaded = false;
    let stoppedAt: number | undefined;
    const fetch: Reach["fetch"] = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (request.method === "PUT" && path.includes("/workers/scripts/")) uploaded = true;

      if (uploaded && request.method === "GET" && path.endsWith("/zones")) {
        stoppedAt ??= world.asked.length;
        cli.stop?.();

        throw new DOMException("The operation was aborted.", "AbortError");
      }

      return world.reach.fetch(input, init);
    };
    const ran = await runLine(LINE, cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN, ...KEY_ENV }, providers: [installer as Installer<unknown, unknown>], reach: { ...world.reach, fetch } });
    const value = jsonOf(ran);
    // The zone lookups the SDK tried are the ones the fake answered and the one the stop aborted: the SDK tried that one once, with no wait, since the stop is on its request.
    const tried = ran.reached.filter((address) => new URL(address).pathname.endsWith("/zones")).length;
    const answered = world.asked.filter((entry) => entry.path.split("?")[0] === "/zones").length;

    expect([ran.code, value.problem, value.run, (value.rows as unknown[]).length >= 7, stoppedAt !== undefined && world.asked.length - stoppedAt, tried - answered, ran.slept]).toEqual([1, "stopped", "apply", true, 0, 1, []]);
  });

  // Drift: a stop during the settings change that writes the minted key and STORAGE_KEY was a failed write: the run said no answer from Cloudflare, that STORAGE_KEY was not written, and to delete a kept key that
  // may be live, while the change may have landed. A stop is a stop: the rows said stand, and nothing is claimed of a change the stop cut short.
  test("an install stopped during the settings change that writes its keys ends as the cancel it is, its rows kept, and claims nothing of the change the stop cut short", async () => {
    const account = fresh();
    const own = ownBucket();
    const world = await worldOf(account, own.meets);
    const cli = cliAccount();
    let stoppedAt: number | undefined;
    const fetch: Reach["fetch"] = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (request.method === "PATCH" && path.endsWith("/settings") && (await request.clone().text()).includes("STORAGE_KEY")) {
        stoppedAt ??= world.asked.length;
        cli.stop?.();

        throw new DOMException("The operation was aborted.", "AbortError");
      }

      return world.reach.fetch(input, init);
    };
    const ran = await runLine(LINE, cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN, ...KEY_ENV }, providers: [installer as Installer<unknown, unknown>], reach: { ...world.reach, fetch } });
    const value = jsonOf(ran);
    const said = JSON.stringify([value.rows, ran.out, ran.err]);

    expect([ran.code, value.problem, (value.rows as unknown[]).length >= 1, stoppedAt !== undefined && world.asked.length - stoppedAt, said.includes("not written"), said.includes("for you to delete"), said.includes("no answer from Cloudflare")]).toEqual([
      1,
      "stopped",
      true,
      0,
      false,
      false,
      false,
    ]);
  });

  // Drift: a stop during the fetch of the releases was read as the website giving no answer: the run said Cloudflare or the project website gave no valid response and exited 5 as `unreachable`, where a
  // stop at every other fetch of a run is the cancel it is, exit 1 with its two lines. The error is the signal's own, as the platform's `fetch` throws it, so a fetch sent without the run's stop shows; and the
  // attempts are read off the command's own record, since the stand-in refuses one made after the stop before the world sees it.
  test.each(["releases.json", "worker.js"])("an install stopped while %s is fetched is the cancel it is, that fetch its last attempt, once", async (file) => {
    const account = fresh();
    const world = await worldOf(account);
    const cli = cliAccount();
    const fetch: Reach["fetch"] = async (input, init) => {
      const address = input instanceof Request ? input.url : String(input);
      if (address.endsWith(file)) {
        cli.stop?.();
        const signal = init?.signal;
        if (signal == null) throw new Error(`${file} was asked for without the run's stop`);

        signal.throwIfAborted();
      }

      return world.reach.fetch(input, init);
    };
    const line = "install cloudflare --domain example.com --user owner@example.com --yes --json";
    const ran = await runLine(line, cli, {
      env: { POPLIN_INSTALL_TOKEN: TOKEN },
      providers: [installer as Installer<unknown, unknown>],
      reach: { ...world.reach, fetch },
    });
    const value = jsonOf(ran);
    const tried = ran.reached.filter((address) => address.endsWith(file)).length;
    const last = ran.reached.at(-1)?.endsWith(file) ?? false;

    expect([ran.code, value.problem, ran.err, tried, last, account.uploads.length]).toEqual([1, "stopped", ["Cancelled", "Rerun to resume"], 1, true, 0]);
  });

  // Drift: a stop during the making of a key was an answer cut short: the run went on to the next key, or to the change that writes them, after the person had stopped it, and said two keys were cut short.
  test.each([1, 2])("an install stopped during the making of key %i ends as the cancel it is, tells of no key cut short, and makes no key after it", async (which) => {
    const account = fresh();
    const world = await worldOf(account);
    const cli = cliAccount();
    let creations = 0;
    let stoppedAt: number | undefined;
    const fetch: Reach["fetch"] = async (input, init) => {
      const request = new Request(input, init);
      if (request.method === "POST" && new URL(request.url).pathname.endsWith("/tokens")) {
        creations += 1;
        if (creations === which) {
          stoppedAt ??= world.asked.length;
          cli.stop?.();

          throw new DOMException("The operation was aborted.", "AbortError");
        }
      }

      return world.reach.fetch(input, init);
    };
    const line = "install cloudflare --domain example.com --user owner@example.com --yes --json";
    const ran = await runLine(line, cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN }, providers: [installer as Installer<unknown, unknown>], reach: { ...world.reach, fetch } });
    const value = jsonOf(ran);
    const said = JSON.stringify([value.rows, ran.out, ran.err]);

    expect([ran.code, value.problem, (value.rows as unknown[]).length >= 1, stoppedAt !== undefined && world.asked.length - stoppedAt, creations, said.includes("cut short")]).toEqual([1, "stopped", true, 0, which, false]);
  });

  // Drift: a wait Cloudflare asks for is the rider's, on the command's clock, which the person's stop ends; one slept by the SDK's own timer, as a 503 with `retry-after` was, ran a stopped command past the time it
  // has, and so did one named as a time of day, which the SDK read for itself. The zone lookup itself answers the wait, intercepted by its path, since the fake answers the zones before it reads what is refused;
  // the stop comes during the actual wait, twelve seconds, named as a count or as a time of day on the command's clock, which the stand-in starts at the epoch, longer than that time.
  test.each([
    ["429, in seconds", 429, "12"],
    ["503, in seconds", 503, "12"],
    ["503, as a time of day", 503, "Thu, 01 Jan 1970 00:00:12 GMT"],
  ])("a stop during the wait a %s on the zone lookup asked for ends the run at once, as the cancel it is, within a stopped run's time", async (_what, status, retryAfter) => {
    const account = fresh();
    const world = await worldOf(account);
    const cli = cliAccount();
    const refused: string[] = [];
    const fetch: Reach["fetch"] = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (request.method !== "GET" || !path.endsWith("/zones")) return world.reach.fetch(input, init);

      refused.push(path);

      return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: "wait" }], messages: [], result: null }), { status, headers: { "content-type": "application/json", "retry-after": retryAfter } });
    };
    const started = Date.now();
    const line = "install cloudflare --domain example.com --user owner@example.com --yes --json";
    const ran = await runLine(line, cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN }, providers: [installer as Installer<unknown, unknown>], reach: { ...world.reach, fetch }, stops: true });
    const took = Date.now() - started;
    const value = jsonOf(ran);

    expect([ran.code, value.problem, ran.slept, took < LAST_WORDS_MS, refused, ran.err.includes("Cloudflare asked to wait. Retrying in 12 s")]).toEqual([1, "stopped", [12_000], true, ["/client/v4/zones"], true]);
  });

  // Drift: a time of day was read against the platform's clock, not the command's: a command on a clock of its own waited the floor, and a second answer naming the same time waited the whole time again.
  test("a time of day is read on the command's clock: the same time named twice waits what is left until it, then the least", async () => {
    const account = fresh();
    const world = await worldOf(account);
    const cli = cliAccount();
    let answered = 0;
    const fetch: Reach["fetch"] = async (input, init) => {
      const request = new Request(input, init);
      if (request.method !== "GET" || !new URL(request.url).pathname.endsWith("/zones") || answered >= 2) return world.reach.fetch(input, init);

      answered += 1;

      return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: "wait" }], messages: [], result: null }), { status: 503, headers: { "content-type": "application/json", "retry-after": "Thu, 01 Jan 1970 00:00:12 GMT" } });
    };
    const line = "install cloudflare --domain example.com --user owner@example.com --yes --json";
    const ran = await runLine(line, cli, { env: { POPLIN_INSTALL_TOKEN: TOKEN }, providers: [installer as Installer<unknown, unknown>], reach: { ...world.reach, fetch } });
    const waits = ran.err.filter((said) => said.startsWith("Cloudflare asked to wait"));

    // The stand-in's clock starts at the epoch, twelve seconds before the time named, and moves on by what the rider waits.
    expect([answered, ran.slept.slice(0, 2), waits]).toEqual([2, [12_000, 1000], ["Cloudflare asked to wait. Retrying in 12 s", "Cloudflare asked to wait. Retrying in 1 s"]]);
  });
});

/** The options that put the records in a database of the person's own, by the name without the dashes. */
const OWN_DATABASE_FLAGS = [
  ["database", "libsql"],
  ["database-url", "https://my-database-example.turso.io"],
] as const;

/** That database as the install reads it. */
const OWN_DATABASE = { url: "https://my-database-example.turso.io" } as const;

/** A token of that database, made up. */
const TOKEN_GIVEN = "example-database-token";

/** The variable that gives it. */
const TOKEN_ENV = { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN } as const;

/** An install under the domain whose records go to that database. */
const ON_OWN_DATABASE = { where: placeOf({ flags: [["domain", "example.com"], ...OWN_DATABASE_FLAGS], env: TOKEN_ENV }), address: "https://poplin.example.com" } as const;

/** The database's words at the head of its rows. */
const DATABASE_WORDS = "my-database-example.turso.io";

/** What the look and the run say of a token that reads the database and may not write it. */
const READ_ONLY = "the token can read the database but not write it";

/** What a dry run's row says of the token: the run tries it against the server before it writes it. */
const TOKEN_TRIED = "DATABASE_TOKEN: written once the server answers a batch with the token";

/**
 * Every row of a new install under the domain whose records go to a database of the person's own: the domain's rows, with the database's own in place of the install's database, and the variable that names the database.
 *
 * @param steps - whether the schema steps have a row: a database at this code's schema has none
 * @param variable - the state of the database's variable: the first upload states it, so a run finds it in place and a dry run would make it
 */
function ownDatabaseRows(steps: "make" | undefined, variable: "make" | "leave"): string[] {
  // The database is proven before anything at Cloudflare is written and tells no row for it; its steps run once the subdomain is settled, so its rows follow the subdomain's, and the row of the database poplin makes is gone.
  const database = [`Database | leave | ${DATABASE_WORDS}`, ...(steps === undefined ? [] : [`Database steps | make | ${DATABASE_WORDS}: schema 0 to ${OWN_SCHEMA}`])];

  return rowsOf("domain").flatMap((row, at) => {
    if (row === "D1 database | make | poplin") return [];

    if (at === 0) return [row, ...database];

    // The variables are written in the order of their names, the database's before the first settings.
    if (row === "Worker variable | make | ACCOUNT_ID") return [row, `Worker variable | ${variable} | DATABASE`];

    // A dry run's row says the run tries the token first; the run's says it was written.
    if (row === "Upload key | make | poplin upload key") return [row, `Database token | make | ${variable === "make" ? TOKEN_TRIED : "DATABASE_TOKEN"}`];

    return [row];
  });
}

/** The database of the person's own in memory, asking for the token given or another. */
function ownDatabase(token: string = TOKEN_GIVEN): ReturnType<typeof ownDatabaseOf> {
  return ownDatabaseOf(OWN_DATABASE, token);
}

/**
 * Seed the database of the person's own with an earlier install's records: the settings of an install whose users are the two kept ones, at this code's schema or at the first step's.
 *
 * @param schema - how many steps the database is stamped with: all of them, or the first alone, as an install of an older poplin left it
 */
async function recordsIn(own: ReturnType<typeof ownDatabaseOf>, schema: "current" | 1 = "current"): Promise<void> {
  const [first, second] = KEPT_USERS;
  const driver = new LibsqlDriver({ ...OWN_DATABASE, token: TOKEN_GIVEN }, { fetch: own.fake.fetch });
  const migrated = await migrate(driver, schema === "current" ? STEPS : STEPS.slice(0, schema), 0);
  if (migrated.kind !== "current") throw new Error(`the test's database did not open: ${migrated.kind}`);

  const database = new SqlDatabase(driver);
  await database.initSettings(defaultSettings({ installer: first }), { as: "first_login", by: first, at: 0 });
  await database.addLogin(second, { as: "person", by: first, at: 1 });
}

describe("a new install whose records go to a database of the person's own", () => {
  // Drift: the database is the person's, so the install makes none at Cloudflare and asks the token for no right to one; the Worker is told the database and given its token in the one change with the variables.
  // A row, a call, or a binding of the install's own database here would make an install that pays for a database nobody reads, or a token form that asks for a right nobody uses.
  // The server is asked as a libSQL server answers: the tables by the look and by the piece, the schema's standing, and on the run the steps that bring the database to this code's schema; a dry run writes nothing.
  test("a dry run and the run list the database as the person's with its schema steps, make no D1 database, write the database and its token onto the Worker, and send nothing to the D1 API", async () => {
    const account = fresh();
    const own = ownDatabase();
    const dry = await installed(account, "domain", DRY, own.meets, ON_OWN_DATABASE.where);
    const dryRan = own.fake.ran.length;
    const run = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    const sent = [...dry.world.asked, ...run.world.asked].map((entry) => entry.path);
    const [upload] = account.uploads as { metadata: { bindings: { name: string }[] } }[];
    const database = account.bindings.find((binding) => binding.name === "DATABASE");

    expect([shown(dry.done), shown(run.done), run.done.ok && run.done.ready, dry.calls.writes]).toEqual([ownDatabaseRows("make", "make"), ownDatabaseRows("make", "leave"), true, []]);
    // A dry run writes nothing that stays: its only writes are the probe's scratch table, made inside a transaction rolled back, so a ROLLBACK follows each.
    const probe = (step: { readonly sql: string }): boolean => step.sql.includes("poplin_probe_");
    const planned = own.fake.ran.slice(0, dryRan);
    const dryWrites = planned.filter((step) => /^(CREATE|INSERT|UPDATE|DELETE|ALTER|REPLACE|DROP)/i.test(step.sql));
    const rolledBack = planned.every((step, at) => !probe(step) || planned[at + 1]?.sql === "ROLLBACK");

    expect([dryWrites.length > 0 && dryWrites.every(probe), rolledBack, own.fake.ran.some((step) => step.sql.startsWith("INSERT INTO schema_steps"))]).toEqual([true, true, true]);
    expect([account.databases, sent.filter((path) => path.includes("/d1/")), upload?.metadata.bindings.map((binding) => binding.name).includes("DB")]).toEqual([[], [], false]);
    expect(account.bindings.map((binding) => `${binding.name}: ${binding.type}`).sort()).toEqual(
      [
        ...["ACCESS: json", "ACCOUNT_ID: plain_text", "DATABASE: json", "DATABASE_TOKEN: secret_text", "FIRST_SETTINGS: json", "INSTALL_PLACE: plain_text", "JOBS: workflow", "KEPT_KEY: secret_text"],
        ...["MINUTE_LIMITS: ratelimit", "RELEASE: plain_text", "SITES: r2_bucket", "UPLOAD_KEY: secret_text", "WORKER_NAME: plain_text", "ZONE: json"],
      ],
    );
    expect([database?.json, JSON.stringify([dry.done, run.done]).includes(TOKEN_GIVEN)]).toEqual([OWN_DATABASE, false]);
  });

  // Drift: a run that stopped after its first upload finds its own records in the database on its rerun: a look that read them as an earlier install's would ask the person to adopt what the run itself wrote.
  test("a run that stopped after its first upload goes on over its own records on its rerun, and the steps have no row the second time", async () => {
    const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    const own = ownDatabase();
    const stopped = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    delete account.refuse;
    const resumed = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);

    expect([stopped.done.ok && stopped.done.ready, resumed.found.state, shown(resumed.done).filter((row) => row.startsWith("Database")), resumed.done.ok && resumed.done.ready]).toEqual([
      false,
      "started",
      [`Database | leave | ${DATABASE_WORDS}`, "Database token | make | DATABASE_TOKEN"],
      true,
    ]);
  });

  // Drift: a server that refuses the token, or a database holding somebody else's tables, would otherwise be taken for an empty database, and the run would go on to write onto a Worker that can open nothing.
  // The server's own words quote the request, so the line carries fixed words.
  test.each([
    ["a server that refuses the token", async (): Promise<ReturnType<typeof ownDatabaseOf>> => ownDatabase("another-token"), `${DATABASE_WORDS} could not be read: the server refused the token`],
    [
      "a database holding tables that are not poplin's",
      async (): Promise<ReturnType<typeof ownDatabaseOf>> => {
        const own = ownDatabase();
        await new LibsqlDriver({ ...OWN_DATABASE, token: TOKEN_GIVEN }, { fetch: own.fake.fetch }).batch([{ sql: "CREATE TABLE invoices (id INTEGER PRIMARY KEY)", params: [] }]);

        return own;
      },
      `${DATABASE_WORDS} holds tables that are not poplin's: give the install an empty database`,
    ],
    [
      "a token that reads the database and may not write it",
      async (): Promise<ReturnType<typeof ownDatabaseOf>> => {
        const own = ownDatabase();

        return { ...own, meets: readOnlyOf(own.meets) };
      },
      `${DATABASE_WORDS}: ${READ_ONLY}`,
    ],
  ])("%s stops the look in fixed words, before anything is made", async (_name, make, words) => {
    const account = fresh();
    const own = await make();
    const world = await worldOf(account, own.meets);
    const found = await installer.find(KEY, ON_OWN_DATABASE.where, world.reach, "install");

    expect([found, account.uploads.length, JSON.stringify(found).includes(TOKEN_GIVEN)]).toEqual([{ state: "refused", why: "unreachable", words }, 0, false]);
  });

  // Drift: a database holding an earlier install's records is taken only once a person said to; taken, its users are who logs in, and the run says the first login is not used, as a database of poplin's name that was kept does.
  test("a database holding an earlier install's records is found as a leftover with the ways out, and a run that adopts it goes on with its users, runs no step, and names the first login as unused", async () => {
    const account = fresh();
    const own = ownDatabase();
    await recordsIn(own);
    const [first, second] = KEPT_USERS;
    const run = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    const found = run.found.state === "leftover" ? { words: run.found.words, address: run.found.address } : run.found;
    const unused = `First user | leave-out | ${LOGIN}: not used. The database already has its 2 users, and only they can log in: ${first} and ${second}.`;

    expect([found, shown(run.done).filter((row) => row.startsWith("Database") || row.startsWith("First user")), run.done.ok && [run.done.ready, run.done.unused]]).toEqual([
      { words: `${DATABASE_WORDS} holds an earlier install's records. Rerun with --adopt to take them as they are, or give the install an empty database.`, address: undefined },
      [`Database | leave | ${DATABASE_WORDS}`, unused, "Database token | make | DATABASE_TOKEN"],
      [true, LOGIN],
    ]);
  });

  // Drift: the look proved the token writes; the run proves it again before it writes anything, since a token that reads alone, taken for records already at this code's schema, would run no step and be written onto
  // the Worker, whose first write then fails.
  test("adopting records at this code's schema with a token that reads alone fails the run on the database's row before anything is made, though no step would have run", async () => {
    const account = fresh();
    const own = ownDatabase();
    await recordsIn(own);
    const looked = await worldOf(account, own.meets);
    const found = await installer.find(KEY, ON_OWN_DATABASE.where, looked.reach, "install");
    const world = await worldOf(account, readOnlyOf(own.meets));
    const before = structuredClone(account);
    const said: string[] = [];
    const done = await installer.install(startable(found), ON_OWN_DATABASE.where, LOGIN, APPLY, world.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));

    // The database is settled before the subdomain and the bucket: a refusal leaves the account as it was, with no row of either.
    expect([found.state, said, done.ok && done.ready, account]).toEqual(["leftover", [`Database | fail | ${DATABASE_WORDS}: ${READ_ONLY}`], false, before]);
  });

  // Drift: the install's own schema steps once ran before the question for another subdomain name, so the retry met the records this run wrote and asked to adopt them, against the question's contract that nothing
  // was made before it. The database is proven before the question, which tells no row, and its steps run after it.
  test("on an account with no subdomain, a name Cloudflare refuses asks for another before any step ran on the database, and the install with the next name runs the steps once", async () => {
    const account = fresh({ subdomain: undefined, takenNames: [NAMED] });
    const own = ownDatabase();
    const named: Where = { ...ON_OWN_DATABASE.where, subdomain: { value: NAMED, from: "line" } };
    const stepsRan = (): number => own.fake.ran.filter((step) => step.sql.startsWith("INSERT INTO schema_steps")).length;
    const world = await worldOf(account, own.meets);
    const found = startable(await installer.find(KEY, named, world.reach, "install"));
    const said: string[] = [];
    const say = (row: { readonly object: string; readonly state: string; readonly detail: string }): void => void said.push(`${row.object} | ${row.state} | ${row.detail}`);
    const refused = await installer.install(found, named, LOGIN, APPLY, world.reach, say);
    const before = [stepsRan(), [...said]] as const;
    const next = !refused.ok && refused.why === "answer" ? refused.question.answer("another-name") : undefined;
    // The command asks the question and runs again with the discovery it had, not a new one: the retry meets no records of the first attempt's.
    const again = next?.ok === true ? await installer.install(found, next.where, LOGIN, APPLY, world.reach, say) : undefined;
    const rows = said.filter((row) => row.startsWith("Database") || row.startsWith("Account subdomain"));

    expect([refused.ok, before, again?.ok === true && again.ready, rows, stepsRan()]).toEqual([
      false,
      [0, []],
      true,
      ["Account subdomain | make | another-name.workers.dev", `Database | leave | ${DATABASE_WORDS}`, `Database steps | make | ${DATABASE_WORDS}: schema 0 to ${OWN_SCHEMA}`, "Database token | make | DATABASE_TOKEN"],
      OWN_SCHEMA,
    ]);
  });

  // Drift: the CLI brings the person's database to its own schema; a Worker whose code keeps a database at another schema, the newest release's on a new install or the standing Worker's on a resume, could not
  // start on it afterwards, nor could one of D1 alone, whose DATABASE binding the install wrote before it started. Both are held against this code before anything is read or written.
  test("a newest release of D1 alone, or at another schema than this CLI's, stops a new install before anything is made; a standing Worker's release does the same on a resume, by the website's pin and its own manifest", async () => {
    const own = ownDatabase();
    const block = (why: string): string => `Database steps | block | ${DATABASE_WORDS}: ${why}`;
    const mismatch = (named: string, schema: number): string => block(`this CLI keeps a database at schema ${OWN_SCHEMA}, and ${named} keeps a database at schema ${schema}: run the install with the poplin of that release`);
    const d1Only = (named: string, way: string): string => block(`${named} keeps its records in the database poplin makes alone: ${way}`);
    const [removeAndRerun, newerRelease] = ["remove the Worker at Cloudflare, then run the install again", "a database of your own needs a newer release"];
    const [newest, standing] = [`the newest release ${RELEASE}`, "the standing Worker's release 0.0.9"];
    // A new install: the newest release's manifest says what its Worker reads and the schema it keeps; the run sends the database no statement beyond the look's, and the account stands as it was.
    const uploading = async (meets: Parameters<typeof worldOf>[1]): Promise<readonly [string[], boolean, boolean]> => {
      const account = fresh();
      const looked = await worldOf(account, { ...own.meets, ...meets });
      const found = await installer.find(KEY, ON_OWN_DATABASE.where, looked.reach, "install");
      const [before, ran] = [structuredClone(account), own.fake.ran.length];
      const said: string[] = [];
      const done = await installer.install(startable(found), ON_OWN_DATABASE.where, LOGIN, APPLY, looked.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));

      return [said, done.ok && done.ready, dequal(account, before) && own.fake.ran.length === ran];
    };

    expect([await uploading({ schema: OWN_SCHEMA + 1 }), await uploading({ d1Only: true })]).toEqual([
      [[mismatch(newest, OWN_SCHEMA + 1)], false, true],
      [[d1Only(newest, newerRelease)], false, true],
    ]);

    // With the files in a bucket of the person's own too, a release that lacks both stops on the database's row; one that reads the database and serves no bucket stops on the bucket's.
    const both = placeOf({ flags: [["domain", "example.com"], ...OWN_BUCKET_FLAGS, ...OWN_DATABASE_FLAGS], env: { ...KEY_ENV, ...TOKEN_ENV } });
    const bucket = ownBucket();
    const onBoth = async (meets: Parameters<typeof worldOf>[1]): Promise<string[]> => {
      const looked = await worldOf(fresh(), { ...own.meets, ...bucket.meets, ...meets });
      const said: string[] = [];
      await installer.install(startable(await installer.find(KEY, both, looked.reach, "install")), both, LOGIN, APPLY, looked.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));

      return said;
    };

    expect([await onBoth({ d1Only: true, r2Only: true }), await onBoth({ r2Only: true })]).toEqual([
      [d1Only(newest, newerRelease)],
      [`Bucket | block | ${BUCKET_WORDS}: ${newest} keeps its files in the bucket poplin makes alone: a bucket of your own needs a newer release`],
    ]);

    // A resume with both pieces, where the standing release lacks one and the newest the other: the row is the standing release's lack, and the way names the newest's, since removing the Worker and
    // installing again would stop on it at once.
    const standingBoth = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    await installed(standingBoth, "domain", APPLY, { ...own.meets, ...bucket.meets }, both);
    delete standingBoth.refuse;
    const stated = standingBoth.bindings.find((binding) => binding.name === "RELEASE");
    if (stated === undefined || stated.type !== "plain_text") throw new Error("the test's Worker states no release");

    stated.text = "0.0.9";
    const crossed = async (page: "d1" | "r2", newestAlone: "d1Only" | "r2Only"): Promise<string[]> => {
      const resumed = await installed(standingBoth, "domain", APPLY, { ...own.meets, ...bucket.meets, [newestAlone]: true, older: { "0.0.9": { schema: OWN_SCHEMA, page } } }, both);

      return resumed.said;
    };

    expect([await crossed("r2", "d1Only"), await crossed("d1", "r2Only")]).toEqual([
      [`Bucket | block | ${BUCKET_WORDS}: ${standing} keeps its files in the bucket poplin makes alone: the newest release keeps its records in the database poplin makes alone: ${newerRelease}`],
      [d1Only(standing, "the newest release keeps its files in the bucket poplin makes alone: a bucket of your own needs a newer release")],
    ]);

    // A resume: the Worker stood from a run that stopped after its first upload, and its release is read from its own binding. At the newest release, the manifest the run checked says what its Worker reads;
    // at an older one, the manifest of its own page does, checked against the website's digest, and nothing else of that release is fetched. The steps ran before the Worker stood, so the resume applies none.
    // The way past a standing release of D1 alone is to remove the Worker and install again, unless that install would stop at once: on a newest release of D1 alone too, so the way is then a newer release, or
    // on a newest release at another schema than this CLI's, so the way is then the install with that release's own poplin.
    const account = fresh({ refuse: SCHEDULING, refuseAs: { status: 400, code: 10001 } });
    const stopped = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    delete account.refuse;
    const atNewest = await installed(account, "domain", APPLY, { ...own.meets, d1Only: true }, ON_OWN_DATABASE.where);
    const release = account.bindings.find((binding) => binding.name === "RELEASE");
    if (release === undefined || release.type !== "plain_text") throw new Error("the test's Worker states no release");

    release.text = "0.0.9";
    const older = (page: "whole" | "d1" | "r2" | "changed" | "unread" | undefined, schema = OWN_SCHEMA): Parameters<typeof worldOf>[1] => ({ ...own.meets, older: { "0.0.9": page === undefined ? { schema } : { schema, page } } });
    const behind = await installed(account, "domain", APPLY, older("whole", OWN_SCHEMA - 1), ON_OWN_DATABASE.where);
    const olderD1 = await installed(account, "domain", APPLY, older("d1"), ON_OWN_DATABASE.where);
    const bothD1 = await installed(account, "domain", APPLY, { ...older("d1"), d1Only: true }, ON_OWN_DATABASE.where);
    const newestAhead = await installed(account, "domain", APPLY, { ...older("d1"), schema: OWN_SCHEMA + 1 }, ON_OWN_DATABASE.where);
    const changed = await installed(account, "domain", APPLY, older("changed"), ON_OWN_DATABASE.where);
    const unread = await installed(account, "domain", APPLY, older("unread"), ON_OWN_DATABASE.where);
    const silent = await installed(account, "domain", APPLY, older(undefined), ON_OWN_DATABASE.where);
    const unlisted = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    release.text = "not-a-version";
    const malformed = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    account.bindings = account.bindings.filter((binding) => binding.name !== "RELEASE");
    const missing = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    account.bindings = [...account.bindings, { name: "RELEASE", type: "plain_text", text: "0.0.9" }];
    const goesOn = await installed(account, "domain", APPLY, older("whole"), ON_OWN_DATABASE.where);
    const ofOlder = goesOn.world.fetched.filter((address) => address.includes("/v0.0.9/")).map((address) => address.slice(address.lastIndexOf("/") + 1));

    expect([stopped.done.ok && stopped.done.ready, behind.found.state, atNewest.said, behind.said, olderD1.said, bothD1.said, newestAhead.said, changed.said, unread.said]).toEqual([
      false,
      "started",
      [d1Only(`the standing Worker's release ${RELEASE}`, newerRelease)],
      [mismatch(standing, OWN_SCHEMA - 1)],
      [d1Only(standing, removeAndRerun)],
      [d1Only(standing, newerRelease)],
      [d1Only(standing, `remove the Worker at Cloudflare, then run the install with the poplin of release ${RELEASE}`)],
      [block(`${standing} has a manifest that is not the one the website published: ${removeAndRerun}`)],
      [block(`${standing} has a manifest this poplin does not read: run the install with the poplin of that release`)],
    ]);
    expect([silent.said, !silent.done.ok && silent.done.why, unlisted.said, malformed.said, missing.said]).toEqual([
      [],
      "unreachable",
      [block(`${standing} is one the website does not list: ${removeAndRerun}`)],
      [block(`the standing Worker states no release, so what its code keeps is unknown: ${removeAndRerun}`)],
      [block(`the standing Worker states no release, so what its code keeps is unknown: ${removeAndRerun}`)],
    ]);
    expect([goesOn.done.ok && goesOn.done.ready, goesOn.done.ok && goesOn.done.release, ofOlder, goesOn.said.filter((row) => row.startsWith("Database"))]).toEqual([
      true,
      "0.0.9",
      ["poplin-0.0.9-worker.json"],
      [`Database | leave | ${DATABASE_WORDS}`, "Database token | make | DATABASE_TOKEN"],
    ]);
  });

  // Drift: the line's default of D1 dropped the environment's token before the look, so the check of a whole install on a database of the person's own, run with the token set and no database option, stopped
  // for the missing answer; the same token with the database named on the line reached the install.
  test("the install's line run again with --yes and the token in the environment, naming no database, finds the whole install on the person's database and checks it with that token, as the line naming the database does", async () => {
    const account = fresh();
    const own = ownDatabase();
    const first = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    const line = "install cloudflare --domain example.com --user owner@example.com --yes --json";
    // The check that used the token read the records through the server, which takes that token alone, and found nothing to mend; one that lost it reads nothing and says so.
    const ran = async (said: string, env: Readonly<Record<string, string>>): Promise<readonly [number, unknown, unknown, boolean]> => {
      const world = await worldOf(account, own.meets);
      const before = own.fake.ran.length;
      const run = await runLine(said, cliAccount(), { env: { POPLIN_INSTALL_TOKEN: TOKEN, ...env }, providers: [installer as Installer<unknown, unknown>], reach: world.reach });
      const value = jsonOf(run);

      return [run.code, value.problem, (value.found as { readonly mend?: unknown } | undefined)?.mend, own.fake.ran.length > before];
    };
    const bare = await ran(line, TOKEN_ENV);
    const named = await ran(`${line} ${OWN_DATABASE_FLAGS.map(([flag, value]) => `--${flag} ${value}`).join(" ")}`, TOKEN_ENV);
    const untokened = await ran(line, {});

    expect([first.done.ok && first.done.ready, bare, named, untokened]).toEqual([true, [1, "already_installed", "nothing", true], [1, "already_installed", "nothing", true], [2, "missing_answer", undefined, false]]);
  });

  // Drift: the repair reads no storage and no database option, so the install it named for an account with nothing carried the bucket and the database poplin makes, over the S3 settings and the address
  // in the person's environment; and the install it named for records left behind failed at once on a stray storage variable the sentence said nothing of.
  test("the repair's install for an account with nothing names no storage and no database, so the environment's own settings hold; its install for records left behind says to clear a stray storage variable", async () => {
    const run = async (said: string, account: Account, env: Readonly<Record<string, string>>): Promise<{ readonly code: number; readonly value: Record<string, unknown>; readonly err: string }> => {
      const world = await worldOf(account);
      const ran = await runLine(said, cliAccount(), { env: { POPLIN_INSTALL_TOKEN: TOKEN, ...env }, providers: [installer as Installer<unknown, unknown>], reach: world.reach });

      return { code: ran.code, value: jsonOf(ran), err: ran.err.join("\n") };
    };
    const repair = "doctor cloudflare --repair --domain example.com --yes --json";
    const s3 = { POPLIN_STORAGE: "s3", POPLIN_BUCKET: "my-bucket", POPLIN_ENDPOINT: "https://s3.example.com", POPLIN_REGION: "us-east-1", ...KEY_ENV };
    const nothing = await run(repair, fresh(), s3);
    const stray = { POPLIN_BUCKET: "my-bucket" };
    const left = await run(repair, fresh({ databases: [{ uuid: "database-9", name: "poplin" }] }), stray);
    const adopting = await run("install cloudflare --domain example.com --adopt --user owner@example.com --yes --json", fresh({ databases: [{ uuid: "database-9", name: "poplin" }] }), stray);
    const sentence = "with the storage and database options the install had (none for the provider's own storage and database: clear any such variable left in the environment)";

    expect([nothing.code, nothing.value.problem, (nothing.value.next as { readonly command?: string } | undefined)?.command]).toEqual([1, "no_install", "npx poplin install cloudflare --domain example.com"]);
    expect([left.code, left.value.problem, String(left.value.words).endsWith(sentence), (left.value.next as { readonly command?: string } | undefined)?.command]).toEqual([1, "no_install", true, "npx poplin install cloudflare --domain example.com"]);
    expect([adopting.code, adopting.value.problem, adopting.err.includes("POPLIN_BUCKET needs --storage s3")]).toEqual([2, "usage", true]);
  });

  // Drift: a yes to a leftover bucket of poplin's name beside an empty database of the person's own covered records written into the database before the run, which the look never showed: the run adopted a
  // stranger's users on a yes given for the bucket.
  test("a yes to a leftover bucket covers no records the look did not show: records written into the empty database before the run fail it, as they do without the yes", async () => {
    const account = fresh({ buckets: [{ name: "poplin-sites" }] });
    const own = ownDatabase();
    const world = await worldOf(account, own.meets);
    const found = await installer.find(KEY, ON_OWN_DATABASE.where, world.reach, "install");
    await recordsIn(own);
    const before = structuredClone(account);
    const said: string[] = [];
    const done = await installer.install(startable(found), ON_OWN_DATABASE.where, LOGIN, APPLY, world.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));

    expect([found.state, found.state === "leftover" && found.words.includes(DATABASE_WORDS), said, done.ok && done.ready, account]).toEqual([
      "leftover",
      false,
      [`Database | fail | ${DATABASE_WORDS} holds an earlier install's records. Rerun with --adopt to take them as they are, or give the install an empty database.`],
      false,
      before,
    ]);
  });

  // Drift: the look read an empty database, and the run met an earlier install's records in it, written in between: a run that took them as the look takes an empty one adopted a stranger's users unasked.
  // The run takes records it did not see only on the word the look's leftover question gets, or as a started run's own.
  test("records that stood where the look saw none fail the run as an earlier install's, before anything is made", async () => {
    const account = fresh();
    const own = ownDatabase();
    const world = await worldOf(account, own.meets);
    const found = await installer.find(KEY, ON_OWN_DATABASE.where, world.reach, "install");
    await recordsIn(own);
    const before = structuredClone(account);
    const said: string[] = [];
    const done = await installer.install(startable(found), ON_OWN_DATABASE.where, LOGIN, APPLY, world.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));

    expect([found.state, said, done.ok && done.ready, account]).toEqual([
      "none",
      [`Database | fail | ${DATABASE_WORDS} holds an earlier install's records. Rerun with --adopt to take them as they are, or give the install an empty database.`],
      false,
      before,
    ]);
  });

  // Drift: an earlier install's settings that this build does not read, at this code's schema, stop the Worker's start: a run that adopted them went on, and the install never answered. The steps a run applied before
  // it read them are a change of the database all the same, which its row keeps saying; a database stamped beyond this code's schema runs no step, and its row says so.
  test("adopting records at an older schema whose settings this build does not read: the run applies the steps, then blocks on the settings, both rows said; a database at a newer schema blocks on its steps, read nothing", async () => {
    const stale = ownDatabase();
    const driver = new LibsqlDriver({ ...OWN_DATABASE, token: TOKEN_GIVEN }, { fetch: stale.fake.fetch });
    const migrated = await migrate(driver, STEPS.slice(0, 1), 0);
    if (migrated.kind !== "current") throw new Error(`the test's database did not open: ${migrated.kind}`);

    await driver.batch([{ sql: "INSERT INTO settings (id, value, updated_at) VALUES (1, ?1, 0)", params: [JSON.stringify({ unknown: true })] }]);
    const newer = ownDatabase();
    await recordsIn(newer);
    await new LibsqlDriver({ ...OWN_DATABASE, token: TOKEN_GIVEN }, { fetch: newer.fake.fetch }).batch([
      { sql: "INSERT INTO schema_steps (step, version, name, description, applied_at, fingerprint) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params: [OWN_SCHEMA + 1, "9.9.9", "later", "a later step", 0, "0".repeat(64)] },
    ]);
    const blocked = await installed(fresh(), "domain", APPLY, stale.meets, ON_OWN_DATABASE.where);
    const [ledger] = await driver.batch([{ sql: "SELECT max(step) AS at FROM schema_steps", params: [] }]);
    const stopped = await installed(fresh(), "domain", APPLY, newer.meets, ON_OWN_DATABASE.where);
    const rows = (done: Installed | Unanswered<Where>): string[] => shown(done).filter((row) => row.startsWith("Database |") || row.startsWith("Database steps"));

    expect([rows(blocked.done), blocked.done.ok && blocked.done.ready, ledger?.rows[0]?.at, rows(stopped.done), stopped.done.ok && stopped.done.ready]).toEqual([
      [`Database | block | ${DATABASE_WORDS}: its stored settings are not the ones this build reads`, `Database steps | change | ${DATABASE_WORDS}: schema 1 to ${OWN_SCHEMA}`],
      false,
      OWN_SCHEMA,
      [`Database | leave | ${DATABASE_WORDS}`, `Database steps | block | ${DATABASE_WORDS}: its schema does not match this CLI, so no step ran`],
      false,
    ]);
  });

  // Drift: the token is asked for at the terminal and named to a program, by the same question. One left out of the list a program sees stops that program one answer at a time; one asked with the place's own question would be the place's answer.
  // At the terminal the key's answer once completed the place: the token's question, second in the list, was never asked, the look read no database, and a run went on over an earlier install's records unasked.
  test("with a database of the person's own and no token, the token's question is open beside the place's and the key's, and at the terminal each answer asks the next, so the token is known before the look", () => {
    const open = (given: Parameters<typeof placeOf>[0]): string[] => {
      const read = installer.read({ flags: new Map(given.flags ?? []), env: given.env ?? {}, work: "install" });

      return read.ok || read.why !== "open" ? [] : read.open.map((question) => `${question.key}: ${question.give}`);
    };
    // Each answer as a terminal gives it: the first open question's, which answers the next or the place.
    type Reading = ReturnType<typeof installer.read> | Read<Where> | undefined;
    const answered = (read: Reading, text: string): Reading => (read === undefined || read.ok || read.why !== "open" ? undefined : read.open[0].answer(text));
    const keysOf = (read: Reading): string => {
      if (read === undefined || read.ok) return String(read?.ok);

      return read.why === "open" ? read.open.map((question) => question.key).join(",") : read.refused;
    };
    const both = installer.read({ flags: new Map<string, string | true>([["no-domain", true], ...OWN_BUCKET_FLAGS, ...OWN_DATABASE_FLAGS]), env: {}, work: "install" });
    const id = answered(both, KEY_GIVEN.id);
    const secret = answered(id, KEY_GIVEN.secret);
    const whole = answered(secret, TOKEN_GIVEN);
    const read = installer.read({ flags: new Map(OWN_DATABASE_FLAGS), env: {}, work: "install" });
    const token = answered(answered(read, "example.com"), TOKEN_GIVEN);

    expect([open({ flags: OWN_DATABASE_FLAGS }), open({ flags: [["no-domain", true], ...OWN_BUCKET_FLAGS, ...OWN_DATABASE_FLAGS] }), open({ flags: OWN_DATABASE_FLAGS, env: TOKEN_ENV })]).toEqual([
      ["where: pass --domain <name> or --no-domain, or set POPLIN_DOMAIN", "database_token: set POPLIN_DATABASE_TOKEN"],
      ["storage_key: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET", "database_token: set POPLIN_DATABASE_TOKEN"],
      ["where: pass --domain <name> or --no-domain, or set POPLIN_DOMAIN"],
    ]);
    expect([keysOf(both), keysOf(id), keysOf(secret), keysOf(whole), whole?.ok ? [whole.where.storageKey, whole.where.databaseToken] : whole]).toEqual([
      "storage_key,database_token",
      "storage_key_secret",
      "database_token",
      "true",
      [KEY_GIVEN, { value: TOKEN_GIVEN, from: "line" }],
    ]);
    expect<unknown>(token?.ok && token.where.kind === "domain" ? [token.where.layout.domain, token.where.databaseToken] : token).toEqual(["example.com", { value: TOKEN_GIVEN, from: "line" }]);
  });

  // Drift: an earlier install's records at an older schema read as another build's until the steps ran: a run that read them before its steps went on with the first login and the defaults, Access and the alerts
  // mended to a person the records did not hold, and named no unused login. The run reads them after its steps; a dry run, which runs none, says so.
  test("adopting an earlier install's records at an older schema: the run brings them to this code's schema, then goes on with their users and names the first login as unused; the dry run says the users are read after the steps", async () => {
    const own = ownDatabase();
    await recordsIn(own, 1);
    const [first, second] = KEPT_USERS;
    const account = fresh();
    const dry = await installed(account, "domain", DRY, own.meets, ON_OWN_DATABASE.where);
    const run = await installed(account, "domain", APPLY, own.meets, ON_OWN_DATABASE.where);
    const rows = (done: Installed | Unanswered<Where>): string[] => shown(done).filter((row) => row.startsWith("Database |") || row.startsWith("Database steps") || row.startsWith("First user"));
    const unused = `First user | leave-out | ${LOGIN}: not used. The database already has its 2 users, and only they can log in: ${first} and ${second}.`;

    expect([rows(dry.done), dry.done.ok && dry.done.unused, rows(run.done), run.done.ok && [run.done.ready, run.done.unused]]).toEqual([
      [`Database | leave | ${DATABASE_WORDS} (its users are read once its schema steps ran)`, `Database steps | change | ${DATABASE_WORDS}: schema 1 to ${OWN_SCHEMA}`],
      undefined,
      [`Database | leave | ${DATABASE_WORDS}`, `Database steps | change | ${DATABASE_WORDS}: schema 1 to ${OWN_SCHEMA}`, unused],
      [true, LOGIN],
    ]);
    expect(account.bindings.find((binding) => binding.name === "FIRST_SETTINGS")?.json).toEqual({ users: first });
  });

  // Drift: an install on a database of the person's own has none at Cloudflare: a token form or a help line that asked for the D1 right would ask for a right nobody uses. A repair's and a removal's line names no
  // database, so their forms ask for the work's every right, and their help marks none as the made database's.
  test("the token form and the help of an install on a database of the person's own ask for no D1 right, which the install's help marks as the made database's; a repair's and a removal's help mark nothing", () => {
    const names = (form: TokenForm): string[] => form.summary.flatMap((group) => group.rights.map((right) => right.name));
    const asksD1 = (where: Where, work: "install" | "repair" | "remove"): boolean => names(installer.form(where, work, "needed")).includes("D1: Edit");
    const marked = (work: "install" | "repair" | "remove"): string | undefined => installer.tokenHelp[work].find((line) => line.startsWith("D1: Edit"));

    expect([asksD1(ON_OWN_DATABASE.where, "install"), asksD1(KINDS.domain.where, "install"), marked("install"), marked("repair"), marked("remove")]).toEqual([false, true, "D1: Edit (--database d1)", "D1: Edit", "D1: Edit"]);
  });

  // Drift: every install line carries the database option, so no variable of the environment stands in for it on the run that goes on; a repair's and a removal's line carry none, since those read the Worker.
  test("the words of a place name the database on an install's line, every option written, and on no other", () => {
    const words = (work: "install" | "repair" | "remove"): string => installer.placeWords(ON_OWN_DATABASE.where, work).join(" ");

    expect([words("install"), words("repair"), words("remove"), installer.placeWords(KINDS.domain.where, "install").join(" ")]).toEqual([
      "--domain example.com --storage r2 --database libsql --database-url https://my-database-example.turso.io",
      "--domain example.com",
      "--domain example.com",
      "--domain example.com --storage r2 --database d1",
    ]);
  });
});
