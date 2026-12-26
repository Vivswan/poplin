// The release an install runs, which a repair leaves, and brings to the newest one only where it is asked to update: the way an install takes a release it cannot take by itself.
//
//   the install runs      asked to update    its Worker's row              sent
//   the newest release    yes or no          left                          nothing
//   an older one          no                 left, and says what is out    nothing: no release is fetched
//   an older one          yes                changed                       the release's checked files in one upload, then the database's steps
//   an older one, and the newest release is one this poplin cannot place
//                         yes                none                          the repair stops before it mends anything: the newest poplin places it, and mends the rest
//   a newer one           yes or no          none                          the repair stops before it mends anything: this poplin would put older pieces back
//   a version not read    yes or no          left                          nothing: no tag says it is behind
//
// The upload is the install's own update, sent with the person's token in place of the kept key: the same checked files, the same four calls, every binding the Worker has kept by name.
// It states the update it is where the website names the version the install ran, so the release's code knows the version it can go back to.
// A dry run fetches and checks the same files, and sends Cloudflare nothing.

import { OWN_SCHEMA } from "@poplin/core/src/database/open";
import type { Reach, Row, Then, Whole } from "@poplin/core/src/install/installer";
import { isAbove } from "@poplin/core/src/records/release";
import type { LastUpdate } from "@poplin/core/src/records/update";
import { newestRelease, type Release } from "../../../release/update/newest-release";
import { openUpload } from "../../../release/update/upload";
import type { CloudflareFailure } from "../../client";
import type { Place } from "../../first/find";
import { failureWords, LACKS } from "../../first/rows";
import { INSTALL_OBJECTS } from "../../install-objects";
import type { Mode } from "../../sync";
import { type Records, type Stepped, stepDatabase } from "./settings";

/** The name of the install's Worker. */
const SCRIPT = INSTALL_OBJECTS.worker;

/** The option of a repair that also updates, as a line gives it and a row names it. */
const UPDATE = "--update";

/** What a row says to run after where only the newest poplin goes on: its repair that updates. The command words it at the place of the run, with the choices of its line. */
const NEWEST_UPDATE: Then = { step: "repair", poplin: "newest", update: true };

/** What the row of the database's steps is called. */
const STEPS = "Database steps";

/** What a row says, after the Worker's or the database's name. */
const WORDS = {
  unread: "its version is unknown, so no release is deployed",
  unreadLeft: "its version is unknown",
  out: `is available: pass ${UPDATE} to deploy it`,
  noNewest: "the project website listed no release, so whether a newer one exists is unknown. Rerun this command",
  unreachable: "the release files could not be downloaded. Rerun this command",
  no_release: "the project website lists no release. Rerun this command",
  bad_release: "the release files failed validation. Nothing was uploaded",
  newer_release: "this release requires a newer CLI: the newest poplin's repair that updates deploys it",
  d1Only: "keeps its records in the database poplin makes alone: a database of your own needs a newer release",
  r2Only: "keeps its files in the bucket poplin makes alone: a bucket of your own needs a newer release",
  token: "Cloudflare refused the account token",
  silent: "no answer from Cloudflare. The release may be deployed: rerun this command",
  room: "too few requests were left for the upload and its schedule, so nothing was uploaded. Rerun this command",
  part: "the Worker's bindings were read incompletely. Rerun this command",
  load: "Cloudflare refused the release's code: it fails at startup. The install still runs its previous version",
  schedule: "Cloudflare refused it. The install sets it on its next update",
  another: "its schema does not match this release's, so no step ran",
  waits: "its schema is read after the release is deployed",
  allowance: "the D1 free daily quota is exhausted. The install runs its steps on its next request",
} as const;

/** What the row of the database's steps is called, which the row that says the records wait is of too. */
export const STEPS_ROW = STEPS;

/**
 * The row that says the install's records wait for a release that is not in place, where they are of another schema than this poplin's.
 *
 * @param name - what the rows call the database
 */
export function recordsWait(name: string): Row {
  return { object: STEPS, state: "not-run", detail: `${name}: ${WORDS.waits}` };
}

/** The install's records, as the steps reach them, with what a row calls the database: in the D1 database the Worker is bound to, by its id, or in a database of the person's own. */
type AskedRecords = { readonly kind: "d1"; readonly reached: Records; readonly databaseId: string; readonly name: string } | { readonly kind: "libsql"; readonly reached: Records; readonly name: string };

/** What a repair hands over to settle the install's code. */
interface Asked {
  /** The install as the look found it: the version it runs, and the newest release the website named. */
  readonly found: Whole<Place>;

