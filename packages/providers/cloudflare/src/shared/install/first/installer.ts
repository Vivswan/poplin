// `poplin install cloudflare`: an install made with an account token, from a terminal, in one run.
//
//   the database     on `--database libsql`, read first and proven to take a write, before anything at Cloudflare changes: a database of the person's own, named in the options; none is made
//   the bucket       on `--storage s3`, probed next, before the subdomain: a bucket of the person's own takes a write with the key, and the probe keeps nothing; its rows come at the bucket's turn below
//   the subdomain    the account's own name at workers.dev: left, or made in an account that has none, under the name a person gives
//   the release      releases.json at the project's website, then the release's files, each digest checked
//   the records      on `--database libsql`, the schema steps the run applies to the person's database, once the subdomain is settled, and the settings it holds
//   the bucket       made, or left; on `--storage s3` none is made: the files go to a bucket of the person's own, named in the options, whose row says so
//   the database     made, or left, after the bucket, where the records go to the database poplin makes
//   the Worker       the first upload of the release's files, with every binding stated, and where the install is started for; then its sweep trigger and its free address
//   the rest         the repair of the install's kind, with the first login: records and routes or forwarders, the login, the variables and the keys, the rules, the Workflow
//
// An install is the first update: the upload is the self-update's own, and everything after it is the repair the dashboard's Domain screen runs.
// A dry run reads the same things and sends no change, so its rows are the rows of the run after it: the same objects, in the same order.
// Every piece reads before it writes, so a run that stopped is run again and goes on from what stands.
// This file asks nothing and prints nothing: the command asks the questions it declares, and words the rows it answers.
// A run on an account with no subdomain that was given no name for one makes nothing, and answers the question for it.

import { bucketText } from "@poplin/app/src/console/settings/storage-fact";
import type { Login } from "@poplin/core/src/auth/logins";
import type { Blocked, Given, Installed, Installer, OptionRow, Question, Reach, Read, Row, Run, Startable, Step, Then, Token, Unanswered } from "@poplin/core/src/install/installer";
import { isAbove } from "@poplin/core/src/records/release";
import { defaultSettings, type SettingValues } from "@poplin/core/src/records/settings";
import { BaseSubdomain } from "cloudflare/resources/workers/scripts/subdomain";
import { dequal } from "dequal";
import { homepage } from "../../../../../../cli/package.json";
import { releaseReads } from "../../release/update/bundle-files";
import { newestRelease, type Release } from "../../release/update/newest-release";
import { putCrons, putFirst, readCrons } from "../../release/update/upload";
import { type AccountAddresses, parseAccountAddresses } from "../../../without-domain/address-layout";
import type { Bucket } from "../key/rights";
import { bucketWords, isJurisdiction, type Jurisdiction, listBuckets, planBucket, syncBucket } from "../pieces/bucket/bucket";
import {
  FOREIGN_FOLDER_WORDS,
  foreignObjectWords,
  KEY_OPTIONS,
  KEY_VARIABLES,
  keyQuestion,
  type NamedBucket,
  type OwnBucket,
  type PartialKey,
  readGivenKey,
  readStorageAnswer,
  type RefusedBucket,
  STORAGE_OPTIONS,
  type StorageAnswer,
  type StorageKey,
  storageValue,
  wholeKeyQuestion,
} from "../pieces/bucket/own-bucket";
import { folderOf, type Probed as BucketProbed, probeOwnBucket } from "../pieces/bucket/probe";
import { type CloudflareFailure, type CloudflareResult, callCloudflare } from "../client";
import { holderWords, readHolder, syncDatabase } from "../pieces/database/database";
import {
  DATABASE_OPTIONS,
  DATABASE_TOKEN_OPTIONS,
  DATABASE_TOKEN_VARIABLE,
  type DatabaseAnswer,
  databaseText,
  type OwnDatabase,
  placeOf as databasePlaceOf,
  readDatabaseAnswer,
  heldToken,
  readGivenToken,
  tokenShaped,
  type RefusedDatabase,
  tokenQuestion,
} from "../pieces/database/own-database";
import { ownRecords, type Probed, writableOf } from "../pieces/database/probe";
import { makeFreeAddress, readFreeAddress, SUBDOMAIN_ROW } from "../pieces/free-address/free-address";
import { BY_NAME, INSTALL_OBJECTS } from "../install-objects";
import { type DomainLayout, parseDomainLayout } from "../../../with-domain/layout";
import { createPathPlug } from "../../../without-domain/path-plug";
import type { Mode, Synced } from "../sync";
import { commandRows, createDomainPlug, lacksRight, type PlacedDatabase, type PlacedStorage, rightFor, TOKEN, tokenFacts, tokenForm } from "../../../with-domain/zone-plug";
import { type Buckets, type Chosen, type Databases, findInstall, type FolderLook, type Partly, type Place, placeWords, type Records as Left, type Said, type Where } from "./find";
import { removeInstall } from "../upkeep/remove/remove";
import { placeBinding } from "../kind/started-place";
import { failureWords, LACKS, lackingOf, rowOf, UNDONE } from "./rows";
import { repair } from "../upkeep/repair/repair";
import { d1Records, readStored, type Records, type Stepped, stepDatabase, type Untaken } from "../upkeep/repair/settings";
import { OWN_SCHEMA } from "@poplin/core/src/database/open";

/** The name of the install's Worker. */
const SCRIPT = INSTALL_OBJECTS.worker;

/** What `POPLIN_DOMAIN` says for an install without a domain. */
const NO_DOMAIN = "none";

/** An account's id, as Cloudflare writes it. */
const ACCOUNT_ID = /^[0-9a-f]{32}$/;

/** What the account's free address is called in a question and in a sentence. */
const SUBDOMAIN = "workers.dev subdomain";

/** The provider's own options. */
const OPTIONS: readonly OptionRow[] = [
  { flag: "--domain", value: "<name>", about: "Custom domain, with an Active zone on the account", variable: "POPLIN_DOMAIN" },
  { flag: "--no-domain", value: null, about: "Use the account's workers.dev subdomain", variable: `POPLIN_DOMAIN=${NO_DOMAIN}` },
  { flag: "--account", value: "<id>", about: "Account id, if the token can access several accounts", variable: "POPLIN_ACCOUNT" },
  { flag: "--subdomain", value: "<name>", about: "New workers.dev subdomain, if the account has none", variable: "POPLIN_SUBDOMAIN", work: "install" },
  ...STORAGE_OPTIONS,
  ...DATABASE_OPTIONS,
];

/** What a line of the run says, where no row of a piece's own says it. */
const WORDS = {
  both: "--domain and --no-domain are mutually exclusive",
  beyondJurisdiction: "the Worker binds it in a jurisdiction this install cannot read",
  noName: "--domain requires a domain name, such as example.com",
  account: "--account requires an account id: 32 lowercase hex characters",
  domain: { "bad-domain": "is not a domain name", "domain-too-long": "is too long: a login hostname under it exceeds 63 characters", "bad-public-word": "is not a domain name" },
  noSubdomain: `A ${SUBDOMAIN} needs a name, such as your-name`,
  badSubdomain: `is not a ${SUBDOMAIN}: use at most 36 letters, digits, and hyphens, with no hyphen first or last`,
  asks: { domain: "this account has none; Cloudflare requires one, and no address of the install uses it", "no-domain": "this account has none; every address of the install is under it" },
  taken: "is taken. Choose another name.",
  noRelease: "The project website lists no release. Rerun in a few minutes.",
  badRelease: "The release files failed validation. Nothing was uploaded.",
  noAddress: `This account's ${SUBDOMAIN} is too long for the login hostname: it can have 36 characters at most. Change it under Workers & Pages in the Cloudflare dashboard.`,
  lacks: LACKS,
  refusedLater: "Cloudflare refused the account token before the install finished",
  notUsed: "not reused, but an install needs a database with this name",
  unknown: "version unknown",
  out: "is available: once the install is complete,",
  deploys: "deploys it",
  updates: "the repair that updates",
  allowance: "the D1 free daily quota is exhausted",
  unreadUsers: "its schema does not match this CLI, so its users were not read and --user is used",
  directOff: "off: an upload's files pass through the Worker",
  directOn: "on: an upload's files go to the bucket straight",
  directPlanned: "decided by the install: on where the bucket writes a key once, off where it writes one twice; one that takes a signed upload with the wrong hash is refused",
  folderHeld: "holds objects that are no install's. Pick an empty folder with --prefix, or rerun with --adopt to take the folder as it is: the install writes beside them and removes only what it wrote.",
  folderHeldRecords: "holds objects under the folder, where the records left behind say the install's files are: rerun with --adopt to take the records and the folder together.",
  boundMissing: "the Worker binds a bucket the account does not have",
  boundWays: "make it yourself, or bind SITES to the bucket poplin makes on the Worker's Bindings page, then rerun",
  folderUnread: "could not be read:",
  halfKey: "the key's two variables are set together",
  databaseHeld: "holds an earlier install's records. Rerun with --adopt to take them as they are, or give the install an empty database.",
  databaseForeign: "holds tables that are not poplin's: give the install an empty database",
  databaseUnread: "could not be read:",
  d1Only: "keeps its records in the database poplin makes alone",
  r2Only: "keeps its files in the bucket poplin makes alone",
  newerRelease: "a database of your own needs a newer release",
  newerReleaseBucket: "a bucket of your own needs a newer release",
  newestD1Only: "the newest release keeps its records in the database poplin makes alone",
  newestR2Only: "the newest release keeps its files in the bucket poplin makes alone",
  removeAndRerun: "remove the Worker at Cloudflare, then run the install again",
  removeThenWith: "remove the Worker at Cloudflare, then run the install with the poplin of release",
  unidentifiedRelease: "the standing Worker states no release, so what its code keeps is unknown",
  unlistedRelease: "is one the website does not list",
  manifestUnread: "has a manifest this poplin does not read",
  manifestChanged: "has a manifest that is not the one the website published",
  schemaWay: "run the install with the poplin of that release",
  another: "its schema does not match this CLI, so no step ran",
  stepFailed: "failed and was rolled back",
  usersAfterSteps: "its users are read once its schema steps ran",
  settingsAnother: "its stored settings are not the ones this build reads",
} as const;

