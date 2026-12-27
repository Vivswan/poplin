// How a site's panel closes and where the focus goes: a press beside it, a focus that reaches a control under it, Escape, Back, and Close, on a wide screen and on a phone.

import { expect, type Locator, type Page } from "@playwright/test";

import { arrive, FITS_FROM, lines, onPage, openFold, openPanel, PHONE, panel, pressEscape, SAMPLE, test, VIEWPORTS } from "../../../visit";

/** Press a place of the page beside an open panel that holds no control: the blank under the table's last row, a heading of the table beside its words, the band over the screen, or the blank under the sections. */
async function pressBeside(page: Page, beside: "under the last row" | "on a heading of the table" | "on the band over the screen" | "on the blank of the sections"): Promise<void> {
  const list = onPage(page, "region", { name: "Sites", exact: true });
  if (beside === "under the last row") {
    const room = await list.boundingBox();
    const last = await onPage(list, "row").last().boundingBox();
    if (room === null || last === null) throw new Error("the list is out of sight");
    // The control: there is blank under the last row.
    expect(room.y + room.height - (last.y + last.height)).toBeGreaterThan(40);

    return page.mouse.click(room.x + 120, room.y + room.height - 20);
  }
  if (beside === "on a heading of the table") return onPage(list, "columnheader").first().click({ position: { x: 8, y: 6 } });
  if (beside === "on the band over the screen") return page.locator("header").first().click({ position: { x: 12, y: 4 } });

  const sections = await onPage(page, "navigation", { name: "Sections", exact: true }).boundingBox();
  if (sections === null) throw new Error("the sections are out of sight");

  return page.mouse.click(sections.x + sections.width / 2, sections.y + sections.height + 80);
}

test.describe("on a screen 1440 px wide, beside a site's panel", () => {
  test.use({ viewport: VIEWPORTS[0] });

  // Drift: the panel would stay open again after a press on the blank under the rows, where the list takes the focus before the press ends, or on a heading of the table.
  for (const beside of ["under the last row", "on a heading of the table", "on the band over the screen", "on the blank of the sections"] as const) {
    test(`a press ${beside} closes the panel and leaves the focus on the row's button`, async ({ page }) => {
      await arrive(page);
      await openPanel(page, SAMPLE.site);
      await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeFocused();

      await pressBeside(page, beside);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("button", { name: `Details of ${SAMPLE.site}`, exact: true })).toBeFocused();
    });
  }
});

