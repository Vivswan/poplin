// The database's methods over tokens, the logins of computers, the settings, and the visitor key: the rung on `../uploads/methods.ts`.

import { and, desc, eq, sql as fragment, gt, gte, lte } from "drizzle-orm";
import * as v from "valibot";

import type { ComputerLogin, LoginId, PendingLogin, UserCode } from "../../auth/computer-logins";
import type { Login } from "../../auth/logins";
import type { TokenExpiry, TokenId, TokenRecord } from "../../auth/tokens";
import { HISTORY_KEPT_MS } from "../../records/audit";
import { computerLoginFromRow } from "../../records/computer-login";
import { LOGIN } from "../../records/fields";
import { visitorKeyToText } from "../../records/secret";
import { SETTING_CHANGES, SETTING_VALUES, type SettingValues } from "../../records/settings";
import { endedTokenFromRow, tokenFromRow } from "../../records/token";
import { dayOf, daysUpTo } from "../../records/views";
import type { Refused, Signed } from "../database";
import { readBatch, type Statement } from "../driver";
import { changed, requirePage } from "../methods";
import { audit, logins, secrets, settings, tokens } from "../schema";
import { auditPlain, BUILD, built, CHANGED, insertFrom, PLAIN_AUDIT_COLUMNS, written } from "../statements";
import { alertUsersReplaced, domainCheckAsked, domainCheckIn, rulesReplaced, usersChanged, usersReplaced } from "../upkeep/domain-check";
import { problemsAsked, problemsIn } from "../upkeep/problems";
import { READ_UPDATE_CHECK, updateCheckIn } from "../upkeep/statements";
import { UploadMethods } from "../uploads/methods";
import type {
  FrameRecords,
  LoginDatabase,
  LoginDecision,
  LoginRoom,
  SettingsAndKey,
  SettingsAndUpdateCheck,
  SignedByPerson,
  TokenStates,
  VisitorKey,
} from "./database";
import {
  alertUsersKept,
  auditOfSettings,
  ENDED_TOKEN_FIELDS,
  endSignerLeftOut,
  endTokensOfDropped,
  endTokensOfRemoved,
  isNewLogin,
  isStoredLogin,
  loginDecided,
  loginIn,
  loginRedeemed,
  loginsWhere,
  makeRoomOfAll,
  makeRoomOfVisitor,
  NAMED_TOKEN,
  NOT_REMOVED,
  READ_SETTINGS,
  READ_VISITOR_KEY,
  settingsAndSigner,
  settingsIn,
  settingsPatched,
  signerGone,
  signerStands,
  storedExpiry,
  TOKEN_COLUMNS,
  TOKEN_FIELDS,
  tokenById,
  tokenExpiryChanged,
  tokenNames,
  USER_TOKENS,
  userBehind,
  userTokenCounts,
  visitorKeyIn,
  workingToken,
  worksAt,
} from "./statements";

/** How many tokens one statement names: a database binds only so many values to one. */
const TOKENS_A_STATEMENT = 100;

/** The methods over tokens, the logins of computers, the settings, and the visitor key. */
export class LoginMethods extends UploadMethods implements LoginDatabase {
  async addToken(token: TokenRecord, signed: Signed): Promise<{ readonly kind: "done" } | Refused<"id_taken" | "signer_gone">> {
    const expires = storedExpiry(token.expires);
    const idIsFree = fragment`NOT EXISTS (SELECT 1 FROM ${tokens} WHERE ${tokens.id} = ${token.id})`;
    const made = fragment`SELECT ${token.id}, ${token.hash}, ${token.scope}, ${token.note}, ${token.createdAt}, ${expires}, ${userBehind(signed.by)} WHERE ${idIsFree} AND ${signerStands(signed)}`;
    const [inserted, , signer] = await this.driver.batch([
      insertFrom(tokens, TOKEN_COLUMNS, made),
      auditPlain(signed, "token_added", { token: token.id, scope: token.scope, note: token.note }),
      written(fragment`SELECT ${signerStands(signed)} AS stands`),
    ]);
    if (changed(inserted)) return { kind: "done" };

    return { kind: signer?.rows[0]?.stands === 1 ? "id_taken" : "signer_gone" };
  }

