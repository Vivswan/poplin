// `poplin doctor --repair`: an install that is set, mended with an account token from a terminal. It needs no login of the install, so it is the way back in.
//
//   the Worker's bindings   which kind of install it is, where it answers, which database holds its records, and where its files are: a bucket of the person's own, and whether the Worker holds its key
//   the bucket's key        on an install whose files are in a bucket of the person's own: tried first where the line's variables gave one, and one the bucket refuses ends the run on that row alone;
//                           written anew where it takes the key's writes, left where the Worker holds one, and asked for where it holds none
//   the release             left as it is, with a row that says where a newer one is out; brought to the newest only where the line asks to update
//   the settings            read from that database with the token, as the Worker's own store reads them
//   the repair              the one of the install's kind: the code the dashboard's Domain screen runs, with the same settings
//   one more user           only where asked: the login is written with the email first, and the email is stored after Cloudflare took that write
//
// A dry run reads the same things and sends no change, so its rows are the rows of the run after it.
// A token that may only read adds nobody: the write of the login is what proves that it may change who logs in, and nothing is stored before it.

import type { DomainSettings } from "@poplin/app/src/console/domain/records";
import { bucketText } from "@poplin/app/src/console/settings/storage-fact";
import type { Login } from "@poplin/core/src/auth/logins";
import type { Mend, Reach, Repaired, Row, Step, Then, Ways, Whole } from "@poplin/core/src/install/installer";
import { createPathPlug } from "../../../../without-domain/path-plug";
import { ACCESS_OFF, commandRows, createDomainPlug, lacksRight, type PlacedStorage, rightFor, tokenFacts } from "../../../../with-domain/zone-plug";
import type { CloudflareFailure } from "../../client";
import { bindsMadeBucket, boundInstall, jsonOf, type Place, placeAt, placeWords, samePlace, storageBindingOf, type Where } from "../../first/find";
import { failureWords, LACKS, lackingOf, rowOf, UNDONE } from "../../first/rows";
import { INSTALL_OBJECTS } from "../../install-objects";
import { foreignObjectWords } from "../../pieces/bucket/own-bucket";
import { probeOwnBucket } from "../../pieces/bucket/probe";
import { readFirstSettings } from "../../kind/first-settings";
import type { BoundInstall } from "../../kind/zone-binding";
import { isAccessOff, writeLogins } from "../../pieces/access/access";
import { type ListedBinding, readBindings } from "../../pieces/variables/variables";
import type { Mode } from "../../sync";
import { RECORDS_WAIT, syncRelease } from "./release";
import { readStored, type Stored, storeUser, type Untaken } from "./settings";

/** The name of the install's Worker. */
const SCRIPT = INSTALL_OBJECTS.worker;

/** A path of the dashboard's address that passes the login in front, so a person with no login reaches the Worker there. */
const OPEN_PATH = `${INSTALL_OBJECTS.openPaths[0]}/whoami`;

/** What the row of the user a repair adds is called. */
const USER = "User";

/** What a line of the run says, where no row of a piece's own says it. */
const WORDS = {
  badStorage: "The Worker's STORAGE variable names no bucket this install can use: set it right at Cloudflare, or install again",
  twoBuckets: `The Worker binds both ${INSTALL_OBJECTS.bucketBinding}, the bucket poplin made, and ${INSTALL_OBJECTS.storageBinding}, a bucket of your own: remove one at Cloudflare, or install again`,
  unreachable: "Cloudflare gave no valid response.",
  token: "Cloudflare refused the account token for this install. It must cover the install's account, and its zone if the install has a domain.",
  changed: "The install changed while it was read. Rerun this command.",
  another: "The install's database schema does not match this CLI: the latest CLI's repair goes on with it.",
  noDomain: "This install has no domain.",
  noFirst: `${INSTALL_OBJECTS.firstSettingsBinding}: the install has stored no settings yet, and its Worker's initial settings cannot be read`,
  allowance: "the D1 free daily quota is exhausted",
  already: "already a user",
  noUsers: "the install has stored no users yet. It stores them on its first request: open its URL once, then rerun this command",
  noLogin: "the login does not exist yet: see the rows above",
  unstored: "the login admits the email, but the install did not store it. Rerun this command",
} as const;