  /** Whether the person asked for the newest release: without it no release is fetched and none is sent. */
  readonly update: boolean;

  /** The install's records, as the steps reach them. */
  readonly records: AskedRecords;

  /** Where the install's files are: the bucket poplin made, or a bucket of the person's own. */
  readonly files: "r2" | "s3";

  /** Whether the run changes anything. */
  readonly mode: Mode;

  /** The world: the website, the release's page, and the clock. */
  readonly reach: Reach;

  /** How a refusal is read, and a permission named, by the table of rights both kinds of install share: the caller hands it over, so this file loads no kind's code. */
  readonly rights: { readonly lacks: (failure: CloudflareFailure) => boolean; readonly nameOf: (object: "D1 database" | "Worker variable") => string };
}

/**
 * What became of the install's code.
 *
 * `left` is a Worker nothing is done to: `behind` is on one that was not asked to take a newer release, with the version it runs and the release that is out.
 * `placed` is a release a run put in place, or a dry run read that a run would. `unplaced` is one that is not in place, which a row says why.
 * `stop` is an install the newest poplin alone goes on with: one of a newer release than the newest this poplin reads, or behind a release this poplin cannot place. Nothing is mended, and its words say what to run.
 */
type Settled =
  | { readonly state: "left"; readonly rows: readonly Row[]; readonly behind: { readonly runs: string; readonly out: string } | undefined }
  | { readonly state: "placed" | "unplaced"; readonly rows: readonly Row[] }
  | { readonly state: "stop"; readonly words: string };

/** The Worker's row. */
function workerRow(state: Row["state"], detail: string, right?: string): Row {
  return { object: "Worker", state, detail: `${SCRIPT}${detail}`, ...(right === undefined ? {} : { right }) };
}

/** The update an upload states, so the release's code knows the version before it; `undefined` where the website does not name that version, which nothing goes back to. */
function updateOf(release: Release, from: string, at: number): LastUpdate | undefined {
  const pin = Object.hasOwn(release.pins, from) ? release.pins[from] : undefined;

  return pin === undefined ? undefined : { from, to: release.bundle.version, schema: pin.schema, at };
}

/** The row of the database's steps, after a release was put in place or a dry run read that one would be; none for a database that is at the release's schema. */
function stepsRow(stepped: Stepped, name: string, rights: Asked["rights"]): Row | undefined {
  if (stepped.state === "current") return undefined;

  if (stepped.state === "behind") return { object: STEPS, state: "change", detail: `${name}: schema ${stepped.from} to ${OWN_SCHEMA}` };

  if (stepped.state === "another") return { object: STEPS, state: "block", detail: `${name}: ${WORDS.another}` };

  if (stepped.state === "failed") return { object: STEPS, state: "fail", detail: `${name}: step ${stepped.step} failed and was rolled back. The install reruns it on its next request` };

  const { failure } = stepped;
  if (failure.failure === "allowance") return { object: STEPS, state: "fail", detail: `${name}: ${WORDS.allowance}` };

  if (failure.failure === "server") return { object: STEPS, state: "fail", detail: `${name}: ${failure.why}` };

  const right = rights.nameOf("D1 database");

  return rights.lacks(failure) ? { object: STEPS, state: "block", detail: `${name}: ${LACKS} ${right}`, right } : { object: STEPS, state: "fail", detail: `${name}: ${failureWords(failure)}` };
}

/** A Worker nothing is done to, with its one row. */
function left(detail: string, behind?: { readonly runs: string; readonly out: string }): Extract<Settled, { readonly state: "left" }> {
  return { state: "left", rows: [workerRow("leave", detail)], behind };
}

