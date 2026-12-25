// Whether the attempts Cloudflare gives a failed step of a job share one invocation's count of calls to its services: a live probe, run by hand on the test install.
//
//   the question      a round of a job makes up to 290 calls to the bucket and the database, under the 1,000 one invocation may make to Cloudflare's own services, and a step that fails is run again, six attempts in all.
//                     Attempts that share one count pass 1,000 at the fourth or the fifth, by how full the round is; over a bucket reached by fetch, 40 outside calls a round under 50, at the second.
//   on this machine   the engine miniflare bundles runs a failed attempt again inside the same run, after a wait in memory, so there the attempts of a step share one count.
//   at Cloudflare     the rules page says the engine "can hibernate until it needs to wake-up (because of a sleep, retry, or event)", and `run()` executes again after a wake-up.
//                     Whether a wake-up counts calls anew, and whether a ten-second retry hibernates at all, no page says: that is the question.
//
// No fault hook exists in the product, and the probe adds none: a round throws only when the bucket or the database fails. So no step is made to fail here, and the probe reads what Cloudflare holds instead.
//
//   the copy it starts     a site of twice the files one request copies, and one more: the job runs one full round, as large as a round of a site of one list page gets, then one that makes the site
//   that job's steps       every attempt of every step of every instance of its chain, each with its error, as GET .../workflows/{name}/instances/{id} answers them
//   the three days before  every instance the Workflow still holds, which the Free plan keeps for three days: any step run more than once, and what each attempt said
//   Workers analytics      the Worker's invocations over the copy's span (workersInvocationsAdaptive), with their subrequests, whose count of the bindings' calls to R2 and D1 no page confirms, and the ones
//                          Cloudflare stopped past a limit; left out for a token that may not read them, and no part of the verdict
//
// The verdict is one line. `shared`: a later attempt of a step ended with "Too many subrequests", which is how Cloudflare ends an invocation past its count, at or after the earliest attempt
// at which a shared count of full rounds passes the limit (the fourth: 290 calls a round, 1,000 an invocation; an attempt that failed before its round opened spent none and is not counted),
// after a first attempt that failed visibly otherwise; a round alone fits, so the count carried over. A step whose first limit error came before that many rounds could have spent one count
// had a round too large on its own, whatever came after, and leaves the verdict open. A first attempt that ended so is a round too large for one invocation, which
// leaves sharing unresolved, and so does a first attempt whose cause is hidden: the Worker throws a round's failure as a fault of fixed words (src/shared/worker/fault.ts), which keep no words of a limit error, so one inside a round reads as
// "poplin: a round of a job failed (Error)" and nothing more, or as that and "D1_ERROR" when D1 prefixes its own, and may have been a limit error itself. `open`: no step met that condition.
// The open line counts the steps and the attempts it rests on, the later attempts that failed with no visible limit error, the first attempts of hidden cause before a later limit error, and the
// limit errors before any crossing was possible; the analytics' invocations stopped past a limit stand beside them, pinned to no attempt.
//
//   bun run --cwd packages/providers/cloudflare live:retry-probe     with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID set, and POPLIN_LIVE_INSTALL="account address" for an install without a domain
//
// The token needs what the live checks' token has: Zone: Read, Billing: Read, Workers R2 Storage: Edit, D1: Edit, and Workers Scripts: Edit; and Account Analytics: Read for the analytics.
// The run's own requests to the install make about 230 writes and listings of the bucket and 100 rows of the database: its meters hold the working requests to 250 and 150, and the cleanup's,
// apart, to 20 and 100. The copy the job makes adds, as the live checks' job copy does, a read and a write of the bucket for each of the 225 files and its listings, which no meter of the run counts.
// The run names its source and its copy with a stamp of its own, so two runs at once, or one after a killed one, take back their own sites alone. On every way out, a failed publish's included,
// the copy is settled by its upload where one was learned, every upload of the run's two names still pending or given up with files left is found in the install's database and given up (the API
// lists no uploads; a copy whose start's reply was lost has an upload the run never learned, and so has a publish whose giving up left files), and every site of the two names is removed, found
// by name. The token is removed last by its stamped note, whether or not its seeding answered: a seed whose reply was lost may have stored the row all the same. Nothing of the run stays, this run's token included, and the run changes
// nothing on an account that is no test account.
//
//   https://developers.cloudflare.com/workflows/build/rules-of-workflows/                            the engine's hibernation
//   https://developers.cloudflare.com/workflows/reference/limits/                                    the subrequests of an instance, "Too many subrequests", and the wait too short to leave the running state
//   https://developers.cloudflare.com/workflows/build/sleeping-and-retrying/                         the default of five retries, six attempts in all, and `run()` running again after a wake-up
//   https://developers.cloudflare.com/workers/platform/limits/#subrequests                           50 outside and 1,000 to Cloudflare's services, an invocation
//   https://developers.cloudflare.com/api/workflows/instances/methods/get/                           the steps of an instance, oldest first, each attempt with its start and its error
//   https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/      the invocations and the subrequests of a Worker

import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ABANDONED_UPLOAD } from "@poplin/core/src/actions/publish/abandon-publish";
import { PUBLISHED_SITE } from "@poplin/core/src/actions/publish/finish-publish";
import { DELETED_SITE } from "@poplin/core/src/actions/sites/delete";
import { copiesPerCall, DUPLICATED_SITE } from "@poplin/core/src/actions/sites/duplicate";
import { LISTED_SITES } from "@poplin/core/src/actions/sites/list";
import type { Job } from "@poplin/core/src/jobs/jobs";
import { mostRounds } from "@poplin/core/src/jobs/run-job";
import { UPLOAD_ID, type UploadId } from "@poplin/core/src/records/upload";
import { HOST_STORE_BUDGET, MAX_LIST_LIMIT } from "@poplin/core/src/storage/storage";
import { BaseInstances, type InstanceGetResponse } from "cloudflare/resources/workflows/instances/instances";
import * as v from "valibot";

import { createClient, type Failure, type Fetch } from "../../../../cli/src/client/client";
import type { Io } from "../../../../cli/src/commands/records";
import { run as runCli } from "../../../../cli/src/commands/run";
import { plainScreen } from "../../../../cli/src/local/screen";
import { ApiRefused, apiDriver } from "../../src/shared/database/api-driver";
import { callCloudflare } from "../../src/shared/install/client";
import { instanceIdOf } from "../../src/shared/jobs/workflow-rounds";
import { workflowNameOf } from "../../src/shared/jobs/workflow-name";
import { CEILINGS, heldTo } from "../../src/shared/limits/budget-ceilings";
import { CLOUDFLARE_FREE } from "../../src/shared/limits/cloudflare-free";
import { meterBucket } from "./budget";
import { readJobRun } from "./job-run";
import { meterRows } from "./rows";
import { sendLive } from "./send";
import { refuseOtherAccount } from "./test-account";
import { findDatabase, removeTokens, seedToken } from "./tokens";
import { findInstall, isStop, openRun, reportStop, type Run, SCRIPT, type Stop, stopOf } from "./util";