/** What one run gathers. `form` is the address of the token's form, where a permission is added, and `address` where the install's dashboard is. */
interface Work {
  readonly mode: Mode;
  readonly place: Place;
  readonly form: string;
  readonly address: string;
  readonly rows: Row[];
  readonly steps: Step[];
  readonly say: (row: Row) => void;
}

/** What a repair stands on, read from the Worker: its bindings, the kind of install they say it is, the id of the database that holds its records, and where its files are. */
interface Ground {
  readonly bindings: readonly ListedBinding[];
  readonly install: BoundInstall;
  readonly databaseId: string;
  readonly storage: PlacedStorage;
}

/** Add a row to the run and tell the command. */
function note(work: Work, row: Row): void {
  work.rows.push(row);
  work.say(row);
}

/** What a run came to, from what it gathered. Each permission a row names as lacking is a block, once. */
function done(work: Work): Repaired<Where> {
  const blocked = lackingOf(work.rows, work.form);
  const ready = blocked.length === 0 && !work.rows.some((row) => UNDONE.has(row.state));

  return { ok: true, rows: work.rows, steps: work.steps, blocked, address: work.address, ready };
}

/** A read of the install that failed before any row: the token refused whole, or no answer. */
function unread(failure: CloudflareFailure): Repaired<Where> {
  const token = failure.failure === "refused" && (failure.status === 401 || failure.status === 403);

  return token ? { ok: false, why: "token", words: WORDS.token } : { ok: false, why: "unreachable", words: WORDS.unreachable };
}

/** What a row of records this poplin does not read says to run after: the newest poplin's repair, with the update where the line asked for it. */
function anotherThen(update: boolean): Then {
  return { step: "repair", poplin: "newest", update };
}

/** Say that the install answers at another place than the one a person named, with the repair's line at the install's own place, every selector the line gave kept; `undefined` where the two are one. */
function elsewhere(bindings: readonly ListedBinding[], where: Where): { readonly words: string; readonly where: Where } | undefined {
  const at = placeAt(bindings, where, undefined);
  if (samePlace(at, where)) return undefined;

  const give = placeWords(at, "repair").join(" ");

  return { words: `${at.kind === "domain" ? `This install is under ${at.layout.domain}.` : WORDS.noDomain} Pass ${give}.`, where: at };
}

/**
 * Where the install keeps its files, as its Worker says: a bucket of the person's own, with whether the Worker holds its key and the new key the line gave, or the bucket the install made.
 *
 * @param rotate - whether a key the line gave replaces the one the Worker holds; a run that was not asked to reads none, since the key is the one the install was made with
 */
function storageOf(bindings: readonly ListedBinding[], where: Where, rotate: boolean): PlacedStorage | Extract<Repaired<Where>, { readonly ok: false }> {
  const read = storageBindingOf(bindings);
  if (!read.ok) return read.refusal === "absent" ? { kind: "r2" } : { ok: false, why: "changed", words: `${WORDS.badStorage} (${read.refusal})` };

  if (bindsMadeBucket(bindings)) return { ok: false, why: "changed", words: WORDS.twoBuckets };

  const held = bindings.some((binding) => binding.name === INSTALL_OBJECTS.storageKeyBinding && binding.type === "secret_text");

  return { kind: "s3", bucket: read.value, held, key: rotate ? where.storageKey : undefined };
}

