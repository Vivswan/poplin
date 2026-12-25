// The jobs of an install on a Workflow stood in for: a round's start whose answer was lost, and a stop, which finds the chain's end among the ids in a few readings and ends the instances that still run from the end.
// A stop reads at most 21 ids: ten doubling from the first round to the 512th, nine halving from there to the end, and two of the instances before the end that the halving did not visit; with three statuses and two endings, 26 calls.
// Drift: a stop that read the chain from its first round would make 1,824 calls over the longest chain, 911 ids, 911 statuses, and two endings, in one request:
// past the thousand calls one invocation may make to Cloudflare's services, and that beside the request's own.

import type { Job } from "@poplin/core/src/jobs/jobs";
import { mostRounds } from "@poplin/core/src/jobs/run-job";
import { UPLOAD_ID } from "@poplin/core/src/records/upload";
import * as v from "valibot";
import { describe, expect, test } from "vitest";
import { startRound, workflowJobs } from "../../../src/shared/jobs/workflow-jobs";
import { roundOf } from "../../../src/shared/jobs/workflow-rounds";
import { CEILINGS } from "../../../src/shared/limits/budget-ceilings";
import { CLOUDFLARE_FREE } from "../../../src/shared/limits/free-limits";

/** The job that is stopped: a copy, by an upload id of the shape the records give one. */
const JOB: Job = { kind: "copy", upload: v.parse(UPLOAD_ID, "0123456789abcdef") };

/** The calls a request may make to Cloudflare's services beside its budgets of bucket calls and of database queries: what a stop within a request may spend on the Workflow. */
const LEFT_FOR_A_STOP = CLOUDFLARE_FREE.serviceCallsAnInvocation.most - CEILINGS["Bucket calls, one request"].own - CEILINGS["Database queries, one request"].own;

/** The last round a job may have, and the one in the middle of them. */
const [LAST, MIDDLE] = [mostRounds(), Math.ceil(mostRounds() / 2)];

/** The chain of 533 instances, whose end the halving reaches from above: the two before it are read in the walk back. */
const UNVISITED = 533;

/**
 * The chains a stop meets, each with what the stop asks of the Workflow: how many ids it reads, how many statuses, and which rounds it asks to end, the last first.
 * The rows read from `mostRounds()` pin their counts at its 911, the figure the cost page names: a budget that moves it moves them.
 */
const CHAINS: readonly (readonly [what: string, chain: Chain, asked: Asked])[] = [
  ["a chain of one instance, which runs", { length: 1, running: [1], refusing: [] }, { ids: 2, statuses: 1, endings: [1] }],
  ["a chain of three in a handoff: the second starting the third, both running, and the third ending before it is ended", { length: 3, running: [2, 3], refusing: [3] }, { ids: 4, statuses: 3, endings: [3, 2] }],
  ["a chain of three whose every instance has ended", { length: 3, running: [], refusing: [] }, { ids: 4, statuses: 1, endings: [] }],
  ["a chain of three whose first waits to start the second again, behind the second, which has ended, and the third, which runs", { length: 3, running: [1, 3], refusing: [] }, { ids: 4, statuses: 2, endings: [3] }],
  ["a chain ending in the middle of the rounds a job may have, its last two running", { length: MIDDLE, running: [MIDDLE - 1, MIDDLE], refusing: [] }, { ids: 20, statuses: 3, endings: [MIDDLE, MIDDLE - 1] }],
  ["the chain that takes the most readings, its last two running", { length: UNVISITED, running: [UNVISITED - 1, UNVISITED], refusing: [] }, { ids: 21, statuses: 3, endings: [UNVISITED, UNVISITED - 1] }],
  ["the longest chain a job may have, its last two running", { length: LAST, running: [LAST - 1, LAST], refusing: [] }, { ids: 20, statuses: 3, endings: [LAST, LAST - 1] }],
  ["a job with no instance", { length: 0, running: [], refusing: [] }, { ids: 1, statuses: 0, endings: [] }],
];

/** What a stand-in Workflow answers a start: its instances, a lost answer, or a refusal of the id. */
type Starting = "created" | "lost" | "refused";

/** A job's chain as a stand-in Workflow holds it. */
interface Chain {
  /** How many instances the chain has. */
  readonly length: number;

