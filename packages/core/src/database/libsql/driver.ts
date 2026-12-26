// Core's SQL driver on a libSQL server reached over HTTP: Turso, or a sqld of one's own.
//
// One batch is one request to the server's pipeline, and one transaction. The server runs a batch's steps in order under conditions and promises no atomicity of its own
// (docs/HRANA_3_SPEC.md of the libsql repository, "Batches"), so the steps spell the transaction out, and the results are read only when COMMIT ran:
//
//   BEGIN IMMEDIATE  BEGIN DEFERRED for a batch marked read-only
//   each statement   when the step before it ran, and the stream is still inside the transaction
//   COMMIT           the same
//   ROLLBACK         when COMMIT did not run
//
// A trial is the same request with ROLLBACK in COMMIT's place, under no condition: the statements run, each answers, and nothing of them stays, which proves what the database allows and leaves no mark.
//
// The server gives every stream a connection of its own (hrana/http/stream.rs of libsql-server) and runs the database in WAL mode, so a DEFERRED transaction that only reads goes on beside an
// open write and never waits for the write lock. It refuses `PRAGMA query_only` with a value (query_analysis.rs), so a batch cannot turn query_only on for its connection: core checks the mark first.

import { OUTSIDE_QUERY_BUDGET } from "../../records/call-budget";
import type { BatchOptions, SqlDriver, Statement, StatementResult } from "../driver";
import { type Condition, type Outcome, type Pipeline, readAnswer, type Step, toWireStatement } from "./wire";

/** The path of the server's pipeline, which takes a batch of steps as one request. */
const PIPELINE = "/v3/pipeline";

/** The header every request carries. */
const JSON_BODY = { "content-type": "application/json" } as const;

/** The step that begins a transaction that may write. IMMEDIATE takes the write lock at once, so a batch that reads and then writes is never refused as busy halfway through. */
const BEGIN_IMMEDIATE: Step = { stmt: { sql: "BEGIN IMMEDIATE", args: [] } };

/** The step that begins a transaction that only reads. DEFERRED takes no write lock, and under WAL a read waits for no writer. */
const BEGIN_DEFERRED: Step = { stmt: { sql: "BEGIN DEFERRED", args: [] } };

/** What keeps the transaction, under the condition the batch gives it. */
const COMMIT = "COMMIT";

/** What drops it, under the condition the batch gives it. */
const ROLLBACK = "ROLLBACK";

/** How many steps stand beside the statements: BEGIN before them, COMMIT and ROLLBACK after. */
const STEPS_BESIDE = 3;

/** How many steps stand beside the statements of a trial: BEGIN before them, ROLLBACK after. */
const TRIAL_STEPS_BESIDE = 2;

/** What is thrown when a step of a trial was skipped and none failed. */
const TRIAL_NOT_WHOLE = "the trial did not run whole: a step was skipped";

/** What is thrown when COMMIT did not run and no step failed. */
const NOT_ONE_TRANSACTION = "the batch did not stay one transaction: a statement ended it, so the ones after it did not run";

/** Where a server is, and what it asks for. */
export interface LibsqlPlace {
  /** The origin the server answers at, with no path: `https://my-database-example.turso.io`, or `http://127.0.0.1:8080`. */
  readonly url: string;

  /** The bearer token sent with every request; absent for a server that asks for none. */
  readonly token?: string;
}

/** What a driver is given beside the place: the `fetch` its requests go through, the runtime's own when absent. */
export interface LibsqlDriverOptions {
  readonly fetch?: (request: Request) => Promise<Response>;
}

/** The condition a step after `step` runs under: that step ran, and the stream is still inside the transaction. */
function afterStep(step: number): Condition {
  return { type: "and", conds: [{ type: "ok", step }, { type: "not", cond: { type: "is_autocommit" } }] };
}

/** The steps of one batch: BEGIN, the statements, COMMIT, ROLLBACK, each but the first under its condition. */
function stepsOf(statements: readonly Statement[], readOnly: boolean): Step[] {
  const steps: Step[] = [readOnly ? BEGIN_DEFERRED : BEGIN_IMMEDIATE];
  for (const statement of statements) steps.push({ condition: afterStep(steps.length - 1), stmt: toWireStatement(statement) });
  steps.push({ condition: afterStep(steps.length - 1), stmt: { sql: COMMIT, args: [] } });
  steps.push({ condition: { type: "not", cond: { type: "ok", step: steps.length - 1 } }, stmt: { sql: ROLLBACK, args: [] } });

  return steps;
}

/** A step's result once COMMIT ran: every statement ran, since COMMIT ran only after the last of them, and each after the one before it. */
function ranResult(step: Outcome): StatementResult {
  if (step.kind !== "ran") throw new Error("the database committed a batch with a statement unrun");

  return step.result;
}

