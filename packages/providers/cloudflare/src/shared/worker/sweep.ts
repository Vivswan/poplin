// One scheduled run of the sweep: the pieces a start brings, as far as the run takes their calls, then as many steps of core's walk as fit one invocation, from where the run before stopped.
// A start is the beginning of a UTC day, or an update that put the running code in place. A piece that came through is kept as done for the start it ran for, so the runs after a start share the pieces out; one that got no answer stays due.
//                           database calls                                                                                                          other calls                                                   in all   wanted by
//   the run's start          1: the last asking, the settings, the walk's place, the kept run of the domain with what waits under it, and the pieces' starts, read together   0                                   1
//   the update               2: the answer written, the piece kept                                                                                    1: the website asked                                          3        a day, `update_check` on
//   the release it starts    6: the try, the logs' setting read, the audit entry, the try taken back or a problem noted                               12: the release read, fetched, and put in place                18       an asking that found one due
//   the login repaired       4: an audit entry, a problem noted or ended, the policy's moment where it was written, the piece or the stop kept     21: the repair's 17, which it stops at, and the two alerts' 4   25   a day and an update, with a key
//   the logs stated          3: the setting read again after each of two writings, the piece kept; the stop kept and noted where the try stopped       6: 2 x (the read, one more where busy, and written where it differs)   9    a day, with a key
//   the rules written anew   7: the change set to wait, 2 x (the mark set with what is stored read, the settling), a problem noted, the stop or the piece kept   12: 2 x 6 to Cloudflare                          19       an update, with a key
//   the users carried        6: 2 x (the mark set with what is stored read, the settling), a problem noted, the stop or the piece kept; 2 where a run only confirms   16: 2 x 8; 4 where nothing differs   22
//   the rules confirmed      6: 2 x (the mark set with what is stored read, the settling), a problem noted or the stop kept                           12: 2 x 6; 3 where nothing differs                             18       a change that waits
//   one step over sites      4: a listing of what is due, its 5 sites changed in one call, their folders forgotten in one, the count of bucket writes   150: 5 x 30 to the bucket                                    154
//   one step, at most       12: over the uploads: a listing, 5 x (an upload given up, its record removed), and the count of bucket writes             150: 5 x 30 to the bucket                                    162
//   a step over uploads      1 more: a copy nobody finished, noted as a problem                                                                       0                                                            1
//   a walk, nothing due      5: a listing each of the expired sites, the sat-out ones, the old uploads, and the leftovers, and the logins that ran out removed   0                                                  5
//   one run, at most        40: the start, the pieces, the steps, the count and the place written; one invocation 50, with the 10 an instance starting in it makes before the run                 290, 300
// Cloudflare's Free plan answers one invocation 1,000 calls to its own services, D1's queries (a batch being one) and the bucket's calls together: the run's 300 stay well under. A database or a bucket of the
// person's own is reached by fetch, which the plan answers 50 requests an invocation, Cloudflare's API and the website among them: there the pieces and the steps share the outside's 40. A piece runs only while every
// pool it draws on has room for the most it makes, which the run takes as it admits it, else it waits for a later run: on a database reached by fetch the login's repair does not fit beside the asking and a release, 47 of the 40,
// so it waits for the run after. The update goes first: a piece ahead of it would pay the start a release keeps and takes back, which no admission counts. The pool holds for an account whose Access policies and applications
// fit a page each, one of them two, whose zone is found in one read by its name, and one read of a piece answered busy once: past that a try stops at its count, noted and done for the day; the next day's first run with room tries again.
// A run with nothing due makes 6 queries, with a key or without, however many sites the install holds. A run writes no row but for what was due, the walk's place where the walk moved, the day's one answer, and each piece kept.
// The call that ends a walk also removes the audit entries and the ended tokens of over 90 days ago: at most 125 rows a run. A change of the users that did not reach Cloudflare is carried once a run, until it is settled;
// the guard rules and the alerts wait for a run a minute or more after their last try: it reads Cloudflare, writes what differs, and lets the mark go only where it wrote nothing. A run may list the bucket a
// thousand times a day beyond `max_storage_writes_per_day`, so no other work of a day keeps it from removing files.

