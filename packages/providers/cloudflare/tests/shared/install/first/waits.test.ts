// The rider of an install command's connection, against the fake API: how long it waits when Cloudflare asks it to, what it says, and when it gives up.
// Without these a removal, an install, or a repair would stop at the first busy answer, wait unseen for as long as an answer names, or never end.

import { describe, expect, test } from "bun:test";
import { parseLogin } from "@poplin/core/src/auth/logins";
import type { Token } from "@poplin/core/src/install/installer";
import { BaseZones } from "cloudflare/resources/zones/zones";
import { callCloudflare } from "../../../../src/shared/install/client";
import { INSTALL_OBJECTS } from "../../../../src/shared/install/install-objects";
import { installer } from "../../../../src/shared/install/first/installer";
import { riderOf } from "../../../../src/shared/install/first/waits";
import { withFake } from "../support/fake-cloudflare";
import { ACCOUNT, type Account, emptyAccount, TOKEN } from "../support/fake-install";
import { worldOf } from "../support/fake-reach";
import { refusal, reply } from "../support/replies";

/** What the one call of each case comes to once Cloudflare answers it. */
const ZONE = { ok: true, value: { id: "zone-1" } };

/** The command's clock in these cases: a fixed moment, moved on by each wait the rider took. */
const NOW = Date.UTC(2026, 0, 1);

/** The waits of a call that is asked to wait with no time named, until all of them are spent: each twice the one before, a minute at most, five minutes together. */
const DOUBLING = [1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000, 57_000];

/** A busy answer, with the headers of the case. */
function busy(headers: Record<string, string>): Response {
  return refusal(429, 971, "Please wait and consider throttling your request speed", headers);
}

/** Make one call through a rider whose waits take no time, against a fake that answers the first `times` asks with `answer`. */
async function ridden(times: number, answer: () => Response): Promise<{ readonly result: unknown; readonly asks: number; readonly slept: number[]; readonly told: string[] }> {
  const slept: number[] = [];
  const told: string[] = [];
  const ride = riderOf(async (milliseconds, why) => {
    slept.push(milliseconds);
    told.push(why ?? "");
  });
  const ran = { result: undefined as unknown, asks: 0 };
  const now = (): number => NOW + slept.reduce((sum, wait) => sum + wait, 0);

  await withFake(
    (_entry, earlier) => (earlier < times ? answer() : reply({ id: "zone-1" })),
    async (connection, asked) => {
      ran.result = await callCloudflare({ ...connection, ride, now }, (api) => new BaseZones(api).get({ zone_id: "zone-1" }));
      ran.asks = asked.length;
    },
  );

  return { ...ran, slept, told };
}

