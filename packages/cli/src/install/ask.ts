// The answers a plan still lacks, asked for or read: after this a run holds where the install goes, the first login, and the token, and asks for none of them again.
//
//   a run that asks nothing    the token is in the variable, or is the first line of standard input
//   a run on a terminal        each answer no option gave is asked for, and asked again when what was typed is refused

import { type Login, parseLogin } from "../../../core/src/auth/logins";
import type { Found, OptionRow, Question, Questions, Read, Token } from "../../../core/src/install/installer";
import { FLAG_WORDS } from "../commands/command-table";
import { formsOf, hide, keepSecret } from "../commands/line/util";
import type { HelpPart } from "../commands/line/help-page";
import type { Io } from "../commands/records";
import { TOKEN_VARIABLES } from "../local/current-login";
import type { Screen } from "../local/screen";
import type { GivenToken, InstallEnds, InstallRequest, Line, Plan, Provider, Rights, Stop } from "./records";
import { formRows, formWords, UNCHANGED, type Unsettled } from "./report";

/** The variable the account token is read from. */
export const TOKEN_VARIABLE = TOKEN_VARIABLES.install;

/** The option that asks for a token with the optional permissions too, as a command's parser reads it and its help prints it. It changes what the token's form is opened with, and nothing a run does with the token. */
export const EVERY_RIGHT: OptionRow = { flag: "--all-permissions", value: null, about: FLAG_WORDS.allPermissions, variable: null };

/** The words of the token step, in the order it shows them. */
const FORM = {
  title: "Account token",
  link: "Open the token form",
  open: "Open the form in your browser?",
  unopened: "The browser did not open",
  address: "The form's address",
  steps: "On the form",
} as const;

/** What a token with the optional permissions does for each kind of work, as the line that names the option says it before what they are for. */
const WITH_EVERY_RIGHT = { install: "adds", repair: "adds", remove: "also removes" } as const satisfies Readonly<Record<TokenWork, string>>;

/** The stop of a run whose person ended a question, which is before any change. */
export const STOPPED: Stop = { problem: "stopped", exit: 1, words: `Cancelled. ${UNCHANGED}.` };

/** The work a token is made for. */
type TokenWork = Parameters<Provider["form"]>[1];

/** What the token step reaches of the machine: what hands an address to the person's browser, and what says the person stopped the command. */
export type Browser = Pick<Io, "open" | "stopped">;

/** A token a person is asked for: the provider, its own answer of where the install is, the work the token is made for, and which permissions it is asked for. */
export interface TokenAsk {
  readonly provider: Provider;
  readonly where: unknown;
  readonly work: TokenWork;
  readonly rights: Rights;
}

/**
 * A refusal of a secret reply, said without the reply: the one line that could repeat it, by any provider, whatever its own rule.
 *
 * @param secrets - what every line is shown without, hidden in the same pass: a reply that starts one of them then splits nothing of it
 * @returns the refusal with the reply taken out in every form a refusal can carry it, as typed or trimmed, as text or as JSON quotes it; nothing of the reply is kept past this line
 */
function withoutReply(refused: string, typed: string, secrets: ReadonlySet<string>): string {
  return hide(refused, new Set([...secrets, ...formsOf(typed)]));
}

/**
 * Ask one question. A question that asks for a secret hides what is typed; a reply it takes is hidden from every later line, as the token is, and one it refuses is said without the reply.
 *
 * @param secrets - what every line is shown without: a secret reply that was taken is added, a refused one never
 * @returns what the provider made of the reply, or `undefined` once the person ended the question
 */
async function askOne(question: Question<unknown>, screen: Screen, secrets: Set<string>): Promise<Read<unknown> | undefined> {
  const typed = await screen.ask(question.ask, question.secret === true ? "secret" : undefined);
  if (typed === undefined) return undefined;

  const read = question.answer(typed);
  if (question.secret !== true) return read;

  if (!read.ok && read.why === "refused") return { ...read, refused: withoutReply(read.refused, typed, secrets) };

  keepSecret(secrets, typed);

  return read;
}

