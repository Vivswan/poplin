// What a token finds of poplin in an account, read before an install makes anything. Every name is fixed, so an install is found by its names and by the marks its own Worker carries.
//
//   1  the account     the one the domain's zone is in, or the one the token shows
//   2  the Worker      `poplin`: none, poplin's own by its bindings, an install's that lost a binding, or somebody else's
//                      one that is not set yet says where it was started for, and a place of another kind, or under another domain, is refused
//   3  the version     of the Worker's code, whole or started, from the binding every upload states: no call of its own
//   4  the database    `poplin`, by its name; a look for an install that keeps its records in a database of the person's own reads none: one named so, or one whose Worker says so
//   5  the bucket      `poplin-sites`, by its name; a refusal here says the token lacks the storage right, or that storage is switched off
//                      a repair's look reads none: a repair makes no bucket, so its token is asked for no storage permission
//                      nor does a look for an install that keeps its files in a bucket of the person's own: one named so, or one whose Worker says so
//   6  Access          whether the login product is switched on, which no API does
//
// The Worker is poplin's when `WORKER_NAME` is its own name and its bucket, database, and Workflow are bound; the bucket is `SITES`, or `STORAGE`, the one of the person's own, and the database `DB`, or `DATABASE`, the one of theirs.
// It is set once `ZONE` reads as an install and `ACCOUNT_ID` is there.
// Until then it also carries `INSTALL_PLACE`, which its first upload states: without it nothing says which kind of install the run that made it was.
// For about a second after an upload, Cloudflare's settings can list a Worker without the bindings its new version holds. So a Worker that reads as not poplin's is read again, by the one settled read every piece uses, before it is told as held.
// Its sentence names the wait first: where the settings trail longer, the Worker is poplin's own, and the same command goes on a minute later.
// Nothing here changes anything. Of the texts the account holds, an answer tells three, each read first: the place as a domain, the version as a released one, and an account's name on one line.

import { bucketText } from "@poplin/app/src/console/settings/storage-fact";
import { type Blocked, type Found, optionWords, type Question, type Reach, type Read, type Token } from "@poplin/core/src/install/installer";
import { newestPinned } from "@poplin/core/src/records/release";
import { BaseAccounts } from "cloudflare/resources/accounts/accounts";
import { BaseDatabase } from "cloudflare/resources/d1/database/database";
import { dequal } from "dequal/lite";
import { projectReleases } from "../../release/publish/release-source";
import { readRelease } from "../../release/update/release-mark";
import { isAccessOff, readLoginFacts } from "../pieces/access/access";
import { isJurisdiction, listBuckets, planBucket } from "../pieces/bucket/bucket";
import { type KeptStorage, type NamedBucket, type OwnBucket, type PartlyBucket, type ReadStorage, readStorageBinding, type StorageAnswer, type StorageKey } from "../pieces/bucket/own-bucket";
import { type CloudflareFailure, type CloudflareResult, type Connection, callCloudflare, everyItem, findZones, isDenied } from "../client";
import { planDatabase } from "../pieces/database/database";
import { type DatabaseAnswer, databaseText, type KeptDatabase, type OwnDatabase, type PartlyDatabase, type ReadDatabase, readDatabaseBinding } from "../pieces/database/own-database";
import { INSTALL_KEYS, INSTALL_OBJECTS, KEY_KINDS } from "../install-objects";
import type { Bucket } from "../key/rights";
import { workflowNameOf } from "../../jobs/workflow-name";
import type { DomainLayout } from "../../../with-domain/layout";
import { jsonValueOf, type ListedBinding, readSettled } from "../pieces/variables/variables";
import { readStartedPlace } from "../kind/started-place";
import { riderOf } from "./waits";
import { type BoundInstall, readInstallBinding } from "../kind/zone-binding";

/** The name of the install's Worker. */
const SCRIPT = INSTALL_OBJECTS.worker;

/** Cloudflare's dashboard, where a person does what no API does. */
const DASHBOARD = "https://dash.cloudflare.com";

/** The buckets of an account as a look that reads none has them: no bucket of poplin's name is told. */
const NO_BUCKETS: Awaited<ReturnType<typeof listBuckets>> = { ok: true, value: [] };

/** The databases of an account as a look that reads none has them: no database of poplin's name is told. */
const NO_DATABASES: CloudflareResult<readonly { readonly uuid?: string; readonly name?: string }[]> = { ok: true, value: [] };

/** What the Worker of an install is bound to beside its name, each as a person is told it: the bucket is one of two bindings, the install's own or the person's. */
const BOUND = [
  {
    any: [
      { name: INSTALL_OBJECTS.bucketBinding, type: "r2_bucket" },
      { name: INSTALL_OBJECTS.storageBinding, type: "json" },
    ],
    told: `${INSTALL_OBJECTS.bucketBinding} (R2 bucket ${INSTALL_OBJECTS.bucket}) or ${INSTALL_OBJECTS.storageBinding} (a bucket of your own)`,
  },
  {
    any: [
      { name: INSTALL_OBJECTS.databaseBinding, type: "d1" },
      { name: INSTALL_OBJECTS.ownDatabaseBinding, type: "json" },
    ],
    told: `${INSTALL_OBJECTS.databaseBinding} (D1 database ${INSTALL_OBJECTS.database}) or ${INSTALL_OBJECTS.ownDatabaseBinding} (a database of your own)`,
  },
  { any: [{ name: INSTALL_OBJECTS.jobsBinding, type: "workflow" }], told: `${INSTALL_OBJECTS.jobsBinding} (Workflow ${workflowNameOf(SCRIPT)}, class ${INSTALL_OBJECTS.jobsClass})` },
] as const;

/** What a Worker that is not set carries beside those, as a person is told it. */
const PLACE_TOLD = `${INSTALL_OBJECTS.placeBinding} (plain text: the domain the install was started under, or none)`;

/** A list as a sentence says it. */
const LISTED = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/** A run of control characters, which no line told to a person holds. */
const CONTROL_RUN = /\p{Cc}+/gu;

