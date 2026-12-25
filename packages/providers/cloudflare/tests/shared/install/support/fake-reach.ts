// What an install reaches the world through, for a test: the fake Cloudflare account in memory, and a release published from the repository's own Worker configuration.
// No port is opened.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OWN_SCHEMA } from "@poplin/core/src/database/open";
import type { Reach } from "@poplin/core/src/install/installer";
import { type FakeLibsql, fakeLibsql } from "@poplin/core/tests/database/libsql/support/fake-libsql";
import { type FakeS3, fakeS3 } from "@poplin/core/tests/storage/support/fake-s3";
import type { Where } from "../../../../src/shared/install/first/find";
import { releaseDigest } from "@poplin/core/src/records/release";
import { bundleManifest, MAP_FILE, MODULE_FILE } from "../../../../src/shared/release/publish/bundle-manifest";
import { bundleAsset, MANIFEST_FILE } from "../../../../src/shared/release/publish/release-source";
import { type Account, answer, answerQuery } from "./fake-install";
import { type Asked, bodyOf } from "./replies";
import * as v from "valibot";

/** Where the SDK sends a call when it is told no other place. */
const API = "https://api.cloudflare.com/client/v4";

/** The query route of a database, which the fake answers from the install's own store where a test gave it one. */
const QUERY_ROUTE = /\/d1\/database\/[^/]+\/query$/;

/** The version of the release the project's website names. */
export const RELEASE = "0.3.0";

/** The repository's own Worker configuration, which a release's manifest is written from. */
const CONFIG: unknown = Bun.JSONC.parse(readFileSync(join(import.meta.dir, "..", "..", "..", "..", "..", "..", "..", "wrangler.jsonc"), "utf8"));

/** The built module and its map, as any bytes. */
const BUILT = { [MODULE_FILE]: new TextEncoder().encode("export default {};\n"), [MAP_FILE]: new TextEncoder().encode('{"version":3,"sources":[],"mappings":""}') };

/** What a test changes of the world an install meets. */
interface Meets {
  /** Answers a request to the project's website or the release's page in place of the published release; `undefined` leaves it to the release. */
  readonly website?: (address: string) => Response | undefined;

  /** The schema the release states, on the website and in its manifest; this code's own when left out. */
  readonly schema?: number;

  /** Older versions the website names beside the release, each with the schema it states and what its page holds. */
  readonly older?: Readonly<Record<string, Older>>;

  /** Whether the release's manifest states no libSQL: a Worker of D1 alone. */
  readonly d1Only?: true;

  /** Whether the release's manifest states no S3: a Worker of R2 alone. */
  readonly r2Only?: true;

  /** A bucket of the person's own at the origins it answers at, the endpoint for the path addressing and the bucket's own host for the host addressing, answering every request sent to it; absent for a run whose files go to R2. */
  readonly bucket?: { readonly origins: readonly string[]; readonly fetch: (request: Request) => Promise<Response> };

  /** A database of the person's own at the origin it answers at, answering every request sent to it; absent for a run whose records go to D1. */
  readonly database?: { readonly origin: string; readonly fetch: (request: Request) => Promise<Response> };

  /** Bindings the release's manifest keeps beside the install's own, which this code has no first value for: a release no upload of this code places. */
  readonly kept?: readonly string[];
}

/** An older release the website names: the schema it states, and what its page holds; a page absent answers nothing. */
interface Older {
  /** The schema it states, on the website and in its manifest. */
  readonly schema: number;

  /** A manifest at the digest the website names, stating both capabilities, `whole`, neither libSQL, `d1`, nor S3, `r2`; `changed` is one the digest does not name, and `unread` one without the upload's part. */
  readonly page?: "whole" | "d1" | "r2" | "changed" | "unread";
}

/** A stand-in world: the reach to hand a run, every call it sent to Cloudflare, every other address it asked, each wait it asked for, in milliseconds, none of which takes time, and the line of each wait that had one. */
interface World {
  readonly reach: Reach;
  readonly asked: Asked[];
  readonly fetched: string[];
  readonly slept: number[];
  readonly told: string[];
}

/** The digest of a manifest's text, as the website names it. */
async function digestOf(manifest: string): Promise<string> {
  return releaseDigest(new TextEncoder().encode(manifest));
}

/** An older release's pin, and its page's one file where it has one: the manifest, since no run takes an older release's built files. */
async function olderPublished(version: string, older: Older): Promise<{ readonly pin: { readonly bundle: string; readonly schema: number }; readonly files: Readonly<Record<string, string>> }> {
  if (older.page === undefined) return { pin: { bundle: "0".repeat(64), schema: older.schema }, files: {} };

  const written = keeping(await bundleManifest({ version, schema: older.schema, config: CONFIG, files: BUILT }), [], { d1Only: older.page === "d1", r2Only: older.page === "r2" });
  const manifest = older.page === "unread" ? JSON.stringify((({ deploy, ...portable }) => portable)(JSON.parse(written) as { readonly deploy: unknown })) : written;
  const bundle = older.page === "changed" ? "0".repeat(64) : await digestOf(manifest);

  return { pin: { bundle, schema: older.schema }, files: { [bundleAsset(version, MANIFEST_FILE)]: manifest } };
}

