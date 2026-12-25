// `poplin uninstall cloudflare`: everything an install made in an account, taken away with an account token, and nothing else.
//
//   1  what sends visitors to the Worker    routes, records, the three kinds of rule and the ruleset poplin made for each, or the two forwarders
//   2  the login                            the Access applications, then the policies they hold
//   3  the alerts                           the notification policies of poplin's names
//   4  the two keys                         while the Worker still says they are the install's
//   5  the sites' files                     every object, then the bucket, while the Worker still says the bucket is the install's; a bucket of the person's own is left as it is, with the folder to clear by hand
//   6  the Workflow                         before the Worker whose code it runs
//   7  the Worker                           with its triggers, its variables, and its secrets, once the keys and the files went; where a row of theirs failed or was blocked it stays as the record of what is still
//                                           the install's, which the run after removes; a key whose binding went before its token could be deleted is left to the person's judgment
//   8  the database                         last, once the Worker is gone; a database of the person's own is left as it is, with its tables to drop by hand
//
// An object is poplin's by the fixed name or the mark an install gives it, and one without stays.
// Every list is read first, and nothing goes until each one answered: a list Cloudflare did not answer stops the run with nothing changed, and one it denied leaves its kind's row to say so.
// Then each kind is removed from its list, so a run that stopped is run again and removes what is left.

import { bucketText } from "@poplin/app/src/console/settings/storage-fact";
import { AllowanceSpent, readBatch } from "@poplin/core/src/database/driver";
import type { Blocked, Reach as WorldReach, Removable, Removal, RemovalRow, RemovalState, Removed } from "@poplin/core/src/install/installer";
import { showBytes } from "@poplin/core/src/records/settings";
import { SITE_FOLDER } from "@poplin/core/src/records/site";
import { BaseTokens } from "cloudflare/resources/accounts/tokens/tokens";
import { BasePolicies as BaseAlerts } from "cloudflare/resources/alerting/policies";
import { BaseDatabase } from "cloudflare/resources/d1/database/database";
import { BaseRecords } from "cloudflare/resources/dns/records";
import { BaseBuckets } from "cloudflare/resources/r2/buckets/buckets";
import { BaseObjects } from "cloudflare/resources/r2/buckets/objects";
import { BaseRulesets } from "cloudflare/resources/rulesets/rulesets";
import { BaseRoutes } from "cloudflare/resources/workers/routes";
import { BaseScripts } from "cloudflare/resources/workers/scripts/scripts";
import { BaseWorkflows } from "cloudflare/resources/workflows/workflows";
import { BaseApplications } from "cloudflare/resources/zero-trust/access/applications/applications";
import { BasePolicies } from "cloudflare/resources/zero-trust/access/policies";
import { lacksRight, rightFor } from "../../../../with-domain/zone-plug";
import { CERTIFICATE_ALERT } from "../../../../with-domain/pieces/alerts/certificate-alert";
import { NEW_RULESET_NAMES, type NamedPhaseRules, type RuleStep, applyRuleSteps, readPhase, removeOwnRule } from "../../../../with-domain/pieces/rules/rules";
import { forwarderNames } from "../../../../without-domain/address-layout";
import { planForwarderRemoval, type RemovalStep, removeForwarderSteps } from "../../../../without-domain/pieces/forwarders/forwarders";
import { ApiRefused, apiDriver } from "../../../database/api-driver";
import { workflowNameOf } from "../../../jobs/workflow-name";
import { type CloudflareFailure, type CloudflareResult, callCloudflare, findZones, isDenied } from "../../client";
import { type Bound, boundOf, isOwn, pagesOf, type Place, placeAt, placeWords, samePlace, type Where } from "../../first/find";
import { failureWords } from "../../first/rows";
import { BY_NAME, INSTALL_KEYS, INSTALL_OBJECTS, KEY_KINDS } from "../../install-objects";
import { isAccessOff } from "../../pieces/access/access";
import { listAlerts } from "../../pieces/alerts/account-alert";
import { BUDGET_ALERT } from "../../pieces/alerts/budget-alert";
import { bucketWords, isJurisdiction, type Jurisdiction, listBuckets, planBucket } from "../../pieces/bucket/bucket";
import type { Bucket } from "../../key/rights";
import type { OwnBucket } from "../../pieces/bucket/own-bucket";
import { type DatabaseHolder, holderWords, readHolder, syncDatabase } from "../../pieces/database/database";
import { DATABASE_TOKEN_VARIABLE, databaseText, type OwnDatabase, placeOf as databasePlaceOf } from "../../pieces/database/own-database";
import { ownRecords, tablesOf } from "../../pieces/database/probe";
import { type Records as Reached, untakenOf } from "../repair/settings";
import { SUBDOMAIN_ROW } from "../../pieces/free-address/free-address";
import { dropBindings, type ListedBinding, readWorker } from "../../pieces/variables/variables";
import { applySteps, type Mode, reportOf, type Synced } from "../../sync";
import * as v from "valibot";
import { OUTLASTED } from "../../first/waits";

/** The name of the install's Worker. */
const SCRIPT = INSTALL_OBJECTS.worker;

/** The status Cloudflare answers for an object the account does not hold. */
const NOT_FOUND = 404;

/** The phases poplin keeps a rule in, each with the row of its rules, the refs of its rules there, and the row of the ruleset poplin makes for them where the zone had none. */
const OWN_RULES = [
  { object: "Redirect rule", holder: "Redirect ruleset", phase: "http_request_dynamic_redirect", refs: [INSTALL_OBJECTS.httpsRef] },
  { object: "WAF rule", holder: "WAF ruleset", phase: "http_request_firewall_custom", refs: [INSTALL_OBJECTS.outsideRef, INSTALL_OBJECTS.botsRef, INSTALL_OBJECTS.apiRef] },
  { object: "Rate rule", holder: "Rate ruleset", phase: "http_ratelimit", refs: [INSTALL_OBJECTS.rateRef] },
] as const;

/** The names of poplin's two applications, and of the policy each holds. */
const OWN_ACCESS = {
  applications: [INSTALL_OBJECTS.accessApplication, INSTALL_OBJECTS.accessOpenApplication] as readonly string[],
  policies: [INSTALL_OBJECTS.accessPolicy, INSTALL_OBJECTS.accessOpenPolicy] as readonly string[],
};

/** The notification policies an install makes, in the order of their rows, each with the name its policy has. The certificate alert is of an install under a domain alone. */
const OWN_ALERTS = [
  { object: "Budget alert", name: BUDGET_ALERT.name, domain: false },
  { object: "Certificate alert", name: CERTIFICATE_ALERT.name, domain: true },
] as const;

/** One of the two keys of an install: its row's object, the name every key of its kind has, and the Worker's binding that is its record. */
type OwnKey = (typeof INSTALL_KEYS)[keyof typeof INSTALL_KEYS];

/** The two keys, in the order of their rows. */
const OWN_KEYS: readonly OwnKey[] = KEY_KINDS.map((kind) => INSTALL_KEYS[kind]);

/** The states of a row that leave a removal not done. */
const UNDONE: ReadonlySet<RemovalState> = new Set(["block", "fail", "not-run"]);

/** The question of how many sites the database holds. */
const SITES_COUNT = "SELECT count(*) AS sites FROM sites";

/** The question of every folder of the bucket that is the install's: a site's, a pending upload's, or a removed site's until its files are gone. */
const INSTALL_FOLDERS = "SELECT folder FROM sites UNION SELECT folder FROM uploads UNION SELECT folder FROM leftovers ORDER BY folder";

/** The only answer to the folders' question that is read: one statement the database says it ran, with a folder of the shape the install writes in every row. */
const FOLDERS_ANSWER = v.strictTuple([v.object({ success: v.literal(true), results: v.array(v.object({ folder: SITE_FOLDER })) })]);

/** The only answer to the folders' question that is read from a database of the person's own, whose driver already refused a statement that did not run: a folder of the shape the install writes in every row. */
const OWN_FOLDERS_ANSWER = v.array(v.object({ folder: SITE_FOLDER }));

/** Where a person deletes an account token. */
const TOKENS_PAGE = "https://dash.cloudflare.com/profile/api-tokens";

