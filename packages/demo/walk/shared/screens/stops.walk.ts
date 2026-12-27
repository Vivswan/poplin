// The link walk: every place the dashboard's own controls lead to, on a wide screen and on a phone, in the light scheme and in the dark one. A question is opened and left. One token is removed near the end, and the last stop starts the sample data over.
// And the screens the stops open from the side, which start alike: no rule under the header, and no heading larger than the title.

import { readFile } from "node:fs/promises";

import { expect, type Locator, type Page } from "@playwright/test";

import {
  addPerson,
  arrive,
  asksPublicName,
  cancelDialog,
  domainLine,
  editDialog,
  isUnanswered,
  leaveBy,
  openPanel,
  panel,
  pressEscape,
  question,
  reset,
  rows,
  SAMPLE,
  said,
  screenHeading,
  siteName,
  TYPED_EMAIL,
  test,
  tickSite,
  toSection,
  VIEWPORTS,
} from "../../visit";

/** The schemes a browser asks for. The dashboard follows the browser while its System theme is chosen, which is where it starts. */
const SCHEMES = ["light", "dark"] as const;

/** Where the notes of a newer version are read: the page of the project's releases. */
const RELEASES = "https://github.com/Vivswan/poplin/releases";

/** A user the walk adds and then removes. */
const ADDED_EMAIL = "walk-user@example.com";

/** What the Domain screen says at its top once a user was added or removed, until a repair. */
const USERS_CHANGED = "Users or alerts changed. Press Repair.";

/** The kinds of file whose refusal breaks a screen. */
const NEEDED_KINDS = ["document", "script", "stylesheet", "font"];

/** The path every read and change of the dashboard's data goes to. */
const DATA_PATH = "/data/";