import { startDueUpdate } from "@poplin/core/src/actions/update/auto-update";
import { UPDATE_API_CALLS } from "../release/update/self-update";
import { type Asking, checkForUpdate } from "@poplin/core/src/actions/update/check-update";
import { endProblems, meterNoted, noteProblem } from "@poplin/core/src/actions/install/problems";
import { signedBy } from "@poplin/core/src/actions/access/reach";
import { type Install, refuse } from "@poplin/core/src/actions/records";
import type { Updating } from "@poplin/core/src/actions/start-update";
import { type PieceOutcome, runStartPieces, type StartPiece, SWEEP_SPARE_WRITES, sweepExpired } from "@poplin/core/src/actions/install/sweep";
import { SWEEPER } from "@poplin/core/src/auth/scopes";
import { alertAddresses, type SettingValues } from "@poplin/core/src/records/settings";
import { type CallCost, type CallPool, POOL_CALLS, type QueryBudget, type StoreBudget } from "@poplin/core/src/records/call-budget";
import { REMOVAL_CALLS_PER_PAGE } from "@poplin/core/src/storage/storage";
import { followUsers, type UsersFollow } from "@poplin/app/src/console/access/users-follow";
import { followLogs, type LogsFollow } from "@poplin/app/src/console/settings/logs-follow";
import { carryRulesAnew, followRules, type RulesFollow } from "@poplin/app/src/console/settings/rules-follow";
import type { SweepStart } from "@poplin/core/src/database/upkeep/database";

import { LOGS_PUSH_CALLS } from "../install/pieces/worker-logs/logs-follow";
import { type LoginRepair, REPAIR_CALLS } from "../install/pieces/access/login-repair";
import { ALERT_CALLS, type KeptAlerts } from "../install/pieces/alerts/account-alert";
import { PUSH_CALLS } from "../install/key/users-follow";
import { RULES_PUSH_CALLS } from "../../with-domain/pieces/rules/rules-follow";

/** How many sites or uploads one step looks at. */
const STEP_ITEMS = 5;

/** The call to the database a step over the uploads may make beyond a step's: a copy nobody finished, noted as a problem. */
const NOTE_CALLS = 1;

/** The most sites, uploads, and folders one run changes: three steps' worth. A site removed for good writes about 11 rows, so the 96 runs of a day that each find a full trash write a sixth of the day's 100,000. */
const RUN_ITEMS = 15;

/** The database calls a run makes after its steps, which a step must leave room for: the write of the day's count and the write of the place. A piece leaves room for none: with no step after it, nothing is counted and the place does not move. */
const CLOSING_CALLS = 2;

/** The requests one carrying of the users sends at most: a try's count, which it stops at, twice, for the users and for ones that changed meanwhile. */
const FOLLOW_CALLS = 2 * PUSH_CALLS;

/** The requests one carrying of the settings to the guard rules sends at most: a try's count, which it stops at, twice, for the settings and for ones that changed meanwhile. */
const RULES_CALLS = 2 * RULES_PUSH_CALLS;

/** The requests one stating of the logs sends at most: a try's count, which it stops at, twice, for the setting and for one that changed meanwhile. */
const LOGS_CALLS = 2 * LOGS_PUSH_CALLS;

/** The most requests an update sends: seven to the website and the release's page, the redirect of each file among them, and its count to Cloudflare's API, which it stops at. */
const SELF_UPDATE_REQUESTS = 7 + UPDATE_API_CALLS;

/** The queries an update's upload makes past the run's counted database: the setting of the logs, read by the updater the instance was built with. */
const SELF_UPDATE_QUERIES = 1;

/**
 * The most calls each piece of a run makes, as the table above adds them up: to the database, the piece kept as done among them, and to the web. A piece, a carry, or a step is admitted by these alone,
 * and the web's are taken as declared. A step's calls to the bucket beside its own are one bounded removal an item, as the store's budget bounds it: 150 under a binding's.
 */
