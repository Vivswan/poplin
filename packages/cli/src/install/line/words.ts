// The words after an install command, read once with the runtime's `parseArgs` as one inventory: every option of the family, the command's own and each provider's, and the provider as the first word that names one.
//
//   poplin <command>                         the list of providers, or on a terminal the question which
//   poplin <command> <provider> [options]    what the command's own reading makes of the options
//
// Every word of the line is one occurrence read off that one reading, in the line's order, and every refusal is read off the occurrences, in the product's words, with one line; the provider and the choices the line gave
// are known by then, and a word refused gives the line that goes on nothing. Nothing is read from disk or sent anywhere.

import { parseArgs } from "node:util";

import type { Given, OptionRow, Question, Token } from "../../../../core/src/install/installer";
import { HELP_FLAG, VERSION_FLAG } from "../../commands/command-table";
import { nearest } from "../../commands/line/util";
import { TOKEN_VARIABLE } from "../ask";
import { type Login, parseLogin } from "../../../../core/src/auth/logins";
import { commandWords, pointer, render, stepOf } from "./command";
import type { GivenToken, Known, Line, Missing, Parsed, Provider, Stop } from "../records";
import type { Unsettled } from "../report";

/** The word that ends the options: every word after it is an argument. */
const TERMINATOR = "--";

/** The options that make a run ask nothing. */
const ASK_NOTHING = ["yes", "token-stdin"] as const;

/** The token a run that asks nothing lacks, as a missing answer. */
const MISSING_TOKEN: Missing = { key: "token", name: "account token", give: `pass --token-stdin or set ${TOKEN_VARIABLE}` };

/** One command of the family, as its words are read. */
export interface CommandWords {
  /** The command as it is typed after `poplin`, such as `install`. */
  readonly name: string;

  /** The work the command does at a provider: a provider's options of another work alone are none of the line's. */
  readonly work: NonNullable<OptionRow["work"]>;

  /** The options of the command itself, which every provider takes. */
  readonly options: readonly OptionRow[];

  /** The options a person may reach for that belong elsewhere, each with the line that says where. */
  readonly elsewhere: Readonly<Record<string, string>>;

  /**
   * The options of another command a person may reach for, each with the fix that names that command: the line is read whole first, so the fix carries the line's place and choices.
   * An option whose fix names no command, or a fixed one, goes in `elsewhere`.
   */
  readonly strays?: Readonly<Record<string, (line: Line) => string>>;

  /** Set on a command whose line may leave the provider out where the package carries one: that provider's options are then the line's own. */
  readonly loneProvider?: true;
}

/** The environment the variables are read from. */
export type Variables = Readonly<Record<string, string | undefined>>;

/** The machine a line is read on: whether a person is there to answer, its `process.platform`, and its environment. */
export interface Machine {
  readonly canAsk: boolean;
  readonly platform: string;
  readonly env: Variables;
}

/** The options as they were typed, by name without the dashes: the value of one that takes a value, `true` for a switch. */
export type Typed = Map<string, string | true>;

/**
 * What the one reading of a line accepted: every option by name, the command's own and the providers' alike; whether the one JSON value was asked for, which a line refused answers in kind;
 * and the provider the line named, or the only one where the command's line may leave it out.
 */
interface Read {
  readonly typed: Typed;
  readonly provider: Provider | undefined;
  readonly json: boolean;
}

/** The package a line runs in: the only provider it carries, where it carries one; whether it carries several; and the machine's platform. */
interface Package {
  readonly sole: Provider | undefined;
  readonly several: boolean;
  readonly platform: string;
}

/** A line that names its provider, with the work of its command, the one its options were read by, and the package it runs in. */
export type Named = Read & Pick<Package, "several" | "platform"> & { readonly provider: Provider; readonly work: CommandWords["work"]; readonly strays: NonNullable<CommandWords["strays"]> };

/** The stop of a line written wrong: its first line says what is wrong, and a second, where there is one, what to do. */
export function usage(...lines: string[]): Stop {
  return { problem: "usage", exit: 2, lines };
}

