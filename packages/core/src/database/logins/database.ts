// The logins' part of the database: the tokens, the logins of a computer, the settings with the users they name, and the visitor key.
// The slice of `Database` that `methods.ts` beside this file implements, with the records its calls take and give; `../database.ts` joins the slices.

import type { ComputerLogin, LoginId, PendingLogin, UserCode } from "../../auth/computer-logins";
import type { Login } from "../../auth/logins";
import type { EndedToken, TokenExpiry, TokenId, TokenRecord } from "../../auth/tokens";
import type { RememberedCheck } from "../../records/domain-check";
import type { Problem } from "../../records/problem";
import type { SettingValues } from "../../records/settings";
import type { UpdateCheck } from "../../records/update";
import type { Refused, Signed } from "../database";

/** The signature of a person in a browser, for a change no token may make. */
export type SignedByPerson = Signed & { readonly as: "person" };

/** The visitor key and whether this call stored it. `kept` is a key that was already there, which is the one to use. */
export interface VisitorKey {
  readonly kind: "created" | "kept";
  readonly key: Uint8Array<ArrayBuffer>;
}

/** The settings and the bytes of the visitor key as one read gave them; each is `undefined` before it was stored. */
export interface SettingsAndKey {
  readonly settings: SettingValues | undefined;
  readonly key: Uint8Array<ArrayBuffer> | undefined;
}

/** The settings and the last asking for a newer version as one read gave them; each is `undefined` where its own read gives that. */
export interface SettingsAndUpdateCheck {
  readonly settings: SettingValues | undefined;
  readonly updateCheck: UpdateCheck | undefined;
}

/** What the frame around every screen of the dashboard is drawn from, as one read gave it; each is `undefined` where its own read gives that. `problems` are those of the UTC day of the reading and of the day before, the one last seen first. */
export interface FrameRecords {
  readonly settings: SettingValues | undefined;
  readonly domainCheck: RememberedCheck | undefined;
  readonly updateCheck: UpdateCheck | undefined;
  readonly problems: readonly Problem[];
}

/** How many logins may wait at one moment. */
export interface LoginRoom {
  /** The most waiting logins of one visitor. */
  readonly perVisitor: number;

  /** The most waiting logins of all visitors together. */
  readonly all: number;
}

/** What an admin decides about a pending login, and when: `by` is the admin, whose email signs the audit entry, and `at` the clock in milliseconds since the epoch, since a login that ran out by then is not decided. */
export type LoginDecision = { readonly by: Login; readonly at: number } & (
  | { readonly state: "denied" }
  | {
      /** The decision, allowed, with what the login gets below. */
      readonly state: "allowed";

      /** Whether the computer becomes a publisher whatever it asked to be. Left out, it becomes what it asked: a decision never gives more. */
      readonly asPublisher?: boolean;

      /** When the token the computer collects runs out. */
      readonly tokenExpires: TokenExpiry;
    }
);

/** The tokens at a moment: the ones that work, and the newest that ended. */
export interface TokenStates {
  /** Every token that works, the newest first, and of tokens made at one moment the one with the greater id. */
  readonly live: readonly TokenRecord[];

  /** The tokens that were removed or ran out, the one that ended last first. */
  readonly ended: readonly EndedToken[];

  /** Whether more tokens ended than `ended` holds. */
  readonly more: boolean;
}

/** The logins' part of `Database`, as `logins/methods.ts` implements it. */
export interface LoginDatabase {
  /**
   * Store the record of a new token. The user behind it is `signed.by`, or for a token that signs, the user behind that token.
   *
   * @returns `signer_gone` for a signer who no longer stands: a token that was removed or whose user is no user any more, or a person whose email is no login any more, as when that user was removed while the request waited
   */
  addToken(token: TokenRecord, signed: Signed): Promise<{ readonly kind: "done" } | Refused<"id_taken" | "signer_gone">>;

  /** The record of the token with this id. A removed token has none, so it proves nothing. */
  getToken(id: TokenId): Promise<TokenRecord | undefined>;

  /** The record of every token that was not removed, the newest first, and of tokens made at one moment the one with the greater id. */
  listTokens(): Promise<readonly TokenRecord[]>;

  /**
   * The note of each of these ids' tokens that has one, read in one step however many ids there are: a removed token and one that ran out keep theirs. An id that is no token's, and a token with no note, are left out.
   *
   * @param ids - the tokens to name; each is read once
   */
  getTokenNames(ids: readonly TokenId[]): Promise<ReadonlyMap<TokenId, string>>;

