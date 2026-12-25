// The instance's start on the simulated bindings, with the Worker's secret set.
// Without these the kept key could be read and never reach the instance, or reach a page, an export, or a log line.

import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { sha256Of } from "@poplin/core/src/storage/storage";
import { fakeS3 } from "@poplin/core/tests/storage/support/fake-s3";
import { objectKey } from "@poplin/core/tests/storage/support/storage-contract";
import { OWN_BUCKET_LIMITS } from "../../../src/shared/limits/free-limits";
import { type Outside, startInstance } from "../../../src/shared/worker/start";
import { emptyAccount, KEY_VALUE_START, TOKEN } from "../install/support/fake-install";
import type { Asked } from "../install/support/replies";
import { EXAMPLE_ACCOUNT } from "./support/example-bindings";
import { createWorker } from "../../../src/shared/worker/worker";
import { fakeLibsqlOverD1 } from "./support/fake-libsql-d1";
import { ADMIN, accessHeaders, api, ask, BINDINGS, cloudflareOf, done, instance, OWNER, page, publish, send, tokenOf, type World, world } from "./support/install";

/** A key in the form the reader takes, and nothing like one Cloudflare makes. */
const KEY = "kept-key-of-the-test";

/** The bindings of an install that holds the key. */
const KEYED = { ...BINDINGS, KEPT_KEY: KEY };

/** Every way the Worker's runtime prints a line. */
const PRINTS = ["log", "info", "warn", "error", "debug"] as const;

/** What the dashboard reads, by its path. */
const READS = ["/", "/data/frame", "/data/sites", "/data/activity", "/data/activity/download", "/data/usage", "/data/tokens", "/data/people", "/data/settings", "/data/domain", "/data/no-such-data"];

/** What the API hands out whole, by its path. */
const EXPORTS = ["/api/export/settings", "/api/export/sites", "/api/sites"];

let w: World;

/** A response whole: its status, every header, and its body. */
async function textOf(response: Response): Promise<string> {
  return `${response.status}\n${JSON.stringify([...response.headers])}\n${await response.text()}`;
}