/** The steps of one trial: BEGIN IMMEDIATE, the statements, and ROLLBACK under no condition, so the transaction ends whether every statement ran or one failed. */
function trialStepsOf(statements: readonly Statement[]): Step[] {
  const steps: Step[] = [BEGIN_IMMEDIATE];
  for (const statement of statements) steps.push({ condition: afterStep(steps.length - 1), stmt: toWireStatement(statement) });
  steps.push({ stmt: { sql: ROLLBACK, args: [] } });

  return steps;
}

/**
 * The statements' own results of a trial, each of which ran inside the transaction ROLLBACK then dropped.
 *
 * @param count - how many statements the trial had, between BEGIN and ROLLBACK
 * @throws {Error} the first step that failed, in the server's words: BEGIN's, a statement's, or ROLLBACK's, which fails once a statement ended the transaction; a step skipped with none failed; the server answered another
 *   count of steps
 */
function trialResultsOf(count: number, steps: readonly Outcome[]): StatementResult[] {
  if (steps.length !== count + TRIAL_STEPS_BESIDE) throw new Error(`the database answered ${steps.length} steps for ${count + TRIAL_STEPS_BESIDE}`);

  const failed = steps.find((step): step is Extract<Outcome, { kind: "failed" }> => step.kind === "failed");
  if (failed !== undefined) throw new Error(failed.message);

  if (steps.some((step) => step.kind !== "ran")) throw new Error(TRIAL_NOT_WHOLE);

  return steps.slice(1, count + 1).map(ranResult);
}

/**
 * The statements' own results, once COMMIT ran.
 *
 * @param count - how many statements the batch had, between BEGIN and COMMIT
 * @throws {Error} a statement failed, in the server's words; a statement ended the transaction; the server answered another count of steps, or committed with a statement unrun
 */
function resultsOf(count: number, steps: readonly Outcome[]): StatementResult[] {
  if (steps.length !== count + STEPS_BESIDE) throw new Error(`the database answered ${steps.length} steps for ${count + STEPS_BESIDE}`);

  if (steps[count + 1]?.kind !== "ran") {
    // ROLLBACK's own failure is left out: it fails when the transaction is already gone, which is the case named here.
    const failed = steps.slice(0, -1).find((step): step is Extract<Outcome, { kind: "failed" }> => step.kind === "failed");

    throw new Error(failed?.message ?? NOT_ONE_TRANSACTION);
  }

  return steps.slice(1, count + 1).map(ranResult);
}

/**
 * A libSQL server behind core's driver interface: every batch one request and one transaction, over the `fetch` given, so its queries draw on the outside's pool.
 * A server of one's own has no day's free allowance, so `AllowanceSpent` is never thrown and no rows read or written are kept.
 */
export class LibsqlDriver implements SqlDriver {
  readonly budget = OUTSIDE_QUERY_BUDGET;

  readonly #pipeline: string;

  readonly #headers: Readonly<Record<string, string>>;

  readonly #fetch: (request: Request) => Promise<Response>;

  constructor(place: LibsqlPlace, options: LibsqlDriverOptions = {}) {
    this.#pipeline = new URL(PIPELINE, place.url).href;
    this.#headers = place.token === undefined ? JSON_BODY : { ...JSON_BODY, authorization: `Bearer ${place.token}` };
    this.#fetch = options.fetch ?? ((request) => fetch(request));
  }

  async batch(statements: readonly Statement[], options: BatchOptions = {}): Promise<readonly StatementResult[]> {
    if (statements.length === 0) return [];

    return resultsOf(statements.length, await this.#sent(stepsOf(statements, options.readOnly === true)));
  }

  /**
   * Run statements in order inside one transaction that is rolled back whole: nothing of them takes effect, and each answers as it would have. A probe of what the database allows, which leaves nothing behind.
   * A statement that ends the transaction itself, COMMIT among them, keeps what ran before it: the trial is for statements that leave the transaction open.
   *
   * @returns one result per statement, in order
   * @throws {Error} a step failed, BEGIN, a statement, by a constraint, by the token's rights, or otherwise, or ROLLBACK; the server answered no batch
   */
  async trial(statements: readonly Statement[]): Promise<readonly StatementResult[]> {
    if (statements.length === 0) return [];

    return trialResultsOf(statements.length, await this.#sent(trialStepsOf(statements)));
  }

  /** Send one batch of steps as one request to the pipeline, and read the server's answer to it. */
  async #sent(steps: readonly Step[]): Promise<readonly Outcome[]> {
    const pipeline: Pipeline = { baton: null, requests: [{ type: "batch", batch: { steps } }, { type: "close" }] };
    // Called through a local, so a platform `fetch` given as the option is called as a function, never as a method of this driver, which it would refuse.
    const send = this.#fetch;
    const response = await send(new Request(this.#pipeline, { method: "POST", headers: this.#headers, body: JSON.stringify(pipeline) }));
    if (!response.ok) throw new Error(`the database answered ${response.status}: ${await response.text()}`);

    const answer = readAnswer(await response.json());
    if (!answer.ran) throw new Error(`the database did not run the batch: ${answer.message}`);

    return answer.steps;
  }
}
