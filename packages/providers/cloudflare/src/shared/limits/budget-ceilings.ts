// The ceilings of the free-plan budget: what an action is counted by, the limit of Cloudflare's free plan it falls under, and the line poplin draws under that limit.
//
//   counted                                Cloudflare counts it as
//   the database queries of a request      D1: the queries of one invocation, which it counts among the Worker's subrequests to Cloudflare's own services
//   the database queries of a run          the same
//   the bucket calls of a request          Workers: the subrequests of one invocation to Cloudflare's own services
//   the bucket reads of a page view        the same
//   every call of a run                    the same, for its database queries and its bucket calls together
//   the outside calls of a request or a run   Workers: the subrequests of one invocation to anything but Cloudflare's own services: its requests to Cloudflare's API and the website, and on a database or a bucket of one's own their calls too
//   the rows read, the rows written        D1: the rows of a day
//
// The budget test holds every action under them (tests/shared/worker/request-budget.test.ts), and the job's report shows both limits of each (scripts/free-plan-budget.ts).

import { MOST_STORE_CALLS } from "@poplin/app/src/sites/serve";
import { HOST_QUERY_BUDGET, HOST_STORE_BUDGET, POOL_CALLS, START_CALLS } from "@poplin/core/src/records/call-budget";

import { CLOUDFLARE_FREE, type PlanLimit } from "./cloudflare-free";

/** The most calls one scheduled run may budget: the host's pool, with the start of its instance. */
const MOST_RUN_CALLS = POOL_CALLS.host + START_CALLS;

/** Every ceiling, by the name the report shows it under; poplin's own lines are core's budgets. */
export const CEILINGS = {
  "Database queries, one request": { cloudflare: CLOUDFLARE_FREE.queriesAnInvocation, own: HOST_QUERY_BUDGET.most },
  "Database queries, one scheduled run": { cloudflare: CLOUDFLARE_FREE.queriesAnInvocation, own: HOST_QUERY_BUDGET.most },
  "Bucket calls, one request": { cloudflare: CLOUDFLARE_FREE.serviceCallsAnInvocation, own: HOST_STORE_BUDGET.request },
  "Bucket reads, one page view": { cloudflare: CLOUDFLARE_FREE.serviceCallsAnInvocation, own: MOST_STORE_CALLS, exact: true },
  "Every call, one scheduled run": { cloudflare: CLOUDFLARE_FREE.serviceCallsAnInvocation, own: MOST_RUN_CALLS },
  "Outside calls, one request or one run": { cloudflare: CLOUDFLARE_FREE.outsideCallsAnInvocation, own: POOL_CALLS.outside },
  "Rows read, of one day's": { cloudflare: CLOUDFLARE_FREE.rowsReadADay },
  "Rows written, of one day's": { cloudflare: CLOUDFLARE_FREE.rowsWrittenADay },
} as const satisfies Record<string, Ceiling>;

/** One ceiling of the budget. */
export interface Ceiling {
  /** What Cloudflare's free plan allows. */
  readonly cloudflare: PlanLimit;

  /** The line poplin draws under that; left out where it draws none, and Cloudflare's limit is the ceiling. */
  readonly own?: number;

  /** Set for a line an action may spend in full by design: at its most it is near no ceiling, and over it is broken like any other. */
  readonly exact?: true;
}

/** The limit a ceiling holds an action to, and whose it is: poplin's own line where it draws one, else Cloudflare's limit. */
export function heldTo({ cloudflare, own }: Ceiling): { readonly most: number; readonly whose: "poplin's own" | "Cloudflare's" } {
  return own === undefined ? { most: cloudflare.most, whose: "Cloudflare's" } : { most: own, whose: "poplin's own" };
}