  /** The rounds whose instance has not ended; every other has completed. */
  readonly running: readonly number[];

  /** The rounds whose instance refuses `terminate`, as one that ended between the reading and the ending does. */
  readonly refusing: readonly number[];
}

/** What a stand-in Workflow was asked. */
interface Asked {
  /** How many ids were read. */
  readonly ids: number;

  /** How many statuses were read. */
  readonly statuses: number;

  /** The rounds asked to end, in order. */
  readonly endings: readonly number[];
}

/**
 * A Workflow that holds the job's chain, and what it was asked so far.
 *
 * @param starting - what a start of a further round is answered; a lost answer makes the instance all the same, as Cloudflare's does
 */
function workflowOf({ length, running, refusing }: Chain, starting: Starting = "created"): { readonly binding: Workflow<Job>; readonly asked: () => Asked } {
  const asked = { ids: 0, statuses: 0, endings: [] as number[] };
  let held = length;
  const instanceOf = (round: number): WorkflowInstance => {
    const instance: Pick<WorkflowInstance, "status" | "terminate"> = {
      status: async () => {
        asked.statuses += 1;

        return { status: running.includes(round) ? "running" : "complete" };
      },
      terminate: async () => {
        asked.endings.push(round);
        if (refusing.includes(round)) throw new Error("instance.not_running");
      },
    };

    return instance as WorkflowInstance;
  };
  const get = async (id: string): Promise<WorkflowInstance> => {
    const round = roundOf(JOB, id);
    if (round === undefined) throw new Error(`${id} names no round of the job`);

    asked.ids += 1;
    if (round > held) throw new Error("instance.not_found");

    return instanceOf(round);
  };
  const createBatch = async ({ instances }: WorkflowBatchCreateOptions<Job>): Promise<WorkflowBatchCreateResult> => {
    const [instance] = instances ?? [];
    const round = instance?.id === undefined ? undefined : roundOf(JOB, instance.id);
    if (round === undefined) throw new Error("the start names no round of the job");

    if (starting === "refused") throw new Error("the Workflow is away");

    held = Math.max(held, round);
    if (starting === "lost") throw new Error("the answer was lost");

    return { created: [instanceOf(round)], errors: [] };
  };
  const binding: Pick<Workflow<Job>, "get"> & { readonly createBatch: typeof createBatch } = { get, createBatch };

  return { binding: binding as Workflow<Job>, asked: () => ({ ...asked, endings: [...asked.endings] }) };
}

describe("a start of a round", () => {
  // Drift: Cloudflare's rules page has a step's side effect outlive its lost answer; a start that threw then would wait to run again behind the instance it made, and the stop reads the instances that have not ended as the chain's last.
  test.each([
    ["a start whose answer was lost finds the instance it made, and ends", "lost", { ids: 1, statuses: 0, endings: [] }],
    ["a start the Workflow refused finds no instance, and throws", "refused", { ids: 1, statuses: 0, endings: [] }],
  ] as const)("%s", async (_what, starting, expected) => {
    const { binding, asked } = workflowOf({ length: 1, running: [1], refusing: [] }, starting);

    const started = await startRound(binding, JOB, 2).then(() => "started", (error: unknown) => (error instanceof Error ? error.message : "no error"));

    expect([started, asked()]).toEqual([starting === "lost" ? "started" : "the Workflow is away", expected]);
  });
});

describe("a stop of a job", () => {
  // Drift: a stop that stopped at the first running instance would leave the next round's running in a handoff; one that read every instance would run a long chain out of one invocation's calls.
  // An instance that waits behind an ended one, which takes a start whose answer and whose confirming reading were both lost, is left: its next start finds the round taken, and ends it.
  test.each(CHAINS)("%s: the end is found in a few readings, the instances that run are ended from the end, and the stop stays within the calls a request has left", async (_what, chain, expected) => {
    const { binding, asked } = workflowOf(chain);

    await workflowJobs(binding).stop(JOB);
    const { ids, statuses, endings } = asked();

    expect({ ids, statuses, endings }).toEqual(expected);
    expect(ids + statuses + endings.length).toBeLessThanOrEqual(LEFT_FOR_A_STOP);
  });
});