/** One value of a printed line as the log shows it: an error with its message and its stack, which its JSON leaves out. */
function printedOf(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}\n${value.stack}`;

  return typeof value === "string" ? value : JSON.stringify(value);
}

/** What the instance is given, with a Cloudflare that answers every call as an active key and repeats what it was asked. */
function outsideOf(from: World, asked: string[]): Outside {
  return {
    now: () => from.clock.now,
    fetch: from.certs.fetch,
    cloudflare: async (input, init) => {
      const request = new Request(input, init);
      asked.push(`${request.method} ${new URL(request.url).pathname} ${request.headers.get("authorization")}`);

      return Response.json({ success: true, errors: [], messages: [], result: { id: "token-1", status: "active" } });
    },
    latest: { fetch: async () => new Response("Not found\n", { status: 404 }) },
  };
}

beforeEach(async () => {
  await reset();
  w = await world();
});

describe("the kept key of an instance", () => {
  const secrets: readonly { readonly name: string; readonly secret: unknown; readonly has: boolean; readonly asked: readonly string[] }[] = [
    { name: "a secret that is a key", secret: KEY, has: true, asked: [`GET /client/v4/accounts/${EXAMPLE_ACCOUNT}/tokens/verify Bearer ${KEY}`] },
    { name: "no secret", secret: undefined, has: false, asked: [] },
    { name: "a secret with a space in it", secret: "kept key", has: false, asked: [] },
  ];

  // Drift: the secret is read in one place and used in another. A name that differs between them reads as an install with no key, with no error anywhere.
  test.each(secrets)("$name: the instance starts, and its key verifies under the Worker's own account or asks nothing", async ({ secret, has, asked }) => {
    const calls: string[] = [];
    const started = await startInstance({ ...BINDINGS, KEPT_KEY: secret }, outsideOf(w, calls), async () => "a visitor");
    if (!started.ok) throw new Error(`the instance did not start: ${started.failure.kind}`);

    const verified = await started.instance.key.verify();

    expect([started.instance.key.has(), verified.ok, calls]).toEqual([has, has, asked]);
  });

  // Drift: the way to a new key is wired at the start, beside the plug. One built over another account, Worker, or fetch would make a key for an install that is not this one.
  test("an instance with no key is given both with a pasted token: the keys are made in the Worker's own account, written onto this Worker as its secrets, and no word of the answer or the log holds one", async () => {
    const prints = PRINTS.map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const account = emptyAccount();
    const asked: Asked[] = [];
    const started = await startInstance(BINDINGS, { ...outsideOf(w, []), cloudflare: cloudflareOf(account, asked) }, async () => "a visitor");
    if (!started.ok) throw new Error(`the instance did not start: ${started.failure.kind}`);

    const given = await started.instance.key.give(TOKEN);
    const printed = prints.flatMap((print) => print.mock.calls.map((line) => line.map(printedOf).join(" ")));

    for (const print of prints) print.mockRestore();

    const made = ["Key | poplin kept key", "Upload key | poplin upload key"].map((row) => ({ object: row.split(" | ")[0], state: "created", detail: row.split(" | ")[1], part: "rest" }));

    expect<unknown>(given).toEqual({ ok: true, rows: made, steps: [] });
    expect([account.tokens.map((token) => token.name), account.bindings.filter((binding) => binding.type === "secret_text").map((binding) => binding.name)]).toEqual([
      ["poplin kept key", "poplin upload key"],
      ["KEPT_KEY", "UPLOAD_KEY"],
    ]);
    expect(asked.filter((entry) => entry.method !== "GET").map((entry) => `${entry.method} ${entry.path}`)).toEqual([
      `POST /accounts/${EXAMPLE_ACCOUNT}/tokens`,
      `POST /accounts/${EXAMPLE_ACCOUNT}/tokens`,
      `PATCH /accounts/${EXAMPLE_ACCOUNT}/workers/scripts/poplin/settings`,
    ]);
    expect([JSON.stringify(given), ...printed].filter((text) => text.includes(KEY_VALUE_START))).toEqual([]);
  });

  // Drift: nothing answers the key today, and every new page, export, and log line is a new way out for it.
  test("nothing the Worker answers or prints holds the key: the dashboard's page and data, the API's exports, a refused start, and the log", async () => {
    const prints = PRINTS.map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const worker = instance(w);
    const token = await tokenOf(w, "admin");
    // The instance is made on its first request, so every request here carries the secret.
    const session = await accessHeaders(w);
    const bearer = { Authorization: `Bearer ${token}` };
    const answers: Response[] = [];

    for (const path of READS) answers.push(await ask(worker, `${ADMIN}${path}`, { headers: session }, KEYED));

    answers.push(await ask(worker, `${ADMIN}/`, {}, KEYED));
    for (const path of EXPORTS) answers.push(await ask(worker, `${ADMIN}${path}`, { headers: bearer }, KEYED));

    answers.push(await send(worker, `${ADMIN}/data/settings/sign-everyone-out`, {}, session, KEYED));
    answers.push(await ask(instance(w), `${ADMIN}/`, {}, { ...KEYED, ZONE: 7 }));

    const texts = await Promise.all(answers.map(textOf));
    const printed = prints.flatMap((print) => print.mock.calls.map((line) => line.map(printedOf).join(" ")));

    for (const print of prints) print.mockRestore();

    expect(answers.map((answer) => answer.status).filter((status) => status === 200).length).toBeGreaterThan(READS.length / 2);
    expect([...texts, ...printed].filter((text) => text.includes(KEY))).toEqual([]);
  });
});

describe("a schema step that fails at the start", () => {
  // Drift: the database's own error can repeat a stored value, and an unlisted site's id is its link. A line that printed the step's message would put it in the log.
  test("the instance does not start, and the log names the step, the kind of the failure, and of the database's words its fixed ones alone, never what follows them", async () => {
    await reset();
    const stored = "kqzmxpwtlrvn";
    // A step is a batch of several statements; a batch of one is a read of where the schema stands, which goes on answering.
    const failing = new Proxy(BINDINGS.DB, {
      get(target, name) {
        const value: unknown = Reflect.get(target, name);
        if (typeof value !== "function") return value;

        if (name !== "batch") return value.bind(target);

        return async (statements: D1PreparedStatement[]) => (statements.length > 1 ? Promise.reject(new RangeError(`UNIQUE constraint failed: site ${stored}`)) : target.batch(statements));
      },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const started = await startInstance({ ...BINDINGS, DB: failing }, outsideOf(w, []), async () => "a visitor");
    const printed = error.mock.calls.map((line) => line.map(printedOf).join(" "));
    error.mockRestore();

    expect(started).toEqual({ ok: false, failure: { kind: "failed", back: expect.any(Function) } });
    const said = "poplin: step 1 of the database's schema failed and nothing of it was kept (RangeError): UNIQUE constraint failed";

    expect(printed.map((line) => line.split("\n")[0])).toEqual([said, `Error: ${said}`]);
    expect(printed.filter((line) => line.includes(stored) || line.includes("failed: site"))).toEqual([]);
  });
});

describe("the upload key of an instance", () => {
  /** The secret part of the key every case here holds: no answer may carry it. */
  const SECRET = "5".repeat(64);

  /** The upload key as the Worker keeps it, made so long before the clock's time. */
  const keyMade = (agoMs: number): string => JSON.stringify({ id: "0123456789abcdef0123456789abcdef", secret: SECRET, bucket: "poplin-sites", minted_at: w.clock.now - agoMs });

  const ages: readonly { readonly name: string; readonly secret: () => unknown; readonly direct: boolean }[] = [
    { name: "no upload key", secret: () => undefined, direct: false },
    { name: "a secret that is no upload key", secret: () => "kept-key-of-the-test", direct: false },
    { name: "an upload key made one second short of two and a half minutes ago", secret: () => keyMade(149_000), direct: false },
    { name: "an upload key made two and a half minutes ago", secret: () => keyMade(150_000), direct: true },
    { name: "an upload key the clock dates to a moment that is still to come", secret: () => keyMade(-60_000), direct: false },
  ];

  // Drift: the bucket refuses a new key for about two minutes. An install that signed with it at once would hand out tickets the bucket refuses, on the first publish after every install and every repair.
  test.each(ages)("$name: a begun publish is handed tickets $direct for the bucket, and no answer holds the key's secret", async ({ secret, direct }) => {
    const worker = instance(w);
    const token = await tokenOf(w, "admin");
    const file = page("<p>a page</p>");
    const files = [{ path: file.path, size: file.body.byteLength, content_type: file.type, sha256: await sha256Of(file.body) }];
    const calls = api(worker, token, (input, init) => ask(worker, input, init, { ...BINDINGS, UPLOAD_KEY: secret() }));
    const begun = await calls.uploads.$post({ query: {}, json: { name: "report", files } });
    const text = await begun.clone().text();
    const { upload, tickets } = await done<{ upload: { id: string }; tickets: { url: string }[] }>(begun);
    const places = tickets.map((ticket) => (URL.canParse(ticket.url) ? new URL(ticket.url).origin : ticket.url.replace(upload.id, ":upload")));

    expect([places, text.includes(SECRET)]).toEqual([[direct ? `https://${EXAMPLE_ACCOUNT}.r2.cloudflarestorage.com` : "/api/uploads/:upload/file?path=index.html"], false]);
  });
});

