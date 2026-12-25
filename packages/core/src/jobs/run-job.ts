// What a host calls to run a job: one round, the end of a job whose round kept failing, and the most rounds any job takes.

import { continueCopy, copiesPerCall, failCopy } from "../actions/sites/duplicate";
import type { Install } from "../actions/records";
import { MOST_FILES_PER_PUBLISH } from "../records/settings";
import { OUTSIDE_QUERY_BUDGET, OUTSIDE_STORE_BUDGET, storeBudgetBeside } from "../records/call-budget";
import type { Job } from "./jobs";

/**
 * Give up a job whose round failed for good: what it was making is removed, and the failure noted as a problem of the install.
 *
 * @param failure - what the last try of the round threw
 * @throws {Error} the store or the database failed
 */
export async function failJob(install: Install, job: Job, failure: unknown): Promise<void> {
  await failCopy(install, job.upload, failure);
}

/**
 * Run one round of a job. A round is safe to run twice: it finds what is left to do from the records and the store each time.
 *
 * @returns `more` while another round is needed, and `done` once the job is finished, was given up, or is gone
 * @throws {Error} the store or the database failed: the round may be run again
 */
export async function runJob(install: Install, job: Job): Promise<"more" | "done"> {
  return continueCopy(install, job.upload);
}

/**
 * The most rounds any job takes: every round that says more copies at least one file, and `copiesPerCall` is smallest at the most files a publish may hold
 * under the smallest share any store gets, a bucket reached by fetch beside a database reached by fetch, so that copy's rounds, and the one that makes the site, bound every copy's anywhere: 1,668.
 */
export function mostRounds(): number {
  return Math.ceil(MOST_FILES_PER_PUBLISH / copiesPerCall(MOST_FILES_PER_PUBLISH, storeBudgetBeside(OUTSIDE_STORE_BUDGET, OUTSIDE_QUERY_BUDGET))) + 1;
}
