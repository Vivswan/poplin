// The audit log's part of the database: the entries that go with no change, and how the log is read, searched, and counted.
// The slice of `Database` that `methods.ts` beside this file implements, with the records its calls take and give; `../database.ts` joins the slices.

import type { Login } from "../../auth/logins";
import type { SiteName } from "../../names/names";
import type { AuditAction, AuditEntry } from "../../records/audit";
import type { SiteId } from "../../sites/ids";
import type { Signed } from "../database";
import type { SiteNow } from "../sites/database";

/** How many entries of the audit log, counted by `seq`, one narrowed reading looks at before it stops. */
export const AUDIT_WINDOW = 5000;

/** Which entries of the audit log one page holds. */
export interface AuditQuery {
  /** The most entries one page holds, from 1 to 1,000. */
  readonly limit: number;

  /** The `seq` of the entry the page before ended on; absent for the first page. */
  readonly after?: number;

  /** The direction: `desc`, the newest first, when absent; `asc` is the oldest first. */
  readonly dir?: "asc" | "desc";
}

/** Which entries of the audit log a narrowed reading asks for: a page of those a narrowing keeps. */
export interface AuditSearch extends AuditQuery {
  /** Only the entries of these actions; every entry when absent. */
  readonly actions?: readonly AuditAction[];

  /** Only the entries about a site this text finds: one whose name then held it, or that holds it now in its name, its listed title, or its public name, whatever the case of its letters A to Z, or has it as its id; every entry when absent. */
  readonly site?: string;

  /** Only the entries of the one site that has this id or once had it, those from before a new link among them; of a site gone for good, the entries that hold this very id. Every entry when absent. */
  readonly of?: SiteId;
}

/** What a narrowed reading of the audit log found. */
export interface AuditFound {
  /** The entries the narrowing keeps, in the direction asked. */
  readonly entries: readonly AuditEntry[];

  /** Where the reading stopped with fewer entries than asked and the log going on: the `after` the next reading takes. `undefined` for a full page, and where the log ends. */
  readonly stoppedAt: number | undefined;
}

/** An entry of the audit log with what it names, as that is now. */
export interface NamedAuditEntry {
  /** The entry as the log holds it. */
  readonly entry: AuditEntry;

  /** The site the entry is about, as it is now: the one that has the id the entry holds, or the one that gave it up at a new link. `null` for an entry about no site, and once the site is gone for good. */
  readonly site: SiteNow | null;

  /** The note of the token that did it, removed or not; `null` for a login, and for a token with no note. */
  readonly tokenNote: string | null;
}

/** What a narrowed reading of the audit log found, each entry with what it names. */
export interface NamedAuditFound extends Pick<AuditFound, "stoppedAt"> {
  /** The entries the narrowing keeps, in the direction asked. */
  readonly entries: readonly NamedAuditEntry[];
}

/** Which entries of the audit log a count is of, and how far into the log it reads. */
export interface AuditCountQuery {
  /** How many entries the count reads at the most, from the newest back; at least 1. */
  readonly most: number;

  /** Only the entries of these actions; every entry when absent. */
  readonly actions?: readonly AuditAction[];

  /** Only the entries about a site this text finds: one whose name then held it, or that holds it now in its name, its listed title, or its public name, whatever the case of its letters A to Z, or has it as its id; every entry when absent. */
  readonly site?: string;

  /** Only the entries of the one site that has this id or once had it, those from before a new link among them; of a site gone for good, the entries that hold this very id. Every entry when absent. */
  readonly of?: SiteId;
}

/** Which part of the audit log is asked about: the entries behind a place, the newest first, as many as a file of the log holds. */
export interface AuditPartQuery {
  /** How many entries the part holds; at least 1. */
  readonly entries: number;

  /** The `seq` of the entry the part before ended on; absent for the first part. */
  readonly after?: number;
}

/** How many entries of the audit log a count found. */
export interface AuditCount {
  /** The entries found among those read. */
  readonly count: number;

