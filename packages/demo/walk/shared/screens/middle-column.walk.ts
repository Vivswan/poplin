// The widest screen: the settings, both tabs of Access, and the domain stand in the middle, and the bar that saves the settings ends where they end.

import { expect, type Locator } from "@playwright/test";

import { arrive, domainLine, rows, test, toSection } from "../../visit";

test.describe("on a screen 1920 px wide", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  // Drift: on a wide screen the settings, the users, the tokens, or the pieces of the domain would stretch from edge to edge again, or stand at the left beside an empty right half; or the bar that saves the settings would end at another edge than they do.
  test("the settings, both tabs of Access, and the domain stand in the middle, and the words and buttons of the bar that saves the settings end where they end", async ({ page, browserName }) => {
    await arrive(page);
    // The room at the two sides of a column inside the box it stands in, without that box's own edges, padding, and scrollbar.
    const room = (column: Locator): Promise<{ readonly left: number; readonly right: number }> =>
      column.evaluate((at) => {
        const around = at.parentElement as HTMLElement;
        const [look, box] = [getComputedStyle(around), at.getBoundingClientRect()];
        const start = around.getBoundingClientRect().left + around.clientLeft;

        return {
          left: Math.round(box.left - start - Number.parseFloat(look.paddingLeft)),
          right: Math.round(start + around.clientWidth - Number.parseFloat(look.paddingRight) - box.right),
        };
      });
    const column = page.locator("[data-slot='middle-column']");
    const ways: readonly (readonly [string, () => Promise<void>, Locator])[] = [
      ["Users", () => toSection(page, "Access"), rows(page, true, "Users")],
      ["Tokens", () => page.getByRole("tab", { name: "Tokens", exact: true }).click(), rows(page, true, "Tokens")],
      ["Domain", () => toSection(page, "Domain"), domainLine(page, "1 to repair")],
      ["Settings", () => toSection(page, "Settings"), page.getByRole("heading", { name: "New sites", exact: true })],
    ];
    for (const [name, open, shown] of ways) {
      await open();
      await expect(shown).toBeVisible();
      const { left, right } = await room(column.first());

      expect.soft(Math.abs(left - right), name).toBeLessThanOrEqual(1);
      // The control: a column as wide as its room would have equal margins too.
      expect.soft(left, name).toBeGreaterThan(100);
    }

    await page.getByRole("switch", { name: "Show in search engines", exact: true }).click();
    const bar = page.getByRole("region", { name: "Unsaved changes", exact: true });
    await expect(bar).toBeVisible();
    expect(await room(bar.locator(column))).toEqual(await room(column.first()));

    // A scrollbar that takes room narrows the box the settings scroll in: the bar under it keeps the same room. One engine can be told to draw such a scrollbar from the page's start.
    if (browserName !== "chromium") return;

    await page.addInitScript(() => {
      const wide = Object.assign(document.createElement("style"), { textContent: "::-webkit-scrollbar { width: 17px; }" });
      document.addEventListener("DOMContentLoaded", () => document.head.append(wide));
    });
    await page.reload();
    await page.getByRole("switch", { name: "Show in search engines", exact: true }).click();
    await expect(bar).toBeVisible();
    // The control: the scrollbar does take room from the box of the settings.
    expect(await column.first().evaluate((at) => (at.parentElement?.offsetWidth ?? 0) - (at.parentElement?.clientWidth ?? 0))).toBeGreaterThan(0);
    expect(await room(bar.locator(column))).toEqual(await room(column.first()));
  });
});
