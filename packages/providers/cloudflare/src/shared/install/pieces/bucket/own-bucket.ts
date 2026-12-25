// A bucket of the person's own, S3-compatible, that an install keeps every site's files in, in place of the bucket the install makes: what the Worker is told of it, and how a person names it.
//
//   STORAGE       a variable of the Worker, JSON: { bucket, endpoint, region, addressing, prefix, direct_uploads }
//   STORAGE_KEY   a secret of the Worker, JSON text: { id, secret }
//
//   endpoint        an origin: a scheme and a host, no path and no slash at its end
//   prefix          a folder, ending in a slash and never empty: the sweep walks under it alone, and a removal names the folders the database records, for a hand to clear; what else the bucket holds stays
//   direct_uploads  whether an upload's files go to the bucket straight rather than through the Worker: on where the install's probe saw the bucket refuse a wrong checksum and a second write of one key, which a direct upload's tickets rely on
//
// The options and the variables a person names the bucket by are the install's alone: a repair and a removal read the Worker's own variable.
// The key's id and secret have no option: a secret on a command line lands in the shell's history. They come from two variables, or two questions.
// Nothing here logs, and no answer carries the secret.

import { isLoopback } from "@poplin/core/src/api/loopback";
import type { Given, OptionRow, Question, Read, VariableOnly } from "@poplin/core/src/install/installer";
import { parseHostname } from "@poplin/core/src/names/hostname";
import { checkFolderPrefix } from "@poplin/core/src/storage/prefixed";
import { byteLength, MAX_KEY_BYTES } from "@poplin/core/src/storage/storage";
import { checkPlace, type S3Place } from "@poplin/core/src/storage/s3/store";
import * as v from "valibot";
import type { Bucket } from "../../key/rights";

/** The two variables the key is read from. */
export const KEY_VARIABLES = { id: "POPLIN_STORAGE_KEY_ID", secret: "POPLIN_STORAGE_KEY_SECRET" } as const;

/** The most bytes a folder's prefix may take of the bytes a key may have: half, so that the probe's key and every site's keys keep their room under it. */
const MOST_PREFIX_BYTES = MAX_KEY_BYTES / 2;

/** What ends a folder's prefix. */
const FOLDER_END = "/";

/** The two places a request can name the bucket in, and the one a person gets when they say neither. */
const ADDRESSING_KINDS = ["path", "host"] as const;

/** What a person gets who says nothing of the addressing and the folder: the bucket named in the path, and poplin's own folder. */
const DEFAULT_BUCKET = { addressing: ADDRESSING_KINDS[0], prefix: "poplin/" } as const;

/** The two places the files can be kept. */
const STORAGES = ["r2", "s3"] as const;

/** A bucket's name as S3 takes it: 3 to 63 lowercase letters, digits, dots, and hyphens, a letter or a digit first and last; no two dots together, and not the form of an IP address. */
const BUCKET = /^(?!\d+(?:\.\d+){3}$)[a-z0-9](?:[a-z0-9-]|\.(?!\.)){1,61}[a-z0-9]$/;

/** The characters a folder's prefix is made of: a command names it as one word with no quoting, so a shell reads it as that word. */
const PREFIX = /^[A-Za-z0-9._/-]+$/;

/** An IP address, which a Worker cannot fetch from: four numbers, or an IPv6 address. */
const IP = v.pipe(v.string(), v.ip());

/** A region's name, such as `us-east-1`, `auto`, or `eu-central-003`: a letter first, so no option of a line passes as one. */
const REGION = /^[a-z][a-z0-9-]{0,31}$/;

/** A part of the key, the id or the secret: visible ASCII with no space, as every provider writes them. */
const KEY_PART = /^[\x21-\x7e]{1,256}$/;

