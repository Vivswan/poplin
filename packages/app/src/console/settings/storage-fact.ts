// Where the install keeps every site's files, and where its records, as the Settings screen shows each in one read-only row of Storage: a bucket or a database of the person's own, or the one bound to the install at its host.
// The host hands each fact in beside its free limits, and this file words them. It names no host.

/**
 * The bucket the files are in. `own-bucket` is one the person brought, at an S3 endpoint, with every key under `prefix`; `provider-bucket` is the one bound to the install at its host, which it made
 * unless a person bound another: the install cannot read its name from the binding, so the fact carries none.
 */
export type StorageFact =
  | { readonly kind: "own-bucket"; readonly bucket: string; readonly endpoint: string; readonly prefix: string; readonly direct_uploads: boolean }
  | { readonly kind: "provider-bucket" };

/**
 * The database the records are in. `own-database` is a libSQL database the person brought, at `url`, an origin; `provider-database` is the one bound to the install at its host, which it made
 * unless a person bound another: the install cannot read its name from the binding, so the fact carries none.
 */
export type DatabaseFact = { readonly kind: "own-database"; readonly url: string } | { readonly kind: "provider-database" };

/** An address's host, with its port where it has one: the one part of the address a person reads it by. */
function hostOf(address: string): string {
  return URL.parse(address)?.host ?? address;
}

/**
 * Name a bucket of the person's own as every screen and every command's row does.
 *
 * @returns its name, the host of its endpoint, and its folder: `my-bucket at s3.example.com, under poplin/`
 */
export function bucketText(bucket: { readonly bucket: string; readonly endpoint: string; readonly prefix: string }): string {
  return `${bucket.bucket} at ${hostOf(bucket.endpoint)}, under ${bucket.prefix}`;
}

/**
 * Word the fact of the files as the row says it.
 *
 * @returns one line: for an own bucket its name, its host, its prefix, and whether an upload's files go to it straight or through the install; for the host's bucket, that it is the one bound to the install
 */
export function storageText(fact: StorageFact): string {
  if (fact.kind === "provider-bucket") return "the bucket bound to the install";

  return `${bucketText(fact)}, ${fact.direct_uploads ? "uploads straight to it" : "uploads through the install"}`;
}

/**
 * Word the fact of the records as the row says it.
 *
 * @returns one line: for an own database the host of its address, `the libSQL database at my-database-example.turso.io`; for the host's database, that it is the one bound to the install
 */
export function databaseText(fact: DatabaseFact): string {
  if (fact.kind === "provider-database") return "the database bound to the install";

  return `the libSQL database at ${hostOf(fact.url)}`;
}