/** What each state is told in. */
const WORDS = {
  badStorage: "This account's Worker has a STORAGE variable that names no bucket this install can use: set it right on the Worker's Settings page, or install again",
  badKey: "This account's Worker has a binding of a key's name that is no secret, which the install reads as no key: set it right on the Worker's Settings page, or install again",
  badDatabase: "This account's Worker has a DATABASE variable that names no database this install can use: set it right on the Worker's Settings page, or install again",
  token: "Cloudflare refused the account token, or it can access no account.",
  otherAccount: "The account token cannot access that account.",
  unreachable: "Cloudflare gave no valid response.",
  held: `This account has a Worker named ${SCRIPT} that is not marked as poplin's, so nothing changes it. If you just installed or updated poplin, wait a minute and rerun. Otherwise rename it in the Cloudflare dashboard, then rerun.`,
  twoBuckets: `This account's Worker binds both ${INSTALL_OBJECTS.bucketBinding}, the bucket poplin made, and ${INSTALL_OBJECTS.storageBinding}, a bucket of your own: remove one on the Worker's Bindings page, then rerun`,
  twoDatabases: `This account's Worker binds both ${INSTALL_OBJECTS.databaseBinding}, the database poplin made, and ${INSTALL_OBJECTS.ownDatabaseBinding}, a database of your own: remove one on the Worker's Bindings page, then rerun`,
  storage: "R2 is not enabled for this account, or the account token cannot use it. Enable R2 in the Cloudflare dashboard, and check that the token has Workers R2 Storage: Edit.",
  loginOff: "Access is not enabled for this account. Open Zero Trust and choose a plan (Free works). Until then nobody can log in.",
  lacks: "The account token lacks",
} as const;

/** What a repair's and a removal's held stop says to run again: the run itself, which reads the Worker's bindings anew. */
const RUN_WORDS = { repair: "repair", remove: "removal" } as const;

/**
 * What a line says beside the place: `account` is the account a person named, where the token shows more than one, and `subdomain` the name they gave for the account's free address, which an install makes in an
 * account that has none, each with what chose it. `storage` is where the files go and `database` where the records go, which an install alone is asked; `storageKey` is the key of a bucket of the person's own and
 * `databaseToken` the token of a database of theirs, each where the line gave one, which an install writes and a repair writes anew. A token from its variable is checked for its shape where the records are
 * first read with it: at the read for an install whose line names such a database, at the look for every other line, which asks for the token anew where the variable holds a text of no token's shape.
 */
interface Beside {
  readonly account: Chosen<string> | undefined;
  readonly subdomain: Chosen<string> | undefined;
  readonly storage: StorageAnswer;
  readonly storageKey: StorageKey | undefined;
  readonly database: DatabaseAnswer;
  readonly databaseToken: Chosen<string> | undefined;
}

/** Where an install goes: under a domain of the person's own, or on the account's free address; with what the line said beside it. */
export type Where = ({ readonly kind: "domain"; readonly layout: DomainLayout } | { readonly kind: "no-domain" }) & Beside;

/** A selector a run was given, and by what: the line, an option or a person's answer to a question, which a command named next repeats; or the variable, which the next run's environment holds as well. */
export type Chosen<Value> = { readonly value: Value; readonly from: "line" | "variable" };

/** What a token showed: the way to Cloudflare with it, the account the install is in or goes to, and in `runs` the release the code of its Worker states, where one stands and states one. It holds the token, so a place written as JSON writes nothing. */
export interface Place {
  /** The way to Cloudflare with the token. */
  readonly connection: Connection;

  /** The account the install is in, or goes to. */
  readonly accountId: string;

  /** The release the code of the install's Worker states, where one stands and states one. */
  readonly runs: string | undefined;

  /** Whether the look saw an earlier install's records in a database of the person's own, so that a yes to the leftover covers them; a run adopts no records the look did not show. */
  readonly recordsSeen: boolean;

  /** Nothing: a place holds the token, and no JSON of a run carries it. */
  readonly toJSON: () => undefined;
}

/**
 * Reads the folder of a bucket of the person's own before an install: empty, held with the line that says so, or unread with the line that says why.
 *
 * @param resumed - whether the install was started before, so its own objects hold the folder, and an object it cannot read is moved out, not left for another folder
 * @param records - whether a database of poplin's name is left in the account: the records it keeps name the install's files, so a held folder beside them is the files', to take with them
 */
type HeldFolderLook = (resumed: boolean, records: Records) => Promise<FolderLook>;

/** How a refusal is read, and a permission named, by the table of rights both kinds of install share: the caller hands it over, so this file loads no kind's code. */
export interface Rights {
  /** Whether the provider refused a read for a permission the token lacks, and for nothing else. */
  readonly lacks: (failure: CloudflareFailure) => boolean;

  /** The permission a token needs first for one object, as the token form names it. */
  readonly nameOf: (object: "D1 database" | "R2 bucket" | "Access application" | "Worker variable") => string;

  /** Whether the look reads the account's buckets, and how it reads a refused listing: `needed`, `wanted`, or `none`, as `Buckets` says. */
  readonly buckets: Buckets;

  /** The look at the folder of a bucket of the person's own before an install; absent where the install goes to R2 or has no key yet. */
  readonly heldFolder?: HeldFolderLook;

  /** Reads the database of the person's own before an install, `resumed` where its own records hold it: empty, held by an earlier install's records, or refused, each with its line; absent where the install goes to D1 or lacks the token. */
  readonly heldDatabase?: (resumed: boolean) => Promise<FolderLook>;

  /** Whether the look reads the account's databases: `needed` for every run but an install that keeps its records in a database of the person's own, which has none at Cloudflare, and is read as `none`. */
  readonly databases: Databases;

  /** The question for the token of a database of the person's own, where the work reads its records and the line gave no token: a repair's at a whole Worker, a removal's with files in a bucket of theirs, an install's check at a whole Worker alone. */
  readonly tokenQuestion?: (where: Where, stood: { readonly recorded: Recorded; readonly stored: Stored }, at: "whole" | "started") => Question<Where> | undefined;