/** What a line says, where no object's own name says it. */
const WORDS = {
  lacks: "the account token lacks",
  optional: "needs",
  workerStands: "the Worker must be removed first",
  bucketStands: "the bucket must be removed first",
  recordStands: "a key or the sites' files could not be read or removed: the Worker stays as the record of what is this install's, for the run after it; a key its record no longer names is left to your judgment, as its row says",
  bucketRecordStands: "a key could not be removed: the bucket stays as the record that it is this install's, and the run after it removes them together",
  applicationsStand: "an Access application must be removed first",
  notOwn: "not this install's: the Worker binds another",
  stays: "left in place",
  strangers: "a Worker with this name is not poplin's and is left in place",
  othersRules: "it has rules that are not poplin's and is left in place",
  bots: "AI crawler blocking and Bot Fight Mode are zone settings and keep their values",
  methods: `${INSTALL_OBJECTS.cloudflareMethod}, ${INSTALL_OBJECTS.codeMethod}, and ${INSTALL_OBJECTS.passkeyMethod} are login methods of the account, which its other applications may use, and are left in place`,
  subdomain: "left in place where the account has one: it is the account's own, and its other Workers may answer under it",
  ownBucket: "your own bucket is left as it is",
  ownBucketPlanned: "your own bucket will be left as it is",
  ownBucketKept: "your own bucket is left as it is, the install's files with it",
  ownBucketKeptPlanned: "your own bucket will be left as it is, the install's files with it",
  ownFiles: "the install's files are its folders under that one",
  itsFolders: "its folders under that one",
  ownFilesPlanned: "once the run is through, remove the install's files yourself: its folders under that one",
  removeFolders: "remove those folders yourself",
  ownDatabase: "your own database is left as it is",
  ownDatabasePlanned: "your own database will be left as it is",
  ownDatabaseKept: "your own database is left as it is, the install's records with it",
  ownDatabaseKeptPlanned: "your own database will be left as it is, the install's records with it",
  ownRecords: "the install's records are its tables: drop them yourself, or delete the database",
  ownRecordsPlanned: "once the run is through, remove the install's records yourself: drop its tables, or delete the database",
  noToken: `the database token was not given: set ${DATABASE_TOKEN_VARIABLE}`,
  foldersAdopted: "an adopted folder may hold others' folders of the same shape, which are not the install's",
  foldersUnread: "the install's folders under that one could not be read from the database that records them:",
  foldersLost: "which no database is left to name",
  foldersUnshaped: "the database's answer named no folders of the shape the install writes",
  beyondJurisdiction: "the Worker binds it in a jurisdiction this removal cannot read",
  foreignTables: "the database the Worker binds holds tables that are not poplin's",
  noFolders: "the install has no folder under that one",
  unknownKey: "with the Worker gone and no bucket of poplin's in the account, nothing says whether it is this install's or another's; if it is this install's, delete it at Cloudflare:",
  unlistedKey: "with the Worker gone and the account's buckets not listed for the token, nothing says whether it is this install's or another's; if it is this install's, delete it at Cloudflare:",
  unrecordedKey: "the Worker's record of its keys does not name it, so nothing says whether it is this install's or another's; if it is this install's, delete it at Cloudflare:",
  unseenKey: "not listed to this token: a token whose right is to list its own sees only the tokens it made; rerun with the token that made the keys, or delete it at Cloudflare:",
  recordUnchanged: "the Worker's record of the keys could not be changed, so nothing of them went:",
  token: `delete it at Cloudflare: ${TOKENS_PAGE}`,
  unreachable: "Cloudflare gave no valid response. Nothing changed.",
  notConfirmed: "The confirmation does not match",
  noWordAsked: "The confirmation does not match: this plan asks for none.",
  noWordGiven: "This plan asks for a confirmation word: rerun with --confirm",
  changed: "The account changed after it was checked. Rerun this command. Nothing changed.",
} as const;

/** Why a token of the upload key's name is nobody's the run knows of, by what the look could see. */
const UNVOUCHED: Partial<Record<UploadKey, string>> = { unknown: WORDS.unknownKey, unlisted: WORDS.unlistedKey };

/** The row of a kind of rule, or of the ruleset poplin makes for it. */
type RuleKind = (typeof OWN_RULES)[number]["object" | "holder"];

/** The object of each row, as the table of rights names it. The Worker and its Workflow need the permission its variables need, and a ruleset the one its rules need. */
type Kind =
  | "Worker route"
  | "DNS record"
  | RuleKind
  | "Forwarder"
  | "Access application"
  | "Access policy"
  | (typeof OWN_ALERTS)[number]["object"]
  | "Key"
  | "Upload key"
  | "Workflow"
  | "Worker"
  | "R2 bucket"
  | "Bucket"
  | "D1 database"
  | "Database";

/** What one run gathers. `zoneId` is of an install under a domain alone, `form` is where a permission is added to the token, and `token` the token of a database of the person's own, where the line gave one. */
interface Work {
  readonly mode: Mode;
  readonly place: Place;
  readonly data: "remove" | "keep";
  readonly kind: Where["kind"];
  readonly zoneId: string | undefined;
  readonly form: string;
  readonly token: string | undefined;
  readonly reach: WorldReach;
  readonly rows: RemovalRow[];
  readonly say: (row: RemovalRow) => void;
}

/** What listing and removing one kind came to: the names that went, or would go, with the ones found gone on the way; or the failure, with the names that went before it and whether the list or a removal failed. */
type Taken = { readonly ok: true; readonly names: readonly string[]; readonly gone: readonly string[] } | (CloudflareFailure & { readonly names: readonly string[]; readonly at: "list" | "removal" });

/** The account's buckets, as one read lists them. */
type Buckets = Awaited<ReturnType<typeof listBuckets>>;

/**
 * Whose a token named like the upload key is: the install's `own`, where its files are in the bucket poplin made; `none` on an install whose files are in a bucket of the person's own, which made none;
 * `unknown` where the Worker is gone and no such bucket stands, `unlisted` where the Worker is gone and the buckets could not be listed.
 */
type UploadKey = "own" | "none" | "unknown" | "unlisted";

/** What one list of the look came to. */
type Listing<Reader extends (...given: never[]) => Promise<unknown>> = Awaited<ReturnType<Reader>>;

/** One phase's rules as the look read them: which of poplin's, and the plan of what goes from the phase as it stands, which the ruleset's own step reads; or the read Cloudflare refused. */
type RulesRead = { readonly own: (typeof OWN_RULES)[number] } & ({ readonly read: CloudflareFailure } | { readonly phase: NamedPhaseRules | undefined; readonly steps: readonly RuleStep[] });

/** What sends visitors to the Worker, as the look read it: the forwarders of an install without a domain, as the steps that remove them; or a zone's routes, records, and each phase's rules. */
type Reach =
  | { readonly kind: "forwarders"; readonly planned: CloudflareResult<readonly RemovalStep[]> }
  | { readonly kind: "zone"; readonly id: string; readonly routes: Listing<typeof listRoutes>; readonly records: Listing<typeof listRecords>; readonly rules: readonly RulesRead[] };

/** The sites' files as the look found them: a bucket of the person's own, which nothing of the run reads; or the buckets of the account, with the objects of poplin's where the run may remove them. */
type Files =
  | { readonly kind: "own"; readonly bucket: OwnBucket; readonly folders: Folders }
  | { readonly kind: "made"; readonly buckets: Buckets; readonly objects: Listing<typeof listObjects> | undefined; readonly needed: boolean; readonly jurisdiction: Jurisdiction | undefined }
  | { readonly kind: "elsewhere"; readonly jurisdiction: string };

/**
 * The install's folders in a bucket of the person's own, as the database the Worker binds records them: every folder a site, a pending upload, or a removed site's leftover holds.
 * `read` names them; `refused` is Cloudflare's own refusal of the read, and `unread` another reason the record could not be read, each holding the Worker and the database as the record;
 * `lost` is a record no database is left to keep. A run that keeps the data reads them too: it is the last that can.
 */
type Folders =
  | { readonly kind: "read"; readonly names: readonly string[] }
  | { readonly kind: "refused"; readonly failure: CloudflareFailure }
  | { readonly kind: "unread"; readonly why: string }
  | { readonly kind: "lost" };

/** The database as the look found it: the one of poplin's name, as the plan that names it and what it says of itself where the run may remove it; or the person's own, which nothing of the run reads. */
type DatabaseRead = { readonly kind: "made"; readonly found: Awaited<ReturnType<typeof syncDatabase>>; readonly facts: Awaited<ReturnType<typeof databaseFacts>> | undefined } | { readonly kind: "own"; readonly database: OwnDatabase };

/** What a list of the look answered: anything that came back, or the failure. */
type Answer = { readonly ok: true } | CloudflareFailure;

/** The login's lists: the applications, and the policies, read where the applications were; an account whose Access is off, or a token that may not read them, has no policies the run could reach. */
type AccessRead = { readonly applications: CloudflareFailure } | { readonly applications: Extract<Listing<typeof listApplications>, { readonly ok: true }>; readonly policies: Listing<typeof listPolicies> };

/** Every list the removal goes by, read before anything goes; `undefined` where the run reads none of a kind: no reach for a domain whose zone is not in the account. */
interface Looked {
  readonly reach: Reach | undefined;
  readonly access: AccessRead;
  readonly alerts: Awaited<ReturnType<typeof listAlerts>>;
  readonly tokens: Listing<typeof listTokens>;
  readonly workflows: Listing<typeof listWorkflows>;
  readonly files: Files;
  readonly database: DatabaseRead;
}

/** How much a row's object holds. */
interface Held {
  readonly count?: number;
  readonly bytes?: number;
}

/** The permission a token needs to remove an object, as the token form names it. */
function rightOf(object: Kind): string {
  if (object === "Worker") return rightFor("Worker variable");

  if (object === "Redirect ruleset") return rightFor("Redirect rule");

  return rightFor(object === "WAF ruleset" || object === "Rate ruleset" ? "WAF rule" : object);
}