/** The files of the release and of the older releases' pages, by the last part of the address each is fetched at. */
async function published(meets: Pick<Meets, "schema" | "older" | "kept" | "d1Only" | "r2Only">): Promise<Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>> {
  const schema = meets.schema ?? OWN_SCHEMA;
  const manifest = keeping(await bundleManifest({ version: RELEASE, schema, config: CONFIG, files: BUILT }), meets.kept ?? [], { d1Only: meets.d1Only === true, r2Only: meets.r2Only === true });
  const older = await Promise.all(Object.entries(meets.older ?? {}).map(async ([version, stated]) => [version, await olderPublished(version, stated)] as const));
  const pins = { ...Object.fromEntries(older.map(([version, { pin }]) => [version, pin])), [RELEASE]: { bundle: await digestOf(manifest), schema } };

  return {
    ...Object.assign({}, ...older.map(([, { files }]) => files)),
    "releases.json": JSON.stringify(pins),
    [bundleAsset(RELEASE, MANIFEST_FILE)]: manifest,
    [bundleAsset(RELEASE, MODULE_FILE)]: BUILT[MODULE_FILE],
    [bundleAsset(RELEASE, MAP_FILE)]: BUILT[MAP_FILE],
  };
}

/** The manifest with bindings kept beside its own, as a release of a newer poplin states them, and without the libsql key or the s3 key, as a release of D1 alone or of R2 alone states nothing. */
function keeping(manifest: string, kept: readonly string[], alone: { readonly d1Only: boolean; readonly r2Only: boolean }): string {
  if (kept.length === 0 && !alone.d1Only && !alone.r2Only) return manifest;

  const { libsql, s3, ...stated } = JSON.parse(manifest) as { readonly libsql: true; readonly s3: true; readonly deploy: { readonly bindings: readonly unknown[] } };
  const bindings = [...stated.deploy.bindings, ...kept.map((name) => ({ name, kind: "kept" }))];

  return JSON.stringify({ ...(alone.d1Only ? {} : { libsql }), ...(alone.r2Only ? {} : { s3 }), ...stated, deploy: { ...stated.deploy, bindings } });
}

/** What answers a request to the person's own bucket or database, where the address is under one of their origins; `undefined` for any other address. */
function ownAt(meets: Meets, address: string): ((request: Request) => Promise<Response>) | undefined {
  if (meets.bucket?.origins.some((origin) => address.startsWith(`${origin}/`)) === true) return meets.bucket.fetch;

  return meets.database !== undefined && address.startsWith(`${meets.database.origin}/`) ? meets.database.fetch : undefined;
}

/**
 * Build the world of one test around an account.
 *
 * @param account - the account at the fake API, which every call reads and changes
 * @returns the reach, and what was asked through it
 */
export async function worldOf(account: Account, meets: Meets = {}): Promise<World> {
  const files = await published(meets);
  const asked: Asked[] = [];
  const fetched: string[] = [];
  const slept: number[] = [];

  const fileAt = (address: string): Response => {
    const file = files[address.slice(address.lastIndexOf("/") + 1)];

    return meets.website?.(address) ?? (file === undefined ? new Response("no such file", { status: 404 }) : new Response(file));
  };
  const fetch: Reach["fetch"] = async (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    // The SDK asks its `fetch` once what a form is sent as.
    if (address.startsWith("data:")) return new Response("");

    if (address.startsWith(API)) {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const entry = {
        method: request.method,
        path: `${url.pathname.slice(new URL(API).pathname.length)}${url.search}`,
        key: request.headers.get("authorization"),
        body: await bodyOf(request),
        jurisdiction: request.headers.get("cf-r2-jurisdiction") ?? undefined,
      };
      asked.push(entry);

      return account.store !== undefined && QUERY_ROUTE.test(url.pathname) ? answerQuery(account, entry) : answer(account, entry);
    }

    const own = ownAt(meets, address);
    if (own !== undefined) return own(new Request(input, init));

    fetched.push(address);

    return fileAt(address);
  };

  const told: string[] = [];
  const sleep: Reach["sleep"] = async (milliseconds, why) => {
    slept.push(milliseconds);
    if (why !== undefined) told.push(why);
  };

  return { asked, fetched, slept, told, reach: { fetch, fetchDespiteStop: fetch, stopped: new AbortController().signal, now: () => 0, sleep } };
}

