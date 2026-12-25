// The verdict of the retry probe is read from step histories written by hand, its steps and its analytics from answers written by hand, and its settling of the copy against an install in memory.
// The owner acts on the one line: a shared count read as open would keep six attempts a round in place over a count that ends at the fourth, and a copy left behind takes the install's default expiry, which may be never.

import { describe, expect, spyOn, test } from "bun:test";
import { SHOWN_UPLOAD } from "@poplin/core/src/actions/publish/show-upload";
import { DELETED_SITE } from "@poplin/core/src/actions/sites/delete";
import { DUPLICATED_SITE } from "@poplin/core/src/actions/sites/duplicate";
import { LISTED_SITES } from "@poplin/core/src/actions/sites/list";
import type { UploadId } from "@poplin/core/src/records/upload";
import type { InstanceGetResponse } from "cloudflare/resources/workflows/instances/instances";

import { createClient, type Fetch } from "../../../../../cli/src/client/client";
import {
  type Attempt,
  beginCopy,
  type Invocations,
  invocationsOf,
  meteredFetches,
  probe,
  publishPages,
  type Query,
  type Reached,
  readHeld,
  settleCopy,
  type StepRun,
  stepsOf,
  sweepNamed,
  takeBack,
  type TrackedCopy,
  type Verdict,
  verdictOf,
  withToken,
} from "../../../scripts/live/retry-probe";
import type { Stop } from "../../../scripts/live/util";
import { openRun } from "../../../scripts/live/util";
import { faultOf } from "../../../src/shared/worker/fault";
import { openSqlInstall } from "../../live/support/sql-install";
import { withFake } from "../../shared/install/support/fake-cloudflare";
import { reply } from "../../shared/install/support/replies";

/** The account the fake holds. */
const ACCOUNT = "0".repeat(32);

/** Where the fake answers the Workflow's instances: the Workflow named after the test install's Worker. */
const INSTANCES = `/accounts/${ACCOUNT}/workflows/poplin-jobs/instances`;

/** An attempt that ended well. */
const WELL: Attempt = { ended: "well" };

/** An attempt that ended with the fault a round throws, of no words: its cause is hidden. */
const FAILED: Attempt = { ended: "failed", error: "Error: poplin: a round of a job failed (Error)" };

/** An attempt that ended with the fault a round throws, with the listed words of what was thrown: visibly another cause than the count. */
const OTHER: Attempt = { ended: "failed", error: "Error: poplin: a round of a job failed (Error): D1_ERROR, database is locked" };

/** An attempt that ended with the Worker not starting, which the step throws in words of its own, not through the fault: a cause shown. */
const NOT_STARTED: Attempt = { ended: "failed", error: "Error: poplin: a round of a job failed: the install did not start (binding)" };

/** An attempt that ended with the fault of no words that names the kind of its cause too: hidden all the same. */
const CAUSED: Attempt = { ended: "failed", error: "Error: poplin: a round of a job failed (Error, caused by TypeError)" };

/** An attempt that ended with D1's own limit error, as the fault passes it on: its prefix alone, which names no cause. */
const D1_SWALLOWED: Attempt = { ended: "failed", error: `Error: ${faultOf("a round of a job failed", new Error("D1_ERROR: Too many API requests by single Worker invocation")).message}` };

/** An attempt that ended with an error of the engine's, no fault of the Worker's, ending in a parenthesis: a cause shown. */
const TIMED_OUT: Attempt = { ended: "failed", error: "Error: the step timed out (10 minutes)" };

/** An attempt that ended as the Workers runtime ends an invocation past its count of calls. */
const PAST_COUNT: Attempt = { ended: "failed", error: "Error: Too many subrequests." };

/** An attempt that ended as D1 ends one. */
const D1_PAST_COUNT: Attempt = { ended: "failed", error: "Error: Too many API requests by single Worker invocation" };

/** An attempt that ended with a limit error the Worker's fault swallowed: what the probe reads of one in production. */
const SWALLOWED: Attempt = { ended: "failed", error: `Error: ${faultOf("a round of a job failed", new Error("Too many subrequests.")).message}` };

/** What every open verdict ends with: the attempt a shared count would end, at a full round under poplin's own lines, and the fault that keeps no words of a limit error. */
const WOULD =
  "A shared count would end attempt 4 of a full round at the earliest, were every attempt to spend the whole 290 calls of 1,000: a retry copies only what is still missing. " +
  "The Worker's fault keeps no words of a limit error, so one inside a round reads as a failure of no words: the analytics' invocations stopped past a limit stand beside the attempts.";

/** The retry policy every step of a job is run with, as the instance states it. */
const CONFIG = { retries: { delay: "10 seconds", limit: 5, backoff: "exponential" }, timeout: "10 minutes" } as const;

/** The files one request copies on a bucket the Worker is bound to, which the store in memory declares the budget of too. */
const A_ROUND = 112;

/** What the install says of an upload: `held` while it shows it, else the code of its refusal. */
async function uploadState(client: ReturnType<typeof createClient>, upload: string): Promise<string> {
  const shown = await client.call(SHOWN_UPLOAD, (api) => api.uploads[":upload"].$get({ param: { upload }, query: {} }));
  if (shown.ok) return "held";

  return shown.failure.kind === "refused" ? shown.failure.code : shown.failure.kind;
}

/** One step of the one instance. */
function step(name: string, ...attempts: readonly Attempt[]): StepRun {
  return { instance: "k3f9x2ab71qzw0de", step: name, attempts };
}

/** A moment of the one minute the instances ran in. */
function at(seconds: number): string {
  return `2026-12-25T00:00:${String(seconds).padStart(2, "0")}Z`;
}

/** One attempt as an instance states it, started at a second of the minute: ended well, or with an error. */
function attempt(second: number, error?: string): InstanceGetResponse.UnionMember0.Attempt {
  return { start: at(second), end: at(second + 1), success: error === undefined, error: error === undefined ? null : { name: "Error", message: error } };
}

/** One step as an instance states it. */
function stepOf(name: string, attempts: readonly InstanceGetResponse.UnionMember0.Attempt[], type: "step" | "rollback" = "step"): InstanceGetResponse.UnionMember0 {
  return { type, name, attempts: [...attempts], config: CONFIG, start: at(0), end: at(59), output: null, success: true };
}

/** An install opened, a token of it, and the ways the probe reaches it; `lossy` stands between the probe and the install where a test gives one. */
async function opened(lossy?: (install: Fetch) => Fetch): Promise<{ readonly install: Awaited<ReturnType<typeof openSqlInstall>>; readonly reach: Reached; readonly client: ReturnType<typeof createClient> }> {
  const install = await openSqlInstall();
  const token = await install.addToken("the retry probe");
  const fetch = lossy === undefined ? install.fetch : lossy(install.fetch);
  const reach = { server: install.server, token, fetch, cleanup: fetch, query: (sql: string, params: readonly string[]) => install.sql(sql, params) };

  return { install, reach, client: createClient(reach) };
}

