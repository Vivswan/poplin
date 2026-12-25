// The probe of a bucket of the person's own, against a bucket in memory and against answers a bucket of the S3 API gives: what it tells in fixed words, and what it writes.
import { describe, expect, test } from "bun:test";
import { fakeS3 } from "@poplin/core/tests/storage/support/fake-s3";
import type { Reach } from "@poplin/core/src/install/installer";
import { AFTER_STOP_MS, LAST_WORDS_MS } from "@poplin/core/src/install/installer";
import { folderOf, probeOwnBucket } from "../../../../../src/shared/install/pieces/bucket/probe";
import { laxTaken } from "../../support/fake-reach";

/** The bucket the probe is told of. */
const BUCKET = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/" } as const;

/** The key it signs with. */
const KEY = { id: "AKIAEXAMPLE", secret: "example-secret-of-the-probe-test" } as const;

/**
 * A reach whose fetch is the one given, and whose fetch the stop does not abort is `despite`, the same one unless given, each handed the request with the signal the caller named; `stopped` is the run's stop,
 * never aborted unless given. Nothing sleeps, and the clock stands at zero, as the signer's does.
 */
function reachOf(fetch: (request: Request) => Promise<Response>, despite: (request: Request) => Promise<Response> = fetch, stopped: AbortSignal = new AbortController().signal): Reach {
  return { fetch: (input, init) => fetch(new Request(input, init)), fetchDespiteStop: (input, init) => despite(new Request(input, init)), stopped, now: () => 0, sleep: async () => undefined };
}

/** The words of a write the bucket, or a gateway before it, failed, which it may have taken all the same. */
const UNSURE = "the bucket, or a gateway before it, failed a signed write, which it may have taken";

/** The error a fetch rejects with once the run was stopped. */
const CANCEL = new DOMException("The operation was aborted.", "AbortError");

/** A fetch that answers from the bucket until the head after the second write, where the run is stopped: the probe's object is in the bucket then. */
function stoppedAtReadBack(fake: ReturnType<typeof fakeS3>): (request: Request) => Promise<Response> {
  let puts = 0;

  return async (request) => {
    if (request.method === "PUT") puts += 1;

    if (request.method === "HEAD" && puts === 2) throw CANCEL;

    return fake.fetch(request);
  };
}

function bucketOf(): ReturnType<typeof fakeS3> {
  return fakeS3({ accessKeyId: KEY.id, secret: KEY.secret, region: BUCKET.region }, BUCKET.bucket, () => 0);
}