/**
 * The options of a provider that the command of one work takes.
 *
 * @returns the provider's options of every work, and the ones of that work alone, in the provider's order
 */
export function optionsOf(provider: Provider, work: CommandWords["work"]): readonly OptionRow[] {
  return provider.options.filter((row) => row.work === undefined || row.work === work);
}

/** Every option of a line: the command's own, and the provider's of that work where the line has a provider. */
function inventoryOf(command: CommandWords, provider: Provider | undefined): readonly OptionRow[] {
  return [...command.options, ...(provider === undefined ? [] : optionsOf(provider, command.work))];
}

/**
 * What a line gives its provider to read: its own options as typed, and the environment.
 *
 * @returns the environment without the variable of each option that is of another work alone: such a variable answers nothing on this line, as its option is none of the line's
 */
function givenTo(provider: Provider, work: CommandWords["work"], typed: Typed, env: Variables): Given {
  const taken = optionsOf(provider, work);
  const others = provider.options.flatMap((row) => (taken.includes(row) || row.variable === null ? [] : [row.variable]));

  return { flags: typed, env: Object.fromEntries(Object.entries(env).filter(([name]) => !others.includes(name))) };
}

/** The place a provider reads off a line, whole or as far as the line gave it, a reading it refused included; `undefined` where it gave none. */
function placeRead(provider: Provider | undefined, work: CommandWords["work"], typed: Typed, env: Variables): unknown {
  if (provider === undefined) return undefined;

  const where = provider.read(givenTo(provider, work, typed, env));

  return where.ok ? where.where : where.at;
}

/**
 * One word of the line, as the one reading read it: a switch; an option with its value; a value option whose value is missing, since nothing, the terminator, or a flag of the line stood where its value would, that flag being a word
 * of its own; the word that names the provider; an argument, a word that names no provider or any word after the terminator, which says whether it came after; and an option the line does not take, one the runtime did not know
 * or one another provider declares.
 */
type Occurrence =
  | { readonly kind: "switch"; readonly flag: string }
  | { readonly kind: "valued"; readonly flag: string; readonly value: string }
  | { readonly kind: "missing"; readonly flag: string }
  | { readonly kind: "provider"; readonly provider: Provider }
  | { readonly kind: "argument"; readonly word: string; readonly after: boolean }
  | { readonly kind: "unknown"; readonly flag: string };

/** The flags of a line, each with what it takes: the value's name for a value option; `null` for a switch, the strays, the help, and the version among them. */
type Flags = ReadonlyMap<string, string | null>;

/** The flags a line takes: the command's own, the provider's of this work, the strays, the help, and the version. */
function flagsOf(command: CommandWords, provider: Provider | undefined): Flags {
  return new Map([...inventoryOf(command, provider).map((row) => [row.flag, row.value] as const), ...[...Object.keys(command.strays ?? {}), HELP_FLAG, VERSION_FLAG].map((flag) => [flag, null] as const)]);
}

/** Whether a value an option has is a flag by its head before its first `=`, among the flags given, or the terminator: no value, but the token it is. */
function isFlagOf(value: string, flags: { has(flag: string): boolean }): boolean {
  return value === TERMINATOR || flags.has(value.split("=")[0] ?? value);
}

/** One token of the runtime's reading of the words, in the line's order: an option by its name as typed with the value it took, if any, and whether joined by `=`; a word; or the terminator. */
type ArgToken =
  | { readonly kind: "option"; readonly index: number; readonly rawName: string; readonly value: string | undefined; readonly inlineValue: boolean | undefined }
  | { readonly kind: "positional"; readonly value: string }
  | { readonly kind: "option-terminator" };

/** The options as the runtime's reading declares them: a switch or a value option by its name, without the dashes. */
type Declared = Readonly<Record<string, { readonly type: "boolean" | "string" }>>;

/**
 * The runtime's tokens of the words, with every word a value option took as its value re-entering the stream as the token it is where it is one of the options declared, any provider's, or the terminator:
 * the option is left without its value, and the reading goes on from that word, which takes its own value from the next word under the ordinary rule. The runtime takes the next word as a value option's value
 * whatever it spells. A value joined by `=` never re-enters: the person typed it as a value.
 */
