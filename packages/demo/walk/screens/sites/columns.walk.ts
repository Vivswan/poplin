// The columns of the Sites table by pointer and by keys: the first column keeps a width its edge can be reached at, and an arrow key moves a picked-up heading one place.
// And at 1024 px: the table fits its room with no panel open, and a column's edge, the next key stop after its grip, says the width, widens it at an arrow key, and puts it back at Enter.

import { expect, type Locator, type Page } from "@playwright/test";

import { arrive, FITS_FROM, test } from "../../visit";

/** A screen wide enough for the table with every column of its start. */
const WIDE = { width: 1440, height: 900 } as const;

/** The table of sites. */
function sites(page: Page): Locator {
  return page.getByRole("table", { name: "Sites", exact: true });
}

/** The keys of the headings, in the order they are drawn. */
async function order(page: Page): Promise<readonly string[]> {
  return sites(page)
    .locator("th[data-column]")
    .evaluateAll((headings) => headings.map((heading) => heading.getAttribute("data-column") ?? ""));
}

/** The same order with one key moved by as many places. */
function moved(keys: readonly string[], key: string, by: number): readonly string[] {
  const from = keys.indexOf(key);
  const rest = keys.filter((each) => each !== key);

  return [...rest.slice(0, from + by), key, ...rest.slice(from + by)];
}

/** Drag from the middle of a part of the page sideways by as many pixels, in steps a drag is told by. */
async function drag(page: Page, from: Locator, by: number): Promise<void> {
  const box = await from.boundingBox();
  const [x, y] = [(box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y, { steps: 4 });
  await page.mouse.move(x + by, y, { steps: 4 });
  await page.mouse.up();
}

/** Check that the Sites table is as wide as its room, and that the heading and the values of its last column end where the last tool over the table ends, with no value cut. */
async function sitesFit(page: Page): Promise<void> {
  const tool = page.getByRole("button", { name: "New site", exact: true });
  // The table is measured again once the page's fonts are in, so its widths are read until they have come to rest.
  await expect(async () => {
    const box = await tool.boundingBox();
    const toolEnd = Math.round((box?.x ?? Number.NaN) + (box?.width ?? Number.NaN));
    const widths = await page.getByRole("table", { name: "Sites", exact: true }).evaluate((table) => {
      const endOf = (part: Element | null | undefined): number =>
        part === null || part === undefined ? Number.NaN : Math.round(part.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(part).paddingRight));
      const values = [...table.querySelectorAll("tbody tr > td:last-child")];

      return {
        table: table.scrollWidth,
        room: table.closest('[data-slot="scroll-area"]')?.clientWidth,
        headEnd: endOf([...table.querySelectorAll("thead th[data-column]")].at(-1)?.firstElementChild),
        valueEnd: endOf(values[0]),
        cut: values.filter((value) => (value.firstElementChild?.scrollWidth ?? 0) > (value.firstElementChild?.clientWidth ?? 0)).length,
      };
    });

    expect(widths).toEqual({ table: widths.room, room: widths.room, headEnd: toolEnd, valueEnd: toolEnd, cut: 0 });
  }).toPass();
}

