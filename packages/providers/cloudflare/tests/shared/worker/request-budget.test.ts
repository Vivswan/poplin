// Every thing the product does, held to a budget of database queries, of calls to the bucket, and of requests to the outside, and measured again on a bucket and a database of the person's own.
// Drift: one request asked the database 51 questions, more than the plan of the day answered, and no test knew what any request costs. A route that grows costly fails here, and a route with no budget cannot be added.
// Drift: a database reached by fetch makes an outside call of every query, which a bucket reached by fetch shares under the 50 of one invocation; a copy's request and a sweep's run sized apart passed them.
// Drift: a request to Cloudflare's API or to the website is an outside call wherever the files and the records are; a row that counted the services alone would show a repair of the login well under the 50 it spends most of.

import { reset } from "cloudflare:test";
import type { Api } from "@poplin/app/src/api/api";
import { dataRoutes } from "@poplin/app/src/console/routes";
import type { ExtractSchema } from "hono/types";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import guide from "../../../../../../docs/upkeep/cost/what-one-action-costs.md?raw";
import { CEILINGS, type Ceiling, heldTo } from "../../../src/shared/limits/budget-ceilings";
import { API_ROWS, DRY_RUN_ROWS } from "./support/budget-rows-api";
import { CONSOLE_ROWS } from "./support/budget-rows-console";
import { ENTRY_ROWS } from "./support/budget-rows-entry";
import { OWN_BUDGETS, OWN_KNOWN, OWN_LEFT_OUT } from "./support/budget-own";
import { JOBS_ROWS } from "./support/budget-rows-jobs";
import { PUBLISH_ROWS } from "./support/budget-rows-publish";
import { ACTION_COUNTS, type ActionCost, actionCosts } from "./support/budget-guide";
import { type Budget, type BudgetRow, type CostLine, costOf, type Placed, type Use } from "./support/budget-stage";

/** One row per thing the product does. */
const ROWS: readonly BudgetRow[] = [...ENTRY_ROWS, ...CONSOLE_ROWS, ...PUBLISH_ROWS, ...JOBS_ROWS, ...API_ROWS, ...DRY_RUN_ROWS];

/** What a row's name ends with when it is measured on a bucket and a database of the person's own. */
const OWN = ", on a bucket and a database of your own";

/**
 * Every row measured again on a bucket and a database of the person's own, but for the ones `OWN_LEFT_OUT` names: under the budget `OWN_BUDGETS` names where its cost differs there, else its own; known to be over a
 * ceiling only where `OWN_KNOWN` says why; and with no action of the guide, which states the costs on R2.
 */
const OWN_ROWS: readonly BudgetRow[] = ROWS.filter((row) => !(row.name in OWN_LEFT_OUT)).map((row) => ({ ...row, name: `${row.name}${OWN}`, budget: OWN_BUDGETS[row.name] ?? row.budget, known: OWN_KNOWN[row.name], guide: undefined }));

/** Every row with where it is measured: each of the table on the bucket and the database poplin made, and each again on a bucket and a database of the person's own. */
const MEASURED: readonly { readonly row: BudgetRow; readonly placed: Placed }[] = [...ROWS.map((row) => ({ row, placed: "provider" as const })), ...OWN_ROWS.map((row) => ({ row, placed: "own" as const }))];

/** The most values D1 binds to one statement. */
const MOST_BOUND = 100;

/** Every route of the API by its path and then its method, as the app declares them. One the app declares and this leaves out does not compile, nor one it does not declare. */
const API_ROUTES: { readonly [Path in keyof Routes]: { readonly [Method in keyof Routes[Path]]: true } } = {
  "/api/whoami": { $get: true },
  "/api/token": { $delete: true },
  "/api/tokens": { $get: true, $post: true },
  "/api/tokens/:token": { $delete: true },
  "/api/logins": { $post: true },
  "/api/logins/token": { $post: true },
  "/api/sites": { $get: true },
  "/api/sites/:site": { $get: true, $patch: true, $delete: true },
  "/api/sites/:site/rollback": { $post: true },
  "/api/sites/:site/new-link": { $post: true },
  "/api/sites/:site/restore": { $post: true },
  "/api/sites/:site/duplicate": { $post: true },
  "/api/uploads": { $post: true },
  "/api/uploads/:upload": { $get: true, $delete: true },
  "/api/uploads/:upload/tickets": { $post: true },
  "/api/uploads/:upload/file": { $put: true },
  "/api/uploads/:upload/finish": { $post: true },
  "/api/export/settings": { $get: true },
  "/api/export/sites": { $get: true },
  "/api/export/sites/:site": { $get: true },
  "/api/export/sites/:site/files": { $get: true },
  "/api/export/sites/:site/file": { $get: true },
  "/api/import/settings": { $post: true },
  "/api/import/sites": { $post: true },
  "/api/config": { $get: true, $patch: true },
  "/api/sessions": { $delete: true },
  "/api/audit": { $get: true },
  "/api/domain": { $get: true },
  "/api/problems": { $get: true },
  "/api/update": { $get: true, $post: true },
};