/**
 * A bucket of the person's own in memory, taking the key given, and the world's hook that sends the bucket's requests to it: the look and the probe reach it as a bucket of the S3 API.
 *
 * @param key - the key the bucket takes; one that differs from the install's makes a bucket that refuses the install
 */
export function ownBucketOf(bucket: { readonly bucket: string; readonly endpoint: string; readonly region: string }, key: { readonly id: string; readonly secret: string }): { readonly fake: FakeS3; readonly meets: Pick<Meets, "bucket"> } {
  const fake = fakeS3({ accessKeyId: key.id, secret: key.secret, region: bucket.region }, bucket.bucket, () => 0);
  const endpoint = new URL(bucket.endpoint);

  return { fake, meets: { bucket: { origins: [bucket.endpoint, `${endpoint.protocol}//${bucket.bucket}.${endpoint.host}`], fetch: (request) => fake.fetch(request) } } };
}

/**
 * A database of the person's own in memory, asking for the token given, and the world's hook that sends the server's requests to it: the look, the probe, and the records reach it as a libSQL server.
 *
 * @param token - the token the server asks for; one that differs from the install's makes a server that refuses the install
 */
export function ownDatabaseOf(database: { readonly url: string }, token: string): { readonly fake: FakeLibsql; readonly meets: Pick<Meets, "database"> } {
  const fake = fakeLibsql(token);

  return { fake, meets: { database: { origin: database.url, fetch: (request) => fake.fetch(request) } } };
}

/** How a statement that writes begins, which a token that reads alone may not run. */
const WRITE_STATEMENT = /^\s*(?:CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|REPLACE)\b/i;

/** A pipeline as the driver sends one, as far as the statements in it: a body of another shape fails the test that sent it. */
const WIRE_PIPELINE = v.object({
  requests: v.array(v.variant("type", [v.object({ type: v.literal("batch"), batch: v.object({ steps: v.array(v.object({ stmt: v.object({ sql: v.string() }) })) }) }), v.object({ type: v.literal("close") })])),
});

/** The statements a pipeline carries. */
function statementsOf(body: unknown): string[] {
  return v.parse(WIRE_PIPELINE, body).requests.flatMap((request) => (request.type === "batch" ? request.batch.steps.map((step) => step.stmt.sql) : []));
}

/**
 * The same database behind a token that reads alone, as sqld and Turso issue one: a pipeline with a statement that writes is answered with a status and none of the batch's results, as libsql-server answers a
 * write its token may not run, before the batch runs (src/hrana/http/request.rs hands the error up from the stream; src/error.rs maps Forbidden to 403, and NotAuthorized to 401, which a test gives as the control).
 * Turso's hosted service runs that server; its exact answer is not verified.
 */
export function readOnlyOf(meets: Pick<Meets, "database">, status: 401 | 403 = 403): Pick<Meets, "database"> {
  const { database } = meets;
  if (database === undefined) return {};

  return {
    database: {
      origin: database.origin,
      fetch: async (request) => {
        const writes = statementsOf(await request.clone().json()).some((sql) => WRITE_STATEMENT.test(sql));

        return writes ? new Response("Forbidden: write permission denied", { status }) : database.fetch(request);
      },
    },
  };
}

/** The key a request of either addressing names: the whole path under the bucket's own host, else the path after the bucket's name. */
function keyOf(bucket: string, request: Request): string {
  const url = new URL(request.url);

  return decodeURIComponent(url.hostname.startsWith(`${bucket}.`) ? url.pathname.slice(1) : url.pathname.slice(`/${bucket}/`.length));
}

/** A lax bucket's answer to a write: the object kept under its key whatever the hash or the key's standing, as such a bucket keeps it, so that a read of it finds it. */
export function laxTaken(fake: FakeS3, bucket: string, request: Request): Response {
  fake.objects.set(keyOf(bucket, request), { bytes: new Uint8Array(1), type: null, etag: '"lax"', sha256: undefined });

  return new Response(null, { status: 200, headers: { ETag: '"lax"' } });
}

/** What a world meets for a place: a bucket of the person's own in memory, taking the place's key, where the install goes to one; nothing where it goes to R2. */
export function bucketOf(where: Pick<Where, "storage" | "storageKey">): Pick<Meets, "bucket"> {
  if (where.storage.kind !== "s3" || where.storageKey === undefined) return {};

  return ownBucketOf(where.storage.bucket, where.storageKey).meets;
}

/** What a world meets for a place: a database of the person's own in memory, asking for the place's token, where the install goes to one; nothing where it goes to D1. */
export function databaseOf(where: Pick<Where, "database" | "databaseToken">): Pick<Meets, "database"> {
  if (where.database.kind !== "libsql" || where.databaseToken === undefined) return {};

  return ownDatabaseOf(where.database.database, where.databaseToken.value).meets;
}
