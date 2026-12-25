// The hiding of a value runs against a captured stdout: the toolkit tells GitHub's runner to mask a value by a line of stdout that holds the value itself,
// so a run by hand once printed its live token where only the runner should have read it.

import { describe, expect, spyOn, test } from "bun:test";

import { openRun } from "../../../scripts/live/util";

/** The two values a run opens with, made up. */
const ENV = { CLOUDFLARE_API_TOKEN: "example-token-0001", CLOUDFLARE_ACCOUNT_ID: "0".repeat(32) };

/** The value a run hides. */
const SECRET = "example-secret-value";

describe("hiding a value of a live run", () => {
  test.each([
    ["on this machine, nothing of the value reaches stdout, and a line that holds it prints it hidden", {}, []],
    ["under GitHub's runner, the mask reaches stdout, where the runner alone reads it", { GITHUB_ACTIONS: "true" }, [`::add-mask::${SECRET}`]],
  ])("%s", (_what, more, masks) => {
    const written: string[] = [];
    const said: string[] = [];
    const out = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      written.push(String(chunk));

      return true;
    }) as typeof process.stdout.write);
    const log = spyOn(console, "log").mockImplementation((line: string) => void said.push(line));

    try {
      const run = openRun({ ...ENV, ...more });
      run.hide(SECRET);
      run.say(`the value ${SECRET} is hidden`);
    } finally {
      out.mockRestore();
      log.mockRestore();
    }

    expect({ masks: written.map((line) => line.trim()).filter((line) => line.includes(SECRET)), said }).toEqual({ masks, said: ["the value [hidden] is hidden"] });
  });
});
