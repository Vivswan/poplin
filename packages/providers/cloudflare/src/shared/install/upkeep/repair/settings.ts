// The install's own records, reached from a terminal: a repair reads the settings it mends to, and stores the one user it may add; an install runs the schema steps of a database of the person's own.
//
//   the Worker's `DB` binding        -> the database's id       -> core's own database on the API's driver, with the account token
//   the Worker's `DATABASE` variable -> the server's address    -> core's own database on the libSQL driver, with the database's token
//
// Either way the statements are the ones the Worker itself runs. A read brings no database to a schema: one that is not at this code's schema is left alone, and said to be another poplin's.
// Only a repair that put this code's release in place, or an install, runs the steps that release's code would run at its first request, through the one runner there is.

import type { Login } from "@poplin/core/src/auth/logins";
import type { Database } from "@poplin/core/src/database/database";
import { AllowanceSpent, type SqlDriver } from "@poplin/core/src/database/driver";
import { OWN_SCHEMA, openDatabase, readOpening } from "@poplin/core/src/database/open";
import { SqlDatabase } from "@poplin/core/src/database/sql-database";
import type { SettingValues } from "@poplin/core/src/records/settings";
import * as v from "valibot";
import { ApiRefused, apiDriver } from "../../../database/api-driver";
import type { CloudflareFailure, Connection } from "../../client";
import type { Mode } from "../../sync";

/** Who signs the entry of a user a repair from a terminal added: no user, and no token of the install. */
const SIGNER = "doctor-repair@poplin.invalid" as Login;

/** A read or a write the database did not take: Cloudflare's own failure, the day's free allowance of the database used up, or a server of the person's own that did not take it, told in fixed words. */
export type Untaken = CloudflareFailure | { readonly ok: false; readonly failure: "allowance" } | { readonly ok: false; readonly failure: "server"; readonly why: string };

/**
 * The install's records as a run reaches them: core's driver on them, and what a refusal of a call is, as a value: Cloudflare's own failure or the day's allowance of the API, or a server's refusal in fixed words;
 * `undefined` for an error that is no refusal, a statement's own failure among them, which core names.
 */
export interface Records {
  readonly driver: SqlDriver;
  readonly refusal: (error: unknown) => Untaken | undefined;
}

/** What a call the records did not take is told as where it was no refusal of theirs: a statement that failed, or an answer that was not a batch's. */
const NO_USABLE_ANSWER: Untaken = { ok: false, failure: "server", why: "the database gave no usable answer" };

/** Whether an error is the run's stop, which aborted the call: a person's, which no row answers. */
function isCancel(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * What a call the records did not take is, as a value, for a reader of them: the refusal the records say, else no usable answer.
 *
 * @throws the run's stop, which is no failure of the records
 */
export function untakenOf(records: Records, error: unknown): Untaken {
  if (isCancel(error)) throw error;

  return records.refusal(error) ?? NO_USABLE_ANSWER;
}

/**
 * What an install's database holds for a repair.
 *
 * `stored` is an install that has answered a request: its settings, and the database to add a user in.
 * `none` is a database the install has stored no settings in yet. `another` is one at another schema than this code's, or with settings another build wrote.
 */
export type Stored =
  | { readonly state: "stored"; readonly settings: SettingValues; readonly database: Database }
  | { readonly state: "none" | "another" }
  | { readonly state: "unread"; readonly failure: Untaken };

/**
 * How a database stands against this code's schema, and what a run did about it.
 *
 * `current` is one at this schema, which nothing is done to. `behind` is one with steps to run, from the schema `from`: a run ran them, and a dry run read that they are there.
 * `another` is one a newer poplin wrote, or another build. `failed` is a step that did not run, of which nothing was kept. `unread` is a call the database did not take.
 */
export type Stepped =
  | { readonly state: "current" }
  | { readonly state: "another" }
  | { readonly state: "behind"; readonly from: number }
  | { readonly state: "failed"; readonly step: number }
  | { readonly state: "unread"; readonly failure: Untaken };

/** What a refusal of the D1 database's API is, as a value: Cloudflare's own failure, or the day's allowance; `undefined` for anything else. */
function refusedByApi(error: unknown): Untaken | undefined {
  if (error instanceof ApiRefused) return error.failure;

  return error instanceof AllowanceSpent ? { ok: false, failure: "allowance" } : undefined;
}

/**
 * The install's records in the D1 database its Worker is bound to, reached through Cloudflare's API with the token.
 *
 * @param asked - the account the install is in, and the id of that database
 */
export function d1Records(connection: Connection, asked: { readonly accountId: string; readonly databaseId: string }): Records {
  return { driver: apiDriver(connection, asked), refusal: refusedByApi };
}

/**
 * Bring an install's database to this code's schema: the steps the release's own code runs at its first request, by the same runner.
 *
 * @param run - `plan` reads how the database stands and writes nothing; `now` is the clock, stamped beside each step applied
 * @returns how the database stood, by the table above; each step is applied whole or not at all
 */
export async function stepDatabase(records: Records, run: { readonly mode: Mode; readonly now: number }): Promise<Stepped> {
  const { driver } = records;

  try {
    const opening = await readOpening(driver);
    if (opening.kind !== "at") return { state: "another" };

    if (opening.version === OWN_SCHEMA) return { state: "current" };

    const opened = run.mode === "plan" ? undefined : await openDatabase(driver, run.now);
    if (opened === undefined || opened.kind === "open") return { state: "behind", from: opening.version };

    if (opened.kind !== "failed") return { state: "another" };

    // A step the database's API or server refused did not run for that; one that failed by its own statement is core's to name.
    const refused = records.refusal(opened.failure);

    return refused === undefined ? { state: "failed", step: opened.step } : { state: "unread", failure: refused };
  } catch (error) {
    return { state: "unread", failure: untakenOf(records, error) };
  }
}

/**
 * Read the settings an install has stored.
 *
 * @returns the settings as the Worker's own store reads them, or why there are none to read; nothing is written
 */
export async function readStored(records: Records): Promise<Stored> {
  const { driver } = records;

  try {
    const opening = await readOpening(driver);
    if (opening.kind === "at" && opening.version === 0) return { state: "none" };

    if (opening.kind !== "at" || opening.version !== OWN_SCHEMA) return { state: "another" };

    const database = new SqlDatabase(driver);
    const settings = await database.readSettings();

    return settings === undefined ? { state: "none" } : { state: "stored", settings, database };
  } catch (error) {
    // Settings this build cannot read are another build's.
    return v.isValiError(error) ? { state: "another" } : { state: "unread", failure: untakenOf(records, error) };
  }
}

/**
 * Store one more user, in the one step the Worker's own store adds a user in: the settings, the entry of the change, and the mark that the users changed.
 *
 * The caller has proven that the token may change who logs in: the login in front of the install already lets this email in.
 *
 * @param records - the records the database is of, which say what a call they did not take is
 * @param at - the moment of the change, in milliseconds since the epoch
 * @returns `added`; `already` for an email that is a user, which writes nothing; `none` for a database whose settings went since they were read; or the call the database did not take, which stored nothing
 */
export async function storeUser(records: Records, database: Database, login: Login, at: number): Promise<"added" | "already" | "none" | Untaken> {
  try {
    const added = await database.addLogin(login, { as: "repair", by: SIGNER, at });
    if (added.kind === "done") return "added";

    // A repair is no signer that can be taken away, so a store that changed nothing found the email there, or no settings at all.
    return added.kind === "unchanged" ? "already" : "none";
  } catch (error) {
    return untakenOf(records, error);
  }
}
