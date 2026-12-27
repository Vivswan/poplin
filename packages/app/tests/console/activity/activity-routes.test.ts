// The Activity screen's routes: which entries a page holds under each narrowing, what each entry says of its site and its token, how a page goes on and back in either order, how many entries the log is said to hold, and the file the log is saved as.

import { describe, expect, spyOn, test } from "bun:test";

import { deleteSite } from "@poplin/core/src/actions/sites/delete";
import { issueToken, revokeToken } from "@poplin/core/src/actions/access/manage-tokens";
import { newLink } from "@poplin/core/src/actions/sites/new-link";
import { updateSite } from "@poplin/core/src/actions/sites/set";
import type { TokenId } from "@poplin/core/src/auth/tokens";
import { AUDIT_WINDOW } from "@poplin/core/src/database/audit/database";
import { siteLabel } from "@poplin/core/src/sites/labels";

import { openConsole } from "../support/console";
import { TOKEN, usualPlug } from "../support/fake-plug";

/** What the route answers. */
interface Page {
  readonly entries: readonly {
    readonly seq: number;
    readonly by: string;
    readonly action: string;
    readonly what: string;
    readonly site: { readonly id: string; readonly name: string; readonly label: string | null; readonly title: string | null } | null;
  }[];
  readonly logins: Readonly<Record<string, string>>;
  readonly of: { readonly title: string | null; readonly name: string | null } | null;
  readonly next: string | null;
  readonly previous: string | null;
  readonly stopped: boolean;
}

/** An install with a renamed site, a site deleted for good, and a named token: one entry of each kind of site, and one of access. */
async function openWithHistory(): Promise<{ readonly opened: Awaited<ReturnType<typeof openConsole>>; readonly keptLabel: string; readonly token: TokenId }> {
  const opened = await openConsole();
  const { install, owner, publish } = opened.base;
  const actor = { scope: "admin", holder: owner } as const;
  const kept = await publish("field-notes");
  const gone = await publish("old-draft");
  await updateSite(install, actor, { site: kept.id, name: "trip-notes" });
  await deleteSite(install, actor, { site: gone.id, no_trash: true });
  const issued = await issueToken(install, actor, { scope: "publisher", note: "the laptop" });
  if (!issued.ok) throw new Error("the test token was refused");

  return { opened, keptLabel: siteLabel("trip-notes" as typeof kept.name, kept.id), token: issued.record.id };
}

async function pageOf(opened: Awaited<ReturnType<typeof openConsole>>, query = ""): Promise<Page> {
  return (await (await opened.get(`/data/activity${query}`)).json()) as Page;
}

/** What each entry of a page says of its site, but for the id the entry holds. */
function sitesOf(page: Page): unknown[] {
  return page.entries.map((entry) => (entry.site === null ? null : { name: entry.site.name, label: entry.site.label, title: entry.site.title }));
}