/** The options a bucket is named by, each read with its variable. */
const ANSWERS = {
  storage: { flag: "--storage", variable: "POPLIN_STORAGE" },
  bucket: { flag: "--bucket", variable: "POPLIN_BUCKET" },
  endpoint: { flag: "--endpoint", variable: "POPLIN_ENDPOINT" },
  region: { flag: "--region", variable: "POPLIN_REGION" },
  addressing: { flag: "--addressing", variable: "POPLIN_ADDRESSING" },
  prefix: { flag: "--prefix", variable: "POPLIN_PREFIX" },
} as const;

/** The options of the bucket, as the command's parser reads them and its help prints them. The key has none: its two variables are named beside the first. */
export const STORAGE_OPTIONS: readonly OptionRow[] = [
  { ...ANSWERS.storage, value: "<r2|s3>", about: `Where the files are kept: r2, a bucket the install makes, or s3, a bucket of your own, whose key ${KEY_VARIABLES.id} and ${KEY_VARIABLES.secret} hold or a question asks`, work: "install" },
  { ...ANSWERS.bucket, value: "<name>", about: "The bucket of your own (--storage s3)", work: "install" },
  { ...ANSWERS.endpoint, value: "<url>", about: "Its S3 endpoint, such as https://s3.us-east-1.amazonaws.com", work: "install" },
  { ...ANSWERS.region, value: "<name>", about: "Its region, such as us-east-1", work: "install" },
  { ...ANSWERS.addressing, value: "<path|host>", about: "How a request names the bucket: in the path, or as the host", work: "install" },
  { ...ANSWERS.prefix, value: "<folder>", about: "The folder of the bucket the files go under", work: "install" },
];

/** The options a person may reach for to give the key, which no command takes. */
const KEY_FLAGS = { id: "--storage-key-id", secret: "--storage-key-secret" } as const;

/** What to set instead of a key option, and why the secret's has none. */
const KEY_FIX = { set: `Fix: set ${KEY_VARIABLES.id} and ${KEY_VARIABLES.secret}`, why: "a secret on the line lands in the shell's history" } as const;

/** The key options with their lines: an install asks for what the variables lack, and a repair takes both together, for a new key. */
export const KEY_OPTIONS: readonly VariableOnly[] = [
  { flag: KEY_FLAGS.id, work: "install", fix: `${KEY_FIX.set}, or answer the questions` },
  { flag: KEY_FLAGS.secret, work: "install", fix: `${KEY_FIX.set}, or answer the questions: ${KEY_FIX.why}` },
  { flag: KEY_FLAGS.id, work: "repair", fix: `${KEY_FIX.set} together, for a new key` },
  { flag: KEY_FLAGS.secret, work: "repair", fix: `${KEY_FIX.set} together, for a new key: ${KEY_FIX.why}` },
];

/** What a line of the run says of an answer it refuses. */
const WORDS = {
  storage: `${ANSWERS.storage.flag} takes r2 or s3`,
  bucket: `${ANSWERS.bucket.flag} takes a bucket name: 3 to 63 lowercase letters, digits, dots, and hyphens`,
  endpoint: `${ANSWERS.endpoint.flag} takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path`,
  region: `${ANSWERS.region.flag} takes a region name, such as us-east-1`,
  addressing: `${ANSWERS.addressing.flag} takes path or host`,
  prefix: `${ANSWERS.prefix.flag} takes a folder name of letters, digits, dots, dashes, underscores, and slashes, of 512 bytes at most: the install writes only under it, so a shared bucket's other data stays apart`,
  ip: `${ANSWERS.endpoint.flag} names an IP address, which the Worker cannot reach: name the endpoint by its hostname`,
  local: `${ANSWERS.endpoint.flag} names this machine, which the Worker cannot reach: name the endpoint by a hostname the internet resolves`,
  place: `${ANSWERS.bucket.flag}, ${ANSWERS.endpoint.flag}, and ${ANSWERS.addressing.flag} make no address together`,
  needsS3: `needs ${ANSWERS.storage.flag} s3`,
  missing: `${ANSWERS.storage.flag} s3 needs`,
  empty: "The input is empty",
  badPart: "The input holds a space or a character a key cannot",
  badVariable: "holds a space or a character a key cannot",
} as const;

