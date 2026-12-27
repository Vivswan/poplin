// The database interface over SQLite. Every statement poplin runs outside a migration step is built in a concern's folder beside this file, from the schema `schema.ts` declares, and every row leaves it as a checked value.
//
// A change is one batch: the statement that changes a row carries its own condition, and each statement after it runs only when the one before it changed a row.
// So a change and its audit entry are kept together or not at all, and nothing is decided from an earlier read.
//
// The class is a ladder, each concern's `methods.ts` a rung on the one before it, and this file the top. Bottom up: methods.ts, sites, uploads, logins, upkeep, audit, views, SqlDatabase.
// The order only groups the methods by concern: no rung calls one above or below it.

import type { Database } from "./database";
import { ViewMethods } from "./views/methods";

/** Core's database over any SQLite a driver reaches: the host's own in an install, `bun:sqlite` in the tests. */
export class SqlDatabase extends ViewMethods implements Database {}
