// The database's methods over the install's upkeep: the scheduled run, what went wrong, the check for a newer version, and the check of the domain: the rung on `../logins/methods.ts`.

import { eq, sql as fragment, lt, lte } from "drizzle-orm";
import * as v from "valibot";

import type { CarriedRules, CarriedUsers, DomainCheck, RememberedCheck } from "../../records/domain-check";
import { MOMENT } from "../../records/fields";
import type { Mend, Problem } from "../../records/problem";
import { type SettingValues, type StoredUsers, storedUsers } from "../../records/settings";
import { SWEEP_PLACE, type SweepPlace } from "../../records/sweep-place";
import { AUTO_START, type AutoStart, UPDATE_CHECK, type UpdateCheck } from "../../records/update";
import { dayOf, daysUpTo, KEPT_DAYS } from "../../records/views";
import { auditTrimmed } from "../audit/reads";
import { readBatch } from "../driver";
import { LoginMethods } from "../logins/methods";
import { endedTokensTrimmed, READ_SETTINGS, settingsIn } from "../logins/statements";
import { changed } from "../methods";
import { logins, requestCounts, startPieces, sweepPlace, updateCheck } from "../schema";
import { auditPlain, BUILD, bare, built, qualified } from "../statements";
import { dropEarlierDays } from "../uploads/statements";
import { sumsDroppedBefore, viewsSummed } from "../views/statements";
import type { SweepStart, UpkeepDatabase } from "./database";
import { domainCheckAsked, domainCheckIn, domainCheckKept, lastMark, rulesCarried, rulesClaimed, usersCarried, usersClaimed, waitingMark } from "./domain-check";
import { type ProblemNote, problemNoted, problemsAsked, problemsEnded, problemsForgotten, problemsIn } from "./problems";
import { piecesIn, placeIn, READ_START_PIECES, READ_SWEEP_PLACE, READ_UPDATE_CHECK, updateCheckIn } from "./statements";

/** The methods over the install's upkeep. */
export class UpkeepMethods extends LoginMethods implements UpkeepDatabase {
  async sweepRunOut(now: number): Promise<number> {
    const day = dayOf(now);
    const firstKept = daysUpTo(day, KEPT_DAYS)[0] ?? day;
    const [removed] = await this.driver.batch([
      built(BUILD.delete(logins).where(lte(logins.expires_at, now))),
      problemsForgotten(now),
      dropEarlierDays(day),
      // The days before the oldest one kept are dropped, so the tables hold a year.
      sumsDroppedBefore(firstKept),
      built(BUILD.delete(requestCounts).where(lt(requestCounts.day, firstKept))),
      viewsSummed(now),
      auditTrimmed(now),
      endedTokensTrimmed(now),
    ]);

    return removed?.changes ?? 0;
  }

  async noteProblem(note: ProblemNote): Promise<boolean> {
    const [noted] = await this.driver.batch([problemNoted(note)]);

    return changed(noted);
  }

  async endProblems(mends: readonly Mend[], now: number): Promise<void> {
    const ended = problemsEnded(mends, now);
    if (ended !== undefined) await this.driver.batch([ended]);
  }

  async listProblems(since: string): Promise<readonly Problem[]> {
    const [read] = await readBatch(this.driver, [problemsAsked(since)]);

    return problemsIn(read);
  }

  async readSweepPlace(): Promise<SweepPlace | undefined> {
    const [read] = await this.driver.batch([READ_SWEEP_PLACE]);

    return placeIn(read);
  }

  async readSweepStart(): Promise<SweepStart> {
    const [update, stored, place, domain, pieces] = await this.driver.batch([READ_UPDATE_CHECK, READ_SETTINGS, READ_SWEEP_PLACE, domainCheckAsked(), READ_START_PIECES]);

    return { updateCheck: updateCheckIn(update), settings: settingsIn(stored), place: placeIn(place), domainCheck: domainCheckIn(domain), pieces: piecesIn(pieces) };
  }

  async keepStartPiece(piece: string, since: number): Promise<void> {
    const ran = { piece, since: v.parse(MOMENT, since) };
    // The later start stays: two runs that overlap a midnight may keep the piece in either order.
    const kept = { since: fragment`max(${qualified(startPieces.since)}, excluded.${bare(startPieces.since)})` };
    await this.driver.batch([built(BUILD.insert(startPieces).values(ran).onConflictDoUpdate({ target: startPieces.piece, set: kept }))]);
  }

  async keepSweepPlace(place: SweepPlace | undefined): Promise<void> {
    if (place === undefined) {
      await this.driver.batch([built(BUILD.delete(sweepPlace))]);

      return;
    }

    const stopped = { id: 1, place: JSON.stringify(v.parse(SWEEP_PLACE, place)) };
    const kept = { place: fragment`excluded.${bare(sweepPlace.place)}` };
    await this.driver.batch([built(BUILD.insert(sweepPlace).values(stopped).onConflictDoUpdate({ target: sweepPlace.id, set: kept }))]);
  }

