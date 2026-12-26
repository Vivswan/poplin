// The Usage screen in a browser: that the table fits its room, where the icons at a row's end stand, what a day's line is called, the lines of the host's own figures, and where the numbers of a phone's list end, and where the list of Compare sites ends.
// And the names of the graph's lines on a phone, the block read by its name with one site compared, the order of the list that picks the sites, what went wrong listed as problems, and Enter in that list.

import { expect, type Locator, type Page } from "@playwright/test";

import { arrive, FIRST_LOAD_MS, ownClipboard, PHONE, rows, SAMPLE, said, screenHeading, test, tickSite, toSection, VIEWPORTS } from "../../visit";

/** The screens the walk is taken on: the widest, and the narrowest the table fits. */
const SCREENS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
] as const;

/** The two installs of the demo, by how each is reached, with the kinds of icon a row of its table ends in: the sample install shows the host's own figures, and the one that holds nothing keeps no key, so its own lines lead to the host's pages. */
const INSTALLS = [
  { name: "the install with the host's figures", empty: false, kinds: ["host", "setting"] },
  { name: "the install without a key", empty: true, kinds: ["host", "host setting", "setting"] },
] as const;

/** Two texts for the list of Compare sites: one that finds some of the sample sites, which still fill the list's room on a wide screen and on a phone, and one that finds a single site. */
const [SOME_SITES, ONE_SITE] = ["e", "pricing"];

/** Three days in milliseconds: further than any time zone is from UTC. */
const THREE_DAYS_MS = 259_200_000;

/** The key the browser keeps the choice of the graph under: its days, and its sites by the titles they were picked with. */
const VISITS_CHOICE_KEY = "poplin.usage.visits";

/** A site's title too long for two names of the graph's lines to share a row of a phone. */
const LONG_TITLE = "Field notes of the northern team, part";

/** Open the Usage screen of the sample install by its section, or of the install that holds nothing by its address. */
async function openUsage(page: Page, empty: boolean): Promise<void> {
  if (empty) {
    await page.goto("./empty/usage");
    await expect(screenHeading(page, "Usage")).toBeVisible({ timeout: FIRST_LOAD_MS });

    return;
  }

  await arrive(page);
  await page.getByRole("navigation", { name: "Sections", exact: true }).getByRole("link", { name: /^Usage/u }).click();
  await expect(screenHeading(page, "Usage")).toBeVisible();
}

/** How much wider than its room the Usage table is, in pixels, and the values of it that lost their end. */
function fit(page: Page): Promise<{ over: number; cut: string[] }> {
  return page.getByRole("table", { name: "Usage", exact: true }).evaluate((drawn) => {
    const room = drawn.closest('[data-slot="scroll-area-viewport"]');
    const cut = [...drawn.querySelectorAll<HTMLElement>("tbody .truncate")].filter((value) => value.scrollWidth > value.clientWidth).map((value) => value.textContent ?? "");

    return { over: (room?.scrollWidth ?? 0) - (room?.clientWidth ?? -1), cut };
  });
}

/** Tick every site in the list that picks the sites of the graph, and close the list. */
async function pickEverySite(page: Page): Promise<void> {
  await page.getByRole("combobox", { name: "Compare sites", exact: true }).click();
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await page.keyboard.press("Escape");
}

/** Of the names of the graph's lines: how many there are, how many are whole in their room (a room that scrolls on its own, or else the list itself), and on how many rows those stand. */
async function wholeNames(names: Locator): Promise<{ readonly all: number; readonly whole: number; readonly rows: number }> {
  return names.evaluate((list) => {
    const room = (list.closest("[data-slot='scroll-area']") ?? list).getBoundingClientRect();
    const whole = [...list.children].map((name) => name.getBoundingClientRect()).filter((name) => name.top >= room.top - 1 && name.bottom <= room.bottom + 1);

    return { all: list.children.length, whole: whole.length, rows: new Set(whole.map((name) => Math.round(name.top))).size };
  });
}

// Drift: the table would keep the widths it measured with its bars after the window is made too narrow for them, and scroll sideways in a room a fresh load fits.
test("a window made narrower, from 1440 px to 1024 px, still holds the whole Usage table, and its bars are gone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openUsage(page, false);
  const bars = page.getByRole("table", { name: "Usage", exact: true }).getByRole("progressbar");
  await expect(bars.first()).toBeVisible();
  // The control: the wide table is measured for good, with its fonts in, before the window changes. A measuring still to come would fit the narrow table whatever the resize did.
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => fit(page)).toEqual({ over: 0, cut: [] });

  await page.setViewportSize({ width: 1024, height: 768 });

  await expect(bars).toHaveCount(0);
  await expect.poll(() => fit(page)).toEqual({ over: 0, cut: [] });
});

