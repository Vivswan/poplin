// What `poplin install` is read into, and what it works through. The words of the command line become one request that can only be valid, and every later step takes that.
//
//   words -> parseInstall -> Plan: every answer given, or still to ask where a person can be asked
//   Plan  -> settle       -> InstallRequest: where, the first login, the token, and how to run
//
// A provider is held as it was loaded and never looked into: its own answer of where the install goes, and what it found with a token, are its own.

import type { Login } from "../../../core/src/auth/logins";
import type { Blocked, Installer, Questions, Reach, Then, Token } from "../../../core/src/install/installer";
import type { Screen } from "../local/screen";

/** A provider whose own answers the command holds and never reads. */
export type Provider = Installer<unknown, unknown>;

/** An answer a flag gave, or with `Open` as `"ask"` one a person is asked for. */
type Choice<Open> = "yes" | "no" | Open;

/**
 * How a run goes. A dry run reads and changes nothing, so it has no wait and no login of this computer.
 *
 * @typeParam Open - `"ask"` for a run that can ask a person, and `never` for one that cannot
 */
export type InstallMode<Open> =
  | { readonly mode: "dry-run"; readonly adopt: "yes" | "no" }
  | { readonly mode: "apply"; readonly adopt: Choice<Open>; readonly wait: boolean; readonly login: Choice<Open> };

/** Whether a person can be asked, tied to how the run goes: only a run that can ask holds an answer still to ask. */
type Asking ={ readonly asking: "terminal"; readonly mode: InstallMode<"ask"> } | { readonly asking: "never"; readonly mode: InstallMode<never> };

/** Which permissions a person is asked to make the account token with: the ones the work cannot go without, or the optional ones too. */
export type Rights = Parameters<Provider["form"]>[2];

/** Where a run that asks nothing takes the account token from: the variable, already checked, or standard input, still to read. */
export type GivenToken = { readonly from: "environment"; readonly token: Token } | { readonly from: "stdin" };

/** One answer a run that asks nothing lacks: its name for a program, its name in a sentence, and how to give it. */
export interface Missing {
  readonly key: string;
  readonly name: string;
  readonly give: string;
}

/** Where the install is, as a run on a terminal carries it: the provider's own answer, or the questions still open with what the line gave beside them (`at`). */
export type Known = { readonly known: true; readonly where: unknown } | { readonly known: false; readonly open: Questions<unknown>; readonly at?: unknown };

/**
 * The command line, read. A run that asks nothing holds every answer; one on a terminal holds each answer given, and asks for the rest.
 *
 * `where` on a terminal is the provider's own answer, or the questions it still has, with the place itself beside them (`at`) where every question is of something else, such as a key.
 * `token` there is the one the variable held, and `rights` what a person is asked to make one with.
 */
export type Plan = { readonly provider: Provider; readonly json: boolean } & (
  | { readonly asking: "never"; readonly mode: InstallMode<never>; readonly where: unknown; readonly login: Login; readonly token: GivenToken }
  | {
      readonly asking: "terminal";
      readonly mode: InstallMode<"ask">;
      readonly where: Known;
      readonly login: Login | undefined;
      readonly token: Token | undefined;
      readonly rights: Rights;
    }
);

/** Everything a run needs, each answer checked where it was read. */
export type InstallRequest = { readonly provider: Provider; readonly json: boolean; readonly where: unknown; readonly login: Login; readonly token: Token; readonly line: Line } & Asking;

/**
 * What to run after a command ended: the step as one word for a program, and its command line.
 *
 * The line holds the place the run knows, so it runs as written where nothing can be asked, and no other answer of the line before it: no token, no proof, no consent; the account and an install's subdomain where the line chose them,
 * since the next run's environment holds the rest. It keeps each careful choice of that line where the same command goes on.
 * A stop that says the install is at another place carries that place, as the provider's sentence names it, so the command goes on there. A consent, as `--adopt` is, is never on the line: a person adds it.
 * `install`, `repair`, and `uninstall` are the three commands; `login` logs a computer in to an install that is whole; `none` is an end with nothing left to run.
 * `add` is an option the line leaves out, which a person adds by hand: the user of a repair, on Windows, where the email holds a character one of its shells gives a meaning.
 */
export type Next =
  | { readonly step: "install"; readonly command: string }
  | { readonly step: "repair"; readonly command: string; readonly add?: string }
  | { readonly step: "uninstall"; readonly command: string }
  | { readonly step: "login"; readonly command: string }
  | { readonly step: "none"; readonly command: null };

/** A step that is a command to run: every step but the end with nothing left. */
export type Commanded = Exclude<Next, { readonly step: "none" }>;

/**
 * A command's line as the parser read it once: what every command named next keeps of it. The one writer of a command line takes it, and nothing else.
 *
 * `provider` is the one the line named, or the only one the package carries; `undefined` where the package carries several and the line named none, or where the build carries none.
 * `several` is whether the package carries more than one provider: a repair's line must name its provider then, and so does the repair a run names.
 * `at` is the place as the provider read it, whole or as far as the line gave it; `undefined` where it gave none. A run that resolves the place at a question carries the line on with it.
 * `dryRun`, `keepData`, and `update` are the line's choices that make a run do less, or more: each command named next keeps the ones it takes.
 * `user` is the person a repair lets in. The first user of an install's line is none of this, until the run that did not use that person names the repair that lets them in.
 * `platform` is the machine's `process.platform`, which says how the user is written for its shell.
 */