/** Every place of the walk, in the order it is taken: each starts where the one before it ended. */
const STOPS: readonly Stop[] = [
  {
    name: "Sites, from the side",
    screen: "Sites",
    open: (page) => toSection(page, "Sites"),
    shows: (page) => [screenHeading(page, "Sites"), siteName(page, SAMPLE.site)],
  },
  {
    name: "Access, from the side",
    screen: "Access",
    open: (page) => toSection(page, "Access"),
    shows: (page, wide) => [screenHeading(page, "Access"), page.getByRole("tab", { name: "Users", selected: true }), rows(page, wide, "Users")],
  },
  {
    name: "Tokens, the second tab of Access",
    open: (page) => page.getByRole("tab", { name: "Tokens", exact: true }).click(),
    shows: (page, wide) => [screenHeading(page, "Access"), page.getByRole("tab", { name: "Tokens", selected: true }), rows(page, wide, "Tokens")],
  },
  {
    name: "Activity, from the side",
    screen: "Activity",
    open: (page) => toSection(page, "Activity"),
    shows: (page, wide) => [screenHeading(page, "Activity"), rows(page, wide, "Activity")],
  },
  {
    name: "the total, at the foot of Activity",
    open: async () => {},
    shows: (page) => [page.getByRole("navigation", { name: "Pages", exact: true }).filter({ visible: true }).getByText(/^1 to 50 of [\d,]+$/)],
  },
  {
    name: "the log saved as a file, from Download",
    open: saveLog,
    shows: (page) => [said(page, "Download started.")],
  },
  {
    name: "Usage, from the side",
    screen: "Usage",
    open: (page) => toSection(page, "Usage"),
    shows: (page, wide) => [screenHeading(page, "Usage"), rows(page, wide, "Usage"), page.getByRole("heading", { name: "Visits", exact: true }), page.locator("path[data-line=all]")],
  },
  {
    name: "a site picked beside all sites, on the graph of visits",
    open: (page) => tickSite(page),
    shows: (page) => [page.getByRole("list", { name: "Lines", exact: true }).getByText(SAMPLE.graphed, { exact: true }), page.locator("path[data-line]").nth(1)],
    close: (page) => tickSite(page),
  },
  {
    name: "Settings, from the side",
    screen: "Settings",
    open: (page) => toSection(page, "Settings"),
    shows: (page) => [
      screenHeading(page, "Settings"),
      page.getByRole("heading", { name: "New sites", exact: true }),
      page.getByRole("switch", { name: "Show in search engines", exact: true }),
      page.getByRole("textbox", { name: "All sites together", exact: true }),
      page.getByRole("switch", { name: "Check for new versions", exact: true }),
    ],
  },
  {
    name: "the notes of the newer version, in the row of the version",
    open: async () => {},
    shows: (page) => [page.locator("#setting-version").locator(`a[href="${RELEASES}"][target="_blank"][rel="noreferrer"]`, { hasText: "What changed" })],
  },
  {
    name: "the question before an update, from the row of the version",
    open: (page) => page.getByRole("button", { name: "Update now", exact: true }).click(),
    shows: (page) => [question(page, /^Update to /)],
    close: leaveBy("Cancel"),
  },
  {
    name: "Domain, from the side",
    screen: "Domain",
    open: (page) => toSection(page, "Domain"),
    shows: (page) => [screenHeading(page, "Domain"), domainLine(page, "1 to repair")],
  },
  {
    name: "the token a repair asks for",
    open: (page) => page.getByRole("button", { name: "Repair", exact: true }).click(),
    shows: (page) => [
      page.getByRole("dialog", { name: "Repair the domain", exact: true }).getByRole("button", { name: "Open the account token form", exact: true }),
      page.getByRole("dialog", { name: "Repair the domain", exact: true }).getByLabel("Account token", { exact: true }),
    ],
    close: (page) => page.getByRole("dialog", { name: "Repair the domain", exact: true }).getByRole("button", { name: "Cancel", exact: true }).click(),
  },
  {
    name: "the trash, from the filter of Sites",
    open: async (page) => {
      await toSection(page, "Sites");
      await narrowSites(page, "Trash");
    },
    shows: (page) => [page.getByRole("button", { name: /^Restore /u }).first()],
    close: (page) => narrowSites(page, "All sites"),
  },
  {
    name: "how a new site is made",
    open: (page) => page.getByRole("button", { name: "New site", exact: true }).click(),
    shows: (page) => [page.getByRole("dialog", { name: "New site", exact: true })],
    close: pressEscape,
  },
  {
    name: "the menu of the table's columns",
    only: "wide",
    open: (page) => page.getByRole("button", { name: "Columns", exact: true }).click(),
    shows: (page) => [page.getByRole("menuitem", { name: "Reset the layout", exact: true })],
    close: pressEscape,
  },
  {
    name: "a site's panel",
    open: (page) => openPanel(page, SAMPLE.site),
    shows: (page) => [
      panel(page).getByRole("heading", { name: SAMPLE.site, exact: true }),
      panel(page).getByRole("heading", { name: /^Versions ?\d+$/ }),
    ],
  },
  {
    name: "the title and the name, from the panel",
    open: (page) => panel(page).getByRole("button", { name: "Edit", exact: true }).click(),
    shows: (page) => [editDialog(page).getByRole("textbox", { name: "Title", exact: true }), editDialog(page).getByRole("textbox", { name: "Name", exact: true })],
    close: cancelDialog,
  },
  {
    // Drift: the press leaves the focus on the page, and the Escape after it would close the panel under the question too.
    name: "New link, from the panel, left by Escape after a press on the dimmed page",
    open: (page) => panel(page).getByRole("button", { name: "New link", exact: true }).click(),
    shows: (page) => [question(page, "Make a new link?")],
    close: async (page) => {
      await page.mouse.click(5, 5);
      await pressEscape(page);
      await expect(panel(page).getByRole("heading", { name: SAMPLE.site, exact: true })).toBeVisible();
    },
  },
  {
    name: "the question before a site is opened wider",
    open: (page) => panel(page).getByRole("button", { name: "Public", exact: true }).click(),
    shows: (page) => [asksPublicName(page).getByRole("textbox", { name: "Public name", exact: true })],
    close: (page) => asksPublicName(page).getByRole("button", { name: "Cancel", exact: true }).click(),
  },
  {
    name: "the way back from the panel to the sites",
    open: (page) =>
      panel(page)
        .getByRole("button", { name: /^Close/ })
        .click(),
    shows: (page) => [screenHeading(page, "Sites"), siteName(page, SAMPLE.site)],
  },
  {
    name: "the dialog that adds a user, with an email typed",
    open: async (page) => {
      await toSection(page, "Access");
      await page.getByRole("button", { name: "Add a user", exact: true }).click();
      await addPerson(page).getByRole("textbox", { name: "Email", exact: true }).fill(TYPED_EMAIL);
    },
    shows: (page) => [addPerson(page).getByRole("button", { name: "Add a user", exact: true, disabled: false })],
    close: (page) => addPerson(page).getByRole("button", { name: "Cancel", exact: true }).click(),
  },
  {
    name: "the question before everyone is signed out, from the users",
    open: (page) => page.getByRole("button", { name: "Sign everyone out", exact: true }).click(),
    shows: (page) => [question(page, "Sign everyone out?")],
    close: leaveBy("Cancel"),
  },
  {
    name: "the question before a user is removed",
    open: (page) => fromRowMenu(page, SAMPLE.person, "Remove"),
    shows: (page) => [question(page, `Remove ${SAMPLE.person}?`)],
    close: leaveBy("Cancel"),
  },
  {
    name: "a user added, after which a repair waits",
    open: async (page) => {
      await page.getByRole("button", { name: "Add a user", exact: true }).click();
      await addPerson(page).getByRole("textbox", { name: "Email", exact: true }).fill(ADDED_EMAIL);
      await addPerson(page).getByRole("button", { name: "Add a user", exact: true }).click();
    },
    shows: (page) => [said(page, "Added. Next, open Domain and press Repair.")],
  },
  {
    name: "Domain, which says the users changed",
    open: (page) => toSection(page, "Domain"),
    shows: (page) => [domainLine(page, USERS_CHANGED)],
  },
  {
    name: "a repair, after which no user waits",
    open: repair,
    shows: (page) => [domainLine(page, /repaired|Nothing to repair/)],
  },
  {
    name: "that user removed, after which a repair waits again",
    open: async (page) => {
      await toSection(page, "Access");
      await fromRowMenu(page, ADDED_EMAIL, "Remove");
      await leaveBy("Remove")(page);
    },
    shows: (page) => [said(page, "Removed. Next, open Domain and press Repair.")],
  },
  {
    name: "Domain, which says the users changed once more",
    open: (page) => toSection(page, "Domain"),
    shows: (page) => [domainLine(page, USERS_CHANGED)],
  },
  {
    name: "a second repair, after which nothing is left",
    open: repair,
    shows: (page) => [domainLine(page, "Nothing to repair")],
    close: (page) => toSection(page, "Access"),
  },
  {
    name: "how a token is added, from the tokens",
    open: async (page) => {
      await page.getByRole("tab", { name: "Tokens", exact: true }).click();
      await page.getByRole("button", { name: "Add a token", exact: true }).click();
    },
    shows: (page) => [page.getByRole("dialog", { name: "Add a token", exact: true }).getByRole("button", { name: "Copy the command", exact: true })],
    close: pressEscape,
  },
  {
    name: "the dialog that changes when a token expires, which names the token and saves nothing until another moment is chosen",
    open: (page) => fromRowMenu(page, SAMPLE.token, "Change expiry"),
    shows: (page) => [
      expiryDialog(page).getByText(SAMPLE.token, { exact: true }),
      expiryDialog(page).getByRole("button", { name: "Change when it expires", exact: true }),
      expiryDialog(page).getByRole("button", { name: "Save", exact: true, disabled: true }),
    ],
    close: (page) => expiryDialog(page).getByRole("button", { name: "Cancel", exact: true }).click(),
  },
  {
    name: "the question before a token is revoked",
    open: (page) => fromRowMenu(page, SAMPLE.token, "Revoke"),
    shows: (page) => [question(page, `Revoke ${SAMPLE.token}?`)],
    close: leaveBy("Cancel"),
  },
  {
    name: "a revoked token, which then stands under Revoked tokens",
    open: async (page, wide) => {
      await fromRowMenu(page, SAMPLE.token, "Revoke");
      await leaveBy("Revoke")(page);
      // The token's row leaves the list a moment later and moves everything under it up by more than a button's height: a press sent before that lands beside the button.
      await expect(rows(page, wide, "Tokens").getByText(SAMPLE.token, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: /^Revoked tokens/ }).click();
    },
    shows: (page, wide) => [rows(page, wide, "Revoked tokens").getByText(SAMPLE.token, { exact: true })],
  },
  {
    name: "the review of a waiting login, which names it in quotes and starts at the least it may change",
    open: (page, wide) => reviewOf(page, wide, SAMPLE.login).click(),
    shows: (page) => [
      review(page).getByText("Approve it only if you started this login yourself.", { exact: true }),
      review(page).getByText(`"${SAMPLE.login}"`, { exact: true }),
      review(page).getByRole("button", { name: "Publisher", exact: true, pressed: true }),
      review(page).getByRole("button", { name: "Approve", exact: true, disabled: true }),
    ],
    close: (page) => review(page).getByRole("button", { name: "Close", exact: true }).click(),
  },
  {
    name: "the review the printed link opens, which holds no part of the code and approves the login once the terminal's code is pasted",
    open: async (page) => {
      // The demo's own page stands where the terminal would be: it prints the link and the code.
      await page.goto("state/allow/waiting");
      const printed = page.locator("section").filter({ hasText: SAMPLE.login });
      const code = (await printed.locator("code").textContent()) ?? "";
      const halves = code.split("-");
      await printed.getByRole("link").click();
      await expect(review(page).getByRole("button", { name: "Approve", exact: true, disabled: true })).toBeVisible();
      const shown = await review(page).innerHTML();
      expect([halves.map((half) => half.length), halves.filter((half) => page.url().includes(half) || shown.includes(half))]).toEqual([[4, 4], []]);
      // The last half alone is not the code: Approve stays off, as it does until the whole code stands in the field.
      const field = review(page).getByRole("textbox", { name: "Code from your terminal", exact: true });
      await field.fill(halves[1] ?? "");
      await expect(review(page).getByRole("button", { name: "Approve", exact: true, disabled: true })).toBeVisible();
      await field.fill(code);
    },
    shows: (page) => [review(page).getByText(/^Anyone can start a login and send its link\./), review(page).getByRole("button", { name: "Approve", exact: true, disabled: false })],
    close: (page) => review(page).getByRole("button", { name: "Approve", exact: true }).click(),
  },
  {
    name: "a reset of the sample data, which keeps the screen it was pressed on",
    open: reset,
    shows: (page) => [said(page, "Sample data reset."), screenHeading(page, "Access")],
  },
];