  /** The work the look is for: an install's line names where the files go, and a run that goes on with an unfinished install is held to its choice; a repair's and a removal's read it from the Worker, and a removal's next step takes no storage option. */
  readonly work: "install" | "repair" | "remove";
}

/**
 * How a look reads the account's buckets, as `Rights.buckets` says it: `needed` where the run cannot go on without them, an install on the bucket poplin makes; `wanted` for a removal, whose own plan decides
 * what a refused listing means, with the data choice in hand, so the look reads a denial as no bucket of poplin's; `none` for a token never asked for the storage permission.
 */
export type Buckets = "needed" | "wanted" | "none";

/** How a look reads the account's databases, as `Rights.databases` says it. */
export type Databases = "needed" | "none";

/** Where a Worker's files go, as its bindings say, read once for every reader of the look: a bucket of the person's own, the one poplin made, or `undefined` for a Worker that binds neither. */
type Stored = StorageAnswer | undefined;

/** Where a Worker's records are, as its bindings say, read once for every reader of the look: a database of the person's own, the one poplin made, or `undefined` for a Worker that binds neither. */
type Recorded = DatabaseAnswer | undefined;

/**
 * What a Worker of poplin's name is bound to, read once for every reader of its bindings, the look's and the removal's: where its files go, where its records are, the keys its secrets record;
 * and `held`, why the Worker holds every run, where it does.
 */
export interface Bound {
  readonly files: { readonly kind: "r2"; readonly bucket: Bucket } | { readonly kind: "s3"; readonly bucket: OwnBucket } | undefined;
  readonly records: { readonly kind: "d1"; readonly id: string } | { readonly kind: "libsql"; readonly database: OwnDatabase } | undefined;
  readonly keyBindings: readonly string[];
  readonly held: string | undefined;
}

/** What `find` answers. */
type FoundHere = Found<Where, Place>;

/** An account a token shows. */
interface Shown {
  readonly id: string;
  readonly name: string;
}

/** The pages of the dashboard a person is sent to, for one account. */
export function pagesOf(accountId: string): { readonly worker: string; readonly database: string; readonly storage: string; readonly login: string; readonly tokens: string; readonly accountTokens: string } {
  return {
    worker: `${DASHBOARD}/${accountId}/workers/services/view/${SCRIPT}`,
    database: `${DASHBOARD}/${accountId}/workers/d1`,
    storage: `${DASHBOARD}/${accountId}/r2/overview`,
    login: `https://one.dash.cloudflare.com/${accountId}`,
    tokens: `${DASHBOARD}/profile/api-tokens`,
    accountTokens: `${DASHBOARD}/${accountId}/api-tokens`,
  };
}

/** A read that failed for nothing a person can mend at once: the token refused whole, or no answer. */
function refusedBy(failure: CloudflareFailure): FoundHere {
  const token = failure.failure === "refused" && (failure.status === 401 || failure.status === 403);

  return token ? { state: "refused", why: "token", words: WORDS.token } : { state: "refused", why: "unreachable", words: WORDS.unreachable };
}

/** The block of a read the token has no permission for. */
function rightLacking(rights: Rights, object: Parameters<Rights["nameOf"]>[0], accountId: string): Blocked {
  const right = rights.nameOf(object);

  return { what: "right_lacking", right, words: `${object}: ${WORDS.lacks} ${right}`, address: pagesOf(accountId).tokens };
}

/** Take an account a person named by its id, or by its number in the list they were shown. */
function chosen(text: string, shown: readonly Shown[]): string | undefined {
  const typed = text.trim();
  const numbered = /^[1-9]\d*$/.test(typed) ? shown[Number(typed) - 1]?.id : undefined;

  return numbered ?? shown.find((account) => account.id === typed)?.id;
}

/** An account's name as one line of a list: each run of control characters is one space, so a name adds no line and no escape sequence to what a person is asked. */
function oneLine(name: string): string {
  return name.replace(CONTROL_RUN, " ").trim();
}

/** The question of which account, where a token shows several: the answer is the place with that account named. */
function whichAccount(where: Where, shown: readonly Shown[]): Question<Where> {
  const list = shown.map((account, index) => `  ${index + 1}) ${oneLine(account.name)} (${account.id})`).join("\n");

  return {
    key: "account",
    name: "account",
    ask: `The account token can access several accounts:\n${list}\nAccount:`,
    give: "pass --account <id> or set POPLIN_ACCOUNT",
    answer: (text): Read<Where> => {
      const account = chosen(text, shown);

      return account === undefined ? { ok: false, why: "refused", refused: "The input is not one of the account token's accounts" } : { ok: true, where: { ...where, account: { value: account, from: "line" } } };
    },
  };
}

/** The accounts an install could go to: the ones the domain is an active zone in, or the ones the token shows. */
async function accountsOf(connection: Connection, where: Where): Promise<CloudflareResult<Shown[]>> {
  if (where.kind === "domain") {
    const zones = await findZones(connection, where.layout.domain);

    return zones.ok ? { ok: true, value: zones.value.map((zone) => ({ id: zone.accountId, name: zone.name })) } : zones;
  }

  const listed = await callCloudflare(connection, async (api) => everyItem(await new BaseAccounts(api).list()));

  return listed.ok ? { ok: true, value: listed.value.map((account) => ({ id: account.id, name: account.name })) } : listed;
}

/** Settle on the one account: the one named, the only one shown, or a question. */
async function accountOf(connection: Connection, where: Where): Promise<string | FoundHere> {
  const shown = await accountsOf(connection, where);
  if (!shown.ok) return refusedBy(shown);

  const named = where.account === undefined ? shown.value : shown.value.filter((account) => account.id === where.account?.value);
  const [only] = named;
  if (only !== undefined && named.length === 1) return only.id;

  if (named.length > 1) return { state: "choice", question: whichAccount(where, named) };

  if (where.account !== undefined && shown.value.length > 0) return { state: "refused", why: "token", words: WORDS.otherAccount };

  if (where.kind !== "domain") return { state: "refused", why: "token", words: WORDS.token };

  return { state: "refused", why: "no_domain", words: `The account token can access no active zone for ${where.layout.domain}. Add the domain to the account, or select it under Zone Resources on the token's form.` };
}

