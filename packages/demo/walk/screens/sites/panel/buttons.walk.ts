// The buttons of a site's panel, each one's whole change: who can open the site is asked about first, when it expires is a moment or a day, a site in the trash goes for good only by its label, and a copy is a private site of its own.

import { expect } from "@playwright/test";

import { arrive, leaveBy, lines, openFold, openPanel, panel, pressEscape, question, SAMPLE, said, siteName, TRASH, test, toSection } from "../../../visit";

/** The sample site that is in the trash: what the list calls it, which is its title, and its name, which its link holds. */
const TRASHED = { title: "Notes from the offsite", name: "old-notes" } as const;

/** How a moment is written: the day with two figures, and the time to the minute. */
const MOMENT = String.raw`\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}`;

// Drift: one press on Private would end a public link again with nothing asked, and a public name typed as a link ends would get that ending twice with nothing said.
test("a public site is asked about before its public link ends, Cancel leaves it public, and the question that makes a site public shows the link a typed name gets", async ({ page }) => {
  const handbook = page.getByRole("dialog", { name: SAMPLE.graphed, exact: true });
  const asks = page.getByRole("dialog", { name: `Make ${SAMPLE.graphed} public?`, exact: true });
  await arrive(page);
  await openPanel(page, SAMPLE.graphed);

  await handbook.getByRole("button", { name: "Private", exact: true }).click();
  await expect(question(page, `Make ${SAMPLE.graphed} private?`)).toContainText("Its public link stops working.");
  await leaveBy("Cancel")(page);
  await expect(handbook.getByRole("button", { name: "Public", exact: true })).toHaveAttribute("aria-pressed", "true");

  await handbook.getByRole("button", { name: "Unlisted", exact: true }).click();
  await leaveBy("Make it unlisted")(page);
  await expect(handbook.getByRole("button", { name: "Unlisted", exact: true })).toHaveAttribute("aria-pressed", "true");
  await handbook.getByRole("button", { name: "Public", exact: true }).click();
  await asks.getByRole("textbox", { name: "Public name", exact: true }).fill("handbook-page");
  await expect(asks.getByText(/handbook-page-page$/)).toBeVisible();
});

