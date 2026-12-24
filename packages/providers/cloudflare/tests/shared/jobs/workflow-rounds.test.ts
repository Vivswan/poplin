// The last round a job may have, on the simulated Workflow: its id is one Cloudflare takes, and a job that still has more to do there is given up.
// In a file of its own: the instance notes one `copy_failed` row a kind an hour, and the tests of one file share the instance, so the test of the round that fails for good would hide this one's row.

import { introspectWorkflow, introspectWorkflowInstance, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { mostRounds } from "@poplin/core/src/jobs/run-job";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { startRound } from "../../../src/shared/jobs/workflow-jobs";
import { instanceIdOf } from "../../../src/shared/jobs/workflow-rounds";
import { problemsOf, type World, world } from "../worker/support/install";
import { arranged, asked, begin, endedChain, FILES, heldBack, JOB_MS, statusOf, stored } from "./support/chain";

let w: World;

beforeEach(async () => {
  await reset();
  w = await world();
});

describe("the last round of a job", () => {
  // Drift: the cap on rounds is the job's across its chain, not an instance's; one that counted its own steps would let a copy that never ends run an instance a round forever, and an id past Cloudflare's rules would make the last round unreachable.
  test("the last round a job may have is an instance Cloudflare takes, and when it still has more to do the job is given up there, `copy_failed` is noted, and no next instance is started", async () => {
    using _logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { calls, site } = await arranged(w);
    await using jobs = await introspectWorkflow(env.JOBS);
    await heldBack(jobs, [2]);

    const { job } = await begin(calls, site);
    await endedChain(jobs, job, 1);
    await startRound(env.JOBS, job, mostRounds());
    // Looked at once it exists: the simulation logs a look at an instance that does not.
    await using last = await introspectWorkflowInstance(env.JOBS, instanceIdOf(job, mostRounds()));
    await last.waitForStatus("errored");

    expect([await statusOf(job, mostRounds()), await statusOf(job, 1), (await jobs.get()).length, (await asked(calls, site, job)).status, await stored()]).toEqual(["errored", "complete", 2, 404, FILES]);
    expect((await problemsOf(w)).map((problem) => (problem as unknown[]).slice(0, 2))).toEqual([["copy_failed", 1]]);
  }, JOB_MS);
});