function lexed(args: readonly string[], options: Declared): ArgToken[] {
  const declared = new Set(Object.keys(options).map((name) => `--${name}`));
  const { tokens } = parseArgs({ args: [...args], options, strict: false, allowPositionals: true, tokens: true });
  const at = tokens.findIndex((token) => token.kind === "option" && token.inlineValue === false && token.value !== undefined && isFlagOf(token.value, declared));
  const taken = tokens[at];
  if (taken === undefined || taken.kind !== "option") return tokens;

  return [...tokens.slice(0, at), { ...taken, value: undefined, inlineValue: undefined }, ...lexed(args.slice(taken.index + 1), options)];
}

/** Whether a token ends the options: the terminator; every word after it is an argument. */
function endsOptions(token: ArgToken): boolean {
  return token.kind === "option-terminator";
}

/**
 * The word of one option as the runtime met it, before the terminator: the option as the line takes it or not, with its value, or missing where it has none; a switch given a value is one the line does not take,
 * but for a stray of another command, which is the stray whatever is joined to it, so that its fix names that command. A value joined by `=` that spells a flag of the line, or the terminator, is no value:
 * the option is missing it, and nothing re-enters.
 */
function wordsOf(token: Extract<ArgToken, { readonly kind: "option" }>, flags: Flags, strays: ReadonlySet<string>): Occurrence {
  const takes = flags.get(token.rawName);
  if (takes === undefined) return { kind: "unknown", flag: token.inlineValue === true ? `${token.rawName}=${token.value}` : token.rawName };

  if (takes === null) return token.value === undefined || strays.has(token.rawName) ? { kind: "switch", flag: token.rawName } : { kind: "unknown", flag: `${token.rawName}=${token.value}` };

  return token.value === undefined || isFlagOf(token.value, flags) ? { kind: "missing", flag: token.rawName } : { kind: "valued", flag: token.rawName, value: token.value };
}

/** The provider the line names: the first word before the terminator that names one; `undefined` where none does. */
function providerIn(tokens: readonly ArgToken[], providers: readonly Provider[]): Provider | undefined {
  let ended = false;
  for (const token of tokens) {
    const named = token.kind === "positional" && !ended ? providers.find((provider) => provider.id === token.value) : undefined;
    if (named !== undefined) return named;

    ended ||= endsOptions(token);
  }

  return undefined;
}

/**
 * Every word of the line as an occurrence, in the line's order: the options as the runtime met them, up to the terminator; the words, the first before the terminator that names the provider being the provider;
 * and after a terminator every option too, as a word.
 */
function occurrencesIn(tokens: readonly ArgToken[], flags: Flags, strays: ReadonlySet<string>, named: Provider | undefined): Occurrence[] {
  const found: Occurrence[] = [];
  let ended = false;
  let placed = false;
  const word = (text: string): Occurrence => {
    if (ended || placed || named === undefined || text !== named.id) return { kind: "argument", word: text, after: ended };

    placed = true;

    return { kind: "provider", provider: named };
  };
  for (const token of tokens) {
    if (token.kind === "positional") found.push(word(token.value));
    else if (token.kind === "option" && ended) found.push(word(token.rawName), ...(token.inlineValue === false && token.value !== undefined ? [word(token.value)] : []));
    else if (token.kind === "option") found.push(wordsOf(token, flags, strays));

    ended ||= endsOptions(token);
  }

  return found;
}

/** The one reading of a line: every word as an occurrence, the options accepted among them as the parsers read them, whether the one JSON value was asked for, and the provider the line names. */
interface Scanned extends Read {
  readonly occurrences: readonly Occurrence[];
  readonly flags: Flags;
}

/** How often each flag stands on the line, a switch, a value, or a value missing. */
function countsOf(occurrences: readonly Occurrence[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const one of occurrences) if (one.kind === "switch" || one.kind === "valued" || one.kind === "missing") counts.set(one.flag, (counts.get(one.flag) ?? 0) + 1);

  return counts;
}

