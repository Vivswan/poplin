// The row of the bucket on the Settings screen: the server's one line of where the files are, shown as it came, with nothing to save.

import { clearPage } from "../../lib/support/page";

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { BucketRow, type Storage } from "@/settings/row/bucket-row";

import { drawAt } from "../../lib/support/router";

/** A bucket of the person's own, as the server states it. Its line is one no client could build from the facts beside it, so the test tells a row that shows the server's words from one that writes its own. */
const OWN: Storage = { kind: "own-bucket", bucket: "my-bucket", endpoint: "s3.us-east-1.amazonaws.com", prefix: "poplin/", direct_uploads: true, text: "the server's own words for a bucket of yours" };

/** The bucket bound to the install, the same way. */
const MADE: Storage = { kind: "provider-bucket", text: "the server's own words for the install's bucket" };

afterEach(cleanup);
afterAll(clearPage);

describe("the row of the bucket", () => {
  // Drift: the row is the one place the dashboard says where the files are, and the words are the server's. A row that built its own line would say "straight to it" of a bucket whose uploads go through the install.
  // A field, a key, or a Reset here would read as a setting a Save could change, which nothing can after the install.
  test.each([
    { name: "a bucket of the person's own", storage: OWN },
    { name: "the bucket bound to the install", storage: MADE },
  ])("shows the server's line for $name beside the name Bucket, with no key, no field, and nothing to reset", async ({ storage }) => {
    await drawAt(
      "/settings",
      <TooltipProvider>
        <BucketRow storage={storage} marked={false} />
      </TooltipProvider>,
    );
    const row = within(document.getElementById("setting-bucket") as HTMLElement);

    expect([
      row.getByRole("heading", { level: 3 }).textContent,
      row.getByText(storage.text) !== null,
      row.queryAllByRole("code"),
      row.queryAllByRole("textbox"),
      row.queryAllByRole("combobox"),
      row.queryAllByRole("switch"),
      row.queryAllByRole("button", { name: /^Reset/ }),
    ]).toEqual(["Bucket", true, [], [], [], [], []]);
  });
});