describe("a call that is asked to wait", () => {
  // Drift: the SDK waits what an answer names twice and then gives up, unseen. A rider that waited another time than the one asked, or let the SDK try too, would ask more often than Cloudflare allows or leave a person with a line that does not move.
  test.each<[string, number, Record<string, string>, number[], number, unknown]>([
    ["waits the seconds each answer names, and is made again after each", 3, { "retry-after": "20" }, [20_000, 20_000, 20_000], 4, ZONE],
    ["waits a minute at most, however long the answer names", 2, { "retry-after": "600" }, [60_000, 60_000], 3, ZONE],
    ["waits a second at least", 1, { "retry-after": "0" }, [1000], 2, ZONE],
    ["waits one second, then twice the wait before, where the answer names no time", 3, {}, [1000, 2000, 4000], 4, ZONE],
    ["waits the least for a time of day already past", 1, { "retry-after": "Thu, 01 Jan 2015 00:00:00 GMT" }, [1000], 2, ZONE],
    ["reads a blank count of milliseconds as none, and the seconds beside it", 1, { "retry-after-ms": " ", "retry-after": "12" }, [12_000], 2, ZONE],
    ["gives up once it waited five minutes, with the answer that still asked", Number.POSITIVE_INFINITY, { "retry-after": "600" }, [60_000, 60_000, 60_000, 60_000, 60_000], 6, { ok: false, failure: "rate-limited", afterMs: 600_000 }],
    ["gives up after five minutes of doubled waits too", Number.POSITIVE_INFINITY, {}, DOUBLING, 11, { ok: false, failure: "rate-limited" }],
  ])("%s", async (_what, times, headers, waits, asks, ends) => {
    const ran = await ridden(times, () => busy(headers));

    expect([ran.result, ran.asks, ran.slept]).toEqual([ends, asks, waits]);
    expect(ran.told).toEqual(waits.map((wait) => `Cloudflare asked to wait. Retrying in ${wait / 1000} s`));
  });

  // Drift: a rider that took every failure for a busy answer would wait five minutes on a token that lacks a permission, and one that took the SDK's tries of a failing Cloudflare away would stop a run at one bad gateway;
  // one that left a failure naming a wait to the SDK slept a stopped run through that wait, on a timer no person can end.
  test.each<[string, number, () => Response, number, unknown]>([
    ["a refusal is answered at once", Number.POSITIVE_INFINITY, () => refusal(403, 9109, "Unauthorized"), 1, { ok: false, failure: "refused", status: 403, errors: [{ code: 9109, message: "Unauthorized" }] }],
    ["a failure of Cloudflare's own that names no wait is still tried again by the SDK", 2, () => refusal(502, 971, "Bad gateway"), 3, ZONE],
    ["a failure of Cloudflare's own whose wait header is blank names none, and is tried again by the SDK too", 2, () => refusal(502, 971, "Bad gateway", { "retry-after-ms": " " }), 3, ZONE],
  ])("%s, and nothing waits", async (_what, times, answer, asks, ends) => {
    const ran = await ridden(times, answer);

    expect([ran.result, ran.asks, ran.slept]).toEqual([ends, asks, []]);
  });

  test("a failure of Cloudflare's own that names a wait is the rider's: tried again after the wait it named, on the command's clock, never under a second", async () => {
    const ran = await ridden(2, () => refusal(502, 971, "Bad gateway", { "retry-after-ms": "1" }));

    expect([ran.result, ran.asks, ran.slept]).toEqual([ZONE, 3, [1000, 1000]]);
  });

  // Drift: a time of day in the header, which the standard allows, was no wait that could be read: the SDK read it for itself and slept what was left until it, on a timer no person can end. Read against the
  // platform's clock, a command on a clock of its own waited the floor, or the whole time again for a second answer naming the same time.
  test("a time of day a failure of Cloudflare's own names is the rider's wait too: what is left until it on the command's clock, and the least once it passed", async () => {
    const ran = await ridden(2, () => refusal(503, 971, "Service unavailable", { "retry-after": "Thu, 01 Jan 2026 00:00:30 GMT" }));

    expect([ran.result, ran.asks, ran.slept, ran.told]).toEqual([ZONE, 3, [30_000, 1000], ["Cloudflare asked to wait. Retrying in 30 s", "Cloudflare asked to wait. Retrying in 1 s"]]);
  });

  // Drift: the wait is the command's own, so that Ctrl-C ends it. A rider that caught what the wait threw, or took the next call, would go on asking after the person stopped the command.
  test("a wait the person stopped ends the call with that error, and the calls after it too: nothing more is asked", async () => {
    const stopped = new Error("the command was interrupted");
    const ran = { asks: 0, thrown: [] as unknown[] };
    const ride = riderOf(async () => {
      throw stopped;
    });

    await withFake(
      () => busy({ "retry-after": "20" }),
      async (connection, asked) => {
        for (const zone of ["zone-1", "zone-2"]) ran.thrown.push(await callCloudflare({ ...connection, ride }, (api) => new BaseZones(api).get({ zone_id: zone })).catch((error: unknown) => error));
        ran.asks = asked.length;
      },
    );

    expect([ran.thrown, ran.asks]).toEqual([[stopped, stopped], 1]);
  });
});