/** One place of the walk. */
interface Stop {
  /** What is opened, in the words a failure is reported under. */
  readonly name: string;

  /** The screen the stop opens from the side, by its name there; left out for a place inside a screen. */
  readonly screen?: string;

  /** The one width the stop exists at; left out, it exists at both. */
  readonly only?: "wide" | "narrow";

  /** Leads there from where the stop before it ended. */
  readonly open: (page: Page, wide: boolean) => Promise<void>;

  /** What is on the screen once the place is reached. */
  readonly shows: (page: Page, wide: boolean) => readonly Locator[];

  /** Leaves the place without changing anything; what it showed is then gone. Left out, the place stays open for the next stop. */
  readonly close?: (page: Page) => Promise<void>;
}

/** Save the Activity log as comma-separated values, and read the file's first line: the headings of its fields. */
async function saveLog(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Download", exact: true }).filter({ visible: true }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "CSV", exact: true }).click()]);
  const [first] = (await readFile(await file.path(), "utf8")).split("\r\n");

  expect([file.suggestedFilename(), first]).toEqual([expect.stringMatching(/^poplin-activity-\d{4}-\d{2}-\d{2}\.csv$/), "When (UTC),Who,What,Site,Title,Action"]);
}

/** The stops that open a screen from the side, each with the screen's name. */
function screens(): readonly (Stop & { readonly screen: string })[] {
  return STOPS.flatMap((stop) => (stop.screen === undefined ? [] : [{ ...stop, screen: stop.screen }]));
}