const CALLS = {
  update: { database: 2, web: 1 },
  release: { database: 6, web: SELF_UPDATE_REQUESTS },
  login: { database: 4, web: REPAIR_CALLS + ALERT_CALLS },
  logs: { database: 3, web: LOGS_CALLS },
  rules: { database: 7, web: RULES_CALLS },
  users: { database: 6, web: FOLLOW_CALLS },
  carry: { database: 6, web: FOLLOW_CALLS },
  confirm: { database: 6, web: RULES_CALLS },
  step: { database: 12, web: 0 },
} as const satisfies Record<string, CallCost>;

/** What a repair that sent its count of requests before it was through is noted as: the account's lists run past a run's requests, and the next day's run goes on where it stopped. */
const NO_ROOM = "no_room: the account's Access lists run past the requests one run has";

/** What a repair whose keeping of the alerts sent its count before it was through is noted as: the login is stopped for the day, and the alert left is kept by the next day's first run with room, or by a person's Domain repair sooner. */
const NO_ROOM_ALERTS = "no_room: the account's alerts run past the requests one run has";

/** What the moment a repair last wrote the users' policy is kept under, beside the pieces: the start the users' carry is done once for. */
const POLICY_WRITTEN = "policy-written";

/** What a piece or a carry that stopped at its count is kept under, by its side, with the day it stopped: no piece or carry of that day tries the side again; the next day's first run with room does, and a person's Domain repair sooner. */
const STOPPED = { login: "login-stopped", users: "users-stopped", logs: "logs-stopped", rules: "rules-stopped" } as const;

/** The sides whose pieces are carries, each with the refusal of its last try kept. */
type Carried = keyof Sides["tries"];

/** What a stating of the logs that sent its count before it was through is noted as: the logs' follow notes nothing itself. */
const NO_ROOM_LOGS = "no_room: the Worker's settings ran past the requests one run has";

/** How long after a try a read of Cloudflare is trusted to show what the try wrote: a list or a ruleset read sooner may still answer what was there before. Two runs are a quarter of an hour apart, so a run's own try is this old at the next. */
const SETTLED_AFTER_MS = 60_000;

/** The milliseconds of one UTC day. */
const DAY_MS = 86_400_000;

/** Where a walk begins: at the sites that expired. The steps go on from there through the trash, the uploads, and the leftovers. */
const START: NonNullable<Place> = { trash: false };

/** Where the walk stands, as the database keeps it between two runs; `undefined` once it reached its end. */
type Place = Awaited<ReturnType<Install["database"]["readSweepPlace"]>>;

/** What a repair of the login answered: what it wrote, whether the users' policy is among it, and why it stopped, `undefined` where the login stands. */
type Repaired = Awaited<ReturnType<LoginRepair["repair"]>>;

/** How a piece of the login ended: what is noted as `login_not_repaired`, if anything, and what the piece came to. */
interface Ended {
  readonly noted: string | undefined;
  readonly outcome: PieceOutcome;
}

/** The refusal the last try of a side at Cloudflare answered, `undefined` where it came through: what a piece reads its outcome from, since a follow answers the words for a screen and not the refusal. */
interface LastTry {
  refusal: string | undefined;
}

/** The version the install runs, when an update put it in place, what updates it, and the login's, the users', the alerts', the guard rules', and the logs' side at Cloudflare. */
interface Running {
  readonly version: string;
  readonly updatedAt: number | undefined;
  readonly updating: Updating;
  readonly login: LoginRepair;
  readonly follow: UsersFollow;
  readonly keepAlerts: (emails: readonly string[]) => Promise<KeptAlerts>;
  readonly rules: RulesFollow;
  readonly dailyLogs: LogsFollow;
}

/** The two budgets a run is sized by, each with the pool it draws on. */
interface Budgets {
  readonly database: QueryBudget;
  readonly store: StoreBudget;
}

/** The calls a run has made so far. A call to the database is one batch, D1's query or a libSQL server's request, counted as made; the web's are requests to Cloudflare's API or to the website, taken as a piece declares them. */
interface Tally {
  database: number;
  bucket: number;
  web: number;
}

