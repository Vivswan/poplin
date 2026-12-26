// A command line written as one string in a fixture, split the way a shell would split it.

import { COMMANDS, PROVIDER_COMMANDS } from "../../../src/commands/command-table";
import { splitWords } from "../../../src/commands/line/parse-command";
import { looksLikePath } from "../../../src/commands/line/util";
import { FOLDER_PLACEHOLDER } from "../../../src/commands/install/publish-ways";
import { parse, quote } from "shell-quote";

/**
 * Split a fixture line into the words after `poplin`, as a shell would: the library reads quotes wherever they stand in a word, the shell's `'o'\\''b'` spelling, an escaped space, an escaped quote inside a quoted word,
 * and an empty quoted word; what is no word, an operator or a comment, is left out, a glob kept as its pattern. A variable is written back as `$` and its name, the braces of `${name}` gone, since the library hands
 * the environment given the bare name; a fixture that needs `${` as typed single-quotes it.
 *
 * @param line - a command line that starts with `poplin`
 */
export function words(line: string): string[] {
  return parse(line, (name) => `$${name}`)
    .flatMap((entry) => {
      if (typeof entry === "string") return [entry];

      return "pattern" in entry ? [entry.pattern] : [];
    })
    .slice(1);
}

/** A value as a fixture line carries it whole, a path with backslashes or spaces among them: the library's own quoting, which `words` reads back as the one word; a plain word stays as it is. */
export function word(value: string): string {
  return quote([value]);
}

/** What stands for an expression a template fills in, in a text of source as its string reads: a character no word is made of, so a word of it alone is an expression, and a word that holds one keeps its own letters beside it. */
export const FILLED = "\u0000";

/** The names of poplin's commands, as the command table has them, the ones at a provider included. */
const COMMAND_NAMES: ReadonlySet<string> = new Set([...COMMANDS, ...PROVIDER_COMMANDS].map((command) => command.name));

/** What closes a string or a sentence after a command's word: quotes, brackets, and punctuation, which are none of the word. */
const AFTER_WORD = /["'`)\]}>,;:.?!]+$/;

/** The word after the program's name as a command line writes it, with what closes a string or a sentence after it taken off; a word of such marks alone, `.` or `..`, is kept whole, as it is a path. */
export function commandWordOf(word: string): string {
  const stripped = word.replace(AFTER_WORD, "");

  return stripped === "" ? word : stripped;
}

/** The quote that opens the command's words, right before the program's name: `"` or `'`; anything else there, a space or a bracket, opens none. */
function quoteOf(before: string | undefined): string | undefined {
  return before === '"' || before === "'" ? before : undefined;
}

/** The command's word of the words after the program's name: the first past the leading options and their values, as the parser itself splits them; `undefined` where only options follow. */
function commandWordIn(tokens: readonly string[]): string | undefined {
  return splitWords(tokens).positionals[0];
}

/** A quote of a text that no backslash escapes, either kind. */
const QUOTE = /(?<!\\)["']/g;

/** Whether a text's last word is the command's, past the leading options and their values, so a quote right after it closes the command from before the program's name. */
function endsWithCommandWord(text: string): boolean {
  const read = words(`poplin ${text}`);

  return read.length > 0 && commandWordIn(read) === read.at(-1);
}

/**
 * The words' text cut where a quote of the text around closes them, so the reader pairs it with none of the line's: at the first unescaped close of the quote that opened right before the program's name; or, with
 * none opened there, before a quote that stands outside the text's own quoted spans, right after the command's word, as it closes a quote from before; a quote that opens inside the text, a value's, is the shell's
 * and stays, with its close.
 */
function closed(rest: string, before: string | undefined): string {
  const opened = quoteOf(before);
  if (opened !== undefined) {
    const close = [...rest.matchAll(QUOTE)].find((match) => match[0] === opened)?.index ?? -1;

    return close < 0 ? rest : rest.slice(0, close);
  }

  let inside: string | undefined;
  for (const match of rest.matchAll(QUOTE)) {
    if (inside !== undefined) {
      inside = match[0] === inside ? undefined : inside;
    } else if (/\S/.test(rest.charAt(match.index - 1)) && endsWithCommandWord(rest.slice(0, match.index))) {
      return rest.slice(0, match.index);
    } else {
      inside = match[0];
    }
  }

  return rest;
}

/**
 * Whether a word is a command's, the one decision of both guards: an expression a template fills in, alone; a command of the table, with or without such an expression beside it;
 * or a path, by the CLI's own rule for a publish with no command word, as typed or with what closes a string or a sentence taken off. An empty word is none.
 */
function isCommandWord(word: string | undefined): boolean {
  if (word === undefined || word === "") return false;

  const bare = commandWordOf(word).replaceAll(FILLED, "");

  return bare === "" || COMMAND_NAMES.has(bare) || looksLikePath(bare) || looksLikePath(word.replaceAll(FILLED, ""));
}

/** The folder the by-hand publish leaves for the person, as a word the shell keeps whole and the path rule takes: the angle brackets would otherwise be the shell's redirections, and the word between them a stranger. */
const PLACEHOLDER_PATH = `'./${FOLDER_PLACEHOLDER}'`;

/**
 * Whether a text after the program's name is a command line, a printed line's or a string of source's as it reads: its words as a shell reads them, across any run of whitespace, cut where a quote of the text
 * around closes them, the command's word deciding, so prose after a command's words is none of it. The by-hand publish's placeholder folder is a path, as the publish it stands in is.
 *
 * @param before - the character right before the program's name, where there is one
 */
function readsAsCommand(rest: string, before: string | undefined): boolean {
  return isCommandWord(commandWordIn(words(`poplin ${closed(rest, before).replaceAll(FOLDER_PLACEHOLDER, PLACEHOLDER_PATH).replace(/\s+/g, " ").trim()}`)));
}

/** What may not stand right before the program's name, or before a command of its, for the words to be poplin's own: a letter, a digit, a dot, or a dash, as `my-poplin` and `pnpx` have. */
export const BEFORE_NAME = "(?<![\\w.-])";

/**
 * The program's name as a command line writes it, wherever it sits in a text, a longer name such as `my-poplin` aside: `npx` before it or not, which the first group holds; a version after it, as `version`
 * spells one; then whitespace, or the text's end.
 */
export function spellingOf(version: string): RegExp {
  return new RegExp(`${BEFORE_NAME}(npx\\s+)?poplin(?:${version})?(?=\\s|$)`, "g");
}

/** The program's name as a source writes it, the guards' spelling with the versions a source spells: `@latest`, `@` and an expression's placeholder, or a placeholder right after the name. */
export const SOURCE_SPELLING: RegExp = spellingOf(`@(?:${FILLED}|[\\w.-]+)+|${FILLED}`);

/**
 * Whether a spelling of the program in a text is a command line, the one rule of both guards: with `npx` before it, by itself, so it may end the text; bare, by the words after it, read so far, so none at the
 * text's end.
 */
export function commandLineAt(text: string, match: RegExpExecArray, bound = Number.POSITIVE_INFINITY): boolean {
  const from = match.index + match[0].length;

  return match[1] !== undefined || readsAsCommand(text.slice(from, from + bound), text[match.index - 1]);
}