for (const size of SCREENS) {
  test.describe(`on a screen ${size.width} px wide, in the Usage table`, () => {
    test.use({ viewport: size });

    for (const install of INSTALLS) {
      // Drift: the two kinds of icon would stand in a column each again, so a row with one of them ends short of the row with the other, and the icons read as indented against each other.
      test(`in ${install.name}, the last icon of every row ends at one right edge, and a row with both has the host's page before the setting`, async ({ page }) => {
        await openUsage(page, install.empty);
        const table = page.getByRole("table", { name: "Usage", exact: true });
        await expect(table.getByRole("row").nth(1)).toBeVisible();

        const rows = await table.locator("tbody tr").evaluateAll((all) =>
          all
            .map((row) => [...row.querySelectorAll("td:last-child a")].map((icon) => ({ name: icon.getAttribute("aria-label") ?? "", box: icon.getBoundingClientRect() })))
            .filter((icons) => icons.length > 0)
            .map((icons) => ({ kinds: icons.map((icon) => (icon.name.startsWith("Change the limit") ? "setting" : "host")), end: icons.at(-1)?.box.right, sizes: icons.map((icon) => `${icon.box.width}x${icon.box.height}`) })),
        );
        // The control: every kind of row the install has is there.
        expect([...new Set(rows.map((row) => row.kinds.join(" ")))].sort()).toEqual([...install.kinds]);
        expect({ ends: new Set(rows.map((row) => row.end)).size, sizes: new Set(rows.flatMap((row) => row.sizes)).size }).toEqual({ ends: 1, sizes: 1 });
      });

      // Drift: the columns would need more than the room of the narrowest screen again, so the table scrolls sideways inside itself and "Near the limit" loses its end.
      test(`in ${install.name}, the table is as wide as its room and no value is cut`, async ({ page }) => {
        await openUsage(page, install.empty);
        const table = page.getByRole("table", { name: "Usage", exact: true });
        await expect(table.getByRole("row").nth(1)).toBeVisible();

        // The control: the sample install has a line near its limit, whose words are the widest of their column.
        expect((await table.getByText("Near the limit", { exact: true }).count()) > 0).toBe(!install.empty);
        // The table measures its columns again once its fonts are in: the reading is taken until it holds.
        await expect.poll(() => fit(page)).toEqual({ over: 0, cut: [] });
      });
    }
  });
}

// Drift: a day's number is of a UTC day; called "today" on a reader's other date, it reads as the number of a day it is not of.
// A name with a day in it is the longest there is: held to the width of any other column, it would lose its end on a screen with room to spare.
test("with the reader's clock three days on, a day's line names the UTC day of its number in place of today, and every name is whole", async ({ page }) => {
  await page.clock.setFixedTime(Date.now() + THREE_DAYS_MS);
  await openUsage(page, false);
  const names = page.getByRole("table", { name: "Usage", exact: true }).locator("tbody td:first-child");
  await expect(names.first()).toBeVisible();

  const days = (await names.allTextContents()).filter((name) => name.startsWith("Requests") || name.startsWith("Database rows"));
  expect(days.map((name) => name.replace(/\d{2} [A-Z][a-z]{2}/u, "DD Mon"))).toEqual([
    "Requests on DD Mon UTC",
    "Requests stopped by a limit on DD Mon UTC",
    "Database rows read on DD Mon UTC",
    "Database rows written on DD Mon UTC",
  ]);
  // The table measures its columns again once its fonts are in: the reading is taken until it holds.
  await expect.poll(() => names.locator(".truncate").evaluateAll((all) => all.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent))).toEqual([]);
});