/** The instruction of a fresh install whose folder holds an object the store cannot read: the folder is somebody's, and another is to be picked. */
export const FOREIGN_FOLDER_WORDS = "holds an object named in a way the install cannot read: pick an empty folder with --prefix";

/** The variable's value: the bucket, where and how it is reached, the folder, and whether uploads go to it straight. */
const OWN_BUCKET = v.strictObject({
  bucket: v.pipe(v.string(), v.regex(BUCKET)),
  endpoint: v.pipe(v.string(), v.check((text) => endpointRefusal(text) === undefined), v.transform(originOf)),
  region: v.pipe(v.string(), v.regex(REGION)),
  addressing: v.picklist(ADDRESSING_KINDS),
  prefix: v.pipe(v.string(), v.check(isPrefix)),
  direct_uploads: v.boolean(),
});

/** The secret as its one text holds it. */
const STORAGE_KEY = v.strictObject({ id: v.pipe(v.string(), v.regex(KEY_PART)), secret: v.pipe(v.string(), v.regex(KEY_PART)) });

/** The secret's one text, read as JSON of that form. */
const STORAGE_KEY_TEXT = v.pipe(v.string(), v.parseJson(), STORAGE_KEY);

/** The value of the `STORAGE` variable, read. */
export type OwnBucket = Readonly<v.InferOutput<typeof OWN_BUCKET>>;

/** The `STORAGE_KEY` secret, read: the key that reaches the bucket. */
export type StorageKey = Readonly<v.InferOutput<typeof STORAGE_KEY>>;

/** A bucket as a person named it: the variable's value but for `direct_uploads`, which the install's probe decides. */
export type NamedBucket = Omit<OwnBucket, "direct_uploads">;

/** The bucket as far as a line named it, each option as its own rule takes it, where the bucket is refused: the line that goes on keeps them. */
export type PartlyBucket = Partial<Readonly<Record<"bucket" | "endpoint" | "region" | "addressing" | "prefix", string>>>;

/** Where the files go, as a line that goes on keeps it: the bucket poplin makes, a bucket of the person's own, or one of their own as far as its rules take what the line named of it. */
export type KeptStorage = StorageAnswer | { readonly kind: "s3"; readonly named: PartlyBucket };

/** A refusal of where the files go, with what the line that goes on keeps of it: the bucket's options its rules take where the line named one, the bucket poplin makes where it named none. */
export interface RefusedBucket extends Refused {
  readonly kept?: KeptStorage;
}

/**
 * Where the files go, as a person said it or as a Worker's bindings say it: the bucket the install makes, with `bound` where a Worker that stands binds it otherwise than the install makes it (by another name, or in a jurisdiction),
 * or a bucket of their own.
 */
export type StorageAnswer = { readonly kind: "r2"; readonly bound?: Bucket } | { readonly kind: "s3"; readonly bucket: NamedBucket };

/** What the two variables of the key hold: each part that is set. */
export interface PartialKey {
  readonly id?: string;
  readonly secret?: string;
}

/** The variable, or why it names no bucket: `absent` for a Worker with no such variable, `bad-shape` for anything but an object of its six keys, `bad-place` for fields that build no address together, else the key whose value is wrong. */
export type ReadStorage = { readonly ok: true; readonly value: OwnBucket } | { readonly ok: false; readonly refusal: "absent" | "bad-shape" | "bad-place" | `bad-${keyof OwnBucket}` };

/** An answer a person gave that is refused, in the one line that says why. */
interface Refused {
  readonly refused: string;
}

/**
 * Whether a text is an origin: a scheme and a host, a port where it has one, and nothing else, in any case, since the parser lowercases both. A slash at its end, a path, or a login before the host makes it
 * another text than its own origin.
 */