/** Add a row to the run and tell the command; answers whether the row leaves nothing undone. */
function note(work: Work, row: RemovalRow): boolean {
  work.rows.push(row);
  work.say(row);

  return !UNDONE.has(row.state);
}

/** What a failed row says before the failure: the data it is of, since a row of data names its data in every state, and what went before the failure. */
interface Said {
  readonly named?: string;
  readonly before?: readonly string[];
}

/**
 * The row of a kind whose list or removal failed: blocked where the token lacks its permission, which the row names, and where Cloudflare still asked to wait once the call's waits were spent, which a rerun goes on from.
 *
 * @param said - what the row says before the failure: the data it is of, and what went before
 * @param unlisted - whether it is the list of a kind an install makes only with an optional permission that failed: a token that may not read it is then no failure, and the kind stays
 */
function failed(work: Work, object: Kind, failure: CloudflareFailure, said: Said = {}, unlisted = false): boolean {
  const right = rightOf(object);
  if (lacksRight(failure) && unlisted) return note(work, { object, state: "stay", detail: `${WORDS.optional} ${right}`, right });

  const before = said.before ?? [];
  const lead = `${said.named === undefined ? "" : `${said.named}: `}${before.length === 0 ? "" : `removed ${before.join(", ")}; then: `}`;

  return refusedRow(work, object, failure, right, lead);
}

/**
 * The row of a call Cloudflare refused, which every refusal of the removal goes through: blocked for the right the token lacks, which the row carries for the stop that names it, or for a wait that outlasted the run;
 * else failed with Cloudflare's words. `lead` opens the detail.
 */
function refusedRow(work: Work, object: Kind, failure: CloudflareFailure, right: string, lead: string): boolean {
  if (lacksRight(failure)) return note(work, { object, state: "block", detail: `${lead}${WORDS.lacks} ${right}`, right });

  if (failure.failure === "rate-limited") return note(work, { object, state: "block", detail: `${lead}${OUTLASTED}` });

  return note(work, { object, state: "fail", detail: `${lead}${failureWords(failure)}` });
}

/** Name what went, each name once: one that several objects carry, as two keys of one name do, says how many. */
function namedOnce(names: readonly string[]): string {
  const counted = new Map<string, number>();
  for (const name of names) counted.set(name, (counted.get(name) ?? 0) + 1);

  return [...counted].map(([name, same]) => (same === 1 ? name : `${name} (${same})`)).join(", ");
}

/**
 * The row of one kind, from what its list and its removals came to; a kind the account holds nothing of has no row.
 *
 * @param named - the data the row is of, where it is one of data, which its failure names too
 */
function settled(work: Work, object: Kind, taken: Taken, held: Held = {}, optional = false, named?: string): boolean {
  if (!taken.ok) return failed(work, object, taken, { named, before: taken.names }, optional && taken.at === "list");

  if (taken.names.length === 0) return true;

  const gone = taken.gone.length === taken.names.length;

  return note(work, { object, state: gone ? "gone" : "remove", detail: namedOnce(taken.names), ...held });
}

/** What a sync that removes came to, as the names that went. */
function takenOf(synced: Synced, gone: readonly string[] = []): Taken {
  return synced.ok ? { ok: true, names: synced.report.removed, gone } : { ...synced, names: synced.report.removed, at: synced.failed === undefined ? "list" : "removal" };
}

/**
 * Remove every listed item that is poplin's, one call each, in order.
 *
 * @param own - the name of an item that is poplin's, as its row shows it; `undefined` for one that is not
 * @returns the names that went, or in a plan would go; an item Cloudflare no longer holds counts as gone
 */
async function removeOwn<Item>(work: Work, listed: CloudflareResult<readonly Item[]>, own: (item: Item) => string | undefined, remove: (item: Item) => Promise<CloudflareResult<unknown>>): Promise<Taken> {
  if (!listed.ok) return { ...listed, names: [], at: "list" };

  const gone: string[] = [];
  const steps = listed.value.flatMap((item) => {
    const subject = own(item);

    return subject === undefined ? [] : [{ kind: "remove" as const, subject, item }];
  });
  const done = await applySteps(
    steps,
    async (step) => {
      const removed = await remove(step.item);
      if (removed.ok || removed.failure !== "refused" || removed.status !== NOT_FOUND) return removed;

      gone.push(step.subject);

      return { ok: true, value: undefined };
    },
    work.mode,
  );

  return takenOf(done, gone);
}

function listRoutes(work: Work, zoneId: string) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseRoutes(api).list({ zone_id: zoneId })));
}

async function removeRoutes(work: Work, zoneId: string, listed: Listing<typeof listRoutes>): Promise<boolean> {
  const { connection } = work.place;
  const taken = await removeOwn(
    work,
    listed,
    (route) => (route.script === SCRIPT ? route.pattern : undefined),
    (route) => callCloudflare(connection, (api) => new BaseRoutes(api).delete(route.id, { zone_id: zoneId })),
  );

  return settled(work, "Worker route", taken);
}

function listRecords(work: Work, zoneId: string) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseRecords(api).list({ zone_id: zoneId })));
}

async function removeRecords(work: Work, zoneId: string, listed: Listing<typeof listRecords>): Promise<boolean> {
  const { connection } = work.place;
  const taken = await removeOwn(
    work,
    listed,
    (record) => (record.comment?.startsWith(INSTALL_OBJECTS.recordMark) === true ? record.name : undefined),
    (record) => callCloudflare(connection, (api) => new BaseRecords(api).delete(record.id, { zone_id: zoneId })),
  );

  return settled(work, "DNS record", taken);
}

/** A ruleset under the name poplin makes one with is poplin's whole, and goes once no rule but poplin's is in it. One of another name was the zone's before the install: it stays, and is no row. */
async function removeRuleset(work: Work, zoneId: string, own: (typeof OWN_RULES)[number], current: NamedPhaseRules): Promise<void> {
  const name = NEW_RULESET_NAMES[own.phase];
  if (current.name !== name) return;

  const refs: readonly (string | undefined)[] = own.refs;
  if (current.rules.some((rule) => !refs.includes(rule.ref))) {
    note(work, { object: own.holder, state: "stay", detail: `${name}: ${WORDS.othersRules}` });

    return;
  }

  const remove = (): Promise<CloudflareResult<unknown>> => callCloudflare(work.place.connection, (api) => new BaseRulesets(api).delete(current.id, { zone_id: zoneId }));
  settled(work, own.holder, await removeOwn(work, { ok: true, value: [name] }, (ruleset) => ruleset, remove));
}

/** Read one phase's rules, and plan the removal of the rule of poplin's among them; nothing goes here. */
async function rulesOf(work: Work, zoneId: string, own: (typeof OWN_RULES)[number]): Promise<RulesRead> {
  const current = await readPhase(work.place.connection, zoneId, own.phase);
  if (!current.ok) return { own, read: current };

  return { own, phase: current.value, steps: own.refs.flatMap((ref) => removeOwnRule(ref, ref, current.value)) };
}

/** What a zone holds that sends visitors to the Worker, as the look reads it: the routes, the records, and each phase's rules with the plan of what goes. */
async function readZone(work: Work, id: string): Promise<Reach> {
  const routes = await listRoutes(work, id);
  const records = await listRecords(work, id);
  const rules: RulesRead[] = [];
  for (const own of OWN_RULES) rules.push(await rulesOf(work, id, own));

  return { kind: "zone", id, routes, records, rules };
}

/** The rule with one of poplin's refs goes from each phase, by the plan the look made; the phase's other rules are in no request. The phase's ruleset is looked at once its rules went. */
async function removeRules(work: Work, zoneId: string, looked: readonly RulesRead[]): Promise<void> {
  for (const read of looked) {
    const { own } = read;
    const done = "read" in read ? { ...read.read, report: reportOf([]) } : await applyRuleSteps(work.place.connection, zoneId, own.phase, read.steps, work.mode);
    settled(work, own.object, takenOf(done), {}, true);
    if (done.ok && !("read" in read) && read.phase !== undefined) await removeRuleset(work, zoneId, own, read.phase);
  }
}

/** The forwarders, as the look plans their removal from the account's Workers: nothing goes here. */
function planForwarders(work: Work): Promise<CloudflareResult<readonly RemovalStep[]>> {
  return planForwarderRemoval(work.place.connection, work.place.accountId, forwarderNames(SCRIPT));
}

/** The forwarders go by the plan the look made: a Worker of a forwarder's name without poplin's tag stays, and is listed. */
async function removeOwnForwarders(work: Work, planned: CloudflareResult<readonly RemovalStep[]>): Promise<void> {
  const done = planned.ok ? await removeForwarderSteps(work.place.connection, work.place.accountId, planned.value, work.mode) : { ...planned, report: reportOf([]) };
  settled(work, "Forwarder", takenOf(done));

  for (const skipped of done.report.skipped) note(work, { object: "Forwarder", state: "skip", detail: `${skipped.subject}: ${WORDS.strangers}` });
}