test.describe("on a phone, in the list of Usage", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // Drift: a line's limit would stand beside its number again, so each number ends where its own limit starts, and the numbers of the list end at as many edges as the limits have lengths.
  test("every number ends at one right edge, and every limit ends under it", async ({ page }) => {
    await arrive(page);
    await toSection(page, "Usage");
    const lines = page.getByRole("list", { name: "Usage", exact: true }).getByRole("listitem");
    await expect(lines.first()).toBeVisible();

    // Of every line: where its number ends, where its limit ends, and the limit's words.
    const ends = await lines.evaluateAll((all) =>
      all.map((line) => {
        const [used, limit] = [line.children[0]?.children[1], line.children[1]?.children[0]];

        return { used: Math.round(used?.getBoundingClientRect().right ?? 0), limit: Math.round(limit?.getBoundingClientRect().right ?? -1), words: limit?.textContent ?? "" };
      }),
    );
    // The control: what is measured as a limit reads as one, and the limits are of more than one length.
    expect([ends.every((line) => /^(of .+|No limit)$/u.test(line.words)), new Set(ends.map((line) => line.words.length)).size > 1]).toEqual([true, true]);
    expect([...new Set(ends.flatMap((line) => [line.used, line.limit]))]).toHaveLength(1);
  });
});

for (const screen of [SCREENS[0], { width: 390, height: 844 }]) {
  test.describe(`on a screen ${screen.width} px wide, the opened list of Compare sites`, () => {
    test.use({ viewport: screen });

    // Drift: the list would be as high as the library makes it, which is no whole number of lines, so its last site is cut through its letters; or, ending on a whole line with no bar, it would show nothing of the sites under it.
    test("ends on a whole line, with a bar beside it that is as long as the share of the sites in sight, and none once all are in sight", async ({ page }) => {
      await arrive(page);
      await toSection(page, "Usage");
      await page.getByRole("combobox", { name: "Compare sites", exact: true }).click();
      const list = page.getByRole("listbox", { name: "Sites", exact: true });
      const room = page.locator('[data-slot="scroll-area"]').filter({ has: list });
      const bar = room.locator('[data-slot="scroll-area-scrollbar"]');
      await expect(list.getByRole("option").first()).toBeVisible();

      // An opened list grows into place under a scale: the sizes read are those of its layout, which the scale leaves alone.
      const read = (): Promise<{ room: number; whole: number; lines: number; thumb: number }> =>
        list.evaluate((drawn) => {
          const scrolled = drawn.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
          const line = drawn.querySelector<HTMLElement>('[role="option"]')?.offsetHeight ?? 0;
          const edges = Number.parseFloat(getComputedStyle(drawn).paddingTop) + Number.parseFloat(getComputedStyle(drawn).paddingBottom);
          const [room, whole] = [scrolled?.clientHeight ?? 0, scrolled?.scrollHeight ?? 0];

          return { room, whole, lines: (room - edges) / line, thumb: scrolled?.parentElement?.querySelector<HTMLElement>('[data-slot="scroll-area-thumb"]')?.offsetHeight ?? 0 };
        });
      // How far the bar is from what the list calls for: as long as the share of the list in sight, to 3 px, and not drawn at all for a list that is in sight whole.
      const off = async (): Promise<number> => {
        const { room, whole, thumb } = await read();

        return whole > room ? Math.max(Math.abs(thumb - (room * room) / whole) - 3, 0) : thumb;
      };
      await expect.poll(async () => (await read()).whole > (await read()).room).toBe(true);
      const all = await read();

      expect([all.lines > 1, Math.round(all.lines * 100) / 100]).toEqual([true, Math.round(all.lines)]);
      await expect(bar).toBeVisible();
      await expect.poll(off).toBe(0);

      // A text that finds fewer sites, which still fill the room: the room keeps its height, so the bar has only the list to follow.
      const before = await list.getByRole("option").count();
      await page.getByRole("combobox", { name: "Find a site", exact: true }).fill(SOME_SITES);
      await expect(list.getByRole("option")).not.toHaveCount(before);
      await expect.poll(off).toBe(0);
      const some = await read();

      expect([some.room, some.whole < all.whole]).toEqual([all.room, true]);

      await page.getByRole("combobox", { name: "Find a site", exact: true }).fill(ONE_SITE);
      await expect(list.getByRole("option")).toHaveCount(1);
      await expect(bar).toBeHidden();
    });
  });
}