  /** Whether the count read the log to its oldest entry: `count` is then exact, and otherwise the least it can be, since the log goes on. */
  readonly whole: boolean;
}

/** An entry for the audit log that goes with no change, such as a sign-out of everyone. */
export interface AuditNote {
  readonly action: AuditAction;
  readonly site?: { readonly id: SiteId; readonly name: SiteName };
  readonly detail: Readonly<Record<string, unknown>>;
}

/** The audit log's part of `Database`, as `audit/methods.ts` implements it. */
export interface AuditDatabase {
  /** Add an entry that goes with no change of a site, a token, or the settings. */
  appendAudit(note: AuditNote, signed: Signed): Promise<void>;

  /**
   * Write the `login` entry of one login at the provider, once: nothing is written while an entry of the same email stands at or after the moment the login began.
   *
   * @param entered - `since`, when the provider's login began, and `at`, the entry's own time, never before `since`; both in milliseconds since the epoch
   * @returns `known` for a login whose entry is there already
   */
  noteLogin(login: Login, entered: { readonly since: number; readonly at: number }): Promise<{ readonly kind: "written" | "known" }>;

  /** Whether anybody has ever logged in: the audit log holds a `login` entry, or held one before its oldest entries were removed. It is one query, whatever the log's length. */
  hasLoggedIn(): Promise<boolean>;

  /**
   * One page of the audit log, the newest entry first, or the oldest first when `dir` is `asc`.
   *
   * @param query - how many entries, from 1 to 1,000, and `after`, the `seq` of the entry the page before ended on: only entries behind that one in the direction asked are answered. A `seq` is a cursor taken from an entry, never a count
   * @returns the page; it reads no row but the page's own
   * @throws {RangeError} `limit` is not a whole number from 1 to 1,000
   */
  listAudit(query: AuditQuery): Promise<readonly AuditEntry[]>;

  /**
   * One page of the entries a narrowing keeps, looked for among no more than `AUDIT_WINDOW` entries of the log from where the reading starts, so a rare match costs a window and not the log.
   * A reading narrowed by a site reads the sites and their earlier ids once more than that.
   *
   * @param query - what `listAudit` takes, and the narrowing: `actions`, `site`, or both
   * @returns the entries found, and where the reading stopped when the window ended before the page was full and the log goes on behind it
   * @throws {RangeError} `limit` is not a whole number from 1 to 1,000
   */
  searchAudit(query: AuditSearch): Promise<AuditFound>;

  /**
   * The page `listAudit` reads, each entry with what it names as it is now: its site, and the note of the token that did it. The one statement that reads the page finds them, each by a key.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to 1,000
   */
  listNamedAudit(query: AuditQuery): Promise<readonly NamedAuditEntry[]>;

  /**
   * The page `searchAudit` reads, each entry with what it names as it is now, found as `listNamedAudit` finds it.
   *
   * @throws {RangeError} `limit` is not a whole number from 1 to 1,000
   */
  searchNamedAudit(query: AuditSearch): Promise<NamedAuditFound>;

  /**
   * Count the entries of the audit log a narrowing keeps, reading no further back than the newest `most` entries, so a long log costs no more than `most` rows.
   * A count narrowed by a site reads the sites and their earlier ids once more than that.
   *
   * @returns the count, and whether the whole log was read
   * @throws {RangeError} `most` is not a whole number of at least 1
   */
  countAudit(query: AuditCountQuery): Promise<AuditCount>;

  /**
   * Find where a part of the audit log ends, without handing its entries out: it reads the part's rows and one more, and answers one number.
   *
   * @returns the `seq` of the part's last entry when the log holds an entry behind it, which is the place the next part goes on after; `undefined` when the log ends inside the part or with it
   * @throws {RangeError} `entries` is not a whole number of at least 1
   */
  endOfAuditPart(query: AuditPartQuery): Promise<number | undefined>;
}
