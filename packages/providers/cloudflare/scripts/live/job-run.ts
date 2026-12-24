// How one job of the test install went, read at Cloudflare with the key a live run holds: the chain of instances of the Worker's Workflow that a copy's upload names, one a round, read until Cloudflare holds none under the next round's id.
//
// An instance whose round had more to do runs two steps, the round and the start of the next; one that ended the job runs its round alone.
// So a chain whose last readable instance is complete after two steps is a job whose next instance cannot be read yet, and still running.

import { BaseInstances } from "cloudflare/resources/workflows/instances/instances";
import type { Job } from "@poplin/core/src/jobs/jobs";
import { mostRounds } from "@poplin/core/src/jobs/run-job";
import { parseUploadId } from "@poplin/core/src/records/upload";

import { instanceIdOf } from "../../src/shared/jobs/workflow-rounds";
import { workflowNameOf } from "../../src/shared/jobs/workflow-name";
import { type Connection, callCloudflare } from "../../src/shared/install/client";
import { SCRIPT } from "./util";

/** The states of an instance that ended without doing its work. */
const FAILED: ReadonlySet<string> = new Set(["errored", "terminated"]);

// Too many readings of instances Cloudflare holds none under are answered 429, so a reading of a job makes one: the first id past its chain.
// https://developers.cloudflare.com/api/resources/workflows/subresources/instances/methods/get/
/** The status Cloudflare answers a reading of an instance it holds none under. */
const NO_INSTANCE = 404;

/** The steps an instance that ended the job ran: its round alone. One that started the next round ran two, and one that ran none ended nothing. */
const ENDED_JOB = 1;

/** How a reading that gave no job begins; the rest of the message is this file's own words, and nothing Cloudflare or the connection said. */
const COULD_NOT_READ = "the job at Cloudflare could not be read";

/** A job as Cloudflare tells it, by the last readable instance of its chain: `done` once the job ended well, `failed` for an instance that threw or was stopped, and `running` for any other state. `steps` counts every instance's. */
export interface JobRun {
  readonly state: "done" | "running" | "failed";
  readonly steps: number;
}

/** One instance as Cloudflare answers it. */
type Instance = Awaited<ReturnType<BaseInstances["get"]>>;

/**
 * Read the instance of one round of a job: its status and its count of steps, without the steps themselves.
 *
 * @returns the instance, or `undefined` where Cloudflare holds none under the round's id: the chain ends before it
 * @throws {Error} Cloudflare refused the reading for any other reason, or it failed
 */
async function readRound(connection: Connection, accountId: string, job: Job, round: number): Promise<Instance | undefined> {
  // A reading that ends in an exception is told in this file's words too: what was thrown may quote the request.
  const reading = callCloudflare(connection, (api) => new BaseInstances(api).get(instanceIdOf(job, round), { account_id: accountId, workflow_name: workflowNameOf(SCRIPT), simple: "true" }));
  const read = await reading.catch(() => undefined);
  if (read === undefined) throw new Error(`${COULD_NOT_READ}: the reading failed`);

  if (read.ok) return read.value;

  if (read.failure === "refused" && read.status === NO_INSTANCE) return undefined;

  throw new Error(`${COULD_NOT_READ}: ${read.failure}`);
}

/** The state of a job whose last readable instance is the given one. */
function stateOf(last: Instance): JobRun["state"] {
  if (FAILED.has(last.status)) return "failed";

  if (last.status === "complete" && last.step_count === ENDED_JOB) return "done";

  return "running";
}

/**
 * Read the job of one upload.
 *
 * @param upload - the upload's id, which names the first round's instance
 * @returns the job's state, by its last readable instance, and the steps of every instance so far
 * @throws {Error} Cloudflare refused a reading, holds no instance of the job, or `upload` is no upload id; the message is one of this file's own
 */
export async function readJobRun(connection: Connection, accountId: string, upload: string): Promise<JobRun> {
  const id = parseUploadId(upload);
  if (id === undefined) throw new Error(`${COULD_NOT_READ}: no upload id`);

  const job: Job = { kind: "copy", upload: id };
  const chain: Instance[] = [];

  for (let round = 1; round <= mostRounds(); round += 1) {
    const instance = await readRound(connection, accountId, job, round);
    if (instance === undefined) break;

    chain.push(instance);
  }

  const last = chain.at(-1);
  if (last === undefined) throw new Error(`${COULD_NOT_READ}: no instance`);

  return { state: stateOf(last), steps: chain.reduce((sum, instance) => sum + instance.step_count, 0) };
}
