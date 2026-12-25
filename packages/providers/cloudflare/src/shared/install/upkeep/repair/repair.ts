// `poplin doctor --repair`: an install that is set, mended with an account token from a terminal. It needs no login of the install, so it is the way back in.
//
//   the Worker's bindings   which kind of install it is, where it answers, which database holds its records, and where its files are: a bucket of the person's own, and whether the Worker holds its key
//   the bucket's key        on an install whose files are in a bucket of the person's own: tried first where the line's variables gave one, and one the bucket refuses ends the run on that row alone;
//                           written anew where it takes the key's writes, left where the Worker holds one, and asked for where it holds none
//   the database's token    on an install whose records are in a database of the person's own: the records are read with the token the line gave, from its variable or at the look's question;
//                           one the variable gave is tried first, ends the run on its row alone where the server refuses it, and is written anew where the server answers it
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
import { ACCESS_OFF, commandRows, createDomainPlug, lacksRight, type PlacedDatabase, type PlacedStorage, rightFor, tokenFacts, withoutOwnDatabase } from "../../../../with-domain/zone-plug";
import type { CloudflareFailure } from "../../client";
import { bindsMadeBucket, bindsMadeDatabase, boundInstall, databaseBindingOf, jsonOf, type Place, placeAt, placeWords, samePlace, storageBindingOf, type Where } from "../../first/find";
import { failureWords, LACKS, lackingOf, rowOf, UNDONE } from "../../first/rows";
import { INSTALL_OBJECTS } from "../../install-objects";
import { foreignObjectWords } from "../../pieces/bucket/own-bucket";
import { probeOwnBucket } from "../../pieces/bucket/probe";
import { DATABASE_TOKEN_VARIABLE, databaseText, placeOf as databasePlaceOf } from "../../pieces/database/own-database";
import { ownRecords, writableOf } from "../../pieces/database/probe";
import { readFirstSettings } from "../../kind/first-settings";
import type { BoundInstall } from "../../kind/zone-binding";
import { isAccessOff, writeLogins } from "../../pieces/access/access";
import { type ListedBinding, readBindings } from "../../pieces/variables/variables";
import type { Mode } from "../../sync";
import { recordsWait, STEPS_ROW, syncRelease } from "./release";
import { d1Records, readStored, type Records, type Stored, storeUser, type Untaken } from "./settings";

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
  badDatabase: "The Worker's DATABASE variable names no database this install can use: set it right at Cloudflare, or install again",
  twoDatabases: `The Worker binds both ${INSTALL_OBJECTS.databaseBinding}, the database poplin made, and ${INSTALL_OBJECTS.ownDatabaseBinding}, a database of your own: remove one at Cloudflare, or install again`,
  noToken: `The install keeps its records in a database of your own, and no token for it was given: set ${DATABASE_TOKEN_VARIABLE}`,
  foreignDatabase: "holds tables that are not poplin's",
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

/**
 * The install's records as the repair reads and mends them, and how they are reached: the D1 database the Worker binds, by its id, through the API with the account token; or the database of the person's own,
 * as the plug is told of it, with the token the line gave.
 */
type Reached =
  | { readonly kind: "d1"; readonly reached: Records; readonly databaseId: string }
  | { readonly kind: "libsql"; readonly reached: Records; readonly token: string; readonly placed: Extract<PlacedDatabase, { readonly kind: "libsql" }> };

/** What the records' rows call the database, and the object they are rows of. */
function namedOf(records: Reached): { readonly object: "D1 database" | "Database"; readonly name: string } {
  return records.kind === "d1" ? { object: "D1 database", name: INSTALL_OBJECTS.database } : { object: "Database", name: databaseText(records.placed.database) };
}

/** Where the records are, as the plug of the install's kind is told it. */
function placedOf(records: Reached): PlacedDatabase {
  return records.kind === "d1" ? { kind: "d1" } : records.placed;
}

