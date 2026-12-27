// The scheduled run, driven as Cloudflare's cron trigger drives it. Nothing else ever moves an expired site to the trash or empties the trash.

import { reset } from "cloudflare:test";
import { noteProblem } from "@poplin/core/src/actions/install/problems";
import { publishSite } from "@poplin/core/src/actions/publish/publish";
import { SWEEP_SPARE_WRITES } from "@poplin/core/src/actions/install/sweep";
import { parseUserCode } from "@poplin/core/src/auth/computer-logins";
import type { Login } from "@poplin/core/src/auth/logins";
import { LibsqlDriver } from "@poplin/core/src/database/libsql/driver";
import { OWN_SCHEMA, openDatabase } from "@poplin/core/src/database/open";
import { POOL_CALLS } from "@poplin/core/src/records/call-budget";
import type { RuleSettings } from "@poplin/core/src/records/settings";
import { dayOf } from "@poplin/core/src/records/views";
import { sha256Of } from "@poplin/core/src/storage/storage";
import { beforeEach, describe, expect, test, vi } from "vitest";
import manifest from "../../../../../cli/package.json?raw";
import { INSTALL_OBJECTS } from "../../../src/shared/install/install-objects";
import { createLoginRepair, REPAIR_CALLS } from "../../../src/shared/install/pieces/access/login-repair";
import { createUsersFollow, PUSH_CALLS } from "../../../src/shared/install/key/users-follow";
import { ALERT_CALLS, keepAlerts } from "../../../src/shared/install/pieces/alerts/account-alert";
import { BUDGET_ALERT } from "../../../src/shared/install/pieces/alerts/budget-alert";
import { CERTIFICATE_ALERT } from "../../../src/with-domain/pieces/alerts/certificate-alert";
import { botsExpression, outsidePagesExpression } from "../../../src/with-domain/pieces/rules/guards";
import type { Install } from "@poplin/core/src/actions/records";
import { S3Store } from "@poplin/core/src/storage/s3/store";
import type { Bindings } from "../../../src/shared/worker/bindings";
import { runSweep } from "../../../src/shared/worker/sweep";
import { ACCOUNT, emptyAccount, TEAM, TOKEN } from "../install/support/fake-install";
import { LAYOUT } from "../install/support/layouts";
import { type Asked, refusal } from "../install/support/replies";
import { ADMIN, api, ask, BINDINGS, cloudflareOf, countedBindings, done, freePlanBindings, installOf, instance, logIn, OWNER, page, problemsOf } from "./support/install";
import { publish, refusingDatabase, send, sendFile, shortPages, sweep, tokenOf, type World, wait, world } from "./support/install";
import { fakeLibsqlOverD1 } from "./support/fake-libsql-d1";
import { OWN_KEY, ownRelease } from "./support/own-release";

/** The most database and bucket calls one scheduled invocation may make, the start of its instance included: 50 to the database and 250 to the bucket, poplin's own lines, together under the 1,000 the Free plan answers one invocation. */
const INVOCATION_CALLS = 300;

/** The milliseconds of one UTC day. */
const DAY_MS = 86_400_000;

/** The files one removal takes from a folder whose list pages hold one object each. */
const WHOLE_REMOVAL = 15;

/** What a step over five sat-out sites costs when each takes a whole removal: the listing of the due ones, the day's count of writes to the bucket, the five removed in one call, 30 bucket calls for each, and their folders forgotten in one. */
const MOST_STEP_CALLS = 154;

/** The requests the run's table says a repair of the login sends at the most with the two alerts kept and the carry of the users after it, where each list of the account fits one page. */
const MOST_REPAIR_CALLS = REPAIR_CALLS + ALERT_CALLS + 2 * PUSH_CALLS;

/** The names of the two alerts an install with a domain keeps, in the order they are kept. */
const ALERTS = [BUDGET_ALERT.name, CERTIFICATE_ALERT.name];

/** The two kinds of install, each with the key it keeps: the bindings its Worker carries, where its dashboard answers, and the alerts it keeps. */
const KEYED = [
  { kind: "a domain", bindings: { ...BINDINGS, KEPT_KEY: TOKEN }, admin: ADMIN, alerts: ALERTS },
  { kind: "an account address", bindings: { ...BINDINGS, KEPT_KEY: TOKEN, ZONE: { account_address: "example" } } as Bindings, admin: "https://poplin.example.workers.dev", alerts: [BUDGET_ALERT.name] },
] as const;

/** Where Cloudflare answers the guard rules of the install's zone, and the account's alerts. */
const READS = { rules: "/zones/zone-1/rulesets/phases/http_request_firewall_custom/entrypoint", alerts: `/accounts/${ACCOUNT}/alerting/v3/policies` } as const;

/** The version the Worker under test runs: the one the released package's manifest states, which a release moves. */
const OWN_VERSION = (JSON.parse(manifest) as { version: string }).version;

/** The one file of a site made only to be swept. */
const HTML = new TextEncoder().encode("<p>short-lived</p>");

let w: World;

/** An account with its own login method and the two a repair with a token makes: the kept key reads them and may make none. */
function withMethods(): ReturnType<typeof emptyAccount> {
  const account = emptyAccount();
  account.methods.push({ id: "code-1", name: "One-time PIN", type: "onetimepin", config: {} }, { id: "passkeys-1", name: "Passkeys", type: "passkeys", config: {} });

  return account;
}

/** What runs beside a sweep on an install with no key: nothing is carried, updated, or kept, and the login's repair, tried where `login` says so, writes nothing. */
function keylessRunning(login: boolean): Parameters<typeof runSweep>[2] {
  const keyless = { holdsKey: () => false, push: async () => ({ ok: false as const, refusal: "no_key" as const }) };
  const updating = { self: { holdsKey: () => false, ready: () => Promise.reject(new Error("the test asked for an update")) }, counters: { takeMinute: async () => ({ ok: true as const }) } };
  const repair = async (): Promise<{ wrote: never[]; users: false; calls: 0; refusal: undefined }> => ({ wrote: [], users: false, calls: 0, refusal: undefined });
  const keepAlerts = async (): Promise<{ readonly wrote: readonly string[] }> => ({ wrote: [] });

  return { version: "0.1.0", updatedAt: undefined, updating, login: { holdsKey: () => login, repair }, keepAlerts, follow: { where: "Cloudflare", ...keyless }, rules: keyless, dailyLogs: keyless };
}

/** Five sites of three files each, published and put in the trash, and the clock eight days on, so every one has sat its time out. */
async function fiveSatOut(install: Install, w: World): Promise<void> {
  const files = Array.from({ length: 3 }, (_, at) => ({ path: at === 0 ? "index.html" : `page-${at}.html`, size: HTML.byteLength, contentType: "text/html", open: () => new Blob([HTML]).stream() }));

  for (let made = 0; made < 5; made += 1) {
    const site = await publishSite(install, { scope: "admin", holder: OWNER }, { name: `outside-${made}`, files });
    if (!site.ok) throw new Error(`the test's site was refused: ${site.code}`);

    await install.database.trashSite(site.site.id, { as: "person", by: OWNER, at: w.clock.now });
  }

  wait(w, 8 * 24);
}

/** The token the libSQL server in the runtime asks for: made up, and no secret of anybody's. */
const OWN_TOKEN = "example-database-token";

/** Keep the pieces of the day's start as done, as the day's first runs leave them, so a test of what a run carries is about the carry alone: the login's repair, the logs, and the asking are other tests' concern. */
async function dayStarted(database: Install["database"], now: number): Promise<void> {
  const day = now - (now % DAY_MS);
  for (const piece of ["update", "login", "logs"]) await database.keepStartPiece(piece, day);
}

/**
 * A store in hand seen as a bucket behind `fetch`: it declares the budget the S3 store declares, every call to it is counted under `bucket` and the website's under `web`,
 * and it lists pages of one object, so each removal walks the three pages its budget allows and five removals cost thirty calls. The declaring store is made for its budget alone: nothing is sent to it, so it needs no transport.
 * `run` is the outside's line, which the bucket's calls and the website's together stay under.
 */
function behindFetch(store: Install["store"]): { readonly outside: Install["store"]; readonly asking: Parameters<typeof runSweep>[1]; readonly calls: { bucket: number; web: number }; readonly run: number } {
  const declared = new S3Store({ endpoint: "http://127.0.0.1:9000", bucket: "example-sites", region: "us-east-1", addressing: "path" }, { id: "AKIAEXAMPLEEXAMPLE01", secret: "7".repeat(40) });
  const calls = { bucket: 0, web: 0 };
  const counted = <Answer>(answer: () => Promise<Answer>): Promise<Answer> => {
    calls.bucket += 1;

    return answer();
  };
  const asking = {
    fetch: async (): Promise<Response> => {
      calls.web += 1;

      return Response.json({});
    },
  };
  const outside: Install["store"] = {
    budget: declared.budget,
    keyBytes: declared.keyBytes,
    head: (key) => counted(() => store.head(key)),
    read: (key, options) => counted(() => store.read(key, options)),
    write: (key, body, options) => counted(() => store.write(key, body, options)),
    delete: (key) => counted(() => store.delete(key)),
    deleteMany: (keys, foreign) => counted(() => store.deleteMany(keys, foreign)),
    list: (options) => counted(() => store.list({ ...options, limit: 1 })),
  };

  return { outside, asking, calls, run: POOL_CALLS.outside };
}

/**
 * The tests' database seen as a libSQL server reached by `fetch`: core's driver over the server in the runtime, so its queries draw on the outside's pool as a database of the person's own does.
 * Every request to it is counted from the opening on: the ledger's read at the opening is the instance's start, which a run's line leaves out.
 */
async function behindFetchDatabase(w: World): Promise<{ readonly database: Install["database"]; readonly calls: { database: number } }> {
  const server = fakeLibsqlOverD1(BINDINGS.DB, OWN_TOKEN);
  const calls = { database: 0 };
  const driver = new LibsqlDriver(
    { url: "https://my-database-example.turso.io", token: OWN_TOKEN },
    {
      fetch: (request) => {
        calls.database += 1;

        return server.fetch(request);
      },
    },
  );
  const opened = await openDatabase(driver, w.clock.now);
  if (opened.kind !== "open") throw new Error(`the test's database did not open over the server: ${opened.kind}`);

  calls.database = 0;

  return { database: opened.database, calls };
}

/** Cloudflare answering busy, with the wait the SDK reads before it sends the call again, once for each of `matches`, to the first request each names, and as the account does otherwise. */
function busyOnce(answer: ReturnType<typeof cloudflareOf>, matches: readonly ((method: string, path: string) => boolean)[]): ReturnType<typeof cloudflareOf> {
  const left = [...matches];

  return async (input, init) => {
    const request = new Request(input, init);
    const at = left.findIndex((match) => match(request.method, new URL(request.url).pathname));
    if (at < 0) return answer(request);

    left.splice(at, 1);

    return refusal(503, 1, "Service unavailable", { "retry-after-ms": "1" });
  };
}

async function keysUnder(prefix: string): Promise<string[]> {
  return (await BINDINGS.SITES.list({ prefix })).objects.map((object) => object.key);
}

async function states(): Promise<Record<string, number>> {
  const { database } = await installOf(w);
  const [live, trash] = await Promise.all([database.listSites({ trash: false, limit: 100 }), database.listSites({ trash: true, limit: 100 })]);

  return { live: live.sites.length, trash: trash.sites.length };
}

beforeEach(async () => {
  await reset();
  w = await world();
});