describe("a page of the log", () => {
  // Drift: a filter would keep the wrong actions, or a search by site would miss a site under the name it had then.
  test.each([
    ["", ["token_added", "delete", "details", "create", "create", "settings_set"]],
    ["?kind=sites", ["delete", "details", "create", "create"]],
    ["?kind=access", ["token_added"]],
    ["?kind=settings", ["settings_set"]],
    ["?site=field", ["create"]],
    ["?site=notes", ["details", "create"]],
    ["?kind=access&site=notes", []],
  ])("under %s holds the entries of that narrowing, the newest first", async (query, actions) => {
    const { opened } = await openWithHistory();
    const page = await pageOf(opened, query);

    expect(page.entries.map((entry) => entry.action)).toEqual(actions);
  });

  // Drift: the screen and the file would word an entry apart, or an install without a domain would read of a check of "the domain".
  test("says of each entry what was done, and of a run at the provider by what the plug calls its side", async () => {
    const opened = await openConsole("", { ...usualPlug(), words: { thing: "the install", line: null, kind: "without a domain" } });
    await opened.change("/data/domain/check", { token: TOKEN });
    const page = await pageOf(opened);
    const [line] = (await (await opened.get("/data/activity/download?format=jsonl")).text()).split("\n");

    expect([page.entries.map((entry) => entry.what), (JSON.parse(line ?? "null") as { readonly what: string }).what]).toEqual([["Checked the install", "Set the first settings"], "Checked the install"]);
  });

  // Drift: the store writes who was added and removed under two keys, and the sentence is made from them here. With a key renamed on one side, the record of who was given access would say only that the settings changed.
  test("says who was added and who was removed from the Access screen, the same in the list and in the file", async () => {
    const opened = await openConsole();
    await opened.change("/data/people/add", { login: "noor@example.com" });
    await opened.change("/data/people/remove", { login: "noor@example.com" });
    const said = (await pageOf(opened)).entries.slice(0, 2).map((entry) => entry.what);
    const file = (await (await opened.get("/data/activity/download")).text()).split("\r\n").slice(1, 3);

    expect([said, file.map((line) => line.split(",")[2])]).toEqual([["Removed a user: noor@example.com", "Added a user: noor@example.com"], said]);
  });

  // Drift: a site that is gone would be linked to a page that answers 404, a renamed one to the label it no longer has, or an entry would show a title the site has since lost.
  test("names each site as it was then, with the label and the title it has now, and neither for a site that is gone", async () => {
    const { opened, keptLabel } = await openWithHistory();
    const { install, owner } = opened.base;
    const before = await pageOf(opened, "?kind=sites");
    // The one site left is the renamed one.
    const [kept] = (await install.database.listSites({ trash: false, limit: 10 })).sites;
    await updateSite(install, { scope: "admin", holder: owner }, { site: kept?.id ?? "", title: "Trip notes" });
    const after = await pageOf(opened, "?kind=sites&site=notes");

    expect(sitesOf(before)).toEqual([
      { name: "old-draft", label: null, title: null },
      { name: "trip-notes", label: keptLabel, title: null },
      { name: "old-draft", label: null, title: null },
      { name: "field-notes", label: keptLabel, title: null },
    ]);
    expect(sitesOf(after)).toEqual([
      { name: "trip-notes", label: keptLabel, title: "Trip notes" },
      { name: "trip-notes", label: keptLabel, title: "Trip notes" },
      { name: "field-notes", label: keptLabel, title: "Trip notes" },
    ]);
  });

  // Drift: every entry from before a new link would show its site as gone, with no link to it, though the site is there under its new id.
  test("names a site by what it is now in the entries from before each of its new links", async () => {
    const { opened } = await openWithHistory();
    const { install, owner } = opened.base;
    const actor = { scope: "admin", holder: owner } as const;
    const [kept] = (await install.database.listSites({ trash: false, limit: 10 })).sites;
    const first = await newLink(install, actor, kept?.id ?? "");
    const second = await newLink(install, actor, first.ok ? first.site.id : "");
    const label = second.ok ? second.site.label : "";

    const page = await pageOf(opened, "?site=notes");

    expect([label === "", page.entries.map((entry) => [entry.action, entry.site?.label])]).toEqual([
      false,
      [
        ["new_id", label],
        ["new_id", label],
        ["details", label],
        ["create", label],
      ],
    ]);
  });

  // Drift: "Only this site" would show another site that has the name this one had, lose the entries from before a rename or a new link, or count and save other entries than it lists.
  test("under ?of= holds the entries of the one site that has the id or had it, each with the id it holds, says what the site is called, and counts and saves the same entries", async () => {
    const { opened } = await openWithHistory();
    const { install, owner, publish, clock } = opened.base;
    const actor = { scope: "admin", holder: owner } as const;
    const [kept] = (await install.database.listSites({ trash: false, limit: 10 })).sites;
    const twin = await publish("field-notes");
    const moved = await newLink(install, actor, kept?.id ?? "");
    const [first, now] = [kept?.id ?? "", moved.ok ? moved.site.id : ""];
    const all = await pageOf(opened);
    const gone = all.entries.find((entry) => entry.action === "delete")?.site?.id ?? "";
    const told = async (of: string): Promise<unknown> => {
      const page = await pageOf(opened, `?of=${of}`);

      return [page.entries.map((entry) => [entry.action, entry.site?.id]), page.of, page.next];
    };
    const when = new Date(clock.now).toISOString();
    const whole = [
      ["new_id", now],
      ["details", first],
      ["create", first],
    ];

    expect([now === "" || gone === "", all.of, await told(first), await told(now), await told(twin.id), await told(gone), await told("zzzzzzzzzzzz")]).toEqual([
      false,
      null,
      [whole, { title: null, name: "trip-notes" }, null],
      [whole, { title: null, name: "trip-notes" }, null],
      [[["create", twin.id]], { title: null, name: "field-notes" }, null],
      [
        [
          ["delete", gone],
          ["create", gone],
        ],
        { title: null, name: "old-draft" },
        null,
      ],
      [[], { title: null, name: null }, null],
    ]);
    expect([
      await (await opened.get(`/data/activity/total?of=${first}`)).json(),
      await (await opened.get(`/data/activity/total?of=${first}&kind=access`)).json(),
      await (await opened.get(`/data/activity/download/next?of=${first}`)).json(),
      await (await opened.get(`/data/activity/download?of=${first}`)).text(),
    ]).toEqual([
      { ok: true, total: 3, whole: true },
      { ok: true, total: 0, whole: true },
      { ok: true, from: "9", after: null },
      ["When (UTC),Who,What,Site,Title,Action", ...["Made a new link,trip-notes,,new_id", "Changed the name,trip-notes,,details", "Made the site,field-notes,,create"].map((end) => `${when},${owner},${end}`), ""].join("\r\n"),
    ]);
  });

  // Drift: the database names 100 sites in one reading, and a page of 200 entries can name more: the page would fail whole.
  test("a page that names more than 100 sites names every one of them", async () => {
    const opened = await openConsole();
    for (let made = 0; made < 101; made += 1) await opened.base.publish(`site-${made}`);

    const page = await pageOf(opened, "?kind=sites&size=200");

    expect([page.entries.length, page.entries.filter((entry) => entry.site?.label === null).length]).toEqual([101, 0]);
  });

  // Drift: one screen would write a login by its name and another by its id, or drop the name once the login is removed. A page that read every login the install holds would cost more with each login ever made.
  test("gives the name of each login it shows, a removed one too, as the Sites table, a site and the file do, and reads no login it does not show", async () => {
    const { opened, token } = await openWithHistory();
    const { install, owner, publish } = opened.base;
    const actor = { scope: "admin", holder: owner } as const;
    const unnamed = await issueToken(install, actor, { scope: "publisher", note: "" });
    await issueToken(install, actor, { scope: "publisher", note: "shown nowhere" });
    if (!unnamed.ok) throw new Error("the test token was refused");
    const site = await publish("by-a-login", "unlisted", token);
    await publish("by-no-name", "unlisted", unnamed.record.id);
    await revokeToken(install, actor, token);
    const named = spyOn(install.database, "getTokenNames");
    spyOn(install.database, "listTokens").mockRejectedValue(new Error("a page read every login"));

    const paths = ["/data/activity", "/data/sites", `/data/sites/${siteLabel(site.name, site.id)}`];
    // One after another, so that the reads are told in the order of the pages.
    const answers: unknown[] = [];
    for (const path of paths) answers.push(await (await opened.get(path)).json());
    const file = await (await opened.get("/data/activity/download?site=by-a")).text();

    expect(answers.map((answer) => (answer as Page).logins)).toEqual(Array.from({ length: 3 }, () => ({ [token]: "the laptop" })));
    expect(file.split("\r\n")[1]?.split(",").slice(1)).toEqual(["the laptop", "Made the site", "by-a-login", "", "create"]);
    // The Sites table and a site read their names in the statement that reads the sites, and the log in the one that reads its entries.
    expect(named.mock.calls).toEqual([]);
  });

  // Drift: a second page would repeat or skip entries, go on against the order it is read in, or a last page would offer a page after it.
  test.each([
    ["", "the newest first", (left: number, right: number) => right - left],
    ["dir=desc", "the newest first", (left: number, right: number) => right - left],
    ["dir=asc", "the oldest first", (left: number, right: number) => left - right],
  ])("under %p goes on %s: a full page ends with the place the next one starts after, and a short one with none", async (order, _words, inOrder) => {
    const opened = await openConsole();
    const { install, owner, clock } = opened.base;
    for (let count = 0; count < 59; count += 1) await install.database.appendAudit({ action: "login", detail: {} }, { as: "person", by: owner, at: clock.now });

    const first = await pageOf(opened, `?${order}`);
    const second = await pageOf(opened, `?${order}&after=${first.next}`);
    const seqs = [...first.entries, ...second.entries].map((entry) => entry.seq);

    expect([first.entries.length, second.entries.length, second.next]).toEqual([50, 10, null]);
    expect(seqs).toEqual([...seqs].sort(inOrder));
    expect(new Set(seqs).size).toBe(60);
  });

  // Drift: a log of exactly one page would offer a next page that holds nothing.
  test("offers no next page when the entries end with the page", async () => {
    const opened = await openConsole();
    const { install, owner, clock } = opened.base;
    for (let count = 0; count < 49; count += 1) await install.database.appendAudit({ action: "login", detail: {} }, { as: "person", by: owner, at: clock.now });

    const page = await pageOf(opened);

    expect([page.entries.length, page.next]).toEqual([50, null]);
  });

  // Drift: a crafted address would reach the database with a place or a kind it does not know, or the refusal would repeat the value.
  test.each([
    ["?after=soon", "after"],
    ["?after=0", "after"],
    ["?back=soon", "back"],
    ["?after=3&back=9", "back"],
    ["?size=500", "size"],
    ["?size=51", "size"],
    ["?dir=up", "dir"],
    ["?kind=everything", "kind"],
    [`?site=${"a".repeat(41)}`, "site"],
    ["?of=notes", "of"],
    ["?of=zzzzzzzzzzzz&site=notes", "of"],
  ])("refuses %s by the key alone", async (query, about) => {
    const opened = await openConsole();
    const response = await opened.get(`/data/activity${query}`);

    expect([response.status, await response.json()]).toEqual([
      400,
      { ok: false, code: "bad_argument", about, sentence: `The value of ${about} is not one it takes.` },
    ]);
  });
});