/** The options accepted, as the parsers read them: each switch and each value given once; a value missing, a flag given twice, and an option the line does not take contribute nothing. */
function acceptedOf(occurrences: readonly Occurrence[]): Typed {
  const counts = countsOf(occurrences);
  const typed: Typed = new Map();
  for (const one of occurrences) {
    if ((one.kind === "switch" || one.kind === "valued") && counts.get(one.flag) === 1) typed.set(one.flag.slice(2), one.kind === "switch" ? true : one.value);
  }

  return typed;
}

/**
 * Say why an option is none of this line's: it belongs to another command, to the provider's variables, to another provider, or to nothing.
 *
 * @param provider - the provider the line names, which its help is of
 * @param lone - the provider whose options are the line's own where it names none
 */
function unknownOption(typed: string, command: CommandWords, provider: Provider | undefined, providers: readonly Provider[], lone: Provider | undefined): Stop {
  const [flag = typed, ...joined] = typed.split("=");
  const own = provider ?? lone;
  const elsewhere = Object.hasOwn(command.elsewhere, flag) ? command.elsewhere[flag] : own?.variableOnly.find((row) => row.flag === flag && row.work === command.work)?.fix;
  if (elsewhere !== undefined) return usage(`Unknown option ${flag}`, elsewhere);

  // A value joined to a switch of the line's own, as `--no-place=true` or `--help=foo`, is one it does not take, whoever else declares the switch: the flag is named, and the value is not repeated.
  const known = [...flagsOf(command, own).keys()];
  if (joined.length > 0 && known.includes(flag)) return usage(`${flag} takes no value`);

  const owner = providers.find((other) => other !== own && optionsOf(other, command.work).some((row) => row.flag === flag));
  if (owner !== undefined && provider !== undefined) return usage(`${flag} is an option of ${owner.id}, not of ${provider.id}`);

  if (owner !== undefined) return usage(`${flag} is an option of ${owner.id}`, `Usage: ${pointer(command.name, owner.id, flag)}`);

  // An option nothing has is unknown whatever is joined to it: the person's mistake is the option, not the value.
  const meant = nearest(flag, known);
  return usage(`Unknown option ${flag}`, meant === undefined ? `See: ${pointer(command.name, provider?.id, HELP_FLAG)}` : `Did you mean ${meant}?`);
}

/** The refusal of a first word that names no provider, with the nearest name where one is near. */
function unknownProvider(first: string, command: CommandWords, providers: readonly Provider[]): Stop {
  const meant = nearest(first, providers.map((one) => one.id));

  return usage(`Unknown provider ${JSON.stringify(first)}`, meant === undefined ? `See: ${pointer(command.name)}` : `Did you mean ${pointer(command.name, meant)}?`);
}

/**
 * Why a line is refused, read off its occurrences in the order a person fixes them: a word before the terminator that names no provider where the line must name one and none does, a value missing, a flag given twice,
 * then the first word that is none of the line's own, an option the line does not take or a word too many, in the line's order; `undefined` for a line that is read.
 *
 * @param named - the provider the line names; `lone` is the only one where the command's line may leave it out
 */
function refusalOf(scanned: Scanned, command: CommandWords, providers: readonly Provider[], named: Provider | undefined, lone: Provider | undefined): Stop | undefined {
  const { occurrences, flags } = scanned;
  const stray = occurrences.find((one) => one.kind === "argument" || one.kind === "unknown");
  if (named === undefined && lone === undefined && stray?.kind === "argument" && !stray.after) return unknownProvider(stray.word, command, providers);

  const missing = occurrences.find((one) => one.kind === "missing");
  if (missing !== undefined) return usage(`${missing.flag} requires a value`, `Usage: ${missing.flag} ${flags.get(missing.flag)}`);

  const twice = [...countsOf(occurrences)].find(([, count]) => count > 1);
  if (twice !== undefined) return usage(`${twice[0]} is given twice`);

  if (stray?.kind === "unknown") return unknownOption(stray.flag, command, named, providers, lone);

  return stray === undefined ? undefined : usage(`Unexpected argument ${JSON.stringify(stray.word)}`, `See: ${pointer(command.name, named?.id, HELP_FLAG)}`);
}