test.describe("on a wide screen, the columns of the Sites table", () => {
  test.use({ viewport: WIDE });

  // Drift: the first column went down to 48 px, one letter of each name, and its edge, which lies inside it, came to lie under the heading's own button: no drag reached it, and only the Columns menu made the column wide again.
  test("the Site column dragged as narrow as it goes keeps room for a name, and its edge is still dragged wide again", async ({ page }) => {
    await arrive(page);
    const edge = sites(page).getByRole("separator", { name: "Resize the Site column", exact: true });
    const width = async (): Promise<number> => Number(await edge.getAttribute("aria-valuenow"));

    await drag(page, edge, -900);
    await expect(edge).toHaveAttribute("aria-valuenow", "120");
    // A drag that marked the page's text leaves the edge on marked text, and WebKit on Linux then drags that text in the edge's place.
    expect(await page.evaluate(() => String(document.getSelection()))).toBe("");
    await drag(page, edge, 100);

    await expect.poll(width).toBeGreaterThanOrEqual(215);
  });

  // Drift: the headings are of many widths and stay in place while one is moved, so one arrow key carried a heading two places to the left, and none to the right.
  test("an arrow key moves a picked-up heading one place, to the left and to the right, and nowhere past the last column", async ({ page }) => {
    await arrive(page);
    const start = await order(page);
    const [, second = "", third = ""] = start;
    const grip = (key: string): Locator => sites(page).locator(`th[data-column="${key}"]`).getByRole("button", { name: /^Move the /u });
    // The library hears the arrow keys a moment after a heading is picked up: its grip says when it is.
    const pickUp = async (key: string): Promise<void> => {
      await grip(key).focus();
      await page.keyboard.press("Space");
      await expect(grip(key)).toHaveAttribute("aria-pressed", "true");
      await page.evaluate(() => new Promise((heard) => setTimeout(heard, 50)));
    };

    await pickUp(third);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    await expect.poll(() => order(page)).toEqual(moved(start, third, -1));
    const afterLeft = await order(page);

    // The heading that was second is third now: one place to the left puts the start back.
    await pickUp(second);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    await expect.poll(() => order(page)).toEqual(start);

    const last = start.at(-1) ?? "";
    await pickUp(last);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await pickUp(second);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect.poll(() => order(page)).toEqual(afterLeft);

    expect(start.length).toBeGreaterThanOrEqual(4);
  });
});

test.describe("on a screen 1024 px wide", () => {
  test.use({ viewport: FITS_FROM });

  // Drift: the table would be a few pixels wider than its room again and scroll sideways; or its last column would run on past the tools over it, to 12 px from the table's edge where they keep 24.
  test("the sites fit their room with no panel open: a link gives the end of its name, and the last column ends where the tools over the table end", async ({ page }) => {
    await arrive(page);
    await sitesFit(page);
  });
});

test.describe("on a screen 1024 px wide, at the edge of a column", () => {
  test.use({ viewport: FITS_FROM });

  // Drift: a heading's name would carry the names of its tools again; or its edge would be a strip 10 px wide that one engine leaves out of the Tab order, that says no width, and that only a mouse puts back.
  test("a heading is named by its words alone; its edge is the next stop after its grip, 24 px wide, says the column's width, widens it at an arrow key, and puts it back at Enter", async ({ page }) => {
    await arrive(page);
    await sitesFit(page);
    const heading = page.getByRole("table", { name: "Sites", exact: true }).getByRole("columnheader", { name: "Who can open it", exact: true });
    const edge = heading.getByRole("separator", { name: "Resize the Who can open it column", exact: true });
    const drawn = async (): Promise<string> => String(Math.round((await heading.boundingBox())?.width ?? Number.NaN));
    const before = await drawn();

    await heading.getByRole("button", { name: "Move the Who can open it column", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(edge).toBeFocused();
    expect((await edge.boundingBox())?.width).toBe(24);
    await expect(edge).toHaveAttribute("aria-valuenow", before);

    await page.keyboard.press("ArrowRight");
    await expect(edge).toHaveAttribute("aria-valuenow", String(Number(before) + 16));
    expect(await drawn()).toBe(String(Number(before) + 16));

    await page.keyboard.press("Enter");
    await expect(edge).toHaveAttribute("aria-valuenow", before);
    await sitesFit(page);

    // An edge reaches 12 px into the headings at both its sides: no button there may lose a press at either of its ends to it.
    const lost = await page.getByRole("table", { name: "Sites", exact: true }).evaluate((table) =>
      [...table.querySelectorAll("thead button")].flatMap((button) => {
        const box = button.getBoundingClientRect();
        const ends = [box.left + 1, box.right - 1].filter((x) => document.elementFromPoint(x, box.top + box.height / 2)?.role === "separator");

        return ends.length === 0 ? [] : [button.getAttribute("aria-label") ?? button.textContent];
      }),
    );
    expect(lost).toEqual([]);
  });
});
