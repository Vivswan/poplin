import { describe, expect, test } from "bun:test";

import type { NotFoundAbout } from "../../../core/src/actions/records";
import manifest from "../../package.json" with { type: "json" };
import { type Problem, problemLines, problemOf } from "../../src/commands/problems";
import { foldedText } from "../../src/local/screen";

/** What the sentence of a `not_found` about each thing names: the thing itself, as a person calls it. A thing with no word here does not compile. */
const NAMED: Readonly<Record<NotFoundAbout, string>> = { upload: "upload", path: "file", route: "route" };

/** A `not_found` as the API answers one, in the API's own sentence, about `about` where one is named. */
function notFound(about?: string): Problem {
  const failure = { kind: "refused", status: 404, code: "not_found", message: "there is no such thing here" } as const;

  return problemOf(about === undefined ? failure : { ...failure, about });
}

describe("a hint that says to report it", () => {
  // Drift: the pages link the place of a report, and a terminal shows no link. A hint without the address sends a person to look for it, and one written by hand could name another place than the package does.
  test.each([
    ["version_refused", undefined],
    ["release_refused", "digest_differs"],
    ["release_refused", "other_version"],
  ] as const)("%s, about %s, ends in the address the package names for reports, and folds inside 80 columns", (code, about) => {
    const [, hint = ""] = problemLines(problemOf({ kind: "refused", status: 409, code, message: "refused", about }));

    expect([hint.endsWith(`report it at ${manifest.bugs.url}`), foldedText(hint).split("\n").filter((row) => row.length > 80)]).toEqual([true, []]);
  });
});

describe("what a not_found is about", () => {
  // Drift: a thing's words fall back to the row's, so a route or a file is said to be a site that is missing, with the thing's name after a colon and the hint to list the sites.
  test.each(Object.entries(NAMED))("about %s, the sentence names the %s, and neither line says a site is missing or lists the sites", (about, named) => {
    const [sentence = "", hint = ""] = problemLines(notFound(about));

    expect([sentence.toLowerCase().includes(named), sentence.startsWith("Site not found"), sentence.endsWith(`: ${about}`), hint.includes("poplin list")]).toEqual([true, false, false, false]);
  });

  // Drift: the one example in full: a CLI that calls a route its install lacks sends the person to the doctor, with the version named as the likely cause, not to the sites.
  test("about a route, the lines name the install's missing route and the doctor", () => {
    expect(problemLines(notFound("route"))).toEqual(["The install has no route for the request", "See: poplin doctor (the install may be of another version than this CLI)"]);
  });

  // Drift: the words of the things above displace a site's own, and a missing site stops saying so.
  test("about nothing is a site, and reads as before", () => {
    expect(problemLines(notFound())).toEqual(["Site not found", "See: poplin list"]);
  });
});