/** The files of the copied site: twice what one request copies of a site of up to one list page, under the budget of a bucket the Worker is bound to, and one more. */
const FILES = 2 * copiesPerCall(MAX_LIST_LIMIT, HOST_STORE_BUDGET) + 1;

/** The most writes and listings of the bucket the working requests ask the install for: a write for each file published, and a few listings: the publish's finish and what it asks after, and the copy's start. */
const BUCKET_CEILING = FILES + 25;

/** The most rows the working requests make the install write: a new site, and the copy begun. The settling and the removals draw on the cleanup's own allowance. */
const ROW_CEILING = 150;

/** What the cleanup's requests may ask for at most, in bucket writes and listings and in rows: the copy asked after and given up or its site removed, a finished one found by its finish, the source removed, and the CLI's giving up of a failed publish. */
const CLEANUP_CEILINGS = { bucket: 20, rows: 100 } as const;

/** How long the first instance may take to appear once the copy began, in milliseconds: an install that runs no job of its own starts none. */
const JOB_STARTS_MS = 60_000;

/** How long the job may take to end, and how often it is looked at, in milliseconds: six attempts of a step wait 310 s between them, and a give-up's six once more. */
const JOB_ENDS = { withinMs: 1_200_000, everyMs: 10_000 } as const;

/** How long Workers analytics may take to show the copy's span, and how often they are asked, in milliseconds. */
const ANALYTICS = { withinMs: 300_000, everyMs: 30_000 } as const;

/** How far the analytics' span reaches before the copy's first request and past its chain's end, in milliseconds: the first moment is this machine's clock, the last Cloudflare's. */
const SPAN_PAD_MS = 60_000;

/** How far back the instances the Workflow still holds are read, in milliseconds: the three days the Free plan keeps them. */
const HELD_MS = 3 * 86_400_000;

/** The most instances one page of the Workflow's list holds. */
const PAGE_SIZE = 100;

/** The most held instances read step by step, over the pages of the list: the live checks make a few a night. A list that holds more is said to. */
const MOST_HELD = 200;

/** How the Worker's fault reads, after the error's name: `poplin: <what> (<kind>[, caused by <kind>])`, `what` being fixed words with no colon, then the listed words it kept after a colon, or nothing. */
const FAULT = /^(?:[A-Za-z]+: )?poplin: [^():]+ \([A-Za-z]+(?:, caused by [A-Za-z]+)?\)(?:: (.+))?$/;

/** How a step that failed before its round opened reads: the install not starting, in the step's own words, or the Worker not starting, in the fault's (src/shared/jobs/workflow.ts). Such an attempt spent no round's calls. */
const PRE_ROUND = ["the install did not start", "the Worker did not start for a step of a job"] as const;

/** The listed words a fault keeps that name no cause: D1's prefixes of every error of its own. When D1 prefixes its limit error, the fault keeps `D1_ERROR` alone of it. */
const GENERIC_WORDS: ReadonlySet<string> = new Set(["D1_ERROR", "D1_EXEC_ERROR"]);

/** The words Cloudflare ends an invocation with past its count of calls: the Workers runtime's, and D1's own. */
const PAST_COUNT = ["Too many subrequests", "Too many API requests by single Worker invocation"] as const;

/** The status Cloudflare answers a reading of an instance it holds none under. */
const NO_INSTANCE = 404;

/** The status of an invocation Cloudflare ended because it used more than one may, as the analytics name it. */
const STOPPED_STATUS = "exceededResources";

/** The code of the error the GraphQL API answers a key that may not read a dataset. The page of the API's errors names none; the usage page of the install reads the same code. */
const DENIED_CODE = "authz";

/** The token permission the analytics need. */
const ANALYTICS_RIGHT = "Account Analytics: Read";

/** The token permission the readings of the Workflow's instances need. */
const JOBS_RIGHT = "Workers Scripts: Edit";

/** How the reading of a job says that Cloudflare holds no instance of it yet. */
const NOT_STARTED = ": no instance";

/** What the sites of this run are named, before the run's stamp: under the prefix the live checks' sweep removes, and short enough for a stamp and `-copy` within a name's 40 characters. */
const NAME = "live-probe";

/** The characters of a run's stamp drawn at random, after the moment it began: letters and digits, as a site's name takes them. */
const STAMP_RANDOM = 2;

/** The token permission the reading of the install's unsettled uploads needs. */
const DATABASE_RIGHT = "D1: Edit";

/** The uploads of the run's two names not settled yet, as the install's database holds them: pending, or given up with files the giving up may have left. An upload of a new site or of a copy carries its plan as JSON, the site's name inside it. */
const UNSETTLED_UPLOADS = "SELECT id FROM uploads WHERE state IN ('pending', 'abandoned') AND json_extract(plan, '$.kind') IN ('create', 'duplicate') AND json_extract(plan, '$.site.name') IN (?, ?)";

/** The rows the reading of the unsettled uploads answers. */
const UNSETTLED_ROWS = v.array(v.object({ id: UPLOAD_ID }));

/** How long the source stays, should the run be killed before it removes it. A copy that became a site takes the install's default expiry instead, and the live checks' sweep removes it by its name. */
const EXPIRES = "1d";

/** What a page of the published site holds. */
const PAGE = "<p>retry probe</p>";

/** The most sites one page of the install's list holds. */
const SITES_A_PAGE = 100;

/** The length of an ISO moment cut to whole seconds, before its `Z`. */
const SECONDS_LENGTH = "2026-01-01T00:00:00".length;

/** The most calls a round makes, by poplin's own lines: the bucket calls and the database queries of one request. */
const MOST_A_ROUND = heldTo(CEILINGS["Bucket calls, one request"]).most + heldTo(CEILINGS["Database queries, one request"]).most;

/** The calls one invocation may make to Cloudflare's services. */
const LIMIT = CLOUDFLARE_FREE.serviceCallsAnInvocation.most;

/** The earliest attempt of a full round at which attempts that share one count pass the limit, were every attempt to spend the whole round: a limit error on an earlier attempt is no shared count's. */
const CROSSING = Math.floor(LIMIT / MOST_A_ROUND) + 1;