/**
 * Ask a provider's questions until it has its answer of where the install goes.
 *
 * A reply the provider refuses is said, and the question is put again; a reply that opens other questions goes on with those.
 *
 * @param secrets - what every line is shown without, which a secret reply that was taken is added to
 * @param at - the place known before the first question, where the questions are of something else; a reply that opens other questions may know more of it
 * @returns the provider's answer; or that the person ended a question, with the place known by then, which the stop names
 */
export async function askWhere(questions: Questions<unknown>, screen: Screen, secrets: Set<string>, at?: unknown): Promise<{ readonly where: unknown } | { readonly ended: true; readonly at: unknown }> {
  let [open, known] = [questions, at];

  for (;;) {
    const [question] = open;
    const read = await askOne(question, screen, secrets);
    if (read === undefined) return { ended: true, at: known };

    if (read.ok) return { where: read.where };

    if (read.why === "refused") screen.aside("warning", read.refused);
    else [open, known] = [read.open, read.at ?? known];
  }
}

async function askLogin(screen: Screen): Promise<Login | undefined> {
  for (;;) {
    const typed = await screen.ask("First user's email:");
    if (typed === undefined) return undefined;

    const login = parseLogin(typed);
    if (login.ok) return login.value;

    screen.aside("warning", "The input is not an email address");
  }
}

/**
 * The part of a help text that lists what the account token needs, a permission a point.
 *
 * @param work - what the help's command does with the token
 * @param provider - the provider whose permissions for that work are listed; an empty part, which a page leaves out, when absent
 */
export function permissionsPart(work: TokenWork, provider?: Provider): HelpPart {
  return { title: "Permissions:", points: provider?.tokenHelp[work] ?? [] };
}

/** Which permissions the token of a line is asked for: the needed ones, or with the line's option the optional ones too. */
export function rightsOf(shared: ReadonlyMap<string, unknown>): Rights {
  return shared.has(EVERY_RIGHT.flag.slice(2)) ? "every" : "needed";
}

/**
 * Show the way to the provider's form, in the order a person meets it: what the form opens with and a short link to it, the offer to open it here, then what to do on it.
 *
 * The form's address is shown whole wherever the short link may not have opened it: on a screen that makes no link, after a person who declined the browser, and after a browser that did not start.
 *
 * @returns `false` once the person ended the question, or stopped the command while the browser started
 */
async function showForm(asked: TokenAsk, screen: Screen, browser: Browser): Promise<boolean> {
  const form = asked.provider.form(asked.where, asked.work, asked.rights);
  screen.block(FORM.title, [{ text: formWords(asked.provider.name, form) }]);
  const linked = screen.link(FORM.link, form.link);
  const wanted = await screen.confirm(FORM.open, true);
  if (wanted === undefined) return false;

  const opened = wanted && (await browser.open(form.link));
  if (browser.stopped.aborted) return false;

  if (wanted && !opened) screen.aside("warning", FORM.unopened);

  if (!linked || !opened) {
    screen.block(FORM.address, []);
    screen.aside("plain", form.link);
  }

  screen.block(FORM.steps, formRows(form, `${EVERY_RIGHT.flag} ${WITH_EVERY_RIGHT[asked.work]}`));

  return true;
}

/**
 * Show how the token is made, then ask for it without showing it.
 *
 * @param asked - the provider, its own answer of where the install is and the work the token is made for, which say what the token needs, and whether it is asked with the optional permissions too
 * @param browser - what hands the form's address to the person's browser, and what says the person stopped the command
 * @returns the token, or `undefined` once the person ended a question
 */
export async function askToken(asked: TokenAsk, screen: Screen, browser: Browser): Promise<Token | undefined> {
  const { provider } = asked;
  if (!(await showForm(asked, screen, browser))) return undefined;

  for (;;) {
    const typed = await screen.ask("Account token (hidden):", "secret");
    if (typed === undefined) return undefined;

    const token = provider.token(typed.trim());
    if (token !== undefined) return token;

    screen.aside("warning", `The input is not a ${provider.name} account token`);
  }
}

/**
 * The token a run that asks nothing was given: the variable's, or the first line of standard input.
 */
