// The lists of the dashboard beside one another: each says how many rows a search finds, and the Sites table alone has headings to move and edges to resize.

import { expect } from "@playwright/test";

import { arrive, SAMPLE, test, toSection } from "../../visit";

// Drift: a search or a filter would change a list's rows with nothing said to a screen reader again; or a second search that finds as many rows would be said in the same words, which is not said at all.
test("a list says how many rows it shows, and that it shows none, each time it is searched", async ({ page }) => {
  await arrive(page);
  const sites = page.locator('section[aria-label="Sites"] output');
  const findSite = page.getByRole("searchbox", { name: "Find a site", exact: true });
  await expect(sites).toHaveText(/^\d+ sites( on this page)?$/u);
  await findSite.fill("zzzz");
  await expect(sites).toHaveText('No sites match "zzzz"');
  // Two searches that each find one site are said apart: the line names what was searched for.
  await findSite.fill(SAMPLE.site);
  await expect(sites).toHaveText(`1 site, "${SAMPLE.site}"`);
  await findSite.fill(SAMPLE.graphed);
  await expect(sites).toHaveText(`1 site, "${SAMPLE.graphed}"`);

  await toSection(page, "Activity");
  const log = page.locator('section[aria-label="Activity"] output');
  await expect(log).toHaveText(/^\d+ entries( on this page)?$/u);
  await page.getByRole("searchbox", { name: "Find activity by a site's title or name", exact: true }).fill("zzzz");
  await expect(log).toHaveText('No activity for "zzzz"');
});

// Drift: a list other than the sites would let its columns be dragged and resized again, which only the table of the sites does.
test("only the table of the sites has headings to move and edges to resize: every other table stands as it is", async ({ page }) => {
  const tools = (name: string): Promise<number[]> =>
    Promise.all([
      page.getByRole("table", { name, exact: true }).getByRole("separator").count(),
      page.getByRole("table", { name, exact: true }).getByRole("button", { name: /^Move the /u }).count(),
    ]);
  await arrive(page);
  await expect(page.getByRole("table", { name: "Sites", exact: true }).getByRole("separator").first()).toBeAttached();
  const found: Record<string, number[]> = { Sites: await tools("Sites") };

  for (const [section, table] of [
    ["Activity", "Activity"],
    ["Usage", "Usage"],
    ["Access", "Users"],
    ["Domain", "Pieces"],
  ] as const) {
    await toSection(page, section);
    await expect(page.getByRole("table", { name: table, exact: true }).getByRole("columnheader").first()).toBeVisible();
    found[table] = await tools(table);
  }

  expect({ ...found, Sites: found.Sites?.map((count) => count > 0) }).toEqual({ Sites: [true, true], Activity: [0, 0], Usage: [0, 0], Users: [0, 0], Pieces: [0, 0] });
});