/** Open a screen of a wide page from the side, and wait for what it shows: what a screen draws while it is read is not the screen yet. */
async function toScreen(page: Page, stop: Stop): Promise<void> {
  await stop.open(page, true);
  for (const shown of stop.shows(page, true)) await expect(shown).toBeVisible();
}

/** Choose what the Sites screen is narrowed to. */
async function narrowSites(page: Page, filter: string): Promise<void> {
  await page.getByRole("combobox", { name: "Which sites", exact: true }).click();
  await page.getByRole("option", { name: filter, exact: true }).click();
}

/** The review of a waiting login, under the title every review has. */
function review(page: Page): Locator {
  return page.getByRole("dialog", { name: "Approve this login?", exact: true });
}

/** The button that opens the review of the waiting login that gave itself a name: its row says the name, the button does not. */
function reviewOf(page: Page, wide: boolean, name: string): Locator {
  return rows(page, wide, "Tokens")
    .getByRole(wide ? "row" : "listitem")
    .filter({ hasText: name })
    .getByRole("button", { name: "Review", exact: true });
}

/** The dialog that changes when a token expires. */
function expiryDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Change expiry", exact: true });
}

/** Press one entry of the menu at the end of a row, which is named after what the row holds. */
async function fromRowMenu(page: Page, row: string, entry: string): Promise<void> {
  await page.getByRole("button", { name: `More for ${row}`, exact: true }).click();
  await page.getByRole("menuitem", { name: entry, exact: true }).click();
}

