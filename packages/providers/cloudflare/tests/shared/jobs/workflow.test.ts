// The install's jobs on the simulated Workflow, driven as Cloudflare drives them: a copy is a chain of instances, one a round, with no request sent while it runs.
// Without these the job's class, its binding, and the copy's rounds could each pass their own tests and a large copy still never become a site.

import { introspectWorkflow, introspectWorkflowInstance, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { startRound } from "../../../src/shared/jobs/workflow-jobs";
import { instanceIdOf } from "../../../src/shared/jobs/workflow-rounds";
import { done, problemsOf, type World, world } from "../worker/support/install";
import { A_ROUND, arranged, asked, begin, endedChain, FILES, heldBack, JOB_MS, ranByHand, type Round, stored } from "./support/chain";

/** The tries a step of a job has: one, and the five Cloudflare runs it again after. */
const TRIES = 6;

let w: World;

beforeEach(async () => {
  await reset();
  w = await world();
});

describe("a copy as a job", () => {
  // Drift: Cloudflare counts an instance's calls to its services per invocation and promises a step no count of its own, so rounds as steps of one instance may share one budget.
  // A chain that broke after its first link, or a round run in the instance before it, would leave every large copy an upload that runs out.
  test("a copy of 400 files is a chain of three instances, named by its upload and then by its rounds, and is a private site with every file once the last ends, with no request sent meanwhile", async () => {
    const { calls, site } = await arranged(w);
    await using jobs = await introspectWorkflow(env.JOBS);

    const { first, job } = await begin(calls, site);
    const chain = await endedChain(jobs, job, 3);
    const after = await done<Round>(await asked(calls, site, job));

    expect([first.site, first.copy.copied, chain]).toEqual([null, A_ROUND, ["complete", "complete", "complete"]]);
    expect([after.site, after.copy.copied, await stored(), await problemsOf(w)]).toEqual([{ ...after.site, files: FILES, access: "private" }, FILES, 2 * FILES, []]);
  }, JOB_MS);

  // Drift: an instance that did a round more than its own would take two rounds' calls in one invocation; a start step that threw on the id it had taken already would, replayed, give up a copy that was running.
  test("each instance copies one round's files, and a start step run twice, or after its instance ended, starts no second instance", async () => {
    const { calls, site } = await arranged(w);
    await using jobs = await introspectWorkflow(env.JOBS);
    await heldBack(jobs, [2, 3]);

    const { job } = await begin(calls, site);
    const [one, oneStored] = [await endedChain(jobs, job, 1), await stored()];
    // Round 2 is started three times: here, again at once by `ranByHand` while its instance runs, and once more below after it ended.
    await startRound(env.JOBS, job, 2);
    const [two, twoStored] = [await ranByHand(jobs, job, 2), await stored()];
    await startRound(env.JOBS, job, 2);
    const [three, threeStored] = [await ranByHand(jobs, job, 3), await stored()];
    const after = await done<Round>(await asked(calls, site, job));

    expect([one, oneStored, two, twoStored]).toEqual([["complete"], FILES + 2 * A_ROUND, ["complete", "complete"], FILES + 3 * A_ROUND]);
    expect([three, threeStored, after.site?.files, await problemsOf(w)]).toEqual([["complete", "complete", "complete"], 2 * FILES, FILES, []]);
  }, JOB_MS);

  // Drift: Cancel must be true whoever runs the copy. During a handoff two instances may run, the one starting the next and the next itself; a stop that ended the first running instance alone
  // would leave the next copying files nobody wants, and a round that read no record first would copy a cancelled copy's files back after Cancel removed them.
  test("a cancel while two instances run past a completed one ends both, the copy never becomes a site, and the next round's instance started after the cancel copies nothing", async () => {
    const { calls, site } = await arranged(w);
    await using jobs = await introspectWorkflow(env.JOBS);
    // The second instance's start step and the third's round fail at every try and wait ten seconds between two, so both are still running, past the completed first, when the cancel reaches them.
    await jobs.modifyAll(async (link) => {
      await link.mockStepError({ name: "start round 3" }, new Error("the Workflow is slow"));
      await link.mockStepError({ name: "round 3" }, new Error("the bucket is slow"));
    });

    const { job } = await begin(calls, site);
    // The second round's files are stored once the second instance exists and has run its round; an instance is looked at only once it exists, as the simulation logs a look at one that does not.
    await vi.waitFor(async () => expect(await stored()).toBe(FILES + 3 * A_ROUND), { timeout: JOB_MS, interval: 100 });
    await using one = await introspectWorkflowInstance(env.JOBS, instanceIdOf(job, 1));
    await one.waitForStatus("complete");
    await using two = await introspectWorkflowInstance(env.JOBS, instanceIdOf(job, 2));
    await two.waitForStatus("running");
    await startRound(env.JOBS, job, 3);
    await using three = await introspectWorkflowInstance(env.JOBS, instanceIdOf(job, 3));
    await three.waitForStatus("running");
    await done(await calls.uploads[":upload"].$delete({ param: { upload: job.upload }, query: {} }));
    const [cancelled, cancelledStored] = [await endedChain(jobs, job, 3), await stored()];
    const [four, fourStored] = [await ranByHand(jobs, job, 4), await stored()];
    const listed = await done<{ sites: unknown[] }>(await calls.sites.$get({ query: {} }));

    expect([cancelled, cancelledStored, four, fourStored]).toEqual([["complete", "terminated", "terminated"], FILES, ["complete", "terminated", "terminated", "complete"], FILES]);
    expect([(await asked(calls, site, job)).status, listed.sites.length, await problemsOf(w)]).toEqual([404, 1, []]);
  }, JOB_MS);

  // Drift: Cloudflare runs a round that fails again, five times, each time as the same step of the same instance; a limit set lower, or a try named as a step of its own, would give a copy up over a passing fault.
  test("a round that fails five times is run a sixth, and the copy is a site with every file once", async () => {
    const { calls, site } = await arranged(w);
    await using jobs = await introspectWorkflow(env.JOBS);
    await jobs.modifyAll(async (link) => {
      await link.disableRetryDelays();
      await link.mockStepError({ name: "round 2" }, new Error("the bucket is slow"), TRIES - 1);
    });

    const { job } = await begin(calls, site);
    const chain = await endedChain(jobs, job, 3);
    const after = await done<Round>(await asked(calls, site, job));

    expect([chain, after.site?.files, await stored(), await problemsOf(w)]).toEqual([["complete", "complete", "complete"], FILES, 2 * FILES, []]);
  }, JOB_MS);

  // Drift: nobody watches a job; a round that fails for good and is not given up leaves the copy's files in the bucket and an upload "copying" for a day, with nothing in Problems, and a chain that went on past it would copy for a copy that was given up.
  test("a round that fails at all six tries is given up after the last: its instance ends in error, no next instance is started, the copy's files are removed, and the problem `copy_failed` is noted once", async () => {
    using _logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { calls, site } = await arranged(w);
    await using jobs = await introspectWorkflow(env.JOBS);
    await jobs.modifyAll(async (link) => {
      await link.disableRetryDelays();
      await link.mockStepError({ name: "round 2" }, new Error("the bucket is away"), TRIES);
    });

    const { job } = await begin(calls, site);
    const chain = await endedChain(jobs, job, 2);

    expect([chain, (await asked(calls, site, job)).status, await stored(), (await problemsOf(w)).map((problem) => (problem as unknown[]).slice(0, 2))]).toEqual([["complete", "errored"], 404, FILES, [["copy_failed", 1]]]);
  }, JOB_MS);
});
