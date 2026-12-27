// The buttons of a question on a phone: the filled one is the upper one, also where not doing it leads.

import { expect, type Locator } from "@playwright/test";

import { arrive, leaveBy, openPanel, PHONE, panel, SAMPLE, test, toSection } from "../../visit";

/** The mark of a filled button among the classes the UI library draws it with. */
const FILLED = /(^| )bg-primary( |$)/;

test.describe("on a phone, in a question", () => {
  test.use({ viewport: PHONE });

  // Drift: a question that leads with not doing it would draw its filled button under the other one again, where every other question has it on top.
  test("the filled button is the upper one, also where not doing it leads", async ({ page }) => {
    await arrive(page);
    const upper = async (): Promise<Locator> => {
      const buttons = page.getByRole("alertdialog").getByRole("button");
      await expect(buttons).toHaveCount(2);
      const [first, second] = await Promise.all([buttons.first().boundingBox(), buttons.last().boundingBox()]);

      return (first?.y ?? Number.NaN) < (second?.y ?? Number.NaN) ? buttons.first() : buttons.last();
    };

    await openPanel(page, SAMPLE.site);
    await panel(page).getByRole("button", { name: "New link", exact: true }).click();
    await expect(await upper()).toHaveText("Make a new link");
    await expect(await upper()).toHaveClass(FILLED);
    await leaveBy("Cancel")(page);

    await toSection(page, "Settings");
    await page.getByRole("textbox", { name: "Keep deleted sites", exact: true }).fill("9");
    await toSection(page, "Sites");
    await expect(await upper()).toHaveText("Stay");
    await expect(await upper()).toHaveClass(FILLED);
  });
});