describe.each([
  ["domain", "example.com"],
  ["no-domain", true],
] as const)("an install, %s", (flag, value) => {
  // Drift: an install sends most of its calls through a connection of its own making. One made without the rider would stop at the busy answer the removal rides out.
  test("goes on through a call that is asked to wait, and says each wait", async () => {
    const read = installer.read({ flags: new Map([[flag, value]]), env: {}, work: "install" });
    const login = parseLogin("owner@example.com");
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const world = await worldOf(account);
    const key = installer.token(TOKEN) as Token;
    if (!read.ok || !login.ok) throw new Error("the test's place or login was refused");

    const none = await installer.find(key, read.where, world.reach, "install");
    if (none.state !== "none") throw new Error(`the test's install could not start: ${none.state}`);

    Object.assign(account, { refuse: `PUT /accounts/${ACCOUNT}/workers/scripts/poplin/schedules`, refuseAs: { status: 429, code: 971 }, refuseTimes: 2, refuseAfter: 3 });
    const made = await installer.install(none, read.where, login.value, "apply", world.reach, () => undefined);

    expect([made.ok && made.ready, world.told]).toEqual([true, Array.from({ length: 2 }, () => "Cloudflare asked to wait. Retrying in 3 s")]);
  });

  // Drift: the making of a key takes any error of its call for a key that was not made, and goes on to the next. A wait stopped there would be read as a failed key, and the install would go on.
  test("stopped during the wait of a key's making ends with that error, and sends nothing after the call that was asked to wait", async () => {
    const read = installer.read({ flags: new Map([[flag, value]]), env: {}, work: "install" });
    const login = parseLogin("owner@example.com");
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const world = await worldOf(account);
    const interrupted = new Error("the command was interrupted");
    const reach = { ...world.reach, sleep: () => Promise.reject(interrupted) };
    if (!read.ok || !login.ok) throw new Error("the test's place or login was refused");

    const none = await installer.find(installer.token(TOKEN) as Token, read.where, reach, "install");
    if (none.state !== "none") throw new Error(`the test's install could not start: ${none.state}`);

    Object.assign(account, { refuse: `POST /accounts/${ACCOUNT}/tokens`, refuseAs: { status: 429, code: 971 } });
    const thrown = await installer.install(none, read.where, login.value, "apply", reach, () => undefined).catch((error: unknown) => error);
    const last = world.asked.at(-1);
    const creations = world.asked.filter((entry) => entry.method === "POST" && entry.path === `/accounts/${ACCOUNT}/tokens`).length;

    expect([thrown, last?.method, last?.path, creations]).toEqual([interrupted, "POST", `/accounts/${ACCOUNT}/tokens`, 1]);
  });

  // Drift: a key's making is sent once, by the rider too, but for a busy answer. One the rider made again after any wait Cloudflare asked for made a second token, whose id alone came back; the first stayed in
  // the account, held by nothing.
  test("a failure of Cloudflare's own that names a wait, on a key's making, is that key's answer: nothing waits, and no second token is made", async () => {
    const read = installer.read({ flags: new Map([[flag, value]]), env: {}, work: "install" });
    const login = parseLogin("owner@example.com");
    const account: Account = { ...emptyAccount(), bindings: [], noWorker: true };
    const world = await worldOf(account);
    const creation = `/accounts/${ACCOUNT}/tokens`;
    if (!read.ok || !login.ok) throw new Error("the test's place or login was refused");

    const none = await installer.find(installer.token(TOKEN) as Token, read.where, world.reach, "install");
    if (none.state !== "none") throw new Error(`the test's install could not start: ${none.state}`);

    Object.assign(account, { refuse: `POST ${creation}`, refuseAs: { status: 503, code: 971 }, refuseAfter: 12 });
    const made = await installer.install(none, read.where, login.value, "apply", world.reach, () => undefined);
    const creations = world.asked.filter((entry) => entry.method === "POST" && entry.path === creation).map((entry) => (entry.body as { readonly name: string }).name);

    expect([made.ok && made.ready, creations, world.slept, account.tokens]).toEqual([false, [INSTALL_OBJECTS.keyName, INSTALL_OBJECTS.uploadKeyName], [], []]);
  });
});