/**
 * Read what the repair stands on.
 *
 * @param where - the place a person named, with the new key of a bucket of their own where the line's variables gave one
 * @param rotate - whether that key replaces the one the Worker holds
 * @returns the Worker's bindings with what they say; or why nothing is mended: no answer, a Worker that is no whole install now, or an install at another place than the one named
 */
async function groundOf(place: Place, where: Where, rotate: boolean): Promise<Ground | Repaired<Where>> {
  const bindings = await readBindings(place.connection, { accountId: place.accountId, script: SCRIPT });
  if (!bindings.ok) return unread(bindings);

  const install = boundInstall(bindings.value);
  const databaseId = bindings.value.find((binding) => binding.name === INSTALL_OBJECTS.databaseBinding && binding.type === "d1")?.database_id;
  if (install === undefined || databaseId === undefined) return { ok: false, why: "changed", words: WORDS.changed };

  const other = elsewhere(bindings.value, where);
  if (other !== undefined) return { ok: false, why: "elsewhere", ...other };

  const storage = storageOf(bindings.value, where, rotate);

  return "ok" in storage ? storage : { bindings: bindings.value, install, databaseId, storage };
}

/** Why a call the database did not take failed. */
function whyOf(failure: Untaken): string {
  return failure.failure === "allowance" ? WORDS.allowance : failureWords(failure);
}

/** The row of a call that failed for one object: blocked where the token lacks the object's permission, which the row names. */
function failed(object: "D1 database" | typeof USER, detail: string, failure: Untaken, right: string): Row {
  if (failure.failure !== "allowance" && lacksRight(failure)) return { object, state: "block", detail: `${detail}: ${LACKS} ${right}`, right };

  return { object, state: "fail", detail: `${detail}: ${whyOf(failure)}` };
}

/**
 * The settings a repair mends to: the stored ones, or for an install that has stored none yet, the ones its Worker will store on its first start.
 *
 * @returns the settings, or the row that says why there are none to mend to
 */
function settingsOf(stored: Exclude<Stored, { readonly state: "another" }>, bindings: readonly ListedBinding[]): DomainSettings | Row {
  if (stored.state === "stored") return stored.settings;

  if (stored.state === "unread") return failed("D1 database", INSTALL_OBJECTS.database, stored.failure, rightFor("D1 database"));

  const first = readFirstSettings(jsonOf(bindings, INSTALL_OBJECTS.firstSettingsBinding));

  return first.ok ? first.values : { object: "Worker variable", state: "fail", detail: `${WORDS.noFirst}: ${first.refusal}` };
}

/**
 * A key the line gave for a bucket of the person's own, tried against the bucket before anything of the run is written, as the install tries its own: a dry run lists with it, and the run writes, reads back, and removes the probe's object with it.
 * The run's probe decides anew whether an upload's files go to the bucket straight, and the decision goes in the one change with the key; a dry run's probe writes nothing and decides nothing.
 *
 * @returns the storage as given, with what the probe decided; or `undefined` where the bucket refused the key, whose row then ends the run before any write, naming the probe's object where one was left
 */
async function keyProbed(work: Work, storage: PlacedStorage, reach: Reach): Promise<PlacedStorage | undefined> {
  if (storage.kind !== "s3" || storage.key === undefined) return storage;

  const probed = await probeOwnBucket(storage.bucket, storage.key, reach, work.mode);
  if (!probed.ok) {
    // The install stands in its folder: an object there it cannot read goes, where a fresh install would pick another folder.
    // The row names the bucket: a repair reads it off the Worker, so the person's line has no folder to find the probe's object under.
    const why = "foreign" in probed ? `${bucketText(storage.bucket)} ${foreignObjectWords(probed.foreign)}` : `${bucketText(storage.bucket)}: ${probed.why}`;
    note(work, { object: "Storage key", state: "fail", detail: `${INSTALL_OBJECTS.storageKeyBinding}: ${why}` });

    return undefined;
  }

  return work.mode === "apply" ? { ...storage, bucket: { ...storage.bucket, direct_uploads: probed.direct } } : storage;
}