/** A count as a line shows it. */
const COUNT = new Intl.NumberFormat("en-US");

/** What the open verdict says a shared count would show, by poplin's own lines. */
const WOULD = `A shared count would end attempt ${CROSSING} of a full round at the earliest, were every attempt to spend the whole ${MOST_A_ROUND} calls of ${COUNT.format(LIMIT)}: a retry copies only what is still missing.`;

/** What the open verdict says of the Worker's fault, which keeps no words of a limit error. */
const UNSEEN = "The Worker's fault keeps no words of a limit error, so one inside a round reads as a failure of no words: the analytics' invocations stopped past a limit stand beside the attempts.";

/** Why a job that did not end stops the probe. */
const NOT_ENDED: Readonly<Record<"running" | "not started", Stop>> = {
  running: { kind: "failed", what: "the job did not end within the wait" },
  "not started": { kind: "failed", what: "the install started no job of its own within a minute: its Worker may not be bound to its Workflow" },
};

/** The Worker's invocations and their subrequests over a span, by status: a handful of groups, one a status, under a limit well above their number. */
const INVOCATIONS = `query ($account: string!, $script: string!, $from: Time!, $to: Time!) { viewer { accounts(filter: { accountTag: $account }) {
  groups: workersInvocationsAdaptive(limit: 100, filter: { scriptName: $script, datetime_geq: $from, datetime_leq: $to }) { sum { requests subrequests } dimensions { status } } } } }`;

/** One group of the answer: the invocations of one status, and their subrequests. */
const GROUP = v.object({ sum: v.object({ requests: v.number(), subrequests: v.number() }), dimensions: v.object({ status: v.string() }) });

/** An answer that holds the groups of the one account asked about. */
const ANSWER = v.object({ data: v.object({ viewer: v.object({ accounts: v.tupleWithRest([v.object({ groups: v.array(GROUP) })], v.unknown()) }) }) });

/** The route that gives an upload up, and the one that finishes it: a finish asked after the giving up is the recovery of a finish whose reply was lost, which is the cleanup's request. */
const UPLOAD_ROUTES = { giveUp: new URLPattern({ pathname: "/api/uploads/:upload" }), finish: new URLPattern({ pathname: "/api/uploads/:upload/finish" }) } as const;

/** The errors of an answer, as GraphQL writes them: an answer with any is read as none, whatever data stands beside them. */
const ERRORS = v.object({ errors: v.pipe(v.array(v.object({ extensions: v.optional(v.object({ code: v.optional(v.string(), "") }), {}) })), v.minLength(1)) });

/** What a page of the Workflow's list says of the pages after it: the cursor of the next; absent, null, or empty after the last. */
const PAGE_INFO = v.object({ cursor: v.nullish(v.string()) });

/** What `publish --json` prints on its one line of stdout. */
const PRINTED = v.pipe(v.string(), v.parseJson(), PUBLISHED_SITE);

/** One attempt of a step, as Cloudflare tells it: ended well, ended with an error, as `name: message`, or not ended yet. */
export type Attempt = { readonly ended: "well" } | { readonly ended: "failed"; readonly error: string } | { readonly ended: "not yet" };

/** One step of an instance: the instance's id, the step's name, and its attempts in the order they started. */
export interface StepRun {
  readonly instance: string;
  readonly step: string;
  readonly attempts: readonly Attempt[];
}

/** The verdict: what the steps read say of the question, in one line. */
export interface Verdict {
  readonly kind: "shared" | "open";
  readonly line: string;
}

/** What Workers analytics say of a span: the invocations, their subrequests, and the invocations stopped past a limit. */
export interface Invocations {
  readonly requests: number;
  readonly subrequests: number;
  readonly stopped: number;
}

/** The copy this run made, as its settling needs it: none yet, or its upload and whether its job ended. A copy whose job did not end is given up without asking after it. */
export type TrackedCopy = { readonly upload: undefined } | { readonly upload: UploadId; readonly ended: boolean };

/** The instances held from the last three days, as far as they were read: their steps, how many were read, how many the list named that Cloudflare held no more, and whether the list held more past them. */
export interface Held {
  readonly steps: readonly StepRun[];
  readonly read: number;
  readonly missing: number;
  readonly truncated: boolean;
}

/** The analytics' reading of the copy's span: the figures, and whether they had caught up with the copy's own invocations when the wait ended. */
interface Span {
  readonly shown: Invocations | Stop;
  readonly caughtUp: boolean;
}

/** The copy's chain of instances, read whole once the job ended. */
interface Chain {
  readonly instances: number;
  readonly steps: readonly StepRun[];
  readonly end: string | undefined;
}

/** Where a page of the install's sites ends, as the next page is asked for; empty for the first page. */
type After = Partial<Record<"after_updated_at" | "after_id" | "after_name" | "after_access", string>>;

/** The copy as the install answers its first request. */
interface Begun {
  readonly upload: UploadId;
  readonly copied: number;
  readonly files: number;
}

/** Reads rows of the install's database: the way out finds the unsettled uploads of the run's names by it. */
export type Query = (sql: string, params: readonly string[]) => Promise<readonly Record<string, unknown>[] | Stop>;

/** The two names of a run's sites: its source's, and its copy's under it. */
interface Names {
  readonly source: string;
  readonly copy: string;
}

/** An install as this run reaches it: its origin, this run's token, what sends the working requests, what sends the cleanup's under an allowance of their own, and what reads its database. */
export interface Reached {
  readonly server: string;
  readonly token: string;
  readonly fetch: Fetch;
  readonly cleanup: Fetch;
  readonly query: Query;
}

/** Every request of the run metered: the working ones under the run's ceilings, the cleanup's under their own, so a run that spent its working allowance still takes back what it made. */
export interface Metered {
  /** Sends a working request. A DELETE it is handed is the cleanup's all the same, as is the finish of an upload given up before: the CLI gives a publish that failed up with the one, and finds a finish whose reply was lost by the other. */
  readonly working: Fetch;

  /** Sends a request of the cleanup. */
  readonly cleanup: Fetch;

  /** What stopped the run, as the end of a sentence, once a request was held back; `undefined` while none was. */
  readonly stopped: () => string | undefined;
}

/** The client of the install's API. */
type Client = ReturnType<typeof createClient>;

/** A stamp no other run has: the moment, then letters and digits drawn at random, all as a site's name takes them. */
function stampOf(now: number): string {
  return `${now.toString(36)}${Math.random().toString(36).slice(2, 2 + STAMP_RANDOM)}`;
}