/** What a run answers that could not start its work, or lost Cloudflare on the way. */
const UNREACHABLE = { ok: false, why: "unreachable", words: "Cloudflare or the project website gave no valid response" } as const satisfies Installed;

/** What an install makes that no repair does, so that its token needs the permission for it; nothing where the files go to a bucket of the person's own. */
const MADE_FIRST = ["R2 bucket"] as const;

/** What the token of each kind of work is for, told from a repair's: an install makes the bucket, and a removal takes it away and leaves the bot settings as they are. */
const TOKEN_PIECES = {
  install: { also: MADE_FIRST, without: [] },
  repair: { also: [], without: [] },
  remove: { also: MADE_FIRST, without: ["Bot settings"] },
} as const;

/** The option that says the files go to the bucket the install makes, as the help marks the permission that bucket alone needs. */
const R2_MARK = "--storage r2";

/** The option that says the records go to the database the install makes, as the help marks the permission that database alone needs. */
const D1_MARK = "--database d1";

/** The piece of a repair that an install whose records are in a database of the person's own has not: the token form asks for no right to one. */
const OWN_DATABASE_WITHOUT = ["D1 database"] as const;

/** The rows of the repair that this file settles itself, before the upload. */
const OWN_ROWS: ReadonlySet<string> = new Set(["D1 database", "Bucket", "Database"]);

/** The pieces an install keeps outside Cloudflare, each with its row: the database of the person's own on `Database steps`, the bucket of theirs on `Bucket`. */
const PIECE_ROWS = { database: "Database steps", bucket: "Bucket" } as const;

/** One of those pieces. */
type Piece = keyof typeof PIECE_ROWS;

/** How many users of a database a row names before it counts the rest. */
const NAMED_USERS = 5;

/** How the users a row names are joined: `a and b`, `a, b, and 2 more`. */
const USERS = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/** Where the install answers, with its checked addresses. */
type Target = { readonly kind: "domain"; readonly layout: DomainLayout } | { readonly kind: "no-domain"; readonly layout: AccountAddresses };

/** The account's subdomain as a run goes on with it: the one the account has, or with `stands` false the one a person gave, which the run makes. */
interface FreeAddress {
  readonly name: string;
  readonly stands: boolean;
}

/** What a run is made from, read before it makes anything. */
interface Ready {
  readonly free: FreeAddress;
  readonly target: Target;
  readonly release: Release;
}

/** Where the files go, with the key where it is a bucket of the person's own: a run refuses such a bucket without one before any piece. */
type Storing = { readonly kind: "r2"; readonly bound?: Bucket } | { readonly kind: "s3"; readonly bucket: NamedBucket; readonly key: StorageKey };

/** Where the records go, with the token where it is a database of the person's own: a run refuses such a database without one before any piece. */
type Recording = { readonly kind: "d1" } | { readonly kind: "libsql"; readonly database: OwnDatabase; readonly token: string };

/** The records as a run settled them before the first upload, with the settings an earlier install stored in them: the database poplin makes, by the id the first upload binds, or the person's own, with its token. */
type MadeRecords =
  | { readonly kind: "d1"; readonly kept: SettingValues | undefined; readonly databaseId: string | undefined }
  | { readonly kind: "libsql"; readonly kept: SettingValues | undefined; readonly database: OwnDatabase; readonly token: string };

/** What the first upload binds for the records. */
function firstOf(records: MadeRecords): FirstMade["records"] {
  return records.kind === "d1" ? { kind: "d1", databaseId: records.databaseId } : { kind: "libsql", database: records.database };
}

/** What the finish is told of the records: a database of the person's own with the token the install writes onto the Worker. */
function placedOf(records: MadeRecords): PlacedDatabase {
  return records.kind === "d1" ? { kind: "d1" } : { kind: "libsql", database: records.database, held: false, token: records.token };
}

/** The pieces of a repair the token of one kind of work is not for. */
type Without = readonly ("Bot settings" | (typeof OWN_DATABASE_WITHOUT)[number])[];

/** What one run gathers. `form` is the address of the token's form, where a permission is added. */
interface Work {
  readonly mode: Mode;
  readonly place: Place;
  readonly form: string;
  readonly rows: Row[];
  readonly steps: Step[];
  readonly blocked: Blocked[];
  readonly say: (row: Row) => void;
}

/** A write that was not sent or not taken: Cloudflare's own failure, a server of the person's own that refused, a release this code cannot place, or a database Cloudflare gave no id for. */
type NotWritten = Untaken | { readonly ok: false; readonly failure: "needs-hand" | "no-id" };

/** A database that stood before the run: as it was found, what its row says of it, and the settings an earlier install stored in it, which the run mends to; `kept` is `undefined` for one that holds none, or none this code reads. */
interface Stood {
  readonly found: Awaited<ReturnType<typeof syncDatabase>>;
  readonly detail: string;
  readonly kept: SettingValues | undefined;
  readonly after?: Then;
}

/** The question still open for the token of a database of the person's own, where the records go to one and the line gave no token; none otherwise. */
function tokenOpen(where: Where): Question<Where> | undefined {
  if (where.database.kind === "d1" || where.databaseToken !== undefined) return undefined;

  return tokenQuestion((token) => ({ ok: true, where: { ...where, databaseToken: { value: token, from: "line" } } }));
}

/** A place, or the question for the token it still lacks, with the place beside it: what the key's answer goes on to, so the token is known before the look. */
function tokened(where: Where): Read<Where> {
  const token = tokenOpen(where);

  return token === undefined ? { ok: true, where } : { ok: false, why: "open", open: [token], at: where };
}

/**
 * The question still open for the key of a bucket of the person's own, where the files go to one and the line gave no whole key; none otherwise, and none for a command that reads no key, a removal.
 * Its answer asks the token's question where that is open too.
 */
function keyOpen(where: Where, given: PartialKey | undefined): Question<Where> | undefined {
  if (given === undefined || where.storage.kind === "r2" || where.storageKey !== undefined) return undefined;

  return keyQuestion(given, (key) => tokened({ ...where, storageKey: key }));
}

/** A place, or the questions for the key and the token it still lacks, with the place beside them: a run that stops at a question names the place in the command that goes on. */
function placed(where: Where, given: PartialKey | undefined): Read<Where> {
  const key = keyOpen(where, given);
  if (key === undefined) return tokened(where);

  // The key's question stands before the token's where both are open, and its answer asks the token's: a run that may not ask learns of both at once.
  const token = tokenOpen(where);

  return { ok: false, why: "open", open: token === undefined ? [key] : [key, token], at: where };
}

/**
 * Read where an install goes from what a person typed for it: a domain, or the word for none.
 *
 * @param given - what the two variables of the key hold, which the question for the rest goes on from; `undefined` for a command that reads no key
 */
function whereOf(text: string, said: Said, given: PartialKey | undefined): Read<Where> {
  const typed = text.trim().toLowerCase();
  if (typed === "" || typed === NO_DOMAIN) return placed({ kind: "no-domain", ...said }, given);

  const layout = parseDomainLayout({ domain: typed });

  return layout.ok ? placed({ kind: "domain", layout: layout.value, ...said }, given) : { ok: false, why: "refused", refused: `${typed} ${WORDS.domain[layout.refusal]}` };
}

/** The question of where the install answers, for a run that was given neither option. */
function whichPlace(said: Said, given: PartialKey | undefined): Question<Where> {
  return {
    key: "where",
    name: "domain",
    ask: "Custom domain (Enter for workers.dev):",
    give: "pass --domain <name> or --no-domain, or set POPLIN_DOMAIN",
    answer: (text) => whereOf(text, said, given),
  };
}

/**
 * Read a name a person typed for the account's subdomain, by the rule an install without a domain holds an account's name to.
 *
 * An install under a domain is held to it too: a name a run makes is one either kind can answer under.
 */
function subdomainOf(text: string): { readonly ok: true; readonly name: string } | { readonly ok: false; readonly refused: string } {
  const name = text.trim().toLowerCase();
  if (name === "") return { ok: false, refused: WORDS.noSubdomain };

  const layout = parseAccountAddresses({ account_address: name }, SCRIPT);

  return layout.ok ? { ok: true, name } : { ok: false, refused: `${name} ${WORDS.badSubdomain}` };
}

/** The question of the account's subdomain, for an account that has none and a run that was given no name: its answer is the place with that name. */
function whichSubdomain(where: Where): Question<Where> {
  return {
    key: "subdomain",
    name: `${SUBDOMAIN} (this account has none)`,
    ask: `${SUBDOMAIN} (${WORDS.asks[where.kind]}):`,
    give: "pass --subdomain <name> or set POPLIN_SUBDOMAIN",
    answer: (text) => {
      const named = subdomainOf(text);

      return named.ok ? { ok: true, where: { ...where, subdomain: { value: named.name, from: "line" } } } : { ok: false, why: "refused", refused: named.refused };
    },
  };
}

/** Read the name a person gave for the account's subdomain, from its option or its variable; `undefined` where neither gave one. */
function saidSubdomain(given: Given): Chosen<string> | undefined | Extract<Read<Where>, { readonly why: "refused" }> {
  const flag = given.flags.get("subdomain");
  const typed = flag === true ? "" : (flag ?? given.env.POPLIN_SUBDOMAIN ?? "");
  // A variable that is set to nothing is one that was not given. An option with nothing in it is refused.
  if (flag === undefined && typed.trim() === "") return undefined;

  const named = subdomainOf(typed);

  return named.ok ? { value: named.name, from: flag === undefined ? "variable" : "line" } : { ok: false, why: "refused", refused: named.refused };
}

/** Read the account a person chose, by its option or its variable, with which; `undefined` where neither chose one, or the refusal of an id that is none. */
function accountChosen(given: Given): Chosen<string> | undefined | Extract<Read<Where>, { readonly why: "refused" }> {
  const flag = given.flags.get("account");
  const named = flag ?? given.env.POPLIN_ACCOUNT;
  if (named === undefined) return undefined;

  if (named === true || !ACCOUNT_ID.test(named)) return { ok: false, why: "refused", refused: WORDS.account };

  return { value: named, from: flag === undefined ? "variable" : "line" };
}