  async getToken(id: TokenId): Promise<TokenRecord | undefined> {
    const [found] = await this.driver.batch([tokenById(id)]);
    const row = found?.rows[0];

    return row === undefined ? undefined : tokenFromRow(row);
  }

  async listTokens(): Promise<readonly TokenRecord[]> {
    const [listed] = await readBatch(this.driver, [built(BUILD.select(TOKEN_FIELDS).from(tokens).where(NOT_REMOVED).orderBy(desc(tokens.created_at), desc(tokens.id)))]);

    return (listed?.rows ?? []).map(tokenFromRow);
  }

  async getTokenNames(ids: readonly TokenId[]): Promise<ReadonlyMap<TokenId, string>> {
    const asked = [...new Set(ids)];
    if (asked.length === 0) return new Map();

    const statements: Statement[] = [];
    for (let from = 0; from < asked.length; from += TOKENS_A_STATEMENT) statements.push(tokenNames(asked.slice(from, from + TOKENS_A_STATEMENT)));

    const found = await readBatch(this.driver, statements);
    const named = found.flatMap((some) => some.rows).map((row) => v.parse(NAMED_TOKEN, row));

    return new Map(named.map(({ id, note }) => [id, note]));
  }

  async listTokenStates(now: number, mostEnded: number): Promise<TokenStates> {
    requirePage(mostEnded);

    const live = BUILD.select(TOKEN_FIELDS).from(tokens).where(worksAt(now)).orderBy(desc(tokens.created_at), desc(tokens.id));
    // A removal is never ahead of the clock, so `end_at` up to now holds every removed token and every one that ran out. One that ended before the days kept waits for the sweep, and is told no more.
    const ended = BUILD.select(ENDED_TOKEN_FIELDS).from(tokens).where(and(lte(tokens.end_at, now), gte(tokens.end_at, now - HISTORY_KEPT_MS))).orderBy(desc(tokens.end_at), desc(tokens.id));
    const [lived, over] = await readBatch(this.driver, [built(live), built(ended.limit(mostEnded + 1))]);
    const rows = over?.rows ?? [];

    return { live: (lived?.rows ?? []).map(tokenFromRow), ended: rows.slice(0, mostEnded).map(endedTokenFromRow), more: rows.length > mostEnded };
  }

  async countUserTokens(now: number): Promise<ReadonlyMap<string, number>> {
    const [counted] = await readBatch(this.driver, [userTokenCounts(now)]);

    return new Map((counted?.rows ?? []).map((row) => v.parse(USER_TOKENS, row)).map((row) => [row.allowed_by, row.held]));
  }

  async revokeToken(id: TokenId, signed: Signed): Promise<{ readonly kind: "done"; readonly token: TokenRecord } | Refused<"not_found">> {
    // The audit entry is written only for a token that was not removed before, and the mark only when the entry was.
    const named = fragment`json_object('token', ${tokens.id}, 'scope', ${tokens.scope}, 'note', ${tokens.note})`;
    const entry = fragment`SELECT ${signed.at}, ${signed.by}, 'token_revoked', ${named} FROM ${tokens} WHERE ${tokens.id} = ${id} AND ${NOT_REMOVED}`;
    const mark = BUILD.update(tokens).set({ removed_at: signed.at, removed_by: signed.by }).where(and(eq(tokens.id, id), CHANGED));
    const [before, , marked] = await this.driver.batch([tokenById(id), insertFrom(audit, PLAIN_AUDIT_COLUMNS, entry), built(mark)]);
    const row = before?.rows[0];
    if (!changed(marked) || row === undefined) return { kind: "not_found" };

    return { kind: "done", token: tokenFromRow(row) };
  }