/** The names of a run's two sites, from its own name. */
function namesOf(own: string): Names {
  return { source: own, copy: `${own}-copy` };
}

/** An ISO moment cut to whole seconds: what the list of instances takes as a date, and the analytics as a time. */
function isoSeconds(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, SECONDS_LENGTH)}Z`;
}

/** Whether an attempt ended as Cloudflare ends an invocation past its count. */
function pastCount(attempt: Attempt): boolean {
  return attempt.ended === "failed" && PAST_COUNT.some((words) => attempt.error.includes(words));
}

/** Whether an attempt failed before its round opened, and so spent no round's calls. */
function preRound(attempt: Attempt): boolean {
  return attempt.ended === "failed" && PRE_ROUND.some((words) => attempt.error.includes(words));
}

/** How many of a step's attempts up to the given one could have spent a round's calls: the ones that did not fail before their round opened. */
function roundsUpTo(step: StepRun, index: number): number {
  return step.attempts.slice(0, index + 1).filter((attempt) => !preRound(attempt)).length;
}

/** Whether a failed attempt's cause is hidden: the Worker's fault of no words, or of D1's generic prefixes alone, which may have been a limit error. A message of another shape shows its cause. */
function hidden(attempt: Attempt): boolean {
  if (attempt.ended !== "failed") return false;

  const fault = FAULT.exec(attempt.error);
  if (fault === null) return false;

  return (fault[1]?.split(", ") ?? []).every((word) => GENERIC_WORDS.has(word));
}

/** Whether a step's first attempt failed visibly for something other than the count: neither past it nor of hidden cause. */
function failedOtherwise(step: StepRun): boolean {
  const [first] = step.attempts;

  return first !== undefined && first.ended === "failed" && !pastCount(first) && !hidden(first);
}

/** One attempt as Cloudflare states it: an error makes it failed, `success` makes it well, and neither leaves it not ended yet. */
function attemptOf(attempt: InstanceGetResponse.UnionMember0.Attempt): Attempt {
  if (attempt.error !== null) return { ended: "failed", error: `${attempt.error.name}: ${attempt.error.message}` };

  return attempt.success === true ? { ended: "well" } : { ended: "not yet" };
}

/**
 * The steps of an instance that run attempts, each with its attempts in the order they started: Cloudflare orders the steps and gives each attempt its start, and says nothing of the attempts' order.
 *
 * @returns one entry for each step, and for each rollback, which carries attempts too (poplin registers none); a sleep, a wait for an event, and a termination run no attempt and are left out
 */
export function stepsOf(id: string, instance: Pick<InstanceGetResponse, "steps">): StepRun[] {
  return instance.steps.flatMap((step) => {
    if (!("attempts" in step)) return [];

    const attempts = [...step.attempts].sort((one, other) => Date.parse(one.start) - Date.parse(other.start) || one.start.localeCompare(other.start)).map(attemptOf);

    return [{ instance: id, step: step.name, attempts }];
  });
}

/**
 * Judge what the steps read say of the question.
 *
 * @param steps - every step read: the copy's chain, and the instances held from before
 * @returns `shared` where a step's first attempt past the count came at the earliest crossing or after, after a first attempt that failed visibly otherwise, naming both; `open` otherwise, with the steps and the attempts the reading rests on
 */
export function verdictOf(steps: readonly StepRun[]): Verdict {
  const attempts = steps.reduce((sum, step) => sum + step.attempts.length, 0);
  const retried = steps.filter((step) => step.attempts.length > 1);
  // A first attempt past the count is a round too large for one invocation, and one of hidden cause may be: later attempts past the count then say nothing of sharing.
  // Nor does a step whose first limit error came before the earliest crossing: so few rounds, were every one full, stay under the limit on one count, so that round was too large on its own.
  const firstPast = (step: StepRun): number => step.attempts.findIndex(pastCount);
  const crossed = retried.find((step) => failedOtherwise(step) && firstPast(step) > 0 && roundsUpTo(step, firstPast(step)) >= CROSSING);

  if (crossed !== undefined) {
    const at = firstPast(crossed) + 1;

    return { kind: "shared", line: `Verdict: shared. Attempt ${at} of the step "${crossed.step}" ended past one invocation's count of calls, and a round alone fits it: the attempts of a step count against one invocation.` };
  }

  if (retried.length === 0) return { kind: "open", line: `Verdict: open. Steps read: ${steps.length}, attempts: ${attempts}; no step ran more than once, so no retry was met. ${WOULD} ${UNSEEN}` };

  const most = Math.max(...retried.map((step) => step.attempts.length));
  const wordless = retried.flatMap((step) => step.attempts.slice(1)).filter((attempt) => attempt.ended === "failed" && !pastCount(attempt)).length;
  const unresolved = retried.filter((step) => hidden(step.attempts[0] ?? { ended: "not yet" }) && step.attempts.slice(1).some(pastCount)).length;
  const early = retried.filter((step) => failedOtherwise(step) && step.attempts.slice(1).some(pastCount)).length;
  const seen = `steps run more than once: ${retried.length}, the most attempts of one: ${most}, later attempts that failed with no visible limit error: ${wordless}`;
  const cause = unresolved === 0 ? "" : `, steps whose later attempt ended past the count after a first attempt of hidden cause: ${unresolved}`;
  const soon = early === 0 ? "" : `, steps whose later attempt ended past the count before ${CROSSING} rounds could have spent one count, which no fewer full rounds bring to ${COUNT.format(LIMIT)}: ${early}`;

  return { kind: "open", line: `Verdict: open. Steps read: ${steps.length}, attempts: ${attempts}, ${seen}${cause}${soon}. ${WOULD} ${UNSEEN}` };
}

/**
 * Read what Workers analytics answered of a span.
 *
 * @returns the figures; `skipped` for a key that may not read the dataset; `failed` for an answer in no form this reads
 */
export function invocationsOf(answer: unknown): Invocations | Stop {
  const errors = v.safeParse(ERRORS, answer);
  if (errors.success) {
    const denied = errors.output.errors.some((error) => error.extensions.code === DENIED_CODE);

    return denied ? { kind: "skipped", needs: `the token permission ${ANALYTICS_RIGHT}` } : { kind: "failed", what: "the analytics answered with errors" };
  }

  const read = v.safeParse(ANSWER, answer);
  if (!read.success) return { kind: "failed", what: "the analytics answered in no form this reads" };

  const groups = read.output.data.viewer.accounts[0].groups;
  const sum = (pick: (group: v.InferOutput<typeof GROUP>) => number): number => groups.reduce((total, group) => total + pick(group), 0);

  return { requests: sum((group) => group.sum.requests), subrequests: sum((group) => group.sum.subrequests), stopped: sum((group) => (group.dimensions.status === STOPPED_STATUS ? group.sum.requests : 0)) };
}