/** What a line gave beside the place that its own rules take, where the files and the records go as far as each was named among them: what a refusal beside the place carries, so the line that goes on keeps it. */
function acceptedBeside(account: ReturnType<typeof accountChosen>, subdomain: ReturnType<typeof saidSubdomain>, storage: StorageAnswer | RefusedBucket, database: DatabaseAnswer | RefusedDatabase): Partly {
  const kept = "refused" in storage ? storage.kept : storage;
  const records = "refused" in database ? database.kept : database;

  return {
    account: account !== undefined && "ok" in account ? undefined : account,
    subdomain: subdomain !== undefined && "ok" in subdomain ? undefined : subdomain,
    ...(kept === undefined ? {} : { storage: kept }),
    ...(records === undefined ? {} : { database: records }),
    storageKey: undefined,
    databaseToken: undefined,
  };
}

/** What a line gave beside the place, with the place itself where the line named one that parses, so the line that goes on keeps it; a domain that does not parse stays out, its own refusal coming next. */
function placedBeside(typed: string | undefined, at: Partly): Partly {
  const text = typed?.trim().toLowerCase();
  if (text === undefined || text === "") return at;

  if (text === NO_DOMAIN) return { ...at, kind: "no-domain" };

  const layout = parseDomainLayout({ domain: text });

  return layout.ok ? { ...at, kind: "domain", layout: layout.value } : at;
}

/**
 * Why a key given by halves is refused: with the bucket named, the question for the other half follows; with none named, as at a repair, nothing asks, so a half is refused rather than dropped.
 *
 * @returns the refusal; `undefined` for a key given whole or not at all, and for a half beside a bucket of the person's own, which the question completes
 */
function halfKeyRefusal(key: PartialKey | undefined, storage: StorageAnswer): string | undefined {
  if (key === undefined || (key.id === undefined) === (key.secret === undefined) || storage.kind !== "r2") return undefined;

  const [set, unset] = key.id === undefined ? [KEY_VARIABLES.secret, KEY_VARIABLES.id] : [KEY_VARIABLES.id, KEY_VARIABLES.secret];

  return `${set} is set and ${unset} is not: ${WORDS.halfKey}`;
}

/**
 * Read what a person said beside the place, each answer once: the account, the subdomain, where the files go, the key's two variables, where the records go, and the token's variable; or the first answer that is refused,
 * with every other the rules take beside it, so the line that goes on keeps them.
 */
function saidBy(given: Given): { readonly said: Said; readonly key: PartialKey | undefined } | Extract<Read<Where, Partly>, { readonly why: "refused" }> {
  // A removal reads no key and asks for none: the key's variables, whole or half, are an install's and a repair's. The token it reads, for the folders a database of the person's own records.
  const [account, subdomain, storage, key] = [accountChosen(given), saidSubdomain(given), readStorageAnswer(given), given.work === "remove" ? undefined : readGivenKey(given.env)];
  const database = readDatabaseAnswer(given);
  const token = givenToken(given, database);
  const at = acceptedBeside(account, subdomain, storage, database);
  if (account !== undefined && "ok" in account) return { ...account, at };

  if (subdomain !== undefined && "ok" in subdomain) return { ...subdomain, at };

  if ("refused" in storage) return { ok: false, why: "refused", refused: storage.refused, at };

  if (key !== undefined && "refused" in key) return { ok: false, why: "refused", refused: key.refused, at };

  if ("refused" in database) return { ok: false, why: "refused", refused: database.refused, at };

  if (typeof token === "object") return { ok: false, why: "refused", refused: token.refused, at };

  const halfKey = halfKeyRefusal(key, storage);
  if (halfKey !== undefined) return { ok: false, why: "refused", refused: halfKey, at };

  const storageKey = key?.id !== undefined && key.secret !== undefined ? { id: key.id, secret: key.secret } : undefined;
  const databaseToken = token === undefined ? undefined : ({ value: token, from: "variable" } as const);

  return { said: { account, subdomain, storage, storageKey, database, databaseToken }, key };
}

/**
 * The token's variable, as far as the line says the work needs it: checked for an install whose line names a database of the person's own, which the run reads before anything; held as the environment has it
 * for every other line, whose look learns from the Worker whether the records are read with it, a whole install's check among them, and checks it there.
 */
function givenToken(given: Given, database: ReturnType<typeof readDatabaseAnswer>): ReturnType<typeof readGivenToken> {
  return given.work === "install" && "kind" in database && database.kind === "libsql" ? readGivenToken(given.env) : heldToken(given.env);
}

/** What the line gave beside the place, as its rules take it, the key and the token excluded: every refusal keeps it, the place's own refusals too, so the line that goes on keeps the selectors, the storage, and the database. */
function besideOf(beside: ReturnType<typeof saidBy>): Partly | undefined {
  return "ok" in beside ? beside.at : { ...beside.said, storageKey: undefined, databaseToken: undefined };
}

/** The place the line names, read whole, or refused with what the line gave beside it; the question's own answer, asked again on a refusal, keeps nothing. */
function whereTyped(typed: string, beside: { readonly said: Said; readonly key: PartialKey | undefined }, at: Partly | undefined): Read<Where, Partly> {
  const where = whereOf(typed, beside.said, beside.key);

  return !where.ok && where.why === "refused" ? { ...where, at } : where;
}

/** Read the provider's own options and variables, once; an option outranks its variable. */
function read(given: Given): Read<Where, Partly> {
  const [domain, none] = [given.flags.get("domain"), given.flags.has("no-domain")];
  const beside = saidBy(given);
  const at = besideOf(beside);
  if (domain !== undefined && none) return { ok: false, why: "refused", refused: WORDS.both, at };

  if (domain === true || domain?.trim() === "") return { ok: false, why: "refused", refused: WORDS.noName, at };

  // A variable that is set to nothing is one that was not given: only Enter at the question means none.
  const typed = domain ?? (none ? NO_DOMAIN : given.env.POPLIN_DOMAIN);
  // A refusal beside the place keeps the place as far as the line named it, so the line that goes on keeps it too.
  if ("ok" in beside) return beside.at === undefined ? beside : { ...beside, at: placedBeside(typed, beside.at) };

  const { said, key } = beside;
  if (typed !== undefined && typed.trim() !== "") return whereTyped(typed, beside, at);

  // The key's and the token's questions are named beside the place's, so a run that may not ask learns of each at once; the place's answer asks them again, at the place answered.
  const unplaced: Where = { kind: "no-domain", ...said };
  const named = [keyOpen(unplaced, key), tokenOpen(unplaced)].filter((question) => question !== undefined);

  // What the line gave beside the place goes with the question: a stop there repeats the selectors, and the run that goes on asks for the place alone.
  return { ok: false, why: "open", open: [whichPlace(said, key), ...named], at: said };
}

/**
 * What the account token needs for one kind of work, a permission a line, each with when it holds where that is not always: under one kind of install alone, or only to do more.
 *
 * @param work - the kind of work, whose pieces the help is told from: the ones an install makes beside a repair's, and the ones of a repair's it is not for
 */
function tokenHelp(work: keyof typeof TOKEN_PIECES): string[] {
  const pieces = TOKEN_PIECES[work];
  const [domain, none] = [tokenFacts("domain", pieces.also, pieces.without), tokenFacts("noDomain", pieces.also, pieces.without)];
  const optional = { domain: domain.tokenOptional.map((one) => one.right), none: none.tokenOptional.map((one) => one.right) };
  const own = work === "install" ? { bucket: { also: [], without: pieces.without }, database: { also: pieces.also, without: [...pieces.without, ...OWN_DATABASE_WITHOUT] } } : { bucket: pieces, database: pieces };
  const [ownBucket, ownDatabase] = [rightsWhatever(own.bucket), rightsWhatever(own.database)];
  const line = (right: string, where: { readonly domain: readonly string[]; readonly none: readonly string[] }, more: readonly string[]): string => {
    const marks = [...(where.none.includes(right) ? [] : ["--domain"]), ...(where.domain.includes(right) ? [] : ["--no-domain"]), ...more];

    return marks.length === 0 ? right : `${right} (${marks.join(", ")})`;
  };
  const marksOf = (right: string): string[] => [...(ownBucket.has(right) ? [] : [R2_MARK]), ...(ownDatabase.has(right) ? [] : [D1_MARK])];
  const needed = [...new Set([...none.tokenRights, ...domain.tokenRights])].map((right) => line(right, { domain: domain.tokenRights, none: none.tokenRights }, marksOf(right)));

  return [...needed, ...[...new Set([...optional.none, ...optional.domain])].map((right) => line(right, optional, ["optional"]))];
}

/**
 * The permissions a token needs for some pieces, of either kind of install: the ones a work needs whatever the files' place, where the pieces leave the bucket out, and whatever the records' place, where they leave the database out.
 *
 * @param pieces - the objects the token is for, told from a repair's: the ones made beside those, and the ones of those it is not for
 */
function rightsWhatever(pieces: { readonly also: readonly (typeof MADE_FIRST)[number][]; readonly without: Without }): ReadonlySet<string> {
  return new Set([...tokenFacts("domain", pieces.also, pieces.without).tokenRights, ...tokenFacts("noDomain", pieces.also, pieces.without).tokenRights]);
}

/**
 * The objects the token of one kind of work is for, told from a repair's: an install whose files go to a bucket of the person's own makes no bucket, so its token is asked for none, and one whose records go to a
 * database of the person's own has no database at Cloudflare, so its token is asked for none. A repair's and a removal's line names neither place, which their look reads off the Worker: their forms ask for the work's every right.
 */
function piecesOf(work: keyof typeof TOKEN_PIECES, beside: Pick<Where, "storage" | "database">): { readonly also: readonly (typeof MADE_FIRST)[number][]; readonly without: Without } {
  if (work !== "install") return TOKEN_PIECES[work];

  const pieces = beside.storage.kind === "s3" ? { ...TOKEN_PIECES.install, also: [] } : TOKEN_PIECES.install;

  return beside.database.kind === "libsql" ? { ...pieces, without: [...pieces.without, ...OWN_DATABASE_WITHOUT] } : pieces;
}

