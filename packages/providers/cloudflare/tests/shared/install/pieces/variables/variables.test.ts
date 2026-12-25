import { expect, test } from "bun:test";
import { riderOf } from "../../../../../src/shared/install/first/waits";
import { planVariables, readBindings, readWorker, syncVariables } from "../../../../../src/shared/install/pieces/variables/variables";
import { withFake } from "../../support/fake-cloudflare";
import { answer, emptyAccount, TOKEN } from "../../support/fake-install";
import { refusal } from "../../support/replies";

/** The value the Access variable is wanted at. */
const WANTED = { team_domain: "team.cloudflareaccess.com", audience: "a".repeat(64) };

/** The one binding every plan here asks for: that variable at that value. */
const DESIRED = [{ name: "ACCESS", value: WANTED }];

/** Each Worker's bindings beside the change the plan makes for them. */
const cases: readonly { readonly name: string; readonly bindings: Parameters<typeof planVariables>[1]; readonly kind: string }[] = [
  { name: "a Worker without the variable", bindings: [{ name: "SITES", type: "r2_bucket" }], kind: "create" },
  { name: "the same value as an object", bindings: [{ name: "ACCESS", type: "json", json: WANTED }], kind: "leave" },
  { name: "the same value with its keys in another order", bindings: [{ name: "ACCESS", type: "json", json: { audience: WANTED.audience, team_domain: WANTED.team_domain } }], kind: "leave" },
  { name: "the same value as JSON text, as Cloudflare may hand a variable back", bindings: [{ name: "ACCESS", type: "json", json: JSON.stringify(WANTED) }], kind: "leave" },
  { name: "another audience", bindings: [{ name: "ACCESS", type: "json", json: { ...WANTED, audience: "b".repeat(64) } }], kind: "change" },
  { name: "one key more", bindings: [{ name: "ACCESS", type: "json", json: { ...WANTED, extra: "1" } }], kind: "change" },
  { name: "text that is no JSON", bindings: [{ name: "ACCESS", type: "json", json: "{" }], kind: "change" },
  { name: "the same text under another type", bindings: [{ name: "ACCESS", type: "plain_text", json: WANTED }], kind: "change" },
];

/** The variable of a bucket of the person's own, whose one switch is a JSON boolean. */
const BUCKET = { bucket: "my-bucket", endpoint: "https://s3.example.com", region: "us-east-1", addressing: "path", prefix: "poplin/", direct_uploads: true };

/** The same variable as another record, its fields in another order, so that nothing but the values can make the two equal. */
const REORDERED = { direct_uploads: true, prefix: "poplin/", addressing: "path", region: "us-east-1", endpoint: "https://s3.example.com", bucket: "my-bucket" };

// Drift: the switch of the bucket's variable is a boolean beside texts. One compared as text would differ from itself on every repair, and the Worker would be deployed anew each time.
test.each([
  { name: "the same switch, in a record of its own with the fields in another order", bindings: [{ name: "STORAGE", type: "json", json: REORDERED }], kind: "leave" },
  { name: "the same switch as JSON text", bindings: [{ name: "STORAGE", type: "json", json: JSON.stringify(BUCKET) }], kind: "leave" },
  { name: "the other switch", bindings: [{ name: "STORAGE", type: "json", json: { ...BUCKET, direct_uploads: false } }], kind: "change" },
  { name: "the switch as the text of itself", bindings: [{ name: "STORAGE", type: "json", json: { ...BUCKET, direct_uploads: "true" } }], kind: "change" },
] as const)("a record with a switch against $name is a $kind", ({ bindings, kind }) => {
  expect(planVariables([{ name: "STORAGE", value: BUCKET }], bindings).map((step) => `${step.kind} ${step.subject}`)).toEqual([`${kind} STORAGE`]);
});

const ACCOUNT = "0123456789abcdef0123456789abcdef";

