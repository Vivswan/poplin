// A repair with an account token against a whole install at the fake API, whose database is asked through the API's query route.
// Without these a repair from a terminal could change what stands, take a release nobody asked for, leave one kind of install behind, or let a token that may only read add a user.

import { afterAll, describe, expect, test } from "bun:test";
import { type Login, parseLogin } from "@poplin/core/src/auth/logins";
import { OWN_SCHEMA } from "@poplin/core/src/database/open";
import type { Mend, Repaired, Run, Token, Ways, Whole } from "@poplin/core/src/install/installer";
import type { Place, Where } from "../../../../../src/shared/install/first/find";
import { installer } from "../../../../../src/shared/install/first/installer";
import { keepsLines, observabilityOf } from "../../../../../src/shared/install/pieces/worker-logs/worker-logs";
import { ACCOUNT, type Account, answer, emptyAccount, KEY_VALUE_START, TOKEN } from "../../support/fake-install";
import { after } from "../../../../../../../cli/src/install/line/command";
import { withThen } from "../../../../../../../cli/src/install/report";
import { lineAt } from "../../support/line";
import { type Store, storeOf } from "../../support/fake-store";
import { bucketOf, databaseOf, laxTaken, ownBucketOf, ownDatabaseOf, readOnlyOf, RELEASE, worldOf } from "../../support/fake-reach";
import { LibsqlDriver } from "@poplin/core/src/database/libsql/driver";
import { closeFakes } from "@poplin/core/tests/database/libsql/support/fake-libsql";
import type { Asked } from "../../support/replies";

// The servers in memory each keep a file of their own, which the file that made them removes once its cases ran.
afterAll(closeFakes);

/** The first login of every install here, and the email a repair is asked to add. */
const [OWNER, LOST] = [loginOf("owner@example.com"), loginOf("lost@example.com")];

/** The token, in the form the provider takes. */
const KEY = tokenOf(TOKEN);

/** The two kinds of install: where each goes, the other kind's place, and the dashboard's address. */
const KINDS = {
  domain: { where: placeOf([["domain", "example.com"]]), other: placeOf([["no-domain", true]]), address: "https://poplin.example.com", elsewhere: "This install is under example.com. Pass --domain example.com." },
  "no-domain": { where: placeOf([["no-domain", true]]), other: placeOf([["domain", "example.com"]]), address: "https://poplin.example.workers.dev", elsewhere: "This install has no domain. Pass --no-domain." },
} as const;

/** A dry run, and a run. */
const [DRY, APPLY]: readonly [Run, Run] = ["dry-run", "apply"];

/** What a line that carries `--update` asks of a repair. */
const UPDATE = { update: true } as const;


/** The words of an install that runs a newer release than the newest this poplin reads: no command line, the CLI names the latest CLI's repair. */
const NEWER_WORDS = `The install runs 0.4.0, newer than the latest release this CLI knows, ${RELEASE}. Nothing is downgraded: the latest CLI's repair goes on with it.`;


/** The calls a repair that changes nothing sends, pinned for each kind: all of them read. */
const CALLS: Readonly<Record<keyof typeof KINDS, number>> = { domain: 33, "no-domain": 29 };

/** A version below the release the website names, which an install that is behind runs. */
const OLDER = "0.2.0";

/** The upload of the install's Worker, and a call of its database's query route, as a change is told. */
const [UPLOAD, QUERY] = [`PUT /accounts/${ACCOUNT}/workers/scripts/poplin`, `POST /accounts/${ACCOUNT}/d1/database/made-0/query`];

/** The calls a repair that updates sends to bring an install to the newest release, beside the ones of a repair that changes nothing, pinned: the cron list, the bindings, the upload, and how the database stands. */
const UPLOAD_CALLS = 4;

/** The alerts of each kind that are mailed to the first user, each with the call that changes it once that user is another: a row, then a call. */
const FOLLOWS: Readonly<Record<keyof typeof KINDS, readonly (readonly [string, string])[]>> = {
  domain: [
    ["Budget alert | change | poplin: usage charges reached 1 dollar", `PUT /accounts/${ACCOUNT}/alerting/v3/policies/made-0`],
    ["Certificate alert | change | poplin: certificates of every domain of the account", `PUT /accounts/${ACCOUNT}/alerting/v3/policies/made-1`],
  ],
  "no-domain": [["Budget alert | change | poplin: usage charges reached 1 dollar", `PUT /accounts/${ACCOUNT}/alerting/v3/policies/made-0`]],
};

/** The pieces of each kind that an optional permission makes, each with that permission, in the order of their rows. */
const OPTIONAL: Readonly<Record<keyof typeof KINDS, readonly string[]>> = {
  domain: ["Redirect rule | Single Redirect: Edit", "WAF rule | Zone WAF: Edit", "Rate rule | Zone WAF: Edit", "Bot settings | Bot Management: Edit", "Budget alert | Notifications: Edit", "Certificate alert | Notifications: Edit"],
  "no-domain": ["Budget alert | Notifications: Edit"],
};

/** The calls that add one user, in order: the policy is found, written, and only then is the user stored. */
const ADD_CALLS = [`GET /accounts/${ACCOUNT}/access/policies`, `PUT /accounts/${ACCOUNT}/access/policies/made-1`, `POST /accounts/${ACCOUNT}/d1/database/made-0/query`];

/** What the row of a user says where the token may not write the login. */
const LACKS_ACCESS = "User | block | lost@example.com: The account token lacks Access: Apps and Policies: Edit";

/** The kinds, for a test of each. */
const BOTH = Object.keys(KINDS) as (keyof typeof KINDS)[];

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

/** Read a place from options and variables a test wrote by hand, as the work given reads them; a refusal is a mistake in the test. */
function placeOf(flags: readonly (readonly [string, string | true])[], env: Readonly<Record<string, string>> = {}, work: "install" | "repair" = "repair"): Where {
  const read = installer.read({ flags: new Map(flags), env, work });
  if (!read.ok) throw new Error(`the test's place was refused: ${JSON.stringify(read)}`);

  return read.where;
}

