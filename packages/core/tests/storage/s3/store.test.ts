// The store over the S3 API: the contract suite on a bucket in memory that checks every signature, by path and by host addressing and under a folder, and what the API makes of each call.
// The same suite runs on a real server when POPLIN_S3_ENDPOINT, POPLIN_S3_BUCKET, POPLIN_S3_REGION, POPLIN_S3_KEY_ID, and POPLIN_S3_KEY_SECRET are set, each case under a folder of its own.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { AwsClient } from "aws4fetch";

import { removeFiles } from "../../../src/actions/sites/files";
import { withPrefix } from "../../../src/storage/prefixed";
import { objectUrl, type S3Place, S3Store } from "../../../src/storage/s3/store";
import { escapeXml } from "../../../src/storage/s3/xml";
import { deletePrefix, HashMismatch, MAX_LIST_LIMIT } from "../../../src/storage/storage";
import { type Asked, type FakeS3, fakeS3 } from "../support/fake-s3";
import { bytesOf, describeObjectStore, objectKey, readText, type StagedStore } from "../support/storage-contract";

/** The moment every request here is signed at. */
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

/** A key in the form the API takes, and nothing like a real one. */
const KEY = { id: "AKIAEXAMPLEEXAMPLE01", secret: "7".repeat(40) };

/** A bucket at a path-addressed endpoint with a port, as a server on this machine answers. */
const BY_PATH: S3Place = { endpoint: "http://127.0.0.1:9000", bucket: "example-sites", region: "us-east-1", addressing: "path" };

/** The same bucket addressed by its hostname. */
const BY_HOST: S3Place = { ...BY_PATH, endpoint: "https://s3.example.com", addressing: "host" };

/** The options of a write whose content type the case does not look at. */
const TEXT = { contentType: "text/plain" } as const;

/** The SHA-256 of `<h1>hi</h1>` in base64. */
const HI_SHA256 = "5/u2+79M4pSRPrYrU/8Dp1RmSc/cDYJNnjorRUFQL38=";

/** An empty object as the bucket in memory holds one, put there past the store. */
const EMPTY = { bytes: new Uint8Array(0), type: null, etag: '"d41d8cd98f00b204e9800998ecf8427e"', sha256: undefined };

/** The variables that name a real server; the live suite runs only with all five set. */
const LIVE_NAMES = ["POPLIN_S3_ENDPOINT", "POPLIN_S3_BUCKET", "POPLIN_S3_REGION", "POPLIN_S3_KEY_ID", "POPLIN_S3_KEY_SECRET"] as const;

/** The real server, where every variable names it. */
const LIVE = LIVE_NAMES.every((name) => (process.env[name] ?? "") !== "");

/** How long one case against a real server may take: two cases write over a thousand files each. */
const LIVE_CASE_MS = 120_000;

if (LIVE) setDefaultTimeout(LIVE_CASE_MS);

/** A store on a fresh bucket in memory, with the bucket beside it, and the bucket's own door. */
function staged(place: S3Place): StagedStore & { readonly store: S3Store; readonly bucket: FakeS3 } {
  const bucket = fakeS3({ accessKeyId: KEY.id, secret: KEY.secret, region: place.region }, place.bucket, () => NOW);

  return { store: new S3Store(place, KEY, { fetch: bucket.fetch, now: () => NOW }), bucket, putRaw: async (key) => void bucket.objects.set(key, EMPTY) };
}

/** A staged store seen through one folder of its bucket, the door writing under that folder. */
function inFolder(place: S3Place, folder: string): StagedStore {
  const { store, putRaw } = staged(place);

  return { store: withPrefix(store, folder), putRaw: (key) => putRaw(`${folder}${key}`) };
}

describeObjectStore("S3Store addressed by path", () => staged(BY_PATH));
describeObjectStore("S3Store addressed by host", () => staged(BY_HOST));
describeObjectStore("S3Store addressed by path, under a folder", () => inFolder(BY_PATH, "installs/one/"));
describeObjectStore("S3Store addressed by host, under a folder", () => inFolder(BY_HOST, "installs/one/"));