/** The token form's address for a removal, by where the Worker's files and records are, which the removal reads off the Worker: no R2 right for a bucket of the person's own, no D1 right for a database of theirs. */
function removalFormOf(where: Where): (bound: { readonly files: "r2" | "s3"; readonly records: "d1" | "libsql" }) => string {
  return (bound) => tokenFacts(where.kind === "domain" ? "domain" : "noDomain", bound.files === "s3" ? [] : MADE_FIRST, bound.records === "libsql" ? OWN_DATABASE_WITHOUT : []).tokenLink;
}

/** The words of a release this CLI cannot place. They name no command line: the step the CLI names next is the newest poplin's install at the place of the run, with the choices of its line, so a dry run names no live command. */
const NEWER_RELEASE = "This release requires a newer CLI: the newest poplin's install goes on from here";

/** What the row of a Worker that runs an older release says to run after: the newest poplin's repair that updates. */
const UPDATE_THEN: Then = { step: "repair", poplin: "newest", update: true };

/** What the row of a database whose users could not be read says to run after: the repair, once the install responds. */
const REPAIR_THEN: Then = { step: "repair", poplin: "this", update: false };

/** Why a call failed, with nothing Cloudflare said but its status and the numbers of its codes, and nothing a server of the person's own said but fixed words by its status. */
function whyOf(failure: NotWritten): string {
  if (failure.failure === "refused" || failure.failure === "rate-limited" || failure.failure === "network") return failureWords(failure);

  if (failure.failure === "allowance") return WORDS.allowance;

  if (failure.failure === "server") return failure.why;

  return failure.failure === "needs-hand" ? NEWER_RELEASE : "Cloudflare returned no database id";
}

/** Add a row to the run and tell the command. */
function note(work: Work, row: Row): boolean {
  work.rows.push(row);
  work.say(row);

  return !UNDONE.has(row.state);
}

/** The row of a piece whose call failed: blocked where the token lacks its permission, which the row names. A piece of the Worker's, and the account's subdomain, need the permission the Worker's variables need. */
function failed(work: Work, object: typeof SUBDOMAIN_ROW | "R2 bucket" | "D1 database" | "Worker" | "Cron trigger" | "workers.dev route", detail: string, failure: NotWritten): false {
  const right = rightFor(object === "R2 bucket" || object === "D1 database" ? object : "Worker variable");
  if (lacksRight(failure)) note(work, { object, state: "block", detail: `${detail}: ${WORDS.lacks} ${right}`, right });
  else note(work, { object, state: "fail", detail: `${detail}: ${whyOf(failure)}` });

  return false;
}

/** The row of a piece that a sync of its own settled: made, or left as it is. */
function synced(work: Work, object: "R2 bucket" | "D1 database", detail: string, answer: Synced | Awaited<ReturnType<typeof syncDatabase>>, after?: Then): boolean {
  if (!answer.ok) return failed(work, object, detail, answer);

  return note(work, { object, state: answer.report.changedNothing ? "leave" : "make", detail, ...(after === undefined ? {} : { after }) });
}

/**
 * Settle one piece of the Worker: its code, its cron trigger, or its free address.
 *
 * @param row - `setting` is on a piece that is a switch of the Worker: a run writes it and makes nothing, so its row never says made
 * @param stands - reads whether the piece is as it should be, on a Worker that was there before the run; `undefined` on a Worker the run makes, where the piece is made with it
 * @param write - makes the piece match; never called by a dry run, nor for a piece that stands
 */
async function workerPiece(
  work: Work,
  row: { readonly object: "Worker" | "Cron trigger" | "workers.dev route"; readonly detail: string; readonly setting?: true; readonly after?: Then },
  stands: (() => Promise<CloudflareResult<boolean>>) | undefined,
  write: () => Promise<{ readonly ok: true } | NotWritten>,
): Promise<boolean> {
  const { object, detail } = row;
  const after = row.after === undefined ? {} : { after: row.after };
  const stood = stands === undefined ? undefined : await stands();
  if (stood?.ok === false) return failed(work, object, detail, stood);

  if (stood?.value === true) return note(work, { object, detail, state: "leave", ...after });

  const written = work.mode === "apply" ? await write() : ({ ok: true } as const);
  if (!written.ok) return failed(work, object, detail, written);

  return note(work, { object, detail, state: stood === undefined && row.setting !== true ? "make" : "change", ...after });
}

/** Whether two cron lists hold the same crons. */
function sameCrons(one: readonly string[], other: readonly string[]): boolean {
  return dequal(new Set(one), new Set(other));
}

/**
 * Read the account's subdomain, which a run of either kind needs before it makes anything.
 *
 * @returns the one the account has, or for an account that has none the one a person gave; with neither, the question for it; or a token that may not read it, as a block
 */
async function freeAddressOf(place: Place, where: Where, form: string): Promise<FreeAddress | Unanswered<Where> | Blocked | CloudflareFailure> {
  const read = await readFreeAddress(place.connection, place.accountId);
  if (!read.ok && lacksRight(read)) {
    const right = rightFor("Worker variable");

    return { what: "right_lacking", right, words: `${SUBDOMAIN_ROW}: ${WORDS.lacks} ${right}`, address: form };
  }

  if (!read.ok) return read;

  if (read.value !== undefined) return { name: read.value, stands: true };

  return where.subdomain === undefined ? { ok: false, why: "answer", question: whichSubdomain(where), refused: undefined } : { name: where.subdomain.value, stands: false };
}

/** Where the install answers: the domain's own layout, or the three hosts under the account's subdomain. A subdomain the account has that is too long for those hosts is a block. */
function targetOf(where: Where, free: FreeAddress, accountId: string): Target | Blocked {
  if (where.kind === "domain") return { kind: "domain", layout: where.layout };

  const layout = parseAccountAddresses({ account_address: free.name }, SCRIPT);
  if (layout.ok) return { kind: "no-domain", layout: layout.value };

  return { what: "no_address", words: WORDS.noAddress, address: `https://dash.cloudflare.com/${accountId}/workers-and-pages` };
}

/**
 * Settle the account's subdomain, the first piece of a run that writes at Cloudflare: left where the account has one, made where it has none.
 *
 * @returns whether the run goes on; a name Cloudflare gives no account makes nothing and tells no row, and is the question for another
 */
async function freeAddressPiece(work: Work, free: FreeAddress, where: Where): Promise<boolean | Unanswered<Where>> {
  const detail = `${free.name}.workers.dev`;
  if (free.stands) return note(work, { object: SUBDOMAIN_ROW, state: "leave", detail });

  const made = work.mode === "apply" ? await makeFreeAddress(work.place.connection, work.place.accountId, free.name) : ({ ok: true } as const);
  if (made.ok) return note(work, { object: SUBDOMAIN_ROW, state: "make", detail });

  if (made.failure === "taken") return { ok: false, why: "answer", question: whichSubdomain(where), refused: `${detail} ${WORDS.taken}` };

  return failed(work, SUBDOMAIN_ROW, detail, made);
}

/** Fetch the newest release the project published, with every digest checked; a release there is none of is the block that says why. */
async function releaseOf(reach: Reach): Promise<Release | Blocked | "unreachable"> {
  const release = await newestRelease(reach);
  if (typeof release !== "string" || release === "unreachable") return release;

  if (release === "no_release") return { what: release, words: WORDS.noRelease, address: homepage };

  return release === "newer_release" ? { what: release, words: NEWER_RELEASE, address: homepage } : { what: release, words: WORDS.badRelease, address: homepage };
}

/**
 * What the row of a Worker that stood before the run says: the release its code states, or that it states none, which the command's last line then says what to do about.
 *
 * A Worker that is behind the release this run would upload is told the repair that takes it there: the newest poplin's, which places the newest release whatever its schema, at the install's place and with the run's own token.
 *
 * @param runs - the release the Worker's own binding states, as the look read it; `undefined` for a Worker that states none
 * @param newest - the release this run would upload
 */
function stoodWorker(runs: string | undefined, newest: string): string {
  if (runs === undefined) return `${SCRIPT}, ${WORDS.unknown}`;

  if (!isAbove(newest, runs)) return `${SCRIPT}, runs ${runs}`;

  return `${SCRIPT}, runs ${runs}; ${newest} ${WORDS.out} ${WORDS.updates} ${WORDS.deploys}`;
}

/** What an install made before its first upload, and the first upload states: the Worker's name, where the files go, where the records go, and whether the logs are kept. */
interface FirstMade {
  readonly standing: boolean;
  readonly files: { readonly kind: "r2"; readonly bucket: string } | { readonly kind: "s3"; readonly storage: OwnBucket };
  readonly records: { readonly kind: "d1"; readonly databaseId: string | undefined } | { readonly kind: "libsql"; readonly database: OwnDatabase };
  readonly logsKept: boolean;
}

/**
 * The Worker's own pieces: its first upload, with the bindings the install made, then its trigger and its address.
 *
 * @param made - what the install made before the upload, which the upload binds: the install's bucket, or the person's own as the variable the Worker reads it from
 */