describe("what the probe tells of a bucket", () => {
  // Drift: a bucket's own error quotes the request, the key's id among them; the probe tells each refusal in its own words, by the status alone, and a new status would otherwise reach the screen as the bucket wrote it.
  test.each([
    ["moved to another region", 301, "the endpoint or the region is not the bucket's"],
    ["a bad request", 400, "the endpoint, the region, or the addressing is not the bucket's"],
    ["forbidden", 403, "the bucket refused the key"],
    ["no such bucket", 404, "no bucket of that name answers at the endpoint"],
    ["a server failure", 503, "the bucket gave no usable answer"],
  ])("a bucket that answers %s is told in fixed words that hold nothing of its answer", async (_name, status, why) => {
    const answered = async (): Promise<Response> => new Response(`<Error><Code>Whatever</Code><Message>key ${KEY.id} at /secret-path</Message></Error>`, { status });

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(answered), "apply"), await folderOf(BUCKET, KEY, reachOf(answered))]).toEqual([{ ok: false, why }, { kind: "unread", why }]);
  });

  test("an endpoint that does not answer is told as such, and the folder is unread, not empty", async () => {
    const silent = async (): Promise<Response> => Promise.reject(new TypeError("fetch failed"));

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(silent), "plan"), await folderOf(BUCKET, KEY, reachOf(silent))]).toEqual([{ ok: false, why: "no answer from the endpoint" }, { kind: "unread", why: "no answer from the endpoint" }]);
  });

  // Drift: a key that may list and not write, or write and not delete, would otherwise be written onto a Worker that serves nothing, with the row saying the bucket was lax.
  test.each([
    ["refuses every write", (request: Request): number | undefined => (request.method === "PUT" ? 403 : undefined), "the key may list the bucket and not write to it"],
    ["refuses the delete", (request: Request): number | undefined => (request.method === "DELETE" ? 403 : undefined), "the key may write to the bucket and not delete from it; the probe's object is left under the folder as"],
  ])("a key the bucket %s fails the bucket in fixed words", async (_name, status, why) => {
    const fake = bucketOf();
    const partly = async (request: Request): Promise<Response> => {
      const refused = status(request);

      return refused === undefined ? fake.fetch(request) : new Response(null, { status: refused });
    };
    const probed = await probeOwnBucket(BUCKET, KEY, reachOf(partly), "apply");

    expect([probed.ok, !probed.ok && probed.why.startsWith(why), probed.ok ? undefined : probed.why.includes(KEY.id)]).toEqual([false, true, false]);
  });

  // Drift: an upload's files go to the bucket straight only where the bucket writes a key once; one that writes a key it holds again would take a doubled file in silence, so its uploads pass through the Worker.
  // The lax bucket answers as the strict one does, but for the one check it skips: it writes a key it holds again.
  test("a bucket that writes a key twice keeps the uploads with the Worker, and says so", async () => {
    const fake = bucketOf();
    const bucket = async (request: Request): Promise<Response> => {
      const answer = await fake.fetch(request.clone());

      return request.method === "PUT" && answer.status === 412 ? laxTaken(fake, BUCKET.bucket, request) : answer;
    };

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(bucket), "apply"), [...fake.objects.keys()]]).toEqual([{ ok: true, direct: false, why: "the bucket took a second signed upload for the same key" }, []]);
  });

  // Drift: a bucket that took the wrong hash passed as one whose uploads go through the Worker. The Worker trusts a bucket's check of a write's hash, so such a bucket kept wrong bytes unseen, straight or through it.
  test("a bucket that takes a signed write with the wrong hash is refused, in words that say to pick one that checks, and the write it took is removed", async () => {
    const fake = bucketOf();
    const lax = async (request: Request): Promise<Response> => (request.method === "PUT" ? laxTaken(fake, BUCKET.bucket, request) : fake.fetch(request));

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(lax), "apply"), [...fake.objects.keys()], fake.asked]).toEqual([{ ok: false, why: "the bucket does not check the hash of a write: pick one that does" }, [], ["list", "delete"]]);
  });

  test("a dry run lists once and writes nothing; the run writes the probe's object under the folder and removes it", async () => {
    const dry = bucketOf();
    const run = bucketOf();
    const planned = await probeOwnBucket(BUCKET, KEY, reachOf((request) => dry.fetch(request)), "plan");
    const applied = await probeOwnBucket(BUCKET, KEY, reachOf((request) => run.fetch(request)), "apply");

    expect([planned, dry.asked, applied, run.asked, [...run.objects.keys()]]).toEqual([
      { ok: true, direct: false, why: undefined },
      ["list"],
      { ok: true, direct: true },
      ["list", "put", "put", "head", "put", "delete"],
      [],
    ]);
  });

  // Drift: a page with nothing on it and more to come is not an empty folder; and the folder is held by what sits under it alone, not by objects above it.
  test("the folder is held once any object sits under it, or once a first page says more follows, and not by objects above it", async () => {
    const fake = bucketOf();
    const reach = reachOf((request) => fake.fetch(request));
    fake.objects.set("other/thing.txt", { bytes: new Uint8Array(1), type: null, etag: '"a"', sha256: undefined });
    const above = await folderOf(BUCKET, KEY, reach);
    fake.objects.set("poplin/thing.txt", { bytes: new Uint8Array(1), type: null, etag: '"b"', sha256: undefined });
    const held = await folderOf(BUCKET, KEY, reach);
    // The first page is empty and says more follows; the page after it, which the walk asks for, is the last.
    const more = "<ListBucketResult><KeyCount>0</KeyCount><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken></ListBucketResult>";
    const last = "<ListBucketResult><KeyCount>0</KeyCount><IsTruncated>false</IsTruncated></ListBucketResult>";
    let pages = 0;
    const truncated = async (): Promise<Response> => {
      pages += 1;

      return new Response(pages === 1 ? more : last, { status: 200 });
    };

    expect([above, held, await folderOf(BUCKET, KEY, reachOf(truncated))]).toEqual([{ kind: "empty" }, { kind: "held" }, { kind: "held" }]);
  });

  // Drift: a legal key of the S3 API that is no key of poplin's cannot be listed by the store; an install beside it would fail its every sweep, so the look and the probe refuse the folder in one line, until core lists such a key as a stranger's.
  test("an object named in a way the store cannot read makes the look and the probe refuse the folder in the same line", async () => {
    const fake = bucketOf();
    const reach = reachOf((request) => fake.fetch(request));
    fake.objects.set("poplin/a//file.txt", { bytes: new Uint8Array(2), type: null, etag: '"f"', sha256: undefined });
    const why = "the folder holds an object named in a way the install cannot read: pick an empty folder with --prefix";

    expect<unknown[]>([await folderOf(BUCKET, KEY, reach), await probeOwnBucket(BUCKET, KEY, reach, "apply"), fake.asked]).toEqual([{ kind: "foreign", key: "poplin/a//file.txt" }, { ok: false, why, foreign: "poplin/a//file.txt" }, ["list", "list"]]);
  });

  // Drift: the look once read the folder's first key alone, so such an object behind another passed it, and a person told to adopt the folder got an install that failed its every sweep.
  test("the look walks a folder that holds anything to its end, and refuses it for such an object behind another; a folder of plain objects is held", async () => {
    const fake = bucketOf();
    const reach = reachOf((request) => fake.fetch(request));
    fake.objects.set("poplin/a.txt", { bytes: new Uint8Array(1), type: null, etag: '"a"', sha256: undefined });
    fake.objects.set("poplin/b.txt", { bytes: new Uint8Array(1), type: null, etag: '"b"', sha256: undefined });
    const held = await folderOf(BUCKET, KEY, reach);
    fake.objects.set("poplin/b//file.txt", { bytes: new Uint8Array(2), type: null, etag: '"f"', sha256: undefined });

    expect([held, await folderOf(BUCKET, KEY, reach), fake.asked]).toEqual([{ kind: "held" }, { kind: "foreign", key: "poplin/b//file.txt" }, ["list", "list", "list", "list"]]);
  });

  // Drift: every failed cleanup once read as a key that may not delete. A bucket that gave no answer to the delete is told as that, with the object that may be left behind named, and the key blamed for nothing.
  test("a delete the bucket does not answer fails the probe in words that name the object that may be left, and do not blame the key", async () => {
    const fake = bucketOf();
    const unanswered = async (request: Request): Promise<Response> => (request.method === "DELETE" ? new Response(null, { status: 503 }) : fake.fetch(request));
    const probed = await probeOwnBucket(BUCKET, KEY, reachOf(unanswered), "apply");
    const why = probed.ok ? "" : probed.why;

    expect([probed.ok, /^the probe's object may be left under the folder as poplin-probe-[0-9a-f-]{36}: the bucket gave no usable answer$/.test(why), fake.objects.size]).toEqual([false, true, 1]);
  });

  // Drift: a cancel during the read-back left the probe's object in the bucket, since the cleanup's delete went with the stopped run's signal and was never sent; the next install then reported a leftover
  // and asked for --adopt.
  test("a cancel after the accepted write is passed on once the probe's object is removed by a request the stop does not abort, and the next look finds the folder empty", async () => {
    const fake = bucketOf();
    const reach = reachOf(stoppedAtReadBack(fake), (request) => fake.fetch(request));

    await expect(probeOwnBucket(BUCKET, KEY, reach, "apply")).rejects.toBe(CANCEL);
    expect([fake.objects.size, fake.asked.at(-1), await folderOf(BUCKET, KEY, reachOf((request) => fake.fetch(request)))]).toEqual([0, "delete", { kind: "empty" }]);
  });

  // Drift: a cancel during the first listing was told as the bucket giving no usable answer, and the run ended as unreachable, exit 5, not as the cancel it was.
  test("a cancel during the first listing is passed on as the cancel it is, by the probe and by the look alike", async () => {
    const stopped = async (): Promise<Response> => {
      throw CANCEL;
    };

    await expect(probeOwnBucket(BUCKET, KEY, reachOf(stopped), "apply")).rejects.toBe(CANCEL);
    await expect(folderOf(BUCKET, KEY, reachOf(stopped))).rejects.toBe(CANCEL);
  });

  // Drift: a stop while the cleanup's delete was in flight, the delete then going through, was seen by nothing: the probe answered a bucket that works, the install went on, and its next call ended it as no answer.
  test("a stop during the cleanup's delete is passed on as the cancel it is once the delete went through, and the folder is empty", async () => {
    const fake = bucketOf();
    const run = new AbortController();
    const stopping = async (request: Request): Promise<Response> => {
      if (request.method === "DELETE") run.abort();

      return fake.fetch(request);
    };

    const thrown: unknown = await probeOwnBucket(BUCKET, KEY, reachOf((request) => fake.fetch(request), stopping, run.signal), "apply").catch((error: unknown) => error);

    expect([thrown === run.signal.reason, run.signal.aborted, fake.objects.size, fake.asked.at(-1)]).toEqual([true, true, 0, "delete"]);
  });

  // Drift: the cleanup's bound was the whole time a stopped command has before the process ends it, so a delete that stalled let the process end with the stop's words alone, the object's name, the rows, and the value lost.
  test("a cleanup's delete that stalls is given up within the time a step has after a stop, which leaves the run its time to report, and the row names the object", async () => {
    const fake = bucketOf();
    const stalling = async (request: Request): Promise<Response> => {
      if (request.method !== "DELETE") return fake.fetch(request);

      return new Promise((_, reject) => request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true }));
    };
    const started = Date.now();
    const probed = await probeOwnBucket(BUCKET, KEY, reachOf(stoppedAtReadBack(fake), stalling), "apply").catch((error: unknown) => error);
    const took = Date.now() - started;
    const why = typeof probed === "object" && probed !== null && "why" in probed ? String(probed.why) : String(probed);

    expect([AFTER_STOP_MS + 2000 <= LAST_WORDS_MS, took < LAST_WORDS_MS - 2000, /^the probe's object may be left under the folder as poplin-probe-[0-9a-f-]{36}: /.test(why), fake.objects.size]).toEqual([true, true, true, 1]);
  });

  test("a cancel whose cleanup the bucket refuses ends on the bucket's failure, which names the object left", async () => {
    const fake = bucketOf();
    const refusing = async (request: Request): Promise<Response> => (request.method === "DELETE" ? new Response(null, { status: 403 }) : fake.fetch(request));
    const probed = await probeOwnBucket(BUCKET, KEY, reachOf(stoppedAtReadBack(fake), refusing), "apply");
    const why = probed.ok ? "" : probed.why;

    expect([probed.ok, /^the key may write to the bucket and not delete from it; the probe's object is left under the folder as poplin-probe-[0-9a-f-]{36}$/.test(why), fake.objects.size]).toEqual([false, true, 1]);
  });

  test("the probe's object is its own: one a stranger wrote under its name is not removed, and the folder reads as held by it", async () => {
    const fake = bucketOf();
    const reach = reachOf((request) => fake.fetch(request));
    fake.objects.set("poplin/poplin-probe", { bytes: new Uint8Array(3), type: "text/plain", etag: '"s"', sha256: undefined });
    const probed = await probeOwnBucket(BUCKET, KEY, reach, "apply");

    expect([probed, fake.objects.has("poplin/poplin-probe"), fake.objects.size, await folderOf(BUCKET, KEY, reach)]).toEqual([{ ok: true, direct: true }, true, 1, { kind: "held" }]);
  });

  // Drift: a key that may write and not read serves nothing: every page the Worker serves is a read.
  test("a key the bucket refuses to read back with fails the bucket in fixed words, and the probe's object is removed", async () => {
    const fake = bucketOf();
    const unreadable = async (request: Request): Promise<Response> => (request.method === "HEAD" ? new Response(null, { status: 403 }) : fake.fetch(request));

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(unreadable), "apply"), [...fake.objects.keys()]]).toEqual([{ ok: false, why: "the key may write to the bucket and not read from it" }, []]);
  });

  test("a third write the bucket answers with neither 412 nor a success fails the probe as a write it may have taken, and nothing the probe wrote is left behind", async () => {
    const fake = bucketOf();
    let puts = 0;
    const flaky = async (request: Request): Promise<Response> => {
      if (request.method !== "PUT") return fake.fetch(request);

      puts += 1;

      return puts === 3 ? new Response(null, { status: 503 }) : fake.fetch(request);
    };

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(flaky), "apply"), [...fake.objects.keys()]]).toEqual([{ ok: false, why: UNSURE }, []]);
  });

  // Drift: the probe dropped each answer's body before it read the status, so a body that would not be dropped lost a taken write: the probe said the endpoint did not answer, and left its object behind.
  test("a taken write whose answer's body will not be dropped still counts as taken: the probe goes on, and removes its object", async () => {
    const fake = bucketOf();
    const stuck = async (request: Request): Promise<Response> => {
      const answer = await fake.fetch(request);
      if (request.method !== "PUT" || answer.status >= 300) return answer;

      return new Response(new ReadableStream({ cancel: () => Promise.reject(new Error("the body stays")) }), { status: answer.status, headers: answer.headers });
    };

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(stuck), "apply"), [...fake.objects.keys()], fake.asked]).toEqual([{ ok: true, direct: true }, [], ["list", "put", "put", "head", "put", "delete"]]);
  });

  // Drift: a write whose answer was lost, or came back as a failure of the bucket's own, counted as not taken, so the probe removed nothing; where the bucket had committed it, the next install found a leftover
  // and asked for --adopt. The first write carries the wrong hash and is refused as usual; the second is the one the bucket takes before its answer goes astray.
  test.each([
    ["the first write's answer lost before it reached the bucket", 1, () => Promise.reject(new TypeError("fetch failed")), "no answer from the endpoint", ["list", "delete"], 0],
    ["the second write's answer lost after the bucket took it", 2, () => Promise.reject(new TypeError("fetch failed")), "no answer from the endpoint", ["list", "put", "put", "delete"], 1],
    ["the second write's answer replaced by a gateway's 502 after the bucket took it", 2, () => Promise.resolve(new Response(null, { status: 502 })), UNSURE, ["list", "put", "put", "delete"], 1],
  ])("%s: the write is removed all the same, and the probe says what it saw", async (_what, lost, answer, why, asked, held) => {
    const fake = bucketOf();
    let puts = 0;
    let heldAtLoss = -1;
    const dropped = async (request: Request): Promise<Response> => {
      if (request.method !== "PUT") return fake.fetch(request);
      puts += 1;
      if (puts !== lost) return fake.fetch(request);
      if (lost > 1) await fake.fetch(request);
      heldAtLoss = fake.objects.size;

      return answer();
    };

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(dropped), "apply"), fake.asked, heldAtLoss, [...fake.objects.keys()]]).toEqual([{ ok: false, why }, asked, held, []]);
  });

  // Drift: a refused cleanup of a write the bucket may not have taken said the key may write and not delete, where the refusal alone was known; the object is named as one that may remain.
  test("a refused cleanup of a write whose answer was lost before the bucket says the bucket refused it, and names the object that may remain, claiming nothing of the key's writing", async () => {
    const fake = bucketOf();
    const refusing = async (request: Request): Promise<Response> => {
      if (request.method === "PUT") throw new TypeError("fetch failed");

      return request.method === "DELETE" ? new Response(null, { status: 403 }) : fake.fetch(request);
    };
    const probed = await probeOwnBucket(BUCKET, KEY, reachOf(refusing), "apply");

    expect([probed.ok, !probed.ok && /^the bucket refused the probe's cleanup; its object, if the bucket took the write, is left under the folder as poplin-probe-[\w-]+$/.test(probed.why), fake.asked]).toEqual([false, true, ["list"]]);
  });

  // Drift: the probe waited for each answer's body to be dropped, so a body whose cancel never settles held the probe, and the run, past a stop.
  test("a taken write whose answer's body is never dropped still counts as taken, and the probe goes on without waiting for it", async () => {
    const fake = bucketOf();
    const stuck = async (request: Request): Promise<Response> => {
      const answer = await fake.fetch(request);
      if (request.method !== "PUT" || answer.status >= 300) return answer;

      return new Response(new ReadableStream({ cancel: () => new Promise<void>(() => undefined) }), { status: answer.status, headers: answer.headers });
    };

    expect([await probeOwnBucket(BUCKET, KEY, reachOf(stuck), "apply"), [...fake.objects.keys()], fake.asked]).toEqual([{ ok: true, direct: true }, [], ["list", "put", "put", "head", "put", "delete"]]);
  });
});
