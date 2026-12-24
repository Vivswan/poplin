// The Workflow that runs the install's jobs: one instance a round, each starting the next round's, so a job is a chain of instances.
//
//   the round step     one round of the job, held to what one request may ask of the database and of the bucket
//   a step that fails  Cloudflare runs it again, five times, each after a longer wait; a round finds what is left from the records and the bucket, so a second run copies only the files still missing
//   after the fifth    one more step gives the job up: what it was making is removed, and the failure noted as a problem of the install
//   a round with more  a second step starts the next round's instance; the chain ends where a round says the job is done, or where it is given up
//
// Cloudflare counts an instance's calls to its services per invocation, 1,000 on the free plan, and "Steps within a Workflow are not invocations": the rounds of a job as steps of one instance may share one request's budget.
// An instance a round is held to the budget whether or not consecutive steps share an invocation.
// https://developers.cloudflare.com/workflows/reference/limits/, https://developers.cloudflare.com/workflows/reference/pricing/, and https://developers.cloudflare.com/workflows/build/rules-of-workflows/
//
// Cloudflare keeps what a step throws, with the instance. A step's failure is therefore thrown as its fault: fixed words and places in the code, and no message, which may hold a site's id.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { meterNoted } from "@poplin/core/src/actions/install/problems";
import type { Install } from "@poplin/core/src/actions/records";
import { JOB, type Job } from "@poplin/core/src/jobs/jobs";
import { failJob, mostRounds, runJob } from "@poplin/core/src/jobs/run-job";
import * as v from "valibot";

import type { Bindings } from "../worker/bindings";
import { faultOf, logFault } from "../worker/fault";
import type { Started } from "../worker/start";
import { startRound } from "./workflow-jobs";
import { roundOf } from "./workflow-rounds";

/** How a step that throws is run again: five times, the first after ten seconds and each later one after twice the wait. */
const RETRY = { retries: { limit: 5, delay: "10 seconds", backoff: "exponential" }, timeout: "10 minutes" } as const;

/** What a round that failed is thrown as. */
const ROUND_FAILED = "a round of a job failed";

/** What a job that could not be given up is thrown as. */
const GIVE_UP_FAILED = "a job that failed was not given up";

/** What a round whose next round could not be started is thrown as. */
const START_FAILED = "the next round of a job was not started";

/** What a step whose Worker threw while starting is thrown as. */
const WORKER_FAILED = "the Worker did not start for a step of a job";

/** What a job whose last round still had more to do is given up as. */
const DID_NOT_END = "the job did not end in its rounds";

/**
 * Do one step's work, with what it throws written to the log and thrown as the step's fault.
 *
 * @param what - what the step is thrown as when it fails, in fixed words
 * @throws {Error} the fault of whatever the work threw
 */
async function faulted<Result>(what: string, work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    logFault(what, error);

    throw faultOf(what, error);
  }
}

/**
 * Do one step's work on the install, with every listing of the bucket counted against the day as a request's are.
 *
 * @param what - what the step is thrown as when it fails, in fixed words
 * @throws {Error} the fault of whatever the work threw; or that the install did not start
 */
async function onInstall<Result>(started: Started, what: string, work: (install: Install) => Promise<Result>): Promise<Result> {
  if (!started.ok) throw new Error(`poplin: ${what}: the install did not start (${started.failure.kind})`);

  const meter = meterNoted(started.instance.install);

  try {
    return await faulted(what, () => work({ ...started.instance.install, store: meter.store }));
  } finally {
    await meter.settle().catch((error: unknown) => logFault("the day's count of writes to the bucket was not written", error));
  }
}

/**
 * Run one round of a job, as one step does.
 *
 * @returns `more` while another round is needed, and `done` once the job has ended
 * @throws {Error} the round's fault: Cloudflare runs the step again
 */
export function roundStep(started: Started, job: Job): Promise<"more" | "done"> {
  return onInstall(started, ROUND_FAILED, (install) => runJob(install, job));
}

/**
 * Give up a job whose round failed for good, as the last step of its instance does.
 *
 * @param failure - what the round's last try threw
 * @throws {Error} the fault of a job that could not be given up: what it made stays until the sweep removes it
 */
export function giveUpStep(started: Started, job: Job, failure: unknown): Promise<void> {
  return onInstall(started, GIVE_UP_FAILED, (install) => failJob(install, job, failure));
}

/**
 * Start the next round's instance, as the last step of an instance whose round had more to do does.
 *
 * @throws {Error} the start's fault: Cloudflare runs the step again
 */
function startStep(workflow: Workflow<Job>, job: Job, round: number): Promise<void> {
  return faulted(START_FAILED, () => startRound(workflow, job, round));
}

/**
 * Make the Workflow class of one Worker.
 *
 * @param starting - starts the Worker's instance, or answers the one that is started
 * @returns the class Cloudflare makes an instance of for each round of a job. Its `run` ends once the round is done or the next round's instance is started, and throws for a round that failed or that was the last the job may have, after it gave the job up
 */
export function jobsEntrypoint(starting: (env: Bindings) => Promise<Started>): new (ctx: ExecutionContext, env: Bindings) => WorkflowEntrypoint<Bindings, unknown> {
  return class extends WorkflowEntrypoint<Bindings, unknown> {
    override async run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<void> {
      const parsed = v.safeParse(JOB, event.payload);
      if (!parsed.success) throw new NonRetryableError("poplin: the instance holds no job");

      const job: Job = parsed.output;
      const round = roundOf(job, event.instanceId);
      if (round === undefined) throw new NonRetryableError("poplin: the instance's id names no round of its job");

      const { JOBS: workflow } = this.env;
      if (workflow === undefined) throw new NonRetryableError("poplin: the Worker is not bound to its Workflow");

      const started = (): Promise<Started> => faulted(WORKER_FAILED, () => starting(this.env));
      const giveUp = (failure: unknown): Promise<void> => step.do("give up", RETRY, async () => giveUpStep(await started(), job, failure));
      const attempt = <Result extends Rpc.Serializable<Result>>(name: string, work: () => Promise<Result>): Promise<Result> =>
        step.do(name, RETRY, work).catch(async (failure: unknown) => {
          await giveUp(failure);

          throw failure;
        });

      const went = await attempt(`round ${round}`, async () => roundStep(await started(), job));
      if (went === "done") return;

      if (round >= mostRounds()) {
        await giveUp(new Error(DID_NOT_END));

        throw new NonRetryableError(`poplin: ${DID_NOT_END}`);
      }

      await attempt(`start round ${round + 1}`, () => startStep(workflow, job, round + 1));
    }
  };
}