describe("the scheduled run", () => {
  // Drift: with the login in front of the whole dashboard, an application deleted at Cloudflare shuts every user out, and nothing but this run puts it back with no person.
  // A run that wrote a login that stands, or asked on each of a day's 96 runs, would spend the account's calls for nothing.
  test("the run that begins a day puts back a login that was removed at Cloudflare, for the stored users and inside its count of calls, and Activity says so; a login that stands is read and not written, and the run after reads the logs only", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, asked));
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    const written = (): string[] => asked.filter((entry) => entry.method !== "GET").map((entry) => `${entry.method} ${entry.path}`);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;

    await sweep(worker, w, keyed);
    const first = { calls: asked.length, writes: written().length };
    const made = {
      applications: account.applications.map((application) => application.name).sort(),
      users: account.policies.filter((policy) => policy.name === INSTALL_OBJECTS.accessPolicy).map((policy) => policy.include),
      variable: account.bindings.find((binding) => binding.name === "ACCESS"),
    };
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const sameDay = asked.length - first.calls;
    wait(w, 23.75);
    await sweep(worker, w, keyed);
    const nextDay = { calls: asked.length - first.calls - sameDay, writes: written().length - first.writes };
    const said = (await database.listAudit({ limit: 100 })).filter((entry) => entry.action === "domain_synced").map(({ by, detail }) => ({ by, detail }));

    expect(made).toEqual({
      applications: [INSTALL_OBJECTS.accessApplication, INSTALL_OBJECTS.accessOpenApplication],
      users: [[{ email: { email: OWNER } }]],
      variable: { name: "ACCESS", type: "json", json: { team_domain: TEAM, audience: account.applications.find((application) => application.name === INSTALL_OBJECTS.accessApplication)?.aud } },
    });
    // The sixth and the seventh write are the two alerts, made for the first user before the users are carried; the eighth is the carry's own writing of the policy, which no list read just after the repair's is trusted to leave out.
    // The run after reads the logs, which had no room beside the repair and the carry: one call, and no write.
    expect([first.calls <= MOST_REPAIR_CALLS, first.writes, sameDay, nextDay.calls > 0, nextDay.writes]).toEqual([true, 8, 1, true, 0]);
    expect(account.alerts.map((alert) => [alert.name, alert.mechanisms])).toEqual(ALERTS.map((name) => [name, { email: [{ id: OWNER }] }]));
    expect(said).toEqual([
      {
        by: "sweep@poplin.invalid",
        detail: { run: "repair", from: "sweep", changed: [INSTALL_OBJECTS.accessOpenPolicy, INSTALL_OBJECTS.accessOpenApplication, INSTALL_OBJECTS.accessPolicy, INSTALL_OBJECTS.accessApplication, "ACCESS", ...ALERTS] },
      },
    ]);
    expect(JSON.stringify([said, await problemsOf(w)])).not.toContain(TOKEN);
  });

  // Drift: a version may expect another login than the one before made, as the one that added a third method to the login's page. With no repair after an update the page would lack it for up to a day;
  // a repair on every run of a window would spend the account's calls twice, and one on every run of an install that was updated once for good.
  test("the first run after an update repairs a login the version before left another way, on any hour of the day, and once: the runs after it, and a run with no update behind it, read nothing of the login", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const updatedAt = w.clock.now + 5 * 3_600_000;
    const updated: Bindings = { ...keyed, LAST_UPDATE: { from: "0.1.0", to: OWN_VERSION, schema: 1, at: updatedAt } };
    const [plain, after] = [instance(w, cloudflareOf(account, asked)), instance(w, cloudflareOf(account, asked))];
    const offered = (): unknown => account.applications.find((entry) => entry.name === INSTALL_OBJECTS.accessApplication)?.allowed_idps;
    await sweep(after, w, updated);
    const whole = offered();
    const offeredAfter = async (worker: typeof plain, bindings: Bindings, minutes: number): Promise<unknown> => {
      Object.assign(account.applications.find((entry) => entry.name === INSTALL_OBJECTS.accessApplication) ?? {}, { allowed_idps: ["code-1", "passkeys-1"] });
      w.clock.now = updatedAt + minutes * 60_000;
      const before = asked.length;
      await sweep(worker, w, bindings);

      return [offered(), asked.slice(before).some((entry) => entry.path.includes("/access/") || entry.path.includes("/identity_providers"))];
    };

    const none = await offeredAfter(plain, keyed, 14);
    const soon = await offeredAfter(after, updated, 14);
    const second = await offeredAfter(after, updated, 29);
    const late = await offeredAfter(after, updated, 31);

    expect(whole).toEqual(["method-cloudflare", "code-1", "passkeys-1"]);
    expect([none, soon, second, late]).toEqual([
      [["code-1", "passkeys-1"], false],
      [whole, true],
      [["code-1", "passkeys-1"], false],
      [["code-1", "passkeys-1"], false],
    ]);
  });

  // Drift: a repair that failed and said nothing leaves the owner to learn of a broken login by being shut out; one that threw would stop the run before it removes a single expired site.
  // A key that lacks the login's right may hold the alerts': both are still kept. A key Cloudflare refuses, or no answer, is not asked a second time.
  test.each([
    ["a key Cloudflare no longer takes", { status: 401, code: 10_000 }, [["login_not_repaired", 1, "key_refused"]], []],
    ["a key that lacks the right", { status: 403, code: 10_000 }, [["login_not_repaired", 1, "lacks_right"]], [`POST /accounts/${ACCOUNT}/alerting/v3/policies`, `POST /accounts/${ACCOUNT}/alerting/v3/policies`]],
    ["a Cloudflare that gives no usable answer", { status: 503, code: 0 }, [], []],
  ] as const)("the run that begins a day, with %s, notes what a person must repair, writes nothing of the login, and still moves an expired site to the trash", async (_name, refuseAs, problems, writes) => {
    const account = withMethods();
    const asked: Asked[] = [];
    account.refuse = `GET /accounts/${ACCOUNT}/access/policies`;
    account.refuseAs = refuseAs;
    const worker = instance(w, cloudflareOf(account, asked));
    await publish(instance(w), await tokenOf(w, "publisher"), { name: "brief", expires: "1h" }, [page("<p>brief</p>")]);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;

    await sweep(worker, w, { ...BINDINGS, KEPT_KEY: TOKEN });

    expect([await problemsOf(w), asked.filter((entry) => entry.method !== "GET").map((entry) => `${entry.method} ${entry.path}`), account.applications]).toEqual([problems, [...writes], []]);
    expect(await states()).toEqual({ live: 0, trash: 1 });
  });

  // Drift: the install's own repair keeps no run of the domain, so the problem of a day its key was refused would stay marked through the day the repair came through, with advice nobody needs to take.
  test("the run that begins a day and repairs the login ends the problem the day before's refused repair left, and one of another kind stays", async () => {
    const account = withMethods();
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, []));
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    account.refuse = `GET /accounts/${ACCOUNT}/access/policies`;
    account.refuseAs = { status: 403, code: 10_000 };
    await sweep(worker, w, keyed);
    await database.noteProblem({ kind: "api_failed", at: w.clock.now, count: 1, more: false, name: null, message: null });
    const [dayBefore, kinds] = [dayOf(w.clock.now), async (): Promise<string[]> => (await database.listProblems(dayBefore)).map((problem) => problem.kind).sort()];
    const refused = await kinds();

    account.refuse = [];
    wait(w, 24);
    await sweep(worker, w, keyed);

    expect([refused, await kinds()]).toEqual([["api_failed", "login_not_repaired"], ["api_failed"]]);
  });

  // Drift: the key reads the account's login methods and may make none. On an account with no method that mails a code only members of the Cloudflare account log in, and a run that said nothing would leave every other user shut out with nobody told.
  test("the run that begins a day on an account with no login method that mails a code puts the rest of the login back, notes that a person must repair, and ends the problem once the method is there", async () => {
    const account = emptyAccount();
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const asked: Asked[] = [];
    const worker = instance(w, cloudflareOf(account, asked));
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    await sweep(worker, w, keyed);
    const day = dayOf(w.clock.now);
    const noted = await problemsOf(w);
    const offered = (): unknown => account.applications.find((application) => application.name === INSTALL_OBJECTS.accessApplication)?.allowed_idps;
    const first = [noted, offered(), asked.some((entry) => entry.method !== "GET" && entry.path.includes("identity_providers"))];

    account.methods.push({ id: "code-1", name: "One-time PIN", type: "onetimepin", config: {} });
    wait(w, 24);
    await sweep(worker, w, keyed);

    expect([first, offered(), (await database.listProblems(day)).map((problem) => problem.kind)]).toEqual([[[["login_not_repaired", 1, "no_login_method"]], ["method-cloudflare"], false], ["method-cloudflare", "code-1"], []]);
  });

  // Drift: a request notes a login it could not check once an hour, and remembers that it did under the install's database.
  // A run that ended the problem under another object would leave that memory, and the same problem seen again in the hour would show nowhere.
  test("a login that could not be checked, ended by the run's repair and seen again in the same hour by the same instance, is noted again at once", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const running = keylessRunning(true);
    const kinds = async (): Promise<string[]> => (await install.database.listProblems(dayOf(w.clock.now))).map((problem) => problem.kind);
    await noteProblem(install, "login_unchecked");
    const noted = await kinds();

    await runSweep(install, { fetch: async () => Response.json({}) }, running);
    const ended = await kinds();
    w.clock.now += 60_000;
    await noteProblem(install, "login_unchecked");

    expect([noted, ended, await kinds()]).toEqual([["login_unchecked"], [], ["login_unchecked"]]);
  });

  // Drift: the key holds the right to make the alert, and no token is pasted after install. With no run that makes it, an install set up with the needed rights alone would have no alert until a user changed.
  // An alert the key may not make is the Domain screen's to say: a problem noted here would stand beside a row that already names the right.
  test("the run that begins a day makes the alerts an account lacks, with the key and for the first user, and Activity says so; alerts that stand are read alone; and a key that may not make them is asked once and notes no problem", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, asked));
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    const alertCalls = (from: number, to?: number): string[] => asked.slice(from, to).filter((entry) => entry.path.includes("/alerting/")).map((entry) => entry.method);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    await sweep(worker, w, keyed);
    account.alerts.splice(0);

    const second = asked.length;
    wait(w, 24);
    await sweep(worker, w, keyed);
    const third = asked.length;
    wait(w, 24);
    await sweep(worker, w, keyed);
    account.alerts.splice(0);
    account.refuse = `GET /accounts/${ACCOUNT}/alerting/v3/policies`;
    const fourth = asked.length;
    wait(w, 24);
    await sweep(worker, w, keyed);
    const said = (await database.listAudit({ limit: 100 })).filter((entry) => entry.action === "domain_synced").map((entry) => entry.detail.changed);

    expect([alertCalls(second, third), alertCalls(third, fourth), alertCalls(fourth), account.alerts]).toEqual([["GET", "POST", "POST"], ["GET"], ["GET"], []]);
    // Newest first: the day the alerts alone were made names them alone, and the first day names them after the login it put back.
    expect(said.map((changed) => (Array.isArray(changed) ? changed.slice(-3) : changed))).toEqual([ALERTS, ["ACCESS", ...ALERTS]]);
    expect(await problemsOf(w)).toEqual([]);
  });

  // Drift: a repair that stopped half way wrote four objects at Cloudflare; left out of Activity, nothing in the install would say they were made.
  // And a policy it wrote from users read before a change of them would shut the newest user out until the next day, on an install that keeps no run of its domain too.
  test("the run that begins a day, refused the write of the Worker's variable, says in Activity what it wrote before and notes the problem; a user added while it wrote the policy is in the policy when the run ends", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    const answers = cloudflareOf(account, asked);
    const logins = (): unknown => account.policies.filter((policy) => policy.name === INSTALL_OBJECTS.accessPolicy).map((policy) => policy.include);
    // The moment Cloudflare holds the policy the repair wrote, another user is stored, as an admin's add in another request stores one.
    const worker = instance(w, async (input, init) => {
      const before = account.policies.length;
      const answered = await answers(input, init);
      if (before === 1 && account.policies.length === 2) await database.addLogin("bo@example.com" as Login, { as: "person", by: OWNER, at: w.clock.now });

      return answered;
    });
    account.refuse = `PATCH /accounts/${ACCOUNT}/workers/scripts/poplin/settings`;
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;

    await sweep(worker, w, keyed);
    const said = (await database.listAudit({ limit: 100 })).filter((entry) => entry.action === "domain_synced" && entry.detail.from === "sweep").map((entry) => entry.detail.changed);

    expect(said).toEqual([[INSTALL_OBJECTS.accessOpenPolicy, INSTALL_OBJECTS.accessOpenApplication, INSTALL_OBJECTS.accessPolicy, INSTALL_OBJECTS.accessApplication, ...ALERTS]]);
    expect(await problemsOf(w)).toEqual([["login_not_repaired", 1, "lacks_right"]]);
    expect([await database.readDomainCheck(), logins()]).toEqual([undefined, [[{ email: { email: "bo@example.com" } }, { email: { email: OWNER } }]]]);
  });

  // Drift: a user added while Cloudflare refused the list can log in only once the list is carried. Without the run nothing carries it but a person's repair, and a run that carried with nothing waiting would call Cloudflare every 15 minutes for nothing.
  // The alerts that carry made are read once more by a later run, which writes nothing and ends the waiting: a run that never ended it would list the alerts 96 times a day.
  test("a change of the users that Cloudflare did not take is carried by the next run, which settles it; a later run confirms the alerts with reads alone, and a run with nothing waiting asks Cloudflare nothing", async () => {
    const account = withMethods();
    account.policies.push({ id: "policy-1", name: INSTALL_OBJECTS.accessPolicy, decision: "allow", include: [{ email: { email: OWNER } }] });
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, asked));
    const session = await logIn(worker, w, keyed);
    const { database } = await installOf(w);
    await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await dayStarted(database, w.clock.now);
    const waits = async (): Promise<boolean | undefined> => database.readDomainCheck().then((kept) => (kept === undefined ? undefined : kept.users_changed_at !== null));
    const emails = (): unknown => account.policies.map((policy) => (policy.include as { email: { email: string } }[]).map((rule) => rule.email.email));

    account.refuse = `GET /accounts/${ACCOUNT}/access/policies`;
    account.refuseAs = { status: 401, code: 10_000 };
    const added = await (await send(worker, `${ADMIN}/data/people/add`, { login: "bo@example.com" }, session, keyed)).json<{ note: string }>();
    const refused = [added.note, await waits(), emails(), await problemsOf(w)];
    account.refuse = [];
    await sweep(worker, w, keyed);
    const carried = [await waits(), emails()];
    const calls = asked.length;
    await sweep(worker, w, keyed);
    const tooSoon = asked.length - calls;
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const confirmed = [asked.slice(calls).filter((entry) => entry.path.includes("/alerting/")).map((entry) => entry.method), (await database.readDomainCheck())?.alerts_changed_at];
    const after = asked.length;
    wait(w, 0.25);
    await sweep(worker, w, keyed);

    expect(refused).toEqual(["Cloudflare refused the install's key, so the user list there is as it was. Open Domain and press Repair.", true, [[OWNER]], [["users_not_carried", 1, null]]]);
    expect([carried, tooSoon, confirmed, asked.length - after]).toEqual([[false, [["bo@example.com", OWNER]]], 0, [["GET"], null], 0]);
    expect(JSON.stringify(added)).not.toContain(TOKEN);
  });

  // Drift: a saved setting whose rule Cloudflare did not take is in force at the edge only once the rule is written. Without the run nothing writes it but a person's repair, and the save itself must be answered as saved whatever Cloudflare said.
  test("a changed setting of the guard rules that Cloudflare did not take is carried by a run a quarter of an hour later and no sooner; the run after it writes nothing and ends the waiting, and a run with nothing waiting asks nothing", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, asked));
    const session = await logIn(worker, w, keyed);
    const { database } = await installOf(w);
    await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await dayStarted(database, w.clock.now);
    const waits = async (): Promise<boolean | undefined> => database.readDomainCheck().then((kept) => (kept === undefined ? undefined : kept.rules_changed_at !== null));
    const refs = (): unknown => (account.rulesets.http_request_firewall_custom?.rules ?? []).map((rule) => rule.ref);

    account.refuse = "GET /zones/zone-1/rulesets/*";
    account.refuseAs = { status: 401, code: 10_000 };
    const other = await send(worker, `${ADMIN}/data/settings`, { texts: { trash_days: "9", block_bots: "on" } }, session, keyed);
    const unasked = asked.length;
    const saved = await send(worker, `${ADMIN}/data/settings`, { texts: { outside_pages: "allowed" } }, session, keyed);
    const refused = [other.status, unasked, saved.status, await saved.json(), await waits(), refs(), await problemsOf(w)];
    account.refuse = [];
    const before = asked.length;
    await sweep(worker, w, keyed);
    const tooSoon = [asked.length - before, await waits()];
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const carried = [await waits(), refs()];
    const written = asked.filter((entry) => entry.method !== "GET").length;
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const confirmed = [await waits(), asked.filter((entry) => entry.method !== "GET").length - written];
    const calls = asked.length;
    wait(w, 0.25);
    await sweep(worker, w, keyed);

    expect(refused).toEqual([200, 0, 200, { ok: true, waits: { repair: [], update: [] }, carried: true }, true, [], [["rules_not_carried", 1, null]]]);
    expect([tooSoon, carried, confirmed, asked.length - calls]).toEqual([[0, true], [true, [INSTALL_OBJECTS.botsRef, INSTALL_OBJECTS.apiRef]], [false, 0], 0]);
  });

  // Drift: a setting changed and put back within seconds. The carry of the put-back reads the rules as they were before the first carry's write, finds its rule standing, and writes nothing, so the rule stays removed while the setting says blocked.
  // A carry that ended the waiting there would leave it so until the next change or a repair: the next run, a quarter of an hour later, must read the rules anew and write the rule.
  test("outside_pages allowed and blocked again at once, where the read of the rules trails the first write, leaves the rule removed and the change waiting; the next run writes the rule, and the run after it ends the waiting", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, asked));
    const session = await logIn(worker, w, keyed);
    const { database } = await installOf(w);
    await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await dayStarted(database, w.clock.now);
    const waits = async (): Promise<boolean> => database.readDomainCheck().then((kept) => (kept?.rules_changed_at ?? null) !== null);
    const refs = (): unknown => (account.rulesets.http_request_firewall_custom?.rules ?? []).map((rule) => rule.ref).sort();
    const save = async (value: string): Promise<number> => (await send(worker, `${ADMIN}/data/settings`, { texts: { outside_pages: value } }, session, keyed)).status;
    const all = [INSTALL_OBJECTS.botsRef, INSTALL_OBJECTS.outsideRef, INSTALL_OBJECTS.apiRef].sort();
    const butOutside = [INSTALL_OBJECTS.botsRef, INSTALL_OBJECTS.apiRef].sort();

    // The rules as a repair leaves them for the first settings: all three stand.
    await save("allowed");
    await save("blocked");
    const stood = structuredClone(account.rulesets.http_request_firewall_custom);
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const start = [refs(), await waits()];

    await save("allowed");
    account.trails = { [READS.rules]: [stood] };
    const saved = await save("blocked");
    const lost = [saved, (await database.readSettings())?.outside_pages, refs(), await waits()];
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const written = [refs(), await waits()];
    wait(w, 0.25);
    await sweep(worker, w, keyed);
    const calls = asked.length;
    wait(w, 0.25);
    await sweep(worker, w, keyed);

    expect([start, lost]).toEqual([[all, false], [200, "blocked", butOutside, true]]);
    expect([written, await waits(), asked.length - calls, await problemsOf(w)]).toEqual([[all, true], false, 0, []]);
  });

  // Drift: a version may want a guard rule the one before did not make, as the one that added the API rule. With no carry after an update the rule would wait for a Repair nobody is told to press,
  // and the gate that upgrades a live install would find a repair with work left. The carry is one try as after a change, so a read that trails the write never ends the waiting: the run after confirms.
  test.each([
    ["keeps a run of its domain", true],
    ["keeps no run", false],
  ])("the first run after an update writes the guard rule the version before did not make, once, on an install that %s; the run after confirms the rules, and a run with no update behind it writes nothing", async (_kind, keeps) => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    // An instance reads its bindings once, at its start: the runs with an update behind them are another instance's.
    const [plainWorker, updatedWorker] = [instance(w, cloudflareOf(account, asked)), instance(w, cloudflareOf(account, asked))];
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    if (keeps) await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    const waits = async (): Promise<number | null | "no run"> => database.readDomainCheck().then((kept) => (kept === undefined ? "no run" : kept.rules_changed_at));
    const refs = (): unknown => (account.rulesets.http_request_firewall_custom?.rules ?? []).map((rule) => rule.ref).sort();
    const two = [INSTALL_OBJECTS.botsRef, INSTALL_OBJECTS.outsideRef].sort();
    const all = [...two, INSTALL_OBJECTS.apiRef].sort();
    // The rules as the version before left them: the two site rules as the settings ask, and no API rule.
    account.rulesets.http_request_firewall_custom = {
      id: "set-custom",
      name: INSTALL_OBJECTS.guardRuleset,
      rules: [
        { id: "o1", ref: INSTALL_OBJECTS.outsideRef, description: INSTALL_OBJECTS.outsideDescription, expression: outsidePagesExpression(LAYOUT), action: "block", enabled: true },
        { id: "b1", ref: INSTALL_OBJECTS.botsRef, description: INSTALL_OBJECTS.botsDescription, expression: botsExpression(LAYOUT, false), action: "block", enabled: true },
      ],
    };
    // An hour of the day no run begins, so the login's daily repair is in none of these runs.
    const updatedAt = Math.ceil(w.clock.now / DAY_MS) * DAY_MS + 5 * 3_600_000;
    const updated: Bindings = { ...keyed, LAST_UPDATE: { from: "0.1.0", to: OWN_VERSION, schema: 1, at: updatedAt } };
    const ruleWrites = async (worker: typeof plainWorker, bindings: Bindings, minutes: number): Promise<string[]> => {
      w.clock.now = updatedAt + minutes * 60_000;
      const before = asked.length;
      await sweep(worker, w, bindings);

      return asked.slice(before).filter((entry) => entry.method !== "GET" && entry.path.includes("/rulesets")).map((entry) => `${entry.method} ${entry.path}`);
    };

    const plain = [await ruleWrites(plainWorker, keyed, 14), refs(), await waits()];
    const soon = [await ruleWrites(updatedWorker, updated, 14), refs(), await waits()];
    const second = [await ruleWrites(updatedWorker, updated, 29), refs(), await waits()];
    const after = [await ruleWrites(updatedWorker, updated, 44), refs(), await waits()];
    const quiet = [await ruleWrites(updatedWorker, updated, 59), refs(), await waits()];

    expect([plain, soon.slice(0, 2), typeof soon[2]]).toEqual([
      [[], two, keeps ? null : "no run"],
      [["POST /zones/zone-1/rulesets/set-custom/rules"], all],
      keeps ? "number" : "string",
    ]);
    // The run after reads the rules as written and lets the mark go; the API rule is written by nothing a second time.
    expect([second, after, quiet, await problemsOf(w)]).toEqual([
      [[], all, keeps ? null : "no run"],
      [[], all, keeps ? null : "no run"],
      [[], all, keeps ? null : "no run"],
      [],
    ]);
  });

  // Drift: the first user changed to another person and back within seconds. The carry of the put-back reads the alerts as they were before the first carry's write and writes nothing, so they go on to the other person.
  // The run that begins a day would correct that a day later at the worst: the next run, a quarter of an hour later, must read the alerts anew and write them, on an install of either kind.
  test.each(KEYED)("with $kind, a first user changed and put back at once, where the list of the alerts trails the first write: the next run mails the first user, and the run after it ends the waiting", async ({ bindings, admin, alerts }) => {
    const account = withMethods();
    account.policies.push({ id: "policy-1", name: INSTALL_OBJECTS.accessPolicy, decision: "allow", include: [{ email: { email: OWNER } }] });
    const asked: Asked[] = [];
    const worker = instance(w, cloudflareOf(account, asked));
    const calls = api(worker, await tokenOf(w, "admin"), (input, init) => ask(worker, input, init, bindings), admin);
    const { database } = await installOf(w);
    await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await dayStarted(database, w.clock.now);
    const mailed = (): unknown => account.alerts.map((alert) => [alert.name, alert.mechanisms]);
    const to = (email: string): unknown => alerts.map((name) => [name, { email: [{ id: email }] }]);
    const users = async (emails: string[]): Promise<unknown> => done(await calls.config.$patch({ query: {}, json: { users: emails as Login[] } }));
    const marks = async (): Promise<unknown> => database.readDomainCheck().then((kept) => [kept?.users_changed_at ?? null, (kept?.alerts_changed_at ?? null) !== null]);

    await users([OWNER, "bo@example.com"]);
    const first = structuredClone(account.alerts);
    await users(["bo@example.com", OWNER]);
    account.trails = { [READS.alerts]: [first] };
    await users([OWNER, "bo@example.com"]);
    const lost = [mailed(), await marks()];
    wait(w, 0.25);
    await sweep(worker, w, bindings);
    const written = [mailed(), await marks()];
    wait(w, 0.25);
    await sweep(worker, w, bindings);
    const confirmed = await marks();
    const before = asked.length;
    wait(w, 0.25);
    await sweep(worker, w, bindings);

    expect(lost).toEqual([to("bo@example.com"), [null, true]]);
    expect([written, confirmed, asked.length - before, await problemsOf(w)]).toEqual([[to(OWNER), [null, true]], [null, false], 0, []]);
  });

  // Drift: who gets the alerts is a setting of its own. A change of it that was carried nowhere would leave Cloudflare mailing the users chosen before, and one no later run compared again would be trusted on a read that may trail its write.
  // The run that begins a day keeps the alerts too: one that read the first user alone would undo the choice once a day, on an install of either kind.
  test.each(KEYED)("with $kind, users chosen for the alerts get every alert of the install at once, the next runs confirm them with reads alone, and the run that begins a day leaves them chosen", async ({ bindings, admin, alerts }) => {
    const account = withMethods();
    account.policies.push({ id: "policy-1", name: INSTALL_OBJECTS.accessPolicy, decision: "allow", include: [{ email: { email: OWNER } }] });
    const asked: Asked[] = [];
    const worker = instance(w, cloudflareOf(account, asked));
    const calls = api(worker, await tokenOf(w, "admin"), (input, init) => ask(worker, input, init, bindings), admin);
    const { database } = await installOf(w);
    await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await dayStarted(database, w.clock.now);
    const mailed = (): unknown => account.alerts.map((alert) => [alert.name, alert.mechanisms]);
    const to = (emails: readonly string[]): unknown => alerts.map((name) => [name, { email: emails.map((id) => ({ id })) }]);
    const marks = async (): Promise<unknown> => database.readDomainCheck().then((kept) => [kept?.users_changed_at ?? null, (kept?.alerts_changed_at ?? null) !== null]);
    const chosen = ["bo@example.com", OWNER];

    await done(await calls.config.$patch({ query: {}, json: { users: [OWNER, "bo@example.com"] as Login[] } }));
    const first = mailed();
    await done(await calls.config.$patch({ query: {}, json: { alert_users: chosen as Login[] } }));
    const carried = [mailed(), await marks()];
    wait(w, 0.25);
    await sweep(worker, w, bindings);
    const confirmed = await marks();
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    await sweep(worker, w, bindings);

    expect([first, carried, confirmed]).toEqual([to([OWNER]), [to(chosen), [null, true]], [null, false]]);
    expect([mailed(), await problemsOf(w)]).toEqual([to(chosen), []]);
  });

  // Drift: without the handler, or with one that never reaches the later parts of the walk, expired sites stay live in the listing and the bucket fills with files nothing serves.
  test("an expired site reaches the trash, then leaves it with its files after trash_days, and an upload nobody finished is removed with its files", async () => {
    const worker = instance(w);
    const token = await tokenOf(w, "publisher");
    const kept = await publish(worker, token, { name: "kept" }, [page("<p>kept</p>")]);
    const brief = await publish(worker, token, { name: "brief", expires: "1h" }, [page("<p>brief</p>")]);
    const manifest = [{ path: "index.html", size: HTML.byteLength, content_type: "text/html", sha256: await sha256Of(HTML) }];
    const begun = await done<{ upload: { id: string } }>(await api(worker, token).uploads.$post({ query: {}, json: { name: "unfinished", files: manifest } }));
    await done(await sendFile(api(worker, token), begun.upload.id, { path: "index.html", body: HTML }));
    const stored = await keysUnder("");

    wait(w, 2);
    await sweep(worker, w);
    const afterExpiry = await states();

    wait(w, 8 * 24);
    await sweep(worker, w);
    const { database } = await installOf(w);
    const left = await keysUnder("");
    const activity = (await database.listAudit({ limit: 100 })).filter((entry) => entry.action === "trash" || entry.action === "delete");

    expect(stored).toHaveLength(3);
    expect(afterExpiry).toEqual({ live: 1, trash: 1 });
    expect(await states()).toEqual({ live: 1, trash: 0 });
    expect(left).toHaveLength(1);
    expect((await ask(worker, `${ADMIN}/api/sites/${kept.label}`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
    expect(activity.map((entry) => `${entry.action} ${entry.site?.id === brief.id} by ${entry.by}`)).toEqual(["delete true by sweep@poplin.invalid", "trash true by sweep@poplin.invalid"]);
    expect(await database.listUploads({ before: w.clock.now, limit: 100 })).toEqual({ uploads: [] });
  });

  // Drift: the run comes 96 times a day whether anything is due or not. One that walked every site to find the due ones, and read the settings at each step, asked more of the database the more sites an install held, for nothing.
  test("a run with nothing due asks the database six questions on an instance that runs, and two more on a day's first run, what the website said and the asking kept as done, however many sites the install holds", async () => {
    const tally = { calls: 0 };
    const worker = instance(w);
    await ask(worker, `${ADMIN}/api/whoami`, {}, countedBindings(tally));
    const install = await installOf(w);
    const file = { path: "index.html", size: HTML.byteLength, contentType: "text/html", open: () => new Blob([HTML]).stream() };
    for (let made = 0; made < 12; made += 1) await publishSite(install, { scope: "admin", holder: OWNER }, { name: `lasting-${made}`, files: [file] });
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const run = async (): Promise<number> => {
      tally.calls = 0;
      await sweep(worker, w);

      return tally.calls;
    };

    const first = await run();
    wait(w, 0.25);
    const later = [await run()];
    wait(w, 0.25);
    later.push(await run());

    expect([first, later, await states()]).toEqual([8, [6, 6], { live: 12, trash: 0 }]);
  });

  // Drift: the same run on an install that holds a key, which also confirms what a change carried to Cloudflare. A run that read the marks in a call of its own, or asked Cloudflare with no mark set, would spend a call 96 times a day for nothing;
  // one that confirms must stay at the two calls its table counts, whether it finds Cloudflare as the settings ask or writes there.
  test("on an install that holds a key, a run with no mark set asks the database the same six questions and Cloudflare nothing; a run that confirms the rules or the alerts asks two more, whether it writes or finds them standing", async () => {
    const tally = { calls: 0 };
    const account = withMethods();
    account.policies.push({ id: "policy-1", name: INSTALL_OBJECTS.accessPolicy, decision: "allow", include: [{ email: { email: OWNER } }] });
    const asked: Asked[] = [];
    const keyed = { ...countedBindings(tally), KEPT_KEY: TOKEN };
    const worker = instance(w, cloudflareOf(account, asked));
    const session = await logIn(worker, w, keyed);
    const { database } = await installOf(w);
    await database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await dayStarted(database, w.clock.now);
    // One run a quarter of an hour on: its calls to the database, and to Cloudflare.
    const run = async (): Promise<readonly [number, number]> => {
      wait(w, 0.25);
      tally.calls = 0;
      const before = asked.length;
      await sweep(worker, w, keyed);

      return [tally.calls, asked.length - before];
    };

    // The first run an install makes also keeps what the website said of the newest version.
    await run();
    const quiet = await run();
    await send(worker, `${ADMIN}/data/settings`, { texts: { outside_pages: "allowed" } }, session, keyed);
    // The rule the save wrote is gone again, as after a write that never landed.
    account.rulesets.http_request_firewall_custom?.rules.splice(0);
    const rulesWritten = await run();
    const rulesStand = await run();
    await send(worker, `${ADMIN}/data/people/add`, { login: "bo@example.com" }, session, keyed);
    account.alerts.splice(0);
    const alertsWritten = await run();
    const alertsStand = await run();

    expect([quiet, await run()]).toEqual([[6, 0], [6, 0]]);
    expect([rulesWritten, rulesStand, alertsWritten, alertsStand]).toEqual([[8, 4], [8, 2], [8, 5], [8, 3]]);
  });

  // Drift: R2 bills every listing past a month's free million writes, and the sweep lists a folder to empty it. A run that listed uncounted would have no bound; one that shared the day's bound with every publish could be kept from removing files for good.
  test("a run's listings are counted against the day; a day used up to the sweep's own share keeps the files of a removed site, and a day used up by everything else still lets the sweep remove them", async () => {
    const worker = instance(w);
    const { database } = await installOf(w);
    await publish(worker, await tokenOf(w, "publisher"), { name: "brief", expires: "1h" }, [page("<p>brief</p>")]);
    const most = (await database.readSettings())?.max_storage_writes_per_day ?? 0;
    const seen = async (): Promise<unknown> => [await states(), (await keysUnder("")).length, (await database.listLeftovers({ limit: 10 })).folders.length, (await database.readStorageWrites(dayOf(w.clock.now)))?.writes];

    wait(w, 2);
    await sweep(worker, w);
    wait(w, 8 * 24);
    await database.addStorageWrites(dayOf(w.clock.now), most + SWEEP_SPARE_WRITES);
    await sweep(worker, w);
    const usedUp = await seen();

    wait(w, 24);
    await database.addStorageWrites(dayOf(w.clock.now), most);
    await sweep(worker, w);

    expect([usedUp, await seen()]).toEqual([
      [{ live: 0, trash: 0 }, 1, 1, most + SWEEP_SPARE_WRITES],
      [{ live: 0, trash: 0 }, 0, 0, most + 1],
    ]);
  });

  // Drift: a run that failed was thrown into the provider's log of the schedule, which nobody opens, so sites stayed past their expiry with no word to the owner.
  test("a run the database fails is thrown on in fixed words, and noted as a clean-up that did not finish", async () => {
    const locked = { ...BINDINGS, DB: refusingDatabase(/sweep_place/i) };
    await ask(instance(w), `${ADMIN}/api/whoami`);

    const run = await sweep(instance(w), w, locked).then(() => "ran", String);

    expect(run).toBe("Error: poplin: the sweep failed (Error)");
    expect(await problemsOf(w)).toEqual([["sweep_failed", 1, "the table is locked"]]);
  });

  // Drift: nothing but the scheduled run ever asks which version is the newest. An entry that did not hand it the fetch, or a run that asked every time, would leave the install silent or have it ask the website 96 times a day.
  test("the runs of one day ask the website once, the API then names the newer version to a token, and the next day's first run asks again", async () => {
    const asked: string[] = [];
    const release = { version: "999.0.0", released: "2026-12-01", notes: "https://github.com/Vivswan/poplin/releases/tag/v999.0.0", schema: OWN_SCHEMA + 1 };
    const latest = {
      fetch: async (address: string): Promise<Response> => {
        asked.push(new URL(address).pathname.split("/").at(-1) ?? "");

        return Response.json(release);
      },
    };
    const token = await tokenOf(w, "publisher");
    const whoami = async (): Promise<unknown> => (await done<{ update?: unknown }>(await api(instance(w, undefined, latest), token).whoami.$get({ query: {} }))).update;
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const before = await whoami();

    for (let run = 0; run < 3; run += 1) {
      await sweep(instance(w, undefined, latest), w);
      wait(w, 0.25);
    }

    const sameDay = asked.length;
    const after = await whoami();
    wait(w, 24);
    await sweep(instance(w, undefined, latest), w);

    expect([before, sameDay, asked]).toEqual([undefined, 1, ["latest.json", "latest.json"]]);
    expect(after).toMatchObject({ newest: "999.0.0", released: "2026-12-01", notes: release.notes, database: true });
  });

  // Drift: an install has no build between a release and its running code: the scheduled run is the whole of it.
  // A run that read no key, sent the form another way than workerd does, or asked more queries than one invocation's line would leave the switch dead or fail here, where the database refuses the query past the line.
  test("with auto_update on and a kept key, the run three days after a release was first seen uploads it once inside a Free invocation, and no later run does", async () => {
    const release = await ownRelease("999.0.0");
    const tally = { calls: 0 };
    const run = async (): Promise<number> => {
      tally.calls = 0;
      await sweep(instance(w, release.cloudflare, release.latest), w, { ...freePlanBindings(tally), KEPT_KEY: OWN_KEY });

      return tally.calls;
    };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    await database.changeSettings({ auto_update: true }, { as: "person", by: OWNER, at: w.clock.now });
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;

    await run();
    wait(w, 3 * 24 - 0.25);
    await run();
    const early = release.uploads.length;
    wait(w, 0.25);
    const taking = await run();
    wait(w, 0.25);
    await run();
    wait(w, 24);
    await run();
    const started = (await database.listAudit({ limit: 100 })).filter((entry) => entry.action === "update_started").map(({ by, detail }) => ({ by, detail }));

    expect([early, taking <= INVOCATION_CALLS]).toEqual([0, true]);
    expect(release.uploads).toEqual([release.upload]);
    expect(started).toEqual([{ by: "sweep@poplin.invalid", detail: { from: OWN_VERSION, to: "999.0.0", automatic: true } }]);
    expect(await problemsOf(w)).toEqual([]);
  });

  // Drift: Cloudflare keeps no observability across an upload, and the release states its own. An update that read no setting would switch the logs back on, on an install that keeps none.
  test("with provider_logs off and a kept key, the run that begins a day switches the Worker's logs off, and the update the install takes by itself uploads with them off", async () => {
    const release = await ownRelease("999.0.0");
    const off = { enabled: false, head_sampling_rate: 1, logs: { enabled: false, invocation_logs: false } };
    const run = (): Promise<void> => sweep(instance(w, release.cloudflare, release.latest), w, { ...freePlanBindings({ calls: 0 }), KEPT_KEY: OWN_KEY });
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    await database.changeSettings({ auto_update: true, provider_logs: false }, { as: "person", by: OWNER, at: w.clock.now });
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const made = release.observability();

    await run();
    const stated = release.observability();
    wait(w, 3 * 24);
    await run();

    expect([made, stated, release.uploads, release.observability()]).toEqual([release.upload.observability, off, [{ ...release.upload, observability: off }], off]);
  });

  // Drift: a login nobody allowed or collected leaves the table by the sweep alone; a run that never reached the end of the walk would keep every one for good.
  test("a login that ran out is removed by the run that ends the walk, and one still waiting stays", async () => {
    const worker = instance(w);
    await ask(worker, `${ADMIN}/api/whoami`);
    const begin = async (): Promise<string> => (await done<{ code: string }>(await api(worker, null).logins.$post({ query: {}, json: { scope: "publisher", computer: "laptop" } }))).code;
    const { database } = await installOf(w);
    const stored = async (shown: string): Promise<boolean> => {
      const code = parseUserCode(shown);

      return code !== undefined && (await database.findComputerLogin(code)) !== undefined;
    };
    const old = await begin();

    wait(w, 1);
    const waiting = await begin();
    await sweep(worker, w);

    expect([await stored(old), await stored(waiting)]).toEqual([false, true]);
  });

  // Drift: a site's row can go while its files stay, when the removal is cut off; nothing but the scheduled run ever comes back for them, and it must do so inside its budget.
  // A person may also have written into the site's folder past the store, a console's folder marker or a badly joined path: the folder is the install's, so those go with it.
  test("files a removed site left in the bucket, and the keys written into its folder past the store, are gone after the next scheduled runs, each inside its call budget, and the files of other sites stay", async () => {
    const tally = { calls: 0 };
    const token = await tokenOf(w, "publisher");
    await publish(instance(w), token, { name: "kept" }, [page("<p>kept</p>")]);
    const cut = await publish(instance(w), token, { name: "cut-off" }, [page("<p>cut off</p>")]);
    const { database } = await installOf(w);
    const row = (await database.listSites({ trash: false, limit: 10 })).sites.find((site) => site.id === cut.id);
    if (row === undefined) throw new Error("the test's site is not there");

    await database.deleteSite(row.id, { as: "person", by: OWNER, at: w.clock.now });
    await BINDINGS.SITES.put(`${row.folder}/v1/`, new Uint8Array(0));
    await BINDINGS.SITES.put(`${row.folder}/v1//stray.txt`, "stray");
    const before = [(await keysUnder("")).length, (await database.listLeftovers({ limit: 10 })).folders.length];
    const runs: number[] = [];

    for (let run = 0; run < 4; run += 1) {
      wait(w, 0.25);
      tally.calls = 0;
      await sweep(instance(w), w, freePlanBindings(tally));
      runs.push(tally.calls);
    }

    expect(before).toEqual([4, 1]);
    expect([(await keysUnder("")).length, await database.listLeftovers({ limit: 10 }), await states()]).toEqual([1, { folders: [] }, { live: 1, trash: 0 }]);
    expect([Math.min(...runs) > 0, Math.max(...runs) <= INVOCATION_CALLS]).toEqual([true, true]);
  });

  // Drift: a run starts a step only while the most a step can cost still fits; a step that cost more than the run allows for would pass the invocation's budget unseen.
  test("a run whose first step is as costly as a step gets, five sat-out sites that each take a whole removal, stays inside one invocation's calls", async () => {
    const tally = { calls: 0 };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    const files = Array.from({ length: WHOLE_REMOVAL }, (_, at) => ({ path: at === 0 ? "index.html" : `page-${at}.html`, size: HTML.byteLength, contentType: "text/html", open: () => new Blob([HTML]).stream() }));

    for (let made = 0; made < 5; made += 1) {
      const site = await publishSite(install, { scope: "admin", holder: OWNER }, { name: `large-${made}`, files });
      if (!site.ok) throw new Error(`the test's site was refused: ${site.code}`);

      await install.database.trashSite(site.site.id, { as: "person", by: OWNER, at: w.clock.now });
    }

    wait(w, 8 * 24);
    const counted = freePlanBindings(tally);
    await sweep(instance(w), w, { ...counted, SITES: shortPages(counted.SITES) });

    expect([await states(), (await keysUnder("")).length]).toEqual([{ live: 0, trash: 0 }, 0]);
    expect(tally.calls).toBeGreaterThanOrEqual(MOST_STEP_CALLS);
    expect(tally.calls).toBeLessThanOrEqual(INVOCATION_CALLS);
  });

  // Drift: a bucket behind `fetch` declares 40 calls a run, where a binding declares 290. A run that fitted a step by the database's calls and the bucket's added together never stepped under 40, and the trash was never emptied there.
  // The run is a day's first, so it also asks the website once: a step that took the whole 40 would not fit beside that one call. The budget is read from the store itself, so a figure that moves there moves here.
  test("a run over a store that declares the budget of a bucket behind fetch, as the S3 store declares it, still takes a step and empties five sat-out sites, its bucket calls and the website's together inside that budget", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await fiveSatOut(install, w);
    const { outside, asking, calls, run } = behindFetch(install.store);

    await runSweep({ ...install, store: outside }, asking, keylessRunning(false));

    expect([await states(), (await keysUnder("")).length, calls, calls.bucket + calls.web <= run]).toEqual([{ live: 0, trash: 0 }, 0, { bucket: 30, web: 1 }, true]);
  });

  // Drift: the login's repair is taken as declared, 21, whatever the repair sent: a run that counted the requests sent alone would size its step on a pool it had promised away.
  // And a whole step of five removals never fitted the 40 beside it, so the trash was never emptied while a repair was pending; the step is sized to what is left instead.
  test("a run under the outside pool, a bucket behind fetch as the S3 store declares it, with the login's repair taken, takes a step sized to what the 40 have left: three of five sat-out sites", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await fiveSatOut(install, w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { outside, asking, calls, run } = behindFetch(install.store);
    const repair = async (): Promise<{ wrote: never[]; users: false; calls: 0; refusal: undefined }> => ({ wrote: [], users: false, calls: 0, refusal: undefined });
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair } };

    await runSweep({ ...install, store: outside }, asking, running);

    // The asking's 1 and the repair's 21 leave 18: three removals of 6.
    expect([await states(), (await keysUnder("")).length, calls, calls.bucket + calls.web <= run]).toEqual([{ live: 0, trash: 2 }, 6, { bucket: 18, web: 1 }, true]);
  });

  // Drift: the login's repair and the users' carry after it are taken as declared, 21 and 16, whatever the repair sent: with 2 of the 40 left no removal fits, and a run that sized its step on the requests sent alone
  // would have sent past the 40; the run after, with nothing of the day's left to do, empties the trash.
  test("a run under the outside pool, a bucket behind fetch as the S3 store declares it, with the login's repair and the users' carry after it taken, has no room for a removal and leaves the trash to the run after", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await fiveSatOut(install, w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { outside, asking, calls, run } = behindFetch(install.store);
    const repair = async (): Promise<{ wrote: string[]; users: true; calls: 0; refusal: undefined }> => ({ wrote: [INSTALL_OBJECTS.accessPolicy], users: true, calls: 0, refusal: undefined });
    const push = async (): Promise<{ readonly ok: true; readonly stood: true }> => ({ ok: true, stood: true });
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair }, follow: { where: "Cloudflare", holdsKey: () => true, push } };

    await runSweep({ ...install, store: outside }, asking, running);
    const first = [await states(), { ...calls }];
    wait(w, 0.25);
    await runSweep({ ...install, store: outside }, asking, running);

    // The asking's 1, the repair's 21, and the carry's 16 leave 2: no removal of 6 fits; the run after removes all five in 30.
    expect([first, await states(), calls, calls.bucket + calls.web <= run]).toEqual([[{ live: 0, trash: 5 }, { bucket: 0, web: 1 }], { live: 0, trash: 0 }, { bucket: 30, web: 1 }, true]);
  });

  // Drift: a database reached by fetch makes an outside call of every batch, which a bucket reached by fetch and the website share under the 50 of one invocation. A run that charged the database's calls to no pool
  // took a step of five removals beside them, and such a run on an install with pending uploads of thousands of files made 56 outside calls.
  // The sizing, by the run's table: the start, the day's answer, and the asking kept as done are 3 queries and the website 1 request; the walk's first step, over the expired sites, lists none for 1 query; at the trash, 4 queries so far,
  // the step's 12 and the closing 2 leave 40 - 4 - 1 - 14 = 21 for the bucket, three removals of 6; the step's listing, removal, first write taken, and folders forgotten are 4 queries, so 18 bucket calls and 8 queries
  // leave 40 - 8 - 1 - 18 - 14 < 6, no removal more, and the run ends with the meter settled and the place kept: 10 queries.
  test("a run under the outside pool for both, a bucket and a database reached by fetch, takes a step sized to what the 40 have left beside its own queries: three of five sat-out sites, every call of the run inside the 40", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await fiveSatOut(install, w);
    const { outside, asking, calls, run } = behindFetch(install.store);
    const { database, calls: queries } = await behindFetchDatabase(w);

    await runSweep({ ...install, database, store: outside }, asking, keylessRunning(false));

    expect([await states(), (await keysUnder("")).length, calls, queries, queries.database + calls.bucket + calls.web <= run]).toEqual([{ live: 0, trash: 2 }, 6, { bucket: 18, web: 1 }, { database: 10 }, true]);
  });

  // Drift: a database reached by fetch beside the bucket poplin made drew on the host's pool with the bucket, which had 290 left, so a day's first run whose repair had sent 31 requests still took a whole step of a dozen queries more,
  // and the run's requests passed the 50 one invocation may send. The database's queries and the web's requests share the outside's 40 whatever the bucket draws on: the start's query, the asking's 2 and 1 request,
  // the release's 6 queries and 12 requests, and the login's 4 and 21 are 47 as the run's header adds them, 44 with the three queries the release made, so the repair waits for the run after, and the logs' 3 and 6 run;
  // the kept starts say which ran. On D1 the queries draw on the host's pool,
  // and the first run does all three.
  test("on a database reached by fetch beside the bucket poplin made, the day's first run that takes a release leaves the login's repair for the run after and states the logs, as the kept starts say; on D1 one run does all", async () => {
    const release = await ownRelease("999.0.0");
    const server = fakeLibsqlOverD1(BINDINGS.DB, OWN_TOKEN);
    const outside = { requests: 0 };
    const asked: Asked[] = [];
    const accountSide = cloudflareOf(withMethods(), asked);
    // The login, the alerts, and the Worker's variable are the account's to answer; the release's reads and its upload are the stand-in's.
    const cloudflare: ReturnType<typeof cloudflareOf> = async (input, init) => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);

      return ["/access/", "/identity_providers", "/alerting/", "/script-settings"].some((part) => pathname.includes(part)) ? accountSide(request) : release.cloudflare(request);
    };
    const counting = <Given extends unknown[]>(send: (...given: Given) => Promise<Response>): ((...given: Given) => Promise<Response>) => {
      return (...given) => {
        if (!(typeof given[0] === "string" && given[0].startsWith("data:"))) outside.requests += 1;

        return send(...given);
      };
    };
    const own = { ...BINDINGS, DB: undefined, DATABASE: { url: "https://my-database-example.turso.io" }, DATABASE_TOKEN: OWN_TOKEN, KEPT_KEY: OWN_KEY } as unknown as Bindings;
    const keyed = { ...BINDINGS, KEPT_KEY: OWN_KEY };
    const instanceOn = (ownDatabase: boolean): ReturnType<typeof instance> =>
      instance(w, counting(cloudflare), { ...release.latest, fetch: counting(release.latest.fetch) }, undefined, ownDatabase ? counting((request: Request) => server.fetch(request)) : undefined);
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    await database.changeSettings({ auto_update: true }, { as: "person", by: OWNER, at: w.clock.now });
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const run = async (ownDatabase: boolean): Promise<readonly [requests: number, kept: Record<string, number>, uploads: number]> => {
      outside.requests = 0;
      await sweep(instanceOn(ownDatabase), w, ownDatabase ? own : keyed);

      // The three pieces a day wants: the users carried after a repair and the rules after the update find their room in runs of their own, outside this test's claim.
      return [outside.requests, Object.fromEntries([...(await database.readSweepStart()).pieces].filter(([name]) => ["update", "login", "logs"].includes(name))), release.uploads.length];
    };
    const dayOf = (): number => w.clock.now - (w.clock.now % DAY_MS);

    // The run that learns of the release, on the database reached by fetch; three days on, the day's first run takes it.
    const learned = await run(true);
    const day0 = dayOf();
    wait(w, 3 * 24);
    const first = await run(true);
    const day3 = dayOf();
    wait(w, 0.25);
    const second = await run(true);
    wait(w, 0.25);
    const third = await run(true);
    wait(w, 24);
    const nextDay = await run(false);
    const day4 = dayOf();

    expect([learned[1], learned[2], first[1], first[2]]).toEqual([{ update: day0, login: day0, logs: day0 }, 0, { update: day3, login: day0, logs: day3 }, 1]);
    expect([second[1], second[2], third[1], nextDay[1], nextDay[2]]).toEqual([{ update: day3, login: day3, logs: day3 }, 1, { update: day3, login: day3, logs: day3 }, { update: day4, login: day4, logs: day4 }, 1]);
    expect([learned[0], first[0], second[0], third[0]].every((requests) => requests <= POOL_CALLS.outside)).toBe(true);
  });

  // Drift: the guard rules written anew after an update cost seven queries where the settings change during the first write and the second write is refused: the change set to wait, two claims, two settlements, the problem
  // noted, and the piece kept. Declared as six, the piece was admitted on a database reached by fetch with 22 calls taken, and the run ended at 41.
  test("the rules written anew after an update, with the settings changed during the first write and the second refused, cost the run the seven queries they declare, and note the problem", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await install.database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    const { asking } = behindFetch(install.store);
    const { database, calls: queries } = await behindFetchDatabase(w);
    const pushed: string[] = [];
    const rules = {
      holdsKey: () => true,
      push: async (settings: RuleSettings): Promise<{ readonly ok: true; readonly rules: "written" } | { readonly ok: false; readonly refusal: "lacks_right" }> => {
        pushed.push(settings.outside_pages);
        if (pushed.length > 1) return { ok: false, refusal: "lacks_right" };

        // The settings change while the first write is under way, by a request of another instance: no query of this run.
        await install.database.changeSettings({ outside_pages: "allowed" }, { as: "person", by: OWNER, at: w.clock.now });

        return { ok: true, rules: "written" };
      },
    };
    const running = { ...keylessRunning(false), updatedAt: w.clock.now - 60_000, rules };

    await runSweep({ ...install, database }, asking, running);

    // The start's 1, the asking's 2, the rules' 7, and the walk's 5 with nothing due.
    expect([pushed, queries.database, await problemsOf(w)]).toEqual([["blocked", "allowed"], 15, [["rules_not_carried", 1, null]]]);
  });

  // Drift: a repair lists the account's applications and policies, which Cloudflare pages by the account's size, and the SDK sends a failed request again: no count knows them ahead.
  // A repair that went on would pass the outside's 50 on a large account and die mid-way with the run; one that stopped silently would leave the login half made with nobody told.
  test("a repair whose lists run to more pages than its count allows stops before the request that would pass it, says no_room, and has written nothing", async () => {
    const sent: string[] = [];
    const paging = async (input: string | URL | Request): Promise<Response> => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push(url.pathname);
      const page = Number(url.searchParams.get("page") ?? "1");
      // The methods fit one page, and a second asked for is empty; the policies run to fifty pages of one unrelated policy each.
      if (url.pathname.endsWith("/identity_providers")) {
        const methods = page === 1 ? [{ id: "code-1", name: "One-time PIN", type: "onetimepin", config: {} }] : [];

        return Response.json({ success: true, errors: [], messages: [], result: methods, result_info: { page, per_page: 20, total_pages: 1, count: methods.length, total_count: 1 } });
      }

      const info = { page, per_page: 1, total_pages: 50, count: 1, total_count: 50 };

      return Response.json({ success: true, errors: [], messages: [], result: [{ id: `other-${page}`, name: "other", decision: "allow", include: [] }], result_info: info });
    };
    const repair = createLoginRepair({ connection: { key: "example-key", fetch: paging } }, { accountId: ACCOUNT, script: "poplin", adminHost: LAYOUT.adminHostname, privateSites: "p" });

    const repaired = await repair.repair([OWNER as Login]);
    const policyPages = sent.filter((path) => path.endsWith("/access/policies")).length;

    expect([repaired.refusal, repaired.calls, repaired.wrote, sent.length, policyPages >= 10]).toEqual(["no_room", REPAIR_CALLS, [], REPAIR_CALLS, true]);
  });

  // Drift: the carry of the users lists the account's policies, which Cloudflare pages by the account's size; a carry that went on would spend what the run took for it many times over, as the repair would.
  test("a carry of the users whose policies list runs to more pages than a try's count allows stops at the count and answers no_room, which is noted and leaves the change pending", async () => {
    const sent: string[] = [];
    const paging = async (input: string | URL | Request): Promise<Response> => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push(url.pathname);
      const page = Number(url.searchParams.get("page") ?? "1");

      return Response.json({ success: true, errors: [], messages: [], result: [{ id: `other-${page}`, name: "other", decision: "allow", include: [] }], result_info: { page, per_page: 1, total_pages: 50, count: 1, total_count: 50 } });
    };
    const follow = createUsersFollow({ connection: { key: "example-key", fetch: paging } }, ACCOUNT, [], "run");

    const pushed = await follow.push([OWNER as Login], []);

    expect([pushed, sent.length]).toEqual([{ ok: false, refusal: "no_room" }, PUSH_CALLS]);
  });

  // Drift: a repair that sent its count of requests before it was through, tried again on every run of the day, spent its 16 on each and left the walk's smallest step no room: the trash was never emptied on such an account.
  // One kept done with no problem would leave the login half made with nobody told.
  test("a run whose login's repair stopped for room notes the cause and keeps the day's repair done, the runs after it step without repairing, and the next day's first run repairs again", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await fiveSatOut(install, w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const repairs: number[] = [];
    const repair = async (): Promise<{ wrote: never[]; users: false; calls: number; refusal: "no_room" }> => {
      repairs.push(w.clock.now);

      return { wrote: [], users: false, calls: REPAIR_CALLS, refusal: "no_room" };
    };
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair } };
    const { outside, asking, calls } = behindFetch(install.store);
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep({ ...install, store: outside }, asking, running);
    const first = [repairs.length, await kept(), await problemsOf(w), calls.bucket];
    wait(w, 0.25);
    await runSweep({ ...install, store: outside }, asking, running);
    wait(w, 0.25);
    await runSweep({ ...install, store: outside }, asking, running);
    const sameDay = [repairs.length, await states(), (await keysUnder("")).length];
    wait(w, 23.5);
    await runSweep({ ...install, store: outside }, asking, running);

    // The asking's 1 and the repair's 21 leave the bucket behind fetch 18 on the first run: three removals of 6; the two runs after remove the rest with no repair before them.
    expect(first).toEqual([1, ["login", "update"], [["login_not_repaired", 1, "no_room: the account's Access lists run past the requests one run has"]], 18]);
    expect([sameDay, repairs.length]).toEqual([[1, { live: 0, trash: 0 }, 0], 2]);
  });

  // Drift: the users carried anew after a repair make five queries at the most, two claims, two settlements, and a problem noted, and the piece is kept in one more: declared as five, the piece passed the pool by one
  // on a database reached by fetch where the first try read users that changed meanwhile and the second was refused.
  test("the users carried anew as a piece, with the users changed during the first try and the second refused, cost the run the six queries the piece declares, and note the problem", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { asking } = behindFetch(install.store);
    const { database, calls: queries } = await behindFetchDatabase(w);
    const pushes: string[][] = [];
    const repair = async (): Promise<{ wrote: string[]; users: true; calls: number; refusal: undefined }> => ({ wrote: [INSTALL_OBJECTS.accessPolicy], users: true, calls: REPAIR_CALLS, refusal: undefined });
    const push = async (users: readonly Login[]): Promise<{ readonly ok: true; readonly stood: false } | { readonly ok: false; readonly refusal: "lacks_right" }> => {
      pushes.push([...users]);
      if (pushes.length > 1) return { ok: false, refusal: "lacks_right" };

      // The users change while the first try is under way, by a request of another instance: no query of this run.
      await install.database.addLogin("bo@example.com" as Login, { as: "person", by: OWNER, at: w.clock.now });

      return { ok: true, stood: false };
    };
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair }, follow: { where: "Cloudflare", holdsKey: () => true, push } };

    // The first run repairs and has no room for the carry; the second does the carry alone: the start's 1, the piece's 6, and the walk's 5 with nothing due.
    await runSweep({ ...install, database }, asking, running);
    wait(w, 0.25);
    Object.assign(queries, { database: 0 });
    await runSweep({ ...install, database }, asking, running);

    expect([pushes.map((users) => users.length), queries.database, await problemsOf(w)]).toEqual([[1, 2], 12, [["users_not_carried", 1, null]]]);
  });

  // Drift: a carry deferred after the repair wrote the policy, done as its piece, was admitted a second time by the run's carry of what waits, which read the domain's marks as the run's start found them:
  // two carries spent 24 requests on a database reached by fetch, and the walk's smallest step found no room.
  test("a deferred carry of the users, on an install whose domain already holds a pending mark, is carried once by the run that has room for it, and that run still steps", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await install.database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await install.database.settleUsers({ users: null, since: 0 }, w.clock.now);
    await fiveSatOut(install, w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    // The day's pieces are done, and a repair wrote the policy on a run with no room to carry after it: the piece alone is due, on a pool with nothing taken.
    await dayStarted(install.database, w.clock.now);
    await install.database.keepStartPiece("policy-written", w.clock.now);
    const { asking } = behindFetch(install.store);
    const pushes: number[] = [];
    const push = async (): Promise<{ readonly ok: true; readonly stood: true }> => {
      pushes.push(w.clock.now);

      return { ok: true, stood: true };
    };
    const running = { ...keylessRunning(true), follow: { where: "Cloudflare", holdsKey: () => true, push } };

    await runSweep(install, asking, running);

    // The piece's 16 and a second carry's 16 would both fit the 40: only the run's word that the piece ran keeps the carry of what waits from making a second; the bucket poplin made pays the removals.
    expect([pushes.length, await states()]).toEqual([1, { live: 0, trash: 0 }]);
  });

  // Drift: a user added while the day's repair wrote the policy is carried anew after it; a carry the run had no room for was remembered by nothing on an install that keeps no run of its domain, so two stored users
  // met one in the policy until the next day, with no problem noted.
  test("the users' carry a run had no room for after the repair wrote their policy is carried by the next run, on an install that keeps no run of its domain, under a database reached by fetch", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { asking } = behindFetch(install.store);
    const { database } = await behindFetchDatabase(w);
    const pushes: number[] = [];
    const repair = async (): Promise<{ wrote: string[]; users: true; calls: number; refusal: undefined }> => ({ wrote: [INSTALL_OBJECTS.accessPolicy], users: true, calls: REPAIR_CALLS, refusal: undefined });
    const push = async (): Promise<{ readonly ok: true; readonly stood: true }> => {
      pushes.push(w.clock.now);

      return { ok: true, stood: true };
    };
    const follow = { where: "Cloudflare", holdsKey: () => true, push };
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair }, follow };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    // The start's 1, the asking's 2 and 1, and the login's 4 and 21 leave the piece's 6 and 16 no room: 51.
    await runSweep({ ...install, database }, asking, running);
    const first = [pushes.length, await kept()];
    wait(w, 0.25);
    await runSweep({ ...install, database }, asking, running);
    const second = [pushes.length, await kept()];
    wait(w, 0.25);
    await runSweep({ ...install, database }, asking, running);

    expect([first, second, pushes.length]).toEqual([[0, ["login", "policy-written", "update"]], [1, ["login", "policy-written", "update", "users"]], 1]);
  });

  // Drift: a repair Cloudflare did not answer was kept as done for the day, so the login stayed as it was until the next day's run, with nothing noted and nobody told.
  test("a repair Cloudflare does not answer leaves the login due and notes nothing: the next run puts the login back and keeps the piece", async () => {
    const account = withMethods();
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const kept = async (): Promise<string[]> => [...(await database.readSweepStart()).pieces.keys()].sort();
    // The repair's first request, the login methods listed, is answered busy three times: the SDK gives the call up.
    const methods = (method: string, path: string): boolean => method === "GET" && path.endsWith("/identity_providers");
    const down = instance(w, busyOnce(cloudflareOf(account, asked), [methods, methods, methods]));

    await sweep(down, w, keyed);
    const first = [await kept(), account.applications.length, asked.filter((entry) => entry.method !== "GET").length, await problemsOf(w)];
    wait(w, 0.25);
    await sweep(instance(w, cloudflareOf(account, asked)), w, keyed);

    expect(first).toEqual([["logs", "update"], 0, 0, []]);
    expect([await kept(), account.applications.map((application) => application.name).sort()]).toEqual([
      ["login", "logs", "policy-written", "update", "users"],
      [INSTALL_OBJECTS.accessApplication, INSTALL_OBJECTS.accessOpenApplication],
    ]);
  });

  // Drift: a carry of the users Cloudflare did not answer, done as the piece after the repair wrote their policy, was kept as done on an install that keeps no run of its domain: the users stood as the repair wrote them until the next repair.
  test("the users carried anew after a repair, when Cloudflare does not answer the try, stay due and are carried by the next run, on an install that keeps no run of its domain", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { asking } = behindFetch(install.store);
    const pushes: number[] = [];
    const repair = async (): Promise<{ wrote: string[]; users: true; calls: number; refusal: undefined }> => ({ wrote: [INSTALL_OBJECTS.accessPolicy], users: true, calls: REPAIR_CALLS, refusal: undefined });
    const push = async (): Promise<{ readonly ok: true; readonly stood: true } | { readonly ok: false; readonly refusal: "unreachable" }> => {
      pushes.push(w.clock.now);

      return pushes.length === 1 ? { ok: false, refusal: "unreachable" } : { ok: true, stood: true };
    };
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair }, follow: { where: "Cloudflare", holdsKey: () => true, push } };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep(install, asking, running);
    const first = [pushes.length, await kept()];
    wait(w, 0.25);
    await runSweep(install, asking, running);

    // The piece remembers the change the install's domain does not: the try nothing answered notes nothing, and the next run carries.
    expect([first, pushes.length, await kept(), await problemsOf(w)]).toEqual([[1, ["login", "policy-written", "update"]], 2, ["login", "policy-written", "update", "users"], []]);
  });

  // Drift: the guard rules written anew after an update, when Cloudflare did not answer, were kept as done: a rule the new version wants stayed unmade until a person changed a setting or pressed Repair.
  test("the guard rules written anew after an update, when Cloudflare does not answer the try, stay due and are written by the next run", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await dayStarted(install.database, w.clock.now);
    const { asking } = behindFetch(install.store);
    const pushes: number[] = [];
    const push = async (): Promise<{ readonly ok: true; readonly rules: "written" } | { readonly ok: false; readonly refusal: "unreachable" }> => {
      pushes.push(w.clock.now);

      return pushes.length === 1 ? { ok: false, refusal: "unreachable" } : { ok: true, rules: "written" };
    };
    const running = { ...keylessRunning(false), updatedAt: w.clock.now - 60_000, rules: { holdsKey: () => true, push } };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep(install, asking, running);
    const first = [pushes.length, await kept()];
    wait(w, 0.25);
    await runSweep(install, asking, running);

    // The piece remembers the change the install's domain does not: the try nothing answered notes nothing, and the next run writes.
    expect([first, pushes.length, await kept(), await problemsOf(w)]).toEqual([[1, ["login", "logs", "update"]], 2, ["login", "logs", "rules", "update"], []]);
  });

  // Drift: a keeping of the alerts that stopped at its count after the repair wrote the login was read as no answer and dropped: the alert left unmade was reported nowhere, and the day's repair was kept as done over it.
  test("a keeping of the alerts that stops at its count after the repair notes the cause and stops the login for the day: the next day's first run reads the login standing, keeps the alert that was missing, and ends the problem", async () => {
    const account = withMethods();
    account.policies.push({ id: "policy-1", name: INSTALL_OBJECTS.accessPolicy, decision: "allow", include: [{ email: { email: OWNER } }] });
    const asked: Asked[] = [];
    const keyed = { ...BINDINGS, KEPT_KEY: TOKEN };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const { database } = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const kept = async (): Promise<string[]> => [...(await database.readSweepStart()).pieces.keys()].sort();
    const alerts = (): unknown[] => account.alerts.map((alert) => alert.name);
    // The account's alerts listed and the first alert made are each answered busy once: the list read again and the alert sent again fill the keeping's count, and the second alert is past it.
    const list = (method: string, path: string): boolean => method === "GET" && path.endsWith("/alerting/v3/policies");
    const making = (method: string, path: string): boolean => method === "POST" && path.endsWith("/alerting/v3/policies");
    const busy = instance(w, busyOnce(cloudflareOf(account, asked), [list, making]));

    await sweep(busy, w, keyed);
    const first = [await kept(), alerts(), await problemsOf(w)];
    wait(w, 24);
    await sweep(instance(w, cloudflareOf(account, asked)), w, keyed);

    expect(first).toEqual([["login-stopped", "logs", "update"], [BUDGET_ALERT.name], [["login_not_repaired", 1, "no_room: the account's alerts run past the requests one run has"]]]);
    expect([await kept(), alerts(), await problemsOf(w)]).toEqual([["login", "login-stopped", "logs", "update"], ALERTS, []]);
  });

  // Drift: a carry whose list changed again while it was written answered no refusal and was kept as done: on an install that keeps no run of its domain, the newest users were never carried.
  test("the users carried anew as a piece, with the users changing during both tries, stay due with nothing noted, and the next run carries the newest list", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { asking } = behindFetch(install.store);
    const pushes: string[][] = [];
    const repair = async (): Promise<{ wrote: string[]; users: true; calls: number; refusal: undefined }> => ({ wrote: [INSTALL_OBJECTS.accessPolicy], users: true, calls: REPAIR_CALLS, refusal: undefined });
    const push = async (users: readonly Login[]): Promise<{ readonly ok: true; readonly stood: false }> => {
      pushes.push([...users]);
      // The users change while each of the first two tries is under way, by a request of another instance.
      if (pushes.length <= 2) await install.database.addLogin(`user-${pushes.length}@example.com` as Login, { as: "person", by: OWNER, at: w.clock.now });

      return { ok: true, stood: false };
    };
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair }, follow: { where: "Cloudflare", holdsKey: () => true, push } };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep(install, asking, running);
    const first = [pushes.map((users) => users.length), await kept(), await problemsOf(w)];
    wait(w, 0.25);
    await runSweep(install, asking, running);

    expect([first, pushes.map((users) => users.length), await kept(), await problemsOf(w)]).toEqual([
      [[1, 2], ["login", "policy-written", "update"], []],
      [1, 2, 3],
      ["login", "policy-written", "update", "users"],
      [],
    ]);
  });

  // Drift: a carry of what waits that stopped at its count on every run, on an account past the stated sizes, reserved its requests each run: on a bucket and a database reached by fetch the steps had none left,
  // and the trash was never emptied.
  test("a carry of the users that stops at its count is noted and made by no later run of the day, which leaves the steps their room; the next day's first run tries again", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await install.database.keepDomainCheck({ ran_at: w.clock.now, by: OWNER, run: "repair", pieces: [] }, {});
    await install.database.settleUsers({ users: null, since: 0 }, w.clock.now);
    await fiveSatOut(install, w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    await dayStarted(install.database, w.clock.now);
    const { outside, asking } = behindFetch(install.store);
    const { database } = await behindFetchDatabase(w);
    const pushes: number[] = [];
    const push = async (): Promise<{ readonly ok: false; readonly refusal: "no_room" }> => {
      pushes.push(w.clock.now);

      return { ok: false, refusal: "no_room" };
    };
    const running = { ...keylessRunning(true), follow: { where: "Cloudflare", holdsKey: () => true, push } };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep({ ...install, database, store: outside }, asking, running);
    const first = [pushes.length, await states(), await kept(), await problemsOf(w)];
    wait(w, 0.25);
    await runSweep({ ...install, database, store: outside }, asking, running);
    const second = [pushes.length, await states()];
    wait(w, 24);
    await runSweep({ ...install, database, store: outside }, asking, running);
    const nextDay = pushes.length;
    wait(w, 0.25);
    await runSweep({ ...install, database, store: outside }, asking, running);

    // The first run: the start's 1, the carry's 4 queries made and 16 taken, and the step's 14 leave the bucket behind fetch 5, no removal of 6; the run after, with the carry stopped for the day, removes four.
    // The next day's first run has no room for the carry beside the asking and the login's repair on a database reached by fetch, 51 of the 40; the run after it carries.
    expect([first, second, nextDay, pushes.length]).toEqual([
      [1, { live: 0, trash: 5 }, ["login", "logs", "update", "users-stopped"], [["users_not_carried", 1, null]]],
      [1, { live: 0, trash: 1 }],
      1,
      2,
    ]);
  });

  // Drift: the guard rules written anew after an update, stopped at their count, were kept as done: on an install that keeps no run of its domain nothing carried them again, and the rule the update added waited for a person.
  test("the guard rules written anew after an update, stopped at their count, wait: no later run of the day tries them, and the next day's first run writes them", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    await dayStarted(install.database, w.clock.now);
    const { asking } = behindFetch(install.store);
    const pushes: number[] = [];
    const push = async (): Promise<{ readonly ok: true; readonly rules: "written" } | { readonly ok: false; readonly refusal: "no_room" }> => {
      pushes.push(w.clock.now);

      return pushes.length === 1 ? { ok: false, refusal: "no_room" } : { ok: true, rules: "written" };
    };
    const running = { ...keylessRunning(false), updatedAt: w.clock.now - 60_000, rules: { holdsKey: () => true, push } };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep(install, asking, running);
    const first = [pushes.length, await kept(), await problemsOf(w)];
    wait(w, 0.25);
    await runSweep(install, asking, running);
    const second = pushes.length;
    wait(w, 24);
    await runSweep(install, asking, running);

    expect([first, second, pushes.length, await kept()]).toEqual([
      [1, ["login", "logs", "rules-stopped", "update"], [["rules_not_carried", 1, null]]],
      1,
      2,
      ["login", "logs", "rules", "rules-stopped", "update"],
    ]);
  });

  // Drift: a stating of the logs that sent its count was read as no answer: the run tried it again on every run of the day, six requests each, and noted nothing.
  test("a stating of the logs that stops at its count is noted, kept stopped for the day, and tried again by the next day's first run", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    await install.database.keepStartPiece("update", w.clock.now);
    const { asking } = behindFetch(install.store);
    const pushes: number[] = [];
    const push = async (): Promise<{ readonly ok: true } | { readonly ok: false; readonly refusal: "no_room" }> => {
      pushes.push(w.clock.now);

      return pushes.length === 1 ? { ok: false, refusal: "no_room" } : { ok: true };
    };
    const running = { ...keylessRunning(false), dailyLogs: { holdsKey: () => true, push } };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep(install, asking, running);
    const first = [pushes.length, await kept(), await problemsOf(w)];
    wait(w, 0.25);
    await runSweep(install, asking, running);
    const second = pushes.length;
    wait(w, 24);
    await runSweep(install, asking, running);

    expect([first, second, pushes.length, await kept()]).toEqual([
      [1, ["logs-stopped", "update"], [["logs_not_stated", 1, "no_room: the Worker's settings ran past the requests one run has"]]],
      1,
      2,
      ["logs", "logs-stopped", "update"],
    ]);
  });

  // Drift: a keeping of the alerts that stopped at its count after a standing login left the login piece due: every run of the day took its 21 for it again, and on a bucket and a database reached by fetch
  // the steps had no room, so the trash was never emptied.
  test("a keeping of the alerts that stops at its count after a standing login is kept stopped for the day: the next run spends nothing on the login and removes sites, and the next day's first run keeps the alerts again", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    await fiveSatOut(install, w);
    w.clock.now = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    const { outside, asking } = behindFetch(install.store);
    const { database } = await behindFetchDatabase(w);
    const answered: string[] = [];
    // The account's alerts answered busy twice and then as an account with none, and the first alert's making answered busy: four requests, the keeping's count, so the making sent again and the second alert are past it.
    const cloudflare = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      if (!new URL(request.url).pathname.endsWith("/alerting/v3/policies")) return refusal(404, 7003, "no route");

      answered.push(request.method);
      const sent = answered.filter((method) => method === request.method).length;
      if ((request.method === "GET" && sent <= 2) || (request.method === "POST" && sent === 1)) return refusal(503, 1, "Service unavailable", { "retry-after-ms": "1" });

      const none = { success: true, errors: [], messages: [], result: [], result_info: { page: 1, per_page: 20, total_pages: 1, count: 0, total_count: 0 } };

      return Response.json(request.method === "GET" ? none : { success: true, errors: [], messages: [], result: { id: `made-${answered.length}` } });
    };
    const key = { connection: { key: "example-key", fetch: cloudflare } };
    const repair = async (): Promise<{ wrote: never[]; users: false; calls: number; refusal: undefined }> => ({ wrote: [], users: false, calls: 10, refusal: undefined });
    const keepings: number[] = [];
    const keeping = (emails: readonly string[]): ReturnType<typeof keepAlerts> => {
      keepings.push(w.clock.now);

      return keepAlerts(key, ACCOUNT, [BUDGET_ALERT, CERTIFICATE_ALERT], emails, "run");
    };
    const running = { ...keylessRunning(true), login: { holdsKey: () => true, repair }, keepAlerts: keeping };
    const kept = async (): Promise<string[]> => [...(await install.database.readSweepStart()).pieces.keys()].sort();

    await runSweep({ ...install, database, store: outside }, asking, running);
    const first = [keepings.length, answered.join(" "), await states(), await kept(), await problemsOf(w)];
    wait(w, 0.25);
    await runSweep({ ...install, database, store: outside }, asking, running);
    const second = [keepings.length, await states()];
    wait(w, 24);
    await runSweep({ ...install, database, store: outside }, asking, running);

    // The first run: the start's 1, the asking's 2 and 1, and the login's 4 and 21 leave the step's 14 no room under the 40; the run after, with the login stopped, removes four sites in 24 bucket calls beside its 15.
    expect([first, second, keepings.length]).toEqual([
      [1, "GET GET GET POST", { live: 0, trash: 5 }, ["login-stopped", "update"], [["login_not_repaired", 1, "no_room: the account's alerts run past the requests one run has"]]],
      [1, { live: 0, trash: 1 }],
      2,
    ]);
  });

  // Drift: a binding's calls and the database's draw on one pool of an invocation. A run that bounded the bucket's calls apart from the database's admitted a third step at 290 bucket calls and made 302 in all, past the 300 one invocation has.
  test("a run over a binding, with the day's question already asked, one newly expired site, five sat-out sites of 14 files and five of 15, stays inside one invocation's calls and leaves the second five for the next run", async () => {
    const tally = { calls: 0 };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    const pages = (count: number): { path: string; size: number; contentType: string; open: () => ReadableStream<Uint8Array> }[] =>
      Array.from({ length: count }, (_, at) => ({ path: at === 0 ? "index.html" : `page-${at}.html`, size: HTML.byteLength, contentType: "text/html", open: () => new Blob([HTML]).stream() }));
    const midnight = Math.ceil(w.clock.now / DAY_MS) * DAY_MS;
    w.clock.now = midnight + 3_600_000;

    // The sites of 14 files are trashed first, so the run's one trash step takes them, and the sites of 15 wait.
    for (const [count, name] of [[14, "fourteen"], [15, "fifteen"]] as const) {
      for (let made = 0; made < 5; made += 1) {
        const site = await publishSite(install, { scope: "admin", holder: OWNER }, { name: `${name}-${made}`, files: pages(count) });
        if (!site.ok) throw new Error(`the test's site was refused: ${site.code}`);

        await install.database.trashSite(site.site.id, { as: "person", by: OWNER, at: w.clock.now });
      }

      w.clock.now += 60_000;
    }

    // The day's first run asks the website while nothing is due yet; the measured run, two hours on, finds the trash due and a site newly expired.
    w.clock.now = midnight + 7 * DAY_MS;
    await sweep(instance(w), w, freePlanBindings({ calls: 0 }));
    const brief = await publishSite(install, { scope: "admin", holder: OWNER }, { name: "brief", expires: "1h", files: pages(1) });
    if (!brief.ok) throw new Error(`the test's site was refused: ${brief.code}`);

    w.clock.now += 2 * 3_600_000;
    const counted = freePlanBindings(tally);
    await sweep(instance(w), w, { ...counted, SITES: shortPages(counted.SITES) });

    expect([await states(), (await keysUnder("")).length, tally.calls <= INVOCATION_CALLS]).toEqual([{ live: 0, trash: 6 }, 76, true]);
  });

  // Drift: Cloudflare may start a new instance for every cron run, and a run is held to 50 queries, its start included.
  // A run that walked the sites to find the due ones spent them on the rest, and an expired site waited a run for every fifty live ones before it.
  // A run takes fifteen due sites, and the next one, whatever instance makes it, finds the rest as the first ones still due.
  test("thirty expired sites behind sixty newer live ones reach the trash in two runs, fifteen in the first, each run a new instance whose database refuses a fifty-first query, as the run's own line allows for", async () => {
    const tally = { calls: 0 };
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    const file = { path: "index.html", size: HTML.byteLength, contentType: "text/html", open: () => new Blob([HTML]).stream() };

    for (const [count, name, expires] of [[30, "brief", "1h"], [60, "lasting", "never"]] as const) {
      for (let made = 0; made < count; made += 1) {
        const site = await publishSite(install, { scope: "admin", holder: OWNER }, { name: `${name}-${made}`, expires, files: [file] });
        if (!site.ok) throw new Error(`the test's site was refused: ${site.code}`);
      }

      wait(w, 2);
    }

    const runs = [];
    for (let run = 0; run < 3; run += 1) {
      wait(w, 0.25);
      tally.calls = 0;
      await sweep(instance(w), w, freePlanBindings(tally));
      runs.push({ calls: tally.calls, trash: (await states()).trash });
    }

    expect(runs.map((run) => run.trash)).toEqual([15, 30, 30]);
    expect(Math.max(...runs.map((run) => run.calls))).toBeLessThanOrEqual(INVOCATION_CALLS);
  });

  // Drift: a run's rows written are bounded by the items it changes; a last step that took a whole page past the bound would let a run write more than its day's share allows for.
  test("a run that meets four expired sites and twenty past their days in the trash changes fifteen: the four, and eleven of the twenty", async () => {
    await ask(instance(w), `${ADMIN}/api/whoami`);
    const install = await installOf(w);
    const file = { path: "index.html", size: HTML.byteLength, contentType: "text/html", open: () => new Blob([HTML]).stream() };
    const published = async (name: string, expires: "1h" | "never") => {
      const site = await publishSite(install, { scope: "admin", holder: OWNER }, { name, expires, files: [file] });
      if (!site.ok) throw new Error(`the test's site was refused: ${site.code}`);

      return site.site.id;
    };

    for (let made = 0; made < 20; made += 1) await install.database.trashSite(await published(`old-${made}`, "never"), { as: "person", by: OWNER, at: w.clock.now });
    wait(w, 8 * 24);
    for (let made = 0; made < 4; made += 1) await published(`brief-${made}`, "1h");
    wait(w, 2);
    await sweep(instance(w), w);

    expect(await states()).toEqual({ live: 0, trash: 13 });
  });

  // Drift: Cloudflare writes what a run throws into its log, message and all, and an error's message may repeat a stored value. A run that threw its own error would put that value in the log; one that swallowed it would look like a run that worked.
  test("a run on a Worker with a wrong variable fails in fixed words, and the log names the variable, never its value, and where the run stopped", async () => {
    using failed = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { ...BINDINGS, ZONE: { public_word: "wiki" } } as unknown as typeof BINDINGS;

    const thrown = await sweep(instance(w), w, broken).catch((error: unknown) => error);
    const lines = failed.mock.calls.map(([line]) => String(line));

    expect(String(thrown)).toBe("Error: poplin: the sweep failed (Error)");
    expect(lines.map((line) => line.split("\n")[0])).toEqual(["poplin: the sweep did not run. This poplin install cannot start. These variables of its Worker are missing or wrong:"]);
    expect([lines[0]?.includes("  ZONE: bad-shape"), `${lines.join("\n")}${(thrown as Error).stack}`.includes("wiki")]).toEqual([true, false]);
  });
});