/**
 * Meter every request of the run: the working requests under the run's ceilings, the cleanup's under their own.
 *
 * @param send - what sends a request to the install
 */
export function meteredFetches(send: Fetch): Metered {
  const working = meterBucket(send, BUCKET_CEILING);
  const workingRows = meterRows(working.fetch, ROW_CEILING);
  const cleanup = meterBucket(send, CLEANUP_CEILINGS.bucket);
  const cleanupRows = meterRows(cleanup.fetch, CLEANUP_CEILINGS.rows);
  const givenUp = new Set<string>();
  const stoppedBy = (what: string, ...meters: readonly { readonly stopped: () => string | undefined }[]): string | undefined => {
    const stopped = meters.map((meter) => meter.stopped()).find((reason) => reason !== undefined);

    return stopped === undefined ? undefined : `${what} ${stopped}`;
  };
  const isCleanup = (input: string, init: RequestInit): boolean => {
    if (init.method === "DELETE") {
      const upload = UPLOAD_ROUTES.giveUp.exec(input)?.pathname.groups.upload;
      if (upload !== undefined) givenUp.add(upload);

      return true;
    }

    const finishing = init.method === "POST" ? UPLOAD_ROUTES.finish.exec(input)?.pathname.groups.upload : undefined;

    return finishing !== undefined && givenUp.has(finishing);
  };

  return {
    working: (input, init) => (isCleanup(input, init) ? cleanupRows.fetch : workingRows.fetch)(input, init),
    cleanup: cleanupRows.fetch,
    stopped: () => stoppedBy("the run", working, workingRows) ?? stoppedBy("the run's cleanup", cleanup, cleanupRows),
  };
}

/** Why a call to the install got no answer to use, in words that quote nothing it said. */
function told(failure: Failure): string {
  if (failure.kind === "refused") return `refused with status ${failure.status} and code ${failure.code}`;

  return "status" in failure ? `${failure.kind} with status ${failure.status}` : failure.kind;
}

/** Why a step stopped, as the end of a sentence. */
function reasonOf(stop: Stop): string {
  return stop.kind === "skipped" ? `it needs ${stop.needs}` : stop.what;
}

/**
 * Read one instance whole: its status and every step with its attempts.
 *
 * @returns the instance; `undefined` where Cloudflare holds none under the id; or why it was not read
 */
async function readInstance(run: Run, id: string): Promise<InstanceGetResponse | Stop | undefined> {
  const read = await callCloudflare(run.connection, (api) => new BaseInstances(api).get(id, { account_id: run.accountId, workflow_name: workflowNameOf(SCRIPT) }));
  if (read.ok) return read.value;

  if (read.failure === "refused" && read.status === NO_INSTANCE) return undefined;

  return stopOf(read, JOBS_RIGHT);
}

/**
 * List the instances the Workflow still holds from the last three days, page by page along the list's cursor, until the list ends or `MOST_HELD` are listed.
 *
 * @returns the ids, and whether the list held more past them
 */
async function listHeld(run: Run, since: string): Promise<{ readonly ids: readonly string[]; readonly truncated: boolean } | Stop> {
  const ids: string[] = [];
  let cursor: string | undefined;

  do {
    const after = cursor === undefined ? {} : { cursor };
    const page = await callCloudflare(run.connection, (api) => new BaseInstances(api).list(workflowNameOf(SCRIPT), { account_id: run.accountId, date_start: since, per_page: PAGE_SIZE, ...after }));
    if (!page.ok) return stopOf(page, JOBS_RIGHT);

    ids.push(...page.value.result.map((instance) => instance.id));
    const next = page.value.result.length === 0 ? undefined : v.parse(PAGE_INFO, page.value.result_info ?? {}).cursor;
    cursor = next === null || next === "" ? undefined : next;
  } while (cursor !== undefined && ids.length < MOST_HELD);

  return { ids: ids.slice(0, MOST_HELD), truncated: cursor !== undefined || ids.length > MOST_HELD };
}

/**
 * Read the steps of the instances the Workflow still holds from the last three days, up to `MOST_HELD` of them.
 *
 * @param now - the clock, in milliseconds since the epoch
 */
export async function readHeld(run: Run, now: number): Promise<Held | Stop> {
  const listed = await listHeld(run, isoSeconds(now - HELD_MS));
  if (isStop(listed)) return listed;

  const steps: StepRun[] = [];
  let missing = 0;
  for (const id of listed.ids) {
    const instance = await readInstance(run, id);
    if (instance === undefined) {
      missing += 1;

      continue;
    }

    if (isStop(instance)) return instance;

    steps.push(...stepsOf(id, instance));
  }

  return { steps, read: listed.ids.length - missing, missing, truncated: listed.truncated };
}

/** Read the copy's chain of instances, from the first round's to the first round Cloudflare holds none under. */
async function readChain(run: Run, job: Job): Promise<Chain | Stop> {
  const steps: StepRun[] = [];
  let instances = 0;
  let end: string | undefined;

  for (let round = 1; round <= mostRounds(); round += 1) {
    const id = instanceIdOf(job, round);
    const instance = await readInstance(run, id);
    if (instance === undefined) break;

    if (isStop(instance)) return instance;

    steps.push(...stepsOf(id, instance));
    instances += 1;
    end = instance.end ?? end;
  }

  return { instances, steps, end };
}

/**
 * Wait for the copy's job to end, by the chain's state as the live checks read it.
 *
 * @returns how the job ended; `running` once the wait is over; `not started` where Cloudflare held no instance a minute after the copy began; or why the chain could not be read
 */
async function awaitJob(run: Run, upload: string): Promise<"done" | "failed" | "running" | "not started" | Stop> {
  const began = Date.now();

  for (;;) {
    const read = await readJobRun(run.connection, run.accountId, upload).then(
      (job) => job,
      (error: unknown): Stop | undefined => (String(error).endsWith(NOT_STARTED) ? undefined : { kind: "failed", what: error instanceof Error ? error.message : "the job could not be read" }),
    );
    if (read !== undefined && isStop(read)) return read;

    if (read === undefined && Date.now() - began >= JOB_STARTS_MS) return "not started";

    if (read !== undefined && read.state !== "running") return read.state;

    if (Date.now() - began >= JOB_ENDS.withinMs) return "running";

    await Bun.sleep(JOB_ENDS.everyMs);
  }
}