async function workerPieces(work: Work, target: Target, release: Release, made: FirstMade): Promise<boolean> {
  const { connection, accountId } = work.place;
  const worker = { accountId, script: SCRIPT };
  const { bundle } = release;
  const wanted = { enabled: target.kind === "no-domain", previews_enabled: false };
  const reads = <Value>(read: () => Promise<CloudflareResult<Value>>, same: (value: Value) => boolean): (() => Promise<CloudflareResult<boolean>>) | undefined => {
    if (!made.standing) return undefined;

    return async () => {
      const answer = await read();

      return answer.ok ? { ok: true, value: same(answer.value) } : answer;
    };
  };

  const uploaded = await workerPiece(
    work,
    { object: "Worker", detail: made.standing ? stoodWorker(work.place.runs, bundle.version) : `${SCRIPT}, runs ${bundle.version}`, ...(made.standing && isAbove(bundle.version, work.place.runs ?? bundle.version) ? { after: UPDATE_THEN } : {}) },
    made.standing ? async () => ({ ok: true, value: true }) : undefined,
    async () => {
      if (made.records.kind === "d1" && made.records.databaseId === undefined) return { ok: false, failure: "no-id" };

      const place = placeBinding(target.kind === "domain" ? { kind: "domain", domain: target.layout.domain } : { kind: "no-domain" });
      // The bucket and the database of the person's own are stated by the first upload too: a look between the upload and the finish then finds an install started, not a Worker that lost its bucket or its database.
      const storage = made.files.kind === "s3" ? [{ name: INSTALL_OBJECTS.storageBinding, type: "json", json: made.files.storage }] : [];
      const database = made.records.kind === "libsql" ? [{ name: INSTALL_OBJECTS.ownDatabaseBinding, type: "json", json: made.records.database }] : [];
      const bucket = made.files.kind === "r2" ? made.files.bucket : undefined;
      const databaseId = made.records.kind === "d1" ? made.records.databaseId : undefined;

      return putFirst(connection, worker, bundle, { bindings: [...release.first({ script: SCRIPT, bucket, databaseId }), place, ...storage, ...database], logsKept: made.logsKept });
    },
  );
  if (!uploaded) return false;

  const scheduled = await workerPiece(
    work,
    { object: "Cron trigger", detail: bundle.deploy.crons.join(", ") },
    reads(
      () => readCrons(connection, worker),
      (crons) => sameCrons(crons, bundle.deploy.crons),
    ),
    () => putCrons(connection, worker, bundle.deploy.crons),
  );
  if (!scheduled) return false;

  return workerPiece(
    work,
    { object: "workers.dev route", detail: target.kind === "no-domain" ? `enabled: ${target.layout.adminHost}` : "disabled", setting: true },
    reads(
      () => callCloudflare(connection, (api) => new BaseSubdomain(api).get(SCRIPT, { account_id: accountId })),
      (current) => current.enabled === wanted.enabled && current.previews_enabled === wanted.previews_enabled,
    ),
    () => callCloudflare(connection, (api) => new BaseSubdomain(api).create(SCRIPT, { account_id: accountId, ...wanted })),
  );
}

/**
 * Finish the install with the repair of its kind and its first login: the code the dashboard's Domain screen runs, on a Worker with nothing set.
 *
 * The repair is given the account the token was found in, so it looks for no other.
 * A database that stood before the run and holds an earlier install's settings is what the Worker goes on with: its login is mended to those users, its rules to those settings, and `--user` is not used.
 *
 * @param kept - the settings such a database holds; `undefined` for a database the Worker stores its first settings in
 * @returns whether Cloudflare answered; its rows are added to the run, but the database's, which stands by now
 */
async function finish(work: Work, target: Target, login: Login, kept: SettingValues | undefined, reach: Reach, own: { readonly storage: PlacedStorage; readonly database: PlacedDatabase }): Promise<boolean> {
  const settings = kept ?? defaultSettings({ installer: login });
  const parts = { script: SCRIPT, first: { login: settings.users[0] ?? login, accountId: work.place.accountId }, ...own, fetch: reach.fetch, now: reach.now, sleep: reach.sleep, ride: work.place.connection.ride, stopped: reach.stopped };
  const plug = target.kind === "domain" ? createDomainPlug({ ...parts, layout: target.layout }) : createPathPlug({ ...parts, layout: target.layout });
  const reading = await (work.mode === "plan" ? plug.check(work.place.connection.key, async () => settings) : plug.repair(work.place.connection.key, async () => settings));
  if (!reading.ok && reading.refusal === "unreachable") return false;

  if (!reading.ok) {
    note(work, { object: "Token", state: "fail", detail: WORDS.refusedLater });

    return true;
  }

  const loginOff = work.blocked.some((block) => block.what === "login_off");
  for (const row of commandRows(reading.rows.filter((entry) => !OWN_ROWS.has(entry.object)))) note(work, rowOf(row, work.mode, loginOff));

  work.steps.push(...reading.steps);

  return true;
}

/** What a run came to, from what it gathered. Each permission a row names as lacking is a block too, once. */
function done(work: Work, known: { readonly release?: string; readonly address?: string; readonly unused?: Login | undefined }): Installed {
  const blocked = [...work.blocked, ...lackingOf(work.rows, work.form)];
  const ready = blocked.length === 0 && !work.rows.some((row) => UNDONE.has(row.state));

  return { ok: true, rows: work.rows, steps: work.steps, blocked, release: known.release, address: known.address, ready, proof: "reads", unused: known.unused };
}

/**
 * Read what a run is made from, before it makes anything: the account's subdomain, where the install answers, and the release.
 *
 * @returns the three; or the run's end with nothing changed: a block of any of them, or the question for a subdomain nobody named
 */
async function prepared(work: Work, where: Where, reach: Reach): Promise<Ready | Installed | Unanswered<Where>> {
  const free = await freeAddressOf(work.place, where, work.form);
  if ("failure" in free && free.failure === "network") return UNREACHABLE;

  // A read Cloudflare answered and refused is a row that failed, as any other piece's: it is no missing answer of Cloudflare's.
  if ("failure" in free) {
    note(work, { object: SUBDOMAIN_ROW, state: "fail", detail: failureWords(free) });

    return done(work, {});
  }

  if ("why" in free) return free;

  if ("what" in free) return done({ ...work, blocked: [...work.blocked, free] }, {});

  const target = targetOf(where, free, work.place.accountId);
  if ("what" in target) return done({ ...work, blocked: [...work.blocked, target] }, {});

  const release = await releaseOf(reach);
  if (release === "unreachable") return UNREACHABLE;

  return "what" in release ? done({ ...work, blocked: [...work.blocked, release] }, {}) : { free, target, release };
}

/** The words of a database whose users could not be read, whose row says to run the repair once the install responds (`REPAIR_THEN`). */
function unreadUsers(): string {
  return `${WORDS.unreadUsers}. When the install responds, the repair syncs the login to its stored users`;
}

/**
 * Find the database of poplin's name that stood before the run, and read what it holds for it.
 *
 * Where a person said to use data that was left behind, no Worker is bound to it, so only its tables say whose it is.
 * One that is poplin's is read for the settings an earlier install stored: the Worker keeps those, and stores its first ones only in a database that holds none.
 *
 * @param adopted - whether the name alone matched the database, which its row then says
 * @returns the database with what its row says of it and the settings it holds; `undefined` where the account has none; or `false` once the row of a database that is not poplin's, or that could not be read, is in the run
 */
async function stoodDatabase(work: Work, adopted: boolean): Promise<Stood | undefined | false> {
  const { connection, accountId } = work.place;
  const name = INSTALL_OBJECTS.database;
  const found = await syncDatabase(connection, accountId, "plan");
  if (!found.ok) return failed(work, "D1 database", name, found);

  if (found.id === undefined) return undefined;

  const holder = await readHolder(connection, accountId, found.id);
  if (!holder.ok) return failed(work, "D1 database", name, holder);

  if (holder.value === "other") {
    note(work, { object: "D1 database", state: "block", detail: `${name}: ${holderWords(holder.value)}: ${WORDS.notUsed}` });

    return false;
  }

  const stored = holder.value === "poplin" ? await readStored(d1Records(connection, { accountId, databaseId: found.id })) : undefined;
  if (stored?.state === "unread") return failed(work, "D1 database", name, stored.failure);

  const said = [...(adopted ? [holderWords(holder.value)] : []), ...(stored?.state === "another" ? [unreadUsers()] : [])];

  return { found, detail: said.length === 0 ? name : `${name} (${said.join("; ")})`, kept: stored?.state === "stored" ? stored.settings : undefined, ...(stored?.state === "another" ? { after: REPAIR_THEN } : {}) };
}

/** The users a database holds, named for a row: the first five, and how many more there are. */
function namedUsers(users: readonly Login[]): string {
  const more = users.length - NAMED_USERS;

  return USERS.format(more > 0 ? [...users.slice(0, NAMED_USERS), `${more} more`] : users);
}

/** The first login a person gave, where the database holds users already and it is none of them; `undefined` where the login is used, or is a user already. */
function unusedLogin(login: Login, kept: SettingValues | undefined): Login | undefined {
  return kept === undefined || kept.users.includes(login) ? undefined : login;
}

/**
 * The row of the first login a person gave, where the database holds users already; `undefined` where it holds none, and the login is used.
 *
 * It names the users the login is mended to, whether the person is one of them or not: the database may be one somebody else left under poplin's name, and they are who logs in from then on.
 * The command says how a person who is none of them is let in: the run's answer names that login as unused.
 */
function keptUsersRow(login: Login, kept: SettingValues | undefined): Row | undefined {
  if (kept === undefined) return undefined;

  const users = kept.users.length === 1 ? "its user" : `its ${kept.users.length} users`;
  const held = `The database already has ${users}, and only they can log in: ${namedUsers(kept.users)}.`;
  if (unusedLogin(login, kept) === undefined) return { object: "First user", state: "leave", detail: `${login}: already a user. ${held}` };

  return { object: "First user", state: "leave-out", detail: `${login}: not used. ${held}` };
}

/**
 * Settle where the files go: the bucket the install makes, made or left; or the person's own, which stands as it is, with a row for whether an upload's files go to it straight.
 *
 * @param storing - where the files go: the person's own bucket probed already, with the key the Worker is given with the variables, or the bucket poplin makes
 * @returns the files' place as the repair writes it; `undefined` once its row stopped the run
 */
async function storagePiece(work: Work, storing: Probing, adopted: boolean): Promise<PlacedStorage | undefined> {
  if (storing.kind === "s3") return ownBucketPiece(work, storing.bucket, storing.key, storing.probed);

  const { connection, accountId } = work.place;
  // The bucket is the one a Worker that stands binds, read where it binds it; one bound beyond the API's jurisdictions is none this run reads, and the run says so in place of making a second bucket.
  const bound: Bucket = storing.bound ?? { name: INSTALL_OBJECTS.bucket };
  const { name, jurisdiction } = bound;
  if (jurisdiction !== undefined && !isJurisdiction(jurisdiction)) {
    note(work, { object: "R2 bucket", state: "fail", detail: `${bucketWords(name, jurisdiction)}: ${WORDS.beyondJurisdiction}` });

    return undefined;
  }

  // poplin makes buckets under its own name alone, which its removal takes: a Worker bound to a bucket of another name that the account lacks is told the two ways out, and nothing is made in its place.
  if (name !== INSTALL_OBJECTS.bucket) return boundBucketPiece(work, { name, jurisdiction });

  const bucket = await syncBucket(connection, accountId, work.mode, jurisdiction);
  const taken = adopted && bucket.ok && bucket.report.changedNothing;

  return synced(work, "R2 bucket", `${bucketWords(name, jurisdiction)}${taken ? ` (${BY_NAME})` : ""}`, bucket) ? { kind: "r2" } : undefined;
}

