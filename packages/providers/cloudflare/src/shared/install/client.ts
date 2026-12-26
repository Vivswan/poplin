// The one way poplin calls the Cloudflare API: the caller passes the key on every call and nothing here keeps it.

import { BaseCloudflare } from "cloudflare/client";
import { APIConnectionError, APIError } from "cloudflare/error";
import type { V4PagePaginationArray } from "cloudflare/core/pagination";
import { BaseZones } from "cloudflare/resources/zones/zones";
import * as v from "valibot";

// Where every call goes, unless a test names another place.
const API = "https://api.cloudflare.com/client/v4";

// The status of an answer that asks to wait.
const RATE_LIMITED_STATUS = 429;

// The milliseconds of a second, which an answer that asks to wait counts in.
const MS_PER_SECOND = 1000;

// The plans a zone can be on, as the first word of Cloudflare's name for one.
const ZONE_PLANS: ReadonlySet<string> = new Set(["free", "pro", "business", "enterprise"]);

// One entry of the `errors` list in a reply, as far as a refusal is read.
const REFUSAL = v.object({ code: v.number(), message: v.string() });

/** What a page says of its whole list, which the SDK's types leave out: how many items the list holds. */
const PAGE_INFO = v.object({ total_count: v.optional(v.number()) });

/**
 * Where to send a call and the key that authorises it. `baseUrl` and `fetch` are absent outside tests.
 * `sleep` waits so many milliseconds before a call is made again, as between two reads of settings that trail an upload: the platform's own timer where absent.
 * Its `why` is the line a person is shown meanwhile, on a wait long enough to need one.
 * `ride` makes a call again while its answer asks to wait, and only the connection of an install command has one: with it the SDK tries such an answer once, and every wait is the rider's.
 * `stopped` is the run's stop, which a command's connection carries: no call is made after it, and a call it aborted is passed on as the stop, never as a failure of the connection; absent outside a command.
 * `handled` is the status of an answer the caller answers for by itself, which `unretriedOn` sets: the SDK tries one no further, and a rider waits none out, whatever wait it names; absent elsewhere.
 * `now` is the command's clock, in milliseconds since the epoch, which a time of day Cloudflare names a wait by is read against: the platform's own where absent.
 */
export interface Connection {
  readonly key: string;
  readonly baseUrl?: string | undefined;
  readonly fetch?: ((input: string | URL | Request, init?: RequestInit) => Promise<Response>) | undefined;
  readonly sleep?: ((milliseconds: number, why?: string) => Promise<void>) | undefined;
  readonly ride?: (<Value>(call: () => Promise<CloudflareResult<Value>>) => Promise<CloudflareResult<Value>>) | undefined;
  readonly stopped?: AbortSignal | undefined;
  readonly handled?: number | undefined;
  readonly now?: (() => number) | undefined;
}

/** One entry of the `errors` list in Cloudflare's reply. */
interface ApiRefusal {
  readonly code: number;
  readonly message: string;
}

/**
 * A call that did not succeed. `refused` is Cloudflare's own answer. `rate-limited` is a last answer that asked to wait: a busy answer (429), or one the SDK would try again (408, 409, 5xx) that names a wait,
 * with the wait where it named one that can be read, in `retry-after-ms`, or in `retry-after` as seconds or as a time of day. `network` means no answer arrived.
 */
export type CloudflareFailure =
  | { readonly ok: false; readonly failure: "refused"; readonly status: number; readonly errors: readonly ApiRefusal[] }
  | { readonly ok: false; readonly failure: "rate-limited"; readonly afterMs?: number }
  | { readonly ok: false; readonly failure: "network"; readonly message: string };

/** The `result` of Cloudflare's reply, or why there is none. */
export type CloudflareResult<Value> = { readonly ok: true; readonly value: Value } | CloudflareFailure;

/** The statuses of a refusal that says the token may not have the thing. */
const DENIED_STATUSES: ReadonlySet<number> = new Set([401, 403]);

/** Cloudflare's code for an account that has no R2: a refusal that says the account may not have the thing, whatever its status. */
const NOT_ENTITLED = 10_042;

/**
 * Whether a failed call is Cloudflare's answer that the token or the account may not have the thing: a refusal of the token (401, 403), or of the account for the product it has not (R2's `NotEntitled`).
 * Anything else, a timeout or a bad request among the 4xx, an exhausted rate limit, a failure of Cloudflare's own, a network failure, is no answer: nothing is known of the thing, and a run that went on as if it were absent could delete around it.
 */
