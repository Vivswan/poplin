// What the bucket's XML answers hold, read for the few tags core acts on.
// The documents are flat and fixed, so a reader of those tags stands in for an XML parser. It is wrong the day an answer nests a tag it reads inside another of the same name, or escapes a text otherwise than by the five entities and a character reference.

/** The root of each document read here. A whole document closes it, or writes it as one empty element, as a bucket does for a removal that kept nothing; a body cut short, or one a server ended with an error after a 200, does neither. */
const DOCUMENT_ROOTS = { listing: "ListBucketResult", removal: "DeleteResult" } as const;

/** The entities XML predefines, by name: a map, so a name like `toString` finds nothing. */
const ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

/** An entity, or a character reference in hexadecimal or in decimal. */
const REFERENCE = /&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g;

/** The last code point Unicode has: a reference past it is left as written. */
const LAST_CODE_POINT = 0x10ffff;

/** A size as the document writes it: digits alone. */
const DIGITS = /^\d+$/;

/** What a text written into a document must carry as a reference: the five entities' characters, and a line end, which a parser folds to a line feed as written (www.w3.org/TR/xml/#sec-line-ends). */
const ESCAPED = /[&<>"'\r\n]/g;

/** The reference of each such character. */
const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\r": "&#13;", "\n": "&#10;" };

/** One listed object as the bucket wrote it: the key still encoded as the listing asked, the etag still quoted. */
interface ListedEntry {
  readonly key: string;
  readonly size: number;
  readonly etag: string;
}

/** One page of a listing as the bucket wrote it. `next` is the token of the following page, absent on the last. */
export interface Listing {
  readonly entries: readonly ListedEntry[];
  readonly folders: readonly string[];
  readonly next: string | undefined;
}

/** What the bucket says of one key a batch removal did not remove. */
export interface RemovalError {
  readonly key: string;
  readonly code: string;
  readonly message: string;
}

/** What an error answer names. */
export interface ErrorBody {
  readonly code: string;
  readonly message: string;
}

/** The pattern of one element by its tag: the body is the first group. */
function element(tag: string, flags = ""): RegExp {
  return new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, flags);
}

/** Read a text as the document escaped it. */
export function unescapeXml(text: string): string {
  return text.replace(REFERENCE, (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (name !== undefined) return ENTITIES.get(name) ?? whole;

    const codePoint = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);

    return codePoint > LAST_CODE_POINT ? whole : String.fromCodePoint(codePoint);
  });
}

/** Write a text into a document. */
export function escapeXml(text: string): string {
  return text.replace(ESCAPED, (character) => ESCAPES[character] ?? character);
}

/** The text inside the first element of a tag, unescaped; `undefined` where the document holds none. */
function textOf(xml: string, tag: string): string | undefined {
  const match = element(tag).exec(xml);
  if (match === null) return undefined;

  return unescapeXml(match[1] ?? "");
}

/** The body of every element of a tag, in order, as written. */
function eachOf(xml: string, tag: string): string[] {
  return Array.from(xml.matchAll(element(tag, "g")), (match) => match[1] ?? "");
}

/** How many elements of a tag open in a document, closed, cut, or empty in their opening tag alike: one more than `eachOf` finds whole is an element the document was cut inside, or one that holds nothing. */
function openingsOf(xml: string, tag: string): number {
  return Array.from(xml.matchAll(new RegExp(`<${tag}(?:[\\s/][^>]*)?>`, "g"))).length;
}

/**
 * Refuse a document that does not end as its kind ends. The bucket may answer 200 with a body that is no whole document, which read as one would list nothing and say the listing is done.
 *
 * @throws {Error} the document is not whole
 */
function requireWhole(xml: string, kind: keyof typeof DOCUMENT_ROOTS): void {
  const root = DOCUMENT_ROOTS[kind];
  const whole = xml.trimEnd().endsWith(`</${root}>`) || new RegExp(`<${root}(?:\\s[^>]*)?/>\\s*$`).test(xml);
  if (!whole) throw new Error(`the bucket's answer is no whole ${kind} document`);
}

/**
 * Read one page of a listing: `ListObjectsV2`.
 *
 * @returns each `Contents` as an entry, each `CommonPrefixes` as a folder, and `NextContinuationToken` as `next` where `IsTruncated` is true
 * @throws {Error} the document is not whole, an entry is not whole, an object lacks its key, its size, or its etag, a folder lacks its prefix, `KeyCount` is written empty or disagrees with the entries,
 *   `IsTruncated` reads neither `true` nor `false`, or the page is truncated and names no token
 */
export function readListing(xml: string): Listing {
  requireWhole(xml, "listing");
  const contents = eachOf(xml, "Contents");
  const commons = eachOf(xml, "CommonPrefixes");
  // An entry the document was cut inside would read as none: the listing would end short, and a removal would forget a folder that still holds files.
  if (openingsOf(xml, "Contents") !== contents.length || openingsOf(xml, "CommonPrefixes") !== commons.length) {
    throw new Error("the listing holds an entry that is not whole");
  }

  const entries = contents.map((entry): ListedEntry => {
    const key = textOf(entry, "Key");
    const size = textOf(entry, "Size") ?? "";
    const etag = textOf(entry, "ETag");
    if (key === undefined || !DIGITS.test(size) || !Number.isSafeInteger(Number(size)) || etag === undefined)
      throw new Error("the listing holds an object with no key, no size, or no etag");

    return { key, size: Number(size), etag };
  });
  const folders = commons.map((common) => {
    const prefix = textOf(common, "Prefix");
    if (prefix === undefined) throw new Error("the listing holds a folder with no prefix");

    return prefix;
  });
  // A count left out is tolerated; one written empty, in either spelling, is not.
  const count = textOf(xml, "KeyCount");
  const counted = count === undefined ? openingsOf(xml, "KeyCount") === 0 : DIGITS.test(count) && Number(count) === entries.length + folders.length;
  if (!counted) throw new Error("the listing's count is not a number, or disagrees with its entries");

  // A truncation left unclosed would read as none, and a removal would stop at that page with files left.
  const truncated = textOf(xml, "IsTruncated");
  if (truncated !== "true" && truncated !== "false") throw new Error("the listing does not say whether it is truncated");

  const next = textOf(xml, "NextContinuationToken");
  if (truncated === "false") return { entries, folders, next: undefined };

  if (next === undefined) throw new Error("the listing is truncated and names no continuation token");

  return { entries, folders, next };
}

/**
 * Read what a batch removal answered: each key it did not remove, with the bucket's code and message. An answer asked for quietly names nothing else.
 *
 * @throws {Error} the document is not whole, or an error entry is not whole
 */
export function readRemovalErrors(xml: string): RemovalError[] {
  requireWhole(xml, "removal");
  // An error entry the document was cut inside, or one closed in its opening tag, would read as no key kept, and a removal would report files gone that the bucket kept.
  const errors = eachOf(xml, "Error");
  if (openingsOf(xml, "Error") !== errors.length) throw new Error("the removal answer holds an error entry that is not whole");

  return errors.map((error) => ({ key: textOf(error, "Key") ?? "", code: textOf(error, "Code") ?? "", message: textOf(error, "Message") ?? "" }));
}

/** Read what an error answer names. A body that is no such document names nothing, and the caller still has the status. */
export function readError(xml: string): ErrorBody {
  return { code: textOf(xml, "Code") ?? "", message: textOf(xml, "Message") ?? "" };
}