/** The row of a bucket the Worker binds under another name than poplin's: left where the account has it, failed with the ways out where it does not; never made. */
async function boundBucketPiece(work: Work, bound: { readonly name: string; readonly jurisdiction: Jurisdiction | undefined }): Promise<PlacedStorage | undefined> {
  const named = bucketWords(bound.name, bound.jurisdiction);
  const listed = await listBuckets(work.place.connection, work.place.accountId, bound.jurisdiction, bound.name);
  if (!listed.ok) {
    failed(work, "R2 bucket", named, listed);

    return undefined;
  }

  if (planBucket(listed.value, bound.name).some((step) => step.kind === "leave")) return note(work, { object: "R2 bucket", state: "leave", detail: named }) ? { kind: "r2" } : undefined;

  note(work, { object: "R2 bucket", state: "fail", detail: `${named}: ${WORDS.boundMissing}: ${WORDS.boundWays}` });

  return undefined;
}

/**
 * The rows of a bucket of the person's own, once the subdomain is settled: the bucket as the probe found it before anything was made, and whether an upload's files go to it straight.
 *
 * @returns what the Worker is told of the bucket, with what the probe decided
 */
function ownBucketPiece(work: Work, bucket: NamedBucket, key: StorageKey, probed: Extract<BucketProbed, { readonly ok: true }>): PlacedStorage {
  note(work, { object: "Bucket", state: "leave", detail: bucketText(bucket) });
  const tried = probed.direct ? WORDS.directOn : `${WORDS.directOff}${probed.why === undefined ? "" : `: ${probed.why}`}`;
  note(work, { object: "Direct uploads", state: "make", detail: work.mode === "plan" ? WORDS.directPlanned : tried });

  return { kind: "s3", bucket: storageValue(bucket, probed.direct), held: false, key };
}

/** Where the files go, with the key of a bucket of the person's own; `undefined` for such a bucket whose key is not known yet. */
function storingOf(where: Where): Storing | undefined {
  if (where.storage.kind === "r2") return where.storage;

  return where.storageKey === undefined ? undefined : { kind: "s3", bucket: where.storage.bucket, key: where.storageKey };
}

/** Where the records go, with the token of a database of the person's own; `undefined` for such a database whose token is not known yet. */
function recordingOf(where: Where): Recording | undefined {
  if (where.database.kind === "d1") return where.database;

  return where.databaseToken === undefined ? undefined : { kind: "libsql", database: where.database.database, token: where.databaseToken.value };
}

/** How a look reads the account's buckets: an install on the bucket poplin makes needs them; a removal wants them, for what a gone Worker may have left; a repair, and an install on a bucket of the person's own, read none. */
function bucketsRead(work: "install" | "repair" | "remove", where: Where): Buckets {
  if (work === "remove") return "wanted";

  return work === "install" && where.storage.kind === "r2" ? "needed" : "none";
}

/** How a look reads the account's databases: every run needs them, but an install on a database of the person's own, which has none at Cloudflare. */
function databasesRead(work: "install" | "repair" | "remove", where: Where): Databases {
  return work === "install" && where.database.kind === "libsql" ? "none" : "needed";
}

/**
 * The question for the token of a database of the person's own, at the look of a repair or a removal: a repair reads the records with it, and a removal the folders of a bucket of the person's own; an install asks for it itself.
 *
 * @returns the question, where the Worker's records are in such a database, the work reads them, and the line gave no token; else `undefined`
 */
function tokenAsked(work: "install" | "repair" | "remove"): NonNullable<Parameters<typeof findInstall>[3]["tokenQuestion"]> {
  return (where, stood, at) => {
    if (stood.recorded?.kind !== "libsql") return undefined;

    // An install asks for the token itself, at a started Worker and a new one; at a whole one the command's check of the install reads the records, as a repair does. A removal reads the folders of a bucket of
    // the person's own from the records, at a whole Worker and a started one; a repair reads them at a whole one.
    const reads = work === "remove" ? stood.stored?.kind === "s3" : at === "whole";
    if (!reads) return undefined;

    // The variable's token is checked here, where the records are first read with it: a text of no token's shape is asked for anew, and the run that asks nothing is told what the variable holds.
    const held = where.databaseToken;
    if (held !== undefined && (held.from === "line" || tokenShaped(held.value))) return undefined;

    return tokenQuestion((token) => ({ ok: true, where: { ...where, databaseToken: { value: token, from: "line" } } }), held === undefined ? "set" : "reset");
  };
}

/** The look into a database of the person's own, before an install: absent for a run that goes to D1, that has no token yet, or that is no install. */
function heldDatabaseOf(where: Where, reach: Reach, work: "install" | "repair" | "remove"): ((resumed: boolean) => Promise<FolderLook>) | undefined {
  const recording = recordingOf(where);
  if (work !== "install" || recording === undefined || recording.kind !== "libsql") return undefined;

  return async (resumed) => {
    const tables = await writableOf(databasePlaceOf(recording.database, recording.token), reach);
    const name = databaseText(recording.database);
    // A resumed install's own records hold the database, which stops nothing; a fresh one takes an earlier install's records only once a person said to.
    if (tables.kind === "empty" || (tables.kind === "held" && resumed)) return { kind: "empty" };

    if (tables.kind === "held") return { kind: "held", words: `${name} ${WORDS.databaseHeld}` };

    return { kind: "unread", words: `${name}${refusedWordsOf(tables)}` };
  };
}

/**
 * What the look found: nothing; a started install, with the release its standing Worker states, where it states one; or a leftover a person said to take, with whether the look showed records in the person's database,
 * since a yes to a leftover bucket alone covers none written since.
 */
type Taking = { readonly state: "none" } | { readonly state: "started"; readonly runs: string | undefined } | { readonly state: "adopted"; readonly recordsSeen: boolean };

/** What the look found, as the run takes it. */
function takingOf(found: Startable<Place, Where>): Taking {
  if (found.state === "none") return { state: "none" };

  return found.state === "started" ? { state: "started", runs: found.place.runs } : { state: "adopted", recordsSeen: found.place.recordsSeen };
}

/**
 * The row that fails the run on the database before anything is made: tables that are not poplin's, no answer, no write taken with the token, or records the look did not see; `undefined` for a database the run takes.
 *
 * Records written since the look are an earlier install's all the same: taken on a person's word alone, as the look takes them with `adopted` where it showed them, or as a `started` run's own.
 */
function databaseRefusal(tables: Probed, name: string, taking: Taking): Row | undefined {
  if (tables.kind === "empty") return undefined;

  if (tables.kind === "held") return taking.state === "started" || (taking.state === "adopted" && taking.recordsSeen) ? undefined : { object: "Database", state: "fail", detail: `${name} ${WORDS.databaseHeld}` };

  return { object: "Database", state: "fail", detail: `${name}: ${tables.kind === "foreign" ? WORDS.databaseForeign : tables.why}` };
}

/** What the look says after the database's name of one it refuses: tables that are not poplin's, no answer with why, or no write taken with the token with why. */
function refusedWordsOf(tables: Exclude<Probed, { readonly kind: "empty" | "held" }>): string {
  if (tables.kind === "foreign") return ` ${WORDS.databaseForeign}`;

  return tables.kind === "unread" ? ` ${WORDS.databaseUnread} ${tables.why}` : `: ${tables.why}`;
}

/** The row of the schema steps of a database of the person's own, after the install read how it stands or ran them; none for a database at this code's schema. */
function stepsRow(stepped: Stepped, name: string): Row | undefined {
  if (stepped.state === "current") return undefined;

  if (stepped.state === "behind") return { object: "Database steps", state: stepped.from === 0 ? "make" : "change", detail: `${name}: schema ${stepped.from} to ${OWN_SCHEMA}` };

  if (stepped.state === "another") return { object: "Database steps", state: "block", detail: `${name}: ${WORDS.another}` };

  if (stepped.state === "failed") return { object: "Database steps", state: "fail", detail: `${name}: step ${stepped.step} ${WORDS.stepFailed}` };

  return { object: "Database steps", state: "fail", detail: `${name}: ${whyOf(stepped.failure)}` };
}

/** A database of the person's own the preflight proved, and whether an earlier install's records are in it; its place and its name are the recording's. */
interface Proven {
  readonly recording: Extract<Recording, { readonly kind: "libsql" }>;
  readonly held: boolean;
}

/**
 * Read a database of the person's own and prove the token writes it, before anything at Cloudflare is written: a database that does not answer, holds tables that are not poplin's, takes no write, or holds records
 * the run may not take fails the run on its row, and nothing is made beside it. No row is told for one the run takes: its rows come with its steps, once the subdomain is settled.
 *
 * @param taking - what the look found, `none`, `started` for the run's own records, or `adopted` for a leftover a person said to take, whether the look showed records in this database, and the standing Worker's release
 * @returns the database, proven; `undefined` where its row stopped the run
 */
async function ownDatabasePreflight(work: Work, recording: Extract<Recording, { readonly kind: "libsql" }>, reach: Reach, taking: Taking): Promise<Proven | undefined> {
  const name = databaseText(recording.database);
  const place = databasePlaceOf(recording.database, recording.token);
  const tables = await writableOf(place, reach);
  const refused = databaseRefusal(tables, name, taking);
  if (refused !== undefined) {
    note(work, refused);

    return undefined;
  }

  return { recording, held: tables.kind === "held" };
}

/**
 * The rows of a database of the person's own, once the subdomain is settled: the database, the settings an earlier install stored in it where it holds poplin's records, and its schema steps, which the run applies
 * and a dry run reads.
 *
 * @returns what the Worker is told of the database, and the settings it holds for the finish; `undefined` where its row stopped the run
 */
