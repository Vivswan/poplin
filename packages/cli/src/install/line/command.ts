// Every command line of poplin's that the install family writes, from one value: the line as the parser read it once, which every step a run names keeps.
// No other file of the family or of a provider writes one; the guard in the provider's find.test holds it, so that the fix on the screen, the step in the JSON value, a row's step, and every ending are this file's rendering.

import type { Login } from "../../../../core/src/auth/logins";
import { optionWords, type Then } from "../../../../core/src/install/installer";
import type { Commanded, Line, Next, Step } from "../records";

/** The program's name, as a sentence names it: no command. */
export const PROGRAM = "poplin";

/** The word that stands for a provider in a command of a line that named none: in a package that carries several, or in a build that carries none. */
const PROVIDER_WORD = "<provider>";

/** The commands a logged-in computer runs, which take no place and no choice of a line. */
export const FIXED = { check: "npx poplin doctor", update: "npx poplin update", logout: "npx poplin logout" } as const;

/** The step of each command's own line, which the same command again is; and the end with nothing left to run. */
export const STEP = { install: { kind: "install" }, repair: { kind: "repair" }, uninstall: { kind: "uninstall" }, none: { kind: "none" } } as const satisfies Readonly<Record<string, Step>>;

/** The end with nothing left to run, as a step. */
export const NONE: Next = { step: "none", command: null };

/** A word a shell reads as it is written, with no quote around it. It starts with no equals sign, which zsh takes as a command to look up; one inside a word, as `--prefix=-team/` has, is read as it is. */
const PLAIN_WORD = /^[A-Za-z0-9@%+:,./_-][A-Za-z0-9@%+:,./_=-]*$/;

/** A word cmd.exe and PowerShell both read as it is written, as does the command file `npx` runs through, which reads its arguments by cmd.exe's rules again whatever quotes stood around them. */
const WINDOWS_WORD = /^[A-Za-z0-9][A-Za-z0-9@+./_-]*$/;

/** The platform whose terminals read a pasted line by the rules of cmd.exe or of PowerShell: a run cannot tell which. */
const WINDOWS = "win32";

/** The option of a repair's user, as a line that leaves it out names it for a person to add. */
const ADD_USER = "--add-user <email>";

/**
 * Write a step as the command that runs it, from the line: the provider the line named, else the word for one; the place in the words of that command; and the choices of the line the command takes.
 *
 * An install takes the dry run; a removal the data kept and the dry run; a repair its provider where the package carries several, the update, the user, and the dry run. The user is written as the machine's shell reads it,
 * and left out, named in `add`, where no Windows shell can be given it.
 */
export function render<Kind extends Exclude<Step["kind"], "none">>(step: Extract<Step, { readonly kind: Kind }>, line: Line): Extract<Next, { readonly step: Kind }>;
export function render(step: Step, line: Line): Next;
export function render(step: Step, line: Line): Next {
  if (step.kind === "none") return NONE;

  if (step.kind === "login") return { step: "login", command: `npx poplin login --server ${step.address}` };

  const dryRun = line.dryRun ? ["--dry-run"] : [];
  const provider = line.provider?.id ?? PROVIDER_WORD;
  if (step.kind === "install") {
    const program = step.poplin === "newest" ? "npx poplin@latest install" : "npx poplin install";

    return { step: "install", command: [program, provider, ...placeOf(line, step.wording ?? "install"), ...(step.adopt === true ? ["--adopt"] : []), ...dryRun].join(" ") };
  }

  if (step.kind === "uninstall") return { step: "uninstall", command: ["npx poplin uninstall", provider, ...placeOf(line, "remove"), ...carefulWords(line)].join(" ") };

  const user = userOption(line.user, line.platform);
  const command = [repairProgram(step.poplin ?? "this"), ...(line.several ? [provider] : []), ...(line.update ? ["--update"] : []), ...placeOf(line, "repair"), ...user.words, ...dryRun].join(" ");

  return user.add === undefined ? { step: "repair", command } : { step: "repair", command, add: user.add };
}

/** The repair a row says to run after, as the line names it: the poplin the row names, with the update it asks for. */
export function after(then: Then, line: Line): Extract<Next, { readonly step: "repair" }> {
  return render({ kind: "repair", poplin: then.poplin }, { ...line, update: then.update });
}

/** The step of a command's own line, by the work of the command. */
export function stepOf(work: "install" | "repair" | "remove"): Extract<Step, { readonly kind: "install" | "repair" | "uninstall" }> {
  if (work === "install") return STEP.install;

  return work === "repair" ? STEP.repair : STEP.uninstall;
}

/** The careful choices of a line, as words: that the data stays, and that nothing is changed. */
export function carefulWords(line: Line): readonly string[] {
  return [...(line.keepData ? ["--keep-data"] : []), ...(line.dryRun ? ["--dry-run"] : [])];
}

/** A command as a line says it, with the option left out of it for the person to add, where one was: every command a line prints goes through here, so none loses the user silently. */
export function commandWords(next: Commanded): string {
  if (next.step !== "repair" || next.add === undefined) return next.command;

  return `${next.command}; append ${next.add} yourself: poplin cannot quote this email safely for a Windows shell`;
}

/** The program's name with the version a poplin runs, as a sentence names it: no command. */
export function poplinOf(version: string): string {
  return `${PROGRAM} ${version}`;
}

/** The update of an install, as a logged-in computer runs it: at the install's address where the run knows one, since a login of another install is refused. */
export function updateLine(address: string | undefined): string {
  return address === undefined ? FIXED.update : `${FIXED.update} --server ${address}`;
}

/** A command as a person types it after `poplin`, which a refusal points to: its name, then the words given, a provider's among them where one is named. */
export function pointer(command: string, ...words: readonly (string | undefined)[]): string {
  return ["poplin", command, ...words.filter((word) => word !== undefined)].join(" ");
}

/** The repair's program, by which poplin runs it: this one, the newest, or the one of a version. */
function repairProgram(poplin: Then["poplin"]): string {
  if (typeof poplin === "object") return `npx poplin@${poplin.version} doctor --repair`;

  return poplin === "newest" ? "npx poplin@latest doctor --repair" : "npx poplin doctor --repair";
}

/**
 * The place of a line, as the command named next carries it, so that the line runs as it is written where nothing can be asked: the provider's options of that place for that command, each word as one word of a POSIX shell.
 * No word where the line named no provider or gave no place.
 */
function placeOf(line: Line, work: "install" | "repair" | "remove"): readonly string[] {
  return line.provider === undefined || line.at === undefined ? [] : line.provider.placeWords(line.at, work).map(shellWord);
}

/** Write a word so a POSIX shell reads it as that one word: as it is, or in single quotes with each one inside written `'\''`. */
export function shellWord(word: string): string {
  return PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

/**
 * The option of a repair that lets one more person log in, as the command it is named in carries it on this machine.
 *
 * No quoting makes a word safe on Windows: cmd.exe reads `%` inside quotes, PowerShell reads `$`, and the command file `npx` runs through reads the word once more with its quotes gone.
 * So an email there is written bare where every character of it is plain to both shells, and is left out where one is not.
 *
 * @returns `words` are the option and the email as one word of the machine's shell, or none; `add` names the option where the line leaves it out for a person to add
 */
function userOption(login: Login | undefined, platform: string): { readonly words: readonly string[]; readonly add?: string } {
  if (login === undefined) return { words: [] };

  if (platform !== WINDOWS) return { words: optionWords("--add-user", login).map(shellWord) };

  return WINDOWS_WORD.test(login) ? { words: optionWords("--add-user", login) } : { words: [], add: ADD_USER };
}