function isOrigin(text: string): boolean {
  if (!URL.canParse(text)) return false;

  const url = new URL(text);

  return (url.protocol === "https:" || url.protocol === "http:") && url.origin === text.toLowerCase();
}

/** An origin as the parser spells it, the scheme and the host in lowercase, for a text that is one; any other text as it is, for the refusal to name. */
function originOf(text: string): string {
  return isOrigin(text) ? new URL(text).origin : text;
}

/** Whether a host is an IP address; a URL keeps an IPv6 address in brackets, which are no part of it. */
function isIpHost(hostname: string): boolean {
  return v.safeParse(IP, hostname.replace(/^\[|\]$/g, "")).success;
}

/** Whether a host names the machine itself: the loopback names a URL writes, and any name under `localhost`, which no Worker's fetch reaches. */
function isLocalHost(hostname: string): boolean {
  return isLoopback(hostname) || hostname.endsWith(".localhost");
}

/**
 * Why a text is no endpoint the Worker can reach: no origin, or a host that is no hostname of the internet; an IP address, which a Worker's fetch refuses; or a name of the installing machine, which it never reaches.
 *
 * @returns the refusal, which the line's reader words and the variable's schema refuses on; `undefined` for an endpoint the Worker can reach
 */
function endpointRefusal(text: string): "endpoint" | "ip" | "local" | undefined {
  if (!isOrigin(text)) return "endpoint";

  const { hostname } = new URL(text);
  if (isIpHost(hostname)) return "ip";

  if (isLocalHost(hostname)) return "local";

  return parseHostname(hostname).ok ? undefined : "endpoint";
}

/** Whether a text is a folder's prefix: a key by core's rules with a slash after it, of the plain characters alone, within its share of a key's bytes, and never empty, since the folder is poplin's alone. */
function isPrefix(text: string): boolean {
  if (!PREFIX.test(text) || byteLength(text) > MOST_PREFIX_BYTES) return false;

  try {
    checkFolderPrefix(text);

    return true;
  } catch {
    return false;
  }
}

/**
 * What an install that stands in its folder is told of an object there it cannot read: the folder is its own, so the object goes, named as JSON so that no character of it reads as another on a screen.
 *
 * @param key - the object's key, as the bucket lists it
 */
export function foreignObjectWords(key: string): string {
  return `holds an object named in a way the install cannot read, which it did not write: move or delete it, then rerun this command. The object: ${JSON.stringify(key)}`;
}

/** The bucket as the store addresses it: the four fields of the place, less the folder and the uploads. */
export function placeOf(bucket: NamedBucket): S3Place {
  return { endpoint: bucket.endpoint, bucket: bucket.bucket, region: bucket.region, addressing: bucket.addressing };
}

/** Whether the fields of a place build an address together, by the store's own rule: a name before an IP address under host addressing is no hostname. */
function isPlace(bucket: NamedBucket): boolean {
  try {
    checkPlace(placeOf(bucket));

    return true;
  } catch {
    return false;
  }
}

/** A refusal of one answer, as a read of the options answers it. */
function refusal<Where>(refused: string): Read<Where> {
  return { ok: false, why: "refused", refused };
}

/**
 * Read the `STORAGE` variable.
 *
 * @param binding - the variable as the runtime hands it over, of any type; `undefined` for a Worker with none
 * @returns the bucket, or a refusal the Worker can show that quotes no value; nothing throws
 */
export function readStorageBinding(binding: unknown): ReadStorage {
  if (binding === undefined) return { ok: false, refusal: "absent" };

  const read = v.safeParse(OWN_BUCKET, binding);
  if (read.success) return isPlace(read.output) ? { ok: true, value: read.output } : { ok: false, refusal: "bad-place" };

  const [issue] = read.issues;
  const key = issue?.path?.[0]?.key;

  return { ok: false, refusal: typeof key === "string" && key in OWN_BUCKET.entries ? `bad-${key as keyof OwnBucket}` : "bad-shape" };
}