/** Whether a Worker says it is poplin's: its `WORKER_NAME` is the install's own name. */
function isNamed(bindings: readonly ListedBinding[]): boolean {
  return bindings.some((binding) => binding.name === INSTALL_OBJECTS.workerBinding && binding.type === "plain_text" && binding.text === SCRIPT);
}

/** What a Worker lacks of the things an install's Worker is bound to, each as a person is told it: the three every one has, and where it was started for on one that is not set. */
function lackedBy(bindings: readonly ListedBinding[]): string[] {
  const lacked = BOUND.filter((mark) => !mark.any.some((one) => bindings.some((binding) => binding.name === one.name && binding.type === one.type))).map((mark) => mark.told);
  const unplaced = boundInstall(bindings) === undefined && readStartedPlace(bindings) === undefined;

  return unplaced ? [...lacked, PLACE_TOLD] : lacked;
}

/**
 * Tell whether a Worker is poplin's by the marks its bindings carry.
 *
 * @param bindings - every binding of the Worker named `poplin`, as Cloudflare lists them
 */
export function isOwn(bindings: readonly ListedBinding[]): boolean {
  return isNamed(bindings) && lackedBy(bindings).length === 0;
}

/** A place a command's line carries, as this file and its callers hold it, with what the line gave beside it. */
type Placed = ({ readonly kind: "domain"; readonly layout: Pick<DomainLayout, "domain"> } | { readonly kind: "no-domain" }) & Partial<Pick<Where, "storage" | "database" | "account" | "subdomain">>;

/** What a line gave beside the place, where the place itself is still open: the selectors a stop at the place's question repeats. */
export type Said = Beside;

/** The place alone, as a line names one: none, or a domain by its layout. */
type PlaceAlone = { readonly kind: "no-domain" } | { readonly kind: "domain"; readonly layout: { readonly domain: string } };

/**
 * What a line gave beside the place, as far as it was read, which the line that goes on keeps: the place itself where the line named one, the selectors, where the files go, whole or the bucket named in part,
 * where the records go, whole or the database named in part, and the key and the token. What was read whole is a `Said`.
 */
export type Partly = (PlaceAlone | { readonly kind?: undefined }) & Pick<Where, "account" | "subdomain" | "storageKey" | "databaseToken"> & { readonly storage?: KeptStorage; readonly database?: KeptDatabase };

/** The words of the place alone. */
function placePart(where: PlaceAlone): readonly string[] {
  return where.kind === "domain" ? ["--domain", where.layout.domain] : ["--no-domain"];
}

/**
 * The words of a place, as the line of a command named next carries it: the one function every such command gets them from, so that no emitter leaves a selector out.
 *
 * @param where - the place, as a person named it or as a run settled it, with each selector the line gave
 * @returns `--no-domain`, or `--domain` and the domain; then each selector the line chose (an account; on an install's line a subdomain), and on an install's line every storage option and every database option
 */
export function placeWords(where: Placed | Partly, work: "install" | "repair" | "remove"): readonly string[] {
  // What was given beside a place still open is worded without the place: the run that goes on asks for the place, or is given it, and keeps the rest.
  const place = "kind" in where && where.kind !== undefined ? placePart(where) : [];
  // A selector the line chose is repeated, so the next run never lands where the environment says; one the variable chose is the next run's environment too. The subdomain is an install's option alone.
  const account = chosenWords("--account", where.account);
  const subdomain = work === "install" ? chosenWords("--subdomain", where.subdomain) : [];

  return work === "install" ? [...place, ...account, ...subdomain, ...storageWords(where.storage), ...databaseWords(where.database)] : [...place, ...account];
}

/** The option of a selector, where the line chose it; nothing where the variable did, or nothing did. */
function chosenWords(flag: string, chosen: Chosen<string> | undefined): readonly string[] {
  return chosen?.from === "line" ? optionWords(flag, chosen.value) : [];
}

/**
 * The options that say where the files go, as an install's line takes them, every one written, so that no variable of the environment stands in for one; none where the place says nothing of the files,
 * and of a bucket named in part the options it was named by.
 */
function storageWords(storage: Partly["storage"]): readonly string[] {
  if (storage === undefined) return [];

  if (storage.kind === "r2") return ["--storage", "r2"];

  const bucket: PartlyBucket = "named" in storage ? storage.named : storage.bucket;
  const options = [["--storage", "s3"], ["--bucket", bucket.bucket], ["--endpoint", bucket.endpoint], ["--region", bucket.region], ["--addressing", bucket.addressing], ["--prefix", bucket.prefix]] as const;

  return options.flatMap(([flag, value]) => (value === undefined ? [] : optionWords(flag, value)));
}

/**
 * The options that say where the records go, as an install's line takes them, every one written, so that no variable of the environment stands in for one; none where the place says nothing of the records,
 * and of a database named in part the option it was named by.
 */
function databaseWords(database: Partly["database"]): readonly string[] {
  if (database === undefined) return [];

  if (database.kind === "d1") return ["--database", "d1"];

  const named: PartlyDatabase = "named" in database ? database.named : database.database;

  return ["--database", "libsql", ...(named.url === undefined ? [] : optionWords("--database-url", named.url))];
}

/**
 * Why a Worker of the name that is not poplin's own stops a run: a stranger, or an install that lost a binding, which is told with what it lacks and which run takes it once that is back. Neither is told to be deleted.
 * The sentence names no command line: the CLI names the run's, at the place of the run with the choices of its line, as `after` says which.
 */