export interface Line {
  readonly provider: Provider | undefined;
  readonly several: boolean;
  readonly at: unknown;
  readonly dryRun: boolean;
  readonly keepData: boolean;
  readonly update: boolean;
  readonly user: Login | undefined;
  readonly platform: string;
}

/**
 * A step a run names, which the writer renders from a line: the install, by this poplin or the newest, with the consent to adopt where the sentence names it, and worded as a repair's line is where no record establishes the storage;
 * the repair, by this poplin, the newest, or the one of a version; the removal; the login at an address; or the end with nothing left to run.
 */
export type Step =
  | { readonly kind: "install"; readonly poplin?: "newest" | undefined; readonly adopt?: true; readonly wording?: "repair" }
  | { readonly kind: "repair"; readonly poplin?: Then["poplin"] }
  | { readonly kind: "uninstall" }
  | { readonly kind: "login"; readonly address: string }
  | { readonly kind: "none" };

/** What runs a command again: the command's own step, from the line as the run has it by then. */
export type Again = (line: Line) => Commanded;

/**
 * What an install that stands needs, with the step beside it: nothing, and the login is the step; something a repair would change, and that repair is; or a check that could not read it, with the provider's words, and
 * the repair after the refusal is.
 */
type Mending =
  | { readonly mend: "nothing"; readonly next: Extract<Next, { readonly step: "login" }> }
  | { readonly mend: "something"; readonly next: Extract<Next, { readonly step: "repair" }> }
  | { readonly mend: "unread"; readonly unread: string; readonly next: Extract<Next, { readonly step: "repair" }> };

/**
 * Why a command stopped before its work was done. `exit` is the command's exit code.
 *
 * `usage` is a line written wrong, and `missing_answer` a run that asks nothing and lacks one. The rest are what the provider's account holds, or that it gave no answer.
 * `answer_refused` is an answer the line gave that the provider did not take once it looked at the account, in a run that asks nothing.
 * `no_install`, `other_place`, `not_confirmed`, and `changed` are a removal's: nothing to remove, an install of another place than the one named, a typed name that is not the install's, and an account that changed since the look.
 * A repair has `no_install`, `other_place`, and `changed` too, and an install that is `unfinished`, or whose records are of `another_version` of the product.
 * A stop carries `next` where what goes on from it is another command than the one that stopped; from every other stop, the same command goes on.
 */
export type Stop =
  | { readonly problem: "usage"; readonly exit: 2; readonly lines: readonly string[] }
  | { readonly problem: "missing_answer"; readonly exit: 2; readonly missing: readonly Missing[] }
  | { readonly problem: "no_provider"; readonly exit: 1; readonly lines: readonly string[] }
  | ({
      readonly problem: "already_installed";
      readonly exit: 1;
      readonly version: string | undefined;
      readonly address: string;
      readonly newest: string | undefined;
      readonly remove: Extract<Next, { readonly step: "uninstall" }>;
    } & Mending)
  | { readonly problem: "no_install"; readonly exit: 1; readonly words: string; readonly next: Next }
  | { readonly problem: "unfinished"; readonly exit: 1; readonly words: string; readonly next: Extract<Next, { readonly step: "install" }> }
  | { readonly problem: "another_version"; readonly exit: 1; readonly words: string; readonly next: Extract<Next, { readonly step: "repair" }> }
  | { readonly problem: "leftover"; readonly exit: 1; readonly words: string; readonly address?: string }
  | { readonly problem: "name_held"; readonly exit: 1; readonly words: string; readonly address: string; readonly next: Commanded }
  | { readonly problem: "blocked"; readonly exit: 1; readonly blocked: readonly Blocked[] }
  | { readonly problem: "token_refused" | "no_domain" | "answer_refused" | "stopped" | "crashed" | "not_confirmed" | "changed"; readonly exit: 1; readonly words: string }
  | { readonly problem: "other_place"; readonly exit: 1; readonly words: string; readonly next: Commanded }
  | { readonly problem: "unreachable"; readonly exit: 5; readonly words: string };

/**
 * What the words after an install command ask for: the help, the version, the list of providers, a refusal, or the command's plan to run; each but the help and the version with the line as it was read,
 * and whether it asked for the one JSON value, which a plan carries itself.
 *
 * `pick` is a line on a terminal that names no provider: `named` reads the same line for the provider the person chose.
 * A `stop`'s line holds the provider the line that goes on from it names, the one it names or the only one the package carries, and every choice the line gave.
 */
export type Parsed<Planned> =
  | { readonly kind: "help"; readonly provider: Provider | undefined }
  | { readonly kind: "version" }
  | { readonly kind: "list"; readonly json: boolean; readonly line: Line }
  | { readonly kind: "pick"; readonly json: false; readonly line: Line; readonly named: (provider: Provider) => Parsed<Planned> }
  | { readonly kind: "stop"; readonly stop: Stop; readonly json: boolean; readonly line: Line }
  | { readonly kind: "plan"; readonly plan: Planned; readonly line: Line };

/** What the words after `poplin install` ask for. */
export type ParsedInstall = Parsed<Plan>;

/** What the command reaches outside its arguments, beside the machine's own ends, so a test can stand in for each. */
export interface InstallEnds {
  /** Loads every provider the built package carries. */
  readonly providers: () => Promise<readonly Provider[]>;

  /** Where the questions are put and the lines shown. */
  readonly screen: Screen;

  /** Reads all of standard input, for a token that is piped. */
  readonly input: () => Promise<string>;

  /** What a provider reaches the world through. */
  readonly reach: Reach;

  /** Waits that many milliseconds between two questions to a new install; it throws once the person stopped the command. */
  readonly sleep: (milliseconds: number) => Promise<void>;
}
