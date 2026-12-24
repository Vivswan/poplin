// The install's jobs on the simulated Workflow, driven as Cloudflare drives them: a copy is a chain of instances, one a round, with no request sent while it runs.
// Without these the job's class, its binding, and the copy's rounds could each pass their own tests and a large copy still never become a site.

import { introspectWorkflow, reset, type WorkflowIntrospector } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { publishSite } from "@poplin/core/src/actions/publish/publish";
import type { Job } from "@poplin/core/src/jobs/jobs";
import { mostRounds } from "@poplin/core/src/jobs/run-job";
import { parseUploadId } from "@poplin/core/src/records/upload";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { startRound } from "../../../src/shared/jobs/workflow-jobs";
import { ENDED, instanceIdOf } from "../../../src/shared/jobs/workflow-rounds";
import { ADMIN, type Answer, type ApiCalls, api, ask, BINDINGS, done, installOf, instance, OWNER, problemsOf, tokenOf, type World, world } from "../worker/support/install";

/** The files of the source: more than the first request copies, so its copy takes three rounds of a job more. */
const FILES = 400;

/** The files one request, or one round, copies of such a source. */
const A_ROUND = 112;

/** How long a test waits for a job to end, in milliseconds: a chain of three instances copies 400 files while the whole suite runs beside it. A test that ran past its time left its chain running into the next test's storage. */
const JOB_MS = 90_000;

/** What a step that starts the next round is made to answer where a test holds the chain back: the step's answer is read by nobody, and the simulation keeps a mock only when it is truthy. */
const HELD = "held";

/** The bindings of an install whose Worker is bound to its Workflow. */
const BOUND = { ...BINDINGS, JOBS: env.JOBS };

let w: World;

/** A source of `FILES` files, and the API of an install bound to the Workflow. The clock is the runtime's own, as the steps of a job read no test's clock. */
async function arranged(): Promise<{ readonly calls: ApiCalls; readonly site: { readonly site: string } }> {
  w.clock.now = Date.now();
  const worker = instance(w);
  await ask(worker, `${ADMIN}/api/whoami`, {}, BOUND);
  const pages = Array.from({ length: FILES }, (_page, at) => ({ path: at === 0 ? "index.html" : `pages/${at}.html`, size: 1, contentType: "text/html", open: () => new Blob(["x"]).stream() }));
  const source = await publishSite(await installOf(w), { scope: "admin", holder: OWNER }, { name: "large", files: pages });
  if (!source.ok) throw new Error(`the source was refused: ${source.code}`);

  return { calls: api(worker, await tokenOf(w, "admin"), (input, init) => ask(worker, input, init, BOUND)), site: { site: source.site.id } };
}

/** What a request of a copy answers, as far as these tests read it. */
interface Round {
  readonly site: { readonly files: number; readonly access: string } | null;
  readonly copy: { readonly upload: string; readonly copied: number | null };
}

/** Begin a copy through the API, and answer the job it started with. */
async function begin(calls: ApiCalls, site: { readonly site: string }): Promise<{ readonly first: Round; readonly job: Job }> {
  const first = await done<Round>(await calls.sites[":site"].duplicate.$post({ param: site, query: {}, json: { name: "large-copy" } }));
  const upload = parseUploadId(first.copy.upload);
  if (upload === undefined) throw new Error("the copy named no upload");

  return { first, job: { kind: "copy", upload } };
}

/** Ask after a copy. */
function asked(calls: ApiCalls, site: { readonly site: string }, job: Job): Promise<Answer> {
  return calls.sites[":site"].duplicate.$post({ param: site, query: {}, json: { upload: job.upload } });
}

async function stored(): Promise<number> {
  return (await BINDINGS.SITES.list()).objects.length;
}

/** The status of one round's instance. */
async function statusOf(job: Job, round: number): Promise<string> {
  return (await (await env.JOBS.get(instanceIdOf(job, round))).status()).status;
}

/** The statuses of a job's chain, the first round first: as many instances as the introspector has seen started. */
async function chainOf(jobs: WorkflowIntrospector, job: Job): Promise<string[]> {
  const started = (await jobs.get()).length;

  return Promise.all(Array.from({ length: started }, (_link, at) => statusOf(job, at + 1)));
}

/** Wait until a job's chain is `length` instances long and every one has ended, and answer their statuses. A prefix read while the next instance runs is no end. */
function endedChain(jobs: WorkflowIntrospector, job: Job, length: number): Promise<string[]> {
  return vi.waitFor(
    async () => {
      const statuses = await chainOf(jobs, job);
      expect(statuses.length).toBe(length);
      expect(statuses.filter((status) => !ENDED.has(status))).toEqual([]);

      return statuses;
    },
    { timeout: JOB_MS, interval: 100 },
  );
}

/** Hold the chain back at the steps that start the given rounds, so a test starts each by hand. */
function heldBack(jobs: WorkflowIntrospector, rounds: readonly number[]): Promise<void> {
  return jobs.modifyAll(async (link) => {
    for (const round of rounds) await link.mockStepResult({ name: `start round ${round}` }, HELD);
  });
}