/** Admit a piece's calls and count them against the run in one step: `true` where every pool the calls draw on has room, the web's then taken as declared; the piece runs under them, whatever it makes of them. */
type Take = (cost: CallCost) => boolean;

/** The sides at Cloudflare a run carries to, each answering through a wrapper that keeps its last try's refusal, since a follow answers the words for a screen and not the refusal. */
interface Sides {
  readonly follow: UsersFollow;
  readonly rules: RulesFollow;
  readonly dailyLogs: LogsFollow;
  readonly tries: Readonly<Record<"users" | "logs" | "rules", LastTry>>;
}

/** What one run's pieces work with: the install with every call counted, the install itself for what a request of this instance noted, what the run read at its start, its calls so far, what takes more, and its sides. */
interface Run {
  readonly install: Install;
  readonly watched: Install;
  readonly running: Running;
  readonly start: SweepStart;
  readonly tally: Tally;
  readonly take: Take;
  readonly sides: Sides;
}

/** Wrap a database, a bucket, or the website's asker so every call of a method of it is counted under its name. */
function counted<Target extends object>(target: Target, tally: Tally, under: keyof Tally): Target {
  return new Proxy(target, {
    get(inner, name) {
      const member: unknown = Reflect.get(inner, name, inner);
      if (typeof member !== "function") return member;

      return (...given: unknown[]): unknown => {
        tally[under] += 1;

        return Reflect.apply(member, inner, given);
      };
    },
  });
}

/**
 * The updater with the release's requests taken as it is readied, which a start asks for a release that is due alone, and the query its upload makes counted: the setting of the logs, read past the run's counted database.
 * A release the run has no room for is not readied: the start is answered `no_update`, which notes nothing and takes the start back, and the next day's asking finds the release due again.
 */
function countedUpdate(taking: Updating["self"], tally: Tally, take: Take): Updating["self"] {
  return {
    ...taking,
    ready: async (wanted) => {
      if (!take(CALLS.release)) return refuse("no_update");

      const ready = await taking.ready(wanted);
      if (!ready.ok) return ready;

      return {
        ...ready,
        put: () => {
          tally.database += SELF_UPDATE_QUERIES;

          return ready.put();
        },
      };
    },
  };
}

/** The calls to the bucket one item of a step makes at most: one removal of files, over the pages the store's budget gives a removal. */
function itemBucketCalls(budget: StoreBudget): number {
  return REMOVAL_CALLS_PER_PAGE * budget.removalPages;
}

/** What each pool has left under its line once the run's calls so far and `cost` are taken from it: the database's and the bucket's go to the pool each declares, the web's to the outside. */
function poolsLeft(tally: Tally, cost: CallCost, budgets: Budgets): Readonly<Record<CallPool, number>> {
  const spent: Record<CallPool, number> = { host: 0, outside: tally.web + cost.web };
  spent[budgets.database.pool] += tally.database + cost.database;
  spent[budgets.store.pool] += tally.bucket;

  return { host: POOL_CALLS.host - spent.host, outside: POOL_CALLS.outside - spent.outside };
}

/**
 * What each pool has left after `cost`, or `undefined` where `cost` does not fit: past the database's own line, or past the line of a pool it draws on, the database's and, for a request to the web, the outside.
 * The pieces, the carries, and the steps are admitted by this alone; a step adds the run's closing calls to its cost, and pays for its items from what the store's pool has left.
 */
function roomAfter(tally: Tally, cost: CallCost, budgets: Budgets): Readonly<Record<CallPool, number>> | undefined {
  if (tally.database + cost.database > budgets.database.most) return undefined;

  const left = poolsLeft(tally, cost, budgets);
  if (left[budgets.database.pool] < 0 || (cost.web > 0 && left.outside < 0)) return undefined;

  return left;
}

/** What admits a piece's calls and takes them: the web's as declared, since a piece counts its requests nowhere the run sees; the database's as the counted database makes them. */
function taker(tally: Tally, budgets: Budgets): Take {
  return (cost) => {
    if (roomAfter(tally, cost, budgets) === undefined) return false;

    tally.web += cost.web;

    return true;
  };
}

