// The reading of a job at Cloudflare runs against a local fake: the live check of a copy trusts its answer, and a state read wrong would pass a copy whose job failed, or fail one that ended, on a real run alone.
// A job is a chain of instances, one a round; a reader of the first instance alone would read a job whose third round failed as done, and count two steps for ninety.

import { describe, expect, test } from "bun:test";

import { readJobRun } from "../../../scripts/live/job-run";
import { withFake } from "../../shared/install/support/fake-cloudflare";
import { refusal, reply } from "../../shared/install/support/replies";

/** The account the fake holds. */
const ACCOUNT = "0".repeat(32);

/** The upload whose job is read. */
const UPLOAD = "k3f9x2ab71qzw0de";

/** Where the fake answers the instance of one round: the Workflow named after the test install's Worker, asked for its status and its count of steps alone. */
const INSTANCES = `GET /accounts/${ACCOUNT}/workflows/poplin-jobs/instances`;

/** What a reading asks for: the instance without its steps. */
const SIMPLE = "?simple=true";

/** What the fake holds of a chain of three instances whose last is in the given state after so many steps: the first two started the next, two steps each. Any other id is none of the account's. */
function chainEndingIn(status: string, steps: number): Parameters<typeof withFake>[0] {
  const held: Readonly<Record<string, { readonly status: string; readonly step_count: number }>> = {
    [`${INSTANCES}/${UPLOAD}${SIMPLE}`]: { status: "complete", step_count: 2 },
    [`${INSTANCES}/${UPLOAD}-2${SIMPLE}`]: { status: "complete", step_count: 2 },
    [`${INSTANCES}/${UPLOAD}-3${SIMPLE}`]: { status, step_count: steps },
  };

  return (asked) => {
    const instance = held[`${asked.method} ${asked.path}`];

    return instance === undefined ? undefined : reply(instance);
  };
}

describe("the job of an upload, read at a local fake of Cloudflare", () => {
  // An instance that started the next round ran two steps; one that ended the job ran its round alone. A reader that took every complete last instance as done would read a job as done between two rounds, before the next instance can be read.
  test.each([
    ["a chain whose last instance ended the job in its one step is done", "complete", 1, "done"],
    ["one whose last instance started a next that cannot be read yet is running", "complete", 2, "running"],
    ["one whose last instance is complete after no step at all ended nothing, and is running", "complete", 0, "running"],
    ["one whose last threw after its round is failed", "errored", 2, "failed"],
    ["one whose last was stopped is failed", "terminated", 1, "failed"],
    ["one whose last waits its turn is running", "queued", 0, "running"],
    ["one whose last is at a step is running", "running", 1, "running"],
  ])("%s, with the steps of every instance counted", async (_what, status, steps, state) => {
    await withFake(chainEndingIn(status, steps), async (connection, asked) => {
      expect<unknown>(await readJobRun(connection, ACCOUNT, UPLOAD)).toEqual({ state, steps: 4 + steps });
      // The chain is read by the round's id, the first by the upload alone, until the id Cloudflare holds no instance under.
      expect(asked.map((entry) => `${entry.method} ${entry.path}`)).toEqual([`${INSTANCES}/${UPLOAD}${SIMPLE}`, `${INSTANCES}/${UPLOAD}-2${SIMPLE}`, `${INSTANCES}/${UPLOAD}-3${SIMPLE}`, `${INSTANCES}/${UPLOAD}-4${SIMPLE}`]);
    });
  });

  // The message of a failed reading reaches a public log: it holds this file's words alone. A refusal that is no missing instance is no end of the chain, or a key gone bad mid-chain would read a running job as done.
  test.each([
    ["a job Cloudflare does not hold", (): Response => refusal(404, 10200, `no instance ${UPLOAD} of the account ${ACCOUNT}`), "no instance"],
    [
      "a chain whose second reading the key may not make",
      (asked: { readonly path: string }): Response => (asked.path.endsWith(`/${UPLOAD}${SIMPLE}`) ? reply({ status: "complete", step_count: 2 }) : refusal(403, 10000, `the key may not read ${UPLOAD}-2`)),
      "refused",
    ],
  ])("%s is told in words that quote nothing Cloudflare said", async (_what, respond, why) => {
    await withFake(respond, async (connection) => {
      expect(await readJobRun(connection, ACCOUNT, UPLOAD).catch((error: unknown) => String(error))).toBe(`Error: the job at Cloudflare could not be read: ${why}`);
    });
  });
});