describe("an install whose files are in a bucket of the person's own", () => {
  /** The bucket as the install wrote it onto the Worker, with uploads going to it straight. */
  const OWN_BUCKET = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/", direct_uploads: true } as const;

  /** The key as the install wrote it, in the secret. */
  const OWN_KEY = { id: "AKIAEXAMPLE", secret: "example-secret-of-the-bucket-test" } as const;

  /** The bindings of such an install: no bucket of the install's, the variable, and the key. */
  function ownEnv(changes: Partial<Record<"STORAGE" | "STORAGE_KEY", unknown> & { readonly SITES: Parameters<typeof startInstance>[0]["SITES"] }> = {}): Parameters<typeof startInstance>[0] {
    return { ...KEYED, SITES: undefined, STORAGE: OWN_BUCKET, STORAGE_KEY: JSON.stringify(OWN_KEY), ...changes };
  }

  function bucketOf(): ReturnType<typeof fakeS3> {
    return fakeS3({ accessKeyId: OWN_KEY.id, secret: OWN_KEY.secret, region: OWN_BUCKET.region }, OWN_BUCKET.bucket, () => w.clock.now);
  }

  // Drift: the Worker reads the bucket and its key from two variables an install wrote, and reaches the bucket through the outside.
  // A store that read R2's binding, or wrote above the folder, would serve nothing or write into a stranger's data with no line saying why.
  test("the instance starts on the two variables, keeps its files under the folder through the bucket's API, and hands the Settings screen the bucket, the database bound to the install, and the limits that are left", async () => {
    const fake = bucketOf();
    const started = await startInstance(ownEnv(), { ...outsideOf(w, []), bucket: (request) => fake.fetch(request) }, async () => "a visitor");
    if (!started.ok) throw new Error(`the instance did not start: ${started.failure.kind}`);

    const key = objectKey("sites/abc/index.html");
    const bytes = new TextEncoder().encode("<h1>hi</h1>");
    await started.instance.install.store.write(key, { stream: new Blob([bytes]).stream(), size: bytes.byteLength }, { contentType: "text/html" });
    const read = await started.instance.install.store.read(key);
    const text = read.kind === "found" ? await new Response(read.body).text() : read.kind;

    expect([started.instance.storage, started.instance.database, started.instance.freeLimits, [...fake.objects.keys()], text]).toEqual([
      { kind: "own-bucket", bucket: "my-bucket", endpoint: "https://s3.example.com", prefix: "poplin/", direct_uploads: true },
      { kind: "provider-database" },
      OWN_BUCKET_LIMITS,
      ["poplin/sites/abc/index.html"],
      "<h1>hi</h1>",
    ]);
  });

  // Drift: the row's text is made in the console from the fact the Worker hands it; a Worker that handed none would show no row, and the person could not tell which bucket an install writes to.
  // A publish whose files pass through the Worker writes to the bucket through the same entry: a Worker that dropped the bucket's fetch on its way in would reach the runtime's, which the tests' runtime refuses.
  // Where uploads go to the bucket straight, the tickets name the bucket, not the Worker.
  test("the Settings screen names the bucket, the folder, and the way an upload goes, and the database bound to the install; a publish reaches the bucket through the Worker's own entry; the tickets of a direct install name the bucket", async () => {
    const fake = bucketOf();
    const token = await tokenOf(w, "admin");
    const through = instance(w, undefined, undefined, (request) => fake.fetch(request));
    const env = ownEnv({ STORAGE: { ...OWN_BUCKET, direct_uploads: false } });
    await publish(through, token, { name: "notes" }, [page("<h1>notes</h1>")], api(through, token, (input, init) => ask(through, input, init, env)));

    const direct = instance(w, undefined, undefined, (request) => fake.fetch(request));
    const session = await accessHeaders(w);
    const settings = await ask(direct, `${ADMIN}/data/settings`, { headers: session }, ownEnv());
    const body = (await settings.json()) as { readonly storage: { readonly text: string } | null; readonly database: { readonly text: string } | null };
    const calls = api(direct, token, (input, init) => ask(direct, input, init, ownEnv()));
    const file = page("<h1>later</h1>");
    const begun = await done<{ upload: { id: string } }>(await calls.uploads.$post({ query: {}, json: { name: "later", files: [{ path: file.path, size: file.body.byteLength, content_type: file.type, sha256: await sha256Of(file.body) }] } }));
    const tickets = await done<{ tickets: { url: string }[] }>(await calls.uploads[":upload"].tickets.$post({ param: { upload: begun.upload.id }, query: {}, json: { paths: [file.path] } }));

    expect([fake.asked.includes("put"), [...fake.objects.keys()].every((key) => key.startsWith("poplin/")), settings.status, body.storage?.text, body.database?.text, tickets.tickets.map((ticket) => new URL(ticket.url).origin)]).toEqual([
      true,
      true,
      200,
      "my-bucket at s3.example.com, under poplin/, uploads straight to it",
      "the database bound to the install",
      [OWN_BUCKET.endpoint],
    ]);
  });

  /** The variable with uploads going through the Worker, which is how a publish reaches the bucket here. */
  const THROUGH = { ...OWN_BUCKET, direct_uploads: false } as const;

  // Drift: a deployment that changes the bindings alone may reuse the isolate, so an instance built on the first request's bindings would sign with a key the install has replaced, for the life of the isolate.
  // Each part is moved alone, the other two as they were: a print that read the key's id and not its secret kept an instance signing with the old secret for the life of the isolate.
  test.each([
    ["the variable alone", {}, { STORAGE: THROUGH }, OWN_KEY],
    ["the key's id alone", { STORAGE: THROUGH }, { STORAGE: THROUGH, STORAGE_KEY: JSON.stringify({ ...OWN_KEY, id: "AKIAROTATED" }) }, { ...OWN_KEY, id: "AKIAROTATED" }],
    ["the key's secret alone", { STORAGE: THROUGH }, { STORAGE: THROUGH, STORAGE_KEY: JSON.stringify({ ...OWN_KEY, secret: "rotated-secret-of-the-worker-test" }) }, { ...OWN_KEY, secret: "rotated-secret-of-the-worker-test" }],
  ] as const)("an instance started on other storage bindings is dropped once %s moves: the key of the new bindings signs the next request, and the variable shows on the next Settings screen", async (_name, before, after, key) => {
    const fake = fakeS3({ accessKeyId: key.id, secret: key.secret, region: OWN_BUCKET.region }, OWN_BUCKET.bucket, () => w.clock.now);
    const worker = instance(w, undefined, undefined, (request) => fake.fetch(request));
    const session = await accessHeaders(w);
    const first = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv(before));
    const token = await tokenOf(w, "admin");
    const env = ownEnv(after);
    await publish(worker, token, { name: "notes" }, [page("<h1>notes</h1>")], api(worker, token, (input, init) => ask(worker, input, init, env)));
    const second = (await (await ask(worker, `${ADMIN}/data/settings`, { headers: session }, env)).json()) as { readonly storage: { readonly text: string } | null };

    expect([first.status, fake.asked.includes("put"), fake.objects.size > 0, second.storage?.text]).toEqual([200, true, true, "my-bucket at s3.example.com, under poplin/, uploads through the install"]);
  });

  // Drift: the fingerprint an instance is kept by read the variable and the key alone, so a bucket bound beside the variable after the start left the old instance serving, where a new one refuses the two places.
  test("a bucket bound beside the variable after the start is met at the next request: an instance starts anew, and refuses the two places", async () => {
    const fake = bucketOf();
    const worker = instance(w, undefined, undefined, (request) => fake.fetch(request));
    const first = await ask(worker, `${ADMIN}/api/whoami`, {}, ownEnv());
    const second = await ask(worker, `${ADMIN}/api/whoami`, {}, ownEnv({ SITES: BINDINGS.SITES }));

    expect([first.status, second.status, (await second.text()).includes("STORAGE: beside-SITES")]).toEqual([401, 503, true]);
  });

  // Drift: an install writes the variable with the Worker and the key in the settings change after it; the variable without the key is an install that stopped between the two, and either in a shape the install
  // never writes is no install's: each is a Worker that cannot start, and the start says which.
  test.each([
    ["the variable without its key", { STORAGE_KEY: undefined }, { kind: "unset" }],
    ["the variable in a shape the install never writes", { STORAGE: { bucket: 7 } }, { kind: "binding", refused: [{ binding: "STORAGE", refusal: expect.stringMatching(/^bad-/) }] }],
    ["a key in a shape the install never writes", { STORAGE_KEY: "not the key" }, { kind: "binding", refused: [{ binding: "STORAGE_KEY", refusal: "bad-shape" }] }],
    ["the variable beside the bucket poplin made, which says two places for the files", { SITES: BINDINGS.SITES }, { kind: "binding", refused: [{ binding: "STORAGE", refusal: "beside-SITES" }] }],
    ["neither the variable nor a bucket of the install's", { STORAGE: undefined }, { kind: "unset" }],
  ])("%s: the start says so, and nothing of the key is in what it says", async (_name, changes, failure) => {
    const started = await startInstance(ownEnv(changes), outsideOf(w, []), async () => "a visitor");

    expect([started, JSON.stringify(started).includes(OWN_KEY.secret)]).toEqual([{ ok: false, failure }, false]);
  });
});