describe("the pages around a page of the log", () => {
  // Drift: a page gone back to would repeat or skip entries, come out against the order of the list, or offer a page ahead of the first; a larger page would be cut at what one reading of the log answers.
  test.each([
    ["", 50, (left: number, right: number) => right - left],
    ["dir=asc", 50, (left: number, right: number) => left - right],
    ["size=100", 100, (left: number, right: number) => right - left],
    ["size=200", 200, (left: number, right: number) => right - left],
  ])("under %p, %d entries a page: going on and then back shows the same pages, and only the first has none ahead of it", async (query, size, inOrder) => {
    const opened = await openConsole();
    const { install, owner, clock } = opened.base;
    for (let count = 0; count < size * 2 + 9; count += 1) await install.database.appendAudit({ action: "login", detail: {} }, { as: "person", by: owner, at: clock.now });

    const first = await pageOf(opened, `?${query}`);
    const second = await pageOf(opened, `?${query}&after=${first.next}`);
    const third = await pageOf(opened, `?${query}&after=${second.next}`);
    const secondAgain = await pageOf(opened, `?${query}&back=${third.previous}`);
    const firstAgain = await pageOf(opened, `?${query}&back=${secondAgain.previous}`);
    const seqs = [first, second, third].flatMap((page) => page.entries.map((entry) => entry.seq));

    expect([first, second, third].map((page) => page.entries.length)).toEqual([size, size, 10]);
    expect(seqs).toEqual([...seqs].sort(inOrder));
    expect(new Set(seqs).size).toBe(size * 2 + 10);
    expect([first.previous, third.next, firstAgain.previous]).toEqual([null, null, null]);
    expect([secondAgain, firstAgain]).toEqual([second, { ...first, next: first.next }]);
  });

  // Drift: a page gone back to under a filter would count the entries the filter leaves out, and show a short page or one from another kind.
  test("going back keeps the narrowing", async () => {
    const { opened } = await openWithHistory();
    const all = await pageOf(opened, "?kind=sites");
    const last = all.entries.at(-1);
    const back = await pageOf(opened, `?kind=sites&back=${last?.seq}`);

    expect([back.entries.map((entry) => entry.action), back.next, back.previous]).toEqual([["delete", "details", "create"], String(all.entries.at(-2)?.seq), null]);
  });
});

