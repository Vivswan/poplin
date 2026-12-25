// The budget table measured again on a bucket and a database of the person's own: every row that calls the bucket or runs the sweep, on an instance whose files and records are reached by `fetch`.
//
//   the records   the libSQL server in the runtime over the tests' D1 database, so a row's seeds, made through D1, are the records the measured instance reads
//   the files     the S3 bucket in memory, with every object the seeds put in R2 written into it under the install's folder before the row's step
//   the counts    one query for each request to the server, and each request to the bucket under what it asks, read from the request as it is sent, so six copies in flight at once count as six
//
// What such a row spends draws on one pool: the 50 requests the free plan answers one invocation to anything but Cloudflare's own services. The report holds each to poplin's 40 of them.
// A copy's request or round copies 9 files of a site of up to a thousand and 10 of one listed in two pages, the share a bucket reached by fetch gets beside such a database, so its reads and writes are those files' and the listings': two pages where
// the source is listed, one where the copy is listed for what it lacks. The two copies whole in one request are of 9 files. A run of the sweep steps by what the outside's 40 have left.

import { uint8ArrayToBase64 } from "uint8array-extras";
import { S3Store } from "@poplin/core/src/storage/s3/store";
import { withPrefix } from "@poplin/core/src/storage/prefixed";
import { parseObjectKey } from "@poplin/core/src/storage/storage";
import { fakeS3 } from "@poplin/core/tests/storage/support/fake-s3";
import type { Bindings } from "../../../../src/shared/worker/bindings";
import type { Budget, Measured, Stage } from "./budget-stage";
import type { Tally } from "./call-tally";
import { fakeLibsqlOverD1 } from "./fake-libsql-d1";
import { BINDINGS, instance } from "./install";

