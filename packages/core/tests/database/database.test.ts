// The slices of `Database` and the rungs of `SqlDatabase` are one ladder: each slice declares exactly the members its own rung adds over the rung below.
// A rung's `implements <Slice>` catches a member declared in an earlier slice than its rung, not one declared in a later slice, since the higher rung inherits it.
// The keys below pin both directions, under `tsc`: the type error names the member that sits in the wrong slice.

import { expect, test } from "bun:test";

import type { AuditDatabase } from "../../src/database/audit/database";
import type { AuditMethods } from "../../src/database/audit/methods";
import type { Database } from "../../src/database/database";
import type { LoginDatabase } from "../../src/database/logins/database";
import type { LoginMethods } from "../../src/database/logins/methods";
import type { Methods } from "../../src/database/methods";
import type { SiteDatabase } from "../../src/database/sites/database";
import type { SiteMethods } from "../../src/database/sites/methods";
import type { SqlDatabase } from "../../src/database/sql-database";
import type { UpkeepDatabase } from "../../src/database/upkeep/database";
import type { UpkeepMethods } from "../../src/database/upkeep/methods";
import type { UploadDatabase } from "../../src/database/uploads/database";
import type { UploadMethods } from "../../src/database/uploads/methods";
import type { ViewDatabase } from "../../src/database/views/database";
import type { ViewMethods } from "../../src/database/views/methods";

/** `true` when two sets of keys are the same, else the keys in one set and not the other. */
type SameKeys<A extends PropertyKey, B extends PropertyKey> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : Exclude<A, B> | Exclude<B, A>;

/** The public members a rung declares itself: its keys less the keys of the rung below. */
type Added<Rung, Below> = Exclude<keyof Rung, keyof Below>;

test("each slice declares exactly the members its own rung adds, so a member put in a later slice than its rung is a type error", () => {
  const sites: SameKeys<Added<SiteMethods, Methods>, keyof SiteDatabase> = true;
  const uploads: SameKeys<Added<UploadMethods, SiteMethods>, keyof UploadDatabase> = true;
  const logins: SameKeys<Added<LoginMethods, UploadMethods>, keyof LoginDatabase> = true;
  const upkeep: SameKeys<Added<UpkeepMethods, LoginMethods>, keyof UpkeepDatabase> = true;
  const audit: SameKeys<Added<AuditMethods, UpkeepMethods>, keyof AuditDatabase> = true;
  const views: SameKeys<Added<ViewMethods, AuditMethods>, keyof ViewDatabase> = true;
  const base: SameKeys<keyof Methods, "budget"> = true;
  const whole: SameKeys<keyof SqlDatabase, keyof Database> = true;

  expect([sites, uploads, logins, upkeep, audit, views, base, whole]).toEqual([true, true, true, true, true, true, true, true]);
});