  async changeTokenExpiry(id: TokenId, expires: TokenExpiry, signed: SignedByPerson): Promise<{ readonly kind: "done"; readonly token: TokenRecord } | Refused<"not_found" | "signer_gone">> {
    const stands = written(fragment`SELECT ${signerStands(signed)} AS stands`);
    const [before, , , signer] = await this.driver.batch([workingToken(id, signed.at), ...tokenExpiryChanged(id, expires, signed), stands]);
    const row = before?.rows[0];
    if (row === undefined) return { kind: "not_found" };

    if (signerGone(signer)) return { kind: "signer_gone" };

    return { kind: "done", token: { ...tokenFromRow(row), expires } };
  }

  async addComputerLogin(login: PendingLogin, room: LoginRoom): Promise<{ readonly kind: "done" } | Refused<"taken">> {
    const columns = [logins.id, logins.code, logins.hash, logins.scope, logins.computer, logins.visitor, logins.created_at, logins.expires_at];
    const values = fragment`${login.id}, ${login.code}, ${login.hash}, ${login.scope}, ${login.computer}, ${login.visitor}, ${login.createdAt}, ${login.expiresAt}`;
    const [, , inserted] = await this.driver.batch([
      makeRoomOfVisitor(login, room.perVisitor - 1),
      makeRoomOfAll(login, room.all),
      insertFrom(logins, columns, fragment`SELECT ${values} WHERE ${isNewLogin(login)}`),
    ]);

    return { kind: changed(inserted) ? "done" : "taken" };
  }

  async getComputerLogin(id: LoginId): Promise<ComputerLogin | undefined> {
    const [found] = await this.driver.batch([loginsWhere(eq(logins.id, id))]);

    return loginIn(found);
  }

  async findComputerLogin(code: UserCode): Promise<ComputerLogin | undefined> {
    const [found] = await readBatch(this.driver, [loginsWhere(eq(logins.code, code))]);

    return loginIn(found);
  }

  async listWaitingComputerLogins(now: number): Promise<readonly PendingLogin[]> {
    const waiting = BUILD.select().from(logins).where(and(eq(logins.state, "pending"), gt(logins.expires_at, now))).orderBy(desc(logins.created_at), desc(logins.id));
    const [listed] = await readBatch(this.driver, [built(waiting)]);

    return (listed?.rows ?? []).map(computerLoginFromRow).filter((login) => login.state === "pending");
  }

  async decideComputerLogin(code: UserCode, decision: LoginDecision): Promise<{ readonly kind: "done"; readonly login: ComputerLogin } | Refused<"not_pending">> {
    const [updated, , after] = await this.driver.batch([...loginDecided(code, decision), loginsWhere(eq(logins.code, code))]);
    const login = loginIn(after);
    if (!changed(updated) || login === undefined) return { kind: "not_pending" };

    return { kind: "done", login };
  }

  async redeemComputerLogin(id: LoginId, token: TokenRecord): Promise<{ readonly kind: "done" } | Refused<"not_allowed">> {
    const [inserted] = await this.driver.batch(loginRedeemed(id, token));

    return { kind: changed(inserted) ? "done" : "not_allowed" };
  }

  async readSettings(): Promise<SettingValues | undefined> {
    const [read] = await this.driver.batch([READ_SETTINGS]);

    return settingsIn(read);
  }

  async readSettingsAndUpdateCheck(): Promise<SettingsAndUpdateCheck> {
    const [stored, update] = await readBatch(this.driver, [READ_SETTINGS, READ_UPDATE_CHECK]);

    return { settings: settingsIn(stored), updateCheck: updateCheckIn(update) };
  }