/**
 * How many items the next step at a place takes: none once the step's database calls and the run's closing ones would pass the database's line or its pool's. Else the pool the bucket's calls draw on pays:
 * the host's keeps a step whole or none, as the free plan's budget rows measure it; the outside's gives one sized to what it has left, so a run with a piece's calls behind it still steps while one removal fits.
 */
function stepItems(tally: Tally, place: Place, budgets: Budgets, changed: number): number {
  if (place === undefined) return 0;

  const left = roomAfter(tally, { database: CALLS.step.database + ("uploads" in place ? NOTE_CALLS : 0) + CLOSING_CALLS, web: 0 }, budgets);
  if (left === undefined) return 0;

  const most = Math.min(STEP_ITEMS, RUN_ITEMS - changed);
  const paid = Math.floor(left[budgets.store.pool] / itemBucketCalls(budgets.store));
  if (budgets.store.pool === "host") return paid >= STEP_ITEMS ? most : 0;

  return Math.max(0, Math.min(most, paid));
}

/**
 * Keep the alerts of the install's kind for the users its settings choose.
 *
 * @param emails - who the alerts go to, as the run read the settings; none on an install with no user, which is asked nothing
 * @returns the name of each alert this call made or changed, those written before a refusal among them, and the refusal where the keeping stopped
 */
function keptAlerts(running: Pick<Running, "keepAlerts">, emails: readonly string[]): Promise<KeptAlerts> {
  return emails.length === 0 ? Promise.resolve({ wrote: [] }) : running.keepAlerts(emails);
}

/**
 * What a piece comes to by the refusal its side at Cloudflare answered last: no answer leaves it due for the next run; all else is done, noted by the carry where a person must act.
 * A try stopped at its count waits, stopped for the day: the next day's first run with room tries the side again, or a person's Domain repair sooner.
 */
function outcomeOf(refusal: string | undefined): PieceOutcome {
  if (refusal === "unreachable") return "failed";

  return refusal === "no_room" ? "waits" : "done";
}

/** How bad an outcome is: the worse of two is the piece's. */
const SEVERITY: Readonly<Record<PieceOutcome, number>> = { done: 0, waits: 1, failed: 2 };

/** The worse of two outcomes: failed over waits over done. */
function worseOf(left: PieceOutcome, right: PieceOutcome): PieceOutcome {
  return SEVERITY[left] >= SEVERITY[right] ? left : right;
}

/** Keep the refusal of a try, and hand its answer on. */
function answered<Answer extends { readonly ok: true } | { readonly ok: false; readonly refusal: string }>(last: LastTry, answer: Answer): Answer {
  last.refusal = answer.ok ? undefined : answer.refusal;

  return answer;
}

/** The run's sides, each with the refusal of its last try kept. */
function sidesOf(running: Running): Sides {
  const tries: Record<"users" | "logs" | "rules", LastTry> = { users: { refusal: undefined }, logs: { refusal: undefined }, rules: { refusal: undefined } };
  const follow: UsersFollow = { ...running.follow, push: async (users, alerts) => answered(tries.users, await running.follow.push(users, alerts)) };
  const dailyLogs: LogsFollow = { ...running.dailyLogs, push: async (kept) => answered(tries.logs, await running.dailyLogs.push(kept)) };
  const rules: RulesFollow = { ...running.rules, push: async (wanted) => answered(tries.rules, await running.rules.push(wanted)) };

  return { follow, rules, dailyLogs, tries };
}

/**
 * What a piece's or a carry's try came to, read beside the refusal of its last push: carried is done; no answer leaves it due for the next run; a try that stopped at its count waits, stopped for the day;
 * a refusal a person must mend is done, noted by the follow; what else did not carry, a list that changed while it was written among it, stays due, so the next run carries the newest.
 */
function carryOutcome(carried: boolean, refusal: string | undefined): PieceOutcome {
  if (refusal === "unreachable") return "failed";

  if (refusal === "no_room") return "waits";

  return carried || refusal !== undefined ? "done" : "waits";
}

