// The upkeep's part of the database: what a scheduled run removes and sums, the problems it notes, where its walk stopped, and the checks of the newest release and of the domain.
// The slice of `Database` that `methods.ts` beside this file implements, with the records its calls take and give; `../database.ts` joins the slices.

import type { CarriedRules, CarriedUsers, DomainCheck, RememberedCheck } from "../../records/domain-check";
import type { Mend, Problem } from "../../records/problem";
import type { SettingValues, StoredUsers } from "../../records/settings";
import type { SweepPlace } from "../../records/sweep-place";
import type { AutoStart, UpdateCheck } from "../../records/update";
import type { ProblemNote } from "./problems";

/** What a scheduled run starts from, as one read gave it; each is `undefined` where its own read gives that, and `pieces` holds the start each piece last ran for, by name, with no entry for one that never ran. */
export interface SweepStart {
  readonly updateCheck: UpdateCheck | undefined;
  readonly settings: SettingValues | undefined;
  readonly place: SweepPlace | undefined;
  readonly domainCheck: RememberedCheck | undefined;
  readonly pieces: ReadonlyMap<string, number>;
}

/** The upkeep's part of `Database`, as `upkeep/methods.ts` implements it. */
export interface UpkeepDatabase {
  /**
   * Remove what ran out by a moment, in one step: every login of a computer that ran out at or before it, whatever its state; every problem of a day before the 30 that are kept;
   * the counts of declared files and store writes of the days before the day before it; and the request counts of days over a year before it, with their sums. No write of a count drops an old day itself.
   * The same step sums the page views of every day that ended an hour before the moment or earlier and is not summed yet, a row a site and day that counted a view: `readWeeklyViews` reads those.
   *
   * The same step trims what is over 90 days old, a bounded number a call: the oldest entries of the audit log, once anybody has logged in and never the newest entry, and the tokens that ended, by removal or by running out.
   * A token that works at the moment stays, however long ago it was made. A call with nothing to remove writes no row.
   *
   * @returns how many logins were removed
   */
  sweepRunOut(now: number): Promise<number>;

  /**
   * Note a problem on the UTC day of its moment: the day's row of its kind is made, or added to when it was last written in an earlier hour of the clock.
   *
   * @returns whether a row was written: `false` in the same hour, in whichever instance the row was written, and for a limit of a day whose day has a row
   * @throws {Error} a value breaks its rule
   */
  noteProblem(note: ProblemNote): Promise<boolean>;

  /**
   * End the problems some mends end, where no run of the domain is kept with them: the rows of their kinds of the UTC day of a moment and of the day before. One row is written for each problem ended, and none where there is none.
   * An instance that noted such a kind in this hour does not know its row is gone: `endProblems` and `keepDomainRun` of the problems' actions tell it, and are what every caller uses.
   *
   * @param mends - what was shown, such as that the login stands; `endedBy` says which kinds each ends
   */
  endProblems(mends: readonly Mend[], now: number): Promise<void>;

  /**
   * List the problems from a UTC day on, the kind last seen first.
   *
   * @param since - the first day listed, such as `2026-11-13`
   */
  listProblems(since: string): Promise<readonly Problem[]>;

  /** Where the scheduled sweep's walk stopped: `undefined` before a run kept a place, once a walk ended, and for a kept place no walk can go on from. */
  readSweepPlace(): Promise<SweepPlace | undefined>;

  /** Read what a scheduled run starts from, in one step: the last asking for a newer version, the settings, where the walk stopped, the last check or repair of the domain with what waits under it, and the start each piece last ran for. */
  readSweepStart(): Promise<SweepStart>;

  /**
   * Keep the start a piece of a scheduled run ran for, where it is later than the one kept before: one row written.
   *
   * @param piece - the piece, by the name the run keeps it under
   * @param since - the moment of the start the piece ran for, a UTC day's first moment or an update's
   */
  keepStartPiece(piece: string, since: number): Promise<void>;

  /** Keep where the scheduled sweep's walk stopped, in place of what was kept; `undefined` forgets it, for a walk that ended. */
  keepSweepPlace(place: SweepPlace | undefined): Promise<void>;

  /** When the install last asked for the newest release and the newest it knows: `undefined` before it ever asked, and for a kept answer that cannot be read. */
  readUpdateCheck(): Promise<UpdateCheck | undefined>;

