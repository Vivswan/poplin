// The tickets that send a file of an upload straight to a bucket behind the S3 API: one signed address a file, which the bucket itself checks. No byte of the file passes through the install.
//
//   bound by the signature     the method PUT, the object's key, the moment the ticket runs out, and every header of `BOUND_HEADERS`
//   left to the bucket         a request that differs in any of them is refused there, and so is a body of another hash than its header names, and a second file for a key that holds one
//
// The address is signed, not the body: the bucket takes a signed address only with its payload unsigned, so the file's own hash travels as a signed header.
// A ticket is good until it runs out, which the bucket reads as a request starts. It writes once: sent again, the bucket keeps the file it holds and stores nothing.
// Nothing here calls the bucket, and nothing logs.

import { AwsV4Signer } from "aws4fetch";

import type { ManifestFile } from "../../records/upload";
import { checkFolderPrefix } from "../prefixed";
import type { Ticket, Tickets } from "../tickets";
import { checkPlace, datetimeOf, objectUrl, type S3Key, type S3Place, SERVICE } from "./store";

/** How long a ticket lives, in seconds, unless its upload ends sooner. */
const TICKET_LIFE_SECONDS = 600;

/** The shortest life the bucket signs, in seconds: an upload that ends inside it gets no ticket. */
const SHORTEST_TICKET_SECONDS = 1;

/** How many milliseconds a second holds. */
const MS_PER_SECOND = 1000;

/** Every header a ticket binds, with the value a file gives it: the declared length, type, and SHA-256, and the condition that the key holds no object yet. The bucket refuses a request that sends another value or leaves one out. */
const BOUND_HEADERS: readonly { readonly name: string; readonly of: (file: ManifestFile) => string }[] = [
  { name: "Content-Length", of: (file) => String(file.size) },
  { name: "Content-Type", of: (file) => file.content_type },
  { name: "x-amz-checksum-sha256", of: (file) => file.sha256 },
  { name: "If-None-Match", of: () => "*" },
];

/**
 * Build the tickets of an install whose files sit in a bucket behind the S3 API.
 *
 * @param options - `now` is the clock, in milliseconds since the epoch; `prefix` is the folder of the bucket the files sit under, `""` or ending in `/`, as `checkFolderPrefix` takes it
 * @returns what signs one ticket a file. A ticket lives ten minutes, or to its upload's own end where that comes sooner, counted in whole seconds and never past that end.
 *   The bucket refuses it after that, and refuses any request that is not the one it was signed for. An upload that ends inside the second gets no ticket
 * @throws {TypeError} `checkPlace` refused the place, or `checkFolderPrefix` the prefix
 */
export function createS3Tickets(place: S3Place, key: S3Key, options: { readonly now: () => number; readonly prefix?: string }): Tickets {
  checkPlace(place);
  const prefix = options.prefix ?? "";
  checkFolderPrefix(prefix);
  const cache = new Map<string, ArrayBuffer>();

  return {
    async issue(upload, files) {
      // A signature is dated in whole seconds, so a ticket's life is counted from the start of the second it is signed in.
      const signedAt = Math.floor(options.now() / MS_PER_SECOND) * MS_PER_SECOND;
      const seconds = Math.min(TICKET_LIFE_SECONDS, Math.floor((upload.expires - signedAt) / MS_PER_SECOND));
      if (seconds < SHORTEST_TICKET_SECONDS) return undefined;

      const expires = signedAt + seconds * MS_PER_SECOND;
      const datetime = datetimeOf(signedAt);

      const sign = async ({ file, key: objectKey }: (typeof files)[number]): Promise<Ticket> => {
        const headers = Object.fromEntries(BOUND_HEADERS.map(({ name, of }) => [name, of(file)]));
        const url = new URL(objectUrl(place, `${prefix}${objectKey}`));
        url.searchParams.set("X-Amz-Expires", String(seconds));

        const signer = new AwsV4Signer({
          method: "PUT",
          url: url.href,
          headers,
          accessKeyId: key.id,
          secretAccessKey: key.secret,
          service: SERVICE,
          region: place.region,
          cache,
          datetime,
          signQuery: true,
          allHeaders: true,
        });
        const signed = await signer.sign();

        return { path: file.path, url: signed.url.href, method: "PUT", headers, expires };
      };

      const [first, ...rest] = files;
      if (first === undefined) return [];

      // The first ticket derives the signing key of the day into `cache`; every one after it then costs two hashes.
      return [await sign(first), ...(await Promise.all(rest.map(sign)))];
    },
  };
}