/** The variables that give a key of a bucket of the person's own, made up. */
const KEY_ENV = { POPLIN_STORAGE_KEY_ID: "AKIAEXAMPLE", POPLIN_STORAGE_KEY_SECRET: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" } as const;

/** Another key, made up, which a rotation puts in the first one's place. */
const ROTATED_KEY = { id: "AKIAROTATED", secret: "rotated-secret-of-the-repair-test-0000000" } as const;

/** What a dry run's row says of a key the line gave: the run tries it against the bucket before it writes it. */
const KEY_TRIED = "STORAGE_KEY: written once the bucket takes a write, a read, and a delete with the key";

/** The key the install was given, as the variables hold it. */
const KEY_GIVEN = { id: KEY_ENV.POPLIN_STORAGE_KEY_ID, secret: KEY_ENV.POPLIN_STORAGE_KEY_SECRET } as const;

/** The bucket the install names, as `ownInstall` makes it. */
const OWN_BUCKET = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1" } as const;

/** Whether a call changes anything: any call but a read, and a call of the query route only where a statement of it writes. */
function writes(entry: Asked): boolean {
  if (entry.method === "GET") return false;

  const { sql } = (entry.body ?? {}) as { readonly sql?: string };

  return !entry.path.endsWith("/query") || /\b(insert|update|delete)\b/i.test(sql ?? "");
}

/** The rows as the command shows them: a row that says to run something after carries the step, which the one formatter words, so a producer that drops the step shows here. */
function shown(done: Repaired<Where>): string[] {
  if (!done.ok) return [`not mended: ${done.why}: ${done.words}`];

  return done.rows.map(withThen((then) => after(then, lineAt(undefined, undefined)))).map((row) => `${row.object} | ${row.state} | ${row.detail}`);
}

/** The emails the login's policy lets through at the fake API. */
function letThrough(account: Account): string[] {
  const policy = account.policies.find((candidate) => candidate.name === "poplin logins") as { readonly include?: readonly { readonly email: { readonly email: string } }[] } | undefined;

  return (policy?.include ?? []).map((rule) => rule.email.email);
}

/**
 * Make a whole install of a kind in a new account, as `poplin install` makes it, with its first login stored.
 *
 * @param changes - how the account differs while the install is made, such as Access switched off
 * @param stored - what the install's database holds: the settings of an install whose first login is this one, or `nothing` for an install that never answered a request
 */
async function wholeInstall(kind: keyof typeof KINDS, changes: Partial<Account> = {}, stored: Login | "nothing" = OWNER): Promise<Omit<Account, "store"> & { store: Store }> {
  const account: Account = { ...emptyAccount(), bindings: [], noWorker: true, ...changes };
  const world = await worldOf(account);
  const found = await installer.find(KEY, KINDS[kind].where, world.reach, "install");
  if (found.state !== "none") throw new Error(`the test's account was not empty: ${found.state}`);

  await installer.install(found, KINDS[kind].where, OWNER, APPLY, world.reach, () => undefined);

  return Object.assign(account, { store: await storeOf(stored === "nothing" ? undefined : stored) });
}

/**
 * Make a whole install whose Worker states another release than the one the website names, as one that could not take that release by itself.
 * Its latest version is the one the install's change of the settings made, as on every real install.
 *
 * @param version - the release its Worker's `RELEASE` binding names
 */
async function behindInstall(kind: keyof typeof KINDS, version: string = OLDER, stored: Login | "nothing" = OWNER): ReturnType<typeof wholeInstall> {
  const account = await wholeInstall(kind, {}, stored);
  account.bindings = account.bindings.map((binding) => (binding.name === "RELEASE" ? { ...binding, text: version } : binding));

  return account;
}

/** What one find and one repair left behind: what the repair came to and told on the way, and every call it sent. */
interface Outcome {
  readonly done: Repaired<Where>;
  readonly said: string[];
  readonly calls: readonly Asked[];
  readonly changes: string[];
  readonly slept: readonly number[];
}

/** Find the install, then repair it, in one stand-in world. */
async function repaired(account: Account, kind: keyof typeof KINDS, mend: Partial<Mend> = {}, where: Where = KINDS[kind].where, meets: Parameters<typeof worldOf>[1] = {}): Promise<Outcome> {
  const world = await worldOf(account, meets);
  const found = await installer.find(KEY, where, world.reach, "repair");
  if (found.state !== "whole") throw new Error(`no whole install to repair: ${found.state}`);

  const sought = world.asked.length;
  const said: string[] = [];
  const whole: Whole<Place> = found;
  const done = await installer.repair(whole, where, { run: APPLY, update: false, addUser: undefined, rotate: true, ...mend }, world.reach, (row) => said.push(`${row.object} | ${row.state} | ${row.detail}`));
  const calls = world.asked.slice(sought);

  return { done, said, calls, changes: calls.filter(writes).map((entry) => `${entry.method} ${entry.path.split("?")[0]}`), slept: world.slept };
}

/** The install under the domain whose files are in a bucket of the person's own, as the install's line and a repair's each name it: with the key the variables give, and without. */
const OWN = {
  install: placeOf([["domain", "example.com"], ["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"], ["region", "us-east-1"]], KEY_ENV, "install"),
  keyed: placeOf([["domain", "example.com"]], KEY_ENV),
  rotated: placeOf([["domain", "example.com"]], { POPLIN_STORAGE_KEY_ID: ROTATED_KEY.id, POPLIN_STORAGE_KEY_SECRET: ROTATED_KEY.secret }),
  bare: placeOf([["domain", "example.com"]]),
} as const;

describe("a repair of an install whose files are in a bucket of the person's own", () => {
  /** A whole install on the person's own bucket, made as `poplin install` makes it. */
  async function ownInstall(): Promise<Account> {
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const world = await worldOf(account, bucketOf(OWN.install));
    const found = await installer.find(KEY, OWN.install, world.reach, "install");
    if (found.state !== "none") throw new Error(`the test's account was not empty: ${found.state}`);

    await installer.install(found, OWN.install, OWNER, APPLY, world.reach, () => undefined);

    return Object.assign(account, { store: await storeOf(OWNER) });
  }

  const key = (outcome: Outcome): string[] => shown(outcome.done).filter((row) => row.startsWith("Bucket") || row.startsWith("Storage key") || row.startsWith("Upload key"));

  // Drift: the update's bindings check passed a release of R2 alone for a Worker that lacks SITES by design, and uploaded code that builds its store on SITES as it starts, on a bucket of the person's own.
  test("an update to a release whose Worker serves no bucket of the person's own is refused before anything is sent, in a dry run as in a run, and the install runs what it ran", async () => {
    const account = await ownInstall();
    account.bindings = account.bindings.map((binding) => (binding.name === "RELEASE" ? { ...binding, text: OLDER } : binding));
    const meets = { ...bucketOf(OWN.install), r2Only: true } as const;
    const dry = await repaired(account, "domain", { run: DRY, ...UPDATE }, OWN.keyed, meets);
    const run = await repaired(account, "domain", UPDATE, OWN.keyed, meets);
    // At another schema too, the release is one no poplin's repair places on the bucket: the row says so, in place of sending the person to the newest poplin's repair.
    const both = await repaired(account, "domain", UPDATE, OWN.keyed, { ...meets, schema: OWN_SCHEMA + 1 });
    const worker = (outcome: Outcome): string[] => shown(outcome.done).filter((row) => row.startsWith("Worker |"));
    const row = `Worker | block | poplin, runs ${OLDER}: the newest release ${RELEASE} keeps its files in the bucket poplin makes alone: a bucket of your own needs a newer release`;

    expect([worker(dry), worker(run), worker(both), run.changes.filter((call) => call.endsWith("/workers/scripts/poplin")), dry.done.ok && dry.done.ready, run.done.ok && run.done.ready]).toEqual([[row], [row], [row], [], false, false]);
    expect(account.bindings.find((binding) => binding.name === "RELEASE")).toMatchObject({ text: OLDER });
  });

  // Drift: the Worker holds the bucket's key as a secret nothing reads back. A repair that minted an upload key for it, or replaced a key it holds with none, would leave the Worker without the key it reads its files with.
  // The new key is read at the one change of the Worker's settings, since the account keeps no text of a secret: a repair that sent the old key, or another text, would pass by the row alone.
  test("leaves a key the Worker holds alone, writes a new one where the line's variables give it, and asks for one where the Worker holds none, in a dry run as in a run; no upload key is made", async () => {
    const account = await ownInstall();
    // The bucket takes the new key alone: a repair that tried the old one, or none, would not get past its probe.
    const bucket = ownBucketOf(OWN_BUCKET, ROTATED_KEY).meets;
    const left = await repaired(account, "domain", {}, OWN.bare);
    const rotated = await repaired(account, "domain", {}, OWN.rotated, bucket);
    const sent = rotated.calls.filter((entry) => entry.method === "PATCH").map((entry) => JSON.stringify(entry.body));
    const planned = await repaired(account, "domain", { run: DRY }, OWN.rotated, bucket);

    expect([key(left), left.changes, key(rotated), rotated.changes, key(planned), planned.changes]).toEqual([
      ["Bucket | leave | my-bucket at s3.example.com, under poplin/", "Storage key | leave | STORAGE_KEY"],
      [],
      ["Bucket | leave | my-bucket at s3.example.com, under poplin/", "Storage key | change | STORAGE_KEY"],
      [`PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`],
      ["Bucket | leave | my-bucket at s3.example.com, under poplin/", `Storage key | change | ${KEY_TRIED}`],
      [],
    ]);
    expect([sent.length, sent[0]?.includes(ROTATED_KEY.id) && sent[0]?.includes(ROTATED_KEY.secret), sent[0]?.includes(KEY_ENV.POPLIN_STORAGE_KEY_SECRET)]).toEqual([1, true, false]);

    account.bindings = account.bindings.filter((binding) => binding.name !== "STORAGE_KEY");
    const missing = await repaired(account, "domain", {}, OWN.bare);
    const missingPlan = await repaired(account, "domain", { run: DRY }, OWN.bare);
    const given = await repaired(account, "domain", {}, OWN.keyed, ownBucketOf(OWN_BUCKET, KEY_GIVEN).meets);
    const wanted = "Storage key | block | STORAGE_KEY: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET, and run the repair again";

    expect([key(missing), missing.done.ok && missing.done.ready, key(missingPlan), missingPlan.done.ok && missingPlan.done.ready, key(given), account.bindings.some((binding) => binding.name === "STORAGE_KEY" && binding.type === "secret_text")]).toEqual([
      ["Bucket | leave | my-bucket at s3.example.com, under poplin/", wanted],
      false,
      ["Bucket | leave | my-bucket at s3.example.com, under poplin/", wanted],
      false,
      ["Bucket | leave | my-bucket at s3.example.com, under poplin/", "Storage key | make | STORAGE_KEY"],
      true,
    ]);
    expect([account.tokens.map((token) => token.name), JSON.stringify([left.done, rotated.done, given.done]).includes(KEY_ENV.POPLIN_STORAGE_KEY_SECRET)]).toEqual([["poplin kept key"], false]);
  });

  // Drift: a new key is written only once the bucket took it: one the bucket refuses would replace the key the Worker reads its files with, and the row would say the change was made.
  // The key is tried before anything of the run: a refusal after the release or the Worker's pieces went would leave a run half done around a key that was never the problem of those.
  test("a replacement key the bucket refuses ends the run on its one row, in fixed words, before any call that changes anything; the key the Worker holds stays, in a dry run as in a run", async () => {
    const account = await ownInstall();
    const bucket = ownBucketOf(OWN_BUCKET, KEY_GIVEN).meets;
    const refused = await repaired(account, "domain", {}, OWN.rotated, bucket);
    const planned = await repaired(account, "domain", { run: DRY }, OWN.rotated, bucket);
    const rows = ["Storage key | fail | STORAGE_KEY: my-bucket at s3.example.com, under poplin/: the bucket refused the key"];

    expect([shown(refused.done), refused.done.ok && refused.done.ready, refused.changes, shown(planned.done), planned.changes, JSON.stringify([refused.done, planned.done]).includes(ROTATED_KEY.secret)]).toEqual([rows, false, [], rows, [], false]);
  });

  // Drift: a key that may list and not write once passed the run's listing and replaced the key the Worker serves its files with. The run tries the writes the Worker makes, as the install does, and the dry run's row says it will.
  test("a replacement key the bucket lets list and not write is refused by the run and written nowhere, where the dry run passes it with its row saying what the run tries", async () => {
    const account = await ownInstall();
    const { fake } = ownBucketOf(OWN_BUCKET, ROTATED_KEY);
    const listOnly = { bucket: { origins: [OWN_BUCKET.endpoint], fetch: async (request: Request): Promise<Response> => (request.method === "PUT" ? new Response(null, { status: 403 }) : fake.fetch(request)) } };
    const planned = await repaired(account, "domain", { run: DRY }, OWN.rotated, listOnly);
    const refused = await repaired(account, "domain", {}, OWN.rotated, listOnly);
    const bucket = "Bucket | leave | my-bucket at s3.example.com, under poplin/";

    expect([key(planned), planned.changes, shown(refused.done), refused.done.ok && refused.done.ready, refused.changes, fake.asked]).toEqual([
      [bucket, `Storage key | change | ${KEY_TRIED}`],
      [],
      ["Storage key | fail | STORAGE_KEY: my-bucket at s3.example.com, under poplin/: the key may list the bucket and not write to it"],
      false,
      [],
      ["list", "list"],
    ]);
  });

  // Drift: an install's line carries the key's variables, and an install on an install that is whole runs the repair's check with them. Read as a new key, a finished install reported something to mend on every rerun.
  test("a run not asked to rotate leaves the key the Worker holds alone with the line's variables set: nothing is tried against the bucket, and nothing changes", async () => {
    const account = await ownInstall();
    const { fake, meets } = ownBucketOf(OWN_BUCKET, ROTATED_KEY);
    const kept = await repaired(account, "domain", { rotate: false }, OWN.rotated, meets);
    const planned = await repaired(account, "domain", { run: DRY, rotate: false }, OWN.rotated, meets);
    const rows = ["Bucket | leave | my-bucket at s3.example.com, under poplin/", "Storage key | leave | STORAGE_KEY"];

    expect([key(kept), kept.done.ok && kept.done.ready, kept.changes, key(planned), planned.done.ok && planned.done.ready, fake.asked]).toEqual([rows, true, [], rows, true, []]);
  });

  // Drift: a bucket that took the wrong hash was kept, with direct uploads turned off; the Worker trusts a bucket's check of a write's hash, so such a bucket kept wrong bytes unseen either way.
  test("a replacement key tried against a bucket that takes the wrong hash fails its row, in words that say to pick a bucket that checks, and changes nothing; a dry run keeps the stored decision", async () => {
    const account = await ownInstall();
    const { fake } = ownBucketOf(OWN_BUCKET, ROTATED_KEY);
    const lax = { bucket: { origins: [OWN_BUCKET.endpoint], fetch: async (request: Request): Promise<Response> => (request.method === "PUT" ? laxTaken(fake, OWN_BUCKET.bucket, request) : fake.fetch(request)) } };
    const direct = (): unknown => (account.bindings.find((binding) => binding.name === "STORAGE") as { readonly json?: { readonly direct_uploads?: boolean } } | undefined)?.json?.direct_uploads;
    const rows = (outcome: Outcome): string[] => shown(outcome.done).filter((row) => row.endsWith("| STORAGE") || row.startsWith("Storage key"));
    const before = direct();
    const planned = await repaired(account, "domain", { run: DRY }, OWN.rotated, lax);
    const kept = direct();
    const rotated = await repaired(account, "domain", {}, OWN.rotated, lax);

    expect([before, rows(planned), kept, rows(rotated), direct(), rotated.changes, [...fake.objects.keys()]]).toEqual([
      true,
      ["Worker variable | leave | STORAGE", `Storage key | change | ${KEY_TRIED}`],
      true,
      ["Storage key | fail | STORAGE_KEY: my-bucket at s3.example.com, under poplin/: the bucket does not check the hash of a write: pick one that does"],
      true,
      [],
      [],
    ]);
  });

  // Drift: the key is tried before the release and the Worker's pieces. Tried after them, a refused key left a run half done: the release uploaded, the settings patched, the Workflow made, around a key that was never the problem of those.
  test("a replacement key the bucket refuses under --update, on a Worker behind the release and missing its Workflow, sends nothing; the key the bucket takes sends the release, the settings, and the Workflow", async () => {
    const behind = async (): Promise<Account> => {
      const account = await ownInstall();
      account.bindings = account.bindings.map((binding) => (binding.name === "RELEASE" ? { ...binding, text: OLDER } : binding));
      account.workflows.length = 0;

      return account;
    };
    const refused = await repaired(await behind(), "domain", UPDATE, OWN.rotated, ownBucketOf(OWN_BUCKET, KEY_GIVEN).meets);
    const accepted = await repaired(await behind(), "domain", UPDATE, OWN.rotated, ownBucketOf(OWN_BUCKET, ROTATED_KEY).meets);
    const sent = (outcome: Outcome): string[] => outcome.changes.filter((call) => /workers\/scripts\/poplin$|\/settings$|workflows\/poplin-jobs$/.test(call));

    expect([shown(refused.done), refused.changes, accepted.done.ok && accepted.done.ready, sent(accepted)]).toEqual([
      ["Storage key | fail | STORAGE_KEY: my-bucket at s3.example.com, under poplin/: the bucket refused the key"],
      [],
      true,
      [`PUT /accounts/${ACCOUNT}/workers/scripts/poplin`, `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`, `PUT /accounts/${ACCOUNT}/workflows/poplin-jobs`],
    ]);
  });

  // Drift: a rotation that met an object the install cannot read was told to pick another folder, which a repair cannot: the install's folder is the one its Worker reads. The object goes, named as the resume names it.
  test("a replacement key tried over an object the install cannot read fails its row with the object named, to be moved or deleted, never with another folder to pick", async () => {
    const account = await ownInstall();
    const { fake, meets } = ownBucketOf(OWN_BUCKET, ROTATED_KEY);
    fake.objects.set("poplin/a//file.txt", { bytes: new Uint8Array(2), type: null, etag: '"f"', sha256: undefined });
    const rotated = await repaired(account, "domain", {}, OWN.rotated, meets);
    const words = `STORAGE_KEY: my-bucket at s3.example.com, under poplin/ holds an object named in a way the install cannot read, which it did not write: move or delete it, then rerun this command. The object: "poplin/a//file.txt"`;

    expect([shown(rotated.done), rotated.changes, rotated.done.ok && rotated.done.ready]).toEqual([[`Storage key | fail | ${words}`], [], false]);
  });

  // Drift: a variable that names no bucket this code reads is a Worker this repair cannot mend. One that read it as the bucket poplin makes would mint an upload key for a bucket the install does not have.
  test("a STORAGE variable that names no bucket, set after the look, stops the repair as a changed install, with the refusal named and no word of the value", async () => {
    const account = await ownInstall();
    const world = await worldOf(account, bucketOf(OWN.install));
    const found = await installer.find(KEY, OWN.bare, world.reach, "repair");
    if (found.state !== "whole") throw new Error(`no whole install to repair: ${found.state}`);

    account.bindings = account.bindings.map((binding) => (binding.name === "STORAGE" ? { name: "STORAGE", type: "plain_text", text: "hello" } : binding));
    const done = await installer.repair(found, OWN.bare, { run: APPLY, update: false, addUser: undefined, rotate: true }, world.reach, () => undefined);

    expect([done, JSON.stringify(done).includes("hello")]).toEqual([{ ok: false, why: "changed", words: "The Worker's STORAGE variable names no bucket this install can use: set it right at Cloudflare, or install again (bad-shape)" }, false]);
  });

  // Drift: the Worker refuses to start with anything bound as SITES beside STORAGE, whatever its type. A repair that read the type passed such a Worker, and mended it as an own-bucket install.
  test("a SITES variable of any type bound beside STORAGE after the look stops the repair as a changed install, in the line that names both", async () => {
    const account = await ownInstall();
    const world = await worldOf(account, bucketOf(OWN.install));
    const found = await installer.find(KEY, OWN.bare, world.reach, "repair");
    if (found.state !== "whole") throw new Error(`no whole install to repair: ${found.state}`);

    account.bindings = [...account.bindings, { name: "SITES", type: "plain_text", text: "hello" }];
    const done = await installer.repair(found, OWN.bare, { run: APPLY, update: false, addUser: undefined, rotate: true }, world.reach, () => undefined);

    expect(done).toEqual({ ok: false, why: "changed", words: "The Worker binds both SITES, the bucket poplin made, and STORAGE, a bucket of your own: remove one at Cloudflare, or install again" });
  });
});

describe.each(BOTH)("a repair with the token, %s", (kind) => {
  // Drift: a repair is run on installs that work. One that wrote where nothing differs would redeploy the Worker or mint keys on every run.
  test("an install with nothing broken is left as it is: every row is left, no call changes anything, and the pinned number of calls is sent", async () => {
    const account = await wholeInstall(kind);
    const before = structuredClone({ ...account, store: undefined });
    const { done, said, calls, changes } = await repaired(account, kind);

    expect([...new Set(shown(done).map((row) => row.split(" | ")[1]))]).toEqual(["leave"]);
    expect([changes, calls.length, said, { ...account, store: undefined }]).toEqual([[], CALLS[kind], shown(done), before]);
    expect(done).toMatchObject({ ok: true, ready: true, blocked: [], steps: [], address: KINDS[kind].address });
  });

  // Drift: a token without the optional permissions is the one most repairs run with. Each row of a piece it leaves out carries its permission, and a permission on a row once counted as a block: a healthy install would end as one to repair.
  test("a token without the optional permissions leaves those pieces out, each row with its permission, blocks nothing, and the run is ready", async () => {
    const account = await wholeInstall(kind, { refuse: ["GET /zones/zone-1/rulesets*", `GET /accounts/${ACCOUNT}/alerting*`, "GET /zones/zone-1/bot_management"] });
    const { done } = await repaired(account, kind);
    const left = done.ok ? done.rows.filter((row) => row.state === "leave-out").map((row) => `${row.object} | ${row.right}`) : [];

    expect([left, done.ok && [done.ready, done.blocked]]).toEqual([[...OPTIONAL[kind]], [true, []]]);
  });

  // Drift: a dry run that read a piece another way than the run mends it would promise a list no run works through.
  test("with one piece gone, a dry run names it and sends no change, and the run after it makes that piece alone and leaves the rest", async () => {
    const account = await wholeInstall(kind);
    account.workflows = [];
    const dry = await repaired(account, kind, { run: DRY });
    const run = await repaired(account, kind);
    const made = shown(run.done).filter((row) => !row.includes(" | leave | "));

    expect([dry.changes, shown(dry.done), dry.done.ok && dry.done.ready]).toEqual([[], shown(run.done), true]);
    expect([made, run.changes, run.done.ok && run.done.ready]).toEqual([["Workflow | make | poplin-jobs"], [`PUT /accounts/${ACCOUNT}/workflows/poplin-jobs`], true]);
    expect(account.workflows).toEqual([{ name: "poplin-jobs", script_name: "poplin", class_name: "PoplinJobs" }]);
  });

  // Drift: Cloudflare writes an application whole, so a change made there by hand, or by an older poplin, leaves it offering every method of the account: a user who is no member of those then meets a login they cannot pass.
  test("an application that offers other login methods than poplin's three is named by a dry run and changed by the run after it, alone; a method that is gone is made, and the application then offers the new one", async () => {
    const account = await wholeInstall(kind);
    const guarded = (): Record<string, unknown> | undefined => account.applications.find((application) => application.name === "poplin");
    const offered = guarded()?.allowed_idps;
    Object.assign(guarded() ?? {}, { allowed_idps: [], auto_redirect_to_identity: true });
    const dry = await repaired(account, kind, { run: DRY });
    const run = await repaired(account, kind);
    const changed = shown(run.done).filter((row) => !row.includes(" | leave | "));

    expect([dry.changes, shown(dry.done), changed.map((row) => row.split(": ")[0]), run.changes]).toEqual([[], shown(run.done), ["Access application | change | poplin"], [`PUT /accounts/${ACCOUNT}/access/apps/${String(guarded()?.id)}`]]);
    expect([offered, guarded()?.allowed_idps, guarded()?.auto_redirect_to_identity]).toEqual([["method-cloudflare", "made-1", "made-2"], ["method-cloudflare", "made-1", "made-2"], false]);

    account.methods.splice(-1, 1, { id: "their-login", name: "Shop login", type: "google", config: {} });
    const again = await repaired(account, kind);

    expect(shown(again.done).filter((row) => !row.includes(" | leave | ")).map((row) => row.split(": ")[0])).toEqual(["Login method | make | Passkeys", "Access application | change | poplin"]);
    expect([account.methods.map((method) => method.type), guarded()?.allowed_idps, again.done.ok && again.done.ready]).toEqual([["cloudflare", "onetimepin", "google", "passkeys"], ["method-cloudflare", "made-1", "made-3"], true]);
  });

  // Drift: a repair mends through a connection of its own making. One made without the rider of the connection that found the install would stop at a busy answer, which an uninstall rides out.
  test("a piece whose call Cloudflare asks to wait for is made once the waits it named are over", async () => {
    const account = await wholeInstall(kind);
    account.workflows = [];
    Object.assign(account, { refuse: `PUT /accounts/${ACCOUNT}/workflows/poplin-jobs`, refuseAs: { status: 429, code: 971 }, refuseTimes: 2, refuseAfter: 3 });
    const run = await repaired(account, kind);

    expect([run.done.ok && run.done.ready, run.slept, account.workflows.length]).toEqual([true, [3000, 3000], 1]);
  });

  // Drift: the Worker stores every setting its `FIRST_SETTINGS` names on its first start. A repair before that start that read the first login alone would mend the login to fewer users than the install is about to have.
  test("an install that never answered a request is mended to every setting its Worker starts with, each first login among them", async () => {
    const account = await wholeInstall(kind, {}, "nothing");
    account.bindings = account.bindings.map((binding) => (binding.name === "FIRST_SETTINGS" ? { ...binding, json: { users: `${OWNER}, ${LOST}` } } : binding));
    const { done } = await repaired(account, kind);

    expect([done.ok && done.ready, letThrough(account)]).toEqual([true, [LOST, OWNER]]);
  });

  // Drift: `poplin install` calls an install whole once it wrote where it answers, so one that went on with Access off is refused by a second install: only a repair finishes it.
  test("an install that was made with Access switched off, and never answered a request, is finished with its first login once Access is on", async () => {
    const account = await wholeInstall(kind, { accessOff: true }, "nothing");
    account.accessOff = false;
    const { done } = await repaired(account, kind);
    const made = shown(done).filter((row) => row.includes(" | make | ")).map((row) => row.split(" | ")[0]);

    expect([made, done.ok && done.ready, letThrough(account)]).toEqual([["Login method", "Login method", "Access application", "Access policy", "Access application", "Access policy", "Worker variable"], true, [OWNER]]);
    expect(account.bindings.some((binding) => binding.name === "ACCESS")).toBe(true);
    expect(shown((await repaired(account, kind)).done).filter((row) => !row.includes(" | leave | "))).toEqual([]);
  });

  // Drift: a token made for one job lacks a permission. A run that stopped at the first refusal would leave the pieces behind it unmended and unnamed.
  test("a token without one permission gets a blocked row that names it, the pieces that need other permissions are still mended, and the run is not ready", async () => {
    const account = await wholeInstall(kind);
    account.workflows = [];
    Object.assign(account, { refuse: `GET /accounts/${ACCOUNT}/access/policies`, refuseMessage: "Authentication error" });
    const { done } = await repaired(account, kind);
    const right = "Access: Apps and Policies: Edit";

    expect(shown(done).filter((row) => row.startsWith("Access application") || row.startsWith("Workflow"))).toEqual([
      `Access application | block | refused with status 403 and codes 10000. The account token lacks ${right}`,
      "Workflow | make | poplin-jobs",
    ]);
    expect(done).toMatchObject({ ok: true, ready: false, blocked: [{ what: "right_lacking", right }] });
  });

  // Drift: the Worker admits the stored users alone. A repair that mended the login to anything else would let through emails the install does not know, or shut out the ones it does.
  test("the login is mended to the users the install has stored, not to the first login the install was made with", async () => {
    const account = await wholeInstall(kind, {}, loginOf("adopted@example.com"));
    const { done, changes } = await repaired(account, kind);

    // Every alert of the kind is mailed to the first user, so each follows.
    expect([shown(done).filter((row) => !row.includes(" | leave | ")), changes, letThrough(account)]).toEqual([
      ["Access policy | change | poplin logins", ...FOLLOWS[kind].map(([row]) => row)],
      [`PUT /accounts/${ACCOUNT}/access/policies/made-1`, ...FOLLOWS[kind].map(([, call]) => call)],
      ["adopted@example.com"],
    ]);
  });

  // Drift: the place a person names says which account is looked in, and an install of the other kind may be there. Mended as the kind that was named, it would be given another kind's pieces.
  test("a place that is not the install's own is refused before the settings are read, and nothing changes", async () => {
    const account = await wholeInstall(kind);
    const { done, calls, changes } = await repaired(account, kind, {}, KINDS[kind].other);

    expect([done, changes, calls.some((entry) => entry.path.endsWith("/query"))]).toMatchObject([{ ok: false, why: "elsewhere", words: KINDS[kind].elsewhere, where: { kind: KINDS[kind].where.kind } }, [], false]);
  });
});

describe.each(BOTH)("the release an install runs, where Cloudflare tags no version it is not told to, %s", (kind) => {
  // Drift: every variable and key a person or a repair writes makes a latest version with no tag. An install read by that tag is one whose version is not read from its first repair on, so no repair ever brings it to a release.
  test("a variable and a secret written by hand each make a latest version with no tag, and the install still reads as the release it runs, and as behind one", async () => {
    const [current, behind] = [await wholeInstall(kind), await behindInstall(kind)];
    for (const account of [current, behind]) {
      const kept = account.bindings.map((binding) => ({ name: binding.name, type: "inherit" }));
      for (const written of [{ name: "BY_HAND", type: "plain_text", text: "set in the dashboard" }, { name: "A_SECRET", type: "secret_text", text: "set in the dashboard" }]) {
        answer(account, { method: "PATCH", path: `/accounts/${ACCOUNT}/workers/scripts/poplin/settings`, key: `Bearer ${TOKEN}`, body: { settings: { bindings: [...kept, written] } } });
      }
    }
    const dry = await repaired(behind, kind, { run: DRY, ...UPDATE }, KINDS[kind].where, { older: { [OLDER]: { schema: OWN_SCHEMA } } });

    expect(current.versions.map((version) => (version.annotations as { readonly "workers/tag"?: string } | undefined)?.["workers/tag"])).toEqual([undefined, undefined, RELEASE, RELEASE]);
    expect([shown((await repaired(current, kind)).done)[0], shown(dry.done)[0]]).toEqual([`Worker | leave | poplin, runs ${RELEASE}`, `Worker | change | poplin: ${OLDER} to ${RELEASE}`]);
  });

  // Drift: code another tool uploads is not poplin's release. Read as the tag an older version carries, it would be told as that release, and left in place as the newest.
  test("an upload by another tool, which keeps poplin's marks and states no release, is read as no version: never as the tag of the version under it", async () => {
    const account = await wholeInstall(kind);
    const kept = account.bindings.filter((binding) => binding.name !== "RELEASE").map((binding) => ({ name: binding.name, type: "inherit" }));
    answer(account, { method: "PUT", path: `/accounts/${ACCOUNT}/workers/scripts/poplin`, key: `Bearer ${TOKEN}`, body: { metadata: { bindings: kept, observability: account.observability }, "index.js": "" } });
    const { done, changes } = await repaired(account, kind, UPDATE);

    expect(account.versions.map((version) => (version.annotations as { readonly "workers/tag"?: string } | undefined)?.["workers/tag"])).toEqual([undefined, RELEASE, RELEASE]);
    expect([shown(done)[0], changes, shown((await repaired(account, kind)).done)[0]]).toEqual([
      "Worker | leave | poplin: its version is unknown, so no release is deployed",
      [],
      "Worker | leave | poplin: its version is unknown",
    ]);
  });
});

describe.each(BOTH)("a release the install is behind, which the line asks for with --update, %s", (kind) => {
  // Drift: this is the one way an install takes a release it cannot take by itself. An upload that named a binding anew would drop the bucket or the key, and one with no tag or no update stated would leave no way back.
  test("a dry run names the change and sends none; the run sends one upload that keeps every binding by name, tags the version, and states the update, in the pinned calls; the run after it sends none", async () => {
    const account = await behindInstall(kind);
    const names = account.bindings.map((binding) => binding.name);
    const meets = { older: { [OLDER]: { schema: OWN_SCHEMA } } };
    const dry = await repaired(account, kind, { run: DRY, ...UPDATE }, KINDS[kind].where, meets);
    const run = await repaired(account, kind, UPDATE, KINDS[kind].where, meets);
    const again = await repaired(account, kind, UPDATE, KINDS[kind].where, meets);
    const { metadata } = account.uploads.at(-1) as { readonly metadata: { readonly bindings: readonly { readonly name: string; readonly type: string; readonly json?: unknown; readonly text?: unknown }[]; readonly annotations: unknown } };
    const stated = metadata.bindings.filter((binding) => binding.type !== "inherit");

    expect([dry.changes, shown(dry.done), shown(dry.done)[0], dry.done.ok && dry.done.ready]).toEqual([[], shown(run.done), `Worker | change | poplin: ${OLDER} to ${RELEASE}`, true]);
    expect([run.changes, run.calls.length - CALLS[kind], run.done.ok && run.done.ready]).toEqual([[UPLOAD], UPLOAD_CALLS, true]);
    expect([metadata.annotations, stated.map((binding) => binding.name), stated.find((binding) => binding.name === "LAST_UPDATE")?.json]).toEqual([
      { "workers/tag": RELEASE, "workers/message": `poplin ${RELEASE}, by a repair` },
      ["MINUTE_LIMITS", "LAST_UPDATE", "RELEASE"],
      { from: OLDER, to: RELEASE, schema: OWN_SCHEMA, at: 0 },
    ]);
    expect([account.bindings.map((binding) => binding.name).filter((name) => name !== "LAST_UPDATE").sort(), account.uploads.length]).toEqual([[...names].sort(), 2]);
    // The release is stated once, by its value: named as kept beside it, Cloudflare would be told one binding twice.
    expect(metadata.bindings.filter((binding) => binding.name === "RELEASE")).toEqual([{ name: "RELEASE", type: "plain_text", text: RELEASE }]);
    expect([again.changes, shown(again.done)[0], again.calls.length]).toEqual([[], `Worker | leave | poplin, runs ${RELEASE}`, CALLS[kind]]);
  });

  // Drift: a call Cloudflare asks to wait for is made again after the wait. An upload made again names the bindings read before the first try, and drops one a person added meanwhile.
  test("an upload Cloudflare asks to wait for is sent once and waited for by nothing, so the release is not taken and the run is not ready", async () => {
    const account = await behindInstall(kind);
    Object.assign(account, { refuse: UPLOAD, refuseAs: { status: 429, code: 971 }, refuseTimes: 1, refuseAfter: 3 });
    const run = await repaired(account, kind, UPDATE, KINDS[kind].where, { older: { [OLDER]: { schema: OWN_SCHEMA } } });

    expect([run.changes, run.slept, account.refuseTimes, run.done.ok && run.done.ready]).toEqual([[UPLOAD], [], 0, false]);
  });

  // Drift: for about a second after an upload, Cloudflare lists the Worker without the bindings its new version holds. A repair reads them right after its own upload: read once, it stopped at `Worker variable` on an install with nothing wrong.
  test.each([1, 2])("settings that trail the upload for %d reads are read again after a wait each time, and the repair ends whole, with that many more calls", async (reads) => {
    const account = await behindInstall(kind);
    account.trailing = { from: "upload", answers: Array.from({ length: reads }, () => ({ bindings: [] })) };
    const { done, changes, calls, slept } = await repaired(account, kind, UPDATE);

    expect([shown(done).filter((row) => !row.includes(" | leave | ")), changes, done.ok && done.ready]).toEqual([[`Worker | change | poplin: ${OLDER} to ${RELEASE}`], [UPLOAD], true]);
    expect([slept, calls.length - CALLS[kind] - UPLOAD_CALLS]).toEqual([Array(reads).fill(1500), reads]);
  });

  // Drift: a change sent after a read in part names as kept only the bindings that read listed, and a key read as missing is made anew. Settings that never settle must stop the pieces that read them, with nothing written after the upload.
  test("settings that trail the upload at every try stop the pieces that read them with a failure, and nothing is written after the upload", async () => {
    const account = await behindInstall(kind);
    account.trailing = { from: "upload", answers: Array.from({ length: 100 }, () => ({ bindings: [] })) };
    const keys = account.tokens.length;
    const { done, changes } = await repaired(account, kind, UPDATE);
    const failed = shown(done).filter((row) => row.includes(" | fail | "));

    expect([changes, done.ok && done.ready, account.tokens.length]).toEqual([[UPLOAD], false, keys]);
    expect(failed).toEqual(["Worker variable | fail | no answer from Cloudflare", "Key | fail | poplin kept key: no answer from Cloudflare", "Upload key | fail | poplin upload key: no answer from Cloudflare"]);
  });

  // Drift: a website that does not name the version the install ran publishes no files to go back to. An update stated for it would offer a way back that every start refuses.
  test("where the website does not name the version the install ran, the upload states no update, so the release's code offers no way back", async () => {
    const account = await behindInstall(kind);
    await repaired(account, kind, UPDATE);
    const { metadata } = account.uploads.at(-1) as { readonly metadata: { readonly bindings: readonly { readonly name: string }[] } };

    expect([account.uploads.length, metadata.bindings.some((binding) => binding.name === "LAST_UPDATE")]).toEqual([2, false]);
  });

  // Drift: Cloudflare keeps no observability across an upload, and a repair sends its upload before it reads the setting. One that stated the release's would switch the logs back on, on an install whose setting keeps none.
  test.each([
    { name: "that Cloudflare already keeps none of", carried: true, uploaded: false, row: "Worker logs | leave | disabled", written: 0 },
    { name: "whose change never reached Cloudflare", carried: false, uploaded: true, row: "Worker logs | change | disabled", written: 1 },
  ])("with the setting of the logs off, on a Worker $name, the upload states the logs as the Worker has them and the run ends with none kept", async ({ carried, uploaded, row, written }) => {
    const account = await behindInstall(kind);
    await account.store.database.changeSettings({ provider_logs: false }, { as: "person", by: OWNER, at: 0 });
    if (carried) account.observability = observabilityOf(account.observability, false);

    const { done, calls } = await repaired(account, kind, UPDATE);
    const sent = account.uploads.map((upload) => keepsLines((upload.metadata as { readonly observability?: unknown }).observability));

    const patched = calls.filter((entry) => entry.method === "PATCH" && entry.path.endsWith("/script-settings"));

    expect([sent, shown(done).filter((entry) => entry.startsWith("Worker logs")), patched.length, keepsLines(account.observability)]).toEqual([[true, uploaded], [row], written, false]);
  });

  // Drift: a person runs the repair to get back in. One that stopped at an upload it could not send would leave the login unmended, and one that said nothing of the upload would leave the release untaken with no word.
  test.each([
    ["a token without the permission to upload", {}, `Worker | block | poplin: ${OLDER} to ${RELEASE}: The account token lacks Workers Scripts: Edit`],
    ["code that stops as it starts", { refuseAs: { status: 400, code: 10021 } }, `Worker | fail | poplin: ${OLDER} to ${RELEASE}: Cloudflare refused the release's code: it fails at startup. The install still runs its previous version`],
    ["code Cloudflare refuses otherwise", { refuseAs: { status: 400, code: 10068 } }, `Worker | fail | poplin: ${OLDER} to ${RELEASE}: refused with status 400`],
  ])("an upload refused for %s gets a row that says so, the piece that was gone is still made, and the run is not ready", async (_name, refused, row) => {
    const account = await behindInstall(kind);
    account.workflows = [];
    Object.assign(account, { refuse: UPLOAD, ...refused });
    const { done } = await repaired(account, kind, UPDATE);

    expect([shown(done).filter((entry) => !entry.includes(" | leave | ")), done.ok && done.ready, account.uploads.length]).toEqual([[row, "Workflow | make | poplin-jobs"], false, 1]);
  });

  // Drift: files that are not the published ones must reach no Worker, whoever holds the token, and a person who came to get back in must still get in.
  test.each([
    ["a website that does not answer", "releases.json", new Response("down", { status: 500 }), "the project website listed no release, so whether a newer one exists is unknown. Rerun this command"],
    ["a manifest that is not the published one", "worker.json", new Response("{}"), "the release files failed validation. Nothing was uploaded"],
  ])("%s uploads nothing and says why in the Worker's row, and the rest of the install is still read", async (_name, file, answer, why) => {
    const account = await behindInstall(kind);
    const { done, changes } = await repaired(account, kind, UPDATE, KINDS[kind].where, { website: (address) => (address.endsWith(file) ? answer.clone() : undefined) });

    expect([shown(done)[0], changes, done.ok && done.ready, shown(done).length > 1]).toEqual([`Worker | fail | poplin, runs ${OLDER}: ${why}`, [], false, true]);
  });

  // Drift: an older poplin mends the pieces to what it knows. Run on an install of a newer release, or on one behind a release it cannot place, it would put older keys and older variables back.
  test.each([
    ["runs a newer release than the newest this poplin reads, with no update asked", "0.4.0", {}, {}, NEWER_WORDS],
    ["runs a newer release than the newest this poplin reads", "0.4.0", UPDATE, {}, NEWER_WORDS],
    ["is behind a release of another schema than this poplin's", OLDER, UPDATE, { schema: OWN_SCHEMA + 1 }, "This CLI cannot deploy the latest release: the latest CLI's repair does."],
  ])("an install that %s is left whole: the repair stops before it reads the records, and says the latest CLI's repair goes on, naming no command line", async (_name, version, mend, meets, words) => {
    const account = await behindInstall(kind, version);
    const { done, calls, changes } = await repaired(account, kind, mend, KINDS[kind].where, meets);

    // The words name no command: the CLI names the latest CLI's repair at the place of the run, with the update where the line asked for it.
    expect([done, changes, calls.some((entry) => entry.path.endsWith("/query"))]).toEqual([{ ok: false, why: "another", words }, [], false]);
  });

  // Drift: the release's code runs the database's steps at its first request. A repair that waited for that request could not read the settings it mends to in the same run.
  test("after the upload, a database with steps to run is brought to the release's schema by core's own runner, in a row of its own, which a dry run names and does not run", async () => {
    const account = await behindInstall(kind, OLDER, "nothing");
    const dry = await repaired(account, kind, { run: DRY, ...UPDATE });
    const run = await repaired(account, kind, UPDATE);
    const steps = `Database steps | change | poplin: schema 0 to ${OWN_SCHEMA}`;
    // The runner stamps a row for each step it applies, so a database brought up from nothing holds every place from 1 to the release's schema.
    const ledger = Array.from({ length: OWN_SCHEMA }, (_, at) => ({ step: at + 1 }));

    expect([dry.changes, shown(dry.done), shown(dry.done)[1]]).toEqual([[], shown(run.done), steps]);
    expect([run.changes.slice(0, 2), run.done.ok && run.done.ready, (await account.store.call("SELECT step FROM schema_steps ORDER BY step", []))[0]?.results]).toEqual([[UPLOAD, QUERY], true, ledger]);
  });

  // Drift: records another build wrote are not this release's to change. A run that read them anyway, or that dropped the rows of an upload it made, would say nothing of where the install stands.
  test("records of another poplin are left as they are: after an upload the rows say so, and where no upload was sent the row says what waits", async () => {
    const placed = await behindInstall(kind);
    await placed.store.call("UPDATE schema_steps SET fingerprint = 'another'", []);
    const unplaced = await behindInstall(kind);
    await unplaced.store.call("UPDATE schema_steps SET fingerprint = 'another'", []);
    unplaced.refuse = UPLOAD;

    expect(shown((await repaired(placed, kind, UPDATE)).done)).toEqual([`Worker | change | poplin: ${OLDER} to ${RELEASE}`, "Database steps | block | poplin: its schema does not match this release's, so no step ran"]);
    expect(shown((await repaired(unplaced, kind, UPDATE)).done)).toEqual([
      `Worker | block | poplin: ${OLDER} to ${RELEASE}: The account token lacks Workers Scripts: Edit`,
      "Database steps | not-run | poplin: its schema is read after the release is deployed",
    ]);
  });

  // Drift: a release in place is no mended install. A run that uploaded and then could not read the settings, and ended on the upload's row alone, would say the install is mended with its login unread.
  test("after an upload, settings this poplin cannot read end the run not ready, with the upload's row kept and a row that says the records were not read", async () => {
    const account = await behindInstall(kind);
    await account.store.call("UPDATE settings SET value = '{}' WHERE id = 1", []);
    const { done } = await repaired(account, kind, UPDATE);

    expect([shown(done).map((row) => row.split(" | ").slice(0, 2).join(" | ")), done.ok && done.ready, account.uploads.length]).toEqual([["Worker | change", "Database steps | block"], false, 2]);
  });
});

// Drift: a stop words itself as a run that changed nothing. After an upload that would be false, and the upload's row would be lost from what the command prints.
test("Cloudflare refusing the token after the upload keeps the upload's row and adds one for what was not read, without a domain, where the kind's first read can be refused", async () => {
  const account = await behindInstall("no-domain");
  const website = (address: string): undefined => {
    if (address.endsWith("worker.js")) account.refuse = `GET /accounts/${ACCOUNT}/workers/subdomain`;
  };
  const { done } = await repaired(account, "no-domain", UPDATE, KINDS["no-domain"].where, { website });

  const rest =
    "Rest of the install | fail | Cloudflare refused the account token for this install. " +
    "It must cover the install's account, and its zone if the install has a domain. Rerun this command";

  expect([shown(done).map((row) => row.split(": ")[0]), done.ok && done.ready]).toEqual([["Worker | change | poplin", rest], false]);
});

// Drift: an install makes the account's subdomain where it has none, and a repair makes none: the subdomain is the account's. A repair that read it under a domain, or made it without one, would act on an account it only mended before.
test("an account that lost its subdomain is mended as before: under a domain no call names the subdomain, and without one the read of it is the token's proof, which fails and ends the repair", async () => {
  const under = await wholeInstall("domain");
  Object.assign(under, { subdomain: undefined, workflows: [] });
  const mended = await repaired(under, "domain");
  const made = shown(mended.done).filter((row) => !row.includes(" | leave | "));

  expect([made, mended.done.ok && mended.done.ready, mended.calls.filter((call) => call.path.includes("/workers/subdomain")), under.subdomain]).toEqual([["Workflow | make | poplin-jobs"], true, [], undefined]);

  const without = await wholeInstall("no-domain");
  without.subdomain = undefined;
  const refused = await repaired(without, "no-domain");
  const last = refused.calls.at(-1);

  expect([shown(refused.done), `${last?.method} ${last?.path}`, refused.changes, without.subdomain]).toEqual([
    ["not mended: token: Cloudflare refused the account token for this install. It must cover the install's account, and its zone if the install has a domain."],
    `GET /accounts/${ACCOUNT}/workers/subdomain`,
    [],
    undefined,
  ]);
});

describe.each(BOTH)("a repair that was not asked to update, %s", (kind) => {
  // Drift: a repair mends, and an update is a person's own choice. One that took a release unasked would change the code of an install whose owner switched updates off.
  test("an install that is behind is mended and takes no release: one row says what is out and how to take it, in a dry run and a run, with the calls of a repair that changes nothing", async () => {
    const account = await behindInstall(kind);
    account.workflows = [];
    const fetched: string[] = [];
    const website = (address: string): undefined => void fetched.push(address);
    const dry = await repaired(account, kind, { run: DRY }, KINDS[kind].where, { website });
    const run = await repaired(account, kind, {}, KINDS[kind].where, { website });
    const again = await repaired(account, kind);
    const row = `Worker | leave | poplin, runs ${OLDER}; ${RELEASE} is available: pass --update to deploy it`;

    expect([dry.changes, shown(dry.done), shown(run.done)[0], dry.done.ok && dry.done.ready]).toEqual([[], shown(run.done), row, true]);
    expect([run.changes, account.uploads.length, run.done.ok && run.done.ready]).toEqual([[`PUT /accounts/${ACCOUNT}/workflows/poplin-jobs`], 1, true]);
    // No file of a release is asked for: the look alone asks the website which release is the newest.
    expect(fetched.filter((address) => !address.endsWith("releases.json"))).toEqual([]);
    expect([again.changes, again.calls.length, shown(again.done).filter((entry) => !entry.includes(" | leave | ")), again.done.ok && again.done.ready]).toEqual([[], CALLS[kind], [], true]);
  });

  // Drift: a person who is shut out runs the repair to get back in. A website that is down must not stop it, and must not be told as a failure of a release nobody asked for.
  test("a website that does not answer leaves a row of the version alone, and the run is ready", async () => {
    const account = await behindInstall(kind);
    const { done, changes } = await repaired(account, kind, {}, KINDS[kind].where, { website: (address) => (address.endsWith("releases.json") ? new Response("down", { status: 500 }) : undefined) });

    expect([shown(done)[0], changes, done.ok && done.ready]).toEqual([`Worker | leave | poplin, runs ${OLDER}`, [], true]);
  });

  // Drift: this poplin reads the records of its own schema alone, and a person who came to mend a login must not be made to update. A stop that named the update alone would force it, and one that named the newest poplin would stop the same way again.
  test("an install that is behind, with records this poplin does not read, is left whole, and the stop names both ways on at the place: the poplin of the install's version, then the repair that updates", async () => {
    const account = await behindInstall(kind);
    await account.store.call("UPDATE schema_steps SET fingerprint = 'another'", []);
    const { done, changes } = await repaired(account, kind);
    const words = `The install runs ${OLDER}, and its database schema does not match this CLI.`;
    // Each way names the repair it is, which the command words at the place of the run with the user of its line: the words name no command.
    const ways: Ways = [
      { step: "repair", poplin: { version: OLDER }, update: false, words: `To repair it as is, run the CLI of its version, ${OLDER}` },
      { step: "repair", poplin: "this", update: true, words: `To update it to ${RELEASE} and repair it` },
    ];

    expect([done, changes, account.uploads.length]).toEqual([{ ok: false, why: "behind", words, ways }, [], 1]);
  });

  // Drift: records of another poplin on an install that runs the newest release are not behind anything. Named as the update's to mend, the line would send a person to a repair that stops again.
  test("an install that runs the newest release, with records this poplin does not read, says the latest CLI's repair goes on, naming no command line", async () => {
    const account = await wholeInstall(kind);
    await account.store.call("UPDATE schema_steps SET fingerprint = 'another'", []);
    const said = "The install's database schema does not match this CLI: the latest CLI's repair goes on with it.";
    const [mend, update] = [await repaired(account, kind), await repaired(account, kind, UPDATE)];

    // The words name no command: the CLI names the newest poplin's repair at the place of the run, with the update where the line asked for it.
    expect([mend.done, update.done]).toEqual([
      { ok: false, why: "another", words: said },
      { ok: false, why: "another", words: said },
    ]);
  });
});

describe.each(BOTH)("one more user, %s", (kind) => {
  // Drift: a user that is stored and not in the login gets no code, and one in the login and not stored is turned away by the Worker: both must be written, the login first.
  test("the email is written into the login with the token, then stored with an entry of the change, in three calls in that order", async () => {
    const account = await wholeInstall(kind);
    const { done, calls, changes } = await repaired(account, kind, { addUser: LOST });
    const [entry] = await account.store.database.listAudit({ limit: 1 });
    const last = calls.slice(-ADD_CALLS.length).map((asked) => `${asked.method} ${asked.path.split("?")[0]}`);

    expect([shown(done).at(-1), done.ok && done.ready, changes, last]).toEqual(["User | make | lost@example.com", true, ADD_CALLS.slice(1), ADD_CALLS]);
    expect([letThrough(account), (await account.store.database.readSettings())?.users]).toEqual([[LOST, OWNER], [OWNER, LOST]]);
    expect(entry).toMatchObject({ action: "settings_changed", by: "doctor-repair@poplin.invalid", detail: { added: [LOST], removed: [] } });
  });

  // Drift: this is the rule the command stands on. A token that proves only that it can see the install must add nobody: a stored user is carried to the login later by the install's own, stronger key.
  test("a token that may read everything and write nothing is refused with the permission's name: the login is unchanged, nothing is stored, and no entry is written", async () => {
    const account = await wholeInstall(kind);
    account.refuse = ["PUT *", "DELETE *", "PATCH *"];
    const { done, changes } = await repaired(account, kind, { addUser: LOST });

    expect([shown(done).at(-1), done.ok && done.ready, changes]).toEqual([LACKS_ACCESS, false, [`PUT /accounts/${ACCOUNT}/access/policies/made-1`]]);
    expect(done).toMatchObject({ blocked: [{ what: "right_lacking", right: "Access: Apps and Policies: Edit" }] });
    expect([letThrough(account), (await account.store.database.readSettings())?.users, (await account.store.database.listAudit({ limit: 10 })).map((entry) => entry.action)]).toEqual([[OWNER], [OWNER], ["settings_set"]]);
  });

  // Drift: a policy that already holds the email proves nothing of the token: it was read. Storing on that would let a token that may only read finish what another began.
  test("where the login already lets the email in, the write is still sent, and a token it is refused for stores nothing", async () => {
    const account = await wholeInstall(kind);
    const policy = account.policies.find((candidate) => candidate.name === "poplin logins");
    if (policy !== undefined) policy.include = [OWNER, LOST].map((email) => ({ email: { email } }));

    account.refuse = `PUT /accounts/${ACCOUNT}/access/policies/*`;
    const { done } = await repaired(account, kind, { addUser: LOST });

    expect([shown(done).at(-1), (await account.store.database.readSettings())?.users]).toEqual([LACKS_ACCESS, [OWNER]]);
  });

  // Drift: a write the provider did not take, for whatever reason, is no proof. The user must not be stored for a later run or the install's own key to carry.
  test("a write of the login that fails stores nothing, and the row says the status and the code alone", async () => {
    const account = await wholeInstall(kind);
    Object.assign(account, { refuse: `PUT /accounts/${ACCOUNT}/access/policies/*`, refuseAs: { status: 400, code: 12130 } });
    const { done, changes } = await repaired(account, kind, { addUser: LOST });

    expect([shown(done).at(-1), changes.filter((call) => call.endsWith("/query")), (await account.store.database.readSettings())?.users]).toEqual(["User | fail | lost@example.com: refused with status 400 and codes 12130", [], [OWNER]]);
  });

  // Drift: the three statements of the store are one call, so a store that fails keeps nothing: no user without its entry, and no entry without its user.
  test("a store the database refuses after the login was written keeps nothing of it, and the row says to run again", async () => {
    const account = await wholeInstall(kind);
    const { call } = account.store;
    account.store = {
      ...account.store,
      call: async (sql, params) => {
        if (/\bupdate\b/i.test(sql)) throw new Error("You do not have permission to perform this operation.");

        return call(sql, params);
      },
    };
    const { done } = await repaired(account, kind, { addUser: LOST });

    expect(shown(done).at(-1)).toBe("User | fail | lost@example.com: the login admits the email, but the install did not store it. Rerun this command: refused with status 400 and codes 7500");
    expect([letThrough(account), (await account.store.database.readSettings())?.users, (await account.store.database.listAudit({ limit: 10 })).length]).toEqual([[LOST, OWNER], [OWNER], 1]);
  });

  // Drift: a dry run is what an agent runs first. One that wrote the login or stored the user would be no dry run, and one that named another row than the run would mislead.
  test("a dry run names the user a run would add and changes nothing; an email that is a user already is left, by a run too, which stores nothing", async () => {
    const account = await wholeInstall(kind);
    const dry = await repaired(account, kind, { run: DRY, addUser: LOST });
    const known = await repaired(account, kind, { addUser: OWNER });

    expect([shown(dry.done).at(-1), dry.changes, letThrough(account)]).toEqual(["User | make | lost@example.com", [], [OWNER]]);
    expect([shown(known.done).at(-1), known.changes, (await account.store.database.listAudit({ limit: 10 })).length]).toEqual(["User | leave | owner@example.com: already a user", [`PUT /accounts/${ACCOUNT}/access/policies/made-1`], 1]);
  });

  // Drift: an install that never answered a request has stored no users, so there is no list to add to. A person who is shut out cannot open the dashboard to make it answer: the address named must be one the login lets through.
  test("an install that has stored no users yet adds none, and names an address that passes the login to ask once", async () => {
    const account = await wholeInstall(kind, {}, "nothing");
    const { done, changes } = await repaired(account, kind, { addUser: LOST });

    const ask = `${KINDS[kind].address}/api/whoami`;

    expect([shown(done).at(-1), changes]).toEqual([`User | block | lost@example.com: the install has stored no users yet. It stores them on its first request: open its URL once, then rerun this command: ${ask}`, []]);
  });
});

// Drift: the token is a secret of the run, and Cloudflare may quote it in a refusal. A row, a step, or a block that held it would print it.
test("no row, step, or block of a repair holds the token or the value of a key it made, though a refusal the provider sent quotes the token", async () => {
  const account = await wholeInstall("domain");
  Object.assign(account, { tokens: [], refuse: `PUT /accounts/${ACCOUNT}/access/policies/*`, refuseQuotes: true });
  const { done } = await repaired(account, "domain", { addUser: LOST });
  const told = JSON.stringify(done);

  expect([told.includes(KEY_VALUE_START), told.includes(TOKEN), shown(done).filter((row) => row.startsWith("Key") || row.startsWith("Upload key"))]).toEqual([false, false, ["Key | change | poplin kept key", "Upload key | change | poplin upload key"]]);
});

describe("a repair of an install whose records are in a database of the person's own", () => {
  /** The database the install names, and its token, made up; another token, which a rotation puts in the first one's place. */
  const OWN_DATABASE = { url: "https://my-database-example.turso.io" } as const;
  const TOKEN_GIVEN = "example-database-token";
  const ROTATED_TOKEN = "rotated-database-token";

  /** What a dry run's row says of a token the line gave: the run tries it against the server before it writes it. */
  const TOKEN_TRIED = "DATABASE_TOKEN: written once the server answers a batch with the token";

  /** What the token's row says of a token that reads the database and may not write it. */
  const READ_ONLY = "the token can read the database but not write it";

  /** The install under the domain whose records are in that database, as the install's line and a repair's each name it: with the token the variable gives, with another, and without. */
  const OWN_DB = {
    install: placeOf([["domain", "example.com"], ["database", "libsql"], ["database-url", OWN_DATABASE.url]], { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN }, "install"),
    tokened: placeOf([["domain", "example.com"]], { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN }),
    rotated: placeOf([["domain", "example.com"]], { POPLIN_DATABASE_TOKEN: ROTATED_TOKEN }),
    bare: placeOf([["domain", "example.com"]]),
  } as const;

  /** A whole install on the person's own database, made as `poplin install` makes it, with the server it was made against. */
  async function ownInstall(): Promise<{ readonly account: Account; readonly server: ReturnType<typeof ownDatabaseOf> }> {
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const server = ownDatabaseOf(OWN_DATABASE, TOKEN_GIVEN);
    const world = await worldOf(account, server.meets);
    const found = await installer.find(KEY, OWN_DB.install, world.reach, "install");
    if (found.state !== "none") throw new Error(`the test's account was not empty: ${found.state}`);

    await installer.install(found, OWN_DB.install, OWNER, APPLY, world.reach, () => undefined);

    return { account, server };
  }

  /** The place the look's question answers with the token typed. */
  async function asked(account: Account, meets: Parameters<typeof worldOf>[1], token: string): Promise<{ readonly question: string[]; readonly where: Where }> {
    const world = await worldOf(account, meets);
    const found = await installer.find(KEY, OWN_DB.bare, world.reach, "repair");
    if (found.state !== "choice") throw new Error(`the look asked nothing: ${found.state}`);

    const answered = found.question.answer(token);
    if (!answered.ok) throw new Error("the token was refused");

    return { question: [found.question.key, found.question.give, String(found.question.secret)], where: answered.where };
  }

  const rows = (outcome: Outcome): string[] => shown(outcome.done).filter((row) => row.startsWith("Database") || row.startsWith("D1 database") || row.endsWith("| DATABASE"));

  // Drift: the update's bindings check passed a release of D1 alone for a Worker that lacks DB by design, and uploaded code that could not start on the database of the person's own.
  test("an update to a release whose Worker reads no database of the person's own is refused before anything is sent, in a dry run as in a run, and the install runs what it ran", async () => {
    const { account, server } = await ownInstall();
    account.bindings = account.bindings.map((binding) => (binding.name === "RELEASE" ? { ...binding, text: OLDER } : binding));
    const meets = { ...server.meets, d1Only: true } as const;
    const dry = await repaired(account, "domain", { run: DRY, ...UPDATE }, OWN_DB.tokened, meets);
    const run = await repaired(account, "domain", UPDATE, OWN_DB.tokened, meets);
    // At another schema too, the release is one no poplin's repair places on the database: the row says so, in place of sending the person to the newest poplin's repair.
    const both = await repaired(account, "domain", UPDATE, OWN_DB.tokened, { ...meets, schema: OWN_SCHEMA + 1 });
    const worker = (outcome: Outcome): string[] => shown(outcome.done).filter((row) => row.startsWith("Worker |"));
    const row = `Worker | block | poplin, runs ${OLDER}: the newest release ${RELEASE} keeps its records in the database poplin makes alone: a database of your own needs a newer release`;

    expect([worker(dry), worker(run), worker(both), run.changes.filter((call) => call.endsWith("/workers/scripts/poplin")), dry.done.ok && dry.done.ready, run.done.ok && run.done.ready]).toEqual([[row], [row], [row], [], false, false]);
    expect(account.bindings.find((binding) => binding.name === "RELEASE")).toMatchObject({ text: OLDER });
  });

  // Drift: the token's variable was checked for its shape before the look, so a stray one in the environment refused the repair of an install on D1, which never reads it.
  test("a stray database token of no token's shape in the environment stops no repair of an install on D1; where the install reads the records with it, the look asks for the token anew and says what the variable holds", async () => {
    const stray = { POPLIN_DATABASE_TOKEN: "two words" };
    const onD1 = await repaired(await wholeInstall("domain"), "domain", {}, placeOf([["domain", "example.com"]], stray));
    const { account, server } = await ownInstall();
    const world = await worldOf(account, server.meets);
    const found = await installer.find(KEY, placeOf([["domain", "example.com"]], stray), world.reach, "repair");

    expect([onD1.done.ok && onD1.done.ready, found.state === "choice" ? [found.question.key, found.question.give] : found.state]).toEqual([
      true,
      ["database_token", "set POPLIN_DATABASE_TOKEN to the token: it holds a space or a character a token cannot"],
    ]);
  });

  // Drift: the Worker holds the database's token as a secret nothing reads back, and the account token cannot read the records: the look asks for the token, by the one hidden question, and the records are read with it.
  // A repair that wrote the asked token would make a new version of the Worker on every run; one that wrote the variable's token not at all would leave no way to rotate it.
  test("asks for the token where the line gave none and reads the records with it, leaving the Worker's alone; writes the variable's token anew once the server answers it; and asks for one where the Worker holds none", async () => {
    const { account, server } = await ownInstall();
    const typed = await asked(account, server.meets, TOKEN_GIVEN);
    const read = await repaired(account, "domain", {}, typed.where, server.meets);
    const rotating = ownDatabaseOf(OWN_DATABASE, ROTATED_TOKEN).meets;
    const planned = await repaired(account, "domain", { run: DRY }, OWN_DB.rotated, rotating);
    const rotated = await repaired(account, "domain", {}, OWN_DB.rotated, rotating);
    const sent = rotated.calls.filter((entry) => entry.method === "PATCH").map((entry) => JSON.stringify(entry.body));

    expect([typed.question, rows(read), read.changes, rows(planned), planned.changes, rows(rotated), rotated.changes]).toEqual([
      ["database_token", "set POPLIN_DATABASE_TOKEN", "true"],
      ["Worker variable | leave | DATABASE", "Database | leave | my-database-example.turso.io", "Database token | leave | DATABASE_TOKEN"],
      [],
      ["Worker variable | leave | DATABASE", "Database | leave | my-database-example.turso.io", `Database token | change | ${TOKEN_TRIED}`],
      [],
      ["Worker variable | leave | DATABASE", "Database | leave | my-database-example.turso.io", "Database token | change | DATABASE_TOKEN"],
      [`PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`],
    ]);
    expect([sent.length, sent[0]?.includes(ROTATED_TOKEN), sent[0]?.includes(TOKEN_GIVEN), JSON.stringify([read.done, rotated.done]).includes(TOKEN_GIVEN)]).toEqual([1, true, false, false]);

    account.bindings = account.bindings.filter((binding) => binding.name !== "DATABASE_TOKEN");
    const missing = await repaired(account, "domain", {}, typed.where, server.meets);
    const given = await repaired(account, "domain", {}, OWN_DB.tokened, server.meets);
    const wanted = "Database token | block | DATABASE_TOKEN: set POPLIN_DATABASE_TOKEN, and run the repair again";

    expect([rows(missing).at(-1), missing.done.ok && missing.done.ready, rows(given).at(-1), given.done.ok && given.done.ready, account.bindings.some((binding) => binding.name === "DATABASE_TOKEN" && binding.type === "secret_text")]).toEqual([
      wanted,
      false,
      "Database token | make | DATABASE_TOKEN",
      true,
      true,
    ]);
  });

  // Drift: a token the server refuses, written onto the Worker, would leave an install that can open nothing; the row names the server in fixed words, never its answer, and nothing is written, the release included.
  test("a token the variable gave that the server refuses ends the run on its row alone, in a dry run as in a run, before anything is written", async () => {
    const { account, server } = await ownInstall();
    const refused = await repaired(account, "domain", {}, OWN_DB.rotated, server.meets);
    const planned = await repaired(account, "domain", { run: DRY }, OWN_DB.rotated, server.meets);
    const row = ["Database token | fail | DATABASE_TOKEN: my-database-example.turso.io: the server refused the token"];

    expect([shown(refused.done), refused.changes, refused.done.ok && refused.done.ready, shown(planned.done), planned.done.ok && planned.done.ready]).toEqual([row, [], false, row, false]);
  });

  // Drift: a token that reads alone answers the tables, so a probe that read alone wrote it onto the Worker in the working secret's place, and the install's next write failed; the probe now writes, and such a token,
  // the variable's or the question's, in a dry run or the run, ends the run on its row before anything is written.
  test("a token that reads the database and may not write it, the variable's or the question's, ends a dry run and a run on its row alone, and the Worker's secret stays", async () => {
    const { account, server } = await ownInstall();
    const rotating = readOnlyOf(ownDatabaseOf(OWN_DATABASE, ROTATED_TOKEN).meets);
    const reading = readOnlyOf(server.meets);
    const typed = await asked(account, reading, TOKEN_GIVEN);
    const cases = [
      ["the variable's, in a dry run", { run: DRY }, OWN_DB.rotated, rotating],
      ["the variable's, in the run", {}, OWN_DB.rotated, rotating],
      ["the question's, in a dry run", { run: DRY }, typed.where, reading],
      ["the question's, in the run", {}, typed.where, reading],
    ] as const;
    const row = `Database token | fail | DATABASE_TOKEN: my-database-example.turso.io: ${READ_ONLY}`;
    const outcomes: unknown[] = [];
    for (const [name, mend, where, meets] of cases) {
      const run = await repaired(account, "domain", mend, where, meets);
      outcomes.push([name, shown(run.done), run.changes, run.done.ok && run.done.ready]);
    }

    expect(outcomes).toEqual(cases.map(([name]) => [name, [row], [], false]));
    expect(account.bindings.some((binding) => binding.name === "DATABASE_TOKEN" && binding.type === "secret_text")).toBe(true);
  });

  // Drift: a repair read the database's selection and address from its environment, where an install's variables may be left standing, and stopped on an address given without its selection; the Worker says where
  // the records are, and a repair reads the token alone.
  test("a database selection and an address left in a repair's environment are read as nothing: the repair goes on, by the Worker's own database", async () => {
    const { account, server } = await ownInstall();
    const where = placeOf([["domain", "example.com"]], { POPLIN_DATABASE: "libsql", POPLIN_DATABASE_URL: "https://other.example.com", POPLIN_DATABASE_TOKEN: TOKEN_GIVEN });
    const alone = placeOf([["domain", "example.com"]], { POPLIN_DATABASE_URL: "https://other.example.com" });
    const mended = await repaired(account, "domain", {}, where, server.meets);

    expect([where.database, alone.database, rows(mended).at(-1)?.startsWith("Database token | "), mended.done.ok && mended.done.ready]).toEqual([{ kind: "d1" }, { kind: "d1" }, true, true]);
  });

  // Drift: the key's probe writes an object to the bucket, and the token's write is rolled back: a run that tried the key first wrote its probe's object before it learned the token was refused, and ended on the token's row all the same.
  test("with both a new key and a new token given, a token the server refuses ends the run before the bucket is written to", async () => {
    const both = placeOf(
      [["domain", "example.com"], ["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"], ["region", "us-east-1"], ["database", "libsql"], ["database-url", OWN_DATABASE.url]],
      { ...KEY_ENV, POPLIN_DATABASE_TOKEN: TOKEN_GIVEN },
      "install",
    );
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const server = ownDatabaseOf(OWN_DATABASE, TOKEN_GIVEN);
    const world = await worldOf(account, { ...bucketOf(both), ...server.meets });
    const found = await installer.find(KEY, both, world.reach, "install");
    if (found.state !== "none") throw new Error(`the test's account was not empty: ${found.state}`);

    await installer.install(found, both, OWNER, APPLY, world.reach, () => undefined);
    const rotatedBucket = ownBucketOf(OWN_BUCKET, ROTATED_KEY);
    const rotating = placeOf([["domain", "example.com"]], { POPLIN_STORAGE_KEY_ID: ROTATED_KEY.id, POPLIN_STORAGE_KEY_SECRET: ROTATED_KEY.secret, POPLIN_DATABASE_TOKEN: ROTATED_TOKEN });
    const refused = await repaired(account, "domain", {}, rotating, { ...rotatedBucket.meets, ...server.meets });

    expect([shown(refused.done), refused.changes, rotatedBucket.fake.asked]).toEqual([["Database token | fail | DATABASE_TOKEN: my-database-example.turso.io: the server refused the token"], [], []]);
  });

  // Drift: a token typed at the look's question read the records and was never tried against the tables: a repair over a database holding somebody else's tables went on, and planned poplin's steps onto them.
  test("a token typed at the question is tried against the database's tables as the variable's is: a database that is somebody else's ends the run on the database's row, in a dry run as in a run", async () => {
    const { account } = await ownInstall();
    const foreign = ownDatabaseOf(OWN_DATABASE, TOKEN_GIVEN);
    await new LibsqlDriver({ ...OWN_DATABASE, token: TOKEN_GIVEN }, { fetch: foreign.fake.fetch }).batch([{ sql: "CREATE TABLE invoices (id INTEGER PRIMARY KEY)", params: [] }]);
    const typed = await asked(account, foreign.meets, TOKEN_GIVEN);
    const run = await repaired(account, "domain", {}, typed.where, foreign.meets);
    const planned = await repaired(account, "domain", { run: DRY }, typed.where, foreign.meets);
    const row = ["Database | fail | my-database-example.turso.io: holds tables that are not poplin's"];

    expect([shown(run.done), run.changes, run.done.ok && run.done.ready, shown(planned.done)]).toEqual([row, [], false, row]);
  });

  // Drift: the repair's token form is the install's: an install on a database of the person's own has none at Cloudflare, so a D1 right asked for here would be a right nobody uses, and a D1 call would ask a database that is not there.
  test("a repair sends no call to the D1 API, and a token that may not read D1 mends the install whole", async () => {
    const { account, server } = await ownInstall();
    account.refuse = `POST /accounts/${ACCOUNT}/d1/*`;
    const mended = await repaired(account, "domain", {}, OWN_DB.tokened, server.meets);

    expect([mended.done.ok && mended.done.ready, mended.calls.some((entry) => entry.path.includes("/d1/")), mended.done.ok && mended.done.blocked]).toEqual([true, false, []]);
  });

  // Drift: the look's question is for the records' token alone: an install whose records are in the database poplin made is found whole with no question, and a token in the environment is no part of its repair.
  test("an install on the database poplin made is found whole with no question, whatever token the environment holds", async () => {
    const account = await wholeInstall("domain");
    const world = await worldOf(account, bucketOf(KINDS.domain.where));
    const found = await installer.find(KEY, OWN_DB.tokened, world.reach, "repair");
    const mended = await repaired(account, "domain", {}, OWN_DB.tokened, databaseOf(OWN_DB.tokened));

    expect([found.state, rows(mended), mended.done.ok && mended.done.ready]).toEqual(["whole", ["D1 database | leave | poplin"], true]);
  });
});
