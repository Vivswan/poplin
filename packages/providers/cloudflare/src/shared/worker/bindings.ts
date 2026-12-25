// The Worker's environment. The first four names are the `binding` names of wrangler.jsonc; the rest are variables set on the Worker, and four secrets.

import type { Job } from "@poplin/core/src/jobs/jobs";

/** What Cloudflare hands the Worker on every request. */
export interface Bindings {
  /** The one bucket that holds every site's files. */
  readonly SITES?: R2Bucket;

  /** The one database that holds every site's record, the tokens, the settings, and the audit log; absent for an install whose records are in a database of the person's own, which `DATABASE` names. */
  readonly DB?: D1Database;

  /** The one-minute request counts of every visitor and every site. */
  readonly MINUTE_LIMITS: RateLimit;

  /** The Workflow that runs the install's jobs. A Worker deployed without it has none, and runs each round of a job in the request that asks after it. */
  readonly JOBS?: Workflow<Job>;

  /** Where the install answers, unchecked: its domain and the public word it chose, or the account's name in its free address on an install without a domain. An install writes it; a Worker without it says it is not finished. */
  readonly ZONE: unknown;

  /** The first settings in their text form, unchecked: the users, and any other setting that does not start at its default. The Worker stores them while it has no settings, and never reads them once it has. */
  readonly FIRST_SETTINGS: unknown;

  /** The Access application in front of the dashboard and of every private site, unchecked: the team's domain and the application's audience tag. An install or a repair writes it; a Worker without it admits nobody. */
  readonly ACCESS: unknown;

  /** The id of the Cloudflare account the Worker runs in, unchecked. An install writes it beside the domain, and a repair acts on that account alone. */
  readonly ACCOUNT_ID: unknown;

  /** The Worker's own name, unchecked: the name its routes name and its variables are written under. */
  readonly WORKER_NAME: unknown;

  /** The update the running code came in with, unchecked: the upload of an update states it, and no deploy does. A Worker without it was not put in place by an update of its own. */
  readonly LAST_UPDATE?: unknown;

  /** The key poplin keeps for the Cloudflare API, unchecked: a secret of the Worker, which no deploy names and none removes. A Worker without it holds no key. */
  readonly KEPT_KEY: unknown;

  /** A second secret, kept as the first: the key that reaches the bucket poplin made from outside the Worker, unchecked. Without it the Worker takes every file itself; an own bucket holds none, its tickets issued where `STORAGE` says they go straight. */
  readonly UPLOAD_KEY: unknown;

  /** The bucket of the person's own the Worker keeps its files in, as the install wrote it; absent for an install whose files are in `SITES`. */
  readonly STORAGE?: unknown;

  /** The key that reaches that bucket, as the install wrote it: a secret, JSON with the key's id and secret. */
  readonly STORAGE_KEY?: unknown;

  /** The database of the person's own the Worker keeps its records in, as the install wrote it; absent for an install whose records are in `DB`. */
  readonly DATABASE?: unknown;

  /** The token that reaches that database, as the install wrote it: a secret, the token's text. */
  readonly DATABASE_TOKEN?: unknown;
}