/** How a repair that stopped ends: one Cloudflare did not answer leaves the piece due and notes nothing; every other is noted, in words naming the cause where it sent its count, and the day's repair is done with it. */
function repairEnded(refusal: Exclude<Repaired["refusal"], undefined>): Ended {
  if (refusal === "unreachable") return { noted: undefined, outcome: "failed" };

  return { noted: refusal === "no_room" ? NO_ROOM : refusal, outcome: "done" };
}

/**
 * How the alerts' keeping after a repair that came through ends: one that sent its count is noted, and the piece waits, stopped for the day: the next day's first run with room keeps the alert left, or a person's Domain repair sooner.
 * No answer leaves the piece due; a key that may not make an alert is the Domain screen's to show.
 */
function alertsEnded(refusal: KeptAlerts["refusal"]): Ended {
  return { noted: refusal === "no_room" ? NO_ROOM_ALERTS : undefined, outcome: outcomeOf(refusal) };
}

/**
 * Put the login in front of the install back with the key the install holds, and keep the alerts: what is missing or differs is written, and what stands costs reads alone.
 * What the two wrote is kept as an audit entry the sweep signs; an alert the carry of the users made after them is in none.
 * A repair that stopped is noted as a problem, but for one Cloudflare gave no answer to; one that sent its count of requests before it was through is noted in words that name the cause, and the day's repair
 * is done with it: what it wrote stands, the next day's run goes on from there, and the Domain screen's Repair does it all at once. A keeping of the alerts that sent its count is noted the same way.
 * The piece comes to the worse of the two, failed over waits over done: no answer to either leaves it due, unnoted, and an alert the key may not make is the Domain screen's to show.
 *
 * @param settings - the settings as the run read them: the users the login is made to let through, and who the alerts go to
 * @returns whether the users' policy was written, whether the login stands, repaired or found so, and what the piece came to
 */
async function repairLogin(install: Install, running: Pick<Running, "login" | "keepAlerts">, settings: Pick<SettingValues, "users" | "alert_users">): Promise<{ readonly users: boolean; readonly stands: boolean; readonly outcome: PieceOutcome }> {
  const { wrote, users, refusal } = await running.login.repair(settings.users);
  // A key Cloudflare refuses, and a Cloudflare that does not answer, would say the same of the alerts; a repair that sent its count has none left for them.
  const alerts = refusal === "key_refused" || refusal === "unreachable" || refusal === "no_room" ? { wrote: [] } : await keptAlerts(running, alertAddresses(settings));

  if (wrote.length + alerts.wrote.length > 0) await install.database.appendAudit({ action: "domain_synced", detail: { run: "repair", from: "sweep", changed: [...wrote, ...alerts.wrote] } }, signedBy(SWEEPER, install.now()));

  const repair = refusal === undefined ? undefined : repairEnded(refusal);
  const kept = alertsEnded(alerts.refusal);
  const noted = repair?.noted ?? kept.noted;
  if (noted !== undefined) await noteProblem(install, "login_not_repaired", new Error(noted));

  return { users, stands: refusal === undefined, outcome: worseOf(repair?.outcome ?? "done", kept.outcome) };
}

/**
 * The pieces of a run, in their order, each with the moment of the latest start that wants it: the day's first moment for the day's, the update's for an update's, the moment a repair last wrote the users' policy for
 * the users' carry, and `undefined` for one the install holds no key for. The login is wanted by a day and an update both: a version may expect another login than the one before. An install with no settings yet has no piece to do.
 *
 * @param asking - what sends the day's one request for the newest version, and where to
 */