export function isDenied(failure: CloudflareFailure): boolean {
  return failure.failure === "refused" && (DENIED_STATUSES.has(failure.status) || failure.errors.some((error) => error.code === NOT_ENTITLED));
}

/** The plan a zone is on; an unknown plan reads as `free`, the one with the tightest limits. */
export type ZonePlan = "free" | "pro" | "business" | "enterprise";

/** A zone the key can change, with the account it is in. */
export interface Zone {
  readonly id: string;
  readonly name: string;
  readonly plan: ZonePlan;
  readonly accountId: string;
}

/** The statuses the SDK tries again by itself, and honors a named wait for: a timeout, a conflict, a busy answer, and a failure of Cloudflare's own. */
const TRIED_AGAIN = new Set([408, 409, RATE_LIMITED_STATUS]);

/** Whether an answer of the status is one the SDK would try again: a named wait on any other, a refusal's say, is no wait. */
function triedAgain(status: number | undefined): boolean {
  return status !== undefined && (TRIED_AGAIN.has(status) || status >= 500);
}

/** A header's text with its blanks trimmed; `undefined` where the header is absent or blank, which names nothing. */
function headerOf(headers: Pick<Headers, "get"> | undefined, name: string): string | undefined {
  const text = headers?.get(name)?.trim();

  return text === undefined || text === "" ? undefined : text;
}

/**
 * The wait an answer asks for, in milliseconds: its `retry-after-ms`, or else its `retry-after`, a count of seconds or a time of day, read as what is left until it on the command's clock, where the SDK
 * reads one on the platform's; `undefined` where it names none that can be read, or a count under zero.
 */
function waitAskedBy(headers: Pick<Headers, "get"> | undefined, now: () => number): number | undefined {
  const milliseconds = Number(headerOf(headers, "retry-after-ms") ?? Number.NaN);
  if (Number.isFinite(milliseconds) && milliseconds >= 0) return milliseconds;

  const retryAfter = headerOf(headers, "retry-after");
  if (retryAfter === undefined) return undefined;

  const seconds = Number(retryAfter);
  if (!Number.isNaN(seconds)) return Number.isFinite(seconds) && seconds >= 0 ? seconds * MS_PER_SECOND : undefined;

  // Only a text that is no number is read as a time of day: `Date.parse` reads a bare number as a year.
  const at = Date.parse(retryAfter);

  return Number.isNaN(at) ? undefined : Math.max(0, at - now());
}

/** The failure of an answer that asks to wait: a busy answer, or any answer that names a wait, which the connection's rider waits out on the command's clock. */
function limitedBy(headers: Pick<Headers, "get"> | undefined, now: () => number): CloudflareFailure {
  const afterMs = waitAskedBy(headers, now);

  return afterMs === undefined ? { ok: false, failure: "rate-limited" } : { ok: false, failure: "rate-limited", afterMs };
}

/** Whether an answer is the rider's to wait out: a busy answer, or one the SDK would try again, waiting as long as it names, that names a wait, so that the wait is on a clock a person can stop. */
function ridersOwn(response: Pick<Response, "status" | "headers">, now: () => number): boolean {
  return response.status === RATE_LIMITED_STATUS || (triedAgain(response.status) && waitAskedBy(response.headers, now) !== undefined);
}

/**
 * A fetch whose answers the rule names carry the SDK's own header for "do not try again": the SDK hands them to the caller at once, where it would try such an answer again by itself, unseen, on a timer
 * no person can end, waiting as long as the answer names.
 */
function unretried(send: NonNullable<Connection["fetch"]>, handedBack: (response: Response) => boolean): NonNullable<Connection["fetch"]> {
  return async (input, init) => {
    const response = await send(input, init);
    if (!handedBack(response)) return response;

    const headers = new Headers(response.headers);
    headers.set("x-should-retry", "false");

    return new Response(response.body, { status: response.status, headers });
  };
}

/**
 * A connection whose answers of a status are the caller's own, whatever their codes and whatever wait they name: the SDK hands them back at once, where it tries a conflict (409) three times within two seconds
 * by itself, and a rider waits none of them out.
 *
 * @param status - the status of an answer the caller makes the call again for by itself, after a wait of its own; an answer of another status is tried again, or waited out, as before
 */
