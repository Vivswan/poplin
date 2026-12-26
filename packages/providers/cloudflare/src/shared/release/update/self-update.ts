// How an install replaces its own code with a release, with the key it keeps and no build anywhere.
//
//   1  the project's website    releases.json: which releases are published, each with the digest of its manifest and its schema
//   2  Cloudflare's API         one small read with the kept key: a key that is absent, refused, or without the right stops here
//   3  the release's page       the manifest, then the built module and its map, each checked against the digest one step up
//   4  Cloudflare's API         the Worker's bindings, read as the last thing before the upload, so one added meanwhile is kept
//   5  Cloudflare's API         one upload, whole or not at all; then the schedule, only when the release's differs
//
// The calls to Cloudflare's API are `UPDATE_API_CALLS` at most, one read sent again counted: the one past them is refused before it is sent, and the update answers `release_refused` about `no_room`,
// so a start by the install is taken back and tried the next day. The upload itself goes only where the calls left cover it and the schedule's write where the release's differs: refused for the count, it was never sent,
// nothing reads it as one that may have been taken, and no new code runs on an old schedule. An update a person asks for runs on the key as it is, held to no run's count.
//
// Steps 1 to 3 change nothing: `ready` runs them, and what it answers runs steps 4 and 5.
// The upload states which version it came from, so the code it puts in place knows the version it can go back to. Going back is the same five steps, to that version.
// Where releases are read from is fixed when the Worker is built: no variable and no setting of a running install moves it.
// No answer, and nothing this file hands on, holds the key or a text Cloudflare sent.

import type { Keyed } from "@poplin/app/src/console/key/records";
import { pickRelease } from "@poplin/core/src/actions/update/pick-release";
import { type Refused, refuse } from "@poplin/core/src/actions/records";
import type { SelfUpdate } from "@poplin/core/src/actions/start-update";
import { OWN_SCHEMA } from "@poplin/core/src/database/open";
import { projectReleases, type ReleaseSource } from "../publish/release-source";
import { boundedKey, type KeptKey, type Sent } from "../../install/key/kept-key";
import { checkedBundle, type Reach } from "./bundle-files";
import { openUpload, readLastUpdate, type Upload } from "./upload";

/** What an update is about when Cloudflare gave no usable answer to a call made with the key: `update_unreachable` for an upload that may be in, `release_refused` for a read before anything was sent. */
const HOST = "host";

/** What `version_refused` is about for code that throws as it loads. */
const LOAD = "code";

/** How long the project's website may take to say which releases are published, in milliseconds, where the reader names no time itself. */
const ANSWER_WITHIN = 60_000;

/** What `release_refused` is about for an update that sent its count of requests to Cloudflare before it was through. */
const NO_ROOM = "no_room";

/**
 * The requests one update sends to Cloudflare's API at most, and stops at: the schedule read with the key, one of the two reads again where Cloudflare answered busy once, the bindings read, the upload,
 * and the schedule written where the release's differs.
 */
export const UPDATE_API_CALLS = 5;

/** What the update is made from. */
interface Parts {
  /** The kept key, or `undefined` on an install that holds none. */
  readonly key: KeptKey | undefined;

  /** The Worker that is replaced: the install's own. */
  readonly worker: { readonly accountId: string; readonly script: string };

  /** The version the install runs. */
  readonly version: string;

  /** The variable the upload of the running code stated, unchecked: the update that code came in with. */
  readonly last: unknown;

  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number;

  /** Reaches the project's website and the release's page: the platform's own `fetch`, or a stand-in. */
  readonly fetch: Reach["fetch"];

  /** Reads the install's setting of its logs as it is stored at the moment of an upload, which states it. */
  readonly logsKept: () => Promise<boolean>;
}

/** The release an update is asked to take. */
type Wanted = Parameters<SelfUpdate["ready"]>[0];

/** A release that is ready to be put in place. */
type Ready = Extract<Awaited<ReturnType<SelfUpdate["ready"]>>, { readonly ok: true }>;

/** Why a release is not taken. */
type NotTaken = Exclude<Awaited<ReturnType<SelfUpdate["ready"]>>, Ready>;

/** The refusals of the key, in the codes an update answers with. */
function keyRefusal(refused: Extract<Keyed<never>, { readonly ok: false }>): Refused<"no_key" | "key_refused" | "lacks_right" | "update_unreachable"> {
  if (refused.refusal === "unreachable") return refuse("update_unreachable", HOST);

  return refused.refusal === "lacks_right" ? refuse("lacks_right", refused.right) : refuse(refused.refusal);
}

/** Read which releases are published, and pick the one to take. */
async function published(releases: ReleaseSource, wanted: Wanted, running: string): Promise<Extract<ReturnType<typeof pickRelease>, { readonly ok: true }> | NotTaken> {
  const pins = await releases.pins();
  if (pins === undefined) return refuse("release_refused", "unreachable");

  const picked = pickRelease(pins, wanted, running);
  if (picked.ok) return picked;

  return picked.refusal === "no_update" ? refuse("no_update") : refuse("release_refused", picked.refusal);
}

/** Send the upload of a release's checked files, and answer it in the codes an update answers with. */
async function sent(upload: Upload, ...sending: Parameters<Upload["put"]>): ReturnType<Ready["put"]> {
  const answer = await upload.put(...sending);
  if (answer.ok) return answer;

  if (answer.refusal === "needs_hand" || answer.refusal === "no_own_database" || answer.refusal === "no_own_bucket") return refuse("release_refused", answer.refusal);

  if (answer.refusal === "no_room") return refuse("release_refused", NO_ROOM);

  if (answer.refusal === "unread") return refuse("release_refused", HOST);

  if (answer.refusal !== "version_refused") return keyRefusal(answer);

  return refuse("version_refused", answer.load ? LOAD : String(answer.status));
}

/**
 * Make what replaces the install's own code with a release.
 *
 * @returns `ready`, which fetches and checks and changes nothing, and answers the `put` that uploads. A release is taken only when every digest matched; an upload Cloudflare refuses leaves the Worker running what it ran
 */
export function createSelfUpdate(parts: Parts): SelfUpdate {
  const reach: Reach = { fetch: parts.fetch };
  const releases = projectReleases({ fetch: (url, init) => parts.fetch(url, { signal: init.signal ?? AbortSignal.timeout(ANSWER_WITHIN) }) });

  return {
    holdsKey: () => parts.key !== undefined,
    last: readLastUpdate(parts.last),
    async ready(wanted) {
      const picked = await published(releases, wanted, parts.version);
      if (!picked.ok) return picked;

      // A start by the install is held to the scheduled run's count; a person's is not.
      const counted: Sent = { calls: 0, stopped: false };
      const key = parts.key !== undefined && wanted.automatic ? boundedKey(parts.key, UPDATE_API_CALLS, counted) : parts.key;
      const upload = await openUpload(key, parts.worker, { by: "update" }, (calls) => !wanted.automatic || counted.calls + calls <= UPDATE_API_CALLS);
      if (!upload.ok) return counted.stopped ? refuse("release_refused", NO_ROOM) : keyRefusal(upload);

      const checked = await checkedBundle(reach, picked.version, picked.pin);
      if (!checked.ok) return refuse("release_refused", checked.why);

      const update = { from: parts.version, to: picked.version, schema: OWN_SCHEMA, at: parts.now() };
      const put = async (): ReturnType<Ready["put"]> => {
        const answer = await sent(upload.value, checked.bundle, update, await parts.logsKept());

        return !answer.ok && counted.stopped ? refuse("release_refused", NO_ROOM) : answer;
      };

      return { ok: true, version: picked.version, put };
    },
  };
}