/**
 * Read the Worker's secret as the key of the bucket.
 *
 * @param raw - the secret as the Worker was handed it, unchecked
 * @returns the key, or `undefined` for a secret that is absent, no text, no JSON, or JSON of any other form
 */
export function readStorageKey(raw: unknown): StorageKey | undefined {
  const read = v.safeParse(STORAGE_KEY_TEXT, raw);

  return read.success ? read.output : undefined;
}

/** Write the key as the text of the Worker's secret, which `readStorageKey` reads. */
export function storageKeyText(key: StorageKey): string {
  return JSON.stringify(key);
}

/**
 * Write the value of the `STORAGE` variable.
 *
 * @param directUploads - what the install's probe decided: whether an upload's files go to the bucket straight, which the bucket earned by refusing a wrong checksum and a second write of one key
 */
export function storageValue(bucket: NamedBucket, directUploads: boolean): OwnBucket {
  return { ...bucket, direct_uploads: directUploads };
}

/** One answer as its option or its variable gave it; `undefined` where neither did, or the variable holds nothing. An option with nothing in it is kept, and refused by its own rule. */
function saidOf(given: Given, answer: (typeof ANSWERS)[keyof typeof ANSWERS]): string | undefined {
  const typed = given.flags.get(answer.flag.slice(2));
  if (typeof typed === "string") return typed.trim();

  const held = given.env[answer.variable]?.trim() ?? "";

  return held === "" ? undefined : held;
}

/** An endpoint as a person typed it, with one slash at its end taken off, the one form of an origin that is read as it was meant, and spelled as the parser spells an origin, in lowercase. */
function endpointOf(typed: string): string {
  return originOf(typed.endsWith(FOLDER_END) ? typed.slice(0, -FOLDER_END.length) : typed);
}

/** A folder as a person typed it, with its slash at the end put on where it was left off. */
function prefixOf(typed: string | undefined): string {
  if (typed === undefined) return DEFAULT_BUCKET.prefix;

  return typed.endsWith(FOLDER_END) ? typed : `${typed}${FOLDER_END}`;
}

/** One option of the bucket as a line gave it: the value as its rule reads it, or the line that refuses it; and whether the line's option or its variable gave it. */
type Field = ({ readonly value: string } | { readonly refused: string }) & { readonly from: "line" | "variable" };

/** Every option of the bucket as the line gave it, by name; `undefined` where it gave none. */
type Fields = Readonly<Record<keyof typeof BUCKET_RULES, Field | undefined>>;

/** The rule of one option of the bucket: its answer, the value as the rule reads what was typed, and why the rule refuses a value, `undefined` for one it takes. */
interface Rule {
  readonly answer: (typeof ANSWERS)[keyof typeof ANSWERS];
  readonly read: (typed: string) => string;
  readonly refusal: (value: string) => string | undefined;
}

/** The bucket's options, each with its one rule, in the order a refusal names them. */
const BUCKET_RULES: Readonly<Record<"bucket" | "endpoint" | "region" | "addressing" | "prefix", Rule>> = {
  bucket: { answer: ANSWERS.bucket, read: (typed) => typed, refusal: (value) => (BUCKET.test(value) ? undefined : WORDS.bucket) },
  endpoint: { answer: ANSWERS.endpoint, read: endpointOf, refusal: (value) => endpointWords(value) },
  region: { answer: ANSWERS.region, read: (typed) => typed.toLowerCase(), refusal: (value) => (REGION.test(value) ? undefined : WORDS.region) },
  addressing: { answer: ANSWERS.addressing, read: (typed) => typed, refusal: (value) => (addressingOf(value) === undefined ? WORDS.addressing : undefined) },
  prefix: { answer: ANSWERS.prefix, read: prefixOf, refusal: (value) => (isPrefix(value) ? undefined : WORDS.prefix) },
};