export function unretriedOn(connection: Connection, status: number): Connection {
  return { ...connection, fetch: unretried(connection.fetch ?? fetch, (response) => response.status === status), handled: status };
}

/** The clock a connection's waits are on: its own, or the platform's timer where it has none. */
export function clockOf(connection: Connection): NonNullable<Connection["sleep"]> {
  return connection.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
}

/** The clock a connection reads a time of day against: the command's own, or the platform's where it has none. */
function nowOf(connection: Connection): () => number {
  return connection.now ?? Date.now;
}

function failureOf(error: APIError, connection: Connection, sending: Sending): CloudflareFailure {
  if (error instanceof APIConnectionError || error.status === undefined) return { ok: false, failure: "network", message: error.message };

  // A busy answer, which comes before the request is processed, and any answer the SDK would try again that names a wait, as a 503 with `retry-after` does: the wait is the caller's, by its rider where it has one.
  // Not so for an answer of the status the caller handles, which is the caller's as it is, nor, on a call sent once, for any but the busy answer: the request may have been processed, so its failure is its answer.
  const now = nowOf(connection);
  const asksToWait = error.status === RATE_LIMITED_STATUS || (sending === "again" && triedAgain(error.status) && waitAskedBy(error.headers, now) !== undefined);
  if (asksToWait && error.status !== connection.handled) return limitedBy(error.headers, now);

  const errors: unknown = error.errors;
  const refusals = Array.isArray(errors) ? errors.filter((entry) => v.is(REFUSAL, entry)) : [];

  return { ok: false, failure: "refused", status: error.status, errors: refusals.map(({ code, message }) => ({ code, message })) };
}

// Cloudflare names a plan by its tier and a noun, as in "Pro Website".
function planOf(name: string | undefined): ZonePlan {
  const tier = name?.split(" ")[0]?.toLowerCase() ?? "";
  if (!ZONE_PLANS.has(tier)) return "free";

  return tier as ZonePlan;
}

/** The options of one request as the SDK finishes them, reached through its public request builder, since the SDK exports the type from no module of its own. */
type FinalRequestOptions = Parameters<BaseCloudflare["buildRequest"]>[0];

/**
 * The SDK's client with the run's stop on every request: a request the stop aborts is the SDK's own abort, thrown at once with no retry and no wait, which `callCloudflare` passes on as the stop.
 * Without it an aborted fetch reads to the SDK as a dropped connection, tried again twice after its waits.
 */
class StoppedCloudflare extends BaseCloudflare {
  readonly #stopped: AbortSignal;

  constructor(options: ConstructorParameters<typeof BaseCloudflare>[0], stopped: AbortSignal) {
    super(options);
    this.#stopped = stopped;
  }

  protected override async prepareOptions(options: FinalRequestOptions): Promise<void> {
    await super.prepareOptions(options);
    options.signal = options.signal == null ? this.#stopped : AbortSignal.any([options.signal, this.#stopped]);
  }
}

/**
 * How often a call may be sent. `again`: after a dropped connection and after an answer the SDK tries again, by the SDK, and after each wait Cloudflare asks for, by the connection's rider where it has one.
 * `once`: the SDK sends it once, and a failure that names a wait is the call's answer, since the request may have been processed, as a token's creation may; a busy answer (429), which comes before the request
 * is processed, the rider still waits out, where the connection has one. A caller that may not send it even then gives a connection without the rider, as the writes of settings do.
 */
export type Sending = "again" | "once";

// The SDK fills each option left out from a variable of the environment (CLOUDFLARE_BASE_URL, _API_TOKEN, _API_KEY, _EMAIL, _API_USER_SERVICE_KEY, _LOG), so each one is stated; CLOUDFLARE_CUSTOM_HEADERS has no option, so its headers are dropped.
function clientOf(connection: Connection, sending: Sending): BaseCloudflare {
  const options = {
    apiToken: connection.key,
    apiKey: null,
    apiEmail: null,
    userServiceKey: null,
    baseURL: connection.baseUrl ?? API,
    fetch: connection.ride === undefined ? connection.fetch : unretried(connection.fetch ?? fetch, (response) => ridersOwn(response, nowOf(connection))),
    maxRetries: sending === "once" ? 0 : undefined,
    logLevel: "off",
  } as const;
  const api = connection.stopped === undefined ? new BaseCloudflare(options) : new StoppedCloudflare(options, connection.stopped);
  // biome-ignore lint/complexity/useLiteralKeys: the SDK's types keep these options private, and this form reaches them with the name still checked.
  api["_options"].defaultHeaders = undefined;

  return api;
}