/** What a line was read as: the help of a provider or of the command, the version, a refusal with the provider and the options accepted, or the line read whole. */
type Reading = { readonly kind: "help"; readonly provider: Provider | undefined } | { readonly kind: "version" } | ({ readonly kind: "refused"; readonly refused: Stop } & Read) | ({ readonly kind: "read" } & Read);

/**
 * Read the words with the runtime's `parseArgs`, as one inventory: the command's own options, every provider's of this work, the strays, the help, and the version together, each flag declared once, nothing strict,
 * and every token kept in the line's order; a word a value option took as its value that is one of the options declared re-enters the reading as the token it is. Every word of the line is then one occurrence: the options
 * as they were met, each with its value or without one; the words that are no option, the first before the terminator that names a provider being the provider, read after every re-entry; and the options the runtime
 * did not know. Nothing is thrown, so the provider and the choices are known whatever the line is refused for; the help and the version are seen wherever their flags stand, before any refusal.
 */
function readWords(words: readonly string[], command: CommandWords, providers: readonly Provider[], lone: Provider | undefined): Reading {
  const inventory = onceByFlag([...command.options, ...providers.flatMap((one) => optionsOf(one, command.work))]);
  const options: Declared = Object.fromEntries([
    ...inventory.map((row) => [row.flag.slice(2), { type: row.value === null ? "boolean" : "string" }] as const),
    ...[...Object.keys(command.strays ?? {}), HELP_FLAG, VERSION_FLAG].map((flag) => [flag.slice(2), { type: "boolean" }] as const),
  ]);
  const tokens = lexed(words, options);
  const named = providerIn(tokens, providers);
  const flags = flagsOf(command, named ?? lone);
  const occurrences = occurrencesIn(tokens, flags, new Set(Object.keys(command.strays ?? {})), named);
  const asked = (flag: string): boolean => occurrences.some((one) => one.kind === "switch" && one.flag === flag);
  if (asked(HELP_FLAG)) return { kind: "help", provider: named };

  if (asked(VERSION_FLAG)) return { kind: "version" };

  const accepted: Read = { typed: acceptedOf(occurrences), provider: named ?? lone, json: asked("--json") };
  const refused = refusalOf({ ...accepted, occurrences, flags }, command, providers, named, lone);

  return refused === undefined ? { kind: "read", ...accepted } : { kind: "refused", refused, ...accepted };
}

/** One row per flag: the providers declare their options each for themselves, and the one reading of a line declares each flag once. */
function onceByFlag(rows: readonly OptionRow[]): readonly OptionRow[] {
  const seen = new Set<string>();

  return rows.filter((row) => (seen.has(row.flag) ? false : seen.add(row.flag)));
}

/** The answers a run that asks nothing lacks, as one stop that names each. */
export function lacking(missing: readonly Missing[]): Stop {
  return { problem: "missing_answer", exit: 2, missing };
}

/** A provider's open question, as the answer a run that asks nothing lacks. */
export function missingOf(question: Question<unknown>): Missing {
  return { key: question.key, name: question.name, give: question.give };
}

/**
 * Read the account token of the variable, checked by the provider.
 *
 * @returns the token; `undefined` for a variable that is not set or holds nothing; or the refusal of a token given twice, and of a variable that holds none
 */
function heldToken(read: Named, env: Variables): Token | undefined | Stop {
  const held = env[TOKEN_VARIABLE] ?? "";
  if (held === "") return undefined;

  if (read.typed.has("token-stdin")) return usage(`${TOKEN_VARIABLE} and --token-stdin are mutually exclusive`);

  return read.provider.token(held) ?? usage(`${TOKEN_VARIABLE} is not a ${read.provider.name} account token`);
}