export async function givenToken(given: GivenToken, provider: Provider, input: InstallEnds["input"]): Promise<Token | Stop> {
  if (given.from === "environment") return given.token;

  const [line = ""] = (await input()).split("\n");
  const token = provider.token(line.trim());
  if (token !== undefined) return token;

  return { problem: "usage", exit: 2, lines: [`The first line of stdin is not a ${provider.name} account token`] };
}

/** Ask which of the places a token shows is meant. A run that asks nothing is told which option answers it. */
async function chosen(question: Question<unknown>, asking: "terminal" | "never", screen: Screen, secrets: Set<string>): Promise<{ readonly where: unknown } | Stop> {
  if (asking === "never") return { problem: "missing_answer", exit: 2, missing: [{ key: question.key, name: question.name, give: question.give }] };

  const read = await askWhere([question], screen, secrets);

  return "ended" in read ? STOPPED : read;
}

/**
 * Look for an install with the token. A token that shows more than one place is asked which, and looked with again at the place chosen.
 *
 * @param request - the provider, the token, the place the person named, whether a person can be asked, and the work the token is made for
 * @param tell - `looking` before each look, `found` with what it found, and `placed` with the place a person's answer chose, before the look at it: a stop from outside the look then names that place
 * @param secrets - what every line is shown without, which a secret reply to the question is added to
 * @returns what was found, with the place the provider was last asked about; or the stop of a choice nobody could make, with the place the run knew by then
 */
export async function lookFor(
  request: Pick<InstallRequest, "provider" | "token" | "where" | "asking"> & { readonly work: "install" | "repair" | "remove" },
  ends: Pick<InstallEnds, "reach" | "screen">,
  tell: { readonly looking: () => void; readonly found: (found: Found<unknown, unknown>) => void; readonly placed: (where: unknown) => void },
  secrets: Set<string>,
): Promise<{ readonly found: Exclude<Found<unknown, unknown>, { readonly state: "choice" }>; readonly where: unknown } | { readonly stop: Stop; readonly where: unknown }> {
  let { where } = request;

  for (;;) {
    tell.looking();
    const found = await request.provider.find(request.token, where, ends.reach, request.work);
    tell.found(found);

    if (found.state !== "choice") return { found, where };

    const next = await chosen(found.question, request.asking, ends.screen, secrets);
    if ("problem" in next) return { stop: next, where };

    ({ where } = next);
    tell.placed(where);
  }
}

/**
 * Bring a plan to a request: read the token that is piped, or ask for each answer the plan lacks.
 *
 * @param line - the line as the parser read it, which the request carries on at the place it settles
 * @param ends - where the questions are put, and standard input
 * @param browser - what hands the token form's address to the person's browser, and what says the person stopped the command
 * @param secrets - what every line is shown without, which a secret reply is added to
 * @returns the request; or the refusal of a piped token that is none, or the stop of a person who ended a question, with the place the run knew by then
 */
export async function settle(plan: Plan, line: Line, ends: Pick<InstallEnds, "screen" | "input">, browser: Browser, secrets: Set<string>): Promise<InstallRequest | Unsettled> {
  const { provider, json } = plan;

  if (plan.asking === "never") {
    const token = await givenToken(plan.token, provider, ends.input);
    if (typeof token === "object") return { stop: token, line };

    return { provider, json, asking: "never", mode: plan.mode, where: plan.where, login: plan.login, token, line };
  }

  // A person who ends a question stops the run at the place known by then: the one the line gave whole, or the one an earlier answer gave, where the question was of something else, such as a key; none where the question was the place itself.
  const ended = (at: unknown): Unsettled => ({ stop: STOPPED, line: { ...line, at } });
  const where = plan.where.known ? plan.where : await askWhere(plan.where.open, ends.screen, secrets, plan.where.at);
  if ("ended" in where) return ended(where.at);

  const stopped = ended(where.where);
  const login = plan.login ?? (await askLogin(ends.screen));
  if (login === undefined) return stopped;

  const token = plan.token ?? (await askToken({ provider, where: where.where, work: "install", rights: plan.rights }, ends.screen, browser));
  if (token === undefined) return stopped;

  return { provider, json, asking: "terminal", mode: plan.mode, where: where.where, login, token, line: { ...line, at: where.where } };
}