/** Start one round's instance as the step of the round before it does, and wait until the chain, now that round long, has ended again. */
async function ranByHand(jobs: WorkflowIntrospector, job: Job, round: number): Promise<string[]> {
  await startRound(env.JOBS, job, round);

  return endedChain(jobs, job, round);
}

beforeEach(async () => {
  await reset();
  w = await world();
});

describe("a copy as a job", () => {
  // Drift: Cloudflare counts an instance's calls to its services per invocation and promises a step no count of its own, so rounds as steps of one instance may share one budget.
  // A chain that broke after its first link, or a round run in the instance before it, would leave every large copy an upload that runs out.
  test("a copy of 400 files is a chain of three instances, named by its upload and then by its rounds, and is a private site with every file once the last ends, with no request sent meanwhile", async () => {
    const { calls, site } = await arranged();
    await using jobs = await introspectWorkflow(env.JOBS);

    const { first, job } = await begin(calls, site);
    const chain = await endedChain(jobs, job, 3);
    const after = await done<Round>(await asked(calls, site, job));

    expect([first.site, first.copy.copied, chain]).toEqual([null, A_ROUND, ["complete", "complete", "complete"]]);
    expect([after.site, after.copy.copied, await stored(), await problemsOf(w)]).toEqual([{ ...after.site, files: FILES, access: "private" }, FILES, 2 * FILES, []]);
  }, JOB_MS);

  // Drift: an instance that did a round more than its own would take two rounds' calls in one invocation; a start step that threw on the id it had taken already would, replayed, give up a copy that was running.
  test("each instance copies one round's files, and a start step run twice, or after its instance ended, starts no second instance", async () => {
    const { calls, site } = await arranged();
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

  // Drift: Cancel must be true whoever runs the copy. A stop that ended the first instance alone would leave a later round copying files nobody wants,
  // and a round that read no record first would copy a cancelled copy's files back after Cancel removed them.
  test("a cancel while the second instance runs ends it past the first, the copy never becomes a site, and the next round's instance started after the cancel copies nothing", async () => {
    const { calls, site } = await arranged();
    await using jobs = await introspectWorkflow(env.JOBS);
    await heldBack(jobs, [2, 3]);
    // The second round fails at every try and waits ten seconds between two, so its instance is still running when the cancel reaches it.
    await jobs.modifyAll(async (link) => {
      await link.mockStepError({ name: "round 2" }, new Error("the bucket is slow"));
    });

    const { job } = await begin(calls, site);
    await endedChain(jobs, job, 1);
    await startRound(env.JOBS, job, 2);
    await done(await calls.uploads[":upload"].$delete({ param: { upload: job.upload }, query: {} }));
    const [cancelled, cancelledStored] = [await endedChain(jobs, job, 2), await stored()];
    const [three, threeStored] = [await ranByHand(jobs, job, 3), await stored()];
    const listed = await done<{ sites: unknown[] }>(await calls.sites.$get({ query: {} }));

    expect([cancelled, cancelledStored, three, threeStored]).toEqual([["complete", "terminated"], FILES, ["complete", "terminated", "complete"], FILES]);
    expect([(await asked(calls, site, job)).status, listed.sites.length, await problemsOf(w)]).toEqual([404, 1, []]);
  }, JOB_MS);

  // Drift: nobody watches a job; a round that fails for good and is not given up leaves the copy's files in the bucket and an upload "copying" for a day, with nothing in Problems, and a chain that went on past it would copy for a copy that was given up.
  test("a round that fails at every try is given up after the last: its instance ends in error, no next instance is started, the copy's files are removed, and the problem `copy_failed` is noted once", async () => {
    using _logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { calls, site } = await arranged();
    await using jobs = await introspectWorkflow(env.JOBS);
    await jobs.modifyAll(async (link) => {
      await link.disableRetryDelays();
      await link.mockStepError({ name: "round 2" }, new Error("the bucket is away"));
    });

    const { job } = await begin(calls, site);
    const chain = await endedChain(jobs, job, 2);

    expect([chain, (await asked(calls, site, job)).status, await stored(), (await problemsOf(w)).map((problem) => (problem as unknown[]).slice(0, 2))]).toEqual([["complete", "errored"], 404, FILES, [["copy_failed", 1]]]);
  }, JOB_MS);

  // Drift: the cap on rounds is the job's across its chain, not an instance's; one that counted its own steps would let a copy that never ends run an instance a round forever, and an id past Cloudflare's rules would make the last round unreachable.
  test("the last round a job may have is an instance Cloudflare takes, and when it still has more to do the job is given up there and no next instance is started", async () => {
    using _logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { calls, site } = await arranged();
    await using jobs = await introspectWorkflow(env.JOBS);
    await heldBack(jobs, [2]);

    const { job } = await begin(calls, site);
    await endedChain(jobs, job, 1);
    await startRound(env.JOBS, job, mostRounds());
    const [, last] = await jobs.get();
    if (last === undefined) throw new Error("the last round's instance was not started");

    await last.waitForStatus("errored");

    // The problem is read in the test of the round that fails: the instance notes one row a kind an hour, and the tests of a file share the instance.
    expect([await statusOf(job, mostRounds()), await statusOf(job, 1), (await jobs.get()).length, (await asked(calls, site, job)).status, await stored()]).toEqual(["errored", "complete", 2, 404, FILES]);
  }, JOB_MS);
});