/** Ask Workers analytics for the Worker's invocations over a span. */
async function askInvocations(run: Run, span: { readonly from: string; readonly to: string }): Promise<Invocations | Stop> {
  const body = { query: INVOCATIONS, variables: { account: run.accountId, script: SCRIPT, from: span.from, to: span.to } };
  const answer = await callCloudflare(run.connection, (api) => api.post<unknown>("/graphql", { body }));

  return answer.ok ? invocationsOf(answer.value) : stopOf(answer, ANALYTICS_RIGHT);
}

/**
 * Ask the analytics until the span shows at least the invocations the copy made, or the wait is over: the figures come a few minutes behind.
 *
 * @param atLeast - the invocations the copy made at the least, by the request that began it and its instances: a heuristic of the polling, which no page of the dataset promises
 */
async function awaitInvocations(run: Run, span: { readonly from: string; readonly to: string }, atLeast: number): Promise<Span> {
  const began = Date.now();

  for (;;) {
    const shown = await askInvocations(run, span);
    const caughtUp = !isStop(shown) && shown.requests >= atLeast;
    if (isStop(shown) || caughtUp || Date.now() - began >= ANALYTICS.withinMs) return { shown, caughtUp };

    await Bun.sleep(ANALYTICS.everyMs);
  }
}

/** The ends the CLI publishes with: this run's token in its environment, its lines kept, and no file of this machine read. */
function ioOf(reached: Reached, scratch: string, said: string[]): Io {
  return {
    out: (line) => {
      said.push(line);
    },
    screen: plainScreen({ out: (line) => void said.push(line), err: () => undefined }),
    fetch: reached.fetch,
    machine: { env: { POPLIN_CONFIG_DIR: join(scratch, "config"), POPLIN_SERVER: reached.server, POPLIN_TOKEN: reached.token }, platform: process.platform, home: scratch },
    terminal: { asks: false, progress: false },
    computer: NAME,
    open: async () => false,
    pause: async (ms) => {
      await Bun.sleep(ms);

      return "over";
    },
    stopped: new AbortController().signal,
  };
}

/**
 * Publish a private site of so many pages from a folder of this run's own, through the CLI, and read the site the install answered with. The folder goes with the publish.
 *
 * @param files - how many files the site holds, its entry page among them
 */
export async function publishPages(reached: Reached, name: string, files: number): Promise<v.InferOutput<typeof PRINTED>["site"] | Stop> {
  using scratch = mkdtempDisposableSync(join(tmpdir(), `poplin-${NAME}-`));
  const folder = join(scratch.path, "site");
  mkdirSync(join(folder, "pages"), { recursive: true });
  writeFileSync(join(folder, "index.html"), PAGE);
  for (let page = 1; page < files; page += 1) writeFileSync(join(folder, "pages", `${page}.html`), `<p>page ${page}</p>`);

  const said: string[] = [];
  const code = await runCli(["publish", folder, "--name", name, "--private", "--expires", EXPIRES, "--json"], ioOf(reached, scratch.path, said));
  if (code !== 0) return { kind: "failed", what: `publishing the site exited ${code}` };

  const printed = v.safeParse(PRINTED, said.at(-1));

  return printed.success ? printed.output.site : { kind: "failed", what: "the publish printed no site" };
}

/** Begin the copy: one request, which copies the first files and hands the rest to the install's job. */
export async function beginCopy(client: Client, site: string, name: string): Promise<Begun | Stop> {
  const copied = await client.call(DUPLICATED_SITE, (api) => api.sites[":site"].duplicate.$post({ param: { site }, json: { name } }));
  if (!copied.ok) return { kind: "failed", what: `the copy was not begun (${told(copied.failure)})` };

  const { copy } = copied.value;
  if (copied.value.site !== null) return { kind: "failed", what: "the copy was whole in its first request, so no job ran" };

  if (copy.upload === null || copy.copied === null) return { kind: "failed", what: "the copy was begun with no upload" };

  return { upload: copy.upload, copied: copy.copied, files: copy.files };
}

/** Remove a site for good. */
async function removeSite(client: Client, id: string): Promise<Stop | undefined> {
  const removed = await client.call(DELETED_SITE, (api) => api.sites[":site"].$delete({ param: { site: id }, query: { no_trash: "true" } }));
  if (!removed.ok) return { kind: "failed", what: `a site was not removed (${told(removed.failure)})` };

  return removed.value.left.length === 0 ? undefined : { kind: "failed", what: "a site was removed and the install kept some of its files" };
}

/** List the ids of the sites of the given names, outside the trash and in it, over every page of the install's list. */
async function listNamed(client: Client, names: readonly string[]): Promise<string[] | Stop> {
  const found: string[] = [];

  for (const trash of ["false", "true"]) {
    let after: After = {};

    for (;;) {
      const listed = await client.call(LISTED_SITES, (api) => api.sites.$get({ query: { trash, limit: String(SITES_A_PAGE), ...after } }));
      if (!listed.ok) return { kind: "failed", what: `the install's sites were not listed (${told(listed.failure)})` };

      found.push(...listed.value.sites.filter((site) => names.includes(site.name)).map((site) => site.id));
      const { next } = listed.value;
      if (next === undefined) break;

      after = { after_updated_at: String(next.updated_at), after_id: next.id, after_name: next.name, after_access: next.access };
    }
  }

  return found;
}

/**
 * Remove every site of the given names, whatever the run learned of their ids: a copy whose start's reply was lost among them, once it is a site. Another run's site, named otherwise, is left.
 *
 * @returns why a site of the names is left, or `undefined` once none is
 */
export async function sweepNamed(client: Client, names: readonly string[]): Promise<Stop | undefined> {
  const sites = await listNamed(client, names);
  if (isStop(sites)) return sites;

  const left: Stop[] = [];
  for (const id of sites) {
    const stop = await removeSite(client, id);
    if (stop !== undefined) left.push(stop);
  }

  return left[0];
}

/**
 * Find the uploads of the run's two names not settled yet in the install's database: a copy whose start's reply was lost, which the run never learned, and a publish whose giving up left files, pending or given up.
 *
 * @returns their ids, or why they were not read
 */
async function unsettledUploads(query: Query, names: Names): Promise<UploadId[] | Stop> {
  const rows = await query(UNSETTLED_UPLOADS, [names.source, names.copy]);
  if (isStop(rows)) return rows;

  const read = v.safeParse(UNSETTLED_ROWS, rows);

  return read.success ? read.output.map((row) => row.id) : { kind: "failed", what: "the unsettled uploads were read in no form this reads" };
}