  async readFrame(now: number): Promise<FrameRecords> {
    const [yesterday] = daysUpTo(dayOf(now), 2);
    const [stored, domain, update, noted] = await readBatch(this.driver, [READ_SETTINGS, domainCheckAsked(), READ_UPDATE_CHECK, problemsAsked(yesterday ?? dayOf(now))]);

    return { settings: settingsIn(stored), domainCheck: domainCheckIn(domain), updateCheck: updateCheckIn(update), problems: problemsIn(noted) };
  }

  async initSettings(values: SettingValues, signed: Signed): Promise<{ readonly kind: "done" | "already_set"; readonly values: SettingValues }> {
    const checked = v.parse(SETTING_VALUES, values);
    const noneStored = fragment`NOT EXISTS (SELECT 1 FROM ${settings} WHERE ${settings.id} = 1)`;
    const [inserted, , read] = await this.driver.batch([
      insertFrom(settings, [settings.id, settings.value, settings.updated_at], fragment`SELECT 1, ${JSON.stringify(checked)}, ${signed.at} WHERE ${noneStored}`),
      auditPlain(signed, "settings_set", {}),
      READ_SETTINGS,
    ]);
    const stored = settingsIn(read);
    if (stored === undefined) throw new Error("the settings were stored and are not there to read");

    return { kind: changed(inserted) ? "done" : "already_set", values: stored };
  }

  async changeSettings(
    changes: Partial<SettingValues>,
    signed: Signed,
  ): Promise<{ readonly kind: "done" | "unchanged"; readonly values: SettingValues } | Refused<"not_set_up" | "signer_gone" | "needs_update_check" | "not_a_user">> {
    const checked = v.parse(SETTING_CHANGES, changes);
    // A change that would part a pair of settings writes nothing at all: every statement of it waits on `fits`. The rest is written only when a value differs.
    const { patched, fits } = settingsPatched(checked);
    const lands = and(eq(settings.id, 1), signerStands(signed), fits, fragment`json(${patched}) <> json(${settings.value})`);
    const update = built(BUILD.update(settings).set({ value: patched, updated_at: signed.at }).where(lands));
    // The marks of changed users and of changed rules read the settings as they still are, so they run before the change.
    const rules = rulesReplaced(checked, signed, fits);
    // So do the tokens of the users the new list leaves out, which end in the same step.
    const replaced = checked.users === undefined ? [] : [usersReplaced(checked.users, signed, fits), ...endTokensOfDropped(checked.users, signed, fits)];
    const chosen = checked.alert_users === undefined ? [] : [alertUsersReplaced(checked.alert_users, signed, fits)];
    const marks = [...replaced, ...chosen, ...(rules === undefined ? [] : [rules])];
    // The token that signs ends after the change, where the new list leaves its own user out: it stands for every statement before.
    const own = checked.users === undefined ? [] : endSignerLeftOut(signed);
    const answers = await this.driver.batch([...marks, auditOfSettings(signed, checked, lands), update, ...own, settingsAndSigner(signed)]);
    const [updated, read] = [answers[marks.length + 1], answers.at(-1)];
    const values = settingsIn(read);
    if (values === undefined) return { kind: "not_set_up" };

    if (changed(updated)) return { kind: "done", values };

    if (signerGone(read)) return { kind: "signer_gone" };

    const asked = { ...values, ...Object.fromEntries(Object.entries(checked).filter(([, value]) => value !== undefined)) };

    if (asked.auto_update && !asked.update_check) return { kind: "needs_update_check" };

    return asked.alert_users.every((login) => asked.users.includes(login)) ? { kind: "unchanged", values } : { kind: "not_a_user" };
  }

