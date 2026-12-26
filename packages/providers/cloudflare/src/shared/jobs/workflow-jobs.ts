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
 * Ask Cloudflare for the instance of one round of a job.
 *
 * A call whose answer was lost may have made the instance all the same. One that is found is started, and the step that started it ends: no instance waits to start the round again behind the one that runs it.
 *
 * @returns what `createBatch` answered, or `found` for a call that threw and whose instance Cloudflare holds
 * @throws {Error} the call failed, and no instance is found
 */
async function created(binding: Workflow<Job>, job: Job, id: string): Promise<WorkflowBatchCreateResult | "found"> {
  try {
    return await binding.createBatch({ instances: [{ id, params: job }] });
  } catch (error) {
    if (await binding.get(id).then(() => true, () => false)) return "found";

    throw error;
  }
}

/**
 * Start the instance of one round of a job. An id Cloudflare holds an instance under already is a round that was started: a step run twice, a second start, and a start whose answer was lost start nothing more.
 *
 * @throws {Error} Cloudflare did not take the instance, or answered neither an instance nor an error
 */
export async function startRound(binding: Workflow<Job>, job: Job, round: number): Promise<void> {
  const answered = await created(binding, job, instanceIdOf(job, round));
  if (answered === "found") return;

  const { created: instances, errors } = answered;
  const refused = errors.find((error) => error.code !== ID_TAKEN);
  if (refused !== undefined) throw new Error(`poplin: round ${round} of a job was not started (${refused.code})`);

  if (instances.length === 0 && errors.length === 0) throw new Error(`poplin: round ${round} of a job was neither started nor found`);
}

/**
 * Read the instance of one round of a job.
 *
 * @returns the instance, or `undefined` where Cloudflare holds none under the round's id, or refused the reading
 */
function instanceOf(binding: Workflow<Job>, job: Job, round: number): Promise<WorkflowInstance | undefined> {
  return binding.get(instanceIdOf(job, round)).catch(() => undefined);
}

/**
 * Find the last round of a job's chain: Cloudflare holds an instance under the id of every round up to it, and under no later one.
 *
 * The round read doubles until one is missing, then halves between the last held and the first missing: a chain of three instances takes four readings, and no chain more than twenty-one.
 *
 * @returns the last round, 0 for a job with no instance, and the instances read on the way, by round
 */
async function lastRound(binding: Workflow<Job>, job: Job): Promise<{ readonly last: number; readonly read: ReadonlyMap<number, WorkflowInstance> }> {
  const read = new Map<number, WorkflowInstance>();
  const held = async (round: number): Promise<boolean> => {
    const instance = await instanceOf(binding, job, round);
    if (instance !== undefined) read.set(round, instance);

    return instance !== undefined;
  };

  let last = 0;
  let missing = mostRounds() + 1;
  for (let round = 1; round < missing; round *= 2) {
    if (await held(round)) last = round;
    else missing = round;
  }

  while (missing - last > 1) {
    const middle = Math.floor((last + missing) / 2);
    if (await held(middle)) last = middle;
    else missing = middle;
  }

  return { last, read };
}

/**
 * End every instance of a job's chain that has not ended, from the chain's end back to the first that has.
 *
 * An instance starts the next round's only in its last step, and a start whose answer was lost ends that step once the instance is found, so the instances that have not ended are the chain's last:
 * in a handoff two, the one starting the next and the next itself. An instance that ends between the reading and the ending refuses `terminate`, and the walk goes on past it.
 *
 * @throws {Error} Cloudflare refused the reading of an instance's status
 */
async function endRunning(binding: Workflow<Job>, job: Job): Promise<void> {
  const { last, read } = await lastRound(binding, job);

  for (let round = last; round >= 1; round -= 1) {
    const instance = read.get(round) ?? (await instanceOf(binding, job, round));
    if (instance === undefined) return;

    const { status } = await instance.status();
    if (ENDED.has(status)) return;

    await instance.terminate().catch(() => undefined);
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
