// The options of `poplin install <provider>`, read once into a plan: every answer given, or still to ask where a person can be asked.
// A line that contradicts itself is refused here with one line, and so is a run that asks nothing and lacks an answer. Nothing is read from disk or sent anywhere.

import { type Login, parseLogin } from "../../../../core/src/auth/logins";
import type { OptionRow, Token } from "../../../../core/src/install/installer";
import { afterProgram, FLAG_WORDS } from "../../commands/command-table";
import { EVERY_RIGHT, rightsOf, TOKEN_VARIABLE } from "../ask";
import type { InstallMode, Line, Missing, ParsedInstall, Plan, Provider, Stop } from "../records";
import { commandWords, FIXED, render, STEP } from "../line/command";
import { type Common, type CommandWords, lacking, lackingCommon, type Named, openOf, parseWords, placedStop, readCommon, strayStop, tokenFrom, type Typed, usage, type Variables } from "../line/words";
import type { Unsettled } from "../report";

/** The variable that answers the first login. */
const USER_VARIABLE = "POPLIN_USER";

/** The options of the command itself, which every provider takes. The parser reads these rows and the help prints them. */
export const SHARED_OPTIONS: readonly OptionRow[] = [
  { flag: "--user", value: "<email>", about: "First user", variable: USER_VARIABLE },
  { flag: "--dry-run", value: null, about: FLAG_WORDS.dryRun, variable: null },
  { flag: "--adopt", value: null, about: "Reuse resources left by an earlier install", variable: null },
  { flag: "--yes", value: null, about: FLAG_WORDS.yes, variable: null },
  { flag: "--token-stdin", value: null, about: FLAG_WORDS.tokenStdin, variable: null },
  EVERY_RIGHT,
  { flag: "--log-in", value: null, about: "Log this machine in when done", variable: null },
  { flag: "--no-log-in", value: null, about: "", variable: null },
  { flag: "--no-wait", value: null, about: "Do not wait for the install to respond", variable: null },
  { flag: "--json", value: null, about: "", variable: null },
];

/** The options a person may reach for that no command takes, or that a fixed command answers, each with the line that says what to do instead. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  "--update": `Fix: ${FIXED.update}`,
  "--token": `Fix: pass --token-stdin or set ${TOKEN_VARIABLE}`,
};

/** The options of another command a person may reach for, each with the fix that names that command at the place of the line with its careful choices. */
const STRAYS: NonNullable<CommandWords["strays"]> = {
  "--repair": (line) => `Fix: ${commandWords(render(STEP.repair, line))}`,
  "--force": (line) => `Fix: remove the existing install first with ${commandWords(render(STEP.uninstall, line))}`,
  "--remove": (line) => `Fix: ${commandWords(render(STEP.uninstall, line))}`,
};

/** The options of a real run alone, which a dry run refuses. */
const RUN_ALONE = ["--log-in", "--no-log-in", "--no-wait"] as const;

/** The command, as its words are read. */
const COMMAND: CommandWords = { name: afterProgram("install"), work: "install", options: SHARED_OPTIONS, elsewhere: ELSEWHERE, strays: STRAYS };

/** The first user a run that asks nothing lacks, as a missing answer. */
const MISSING_USER: Missing = { key: "user", name: "first user", give: `pass --user <email> or set ${USER_VARIABLE}` };

/** The answers the line gave, each checked once, in the order their stops come: the common ones, how the run goes, and the first login. */
interface Answers<Open extends "ask" | "no"> {
  readonly common: Common;
  readonly mode: InstallMode<Open>;
  readonly login: Login | undefined;
  readonly token: Token | undefined;
}

/** Read the first login from its option or its variable; `undefined` when neither gave one. An option with nothing in it is refused, and a variable with nothing in it is one that is not set. */
function readLogin(shared: Typed, env: Variables): Login | undefined | Stop {
  const typed = shared.get("user");
  const held = env[USER_VARIABLE] ?? "";
  if (typeof typed !== "string" && held === "") return undefined;

  const login = parseLogin(typeof typed === "string" ? typed : held);
  if (login.ok) return login.value;

  return typeof typed === "string" ? usage("--user requires an email address") : usage(`${USER_VARIABLE} is not an email address`);
}

