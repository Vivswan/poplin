// The words after `poplin doctor` that carry `--repair`, read once into a plan: where the install is, the token, whether a newer release is taken, and whether one more person is let in.
// A line that contradicts itself is refused here with one line, and so is a run that asks nothing and lacks an answer. Nothing is read from disk or sent anywhere.

import type { Login } from "../../../../core/src/auth/logins";
import type { OptionRow, Run, Token } from "../../../../core/src/install/installer";
import { afterProgram, FLAG_WORDS, REPAIR_FLAG } from "../../commands/command-table";
import { EVERY_RIGHT, rightsOf, TOKEN_VARIABLE } from "../ask";
import { commandWords, render, STEP } from "../line/command";
import { type CommandWords, lacking, lackingCommon, type Named, openOf, parseWords, placedStop, readCommon, strayStop, tokenFrom, usage, type Variables } from "../line/words";
import type { GivenToken, Known, Line, Parsed, Provider, Rights, Stop } from "../records";
import type { Unsettled } from "../report";

/** The command as it is typed after `poplin`, which its refusals and its hints name. */
export const REPAIR_COMMAND = afterProgram("doctor", REPAIR_FLAG);

/** The options of a repair, which every provider takes. The parser reads these rows and the help prints them. */
export const REPAIR_OPTIONS: readonly OptionRow[] = [
  { flag: "--repair", value: null, about: FLAG_WORDS.repair, variable: null },
  { flag: "--update", value: null, about: FLAG_WORDS.update, variable: null },
  { flag: "--dry-run", value: null, about: FLAG_WORDS.dryRun, variable: null },
  { flag: "--add-user", value: "<email>", about: FLAG_WORDS.addUser, variable: null },
  { flag: "--yes", value: null, about: FLAG_WORDS.yes, variable: null },
  { flag: "--token-stdin", value: null, about: FLAG_WORDS.tokenStdin, variable: null },
  EVERY_RIGHT,
  { flag: "--json", value: null, about: "", variable: null },
];

/** The options a person may reach for that a repair does not take, each with the line that says why or where. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  "--server": "Fix: remove --server",
  "--token": `Fix: pass --token-stdin or set ${TOKEN_VARIABLE}`,
  "--user": "Fix: add a user with --add-user <email>",
};

/** The option of the removal a person may reach for, with the fix that names it at the place of the line with its careful choices. */
const STRAYS: NonNullable<CommandWords["strays"]> = {
  "--remove": (line) => `Fix: ${commandWords(render(STEP.uninstall, line))}`,
};

/** The command, as its words are read. */
const COMMAND: CommandWords = { name: REPAIR_COMMAND, work: "repair", options: REPAIR_OPTIONS, elsewhere: ELSEWHERE, strays: STRAYS, loneProvider: true };

/**
 * A repair as the command line asks for it. A run that asks nothing holds every answer; one on a terminal holds each answer given, and asks for the rest.
 *
 * `where` on a terminal is the provider's own answer, or the questions it still has, with what the line gave beside the place (`at`). `token` there is the one the variable held, and `rights` what a person is asked to make one with.
 */
export type RepairPlan = { readonly provider: Provider; readonly json: boolean; readonly run: Run; readonly update: boolean; readonly addUser: Login | undefined } & (
  | { readonly asking: "never"; readonly where: unknown; readonly token: GivenToken }
  | {
      readonly asking: "terminal";
      readonly where: Known;
      readonly token: Token | undefined;
      readonly rights: Rights;
    }
);

/** The email of the person to let in, as the line reads it; `undefined` when the option was not given; the refusal of a text that is none, which the line read as nobody. */
function readUser(read: Named, line: Line): Login | undefined | Stop {
  if (!read.typed.has("add-user")) return undefined;

  return line.user ?? usage("--add-user requires an email address");
}

/** The plan of a line whose provider is known, or why the line is refused. A run that asks nothing must hold every answer, and each one it lacks is named, with the place the line gave where it gave one. */
function planned(read: Named, env: Variables, asking: boolean): { readonly plan: RepairPlan; readonly line: Line } | Unsettled {
  const common = readCommon(read, env);
  if ("stop" in common) return common;

  // The place is read before any stop here: every stop names the step from the line, the user's own and the token's among them, with the user where that was read whole.
  const addUser = readUser(read, common.line);
  if (typeof addUser === "object") return placedStop(common, addUser);

  const stray = strayStop(read, common);
  if (stray !== undefined) return stray;

  if (typeof common.token === "object") return placedStop(common, common.token);

  const { line } = common;
  const said = { provider: read.provider, json: read.json, run: line.dryRun ? "dry-run" : "apply", update: line.update, addUser } as const;
  if (asking) return { plan: { ...said, asking: "terminal", where: openOf(common.where), token: common.token, rights: rightsOf(read.typed) }, line };

  const token = tokenFrom(read, common.token);
  if (!common.where.ok || token === undefined) return placedStop(common, lacking(lackingCommon(common.where, token)));

  return { plan: { ...said, asking: "never", where: common.where.where, token }, line };
}

/**
 * Read the words after `poplin doctor`, of a line that carries `--repair`, into what they ask for. A package that carries one provider needs no word for it: the line is read as that provider's.
 * A run asks nothing when `--yes` or `--token-stdin` is given, or when no person can be asked: each answer it lacks is then named.
 *
 * @param providers - the providers the built package carries: the first word before the terminator that names one is the provider, and each declares the options the line then takes
 * @param env - the environment the variables are read from; an empty variable is one that is not set
 * @param platform - the machine's `process.platform`, which says how the user of the line is written in the command that runs it again
 * @returns the help, the version, the list of providers, the question which provider, a refusal with its lines, or a plan in which no two answers contradict each other
 */
export function parseRepair(words: readonly string[], providers: readonly Provider[], env: Variables, canAsk: boolean, platform: string): Parsed<RepairPlan> {
  return parseWords(words, providers, { canAsk, platform, env }, COMMAND, (read, asking) => planned(read, env, asking));
}