function heldBy(bindings: readonly ListedBinding[], work: Rights["work"]): Pick<Extract<FoundHere, { readonly state: "held" }>, "words" | "after"> {
  if (!isNamed(bindings)) return { words: WORDS.held, after: "again" };

  const lacked = lackedBy(bindings);
  const back = lacked.length === 1 ? "the binding" : "the bindings";
  // With its bindings back, a Worker that is set is found whole, which a repair takes; one that is not set is found started, which an install goes on from. An install's own line names where the files and the
  // records go; a repair's and a removal's read that off the bindings, the lost one among them once it is back, so each of those runs itself again and names the install at the Worker's own place then.
  const goesOn = boundInstall(bindings) === undefined ? "install" : "repair";
  const after = work === "install" ? goesOn : "again";
  const run = work === "install" ? goesOn : RUN_WORDS[work];
  const words =
    `This account has a Worker named ${SCRIPT} that is marked as poplin's but lacks ${LISTED.format(lacked)}. It looks like an install redeployed manually. ` +
    `Keep it: it may hold the install's keys. Restore ${back} on the Worker's Bindings page, then run the ${run} again.`;

  return { words, after };
}

/**
 * Read a JSON variable of a Worker, which Cloudflare lists as text or already read.
 *
 * @returns its value; `undefined` for a Worker with no such variable; text that is no JSON as it is, which a reader of the value refuses
 */
export function jsonOf(bindings: readonly ListedBinding[], name: string): unknown {
  return jsonValueOf(bindings.find((binding) => binding.name === name && binding.type === "json")?.json);
}

/**
 * Read which install a Worker's bindings name.
 *
 * @returns its kind with its layout; `undefined` for a Worker that is not set: one with no place it answers at, or no account
 */
export function boundInstall(bindings: readonly ListedBinding[]): BoundInstall | undefined {
  const install = readInstallBinding(jsonOf(bindings, INSTALL_OBJECTS.zoneBinding), SCRIPT);
  if (!install.ok || !bindings.some((binding) => binding.name === INSTALL_OBJECTS.accountBinding && binding.type === "plain_text")) return undefined;

  return install.value;
}

/**
 * The Worker's record of its keys: the key bindings it holds, each a secret of the key's name. A binding of a key's name that is no secret is no record and no key the Worker reads, so the Worker is held for it,
 * as for a variable of the wrong shape; nothing vouches for a token by it.
 */
function keyBindingsOf(bindings: readonly ListedBinding[]): { readonly ok: true; readonly value: readonly string[] } | { readonly ok: false; readonly binding: string } {
  const names: readonly string[] = KEY_KINDS.map((kind) => INSTALL_KEYS[kind].binding);
  const wrong = bindings.find((binding) => names.includes(binding.name) && binding.type !== "secret_text");
  if (wrong !== undefined) return { ok: false, binding: wrong.name };

  return { ok: true, value: names.filter((name) => bindings.some((binding) => binding.name === name)) };
}

/**
 * Read the `STORAGE` variable of a Worker, as the Worker reads it: a binding of the name that is no JSON variable names no bucket either.
 *
 * @returns the bucket, or why the variable names none; `absent` for a Worker with no binding of the name
 */
export function storageBindingOf(bindings: readonly ListedBinding[]): ReadStorage {
  const binding = bindings.find((one) => one.name === INSTALL_OBJECTS.storageBinding);
  if (binding !== undefined && binding.type !== "json") return { ok: false, refusal: "bad-shape" };

  return readStorageBinding(jsonOf(bindings, INSTALL_OBJECTS.storageBinding));
}

/** Whether a Worker binds anything under the name of the bucket poplin makes: the Worker refuses to start with one of any type beside `STORAGE`, so the name is what counts. */
export function bindsMadeBucket(bindings: readonly ListedBinding[]): boolean {
  return bindings.some((binding) => binding.name === INSTALL_OBJECTS.bucketBinding);
}

/**
 * Read the `DATABASE` variable of a Worker, as the Worker reads it: a binding of the name that is no JSON variable names no database either.
 *
 * @returns the database, or why the variable names none; `absent` for a Worker with no binding of the name
 */
export function databaseBindingOf(bindings: readonly ListedBinding[]): ReadDatabase {
  const binding = bindings.find((one) => one.name === INSTALL_OBJECTS.ownDatabaseBinding);
  if (binding !== undefined && binding.type !== "json") return { ok: false, refusal: "bad-shape" };

  return readDatabaseBinding(jsonOf(bindings, INSTALL_OBJECTS.ownDatabaseBinding));
}

/** Whether a Worker binds anything under the name of the database poplin makes: the Worker refuses to start with one of any type beside `DATABASE`, so the name is what counts. */
export function bindsMadeDatabase(bindings: readonly ListedBinding[]): boolean {
  return bindings.some((binding) => binding.name === INSTALL_OBJECTS.databaseBinding);
}

/** Where the records of a Worker are, as its `DATABASE` variable or its `DB` binding says: a database of the person's own, or the one poplin made by its id; nothing where neither is bound, a variable under the database's name being no database. */
function recordsOf(database: ReadDatabase, bindings: readonly ListedBinding[]): Bound["records"] {
  if (database.ok) return { kind: "libsql", database: database.value };

  const bound = bindings.find((binding) => binding.name === INSTALL_OBJECTS.databaseBinding && binding.type === "d1");

  return bound?.database_id === undefined ? undefined : { kind: "d1", id: bound.database_id };
}

/**
 * Where the files of a Worker go, as its `STORAGE` variable or its `SITES` binding says: a bucket of the person's own, or the bucket poplin made as the binding names it, with its jurisdiction;
 * nothing where neither is bound, a variable under the bucket's name being no bucket.
 */
function filesOf(storage: ReadStorage, bindings: readonly ListedBinding[]): Bound["files"] {
  if (storage.ok) return { kind: "s3", bucket: storage.value };

  const bound = bindings.find((binding) => binding.name === INSTALL_OBJECTS.bucketBinding && binding.type === "r2_bucket");
  if (bound === undefined) return undefined;

  return { kind: "r2", bucket: { name: bound.bucket_name ?? INSTALL_OBJECTS.bucket, ...(bound.jurisdiction === undefined ? {} : { jurisdiction: bound.jurisdiction }) } };
}

