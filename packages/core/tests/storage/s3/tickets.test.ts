// The tickets over the S3 API, against a bucket that works the signature out again from the secret: the place, the region, and the folder reach the signed address.
// The refusal rows, every way a ticket's holder could change the request, run in the provider's test of the same signer.

import { describe, expect, test } from "bun:test";

import type { ManifestFile, UploadId } from "../../../src/records/upload";
import type { S3Place } from "../../../src/storage/s3/store";
import { createS3Tickets } from "../../../src/storage/s3/tickets";
import { sha256Of } from "../../../src/storage/storage";
import { fakeS3 } from "../support/fake-s3";
import { objectKey } from "../support/storage-contract";

/** The moment every ticket here is signed at. */
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

/** A key in the form the API takes, and nothing like a real one. */
const KEY = { id: "AKIAEXAMPLEEXAMPLE01", secret: "7".repeat(40) };

/** A bucket addressed by its hostname, in a named region. */
const PLACE: S3Place = { endpoint: "https://s3.eu-central-1.example.com", bucket: "example-sites", region: "eu-central-1", addressing: "host" };

/** An upload that ends a day after the tickets are signed. */
const UPLOAD = { id: "upload-of-the-test" as UploadId, expires: NOW + 86_400_000 };

/** The bytes of the one page the tests send. */
const PAGE = new TextEncoder().encode("<p>a page</p>");

async function declared(path: string): Promise<{ readonly file: ManifestFile; readonly key: ReturnType<typeof objectKey> }> {
  return { file: { path, size: PAGE.length, content_type: "text/html", sha256: await sha256Of(PAGE) }, key: objectKey(`sitefolder/v3/${path}`) };
}

describe("createS3Tickets", () => {
  // Drift: a ticket signed for another region, another address form, or without the install's folder is refused by the bucket, or stores the file where no install serves it.
  test("a ticket on a host-addressed bucket under a folder names the bucket's own address, is signed for the region, and stores the file under the folder", async () => {
    const bucket = fakeS3({ accessKeyId: KEY.id, secret: KEY.secret, region: PLACE.region }, PLACE.bucket, () => NOW);
    const [ticket] = await createS3Tickets(PLACE, KEY, { now: () => NOW, prefix: "installs/one/" }).issue(UPLOAD, [await declared("a b.html")]);
    if (ticket === undefined) throw new Error("the signer answered no ticket");

    const url = new URL(ticket.url);
    const sent = await bucket.fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body: PAGE });

    expect([url.origin, url.pathname, url.searchParams.get("X-Amz-Credential"), ticket.expires]).toEqual([
      "https://example-sites.s3.eu-central-1.example.com",
      "/installs/one/sitefolder/v3/a%20b.html",
      `${KEY.id}/20260102/eu-central-1/s3/aws4_request`,
      NOW + 600_000,
    ]);
    expect([sent.status, [...bucket.objects.keys()], Object.keys(ticket.headers).sort()]).toEqual([
      200,
      ["installs/one/sitefolder/v3/a b.html"],
      ["Content-Length", "Content-Type", "If-None-Match", "x-amz-checksum-sha256"],
    ]);
  });

  // Drift: a place or a folder refused only as the first ticket is signed would come after the upload was recorded, with files no bucket takes.
  test("a folder that is no key followed by a slash, and a place with a path in its endpoint, are refused before any ticket is signed", () => {
    expect(() => createS3Tickets(PLACE, KEY, { now: () => NOW, prefix: "installs" })).toThrow(TypeError);
    expect(() => createS3Tickets({ ...PLACE, endpoint: "https://s3.example.com/" }, KEY, { now: () => NOW })).toThrow(TypeError);
  });
});