/** The names of the sites outside the trash, and of the ones in it. */
async function allSites(client: ReturnType<typeof createClient>): Promise<string[][]> {
  const names = async (trash: string): Promise<string[]> => {
    const listed = await client.call(LISTED_SITES, (api) => api.sites.$get({ query: { trash, limit: "100" } }));
    if (!listed.ok) throw new Error(`the sites could not be listed: ${listed.failure.kind}`);

    return listed.value.sites.map((site) => site.name).sort();
  };

  return [await names("false"), await names("true")];
}

describe("the verdict of the retry probe", () => {
  test.each<readonly [what: string, steps: readonly StepRun[], kind: Verdict["kind"], line: string]>([
    [
      "a limit error at the earliest crossing, attempt 4, after a first attempt that failed visibly otherwise: shared, naming the step and the attempt",
      [step("round 2", OTHER, FAILED, FAILED, PAST_COUNT, WELL)],
      "shared",
      'Verdict: shared. Attempt 4 of the step "round 2" ended past one invocation\'s count of calls, and a round alone fits it: the attempts of a step count against one invocation.',
    ],
    [
      "D1's own words for the count read the same, and an attempt after the earliest crossing counts too",
      [step("round 2", OTHER, FAILED, FAILED, FAILED, D1_PAST_COUNT, WELL)],
      "shared",
      'Verdict: shared. Attempt 5 of the step "round 2" ended past one invocation\'s count of calls, and a round alone fits it: the attempts of a step count against one invocation.',
    ],
    [
      "a limit error on attempt 2 comes before any crossing was possible, two full rounds staying under the limit on one count: open, and the line says so",
      [step("round 2", OTHER, PAST_COUNT, WELL)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 3, steps run more than once: 1, the most attempts of one: 3, later attempts that failed with no visible limit error: 0, " +
        `steps whose later attempt ended past the count before 4 rounds could have spent one count, which no fewer full rounds bring to 1,000: 1. ${WOULD}`,
    ],
    [
      "a step whose first limit error came before the crossing had a round too large on its own: limit errors at the crossing after it answer open all the same",
      [step("round 2", OTHER, PAST_COUNT, PAST_COUNT, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 0, " +
        `steps whose later attempt ended past the count before 4 rounds could have spent one count, which no fewer full rounds bring to 1,000: 1. ${WOULD}`,
    ],
    [
      "a limit error on attempt 3 comes before any crossing was possible too",
      [step("round 2", OTHER, FAILED, D1_PAST_COUNT, WELL)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 1, " +
        `steps whose later attempt ended past the count before 4 rounds could have spent one count, which no fewer full rounds bring to 1,000: 1. ${WOULD}`,
    ],
    [
      "a first attempt that failed before its round opened spent no calls: a limit error on attempt 4 after it comes with three rounds' calls at most, and answers open",
      [step("round 2", NOT_STARTED, FAILED, FAILED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 2, " +
        `steps whose later attempt ended past the count before 4 rounds could have spent one count, which no fewer full rounds bring to 1,000: 1. ${WOULD}`,
    ],
    [
      "the same first attempt, a cause shown, with the limit error on attempt 5, the fourth round's: shared, the attempt named by its own number",
      [step("round 2", NOT_STARTED, FAILED, FAILED, FAILED, PAST_COUNT)],
      "shared",
      'Verdict: shared. Attempt 5 of the step "round 2" ended past one invocation\'s count of calls, and a round alone fits it: the attempts of a step count against one invocation.',
    ],
    [
      "a first attempt of hidden cause before a limit error at the crossing still answers open: the guard on the first attempt holds past the crossing rule",
      [step("round 2", FAILED, FAILED, FAILED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 2, " +
        `steps whose later attempt ended past the count after a first attempt of hidden cause: 1. ${WOULD}`,
    ],
    [
      "a first attempt past the count before a limit error at the crossing still answers open",
      [step("round 2", PAST_COUNT, FAILED, FAILED, PAST_COUNT)],
      "open",
      `Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 2. ${WOULD}`,
    ],
    [
      "an engine's error ending in a parenthesis is no fault of the Worker's: a cause shown, and an attempt past the count at the crossing answers shared",
      [step("round 2", TIMED_OUT, FAILED, FAILED, PAST_COUNT)],
      "shared",
      'Verdict: shared. Attempt 4 of the step "round 2" ended past one invocation\'s count of calls, and a round alone fits it: the attempts of a step count against one invocation.',
    ],
    [
      "a round of two digits runs a round all the same: the crossing on it answers shared",
      [step("round 12", OTHER, FAILED, FAILED, PAST_COUNT)],
      "shared",
      'Verdict: shared. Attempt 4 of the step "round 12" ended past one invocation\'s count of calls, and a round alone fits it: the attempts of a step count against one invocation.',
    ],
    // Drift: Cloudflare's logs append a counter to a step's name, so the round step reads `round 2-1`; a pattern of the bare name would set every live round aside and never answer shared.
    [
      "the round step as the logs name it, the counter appended: the crossing on it answers shared",
      [step("round 2-1", OTHER, FAILED, FAILED, PAST_COUNT)],
      "shared",
      'Verdict: shared. Attempt 4 of the step "round 2-1" ended past one invocation\'s count of calls, and a round alone fits it: the attempts of a step count against one invocation.',
    ],
    // Drift: the crossing is reckoned on the round's 290 calls an attempt; the handoff and the give-up spend a few, and a fourth attempt of either past the count answered shared on the round's sum.
    [
      "the handoff to the next instance runs no round: a limit error on its fourth attempt answers open, the step counted apart from the rounds",
      [step("start round 2-1", OTHER, FAILED, FAILED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 2, " +
        `steps that run no round, the handoff or the give-up, whose later attempt ended past the count, which spend a few calls of their own: 1. ${WOULD}`,
    ],
    [
      "the give-up runs no round either: the same history answers open",
      [step("give up-1", OTHER, FAILED, FAILED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 4, steps run more than once: 1, the most attempts of one: 4, later attempts that failed with no visible limit error: 2, " +
        `steps that run no round, the handoff or the give-up, whose later attempt ended past the count, which spend a few calls of their own: 1. ${WOULD}`,
    ],
    [
      "D1's own limit error comes through the fault as its prefix alone, which names no cause: hidden, so a later attempt past the count answers open",
      [step("round 2", D1_SWALLOWED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 2, steps run more than once: 1, the most attempts of one: 2, later attempts that failed with no visible limit error: 0, " +
        `steps whose later attempt ended past the count after a first attempt of hidden cause: 1. ${WOULD}`,
    ],
    [
      "a first attempt of the fault of no words that names its cause's kind is hidden all the same: open",
      [step("round 2", CAUSED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 2, steps run more than once: 1, the most attempts of one: 2, later attempts that failed with no visible limit error: 0, " +
        `steps whose later attempt ended past the count after a first attempt of hidden cause: 1. ${WOULD}`,
    ],
    [
      "a first attempt of hidden cause may have been a limit error itself: a later one past the count then answers open, and the line says so",
      [step("round 2", FAILED, PAST_COUNT)],
      "open",
      "Verdict: open. Steps read: 1, attempts: 2, steps run more than once: 1, the most attempts of one: 2, later attempts that failed with no visible limit error: 0, " +
        `steps whose later attempt ended past the count after a first attempt of hidden cause: 1. ${WOULD}`,
    ],
    [
      "a first attempt that ended past the count is a round too large, not a retry: open",
      [step("round 2", PAST_COUNT, WELL)],
      "open",
      `Verdict: open. Steps read: 1, attempts: 2, steps run more than once: 1, the most attempts of one: 2, later attempts that failed with no visible limit error: 0. ${WOULD}`,
    ],
    [
      "every attempt past the count is the same round too large, each attempt with a count of its own: open, the limit errors left out of the failures of no words",
      [step("round 2", PAST_COUNT, PAST_COUNT)],
      "open",
      `Verdict: open. Steps read: 1, attempts: 2, steps run more than once: 1, the most attempts of one: 2, later attempts that failed with no visible limit error: 0. ${WOULD}`,
    ],
    [
      "retries that ended otherwise: open, with the steps and the attempts counted",
      [step("round 2", FAILED, FAILED, WELL), step("start round 3", WELL), { ...step("round 3", FAILED, WELL), instance: "k3f9x2ab71qzw0de-2" }],
      "open",
      `Verdict: open. Steps read: 3, attempts: 6, steps run more than once: 2, the most attempts of one: 3, later attempts that failed with no visible limit error: 1. ${WOULD}`,
    ],
    [
      "a limit error the Worker's fault swallowed reads as open, the attempt counted among those of no words: the probe cannot see it, which the line says",
      [step("round 2", FAILED, FAILED, FAILED, SWALLOWED, WELL)],
      "open",
      `Verdict: open. Steps read: 1, attempts: 5, steps run more than once: 1, the most attempts of one: 5, later attempts that failed with no visible limit error: 3. ${WOULD}`,
    ],
    ["no retry at all: open, with the attempts the reading rests on", [step("round 2", WELL), step("start round 3", WELL)], "open", `Verdict: open. Steps read: 2, attempts: 2; no step ran more than once, so no retry was met. ${WOULD}`],
    ["no step read at all: open, saying so", [], "open", `Verdict: open. Steps read: 0, attempts: 0; no step ran more than once, so no retry was met. ${WOULD}`],
  ])("%s", (_what, steps, kind, line) => {
    expect(verdictOf(steps)).toEqual({ kind, line });
  });
});

describe("the fault as the probe reads it", () => {
  // Drift: the premise of the hidden-cause rule is what the Worker's fault keeps of D1's limit error; a fault that kept the phrase would make the rule moot, and one that kept nothing would read the same as any other.
  test("the fault keeps D1's prefix of its limit error and nothing of the phrase, and keeps the words of another D1 error", () => {
    expect([D1_SWALLOWED.ended === "failed" && D1_SWALLOWED.error, `Error: ${faultOf("a round of a job failed", new Error("D1_ERROR: database is locked")).message}`]).toEqual([
      "Error: poplin: a round of a job failed (Error): D1_ERROR",
      "Error: poplin: a round of a job failed (Error): D1_ERROR, database is locked",
    ]);
  });
});

describe("the steps of an instance", () => {
  test("the steps and the rollbacks are read with their attempts in the order they started, each error as `name: message`; a sleep, a wait, and a termination are no steps", () => {
    const instance: Pick<InstanceGetResponse, "steps"> = {
      steps: [
        stepOf("round 2", [attempt(10), attempt(0, "poplin: a round of a job failed (Error)")]),
        { type: "sleep", name: "a pause", start: at(11), end: at(20), finished: true, error: null },
        { type: "waitForEvent", name: "a wait", start: at(20), end: at(30), finished: true, error: null, output: undefined },
        stepOf("start round 3", [attempt(31), { start: at(32), end: null, success: null, error: null }]),
        stepOf("undo", [attempt(40)], "rollback"),
        { type: "termination", trigger: { source: "api" } },
      ],
    };

    expect(stepsOf("k3f9x2ab71qzw0de", instance)).toEqual([
      step("round 2", { ended: "failed", error: "Error: poplin: a round of a job failed (Error)" }, WELL),
      step("start round 3", WELL, { ended: "not yet" }),
      step("undo", WELL),
    ]);
  });

  /** A fake that lists so many instances along a cursor, a hundred a page, and answers each instance with one step, but for the ids it holds no more. */
  function holding(ids: readonly string[], gone: readonly string[] = []): (asked: { readonly method: string; readonly path: string }) => Response | undefined {
    return (asked) => {
      const url = new URL(asked.path, "http://localhost");
      if (url.pathname === INSTANCES) {
        const from = Number(url.searchParams.get("cursor") ?? "0");
        const page = ids.slice(from, from + 100);
        const next = from + 100 < ids.length ? { cursor: String(from + 100) } : { cursor: null };

        return Response.json({ success: true, errors: [], messages: [], result: page.map((id) => ({ id })), result_info: { count: page.length, per_page: 100, ...next } });
      }

      const id = url.pathname.slice(`${INSTANCES}/`.length);

      return ids.includes(id) && !gone.includes(id) ? reply({ status: "complete", steps: [stepOf(`round of ${id}`, [attempt(0)])] }) : undefined;
    };
  }

  /** What the fake was asked of its list: the parameters of each list call, and how many instances were read. */
  function askedOf(asked: readonly { readonly path: string }[]): { readonly lists: (string | null)[][]; readonly instances: number } {
    const urls = asked.map((entry) => new URL(entry.path, "http://localhost"));
    const lists = urls.filter((url) => url.pathname === INSTANCES).map((url) => [url.searchParams.get("date_start"), url.searchParams.get("per_page"), url.searchParams.get("cursor")]);

    return { lists, instances: urls.filter((url) => url.pathname.startsWith(`${INSTANCES}/`)).length };
  }

  // Drift: a reader of the first page alone would call the three days whole and miss a retry on the second page; the list's page numbers and total are deprecated as inaccurate, so the cursor leads.
  test("the instances held from the last three days are read along the list's cursor to its end, each with its steps", async () => {
    const held = Array.from({ length: 101 }, (_id, at) => `k3f9x2ab71qzw0de-${at + 2}`);

    await withFake(holding(held), async (connection, asked) => {
      const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), connection };
      const read = await readHeld(run, Date.parse("2026-12-25T12:00:00Z"));

      expect(read).toEqual({ steps: held.map((id) => ({ instance: id, step: `round of ${id}`, attempts: [WELL] })), read: 101, missing: 0, truncated: false });
      expect(askedOf(asked)).toEqual({ lists: [["2026-12-22T12:00:00Z", "100", null], ["2026-12-22T12:00:00Z", "100", "100"]], instances: 101 });
    });
  });

  // Drift: a cap that read two hundred and spoke for three days would hide a retry in the two hundred and first.
  test("a list of more instances than are read stops at the cap, reads no further page, and says the list held more", async () => {
    const held = Array.from({ length: 201 }, (_id, at) => `k3f9x2ab71qzw0de-${at + 2}`);

    await withFake(holding(held), async (connection, asked) => {
      const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), connection };
      const read = await readHeld(run, Date.parse("2026-12-25T12:00:00Z"));
      if ("kind" in read) throw new Error("the instances were not read");

      expect([read.steps.length, read.read, read.missing, read.truncated]).toEqual([200, 200, 0, true]);
      expect(askedOf(asked)).toEqual({ lists: [["2026-12-22T12:00:00Z", "100", null], ["2026-12-22T12:00:00Z", "100", "100"]], instances: 200 });
    });
  });

  // Drift: an instance the list names and Cloudflare holds no more (its three days ran out between the two readings) was counted as read.
  test("an instance the list names and Cloudflare no longer holds is counted apart, not among the ones read", async () => {
    const gone = "k3f9x2ab71qzw0de-2";
    const held = ["k3f9x2ab71qzw0de", gone, "m8d2q7hj41nvz3ab"];

    await withFake(holding(held, [gone]), async (connection) => {
      const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), connection };

      expect(await readHeld(run, Date.parse("2026-12-25T12:00:00Z"))).toEqual({
        steps: held.filter((id) => id !== gone).map((id) => ({ instance: id, step: `round of ${id}`, attempts: [WELL] })),
        read: 2,
        missing: 1,
        truncated: false,
      });
    });
  });
});

describe("the analytics of the copy's span", () => {
  test.each<readonly [what: string, answer: unknown, read: Invocations | Stop]>([
    [
      "the invocations of every status are added up, and the ones stopped past a limit counted apart",
      { data: { viewer: { accounts: [{ groups: [{ sum: { requests: 3, subrequests: 460 }, dimensions: { status: "success" } }, { sum: { requests: 1, subrequests: 1000 }, dimensions: { status: "exceededResources" } }] }] } } },
      { requests: 4, subrequests: 1460, stopped: 1 },
    ],
    ["a key that may not read the dataset is told the permission", { errors: [{ message: "unauthorized", extensions: { code: "authz" } }] }, { kind: "skipped", needs: "the token permission Account Analytics: Read" }],
    [
      "errors beside data are read first: the data is no answer",
      { data: { viewer: { accounts: [{ groups: [] }] } }, errors: [{ message: "timeout", extensions: { code: "timeout" } }] },
      { kind: "failed", what: "the analytics answered with errors" },
    ],
    ["an answer in no form this reads is a failure", { data: { viewer: {} } }, { kind: "failed", what: "the analytics answered in no form this reads" }],
  ])("%s", (_what, answer, read) => {
    expect(invocationsOf(answer)).toEqual(read);
  });
});

describe("settling the copy, on an install in memory that runs a copy's rounds with each asking", () => {
  /** An install, a client of it, and the requests it was sent. */
  async function reached(): Promise<{ readonly install: Awaited<ReturnType<typeof openSqlInstall>>; readonly client: ReturnType<typeof createClient>; readonly reach: Reached; readonly sent: string[] }> {
    const install = await openSqlInstall();
    const token = await install.addToken("the retry probe");
    const sent: string[] = [];
    const fetch: Fetch = (input, init) => {
      sent.push(`${init.method ?? "GET"} ${new URL(input).pathname}`);

      return install.fetch(input, init);
    };
    const reach = { server: install.server, token, fetch, cleanup: fetch, query: (sql: string, params: readonly string[]) => install.sql(sql, params) };

    return { install, client: createClient(reach), reach, sent };
  }

  /** How many objects the install's bucket holds. */
  async function stored(install: Awaited<ReturnType<typeof openSqlInstall>>): Promise<number> {
    return (await install.store.list({ prefix: "" })).objects.length;
  }

  /** The names of the sites outside the trash, or inside it. */
  async function sites(client: ReturnType<typeof createClient>, trash = false): Promise<string[]> {
    const listed = await client.call(LISTED_SITES, (api) => api.sites.$get({ query: { trash: String(trash), limit: "100" } }));
    if (!listed.ok) throw new Error(`the sites could not be listed: ${listed.failure.kind}`);

    return listed.value.sites.map((site) => site.name).sort();
  }

  /** Ask after a copy, which on this install runs its next round: whether it is a site now. */
  async function advanced(client: ReturnType<typeof createClient>, source: string, upload: string): Promise<boolean> {
    const asked = await client.call(DUPLICATED_SITE, (api) => api.sites[":site"].duplicate.$post({ param: { site: source }, json: { upload } }));
    if (!asked.ok) throw new Error(`the copy could not be asked after: ${asked.failure.kind}`);

    return asked.value.site !== null;
  }

  /** Publish the source and begin its copy. */
  async function begun(reach: Reached, client: ReturnType<typeof createClient>, files: number): Promise<{ readonly source: string; readonly upload: TrackedCopy & { readonly upload: string } }> {
    const source = await publishPages(reach, "live-probe-source", files);
    if ("kind" in source) throw new Error(`the source was not published: ${JSON.stringify(source)}`);

    const copy = await beginCopy(client, source.id, "live-probe-copy");
    if ("kind" in copy) throw new Error(`the copy was not begun: ${JSON.stringify(copy)}`);

    return { source: source.id, upload: { upload: copy.upload, ended: true } };
  }

  // Drift: a copy that became a site before the probe saw its job end was left behind, with the install's default expiry; the giving up of its upload is refused as finished, which names the site.
  test.each([
    ["seen to end", true],
    ["ended unseen", false],
  ])("a copy that became a site, %s: the site is removed, and the source stays for its own removal", async (_how, ended) => {
    const { client, reach } = await reached();
    const { source, upload } = await begun(reach, client, A_ROUND + 1);
    const whole = await advanced(client, source, upload.upload);

    expect([whole, await sites(client)]).toEqual([true, ["live-probe-copy", "live-probe-source"]]);
    expect(await settleCopy(client, source, { ...upload, ended })).toBeUndefined();
    // Removed for good: a copy moved to the trash would keep its files and come back.
    expect([await sites(client), await sites(client, true)]).toEqual([["live-probe-source"], []]);
  }, 60_000);

  test("a copy whose job ended with files still missing is given up, and settling it again finds nothing to do", async () => {
    const { client, reach } = await reached();
    const { source, upload } = await begun(reach, client, 2 * A_ROUND + 1);

    expect(await uploadState(client, upload.upload)).toBe("held");
    expect([await settleCopy(client, source, upload), await settleCopy(client, source, upload)]).toEqual([undefined, undefined]);
    expect([await sites(client), await uploadState(client, upload.upload)]).toEqual([["live-probe-source"], "not_found"]);
  }, 60_000);

  // Drift: a copy whose rounds all failed is given up by its job, and the give-up's removal of its files can fail or stop short; the upload then answers nobody, and the files sat in the bucket past a green run.
  test("a copy given up by its job with files left behind: settling it gives it up once more, which removes them", async () => {
    const { install, client, reach } = await reached();
    const { source, upload } = await begun(reach, client, 2 * A_ROUND + 1);
    await install.sql("UPDATE uploads SET state = 'abandoned', manifest = '{}' WHERE id = ?", [upload.upload]);
    const before = await stored(install);

    expect([before > 2 * A_ROUND + 1, await settleCopy(client, source, upload)]).toEqual([true, undefined]);
    expect([await stored(install), await sites(client), await uploadState(client, upload.upload)]).toEqual([2 * A_ROUND + 1, ["live-probe-source"], "not_found"]);
  }, 60_000);

  // Drift: an asking after the copy that got no answer to use (the install answering 503 for a moment) ended the settling before the giving up, and the copy stayed while the source and the token went.
  test("an asking after the copy that gets no answer to use still gives the copy up", async () => {
    const sent: string[] = [];
    const fetch: Fetch = async (input, init) => {
      sent.push(`${init.method ?? "GET"} ${new URL(input).pathname}`);
      if (init.method === "DELETE") return Response.json({ left: [] });

      return Response.json({ error: { code: "unavailable", message: "a moment" } }, { status: 503 });
    };
    const client = createClient({ server: "https://poplin.example.com", token: "example-token-0001", fetch });

    expect(await settleCopy(client, "s1t2e3i4d5x6y7z8", { upload: "k3f9x2ab71qzw0de" as UploadId, ended: true })).toBeUndefined();
    expect(sent).toEqual(["POST /api/sites/s1t2e3i4d5x6y7z8/duplicate", "DELETE /api/uploads/k3f9x2ab71qzw0de"]);
  });

  // Drift: a removal that answers what it left is no removal; a settling that read only the status would end green over files in the bucket.
  test("a give-up that leaves files is the settling's own failure", async () => {
    const sent: string[] = [];
    const fetch: Fetch = async (input, init) => {
      const path = new URL(input).pathname;
      sent.push(`${init.method ?? "GET"} ${path}`);
      if (init.method === "DELETE") return Response.json({ left: ["uploads/k3f9x2ab71qzw0de/"] });

      return Response.json({ error: { code: "not_found", message: "no such upload" } }, { status: 404 });
    };
    const client = createClient({ server: "https://poplin.example.com", token: "example-token-0001", fetch });

    expect(await settleCopy(client, "s1t2e3i4d5x6y7z8", { upload: "k3f9x2ab71qzw0de" as UploadId, ended: true })).toEqual({ kind: "failed", what: "the upload was given up and the install kept some of its files" });
    expect(sent).toEqual(["POST /api/sites/s1t2e3i4d5x6y7z8/duplicate", "DELETE /api/uploads/k3f9x2ab71qzw0de"]);
  });

  test("a copy whose job did not end is given up without asking after it, and no copy is tracked before one began", async () => {
    const { client, reach, sent } = await reached();
    const { source, upload } = await begun(reach, client, 2 * A_ROUND + 1);
    const before = sent.length;

    expect([await settleCopy(client, source, { upload: undefined }), sent.length]).toEqual([undefined, before]);
    expect([await settleCopy(client, source, { ...upload, ended: false }), sent.slice(before)]).toEqual([undefined, [`DELETE /api/uploads/${upload.upload}`]]);
    expect([await sites(client), await uploadState(client, upload.upload)]).toEqual([["live-probe-source"], "not_found"]);
  }, 60_000);
});

describe("taking back what a run made, by its own names", () => {
  /** The run's own name in these tests, which names its source and, under it, its copy. */
  const OWN = "live-probe-test";

  /** Publish sites of the given names, one page each. */
  async function published(reach: Reached, ...names: readonly string[]): Promise<void> {
    for (const name of names) {
      const site = await publishPages(reach, name, 1);
      if ("kind" in site) throw new Error(`${name} was not published`);
    }
  }

  /** A fetch that lets the install begin a copy, keeps the upload the probe never hears of, and loses the reply. */
  function losingStart(begun: string[]): (install: Fetch) => Fetch {
    return (install) => async (input, init) => {
      const answer = await install(input, init);
      const starting = init.method === "POST" && new URL(input).pathname.endsWith("/duplicate") && typeof init.body === "string" && !init.body.includes("upload");
      if (!starting) return answer;

      begun.push(((await answer.json()) as { copy: { upload: string } }).copy.upload);

      throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    };
  }

  /** Publish the source and begin its copy with the start's reply lost: the upload as the test alone knows it, and the source. */
  async function lostStart(reach: Reached, client: ReturnType<typeof createClient>, begun: string[]): Promise<{ readonly source: string; readonly upload: string }> {
    const source = await publishPages(reach, OWN, A_ROUND + 1);
    if ("kind" in source) throw new Error("the source was not published");

    const started = await beginCopy(client, source.id, `${OWN}-copy`);
    const [upload] = begun;
    if (!("kind" in started) || upload === undefined) throw new Error("the copy's start answered, where its reply was to be lost");

    return { source: source.id, upload };
  }

  /** Ask after a copy, which on this install runs its next round: whether it is a site now. */
  async function completed(client: ReturnType<typeof createClient>, source: string, upload: string): Promise<boolean> {
    const asked = await client.call(DUPLICATED_SITE, (api) => api.sites[":site"].duplicate.$post({ param: { site: source }, json: { upload } }));

    return asked.ok && asked.value.site !== null;
  }

  // Drift: every run by hand was `local-1`, and the sweep matched a prefix: one sweep removed two runs' sources and a site named a little longer.
  test("the sweep removes the two names given and nothing else: another run whose name begins the same, and a site named a little longer, stay", async () => {
    const { reach, client } = await opened();
    await published(reach, OWN, `${OWN}-copy`, `${OWN}-other`, `${OWN}2`, `${OWN}2-copy`);

    expect([await sweepNamed(client, [OWN, `${OWN}-copy`]), await allSites(client)]).toEqual([undefined, [[`${OWN}-other`, `${OWN}2`, `${OWN}2-copy`], []]]);
  }, 60_000);

  // Drift: a copy whose start's reply was lost had an upload the probe never learned, outside its cleanup: pending, it could become a site kept for good once the run was gone.
  test("a copy whose start's reply was lost, still pending on the way out, is found in the database by its name and given up, its files with it; the source goes by name, a site of another name stays", async () => {
    const begun: string[] = [];
    const { install, reach, client } = await opened(losingStart(begun));
    await published(reach, "live-other");
    const { source, upload } = await lostStart(reach, client, begun);
    const before = (await install.store.list({ prefix: "" })).objects.length;

    expect([before > A_ROUND + 2, await takeBack(client, reach.query, source, { upload: undefined }, OWN)]).toEqual([true, []]);
    expect([await allSites(client), (await install.store.list({ prefix: "" })).objects.length, await uploadState(client, upload)]).toEqual([[["live-other"], []], 1, "not_found"]);
  }, 60_000);

  // Drift: the database was asked for pending copies alone, and a copy its job had given up with files left behind, never learned by the run, kept them.
  test("a copy whose start's reply was lost and whose job gave it up with files left is found in the database too, and given up once more, which removes them", async () => {
    const begun: string[] = [];
    const { install, reach, client } = await opened(losingStart(begun));
    const { source, upload } = await lostStart(reach, client, begun);
    await install.sql("UPDATE uploads SET state = 'abandoned', manifest = '{}' WHERE id = ?", [upload]);
    const before = (await install.store.list({ prefix: "" })).objects.length;

    expect([before > A_ROUND + 1, await takeBack(client, reach.query, source, { upload: undefined }, OWN)]).toEqual([true, []]);
    expect([await allSites(client), (await install.store.list({ prefix: "" })).objects.length, await uploadState(client, upload)]).toEqual([[[], []], 0, "not_found"]);
  }, 60_000);

  // Drift: a copy that became a site between the reading of the pending copies and its giving up was left as that site.
  test("a copy whose start's reply was lost, and which becomes a site while the way out is at work, is removed as that site", async () => {
    const begun: string[] = [];
    const { reach, client } = await opened(losingStart(begun));
    const { source, upload } = await lostStart(reach, client, begun);
    // The database answers the copy as pending, and the copy is whole before the answer is acted on.
    const racing: Query = async (sql, params) => {
      const rows = await reach.query(sql, params);
      if (!(await completed(client, source, upload))) throw new Error("the copy did not become a site");

      return rows;
    };

    expect([await takeBack(client, racing, source, { upload: undefined }, OWN), await allSites(client)]).toEqual([[], [[], []]]);
  }, 60_000);

  // Drift: a publish whose finish's replies were all lost failed after the install had made the site, and the probe returned before any cleanup: the site stayed.
  test("the probe, when its publish fails after the install made the site, still takes the site back by name, and answers the publish's own failure", async () => {
    const { reach, client } = await opened((install) => async (input, init) => {
      const answer = await install(input, init);
      if (init.method === "POST" && new URL(input).pathname.endsWith("/finish")) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });

      return answer;
    });
    const quiet = [spyOn(console, "log").mockImplementation(() => undefined), spyOn(process.stdout, "write").mockImplementation((() => true) as typeof process.stdout.write)];

    try {
      // No Cloudflare stands behind the run: the reading of the held instances is refused, which the probe notes and goes on from.
      await withFake(() => undefined, async (connection) => {
        const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), connection };

        // The code is the CLI's own for a request that got no answer; the probe's words are what is pinned.
        expect([await probe(run, reach, OWN), await allSites(client)]).toEqual([{ kind: "failed", what: expect.stringMatching(/^publishing the site exited \d+$/) }, [[], []]]);
      });
    } finally {
      for (const spy of quiet) spy.mockRestore();
    }
  }, 60_000);

  // Drift: the database was asked for copies alone, and a publish given up before its finish, with the giving up's reply lost or its files left, kept an upload of the source's name with no site to sweep.
  test("a publish that failed before its finish, its giving up unanswered, leaves an upload of the source's name with files: found in the database and given up, pending and once marked given up", async () => {
    let files = 0;
    // The CLI's own giving up during the publish is what gets no answer; the way out's requests after it reach the install.
    let publishing = true;
    const { install, reach, client } = await opened((installFetch) => async (input, init) => {
      const path = new URL(input).pathname;
      if (publishing && init.method === "PUT" && path.endsWith("/file")) {
        files += 1;
        if (files > 50) return Response.json({ error: { code: "forbidden", message: "held" } }, { status: 403 });
      }

      if (publishing && init.method === "DELETE" && path.startsWith("/api/uploads/")) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });

      return installFetch(input, init);
    });
    const failed = await publishPages(reach, OWN, A_ROUND + 1);
    publishing = false;
    const pending = await install.sql("SELECT id FROM uploads WHERE state = 'pending'");
    const stored = async (): Promise<number> => (await install.store.list({ prefix: "" })).objects.length;

    expect(["kind" in failed, pending.length, (await stored()) > 0, await takeBack(client, reach.query, undefined, { upload: undefined }, OWN), await stored()]).toEqual([true, 1, true, [], 0]);

    // The same publish once more, its upload then marked given up as the CLI's giving up marks one whose removal of the files stopped short.
    [files, publishing] = [0, true];
    const second = await publishPages(reach, `${OWN}-second`, A_ROUND + 1);
    publishing = false;
    await install.sql("UPDATE uploads SET state = 'abandoned', manifest = '{}' WHERE state = 'pending'");
    // The first upload's record stays given up until the install's sweep; the second's is the one marked here.
    const abandoned = await install.sql("SELECT id FROM uploads WHERE state = 'abandoned' AND json_extract(plan, '$.site.name') = ?", [`${OWN}-second`]);

    expect(["kind" in second, abandoned.length, (await stored()) > 0, await takeBack(client, reach.query, undefined, { upload: undefined }, `${OWN}-second`), await stored(), await allSites(client)]).toEqual([true, 1, true, [], 0, [[], []]]);
  }, 60_000);

  test("a run that made nothing of its own removes nothing: no site of another name is touched, and no removal is sent", async () => {
    const sent: string[] = [];
    const { reach, client } = await opened((install) => (input, init) => {
      sent.push(`${init.method ?? "GET"} ${new URL(input).pathname}`);

      return install(input, init);
    });
    await published(reach, "live-other");
    const before = sent.length;

    expect([await takeBack(client, reach.query, undefined, { upload: undefined }, OWN), sent.slice(before).filter((line) => line.startsWith("DELETE")), await allSites(client)]).toEqual([[], [], [["live-other"], []]]);
  }, 60_000);
});

describe("the copy's chain, read against an install in memory and a fake of Cloudflare", () => {
  /** The run's own name in these tests. */
  const OWN = "live-probe-chain";

  /** The first instance's steps: its round, and the start of the second. */
  const FIRST: readonly InstanceGetResponse.UnionMember0[] = [stepOf("round 1-1", [attempt(0)]), stepOf("start round 2-1", [attempt(10)])];

  /** The second instance's steps, where the fake answers them: the round that made the site. */
  const SECOND: readonly InstanceGetResponse.UnionMember0[] = [stepOf("round 2-1", [attempt(20)])];

  /** The second instance's steps as a chain the job's reading did not see: a round with more to do, and the start of a third. */
  const LONGER: readonly InstanceGetResponse.UnionMember0[] = [stepOf("round 2-1", [attempt(20)]), stepOf("start round 3-1", [attempt(30)])];

  /** The steps the job's reading counts of each instance: the first started the second, the second ended the job. */
  const COUNTED: Readonly<Record<number, number>> = { 1: 2, 2: 1 };

  /** The round an instance's path names: the first by the upload alone, a later one by `-n` after it. */
  function roundOf(path: string): number {
    const later = /-(\d+)$/.exec(path)?.[1];

    return later === undefined ? 1 : Number(later);
  }

  /**
   * A fake holding the job's chain of two instances, three steps: the job's reading sees both, and the detailed reading gets the first, and the second as given, each counting its own steps.
   * Any id past them, the list of the held instances, and the analytics are refused.
   */
  function chainOf(second: readonly InstanceGetResponse.UnionMember0[] | undefined): Parameters<typeof withFake>[0] {
    const whole: Readonly<Record<number, readonly InstanceGetResponse.UnionMember0[] | undefined>> = { 1: FIRST, 2: second };

    return (asked) => {
      const url = new URL(asked.path, "http://localhost");
      if (!url.pathname.startsWith(`${INSTANCES}/`)) return undefined;

      const round = roundOf(url.pathname);
      const count = COUNTED[round];
      if (url.searchParams.get("simple") === "true") return count === undefined ? undefined : reply({ status: "complete", step_count: count });

      const steps = whole[round];

      return steps === undefined ? undefined : reply({ status: "complete", end: at(59), step_count: steps.length, steps: [...steps] });
    };
  }

  /** The probe run over the fake: what it came to, its lines of the job and the verdict, the detailed readings it asked of the chain with the upload's id taken out, and the sites left. */
  async function probed(fake: Parameters<typeof withFake>[0]): Promise<readonly [ended: Verdict["kind"] | Stop, said: readonly string[], detailed: readonly string[], sites: readonly string[][]]> {
    const { reach, client } = await opened();
    const said: string[] = [];
    const outcomes: (readonly [Verdict["kind"] | Stop, string[]])[] = [];

    await withFake(fake, async (connection, asked) => {
      const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), connection, say: (line: string) => void said.push(line), annotate: () => undefined };
      const ended = await probe(run, reach, OWN);
      const urls = asked.map((entry) => new URL(entry.path, "http://localhost"));
      const detailed = urls.filter((url) => url.pathname.startsWith(`${INSTANCES}/`) && !url.searchParams.has("simple")).map((url) => url.pathname.slice(`${INSTANCES}/`.length).replace(/^[a-z0-9]{16}/, "<upload>"));
      outcomes.push([ended, detailed]);
    });

    const [outcome] = outcomes;
    if (outcome === undefined) throw new Error("the probe did not run");

    return [outcome[0], said.filter((line) => line.startsWith("The job:") || line.startsWith("Verdict:")), outcome[1], await allSites(client)];
  }

  // Drift: the job's reading saw two instances with three steps, the detailed reading found the first alone and took the refusal of the second as the chain's end, and the probe answered open with exit 0 over attempts it never examined.
  test.each<readonly [what: string, second: readonly InstanceGetResponse.UnionMember0[] | undefined, ended: Verdict["kind"] | Stop, said: readonly string[], detailed: readonly string[]]>([
    [
      "both readings answer the two instances, and the id past them is refused: the chain is whole, and the verdict given",
      SECOND,
      "open",
      ["The job: 2 instances, 3 steps, 3 attempts.", `Verdict: open. Steps read: 3, attempts: 3; no step ran more than once, so no retry was met. ${WOULD}`],
      ["<upload>", "<upload>-2", "<upload>-3"],
    ],
    [
      "the detailed reading is refused the second instance: the run stops short of any verdict, naming both counts, and takes back what it made",
      undefined,
      { kind: "failed", what: "the job's chain was read short: its instances held 3 steps when the job ended, and 1 instance with 2 were read" },
      [],
      ["<upload>", "<upload>-2"],
    ],
    [
      "the detailed reading counts more steps than the job's reading did: the chain is not the one that ended, and the run stops short all the same",
      LONGER,
      { kind: "failed", what: "the job's chain was read long: its instances held 3 steps when the job ended, and 2 instances with 4 were read" },
      [],
      ["<upload>", "<upload>-2", "<upload>-3"],
    ],
  ])("%s", async (_what, second, ended, said, detailed) => {
    expect(await probed(chainOf(second))).toEqual([ended, said, detailed, [[], []]]);
  }, 120_000);
});

describe("the run's token", () => {
  /** The database the fake holds. */
  const DATABASE = "d".repeat(32);

  // Drift: a seed whose INSERT committed and whose reply was lost ended the run before the token's removal, and the row stayed usable for its hour.
  test("a seed whose reply is lost after its row is stored still has this run's token removed by its stamped note, another run's kept, and the run ends with the seeding's own failure", async () => {
    const install = await openSqlInstall();
    await install.addToken("another run's token");
    // The fake database is the install's own: every statement runs there, and the INSERT's reply alone is lost after it ran, once; the call is sent again, and the row is there already.
    let inserted = false;
    const respond = async (entry: { readonly method: string; readonly path: string; readonly body: unknown }): Promise<Response | undefined> => {
      if (entry.method !== "POST" || entry.path !== `/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`) return undefined;

      const { sql, params } = entry.body as { sql: string; params?: readonly (string | number | null)[] };
      if (!sql.startsWith("INSERT")) return reply([{ results: await install.sql(sql, params ?? []), success: true, meta: {} }]);

      if (!inserted) await install.sql(sql, params ?? []);

      inserted = true;

      return new Response("", { status: 502 });
    };

    await withFake(respond, async (connection) => {
      const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), id: "local-1-teststamp", connection, annotate: () => undefined };
      const ended = await withToken(run, DATABASE, async () => "open");
      const notes = (await install.sql("SELECT note FROM tokens ORDER BY note")).map((row) => row.note);

      expect([typeof ended === "object" && ended.kind, notes]).toEqual(["failed", ["another run's token"]]);
    });
  });
});