/**
 * Why a Worker of poplin's name holds every run, whatever else it lacks: a STORAGE or a DATABASE variable that names nothing this install can use, both buckets or both databases bound at once,
 * or a binding of a key's name that is no secret; `undefined` for none of these.
 */
function heldReason(storage: ReadStorage, database: ReadDatabase, bindings: readonly ListedBinding[], keys: ReturnType<typeof keyBindingsOf>): string | undefined {
  if (!storage.ok && storage.refusal !== "absent") return `${WORDS.badStorage} (${storage.refusal})`;

  if (storage.ok && bindsMadeBucket(bindings)) return WORDS.twoBuckets;

  if (!database.ok && database.refusal !== "absent") return `${WORDS.badDatabase} (${database.refusal})`;

  if (database.ok && bindsMadeDatabase(bindings)) return WORDS.twoDatabases;

  return keys.ok ? undefined : `${WORDS.badKey} (${keys.binding})`;
}

/**
 * Read what a Worker of poplin's name is bound to, once: the look and the removal take this one description, so no reader parses a binding apart from the others, and the removal reads it anew before it changes anything.
 * A run that goes on with the Worker reads and makes its bucket as the binding names it, where it binds it: one made under poplin's name in the account's own jurisdiction beside it would be a second bucket, which no removal reads as the install's.
 */
export function boundOf(bindings: readonly ListedBinding[]): Bound {
  const storage = storageBindingOf(bindings);
  const database = databaseBindingOf(bindings);
  const keys = keyBindingsOf(bindings);

  return { files: filesOf(storage, bindings), records: recordsOf(database, bindings), keyBindings: keys.ok ? keys.value : [], held: heldReason(storage, database, bindings, keys) };
}

/**
 * Where the files of a Worker go, as the place a run goes on with carries it: the bucket of the person's own without the install's own decision, or the bucket poplin made,
 * with how the Worker binds it where that is otherwise than the install makes it: by another name, or in a jurisdiction.
 */
function storedOf(files: Bound["files"]): Stored {
  if (files === undefined) return undefined;

  if (files.kind === "r2") return files.bucket.name === INSTALL_OBJECTS.bucket && files.bucket.jurisdiction === undefined ? { kind: "r2" } : { kind: "r2", bound: files.bucket };

  const { direct_uploads: _, ...bucket } = files.bucket;

  return { kind: "s3", bucket };
}

/** Where the records of a Worker are, as the place a run goes on with carries it: the database of the person's own, or the one poplin made. */
function recordedOf(records: Bound["records"]): Recorded {
  if (records === undefined) return undefined;

  return records.kind === "d1" ? { kind: "d1" } : { kind: "libsql", database: records.database };
}

/** Whether two places are one: both without a domain, or both under the same domain. */
export function samePlace(one: Where, other: Where): boolean {
  return one.kind === "domain" ? other.kind === "domain" && other.layout.domain === one.layout.domain : other.kind !== "domain";
}

/**
 * The place a run goes on with at a Worker, which every command named next carries: where the Worker answers, as its `ZONE` says once it is set, else where its first upload says it was started for,
 * else the place named; where the files go and where the records are as the Worker says it, or as the line said where it says nothing; and no key and no token, which the command reads or asks for on its own.
 */
export function placeAt(bindings: readonly ListedBinding[], where: Where, stored: Stored, recorded: Recorded = undefined): Where {
  const kept = { account: where.account, subdomain: where.subdomain, storage: stored ?? where.storage, storageKey: undefined, database: recorded ?? where.database, databaseToken: undefined } as const;
  const bound = boundInstall(bindings);
  const at = bound === undefined ? readStartedPlace(bindings) : bound;
  if (at?.kind === "domain") return { kind: "domain", layout: at.layout, ...kept };

  return at === undefined ? { ...where, ...kept } : { kind: "no-domain", ...kept };
}

/** Where a set install's dashboard is; `undefined` for a Worker that is not set. */
function dashboardOf(bindings: readonly ListedBinding[]): string | undefined {
  const install = boundInstall(bindings);
  if (install === undefined) return undefined;

  return `https://${install.kind === "domain" ? install.layout.adminHostname : install.layout.adminHost}`;
}

/**
 * Say that an install that was started and not finished goes on at another place than the one a person named, or with its files or its records elsewhere than the line says, with the whole line that goes on;
 * `undefined` where the two agree.
 *
 * @param at - the place the install goes on at, as the Worker says it
 * @param work - the work of the look: an install's line names where the files and the records go, which a repair's and a removal's cannot disagree with; the line told to pass is a removal's own where the look is one,
 *   and an install's otherwise
 */
function elsewhere(at: Where, where: Where, stood: { readonly stored: Stored; readonly recorded: Recorded }, work: Rights["work"]): Pick<Extract<FoundHere, { readonly why: "other_place" }>, "words" | "where"> | undefined {
  const give = placeWords(at, work === "remove" ? "remove" : "install").join(" ");
  const domain = at.kind === "domain" ? at.layout.domain : undefined;
  if (!samePlace(at, where)) {
    return { words: `This account has an incomplete install ${domain === undefined ? "without a domain" : `under ${domain}`}. Pass ${give}.`, where: at };
  }

  if (work !== "install") return undefined;

  const elsewhereIs = (what: string): Pick<Extract<FoundHere, { readonly why: "other_place" }>, "words" | "where"> => ({ words: `This account has an incomplete install whose ${what}. Pass ${give}.`, where: at });
  const { stored, recorded } = stood;
  if (stored?.kind === "s3" && !sameBucket(stored.bucket, where.storage)) return elsewhereIs(`files go to ${bucketText(stored.bucket)}`);

  if (stored?.kind === "r2" && where.storage.kind === "s3") return elsewhereIs("files go to the bucket poplin made");

  if (recorded?.kind === "libsql" && !sameDatabase(recorded.database, where.database)) return elsewhereIs(`records are in ${databaseText(recorded.database)}`);

  return recorded?.kind === "d1" && where.database.kind === "libsql" ? elsewhereIs("records are in the database poplin made") : undefined;
}