/**
 * Remove the site a copy's upload became, as the CLI finds one whose answer was lost: the finish of a finished upload answers its site once more.
 *
 * @returns `undefined` once the site is removed, or where the upload is gone and so is anything it made
 */
async function removeFinished(client: Client, upload: string): Promise<Stop | undefined> {
  const live = await client.call(PUBLISHED_SITE, (api) => api.uploads[":upload"].finish.$post({ param: { upload } }));
  if (live.ok) return removeSite(client, live.value.site.id);

  if (live.failure.kind === "refused" && live.failure.code === "not_found") return undefined;

  return { kind: "failed", what: `the site of a finished upload was not found (${told(live.failure)})` };
}

/** Give an upload up, a copy's or a publish's, which removes what is left of its files and stops a copy's job. One that became a site meanwhile, seen or not, is removed as that site; one that is gone left nothing. */
async function cancelCopy(client: Client, upload: string): Promise<Stop | undefined> {
  const cancelled = await client.call(ABANDONED_UPLOAD, (api) => api.uploads[":upload"].$delete({ param: { upload }, query: {} }));
  if (cancelled.ok) return cancelled.value.left.length === 0 ? undefined : { kind: "failed", what: "the upload was given up and the install kept some of its files" };

  const code = cancelled.failure.kind === "refused" ? cancelled.failure.code : undefined;
  if (code === "not_found") return undefined;

  if (code === "upload_finished") return removeFinished(client, upload);

  return { kind: "failed", what: `the upload was not given up (${told(cancelled.failure)})` };
}

/**
 * Settle the copy on the way out, before its source goes: a site it became is removed, and any other copy is given up, which removes what is left of its files.
 * A copy given up by its job already is given up once more, since that give-up may have left files; an asking after the copy that got no answer to use ends in the giving up too, which finds a finished copy by its site.
 * The copy is asked after only once its job was seen to end; an install that runs the rounds itself would run one with the asking.
 *
 * @returns why the copy was not settled, or `undefined` once nothing of it is left
 */
export async function settleCopy(client: Client, source: string | undefined, copy: TrackedCopy): Promise<Stop | undefined> {
  if (copy.upload === undefined) return undefined;

  const { upload } = copy;
  if (!copy.ended || source === undefined) return cancelCopy(client, upload);

  const asked = await client.call(DUPLICATED_SITE, (api) => api.sites[":site"].duplicate.$post({ param: { site: source }, json: { upload } }));
  if (asked.ok && asked.value.site !== null) return removeSite(client, asked.value.site.id);

  return cancelCopy(client, upload);
}

/** Say what the held instances came to: how many were read, whether the list held more, and their steps run more than once. */
function sayHeld(run: Run, held: Held): void {
  const gone = held.missing === 0 ? "" : `, ${held.missing} the list named but Cloudflare held no more`;
  const more = held.truncated ? ", and the list held more past them" : "";
  run.say(`The last three days: ${held.read} instances read${gone}${more}, ${held.steps.length} steps, ${held.steps.filter((step) => step.attempts.length > 1).length} of them run more than once.`);
}

/** Say what the chain's steps came to, one line a step: its attempts, and the error of each that ended badly. */
function sayChain(run: Run, chain: Chain): void {
  const attempts = chain.steps.reduce((sum, step) => sum + step.attempts.length, 0);
  run.say(`The job: ${chain.instances} instances, ${chain.steps.length} steps, ${attempts} attempts.`);

  for (const step of chain.steps) {
    const errors = step.attempts.flatMap((attempt, index) => (attempt.ended === "failed" ? [`attempt ${index + 1}: ${attempt.error}`] : []));
    run.say(`  ${step.step}: ${step.attempts.length} ${step.attempts.length === 1 ? "attempt" : "attempts"}${errors.length === 0 ? "" : `; ${errors.join("; ")}`}`);
  }
}

/** Say what the analytics showed of the copy's span, beside what the span held. */
function saySpan(run: Run, span: Span, chain: Chain): void {
  if (isStop(span.shown)) {
    run.annotate("warning", `Workers analytics: not read: ${reasonOf(span.shown)}.`);

    return;
  }

  const { shown } = span;
  const figures = `${COUNT.format(shown.requests)} invocations, ${COUNT.format(shown.subrequests)} subrequests by the Workers metric (whether it counts the bindings' calls, no page says), ${COUNT.format(shown.stopped)} stopped past a limit`;
  const held = `the span held the request that began the copy and ${chain.instances} instances of its job`;
  const behind = span.caughtUp ? "" : "; the figures had not caught up with them when the wait ended";
  run.say(`Workers analytics over the copy's span, a minute wide on each side: ${figures}; ${held}${behind}.`);
}

/**
 * Copy the source by the install's job, read the chain whole, and judge it.
 *
 * @param track - told the copy as soon as it is begun, and again once its job ended, so that the way out settles it
 * @returns the verdict's kind, or why the copy was not read to its end
 */
async function readCopy(run: Run, client: Client, source: string, names: Names, track: (copy: TrackedCopy) => void, held: readonly StepRun[]): Promise<Verdict["kind"] | Stop> {
  const from = Date.now();
  const begun = await beginCopy(client, source, names.copy);
  if (isStop(begun)) return begun;

  track({ upload: begun.upload, ended: false });
  run.say(`The copy: ${begun.files} files, ${begun.copied} copied by the request that began it; the install's job copies the rest.`);
  const ended = await awaitJob(run, begun.upload);
  if (typeof ended === "object") return ended;

  if (ended === "running" || ended === "not started") return NOT_ENDED[ended];

  track({ upload: begun.upload, ended: true });
  const chain = await readChain(run, { kind: "copy", upload: begun.upload });
  if (isStop(chain)) return chain;

  sayChain(run, chain);
  const end = chain.end === undefined ? Number.NaN : Date.parse(chain.end);
  const to = (Number.isFinite(end) ? end : Date.now()) + SPAN_PAD_MS;
  saySpan(run, await awaitInvocations(run, { from: isoSeconds(from - SPAN_PAD_MS), to: isoSeconds(to) }, 1 + chain.instances), chain);
  const verdict = verdictOf([...chain.steps, ...held]);
  run.say(verdict.line);

  return verdict.kind;
}

/**
 * Take back what the run made: the copy settled by its upload where one was learned, every upload of the run's two names not settled yet found in the database and given up, then every site of the two names removed.
 * The sites are swept whether or not the database answered.
 *
 * @param source - the source's id, where the publish answered one
 * @returns why something of it is left, one entry each; none once nothing is
 */
