// The guard checks a literal that is a command line or a hint: an invocation starts at `poplin` or `npx poplin` at the literal's start, after a newline, or after a hint prefix (a word ending in a colon,
// `Run`, or `rerun`) and a space; it ends at the next newline or the literal's end, so a literal yields one invocation per line. Prose that quotes one or more invocations mid-sentence, a flag value that
// spells the program name, a command word computed in an expression, and cross-flag dependencies are out of scope.

// What it catches: a help example, a usage, or a hint still written by hand that the parser refuses for a word that runs no command or a flag no command declares, named by file and line in the parser's
// words. A hint the writer renders is held by its types and is not read here, and a comment is not read. The words of an invocation are split as a shell splits them and handed to the parser, whose verdict
// is the guard's: a command that works at a provider is handed on unread, as the parser does for a person, and any other refusal, a placeholder where a site should be or a sentence's words after the
// command, is none of the guard's. A placeholder stays one word, a template expression stands in as one opaque word, and a line whose command's word is either is out of scope with every word of it.
// A `poplin` of prose after a colon, as in `yourself: poplin cannot quote this email`, is allowed by its file and its phrase; an allowed phrase no literal holds any more is named.

// Out of scope, read as nothing: a quoted flag value equal to the program name; a command word computed inside an expression, and with it every word of its line; a flag an expression completes, left out
// of its line; the positional topic of `help`, which the parser names as a command when it is a placeholder; a shell quote inside a word the writer is given; a `#` and the shell's wider syntax, which the
// shared split reads as the shell does; and a template literal type, which is a type and no string.
// A word typed as a runtime string, a provider's id or a setting's key, is the caller's: the writer's types hold literal words alone, and the guard reads no writer call.

// The two guards that find command lines in a printed text read a word that is no command as prose; here such a word is the finding, since a command renamed in the table leaves exactly one behind.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { plantedRepository, repositoryFiles } from "../../../../tests/support/repository-files";
import { type Literal, lineAt, scanSource, textOf } from "../../../../tests/support/source-literals";
import { COMMANDS, type CommandSpec, commandLine } from "../../src/commands/command-table";
import { parseCommand, splitWords, UNKNOWN } from "../../src/commands/line/parse-command";
import { looksLikePath } from "../../src/commands/line/util";
import { commandWordOf, FILLED, SOURCE_SPELLING, words } from "./support/command-line";

/** The repository this file sits in. */
const ROOT = join(import.meta.dir, "../../../..");

/** The folder whose source is read, from the root. */
const PLACE = "packages/cli/src/";

/** Where an invocation starts in one line of a literal: at the program's name, a version after it or not, at the line's start or after a hint's prefix, a word ending in a colon, `Run`, or `rerun`. */
const INVOCATION = new RegExp(`(?:^|\\S+: |\\b(?:Run|rerun) )${SOURCE_SPELLING.source}`);