/** A whole install at its dashboard's address: the release its place read off its bindings, and the newest release the project's website names. */
async function wholeAt(place: Place, address: string, reach: Reach): Promise<FoundHere> {
  const pins = await projectReleases({ fetch: reach.fetch }).pins();

  return { state: "whole", place, address, version: place.runs, newest: pins === undefined ? undefined : newestPinned(pins) };
}

/** What stops a run before it changes anything, from the three reads Cloudflare refused or answered. Access that is switched off is no block: a run goes on without it. */
function blocksOf(reads: { readonly databases: CloudflareResult<unknown>; readonly buckets: CloudflareResult<unknown>; readonly login: CloudflareResult<unknown> }, accountId: string, rights: Rights): Blocked[] {
  const blocked: Blocked[] = [];
  if (!reads.databases.ok) blocked.push(rightLacking(rights, "D1 database", accountId));

  // Storage that is switched off and a token without the right are both a refusal: only the one that carries the permission's own code is surely the token's.
  if (!reads.buckets.ok) blocked.push(rights.lacks(reads.buckets) ? rightLacking(rights, "R2 bucket", accountId) : { what: "storage_off", words: WORDS.storage, address: pagesOf(accountId).storage });

  if (!reads.login.ok && !isAccessOff(reads.login)) blocked.push(rightLacking(rights, "Access application", accountId));

  return blocked;
}

/** What the look into the folder of a bucket of the person's own, or into a database of theirs, found: nothing, what an install cannot write beside unasked with the line that says so, or no answer with the line that says why. */
export type FolderLook = { readonly kind: "empty" } | { readonly kind: "held"; readonly words: string } | { readonly kind: "unread"; readonly words: string };

/** What an account with no Worker holds beside the folder of a bucket of the person's own: records of poplin's, in the database of its name or in a database of the person's own, which say where the install's files are. */
export interface Records {
  readonly database: boolean;
}

/** What an account with no Worker holds, each as the leftover's words say it. */
interface Held {
  readonly database: boolean;
  readonly bucket: boolean;
  readonly folder: string | undefined;
  readonly records: string | undefined;
}

/** An account with no Worker of poplin's: nothing there, or data of poplin's names that an earlier install may have left, objects under the folder of a bucket of the person's own, or records in a database of theirs. */
function withoutWorker(place: Place, notes: readonly Blocked[], held: Held): FoundHere {
  if (!held.database && !held.bucket && held.folder === undefined && held.records === undefined) return { state: "none", place, notes };

  const pages = pagesOf(place.accountId);
  const things = [...(held.database ? [`a D1 database named ${INSTALL_OBJECTS.database}`] : []), ...(held.bucket ? [`an R2 bucket named ${INSTALL_OBJECTS.bucket}`] : [])].join(" and ");
  const both = held.database && held.bucket;
  const account = things === "" ? undefined : `This account has ${things} but no poplin Worker. ${both ? "They" : "It"} may hold an earlier install's sites and records. ${both ? "They are" : "It is"} matched by name only.`;
  const words = [account, held.records, held.folder].filter((part) => part !== undefined).join(" ");
  // The folder and the database of the person's own have no page at Cloudflare to clear them at: the words say the ways out.
  const page = held.database ? pages.database : undefined;
  const address = page ?? (held.bucket ? pages.storage : undefined);

  const seen: Place = { ...place, recordsSeen: held.records !== undefined };

  return address === undefined ? { state: "leftover", place: seen, notes, words } : { state: "leftover", place: seen, notes, words, address };
}

/**
 * What stands in an account with no install, or an unfinished one: the data of poplin's names, and what stops a run before it changes anything.
 *
 * @param started - the place an unfinished install goes on at; `undefined` for an account with no Worker
 * @param reads - how the account's buckets and databases are read: never for a start whose Worker keeps its files in a bucket of the person's own, or its records in a database of theirs, which has none at Cloudflare
 */
async function standing(place: Place, started: Where | undefined, rights: Rights, reads: { readonly buckets: Buckets; readonly databases: Databases }): Promise<FoundHere> {
  const { connection, accountId } = place;
  const { buckets } = reads;
  const databases = reads.databases === "none" ? NO_DATABASES : await callCloudflare(connection, (api) => Array.fromAsync(new BaseDatabase(api).list({ account_id: accountId, name: INSTALL_OBJECTS.database })));
  // A started install's bucket is the one its Worker binds, where it binds it; one bound beyond the API's jurisdictions is read in the account's own here, for the rights alone, and the install's own row says why it cannot go on.
  const bound = started?.storage.kind === "r2" ? started.storage.bound : undefined;
  const jurisdiction = bound?.jurisdiction !== undefined && isJurisdiction(bound.jurisdiction) ? bound.jurisdiction : undefined;
  const read = buckets === "none" ? NO_BUCKETS : await listBuckets(connection, accountId, jurisdiction, bound?.name);
  // With no Worker to say the files were in the bucket poplin makes, a denied listing, R2 off or a token without the right, says only that none is read: the removal goes on without one.
  const listed = buckets === "wanted" && !read.ok && isDenied(read) ? NO_BUCKETS : read;
  const login = await readLoginFacts(connection, accountId);
  const unanswered = [databases, listed, login].flatMap((answer) => (!answer.ok && !isDenied(answer) ? [answer] : []))[0];
  if (unanswered !== undefined) return refusedBy(unanswered);

  const blocked = blocksOf({ databases, buckets: listed, login }, accountId, rights);
  if (blocked.length > 0 || !databases.ok || !listed.ok) return { state: "blocked", blocked };

  const notes: Blocked[] = login.ok ? [] : [{ what: "login_off", words: WORDS.loginOff, address: pagesOf(accountId).login }];
  const database = planDatabase(databases.value).some((step) => step.kind === "leave");
  const held = await heldOf(rights, started !== undefined, database);
  if ("state" in held) return held;

  if (started !== undefined) return { state: "started", place, notes, where: started };

  const bucket = planBucket(listed.value).some((step) => step.kind === "leave");

  return withoutWorker(place, notes, { database, bucket, ...held });
}