function listApplications(work: Work) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseApplications(api).list({ account_id: work.place.accountId })));
}

function listPolicies(work: Work) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BasePolicies(api).list({ account_id: work.place.accountId })));
}

/** The login as the look reads it: the applications, and the policies where the applications were read. */
async function readAccess(work: Work): Promise<AccessRead> {
  const applications = await listApplications(work);

  return applications.ok ? { applications, policies: await listPolicies(work) } : { applications };
}

/** The row of the policies where the applications did not go: one that stands, or a list the token may not read, keeps theirs from running. */
function policiesNotRun(work: Work): void {
  note(work, { object: "Access policy", state: "not-run", detail: WORDS.applicationsStand });
}

/** An application goes before the policy it holds. An account whose Access is off holds none, and has no row; a list the token may not read blocks the applications' row, and the policies, unread, did not run. */
async function removeAccess(work: Work, access: AccessRead): Promise<void> {
  if (!("policies" in access)) {
    if (isAccessOff(access.applications)) return;

    failed(work, "Access application", access.applications);
    policiesNotRun(work);

    return;
  }

  const { connection, accountId } = work.place;
  const account = { account_id: accountId };
  const applications = await removeOwn(
    work,
    access.applications,
    (application) => (OWN_ACCESS.applications.includes(application.name ?? "") ? application.name : undefined),
    (application) => callCloudflare(connection, (api) => new BaseApplications(api).delete(application.id ?? "", account)),
  );
  if (!settled(work, "Access application", applications)) {
    policiesNotRun(work);

    return;
  }

  const policies = await removeOwn(
    work,
    access.policies,
    (policy) => (OWN_ACCESS.policies.includes(policy.name ?? "") ? policy.name : undefined),
    (policy) => callCloudflare(connection, (api) => new BasePolicies(api).delete(policy.id ?? "", account)),
  );
  settled(work, "Access policy", policies);
}

/** Every notification policy of one of poplin's names that an install of the kind makes. A Repair makes each only with an optional permission, so a list the token may not read leaves its row as one that stays. */
async function removeAlerts(work: Work, listed: Awaited<ReturnType<typeof listAlerts>>): Promise<void> {
  const { connection, accountId } = work.place;
  const account = { account_id: accountId };

  for (const { object, name } of OWN_ALERTS.filter((alert) => !alert.domain || work.kind === "domain")) {
    const taken = await removeOwn(
      work,
      listed,
      (policy) => (policy.name === name ? name : undefined),
      (policy) => callCloudflare(connection, (api) => new BaseAlerts(api).delete(policy.id ?? "", account)),
    );
    settled(work, object, taken, {}, true);
  }
}

function listTokens(work: Work) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseTokens(api).list({ account_id: work.place.accountId, include_expired: true })));
}

/** The row of a token of the upload key's name that is nobody's the run knows of: it stays for a hand, with the page it is deleted at. */
function unvouchedKey(work: Work, uploadKey: UploadKey, listed: Listing<typeof listTokens>): void {
  const why = UNVOUCHED[uploadKey];
  if (why !== undefined && listed.ok && listed.value.some((token) => token.name === INSTALL_OBJECTS.uploadKeyName)) {
    note(work, { object: "Upload key", state: "stay", detail: `${INSTALL_OBJECTS.uploadKeyName}: ${why} ${pagesOf(work.place.accountId).accountTokens}`, byHand: true });
  }
}

/** The install's Worker as the keys' removal reads it: whether it stands, its bindings as the look read them, and the key bindings among them, its record of the keys. */
interface KeyWorker {
  readonly stands: boolean;
  readonly bindings: readonly ListedBinding[];
  readonly keyBindings: readonly string[];
}

/**
 * What the run does with one key, as the Worker's record and the listing say: `take` the token the listing shows where the record names it, or, the Worker gone, by its name (the upload key's where the bucket vouches for it);
 * `held`, a key the record names that a listing which answered lacks, which stays for a hand with its two ways out, the Worker with it; or `left`, a token the record does not name, which stays with its row saying so, or none.
 * A listing that was refused is `take` too: the row of the refusal is the removal's own to note.
 */
function keyTaken(work: Work, key: OwnKey, uploadKey: UploadKey, listed: Listing<typeof listTokens>, worker: KeyWorker): "take" | "held" | "left" {
  if (key.object === "Upload key" && uploadKey !== "own") {
    unvouchedKey(work, uploadKey, listed);

    return "left";
  }

  if (!listed.ok) return "take";

  const page = pagesOf(work.place.accountId).accountTokens;
  const shown = listed.value.some((token) => token.name === key.name);
  const recorded = worker.keyBindings.includes(key.binding);
  if (recorded && !shown) {
    note(work, { object: key.object, state: "stay", detail: `${key.name}: ${WORDS.unseenKey} ${page}, and remove its ${key.binding} binding on the Worker's Bindings page, then rerun`, byHand: true });

    return "held";
  }

  if (!shown || recorded || !worker.stands) return shown ? "take" : "left";

  note(work, { object: key.object, state: "stay", detail: `${key.name}: ${WORDS.unrecordedKey} ${page}`, byHand: true });

  return "left";
}

/**
 * The Worker's record of the keys the run takes, changed before any goes: a change Cloudflare refused is a row of each key, blocked for the right the token lacks or failed with the refusal, which holds the Worker,
 * and no key goes. Answers whether the record was changed.
 */
async function dropRecord(work: Work, bindings: readonly ListedBinding[], taking: readonly OwnKey[]): Promise<boolean> {
  const { connection, accountId } = work.place;
  const changed = await dropBindings(connection, { accountId, script: SCRIPT }, bindings, taking.map((key) => key.binding));
  if (changed.ok) return true;

  for (const { object, name } of taking) {
    const lead = `${name}: ${WORDS.recordUnchanged} `;
    // The change rides none of the run's waits and is sent once: an answer that asks to wait is the change's, reported at once, a wait for the run after, not one this run outlasted.
    if (changed.failure === "rate-limited") note(work, { object, state: "block", detail: `${lead}${failureWords(changed)}` });
    else refusedRow(work, object, changed, rightFor("Worker variable"), lead);
  }

  return false;
}

/**
 * Every token of the account with the name of one of the two keys, ended ones too: a key of the name that ran out is still an object an install made.
 *
 * The Worker's key bindings are the record of the keys it made, and the record is changed before a key goes: a binding kept after its token went would read as unseen on every run after.
 * So a token Cloudflare then refuses to delete is one the record no longer names, which the run after leaves for the person's judgment, visible in its row.
 *
 * @param uploadKey - whose a token named like the upload key is: the install's own goes, one of nobody the run knows of stays with its row saying so, and none is looked for on an install that made none
 * @param worker - whether the Worker stands, else the keys are matched by their names alone, as the bucket is, which the rows say; and its bindings as the look read them, the key bindings among them
 * @returns whether every key that is the install's went, its record first
 */
async function removeKeys(work: Work, uploadKey: UploadKey, listed: Listing<typeof listTokens>, worker: KeyWorker): Promise<boolean> {
  const { connection, accountId } = work.place;
  const account = { account_id: accountId };
  const taking: OwnKey[] = [];
  let went = true;

  for (const key of OWN_KEYS) {
    const taken = keyTaken(work, key, uploadKey, listed, worker);
    if (taken === "take") taking.push(key);
    else if (taken === "held") went = false;
  }

  const recorded = taking.filter((key) => worker.keyBindings.includes(key.binding));
  if (work.mode === "apply" && listed.ok && recorded.length > 0 && !(await dropRecord(work, worker.bindings, recorded))) return false;

  for (const { object, name } of taking) {
    const taken = await removeOwn(
      work,
      listed,
      (token) => (token.name === name ? unread(name, worker.stands) : undefined),
      (token) => callCloudflare(connection, (api) => new BaseTokens(api).delete(token.id ?? "", account)),
    );
    went = settled(work, object, taken) && went;
  }

  return went;
}

/** Cloudflare keeps a Workflow whose Worker was deleted, so it goes by its own call, with every job it ran. One of the name that runs another Worker's code is that Worker's, and is listed. */
function listWorkflows(work: Work) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseWorkflows(api).list({ account_id: work.place.accountId, search: workflowNameOf(SCRIPT) })));
}

async function removeWorkflow(work: Work, listed: Listing<typeof listWorkflows>): Promise<void> {
  const { connection, accountId } = work.place;
  const account = { account_id: accountId };
  const name = workflowNameOf(SCRIPT);
  const named = listed.ok ? listed.value.filter((workflow) => workflow.name === name) : [];
  const own = (workflow: { readonly script_name: string; readonly script_deleted?: boolean }): boolean => workflow.script_name === SCRIPT || workflow.script_deleted === true;
  const taken = await removeOwn(
    work,
    listed.ok ? { ok: true, value: named } : listed,
    (workflow) => (own(workflow) ? name : undefined),
    () => callCloudflare(connection, (api) => new BaseWorkflows(api).delete(name, account)),
  );
  settled(work, "Workflow", taken);

  for (const other of named.filter((workflow) => !own(workflow))) note(work, { object: "Workflow", state: "skip", detail: `${name}: it runs the Worker ${other.script_name}, which is not poplin's` });
}