function piecesOf(run: Run, asking: Asking): readonly StartPiece[] {
  const { install, watched, running, start, tally, take, sides } = run;
  const { settings } = start;
  if (settings === undefined) return [];

  const now = watched.now();
  const day = now - (now % DAY_MS);
  const updated = running.updatedAt !== undefined && running.updatedAt <= now ? running.updatedAt : undefined;
  const keyed = (side: { holdsKey(): boolean }, since: number | undefined): number | undefined => (side.holdsKey() ? since : undefined);
  // The moment the users' policy was last written by a repair: this run's where it wrote one, else as the run's start read it.
  const policy = { written: start.pieces.get(POLICY_WRITTEN) };
  const { follow, rules, dailyLogs, tries } = sides;
  // The day each side last stopped at its count, as the run's start read it and as this run's pieces add to it: a side stopped today is wanted by no piece until the next day's first run.
  const stops: Record<keyof typeof STOPPED, number | undefined> = { login: start.pieces.get(STOPPED.login), users: start.pieces.get(STOPPED.users), logs: start.pieces.get(STOPPED.logs), rules: start.pieces.get(STOPPED.rules) };
  const unlessStopped = (side: keyof typeof STOPPED, since: number | undefined): number | undefined => ((stops[side] ?? -1) >= day ? undefined : since);
  // A try that stopped at its count is kept as stopped for the day and the piece waits, unmarked: the next day's first run with room runs it again, and a person's Domain repair sooner. The logs' stop is noted here, since their follow notes nothing.
  const ended = async (side: Carried, carried: boolean): Promise<PieceOutcome> => {
    const { refusal } = tries[side];
    if (refusal === "no_room") {
      stops[side] = day;
      await watched.database.keepStartPiece(STOPPED[side], day);
      if (side === "logs") await noteProblem(watched, "logs_not_stated", new Error(NO_ROOM_LOGS));
    }

    return carryOutcome(carried, refusal);
  };

  return [
    {
      name: "update",
      cost: CALLS.update,
      since: () => (settings.update_check ? day : undefined),
      // The asking keeps its own record of the day's answer, and a release the run had no room for is taken back by the start: the piece is done whatever the website said.
      run: async () => {
        const learned = await checkForUpdate(watched, asking, { last: start.updateCheck });
        if (learned !== undefined) await startDueUpdate(watched, { ...learned, version: running.version }, { ...running.updating, self: countedUpdate(running.updating.self, tally, take) });

        return "done";
      },
    },
    {
      name: "login",
      cost: CALLS.login,
      since: () => unlessStopped("login", keyed(running.login, Math.max(day, updated ?? 0))),
      run: async () => {
        const { users, stands, outcome } = await repairLogin(watched, running, settings);
        // The users may have changed since the run read them: where their policy was written, the carry after this piece reads them anew, now or on the first run with room for it.
        if (users) {
          policy.written = install.now();
          await watched.database.keepStartPiece(POLICY_WRITTEN, policy.written);
        }

        // A keeping of the alerts that stopped at its count is the login's stop for the day: a run that tried again would take the login's calls from every run of the day, and the steps would have none.
        if (outcome === "waits") {
          stops.login = day;
          await watched.database.keepStartPiece(STOPPED.login, day);
        }

        if (outcome !== "done") return outcome;

        // What a broken login was noted as ends with a repair that came through, and not with one refused for good. It is ended under the install's own database, which is what a request of this instance noted it under, so the call is counted here.
        if (stands) {
          tally.database += 1;
          await endProblems(install, ["login_stands"]);
        }

        return "done";
      },
    },
    {
      name: "users",
      cost: CALLS.carry,
      since: () => unlessStopped("users", keyed(running.follow, policy.written)),
      run: async () => ended("users", (await followUsers(watched, follow, "piece")).carried),
    },
    {
      name: "logs",
      cost: CALLS.logs,
      since: () => unlessStopped("logs", keyed(running.dailyLogs, day)),
      run: async () => ended("logs", (await followLogs(watched, dailyLogs, settings.provider_logs)).carried),
    },
    {
      name: "rules",
      cost: CALLS.rules,
      since: () => unlessStopped("rules", keyed(running.rules, updated)),
      run: async () => ended("rules", (await carryRulesAnew(watched, rules, "piece")).carried),
    },
  ];
}

/** Whether a mark is set, and old enough that a read of Cloudflare shows every write made under it. */
function settledBy(mark: number | null, now: number): boolean {
  return mark !== null && now - mark >= SETTLED_AFTER_MS;
}

