// The options of `poplin uninstall <provider>`, read once into a plan: every answer given, or still to ask where a person can be asked.
// A line that contradicts itself is refused here with one line, and so is a run that asks nothing and lacks an answer. `--yes` is no proof of which install is meant.

import type { OptionRow, Token } from "../../../../core/src/install/installer";
import { afterProgram, FLAG_WORDS } from "../../commands/command-table";
import { EVERY_RIGHT, rightsOf, TOKEN_VARIABLE } from "../ask";
import type { Line, Parsed, Provider, Stop } from "../records";
import { type Common, type CommandWords, lacking, lackingCommon, type Named, openOf, parseWords, placedStop, readCommon, strayStop, tokenFrom, type Typed, usage, type Variables } from "../line/words";
import type { Unsettled } from "../report";
import type { Absent, RemovalMode, UninstallPlan } from "./records";

/** The options of the command itself, which every provider takes. The parser reads these rows and the help prints them. */
export const UNINSTALL_OPTIONS: readonly OptionRow[] = [
  { flag: "--dry-run", value: null, about: FLAG_WORDS.dryRun, variable: null },
  { flag: "--confirm", value: "<text>", about: "Confirm the removal with the text --dry-run shows", variable: null },
  { flag: "--keep-data", value: null, about: "Keep the site files and the database", variable: null },
  { flag: "--yes", value: null, about: FLAG_WORDS.yes, variable: null },
  { flag: "--token-stdin", value: null, about: FLAG_WORDS.tokenStdin, variable: null },
  EVERY_RIGHT,
  { flag: "--json", value: null, about: "", variable: null },
];

/** The options a person may reach for that this command has none of, each with the line that says what to give. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  "--force": "Fix: confirm with --confirm <text>",
  "--user": "Fix: remove --user",
  "--token": `Fix: pass --token-stdin or set ${TOKEN_VARIABLE}`,
};

/** The option of a real run alone, which a dry run refuses: a dry run removes nothing, and takes no proof. */
const RUN_ALONE = "--confirm";

/** The command, as its words are read. */
const COMMAND: CommandWords = { name: afterProgram("uninstall"), work: "remove", options: UNINSTALL_OPTIONS, elsewhere: ELSEWHERE };

/** What the switches say of how the run goes: a dry run, or a run with the proof `--confirm` gave, if it gave one; and for both whether the data stays. */
type Switches =
  | { readonly mode: "dry-run"; readonly data: "remove" | "keep" }
  | {
      readonly mode: "apply";
      readonly given: { readonly by: "flag"; readonly typed: string } | undefined;
      readonly data: "remove" | "keep";
    };

/** Read how the run goes from its switches. */
function switchesOf(shared: Typed): Switches | Stop {
  const data = shared.has("keep-data") ? "keep" : "remove";
  const typed = shared.get("confirm");
  if (shared.has("dry-run")) return typed === undefined ? { mode: "dry-run", data } : usage(`--dry-run and ${RUN_ALONE} are mutually exclusive`);

  if (typeof typed === "string" && typed.trim() === "") return usage("--confirm requires the text --dry-run shows", "Fix: get the text from a run with --dry-run");

  return { mode: "apply", given: typeof typed === "string" ? { by: "flag", typed } : undefined, data };
}

/** The mode of a run that asks nothing: a dry run; a run with the proof the line gave; or one given none, which the provider runs only where its plan asks for no word. */
function fixedMode(switches: Switches): RemovalMode<Absent> {
  if (switches.mode === "dry-run") return switches;

  return { mode: "apply", confirm: switches.given ?? { by: "none" }, data: switches.data };
}

/** The answers the line gave, each checked once, in the order their stops come: the common ones, then how the run goes. */
interface Answers {
  readonly common: Common;
  readonly switches: Switches;
  readonly token: Token | undefined;
}

/** Read every answer the line gave, the place first: every stop after it, a line written wrong or a token that is none, names the step with the choices the line gave. */
function readAnswers(read: Named, env: Variables): Answers | Unsettled {
  const common = readCommon(read, env);
  if ("stop" in common) return common;

  const stray = strayStop(read, common);
  if (stray !== undefined) return stray;

  const switches = switchesOf(read.typed);
  if ("problem" in switches) return placedStop(common, switches);

  if (typeof common.token === "object") return placedStop(common, common.token);

  return { common, switches, token: common.token };
}

/** A plan with the line it was read from. */
type Planned = { readonly plan: UninstallPlan; readonly line: Line };

/** The plan of a run that asks nothing: every answer must be there, and each one that is not is named. */
function fixedPlan(read: Named, env: Variables): Planned | Unsettled {
  const answers = readAnswers(read, env);
  if (!("common" in answers)) return answers;

  const { common, switches } = answers;
  const token = tokenFrom(read, answers.token);
  if (!common.where.ok || token === undefined) return placedStop(common, lacking(lackingCommon(common.where, token)));

  return { plan: { provider: read.provider, json: read.json, asking: "never", mode: fixedMode(switches), where: common.where.where, token }, line: common.line };
}

/** The plan of a run on a terminal: each answer given is checked, and the rest are asked for, the proof once the list was shown. */
function askingPlan(read: Named, env: Variables): Planned | Unsettled {
  const answers = readAnswers(read, env);
  if (!("common" in answers)) return answers;

  const { switches } = answers;
  const mode = switches.mode === "dry-run" ? switches : ({ mode: "apply", confirm: switches.given ?? { by: "typing" }, data: switches.data } as const);

  return { plan: { provider: read.provider, json: read.json, asking: "terminal", mode, where: openOf(answers.common.where), token: answers.token, rights: rightsOf(read.typed) }, line: answers.common.line };
}

/**
 * Read the words after `poplin uninstall` into what they ask for. A run asks nothing when `--yes` or `--token-stdin` is given, or when no person can be asked: then every answer comes from an option or a
 * variable, and each missing one is named. The proof may be absent, which the provider judges against its plan: a plan that asks for no word runs, one that names a word refuses it.
 *
 * @param providers - the providers the built package carries: the first word before the terminator that names one is the provider, and each declares the options the line then takes
 * @param env - the environment the variables are read from; an empty variable is one that is not set
 * @param canAsk - whether a person is there to answer a question
 * @param platform - the machine's `process.platform`, which says how a user on a command named next is written
 * @returns the help, the version, the list of providers, the question which provider with the way to go on from its answer, a refusal with its lines, or a plan whose proof is the line's, typed, or absent
 */
export function parseUninstall(words: readonly string[], providers: readonly Provider[], env: Variables, canAsk: boolean, platform: string): Parsed<UninstallPlan> {
  return parseWords(words, providers, { canAsk, platform, env }, COMMAND, (read, asking) => (asking ? askingPlan(read, env) : fixedPlan(read, env)));
}