describe("the run's token, when its removal is answered as failed", () => {
  /** The database the fake holds. */
  const DATABASE = "d".repeat(32);

  // Drift: the removal of the token read the call's own success alone, and a DELETE the database refused inside a call the API took, answered as a failed result, left the token active while the run ended well.
  test("a DELETE answered as a failed statement leaves the token, and the run ends with that failure, the token named", async () => {
    const install = await openSqlInstall();
    const said: string[] = [];
    const respond = async (entry: { readonly method: string; readonly path: string; readonly body: unknown }): Promise<Response | undefined> => {
      if (entry.method !== "POST" || entry.path !== `/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`) return undefined;

      const { sql, params } = entry.body as { sql: string; params?: readonly (string | number | null)[] };
      // The statement the database refused did not run: the fixture answers it as the API does, a result marked failed inside a call it took.
      if (sql.startsWith("DELETE")) return reply([{ results: [], success: false }]);

      return reply([{ results: await install.sql(sql, params ?? []), success: true, meta: {} }]);
    };

    await withFake(respond, async (connection) => {
      const run = { ...openRun({ CLOUDFLARE_API_TOKEN: "test-key", CLOUDFLARE_ACCOUNT_ID: ACCOUNT }), id: "local-1-teststamp", connection, annotate: (_level: string, text: string) => void said.push(text) };
      const ended = await withToken(run, DATABASE, async () => "open");
      const notes = (await install.sql("SELECT note FROM tokens")).map((row) => row.note);

      expect([ended, notes, said]).toEqual([
        { kind: "failed", what: "the database answered the statement as failed" },
        ["live check local-1-teststamp"],
        ["This run's token was not removed: the database answered the statement as failed; its row runs out in an hour."],
      ]);
    });
  });
});