  /**
   * Keep when the install asked for the newest release and what it knows, in place of what was kept. No audit entry is written.
   *
   * `seen_at` is set here: the moment of this asking for a release whose version differs from the one kept before, and the moment kept before for the same version. The last try to start by itself stays as it was.
   *
   * @returns the whole row as it is kept now
   * @throws {Error} a value breaks its rule
   */
  keepUpdateCheck(check: Pick<UpdateCheck, "checked_at" | "news">): Promise<UpdateCheck>;

  /**
   * Keep what the install knows of the updates it starts by itself, in place of what was kept. Nothing is kept before the install first asked for the newest release. No audit entry is written.
   *
   * @throws {Error} a value breaks its rule
   */
  keepAutoStart(start: AutoStart): Promise<void>;

  /** The last check or repair of the domain, and when the users last changed with no repair after it: `undefined` before any run was kept, and for a kept run that cannot be read. */
  readDomainCheck(): Promise<RememberedCheck | undefined>;

  /**
   * Keep a check or repair of the domain in place of the one kept before, with one `domain_synced` audit entry, in one step: two rows written, however many pieces the run holds.
   *
   * @param check - the run; its `by` and `ran_at` sign the audit entry
   * @param detail - what the audit entry says of the run; `null` writes no entry, for a check nobody pressed: one row written
   * @param carried - for a repair that wrote the users to the domain: what it came to, with the moment it began. The change of the users is settled as `settleUsers` settles it, in the same step. Left out, a change that waits keeps waiting
   * @param mends - what the run showed that ends problems, as `endProblems` ends them, in the same step: one more row written for each problem ended. Left out, the run ends none
   * @throws {Error} a value breaks its rule
   */
  keepDomainCheck(check: DomainCheck, detail: Readonly<Record<string, unknown>> | null, carried?: CarriedUsers, mends?: readonly Mend[]): Promise<void>;

  /**
   * Begin a try to carry the users to the domain: mark them as waiting, with a mark later than every one before it, and read the users to carry, in one step.
   * The install's alerts are marked as changed from its moment on, until a later try that confirmed them settles.
   *
   * @returns the users stored now and who the alerts go to among them; the mark, `undefined` on an install that keeps no run of its domain, where nothing remembers that a change waits;
   *   and the moment of the last change or try before this one, `undefined` where there was none
   */
  claimUsers(at: number): Promise<StoredUsers & { readonly mark: number | undefined; readonly last: number | undefined }>;

  /**
   * Settle a change of the users after a try to carry them to the domain, in one step with the comparison.
   * The change waits no more only while the stored users are exactly the list the domain took and no mark was set since the try began. Otherwise it waits under a later mark.
   *
   * @returns the users stored now and who the alerts go to among them; and whether a change of the users waits after it
   */
  settleUsers(carried: CarriedUsers, at: number): Promise<StoredUsers & { readonly waits: boolean }>;

  /**
   * Begin a try to carry the settings of the domain's rules to the domain: give a change of them that waits a mark later than every one before it, and read the settings, in one step.
   * A try sets no mark where none waits, so one the domain refuses leaves waiting exactly what waited.
   *
   * @returns the settings stored now, `undefined` before setup stored any; the mark: `null` where no change waits, and `undefined` on an install that keeps no run of its domain, where nothing remembers that one does;
   *   and the moment of the last change or try before this one, `undefined` where there was none
   */
  claimRules(at: number): Promise<{ readonly settings: SettingValues | undefined; readonly mark: number | null | undefined; readonly last: number | undefined }>;

  /**
   * Settle a change of the settings of the domain's rules after a try to carry them to the domain, in one step with the comparison, as `settleUsers` settles the users.
   * Only a try that confirmed the rules lets the change wait no more: after any other it waits under a later mark, on an install that keeps a run of its domain.
   *
   * @returns whether a change of those settings waits after it, and the settings stored now, `undefined` before setup stored any: on an install that keeps no run of its domain nothing waits, and only they say whether the values carried are stale
   */
  settleRules(carried: CarriedRules, at: number): Promise<{ readonly waits: boolean; readonly settings: SettingValues | undefined }>;
}