/**
 * What every command's line says before its own options, each read once: where the install is, as far as the line gave it, the line itself as every step named next keeps it, and the token of the variable.
 * A stop that comes after them names the step from that line, so the line that goes on keeps the choices this one gave.
 */
export interface Common {
  /** The provider's own answer of where, or the questions still open with what the line gave beside them. */
  readonly where: Exclude<ReturnType<Provider["read"]>, { readonly why: "refused" }>;

  /** The line, at the place as far as it gave one. */
  readonly line: Line;

  /** The token of the variable; the stop of one that is none. */
  readonly token: Token | undefined | Stop;
}

/** The person a repair's line lets in, where it names one as an email; a text that is none is the parser's own refusal, and no part of the line. */
function addedUser(shared: Typed): Login | undefined {
  const typed = shared.get("add-user");
  if (typeof typed !== "string") return undefined;

  const login = parseLogin(typed);

  return login.ok ? login.value : undefined;
}

/**
 * The line as the writer takes it: the provider, the place as far as it was read, and the choices among the options accepted, a switch only where it stood as one.
 * A line that is refused keeps the choices accepted beside the refusal.
 */
function lineOf(shared: Typed, pack: Pick<Package, "several" | "platform">, provider: Provider | undefined, at: unknown): Line {
  return { provider, several: pack.several, at, dryRun: shared.has("dry-run"), keepData: shared.has("keep-data"), update: shared.has("update"), user: addedUser(shared), platform: pack.platform };
}

/**
 * Read what every command's line says before its own: the provider's answer of where, whose refusal stops the line at once, with the place as far as it was read, then the token of the variable.
 * The place is read first, so that every stop after it, a line written wrong, a login that is none, a token that is none, or an answer missing, names the step with the choices the line gave.
 */
export function readCommon(read: Named, env: Variables): Common | Unsettled {
  const where = read.provider.read(givenTo(read.provider, read.work, read.typed, env));
  const line = lineOf(read.typed, read, read.provider, where.ok ? where.where : where.at);
  if (!where.ok && where.why === "refused") return { stop: usage(where.refused), line };

  return { where, line, token: heldToken(read, env) };
}

/** A stop that comes once the place was read, with the line at the place it gave as far as it gave one. */
export function placedStop(common: Common, stop: Stop): Unsettled {
  return { stop, line: common.line };
}

/** The first option of another command on the line, in the order the line gave them, with its fix; `undefined` for a line with none. */
function strayOf(strays: NonNullable<CommandWords["strays"]>, shared: Typed): readonly [string, (line: Line) => string] | undefined {
  const flag = [...shared.keys()].map((name) => `--${name}`).find((name) => Object.hasOwn(strays, name));
  const fix = flag === undefined ? undefined : strays[flag];

  return flag === undefined || fix === undefined ? undefined : [flag, fix];
}

/** The refusal of a line that carries an option of another command: unknown here, with the fix that names that command from the line; `undefined` for a line with none. */
function strayRefusal(strays: NonNullable<CommandWords["strays"]>, shared: Typed, line: Line): Stop | undefined {
  const stray = strayOf(strays, shared);

  return stray === undefined ? undefined : usage(`Unknown option ${stray[0]}`, stray[1](line));
}

/**
 * The stop of a line that carries an option of another command, once its place was read: with the line, so the step keeps its choices.
 *
 * @returns the stop; `undefined` for a line with no such option
 */
export function strayStop(read: Named, common: Common): Unsettled | undefined {
  const refusal = strayRefusal(read.strays, read.typed, common.line);

  return refusal === undefined ? undefined : placedStop(common, refusal);
}

/** Where the token of a run that asks nothing comes from: the variable, else the pipe, else nowhere. */
export function tokenFrom(read: Named, held: Token | undefined): GivenToken | undefined {
  if (held !== undefined) return { from: "environment", token: held };

  return read.typed.has("token-stdin") ? { from: "stdin" } : undefined;
}

/**
 * The answers a run that asks nothing lacks, each named: the provider's questions still open, then the command's own, then the token where none was given.
 *
 * @param own - the command's own answers that are missing, such as an install's first user
 */