/**
 * The Worker goes with everything it holds, once the keys and the files it is the record of went; answers whether none stands after. `stands` says whether the look for an install found one.
 *
 * @param recordOf - whether every key's and the files' row went through: where one failed or was blocked, the Worker stays to say what is still the install's, which the run after takes; a key whose
 *   binding went before its token could be deleted is no longer its record's, and is left to the person's judgment
 */
async function removeWorker(work: Work, stands: boolean, recordOf: boolean): Promise<boolean> {
  if (!stands) return true;

  if (!recordOf) return note(work, { object: "Worker", state: "not-run", detail: `${SCRIPT}: ${WORDS.recordStands}` });

  const { connection, accountId } = work.place;
  // Asked for as the bare response: an answer with no body is a removal too.
  const remove = (): Promise<CloudflareResult<unknown>> => callCloudflare(connection, (api) => new BaseScripts(api).delete(SCRIPT, { account_id: accountId, force: true }).asResponse());

  return settled(work, "Worker", await removeOwn(work, { ok: true, value: [SCRIPT] }, (name) => name, remove));
}

/**
 * The row of data a run leaves: it was told to keep it, its record still stands, or the Worker was bound to another.
 *
 * @param behind - what must go first, where the data waits for its record: the Worker, or with none the bucket poplin made
 */
function left(work: Work, object: "R2 bucket" | "D1 database", detail: string, own: boolean, held: Held = {}, behind: string = WORDS.workerStands): boolean {
  if (!own) return note(work, { object, state: "skip", detail: `${detail}: ${WORDS.notOwn}`, ...held });

  if (work.data === "keep") return note(work, { object, state: "keep", detail, ...held });

  return note(work, { object, state: "not-run", detail: `${detail}: ${behind}`, ...held });
}

/** What data a run leaves without reading it is called: with no Worker bound to it, its name is all that matched it, and the row says so. */
function unread(name: string, bound: boolean): string {
  return bound ? name : `${name} (${BY_NAME})`;
}

/** The row of data whose holdings a list could not read. A run that leaves the data never reads them, so its list names the data with no count; for data a run removes, the read failed. */
function uncounted(work: Work, object: "R2 bucket" | "D1 database", detail: string, why: { readonly own: boolean; readonly leaves: boolean; readonly behind: string }, failure: CloudflareFailure): boolean {
  return why.leaves ? left(work, object, detail, why.own, {}, why.behind) : failed(work, object, failure, { named: detail });
}

/** Whose a token named like the upload key is, by what says where the install's files were: the Worker's binding where it stands, else the bucket poplin made standing in the account, which the typed confirmation names. */
function uploadKeyOf(stands: boolean, files: Files): UploadKey {
  if (files.kind === "own") return "none";

  if (stands || files.kind === "elsewhere" || madeStands(files.buckets)) return "own";

  return files.buckets.ok ? "unknown" : "unlisted";
}

/** Whether the bucket poplin makes stands in the account, as a list of the buckets says. */
function madeStands(buckets: Buckets): boolean {
  return buckets.ok && planBucket(buckets.value).some((step) => step.kind === "leave");
}

function listObjects(work: Work, jurisdiction: Jurisdiction | undefined) {
  return callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseObjects(api).list(INSTALL_OBJECTS.bucket, { account_id: work.place.accountId, "cf-r2-jurisdiction": jurisdiction })));
}

/**
 * The install's files in the bucket of the person's own, for a hand: its folders, each by its name as the database records them, or the word for a record no database is left to keep, with the adopted folder's caveat;
 * or that it has none. A dry run says what the run will ask afterwards.
 */
function foldersWords(folders: Folders, how: Mode | "keep"): string {
  if (folders.kind === "read" && folders.names.length === 0) return WORDS.noFolders;

  const named = folders.kind === "read" ? `(${folders.names.join(", ")})` : `(${WORDS.foldersLost})`;
  if (how === "keep") return `${WORDS.itsFolders} ${named}; ${WORDS.foldersAdopted}`;

  const files = how === "plan" ? `${WORDS.ownFilesPlanned} ${named}` : `${WORDS.ownFiles} ${named}: ${WORDS.removeFolders}`;

  return `${files}; ${WORDS.foldersAdopted}`;
}

/**
 * Whether the install's folders in the bucket of the person's own were read where the run goes by them: the database that records them did not answer is the bucket's row, which holds the Worker and the database,
 * the record, for the run after. The files themselves are the person's, which a removal touches nothing of.
 */
function ownFoldersRead(work: Work, files: Extract<Files, { readonly kind: "own" }>): boolean {
  const { folders } = files;
  if (folders.kind !== "refused" && folders.kind !== "unread") return true;

  const lead = `${bucketText(files.bucket)}: ${WORDS.foldersUnread} `;

  return folders.kind === "refused" ? refusedRow(work, "Bucket", folders.failure, rightFor("D1 database"), lead) : note(work, { object: "Bucket", state: "fail", detail: `${lead}${folders.why}` });
}

/**
 * The row of a bucket of the person's own, which a removal touches nothing of: what stays in it, and the folders to remove by hand where the data was to go, named as the database records them.
 * The folders are asked for once the Worker that read the files is gone, which a dry run says the run will ask; where the Worker stays, the record of what failed, the files stay with it, and the dry run says so too.
 */
function ownBucketLeft(work: Work, files: Extract<Files, { readonly kind: "own" }>, workerGone: boolean): boolean {
  const named = `${bucketText(files.bucket)}: `;
  // The data kept by choice is named all the same: this run is the last that can name the folders, since the removal after it takes the database that records them.
  if (work.data === "keep") return note(work, { object: "Bucket", state: "keep", detail: `${named}${WORDS.ownBucketKept}; ${foldersWords(files.folders, "keep")}` });

  if (!workerGone) return note(work, { object: "Bucket", state: "stay", detail: `${named}${work.mode === "plan" ? WORDS.ownBucketKeptPlanned : WORDS.ownBucketKept}` });

  if (work.mode === "plan") return note(work, { object: "Bucket", state: "stay", detail: `${named}${WORDS.ownBucketPlanned}; ${foldersWords(files.folders, "plan")}` });

  return note(work, { object: "Bucket", state: "stay", detail: `${named}${WORDS.ownBucket}; ${foldersWords(files.folders, "apply")}` });
}

/**
 * The sites' files of the bucket poplin made: every object, counted with its bytes, then the bucket, while the Worker that binds it still stands to say it is the install's. A run that leaves the bucket does not list what it holds.
 *
 * @param why - `own` is whether the bucket is the install's own, by the Worker's binding or, with no Worker, by its name under the typed confirmation; `bound` whether a Worker stood; `keysWent` whether every key's row went through
 * @param files - the buckets and the objects as the look read them
 */
async function removeFiles(work: Work, why: { readonly own: boolean; readonly bound: boolean; readonly keysWent: boolean }, files: Extract<Files, { readonly kind: "made" }>): Promise<boolean> {
  const name = bucketWords(INSTALL_OBJECTS.bucket, files.jurisdiction);
  const { buckets, objects } = files;
  if (!buckets.ok) return unlistedBucket(work, why, buckets, name);

  if (!madeStands(buckets)) return true;

  const leaves = !why.own || work.data === "keep";
  // With the Worker gone, the bucket is the record that a token of the upload key's name is the install's: it stays while a key could not go, and the run after takes both.
  if (!why.bound && !why.keysWent && !leaves) return note(work, { object: "R2 bucket", state: "not-run", detail: `${unread(name, false)}: ${WORDS.bucketRecordStands}` });

  if (leaves && work.mode === "apply") return left(work, "R2 bucket", unread(name, why.bound), why.own);

  // The objects were read where the run may remove them; a run that leaves the bucket read none.
  if (objects === undefined) return left(work, "R2 bucket", unread(name, why.bound), why.own);

  // A bucket that went between the two reads is gone, which is no failure.
  if (!objects.ok && objects.failure === "refused" && objects.status === NOT_FOUND) return note(work, { object: "R2 bucket", state: "gone", detail: name });

  if (!objects.ok) return uncounted(work, "R2 bucket", unread(name, why.bound), { own: why.own, leaves, behind: WORDS.workerStands }, objects);

  const held = { count: objects.value.length, bytes: objects.value.reduce((sum, object) => sum + (object.size ?? 0), 0) };
  const named = `${name} (files: ${held.count}, ${showBytes(held.bytes)}${why.bound ? "" : `; ${BY_NAME}`})`;

  return leaves ? left(work, "R2 bucket", named, why.own, held) : emptiedAndGone(work, objects.value, named, held, files.jurisdiction);
}

