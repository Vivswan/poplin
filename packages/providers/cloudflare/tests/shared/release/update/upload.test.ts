// The upload of a release by a repair, with a person's token in place of the kept key, against a stand-in for Cloudflare's API.
// Without these a release that keeps a binding the Worker lacks could go in with that binding dropped, or be sent by a repair that has no first value for it.

import { expect, test } from "bun:test";
import type { CheckedBundle } from "../../../../src/shared/release/update/bundle-files";
import { openUpload } from "../../../../src/shared/release/update/upload";
import { bodyOf, reply } from "../../install/support/replies";

/** The Worker that is replaced. */
const WORKER = { accountId: "0123456789abcdef0123456789abcdef", script: "poplin" };

/** A release that keeps two bindings by name, as its checked files hold it. */
const BUNDLE: CheckedBundle = {
  version: "0.3.0",
  deploy: {
    main_module: "worker.js",
    compatibility_date: "2026-11-01",
    compatibility_flags: [],
    bindings: [
      { name: "WORKER_NAME", kind: "kept" },
      { name: "DB", kind: "kept" },
    ],
    crons: [],
  },
  libsql: true,
  s3: true,

  module: new TextEncoder().encode("export default {};\n"),
  map: undefined,
};

/** The first value a repair has for the database's binding. */
const FIRST_DB = { name: "DB", type: "d1", database_id: "made-0" };

/**
 * Send one upload to a Worker, and answer how it ended with the bindings of each upload the stand-in took.
 *
 * @param sender - a repair with its first values, or the install's own update
 * @param bound - the bindings the Worker has, beside its own name
 */
async function sentBy(sender: Parameters<typeof openUpload>[2], bound: readonly { readonly name: string; readonly type: string }[] = [], bundle: CheckedBundle = BUNDLE): Promise<{ readonly put: unknown; readonly sent: unknown[] }> {
  const sent: unknown[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    if (request.url.startsWith("data:")) return new Response("");

    if (request.method === "PUT") sent.push(((await bodyOf(request)) as { readonly metadata: { readonly bindings: unknown } }).metadata.bindings);

    return reply(request.url.endsWith("/schedules") ? { schedules: [] } : { bindings: [{ name: "WORKER_NAME", type: "plain_text" }, ...bound] });
  };
  const upload = await openUpload({ connection: { key: "token-of-the-test", baseUrl: "http://localhost/client/v4", fetch } }, WORKER, sender);

  return { put: upload.ok ? await upload.value.put(bundle, undefined, undefined) : upload, sent };
}

/** A release that keeps the bucket's binding too, as the repository's own does. */
const WITH_BUCKET: CheckedBundle = { ...BUNDLE, deploy: { ...BUNDLE.deploy, bindings: [...BUNDLE.deploy.bindings, { name: "SITES", kind: "kept" }] } };

// Drift: the install's own update states no binding the Worker lacks, so a release that keeps the bucket's would stop every update of an install whose files are in a bucket of the person's own, which has none to bind.
test("a Worker that keeps its files in a bucket of the person's own lacks the bucket's binding by design: an update and a repair inherit what it has and state no bucket", async () => {
  const bound = [{ name: "DB", type: "d1" }, { name: "STORAGE", type: "json" }, { name: "STORAGE_KEY", type: "secret_text" }];
  const inherited = [...["WORKER_NAME", "DB", "STORAGE", "STORAGE_KEY"].map((name) => ({ name, type: "inherit" })), { name: "RELEASE", type: "plain_text", text: "0.3.0" }];
  const update = await sentBy({ by: "update" }, bound, WITH_BUCKET);
  const repair = await sentBy({ by: "repair", first: () => undefined }, bound, WITH_BUCKET);
  const without = await sentBy({ by: "update" }, [{ name: "DB", type: "d1" }], WITH_BUCKET);

  expect([update.put, update.sent, repair.put, repair.sent, without.put]).toEqual([{ ok: true }, [inherited], { ok: true }, [inherited], { ok: false, refusal: "needs_hand" }]);
});

// Drift: a release of D1 alone passed the bindings check of a Worker whose records are in a database of the person's own, which lacks DB by design, and went in as code that could not start on the database.
test("a Worker whose records are in a database of the person's own takes no release whose Worker reads none, from an update or a repair; one that reads such a database goes in, and a Worker on D1 takes either", async () => {
  const bound = [{ name: "DATABASE", type: "json" }, { name: "DATABASE_TOKEN", type: "secret_text" }];
  const d1Only: CheckedBundle = { ...BUNDLE, libsql: false };
  const update = await sentBy({ by: "update" }, bound, d1Only);
  const repair = await sentBy({ by: "repair", first: () => [] }, bound, d1Only);
  const reads = await sentBy({ by: "update" }, bound);
  const onD1 = await sentBy({ by: "update" }, [{ name: "DB", type: "d1" }], d1Only);

  const refused = { ok: false, refusal: "no_own_database" };

  expect([update.put, update.sent, repair.put, repair.sent, reads.put, reads.sent.length, onD1.put, onD1.sent.length]).toEqual([refused, [], refused, [], { ok: true }, 1, { ok: true }, 1]);
});

// Drift: a release of R2 alone passed the bindings check of a Worker whose files are in a bucket of the person's own, which lacks SITES by design, and went in as code that builds its store on SITES as it starts.
test("a Worker whose files are in a bucket of the person's own takes no release whose Worker serves none, from an update or a repair; one that serves such a bucket goes in, and a Worker on R2 takes either", async () => {
  const bound = [{ name: "DB", type: "d1" }, { name: "STORAGE", type: "json" }, { name: "STORAGE_KEY", type: "secret_text" }];
  const r2Only: CheckedBundle = { ...WITH_BUCKET, s3: false };
  const update = await sentBy({ by: "update" }, bound, r2Only);
  const repair = await sentBy({ by: "repair", first: () => [] }, bound, r2Only);
  const serves = await sentBy({ by: "update" }, bound, WITH_BUCKET);
  const onR2 = await sentBy({ by: "update" }, [{ name: "DB", type: "d1" }, { name: "SITES", type: "r2_bucket" }], r2Only);
  const refused = { ok: false, refusal: "no_own_bucket" };

  expect([update.put, update.sent, repair.put, repair.sent, serves.put, serves.sent.length, onR2.put, onR2.sent.length]).toEqual([refused, [], refused, [], { ok: true }, 1, { ok: true }, 1]);
});

// Drift: the key makes no database, so the install's own update refuses such a release. A repair that sent it as the update does would have Cloudflare drop the binding, or refuse the upload.
test("a repair states the first value of a binding the release keeps and the Worker lacks, keeps the rest by name, and states no update where it was handed none", async () => {
  const lacking: (readonly string[])[] = [];
  const { put, sent } = await sentBy({
    by: "repair",
    first: (names) => {
      lacking.push(names);

      return [FIRST_DB];
    },
  });

  expect([put, lacking, sent]).toEqual([{ ok: true }, [["DB"]], [[{ name: "WORKER_NAME", type: "inherit" }, FIRST_DB, { name: "RELEASE", type: "plain_text", text: "0.3.0" }]]]);
});

// Drift: a binding with no first value here is one a newer poplin makes. An upload without it would put in place code whose binding is absent.
test("a repair that has no first value for such a binding sends nothing, as the install's own update does", async () => {
  expect(await sentBy({ by: "repair", first: () => undefined })).toEqual({ put: { ok: false, refusal: "needs_hand" }, sent: [] });
});
