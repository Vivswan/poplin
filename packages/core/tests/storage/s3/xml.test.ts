// The reader of the bucket's XML, on the shapes AWS and MinIO document: without this a tag written another way than the reader expects would list no file, or read a removal's failure as success.

import { describe, expect, test } from "bun:test";

import { escapeXml, readError, readListing, readRemovalErrors, unescapeXml } from "../../../src/storage/s3/xml";

/** A page of `ListObjectsV2` as AWS's reference shows one, typed by hand: two objects, one folder, truncated with a token; the etags quoted with entities, a key URL-encoded as `encoding-type=url` writes it. */
const AWS_PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Name>example-bucket</Name>
  <Prefix>photos/2026/</Prefix>
  <KeyCount>3</KeyCount>
  <MaxKeys>3</MaxKeys>
  <Delimiter>/</Delimiter>
  <EncodingType>url</EncodingType>
  <IsTruncated>true</IsTruncated>
  <NextContinuationToken>1ueGcxLPRx1Tr/XYExHnhbYLgveDs2J/wm36Hy4vbOwM=</NextContinuationToken>
  <Contents>
    <Key>photos/2026/a+b%26c.jpg</Key>
    <LastModified>2026-01-02T03:04:05.000Z</LastModified>
    <ETag>&quot;fba9dede5f27731c9771645a39863328&quot;</ETag>
    <ChecksumAlgorithm>SHA256</ChecksumAlgorithm>
    <Size>434234</Size>
    <StorageClass>STANDARD</StorageClass>
  </Contents>
  <Contents>
    <Key>photos/2026/index.html</Key>
    <LastModified>2026-01-02T03:04:05.000Z</LastModified>
    <ETag>&quot;d41d8cd98f00b204e9800998ecf8427e&quot;</ETag>
    <Size>0</Size>
    <Owner><ID>example-owner-id</ID><DisplayName>octocat</DisplayName></Owner>
    <StorageClass>STANDARD</StorageClass>
  </Contents>
  <CommonPrefixes>
    <Prefix>photos/2026/january/</Prefix>
  </CommonPrefixes>
</ListBucketResult>`;

/** The last page of a listing as MinIO writes one: a single line, no token, no folders; joined here from its parts so the line stays one. */
const MINIO_LAST_PAGE = [
  '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">',
  "<Name>example-bucket</Name><Prefix></Prefix><KeyCount>1</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>",
  "<Contents><Key>site/v1/index.html</Key><LastModified>2026-01-02T03:04:05.000Z</LastModified><ETag>&#34;9a0364b9e99bb480dd25e1f0284c8555&#34;</ETag><Size>11</Size>",
  "<Owner><ID>minio</ID><DisplayName>minio</DisplayName></Owner><StorageClass>STANDARD</StorageClass></Contents></ListBucketResult>",
].join("");

/** What a batch removal answers outside `Quiet` mode, as AWS's reference shows it: one key removed, one kept. */
const AWS_DELETE_RESULT = `<?xml version="1.0" encoding="UTF-8"?>
<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Deleted><Key>sample1.txt</Key></Deleted>
  <Error>
    <Key>sample2.txt</Key>
    <Code>AccessDenied</Code>
    <Message>Access Denied &amp; logged</Message>
  </Error>
</DeleteResult>`;

/** An error answer as AWS's reference shows one, its message carrying entities and a character reference. */
const AWS_ERROR = `<?xml version="1.0" encoding="UTF-8"?>
<Error>
  <Code>NoSuchKey</Code>
  <Message>The resource you requested does not exist: &lt;key&gt; isn&#x27;t there</Message>
  <Resource>/example-bucket/missing.html</Resource>
  <RequestId>4442587FB7D0A2F9</RequestId>
