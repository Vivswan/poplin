// What every action is given, and the one form every refusal takes.

import * as v from "valibot";

import type { Database } from "../database/database";
import type { PublicName, ReservedNames } from "../names/names";
import type { SettingValues } from "../records/settings";
import type { Site } from "../records/site";
import type { SiteLabel } from "../sites/labels";
import type { ObjectStore } from "../storage/storage";
import type { Tickets } from "../storage/tickets";

/** What a route that changes something takes beside its own input. */
export const REHEARSAL = v.strictObject({ dry_run: v.optional(v.boolean()) });

/** One poplin: where its records and files are kept, its clock, and how it spells its addresses. */
export interface Install {
  /** The stored sites, tokens, settings, and audit log. */
  readonly database: Database;

  /** The bucket that holds every site's files. */
  readonly store: ObjectStore;

  /** What hands out the tickets a publisher sends an upload's files by. Held only where uploads are taken from outside: with none, a begun upload answers no ticket. */
  readonly tickets?: Tickets;

  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number;

  /** The address a site answers at under its label: it carries the letter of the access given. */
  readonly addressOf: (label: SiteLabel, access: Site["access"]) => string;

  /** The address a public site answers at under its public name. */
  readonly publicAddressOf: (name: PublicName) => string;

  /** The public names the address layout keeps for itself: no site may hold one. */
  readonly reservedNames: ReservedNames;

  /** The settings one request or one scheduled run read on its way in, given only where nothing changes them before it ends: its actions take them as read. Absent, an action reads the database. */
  readonly knownSettings?: SettingValues;
}

/** An action that was not done: nothing was changed and no audit entry was written. `about` names the argument, limit, or path the code is about. */
export interface Refused<Code extends string> {
  readonly ok: false;
  readonly code: Code;
  readonly about?: string;
}

/**
 * What a `not_found` is about beside a site: an upload that ran out or was given up, a file's path a version or an upload does not hold, or a route the API has none at.
 * Words for each are owed wherever a refusal is worded, and a thing with none does not compile.
 * The CLI's own `not_found` about a URL that is no site's is of no kind here: it is made on the client with the URL in words, never by the install.
 */
export type NotFoundAbout = "upload" | "path" | "route";

/**
 * What a code is about: for `not_found`, one of the things it is made about; for every other code, the argument, the limit, or the path in words.
 * A union of codes with `not_found` among them is about anything in words, as its other members are: the guard holds where a maker names its code, and every maker does.
 */
export type AboutOf<Code extends string> = Code extends "not_found" ? NotFoundAbout : string;

/**
 * How a change is asked for. With `dry_run` the action reads what it would read, judges as it would judge, and answers what the change would come to: it writes no row, no file, and no audit entry.
 */
export type Rehearsal = v.InferInput<typeof REHEARSAL>;

/**
 * Read the install's settings: the ones its request already read, or else the stored ones.
 *
 * @returns the settings, or `undefined` before setup stored them
 */
export async function settingsOf(install: Pick<Install, "database" | "knownSettings">): Promise<SettingValues | undefined> {
  return install.knownSettings ?? (await install.database.readSettings());
}

/**
 * Build a refusal.
 *
 * @param about - the argument, the limit, or the path the code is about; for `not_found`, the thing that is missing
 */
export function refuse<Code extends string>(code: Code, about?: AboutOf<Code>): Refused<Code> {
  if (about === undefined) return { ok: false, code };

  return { ok: false, code, about };
}