  /**
   * The tokens that work at a moment and the newest that ended in the 90 days before it, in one read. Every token is in exactly one of the two, or among the ended ones left out.
   *
   * @param now - a token that runs out at this moment has ended
   * @param mostEnded - how many ended tokens are told, from 1 to 100; one row more is read
   * @throws {RangeError} `mostEnded` is not a whole number from 1 to 100
   */
  listTokenStates(now: number, mostEnded: number): Promise<TokenStates>;

  /**
   * How many tokens that work at a moment each user is behind: the tokens that end when that user is removed. A user behind none is left out.
   *
   * @param now - a token that runs out at this moment works no more
   */
  countUserTokens(now: number): Promise<ReadonlyMap<string, number>>;

  /** Mark a token as removed at `signed.at` by `signed.by`, so it proves nothing from then on. Its row is kept. `not_found` for one that was removed already. */
  revokeToken(id: TokenId, signed: Signed): Promise<{ readonly kind: "done"; readonly token: TokenRecord } | Refused<"not_found">>;

  /**
   * Set when a token that works at `signed.at` runs out, with one `token_expiry_changed` audit entry: the token, its scope and note, and the expiry `from` before and `to` after, each a moment or `null` for never.
   * A token that was removed or has run out is ended for good, and is left as it ended. One that already runs out at `expires` is left as it is, with no entry, and is answered as done.
   *
   * @param expires - when the token runs out from now on; whether the moment has passed is the caller's to check
   * @param signed - the person who changes it: a token signs no change of an expiry
   * @returns the token as it is now; `not_found` for a token that does not work; `signer_gone` for a signer who no longer stands, as `addToken` has it
   */
  changeTokenExpiry(id: TokenId, expires: TokenExpiry, signed: SignedByPerson): Promise<{ readonly kind: "done"; readonly token: TokenRecord } | Refused<"not_found" | "signer_gone">>;

  /**
   * Store a pending login, and make room for it among the logins that wait: the pending ones that have not run out at its `createdAt`. It writes no audit entry: a pending login grants nothing.
   *
   * Its visitor keeps the newest `room.perVisitor` of their waiting logins, this one among them. Once `room.all` logins wait, the oldest one of the visitor with the most gives way. A decided login is never removed here.
   *
   * @returns `taken` when its id or its code is already a login's; no login gave way then
   */
  addComputerLogin(login: PendingLogin, room: LoginRoom): Promise<{ readonly kind: "done" } | Refused<"taken">>;

  /** The login whose secret has this id, whatever its state and whether or not it ran out. */
  getComputerLogin(id: LoginId): Promise<ComputerLogin | undefined>;

  /** The login a person sees under this code, whatever its state and whether or not it ran out. */
  findComputerLogin(code: UserCode): Promise<ComputerLogin | undefined>;

  /** Every login that waits at a moment, pending and not run out, the newest first, and of logins begun at one moment the one with the greater id. */
  listWaitingComputerLogins(now: number): Promise<readonly PendingLogin[]>;

  /**
   * Allow or deny the login under a code, only while it is pending and has not run out. It writes one `login_allowed` or `login_denied` audit entry, which holds the scope and the computer's name and nothing of the secret.
   *
   * A login allowed as a publisher is stored with that scope, so its token and its audit entry are a publisher's. An allowed login keeps when its token runs out.
   *
   * @returns the login after the decision, or `not_pending` for a code of no login and for a login that was decided or ran out
   */
  decideComputerLogin(code: UserCode, decision: LoginDecision): Promise<{ readonly kind: "done"; readonly login: ComputerLogin } | Refused<"not_pending">>;

  /**
   * Turn an allowed login into its token, in one step: the token's record is stored with a `token_added` audit entry signed by the admin who allowed the login, and the login is removed.
   *
   * Of calls made at the same moment one is done, so a login gives one token.
   *
   * @param token - a new token's record, of the login's scope and of the expiry the login keeps, made at the clock's time
   * @returns `not_allowed` for a login that is pending, denied, gone, run out at the token's `createdAt`, of another scope or expiry than the token, of an expiry that has come by then, or allowed by somebody who is no user any more
   */
  redeemComputerLogin(id: LoginId, token: TokenRecord): Promise<{ readonly kind: "done" } | Refused<"not_allowed">>;

  /** The install's settings, `undefined` before setup stored them. */
  readSettings(): Promise<SettingValues | undefined>;

