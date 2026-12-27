// A phone too short for what it opens: the sections' sheet and the dialog that adds a token scroll to their last control, with the way out still in sight.

import { expect } from "@playwright/test";

import { arrive, SECTIONS_BUTTON, test, toSection } from "../../visit";

/** Two small phones: one lying on its side, too short for the sections' sheet to show all it holds at once, and one upright, where the sheet fits. */
const SMALL_PHONES = [
  { width: 667, height: 390 },
  { width: 390, height: 667 },
] as const;

for (const viewport of SMALL_PHONES) {
  test.describe(`on a phone of ${viewport.width}x${viewport.height}, in the sections`, () => {
    test.use({ viewport });

    // Drift: the sheet of the sections would not scroll again, and on a screen shorter than what it holds the way out of the login would lie under its edge, out of reach; or the button that closes the sheet would scroll away with its top.
    test("the email, the last control of the sheet, can be reached and pressed, by scrolling where the sheet is too short, with the way to close the sheet still in sight", async ({ page }) => {
      await arrive(page);
      await page.getByRole("button", { name: SECTIONS_BUTTON }).click();
      const account = page.getByRole("dialog").getByRole("button", { name: /@/u });

      await account.scrollIntoViewIfNeeded();
      await expect(account).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("dialog").getByRole("button", { name: "Close", exact: true })).toBeInViewport({ ratio: 1 });
      await account.click();
      await expect(page.getByRole("menuitem", { name: "Sign out", exact: true })).toBeVisible();
    });
  });
}

test.describe("on a phone lying on its side, in the dialog that adds a token", () => {
  test.use({ viewport: SMALL_PHONES[0] });

  // Drift: the dialog would stand taller than the screen again with no way to scroll it, and Add, its last control, would lie under the edge, out of reach.
  test("Add, the last control of the dialog, can be reached and pressed, by scrolling where the dialog is too tall", async ({ page }) => {
    await arrive(page);
    await toSection(page, "Access");
    await page.getByRole("tab", { name: "Tokens", exact: true }).click();
    await page.getByRole("button", { name: "Add a token", exact: true }).click();
    const adding = page.getByRole("dialog", { name: "Add a token", exact: true });
    await adding.getByRole("textbox", { name: "Name", exact: true }).fill("build server");
    const add = adding.getByRole("button", { name: "Add", exact: true });

    await add.scrollIntoViewIfNeeded();
    await expect(add).toBeInViewport({ ratio: 1 });
    await add.click();
    await expect(page.getByRole("dialog", { name: "Token added", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Token", exact: true })).toHaveValue(/^poplin_/u);
  });
});
