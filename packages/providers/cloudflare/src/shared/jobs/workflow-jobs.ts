// The install's jobs on Cloudflare: a job is a chain of instances of the Worker's Workflow, one a round, each named by the job's upload and its round.
//
//   JOBS bound     a started job is run by Cloudflare with nobody asking: the first round's instance is started here, and each instance starts the next round's
//   JOBS absent    nothing is started: each ask after a job runs one round, as on a host with no background work
//
// A deploy binds the Workflow. A Worker uploaded with no such binding has none until its next deploy.

import { inlineJobs } from "@poplin/core/src/jobs/inline-jobs";
import type { Job, Jobs } from "@poplin/core/src/jobs/jobs";
import { mostRounds } from "@poplin/core/src/jobs/run-job";
import { ENDED, instanceIdOf } from "./workflow-rounds";

/** What `createBatch` answers, and never throws, for an id Cloudflare holds an instance under already. https://developers.cloudflare.com/workflows/build/workers-api/ */
const ID_TAKEN = 10405;

/**
 * Start the instance of one round of a job. An id Cloudflare holds an instance under already is a round that was started: a step run twice, and a second start, start nothing more.
 *
 * @throws {Error} Cloudflare did not take the instance, or answered neither an instance nor an error
 */
export async function startRound(binding: Workflow<Job>, job: Job, round: number): Promise<void> {
  const { created, errors } = await binding.createBatch({ instances: [{ id: instanceIdOf(job, round), params: job }] });
  const refused = errors.find((error) => error.code !== ID_TAKEN);
  if (refused !== undefined) throw new Error(`poplin: round ${round} of a job was not started (${refused.code})`);

  if (created.length === 0 && errors.length === 0) throw new Error(`poplin: round ${round} of a job was neither started nor found`);
}

/**
 * Walk a job's chain from the first round to the id Cloudflare holds no instance under, and end every instance that has not ended.
 *
 * During a handoff two instances may run, the one starting the next and the next itself, so the walk ends at the chain's end and not at the first that runs.
 * An instance that ends between the reading and the ending refuses `terminate`, and the walk goes on past it.
 *
 * @throws {Error} Cloudflare refused a reading
 */
async function endRunning(binding: Workflow<Job>, job: Job): Promise<void> {
  const most = mostRounds();

  for (let round = 1; round <= most; round += 1) {
    const instance = await binding.get(instanceIdOf(job, round)).catch(() => undefined);
    if (instance === undefined) return;

    const { status } = await instance.status();
    if (!ENDED.has(status)) await instance.terminate().catch(() => undefined);
  }
}

/**
 * Make the jobs of one install.
 *
 * @param binding - the Worker's Workflow, where it has one
 * @returns jobs that Cloudflare runs, or with no binding the jobs that whoever asks runs
 */
export function workflowJobs(binding: Workflow<Job> | undefined): Jobs {
  if (binding === undefined) return inlineJobs;

  // A reading Cloudflare refuses ends the walk; what still runs is left to its record, which the next round reads first.
  return { background: true, start: (job) => startRound(binding, job, 1), stop: (job) => endRunning(binding, job).catch(() => undefined) };
}