/**
 * Make one call to the Cloudflare API with the key the caller holds.
 * A dropped connection, a timeout (408), a conflict (409), a busy answer (429), and a failure of Cloudflare's own (5xx) are tried again by the SDK, twice at most, after up to half a second and then up to one.
 * An answer from Cloudflare that names a wait is waited out as a rate limit is, up to the same bound: a connection with a rider leaves the busy answer, and every answer the SDK would try again that names a
 * wait, in `retry-after-ms` or in `retry-after` as seconds or as a time of day, to the rider, which makes the whole call again after each wait, on the command's clock, so that Ctrl-C ends the wait at once.
 * Two answers are waited out by nobody: one of the status a connection made with `unretriedOn` handles, which is the caller's as it is, and a failure that names a wait on a call sent `once`, whose busy answer alone the rider waits out.
 * @param call - builds an SDK resource on the given client and awaits one request
 * @param sending - how often the call may be sent: `again` unless said
 * @returns the reply's `result`, or the failure of the last try; a refusal by Cloudflare is a value, never an exception
 */
export async function callCloudflare<Value>(connection: Connection, call: (api: BaseCloudflare) => Promise<Value>, sending: Sending = "again"): Promise<CloudflareResult<Value>> {
  // A stopped run makes no further call, and a call the stop aborted, the SDK's own abort with the stop on its request, is the stop: the run ends as a cancel, with its rows.
  connection.stopped?.throwIfAborted();
  const api = clientOf(connection, sending);
  const attempt = async (): Promise<CloudflareResult<Value>> => {
    try {
      return { ok: true, value: await call(api) };
    } catch (error) {
      connection.stopped?.throwIfAborted();
      if (error instanceof APIError) return failureOf(error, connection, sending);

      throw error;
    }
  };

  return connection.ride === undefined ? attempt() : connection.ride(attempt);
}

/**
 * List the zones of one account the key can see.
 *
 * @param name - a domain, where the caller wants that zone alone: one read, whatever the account holds beside it
 * @returns only zones Cloudflare says belong to `accountId`, whatever else the key reaches
 */
export async function listZones(connection: Connection, accountId: string, name?: string): Promise<CloudflareResult<Zone[]>> {
  const zones = await callCloudflare(connection, async (api) => everyItem(await new BaseZones(api).list({ account: { id: accountId }, ...(name === undefined ? {} : { name }) })));
  if (!zones.ok) return zones;

  const owned = zones.value.filter((zone) => zone.account.id === accountId);

  return { ok: true, value: owned.map((zone) => ({ id: zone.id, name: zone.name, plan: planOf(zone.plan?.name), accountId })) };
}

/**
 * Find the zones of a domain the key can see, in whatever account.
 *
 * @returns only zones of exactly that name that are active: a zone anybody added and never proved theirs is pending, and is left out
 */
export async function findZones(connection: Connection, domain: string): Promise<CloudflareResult<Zone[]>> {
  const zones = await callCloudflare(connection, (api) => Array.fromAsync(new BaseZones(api).list({ name: domain, status: "active" })));
  if (!zones.ok) return zones;

  const found = zones.value.flatMap((zone) => {
    const accountId = zone.account.id;
    if (zone.name !== domain || zone.status !== "active" || accountId === undefined) return [];

    return [{ id: zone.id, name: zone.name, plan: planOf(zone.plan?.name), accountId }];
  });

  return { ok: true, value: found };
}

/**
 * Every item of a paged list, read page by page until as many items as the list holds were read.
 *
 * The SDK asks for pages until one comes back empty. To a token an account owns, `GET /accounts` answers that one account on every page asked, whatever its number, so that walk never ends.
 * A list that does not say how many items it holds is walked as the SDK walks it.
 *
 * @param first - the first page, as the SDK answered the list call
 * @returns the items of every page, in order
 */
export async function everyItem<Item>(first: V4PagePaginationArray<Item>): Promise<Item[]> {
  const items: Item[] = [];

  for await (const page of first.iterPages()) {
    items.push(...page.result);

    const { total_count: held } = v.parse(PAGE_INFO, page.result_info);
    if (held !== undefined && items.length >= held) break;
  }

  return items;
}
