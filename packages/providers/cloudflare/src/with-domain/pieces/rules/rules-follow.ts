// The settings the zone's guard rules are written from, carried to Cloudflare with the key poplin keeps: the outside pages rule and the bots rule are made to match them, by the code a repair runs.
// The API rule, which no setting shapes, is made to stand with them: a version may want a rule the one before did not make, and the run after an update carries the rules anew.
//
//   setting                   rule at Cloudflare                          written under
//   outside_pages             the outside pages rule: there, or removed   "Zone WAF Write"
//   search_engines_allowed    the bots rule: its expression               "Zone WAF Write"
//   none                      the API rule: there                         "Zone WAF Write"
//
// The zone is found by its name in one read, under "Zone Read". No record, route, redirect, or bot switch is read or changed: the key holds no right to write those, and a repair does.
// A try of the scheduled run sends `RULES_PUSH_CALLS` requests at most: the one that would pass them is refused, the try answers `no_room`, and the change waits, noted as a problem of the domain.
// A change a person made runs on the key as it is, held to no run's count.
// No answer carries the key or a text Cloudflare sent.

import type { FollowRefusal } from "@poplin/app/src/console/access/users-follow";
import type { RulesFollow } from "@poplin/app/src/console/settings/rules-follow";
import { listZones } from "../../../shared/install/client";
import type { DomainLayout } from "../../layout";
import { syncGuards } from "./guards";
import { boundedKey, type KeptKey, keyed, type Sent } from "../../../shared/install/key/kept-key";

/** Cloudflare's name of the right the zone is found under. */
const ZONE_RIGHT = "Zone Read";

/** Cloudflare's name of the right the rules are read and written under. */
const RULES_RIGHT = "Zone WAF Write";

/** The requests one writing of the rules sends at most, and stops at: the zone found by its name, the rules read, one of the two again where Cloudflare answered busy once, and each of the three rules written. */
export const RULES_PUSH_CALLS = 6;

/** The refusal a try answers: `no_room` where its key stopped it at its count, else what Cloudflare answered. */
function refusalOf(sent: Sent, refusal: FollowRefusal): FollowRefusal {
  return sent.stopped ? "no_room" : refusal;
}

/**
 * Make the install's way to carry its settings to the guard rules of its zone.
 *
 * @param key - the kept key, or `undefined` on an install that holds none, which answers every try `no_key` and calls nothing
 * @param place - the account the zone is in, and the install's hostnames, which the rules read
 * @param by - whose tries these are: a `run`'s are held to `RULES_PUSH_CALLS`, a `person`'s to no count
 * @returns the rules' side at Cloudflare. A try is done only when all three rules stand as the settings ask: one that stopped after the first has written it. A rule the zone's plan has no room for is left out, as a repair leaves it.
 *   The rules are planned from one read, which may trail a write: a try that wrote nothing says so, and the install trusts that only of a try made long after the last write
 */
export function createRulesFollow(key: KeptKey | undefined, place: { readonly accountId: string; readonly layout: DomainLayout }, by: "run" | "person"): RulesFollow {
  return {
    holdsKey: () => key !== undefined,

    async push(rules) {
      const sent: Sent = { calls: 0, stopped: false };
      const bounded = key !== undefined && by === "run" ? boundedKey(key, RULES_PUSH_CALLS, sent) : key;
      const zones = await keyed(bounded, ZONE_RIGHT, (connection) => listZones(connection, place.accountId, place.layout.domain));
      if (!zones.ok) return { ok: false, refusal: refusalOf(sent, zones.refusal) };

      const zone = zones.value.find((candidate) => candidate.name === place.layout.domain);
      if (zone === undefined) return { ok: false, refusal: "not_made" };

      const desired = { layout: place.layout, plan: zone.plan, outsidePages: rules.outside_pages, searchEnginesAllowed: rules.search_engines_allowed };
      const written = await keyed(bounded, RULES_RIGHT, async (connection) => {
        const synced = await syncGuards(connection, zone.id, desired, "apply");

        return synced.ok ? { ok: true, value: synced.report.changedNothing } : synced;
      });

      if (written.ok) return { ok: true, rules: written.value ? "stood" : "written" };

      return { ok: false, refusal: refusalOf(sent, written.refusal) };
    },
  };
}
