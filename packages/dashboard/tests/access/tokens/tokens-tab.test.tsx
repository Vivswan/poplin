// The Tokens tab: what a waiting row and an allowed row each let a person do, where a waiting login is still listed with no token beside it, and what Add a token opens.

import { clearPage, type Within } from "../../lib/support/page";
import { drawAt } from "../../lib/support/router";

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";

import type { AccessActions } from "@/access/access-actions";
import type { Ended, Token, Waiting, WaitingLogin } from "@/access/access-queries";
import { TOKENS_PATH } from "@/access/access-values";
import { TokensTab } from "@/access/tokens/tokens-tab";
import { dayIn } from "@/lib/timezone";

/** A login that waits. */
const WAITING_LOGIN = { id: "0cbb997f737c56ae", scope: "admin", computer: "build-server", asked: 1_794_700_000_000 } as WaitingLogin;

/** A token that is allowed. */
const TOKEN = { id: "cd45ee5db1827382", scope: "publisher", note: "report agent", created: 1_794_000_000_000, expires: "never" } as Token;

/** A token a person removed. */
const ENDED = { tokens: [{ id: "00000000000000a1", scope: "publisher", note: "old laptop", created: 1_793_000_000_000, ended: 1_794_000_000_000, how: "removed", by: "mira@example.com" }], more: false } as unknown as Ended;

/** The order of a list nobody sorted. */
const UNSORTED = { key: "allowed", descending: true };

/** What the tab asked for: the logins it opened the review of, the tokens it removed, and how many it made. */
const asked: { reviewed: string[]; removed: string[]; added: number } = { reviewed: [], removed: [], added: 0 };

/** The changes of the screen, of which the tab removes a token, and its dialog makes one. */
const ACTIONS = {
  removeToken: async (token: Token) => {
    asked.removed.push(token.id);
  },
  addToken: async () => {
    asked.added += 1;

    return { kind: "done", token: "example-token", record: { ...TOKEN, note: "build server" } };
  },
  copyCommand: async () => undefined,
  copyToken: async () => undefined,
} as unknown as AccessActions;

/** Draw the tab over what the server listed. */
function Tab({ tokens = [TOKEN], failure, ended, waits = [WAITING_LOGIN] }: { readonly tokens?: readonly Token[] | null; readonly failure?: string; readonly ended?: Ended; readonly waits?: readonly WaitingLogin[] }): ReactNode {
  return (
    <TokensTab
      tokens={tokens ?? undefined}
      ended={ended}
      waiting={{ logins: waits, more: 0 } as Waiting}
      failure={failure}
      waitingFailure={undefined}
      sort={UNSORTED}
      onSort={() => undefined}
      onReview={(login) => asked.reviewed.push(login.id)}
      actions={ACTIONS}
      onRetry={() => undefined}
    />
  );
}

/** The row of the table that holds a name. */
function row(name: string): Within {
  const table = within(document.body).getByRole("table", { name: "Tokens" });
  const found = within(table)
    .getAllByRole("row")
    .find((entry) => within(entry).queryByText(name) !== null);
  if (found === undefined) throw new Error(`no row holds ${name}`);

  return within(found);
}

afterEach(() => {
  cleanup();
  Object.assign(asked, { reviewed: [], removed: [], added: 0 });
});

afterAll(async () => {
  // What the last test drew is taken down a moment after it ends: the page stays until then.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await clearPage();
});

