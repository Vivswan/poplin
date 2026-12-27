// The button of the look on a phone: each press moves on from System to Light, to Dark, and to System again, which follows the device as it changes.

import { expect, type Locator } from "@playwright/test";

import { arrive, PHONE, test } from "../../visit";

test.describe("on a phone, at the button of the look", () => {
  test.use({ viewport: PHONE, colorScheme: "light" });

  // Drift: the look would have no way back to the device's again, the button would not say which look is chosen, or the system's look would be read once and stand still while the device changes.
  test("each press moves on from System to Light, to Dark, and to System again, which follows the device as it changes", async ({ page }) => {
    await arrive(page);
    const root = page.locator("html");
    const button = (look: string): Locator => page.getByRole("button", { name: `Theme: ${look}`, exact: true });

    await button("System").click();
    await button("Light").click();
    await expect(button("Dark")).toBeVisible();
    await expect(root).toHaveClass(/(^| )dark( |$)/);
    await page.emulateMedia({ colorScheme: "dark" });

    await button("Dark").click();
    await expect(button("System")).toBeVisible();
    await expect(root).toHaveClass(/(^| )dark( |$)/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(root).toHaveClass(/(^| )light( |$)/);
  });
});