describe("the total of the log", () => {
  // Drift: the foot would say a total of the whole log over a narrowed list, or the route would take a key the count does not know.
  test.each([
    ["", { ok: true, total: 6, whole: true }, 200],
    ["?kind=sites", { ok: true, total: 4, whole: true }, 200],
    ["?site=notes", { ok: true, total: 2, whole: true }, 200],
    ["?kind=access&site=notes", { ok: true, total: 0, whole: true }, 200],
    ["?kind=everything", { ok: false, code: "bad_argument", about: "kind", sentence: "The value of kind is not one it takes." }, 400],
    ["?after=3", { ok: false, code: "bad_argument", about: "after", sentence: "The value of after is not one it takes." }, 400],
    ["?of=zzzzzzzzzzzz&site=notes", { ok: false, code: "bad_argument", about: "of", sentence: "The value of of is not one it takes." }, 400],
  ])("under %p is %j", async (query, answer, status) => {
    const { opened } = await openWithHistory();
    const response = await opened.get(`/data/activity/total${query}`);

    expect([response.status, await response.json()]).toEqual([status, answer]);
  });

  // Drift: the count is of the install's whole history; without a login it would tell a stranger how busy the install is.
  test("is answered to nobody without a login", async () => {
    const opened = await openConsole();

    expect((await opened.getLoggedOut("/data/activity/total")).status).toBe(401);
  });
});