/** Send the one upload of a release with the token, and say in rows what Cloudflare made of it. */
async function uploaded(asked: Asked, release: Release, from: string): Promise<Extract<Settled, { readonly state: "placed" | "unplaced" }>> {
  const { place } = asked.found;
  const worker = { accountId: place.accountId, script: SCRIPT };
  const databaseId = asked.records.kind === "d1" ? asked.records.databaseId : undefined;
  const first = (lacking: readonly string[]): ReturnType<Release["first"]> => release.first({ script: SCRIPT, bucket: INSTALL_OBJECTS.bucket, databaseId }).filter((binding) => lacking.includes(binding.name));
  const upload = await openUpload({ connection: place.connection }, worker, { by: "repair", first });
  const put = upload.ok ? await upload.value.put(release.bundle, updateOf(release, from, asked.reach.now()), undefined) : upload;
  const change = `: ${from} to ${release.bundle.version}`;
  if (put.ok) {
    const unset: Row[] = put.unset === undefined ? [] : [{ object: "Cron trigger", state: "fail", detail: `${release.bundle.deploy.crons.join(", ")}: ${WORDS.schedule}` }];

    return { state: "placed", rows: [workerRow("change", change), ...unset] };
  }

  const right = asked.rights.nameOf("Worker variable");
  if (put.refusal === "lacks_right") return { state: "unplaced", rows: [workerRow("block", `${change}: ${LACKS} ${right}`, right)] };

  if (put.refusal === "needs_hand") return { state: "unplaced", rows: [{ ...workerRow("block", `${change}: ${WORDS.newer_release}`), after: NEWEST_UPDATE }] };

  if (put.refusal === "no_own_database") return { state: "unplaced", rows: [workerRow("block", `${change}: the newest release ${release.bundle.version} ${WORDS.d1Only}`)] };

  if (put.refusal === "no_own_bucket") return { state: "unplaced", rows: [workerRow("block", `${change}: the newest release ${release.bundle.version} ${WORDS.r2Only}`)] };

  if (put.refusal === "version_refused") return { state: "unplaced", rows: [workerRow("fail", `${change}: ${put.load ? WORDS.load : `refused with status ${put.status}`}`)] };

  const why = { no_key: WORDS.token, key_refused: WORDS.token, unreachable: WORDS.silent, unread: WORDS.part, no_room: WORDS.room }[put.refusal];

  return { state: "unplaced", rows: [workerRow("fail", `${change}: ${why}`)] };
}

/** Fetch the newest release and put it in place of an older one, then run the database's steps; a dry run reads what a run would do. */
async function taken(asked: Asked, from: string): Promise<Settled> {
  const release = await newestRelease(asked.reach);
  // A release whose Worker reads no database of the person's own, or serves no bucket of theirs, could not run on the one the install keeps its records or its files in, whatever its schema, and no poplin's
  // repair places it there: its row says so before anything is sent, in a dry run as in a run.
  if (typeof release !== "string" && asked.records.kind === "libsql" && !release.bundle.libsql) return { state: "unplaced", rows: [workerRow("block", `, runs ${from}: the newest release ${release.bundle.version} ${WORDS.d1Only}`)] };

  if (typeof release !== "string" && asked.files === "s3" && !release.bundle.s3) return { state: "unplaced", rows: [workerRow("block", `, runs ${from}: the newest release ${release.bundle.version} ${WORDS.r2Only}`)] };

  // A release this code cannot read as an upload, or of another schema than its own, is one whose steps it cannot run and whose pieces it cannot mend: the newest poplin does both.
  if (release === "newer_release" || (typeof release !== "string" && release.schema !== OWN_SCHEMA)) return { state: "stop", words: "This CLI cannot deploy the latest release: the latest CLI's repair does." };

  if (typeof release === "string") return { state: "unplaced", rows: [workerRow("fail", `, runs ${from}: ${WORDS[release]}`)] };

  const placed = asked.mode === "plan" ? ({ state: "placed", rows: [workerRow("change", `: ${from} to ${release.bundle.version}`)] } as const) : await uploaded(asked, release, from);
  if (placed.state !== "placed") return placed;

  const steps = stepsRow(await stepDatabase(asked.records.reached, { mode: asked.mode, now: asked.reach.now() }), asked.records.name, asked.rights);

  return { state: "placed", rows: [...placed.rows, ...(steps === undefined ? [] : [steps])] };
}

/**
 * Settle the code of an install: leave it, or where the person asked to update, bring it to the newest release; a dry run says what a run would do.
 *
 * An install that runs the newest release gets no upload, and neither does one that was not asked to update. One that runs a newer release than the newest this poplin reads is never put back.
 *
 * @returns the Worker's row, and after an upload the row of the database's steps where it had any to run; or the words of an install the newest poplin alone goes on with
 */
export async function syncRelease(asked: Asked): Promise<Settled> {
  const { version, newest } = asked.found;
  if (version === undefined) return left(`: ${asked.update ? WORDS.unread : WORDS.unreadLeft}`);

  if (version === newest) return left(`, runs ${version}`);

  if (newest !== undefined && isAbove(version, newest)) return { state: "stop", words: `The install runs ${version}, newer than the latest release this CLI knows, ${newest}. Nothing is downgraded: the latest CLI's repair goes on with it.` };

  if (!asked.update) return newest === undefined ? left(`, runs ${version}`) : left(`, runs ${version}; ${newest} ${WORDS.out}`, { runs: version, out: newest });

  if (newest === undefined) return { state: "unplaced", rows: [workerRow("fail", `, runs ${version}: ${WORDS.noNewest}`)] };

  return taken(asked, version);
}
