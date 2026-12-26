// The strings of a TypeScript source as the parser reads them, for a guard of the tree that reads the code apart from its comments, or each string apart from its quotes: a `//` inside a string or a
// regular expression opens no comment, a `/` after a name divides, and a template is read as its pieces, an expression between each two.
//
//   withoutComments   the source with every comment blanked in its place, for a guard that reads the code
//   scanSource        the text outside the comments and the literals, each blanked in its place, and every literal as its string reads, a template's pieces apart and its expressions left in the text outside
//
// An offset is an index into the source string, as the parser gives it. A template literal type is a type, and none of the strings read here.

import { parseSync, Visitor } from "oxc-parser";

/** A piece of a literal as its string reads: a whole string, or a template's text between two of its expressions; where it stands in the source, the line it begins on, and its source text, quotes and escapes as written. */
interface Piece {
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly text: string;
  readonly raw: string;
}

/** A string or a whole template of the source as its string reads: one piece, or a template's pieces, an expression between each two. */
export type Literal = readonly Piece[];

/** Where a comment or a piece stands in the source, as offsets into its text. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** The line an offset of a text is on, counted from one. */
export function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split("\n").length;
}

/** The text with the characters of a span made spaces, its line breaks kept, so every offset stays. */
function blanked(text: string, span: Span): string {
  return `${text.slice(0, span.start)}${text.slice(span.start, span.end).replace(/[^\n]/g, " ")}${text.slice(span.end)}`;
}

/** Every string and template of a parsed source, as its string reads, a template's pieces apart. */
function literalsOf(source: string, program: ReturnType<typeof parseSync>["program"]): Literal[] {
  const pieceAt = (span: Span, text: string): Piece => ({ start: span.start, end: span.end, line: lineOf(source, span.start), text, raw: source.slice(span.start, span.end) });
  const literals: Literal[] = [];
  new Visitor({
    Literal: (node) => {
      if (typeof node.value === "string") literals.push([pieceAt(node, node.value)]);
    },
    TemplateLiteral: (node) => {
      literals.push(node.quasis.map((piece) => pieceAt(piece, piece.value.cooked ?? piece.value.raw)));
    },
  }).visit(program);

  return literals;
}

/**
 * The source with every comment blanked in its place, each character a space, so the code keeps its offsets. A source that does not parse whole, a planted fragment of code, keeps the comments the parser read.
 *
 * @param file - the file's name, whose ending says whether the source is TypeScript or JavaScript, with JSX or without
 */
export function withoutComments(source: string, file: string): string {
  return parseSync(file, source).comments.reduce(blanked, source);
}

/**
 * The source as a guard that reads its strings takes it: the text outside, with every comment and every piece of a literal blanked in its place, so what remains keeps its offsets and a template's expressions
 * stay in it; and each literal as its string reads, a template's pieces apart, a string inside a template's expression a literal of its own. A source that does not parse whole is read as far as it parses.
 *
 * @param file - the file's name, whose ending says whether the source is TypeScript or JavaScript, with JSX or without
 */
export function scanSource(source: string, file: string): { readonly outside: string; readonly literals: readonly Literal[] } {
  const { comments, program, errors } = parseSync(file, source);
  // A source the parser read no statement of has no strings to give: a guard that took that for a source without strings would pass on it, so it is thrown instead.
  const [error] = errors;
  if (error !== undefined && program.body.length === 0) throw new Error(`${file}: ${error.message}`);

  const literals = literalsOf(source, program);

  return { outside: [...comments, ...literals.flat()].reduce(blanked, source), literals };
}

/** The text of a literal, its pieces joined by a placeholder, one for each expression. */
export function textOf(literal: Literal, placeholder: string): string {
  return literal.map((piece) => piece.text).join(placeholder);
}

/** The piece an offset of a literal's text falls in, with the offset inside the piece; the last piece, at its end, for an offset past the text. */
function pieceOf(literal: Literal, offset: number, placeholder: string): { readonly piece: Piece; readonly inside: number } | undefined {
  let from = 0;
  for (const piece of literal) {
    if (offset <= from + piece.text.length) return { piece, inside: offset - from };

    from += piece.text.length + placeholder.length;
  }

  const last = literal.at(-1);

  return last === undefined ? undefined : { piece: last, inside: last.text.length };
}

/** The line an offset of a literal's text is reported on: the line the piece it falls in begins on; a line break inside the piece, the file's own or an escape's, moves nothing. */
export function lineIn(literal: Literal, offset: number, placeholder: string): number {
  return pieceOf(literal, offset, placeholder)?.piece.line ?? 1;
}

/** How many characters of the source an escape at `at` takes: `\x` and two, `\u` and four or a braced run, any other and one. */
function escapeLength(raw: string, at: number): number {
  const kind = raw[at + 1];
  if (kind === "x") return 4;

  if (kind !== "u") return 2;

  return raw[at + 2] === "{" ? raw.indexOf("}", at) + 1 - at : 6;
}

/** How many line breaks the source text of a piece holds before an offset of its text: the source read past the piece's opening mark, an escape as the one character it stands for, a continuation of the line as none. */
function breaksBefore(raw: string, inside: number): number {
  let breaks = 0;
  let at = 1;
  let cooked = 0;

  while (cooked < inside && at < raw.length) {
    const char = raw[at];
    if (char === "\n") breaks += 1;

    if (char !== "\\") {
      at += 1;
      cooked += 1;
      continue;
    }

    // A backslash before a line break continues the line: the break is the source's and no character of the text.
    if (raw[at + 1] === "\n") {
      breaks += 1;
      at += 2;
      continue;
    }

    at += escapeLength(raw, at);
    cooked += 1;
  }

  return breaks;
}

/** The line of the file an offset of a literal's text is on: the piece's line, and the line breaks of the piece's source text before the offset, an escape's own break on no line of its own. */
export function lineAt(literal: Literal, offset: number, placeholder: string): number {
  const found = pieceOf(literal, offset, placeholder);
  if (found === undefined) return 1;

  return found.piece.line + breaksBefore(found.piece.raw, found.inside);
}