export function lackingCommon(where: Common["where"], token: GivenToken | undefined, own: readonly Missing[] = []): Missing[] {
  return [...(where.ok ? [] : where.open.map(missingOf)), ...own, ...(token === undefined ? [MISSING_TOKEN] : [])];
}

/** Where the install is, as a run on a terminal carries it: known, or the questions still open with what the line gave beside them. */
export function openOf(where: Common["where"]): Known {
  return where.ok ? { known: true, where: where.where } : { known: false, open: where.open, at: where.at };
}

/**
 * Answer for a line that names no provider: the list, the question which, or the refusal of a run that asks nothing. Its line names the only provider the package carries, where it carries one.
 *
 * @param at - the package the line runs in
 */
function withoutProvider<Plan extends object>(read: Read, canAsk: boolean, command: CommandWords, named: (provider: Provider) => Parsed<Plan>, at: Package): Parsed<Plan> {
  const { typed, json } = read;
  const line = lineOf(typed, at, at.sole, undefined);
  const stray = strayRefusal(command.strays ?? {}, typed, line);
  if (stray !== undefined) return { kind: "stop", json, line, stop: stray };

  const bare = [...typed.keys()].every((name) => name === "json");
  if (canAsk && !json && !ASK_NOTHING.some((name) => typed.has(name))) return { kind: "pick", json, line, named };

  if (bare) return { kind: "list", json, line };

  // The step names the command from the line, the sole provider or the provider's word to fill in among its words, as the value does.
  return { kind: "stop", json, line, stop: lacking([{ key: "provider", name: "provider", give: commandWords(render(stepOf(command.work), line)) }]) };
}

/**
 * Read the words after an install command into what they ask for.
 *
 * A run asks nothing when `--yes` or `--token-stdin` is given, or when no person can be asked.
 *
 * @param providers - the providers the built package carries: the first word before the terminator that names one is the provider, and each declares the options the line then takes
 * @param machine - the machine the line is read on: whether a person is there to answer a question; its `process.platform`, which says how a user on a command named next is written;
 *   and its environment, which answers what the line leaves open, so a refused line keeps the place the provider reads
 * @param planned - makes the command's plan of a line that names its provider, or says why the line is refused, with the line at the place it gave as far as it gave one; `asking` is whether the run may ask
 * @returns the help, the version, the list of providers, the question which provider with the way to go on from its answer, a refusal with its lines, or the plan
 */
export function parseWords<Plan extends object>(
  words: readonly string[],
  providers: readonly Provider[],
  machine: Machine,
  command: CommandWords,
  planned: (read: Named, asking: boolean) => { readonly plan: Plan; readonly line: Line } | Unsettled,
): Parsed<Plan> {
  const { canAsk, platform, env } = machine;
  const [only, ...others] = providers;
  const sole = others.length === 0 ? only : undefined;
  const lone = command.loneProvider === true ? sole : undefined;
  const at: Package = { sole, several: others.length > 0, platform };
  const read = readWords(words, command, providers, lone);
  if (read.kind === "help") return { kind: "help", provider: read.provider };

  if (read.kind === "version") return { kind: "version" };

  const { json } = read;
  // A refused line keeps the provider and the place it gave, read as the provider reads them, so its step lands where the line was going; a word refused gives it nothing.
  if (read.kind === "refused") {
    const provider = read.provider ?? sole;

    return { kind: "stop", stop: read.refused, json, line: lineOf(read.typed, at, provider, placeRead(provider, command.work, read.typed, env)) };
  }

  const named = (provider: Provider): Parsed<Plan> => {
    const line = { typed: read.typed, json: read.json, ...at, provider, work: command.work, strays: command.strays ?? {} };
    const plan = planned(line, canAsk && !ASK_NOTHING.some((name) => line.typed.has(name)));

    return "stop" in plan ? { kind: "stop", stop: plan.stop, json, line: plan.line } : { kind: "plan", plan: plan.plan, line: plan.line };
  };

  return read.provider === undefined ? withoutProvider(read, canAsk, command, named, at) : named(read.provider);
}