describe("the rows of the tokens", () => {
  // Drift: a waiting login would be offered Remove, which names a token it does not have, or a token a review that no longer exists.
  test("a waiting row is marked and offers Review alone; an allowed row offers its menu alone", () => {
    render(<Tab />);

    expect(row("build-server").getByText("Waiting")).toBeDefined();
    expect(row("build-server").getByRole("button", { name: "Review" })).toBeDefined();
    expect(row("build-server").queryByRole("button", { name: /^More for/ })).toBeNull();

    expect(row("report agent").queryByText("Waiting")).toBeNull();
    expect(row("report agent").queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(row("report agent").getByRole("button", { name: "More for report agent" })).toBeDefined();
  });

  // Drift: Review would open nothing, or the review of another login.
  test("Review asks for the review of the row's own login", () => {
    render(<Tab />);
    fireEvent.click(row("build-server").getByRole("button", { name: "Review" }));

    expect(asked.reviewed).toEqual([WAITING_LOGIN.id]);
  });

  // Drift: a token's expiry could be changed from nowhere, or the dialog would open for another token than the row's; and a token with a day would be listed as one that never expires.
  test("a token's menu offers Change expiry above Revoke, which opens the dialog of the row's own token, and the list says the day a token expires on", async () => {
    const dated = { ...TOKEN, id: "00000000000000b2", note: "nightly build", expires: Date.UTC(2027, 1, 24, 12) } as Token;
    render(<Tab tokens={[TOKEN, dated]} waits={[]} />);
    const expires = [row("report agent"), row("nightly build")].map((entry) => entry.getAllByRole("cell").at(4)?.textContent);
    await act(async () => fireEvent.click(row("nightly build").getByRole("button", { name: "More for nightly build" })));
    const entries = (await within(document.body).findAllByRole("menuitem")).map((entry) => entry.textContent);
    await act(async () => fireEvent.click(within(document.body).getByRole("menuitem", { name: "Change expiry" })));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Change expiry" }));

    expect([expires, entries]).toEqual([
      ["Never", dayIn(dated.expires as number)],
      ["Change expiry", "Revoke"],
    ]);
    expect(dialog.getByText("Name", { selector: "dt" }).nextElementSibling?.textContent).toBe("nightly build");
  });
});

describe("a waiting login with no token beside it", () => {
  // Drift: with no token yet, the first login that waits would be hidden behind the empty words.
  test("it is listed where no token is", () => {
    render(<Tab tokens={[]} />);

    expect(row("build-server").getByRole("button", { name: "Review" })).toBeDefined();
  });

  // Drift: a refused read of the tokens would take the waiting logins off the screen, though they were read, and nobody could allow one.
  test("it is listed where the tokens could not be read, with the refusal said under it", () => {
    render(<Tab tokens={null} failure="The tokens were not read." />);

    expect(row("build-server").getByRole("button", { name: "Review" })).toBeDefined();
    expect(within(document.body).getAllByText("The tokens were not read.").length).toBeGreaterThan(0);
  });
});

describe("the removed tokens under the list", () => {
  // Drift: the list would take the widths the removed tokens need and move when they are opened; or the removed tokens would be fitted to their own words alone and start narrower than the list above.
  test("take the widths of the list's columns where theirs are narrower, and give the list none of theirs", () => {
    const own = HTMLElement.prototype.getBoundingClientRect;
    // The test page lays nothing out: a heading is 10 px wide a letter, so "Can change" and "Could change" differ, as "State" and "How" do.
    HTMLElement.prototype.getBoundingClientRect = function box(this: HTMLElement): DOMRect {
      return { width: (this.textContent ?? "").length * 10 } as DOMRect;
    };
    window.localStorage.setItem("poplin.tokens.removed", "true");
    render(<Tab ended={ENDED} />);
    HTMLElement.prototype.getBoundingClientRect = own;
    const widths = ["Tokens", "Revoked tokens"].map((name) =>
      [...(within(document.body).getAllByRole("table", { name })[0]?.querySelectorAll("col") ?? [])].slice(0, 4).map((column) => column.style.width),
    );

    expect(widths).toEqual([
      ["48px", "50px", "100px", "80px"],
      ["48px", "50px", "120px", "80px"],
    ]);
  });

  // Drift: the fold would be missing where it matters most, on an install whose every token was removed, or stand empty where none ever was.
  test.each([
    ["under the tokens that work", [TOKEN], [WAITING_LOGIN], ENDED, true],
    ["where no token works and none waits", [], [], ENDED, true],
    ["nowhere, where no token ended", [TOKEN], [WAITING_LOGIN], { tokens: [], more: false } as Ended, false],
    ["nowhere, while they are being read", [TOKEN], [WAITING_LOGIN], undefined, false],
  ] as const)("they are offered %s", (_where, tokens, waits, ended, offered) => {
    render(<Tab tokens={tokens} waits={waits} ended={ended} />);

    expect(within(document.body).queryAllByRole("button", { name: /^Revoked tokens/ }).length > 0).toBe(offered);
  });
});

describe("the button that adds a token", () => {
  // Drift: the button would open nothing, or the dialog would lack the command for a machine a person sits at, which stood behind the button before; and the command's Copy, which stands inside the form now, would submit it and make a token.
  test("Add a token opens the dialog that makes one, with Add off until a name is typed and the login command at its foot, whose Copy makes no token", async () => {
    // The dialog holds a move of the console's router while a token is on its way: it is drawn inside one.
    await drawAt(TOKENS_PATH, <Tab />);
    await act(async () => fireEvent.click(within(document.body).getByRole("button", { name: "Add a token" })));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Add a token" }));
    const off = dialog.getByRole("button", { name: "Add" }).hasAttribute("disabled");
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), { target: { value: "build server" } });
    await act(async () => {
      fireEvent.click(dialog.getByRole("button", { name: "Copy the command" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect([off, asked.added, within(document.body).queryAllByRole("dialog", { name: "Add a token" }).length]).toEqual([true, 0, 1]);
  });

  // Drift: a dialog opened again would show the token made in the opening before, which was shown once already: the first opening's key would be the second's too.
  test("a token made, Done pressed, and Add a token pressed again opens a blank dialog, with no token of the opening before", async () => {
    await drawAt(TOKENS_PATH, <Tab />);
    const open = async (): Promise<Within> => {
      await act(async () => fireEvent.click(within(document.body).getByRole("button", { name: "Add a token" })));

      return within(await within(document.body).findByRole("dialog", { name: /^(Add a token|Token added)$/ }));
    };
    const first = await open();
    fireEvent.change(first.getByRole("textbox", { name: "Name" }), { target: { value: "build server" } });
    await act(async () => {
      fireEvent.click(first.getByRole("button", { name: "Add" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const made = within(document.body).queryAllByRole("dialog", { name: "Token added" }).length;
    await act(async () => fireEvent.click(within(document.body).getByRole("button", { name: "Done" })));
    const second = await open();

    expect([made, within(document.body).queryAllByRole("dialog", { name: "Token added" }).length, (second.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value]).toEqual([1, 0, ""]);
  });
});
