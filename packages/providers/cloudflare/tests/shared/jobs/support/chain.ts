// The drive of a job's chain on the simulated Workflow, shared by the tests of the Workflow and of its rounds: an install bound to the Workflow, a copy begun through its API, and the chain read by its ids.

import type { WorkflowIntrospector } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { publishSite } from "@poplin/core/src/actions/publish/publish";
import type { Job } from "@poplin/core/src/jobs/jobs";
import { parseUploadId } from "@poplin/core/src/records/upload";
import { expect, vi } from "vitest";
import { startRound } from "../../../../src/shared/jobs/workflow-jobs";
import { ENDED, instanceIdOf } from "../../../../src/shared/jobs/workflow-rounds";
import { ADMIN, type Answer, type ApiCalls, api, ask, BINDINGS, done, installOf, instance, OWNER, tokenOf, type World } from "../../worker/support/install";

/** The files of the source: more than the first request copies, so its copy takes three rounds of a job more. */
export const FILES = 400;

/** The files one request, or one round, copies of such a source. */
export const A_ROUND = 112;

/** How long a test waits for a job to end, in milliseconds: a chain of three instances copies 400 files while the whole suite runs beside it. A test that ran past its time left its chain running into the next test's storage. */
export const JOB_MS = 90_000;

/** What a step that starts the next round is made to answer where a test holds the chain back: the step's answer is read by nobody, and the simulation keeps a mock only when it is truthy. */
const HELD = "held";

/** The bindings of an install whose Worker is bound to its Workflow. */
const BOUND = { ...BINDINGS, JOBS: env.JOBS };

/** What a request of a copy answers, as far as the tests read it. */
export interface Round {
  readonly site: { readonly files: number; readonly access: string } | null;
  readonly copy: { readonly upload: string; readonly copied: number | null };
}

/** A source of `FILES` files, and the API of an install bound to the Workflow. The clock is set to the runtime's own, as the steps of a job read no test's clock. */
export async function arranged(w: World): Promise<{ readonly calls: ApiCalls; readonly site: { readonly site: string } }> {
  w.clock.now = Date.now();
  const worker = instance(w);
  await ask(worker, `${ADMIN}/api/whoami`, {}, BOUND);
  const pages = Array.from({ length: FILES }, (_page, at) => ({ path: at === 0 ? "index.html" : `pages/${at}.html`, size: 1, contentType: "text/html", open: () => new Blob(["x"]).stream() }));
  const source = await publishSite(await installOf(w), { scope: "admin", holder: OWNER }, { name: "large", files: pages });
  if (!source.ok) throw new Error(`the source was refused: ${source.code}`);

  return { calls: api(worker, await tokenOf(w, "admin"), (input, init) => ask(worker, input, init, BOUND)), site: { site: source.site.id } };
}

/** Begin a copy through the API, and answer the job it started with. */
export async function begin(calls: ApiCalls, site: { readonly site: string }): Promise<{ readonly first: Round; readonly job: Job }> {
  const first = await done<Round>(await calls.sites[":site"].duplicate.$post({ param: site, query: {}, json: { name: "large-copy" } }));
  const upload = parseUploadId(first.copy.upload);
  if (upload === undefined) throw new Error("the copy named no upload");

  return { first, job: { kind: "copy", upload } };
}

/** Ask after a copy. */
export function asked(calls: ApiCalls, site: { readonly site: string }, job: Job): Promise<Answer> {
  return calls.sites[":site"].duplicate.$post({ param: site, query: {}, json: { upload: job.upload } });
}

/** How many objects the bucket holds. */
export async function stored(): Promise<number> {
  return (await BINDINGS.SITES.list()).objects.length;
}

/** The status of one round's instance. */
export async function statusOf(job: Job, round: number): Promise<string> {
  return (await (await env.JOBS.get(instanceIdOf(job, round))).status()).status;
}

/** The statuses of a job's chain, the first round first: as many instances as the introspector has seen started. */
async function chainOf(jobs: WorkflowIntrospector, job: Job): Promise<string[]> {
  const started = (await jobs.get()).length;

  return Promise.all(Array.from({ length: started }, (_link, at) => statusOf(job, at + 1)));
}

/** Wait until a job's chain is `length` instances long and every one has ended, and answer their statuses. A prefix read while the next instance runs is no end. */
export function endedChain(jobs: WorkflowIntrospector, job: Job, length: number): Promise<string[]> {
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
export function heldBack(jobs: WorkflowIntrospector, rounds: readonly number[]): Promise<void> {
  return jobs.modifyAll(async (link) => {
    for (const round of rounds) await link.mockStepResult({ name: `start round ${round}` }, HELD);
  });
}

/** Start one round's instance as the step of the round before it does, and wait until the chain, now that round long, has ended again. */
export async function ranByHand(jobs: WorkflowIntrospector, job: Job, round: number): Promise<string[]> {
  await startRound(env.JOBS, job, round);

  return endedChain(jobs, job, round);
}
