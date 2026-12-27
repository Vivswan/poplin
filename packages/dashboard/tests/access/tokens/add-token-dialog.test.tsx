// The dialog that makes a token: when Add is off, what it sends, what the role moves, how the token is shown once, where a refusal is said, that a later opening starts blank, and that nothing changes and no move is taken while the answer is on its way.

import { clearPage, type Within } from "../../lib/support/page";
import { drawAt } from "../../lib/support/router";

import { afterAll, afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { AnyRouter } from "@tanstack/react-router";
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";

import type { AccessActions, Added, Made, NewToken } from "@/access/access-actions";
import type { Token } from "@/access/access-queries";
import { PEOPLE_PATH, TOKENS_PATH } from "@/access/access-values";
import { AddTokenDialog } from "@/access/tokens/add-token-dialog";
import { BOOT } from "@/lib/boot";
import { dayIn } from "@/lib/timezone";

/** A day in milliseconds. */
const DAY_MS = 86_400_000;

/** A minute in milliseconds. */
const MINUTE_MS = 60_000;

/** The moment the dialog opens at, in the tests that move the clock. */
const OPENED = Date.UTC(2031, 4, 6, 12, 0, 0);

/** How a moment is written: the day with two figures, and the time to the minute. */
const MOMENT = String.raw`\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}`;

/** The token the server made, as the dialog is handed it. */
const TOKEN = "example-token";

/** What the server refuses a name that is too long with. */
const LONG_NAME: Added = { kind: "refused", about: "note", sentence: "Use one line of 200 characters at most." };

/** What the server refuses a moment that has passed with. */
const PASSED: Added = { kind: "refused", about: "expires", sentence: "Pick a day that is still ahead." };

/** What the dialog asked for, what it copied, how often it closed, the refusal the server answers with if any, and what its answer waits for. */
const asked: { sent: NewToken[]; copied: string[]; closed: number; refusal: Added | undefined; held: Promise<void> | undefined } = { sent: [], copied: [], closed: 0, refusal: undefined, held: undefined };

/** The day the server's record runs out on, whatever was asked: what the dialog shows comes from the record, never from the form. */
const KEPT_UNTIL = Date.UTC(2032, 0, 15, 12);

/** The record the server answers a request with: the role as sent, and a name and an expiry of the server's own, so that form state shown in the record's place is told apart. */
function made(request: NewToken): Made {
  return { kind: "done", token: TOKEN, record: { id: "00000000000000c3", scope: request.scope, note: request.note.toUpperCase(), created: OPENED, expires: KEPT_UNTIL } as Token };
}

/** The changes of the screen, of which the dialog makes a token and copies it. */
const ACTIONS = {
  addToken: async (request: NewToken) => {
    asked.sent.push(request);
    await asked.held;

    return asked.refusal ?? made(request);
  },
  copyToken: async (token: string) => {
    asked.copied.push(token);
  },
  copyCommand: async () => undefined,
} as unknown as AccessActions;

function shown(opening: number | undefined): ReactNode {
  return <AddTokenDialog opening={opening} actions={ACTIONS} onClose={() => (asked.closed += 1)} />;
}

/** Draw the dialog on the Tokens screen, inside the console's router. */
function drawn(opening = 1): Promise<AnyRouter> {
  return drawAt(TOKENS_PATH, shown(opening));
}

/** The dialog with the opening moved as the tab moves it: closed, then opened again as the second opening. */
function Openings(): ReactNode {
  const [opening, setOpening] = useState<number | undefined>(1);

  return (
    <>
      <button type="button" onClick={() => setOpening(undefined)}>
        close it
      </button>
      <button type="button" onClick={() => setOpening(2)}>
        open again
      </button>
      {shown(opening)}
    </>
  );
}

/** Let the router finish what a move started. */
async function settled(start: () => void): Promise<void> {
  await act(async () => {
    start();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** The browser's address under the console's base. */
function address(): string {
  return window.location.pathname.slice(BOOT.base.length);
}

function dialog(): Within {
  return within(within(document.body).getByRole("dialog"));
}

function type(name: string): void {
  fireEvent.change(dialog().getByRole("textbox", { name: "Name" }), { target: { value: name } });
}

/** Press Add, and let the dialog take in what the server answers. */
async function add(): Promise<void> {
  await act(async () => {
    fireEvent.click(dialog().getByRole("button", { name: "Add" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function addIsOff(): boolean {
  return dialog().getByRole("button", { name: "Add" }).hasAttribute("disabled");
}

/** Hold every answer of the server until the returned function is called, and let the dialog take the answers in then. */
function heldAnswers(): () => Promise<void> {
  const answer = Promise.withResolvers<void>();
  asked.held = answer.promise;

  return () =>
    act(async () => {
      answer.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

/** The dialog that shows the token that was made. */
function tokenAdded(): Within {
  return within(within(document.body).getByRole("dialog", { name: "Token added" }));
}

/** When the token expires as the dialog says it, without the button beside it. */
function expiry(): string | null | undefined {
  return dialog().getByText("Expires", { selector: "dt" }).nextElementSibling?.querySelector("span")?.textContent;
}

afterEach(() => {
  cleanup();
  setSystemTime();
  Object.assign(asked, { sent: [], copied: [], closed: 0, refusal: undefined, held: undefined });
});
afterAll(async () => {
  // What the last test drew is taken down a moment after it ends: the page stays until then.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await clearPage();
});

describe("the dialog that makes a token", () => {
  // Drift: a token with no name would be made, which the list shows as a machine with no name; a name's spaces would be kept; or a publisher token would be sent a day.
  test("Add is off until a name is typed, and sends the name without its spaces around, the role Publisher, and never", async () => {
    await drawn();
    const before = addIsOff();
    type("  build server  ");
    const after = [addIsOff(), expiry()];
    await add();

    expect([before, after, asked.sent]).toEqual([true, [false, "Never"], [{ note: "build server", scope: "publisher", expires: "never" }]]);
  });

  // Drift: Admin pressed would keep never, which the server takes for an admin token; or the 30 days would be counted from the press on Add and not from when the dialog opened.
  test("Admin pressed moves the expiry to 30 days from when the dialog opened, which Add sends ten minutes later", async () => {
    setSystemTime(new Date(OPENED));
    await drawn();
    type("laptop");
    await act(async () => fireEvent.click(dialog().getByRole("button", { name: "Admin" })));
    const moved = expiry();
    setSystemTime(new Date(OPENED + 10 * MINUTE_MS));
    await add();

    expect([moved, asked.sent]).toEqual([expect.stringMatching(new RegExp(`^${MOMENT}$`)), [{ note: "laptop", scope: "admin", expires: new Date(OPENED + 30 * DAY_MS).toISOString() }]]);
  });

  // Drift: the token would be shown nowhere, or in no field a screen reader names; Copy would copy the command; or the form would stay beside the token, so a second press made another.
  test("the token is shown once in a field named Token, with Copy and Done, and the form is gone", async () => {
    await drawn();
    type("build server");
    await add();
    const made = within(within(document.body).getByRole("dialog", { name: "Token added" }));
    const field = made.getByRole("textbox", { name: "Token" });
    await act(async () => fireEvent.click(made.getByRole("button", { name: "Copy the token" })));
    const says = made.getByText(/^Set it as/).textContent;
    fireEvent.click(made.getByRole("button", { name: "Done" }));

    expect([(field as HTMLInputElement).value, field.hasAttribute("readonly"), asked.copied, made.queryAllByRole("button", { name: "Add" }).length]).toEqual([TOKEN, true, [TOKEN], 0]);
    expect([says?.startsWith("Set it as POPLIN_TOKEN on the machine, with POPLIN_SERVER="), asked.closed]).toEqual([true, 1]);
  });

  // Drift: a refusal would close the dialog as a made token does, be said at the wrong field, or stay once the field was corrected or the role, which moves the expiry, was changed.
  test.each([
    ["a name that is too long is said at the name, and leaves with the next letter", LONG_NAME, "true", () => type("build server 2")],
    ["a moment that has passed is said under the facts, not at the name, and leaves with another role", PASSED, null, () => fireEvent.click(dialog().getByRole("button", { name: "Admin" }))],
  ] as const)("%s; the dialog stays", async (_case, answer, nameInvalid, correct) => {
    asked.refusal = answer;
    await drawn();
    type("build server");
    await add();
    const refused = [dialog().queryAllByRole("alert").map((alert) => alert.textContent), dialog().getByRole("textbox", { name: "Name" }).getAttribute("aria-invalid"), asked.closed];
    await act(async () => {
      correct();
    });

    expect([refused, dialog().queryAllByRole("alert").length]).toEqual([[[answer.sentence], nameInvalid, 0], 0]);
  });

  // Drift: a dialog opened again would show the token of the opening before, which was shown once already, or the name typed then.
  test("a later opening starts blank, with no token of the opening before", async () => {
    await drawAt(TOKENS_PATH, <Openings />);
    type("build server");
    await add();
    // The dialog hides the rest of the page from a query by role: the buttons are found by their words.
    await act(async () => fireEvent.click(within(document.body).getByText("close it")));
    await act(async () => fireEvent.click(within(document.body).getByText("open again")));

    expect([within(document.body).queryAllByRole("dialog", { name: "Token added" }).length, (dialog().getByRole("textbox", { name: "Name" }) as HTMLInputElement).value, addIsOff()]).toEqual([0, "", true]);
  });
});

describe("while the answer to Add is on its way", () => {
  // Drift: Cancel, Close, or Escape would take the dialog away before the answer, and a token made meanwhile would be live and shown to nobody.
  test("Cancel is off, and Close and Escape leave the dialog where it is; the token is shown once the answer comes", async () => {
    const answer = heldAnswers();
    await drawn();
    type("build server");
    await add();
    const off = ["Cancel", "Add"].map((name) => dialog().getByRole("button", { name }).hasAttribute("disabled"));
    await act(async () => {
      fireEvent.click(dialog().getByRole("button", { name: "Close" }));
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    const stayed = [asked.closed, within(document.body).queryAllByRole("dialog", { name: "Add a token" }).length];
    await answer();

    expect([off, stayed, (tokenAdded().getByRole("textbox", { name: "Token" }) as HTMLInputElement).value, asked.closed]).toEqual([[true, true], [0, 1], TOKEN, 0]);
  });

  // Drift: a name corrected while a refusal of the old one was on its way would be marked by that refusal; or the refused name would get no focus, asked for while the field was still off.
  test("the name takes no typing, so a correction never meets a stale refusal; the field opens again with the answer, and takes the focus", async () => {
    asked.refusal = LONG_NAME;
    const answer = heldAnswers();
    await drawn();
    type("build server");
    await add();
    const during = dialog().getByRole("textbox", { name: "Name" }).hasAttribute("disabled");
    await answer();
    const field = dialog().getByRole("textbox", { name: "Name" });

    expect([during, field.hasAttribute("disabled"), field.getAttribute("aria-invalid"), document.activeElement === field, dialog().queryAllByRole("alert").map((alert) => alert.textContent)]).toEqual([
      true,
      false,
      "true",
      true,
      [LONG_NAME.sentence],
    ]);
  });

  // Drift: a role changed while the answer was on its way would not be the role of the token that appears, and the dialog would not say which role that is; or it would say the form's facts in the record's place.
  test("the role and the expiry take no change, and the token shown says its record's role, name, and expiry", async () => {
    const answer = heldAnswers();
    await drawn();
    type("laptop");
    await act(async () => fireEvent.click(dialog().getByRole("button", { name: "Admin" })));
    await add();
    const roles = dialog().getAllByRole("button", { name: /^(Publisher|Admin)$/ }).map((button) => button.hasAttribute("disabled"));
    const pencil = dialog().getByRole("button", { name: "Change when it expires" });
    // The menu opens on a press of the mouse, not on the click after it: a press on the pencil that is off opens nothing.
    await act(async () => {
      fireEvent.mouseDown(pencil);
      fireEvent.click(pencil);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const menu = within(document.body).queryAllByRole("menuitem").length;
    await answer();
    const facts = ["Name", "Can change", "Expires"].map((name) => tokenAdded().getByText(name, { selector: "dt" }).nextElementSibling?.textContent);

    expect([roles, pencil.hasAttribute("disabled"), menu, asked.sent.map((request) => request.scope), facts]).toEqual([[true, true], true, 0, ["admin"], ["LAPTOP", "Admin (everything)", dayIn(KEPT_UNTIL)]]);
  });
});

describe("a move inside the console while the answer to Add is on its way", () => {
  // Drift: a move to another screen, or the browser's Back, would take the form down while the answer was on its way, and a token made meanwhile would be live and shown to nobody.
  test.each([
    ["to another screen", (router: AnyRouter) => void router.navigate({ to: PEOPLE_PATH })],
    ["by the browser's Back", () => window.history.back()],
  ] as const)("%s is not taken, the token shows when the answer comes, and a move goes through after", async (_how, move) => {
    const answer = heldAnswers();
    const router = await drawAt(PEOPLE_PATH, shown(1));
    await settled(() => void router.navigate({ to: TOKENS_PATH }));
    type("build server");
    await add();
    await settled(() => move(router));
    await settled(() => undefined);
    const during = [address(), within(document.body).queryAllByRole("dialog", { name: "Add a token" }).length];
    await answer();
    const made = (tokenAdded().getByRole("textbox", { name: "Token" }) as HTMLInputElement).value;
    await settled(() => void router.navigate({ to: PEOPLE_PATH }));

    expect([during, made, address()]).toEqual([[TOKENS_PATH, 1], TOKEN, PEOPLE_PATH]);
  });
});
