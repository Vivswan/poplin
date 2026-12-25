// The bucket of the person's own as the Worker is told of it and as a person names it: the variable and the secret read back, and each answer of the options held to its rule.
// Without these a value the install writes could be one the Worker refuses, a folder could be left open to the whole bucket, or a key's secret could be asked for on the line.

import { describe, expect, test } from "bun:test";
import { bucketText } from "@poplin/app/src/console/settings/storage-fact";
import type { Read } from "@poplin/core/src/install/installer";
import {
  keyQuestion,
  readGivenKey,
  readStorageAnswer,
  readStorageBinding,
  readStorageKey,
  type StorageKey,
  storageKeyText,
  storageValue,
  wholeKeyQuestion,
} from "../../../../../src/shared/install/pieces/bucket/own-bucket";

/** The one line an endpoint at the installing machine is answered with. */
const LOCAL_LINE = "--endpoint names this machine, which the Worker cannot reach: name the endpoint by a hostname the internet resolves";

/** The one line a folder name the install refuses is answered with. */
const PREFIX_LINE = "--prefix takes a folder name of letters, digits, dots, dashes, underscores, and slashes, of 512 bytes at most: the install writes only under it, so a shared bucket's other data stays apart";

/** A bucket as a person names it, whole. */
const NAMED = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/" } as const;

/** The options that name it, by the name without the dashes. */
const S3 = [
  ["storage", "s3"],
  ["bucket", "my-bucket"],
  ["endpoint", "https://s3.example.com"],
  ["region", "us-east-1"],
] as const;

