// The tickets that send a file of an upload straight to the bucket, signed with the upload key: core's tickets over the S3 API, at the address R2 answers that API at.
// Nothing here calls the bucket, and nothing logs.

import type { S3Place } from "@poplin/core/src/storage/s3/store";
import { createS3Tickets } from "@poplin/core/src/storage/s3/tickets";
import type { Tickets } from "@poplin/core/src/storage/tickets";
import type { UploadKey } from "../install/key/upload-key";

/** The region every bucket of R2 is signed for. */
const REGION = "auto";

/** What the signer is made of. */
interface SignerParts {
  /** The upload key the tickets are signed with. */
  readonly key: UploadKey;

  /** The account the bucket is in, which its address starts with. */
  readonly accountId: string;

  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number;

  /** Where the bucket's API is, with no slash at its end; absent outside tests. */
  readonly endpoint?: string | undefined;
}

/** Where the bucket's API answers for the key's bucket: the account's own host, or the one of the jurisdiction the bucket was made in. */
function endpointOf(parts: SignerParts): string {
  const { jurisdiction } = parts.key;

  return parts.endpoint ?? `https://${parts.accountId}${jurisdiction === undefined ? "" : `.${jurisdiction}`}.r2.cloudflarestorage.com`;
}

/**
 * Build the tickets of an install that holds an upload key.
 *
 * @returns what signs one ticket a file, as `createS3Tickets` does: the key's bucket at R2's endpoint, addressed by path
 */
export function createBucketTickets(parts: SignerParts): Tickets {
  const place: S3Place = { endpoint: endpointOf(parts), bucket: parts.key.bucket, region: REGION, addressing: "path" };

  return createS3Tickets(place, { id: parts.key.id, secret: parts.key.secret }, { now: parts.now });
}
