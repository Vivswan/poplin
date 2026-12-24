// A bucket's own API in memory, as strict as the real one about what a signed request allows: it works the signature out again from the secret, by the published rules of Signature Version 4, and takes a request only when every signed part is the one that was signed.
// It shares no code with the signer under test, so a signer that drifts from the rules is refused here as the bucket would refuse it.
//
//   who asks      a signed address, or an `Authorization` header with the payload hash it names checked against the body
//   an object     PUT, GET, HEAD, DELETE, with If-None-Match, Range, and the SHA-256 the put declared answered to a read that asks for it
//   the bucket    GET ?list-type=2 with prefix, delimiter, max-keys, continuation-token, and encoding-type; POST ?delete with Content-MD5
//   its address   the bucket's name first in the hostname, or first in the path
//
// It answers in the bucket's own shapes: XML errors with their codes, etags quoted, a 304 and a 416 with no type or size, and a part of an object with no hash, as AWS answers them.

import { md5 } from "@noble/hashes/legacy.js";
import { hmac, sha256 } from "@noble/hashes/webcrypto.js";
import { base64ToUint8Array, compareUint8Arrays, uint8ArrayToBase64, uint8ArrayToHex } from "uint8array-extras";

/** The algorithm every signature names. */
const ALGORITHM = "AWS4-HMAC-SHA256";

/** What stands for the body in the signature of a signed address, and in a header's signature when the body is not hashed. */
const UNSIGNED = "UNSIGNED-PAYLOAD";