/**
 * The files' rows by where the files are: the bucket poplin made goes where the run may take it; the person's own bucket is read for its folders;
 * a bucket the Worker binds in a jurisdiction this removal cannot read stays, with the Worker as its record, unless the run leaves it anyway, as another install's or by the data choice.
 */
async function filesRemoved(work: Work, files: Files, why: { readonly own: boolean; readonly bound: boolean; readonly keysWent: boolean }): Promise<boolean> {
  if (files.kind === "made") return removeFiles(work, why, files);

  if (files.kind === "own") return ownFoldersRead(work, files);

  const name = bucketWords(INSTALL_OBJECTS.bucket, files.jurisdiction);
  if (!why.own || work.data === "keep") return left(work, "R2 bucket", name, why.own);

  return note(work, { object: "R2 bucket", state: "fail", detail: `${name}: ${WORDS.beyondJurisdiction}` });
}

/** Every object of the bucket poplin made, one call each, then the bucket: a file that would not go leaves the bucket's row with the count that went before it. */
async function emptiedAndGone(work: Work, objects: readonly { readonly key?: string; readonly size?: number }[], named: string, held: Held, jurisdiction: Jurisdiction | undefined): Promise<boolean> {
  const { connection, accountId } = work.place;
  const name = INSTALL_OBJECTS.bucket;
  const emptied = await removeOwn(
    work,
    { ok: true, value: objects },
    (object) => object.key,
    (object) => callCloudflare(connection, (api) => new BaseObjects(api).delete(object.key ?? "", { account_id: accountId, bucket_name: name, "cf-r2-jurisdiction": jurisdiction })),
  );
  if (!emptied.ok) return failed(work, "R2 bucket", emptied, { named: bucketWords(name, jurisdiction), before: [`${emptied.names.length} of the ${held.count} files`] });

  const bucket = await removeOwn(work, { ok: true, value: [named] }, (bucketName) => bucketName, () => callCloudflare(connection, (api) => new BaseBuckets(api).delete(name, { account_id: accountId, "cf-r2-jurisdiction": jurisdiction })));

  return settled(work, "R2 bucket", bucket, held, false, bucketWords(name, jurisdiction));
}

/**
 * The row of the bucket poplin makes where the buckets could not be listed. With the Worker gone, nothing says the files were in it: a list Cloudflare denied, R2 off or the right missing, reads as no such bucket.
 * The bucket a run keeps by choice, or leaves as another install's, is left unread: the list holds nothing back. A run that would remove it is blocked by the list, and the Worker stays as its record.
 */
function unlistedBucket(work: Work, why: { readonly own: boolean; readonly bound: boolean }, buckets: Extract<Buckets, { readonly ok: false }>, name: string): boolean {
  if (!why.bound) return true;

  if (work.data === "keep" || !why.own) return left(work, "R2 bucket", name, why.own);

  return failed(work, "R2 bucket", buckets, { named: name });
}

/**
 * The install's folders, as the database the Worker binds records them, read before anything goes: the bucket is the person's, so the record is all a hand has to go by afterwards.
 * A database with no table of poplin's recorded nothing; one whose tables are somebody else's, or that did not answer, is unread, and the run holds it with the Worker; one that is gone keeps no record.
 * A database of the person's own is read with the token the line gave, and is unread without one.
 * A run that keeps the data reads them too: it is the last that can, since the removal after it takes the database that records them.
 */
async function foldersOf(work: Work, records: Bound["records"]): Promise<Folders> {
  if (records === undefined) return { kind: "lost" };

  if (records.kind === "libsql") return ownFoldersOf(work, records.database);

  const holder = await readHolder(work.place.connection, work.place.accountId, records.id);
  if (!holder.ok) return holder.failure === "refused" && holder.status === NOT_FOUND ? { kind: "lost" } : { kind: "refused", failure: holder };

  if (holder.value === "empty") return { kind: "read", names: [] };

  return holder.value === "other" ? { kind: "unread", why: WORDS.foreignTables } : installFolders(work, records.id);
}

/** The install's folders as a database of the person's own records them: read with the token the line gave; one whose tables are somebody else's, or that did not answer, is unread. */
async function ownFoldersOf(work: Work, database: OwnDatabase): Promise<Folders> {
  if (work.token === undefined) return { kind: "unread", why: WORDS.noToken };

  const place = databasePlaceOf(database, work.token);
  const tables = await tablesOf(place, work.reach);
  if (tables.kind === "unread") return tables;

  if (tables.kind === "empty") return { kind: "read", names: [] };

  return tables.kind === "foreign" ? { kind: "unread", why: WORDS.foreignTables } : ownInstallFolders(ownRecords(place, work.reach));
}

/** Every folder the database records as the install's, by name; refused where Cloudflare refused the read, and unread where the answer is not a list of folders of the shape the install writes. */
async function installFolders(work: Work, id: string): Promise<Folders> {
  const asked = await callCloudflare(work.place.connection, (api) => Array.fromAsync(new BaseDatabase(api).query(id, { account_id: work.place.accountId, sql: INSTALL_FOLDERS })));
  if (!asked.ok) return { kind: "refused", failure: asked };

  const answer = v.safeParse(FOLDERS_ANSWER, asked.value);

  return answer.success ? { kind: "read", names: answer.output[0].results.map((row) => row.folder) } : { kind: "unread", why: WORDS.foldersUnshaped };
}

/** Every folder a database of the person's own records as the install's, by name, in one read-only batch; unread where the server refused, or the answer is not a list of folders of the shape the install writes. */
async function ownInstallFolders(records: Reached): Promise<Folders> {
  try {
    const [asked] = await readBatch(records.driver, [{ sql: INSTALL_FOLDERS, params: [] }]);
    const answer = v.safeParse(OWN_FOLDERS_ANSWER, asked?.rows ?? []);

    return answer.success ? { kind: "read", names: answer.output.map((row) => row.folder) } : { kind: "unread", why: WORDS.foldersUnshaped };
  } catch (error) {
    const untaken = untakenOf(records, error);

    return { kind: "unread", why: untaken.failure === "server" ? untaken.why : WORDS.foldersUnshaped };
  }
}

/** How many sites a database holds; `undefined` where it does not say, as one no Worker ever opened, or one whose day of free use is over. */
async function sitesIn(work: Work, id: string): Promise<number | undefined> {
  const driver = apiDriver(work.place.connection, { accountId: work.place.accountId, databaseId: id });

  try {
    const [counted] = await driver.batch([{ sql: SITES_COUNT, params: [] }]);
    const sites = counted?.rows[0]?.sites;

    return typeof sites === "number" ? sites : undefined;
  } catch (error) {
    if (error instanceof ApiRefused || error instanceof AllowanceSpent) return undefined;

    throw error;
  }
}

/**
 * Read what a database says of itself before it goes.
 *
 * @param bound - whether a Worker stood and was bound to it; with none, the name is all that says the database is poplin's, and its tables say whether it is
 * @returns whose it is by its tables, where no Worker was bound to it, and how many sites it holds, which only one that may be poplin's is asked; or the read that failed
 */
async function databaseFacts(work: Work, id: string, bound: boolean): Promise<CloudflareFailure | { readonly holder: DatabaseHolder | undefined; readonly sites: number | undefined }> {
  const read = bound ? undefined : await readHolder(work.place.connection, work.place.accountId, id);
  if (read?.ok === false) return read;

  const holder = read?.value;

  return { holder, sites: holder === "empty" || holder === "other" ? undefined : await sitesIn(work, id) };
}

/** Whether the look reads what the database holds: for a dry run's count, and where the run may remove it, which is the install's own and was told to go. A Worker that will not go leaves it all the same, which the run finds out as it goes. */
function readsDatabase(work: Work, own: boolean): boolean {
  return work.mode === "plan" || (own && work.data === "remove");
}

/**
 * The database as the look reads it: the person's own, which the run reads nothing of; else the plan that names the one of poplin's name, and what it says of itself where the run may remove it.
 *
 * @param bound - the records the Worker's bindings name, where a Worker stood; `undefined` with none, where the name is all that matched it
 */
async function readDatabase(work: Work, bound: { readonly records: Bound["records"]; readonly stands: boolean }): Promise<DatabaseRead> {
  if (bound.records?.kind === "libsql") return { kind: "own", database: bound.records.database };

  const found = await syncDatabase(work.place.connection, work.place.accountId, "plan");
  if (!found.ok || found.id === undefined) return { kind: "made", found, facts: undefined };

  const own = !bound.stands || bound.records?.id === found.id;

  return { kind: "made", found, facts: readsDatabase(work, own) ? await databaseFacts(work, found.id, bound.stands) : undefined };
}

/**
 * The row of a database of the person's own, which a removal touches nothing of: what stays in it, and the records to remove by hand where the data was to go.
 * The records are named once the Worker that read them is gone, which a dry run says the run will ask; where the Worker stays, the record of what failed, the records stay with it, and the dry run says so too.
 */
