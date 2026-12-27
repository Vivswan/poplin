// Everything poplin keeps in its database, as the operations the rest of the code asks for. No SQL and no row leaves this interface.
//
// Every change names who made it and when, and writes its audit entry in the same atomic step: both are kept, or neither.
//
// An implementation keeps these rules itself, whatever it stores records in: a site always holds its live version, no two sites share a folder,
// and no site's public name is any site's id. The cases every implementation runs are in `tests/database/support/database-contract.ts`.
//
// The operations are declared one concern a folder, in each folder's `database.ts`; this file holds what every concern shares and joins them.

import type { Login } from "../auth/logins";
import type { TokenId } from "../auth/tokens";
import type { QueryBudget } from "../records/call-budget";
import type { Site } from "../records/site";
import type { AuditDatabase } from "./audit/database";
import type { LoginDatabase } from "./logins/database";
import type { SiteDatabase } from "./sites/database";
import type { UpkeepDatabase } from "./upkeep/database";
import type { UploadDatabase } from "./uploads/database";
import type { ViewDatabase } from "./views/database";

/**
 * Who makes a change and when, in milliseconds since the epoch.
 *
 * `as` says what signs: a `token`, a `person` who came in by email, the `first_login` that is the email of an install nobody has logged in to and is no stored login yet, the `sweeper` that is the install's own scheduled work,
 * or a `repair` made from outside the install with a key of its provider, by nobody who is a login.
 * A token and a person change the settings, the users, and the tokens only while they stand: see `changeSettings` and `addToken`.
 */
export type Signed = { readonly at: number } & ({ readonly as: "token"; readonly by: TokenId } | { readonly as: "person" | "first_login" | "sweeper" | "repair"; readonly by: Login });

/** The change was made; `site` is the site after it. */
export interface Done {
  readonly kind: "done";
  readonly site: Site;
}

/** The site already was as asked: nothing was written, no audit entry either. */
export interface Unchanged {
  readonly kind: "unchanged";
  readonly site: Site;
}

/** The change was refused for `kind`: nothing was written, no audit entry either. */
export interface Refused<Reason extends string> {
  readonly kind: Reason;
}

/** The one doorway to stored sites, tokens, pending logins, settings, the visitor key, the audit log, and the request counts of the last year. */
export interface Database extends SiteDatabase, UploadDatabase, LoginDatabase, UpkeepDatabase, AuditDatabase, ViewDatabase {
  /** The most queries one request or one scheduled run may make, and the pool they draw on, as the driver declares them. */
  readonly budget: QueryBudget;
}