describe("an install whose records are in a database of the person's own", () => {
  /** The database as the install wrote it onto the Worker. */
  const OWN_DATABASE = { url: "https://my-database-example.turso.io" } as const;

  /** The token as the install wrote it, in the secret: made up, and no secret of anybody's. */
  const OWN_TOKEN = "example-database-token";

  /** The bindings of such an install: no database of the install's, the variable, and the token. */
  function ownEnv(changes: Partial<Record<"DATABASE" | "DATABASE_TOKEN", unknown> & { readonly DB: Parameters<typeof startInstance>[0]["DB"] }> = {}): Parameters<typeof startInstance>[0] {
    return { ...KEYED, DB: undefined, DATABASE: OWN_DATABASE, DATABASE_TOKEN: OWN_TOKEN, ...changes };
  }

  /** The server in the runtime, over the tests' own D1 database, which the Worker's own binding of it never reaches here. */
  function serverOf(token: string = OWN_TOKEN): ReturnType<typeof fakeLibsqlOverD1> {
    return fakeLibsqlOverD1(BINDINGS.DB, token);
  }

  // Drift: the Worker reads the server and its token from two variables an install wrote, and reaches the server through the outside. A driver that read D1's binding, or sent no token, would open nothing, or another database, with no line saying why.
  test("the instance starts on the two variables, brings the server's database to this code's schema and stores its first settings through the server's API, and counts no rows and no bytes of D1, and hands the Settings screen the database", async () => {
    const server = serverOf();
    const started = await startInstance(ownEnv(), { ...outsideOf(w, []), database: (request) => server.fetch(request) }, async () => "a visitor");
    if (!started.ok) throw new Error(`the instance did not start: ${started.failure.kind}`);

    const settings = await started.instance.install.database.readSettings();
    const stepped = server.ran.filter((sql) => sql.startsWith("INSERT INTO schema_steps")).length;

    expect([settings?.users, stepped > 0, server.ran.some((sql) => /insert into "?settings"?\s/i.test(sql)), started.instance.usage.unwrittenRows?.("2026-11-15"), started.instance.usage.databaseBytes?.(), started.instance.database]).toEqual([
      [OWNER],
      true,
      true,
      { read: 0, written: 0 },
      undefined,
      { kind: "own-database", url: OWN_DATABASE.url },
    ]);
  });

  // Drift: an install writes the variable with the Worker and the token in the settings change after it; the variable without the token is an install that stopped between the two, and either in a shape the install
  // never writes is no install's: each is a Worker that cannot start, and the start says which, with nothing of the token in what it says.
  test.each([
    ["the variable without its token", { DATABASE_TOKEN: undefined }, { kind: "unset" }],
    ["the variable in a shape the install never writes", { DATABASE: { url: 7 } }, { kind: "binding", refused: [{ binding: "DATABASE", refusal: "bad-url" }] }],
    ["the variable as text", { DATABASE: OWN_DATABASE.url }, { kind: "binding", refused: [{ binding: "DATABASE", refusal: "bad-shape" }] }],
    ["a token in a shape the install never writes", { DATABASE_TOKEN: "two words" }, { kind: "binding", refused: [{ binding: "DATABASE_TOKEN", refusal: "bad-shape" }] }],
    ["the variable beside the database poplin made, which says two places for the records", { DB: BINDINGS.DB }, { kind: "binding", refused: [{ binding: "DATABASE", refusal: "beside-DB" }] }],
    ["neither the variable nor a database of the install's", { DATABASE: undefined }, { kind: "unset" }],
  ])("%s: the start says so, and nothing of the token is in what it says", async (_name, changes, failure) => {
    const started = await startInstance(ownEnv(changes), outsideOf(w, []), async () => "a visitor");

    expect([started, JSON.stringify(started).includes(OWN_TOKEN)]).toEqual([{ ok: false, failure }, false]);
  });

  // Drift: a deployment that changes the bindings alone may reuse the isolate, so an instance built on the first request's bindings would read with a token a repair has replaced, for the life of the isolate.
  // The Settings screen's row is read through the Worker's own entry: a Worker that handed the console no fact of the database would show no row, and nothing else reads that hand-over.
  test("the Settings screen names the database by its host; an instance started on other database bindings is dropped once the token moves: the next request reads through the server that takes the new token", async () => {
    const rotated = "rotated-database-token";
    const [before, after] = [serverOf(OWN_TOKEN), serverOf(rotated)];
    const byToken = (request: Request): Promise<Response> => (request.headers.get("authorization") === `Bearer ${rotated}` ? after.fetch(request) : before.fetch(request));
    const worker = createWorker({ ...outsideOf(w, []), cloudflare: async () => Promise.reject(new Error("the test asked Cloudflare and gave it no stand-in")), database: byToken });
    const session = await accessHeaders(w);
    const first = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv());
    const body = (await first.json()) as { readonly database: { readonly text: string } | null };
    const second = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv({ DATABASE_TOKEN: rotated }));

    expect([first.status, body.database?.text, second.status, before.ran.length > 0, after.ran.length > 0]).toEqual([200, "the libSQL database at my-database-example.turso.io", 200, true, true]);
  });

  // Drift: the instance's fingerprint once covered the variables and the secrets alone, so a binding-only deployment that added the database poplin makes beside the person's own, or took the only one away,
  // kept a started instance on a warm isolate that a cold one would refuse or miss.
  test("a warm instance is dropped once the database poplin makes is bound beside the person's own, which the start refuses, or the only one is taken away, which the start misses", async () => {
    const server = serverOf();
    const worker = createWorker({ ...outsideOf(w, []), cloudflare: async () => Promise.reject(new Error("the test asked Cloudflare and gave it no stand-in")), database: (request) => server.fetch(request) });
    const session = await accessHeaders(w);
    const warm = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv());
    const beside = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv({ DB: BINDINGS.DB }));
    const made = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, KEYED);
    const gone = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, { ...KEYED, DB: undefined });

    expect([warm.status, beside.status, (await beside.text()).includes("DATABASE: beside-DB"), made.status, gone.status, (await gone.text()).includes("not finished")]).toEqual([200, 503, true, 200, 503, true]);
  });

  // Drift: a changed address dropped the started instance and kept what it held of the settings and the users for the minute a site request trusts them, so site requests mixed the new database's sites with
  // the old database's settings until the minute ran out. The dashboard reads them anew on every request, so a site request within the minute is what shows the holding.
  test("a warm instance's held settings go with it: a site request within the minute reads nothing of them anew, and once the address moves, the next one reads them through the new server", async () => {
    const [first, second] = [serverOf(), serverOf()];
    const moved = { url: "https://other-database-example.turso.io" } as const;
    const byAddress = (request: Request): Promise<Response> => (new URL(request.url).origin === moved.url ? second.fetch(request) : first.fetch(request));
    const worker = createWorker({ ...outsideOf(w, []), cloudflare: async () => Promise.reject(new Error("the test asked Cloudflare and gave it no stand-in")), database: byAddress });
    const site = "https://notes-page.example.com/";
    const readsOf = (ran: readonly string[]): number => ran.filter((sql) => /from "?settings"?\b/i.test(sql)).length;
    const warmed = await ask(worker, site, {}, ownEnv());
    const warm = readsOf(first.ran);
    const again = await ask(worker, site, {}, ownEnv());
    const held = [readsOf(first.ran) - warm, readsOf(second.ran)];
    // The start on the moved address reads the settings itself; what the site request after it reads is the holding's, which stale settings of the old address would have answered instead.
    await worker.starting(ownEnv({ DATABASE: moved }));
    const started = readsOf(second.ran);
    const moving = await ask(worker, site, {}, ownEnv({ DATABASE: moved }));

    expect([warmed.status, again.status, moving.status, warm > 0, held, started > 0, readsOf(second.ran) - started]).toEqual([404, 404, 404, true, [0, 0], true, 1]);
  });

  // Drift: a start still on its way on the bindings before landed after a start on the new bindings and filled the isolate's one holding with the old database's settings, which the new bindings' site requests
  // then read for the minute a holding lasts. Each run keeps its own holding, and a landing start fills the holding of the run it belongs to.
  test("a start still on its way on the bindings before fills no holding of the run after it: the new bindings' first site request reads its own settings", async () => {
    const [first, second] = [serverOf(), serverOf()];
    const moved = { url: "https://other-database-example.turso.io" } as const;
    const byAddress = (request: Request): Promise<Response> => (new URL(request.url).origin === moved.url ? second.fetch(request) : first.fetch(request));
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The start on the first bindings reads its database, then waits at the gate before it is handed back, as a slow server would hold it.
    const starting: typeof startInstance = async (env, outside, visitorOf) => {
      const made = await startInstance(env, outside, visitorOf);
      if (env.DATABASE === OWN_DATABASE) await gate;

      return made;
    };
    const worker = createWorker({ ...outsideOf(w, []), cloudflare: async () => Promise.reject(new Error("the test asked Cloudflare and gave it no stand-in")), database: byAddress }, starting);
    const site = "https://notes-page.example.com/";
    const readsOf = (ran: readonly string[]): number => ran.filter((sql) => /from "?settings"?\b/i.test(sql)).length;
    const pending = ask(worker, site, {}, ownEnv());
    await worker.starting(ownEnv({ DATABASE: moved }));
    const started = readsOf(second.ran);
    release();
    const landed = await pending;
    const afterLanding = readsOf(second.ran) - started;
    const moving = await ask(worker, site, {}, ownEnv({ DATABASE: moved }));

    expect([landed.status, moving.status, afterLanding, readsOf(second.ran) - started]).toEqual([404, 404, 0, 1]);
  });

  // Drift: a status the server answered was thrown with the body, which a gateway's page may fill with the request it refused, its bearer among it, and a request's failure is noted as a problem with its words.
  test("a server that answers the start's first read with a status and the request's own bearer in the body stops the start with the status alone", async () => {
    const echoing = async (request: Request): Promise<Response> => new Response(`refused: ${request.headers.get("authorization")}`, { status: 503 });
    const thrown: unknown = await startInstance(ownEnv(), { ...outsideOf(w, []), database: echoing }, async () => "a visitor").catch((error: unknown) => error);

    expect([thrown instanceof Error ? thrown.message : thrown, JSON.stringify(thrown instanceof Error ? [thrown.message, thrown.stack] : thrown).includes(OWN_TOKEN)]).toEqual(["the database answered 503", false]);
  });

  // Drift: the database a request's failure was noted in stayed the last instance's when the bindings moved, so a failed start at the new address wrote the problem into the old database.
  test("a failed start at a moved address notes nothing in the database the instance before it ran on", async () => {
    const [first, refusing] = [serverOf(), serverOf("another-token")];
    const moved = { url: "https://other-database-example.turso.io" } as const;
    const byAddress = (request: Request): Promise<Response> => (new URL(request.url).origin === moved.url ? refusing.fetch(request) : first.fetch(request));
    const worker = createWorker({ ...outsideOf(w, []), cloudflare: async () => Promise.reject(new Error("the test asked Cloudflare and gave it no stand-in")), database: byAddress });
    const session = await accessHeaders(w);
    const before = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv());
    const ran = first.ran.length;
    const failed = await ask(worker, `${ADMIN}/data/settings`, { headers: session }, ownEnv({ DATABASE: moved }));

    expect([before.status, failed.status, first.ran.length - ran, refusing.ran]).toEqual([200, 503, 0, []]);
  });

  // Drift: a failure the server answered under a status of 200, a pipeline's or a statement's, reached the install's problems in the server's own words, which may quote the request and its bearer.
  test("a server that answers the start's first read with an error in its own words, the bearer among them, stops the start with fixed words, one that gives no answer with the probe's, and the run's stop stays the stop", async () => {
    const quoting = async (request: Request): Promise<Response> => Response.json({ results: [{ type: "error", error: { message: `refused: ${request.headers.get("authorization")}` } }, { type: "ok", response: { type: "close" } }] });
    const stopping = async (): Promise<Response> => {
      const stop = new Error("the run stopped");
      stop.name = "AbortError";
      throw stop;
    };
    const silent = async (): Promise<Response> => Promise.reject(new TypeError("fetch failed"));
    const worded: unknown = await startInstance(ownEnv(), { ...outsideOf(w, []), database: quoting }, async () => "a visitor").catch((error: unknown) => error);
    const unanswered: unknown = await startInstance(ownEnv(), { ...outsideOf(w, []), database: silent }, async () => "a visitor").catch((error: unknown) => error);
    const stopped: unknown = await startInstance(ownEnv(), { ...outsideOf(w, []), database: stopping }, async () => "a visitor").catch((error: unknown) => error);
    const messageOf = (thrown: unknown): unknown => (thrown instanceof Error ? thrown.message : thrown);

    expect([messageOf(worded), JSON.stringify(worded instanceof Error ? [worded.message, worded.stack] : worded).includes(OWN_TOKEN), messageOf(unanswered), stopped instanceof Error ? [stopped.name, stopped.message] : stopped]).toEqual([
      "the database answered an error",
      false,
      "no answer from the server",
      ["AbortError", "the run stopped"],
    ]);
  });

  // Drift: a server that refuses the token answers the start's first read with its status; the start passes the database's own failure on, as it does D1's, and the token is in no word of it.
  test("a server that refuses the token stops the start with the database's refusal, which names the status and nothing of the token", async () => {
    const server = serverOf("another-token");
    const thrown: unknown = await startInstance(ownEnv(), { ...outsideOf(w, []), database: (request) => server.fetch(request) }, async () => "a visitor").catch((error: unknown) => error);
    const message = thrown instanceof Error ? thrown.message : String(thrown);

    expect([message.startsWith("the database answered 401"), message.includes(OWN_TOKEN), server.ran]).toEqual([true, false, []]);
  });
});