  async addLogin(login: Login, signed: Signed): Promise<{ readonly kind: "done" | "unchanged"; readonly values: SettingValues } | Refused<"not_set_up" | "signer_gone">> {
    const email = v.parse(LOGIN, login);
    const added = fragment<string>`json_insert(${settings.value}, '$.users[#]', ${email})`;
    const add = BUILD.update(settings).set({ value: added, updated_at: signed.at }).where(and(eq(settings.id, 1), signerStands(signed), fragment`NOT ${isStoredLogin(email)}`));
    const entry = auditPlain(signed, "settings_changed", { added: [email], removed: [] });
    const [updated, , , read] = await this.driver.batch([built(add), entry, usersChanged(signed.at), settingsAndSigner(signed)]);
    const values = settingsIn(read);
    if (values === undefined) return { kind: "not_set_up" };

    if (changed(updated)) return { kind: "done", values };

    return signerGone(read) ? { kind: "signer_gone" } : { kind: "unchanged", values };
  }

  async removeLogin(login: Login, signed: Signed): Promise<{ readonly kind: "done" | "unchanged"; readonly values: SettingValues } | Refused<"not_set_up" | "no_working_user" | "signer_gone">> {
    const email = v.parse(LOGIN, login);
    const place = fragment`(SELECT j.key FROM json_each(${settings.value}, '$.users') AS j WHERE j.value = ${email})`;
    // Who is no user any more gets no alert: the removed user leaves that list in the same write.
    const removed = alertUsersKept(fragment<string>`json_remove(${settings.value}, '$.users[' || ${place} || ']')`);
    // A login works when the login page is known to let it in: the signer's own email, or any login for a signer that is none.
    const keepsWorkingLogin = fragment`CASE WHEN ${isStoredLogin(signed.by)} THEN ${login} <> ${signed.by} ELSE json_array_length(${settings.value}, '$.users') > 1 END`;
    const lands = and(eq(settings.id, 1), signerStands(signed), isStoredLogin(login), keepsWorkingLogin);
    const remove = BUILD.update(settings).set({ value: removed, updated_at: signed.at }).where(lands);
    // The mark of changed users goes first, under the removal's own condition: the tokens of the removed user end right after its audit entry.
    const mark = usersChanged(signed.at, fragment`EXISTS (SELECT 1 FROM ${settings} WHERE ${lands})`);
    const entry = auditPlain(signed, "settings_changed", { added: [], removed: [email] });
    const [, updated, , , , read] = await this.driver.batch([mark, built(remove), entry, ...endTokensOfRemoved(login, signed), settingsAndSigner(signed)]);
    const values = settingsIn(read);
    if (values === undefined) return { kind: "not_set_up" };

    if (changed(updated)) return { kind: "done", values };

    if (signerGone(read)) return { kind: "signer_gone" };

    return values.users.includes(login) ? { kind: "no_working_user" } : { kind: "unchanged", values };
  }

  async readVisitorKey(): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const [read] = await readBatch(this.driver, [READ_VISITOR_KEY]);

    return visitorKeyIn(read);
  }

  async readSettingsAndKey(): Promise<SettingsAndKey> {
    const [stored, key] = await readBatch(this.driver, [READ_SETTINGS, READ_VISITOR_KEY]);

    return { settings: settingsIn(stored), key: visitorKeyIn(key) };
  }

  async ensureVisitorKey(fresh: Uint8Array, at: number): Promise<VisitorKey> {
    const text = visitorKeyToText(fresh);
    // One step whether a key is stored or not: the insert does nothing where one is, and the read after it gives the stored one.
    const noneStored = fragment`NOT EXISTS (SELECT 1 FROM ${secrets} WHERE ${secrets.name} = 'visitor_key')`;
    const first = insertFrom(secrets, [secrets.name, secrets.value, secrets.created_at], fragment`SELECT 'visitor_key', ${text}, ${at} WHERE ${noneStored}`);
    const [inserted, read] = await this.driver.batch([first, READ_VISITOR_KEY]);
    const key = visitorKeyIn(read);
    if (key === undefined) throw new Error("the visitor key was stored and is not there to read");

    return { kind: changed(inserted) ? "created" : "kept", key };
  }
}