/** A placeholder a hint writes for a word, `<site>` or `<public name>`, and the quotes of a shell, each kept apart by a split at them: a placeholder outside the quotes is quoted before the shell split, so it stays one word. */
const PLACEHOLDER_OR_QUOTE = /(<[^<>]+>|["'])/;

/** The word that stands for a template's expression in a line, so the words around it keep their places: a flag's value where one takes a value, a positional otherwise. */
const EXPRESSION = "<expression>";

/** A site label the parser reads, for the lines the type test renders. */
const LABEL = "report--k3f9x2ab71qz";

/** The `poplin` of prose after a colon in the CLI's source, by file and phrase: each names the program and no command. */
const PROSE: readonly (readonly [file: string, phrase: string])[] = [["packages/cli/src/install/line/command.ts", "yourself: poplin cannot quote this email safely"]];

/** One invocation a literal spells: where it is, the literal's whole text and where in it the program's name stands, and the words after the program as the parser is handed them. */
interface Spelled {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly at: number;
  readonly words: readonly string[];
}

/** The line with each placeholder outside a quoted span quoted, so the shell split keeps it one word; one inside a span is one word already. */
function quotedPlaceholders(line: string): string {
  let quote: string | undefined;

  return line
    .split(PLACEHOLDER_OR_QUOTE)
    .map((piece) => {
      if (piece === '"' || piece === "'") {
        if (quote === undefined) quote = piece;
        else if (quote === piece) quote = undefined;

        return piece;
      }

      return quote === undefined && piece.startsWith("<") ? `'${piece}'` : piece;
    })
    .join("");
}

/**
 * The words of an invocation as the parser is handed them: a placeholder as it is, an expression as the one opaque word that stands for it, a flag an expression completes left out, a path whole, and any
 * other word with a sentence's mark after it taken off. None where the first word that is no flag, as the parser splits them, or the topic after `help`, is a placeholder or an expression: the words of such
 * a line are out of scope.
 */
function handed(tokens: readonly string[]): string[] | undefined {
  const worded = tokens.flatMap((token) => {
    const bare = token.replaceAll(FILLED, "");
    if (bare === "") return [EXPRESSION];

    if (bare !== token && bare.startsWith("-")) return [];

    return [bare.startsWith("<") || looksLikePath(bare) ? bare : commandWordOf(bare)];
  });

  const { positionals } = splitWords(worded);
  const named = positionals[0] === "help" ? positionals[1] : positionals[0];
  return named?.startsWith("<") ? undefined : worded;
}

/** The invocations a literal spells, one at most for each line of its text: the words from the program's name to the line's end, as a shell splits them. */
function spelledIn(file: string, literal: Literal): Spelled[] {
  const text = textOf(literal, FILLED);
  const lines: Spelled[] = [];
  let from = 0;

  for (const line of text.split("\n")) {
    const match = INVOCATION.exec(line);
    const at = from + (match?.index ?? 0);
    from += line.length + 1;
    if (match === null) continue;

    const handedWords = handed(words(`poplin ${quotedPlaceholders(line.slice(match.index + match[0].length))}`));
    if (handedWords !== undefined) lines.push({ file, line: lineAt(literal, at, FILLED), text, at, words: handedWords });
  }

  return lines;
}

/** Every invocation the literals of the CLI's source spell, in a repository at `root`. */
function spelledLines(root: string): Spelled[] {
  const files = repositoryFiles(root).filter((path) => path.startsWith(PLACE) && path.endsWith(".ts"));

  return files.flatMap((file) => scanSource(readFileSync(join(root, file), "utf8"), file).literals.flatMap((literal) => spelledIn(file, literal)));
}

/** Whether the program's name of a spelled invocation stands inside a phrase of its literal. */
function inPhrase(spelled: Spelled, phrase: string): boolean {
  for (let from = spelled.text.indexOf(phrase); from >= 0; from = spelled.text.indexOf(phrase, from + 1)) {
    if (from <= spelled.at && spelled.at < from + phrase.length) return true;
  }

  return false;
}

/** What the parser refuses an invocation for, where the refusal is the guard's: a word that runs no command, or a flag no command declares. */
function unknownIn(spelled: Spelled): string[] {
  const parsed = parseCommand(spelled.words);
  if (parsed.kind !== "usage-error" || !Object.values(UNKNOWN).some((start) => parsed.message.startsWith(start))) return [];

  return [`${spelled.file}:${spelled.line}: ${parsed.message}`];
}

/** Every invocation the parser refuses for its command or a flag, as `<file>:<line>: <the refusal>`, less the spellings inside a phrase of prose; an allowed phrase no spelled literal of its file holds is named too. */
function violations(spelled: readonly Spelled[], prose: readonly (readonly [file: string, phrase: string])[]): string[] {
  const isProse = (line: Spelled): boolean => prose.some(([file, phrase]) => file === line.file && inPhrase(line, phrase));
  const found = spelled.filter((line) => !isProse(line)).flatMap(unknownIn);
  const stale = prose.filter(([file, phrase]) => !spelled.some((line) => line.file === file && inPhrase(line, phrase))).map(([file, phrase]) => `allowed, but no longer found: ${file}: ${phrase}`);

  return [...found, ...stale].sort();
}

describe("every command line or hint written in the CLI's source is one the parser reads", () => {
  // Drift: a command renamed or a flag removed in the table leaves a help example, a usage, or a hint naming the old word, and the parser refuses what the hint says to type.
  test("drift: the parser refuses no literal invocation for its command or a flag, and the table's own examples are among the literals read", () => {
    const spelled = spelledLines(ROOT);
    const examples = COMMANDS.flatMap((spec: CommandSpec) => spec.examples);

    expect(violations(spelled, PROSE)).toEqual([]);
    expect(examples.filter((example) => !spelled.some((line) => line.text === example))).toEqual([]);
  });

  // Control: a guard that names nothing passes forever. One line for each shape the scope names is caught by its file and line in the parser's words, or passed for the reason beside it; a line the scope
  // leaves out, prose, a mid-sentence quote, a comment, passes unread; two hints on two lines of one literal are two invocations; a flag an expression completes hides nothing after it, and a placeholder
  // inside a quoted value stays the value.
  test("the guard names what the parser refuses at a line's start, after a version, a colon, Run, or rerun, and on a second line, skips a placeholder command, and passes what the parser reads and what the scope leaves out", () => {
    const file = "packages/cli/src/commands/planted.ts";
    const planted = [
      'const a = "poplin lst";',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the line is source under test, a versioned invocation of a misspelled command
      "const b = `npx poplin@${version} dctor --repair`;",
      'const c = "Fix: poplin set <site> --pubic";',
      'const d = "See: poplin <command> report --public";',
      'const e = "poplin list -x";',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the line is source under test, a flag's value filled by a template before a misspelled command
      "const f = `poplin --machine ${machine} lst`;",
      'const g = "poplin set report --title \\"Q3 --draft\\"";',
      'const h = "poplin --full-help";',
      'const i = "poplin help doctor --repair";',
      'const j = "poplin install somewhere --whatever";',
      'const k = "poplin C:";',
      "// See: poplin bogus",
      'const l = "Install poplin in your account";',
      'const m = "Run \\"poplin lst\\" then \\"done\\"";',
      'const n = config.default / 2; const o = "poplin lst";',
      'const p = "No request was sent. Fix: poplin login --server <url> if the URL changed";',
      'const q = "poplin ./demo --unlistd --expires 7d";',
      'const r = "Run npx poplin dctor --repair";',
      'const s = "remove it and rerun poplin lgin";',
      'const t = "More options: poplin doctor --hlp";',
      'const u = "Fix: poplin list --trash\\nSee: poplin lst";',
      "const v = `poplin list\npoplin lst`;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the line is source under test, a flag an expression completes before a flag the command lacks
      "const w = `poplin list --${flag} --bogus`;",
      "const x = \"poplin set report --title '<Q3 --draft>'\";",
    ];
    using tree = plantedRepository({ [file]: planted.join("\n") });

    expect(violations(spelledLines(tree.path), [])).toEqual(
      [
        `${file}:1: Unknown command "lst"`,
        `${file}:2: Unknown command "dctor"`,
        `${file}:3: Unknown option --pubic`,
        `${file}:5: Unknown option -x`,
        `${file}:6: Unknown command "lst"`,
        `${file}:15: Unknown command "lst"`,
        `${file}:17: Unknown option --unlistd`,
        `${file}:18: Unknown command "dctor"`,
        `${file}:19: Unknown command "lgin"`,
        `${file}:20: Unknown option --hlp`,
        `${file}:21: Unknown command "lst"`,
        `${file}:23: Unknown command "lst"`,
        `${file}:24: Unknown option --bogus`,
      ].sort(),
    );
  });

  // Control: the prose exemption covers the one spelling inside its phrase, and names a phrase no literal holds.
  test("a spelling inside an allowed phrase passes, one outside it is named, and a stale phrase is named", () => {
    const file = "packages/cli/src/commands/planted.ts";
    using tree = plantedRepository({ [file]: 'const a = "append it yourself: poplin cannot quote it";\nconst b = "See: poplin lst";' });

    expect(violations(spelledLines(tree.path), [[file, "yourself: poplin cannot quote"], [file, "poplin gone"]])).toEqual([`allowed, but no longer found: ${file}: poplin gone`, `${file}:2: Unknown command "lst"`]);
  });

  // Control: a command on a later line of a template is reported on that line of the file, where a line break an escape spells stays on the literal's own line, before a real break or not.
  test("the line named is the file's line of the command, inside a template over several lines, with an escape's break before a real one", () => {
    const file = "packages/cli/src/commands/planted.ts";
    using tree = plantedRepository({ [file]: 'const a = `first\nSee: poplin lst`;\nconst b = "Fix:\\npoplin lst";\nconst c = `a\\n\nSee: poplin lst`;' });

    expect(violations(spelledLines(tree.path), [])).toEqual([`${file}:2: Unknown command "lst"`, `${file}:3: Unknown command "lst"`, `${file}:5: Unknown command "lst"`]);
  });
});

describe("commandLine", () => {
  /** A command that is one of two, as a hint may name one: what the type lets through must hold for both. */
  const either: "login" | "list" = COMMANDS.length > 0 ? "login" : "list";

  /** A flag that may be absent, as a hint may carry one: each word it may be is checked on its own. */
  const maybe: "--bogus" | undefined = COMMANDS.length > 0 ? "--bogus" : undefined;

  /** A flag that takes a value and may be absent: the word after it is its value whenever it is there. */
  const valued: "--machine" | undefined = COMMANDS.length > 0 ? "--machine" : undefined;

  /** A command that is one of two, of which one takes `--title`: a flag of one member is no flag of the hint. */
  const titled: "set" | "list" = COMMANDS.length > 0 ? "list" : "set";

  /** Flags of any number, as a list of unknown length: no place of a hint is known for them. */
  const extra: "--publisher"[] = COMMANDS.length > 0 ? ["--publisher"] : [];

  // Drift: the words of a hint are what a person types next, so the type refuses what the parser refuses. A type widened to any string would let a line through unseen, and the typecheck fails here on the directive left unused.
  test("its type refuses what the parser refuses: a command the table lacks, a flag its command lacks, a value where a switch stands, a flag of one command of two, a value flag last, absent, empty, or blank, and a word the shell would split", () => {
    const refused = [
      // @ts-expect-error `lst` runs no command of the table
      commandLine("lst"),
      // @ts-expect-error `show` declares no `--trash`
      commandLine("show", LABEL, "--trash"),
      // @ts-expect-error `--trash` takes no value
      commandLine("list", "--trash all"),
      // @ts-expect-error `--trash` is a flag of `list` alone
      commandLine(either, "--trash"),
      // @ts-expect-error `--to` takes a value, so it ends no hint
      commandLine("update", "--to"),
      // @ts-expect-error the word after `--server` is its value, never a flag
      commandLine("login", "--server", "--json"),
      // @ts-expect-error a value is never absent
      commandLine("update", "--to", undefined),
      // @ts-expect-error a value is never empty
      commandLine("update", "--to", ""),
      // @ts-expect-error a value is never blank
      commandLine("update", "--to", " "),
      // @ts-expect-error a flag that may be absent is checked as the flag it may be
      commandLine("list", maybe),
      // @ts-expect-error the word after a flag that may take a value is its value whenever the flag is there
      commandLine("login", valued, "--json"),
      // @ts-expect-error a positional holds no flag after a blank
      commandLine("show", "report --trash"),
      // @ts-expect-error a value holds no flag after a blank
      commandLine("update", "--to", "0.2.0 --bogus"),
      // @ts-expect-error a placeholder is one word, with no flag between two
      commandLine("show", "<site> --trash <value>"),
      // @ts-expect-error a placeholder holds no flag after a blank
      commandLine("list", "<foo --bogus>"),
      // @ts-expect-error no word holds a semicolon, which the shell reads as a second command
      commandLine("list", "foo;--bogus"),
      // @ts-expect-error `--title` is a flag of `set` alone, its value or not
      commandLine(titled, "--title", "foo"),
      // @ts-expect-error a list of unknown length has no places to check
      commandLine("login", "--machine", "--json", ...extra),
    ];
    const read = [commandLine("set", LABEL, "--public"), commandLine(either, "--json"), commandLine("login", valued, "ci-runner")];

    expect(refused.map((line) => parseCommand(words(line)).kind)).toEqual(refused.map(() => "usage-error"));
    expect(read.map((line) => parseCommand(words(line)).kind)).toEqual(["set", either, "login"]);
  });

  // Drift: a word with a second flag inside it would carry that flag past the check of the first; the shell splits the words at any blank, so the line is one the parser takes, and the type alone refuses the shape.
  test("its type refuses a word that holds a second flag after a space or a tab, which the shell would split in two", () => {
    const split = [
      // @ts-expect-error a flag's value is a word of its own
      commandLine("rollback", LABEL, "--to 4 --json"),
      // @ts-expect-error a flag is one word, whatever blank follows it
      commandLine("list", "--trash\t--json"),
    ];

    expect(split.map((line) => parseCommand(words(line)).kind)).toEqual(["rollback", "list"]);
  });
});