test.describe("on a screen 1440 px wide, under a site's panel", () => {
  test.use({ viewport: VIEWPORTS[0] });

  // Drift: an open panel would take a column's room from the table again, which was then laid out anew at every open and close; or a press beside the panel would leave it open; or a press on another row would only close it.
  test("the table keeps its width under the panel, a press on another row moves the panel to that site, and a press beside the panel closes it", async ({ page }) => {
    await arrive(page);
    const table = onPage(page, "table", { name: "Sites", exact: true });
    const width = async (): Promise<number> => Math.round((await table.boundingBox())?.width ?? Number.NaN);
    const without = await width();

    await openPanel(page, SAMPLE.site);
    await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeVisible();
    expect(await width()).toBe(without);

    await openPanel(page, SAMPLE.graphed);
    await expect(page.getByRole("dialog", { name: SAMPLE.graphed, exact: true })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);

    await onPage(page, "searchbox", { name: "Find a site", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await width()).toBe(without);
  });

  // Drift: Escape would leave the focus in the search again after the panel was told to stay once, at a press on another row or on a result's button: the library gives no focus back after a close it was refused.
  test("the focus is back on the row of the site whose panel Escape closed, after the panel moved from another row, came back by the browser's Back, and after Undo was pressed", async ({ page }) => {
    await arrive(page);
    const row = (name: string): Locator => page.getByRole("row").getByRole("button", { name: `Details of ${name}`, exact: true });
    const moved = page.getByRole("dialog", { name: SAMPLE.graphed, exact: true });

    await openPanel(page, SAMPLE.site);
    await openPanel(page, SAMPLE.graphed);
    await moved.getByRole("heading", { name: SAMPLE.graphed, exact: true }).click();
    await pressEscape(page);
    await expect(row(SAMPLE.graphed)).toBeFocused();

    // The panel that Back brings up again was opened by no press: its site's row still takes the focus, not the row pressed last.
    await openPanel(page, SAMPLE.site);
    await openPanel(page, SAMPLE.graphed);
    await page.goBack();
    await panel(page).getByRole("heading", { name: SAMPLE.site, exact: true }).click();
    await pressEscape(page);
    await expect(row(SAMPLE.site)).toBeFocused();

    await openPanel(page, SAMPLE.site);
    await openFold(panel(page), "Details");
    await panel(page).getByRole("switch", { name: "Allow embedding", exact: true }).click();
    await lines(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(lines(page).filter({ hasText: "Put back." })).toBeVisible();
    await panel(page).getByRole("heading", { name: SAMPLE.site, exact: true }).click();
    await pressEscape(page);
    await expect(row(SAMPLE.site)).toBeFocused();
  });

  // Drift: a site's panel would open from the table at a press on the row alone again, with no control a key or a reader finds: a row with the focus has no role and no name.
  test("each site's row starts with a button named for the site, which opens the panel at Enter and takes the focus back", async ({ page }) => {
    await arrive(page);
    const details = page.getByRole("row").getByRole("button", { name: `Details of ${SAMPLE.site}`, exact: true });

    await details.press("Enter");
    await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeFocused();
    await pressEscape(page);
    await expect(details).toBeFocused();
  });

  // Drift: the focus would go under the panel and out of sight again: the end of each row lies under the panel, and a row's controls keep the panel open.
  test("a focus that reaches a row's control under the panel closes the panel and stays there; one on a row's control beside the panel keeps it open", async ({ page }) => {
    await arrive(page);
    const beside = onPage(page, "button", { name: `Details of ${SAMPLE.graphed}`, exact: true });
    const under = onPage(onPage(page, "row").filter({ has: beside }), "button", { name: /^Open the site /u });

    await openPanel(page, SAMPLE.site);
    await beside.focus();
    await expect(panel(page)).toBeVisible();

    await under.focus();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(under).toBeFocused();
  });
});

test.describe("on a screen 1440 px wide, at a press on the open site's row", () => {
  test.use({ viewport: VIEWPORTS[0] });

  // Drift: a press on a row would leave the focus on the area the table scrolls in, where the next key starts at no row; or the panel, closed as the button goes down, would open again as it comes up.
  test("a press on the row of the open site, held as long as a hand holds it, closes the panel and leaves the focus on the row's button", async ({ page }) => {
    await arrive(page);
    const row = onPage(page, "row").filter({ has: onPage(page, "button", { name: `Details of ${SAMPLE.site}`, exact: true }) });

    await openPanel(page, SAMPLE.site);
    await expect(panel(page)).toBeVisible();
    await row.getByText(/^(Private|Unlisted|Public)$/).click({ delay: 150 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row.getByRole("button", { name: `Details of ${SAMPLE.site}`, exact: true })).toBeFocused();
  });
});

test.describe("on a screen 1440 px wide, where a site's panel lies over more than rows", () => {
  test.use({ viewport: VIEWPORTS[0] });

  // Drift: the focus would go under the panel again on a control that is in no row: the panel lies over the last heading of the table and the end of its tools as well.
  test("a focus that leaves the first row for a heading under the panel, or reaches a tool of the list under it, closes the panel and stays there", async ({ page }) => {
    await arrive(page);
    const first = onPage(onPage(page, "row"), "button", { name: /^Details of / }).first();
    const tool = onPage(page, "button", { name: "Columns", exact: true });

    await openPanel(page, SAMPLE.site);
    await first.focus();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("columnheader").last().locator(":focus")).toHaveCount(1);

    await openPanel(page, SAMPLE.site);
    await tool.focus();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(tool).toBeFocused();
  });
});

test.describe("on a phone, after a site's panel", () => {
  test.use({ viewport: PHONE });

  // Drift: the focus would land in the search again: the row's button is out of sight under the panel, and a button that eases its changes is still out of sight at the moment the closed panel gives the focus back.
  test("the focus is back on the row's button that opened the panel, closed with Escape and with Close", async ({ page }) => {
    await arrive(page);
    const details = page.getByRole("button", { name: `Details of ${SAMPLE.site}`, exact: true });
    const heading = panel(page).getByRole("heading", { name: SAMPLE.site, exact: true });

    // A person closes the panel after the list under it has left sight, which is when its button can no longer take the focus.
    await details.press("Enter");
    await expect(heading).toBeFocused();
    await expect(details).toBeHidden();
    await pressEscape(page);
    await expect(details).toBeFocused();

    await details.press("Enter");
    await expect(heading).toBeFocused();
    await expect(details).toBeHidden();
    await panel(page).getByRole("button", { name: "Close: back to sites", exact: true }).click();
    await expect(details).toBeFocused();
  });
});

for (const size of [PHONE, FITS_FROM]) {
  test.describe(`on a screen ${size.width} px wide, with a site's panel open`, () => {
    test.use({ viewport: size });

    // Drift: a press beside the panel would leave it open again on a screen narrower than the widest: Close and Escape alone closed it.
    test("a press on the band over the screen closes the panel and leaves the focus on the row's button", async ({ page }) => {
      await arrive(page);
      await openPanel(page, SAMPLE.site);
      await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeFocused();

      await pressBeside(page, "on the band over the screen");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("button", { name: `Details of ${SAMPLE.site}`, exact: true })).toBeFocused();
    });
  });
}