function ownDatabaseLeft(work: Work, database: OwnDatabase, workerGone: boolean): boolean {
  const named = `${databaseText(database)}: `;
  if (work.data === "keep") return note(work, { object: "Database", state: "keep", detail: `${named}${WORDS.ownDatabaseKept}` });

  if (!workerGone) return note(work, { object: "Database", state: "stay", detail: `${named}${work.mode === "plan" ? WORDS.ownDatabaseKeptPlanned : WORDS.ownDatabaseKept}` });

  if (work.mode === "plan") return note(work, { object: "Database", state: "stay", detail: `${named}${WORDS.ownDatabasePlanned}; ${WORDS.ownRecordsPlanned}` });

  return note(work, { object: "Database", state: "stay", detail: `${named}${WORDS.ownDatabase}; ${WORDS.ownRecords}` });
}

/**
 * The database, with every record, and how many sites it holds; it goes last, once its record went. The person's own is left as it is, and its row says so.
 *
 * @param why - `boundId` is the id the Worker's binding named, where a Worker stood (`bound`); `free` whether its record went, and `behind` what that record is where it did not: the Worker, or with none the bucket poplin made
 */
async function removeDatabase(work: Work, why: { readonly boundId: string | undefined; readonly bound: boolean; readonly free: boolean; readonly behind: string }, looked: DatabaseRead): Promise<boolean> {
  const name = INSTALL_OBJECTS.database;
  if (looked.kind === "own") return ownDatabaseLeft(work, looked.database, why.free);

  const { found } = looked;
  if (!found.ok) return found.failure === "no-id" ? note(work, { object: "D1 database", state: "fail", detail: "Cloudflare returned no database id" }) : failed(work, "D1 database", found, { named: name });

  const { id } = found;
  if (id === undefined) return true;

  const own = !why.bound || why.boundId === id;
  const leaves = !own || work.data === "keep" || !why.free;
  // The facts were read where the run may remove the database; a run that leaves it read none.
  const read = looked.facts;
  if ((leaves && work.mode === "apply") || read === undefined) return left(work, "D1 database", unread(name, why.bound), own, {}, why.behind);

  if ("ok" in read) return uncounted(work, "D1 database", unread(name, why.bound), { own, leaves, behind: why.behind }, read);

  return databaseGoes(work, id, read, { own, leaves, behind: why.behind });
}

/** The database's row once what it says of itself is read: another holder's stays, one the run leaves is left with its count, and poplin's own goes. */
async function databaseGoes(work: Work, id: string, read: Exclude<Awaited<ReturnType<typeof databaseFacts>>, CloudflareFailure>, why: { readonly own: boolean; readonly leaves: boolean; readonly behind: string }): Promise<boolean> {
  const { connection, accountId } = work.place;
  const name = INSTALL_OBJECTS.database;
  const { holder, sites } = read;
  if (holder === "other") return note(work, { object: "D1 database", state: "skip", detail: `${name}: ${holderWords(holder)}: ${WORDS.stays}` });

  const held = sites === undefined ? {} : { count: sites };
  const facts = [...(sites === undefined ? [] : [`sites: ${sites}`]), ...(holder === undefined ? [] : [holderWords(holder)])];
  const named = facts.length === 0 ? name : `${name} (${facts.join("; ")})`;
  if (why.leaves) return left(work, "D1 database", named, why.own, held, why.behind);

  const taken = await removeOwn(work, { ok: true, value: [named] }, (databaseName) => databaseName, () => callCloudflare(connection, (api) => new BaseDatabase(api).delete(id, { account_id: accountId })));

  return settled(work, "D1 database", taken, held, false, name);
}

/** The bucket poplin made as the Worker binds it, where it binds one: its name and its jurisdiction. */
function madeBucketOf(bound: Bound): Bucket | undefined {
  return bound.files?.kind === "r2" ? bound.files.bucket : undefined;
}

/**
 * What a person types to say the plan is meant, read off its rows: the dashboard's host, or the Worker's name with the account's, for an install whose Worker stands;
 * with the Worker gone, the bucket's name where the bucket or the upload key it vouches for goes, else the database's name where it goes; nothing where the plan takes none of them.
 */
function wordOf(found: Removable<Place>, rows: readonly RemovalRow[]): string | undefined {
  if (found.state === "whole") return new URL(found.address).host;

  if (found.state === "started") return `${SCRIPT}@${found.place.accountId}`;

  const goes = (object: Kind): boolean => rows.some((row) => row.object === object && row.state === "remove");
  if (goes("R2 bucket") || goes("Upload key")) return INSTALL_OBJECTS.bucket;

  return goes("D1 database") ? INSTALL_OBJECTS.database : undefined;
}