async function ownDatabaseRecords(work: Work, proven: Proven, reach: Reach): Promise<MadeRecords | undefined> {
  const { database, token } = proven.recording;
  const name = databaseText(database);
  // The steps run before the records are read: an earlier install's settings at an older schema read as another build's until the run brings the database to this code's, which a dry run cannot.
  const records = ownRecords(databasePlaceOf(database, token), reach);
  const stepped = await stepDatabase(records, { mode: work.mode, now: reach.now() });
  const steps = stepsRow(stepped, name);
  // A database at a schema this code does not read, a step that failed, or a server that stopped answering: the steps' row says so, and the records are not read behind it.
  if (stepped.state !== "current" && stepped.state !== "behind") {
    note(work, { object: "Database", state: "leave", detail: name });
    if (steps !== undefined) note(work, steps);

    return undefined;
  }

  const held = await recordsHeld(records, proven.held, { mode: work.mode, pending: stepped.state === "behind" }, name);
  // The steps' row stands beside a settings row that stops the run: the steps a run applied are a change of the database, which the row says.
  if ("object" in held) {
    note(work, held);
    if (steps !== undefined) note(work, steps);

    return undefined;
  }

  note(work, { object: "Database", state: "leave", detail: held.kind === "deferred" ? `${name} (${WORDS.usersAfterSteps})` : name });
  if (steps !== undefined && !note(work, steps)) return undefined;

  return { kind: "libsql", kept: held.kind === "read" ? held.settings : undefined, database, token };
}

/** The settings a database of the person's own holds for the install: read; absent, in a database no install stored any in; or deferred, to be read by the run once its steps ran, which a dry run cannot. */
type HeldRecords = { readonly kind: "read"; readonly settings: SettingValues } | { readonly kind: "absent" } | { readonly kind: "deferred" };

/**
 * What a database of the person's own holds for the install, once its steps' standing is read: the settings an earlier install stored, where it holds poplin's records; or the row that says why they are not read.
 *
 * Settings another build wrote, at this code's schema, are ones the Worker refuses to start on, so they block the run; a dry run with steps still to run cannot read them yet, and defers them instead.
 *
 * @param held - whether the database holds poplin's records, by its tables
 * @param standing - whether the run reads alone, and whether steps are still to run
 * @returns the settings as read, absent, or deferred; or the row of a database that did not answer, or holds settings this build does not read
 */
async function recordsHeld(records: Records, held: boolean, standing: { readonly mode: Mode; readonly pending: boolean }, name: string): Promise<HeldRecords | Row> {
  if (!held) return { kind: "absent" };

  const stored = await readStored(records);
  if (stored.state === "unread") return { object: "Database", state: "fail", detail: `${name}: ${whyOf(stored.failure)}` };

  if (stored.state === "stored") return { kind: "read", settings: stored.settings };

  if (stored.state === "none") return { kind: "absent" };

  return standing.mode === "plan" && standing.pending ? { kind: "deferred" } : { object: "Database", state: "block", detail: `${name}: ${WORDS.settingsAnother}` };
}

/** The look into the folder of a bucket of the person's own, before an install: absent for a run that goes to R2, that has no key yet, or that is no install. */
function heldFolderOf(where: Where, reach: Reach, work: "install" | "repair" | "remove"): ((resumed: boolean, left: Left) => Promise<FolderLook>) | undefined {
  const storing = storingOf(where);
  if (work !== "install" || storing === undefined || storing.kind !== "s3") return undefined;

  return async (resumed, left) => {
    const folder = await folderOf(storing.bucket, storing.key, reach);
    if (folder.kind === "empty") return folder;

    // Beside records left behind, the folder is where those records say the install's files are: an install that takes the records takes the folder with them, not another.
    if (folder.kind === "held") return { kind: "held", words: `${bucketText(storing.bucket)} ${left.database ? WORDS.folderHeldRecords : WORDS.folderHeld}` };

    if (folder.kind === "unread") return { kind: "unread", words: `${bucketText(storing.bucket)} ${WORDS.folderUnread} ${folder.why}` };

    // A fresh install picks another folder; a resumed one cannot, its own objects being in this one, nor can one that takes records left behind, which name this folder: for those the object goes, named.
    return { kind: "unread", words: `${bucketText(storing.bucket)} ${resumed || left.database ? foreignObjectWords(folder.key) : FOREIGN_FOLDER_WORDS}` };
  };
}

/**
 * What an install needs of the code its Worker runs, by where it keeps its records and its files: a database of the person's own read, and a bucket of theirs served, each named as its row names it where
 * the install keeps them there. An install on the database and the bucket poplin makes needs nothing of the kind.
 */
type Needs = { readonly database: string; readonly bucket: string | undefined } | { readonly database: undefined; readonly bucket: string };

/** What an install needs of its Worker's code; `undefined` for one on the database and the bucket poplin makes. */
function needsOf(recording: Recording, storing: Storing): Needs | undefined {
  const bucket = storing.kind === "s3" ? bucketText(storing.bucket) : undefined;
  if (recording.kind === "libsql") return { database: databaseText(recording.database), bucket };

  return bucket === undefined ? undefined : { database: undefined, bucket };
}

/** The piece whose row a stop that is about the whole release goes on: the database's where the install reads one, else the bucket's. */
function firstPiece(needs: Needs): Piece {
  return needs.database === undefined ? "bucket" : "database";
}

/**
 * What the code the Worker runs, or will run, keeps: the release by name, the schema it keeps a database at, and whether its Worker reads a database of the person's own and serves a bucket of theirs; or
 * why none of that is known, which is the row that stops the run.
 */
type Keeps =
  | { readonly read: true; readonly named: string; readonly schema: number; readonly libsql: boolean; readonly s3: boolean }
  | { readonly read: false; readonly why: string };

/** What the release this run uploads keeps, by the manifest the run checked already. */
function uploadKeeps(release: Release): Keeps {
  return { read: true, named: `the newest release ${release.bundle.version}`, schema: release.schema, libsql: release.bundle.libsql, s3: release.bundle.s3 };
}

/**
 * The way past a release the run cannot go on with, told on one piece's row.
 *
 * - The newest release lacks that piece: a newer release, named for the piece.
 * - The newest release lacks the install's other piece: that piece by name, then a newer release, since removing the Worker and installing again would stop on it at once.
 * - The install reads a database of the person's own, and the newest release keeps a database at another schema than this CLI's: remove the Worker, then install with the newest release's own poplin.
 * - Else: remove the Worker and install again, which uploads the newest release.
 */
function wayPast(release: Release, needs: Needs, row: Piece): string {
  const lacks = { database: needs.database !== undefined && !release.bundle.libsql, bucket: needs.bucket !== undefined && !release.bundle.s3 };
  if (lacks[row]) return row === "database" ? WORDS.newerRelease : WORDS.newerReleaseBucket;

  if (lacks.database) return `${WORDS.newestD1Only}: ${WORDS.newerRelease}`;

  if (lacks.bucket) return `${WORDS.newestR2Only}: ${WORDS.newerReleaseBucket}`;

  return needs.database === undefined || release.schema === OWN_SCHEMA ? WORDS.removeAndRerun : `${WORDS.removeThenWith} ${release.bundle.version}`;
}

/**
 * What a standing Worker's release keeps: its schema by the website's pin for it, and what its Worker reads and serves by its manifest, the one the run checked already where the standing release is the
 * newest, else the one fetched from its own page and checked against the pin's digest. The Worker's own DATABASE and STORAGE bindings prove nothing: the install writes them before the Worker starts.
 *
 * @param runs - the release the Worker's own binding states, as the look read it; `undefined` for a Worker that states none
 * @returns what the release keeps, or why it is not known; `unreachable` where the page did not answer
 */
async function standingKeeps(reach: Reach, release: Release, runs: string | undefined, needs: Needs): Promise<Keeps | "unreachable"> {
  const way = wayPast(release, needs, firstPiece(needs));
  if (runs === undefined) return { read: false, why: `${WORDS.unidentifiedRelease}: ${way}` };

  const named = `the standing Worker's release ${runs}`;
  const pin = Object.hasOwn(release.pins, runs) ? release.pins[runs] : undefined;
  if (pin === undefined) return { read: false, why: `${named} ${WORDS.unlistedRelease}: ${way}` };

  const known = { read: true, named, schema: pin.schema } as const;
  if (runs === release.bundle.version) return { ...known, libsql: release.bundle.libsql, s3: release.bundle.s3 };

  const manifest = await releaseReads({ fetch: reach.fetch }, runs, pin);
  if (manifest.ok) return { ...known, libsql: manifest.libsql, s3: manifest.s3 };

  if (manifest.why === "unreachable") return manifest.why;

  return { read: false, why: manifest.why === "needs_hand" ? `${named} ${WORDS.manifestUnread}: ${WORDS.schemaWay}` : `${named} ${WORDS.manifestChanged}: ${way}` };
}

/**
 * Whether the code the Worker runs, or will run, reads the database of the person's own and serves the bucket of theirs the install keeps its records and its files in, and keeps a database at this CLI's
 * schema where the CLI brings such a database to it. A release that lacks one of those, one at another schema, or one whose code keeps nobody knows what, is the row that stops the run, the database's
 * before the bucket's: the Worker could not run on them after it.
 */
function releaseAgreed(work: Work, needs: Needs, keeps: Keeps, newest: Release): boolean {
  const blocked = (piece: Piece, why: string): boolean => note(work, { object: PIECE_ROWS[piece], state: "block", detail: `${piece === "database" ? needs.database : needs.bucket}: ${why}` });
  if (!keeps.read) return blocked(firstPiece(needs), keeps.why);

  if (needs.database !== undefined && !keeps.libsql) return blocked("database", `${keeps.named} ${WORDS.d1Only}: ${wayPast(newest, needs, "database")}`);

  if (needs.bucket !== undefined && !keeps.s3) return blocked("bucket", `${keeps.named} ${WORDS.r2Only}: ${wayPast(newest, needs, "bucket")}`);

  if (needs.database === undefined || keeps.schema === OWN_SCHEMA) return true;

  return blocked("database", `this CLI keeps a database at schema ${OWN_SCHEMA}, and ${keeps.named} keeps a database at schema ${keeps.schema}: ${WORDS.schemaWay}`);
}

/**
 * Hold the code the Worker runs, or will run, to what the install needs of it, before anything is read or written: the release this run uploads, or the one a standing Worker keeps running, says in its
 * manifest what its Worker reads and serves, or the run stops on the row of the first piece it lacks.
 *
 * @returns whether the run goes on; `unreachable` where the website's page for the standing Worker's release did not answer
 */