  async readUpdateCheck(): Promise<UpdateCheck | undefined> {
    const [read] = await this.driver.batch([READ_UPDATE_CHECK]);

    return updateCheckIn(read);
  }

  async keepUpdateCheck(check: Pick<UpdateCheck, "checked_at" | "news">): Promise<UpdateCheck> {
    const { checked_at, news } = v.parse(v.pick(UPDATE_CHECK, ["checked_at", "news"]), check);

    const asked = { id: 1, checked_at, news: news === null ? null : JSON.stringify(news), seen_at: news === null ? null : checked_at };
    const sameVersion = fragment`json_extract(${qualified(updateCheck.news)}, '$.version') IS json_extract(excluded.${bare(updateCheck.news)}, '$.version')`;
    const kept = {
      checked_at: fragment`excluded.${bare(updateCheck.checked_at)}`,
      news: fragment`excluded.${bare(updateCheck.news)}`,
      seen_at: fragment`CASE WHEN ${sameVersion} THEN ${qualified(updateCheck.seen_at)} ELSE excluded.${bare(updateCheck.seen_at)} END`,
    };
    const row = { checked_at: updateCheck.checked_at, news: updateCheck.news, seen_at: updateCheck.seen_at, auto: updateCheck.auto };
    const [written] = await this.driver.batch([built(BUILD.insert(updateCheck).values(asked).onConflictDoUpdate({ target: updateCheck.id, set: kept }).returning(row))]);
    const now = updateCheckIn(written);
    if (now === undefined) throw new Error("the kept update check did not read back");

    return now;
  }

  async keepAutoStart(start: AutoStart): Promise<void> {
    const auto = JSON.stringify(v.parse(AUTO_START, start));

    await this.driver.batch([built(BUILD.update(updateCheck).set({ auto }).where(eq(updateCheck.id, 1)))]);
  }

  async readDomainCheck(): Promise<RememberedCheck | undefined> {
    const [read] = await readBatch(this.driver, [domainCheckAsked()]);

    return domainCheckIn(read);
  }

  async keepDomainCheck(check: DomainCheck, detail: Readonly<Record<string, unknown>> | null, carried?: CarriedUsers, mends: readonly Mend[] = []): Promise<void> {
    const settling = carried === undefined ? [] : [usersCarried(carried, check.ran_at)];
    const entry = detail === null ? [] : [auditPlain({ by: check.by, at: check.ran_at }, "domain_synced", detail)];
    const ended = problemsEnded(mends, check.ran_at);
    await this.driver.batch([domainCheckKept(check), ...entry, ...settling, ...(ended === undefined ? [] : [ended])]);
  }

  async claimUsers(at: number): Promise<StoredUsers & { readonly mark: number | undefined; readonly last: number | undefined }> {
    const [before, , read, kept] = await this.driver.batch([domainCheckAsked(), usersClaimed(at), READ_SETTINGS, domainCheckAsked()]);
    const was = before?.rows[0];

    return { ...storedUsers(settingsIn(read)), mark: waitingMark(kept?.rows[0]?.users_changed_at), last: lastMark([was?.users_changed_at, was?.alerts_changed_at]) };
  }

  async settleUsers(carried: CarriedUsers, at: number): Promise<StoredUsers & { readonly waits: boolean }> {
    const [, read, kept] = await this.driver.batch([usersCarried(carried, at), READ_SETTINGS, domainCheckAsked()]);

    return { ...storedUsers(settingsIn(read)), waits: waitingMark(kept?.rows[0]?.users_changed_at) !== undefined };
  }

  async claimRules(at: number): Promise<{ readonly settings: SettingValues | undefined; readonly mark: number | null | undefined; readonly last: number | undefined }> {
    const [before, , read, kept] = await this.driver.batch([domainCheckAsked(), rulesClaimed(at), READ_SETTINGS, domainCheckAsked()]);
    const row = kept?.rows[0];
    if (row === undefined) return { settings: settingsIn(read), mark: undefined, last: undefined };

    return { settings: settingsIn(read), mark: waitingMark(row.rules_changed_at) ?? null, last: lastMark([before?.rows[0]?.rules_changed_at]) };
  }

  async settleRules(carried: CarriedRules, at: number): Promise<{ readonly waits: boolean; readonly settings: SettingValues | undefined }> {
    const [, read, kept] = await this.driver.batch([rulesCarried(carried, at), READ_SETTINGS, domainCheckAsked()]);

    return { waits: waitingMark(kept?.rows[0]?.rules_changed_at) !== undefined, settings: settingsIn(read) };
  }
}