/** Append logins to an install's log until it holds as many entries; an opened install holds one already. */
async function fillLog(opened: Awaited<ReturnType<typeof openConsole>>, entries: number): Promise<void> {
  const { install, owner, clock } = opened.base;
  for (let count = 1; count < entries; count += 1) await install.database.appendAudit({ action: "login", detail: {} }, { as: "person", by: owner, at: clock.now });
}

describe("the log as a file", () => {
  // Drift: the file would hold other entries than the screen's filters show, name a token by its id where the screen names it by its note, or say something else was done than the screen says.
  test.each([
    ["?kind=access", ['"Added the token ""the laptop""",,,token_added']],
    ["?site=notes", ["Changed the name,trip-notes,,details", "Made the site,field-notes,,create"]],
    ["?kind=access&site=notes", []],
  ])("under %p holds a heading and the entries of that narrowing, the newest first, in the screen's words", async (query, ends) => {
    const { opened } = await openWithHistory();
    const { owner, clock } = opened.base;
    const response = await opened.get(`/data/activity/download${query}`);
    const when = new Date(clock.now).toISOString();

    expect([response.status, await response.text()]).toEqual([200, ["When (UTC),Who,What,Site,Title,Action", ...ends.map((end) => `${when},${owner},${end}`), ""].join("\r\n")]);
  });

  // Drift: the screen shows a site by its title and the file would hold its name alone, so a reader could not match a line of the file to a row of the screen.
  test("holds the title a site has now beside the name it had then, in both formats, and no title for a site that is gone", async () => {
    const { opened } = await openWithHistory();
    const { install, owner } = opened.base;
    const [kept] = (await install.database.listSites({ trash: false, limit: 10 })).sites;
    await updateSite(install, { scope: "admin", holder: owner }, { site: kept?.id ?? "", title: "Trip notes, 2026" });
    const csv = (await (await opened.get("/data/activity/download?kind=sites")).text()).split("\r\n").map((line) => line.split(",").slice(3).join(","));
    const json = (await (await opened.get("/data/activity/download?kind=sites&format=jsonl")).text()).trimEnd().split("\n").map((line) => Object.keys(JSON.parse(line) as object).join(" "));

    expect([csv, [...new Set(json)]]).toEqual([
      ["Site,Title,Action", 'trip-notes,"Trip notes, 2026",details', "old-draft,,delete", 'trip-notes,"Trip notes, 2026",details', "old-draft,,create", 'field-notes,"Trip notes, 2026",create', ""],
      ["when who what site title action detail"],
    ]);
  });

  // Drift: a browser would show the file instead of saving it, save it under a name with no date or the wrong ending, or keep a copy of the log in its cache.
  test.each([
    ["", "text/csv; charset=utf-8", "csv"],
    ["?format=csv", "text/csv; charset=utf-8", "csv"],
    ["?format=jsonl", "application/jsonl; charset=utf-8", "jsonl"],
  ])("under %p is answered as a file to save, named by the day, and kept by no cache", async (query, type, ending) => {
    const opened = await openConsole();
    const response = await opened.get(`/data/activity/download${query}`);
    const day = new Date(opened.base.clock.now).toISOString().slice(0, 10);

    expect([response.headers.get("Content-Type"), response.headers.get("Content-Disposition"), response.headers.get("Cache-Control")]).toEqual([type, `attachment; filename="poplin-activity-${day}.${ending}"`, "no-store"]);
  });

  // Drift: a line of the JSON file would lose what the action set, which only this format holds.
  test("as one JSON object a line holds what each action set", async () => {
    const { opened, token } = await openWithHistory();
    const lines = (await (await opened.get("/data/activity/download?format=jsonl&kind=access")).text()).split("\n");

    expect([lines.length, JSON.parse(lines[0] ?? "null")]).toEqual([
      2,
      { when: new Date(opened.base.clock.now).toISOString(), who: opened.base.owner, what: 'Added the token "the laptop"', site: "", title: "", action: "token_added", detail: { token, scope: "publisher", note: "the laptop" } },
    ]);
  });

  // Drift: a file would grow with the log, in rows read and in the time one request is given, or be cut without a word, so that a reader takes it for the whole log.
  test.each([
    [2000, "settings_set", null],
    [2001, "2,000 entries. The log holds more: download the next part.", "2"],
  ])("of a log of %d entries holds 2,000 of them, and its last line and the place after it say whether the log holds more", async (entries, last, after) => {
    const opened = await openConsole();
    await fillLog(opened, entries);
    const text = (await (await opened.get("/data/activity/download?format=jsonl")).text()).trimEnd().split("\n");
    const said = JSON.parse(text.at(-1) ?? "null") as { readonly note?: string; readonly action?: string };
    const next = await (await opened.get("/data/activity/download/next")).json();

    expect([text.slice(0, 2000).length, said.note ?? said.action, next]).toEqual([2000, last, { ok: true, from: String(entries + 1), after }]);
  });

  // Drift: a full file of one site's entries would end with no word of more, though the place after it says the log goes on: its reader would take the file for the site's whole history.
  test("of one site by its id, with more entries than a file holds, says in its last line that the log holds more", async () => {
    const opened = await openConsole();
    const { install, owner, publish } = opened.base;
    const site = await publish("field-notes");
    for (let count = 0; count < 2000; count += 1) await updateSite(install, { scope: "admin", holder: owner }, { site: site.id, title: `Notes ${count}` });
    const text = (await (await opened.get(`/data/activity/download?format=jsonl&of=${site.id}`)).text()).trimEnd().split("\n");
    const next = await (await opened.get(`/data/activity/download/next?of=${site.id}`)).json();

    expect([text.length, text.at(-1), next]).toEqual([2001, '{"note":"2,000 entries. The log holds more: download the next part."}', { ok: true, from: "2003", after: "3" }]);
  });

  // Drift: the first file would be read from the newest entry at the time of its own request. An entry written after its end was counted would shift it by one, and the entry between the two files would be in neither.
  test("read from the place its end was counted from, the first file ends where the second begins, though an entry was written in between", async () => {
    const opened = await openConsole();
    await opened.base.publish("first-site");
    await fillLog(opened, 2000);
    const { from, after } = (await (await opened.get("/data/activity/download/next")).json()) as { readonly from: string; readonly after: string };
    await opened.base.publish("late-site");
    const files = [await opened.get(`/data/activity/download?format=jsonl&part=1&after=${from}`), await opened.get(`/data/activity/download?format=jsonl&part=2&after=${after}`)];
    const [first = [], second = []] = await Promise.all(files.map(async (file) => (await file.text()).trimEnd().split("\n").map((line) => JSON.parse(line) as { readonly site?: string; readonly action?: string })));

    expect([first.length, first.filter((entry) => entry.site === "late-site").length, first.at(-2), second.map((entry) => entry.action)]).toEqual([
      2001,
      0,
      expect.objectContaining({ site: "first-site", action: "create" }),
      ["settings_set"],
    ]);
  });

  // Drift: a file cut by a failure would end like a whole one, and be read as the whole log; a browser reports a failed download only when the answer breaks off.
  test("breaks off with an error when a reading after the first fails, instead of ending as a whole file", async () => {
    const opened = await openConsole();
    await fillLog(opened, 1501);
    const { database } = opened.base.install;
    const read = database.listNamedAudit.bind(database);
    const readings = { count: 0 };
    database.listNamedAudit = async (query) => {
      readings.count += 1;
      if (readings.count > 1) throw new Error("the database is away");

      return read(query);
    };
    const response = await opened.get("/data/activity/download");

    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow("the database is away");
  });

  // Drift: a long log could not be saved whole: the second file would repeat the first one's entries or skip some, or two files of a day would be saved under one name.
  test("of a long log goes on in a second file from the place the first ended, each named by its number, and the last says nothing of more", async () => {
    const opened = await openConsole();
    await fillLog(opened, 2501);
    const day = new Date(opened.base.clock.now).toISOString().slice(0, 10);
    const { after } = (await (await opened.get("/data/activity/download/next?kind=access")).json()) as { readonly after: string };
    const files = [await opened.get("/data/activity/download?kind=access&format=jsonl&part=1"), await opened.get(`/data/activity/download?kind=access&format=jsonl&part=2&after=${after}`)];
    const lines = await Promise.all(files.map(async (file) => (await file.text()).trimEnd().split("\n")));
    const end = await (await opened.get(`/data/activity/download/next?kind=access&after=${after}`)).json();

    expect(files.map((file) => file.headers.get("Content-Disposition"))).toEqual([1, 2].map((part) => `attachment; filename="poplin-activity-${day}-${part}.jsonl"`));
    expect([lines.map((file) => file.length), lines[0]?.at(-1), end]).toEqual([[2001, 500], '{"note":"2,000 entries. The log holds more: download the next part."}', { ok: true, from: after, after: null }]);
  });

  // Drift: a crafted address would reach the log with a key it does not know, or the file would be read in an order its bound is not said for.
  test.each([
    ["?format=xml", "format"],
    ["?after=soon", "after"],
    ["?part=0", "part"],
    ["?dir=asc", "dir"],
    ["?kind=everything", "kind"],
    ["/next?format=csv", "format"],
    ["/next?after=0", "after"],
  ])("refuses %s by the key alone", async (query, about) => {
    const opened = await openConsole();
    const response = await opened.get(`/data/activity/download${query}`);

    expect([response.status, await response.json()]).toEqual([400, { ok: false, code: "bad_argument", about, sentence: `The value of ${about} is not one it takes.` }]);
  });

  // Drift: the file is the install's whole history; without a login it would be handed to anyone who knows the address.
  test("is answered to nobody without a login, nor is the place a file ends", async () => {
    const opened = await openConsole();

    expect([(await opened.getLoggedOut("/data/activity/download")).status, (await opened.getLoggedOut("/data/activity/download/next")).status]).toEqual([401, 401]);
  });
});