const texts: readonly { readonly name: string; readonly bindings: Parameters<typeof planVariables>[1]; readonly kind: string }[] = [
  { name: "the same text", bindings: [{ name: "ACCOUNT_ID", type: "plain_text", text: ACCOUNT }], kind: "leave" },
  { name: "another text", bindings: [{ name: "ACCOUNT_ID", type: "plain_text", text: "f".repeat(32) }], kind: "change" },
  { name: "the same text kept as a secret, which reads back with no text", bindings: [{ name: "ACCOUNT_ID", type: "secret_text" }], kind: "change" },
  { name: "the same text inside a JSON variable", bindings: [{ name: "ACCOUNT_ID", type: "json", json: ACCOUNT }], kind: "change" },
];

// Drift: the account's id is a plain text and the other values are records; one compared as the other is rewritten on every repair, or never.
test.each(texts)("a plain text against $name is a $kind", ({ bindings, kind }) => {
  expect(planVariables([{ name: "ACCOUNT_ID", value: ACCOUNT }], bindings).map((step) => `${step.kind} ${step.subject}`)).toEqual([`${kind} ACCOUNT_ID`]);
});

// Drift: a value read as different when it is the same deploys the Worker anew on every repair, and one read as the same when it differs leaves a login nobody passes.
test.each(cases)("$name is a $kind", ({ bindings, kind }) => {
  expect(planVariables(DESIRED, bindings).map((step) => `${step.kind} ${step.subject}`)).toEqual([`${kind} ACCESS`]);
});

/** What a read of settings that trail an upload may answer, each a read in part: no binding, no list of bindings, and every binding but the Worker's own name. */
const IN_PART = [{ bindings: [] }, {}, { bindings: emptyAccount().bindings.filter((binding) => binding.name !== "WORKER_NAME") }];

// Drift: for about a second after an upload, Cloudflare lists a Worker without the bindings its new version holds. A piece that read once then stopped a repair right after its own upload, on an install with nothing wrong.
test.each([1, 2, 3])("settings that list the Worker's bindings in part for %d reads are read again after 1.5 seconds each time, and the change is then sent whole", async (reads) => {
  const worker = { accountId: ACCOUNT, script: "poplin" };
  const account = { ...emptyAccount(), trailing: { from: "now" as const, answers: IN_PART.slice(0, reads) } };
  const slept: number[] = [];

  await withFake(
    (asked) => answer(account, asked),
    async (connection, asked) => {
      const token = { ...connection, key: TOKEN, sleep: async (milliseconds: number) => void slept.push(milliseconds) };

      expect(await syncVariables(token, worker, [{ name: "ACCOUNT_ID", value: ACCOUNT }], "apply")).toMatchObject({ ok: true, report: { created: ["ACCOUNT_ID"] } });
      expect([slept, asked.filter((entry) => entry.method === "GET").length]).toEqual([Array(reads).fill(1500), reads + 1]);
      expect(account.bindings.map((binding) => binding.name)).toEqual([...emptyAccount().bindings.map((binding) => binding.name), "ACCOUNT_ID"]);
    },
  );
});

// Drift: a change names as kept only the bindings its own read listed. Sent after a read in part, it would drop the bucket, the database, and the key of a Worker that holds them.
test("settings still in part after three more reads fail as a read that got no answer: no change is sent, every binding is left, and the next run writes", async () => {
  const worker = { accountId: ACCOUNT, script: "poplin" };
  const account = { ...emptyAccount(), trailing: { from: "now" as const, answers: [...IN_PART, ...IN_PART.slice(0, 1)] } };
  const before = JSON.stringify(account.bindings);
  const slept: number[] = [];

  await withFake(
    (asked) => answer(account, asked),
    async (connection, asked) => {
      const token = { ...connection, key: TOKEN, sleep: async (milliseconds: number) => void slept.push(milliseconds) };
      const wanted = [{ name: "ACCOUNT_ID", value: ACCOUNT }];

      expect(await syncVariables(token, worker, wanted, "apply")).toMatchObject({ ok: false, failure: "network", message: "the Worker's settings were not read whole", report: { created: [], changed: [] } });
      expect([asked.filter((entry) => entry.method !== "GET"), JSON.stringify(account.bindings), slept]).toEqual([[], before, [1500, 1500, 1500]]);
      expect(await syncVariables(token, worker, wanted, "apply")).toMatchObject({ ok: true, report: { created: ["ACCOUNT_ID"] } });
      expect(account.bindings.map((binding) => binding.name)).toEqual([...emptyAccount().bindings.map((binding) => binding.name), "ACCOUNT_ID"]);
    },
  );
});