/**
 * Run the repair of the install's kind with the settings, or its check for a dry run, and add its rows and steps to the run.
 *
 * @returns `undefined` once the rows are in; else why nothing was read
 */
async function mended(work: Work, ground: Pick<Ground, "install" | "storage">, settings: DomainSettings, reach: Reach): Promise<Extract<Repaired<Where>, { readonly ok: false }> | undefined> {
  const { install, storage } = ground;
  const parts = { script: SCRIPT, accountId: work.place.accountId, storage, fetch: reach.fetch, now: reach.now, sleep: reach.sleep, ride: work.place.connection.ride, stopped: reach.stopped };
  const plug = install.kind === "domain" ? createDomainPlug({ ...parts, layout: install.layout }) : createPathPlug({ ...parts, layout: install.layout });
  const { key } = work.place.connection;
  const reading = await (work.mode === "plan" ? plug.check(key, async () => settings) : plug.repair(key, async () => settings));
  if (!reading.ok) return reading.refusal === "unreachable" ? { ok: false, why: "unreachable", words: WORDS.unreachable } : { ok: false, why: "token", words: WORDS.token };

  const loginOff = reading.rows.some((row) => row.state === "missing" && row.detail === ACCESS_OFF);
  for (const row of commandRows(reading.rows)) note(work, rowOf(row, work.mode, loginOff));

  work.steps.push(...reading.steps);

  return undefined;
}

/**
 * Let one more person log in, and say so in one row.
 *
 * The login is written with the email first, with the token and even where it holds the email already: Cloudflare taking that write is the proof that the token may change who logs in.
 * Only after it is the email stored, in the one step that also writes the entry of the change. A refused write stores nothing.
 *
 * @param at - the moment of the change, in milliseconds since the epoch
 */
async function userRow(work: Work, stored: Exclude<Stored, { readonly state: "another" }>, login: Login, at: number): Promise<Row> {
  // The path is open to a caller with no login, and any request the Worker answers makes it store its first settings.
  const unstored: Row = { object: USER, state: "block", detail: `${login}: ${WORDS.noUsers}: ${work.address}${OPEN_PATH}` };
  if (stored.state !== "stored") return unstored;

  const { users } = stored.settings;
  const already = users.includes(login);
  const known: Row = { object: USER, state: "leave", detail: `${login}: ${WORDS.already}` };
  if (work.mode === "plan") return already ? known : { object: USER, state: "make", detail: login };

  const { connection, accountId } = work.place;
  const written = await writeLogins(connection, accountId, already ? users : [...users, login]);
  if (!written.ok) return isAccessOff(written) ? { object: USER, state: "block", detail: `${login}: ${ACCESS_OFF}` } : failed(USER, login, written, rightFor("Access policy"));

  if (!written.value) return { object: USER, state: "block", detail: `${login}: ${WORDS.noLogin}` };

  const kept = already ? "already" : await storeUser(stored.database, login, at);
  if (kept === "added") return { object: USER, state: "make", detail: login };

  if (kept === "already") return known;

  if (kept === "none") return unstored;

  return failed(USER, `${login}: ${WORDS.unstored}`, kept, rightFor("D1 database"));
}

/**
 * End a run whose release step left rows, on records this poplin does not read.
 *
 * A dry run that named the steps of a release it did not place reads the records in the run after. Every other run whose rows say nothing of the records yet says so here: a release in place is no mended install.
 */
function unreadRecords(work: Work, release: Extract<Awaited<ReturnType<typeof syncRelease>>, { readonly rows: readonly Row[] }>): Repaired<Where> {
  // Only a run that was asked to update gets here, so the repair its row names updates too.
  const named = work.mode === "plan" && release.rows.some((row) => row.object === RECORDS_WAIT.object && row.state === "change");
  const said = named || release.rows.some((row) => row.object === RECORDS_WAIT.object && UNDONE.has(row.state));
  if (release.state === "unplaced") note(work, RECORDS_WAIT);
  else if (!said) note(work, { object: RECORDS_WAIT.object, state: "block", detail: WORDS.another, after: anotherThen(true) });

  return done(work);
}