/** The heading of the guide's table of what an action costs. */
const GUIDE_HEADING = "# What one action costs";

/** A row of that table: the action, then its counts in the order of `ACTION_COUNTS`, a comma between the thousands. */
const GUIDE_ROW = /^\| ([^|]+?) +\| +([\d,]+) +\| +([\d,]+) +\| +([\d,]+) +\| +([\d,]+) +\| +([\d,]+) +\| +([\d,]+) +\|$/gm;

/** What the rows measured so far cost. */
const COSTS: CostLine[] = [];

/** Every route the app declares, by its path and then its method. */
type Routes = ExtractSchema<Api>;

/** Every route the API and the dashboard's data declare, as `METHOD path`, read from the code that answers them. */
function declaredRoutes(): string[] {
  const api = Object.entries(API_ROUTES).flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method.slice(1).toUpperCase()} ${path}`));
  const data = dataRoutes.routes.filter((route) => route.method !== "ALL").map((route) => `${route.method} /data${route.path}`);

  return [...new Set([...api, ...data])].sort();
}

/** What each row of the guide's table states an action costs at the most: the action, then its counts. A row written twice is answered twice. */
function statedInGuide(): (readonly [action: string, cost: ActionCost])[] {
  const table = guide.slice(guide.indexOf(GUIDE_HEADING)).split("\n## ")[0] ?? "";

  return Array.from(table.matchAll(GUIDE_ROW), ([, action = "", ...counts]) => {
    const cost = Object.fromEntries(ACTION_COUNTS.map((count, at) => [count, Number((counts[at] ?? "").replaceAll(",", ""))])) as ActionCost;

    return [action, cost] as const;
  });
}

/** What is spent of one ceiling, beside the limit the ceiling holds it to. */
function useOf(ceiling: keyof typeof CEILINGS, spent: number): Use {
  const declared: Ceiling = CEILINGS[ceiling];

  return { ceiling, spent, most: heldTo(declared).most, ...(declared.exact === undefined ? {} : { exact: declared.exact }) };
}

/**
 * How much of each ceiling a row spends, or may spend: the queries of one invocation, the bucket calls of one request, every call of one run, the bucket reads of one page view, the rows of a day, and the outside
 * calls of the request or the run: its requests to the outside, and on a bucket and a database of the person's own its queries and its bucket calls with them, which are its only ceiling there.
 * A removal is a call, though R2 bills none. A count of rows that is left out is of no ceiling.
 */
function usesOf(row: BudgetRow, { queries, reads, writes, deletes = 0, web = 0, read, written }: Budget, placed: Placed): Use[] {
  const stored = reads + writes + deletes;
  const outside = useOf("Outside calls, one request or one run", (placed === "own" ? queries + stored : 0) + web);
  if (placed === "own") return [outside];

  const rows = [...(read === undefined ? [] : [useOf("Rows read, of one day's", read)]), ...(written === undefined ? [] : [useOf("Rows written, of one day's", written)])];
  if (row.status === undefined) return [useOf("Database queries, one scheduled run", queries), useOf("Every call, one scheduled run", queries + stored), outside, ...rows];

  const view = row.group === "One page view of a site" ? [useOf("Bucket reads, one page view", reads)] : [];

  return [useOf("Database queries, one request", queries), useOf("Bucket calls, one request", stored), outside, ...view, ...rows];
}

/** Whether what a row spends, or may spend, is over a ceiling. */
function overCeiling(row: BudgetRow, counts: Budget, placed: Placed): boolean {
  return usesOf(row, counts, placed).some(({ spent, most }) => spent > most);
}

beforeEach(async () => {
  await reset();
});

// A row may pin what `Math.random` draws.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the budget of every request", () => {
  test.for(MEASURED)("$row.name", async ({ row, placed }, { task }) => {
    task.meta.row = row.name;
    const cost = await costOf(row, placed);
    const spent = { queries: cost.queries, reads: cost.gets + cost.heads, writes: cost.puts + cost.lists, deletes: cost.deletes, web: cost.web, read: cost.read, written: cost.written };
    const line: CostLine = { ...cost, group: row.group, name: row.name, budget: row.budget, uses: usesOf(row, spent, placed), ...(row.known === undefined ? {} : { known: row.known }), ...(row.guide === undefined ? {} : { guide: row.guide }) };
    COSTS.push(line);
    task.meta.cost = line;
    // A row that budgets no removals, or no requests to the outside, may make none.
    const most: Budget = { deletes: 0, web: 0, ...row.budget };
    const over = Object.entries(spent).filter(([what, count]) => count > (most[what as keyof typeof spent] ?? Number.POSITIVE_INFINITY));

    expect(cost.status).toBe(row.status);
    expect(over).toEqual([]);
    // The requests to the outside are pinned to the count: a transport the count missed, the website's or a redirect's, would pass an upper bound as quietly as the product passing it.
    expect(cost.web).toBe(most.web);
    expect(cost.bound).toBeLessThanOrEqual(MOST_BOUND);
  });

  // Drift: a name of a row that was renamed would leave the row measured under its own budget, marked by nothing, or measured where it should not be; a budget equal to the row's own would say a cost differs
  // where none does; a row left out and budgeted or marked at once would carry a budget nothing measures.
  test("every name the own placement's budgets, reasons, and leavings carry is a row's, every budget differs from the row's own, and no row left out is budgeted or marked", () => {
    const counts = ({ queries, reads, writes, deletes = 0, web = 0, read, written }: Budget): string => [queries, reads, writes, deletes, web, read, written].join();
    const rows = new Map(ROWS.map((row) => [row.name, row.budget]));
    const unnamed = [...Object.keys(OWN_KNOWN), ...Object.keys(OWN_LEFT_OUT)].filter((name) => !rows.has(name));
    const same = Object.entries(OWN_BUDGETS).flatMap(([name, budget]) => {
      const own = rows.get(name);

      return own === undefined || counts(own) === counts(budget) ? [name] : [];
    });
    const leftAndKept = Object.keys(OWN_LEFT_OUT).filter((name) => name in OWN_BUDGETS || name in OWN_KNOWN);

    expect([unnamed, same, leftAndKept]).toEqual([[], [], []]);
  });

  // Drift: a budget above a ceiling holds nothing, and a row marked as known to be above one stays marked after it was fixed, so the list of what is left to fix lies.
  test("no budget is over a ceiling, but for the rows marked as known to be, and each of those still measures over one", () => {
    const known = MEASURED.filter(({ row }) => row.known !== undefined).map(({ row }) => row.name);
    const budgeted = MEASURED.filter(({ row, placed }) => overCeiling(row, row.budget, placed)).map(({ row }) => row.name);
    const measured = MEASURED.filter(({ row, placed }) => {
      const cost = COSTS.find((line) => line.name === row.name);

      return cost !== undefined && overCeiling(row, { queries: cost.queries, reads: cost.gets + cost.heads, writes: cost.puts + cost.lists, deletes: cost.deletes, web: cost.web }, placed);
    }).map(({ row }) => row.name);

    expect([budgeted, measured]).toEqual([known, known]);
  });

  // Drift: a route added to the API or to the dashboard's data with no row here ships with no budget at all.
  test("every route the API and the dashboard's data declare has a row, and every row's route is one they declare", () => {
    const declared = declaredRoutes();
    const budgeted = [...new Set(ROWS.flatMap((row) => (row.route === undefined ? [] : [row.route])))].sort();

    expect(declared.length).toBeGreaterThan(0);
    expect(budgeted).toEqual(declared);
  });

  // Drift: the guide tells a person what an action costs, and nothing ties its numbers to the code: one that grew costlier would leave the page stating less than the truth.
  test("the guide's table of what one action costs names the actions measured here, and states no number below what they cost", () => {
    const rows = statedInGuide();
    const stated = new Map(rows);
    const measured = actionCosts(COSTS);
    const short = Array.from(measured, ([action, cost]) => {
      const says = stated.get(action);
      const holds = says !== undefined && says.requests === cost.requests && ACTION_COUNTS.every((count) => says[count] >= cost[count]);

      return holds ? [] : [{ action, measured: cost, guide: says }];
    }).flat();

    expect(rows.map(([action]) => action).sort()).toEqual([...measured.keys()].sort());
    expect(short).toEqual([]);
  });
});