describe("S3Store", () => {
  // Drift: the signature's canonical form encodes every byte but the unreserved characters, a plus as %2B and a space as %20, and the address sent is that form; a key encoded any other way is signed under another name.
  test.each([
    ["a b.html", "a%20b.html"],
    ["a+b.txt", "a%2Bb.txt"],
    ["100%41.txt", "100%2541.txt"],
    ["\u00e9/\u65e5\u672c.txt", "%C3%A9/%E6%97%A5%E6%9C%AC.txt"],
    ["it's (1)*!.txt", "it%27s%20%281%29%2A%21.txt"],
    ["~tilde/under_score-dash.txt", "~tilde/under_score-dash.txt"],
  ])("the key %j is addressed as %s by path and by host, and is stored and listed under exactly that name", async (key, encoded) => {
    const { store, bucket } = staged(BY_HOST);
    await store.write(objectKey(key), bytesOf(key), TEXT);

    expect([objectUrl(BY_PATH, key), objectUrl(BY_HOST, key)]).toEqual([
      `http://127.0.0.1:9000/example-sites/${encoded}`,
      `https://example-sites.s3.example.com/${encoded}`,
    ]);
    expect([[...bucket.objects.keys()], (await store.list({ prefix: "" })).objects.map((object) => object.key)]).toEqual([[key], [key]]);
  });

  // Drift: an endpoint with a slash at its end or a path would double the slash in every address, which some buckets take and others answer 404 to; a bucket's name that is no hostname label is signed for one address and sent to another;
  // an empty region would be guessed from the hostname by the signer, in silence; a name before an IP address is no hostname, which the first call would find, not the setup.
  test.each([
    ["an endpoint with a slash at its end", { ...BY_PATH, endpoint: "http://127.0.0.1:9000/" }],
    ["an endpoint with a path", { ...BY_PATH, endpoint: "https://s3.example.com/bucket" }],
    ["an endpoint that is no address", { ...BY_PATH, endpoint: "s3.example.com" }],
    ["a bucket with a capital", { ...BY_PATH, bucket: "Example" }],
    ["a bucket with a slash", { ...BY_PATH, bucket: "example/sites" }],
    ["an empty region", { ...BY_PATH, region: "" }],
    ["a scheme fetch does not reach", { ...BY_PATH, endpoint: "ftp://127.0.0.1:9000" }],
    ["a bucket's name before an IP address", { ...BY_PATH, addressing: "host" as const }],
  ])("a place with %s is refused", (_name, place) => {
    expect(() => new S3Store(place, KEY)).toThrow(TypeError);
  });

  // Drift: serving budgets three store calls a page view and reads a file again after `not-modified` when its type changed; a read of a file that cost three would end the request before the page is served.
  // An unchanged file is the common read, so it is the one that costs one call.
  test.each([
    ["a whole read", {}, ["get"], "found"],
    ["a read with the current etag", { ifNoneMatch: "current" }, ["head"], "not-modified"],
    ["a read with another etag", { ifNoneMatch: "stale" }, ["head", "get"], "found"],
    ["a range past the end", { range: { offset: 50 } }, ["get", "head"], "range-not-satisfiable"],
    ["a stale etag with a range past the end", { ifNoneMatch: "stale", range: { offset: 50 } }, ["head"], "range-not-satisfiable"],
    ["a suffix of nothing", { range: { suffix: 0 } }, ["head"], "range-not-satisfiable"],
    ["a suffix of nothing with the current etag", { range: { suffix: 0 }, ifNoneMatch: "current" }, ["head"], "not-modified"],
  ] as const)("%s costs the calls it says and answers as the contract says, with the whole object's info", async (_name, options, calls, kind) => {
    const { store, bucket } = staged(BY_PATH);
    const key = objectKey("site/v1/data.txt");
    const info = await store.write(key, bytesOf("0123456789"), { ...TEXT, sha256: "hNiYd/DUBB77a/kaFvAkjy/Vc+avBcGflr7bn4gveII=" });
    bucket.asked.length = 0;
    const asked = {
      ...options,
      ...("ifNoneMatch" in options ? { ifNoneMatch: options.ifNoneMatch === "current" ? info.etag : "an-etag-no-store-issued" } : {}),
    };

    const result = await readText(store, key, asked);

    expect([bucket.asked, result]).toEqual([[...calls] as Asked[], expect.objectContaining({ kind, info })]);
  });

  // Drift: a bucket that is gone answers 404 too; a store that read every 404 as a key holding nothing would serve a site's pages as missing and report a removal done while the bucket's failure stays hidden.
  test.each([
    ["NoSuchKey", "missing", "done"],
    ["", "missing", "done"],
    ["NoSuchBucket", "thrown", "thrown"],
  ] as const)("a 404 whose code is %j is read on a read as %s and on a delete as %s", async (code, read, deleted) => {
    const body = code === "" ? null : `<?xml version="1.0"?><Error><Code>${code}</Code><Message>gone</Message></Error>`;
    const store = new S3Store(BY_PATH, KEY, { fetch: async () => new Response(body, { status: 404 }), now: () => NOW });
    const key = objectKey("site/v1/index.html");
    const outcome = (settled: PromiseSettledResult<unknown>): string => {
      if (settled.status === "rejected") return "thrown";

      const { value } = settled;

      return typeof value === "object" && value !== null && "kind" in value ? String(value.kind) : "done";
    };
    const [got, removed] = await Promise.allSettled([store.read(key), store.delete(key)]);

    expect([outcome(got), outcome(removed)]).toEqual([read, deleted]);
  });

  // Drift: a bucket that ignores a Range header answers the whole object with a 200; a store that hands that out as the part asked for would serve the wrong bytes,
  // and one that throws with the body unread would hold a response open on a platform that counts them.
  test("a whole object answered, 200, to a range that selects a part of it is refused, and the body the store will not hand out is cancelled", async () => {
    let cancelled = false;
    // Nothing is pulled until a read: a runtime drops the cancel of a source that has closed, and the store must reach it first.
    const bytes = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(new TextEncoder().encode("0123456789"));
          controller.close();
        },
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const answer = new Response(bytes, {
      status: 200,
      headers: { ETag: '"781e5e245d69b566979b86e28d23f2c7"', "Content-Length": "10", "Content-Type": "text/plain" },
    });
    const store = new S3Store(BY_PATH, KEY, { fetch: async () => answer, now: () => NOW });

    await expect(store.read(objectKey("site/v1/digits.txt"), { range: { offset: 2, length: 3 } })).rejects.toThrow(
      "the bucket answered the whole object to a range that selects a part of it",
    );
    expect(cancelled).toBe(true);
  });

  // Drift: HTTP lets a bucket answer a range of an empty object with the whole of it, 200 and no byte, and some do; a store that read that as a part would throw where the contract says the range selects no byte.
  test("a range of an empty object the bucket answers with the whole of it, 200 and no byte, is read as a range not satisfiable with the size the bucket gave", async () => {
    const answer = new Response(null, {
      status: 200,
      headers: { ETag: '"d41d8cd98f00b204e9800998ecf8427e"', "Content-Length": "0", "Content-Type": "text/css" },
    });
    const store = new S3Store(BY_PATH, KEY, { fetch: async () => answer, now: () => NOW });
    const key = objectKey("site/v1/empty.css");

    expect<unknown>(await store.read(key, { range: { suffix: 1 } })).toEqual({
      kind: "range-not-satisfiable",
      info: { key, size: 0, etag: "d41d8cd98f00b204e9800998ecf8427e", contentType: "text/css" },
    });
  });

  test("a HEAD answered 404 with no body, as the bucket answers one, is a key that holds nothing", async () => {
    const store = new S3Store(BY_PATH, KEY, { fetch: async () => new Response(null, { status: 404 }), now: () => NOW });

    expect<unknown>(await store.head(objectKey("site/v1/index.html"))).toEqual({ kind: "missing" });
  });

  // Drift: a taken delete waited for its answer's body to be dropped, so a body whose cancel never settles held the caller, a probe cleaning up after a stop among them, for good.
  test("a delete the bucket took whose answer's body is never dropped still ends: the status is the answer, and the body is not waited for", async () => {
    const stuck = new Response(new ReadableStream({ cancel: () => new Promise<void>(() => undefined) }), { status: 200 });
    const store = new S3Store(BY_PATH, KEY, { fetch: async () => stuck, now: () => NOW });

    expect(await store.delete(objectKey("site/v1/index.html"))).toBeUndefined();
  });

  // Drift: the bucket's refusals come as XML codes; one read as another would turn a corrupt upload into a server error, or a server error into a silent skip.
  test.each([
    ["BadDigest", 400, "declared", HashMismatch],
    ["XAmzContentSHA256Mismatch", 400, "declared", HashMismatch],
    ["BadDigest", 400, "not declared", "the bucket answered 400, BadDigest: other bytes"],
    ["AccessDenied", 403, "declared", "the bucket answered 403, AccessDenied: other bytes"],
    ["", 500, "declared", "the bucket answered 500"],
  ] as const)("a put the bucket answers %s %d to, with the hash %s, is thrown as %s", async (code, status, hash, thrown) => {
    const body = code === "" ? "" : `<?xml version="1.0"?><Error><Code>${code}</Code><Message>other bytes</Message></Error>`;
    const store = new S3Store(BY_PATH, KEY, { fetch: async () => new Response(body, { status }), now: () => NOW });

    const written = store.write(objectKey("site/v1/index.html"), bytesOf("<h1>hi</h1>"), hash === "declared" ? { ...TEXT, sha256: HI_SHA256 } : TEXT);

    await (typeof thrown === "string" ? expect(written).rejects.toThrow(thrown) : expect(written).rejects.toBeInstanceOf(thrown));
  });

  // Drift: an object with bytes in it whose key ends in `/` is no console marker; a listing that left it out would never delete it, and a removal would report its folder empty with the bytes still there.
  test("an object with bytes in it whose key ends in / is foreign like a marker, and a removal over its folder takes it with the files and reports the folder emptied", async () => {
    const { store, bucket } = staged(BY_PATH);
    bucket.objects.set("poplin/site/v1/notes/", { ...EMPTY, bytes: new TextEncoder().encode("twelve bytes"), etag: '"0123456789abcdef0123456789abcdef"' });
    const folder = withPrefix(store, "poplin/");
    await folder.write(objectKey("site/v1/index.html"), bytesOf("<p>"), { contentType: "text/html" });
    const page = await store.list({ prefix: "poplin/site/v1/" });

    expect([page.objects.map((object) => object.key), page.foreign, await removeFiles(folder, ["site/v1/"]), [...bucket.objects.keys()]]).toEqual([["poplin/site/v1/index.html"], ["poplin/site/v1/notes/"], [], []]);
  });

  // Drift: a person writes into their own bucket by a console, which leaves a zero-byte marker for each folder, and by tools that join paths badly or keep a name in NFD; a store that read any of them as a file would refuse the whole listing.
  test("keys the rules refuse, a console's folder markers, an empty segment, a dot segment, and a name not in NFC, are listed as foreign and never as objects, bare and shallow, with and without a folder, as the bucket decoded them", async () => {
    const { store, bucket, putRaw } = staged(BY_PATH);
    for (const key of ["poplin/", "poplin//x.txt", "poplin/site/", "poplin/site/./c.txt", "poplin/cafe\u0301.txt"]) await putRaw(key);
    const folder = withPrefix(store, "poplin/");
    await folder.write(objectKey("a.txt"), bytesOf("a"), { contentType: "text/plain" });
    await folder.write(objectKey("site/b.txt"), bytesOf("b"), { contentType: "text/plain" });

    const bare = await folder.list({ prefix: "" });
    const shallow = await folder.list({ prefix: "", shallow: true });
    const nested = await folder.list({ prefix: "site/", shallow: true });
    const whole = await store.list({ prefix: "" });

    expect<unknown>([bare.objects.map((object) => object.key), bare.foreign, shallow.objects.map((object) => object.key), shallow.foreign, shallow.folders, nested.foreign, nested.folders]).toEqual([
      ["a.txt", "site/b.txt"],
      ["", "/x.txt", "cafe\u0301.txt", "site/", "site/./c.txt"],
      ["a.txt"],
      ["", "cafe\u0301.txt"],
      ["/", "site/"],
      ["site/"],
      ["site/./"],
    ]);
    expect<unknown>([whole.objects.map((object) => object.key), whole.foreign, [...bucket.objects.keys()].length]).toEqual([
      ["poplin/a.txt", "poplin/site/b.txt"],
      ["poplin/", "poplin//x.txt", "poplin/cafe\u0301.txt", "poplin/site/", "poplin/site/./c.txt"],
      7,
    ]);
  });

  // Drift: an XML processor folds a line end as written to a line feed before it reads a key, so a removal that wrote a carriage return as it is would remove another key, or none, and report the folder emptied.
  test("a foreign key holding a carriage return, a line feed, or both goes in a batch removal as the bucket holds it, and nothing else is removed in its place", async () => {
    const { store, bucket, putRaw } = staged(BY_PATH);
    for (const key of ["site/v1/a\rb.txt", "site/v1/a\nb.txt", "site/v1/a\r\nb.txt", "site/v1/c\rd.txt"]) await putRaw(key);
    const page = await store.list({ prefix: "site/" });

    await store.deleteMany([], page.foreign.slice(0, 3));

    expect([page.foreign, [...bucket.objects.keys()]]).toEqual([["site/v1/a\nb.txt", "site/v1/a\r\nb.txt", "site/v1/a\rb.txt", "site/v1/c\rd.txt"], ["site/v1/c\rd.txt"]]);
  });

  // Drift: XML 1.0 has no form for some characters, escaped or not; a batch removal that named such a key would be refused whole, and one that dropped it would report the folder emptied with the key still there.
  test("a foreign key holding a character XML leaves out is refused by delete-many after every other key of the call went, in one call to the bucket, and the failure names it", async () => {
    const { store, bucket, putRaw } = staged(BY_PATH);
    const kept = ["site/v1/bell\u0007.txt", "site/v1/\ufffe.txt"];
    for (const key of ["site/v1/", "site/v1/tab\t.txt", ...kept]) await putRaw(key);
    await store.write(objectKey("site/v1/index.html"), bytesOf("<h1>hi</h1>"), TEXT);
    const page = await store.list({ prefix: "site/" });
    bucket.asked.length = 0;

    const removal = store.deleteMany(
      page.objects.map((object) => object.key),
      page.foreign,
    );

    await expect(removal).rejects.toThrow(`a batch removal cannot name 2 foreign keys, which hold a character XML leaves out: ${kept.map((key) => JSON.stringify(key)).join(", ")}`);
    expect([page.foreign, bucket.asked, [...bucket.objects.keys()]]).toEqual([["site/v1/", "site/v1/bell\u0007.txt", "site/v1/tab\t.txt", "site/v1/\ufffe.txt"], ["delete-many"], kept]);
  });

  // Drift: the bucket answers a batch removal 200 with the keys it kept inside; a store that read the status alone would report files removed that the sweep never sees again.
  test("a batch removal of more keys than one call takes goes in calls of a thousand, and a key the bucket keeps rejects its call naming it, the other keys of the call gone", async () => {
    const { store, bucket } = staged(BY_PATH);
    const keys = Array.from({ length: MAX_LIST_LIMIT + 1 }, (_unused, at) => objectKey(`site/v1/file-${at}`));
    for (const key of keys) bucket.objects.set(key, EMPTY);

    await store.deleteMany(keys, []);
    const calls = [...bucket.asked];
    for (const key of keys.slice(0, 3)) bucket.objects.set(key, EMPTY);
    bucket.kept.set("site/v1/file-1", "AccessDenied");

    await expect(store.deleteMany(keys.slice(0, 3), [])).rejects.toThrow("the bucket kept 1 of 3 keys: site/v1/file-1 (AccessDenied)");
    expect([calls, [...bucket.objects.keys()]]).toEqual([["delete-many", "delete-many"], ["site/v1/file-1"]]);
  });

  // Drift: a host sends a plain stream chunked, which the bucket refuses; the one way to send a stream there is the host's own stream of known length, so it must be the body that goes.
  test("a stream body goes through the host's stream of known length when the store has one, and buffered whole otherwise", async () => {
    const given: number[] = [];
    const bucket = fakeS3({ accessKeyId: KEY.id, secret: KEY.secret, region: BY_PATH.region }, BY_PATH.bucket, () => NOW);
    const fixed = new S3Store(BY_PATH, KEY, {
      fetch: bucket.fetch,
      now: () => NOW,
      fixedLength: (stream, size) => {
        given.push(size);

        return stream.pipeThrough(
          new TransformStream({
            transform: (chunk, controller) => controller.enqueue(new TextEncoder().encode(new TextDecoder().decode(chunk).toUpperCase())),
          }),
        );
      },
    });
    const buffered = new S3Store(BY_PATH, KEY, { fetch: bucket.fetch, now: () => NOW });
    const key = objectKey("site/v1/index.html");

    // The hook answers another stream than it was given: what the bucket stores tells which one was sent.
    await fixed.write(key, { stream: new Response("<h1>hi</h1>").body as ReadableStream<Uint8Array>, size: 11 }, TEXT);
    const first = new TextDecoder().decode(bucket.objects.get(key)?.bytes);
    await buffered.write(key, { stream: new Response("<h1>ho</h1>").body as ReadableStream<Uint8Array>, size: 11 }, TEXT);

    expect([given, first, new TextDecoder().decode(bucket.objects.get(key)?.bytes)]).toEqual([[11], "<H1>HI</H1>", "<h1>ho</h1>"]);
  });
});