test.describe("for a reader in UTC, whose date is the day of the numbers", () => {
  test.use({ timezoneId: "UTC" });

  // Drift: the sample install would show the install's own lines alone again, so nobody who looks at the demo sees a line of the host's figures; or a slow day would be written as a limit passed while no request was stopped,
  // or shown by a sign alone that says nothing until a pointer rests on it.
  test("the sample install shows the host's own figures: how far behind they run, the size of the database, the jobs, and Slow beside a sign on a processing time above its limit", async ({ page }) => {
    await openUsage(page, false);
    const table = page.getByRole("table", { name: "Usage", exact: true });
    await expect(table.getByRole("row").nth(1)).toBeVisible();
    const cells = await table.locator("tbody tr").evaluateAll((all) => all.map((row) => [...row.querySelectorAll("td")].slice(0, 3).map((cell) => cell.textContent ?? "")));
    const shown = cells.filter(([name]) => ["Database size", "Account database size", "Requests stopped by a limit today", "Processing time, slowest 1 in 100, today", "Background job rounds running now"].includes(name ?? ""));
    const sign = table.getByRole("button", { name: /Requests are stopped/u });

    await expect(page.getByText(/own figures, as of .+\. They run about 10 minutes behind\. "Account" lines count the whole account, not only poplin\.$/u)).toBeVisible();
    expect(shown).toEqual([
      ["Database size", "1.4 MB", "500 MB"],
      ["Account database size", "at most 2.3 MB", "5 GB"],
      ["Requests stopped by a limit today", "0", "No limit"],
      ["Processing time, slowest 1 in 100, today", "12.4 ms", "10 ms"],
      ["Background job rounds running now", "1", "100"],
    ]);
    await sign.hover();
    await expect(page.locator("[data-slot=tooltip-content]")).toHaveText("Requests are stopped only when the provider says so: see Requests stopped by a limit.");
    await expect(table.getByRole("row", { name: /^Processing time/u }).getByText("Slow", { exact: true })).toBeVisible();
    await expect(table.getByRole("row", { name: /^Processing time/u }).getByText(/the limit/u)).toHaveCount(0);
  });
});

test.describe("on a phone, on Usage", () => {
  test.use({ viewport: PHONE });

  // Drift: the names of many lines would stand in a room that scrolls inside the page again, with some of them out of sight until that room itself is scrolled.
  test("with every site picked, the names of the lines stand in the page itself, which scrolls to the last of them", async ({ page }) => {
    await arrive(page);
    await toSection(page, "Usage");
    await pickEverySite(page);
    const names = page.getByRole("list", { name: "Lines", exact: true });
    // The control: there are more names than a room of six rows held.
    await expect.poll(() => names.getByRole("listitem").count()).toBeGreaterThan(8);

    const shown = await wholeNames(names);
    expect({ boxed: await names.evaluate((list) => list.closest("[data-slot='scroll-area']") !== null), whole: shown.whole }).toEqual({ boxed: false, whole: shown.all });
    await names.getByRole("listitem").last().scrollIntoViewIfNeeded();
    await expect(names.getByRole("listitem").last()).toBeInViewport({ ratio: 1 });
  });

  // Drift: two long names would share a row again and be cut for it, or a name would be cut by a room that ends in the middle of its row.
  test("with nine sites of long titles picked, each name takes a row of its own, and every one is whole", async ({ page }) => {
    await arrive(page);
    await toSection(page, "Usage");
    await pickEverySite(page);
    // A line is named by the title its site was picked with, which the browser keeps: nine are kept, each under a long one.
    await page.evaluate(
      ({ key, title }) => {
        const choice = JSON.parse(localStorage.getItem(key) ?? "{}");
        const sites = choice.sites.slice(0, 9).map((site: object, at: number) => ({ ...site, title: `${title} ${at + 1}` }));
        localStorage.setItem(key, JSON.stringify({ ...choice, sites }));
      },
      { key: VISITS_CHOICE_KEY, title: LONG_TITLE },
    );
    await toSection(page, "Sites");
    await toSection(page, "Usage");
    const names = page.getByRole("list", { name: "Lines", exact: true });
    await expect(names.getByText(`${LONG_TITLE} 9`, { exact: true })).toBeAttached();

    expect(await wholeNames(names)).toEqual({ all: 10, whole: 10, rows: 10 });
  });
});

for (const viewport of VIEWPORTS) {
  test.describe(`on Usage, at ${viewport.width} pixels`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    // Drift: the block would take its name from its heading's id again, and Firefox ends a page whose block is read by that name twice; or the one line left would not be drawn.
    test("with one site compared and all sites switched off, the block is still read by its name, and the site's line alone is drawn", async ({ page }) => {
      await arrive(page);
      await toSection(page, "Usage");
      const switches = page.getByRole("region", { name: "Visits", exact: true }).locator("button[aria-pressed]");
      await tickSite(page);
      await expect(switches).toHaveCount(2);

      await switches.first().click();
      await expect(page.locator("path[data-line]")).toHaveCount(1);

      const after = await switches.evaluateAll((all) => all.map((one) => [one.getAttribute("aria-pressed"), (one as HTMLButtonElement).disabled]));
      expect(after).toEqual([
        ["false", false],
        ["true", true],
      ]);
      const drawn = await page.locator("path[data-line]").evaluate((line) => (line.getAttribute("d") ?? "").split(/[ML,]/).filter(Boolean).map(Number));
      expect(drawn.every(Number.isFinite) && drawn.length > 2).toBe(true);
    });
  });
}