describe("the meters of the run", () => {
  /** The spending requests a publish of 113 files makes on the install in memory: a write for each file and the finish; the begin, the tickets, and whoami spend nothing. */
  const PUBLISH_SPENDS = A_ROUND + 2;

  /** The working allowance of the run, in bucket writes and listings. */
  const WORKING = 250;

  // Drift: every repeated finish drew on the cleanup's allowance, the ones the CLI sends after resending missing files included, so a publish could pass the working allowance unseen.
  test("a finish repeated before the upload is given up is a working request; one after the giving up is the cleanup's", async () => {
    const reached: string[] = [];
    const install: Fetch = async (input, init) => {
      reached.push(`${init.method ?? "GET"} ${new URL(input).pathname}`);

      return Response.json({});
    };
    const meters = meteredFetches(install);
    const finish = "https://poplin.example.com/api/uploads/k3f9x2ab71qzw0de/finish";
    for (let file = 0; file < WORKING - 2; file += 1) await meters.working(`https://files.example.com/${file}`, { method: "PUT" });

    const repeated = [(await meters.working(finish, { method: "POST" })).status, (await meters.working(finish, { method: "POST" })).status];
    const held = (await meters.working(finish, { method: "POST" })).status;
    const gaveUp = (await meters.working("https://poplin.example.com/api/uploads/k3f9x2ab71qzw0de", { method: "DELETE" })).status;
    const recovered = (await meters.working(finish, { method: "POST" })).status;

    expect([repeated, held, gaveUp, recovered]).toEqual([[200, 200], 403, 200, 200]);
    expect(reached.slice(WORKING - 2)).toEqual(["POST /api/uploads/k3f9x2ab71qzw0de/finish", "POST /api/uploads/k3f9x2ab71qzw0de/finish", "DELETE /api/uploads/k3f9x2ab71qzw0de", "POST /api/uploads/k3f9x2ab71qzw0de/finish"]);
  });

  // Drift: a finish whose reply was lost as the working allowance's last request had its asking once more held back, and the CLI's publish failed over a site the install had made: untracked, so never removed.
  test("a publish whose finish is the working allowance's last request, and whose reply is lost, still tracks the site through the finish asked once more on the cleanup's allowance, and the site is removed", async () => {
    const install = await openSqlInstall();
    const token = await install.addToken("the retry probe");
    let lost = 0;
    const lossy: Fetch = async (input, init) => {
      const url = new URL(input);
      if (url.origin === "https://files.example.com") return new Response("");

      const answer = await install.fetch(input, init);
      if (init.method === "POST" && url.pathname.endsWith("/finish") && lost === 0) {
        lost += 1;

        throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
      }

      return answer;
    };
    const meters = meteredFetches(lossy);
    for (let file = 0; file < WORKING - PUBLISH_SPENDS; file += 1) await meters.working(`https://files.example.com/${file}`, { method: "PUT" });

    const reach = { server: install.server, token, fetch: meters.working, cleanup: meters.cleanup, query: (sql: string, params: readonly string[]) => install.sql(sql, params) };
    const site = await publishPages(reach, "live-probe-source", A_ROUND + 1);
    if ("kind" in site) throw new Error(`the publish was not tracked: ${JSON.stringify(site)}`);

    const spent = (await meters.working("https://files.example.com/one-more", { method: "PUT" })).status;
    const sweeper = createClient({ ...reach, fetch: meters.cleanup });
    const removed = await sweeper.call(DELETED_SITE, (api) => api.sites[":site"].$delete({ param: { site: site.id }, query: { no_trash: "true" } }));
    const listed = await sweeper.call(LISTED_SITES, (api) => api.sites.$get({ query: { trash: "false", limit: "100" } }));

    expect([lost, spent, removed.ok, listed.ok && listed.value.sites.length, meters.stopped()]).toEqual([1, 403, true, 0, "the run passed its ceiling of 250 bucket writes and lists"]);
  }, 60_000);

  // Drift: a publish that resent files spent the run's whole allowance before the cleanup, whose removals were then held back on this machine, and the source stayed.
  test("a run that spends its working allowance still has its cleanup's requests reach the install, and the stop names the working allowance", async () => {
    const reached: string[] = [];
    const install: Fetch = async (input, init) => {
      reached.push(`${init.method ?? "GET"} ${new URL(input).pathname}`);

      return Response.json({});
    };
    const meters = meteredFetches(install);
    const statuses: number[] = [];
    // The files of a publish on their way to the bucket itself: 250 is the run's allowance, the 225 files and a few listings.
    for (let file = 0; file < 251; file += 1) statuses.push((await meters.working(`https://files.example.com/${file}`, { method: "PUT" })).status);

    const removal = await meters.working("https://poplin.example.com/api/sites/s1t2e3i4d5x6y7z8", { method: "DELETE" });
    const asking = await meters.cleanup("https://poplin.example.com/api/sites/s1t2e3i4d5x6y7z8/duplicate", { method: "POST", body: JSON.stringify({ upload: "k3f9x2ab71qzw0de" }) });

    expect([statuses.filter((status) => status === 200).length, statuses.at(-1), removal.status, asking.status]).toEqual([250, 403, 200, 200]);
    expect([reached.length, reached.slice(-2), meters.stopped()]).toEqual([252, ["DELETE /api/sites/s1t2e3i4d5x6y7z8", "POST /api/sites/s1t2e3i4d5x6y7z8/duplicate"], "the run passed its ceiling of 250 bucket writes and lists"]);
  });
});