/** A key, made up. */
const KEY: StorageKey = { id: "AKIAEXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };

/** Read the options a test wrote by hand. */
function answerOf(flags: readonly (readonly [string, string | true])[], env: Readonly<Record<string, string>> = {}): ReturnType<typeof readStorageAnswer> {
  return readStorageAnswer({ flags: new Map(flags), env, work: "install" });
}

/** What a question's answer comes to, in one word, with the question it opens next. */
function cameTo(read: Read<string>): string {
  if (read.ok) return `done ${read.where}`;

  return read.why === "refused" ? `refused: ${read.refused}` : `asks ${read.open.map((question) => question.key).join(", ")}`;
}

describe("the Worker's variable and secret", () => {
  // Drift: the variable is written by the install and read by the Worker, two files apart. A value one writes and the other refuses leaves a Worker that cannot start, with no test between them.
  test("the value the install writes is the value the Worker reads, and its secret reads back from its text", () => {
    const value = storageValue(NAMED, true);

    const spelled = ["HTTPS://S3.Example.com", "https://s3.example.com:443", "https://s3.example.com/"].map((endpoint) => readStorageBinding({ ...value, endpoint }));

    expect([readStorageBinding(value), ...spelled, readStorageKey(storageKeyText(KEY)), bucketText(value)]).toEqual([
      { ok: true, value: { ...NAMED, direct_uploads: true } },
      { ok: true, value: { ...NAMED, direct_uploads: true } },
      { ok: true, value: { ...NAMED, direct_uploads: true } },
      { ok: true, value: { ...NAMED, direct_uploads: true } },
      KEY,
      "my-bucket at s3.example.com, under poplin/",
    ]);
  });

  // Drift: the variable is text anybody who may write the Worker can set. One refused by the key that is wrong, and never by a value, is what the Worker shows.
  test.each([
    ["no variable", undefined, "absent"],
    ["text", "my-bucket", "bad-shape"],
    ["a key too many", { ...NAMED, direct_uploads: false, extra: 1 }, "bad-shape"],
    ["an endpoint with a path", { ...NAMED, direct_uploads: false, endpoint: "https://s3.example.com/v1" }, "bad-endpoint"],
    ["an endpoint with two slashes at its end", { ...NAMED, direct_uploads: false, endpoint: "https://s3.example.com//" }, "bad-endpoint"],
    ["an endpoint that is an IP address, which the Worker cannot reach", { ...NAMED, direct_uploads: false, endpoint: "https://203.0.113.5" }, "bad-endpoint"],
    ["an endpoint at the installing machine, which the Worker cannot reach", { ...NAMED, direct_uploads: false, endpoint: "http://localhost:9000" }, "bad-endpoint"],
    ["a prefix with no slash at its end", { ...NAMED, direct_uploads: false, prefix: "poplin" }, "bad-prefix"],
    ["a prefix of nothing", { ...NAMED, direct_uploads: false, prefix: "" }, "bad-prefix"],
    ["a prefix with a dot segment", { ...NAMED, direct_uploads: false, prefix: "../poplin/" }, "bad-prefix"],
    ["a prefix with a blank, which no command names as one word", { ...NAMED, direct_uploads: false, prefix: "team notes/" }, "bad-prefix"],
    ["a bucket name in capitals", { ...NAMED, direct_uploads: false, bucket: "My-Bucket" }, "bad-bucket"],
    ["an addressing that is neither", { ...NAMED, direct_uploads: false, addressing: "virtual" }, "bad-addressing"],
    ["a switch that is text", { ...NAMED, direct_uploads: "yes" }, "bad-direct_uploads"],
  ])("refuses %s by its key alone", (_name, binding, refusal) => {
    expect<unknown>(readStorageBinding(binding)).toEqual({ ok: false, refusal });
  });

  test.each([
    ["no secret", undefined],
    ["text that is no JSON", "AKIAEXAMPLE"],
    ["JSON with a key too many", JSON.stringify({ ...KEY, bucket: "my-bucket" })],
    ["a secret with a space", JSON.stringify({ id: KEY.id, secret: "two words" })],
  ])("reads %s as no key", (_name, raw) => {
    expect(readStorageKey(raw)).toBeUndefined();
  });
});

describe("the options", () => {
  // Drift: a repair and a removal read the bucket from the Worker; storage options left in their environment refused them, or named a bucket the Worker does not bind.
  test("reads the storage options for an install alone: a repair's and a removal's line with them, or with their variables, is the bucket poplin makes", () => {
    const flags: readonly (readonly [string, string])[] = [["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"], ["region", "us-east-1"]];
    const env = { POPLIN_STORAGE: "s3", POPLIN_BUCKET: "my-bucket", POPLIN_ENDPOINT: "https://s3.example.com", POPLIN_REGION: "us-east-1" };

    const installs = answerOf(flags);

    expect([readStorageAnswer({ flags: new Map(flags), env: {}, work: "repair" }), readStorageAnswer({ flags: new Map(), env, work: "remove" }), "kind" in installs ? installs.kind : installs]).toEqual([{ kind: "r2" }, { kind: "r2" }, "s3"]);
  });


  // Drift: each answer is read once, here. A default that moved, a prefix left without its slash, or a variable taken over its option would reach the Worker's variable.
  test.each([
    ["a bucket of the person's own, by its options, with the defaults", S3, {}, { kind: "s3", bucket: NAMED }],
    ["the same by its variables", [], { POPLIN_STORAGE: "s3", POPLIN_BUCKET: "my-bucket", POPLIN_ENDPOINT: "https://s3.example.com", POPLIN_REGION: "us-east-1" }, { kind: "s3", bucket: NAMED }],
    ["an option over its variable", [...S3, ["prefix", "sites"]], { POPLIN_PREFIX: "other" }, { kind: "s3", bucket: { ...NAMED, prefix: "sites/" } }],
    ["a prefix with its slash", [...S3, ["prefix", "sites/poplin/"]], {}, { kind: "s3", bucket: { ...NAMED, prefix: "sites/poplin/" } }],
    [
      "an endpoint with a slash at its end, and a region in capitals",
      [["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com:9000/"], ["region", "US-EAST-1"]],
      {},
      { kind: "s3", bucket: { ...NAMED, endpoint: "https://s3.example.com:9000" } },
    ],
    ["host addressing", [...S3, ["addressing", "host"]], {}, { kind: "s3", bucket: { ...NAMED, addressing: "host" } }],
    ["an endpoint in capitals, as the parser spells its origin", [...S3.slice(0, 2), ["endpoint", "HTTPS://S3.Example.com"], S3[3]], {}, { kind: "s3", bucket: NAMED }],
    ["an endpoint naming the scheme's own port, which the parser leaves out", [...S3.slice(0, 2), ["endpoint", "https://s3.example.com:443"], S3[3]], {}, { kind: "s3", bucket: NAMED }],
    ["an http endpoint naming its own port", [...S3.slice(0, 2), ["endpoint", "http://s3.example.com:80/"], S3[3]], {}, { kind: "s3", bucket: { ...NAMED, endpoint: "http://s3.example.com" } }],
    ["a prefix that takes its whole share of a key, 512 bytes", [...S3, ["prefix", `${"p".repeat(511)}/`]], {}, { kind: "s3", bucket: { ...NAMED, prefix: `${"p".repeat(511)}/` } }],
    ["a variable set to nothing as none given", [...S3], { POPLIN_PREFIX: "" }, { kind: "s3", bucket: NAMED }],
  ] as const)("reads %s", (_name, flags, env, answer) => {
    expect(answerOf(flags, env)).toEqual(answer);
  });


  test.each([
    ["a storage that is neither", [["storage", "local"]], {}, "--storage takes r2 or s3"],
    ["a bucket with no storage", [["bucket", "my-bucket"]], {}, "--bucket needs --storage s3"],
    ["a bucket variable with the bucket the install makes", [["storage", "r2"]], { POPLIN_BUCKET: "my-bucket" }, "POPLIN_BUCKET needs --storage s3"],
    ["s3 with nothing named", [["storage", "s3"]], {}, "--storage s3 needs --bucket <name>, --endpoint <url>, --region <name> (or POPLIN_BUCKET, POPLIN_ENDPOINT, POPLIN_REGION)"],
    ["s3 with the region missing", [["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"]], {}, "--storage s3 needs --region <name> (or POPLIN_REGION)"],
    ["a bucket name with a capital", [...S3.slice(0, 1), ["bucket", "My-Bucket"], ...S3.slice(2)], {}, "--bucket takes a bucket name: 3 to 63 lowercase letters, digits, dots, and hyphens"],
    ["an endpoint with a path", [...S3.slice(0, 2), ["endpoint", "https://s3.example.com/v1"], S3[3]], {}, "--endpoint takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path"],
    ["an endpoint with a login", [...S3.slice(0, 2), ["endpoint", "https://octocat:hush@s3.example.com"], S3[3]], {}, "--endpoint takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path"],
    ["an endpoint with two slashes at its end, a path", [...S3.slice(0, 2), ["endpoint", "https://s3.example.com//"], S3[3]], {}, "--endpoint takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path"],
    ["an endpoint of another scheme", [...S3.slice(0, 2), ["endpoint", "s3://my-bucket"], S3[3]], {}, "--endpoint takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path"],
    ["a region with a space", [...S3.slice(0, 3), ["region", "us east"]], {}, "--region takes a region name, such as us-east-1"],
    ["a region that is an option, which a line named next would read as one", [...S3.slice(0, 3), ["region", "--help"]], {}, "--region takes a region name, such as us-east-1"],
    ["an addressing that is neither", [...S3, ["addressing", "virtual"]], {}, "--addressing takes path or host"],
    ["a prefix of nothing", [...S3, ["prefix", ""]], {}, PREFIX_LINE],
    ["an endpoint that is an IP address", [...S3.slice(0, 2), ["endpoint", "https://203.0.113.5"], S3[3]], {}, "--endpoint names an IP address, which the Worker cannot reach: name the endpoint by its hostname"],
    ["an endpoint that is an IPv6 address", [...S3.slice(0, 2), ["endpoint", "https://[2001:db8::1]:9000"], S3[3]], {}, "--endpoint names an IP address, which the Worker cannot reach: name the endpoint by its hostname"],
    ["an endpoint at localhost, which answers on the installing machine alone", [...S3.slice(0, 2), ["endpoint", "http://localhost:9000"], S3[3]], {}, LOCAL_LINE],
    ["an endpoint under localhost", [...S3.slice(0, 2), ["endpoint", "https://s3.localhost"], S3[3]], {}, LOCAL_LINE],
    ["an endpoint of one label, which no Worker resolves", [...S3.slice(0, 2), ["endpoint", "https://s3"], S3[3]], {}, "--endpoint takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path"],
    ["a bucket name with two dots together", [...S3.slice(0, 1), ["bucket", "my..bucket"], ...S3.slice(2)], {}, "--bucket takes a bucket name: 3 to 63 lowercase letters, digits, dots, and hyphens"],
    ["a bucket name in the form of an IP address", [...S3.slice(0, 1), ["bucket", "192.168.1.1"], ...S3.slice(2)], {}, "--bucket takes a bucket name: 3 to 63 lowercase letters, digits, dots, and hyphens"],
    ["a prefix that is a slash", [...S3, ["prefix", "/"]], {}, PREFIX_LINE],
    ["a prefix with a dot segment", [...S3, ["prefix", "a/../b"]], {}, PREFIX_LINE],
    ["a prefix with a blank, which no command names as one word", [...S3, ["prefix", "team notes/"]], {}, PREFIX_LINE],
    ["a prefix past its share of a key, 513 bytes against the 512 a folder may take", [...S3, ["prefix", `${"p".repeat(512)}/`]], {}, PREFIX_LINE],
  ] as const)("refuses %s in one line", (_name, flags, env, refused) => {
    expect(answerOf(flags, env)).toMatchObject({ refused });
  });

  // Drift: a refusal of the bucket carried every option as typed, a folder with a blank and an endpoint at an IP address among them; the step that named them was refused in turn, or needed quoting;
  // and a bucket option the rules refuse beside `--storage r2` turned the step to `--storage s3`. The refusal keeps each option as its own rule takes it, and the storage the line said where none is taken.
  test.each([
    ["s3 with nothing named", [["storage", "s3"]], { kind: "s3", named: {} }],
    ["s3 with the region missing", [["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://s3.example.com"]], { kind: "s3", named: { bucket: "my-bucket", endpoint: "https://s3.example.com" } }],
    [
      "s3 with the region missing beside options that break their rules",
      [["storage", "s3"], ["bucket", "my-bucket"], ["endpoint", "https://127.0.0.1"], ["addressing", "path"], ["prefix", "team notes/"]],
      { kind: "s3", named: { bucket: "my-bucket", addressing: "path" } },
    ],
    ["a bucket name with a capital", [...S3.slice(0, 1), ["bucket", "My-Bucket"], ...S3.slice(2)], { kind: "s3", named: { endpoint: "https://s3.example.com", region: "us-east-1" } }],
    ["a bucket with no storage", [["bucket", "my-bucket"]], { kind: "s3", named: { bucket: "my-bucket" } }],
    ["a bucket name the rules refuse with the bucket poplin makes", [["storage", "r2"], ["bucket", "UPPER"]], { kind: "r2" }],
    ["a storage that is neither", [["storage", "local"], ["bucket", "my-bucket"]], undefined],
  ] as const)("a refusal of %s keeps the options the rules take, and the storage the line said where none is", (_name, flags, kept) => {
    expect((answerOf(flags, {}) as { readonly kept?: unknown }).kept).toEqual(kept);
  });
});

describe("the key", () => {
  // Drift: a variable with a space in it is refused in a line that never quotes it; a quoted one would print a secret.
  test("refuses a variable with a space in it without quoting it", () => {
    expect([readGivenKey({ POPLIN_STORAGE_KEY_SECRET: "two words" }), readGivenKey({ POPLIN_STORAGE_KEY_SECRET: "" })]).toEqual([{ refused: "POPLIN_STORAGE_KEY_SECRET holds a space or a character a key cannot" }, {}]);
  });

  // Drift: the secret's question is the one the command hides what is typed at. One asked without that mark, or an id asked with it, shows the secret or hides what a person needs to see.
  test("asks the id, then the secret with what is typed hidden, each part by its rule, and names the variables that give what is not given", () => {
    const done = (key: StorageKey): Read<string> => ({ ok: true, where: `${key.id}:${key.secret}` });
    const whole = wholeKeyQuestion(done);
    const asked = whole.answer(` ${KEY.id} `);
    const [secret] = asked.ok || asked.why !== "open" ? [] : asked.open;

    expect([whole.key, whole.ask, whole.give, whole.secret, cameTo(whole.answer(""))]).toEqual(["storage_key", "Storage key id:", "set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET", undefined, "refused: The input is empty"]);
    expect([secret?.key, secret?.ask, secret?.give, secret?.secret]).toEqual(["storage_key_secret", "Storage key secret (hidden):", "set POPLIN_STORAGE_KEY_SECRET", true]);
    expect([cameTo(secret?.answer(KEY.secret) ?? asked), cameTo(secret?.answer("two words") ?? asked)]).toEqual([`done ${KEY.id}:${KEY.secret}`, "refused: The input holds a space or a character a key cannot"]);
  });

  test("asks only for the part the variables left out, and nothing where both were given", () => {
    const done = (key: StorageKey): Read<string> => ({ ok: true, where: `${key.id}:${key.secret}` });
    const secretOnly = keyQuestion({ id: KEY.id }, done);
    const idOnly = keyQuestion({ secret: KEY.secret }, done);

    expect([secretOnly?.key, idOnly?.key, idOnly?.give, keyQuestion(KEY, done)]).toEqual(["storage_key_secret", "storage_key", "set POPLIN_STORAGE_KEY_ID", undefined]);
    expect([cameTo(secretOnly?.answer(KEY.secret) ?? { ok: false, why: "refused", refused: "none" }), cameTo(idOnly?.answer(KEY.id) ?? { ok: false, why: "refused", refused: "none" })]).toEqual([
      `done ${KEY.id}:${KEY.secret}`,
      `done ${KEY.id}:${KEY.secret}`,
    ]);
  });
});