  /**
   * Read the settings and the last asking for a newer version together, in one step: what the notice of a newer release is made from.
   *
   * @returns each as its own read gives it
   */
  readSettingsAndUpdateCheck(): Promise<SettingsAndUpdateCheck>;

  /**
   * Read what the dashboard's frame is drawn from, in one step: the settings, the kept run of the domain, the last asking for a newer version, and the problems of two days.
   *
   * @param now - the moment of the reading: the problems are those of its UTC day and of the day before, which hold every moment of the last 24 hours
   * @returns each as its own read gives it
   */
  readFrame(now: number): Promise<FrameRecords>;

  /**
   * Store the settings of a new install.
   *
   * @returns `already_set` with the settings already there, which are left as they are
   * @throws {Error} a value breaks its rule
   */
  initSettings(values: SettingValues, signed: Signed): Promise<{ readonly kind: "done" | "already_set"; readonly values: SettingValues }>;

  /**
   * Change some settings. Each given key is replaced; every other key stays as it is, even when another change lands at the same moment. A change that leaves every value as it is writes nothing.
   *
   * The `settings_changed` audit entry holds the values the change sets, and beside new users the emails they add and the ones they leave out, as `added` and `removed`.
   * Logins that add or drop a user, or that put another user first, are remembered, in the same step, as changed users by an install that keeps a check of its domain. The same users in another order behind the same first one are not.
   * New `alert_users` that differ are remembered so too. New users given without them take whoever they drop out of that list in the same step: no email stored there is ever one that is no user.
   * @returns `signer_gone` for a signer who no longer stands: a token that was removed or whose user is no user any more, or a person whose email is no login any more, as when that user was removed while the request waited; it writes nothing.
   *   `needs_update_check` for a change that would leave `auto_update` on with `update_check` off, and `not_a_user` for one whose `alert_users` name an email that is no user: both read in the same step, and nothing is written
   * @throws {Error} a value breaks its rule
   */
  changeSettings(
    changes: Partial<SettingValues>,
    signed: Signed,
  ): Promise<{ readonly kind: "done" | "unchanged"; readonly values: SettingValues } | Refused<"not_set_up" | "signer_gone" | "needs_update_check" | "not_a_user">>;

  /**
   * Let one more email log in. It is one step that reads no list first: of users added and removed at the same moment, each change lands. It writes one `settings_changed` audit entry, which names the email as `added`.
   * An install that keeps a check of its domain remembers, in the same step, that the users changed: one more row written.
   *
   * @returns `unchanged` for an email that already is a login, and `signer_gone` as `changeSettings` answers it; neither writes anything
   * @throws {Error} the login is no email in its normal form
   */
  addLogin(login: Login, signed: Signed): Promise<{ readonly kind: "done" | "unchanged"; readonly values: SettingValues } | Refused<"not_set_up" | "signer_gone">>;

  /**
   * Stop one email from logging in, in the same one step, and only while a login that works stays: the signer's own email when it is a login, and any login at all when the signer is none.
   *
   * It writes one `settings_changed` audit entry, which names the email as `removed`, and an install that keeps a check of its domain remembers that the users changed. The email leaves `alert_users` in the same step.
   *
   * @returns `unchanged` for an email that is no user, `no_working_user` for the signer's own email or the last user there is, and `signer_gone` as `changeSettings` answers it; none writes anything
   * @throws {Error} the login is no email in its normal form
   */
  removeLogin(login: Login, signed: Signed): Promise<{ readonly kind: "done" | "unchanged"; readonly values: SettingValues } | Refused<"not_set_up" | "no_working_user" | "signer_gone">>;

  /** The bytes of the key the visitor limits are made from, `undefined` before one was stored. Only this and `readSettingsAndKey` return them. */
  readVisitorKey(): Promise<Uint8Array<ArrayBuffer> | undefined>;

  /**
   * Read the settings and the visitor key together, in one step: what a request is checked against.
   *
   * @returns each as its own read gives it, `undefined` before it was stored
   */
  readSettingsAndKey(): Promise<SettingsAndKey>;

  /**
   * Store the visitor key when the install has none. Of callers starting at the same moment one stores its key and every other gets that key back.
   *
   * @param fresh - at least 32 newly drawn random bytes, used only when no key is stored
   * @param at - the clock, in milliseconds since the epoch
   * @throws {RangeError} `fresh` is under 32 bytes
   */
  ensureVisitorKey(fresh: Uint8Array, at: number): Promise<VisitorKey>;
}