/** The bucket as the install wrote it onto the Worker: the files pass through the Worker, as they do with no upload key, so a publish's rows send them the same way on both. */
const OWN_BUCKET = { bucket: "example-sites", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/", direct_uploads: false } as const;

/** The key that reaches the bucket, as the install wrote it in the secret: made up, and no secret of anybody's. */
const BUCKET_KEY = { id: "AKIAEXAMPLE", secret: "example-secret-of-the-budget-rows" } as const;

/** The database as the install wrote it onto the Worker. */
const OWN_DATABASE = { url: "https://my-database-example.turso.io" } as const;

/** The token that reaches the database, as the install wrote it in the secret: made up, and no secret of anybody's. */
const DATABASE_TOKEN = "example-database-token";

/** The type an object is written under when R2 kept none for it. */
const BYTES = "application/octet-stream";

/** The query of a listing, and the query of a batch removal: what tells the bucket's two GETs and its POST apart. */
const ASKS = { list: "list-type", removal: "delete" } as const;

/** The rows measured again on a bucket and a database of the person's own, by name, each with the most it may cost there: every row that calls the bucket, and every scheduled run. */
export const OWN_BUDGETS: Readonly<Record<string, Budget>> = {
  "public site: the page, warm instance": { queries: 2, reads: 1, writes: 0 },
  "public site: a script, warm instance, not counted": { queries: 1, reads: 1, writes: 0 },
  "public site: the page, the instance's first request for the site": { queries: 3, reads: 1, writes: 0 },
  "public site: a script": { queries: 3, reads: 1, writes: 0 },
  "public site: a page under a folder": { queries: 3, reads: 2, writes: 0 },
  "public site: no such file, the site's own 404 page": { queries: 3, reads: 3, writes: 0 },
  "public site: no such file, no 404 page": { queries: 3, reads: 2, writes: 0 },
  "public site: part of a page under a folder": { queries: 3, reads: 2, writes: 0 },
  "public site: HEAD of no such file": { queries: 3, reads: 3, writes: 0 },
  "public site: the default icon": { queries: 3, reads: 1, writes: 0 },
  "public site: the page, new instance": { queries: 5, reads: 1, writes: 0 },
  "public site: a script again, unchanged": { queries: 3, reads: 1, writes: 0 },
  "unlisted site: the page": { queries: 2, reads: 1, writes: 0 },
  "private site: the page, logged in, warm instance": { queries: 2, reads: 1, writes: 0 },
  "private site: the page, logged in, the instance's first request for the site": { queries: 3, reads: 1, writes: 0 },
  "private site: the page, logged in, new instance": { queries: 5, reads: 1, writes: 0 },
  "scheduled run: nothing due": { queries: 6, reads: 0, writes: 0 },
  "scheduled run: the costliest, new instance": { queries: 10, reads: 0, writes: 0 },
  "Sites screen: one folder of a site's files, 200 of 1,001": { queries: 3, reads: 0, writes: 1 },
  "Sites screen: delete a site in the trash for good, 1,001 files": { queries: 7, reads: 0, writes: 2, deletes: 2 },
  "Sites screen: duplicate a site whole in one request, of as many files as one copies": { queries: 8, reads: 9, writes: 11 },
  "Sites screen: duplicate a site of 1,001 files: first request": { queries: 5, reads: 10, writes: 12 },
  "Sites screen: duplicate a site of 1,001 files: a later request, on an install with no Workflow": { queries: 4, reads: 10, writes: 11 },
  "Sites screen: cancel a copy of 1,001 files after its first request": { queries: 4, reads: 0, writes: 1, deletes: 1 },
  "publish 5,000 files: one file": { queries: 2, reads: 1, writes: 1 },
  "look at an upload, 1,001 files stored": { queries: 4, reads: 0, writes: 2 },
  "publish a one-page site: its file": { queries: 2, reads: 1, writes: 1 },
  "publish a one-page site: finish": { queries: 5, reads: 0, writes: 1 },
  "publish 1,001 files: finish, the oldest version dropped": { queries: 7, reads: 0, writes: 3, deletes: 1 },
  "give up an upload, 1,001 files stored": { queries: 5, reads: 0, writes: 2, deletes: 2 },
  "duplicate a site whole in one call, of as many files as one copies": { queries: 8, reads: 9, writes: 11 },
  "duplicate a site of 1,001 files: first round": { queries: 5, reads: 10, writes: 12 },
  "duplicate a site of 1,001 files: a later round, on an install with no Workflow": { queries: 4, reads: 10, writes: 11 },
  "restore a backup's site: finish": { queries: 5, reads: 0, writes: 1 },
  "delete a site for good, 1,001 files": { queries: 6, reads: 0, writes: 2, deletes: 2 },
  "backup: a page of a version's files": { queries: 3, reads: 0, writes: 1 },
  "backup: one file": { queries: 2, reads: 1, writes: 0 },
  "duplicate a site of 1,001 files: first round, which starts the job": { queries: 5, reads: 10, writes: 12 },
  "a job's step: a round of a copy of 1,001 files": { queries: 2, reads: 10, writes: 11 },
  "a job's step: a round of a copy of 1,001 files, new instance": { queries: 4, reads: 10, writes: 11 },
  "a job's step: the last round of a copy of 1,001 files, which makes the site": { queries: 6, reads: 0, writes: 4 },
  "a job's step: a round whose source lost a file, which gives the copy up": { queries: 5, reads: 10, writes: 11, deletes: 1 },
  "a job's step: giving up a copy whose round failed at all six attempts": { queries: 4, reads: 0, writes: 1, deletes: 1 },
  "scheduled run: a copy whose job ended without giving it up is removed and noted": { queries: 11, reads: 0, writes: 1, deletes: 1 },
};

/** Write every object R2 holds into the bucket in memory under the install's folder, with its type and the SHA-256 R2 kept for it, through the store that signs for it. */
async function mirrored(bucket: ReturnType<typeof fakeS3>, now: () => number): Promise<void> {
  const store = withPrefix(new S3Store(OWN_BUCKET, BUCKET_KEY, { fetch: (request) => bucket.fetch(request), now }), OWN_BUCKET.prefix);
  let cursor: string | undefined;
  do {
    const page = await BINDINGS.SITES.list({ cursor });
    for (const listed of page.objects) {
      const object = await BINDINGS.SITES.get(listed.key);
      const key = parseObjectKey(listed.key);
      if (object === null || !key.ok) throw new Error(`the seeds left an object the mirror cannot carry: ${listed.key}`);

      const sha256 = object.checksums.sha256 === undefined ? {} : { sha256: uint8ArrayToBase64(new Uint8Array(object.checksums.sha256)) };
      await store.write(key.key, new Uint8Array(await object.arrayBuffer()), { contentType: object.httpMetadata?.contentType ?? BYTES, ...sha256 });
    }

    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
}

/** What one request asks of the bucket, as the tally counts it, read from the request as the bucket's API reads it: the method, and for a GET or a POST the query that names a listing or a batch removal. */
function askedOf(request: Request): keyof Pick<Tally, "gets" | "heads" | "puts" | "lists" | "deletes"> {
  const query = new URL(request.url).searchParams;
  switch (request.method) {
    case "PUT":
      return "puts";
    case "HEAD":
      return "heads";
    case "DELETE":
      return "deletes";
    case "POST":
      return query.has(ASKS.removal) ? "deletes" : "puts";
    default:
      return query.has(ASKS.list) ? "lists" : "gets";
  }
}

/**
 * The instance a row is measured on when its files and records are the person's own, with the seeds R2 holds mirrored into the bucket in memory first.
 *
 * @param extra - the secrets and the Workflow the row set on its stage, as the bindings carry them
 * @returns the instance, reached through the row's stand-ins for Cloudflare and the website, with every request to the database counted as one query and every one to the bucket under what it asks
 */
export async function ownMeasured(stage: Stage, tally: Tally, extra: Partial<Bindings>): Promise<Measured> {
  const bucket = fakeS3({ accessKeyId: BUCKET_KEY.id, secret: BUCKET_KEY.secret, region: OWN_BUCKET.region }, OWN_BUCKET.bucket, () => stage.w.clock.now);
  await mirrored(bucket, () => stage.w.clock.now);
  const server = fakeLibsqlOverD1(BINDINGS.DB, DATABASE_TOKEN);
  const asked = (request: Request): Promise<Response> => {
    tally[askedOf(request)] += 1;

    return bucket.fetch(request);
  };
  const queried = (request: Request): Promise<Response> => {
    tally.queries += 1;

    return server.fetch(request);
  };
  const bindings: Bindings = { ...BINDINGS, DB: undefined, SITES: undefined, STORAGE: OWN_BUCKET, STORAGE_KEY: JSON.stringify(BUCKET_KEY), DATABASE: OWN_DATABASE, DATABASE_TOKEN, ...extra };

  return { worker: instance(stage.w, stage.outside.cloudflare, stage.outside.latest, asked, queried), bindings, w: stage.w };
}
