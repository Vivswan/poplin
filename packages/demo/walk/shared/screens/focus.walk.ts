// Where the focus is: on the title of a screen that follows another, where the next key is of use after a change, and the ring a site's row draws when a key reaches it.

import { expect } from "@playwright/test";

import { addPerson, arrive, asksPublicName, cancelDialog, editDialog, lines, openFold, openPanel, PHONE, panel, pressEscape, SAMPLE, screenHeading, TYPED_EMAIL, test, toSection, VIEWPORTS } from "../../visit";

// Drift: a move to another screen would leave the focus on the page itself again, where no key reaches anything and nothing is said; or every screen's tab would be named alike.
test("a screen that follows another one gives its title the focus and names the tab, on a wide screen and from a phone's sections; the first Tab stop leads past the sections", async ({ page }) => {
  await arrive(page);
  for (const size of [VIEWPORTS[0], PHONE]) {
    await page.setViewportSize(size);
    // Settings is left out: while a newer release is out its link leads to the row of the version, where the start of the update takes the focus.
    for (const screen of ["Activity", "Access", "Sites"]) {
      await toSection(page, screen);
      await expect(screenHeading(page, screen)).toBeFocused();
      await expect(page).toHaveTitle(`${screen} - poplin`);
    }
  }

  // One engine says a page is loaded before its frame is drawn: a Tab pressed by then finds no control.
  const skip = page.getByRole("button", { name: "Skip to the content", exact: true });
  await page.reload();
  await expect(skip).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(screenHeading(page, "Sites")).toBeFocused();
});

// Drift: a change would leave the focus on the page itself again, where no key reaches anything: the control that held it is gone once the change is done.
test("after a change the focus is where the next key is of use: the panel's heading, also after Undo, the refused field, the button that adds a user, another page's first row, the button of one site's mark, a reset setting's field", async ({ page }) => {
  await arrive(page);
  await openPanel(page, SAMPLE.site);
  await openFold(panel(page), "Versions");
  await panel(page).getByRole("button", { name: /^Make live: version \d+$/u }).first().click();
  await expect(page.getByText(/is live now/)).toBeVisible();
  await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeFocused();

  // The button of a result leaves with its result.
  await lines(page).filter({ hasText: /is live now/ }).getByRole("button", { name: "Undo", exact: true }).click();
  await expect(lines(page).filter({ hasText: /is live now/ })).toHaveCount(1);
  await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeFocused();

  await panel(page).getByRole("button", { name: "Edit", exact: true }).click();
  const name = editDialog(page).getByRole("textbox", { name: "Name", exact: true });
  await name.fill("a");
  await editDialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await cancelDialog(page);

  // A question with a field gives the focus back to the control that asked it: on the row behind the panel, the next Escape would close the panel.
  await expect(panel(page).getByRole("button", { name: "Edit", exact: true })).toBeFocused();
  await panel(page).getByRole("button", { name: "Public", exact: true }).press("Enter");
  await expect(asksPublicName(page)).toBeVisible();
  await pressEscape(page);
  await expect(panel(page).getByRole("button", { name: "Public", exact: true })).toBeFocused();

  // A dialog opened by a key starts at its first field, and Tab walks its controls in the order they stand: the role, the expiry, the command's Copy, Cancel. Add is off until a name is typed, so Tab passes it. One Escape closes the dialog.
  await toSection(page, "Access");
  await page.getByRole("tab", { name: "Tokens", exact: true }).click();
  await page.getByRole("button", { name: "Add a token", exact: true }).press("Enter");
  const adding = page.getByRole("dialog", { name: "Add a token", exact: true });
  await expect(adding.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  for (const control of ["Publisher", "Change when it expires", "Copy the command", "Cancel"]) {
    await page.keyboard.press("Tab");
    await expect(adding.getByRole("button", { name: control, exact: true })).toBeFocused();
  }
  await pressEscape(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await toSection(page, "Access");
  await page.getByRole("button", { name: "Add a user", exact: true }).click();
  await addPerson(page).getByRole("textbox", { name: "Email", exact: true }).fill(TYPED_EMAIL);
  await addPerson(page).getByRole("button", { name: "Add a user", exact: true }).click();
  await expect(addPerson(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Add a user", exact: true })).toBeFocused();

  // The way to another page is off on the page it led to, and the row's button that narrows the log leaves once it is narrowed.
  const log = page.getByRole("region", { name: "Activity", exact: true });
  await toSection(page, "Activity");
  await log.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(log.getByRole("button", { name: "First page", exact: true })).toBeEnabled();
  await expect(log.locator("tbody > tr").first()).toBeFocused();
  await log.getByRole("button", { name: /^Only /u }).first().click();
  await expect(log.getByRole("button", { name: "Show every site", exact: true })).toBeFocused();

  // Reset leaves once the default is back.
  const perDay = page.getByRole("textbox", { name: "Requests per day", exact: true });
  await toSection(page, "Settings");
  await perDay.fill("1234");
  await page.locator("#setting-requests_per_day").getByRole("button", { name: "Reset Requests per day", exact: true }).click();
  await expect(perDay).toBeFocused();
});

// Drift: a row reached by a key would show the pointer's tint alone again: a class that turns a row's outline off also turns off the one asked for with the focus, and a ring of the row's own lies under the cells that stay in place.
test("a site's row that takes the focus from a key draws a ring on all four sides, by its cells", async ({ page }) => {
  await arrive(page);
  const row = page.getByRole("table", { name: "Sites", exact: true }).locator("tbody > tr").first();
  // A key before the focus is what tells the engine to show it. The row's own button takes the focus, and the row draws the ring for it.
  await page.keyboard.press("Tab");
  await row.getByRole("button", { name: /^Details of /u }).focus();

  const edges = await row.evaluate((focused) => [...focused.children].map((cell) => getComputedStyle(cell).boxShadow.split("inset").length - 1));
  expect({ first: edges.at(0), between: [...new Set(edges.slice(1, -1))], last: edges.at(-1) }).toEqual({ first: 3, between: [2], last: 3 });
});