/**
 * Why an install whose code the run left alone is not mended, where its records are not at this poplin's schema.
 *
 * @param behind - the version the install runs and the newer release the run was not asked to take; `undefined` for an install that is not behind one
 * @returns `behind` with both ways on, the poplin of the install's own version, which mends it as it is, and last the repair that updates, each as the repair it names, which the command words; else `another`, which the newest poplin's repair goes on from
 */
function unmendedWhole(behind: { readonly runs: string; readonly out: string } | undefined): Repaired<Where> {
  if (behind === undefined) return { ok: false, why: "another", words: WORDS.another };

  const asItIs: Ways[0] = { ...anotherThen(false), update: false, poplin: { version: behind.runs }, words: `To repair it as is, run the CLI of its version, ${behind.runs}` };
  const updated: Ways[1] = { ...anotherThen(true), update: true, poplin: "this", words: `To update it to ${behind.out} and repair it` };

  return { ok: false, why: "behind", words: `The install runs ${behind.runs}, and its database schema does not match this CLI.`, ways: [asItIs, updated] };
}

/**
 * Mend an install that is set, or with a dry run say what a run would change.
 *
 * @param where - the place a person named: one that is not the install's own stops the repair before it reads the settings
 * @param say - told each row as it is settled
 * @returns the rows as they settle: a key the line gave that the bucket refuses ends the run on the storage key's row alone, before the release is read; else the row of the Worker's code, every row of the kind's
 *   own repair, then the row of the user it was asked to add; or why nothing was mended
 */
export async function repair(found: Whole<Place>, where: Where, mend: Mend, reach: Reach, say: (row: Row) => void): Promise<Repaired<Where>> {
  const { place } = found;
  const { connection, accountId } = place;
  const ground = await groundOf(place, where, mend.rotate);
  if ("ok" in ground) return ground;

  const { install, databaseId, bindings } = ground;
  const { tokenLink: form } = tokenFacts(install.kind === "domain" ? "domain" : "noDomain");
  const work: Work = { mode: mend.run === "apply" ? "apply" : "plan", place, form, address: found.address, rows: [], steps: [], say };
  // The key the line gave is tried first: one the bucket refuses ends the run before anything, the release included, is written.
  const storage = await keyProbed(work, ground.storage, reach);
  if (storage === undefined) return done(work);

  const release = await syncRelease({ found, update: mend.update, databaseId, mode: work.mode, reach, rights: { lacks: lacksRight, nameOf: rightFor } });
  if (release.state === "stop") return { ok: false, why: "another", words: release.words };

  const stored = await readStored(connection, { accountId, databaseId });
  // An install whose code this run left alone is another poplin's whole. One this run was to bring to its release has its rows to show, and its records are read by the run after.
  if (stored.state === "another" && release.state === "left") return unmendedWhole(release.behind);

  for (const row of release.rows) note(work, row);

  if (stored.state === "another") return unreadRecords(work, release);

  const settings = settingsOf(stored, bindings);
  if ("object" in settings) {
    note(work, settings);

    return done(work);
  }

  const stopped = await mended(work, { install, storage }, settings, reach);
  // A stop after this run sent a release, or said why it sent none, is no run that changed nothing: its rows stand, and one more says what was not read.
  if (stopped !== undefined) {
    if (release.state === "left" || work.mode === "plan") return stopped;

    note(work, { object: "Rest of the install", state: "fail", detail: `${stopped.words} Rerun this command` });

    return done(work);
  }

  if (mend.addUser !== undefined) note(work, await userRow(work, stored, mend.addUser, reach.now()));

  return done(work);
}