</Error>`;

describe("readListing", () => {
  // Drift: the page shapes are AWS's and MinIO's documented ones; a tag written one of their ways that the reader missed would list no file, or page forever.
  test("AWS's page: each object with its key as written, its size, and its etag still quoted, each folder, and the token of the next page", () => {
    expect(readListing(AWS_PAGE)).toEqual({
      entries: [
        { key: "photos/2026/a+b%26c.jpg", size: 434234, etag: '"fba9dede5f27731c9771645a39863328"' },
        { key: "photos/2026/index.html", size: 0, etag: '"d41d8cd98f00b204e9800998ecf8427e"' },
      ],
      folders: ["photos/2026/january/"],
      next: "1ueGcxLPRx1Tr/XYExHnhbYLgveDs2J/wm36Hy4vbOwM=",
    });
  });

  test("MinIO's last page: one line, a numeric reference for the quotes, no folder, and no next page", () => {
    expect(readListing(MINIO_LAST_PAGE)).toEqual({
      entries: [{ key: "site/v1/index.html", size: 11, etag: '"9a0364b9e99bb480dd25e1f0284c8555"' }],
      folders: [],
      next: undefined,
    });
  });

  // Drift: a page that says it is truncated and names no token, one whose truncation is left unclosed or unsaid, or a document cut short, would end a removal with files left, silently; an object with no size would count as none.
  test.each([
    ["a truncated page with no token", AWS_PAGE.replace(/<NextContinuationToken>.*<\/NextContinuationToken>/, "")],
    ["a truncation left unclosed", AWS_PAGE.replace("</IsTruncated>", "")],
    ["no word on truncation", AWS_PAGE.replace("<IsTruncated>true</IsTruncated>", "")],
    ["a document cut short", MINIO_LAST_PAGE.slice(0, MINIO_LAST_PAGE.indexOf("<Size>"))],
    [
      "a document cut inside an entry and closed after, its count left out",
      `${MINIO_LAST_PAGE.slice(0, MINIO_LAST_PAGE.indexOf("<Size>")).replace("<KeyCount>1</KeyCount>", "")}</ListBucketResult>`,
    ],
    [
      "an entry empty in its opening tag, its count left out",
      AWS_PAGE.replace(/<Contents>[\s\S]*?<\/Contents>/, "<Contents/>").replace("<KeyCount>3</KeyCount>", ""),
    ],
    ["a count that disagrees with the entries", AWS_PAGE.replace("<KeyCount>3</KeyCount>", "<KeyCount>4</KeyCount>")],
    ["an empty count on an empty listing", "<ListBucketResult><IsTruncated>false</IsTruncated><KeyCount></KeyCount></ListBucketResult>"],
    ["an empty count closed in its opening tag", "<ListBucketResult><IsTruncated>false</IsTruncated><KeyCount/></ListBucketResult>"],
    ["an object with no size", MINIO_LAST_PAGE.replace("<Size>11</Size>", "")],
    ["an object with no etag", MINIO_LAST_PAGE.replace(/<ETag>.*<\/ETag>/, "")],
  ])("%s is refused", (_name, xml) => {
    expect(() => readListing(xml)).toThrow();
  });
});

describe("readRemovalErrors and readError", () => {
  // Drift: a removal's answer is 200 whether or not the bucket kept a key. A reader that lost an Error entry would report files removed that stay;
  // one that refused the root written as one empty element, which some buckets answer a quiet removal with, would fail a removal that succeeded.
  test("the keys a removal kept come with their code and message, the removed ones not at all, an empty-element root is whole, a cut answer is refused, and an error names its code and message with the entities read back", () => {
    expect([
      readRemovalErrors(AWS_DELETE_RESULT),
      readRemovalErrors('<?xml version="1.0" encoding="UTF-8"?><DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>'),
      readError(AWS_ERROR),
    ]).toEqual([
      [{ key: "sample2.txt", code: "AccessDenied", message: "Access Denied & logged" }],
      [],
      { code: "NoSuchKey", message: "The resource you requested does not exist: <key> isn't there" },
    ]);
    expect(() => readRemovalErrors(AWS_DELETE_RESULT.slice(0, AWS_DELETE_RESULT.indexOf("<Error>")))).toThrow("no whole removal document");
  });

  // Drift: a kept key whose error entry is cut, or closed in its opening tag, would read as none kept, and the sweep would never see those files again.
  test.each([
    ["an error entry left unclosed", "<DeleteResult><Error><Code>AccessDenied</Code></DeleteResult>"],
    ["an error entry closed in its opening tag", "<DeleteResult><Error/></DeleteResult>"],
    ["an error entry closed in its opening tag after a space", "<DeleteResult><Error /></DeleteResult>"],
  ])("%s is refused", (_name, xml) => {
    expect(() => readRemovalErrors(xml)).toThrow("an error entry that is not whole");
  });

  // Drift: a key with an entity's character goes into a removal's document; one escaped another way than the bucket reads would remove another key, or none.
  // A parser folds a line end as written to a line feed, so a key's carriage return goes as a reference or the bucket removes another key.
  test("escaping writes the five entities and a reference for each line end, and nothing else, and reading them back gives the text", () => {
    const text = `a&b<c>d"e'f/g h\ri\nj\r\nk\tl`;

    expect([escapeXml(text), unescapeXml(escapeXml(text)), unescapeXml("&#65;&#x42;&unknown;&toString;")]).toEqual([
      "a&amp;b&lt;c&gt;d&quot;e&apos;f/g h&#13;i&#10;j&#13;&#10;k\tl",
      text,
      "AB&unknown;&toString;",
    ]);
  });
});