/** Why an endpoint is refused: not an origin, an IP address, or a local name; `undefined` for one the Worker can reach. */
function endpointWords(origin: string): string | undefined {
  const why = endpointRefusal(origin);

  return why === undefined ? undefined : WORDS[why];
}

/** Each option of the bucket as the line gave it, read once by its rule; `undefined` where the line gave none. */
function fieldsOf(given: Given): Fields {
  const field = (rule: Rule): Field | undefined => {
    const typed = saidOf(given, rule.answer);
    if (typed === undefined) return undefined;

    const from = given.flags.has(rule.answer.flag.slice(2)) ? "line" : "variable";
    const value = rule.read(typed);
    const refused = rule.refusal(value);

    return refused === undefined ? { value, from } : { refused, from };
  };

  return { bucket: field(BUCKET_RULES.bucket), endpoint: field(BUCKET_RULES.endpoint), region: field(BUCKET_RULES.region), addressing: field(BUCKET_RULES.addressing), prefix: field(BUCKET_RULES.prefix) };
}

/** The value of an option its rule takes; `undefined` where the line gave none, or gave one the rule refuses. */
function taken(field: Field | undefined): string | undefined {
  return field !== undefined && "value" in field ? field.value : undefined;
}

/** What a line named of the bucket that the rules take, which a refusal of the bucket carries: an option that breaks its rule stays out, so the line that goes on carries only what a run would take, and never a value that needs quoting. */
function acceptedOf(fields: Fields): PartlyBucket {
  return Object.fromEntries(Object.entries(fields).flatMap(([name, field]) => (taken(field) === undefined ? [] : [[name, taken(field)]])));
}

/** Read the bucket a person named for `--storage s3` off its options as read once: the three that have no default named at once where they are missing, then the first option a rule refuses. */
function namedBucket(fields: Fields): NamedBucket | RefusedBucket {
  const refuse = (refused: string): RefusedBucket => ({ refused, kept: { kind: "s3", named: acceptedOf(fields) } });
  const missing = (["bucket", "endpoint", "region"] as const).filter((name) => fields[name] === undefined);
  if (missing.length > 0) {
    const flags = missing.map((name) => `${ANSWERS[name].flag} ${STORAGE_OPTIONS.find((row) => row.flag === ANSWERS[name].flag)?.value}`).join(", ");

    return refuse(`${WORDS.missing} ${flags} (or ${missing.map((name) => ANSWERS[name].variable).join(", ")})`);
  }

  const wrong = Object.values(fields).find((field) => field !== undefined && "refused" in field);
  if (wrong !== undefined && "refused" in wrong) return refuse(wrong.refused);

  // The addressing was read by its rule; here its word is only given its type.
  const addressing = taken(fields.addressing) ?? DEFAULT_BUCKET.addressing;
  const whole = {
    bucket: taken(fields.bucket) ?? "",
    endpoint: taken(fields.endpoint) ?? "",
    region: taken(fields.region) ?? "",
    addressing: ADDRESSING_KINDS.find((one) => one === addressing) ?? DEFAULT_BUCKET.addressing,
    prefix: taken(fields.prefix) ?? prefixOf(undefined),
  };

  return isPlace(whole) ? whole : refuse(WORDS.place);
}

/** The addressing a person named, the first where none was; `undefined` for a word that is neither. */
function addressingOf(said: string | undefined): (typeof ADDRESSING_KINDS)[number] | undefined {
  return said === undefined ? DEFAULT_BUCKET.addressing : ADDRESSING_KINDS.find((one) => one === said);
}

/**
 * Read where the files go from the options and the variables, once; an option outranks its variable.
 *
 * @returns the bucket the install makes where nothing says otherwise; an answer of the bucket given without `--storage s3`, and any answer that breaks its rule, is refused in one line
 */