export async function takeBack(client: Client, query: Query, source: string | undefined, copy: TrackedCopy, own: string): Promise<Stop[]> {
  const names = namesOf(own);
  const left: (Stop | undefined)[] = [await settleCopy(client, source, copy)];
  const unsettled = await unsettledUploads(query, names);
  if (isStop(unsettled)) left.push(unsettled);
  else for (const upload of unsettled) left.push(await cancelCopy(client, upload));

  left.push(await sweepNamed(client, [names.source, names.copy]));

  return left.filter((stop) => stop !== undefined);
}

/**
 * Take back what the probe made, and say what is left.
 *
 * @returns why something of it is left, or `undefined` once nothing is; what is left runs out in a day, or the sweep of the live checks removes it
 */
async function cleanUp(run: Run, client: Client, query: Query, source: string | undefined, copy: TrackedCopy, own: string): Promise<Stop | undefined> {
  const left = await takeBack(client, query, source, copy, own);
  for (const stop of left) run.annotate("warning", `${reasonOf(stop)}; it runs out in a day, or the live checks' sweep removes it.`);

  return left[0];
}

/** The run's work: the source published, and the copy read by its job. */
async function work(run: Run, client: Client, reached: Reached, own: string, track: (copy: TrackedCopy) => void, held: readonly StepRun[]): Promise<{ readonly source: string | undefined; readonly ended: Verdict["kind"] | Stop }> {
  const published = await publishPages(reached, own, FILES);
  if (isStop(published)) return { source: undefined, ended: published };

  return { source: published.id, ended: await readCopy(run, client, published.id, namesOf(own), track, held) };
}

/**
 * Run the probe on a reached install. What it made is taken back on every way out, a failed publish's included, a failure of that counted as the probe's own unless it failed before.
 *
 * @param own - the run's own name, which names its source, and under which it names its copy
 * @returns the verdict's kind, or why the probe stopped short of one
 */
export async function probe(run: Run, reached: Reached, own: string): Promise<Verdict["kind"] | Stop> {
  const client = createClient(reached);
  const sweeper = createClient({ ...reached, fetch: reached.cleanup });
  const held = await readHeld(run, Date.now());
  if (isStop(held)) run.annotate("warning", `The instances of the last three days were not read: ${reasonOf(held)}.`);
  else sayHeld(run, held);

  let copy: TrackedCopy = { upload: undefined };
  let made: { readonly source: string | undefined; readonly ended: Verdict["kind"] | Stop };

  try {
    made = await work(
      run,
      client,
      reached,
      own,
      (tracked) => {
        copy = tracked;
      },
      isStop(held) ? [] : held.steps,
    );
  } catch (error) {
    await cleanUp(run, sweeper, reached.query, undefined, copy, own).catch(() => run.annotate("warning", "the cleanup threw as well; what the run made runs out in a day, or the live checks' sweep removes it"));

    throw error;
  }

  const left = await cleanUp(run, sweeper, reached.query, made.source, copy, own);

  return left !== undefined && typeof made.ended === "string" ? left : made.ended;
}

/** Reads rows of the install's database at Cloudflare, with the key a live run holds, through core's driver on the API: a statement answered as failed inside a call the API took is no answer. */
function queryOf(run: Run, databaseId: string): Query {
  const driver = apiDriver(run.connection, { accountId: run.accountId, databaseId });

  return async (sql, params) => {
    try {
      const [result] = await driver.batch([{ sql, params: [...params] }]);

      return result?.rows ?? [];
    } catch (error) {
      return error instanceof ApiRefused ? stopOf(error.failure, DATABASE_RIGHT) : { kind: "failed", what: "the install's database did not answer the statement" };
    }
  };
}

/** Run the probe with every request to the install metered; a run past a meter's ceiling stopped there, once its cleanup, under an allowance of its own, is through. */
async function measured(run: Run, server: string, token: string, query: Query, own: string): Promise<Verdict["kind"] | Stop> {
  const meters = meteredFetches(sendLive);
  const ended = await probe(run, { server, token, fetch: meters.working, cleanup: meters.cleanup, query }, own);
  const stopped = meters.stopped();

  return stopped === undefined ? ended : { kind: "failed", what: stopped };
}

/**
 * Make this run's token, run the work with it, and remove the token last by its stamped note: whether the work ended, stopped, or threw, and whether the seeding answered, since a seed whose reply was lost may have stored the row all the same.
 *
 * @returns what the work came to; a token left in place is the run's own failure where the work ended well
 */
export async function withToken(run: Run, database: string, work: (token: string) => Promise<Verdict["kind"] | Stop>): Promise<Verdict["kind"] | Stop> {
  const removeToken = async (): Promise<Stop | undefined> => {
    const left = await removeTokens(run, database, Date.now());
    if (left !== undefined) run.annotate("error", `This run's token was not removed: ${reasonOf(left)}; its row runs out in an hour.`);

    return left;
  };
  let ended: Verdict["kind"] | Stop;

  try {
    const token = await seedToken(run, database, Date.now());
    ended = typeof token === "string" ? await work(token) : token;
  } catch (error) {
    await removeToken();

    throw error;
  }

  const left = await removeToken();

  return typeof ended === "object" ? ended : (left ?? ended);
}

/**
 * The probe from the environment to its exit code: on the test account alone, with this run's token made first and removed last.
 *
 * @param own - the run's own name, which names its source, and under which it names its copy
 */
async function runProbe(run: Run, own: string): Promise<number | Stop> {
  const found = await findInstall(run);
  if (isStop(found)) return found;

  const refused = await refuseOtherAccount(run, found.zone);
  if (refused !== undefined) return refused;

  const database = await findDatabase(run);
  if (database === undefined) return { kind: "skipped", needs: "the install's database, which the converge step makes" };

  if (typeof database !== "string") return database;

  const ended = await withToken(run, database, (token) => measured(run, `https://${found.adminHost}`, token, queryOf(run, database), own));

  return typeof ended === "object" ? ended : 0;
}

if (import.meta.main) {
  // The stamp tells this run from another in the token's note and in its sites' names: every run by hand would else be `local-1`.
  const stamp = stampOf(Date.now());
  const opened = openRun();
  const run = { ...opened, id: `${opened.id}-${stamp}` };
  const ended = await runProbe(run, `${NAME}-${stamp}`);
  process.exitCode = typeof ended === "number" ? ended : reportStop(run, ended, "The retry probe could not run");
}