// Drift: a site could be told when to delete itself from a terminal alone, or the panel would show a span where the day it ends on is asked for;
// or a button with a word of its own would stand beside the moment again, where the pencil is that says what it changes in its hint.
test("in a site's panel, a span is shown as the moment it ends before it is saved and after, Undo takes it away again, and a day is picked in a dialog that one Escape leaves", async ({ page }) => {
  const fact = panel(page).locator("dd").filter({ has: page.getByRole("button", { name: "Change when it expires", exact: true }) });
  const change = panel(page).getByRole("button", { name: "Change when it expires", exact: true });
  await arrive(page);
  await openPanel(page, SAMPLE.site);
  await openFold(panel(page), "Details");
  await expect(fact).toHaveText("Never");
  await change.hover();
  await expect(page.locator("[data-slot=tooltip-content]")).toHaveText("Change when it expires");

  await change.click();
  await expect(page.getByRole("menuitem")).toHaveText([new RegExp(`^1 day${MOMENT}$`), new RegExp(`^7 days${MOMENT}$`), new RegExp(`^30 days${MOMENT}$`), "On a day...", "Never"]);
  await page.getByRole("menuitem", { name: /^7 days/ }).click();
  await expect(said(page, "Saved.")).toBeVisible();
  await expect(fact).toHaveText(new RegExp(`^${MOMENT}Then its link stops working, and it moves to the trash\\.$`));

  await lines(page).filter({ hasText: "Saved." }).getByRole("button", { name: "Undo", exact: true }).click();
  await expect(said(page, "Put back.")).toBeVisible();
  await expect(fact).toHaveText("Never");

  await change.click();
  await page.getByRole("menuitem", { name: "On a day...", exact: true }).click();
  const day = page.getByRole("dialog", { name: "Pick a day", exact: true });
  await expect(day.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  // The dialog is opened from inside the panel, and dims the page as every dialog does.
  await expect(page.locator('[data-slot="dialog-overlay"]')).toBeVisible();
  await day.getByRole("gridcell").getByRole("button", { disabled: false }).first().click();
  await expect(day.getByText(/^Expires \d{2} [A-Z][a-z]{2} \d{4}, 00:00$/)).toBeVisible();
  await pressEscape(page);
  await expect(day).toBeHidden();
  await expect(change).toBeFocused();
  await expect(fact).toHaveText("Never");
});

// Drift: a site in the trash could be removed for good from a terminal alone, or one press would remove it, with its title or its bare name where its label is asked for: two sites may share a name.
test("a site in the trash is deleted for good only once its label is typed, with the focus on Cancel first and back on its button after Escape; it then leaves the list with no Undo, and Activity says so", async ({ page }) => {
  const asks = question(page, `Delete ${TRASHED.title} for good?`);
  const remove = asks.getByRole("button", { name: "Delete for good", exact: true });
  await arrive(page);
  await page.goto(TRASH);
  // The way out for good is in the site's panel, which the row's own button opens.
  await page.getByRole("row").getByRole("button", { name: `Details of ${TRASHED.title}`, exact: true }).press("Enter");
  const asking = page.getByRole("dialog", { name: TRASHED.title, exact: true }).getByRole("button", { name: "Delete for good", exact: true });
  await asking.click();
  await expect(asks.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await expect(remove).toBeDisabled();
  // Escape leaves the question alone: the site's panel stays open, and the button that asked has the focus again.
  await pressEscape(page);
  await expect(asks).toBeHidden();
  await expect(asking).toBeFocused();
  await asking.click();

  // The question writes the label to type: the site's name, two dashes, and its id.
  const label = (await asks.getByText(new RegExp(`^${TRASHED.name}--[a-z0-9]+$`)).textContent()) ?? "";
  for (const short of [TRASHED.title, TRASHED.name]) {
    await asks.getByRole("textbox", { name: "Site's label", exact: true }).fill(short);
    await expect(remove).toBeDisabled();
  }
  await asks.getByRole("textbox", { name: "Site's label", exact: true }).fill(label);
  await remove.click();
  await expect(said(page, `${TRASHED.title} deleted for good.`)).toBeVisible();
  await expect(siteName(page, TRASHED.title)).toHaveCount(0);
  await expect(lines(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByLabel("Find a site", { exact: true }).filter({ visible: true })).toBeFocused();

  await toSection(page, "Activity");
  await expect(page.locator(':text-is("Deleted for good"):visible').first()).toBeVisible();
});

// Drift: a copy could only be made from a terminal; or the dashboard's copy would keep the source's access, drop a refused name, or leave no way to the new site, or be a second row of the same title.
test("a site is duplicated from its panel: a refused name stays in its field, the copy is said as done with the way to its own panel, and it is a private site of its own in the list, titled as a copy", async ({ page }) => {
  const asks = page.getByRole("dialog", { name: `Duplicate ${SAMPLE.site}?`, exact: true });
  const copy = `${SAMPLE.site} (copy)`;
  const name = asks.getByRole("textbox", { name: "Name", exact: true });
  await arrive(page);
  await openPanel(page, SAMPLE.site);
  await panel(page).getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(asks).toContainText("The copy starts private.");
  await expect(name).toHaveValue("pricing");

  await name.fill("Pricing Copy");
  await asks.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(asks.getByText(/^The name breaks the rules/)).toBeVisible();
  await expect(name).toHaveValue("Pricing Copy");

  await name.fill("pricing-copy");
  await asks.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(said(page, "Duplicated.")).toBeVisible();
  await expect(siteName(page, SAMPLE.site)).toHaveCount(1);
  await expect(siteName(page, copy)).toHaveCount(1);

  await lines(page).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(/\/sites\/pricing-copy--[0-9a-z]{12}$/);
  await expect(page.getByRole("dialog", { name: copy, exact: true }).getByRole("button", { name: "Private", exact: true })).toHaveAttribute("aria-pressed", "true");
});