/**
 * What the person's own database and folder hold, each looked into where the install goes to one: the database first, since records left in it name the install's files as the database of poplin's name does.
 *
 * @param resumed - whether the install was started before: its own records and objects hold the database and the folder, which stops nothing
 * @param database - whether a database of poplin's name is left in the account
 * @returns the words of each that is held, or the refusal of one that could not be read: an unread database or folder is not an empty one, since a run, new or resumed, would write beside what it could not see
 */
async function heldOf(rights: Rights, resumed: boolean, database: boolean): Promise<Pick<Held, "folder" | "records"> | FoundHere> {
  const records: FolderLook = rights.heldDatabase === undefined ? { kind: "empty" } : await rights.heldDatabase(resumed);
  if (records.kind === "unread") return { state: "refused", why: "unreachable", words: records.words };

  const folder: FolderLook = rights.heldFolder === undefined ? { kind: "empty" } : await rights.heldFolder(resumed, { database: database || records.kind === "held" });
  if (folder.kind === "unread") return { state: "refused", why: "unreachable", words: folder.words };

  return { folder: folder.kind === "held" ? folder.words : undefined, records: records.kind === "held" ? records.words : undefined };
}

/**
 * FolderLook for an install with a token. It only reads.
 *
 * @param where - the place a person chose: its domain says which account, and its `account` picks one where the token shows several
 * @param rights - how a refusal for a lacking permission is told, how the permission is named, and whether the token is one that may read the buckets
 * @returns what is there, as one value; a token that is refused or shows no such domain, an install that was started for another place, and an account whose storage is off or whose token lacks a needed permission, are states of their own
 */
export async function findInstall(token: Token, where: Where, reach: Reach, rights: Rights): Promise<Found<Where, Place>> {
  const connection: Connection = { key: token, fetch: reach.fetch, sleep: reach.sleep, ride: riderOf(reach.sleep), stopped: reach.stopped, now: reach.now };
  const accountId = await accountOf(connection, where);
  if (typeof accountId !== "string") return accountId;

  const bindings = await readSettled(connection, { accountId, script: SCRIPT }, isOwn);
  if (!bindings.ok) return rights.lacks(bindings) ? { state: "blocked", blocked: [rightLacking(rights, "Worker variable", accountId)] } : refusedBy(bindings);

  const place: Place = { connection, accountId, runs: bindings.value === undefined ? undefined : readRelease(bindings.value), recordsSeen: false, toJSON: () => undefined };
  if (bindings.value === undefined) return standing(place, undefined, rights, { buckets: rights.buckets, databases: rights.databases });

  return atWorker(place, bindings.value, where, reach, rights);
}

/**
 * What a Worker of poplin's name is: held, for a binding of the wrong shape or a mark missing; the question for the token of a database of the person's own; a whole install; an unfinished one, at its own place or at another.
 *
 * @param bindings - every binding of the Worker, as Cloudflare lists them
 */
async function atWorker(place: Place, bindings: readonly ListedBinding[], where: Where, reach: Reach, rights: Rights): Promise<FoundHere> {
  const bound = boundOf(bindings);
  const stored = storedOf(bound.files);
  const recorded = recordedOf(bound.records);
  const named = isNamed(bindings);
  // Only a Worker marked as poplin's says where a run goes on: a stranger's bindings change neither the place, nor the storage, nor the database of the command named next.
  const at = named ? placeAt(bindings, where, stored, recorded) : { ...where, storageKey: undefined, databaseToken: undefined };
  const worker = pagesOf(place.accountId).worker;
  // A binding of the wrong shape stops every run at a Worker of poplin's, bindings missing or not: a repair would mend the wrong install, and an install would go on beside it.
  if (named && bound.held !== undefined) return { state: "held", words: bound.held, after: "again", where: at, address: worker };

  if (!isOwn(bindings)) return { state: "held", ...heldBy(bindings, rights.work), where: at, address: worker };

  // The records of a database of the person's own are read with its token, which the Worker holds as a secret nobody reads back: the work that reads them asks for it before it goes on.
  // An install's check of a whole install and a repair read them of a whole install alone; a removal reads them of a started one too, once the place is the install's own.
  const asked = (at: "whole" | "started"): FoundHere | undefined => {
    const question = rights.tokenQuestion?.(where, { recorded, stored }, at);

    return question === undefined ? undefined : { state: "choice", question };
  };
  const address = dashboardOf(bindings);
  // A whole Worker at another place than the line named is told as whole, where it is, and its records are read by no work here: the question for the token comes before no such answer.
  if (address !== undefined) return (samePlace(at, where) ? asked("whole") : undefined) ?? wholeAt(place, address, reach);

  const other = elsewhere(at, where, { stored, recorded }, rights.work);
  if (other !== undefined) return { state: "refused", why: "other_place", ...other };

  return asked("started") ?? standing(place, at, rights, { buckets: bucketsOf(rights.buckets, stored), databases: databasesOf(rights.databases, recorded) });
}

/**
 * How the buckets are read for a started Worker: never where its files are in a bucket of the person's own, which has none at Cloudflare; else as the work asked,
 * since whether a removal goes on without the list is its own plan's to decide, with the data choice in hand.
 */
function bucketsOf(buckets: Buckets, stored: Stored): Buckets {
  return stored?.kind === "s3" ? "none" : buckets;
}

/** How the databases are read for a started Worker: never where its records are in a database of the person's own, which has none at Cloudflare; else as the work asked. */
function databasesOf(databases: Databases, recorded: Recorded): Databases {
  return recorded?.kind === "libsql" ? "none" : databases;
}

/** Whether a bucket of the person's own is the one a line names: the same bucket, reached the same way, under the same folder. */
function sameBucket(stored: NamedBucket, named: StorageAnswer): boolean {
  return named.kind === "s3" && dequal(stored, named.bucket);
}

/** Whether a database of the person's own is the one a line names: the same address. */
function sameDatabase(recorded: OwnDatabase, named: DatabaseAnswer): boolean {
  return named.kind === "libsql" && named.database.url === recorded.url;
}
