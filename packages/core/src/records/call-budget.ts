// What one piece of work may ask of the install's two services, as each declares it from the pool its calls draw on: the database's queries, and the store's calls.
//
//   pool      whose calls draw on it                                                  the smallest host plan answers one invocation   poplin's line for the work   kept for an instance's start
//   host      a database and a bucket the host runs itself, bound to the instance     1,000 calls to its own services                 290                          10
//   outside   a database or a bucket reached by fetch, the host's API, and the web    50 requests to anything else                    40                           10
//
// A request or a run draws on both pools, each counted by itself, and two services on one pool share its line. A scheduled run shares it as it goes, by what each call so far cost;
// a request that copies splits it up front, since it sizes its calls to the store before it makes them: `storeBudgetBeside` says what the store keeps once the database's are held back.
// A copy's round makes 4 queries with its start, and a copy whole in one request 11; what a request makes past the ten a database behind fetch keeps, the rarer path of a copy given up among them, draws on the ten kept for a start.

/** The pools an install's calls draw from: `host`, the host's own services; `outside`, requests to anything else. */
export type CallPool = "host" | "outside";

/** The most calls one request or one scheduled run may make to all of a pool's services together: poplin's own line, under the smallest host plan's with `START_CALLS` beside it. */
export const POOL_CALLS: Readonly<Record<CallPool, number>> = { host: 290, outside: 40 };

/** The calls kept beside each pool's line for the start of an instance in the same invocation, which the work never counts: the schema read and the settings, a few queries, well inside it. */
export const START_CALLS = 10;

/** The budget of a database the host runs itself: 40 queries a request and a run, far under the host's thousand, with room beside it for what a change adds before anyone looks; a request keeps them all. */
export const HOST_QUERY_BUDGET: QueryBudget = { pool: "host", most: 40, kept: 40 };

/** The budget of a database reached by fetch: a request keeps 10 of the outside's 40 and a store beside it takes the rest; a run shares the 40 as it goes. */
export const OUTSIDE_QUERY_BUDGET: QueryBudget = { pool: "outside", most: POOL_CALLS.outside, kept: 10 };

/** The budget of a store the host runs itself: a copy may fill a quarter of the host's thousand a request, and a removal walks 15 pages. */
export const HOST_STORE_BUDGET: StoreBudget = { pool: "host", request: 250, removalPages: 15 };

/** The budget of a bucket reached by fetch: the outside's whole 40 a request beside a database of the host's, and a removal walks three pages, so a sweep step's five removals cost 30 and leave ten. */
export const OUTSIDE_STORE_BUDGET: StoreBudget = { pool: "outside", request: POOL_CALLS.outside, removalPages: 3 };

/** The most calls one piece of a scheduled run makes beyond the store, as the run declares it: to the database, and to the web, the host's API and the website, which draw on the outside. */
export interface CallCost {
  /** The calls to the database, a batch being one. */
  readonly database: number;

  /** The requests to the web. */
  readonly web: number;
}

/** The most queries a database may be asked in one piece of work, as its driver declares it. */
export interface QueryBudget {
  /** The pool the queries draw on. */
  readonly pool: CallPool;

  /** The most queries one request or one scheduled run may make, the start of its instance left out. */
  readonly most: number;

  /** What a request keeps of the pool for its queries when a store's share of the same pool is sized, the store taking the rest; what a request makes beyond it draws on the room beside the line. */
  readonly kept: number;
}

/** The most calls a store may be asked in one piece of work, as the store declares it. Whatever pages its calls reads its bound here, and nowhere else. */
export interface StoreBudget {
  /** The pool the calls draw on. */
  readonly pool: CallPool;

  /** The most calls one request may make to the store alone. A copy fills a request up to it, less what a database on the same pool keeps. */
  readonly request: number;

  /** The list pages one removal of a folder walks before it leaves the rest to a later request or run, at two calls a page. */
  readonly removalPages: number;
}

/**
 * The store's budget as one request may spend it beside the database: the store's own where the two draw on different pools; where they share one, its calls are what the pool's line leaves once the database's `kept` is held back.
 *
 * @returns the store's budget with its request cut to the share: 30 for a bucket reached by fetch beside a database reached by fetch, and the store's own anywhere else
 */
export function storeBudgetBeside(store: StoreBudget, database: QueryBudget): StoreBudget {
  if (store.pool !== database.pool) return store;

  return { ...store, request: Math.min(store.request, POOL_CALLS[store.pool] - database.kept) };
}