// Drift: Cloudflare gives the version a change makes no annotation the change does not state. Untagged, the newest version of a release is one from before its variables and keys, and the install goes back to that one.
test.each([
  ["of a Worker that states its release tags the version it makes with it", [{ name: "RELEASE", type: "plain_text", text: "0.3.0" }], { "workers/tag": "0.3.0", "workers/message": "poplin 0.3.0, with its settings changed" }],
  ["of a Worker that states none tags nothing", [], undefined],
  ["of a Worker whose release is no version tags nothing", [{ name: "RELEASE", type: "plain_text", text: "v0.3.0" }], undefined],
] as const)("a change %s, and keeps the release as every other binding", async (_, stated, annotations) => {
  const account = { ...emptyAccount(), bindings: [...emptyAccount().bindings, ...stated] };

  await withFake(
    (asked) => answer(account, asked),
    async (connection, asked) => {
      const secrets = [{ name: "KEPT_KEY", text: "a-key-of-the-test" }];

      expect(await syncVariables({ ...connection, key: TOKEN }, { accountId: ACCOUNT, script: "poplin" }, [{ name: "ACCOUNT_ID", value: ACCOUNT }], "apply", secrets)).toMatchObject({ ok: true });
      const change = asked.at(-1)?.body as { readonly settings: { readonly annotations?: unknown } } | undefined;

      expect(change?.settings.annotations).toEqual(annotations);
      expect([account.versions[0]?.annotations, account.bindings.filter((binding) => binding.name === "RELEASE")]).toEqual([annotations, [...stated]]);
    },
  );
});

// Drift: a dry run of an install reads the Worker before it exists. Read as a failure, every row after it would say "not run" where a run makes each one.
test("a Worker that does not exist is told apart from one with no binding, reads as one with none in a plan of its variables, and any other refusal stays a failure", async () => {
  const worker = { accountId: ACCOUNT, script: "poplin" };
  const account = { ...emptyAccount(), bindings: [], noWorker: true };

  await withFake(
    (asked) => answer(account, asked),
    async (connection, asked) => {
      const token = { ...connection, key: TOKEN };

      expect([await readWorker(token, worker), await readBindings(token, worker)]).toEqual([
        { ok: true, value: undefined },
        { ok: true, value: [] },
      ]);
      expect(await syncVariables(token, worker, [{ name: "ACCOUNT_ID", value: ACCOUNT }], "plan")).toMatchObject({ ok: true, report: { created: ["ACCOUNT_ID"] } });

      account.noWorker = false;

      expect(await readWorker(token, worker)).toEqual({ ok: true, value: [] });
      expect(await readWorker({ ...connection, key: "token-nobody-knows-0123456789" }, worker)).toMatchObject({ ok: false, failure: "refused", status: 401 });
      expect(asked.filter((entry) => entry.method !== "GET")).toEqual([]);
    },
  );
});

// Drift: the change names every binding as it was read. Made again by the connection's rider after a wait, it would drop a binding somebody added meanwhile; made again by the SDK after the wait Cloudflare named,
// it slept a run a person had stopped through that wait, past the time a stopped run has.
test("a change Cloudflare asks to wait for is sent once: neither the rider nor the SDK makes it again, and the answer that asks to wait is the change's", async () => {
  const account = emptyAccount();
  const slept: number[] = [];
  const ride = riderOf(async (milliseconds) => void slept.push(milliseconds));

  await withFake(
    (asked) => (asked.method === "PATCH" ? refusal(429, 971, "Please wait and consider throttling your request speed", { "retry-after-ms": "1" }) : answer(account, asked)),
    async (connection, asked) => {
      const synced = await syncVariables({ ...connection, key: TOKEN, ride }, { accountId: ACCOUNT, script: "poplin" }, [{ name: "ACCOUNT_ID", value: ACCOUNT }], "apply");

      expect([synced.ok ? "" : synced.failure, slept, asked.filter((entry) => entry.method === "PATCH").length]).toEqual(["rate-limited", [], 1]);
    },
  );
});