/** What was typed, as a host is compared: without the scheme, a trailing slash, or capitals; nothing where the line gave no word. */
function typedOf(text: string | undefined): string | undefined {
  return text
    ?.trim()
    .toLowerCase()
    .replace(/^https:\/\//, "")
    .replace(/\/$/, "");
}

/** Find the domain's zone in the account, for an install under a domain; an install without one has none. */
async function zoneOf(place: Place, where: Where): Promise<CloudflareResult<string | undefined>> {
  if (where.kind !== "domain") return { ok: true, value: undefined };

  const zones = await findZones(place.connection, where.layout.domain);

  return zones.ok ? { ok: true, value: zones.value.find((zone) => zone.accountId === place.accountId)?.id } : zones;
}

/** Why an install that is set is not the one the place names, where it answers at an address of the other kind or of another domain; `undefined` for one that is. */
function otherPlace(found: Removable<Place>, where: Where, bindings: readonly ListedBinding[]): { readonly words: string; readonly where: Where } | undefined {
  if (found.state !== "whole") return undefined;

  const at = placeAt(bindings, where, undefined);
  if (samePlace(at, where)) return undefined;

  const placed = (place: Where): string => (place.kind === "domain" ? `under ${place.layout.domain}` : "without a domain");
  const give = placeWords(at, "remove").join(" ");

  return { words: `The install in this account is ${placed(at)}, not ${placed(where)}. Pass ${give}. Nothing changed.`, where: at };
}

/** What points at the Worker, by the kind of install: the zone's routes, records, and rules, or the two forwarders. */
async function removeReach(work: Work, reach: Reach | undefined): Promise<void> {
  if (reach === undefined) return;

  if (reach.kind === "forwarders") {
    await removeOwnForwarders(work, reach.planned);

    return;
  }

  await removeRoutes(work, reach.id, reach.routes);
  await removeRecords(work, reach.id, reach.records);
  await removeRules(work, reach.id, reach.rules);
}

/**
 * Read every list the removal goes by, before anything goes.
 *
 * @param bound - what the Worker that stands is bound to, where one stands
 * @returns the lists; or the first one Cloudflare did not answer, which stops the run: one it denied is an answer, which the kind's row says
 */
async function lookAt(work: Work, stands: boolean, bound: Bound): Promise<Looked | CloudflareFailure> {
  const reach = await readReach(work);
  const access = await readAccess(work);
  const alerts = await listAlerts(work.place.connection, work.place.accountId);
  const tokens = await listTokens(work);
  const workflows = await listWorkflows(work);
  const files = await readFiles(work, stands, bound);
  const database = await readDatabase(work, { records: bound.records, stands });
  const looked: Looked = { reach, access, alerts, tokens, workflows, files, database };

  return unansweredOf(looked) ?? looked;
}

/** What sends visitors to the Worker, as the look reads it: the forwarders without a domain; a zone's routes, records, and rules under one; nothing for a domain whose zone is not in the account. */
async function readReach(work: Work): Promise<Reach | undefined> {
  if (work.kind === "no-domain") return { kind: "forwarders", planned: await planForwarders(work) };

  return work.zoneId === undefined ? undefined : readZone(work, work.zoneId);
}

/**
 * The first list of the look that Cloudflare did not answer; `undefined` where every one did.
 *
 * An account whose Access is off answered. The objects are counted for a dry run that leaves them, and a count that failed is no stop; a bucket gone since the list answered 404, which its row says.
 * What a database says of itself has a row of its own.
 */
function unansweredOf(looked: Looked): CloudflareFailure | undefined {
  const { files, database, access } = looked;
  const applications = !access.applications.ok && isAccessOff(access.applications) ? undefined : access.applications;
  const found = database.kind === "own" || database.found.ok || database.found.failure === "no-id" ? undefined : database.found;
  const answers: readonly (Answer | undefined)[] = [
    ...reachAnswers(looked.reach),
    applications,
    "policies" in access ? access.policies : undefined,
    looked.alerts,
    looked.tokens,
    looked.workflows,
    ...fileAnswers(files),
    found,
  ];

  return answers.find((answer): answer is CloudflareFailure => answer !== undefined && !answer.ok && !isDenied(answer));
}

/** What the reads of what sends visitors to the Worker answered: the forwarders' plan, or the zone's three lists, each phase's read among them. */
function reachAnswers(reach: Reach | undefined): readonly (Answer | undefined)[] {
  if (reach === undefined) return [];

  if (reach.kind === "forwarders") return [reach.planned];

  return [reach.routes, reach.records, ...reach.rules.map((read) => ("read" in read ? read.read : undefined))];
}

/** The lists the files' read made, which the run goes by: the buckets and the objects it may remove; the folders' read where Cloudflare answered it; none for a bucket beyond the removal's reach. */
function fileAnswers(files: Files): readonly (Answer | undefined)[] {
  if (files.kind === "made") return [files.buckets, files.needed && !isGone(files.objects) ? files.objects : undefined];

  return files.kind === "own" && files.folders.kind === "refused" ? [files.folders.failure] : [];
}

/** Whether a list of a bucket's objects says the bucket is gone, which is an answer, not a failure. */
function isGone(objects: Listing<typeof listObjects> | undefined): boolean {
  return objects !== undefined && !objects.ok && objects.failure === "refused" && objects.status === NOT_FOUND;
}

/**
 * The install's files as the look reads them: of a bucket of the person's own, the folders the database records, which the run touches nothing of;
 * else the buckets, and the objects of poplin's, counted for a dry run and needed where the run may remove them.
 */
async function readFiles(work: Work, stands: boolean, bound: Bound): Promise<Files> {
  if (bound.files?.kind === "s3") return { kind: "own", bucket: bound.files.bucket, folders: await foldersOf(work, bound.records) };

  // The bucket is listed and emptied in the jurisdiction the Worker binds it in, which only its binding says; with the Worker gone, the account's own.
  const made = madeBucketOf(bound);
  const jurisdiction = made?.jurisdiction;
  if (jurisdiction !== undefined && !isJurisdiction(jurisdiction)) return { kind: "elsewhere", jurisdiction };

  const buckets = await listBuckets(work.place.connection, work.place.accountId, jurisdiction);
  const needed = (!stands || made?.name === INSTALL_OBJECTS.bucket) && work.data === "remove";
  const objects = madeStands(buckets) && (needed || work.mode === "plan") ? await listObjects(work, jurisdiction) : undefined;

  return { kind: "made", buckets, objects, needed, jurisdiction };
}

/**
 * Remove each kind from the lists the look read, in the order of the file's head: the keys and the files go while the Worker still stands as the record that they are poplin's, and the Worker goes once they went.
 * Where a row of theirs failed or was blocked the Worker stays for the run after, so that nothing of the install's is left with nothing to say whose it is, but a key whose binding went before its token could be deleted,
 * which is left to the person's judgment; data kept by choice is no such row. The database goes last.
 */
async function removeAll(work: Work, looked: Looked, worker: { readonly stands: boolean; readonly bound: Bound; readonly bindings: readonly ListedBinding[] }): Promise<void> {
  const { stands, bound, bindings } = worker;
  await removeReach(work, looked.reach);
  await removeAccess(work, looked.access);
  await removeAlerts(work, looked.alerts);
  const keysWent = await removeKeys(work, uploadKeyOf(stands, looked.files), looked.tokens, { stands, bindings, keyBindings: bound.keyBindings });
  const filesWent = await filesRemoved(work, looked.files, { own: !stands || madeBucketOf(bound)?.name === INSTALL_OBJECTS.bucket, bound: stands, keysWent });
  await removeWorkflow(work, looked.workflows);
  const workerGone = await removeWorker(work, stands, keysWent && filesWent);
  if (looked.files.kind === "own" && filesWent) ownBucketLeft(work, looked.files, workerGone);

  // The database goes last, once its record went: the Worker while one stands, else the bucket poplin made.
  const record = stands ? { free: workerGone, behind: WORDS.workerStands } : { free: filesWent, behind: WORDS.bucketStands };
  await removeDatabase(work, { boundId: bound.records?.kind === "d1" ? bound.records.id : undefined, bound: stands, ...record }, looked.database);
}

/** What a run came to, from what it gathered. Each permission a blocked row names is a block too, once. */
function done(work: Work, confirm: string | undefined): Removed<Where> {
  const rights = [...new Set(work.rows.flatMap((row) => (row.state === "block" && row.right !== undefined ? [row.right] : [])))];
  const blocked = rights.map((right): Blocked => ({ what: "right_lacking", right, words: `${WORDS.lacks} ${right}`, address: work.form }));

  return { ok: true, rows: work.rows, blocked, confirm, ready: !work.rows.some((row) => UNDONE.has(row.state)) };
}

/**
 * The install's Worker, read anew: time passed since the look, and whether one stands and is poplin's decides what may go; an install that answers at another place is sent there, with the line its Worker says.
 *
 * @returns its bindings, none with no Worker standing; or why nothing is removed: no answer, a Worker that came, went, or changed hands since the look, or an install of another place
 */
async function workerNow(found: Removable<Place>, where: Where): Promise<{ readonly bindings: readonly ListedBinding[] | undefined; readonly bound: Bound } | Extract<Removed<Where>, { readonly ok: false }>> {
  const { place } = found;
  const bindings = await readWorker(place.connection, { accountId: place.accountId, script: SCRIPT });
  if (!bindings.ok) return { ok: false, why: "unreachable", words: WORDS.unreachable };

  const stood = found.state === "whole" || found.state === "started";
  const stands = bindings.value !== undefined;
  const bound = boundOf(bindings.value ?? []);
  if (stands !== stood || (bindings.value !== undefined && (!isOwn(bindings.value) || bound.held !== undefined))) return { ok: false, why: "changed", words: WORDS.changed };

  const other = otherPlace(found, where, bindings.value ?? []);

  return other === undefined ? { bindings: bindings.value, bound } : { ok: false, why: "other_place", ...other };
}

/**
 * Remove an install, or with a dry run list what a run would remove.
 *
 * @param where - the place the person named: its kind says which objects point at the Worker, and an install that is set must answer there
 * @param formOf - the address of the token's form, where a permission is added, by where the Worker's files and records are: no R2 right for a bucket of the person's own, no D1 right for a database of theirs
 * @param reach - what the run reaches a database of the person's own through
 * @param say - told each row as it is settled
 * @returns the rows in the order removed and what to type to confirm, where the plan asks a word; or why nothing was removed: no answer, an install of another place,
 * a run whose `confirmed` is not what its plan asks (a word for a plan that asks none included), or a Worker that came, went, or changed hands since the look
 */
export async function removeInstall(
  found: Removable<Place>,
  where: Where,
  removal: Removal,
  formOf: (bound: { readonly files: "r2" | "s3"; readonly records: "d1" | "libsql" }) => string,
  reach: WorldReach,
  say: (row: RemovalRow) => void,
): Promise<Removed<Where>> {
  const { place } = found;
  const read = await workerNow(found, where);
  if ("ok" in read) return read;

  const stands = read.bindings !== undefined;
  const bindings = read.bindings ?? [];
  const zone = await zoneOf(place, where);
  if (!zone.ok) return { ok: false, why: "unreachable", words: WORDS.unreachable };

  const { bound } = read;
  const form = formOf({ files: bound.files?.kind === "s3" ? "s3" : "r2", records: bound.records?.kind === "libsql" ? "libsql" : "d1" });
  const work: Work = { mode: removal.run === "apply" ? "apply" : "plan", place, data: removal.data, kind: where.kind, zoneId: zone.value, form, token: where.databaseToken?.value, reach, rows: [], say };
  // Every list first: a run that started on one Cloudflare did not answer would remove around what it could not see.
  const looked = await lookAt(work, stands, bound);
  if ("failure" in looked) return { ok: false, why: "unreachable", words: WORDS.unreachable };

  const worker = { stands, bound, bindings };
  const confirm = await wordFor(found, work, looked, worker);
  if (removal.run === "apply" && typedOf(removal.confirmed) !== confirm) {
    // Three stops in one: a word for a plan that asks none, no word for a plan that asks one, and a word that is not the plan's.
    const mismatch = removal.confirmed === undefined ? `${WORDS.noWordGiven} ${confirm}.` : `${WORDS.notConfirmed} ${confirm}.`;

    return { ok: false, why: "not_confirmed", words: `${confirm === undefined ? WORDS.noWordAsked : mismatch} Nothing changed.` };
  }

  await removeAll(work, looked, worker);
  leftRows(work);

  return done(work, confirm);
}

/** The word the plan asks: the rows a dry run shows decide it, and a run checks the word it was given against the plan it is about to run, so a word typed for another plan is refused before anything goes. */
async function wordFor(found: Removable<Place>, work: Work, looked: Looked, worker: Parameters<typeof removeAll>[2]): Promise<string | undefined> {
  const planned: Work = { ...work, mode: "plan", rows: [], say: () => undefined };
  await removeAll(planned, looked, worker);

  return wordOf(found, planned.rows);
}

/** The rows of what every removal leaves: the zone's bot switches, the account's login methods and subdomain, and the token that ran it. */
function leftRows(work: Work): void {
  if (work.kind === "domain") note(work, { object: "Bot settings", state: "stay", detail: WORDS.bots });

  note(work, { object: "Login method", state: "stay", detail: WORDS.methods });
  note(work, { object: SUBDOMAIN_ROW, state: "stay", detail: WORDS.subdomain });
  note(work, { object: "Account token", state: "stay", detail: WORDS.token });
}