/** How the run goes, from its switches. `open` is what an answer no switch gave is: `"ask"` on a terminal, and `"no"` where nothing is asked. */
function modeOf<Open extends "ask" | "no">(shared: Typed, open: Open): InstallMode<Open> | Stop {
  if (shared.has("log-in") && shared.has("no-log-in")) return usage("--log-in and --no-log-in are mutually exclusive");

  const adopt = shared.has("adopt") ? "yes" : undefined;
  const stray = RUN_ALONE.find((flag) => shared.has(flag.slice(2)));
  if (shared.has("dry-run")) return stray === undefined ? { mode: "dry-run", adopt: adopt ?? "no" } : usage(`--dry-run and ${stray} are mutually exclusive`);

  const refused = shared.has("no-log-in") ? "no" : undefined;

  return { mode: "apply", adopt: adopt ?? open, wait: !shared.has("no-wait"), login: shared.has("log-in") ? "yes" : (refused ?? open) };
}

/** Read every answer the line gave, the place first: every stop after it, a line written wrong, a login that is none, or a token that is none, names the step with the choices the line gave. */
function readAnswers<Open extends "ask" | "no">(read: Named, env: Variables, open: Open): Answers<Open> | Unsettled {
  const common = readCommon(read, env);
  if ("stop" in common) return common;

  const stray = strayStop(read, common);
  if (stray !== undefined) return stray;

  const mode = modeOf(read.typed, open);
  if ("problem" in mode) return placedStop(common, mode);

  const login = readLogin(read.typed, env);
  if (typeof login === "object") return placedStop(common, login);

  if (typeof common.token === "object") return placedStop(common, common.token);

  return { common, mode, login, token: common.token };
}

/** A plan with the line it was read from. */
type Planned = { readonly plan: Plan; readonly line: Line };

/** The plan of a run that asks nothing: every answer must be there, and each one that is not is named, with the place the line gave where it gave one, for the step the stop names. */
function fixedPlan(read: Named, env: Variables): Planned | Unsettled {
  const answers = readAnswers(read, env, "no");
  if (!("common" in answers)) return answers;

  const { common, mode, login } = answers;
  const token = tokenFrom(read, answers.token);
  if (!common.where.ok || login === undefined || token === undefined) return placedStop(common, lacking(lackingCommon(common.where, token, login === undefined ? [MISSING_USER] : [])));

  return { plan: { provider: read.provider, json: read.json, asking: "never", mode, where: common.where.where, login, token }, line: common.line };
}

/** The plan of a run on a terminal: each answer given is checked, and the rest are asked for. */
function askingPlan(read: Named, env: Variables): Planned | Unsettled {
  const answers = readAnswers(read, env, "ask");
  if (!("common" in answers)) return answers;

  return { plan: { provider: read.provider, json: read.json, asking: "terminal", mode: answers.mode, where: openOf(answers.common.where), login: answers.login, token: answers.token, rights: rightsOf(read.typed) }, line: answers.common.line };
}

/**
 * Read the words after `poplin install` into what they ask for. A run asks nothing when `--yes` or `--token-stdin` is given, or when no person can be asked: then every answer comes from an option or a
 * variable, and each missing one is named.
 *
 * @param providers - the providers the built package carries: the first word before the terminator that names one is the provider, and each declares the options the line then takes
 * @param env - the environment the variables are read from; an empty variable is one that is not set
 * @param canAsk - whether a person is there to answer a question
 * @param platform - the machine's `process.platform`, which says how a user on a command named next is written
 * @returns the help, the version, the list of providers, the question which provider with the way to go on from its answer, a refusal with its lines, or a plan in which no two answers contradict each other
 */
export function parseInstall(words: readonly string[], providers: readonly Provider[], env: Variables, canAsk: boolean, platform: string): ParsedInstall {
  return parseWords(words, providers, { canAsk, platform, env }, COMMAND, (read, asking) => (asking ? askingPlan(read, env) : fixedPlan(read, env)));
}