/** What a repair stands on, read from the Worker: its bindings, the kind of install they say it is, its records, and where its files are. */
interface Ground {
  readonly bindings: readonly ListedBinding[];
  readonly install: BoundInstall;
  readonly records: Reached;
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
 * Where the install keeps its records, as its Worker says: a database of the person's own, with whether the Worker holds its token and the new token the line gave, or the database the install made.
 *
 * @param rotate - whether a token the line's variable gave replaces the one the Worker holds; one a person typed at the look's question reads the records and replaces nothing
 */
function databaseOf(bindings: readonly ListedBinding[], where: Where, rotate: boolean): PlacedDatabase | Extract<Repaired<Where>, { readonly ok: false }> {
  const read = databaseBindingOf(bindings);
  if (!read.ok) return read.refusal === "absent" ? { kind: "d1" } : { ok: false, why: "changed", words: `${WORDS.badDatabase} (${read.refusal})` };

  if (bindsMadeDatabase(bindings)) return { ok: false, why: "changed", words: WORDS.twoDatabases };

  const held = bindings.some((binding) => binding.name === INSTALL_OBJECTS.databaseTokenBinding && binding.type === "secret_text");
  const given = where.databaseToken;

  return { kind: "libsql", database: read.value, held, token: rotate && given?.from === "variable" ? given.value : undefined };
}

/**
 * The install's records, as the repair reaches them: the D1 database the Worker binds, through the API with the account token, or the database of the person's own, with the token the line gave.
 *
 * @returns the records; or why nothing is mended: a Worker bound to no database, or a database of the person's own with no token to read it with
 */
function recordsOf(place: Place, bindings: readonly ListedBinding[], database: PlacedDatabase, where: Where, reach: Reach): Reached | Extract<Repaired<Where>, { readonly ok: false }> {
  if (database.kind === "libsql") {
    if (where.databaseToken === undefined) return { ok: false, why: "token", words: WORDS.noToken };

    const token = where.databaseToken.value;

    return { kind: "libsql", reached: ownRecords(databasePlaceOf(database.database, token), reach), token, placed: database };
  }

  const databaseId = bindings.find((binding) => binding.name === INSTALL_OBJECTS.databaseBinding && binding.type === "d1")?.database_id;
  if (databaseId === undefined) return { ok: false, why: "changed", words: WORDS.changed };

  return { kind: "d1", reached: d1Records(place.connection, { accountId: place.accountId, databaseId }), databaseId };
}

/**
 * Read what the repair stands on.
 *
 * @param where - the place a person named, with the new key of a bucket of their own where the line's variables gave one, and the token of a database of theirs where the line gave one
 * @param rotate - whether that key, and a token the variable gave, replace the ones the Worker holds
 * @returns the Worker's bindings with what they say; or why nothing is mended: no answer, a Worker that is no whole install now, or an install at another place than the one named
 */
async function groundOf(place: Place, where: Where, rotate: boolean, reach: Reach): Promise<Ground | Repaired<Where>> {
  const bindings = await readBindings(place.connection, { accountId: place.accountId, script: SCRIPT });
  if (!bindings.ok) return unread(bindings);

  const install = boundInstall(bindings.value);
  if (install === undefined) return { ok: false, why: "changed", words: WORDS.changed };

  const other = elsewhere(bindings.value, where);
  if (other !== undefined) return { ok: false, why: "elsewhere", ...other };

  const database = databaseOf(bindings.value, where, rotate);
  if ("ok" in database) return database;

  const records = recordsOf(place, bindings.value, database, where, reach);
  if ("ok" in records) return records;

  const storage = storageOf(bindings.value, where, rotate);

  return "ok" in storage ? storage : { bindings: bindings.value, install, records, storage };
}

/** Why a call the database did not take failed. */
function whyOf(failure: Untaken): string {
  if (failure.failure === "allowance") return WORDS.allowance;

  return failure.failure === "server" ? failure.why : failureWords(failure);
}

/** The row of a call that failed for one object: blocked where the token lacks the object's permission, which the row names. */
function failed(object: ReturnType<typeof namedOf>["object"] | typeof USER, detail: string, failure: Untaken, right: string): Row {
  if (failure.failure !== "allowance" && failure.failure !== "server" && lacksRight(failure)) return { object, state: "block", detail: `${detail}: ${LACKS} ${right}`, right };

  return { object, state: "fail", detail: `${detail}: ${whyOf(failure)}` };
}

/**
 * The settings a repair mends to: the stored ones, or for an install that has stored none yet, the ones its Worker will store on its first start.
 *
 * @returns the settings, or the row that says why there are none to mend to
 */
function settingsOf(stored: Exclude<Stored, { readonly state: "another" }>, records: Reached, bindings: readonly ListedBinding[]): DomainSettings | Row {
  if (stored.state === "stored") return stored.settings;

  if (stored.state === "unread") return failed(namedOf(records).object, namedOf(records).name, stored.failure, rightFor("D1 database"));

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
 * The token the run reads a database of the person's own with, the variable's or the question's, tried against the server, the database's tables, and a write before anything of the run is written, as the install
 * tries its own: one read-only batch and one that leaves nothing, in a dry run and in the run alike. Whether the token is also written anew is the rotation's, apart from this.
 *
 * @returns whether the server answered the token for a database that is poplin's, or the records are in the database poplin made; a server that refused it, or a database that is somebody else's, has its row,
 *   which ends the run before any write
 */
async function tokenProbed(work: Work, records: Reached, reach: Reach): Promise<boolean> {
  if (records.kind !== "libsql") return true;

  const { token } = records;
  const { database } = records.placed;
  const tables = await writableOf(databasePlaceOf(database, token), reach);
  if (tables.kind === "unread" || tables.kind === "unwritable") note(work, { object: "Database token", state: "fail", detail: `${INSTALL_OBJECTS.databaseTokenBinding}: ${databaseText(database)}: ${tables.why}` });
  // A database that holds somebody else's tables is no database of the install's: a token the server answered for it is written onto no Worker.
  else if (tables.kind === "foreign") note(work, { object: "Database", state: "fail", detail: `${databaseText(database)}: ${WORDS.foreignDatabase}` });

  return tables.kind === "empty" || tables.kind === "held";
}

/**
 * Run the repair of the install's kind with the settings, or its check for a dry run, and add its rows and steps to the run.
 *
 * @returns `undefined` once the rows are in; else why nothing was read
 */
async function mended(work: Work, ground: Pick<Ground, "install" | "storage"> & { readonly database: PlacedDatabase }, settings: DomainSettings, reach: Reach): Promise<Extract<Repaired<Where>, { readonly ok: false }> | undefined> {
  const { install, storage, database } = ground;
  const parts = { script: SCRIPT, accountId: work.place.accountId, storage, database, fetch: reach.fetch, now: reach.now, sleep: reach.sleep, ride: work.place.connection.ride, stopped: reach.stopped };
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
async function userRow(work: Work, stored: Exclude<Stored, { readonly state: "another" }>, records: Reached, login: Login, at: number): Promise<Row> {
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

  const kept = already ? "already" : await storeUser(records.reached, stored.database, login, at);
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
function unreadRecords(work: Work, release: Extract<Awaited<ReturnType<typeof syncRelease>>, { readonly rows: readonly Row[] }>, name: string): Repaired<Where> {
  // Only a run that was asked to update gets here, so the repair its row names updates too.
  const named = work.mode === "plan" && release.rows.some((row) => row.object === STEPS_ROW && row.state === "change");
  const said = named || release.rows.some((row) => row.object === STEPS_ROW && UNDONE.has(row.state));
  if (release.state === "unplaced") note(work, recordsWait(name));
  else if (!said) note(work, { object: STEPS_ROW, state: "block", detail: WORDS.another, after: anotherThen(true) });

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

/** A repair that began: its work, with the Worker's bindings and what they say, and the key and the token the line gave, tried. */
type Begun = Pick<Ground, "install" | "records" | "bindings"> & { readonly work: Work; readonly storage: PlacedStorage };

/**
 * Begin a repair: read what it stands on, and try the token the records are read with and the key the line gave against the server and the bucket before anything, the release included, is written.
 * The token's probe reads alone, so it goes first: a token the server refuses ends the run before the key's probe writes to the bucket.
 *
 * @returns the repair begun; or its end: why nothing is mended, or the rows of a key or a token that was refused
 */
async function begin(found: Whole<Place>, where: Where, mend: Mend, reach: Reach, say: (row: Row) => void): Promise<Begun | Repaired<Where>> {
  const { place } = found;
  const ground = await groundOf(place, where, mend.rotate, reach);
  if ("ok" in ground) return ground;

  const { install, records, bindings } = ground;
  const { tokenLink: form } = tokenFacts(install.kind === "domain" ? "domain" : "noDomain", [], withoutOwnDatabase({ database: placedOf(records) }));
  const work: Work = { mode: mend.run === "apply" ? "apply" : "plan", place, form, address: found.address, rows: [], steps: [], say };
  if (!(await tokenProbed(work, records, reach))) return done(work);

  const storage = await keyProbed(work, ground.storage, reach);
  if (storage === undefined) return done(work);

  return { work, install, records, bindings, storage };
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
  const begun = await begin(found, where, mend, reach, say);
  if ("ok" in begun) return begun;

  const { work, install, records, bindings, storage } = begun;
  const { name } = namedOf(records);
  const named = records.kind === "d1" ? ({ kind: "d1", reached: records.reached, databaseId: records.databaseId, name } as const) : ({ kind: "libsql", reached: records.reached, name } as const);
  const release = await syncRelease({ found, update: mend.update, records: named, files: storage.kind, mode: work.mode, reach, rights: { lacks: lacksRight, nameOf: rightFor } });
  if (release.state === "stop") return { ok: false, why: "another", words: release.words };

  const stored = await readStored(records.reached);
  // An install whose code this run left alone is another poplin's whole. One this run was to bring to its release has its rows to show, and its records are read by the run after.
  if (stored.state === "another" && release.state === "left") return unmendedWhole(release.behind);

  for (const row of release.rows) note(work, row);

  if (stored.state === "another") return unreadRecords(work, release, named.name);

  const settings = settingsOf(stored, records, bindings);
  if ("object" in settings) {
    note(work, settings);

    return done(work);
  }

  const stopped = await mended(work, { install, storage, database: placedOf(records) }, settings, reach);
  // A stop after this run sent a release, or said why it sent none, is no run that changed nothing: its rows stand, and one more says what was not read.
  if (stopped !== undefined) {
    if (release.state === "left" || work.mode === "plan") return stopped;

    note(work, { object: "Rest of the install", state: "fail", detail: `${stopped.words} Rerun this command` });

    return done(work);
  }

  if (mend.addUser !== undefined) note(work, await userRow(work, stored, records, mend.addUser, reach.now()));

  return done(work);
}