/**
 * Carry to Cloudflare what still waits there, and confirm what a try carried, where the install holds a key to do it with and the run takes the calls: a refusal, or a run short of room, leaves the change waiting for the next run.
 * A try that sent its count is the exception: its side is stopped for the day and carried by no run of it, since on an account past the stated sizes the carry would take its requests from every run and leave the steps none.
 * A change of the users is carried at once. What a try compared, the guard rules and the alerts' address, is read again only once its mark is old enough, and the mark goes where that read found nothing to write.
 *
 * @param anew - the pieces this run ran, whatever each came to: after the users carried anew, or the guard rules written anew, a read now would trail that write and confirm nothing, and a second carry would spend the pool twice
 */
async function carryWaiting(run: Run, anew: readonly string[]): Promise<void> {
  const { watched: install, running, take, start, sides } = run;
  const kept = start.domainCheck;
  if (!running.follow.holdsKey() || kept === undefined) return;

  const now = install.now();
  const day = now - (now % DAY_MS);
  // A change or a try that came after the run read the marks is later than this moment, and the try that meets it confirms nothing.
  const trusted = { quietSince: now - SETTLED_AFTER_MS };
  const open = (side: Carried): boolean => !anew.includes(side) && (start.pieces.get(STOPPED[side]) ?? -1) < day;
  const stopped = async (side: Carried): Promise<void> => {
    if (sides.tries[side].refusal === "no_room") await install.database.keepStartPiece(STOPPED[side], day);
  };

  if (open("users") && (kept.users_changed_at !== null || settledBy(kept.alerts_changed_at, now)) && take(CALLS.users)) {
    await followUsers(install, sides.follow, trusted);
    await stopped("users");
  }

  if (open("rules") && settledBy(kept.rules_changed_at, now) && take(CALLS.confirm)) {
    await followRules(install, sides.rules, trusted);
    await stopped("rules");
  }
}

/**
 * Run the sweep for one scheduled invocation: go on where the run before stopped, and keep where this one stops.
 *
 * The place is kept in the database, since Cloudflare may start a new instance for every run. Only what is due is looked at, in as many steps as the budgets of the run pay for after its pieces.
 * The pieces a start brings run first, each where the run takes the most it makes: the day's asking with the release it may start, the login's repair, the logs stated, and the guard rules written anew after an update.
 *
 * @param asking - what sends the day's one request for the newest version, and where to
 * @param running - the version the install runs, when an update put it in place, and what updates it, for the update an install starts by itself, and the login's, the users', the guard rules', and the logs' side at Cloudflare
 * @throws {Error} the sweep was refused, or the database failed; what was moved or removed before stays so, and the next run begins where this one began
 */
export async function runSweep(install: Install, asking: Asking, running: Running): Promise<void> {
  const tally: Tally = { database: 0, bucket: 0, web: 0 };
  const database = counted(install.database, tally, "database");
  const meter = meterNoted({ ...install, database }, SWEEP_SPARE_WRITES);
  const start = await database.readSweepStart();
  const settled = start.settings === undefined ? {} : { knownSettings: start.settings };
  const watched: Install = { ...install, ...settled, database, store: counted(meter.store, tally, "bucket") };
  const budgets: Budgets = { database: install.database.budget, store: install.store.budget };
  const take = taker(tally, budgets);

  const run: Run = { install, watched, running, start, tally, take, sides: sidesOf(running) };
  const ran = await runStartPieces(watched, piecesOf(run, asking), start.pieces, take);
  await carryWaiting(run, ran);

  const begun: Place = start.place ?? START;
  let place: Place = begun;
  let changed = 0;

  try {
    let items = stepItems(tally, place, budgets, changed);

    while (place !== undefined && items > 0) {
      const swept = await sweepExpired(watched, SWEEPER, { limit: items, from: place });
      if (!swept.ok) throw new Error(`the sweep was refused: ${swept.code}`);

      changed += swept.trashed + swept.deleted + swept.uploads + swept.emptied;
      place = swept.next;
      items = stepItems(tally, place, budgets, changed);
    }
  } finally {
    await meter.settle();
  }

  // The place is kept where the walk moved: not where no step ran, nor where a walk began and ended inside this run with none kept before it.
  if (place !== begun && (place !== undefined || start.place !== undefined)) await watched.database.keepSweepPlace(place);
}