async function codeAgreed(work: Work, needs: Needs, reach: Reach, taking: Taking, release: Release): Promise<boolean | "unreachable"> {
  const keeps = taking.state === "started" ? await standingKeeps(reach, release, taking.runs, needs) : uploadKeeps(release);

  return keeps === "unreachable" ? keeps : releaseAgreed(work, needs, keeps, release);
}

/**
 * The database poplin makes, read where one stood before the run, on an adopted leftover or a started install whose records go to it; `undefined` where the account has none to read, or the records go elsewhere.
 * A database that is somebody else's stops the run before anything is made beside it, as `false`. One this run makes holds nothing to read.
 */
async function leftOf(work: Work, recording: Recording, state: Taking["state"]): Promise<Stood | undefined | false> {
  return recording.kind === "d1" && state !== "none" ? stoodDatabase(work, state === "adopted") : undefined;
}

/** Where the files go, as the first upload and the finish are told: the person's bucket, or the one poplin makes. */
function filesOf(storage: PlacedStorage): FirstMade["files"] {
  return storage.kind === "s3" ? { kind: "s3", storage: storage.bucket } : { kind: "r2", bucket: INSTALL_OBJECTS.bucket };
}

/** Where the files go, with a bucket of the person's own probed: the probe's answer, which the bucket's rows are written from once the subdomain is settled. */
type Probing = Extract<Storing, { readonly kind: "r2" }> | (Extract<Storing, { readonly kind: "s3" }> & { readonly probed: Extract<BucketProbed, { readonly ok: true }> });

/**
 * Probe a bucket of the person's own before anything lasting is written, as the database of theirs is read before: a bucket that takes no write with the key stops the run on its row with the subdomain
 * unmade and the database unstamped, so the same line runs again as new. The bucket poplin makes is read once the subdomain is settled, as it always was.
 *
 * @returns the storage with the probe's answer; `undefined` where the bucket's row stopped the run
 */
async function probedStoring(work: Work, storing: Storing, reach: Reach): Promise<Probing | undefined> {
  if (storing.kind === "r2") return storing;

  const probed = await probeOwnBucket(storing.bucket, storing.key, reach, work.mode);
  if (probed.ok) return { ...storing, probed };

  note(work, { object: "Bucket", state: "fail", detail: `${bucketText(storing.bucket)}: ${probed.why}` });

  return undefined;
}

/**
 * Hold the Worker's code to what the install needs of it, as the first step of the run: the code must read a database of the person's own and serve a bucket of theirs where the install keeps its records and
 * its files there, before anything is read or written.
 *
 * @returns `true` to go on; `false` once the row stopped the run; the website unreachable
 */
async function codeHeld(work: Work, stood: { readonly recording: Recording; readonly storing: Storing; readonly reach: Reach; readonly taking: Taking }, release: Release): Promise<boolean | typeof UNREACHABLE> {
  const needs = needsOf(stood.recording, stood.storing);
  if (needs === undefined) return true;

  const agreed = await codeAgreed(work, needs, stood.reach, stood.taking, release);

  return agreed === "unreachable" ? UNREACHABLE : agreed;
}

/**
 * Make what the install's own repair cannot: the account's subdomain, the bucket, the database, and the Worker with its trigger and its address. Each stops the ones after it.
 *
 * @param where - the place of the run, which the question for another subdomain is asked at
 * @returns `false` once a piece stopped the run; the question for a subdomain where the one named is taken; the website unreachable; else the settings a database that stood before the run holds, which the
 *   install is finished to, and where the files go
 */
async function madeFirst(
  work: Work,
  ready: Ready,
  where: Where,
  login: Login,
  stood: { readonly taking: Taking; readonly storing: Storing; readonly recording: Recording; readonly reach: Reach },
): Promise<false | Unanswered<Where> | typeof UNREACHABLE | { readonly kept: SettingValues | undefined; readonly storage: PlacedStorage; readonly database: PlacedDatabase }> {
  const { recording } = stood;
  const { free, target, release } = ready;
  const standing = stood.taking.state === "started";
  const adopted = stood.taking.state === "adopted";
  const held = await codeHeld(work, stood, release);
  if (held !== true) return held;

  const left = await leftOf(work, recording, stood.taking.state);
  if (left === false) return false;

  // A database of the person's own is read and proven to take a write before anything at Cloudflare is written, so one that stops the run leaves the account as it was; its steps run once the subdomain is settled,
  // so the question for another name meets no records of this run's own.
  const proven = recording.kind === "libsql" ? await ownDatabasePreflight(work, recording, stood.reach, stood.taking) : "made";
  if (proven === undefined) return false;

  const probing = await probedStoring(work, stood.storing, stood.reach);
  if (probing === undefined) return false;

  const named = await freeAddressPiece(work, free, where);
  if (named !== true) return named;

  const own = proven === "made" ? proven : await ownDatabaseRecords(work, proven, stood.reach);
  if (own === undefined) return false;

  const storage = await storagePiece(work, probing, adopted);
  if (storage === undefined) return false;

  // The database poplin makes comes after the bucket, as it always has; the person's own is settled before it.
  const records = own === "made" ? await madeDatabase(work, left) : own;
  if (records === undefined) return false;

  const users = keptUsersRow(login, records.kept);
  if (users !== undefined) note(work, users);

  // A database that stood before the run holds the setting of the logs the Worker goes on with; a new install starts with them kept.
  const logsKept = records.kept?.provider_logs ?? true;
  const made: FirstMade = { standing, files: filesOf(storage), records: firstOf(records), logsKept };

  return (await workerPieces(work, target, release, made)) && { kept: records.kept, storage, database: placedOf(records) };
}

/**
 * The row of the database poplin makes: made, or left as it stood before the run.
 *
 * @param left - the database that stood before the run, read; `undefined` where the account has none, or the run was not to look
 * @returns the settings it holds, what the first upload binds, and what the Worker is told; `undefined` where its row stopped the run
 */
async function madeDatabase(work: Work, left: Stood | undefined): Promise<MadeRecords | undefined> {
  const { connection, accountId } = work.place;
  // A database that was found and read is left as it is: it is not looked for again.
  const database = left?.found ?? (await syncDatabase(connection, accountId, work.mode));
  if (!synced(work, "D1 database", left?.detail ?? INSTALL_OBJECTS.database, database, left?.after)) return undefined;

  return { kind: "d1", kept: left?.kept, databaseId: database.ok ? database.id : undefined };
}

/**
 * Make the install, or with a dry run say what a run would make. A run whose files go to a bucket of the person's own asks for its key before anything, where the line gave none, and one whose records go to a database
 * of the person's own for its token.
 *
 * @param given - the place the line named, which the look held a started install to; the files and the records of one go where its Worker says, the bucket's jurisdiction included, which the line's words do not carry
 */
async function install(found: Startable<Place, Where>, given: Where, login: Login, run: Run, reach: Reach, say: (row: Row) => void): Promise<Installed | Unanswered<Where>> {
  const where: Where = found.state === "started" ? { ...given, storage: found.where.storage, database: found.where.database } : given;
  const storing = storingOf(where);
  if (storing === undefined) return { ok: false, why: "answer", question: wholeKeyQuestion((key) => ({ ok: true, where: { ...where, storageKey: key } })), refused: undefined };

  const recording = recordingOf(where);
  if (recording === undefined) return { ok: false, why: "answer", question: tokenQuestion((token) => ({ ok: true, where: { ...where, databaseToken: { value: token, from: "line" } } })), refused: undefined };

  const pieces = piecesOf("install", where);
  const { tokenLink: form } = tokenFacts(where.kind === "domain" ? "domain" : "noDomain", pieces.also, pieces.without);
  const work: Work = { mode: run === "apply" ? "apply" : "plan", place: found.place, form, rows: [], steps: [], blocked: [...found.notes], say };
  const ready = await prepared(work, where, reach);
  if ("ok" in ready) return ready;

  const { target, release } = ready;
  const address = `https://${target.kind === "domain" ? target.layout.adminHostname : target.layout.adminHost}`;
  const standing = found.state === "started";
  // A Worker that stood before the run goes on running the release its code states: the run uploads none.
  const known = { release: standing ? found.place.runs : release.bundle.version, address };
  const made = await madeFirst(work, ready, where, login, { taking: takingOf(found), storing, recording, reach });
  if (made === false) return done(work, known);

  if ("why" in made) return made;

  return (await finish(work, target, login, made.kept, reach, { storage: made.storage, database: made.database })) ? done(work, { ...known, unused: unusedLogin(login, made.kept) }) : UNREACHABLE;
}

/** Cloudflare, as the command works through it. */
export const installer: Installer<Where, Place, Partly> = {
  id: "cloudflare",
  name: "Cloudflare",
  about: "Installs on a custom domain or on workers.dev",
  options: OPTIONS,
  usage: "(--domain <name> | --no-domain)",
  tokenHelp: { install: tokenHelp("install"), repair: tokenHelp("repair"), remove: tokenHelp("remove") },
  secretVariables: [KEY_VARIABLES.secret, DATABASE_TOKEN_VARIABLE],
  variableOnly: [...KEY_OPTIONS, ...DATABASE_TOKEN_OPTIONS],
  token: (text) => (TOKEN.test(text) ? (text as Token) : undefined),
  read,
  placeWords,
  form: (where, work, rights) => tokenForm(where.kind === "domain" ? { kind: "domain", domain: where.layout.domain } : { kind: "noDomain" }, piecesOf(work, where), rights),
  // A repair's look reads no buckets, nor does an install's whose files go to a bucket of the person's own, nor databases one whose records go to a database of theirs: no such token is asked for the permission.
  find: (token, where, reach, work) =>
    findInstall(token, where, reach, {
      lacks: lacksRight,
      nameOf: rightFor,
      buckets: bucketsRead(work, where),
      databases: databasesRead(work, where),
      heldFolder: heldFolderOf(where, reach, work),
      heldDatabase: heldDatabaseOf(where, reach, work),
      tokenQuestion: tokenAsked(work),
      work,
    }),
  install,
  remove: (found, where, removal, reach, say) => removeInstall(found, where, removal, removalFormOf(where), reach, say),
  repair,
};
