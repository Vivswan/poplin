// The setting of the logs carried to Cloudflare with the kept key, against the answers Cloudflare documents for a Worker's script settings.
// Without these a changed setting could read as carried when Cloudflare refused it, cost a scheduled run more calls than it counts, or give the key away in an answer.

import { describe, expect, test } from "bun:test";
import { readKeptKey } from "../../../../../src/shared/install/key/kept-key";
import { createLogsFollow, LOGS_PUSH_CALLS } from "../../../../../src/shared/install/pieces/worker-logs/logs-follow";
import { withFake } from "../../support/fake-cloudflare";
import { type Asked, refusal, reply } from "../../support/replies";

/** The install's own Worker. */
const WORKER = { accountId: "account-a", script: "poplin" };

/** A key in the form the reader takes, and nothing like one Cloudflare makes. */
const KEY = "kept-key-of-the-test";

/** Where the Worker's script settings are. */
const PATH = "/accounts/account-a/workers/scripts/poplin/script-settings";

/** A Worker whose logs are kept, as Cloudflare answers its script settings; a write is taken, and no read shows it. */
const KEPT = (asked: Asked): Response | undefined => (asked.path === PATH ? reply({ observability: { enabled: true, logs: { enabled: true, invocation_logs: false } } }) : undefined);

describe("createLogsFollow", () => {
  // Drift: the sweep counts a writing of the logs by this pin, one request of it for a read answered busy once. A push that sent more would run a scheduled invocation past its allowance.
  test("a setting that keeps no logs is written in one call under the pinned count, each sent with the key, and on the run that begins a day one Cloudflare already holds sends a read alone", async () => {
    await withFake(KEPT, async (connection, asked) => {
      const follow = createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "where it differs");

      expect([follow.holdsKey(), await follow.push(false), asked.map((entry) => `${entry.method} ${entry.path} ${entry.key}`)]).toEqual([true, { ok: true }, [`GET ${PATH} Bearer ${KEY}`, `PATCH ${PATH} Bearer ${KEY}`]]);
      expect(asked).toHaveLength(LOGS_PUSH_CALLS - 1);
      expect([await follow.push(true), asked.length]).toEqual([{ ok: true }, LOGS_PUSH_CALLS]);
    });
  });

  // Drift: Cloudflare answers a read busy now and then, and the SDK sends it again. The day's run, held to two requests, stopped before its write; a person's change, held to the same, reached Cloudflare at the next day's repair.
  test("a read answered busy once is read again and the write still goes: inside the count on the run that begins a day, and after a change, which is held to no count", async () => {
    const busyOnce = (): ((asked: Asked) => Response | undefined) => {
      let reads = 0;

      return (asked) => (asked.method === "GET" && reads++ === 0 ? refusal(503, 1, `Service unavailable ${KEY}`, { "retry-after-ms": "1" }) : KEPT(asked));
    };
    const sent = (asked: readonly Asked[]): string[] => asked.map((entry) => entry.method);

    await withFake(busyOnce(), async (connection, asked) => {
      const pushed = await createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "where it differs").push(false);

      expect([pushed, sent(asked), asked.length <= LOGS_PUSH_CALLS]).toEqual([{ ok: true }, ["GET", "GET", "PATCH"], true]);
    });
    await withFake(busyOnce(), async (connection, asked) => {
      const pushed = await createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "every time").push(false);

      expect([pushed, sent(asked)]).toEqual([{ ok: true }, ["GET", "GET", "PATCH"]]);
    });
  });

  // Drift: Cloudflare's reads of a Worker's settings trail its writes. A push that left out the write for a read that matches would lose a setting put back just after it was switched over, and Cloudflare would keep the other state.
  test("a setting put back just after it was switched over is written again, where the read still answers the logs as they were before the first write", async () => {
    await withFake(KEPT, async (connection, asked) => {
      const follow = createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "every time");
      const pushed = [await follow.push(false), await follow.push(true)];
      const written = asked.filter((entry) => entry.method === "PATCH").map((entry) => entry.body);

      expect<unknown>([pushed, written, asked.length]).toEqual([
        [{ ok: true }, { ok: true }],
        [{ observability: { enabled: false, head_sampling_rate: 1, logs: { enabled: false, invocation_logs: false } } }, { observability: { enabled: true, head_sampling_rate: 1, logs: { enabled: true, invocation_logs: false } } }],
        2 * (LOGS_PUSH_CALLS - 1),
      ]);
    });
  });

  // Drift: a stating of the logs on the day's run that sent its count was answered as no answer, so the run tried it again as a passing failure on every run of the day, and noted nothing.
  test("on the run that begins a day, a read answered busy twice is read a third time and the write is past the count, which the try says as no_room; after a change the same reads and the write go", async () => {
    const busyTwice = (): ((asked: Asked) => Response | undefined) => {
      let reads = 0;

      return (asked) => (asked.method === "GET" && reads++ < 2 ? refusal(503, 1, `Service unavailable ${KEY}`, { "retry-after-ms": "1" }) : KEPT(asked));
    };
    const sent = (asked: readonly Asked[]): string[] => asked.map((entry) => entry.method);

    await withFake(busyTwice(), async (connection, asked) => {
      expect([await createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "where it differs").push(false), sent(asked)]).toEqual([{ ok: false, refusal: "no_room" }, ["GET", "GET", "GET"]]);
    });
    await withFake(busyTwice(), async (connection, asked) => {
      expect([await createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "every time").push(false), sent(asked)]).toEqual([{ ok: true }, ["GET", "GET", "GET", "PATCH"]]);
    });
  });

  // Drift: a refusal read as carried would leave logs kept that the setting says are not. No answer may repeat the key, which a careless upstream does.
  test.each([
    { name: "a key Cloudflare refuses", answer: () => refusal(401, 10000, `Invalid token ${KEY}`), refusal: "key_refused" },
    { name: "a key without the right", answer: () => refusal(403, 10000, `Authentication error ${KEY}`), refusal: "lacks_right" },
    { name: "a failure of Cloudflare's own", answer: () => refusal(503, 1, `Service unavailable ${KEY}`, { "retry-after-ms": "1" }), refusal: "unreachable" },
  ])("$name is the refusal $refusal, with no word of the key", async ({ answer, refusal: why }) => {
    await withFake(answer, async (connection) => {
      const pushed = await createLogsFollow(readKeptKey(KEY, { baseUrl: connection.baseUrl }), WORKER, "every time").push(false);

      expect([pushed, JSON.stringify(pushed).includes(KEY)]).toEqual([{ ok: false, refusal: why }, false]);
    });
  });
});
