// The users carried to Cloudflare with the key poplin keeps: the policy that lets the users through is written, then the alerts of the install's kind are sent to the users the settings choose.
//
//   the policy    every login, under "Access: Apps and Policies Write"   an account with no such policy answers `not_made`, and nothing is written
//                 written every time: a list read just after a write may still answer the users as they were
//   the alerts    the chosen users, under "Notifications Write"          an account that lacks one gets it
//                 compared with one list, which may trail a write: a try that wrote none says so, and the install trusts that only of a try made long after the last write
//
// No application is read or changed, and no answer carries the key or a text Cloudflare sent.
// A try of the scheduled run sends `PUSH_CALLS` requests at most: the one that would pass them is refused, the try answers `no_room`, and the change waits, noted as a problem of the domain, for a repair that reads
// the lists whole. A change a person made runs on the key as it is, held to no run's count.

import type { UsersFollow } from "@poplin/app/src/console/access/users-follow";
import { writeLogins } from "../pieces/access/access";
import { type AccountAlert, ALERT_CALLS, keepAlerts } from "../pieces/alerts/account-alert";
import { boundedKey, type KeptKey, keyed, type Sent } from "./kept-key";

/** Cloudflare's name of the right the policy is written under. */
const POLICY_RIGHT = "Access: Apps and Policies Write";

/** The requests one try sends at most, and stops at: the policies listed in two calls, one of them again where Cloudflare answered busy once, the one written, and the alerts' own count. */
export const PUSH_CALLS = 4 + ALERT_CALLS;

/** The key a try sends with: a run's held to `PUSH_CALLS`, counted in `sent`; a person's as it is; none where the install holds none. */
function keyFor(key: KeptKey | undefined, by: "run" | "person", sent: Sent): KeptKey | undefined {
  return key !== undefined && by === "run" ? boundedKey(key, PUSH_CALLS, sent) : key;
}

/**
 * Make the install's way to carry its users to Cloudflare.
 *
 * @param key - the kept key, or `undefined` on an install that holds none, which answers every try `no_key` and calls nothing
 * @param accountId - the account the policy and the alerts are in
 * @param alerts - the alerts of the install's kind
 * @param by - whose tries these are: a `run`'s are held to `PUSH_CALLS`, a `person`'s to no count
 * @returns the users' side at Cloudflare. A try is done only when the policy and every alert took it: one that stopped at an alert has written the policy
 */
export function createUsersFollow(key: KeptKey | undefined, accountId: string, alerts: readonly AccountAlert[], by: "run" | "person"): UsersFollow {
  return {
    where: "Cloudflare",

    holdsKey: () => key !== undefined,

    async push(users, emails) {
      const sent: Sent = { calls: 0, stopped: false };
      const bounded = keyFor(key, by, sent);
      const written = await keyed(bounded, POLICY_RIGHT, (connection) => writeLogins(connection, accountId, users));
      if (!written.ok) return { ok: false, refusal: sent.stopped ? "no_room" : written.refusal };

      if (!written.value) return { ok: false, refusal: "not_made" };

      if (emails.length === 0) return { ok: true, stood: true };

      const kept = await keepAlerts(bounded, accountId, alerts, emails, by);
      if (kept.refusal === undefined) return { ok: true, stood: kept.wrote.length === 0 };

      return { ok: false, refusal: sent.stopped ? "no_room" : kept.refusal, written: true };
    },
  };
}