describe.skipIf(!LIVE)("S3Store on a real server", () => {
  const place: S3Place = {
    endpoint: process.env.POPLIN_S3_ENDPOINT ?? "",
    bucket: process.env.POPLIN_S3_BUCKET ?? "",
    region: process.env.POPLIN_S3_REGION ?? "",
    addressing: "path",
  };
  const key = { id: process.env.POPLIN_S3_KEY_ID ?? "", secret: process.env.POPLIN_S3_KEY_SECRET ?? "" };
  const run = `contract-${Date.now().toString(36)}/`;
  const client = new AwsClient({ accessKeyId: key.id, secretAccessKey: key.secret, service: "s3", region: place.region, retries: 0 });
  // The body of a skipped describe still runs: the store is made only once the suite is.
  let store: S3Store | undefined;
  let cases = 0;

  /** Make the store, and the bucket where the server does not have it yet: a bucket that is there is left as it is, since making it again resets what its owner set on it. */
  beforeAll(async () => {
    store = new S3Store(place, key);
    const found = await client.fetch(`${place.endpoint}/${place.bucket}/`, { method: "HEAD" });
    await found.body?.cancel();
    if (found.ok) return;

    if (found.status !== 404) throw new Error(`the bucket could not be looked at: ${found.status}`);

    // A bucket outside the first region is made with its region named, which that region's endpoint requires.
    const body =
      place.region === "us-east-1"
        ? null
        : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${escapeXml(place.region)}</LocationConstraint></CreateBucketConfiguration>`;
    const made = await client.fetch(`${place.endpoint}/${place.bucket}/`, { method: "PUT", body });
    if (!made.ok) throw new Error(`the bucket was not made: ${made.status} ${await made.text()}`);

    await made.body?.cancel();
  });

  /** Remove what the run wrote. */
  afterAll(async () => {
    if (store === undefined) return;

    let left = true;
    while (left) left = (await deletePrefix(store, run, 100)).more;
  });

  /** Put an empty object under any key of the run's folder, by a signed request of the test's own: the door a console or another tool writes through. */
  const putRaw = async (key: string): Promise<void> => {
    const put = await client.fetch(objectUrl(place, key), { method: "PUT", body: new Uint8Array(0) });
    if (!put.ok) throw new Error(`the server did not take the key ${JSON.stringify(key)}: ${put.status} ${await put.text()}`);

    await put.body?.cancel();
  };

  const freshFolder = (): StagedStore => {
    if (store === undefined) throw new Error("the store is made before the first case");

    cases += 1;
    const folder = `${run}${cases}/`;

    return { store: withPrefix(store, folder), putRaw: (key) => putRaw(`${folder}${key}`) };
  };

  describeObjectStore("S3Store on a real server", freshFolder);
});