export function readStorageAnswer(given: Given): StorageAnswer | RefusedBucket {
  const storage = saidOf(given, ANSWERS.storage) ?? STORAGES[0];
  if (!(STORAGES as readonly string[]).includes(storage)) return { refused: WORDS.storage };

  const fields = fieldsOf(given);
  if (storage === "s3") {
    const bucket = namedBucket(fields);

    return "refused" in bucket ? bucket : { kind: "s3", bucket };
  }

  const stray = (Object.keys(BUCKET_RULES) as (keyof typeof BUCKET_RULES)[]).map((name) => [name, fields[name]] as const).find(([, field]) => field !== undefined);
  if (stray === undefined) return { kind: "r2" };

  const [name, field] = stray;
  const by = field?.from === "line" ? ANSWERS[name].flag : ANSWERS[name].variable;

  // An option of the bucket its rules take names a bucket of the person's own, which the line that goes on carries with the storage it needs; one they refuse leaves the storage as the line said.
  const named = acceptedOf(fields);

  return { refused: `${by} ${WORDS.needsS3}`, kept: Object.keys(named).length > 0 ? { kind: "s3", named } : { kind: "r2" } };
}

/**
 * Read the key from its two variables, once.
 *
 * @returns each part that is set; a part with a space or a character a key cannot hold is refused in one line that quotes nothing of it
 */
export function readGivenKey(env: Given["env"]): PartialKey | Refused {
  const parts: { id?: string; secret?: string } = {};

  for (const part of ["id", "secret"] as const) {
    const held = env[KEY_VARIABLES[part]]?.trim() ?? "";
    if (held === "") continue;

    if (!KEY_PART.test(held)) return { refused: `${KEY_VARIABLES[part]} ${WORDS.badVariable}` };

    parts[part] = held;
  }

  return parts;
}

/** Read one part of the key as a person typed it. */
function keyPart(text: string): { readonly ok: true; readonly value: string } | Refused {
  const typed = text.trim();
  if (typed === "") return { refused: WORDS.empty };

  return KEY_PART.test(typed) ? { ok: true, value: typed } : { refused: WORDS.badPart };
}

/** The question for the key's secret, once its id is known. */
function secretQuestion<Where>(id: string, done: (key: StorageKey) => Read<Where>): Question<Where> {
  return {
    key: "storage_key_secret",
    name: "storage key secret",
    ask: "Storage key secret (hidden):",
    give: `set ${KEY_VARIABLES.secret}`,
    secret: true,
    answer: (text) => {
      const secret = keyPart(text);

      return "refused" in secret ? refusal(secret.refused) : done({ id, secret: secret.value });
    },
  };
}

/** The question for the key's id, whose answer asks the secret where none was given. */
function idQuestion<Where>(secret: string | undefined, done: (key: StorageKey) => Read<Where>): Question<Where> {
  return {
    key: "storage_key",
    name: "storage key",
    ask: "Storage key id:",
    give: secret === undefined ? `set ${KEY_VARIABLES.id} and ${KEY_VARIABLES.secret}` : `set ${KEY_VARIABLES.id}`,
    answer: (text) => {
      const id = keyPart(text);
      if ("refused" in id) return refusal(id.refused);

      return secret === undefined ? { ok: false, why: "open", open: [secretQuestion(id.value, done)] } : done({ id: id.value, secret });
    },
  };
}

/**
 * The one question still open for the key: the id's, whose answer asks the secret where it was not given, or the secret's alone where the id was.
 *
 * @param done - takes the whole key, and answers the place with it
 * @returns the question; `undefined` where both parts were given
 */
export function keyQuestion<Where>(given: PartialKey, done: (key: StorageKey) => Read<Where>): Question<Where> | undefined {
  if (given.id === undefined) return idQuestion(given.secret, done);

  return given.secret === undefined ? secretQuestion(given.id, done) : undefined;
}

/** The question for a key nothing of which was given: the id's, which asks the secret after it. */
export function wholeKeyQuestion<Where>(done: (key: StorageKey) => Read<Where>): Question<Where> {
  return idQuestion(undefined, done);
}
