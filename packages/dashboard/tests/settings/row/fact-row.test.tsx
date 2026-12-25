// The rows of the bucket and of the database on the Settings screen: the server's one line of where the files and the records are, each shown as it came, with nothing to save.

import { clearPage } from "../../lib/support/page";

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { FactRow } from "@/settings/row/fact-row";
import { BUCKET, DATABASE } from "@/settings/setting-address";

import { drawAt } from "../../lib/support/router";

afterEach(cleanup);
afterAll(clearPage);

describe("the rows of the bucket and of the database", () => {
  // Drift: the rows are the one place the dashboard says where the files and the records are, and the words are the server's. A row that built its own line would say "straight to it" of a bucket whose uploads
  // go through the install, or name a database the server named otherwise. A field, a key, or a Reset here would read as a setting a Save could change, which nothing can after the install.
  test.each([
    { fact: BUCKET, name: "Bucket", text: "the server's own words for a bucket of yours" },
    { fact: DATABASE, name: "Database", text: "the server's own words for a database of yours" },
  ] as const)("shows the server's line beside the name $name, with no key, no field, and nothing to reset", async ({ fact, name, text }) => {
    await drawAt(
      "/settings",
      <TooltipProvider>
        <FactRow fact={fact} text={text} marked={false} />
      </TooltipProvider>,
    );
    const row = within(document.getElementById(`setting-${fact}`) as HTMLElement);

    expect([
      row.getByRole("heading", { level: 3 }).textContent,
      row.getByText(text) !== null,
      row.queryAllByRole("code"),
      row.queryAllByRole("textbox"),
      row.queryAllByRole("combobox"),
      row.queryAllByRole("switch"),
      row.queryAllByRole("button", { name: /^Reset/ }),
    ]).toEqual([name, true, [], [], [], [], []]);
  });
});
