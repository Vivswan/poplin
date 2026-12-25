// The figures the cost pages state from the split of the outside's pool between a database and a bucket reached by fetch.
// Drift: a copy sizes its calls to the store from the share before it makes them, and the pages tell a person what one copies; a figure that moved while a page kept the old one would leave the page stating
// another count than the code makes.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { copiesPerCall } from "../../src/actions/sites/duplicate";
import { mostRounds } from "../../src/jobs/run-job";
import { HOST_QUERY_BUDGET, OUTSIDE_QUERY_BUDGET, OUTSIDE_STORE_BUDGET, POOL_CALLS, type QueryBudget, storeBudgetBeside } from "../../src/records/call-budget";

/** The most files a publish may hold, the cost page's largest copy. */
const MOST_FILES = 10_000;

/** The two pages that state the figures. */
const PAGES = {
  costs: fileURLToPath(new URL("../../../../docs/upkeep/cost/what-one-action-costs.md", import.meta.url)),
  limits: fileURLToPath(new URL("../../../../docs/upkeep/cost/limits.md", import.meta.url)),
} as const;

/** The files one call of a copy makes on a bucket reached by fetch beside a database: of a site of up to a thousand files, of two thousand, and of ten thousand. */
function copies(database: QueryBudget): readonly [number, number, number] {
  const share = storeBudgetBeside(OUTSIDE_STORE_BUDGET, database);

  return [copiesPerCall(1000, share), copiesPerCall(2000, share), copiesPerCall(MOST_FILES, share)];
}

describe("the outside pool's split", () => {
  test("the cost page states the files one call copies on a bucket of your own, beside each database, and a job's cap, as the code makes them", () => {
    const page = readFileSync(PAGES.costs, "utf8");
    const [host, outside] = [copies(HOST_QUERY_BUDGET), copies(OUTSIDE_QUERY_BUDGET)];
    const stated = [
      `: ${host[0]} files of a site of up to a thousand, ${host[1]} up to two thousand, ${host[2]} at ten thousand, and the job takes the rest; beside a database of your own, ${outside[0]}, ${outside[1]}, and ${outside[2]}.`,
      `poplin gives a job ${mostRounds().toLocaleString("en-US")} instances at the most`,
      `a request keeps ${OUTSIDE_QUERY_BUDGET.kept} calls for the database and ${storeBudgetBeside(OUTSIDE_STORE_BUDGET, OUTSIDE_QUERY_BUDGET).request} for the bucket`,
    ];

    expect(stated.filter((phrase) => !page.includes(phrase))).toEqual([]);
  });

  test("the limits page states the split of a request as the code makes it", () => {
    const share = storeBudgetBeside(OUTSIDE_STORE_BUDGET, OUTSIDE_QUERY_BUDGET).request;

    expect(readFileSync(PAGES.limits, "utf8")).toContain(`a request keeps ${OUTSIDE_QUERY_BUDGET.kept} of the ${POOL_CALLS.outside} for the database and ${share} for the bucket`);
  });
});