/** Repair the sample domain from the Domain screen, with a token its sample provider takes. */
async function repair(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "Repair the domain", exact: true });
  await page.getByRole("button", { name: "Repair", exact: true }).click();
  await dialog.getByLabel("Account token", { exact: true }).fill("sample-token");
  await dialog.getByRole("button", { name: "Repair", exact: true }).click();
}

/**
 * Watch one page for everything a screen may not do.
 *
 * @returns the list each problem is added to as it happens: an error on the console, a thrown error, something the page's policy blocked, a request to another origin, and a refused file or data call
 */
async function watchClosely(page: Page, origin: string): Promise<string[]> {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (!isUnanswered(error, origin)) problems.push(`thrown: ${String(error)}`);
  });
  page.on("request", (request) => {
    if (!request.url().startsWith(`${origin}/`)) problems.push(`asked elsewhere: ${request.url()}`);
  });
  page.on("response", (response) => {
    const needed = NEEDED_KINDS.includes(response.request().resourceType()) || new URL(response.url()).pathname.includes(DATA_PATH);
    if (needed && response.status() >= 400) problems.push(`refused: ${response.status()} ${response.url()}`);
  });
  await page.exposeFunction("reportBlocked", (line: string) => problems.push(`blocked by the policy: ${line}`));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { reportBlocked: (line: string) => void }).reportBlocked(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });

  return problems;
}

for (const { width, height, wide } of VIEWPORTS) {
  for (const scheme of SCHEMES) {
    test.describe(`at ${width}x${height}, in the ${scheme} scheme`, () => {
      test.use({ viewport: { width, height }, colorScheme: scheme });

      test("every section, panel, menu, and question opens and closes, with nothing refused, blocked, thrown, or asked elsewhere", async ({
        page,
        baseURL,
      }) => {
        const problems = await watchClosely(page, new URL(baseURL ?? "").origin);
        await arrive(page);

        // The scheme is a class on the page's root, which every colour of the dashboard is read from.
        await expect(page.locator("html")).toHaveClass(new RegExp(`(^| )${scheme}( |$)`));

        for (const stop of STOPS.filter((each) => each.only === undefined || (each.only === "wide") === wide)) {
          await test.step(stop.name, async () => {
            await stop.open(page, wide);
            for (const shown of stop.shows(page, wide)) await expect(shown).toBeVisible();

            expect.soft(problems.splice(0), stop.name).toEqual([]);
            if (stop.close === undefined) return;

            await stop.close(page);
            for (const shown of stop.shows(page, wide)) await expect(shown).toBeHidden();
          });
        }
      });
    });
  }
}

// Drift: one screen would draw a rule under its header again where the others draw none, so the six would not start alike.
test("no screen draws a rule between its header and what follows it", async ({ page }) => {
  await arrive(page);
  for (const stop of screens()) {
    await toScreen(page, stop);
    const header = page.locator("header").filter({ has: screenHeading(page, stop.screen) });

    await expect.soft(header, stop.screen).toHaveCSS("border-bottom-width", "0px");
    await expect.soft(header.locator("xpath=following-sibling::*[1]"), stop.screen).toHaveCSS("border-top-width", "0px");
  }
});

// Drift: a group's heading would be set larger than the screen's own title again, so the page would read as if the group were the screen.
test("no heading of a screen is larger than the screen's title", async ({ page }) => {
  await arrive(page);
  const larger: Record<string, (string | null)[]> = {};
  for (const stop of screens()) {
    await toScreen(page, stop);
    larger[stop.screen] = await screenHeading(page, stop.screen).evaluate((title) => {
      const size = (heading: Element): number => Number.parseFloat(getComputedStyle(heading).fontSize);

      return [...document.querySelectorAll("h2, h3, h4")].filter((heading) => size(heading) > size(title)).map((heading) => heading.textContent);
    });
  }

  expect(larger).toEqual(Object.fromEntries(screens().map((stop) => [stop.screen, []])));
});