describe("a narrowed log longer than one reading looks at", () => {
  /** An install whose log holds an entry about the site `report`, then five logins more than a narrowed reading looks at, then an entry about `docs`: nine entries lie behind the newest reading's window. */
  async function openWithLongLog(): Promise<Awaited<ReturnType<typeof openConsole>>> {
    const opened = await openConsole();
    const { install, owner, clock, publish } = opened.base;
    await publish("report");
    for (let count = 0; count < AUDIT_WINDOW + 5; count += 1) await install.database.appendAudit({ action: "login", detail: {} }, { as: "person", by: owner, at: clock.now });
    await publish("docs");

    return opened;
  }

  const names = (page: Page): unknown[] => page.entries.map((entry) => entry.site?.name);

  // Drift: a page that stopped looking would pass for the log's last, and hide a rare site's older history; a page gone back to across the stop would lose the way to the page it came from.
  test("a page says that it stopped and goes on from there, in both directions, and the total counts no further than the page looked", async () => {
    const opened = await openWithLongLog();
    const first = await pageOf(opened, "?site=o");
    const second = await pageOf(opened, `?site=o&after=${first.next}`);
    const back = await pageOf(opened, `?site=o&back=${second.previous}`);
    const again = await pageOf(opened, `?site=o&back=${back.previous}`);
    const total = await (await opened.get("/data/activity/total?site=o")).json();

    expect([first, second, back, again].map((page) => [names(page), page.stopped, page.previous, page.next])).toEqual([
      [["docs"], true, null, "9"],
      [["report"], false, "2", null],
      [[], true, String(AUDIT_WINDOW + 2), "3"],
      [["docs"], false, null, String(AUDIT_WINDOW + 8)],
    ]);
    expect(total).toEqual({ ok: true, total: 1, whole: false });
  });

  // Drift: a page with no entry names the place beside the one it was asked with; at the log's first entry that is no place an address can name, and following it would be refused.
  test("a page with no entry at the log's start offers no way the address could not name", async () => {
    const opened = await openConsole();
    const [on, back] = [await pageOf(opened, "?site=o&after=1"), await pageOf(opened, "?site=o&dir=asc&back=1")];

    expect([on.entries, on.previous, on.next, back.entries, back.previous, back.next]).toEqual([[], null, null, [], null, null]);
  });

  // Drift: a file that stopped looking would end like the whole log, and the entries behind the stop would be in no file; a next file from another place than the stop would repeat or skip entries.
  test("a file ends where its reading stopped and says the log holds more, and the next file goes on from that place to the log's end", async () => {
    const opened = await openWithLongLog();
    const next = await (await opened.get("/data/activity/download/next?site=o")).json();
    const files = [await opened.get("/data/activity/download?site=o&format=jsonl&part=1"), await opened.get("/data/activity/download?site=o&format=jsonl&part=2&after=9")];
    const lines = await Promise.all(files.map(async (file) => (await file.text()).trimEnd().split("\n")));
    const end = await (await opened.get("/data/activity/download/next?site=o&after=9")).json();

    expect([next, end]).toEqual([
      { ok: true, from: String(AUDIT_WINDOW + 9), after: "9" },
      { ok: true, from: "9", after: null },
    ]);
    expect(lines.map((file) => file.map((line) => (JSON.parse(line) as { readonly site?: string; readonly note?: string }).site ?? line))).toEqual([
      ["docs", `{"note":"Searched ${AUDIT_WINDOW.toLocaleString("en-US")} entries of the log. It holds more: download the next part."}`],
      ["report"],
    ]);
  });
});
