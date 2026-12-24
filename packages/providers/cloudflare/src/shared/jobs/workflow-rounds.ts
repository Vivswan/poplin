// The rounds of a job as instances of the Worker's Workflow: how many a job may have, and the id of each round's instance.
//
//   round 1        <upload>
//   round n        <upload>-n
//
// No binding of the Workers runtime is read here, so the live checks' scripts read a job's ids from this module too.

import type { Job } from "@poplin/core/src/jobs/jobs";
import { mostRounds } from "@poplin/core/src/jobs/run-job";

/** What follows the upload in the id of a later round's instance. */
const LATER_ROUND = /^-([2-9]|[1-9]\d+)$/;

/** The states of an instance that has ended, which `terminate` refuses. */
export const ENDED: ReadonlySet<string> = new Set(["complete", "errored", "terminated"]);

/** Whether a number is a round a job may have: a whole one, from the first to the most rounds any job takes. */
function isRound(round: number): boolean {
  return Number.isInteger(round) && round >= 1 && round <= mostRounds();
}

/**
 * The id of the instance that runs one round of a job: within the 100 characters and the letters, digits, `-`, and `_` Cloudflare takes.
 *
 * The first round's instance is named by the upload alone, so a job is found at Cloudflare by its upload.
 *
 * @throws {RangeError} `round` is no round a job may have
 */
export function instanceIdOf(job: Job, round: number): string {
  if (!isRound(round)) throw new RangeError(`poplin: ${round} is no round of a job`);

  return round === 1 ? job.upload : `${job.upload}-${round}`;
}

/**
 * Read the round of a job from its instance's id.
 *
 * @returns the round, or `undefined` for an id that no round of the job has
 */
export function roundOf(job: Job, instanceId: string): number | undefined {
  if (instanceId === job.upload) return 1;

  if (!instanceId.startsWith(job.upload)) return undefined;

  const later = LATER_ROUND.exec(instanceId.slice(job.upload.length))?.[1];
  if (later === undefined || !isRound(Number(later))) return undefined;

  return Number(later);
}