/** The characters `encodeURIComponent` leaves that the signature's own encoding does not. */
const LEFT_PLAIN = /[!'()*]/g;

/** An `Authorization` header as the signature writes it. */
const AUTHORIZATION = /^AWS4-HMAC-SHA256 Credential=([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([0-9a-f]{64})$/;

/** A payload hash as the header writes it. */
const HEX_HASH = /^[0-9a-f]{64}$/;

/** The one form of a range the bucket reads: `bytes=a-b`, `bytes=a-`, or `bytes=-n`. Any other is no range at all. */
const RANGE = /^bytes=(?:(\d+)-(\d*)|-(\d+))$/;

/** How far a header's date may stand from the clock, either way. */
const SKEW_MS = 900_000;

/** The most keys one batch removal takes, and one listing page holds. */
const MOST_KEYS = 1000;

/** The namespace of the bucket's documents. */
const NAMESPACE = "http://s3.amazonaws.com/doc/2006-03-01/";

/** The status a refusal of a signature is answered with, by its code; 403 for every other. */
const REFUSAL_STATUS: Readonly<Record<string, number>> = { InvalidRequest: 400 };

/** What the bucket says beside the codes a store reads. */
const MESSAGES: Readonly<Record<string, string>> = {
  BadDigest: "The SHA256 you specified did not match what we received.",
  XAmzContentSHA256Mismatch: "The provided 'x-amz-content-sha256' header does not match what was computed.",
  InvalidRequest: "Missing required header for this request.",
  InvalidRange: "The requested range is not satisfiable",
  NoSuchKey: "The specified key does not exist.",
};

/** What a text written into a document must carry as an entity, and the entity of each. */
const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

/** The entities a document may carry, by name. */
const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Reads a continuation token's key with its first character kept: a key may start with U+FEFF, which a decoder would otherwise drop as a byte order mark. */
const CURSOR_TEXT = new TextDecoder("utf-8", { ignoreBOM: true });

/** Whose signature the bucket takes, and for where. */
interface Credentials {
  readonly accessKeyId: string;
  readonly secret: string;
  readonly region: string;
}

/** One request as the bucket reads it. */
interface Signed {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
}

/** The parts of one signature, from a signed address or from an `Authorization` header. `expires` is a signed address's life in seconds; a header has none. */
interface Signature {
  readonly credential: string;
  readonly signedHeaders: string;
  readonly signature: string;
  readonly stamp: string;
  readonly payloadHash: string;
  readonly expires: number | undefined;
}

/** One stored object. `etag` is quoted as the bucket writes it; `sha256` is the hash the put declared, in base64, where it declared one. */
interface Stored {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly type: string | null;
  readonly etag: string;
  readonly sha256: string | undefined;
}

/** What one request asked, as a test counts them. */
export type Asked = "put" | "get" | "head" | "delete" | "list" | "delete-many";

/** A bucket in memory. `fetch` takes a request as a platform `fetch` does; `objects` is what it holds, by key; `asked` is every request it took so far, in order; a key in `kept` is one a batch removal refuses with that code. */
export interface FakeS3 {
  readonly fetch: (input: Request | string | URL, init?: RequestInit) => Promise<Response>;
  readonly objects: Map<string, Stored>;
  readonly asked: Asked[];
  readonly kept: Map<string, string>;
}

/** One request past its signature: what it asked of which key, with its body read. */
interface Call {
  readonly method: string;
  readonly url: URL;
  readonly headers: Headers;
  readonly body: Uint8Array<ArrayBuffer>;
  readonly key: string;
}

/** One row of a listing: an object, or the folder of a shallow listing. `last` is the last key the row stands for, which the following page goes on after. */
type Row = { last: string } & ({ readonly folder: string } | { readonly object: readonly [key: string, stored: Stored] });

/** The part of an object a range selects, as `[first, last]` byte offsets; `"unsatisfiable"` when it selects none, and `undefined` for no range. */
type Part = readonly [first: number, last: number] | "unsatisfiable" | undefined;

// The same encoding the store writes, written again on purpose: the fake shares no code with the signer under test, so a drift in either shows here.
function encoded(text: string): string {
  return encodeURIComponent(text).replace(LEFT_PLAIN, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

function escaped(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

function unescaped(text: string): string {
  return text.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (name !== undefined) return ENTITIES[name] ?? whole;

    const codePoint = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);

    return codePoint > 0x10ffff ? whole : String.fromCodePoint(codePoint);
  });
}

/** The order the signature sorts in: by code point, which a locale's order is not. */
function byCodePoint(left: string, right: string): number {
  if (left === right) return 0;

  return left < right ? -1 : 1;
}

/** A key or a folder as a listing asked for URL-encoded writes it: each segment percent-encoded, a space as a plus. */
function urlEncoded(text: string): string {
  return text.split("/").map(encodeURIComponent).join("/").replaceAll("%20", "+");
}

/** One step of the signing key's derivation, and the signature itself: an HMAC of a text under a key. */
function signed(key: Uint8Array, text: string): Promise<Uint8Array<ArrayBuffer>> {
  return hmac(sha256, key, new TextEncoder().encode(text));
}

function xml(status: number, document: string, headers: Record<string, string> = {}): Response {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>${document}`, { status, headers: { ...headers, "Content-Type": "application/xml" } });
}

function refused(status: number, code: string, headers: Record<string, string> = {}): Response {
  return xml(status, `<Error><Code>${code}</Code><Message>${escaped(MESSAGES[code] ?? code)}</Message></Error>`, headers);
}

/** A moment as a signature writes it, read back into milliseconds since the epoch. */
function momentOf(stamp: string): number {
  return Date.parse(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
}

/** The order a listing holds its keys in: by their UTF-8 bytes. */
function byBytes(left: string, right: string): number {
  return compareUint8Arrays(new TextEncoder().encode(left), new TextEncoder().encode(right));
}

/** The signature a request carries, in a signed address or in its `Authorization` header; `undefined` where it carries none the bucket reads. */
function signatureOf(request: Signed): Signature | undefined {
  const query = new URL(request.url).searchParams;
  if (query.has("X-Amz-Algorithm")) {
    if (query.get("X-Amz-Algorithm") !== ALGORITHM) return undefined;

    return {
      credential: query.get("X-Amz-Credential") ?? "",
      signedHeaders: query.get("X-Amz-SignedHeaders") ?? "",
      signature: query.get("X-Amz-Signature") ?? "",
      stamp: query.get("X-Amz-Date") ?? "",
      payloadHash: UNSIGNED,
      expires: Number(query.get("X-Amz-Expires")),
    };
  }

  const [, credential, signedHeaders, signature] = AUTHORIZATION.exec(request.headers.get("Authorization") ?? "") ?? [];
  if (credential === undefined || signedHeaders === undefined || signature === undefined) return undefined;

  return {
    credential,
    signedHeaders,
    signature,
    stamp: request.headers.get("x-amz-date") ?? "",
    payloadHash: request.headers.get("x-amz-content-sha256") ?? "",
    expires: undefined,
  };
}

/**
 * Check the signature of a request by the published rules of Signature Version 4: a signed address, or an `Authorization` header.
 *
 * @param now - the moment the request starts, in milliseconds since the epoch
 * @returns `undefined` for a request that is the one that was signed, has not run out, and is dated within a quarter of an hour of the clock, else the code the bucket refuses it with
 */
export async function refusalOf(request: Signed, credentials: Credentials, now: number): Promise<string | undefined> {
  const signature = signatureOf(request);
  if (signature === undefined) return "AccessDenied";

  const url = new URL(request.url);
  const scope = `${signature.stamp.slice(0, 8)}/${credentials.region}/s3/aws4_request`;
  if (signature.credential !== `${credentials.accessKeyId}/${scope}`) return "InvalidAccessKeyId";

  if (signature.payloadHash === "") return "InvalidRequest";

  const names = signature.signedHeaders.split(";");
  const headers = names.map((name) => `${name}:${(name === "host" ? url.host : (request.headers.get(name) ?? "")).trim().replace(/\s+/g, " ")}\n`).join("");
  const path = url.pathname
    .split("/")
    .map((segment) => encoded(decodeURIComponent(segment)))
    .join("/");
  const pairs = [...url.searchParams].filter(([name]) => name !== "X-Amz-Signature").map(([name, value]) => [encoded(name), encoded(value)] as const);
  const query = pairs
    .sort(([leftName, leftValue], [rightName, rightValue]) => byCodePoint(leftName, rightName) || byCodePoint(leftValue, rightValue))
    .map((pair) => pair.join("="));
  const canonical = [request.method, path, query.join("&"), headers, names.join(";"), signature.payloadHash].join("\n");
  const toSign = [ALGORITHM, signature.stamp, scope, uint8ArrayToHex(await sha256(new TextEncoder().encode(canonical)))].join("\n");

  let key: Uint8Array = new TextEncoder().encode(`AWS4${credentials.secret}`);
  for (const part of [signature.stamp.slice(0, 8), credentials.region, "s3", "aws4_request"]) key = await signed(key, part);

  if (uint8ArrayToHex(await signed(key, toSign)) !== signature.signature) return "SignatureDoesNotMatch";

  // A signature is read first, so a changed lifetime is a changed request, never a longer ticket.
  if (signature.expires !== undefined) return now >= momentOf(signature.stamp) + signature.expires * 1000 ? "AccessDenied" : undefined;

  return Math.abs(now - momentOf(signature.stamp)) > SKEW_MS ? "RequestTimeTooSkewed" : undefined;
}

/** The key a request names, by either addressing; `""` for the bucket itself, `undefined` for another bucket. */
function keyOf(url: URL, bucket: string): string | undefined {
  if (url.hostname.startsWith(`${bucket}.`)) return decodeURIComponent(url.pathname.slice(1));

  if (url.pathname === `/${bucket}` || url.pathname === `/${bucket}/`) return "";

  if (url.pathname.startsWith(`/${bucket}/`)) return decodeURIComponent(url.pathname.slice(bucket.length + 2));

  return undefined;
}

/** The part of an object a `Range` header selects. */
function partOf(header: string | null, size: number): Part {
  const match = header === null ? null : RANGE.exec(header);
  if (match === null) return undefined;

  const [, first, last, suffix] = match;
  if (suffix !== undefined) {
    const length = Number(suffix);
    if (length === 0 || size === 0) return "unsatisfiable";

    return [Math.max(0, size - length), size - 1];
  }

  const start = Number(first);
  if (start >= size) return "unsatisfiable";

  return [start, last === "" ? size - 1 : Math.min(Number(last), size - 1)];
}

async function put(objects: Map<string, Stored>, call: Call): Promise<Response> {
  const { headers, body, key } = call;
  if (headers.has("Content-Length") && Number(headers.get("Content-Length")) !== body.length) return refused(400, "IncompleteBody");

  const declared = headers.get("x-amz-checksum-sha256");
  if (declared !== null && uint8ArrayToBase64(base64ToUint8Array(declared)) !== uint8ArrayToBase64(await sha256(body))) return refused(400, "BadDigest");

  if (headers.get("If-None-Match") === "*" && objects.has(key)) return refused(412, "PreconditionFailed");

  const etag = `"${uint8ArrayToHex(md5(body))}"`;
  objects.set(key, { bytes: body, type: headers.get("Content-Type"), etag, sha256: declared ?? undefined });

  return new Response(null, { status: 200, headers: { ETag: etag, ...(declared === null ? {} : { "x-amz-checksum-sha256": declared }) } });
}

/** Answer a GET, or a HEAD as the same answer with no body. */
function get(objects: Map<string, Stored>, call: Call, headOnly: boolean): Response {
  const stored = objects.get(call.key);
  if (stored === undefined) return headOnly ? new Response(null, { status: 404 }) : refused(404, "NoSuchKey");

  const asked = (call.headers.get("If-None-Match") ?? "").split(",").map((etag) => etag.trim());
  if (asked.includes("*") || asked.includes(stored.etag)) return new Response(null, { status: 304, headers: { ETag: stored.etag } });

  const size = stored.bytes.length;
  const part = partOf(call.headers.get("Range"), size);
  // AWS answers a 416 with the size in the body's `ActualObjectSize` and no `Content-Range`: the store looks at the object again either way.
  if (part === "unsatisfiable")
    return xml(416, `<Error><Code>InvalidRange</Code><Message>${MESSAGES.InvalidRange}</Message><ActualObjectSize>${size}</ActualObjectSize></Error>`);

  const headers = new Headers({ ETag: stored.etag, "Content-Type": stored.type ?? "binary/octet-stream", "Accept-Ranges": "bytes" });
  const [first, last] = part ?? [0, size - 1];
  const bytes = stored.bytes.slice(first, last + 1);
  headers.set("Content-Length", String(bytes.length));
  if (part !== undefined) headers.set("Content-Range", `bytes ${first}-${last}/${size}`);

  // The hash is of the whole object: a part comes without it.
  if (part === undefined && stored.sha256 !== undefined && call.headers.get("x-amz-checksum-mode") === "ENABLED")
    headers.set("x-amz-checksum-sha256", stored.sha256);

  return new Response(headOnly ? null : bytes, { status: part === undefined ? 200 : 206, headers });
}

/** Remove the keys of a `Delete` document, but for the ones the bucket keeps. */
function removeMany(objects: Map<string, Stored>, kept: ReadonlyMap<string, string>, call: Call): Response {
  const given = call.headers.get("Content-MD5");
  if (given === null) return refused(400, "InvalidRequest");

  if (given !== uint8ArrayToBase64(md5(call.body))) return refused(400, "BadDigest");

  const document = new TextDecoder().decode(call.body);
  const keys = Array.from(document.matchAll(/<Key>([\s\S]*?)<\/Key>/g), (match) => unescaped(match[1] ?? ""));
  if (keys.length > MOST_KEYS) return refused(400, "MalformedXML");

  const quiet = document.includes("<Quiet>true</Quiet>");
  const rows = keys.map((key) => {
    const code = kept.get(key);
    if (code !== undefined) return `<Error><Key>${escaped(key)}</Key><Code>${code}</Code><Message>${escaped(MESSAGES[code] ?? code)}</Message></Error>`;

    objects.delete(key);

    return quiet ? "" : `<Deleted><Key>${escaped(key)}</Key></Deleted>`;
  });

  return xml(200, `<DeleteResult xmlns="${NAMESPACE}">${rows.join("")}</DeleteResult>`);
}

/** Fold the keys under a prefix, in order, into the rows of a listing: every key with the delimiter after the prefix folds into its folder. */
function rowsOf(objects: ReadonlyMap<string, Stored>, prefix: string, delimiter: string, after: string | undefined): Row[] {
  const keys = [...objects.keys()].filter((key) => key.startsWith(prefix) && (after === undefined || byBytes(key, after) > 0)).sort(byBytes);
  const rows: Row[] = [];

  for (const key of keys) {
    const cut = delimiter === "" ? -1 : key.indexOf(delimiter, prefix.length);
    const stored = objects.get(key);
    if (cut === -1 && stored !== undefined) {
      rows.push({ last: key, object: [key, stored] });
      continue;
    }

    const folder = key.slice(0, cut + delimiter.length);
    const before = rows.at(-1);
    if (before !== undefined && "folder" in before && before.folder === folder) {
      before.last = key;
      continue;
    }

    rows.push({ last: key, folder });
  }

  return rows;
}

/** Answer one page of `ListObjectsV2`. */
function list(bucket: string, objects: ReadonlyMap<string, Stored>, query: URLSearchParams): Response {
  const prefix = query.get("prefix") ?? "";
  const delimiter = query.get("delimiter") ?? "";
  const most = Math.min(Number(query.get("max-keys") ?? MOST_KEYS), MOST_KEYS);
  const token = query.get("continuation-token");
  const after = token === null ? undefined : CURSOR_TEXT.decode(base64ToUint8Array(token));
  const encode = query.get("encoding-type") === "url" ? urlEncoded : (text: string): string => text;
  const rows = rowsOf(objects, prefix, delimiter, after);
  const page = rows.slice(0, most);
  const last = page.at(-1);

  const contents = page.flatMap((row) => ("object" in row ? [row.object] : []));
  const folders = page.flatMap((row) => ("folder" in row ? [row.folder] : []));
  const written = [
    `<ListBucketResult xmlns="${NAMESPACE}">`,
    `<Name>${bucket}</Name><Prefix>${escaped(encode(prefix))}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>${most}</MaxKeys>`,
    delimiter === "" ? "" : `<Delimiter>${escaped(encode(delimiter))}</Delimiter>`,
    query.get("encoding-type") === "url" ? "<EncodingType>url</EncodingType>" : "",
    `<IsTruncated>${rows.length > most}</IsTruncated>`,
    ...contents.map(
      ([key, stored]) =>
        `<Contents><Key>${escaped(encode(key))}</Key><LastModified>2026-01-02T03:04:05.000Z</LastModified><ETag>${escaped(stored.etag)}</ETag><Size>${stored.bytes.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`,
    ),
    ...folders.map((folder) => `<CommonPrefixes><Prefix>${escaped(encode(folder))}</Prefix></CommonPrefixes>`),
    rows.length > most && last !== undefined ? `<NextContinuationToken>${uint8ArrayToBase64(new TextEncoder().encode(last.last))}</NextContinuationToken>` : "",
    "</ListBucketResult>",
  ];

  return xml(200, written.join(""));
}

/** One request as given, its body read. It is not made into a `Request` anew: a platform refuses to make a GET with a body, and a ticket's holder may send one. */
async function callOf(input: Request | string | URL, init: RequestInit | undefined): Promise<Omit<Call, "key">> {
  const request = input instanceof Request ? input : undefined;
  const method = (request?.method ?? init?.method ?? "GET").toUpperCase();
  const url = new URL(request?.url ?? String(input));
  const headers = new Headers(request?.headers ?? init?.headers);
  const body = new Uint8Array(await (request ?? new Response(init?.body ?? null)).arrayBuffer());

  return { method, url, headers, body };
}

/** The refusal of a body that is not what the signed payload hash names; `undefined` for a body that is, or one sent unsigned. */
async function payloadRefusal(named: string | null, body: Uint8Array<ArrayBuffer>): Promise<Response | undefined> {
  if (named === null || named === UNSIGNED) return undefined;

  if (!HEX_HASH.test(named)) return refused(400, "InvalidArgument");

  if (uint8ArrayToHex(await sha256(body)) !== named) return refused(400, "XAmzContentSHA256Mismatch");

  return undefined;
}

/** What each method asks of an object, and how it is answered. */
const OBJECT_CALLS: Readonly<
  Record<string, { readonly asked: Asked; readonly answer: (objects: Map<string, Stored>, call: Call) => Promise<Response> | Response }>
> = {
  PUT: { asked: "put", answer: put },
  GET: { asked: "get", answer: (objects, call) => get(objects, call, false) },
  HEAD: { asked: "head", answer: (objects, call) => get(objects, call, true) },
  DELETE: {
    asked: "delete",
    answer: (objects, call) => {
      objects.delete(call.key);

      return new Response(null, { status: 204 });
    },
  },
};

/** Answer a call to the bucket itself: a listing, or a batch removal. */
function answerBucket(bucket: string, objects: Map<string, Stored>, kept: ReadonlyMap<string, string>, asked: Asked[], call: Call): Response {
  if (call.method === "GET" && call.url.searchParams.get("list-type") === "2") {
    asked.push("list");

    return list(bucket, objects, call.url.searchParams);
  }

  if (call.method === "POST" && call.url.searchParams.has("delete")) {
    asked.push("delete-many");

    return removeMany(objects, kept, call);
  }

  return refused(405, "MethodNotAllowed");
}

/**
 * Build a bucket that takes signed requests for one key, with the bucket's name first in the hostname or first in the path.
 *
 * It refuses with 403 a request whose signature is not the one its parts make, that has run out, or that is dated too far from the clock; with 400 one that carries a signed address and a login both, whose body is not as long as it says, or whose bytes are not of the hash the signed payload hash or the checksum header names;
 * with 412 one that asks to write only a key that holds nothing while the key holds an object. Only a request it takes is stored.
 *
 * @param bucket - the bucket's name
 * @param now - the clock, in milliseconds since the epoch
 */
export function fakeS3(credentials: Credentials, bucket: string, now: () => number): FakeS3 {
  const objects = new Map<string, Stored>();
  const asked: Asked[] = [];
  const kept = new Map<string, string>();

  const answer = (call: Call): Promise<Response> | Response => {
    if (call.key === "") return answerBucket(bucket, objects, kept, asked, call);

    const method = OBJECT_CALLS[call.method];
    if (method === undefined) return refused(405, "MethodNotAllowed");

    asked.push(method.asked);

    return method.answer(objects, call);
  };

  const fetch: FakeS3["fetch"] = async (input, init) => {
    const { method, url, headers, body } = await callOf(input, init);
    const refusal = await refusalOf({ method, url: url.href, headers }, credentials, now());
    if (refusal !== undefined) return refused(REFUSAL_STATUS[refusal] ?? 403, refusal);

    // The bucket takes one proof of who asks: a signed address that also carries a login is no request it knows.
    if (url.searchParams.has("X-Amz-Algorithm") && headers.has("Authorization")) return refused(400, "InvalidArgument");

    const mismatch = await payloadRefusal(headers.get("x-amz-content-sha256"), body);
    if (mismatch !== undefined) return mismatch;

    const key = keyOf(url, bucket);
    if (key === undefined) return refused(404, "NoSuchBucket");

    return answer({ method, url, headers, body, key });
  };

  return { fetch, objects, asked, kept };
}
