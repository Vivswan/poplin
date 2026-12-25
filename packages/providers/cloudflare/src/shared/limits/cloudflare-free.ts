// What the free plans of Workers, D1, and R2 allow, each number beside the page of Cloudflare's it is read from: the budget's ceilings, the dashboard's warnings, the load report, and the live probe read them here.
//
// A free limit no setting moves, and the fixed budget of core's that stays inside it:
//
//   budget in core                                                                              free limit
//   one removal of a folder's files: 30 calls to the store                                      Workers: 1,000 subrequests to Cloudflare's own services an invocation, R2 among them
//   one request or run on a database or a bucket of one's own: 40 calls to the outside          Workers: 50 subrequests to anything else an invocation, Cloudflare's API among them
//
// This module imports nothing: the load report reads it, and vitest's config loads that report outside the Workers runtime, where a module of core's with its extensionless imports does not resolve.

/** Cloudflare's page of what a Worker may do on each plan. */
const WORKERS_LIMITS = "https://developers.cloudflare.com/workers/platform/limits/";

/** Cloudflare's page of what a D1 database may do on each plan. */
const D1_LIMITS = "https://developers.cloudflare.com/d1/platform/limits/";

/** Cloudflare's page of what D1 reads and writes for free. */
const D1_PRICING = "https://developers.cloudflare.com/d1/platform/pricing/";

/** Cloudflare's page of what R2 stores and takes for free. */
const R2_PRICING = "https://developers.cloudflare.com/r2/pricing/";

/** The calls one invocation makes to Cloudflare's own services on the Free plan: the Workers page's subrequests to internal services, and the figure D1's page gives its queries, which it counts among them. */
const SERVICE_CALLS_AN_INVOCATION = 1_000;

/** What the free plans of Workers, D1, and R2 allow, each number beside the page of Cloudflare's it is read from. */
export const CLOUDFLARE_FREE = {
  /** Workers: the requests of a day. */
  requestsADay: { most: 100_000, page: `${WORKERS_LIMITS}#daily-requests` },

  /** Workers: the subrequests one invocation makes to Cloudflare's own services, D1 and R2 among them. */
  serviceCallsAnInvocation: { most: SERVICE_CALLS_AN_INVOCATION, page: `${WORKERS_LIMITS}#subrequests` },

  /** Workers: the subrequests one invocation makes to anything but Cloudflare's own services: a database or a bucket of one's own, Cloudflare's API, and the project's website. */
  outsideCallsAnInvocation: { most: 50, page: `${WORKERS_LIMITS}#subrequests` },

  /** D1: the queries of one invocation, a batch being one. D1 counts them among the subrequests to Cloudflare's services, and its page states that figure. */
  queriesAnInvocation: { most: SERVICE_CALLS_AN_INVOCATION, page: D1_LIMITS },

  /** D1: the rows read in a day. */
  rowsReadADay: { most: 5_000_000, page: D1_PRICING },

  /** D1: the rows written in a day. */
  rowsWrittenADay: { most: 100_000, page: D1_PRICING },

  /** R2: the bytes stored through a whole month, which Cloudflare counts as 10 GB-months. */
  storedBytes: { most: 10_000_000_000, page: R2_PRICING },

  /** R2: the Class A operations of a month: every file stored and every listing is one. */
  writesAMonth: { most: 1_000_000, page: R2_PRICING },

  /** R2: the Class B operations of a month: every read of a file, and every look at one, is one. */
  readsAMonth: { most: 10_000_000, page: R2_PRICING },
} as const satisfies Record<string, PlanLimit>;

/** One number a free plan of Cloudflare's allows. */
export interface PlanLimit {
  /** The most the plan allows. */
  readonly most: number;

  /** The address of the page of Cloudflare's that states it. */
  readonly page: string;
}
