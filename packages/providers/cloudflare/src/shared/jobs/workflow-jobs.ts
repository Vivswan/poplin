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
 * Walk a job's chain from the first round, past the instances that ended, and end the first that has not.
 *
 * @throws {Error} the walk reached an id Cloudflare holds no instance under: every instance of the job ended, or none was started here
 */
async function endRunning(binding: Workflow<Job>, job: Job): Promise<void> {
  const most = mostRounds();

  for (let round = 1; round <= most; round += 1) {
    const instance = await binding.get(instanceIdOf(job, round));
    const { status } = await instance.status();
    if (ENDED.has(status)) continue;

    await instance.terminate();

    return;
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

  // A job with no instance left to end, and one that ends between the reading and the ending, are left to their records: the next round reads the record first.
  return { background: true, start: (job) => startRound(binding, job, 1), stop: (job) => endRunning(binding, job).catch(() => undefined) };
}