// Drift: the list would follow the sites' names again, which it shows second and in grey, so its titles would stand in no order a person can see.
test("the list that picks the sites of the graph stands in the order of the titles it shows first", async ({ page }) => {
  await arrive(page);
  await toSection(page, "Usage");
  await page.getByRole("combobox", { name: "Compare sites", exact: true }).click();
  await expect(page.getByRole("option").first()).toBeVisible();

  const titles = await page.getByRole("option").evaluateAll((options) => options.map((option) => option.firstElementChild?.textContent ?? ""));
  expect(titles).toContain(SAMPLE.graphed);
  expect(titles).toEqual([...titles].sort((left, right) => (left.toLowerCase() < right.toLowerCase() ? -1 : 1)));
});

// Drift: what went wrong would be remembered and shown nowhere: no mark at the side, no list on Usage, a row that opens nothing, or details that cannot be copied into a report.
test("a section whose screen holds a problem says so at the side, Usage lists what went wrong, a row opens its panel, the panel's details are copied, and Escape gives the focus back to the row", async ({ page }) => {
  await arrive(page);
  const sections = page.getByRole("navigation", { name: "Sections", exact: true });
  await expect(sections.getByRole("link", { name: "Usage 2 problems", exact: true })).toBeVisible();
  await expect(sections.getByRole("link", { name: "Domain 1 problem", exact: true })).toBeVisible();
  // A newer release is out, and it is no problem: Settings says so in other words than a screen with a problem.
  await expect(sections.getByRole("link", { name: "Settings update available", exact: true })).toBeVisible();

  await toSection(page, "Usage");
  await rows(page, true, "Problems").getByText("A request failed", { exact: true }).click();
  const panel = page.getByRole("complementary", { name: "A request failed", exact: true });
  await expect(panel.getByText("What to do", { exact: true })).toBeVisible();
  await expect(panel.getByText(/ 12\+ times\.$/)).toBeVisible();

  const copied = await ownClipboard(page);
  await panel.getByRole("button", { name: "Copy the details", exact: true }).click();
  await expect(said(page, "Details copied.")).toBeVisible();
  expect((await copied())?.split("\n").slice(0, 2)).toEqual([expect.stringMatching(/^poplin \S+: request_failed$/), "A request failed"]);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(rows(page, true, "Problems").getByRole("button", { name: "Details of A request failed", exact: true })).toBeFocused();

  await toSection(page, "Domain");
  await expect(page.getByRole("group", { name: "A change of the users or the alerts did not take effect", exact: true }).getByRole("button", { name: "Copy the details", exact: true })).toBeVisible();
});

// Drift: Enter after typing would tick nothing again, or tick the first site of the list from before the typed text, which the text does not find.
test("in the list that picks the sites of the graph, Enter ticks the site the typed text finds, and none of the list before it", async ({ page }) => {
  await arrive(page);
  await toSection(page, "Usage");
  await page.getByRole("combobox", { name: "Compare sites", exact: true }).click();
  const find = page.getByRole("combobox", { name: "Find a site", exact: true });
  const lines = page.getByRole("list", { name: "Lines", exact: true });

  await find.fill(SAMPLE.site);
  await expect(page.getByRole("option")).toHaveText([new RegExp(`^${SAMPLE.site}`)]);
  // The list still holds the first text's site when Enter follows the second text at once.
  await find.fill(SAMPLE.graphed);
  await find.press("Enter");
  await expect(page.getByRole("option")).toHaveText([new RegExp(`^${SAMPLE.graphed}`)]);
  await expect(lines.getByText(SAMPLE.site, { exact: true })).toHaveCount(0);

  await find.press("Enter");
  await expect(lines.getByText(SAMPLE.graphed, { exact: true })).toBeVisible();
  await expect(lines.getByText(SAMPLE.site, { exact: true })).toHaveCount(0);
});
