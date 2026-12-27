// The database's methods over the audit log: the rung on `../upkeep/methods.ts`.

import { sql as fragment } from "drizzle-orm";

import type { Login } from "../../auth/logins";
import { type AuditEntry, auditFromRow } from "../../records/audit";
import type { Signed } from "../database";
import { readBatch } from "../driver";
import { changed } from "../methods";
import { audit } from "../schema";
import { AUDIT_COLUMNS, insertFrom, PLAIN_AUDIT_COLUMNS } from "../statements";
import { UpkeepMethods } from "../upkeep/methods";
import type {
  AuditCount,
  AuditCountQuery,
  AuditDatabase,
  AuditFound,
  AuditNote,
  AuditPartQuery,
  AuditQuery,
  AuditSearch,
  NamedAuditEntry,
  NamedAuditFound,
} from "./database";
import { auditCountAsked, auditCountIn, auditEndsAsked, auditListAsked, auditPartEndAsked, auditPartEndIn, auditSearchAsked, auditStopIn, everLoggedInAsked, namedAuditIn } from "./reads";

/** The most entries one reading of the audit log holds: a file of the log is read in pages of this many. */
const MAX_AUDIT_PAGE = 1000;

/** Where a page of the audit log starts when no page came before it: past the newest entry, and ahead of the oldest. */
const AUDIT_START = { desc: Number.MAX_SAFE_INTEGER, asc: 0 } as const;

function requireAuditPage(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_AUDIT_PAGE) throw new RangeError(`a reading of the log holds 1 to ${MAX_AUDIT_PAGE} entries, not ${limit}`);
}

/** The methods over the audit log. */
export class AuditMethods extends UpkeepMethods implements AuditDatabase {
  async appendAudit(note: AuditNote, signed: Signed): Promise<void> {
    const entry = fragment`VALUES (${signed.at}, ${signed.by}, ${note.action}, ${note.site?.id ?? null}, ${note.site?.name ?? null}, ${JSON.stringify(note.detail)})`;
    await this.driver.batch([insertFrom(audit, AUDIT_COLUMNS, entry)]);
  }

  async noteLogin(login: Login, entered: { readonly since: number; readonly at: number }): Promise<{ readonly kind: "written" | "known" }> {
    // The kind stands in the statement itself, as below: the question reads the one entry of this email the index of the logins leads to.
    const known = fragment`EXISTS (SELECT 1 FROM ${audit} WHERE ${audit.action} = 'login' AND ${audit.actor} = ${login} AND ${audit.at} >= ${entered.since})`;
    const [added] = await this.driver.batch([insertFrom(audit, PLAIN_AUDIT_COLUMNS, fragment`SELECT ${entered.at}, ${login}, 'login', '{}' WHERE NOT ${known}`)]);

    return { kind: changed(added) ? "written" : "known" };
  }

  async hasLoggedIn(): Promise<boolean> {
    const [read] = await this.driver.batch([everLoggedInAsked()]);

    return read?.rows[0]?.found === 1;
  }

  async listAudit(query: AuditQuery): Promise<readonly AuditEntry[]> {
    requireAuditPage(query.limit);

    const [listed] = await readBatch(this.driver, [auditListAsked(query, AUDIT_START[query.dir ?? "desc"], false)]);

    return (listed?.rows ?? []).map(auditFromRow);
  }

  async searchAudit(query: AuditSearch): Promise<AuditFound> {
    requireAuditPage(query.limit);

    const [ends, found] = await readBatch(this.driver, [auditEndsAsked(), auditSearchAsked(query, false)]);
    const entries = (found?.rows ?? []).map(auditFromRow);

    return { entries, stoppedAt: entries.length < query.limit ? auditStopIn(ends, query) : undefined };
  }

  async listNamedAudit(query: AuditQuery): Promise<readonly NamedAuditEntry[]> {
    requireAuditPage(query.limit);

    const [listed] = await readBatch(this.driver, [auditListAsked(query, AUDIT_START[query.dir ?? "desc"], true)]);

    return namedAuditIn(listed);
  }

  async searchNamedAudit(query: AuditSearch): Promise<NamedAuditFound> {
    requireAuditPage(query.limit);

    const [ends, found] = await readBatch(this.driver, [auditEndsAsked(), auditSearchAsked(query, true)]);
    const entries = namedAuditIn(found);

    return { entries, stoppedAt: entries.length < query.limit ? auditStopIn(ends, query) : undefined };
  }

  async countAudit(query: AuditCountQuery): Promise<AuditCount> {
    const [counted] = await readBatch(this.driver, [auditCountAsked(query)]);

    return auditCountIn(counted);
  }

  async endOfAuditPart(query: AuditPartQuery): Promise<number | undefined> {
    const [found] = await readBatch(this.driver, [auditPartEndAsked(query, AUDIT_START.desc)]);

    return auditPartEndIn(found);
  }
}
