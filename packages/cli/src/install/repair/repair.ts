// `poplin doctor --repair`: mend the install at its provider, with an account token and no login, through the one interface a provider gives. It is the way back in.
//
//   words -> a plan -> the answers still open -> look for the install -> every row as the provider settles it -> what it came to
//
// A dry run goes the same way and changes nothing. Nothing is kept on this computer, and the token is in no line and no value.

import type { Token, Whole } from "../../../../core/src/install/installer";
import { exitCode } from "../../commands/exit-codes";
import type { Io } from "../../commands/records";
import { askToken, askWhere, type Browser, givenToken, lookFor, STOPPED } from "../ask";
import { type Retry, runCommand, type Show, stopped } from "../ends";
import { after, render, STEP } from "../line/command";
import type { InstallEnds, Line } from "../records";
import { rowValue, rowWording, type Unsettled, withThen } from "../report";
import { repairHelp } from "./help";
import { parseRepair, REPAIR_COMMAND, type RepairPlan } from "./parse";
import { foundWords, repairedLines, repairedValue, stopOf, unmended } from "./report";

/** What the look for an install is called while it runs. */
const LOOKING = "Checking the account for an install";

/** The command as it is typed after `poplin`, and what runs it again: this line, with its update and its user. */
const COMMAND = { name: REPAIR_COMMAND, again: (line: Line) => render(STEP.repair, line) } as const;

/** A plan with every answer in: where the install is, the token, and the line at that place. */
interface Request {
  readonly plan: RepairPlan;
  readonly where: unknown;
  readonly token: Token;
  readonly line: Line;
}

/** Bring a plan to a request: read the token that is piped, or ask for each answer the plan lacks. A stop holds the line at the place the run knew by then. `secrets` takes a secret reply, so no later line shows it. */
async function settled(plan: RepairPlan, line: Line, ends: InstallEnds, browser: Browser, secrets: Set<string>): Promise<Request | Unsettled> {
  if (plan.asking === "never") {
    const token = await givenToken(plan.token, plan.provider, ends.input);

    return typeof token === "object" ? { stop: token, line } : { plan, where: plan.where, token, line };
  }

  const where = plan.where.known ? plan.where : await askWhere(plan.where.open, ends.screen, secrets, plan.where.at);
  if ("ended" in where) return { stop: STOPPED, line: { ...line, at: where.at } };

  const at = { ...line, at: where.where };
  const token = plan.token ?? (await askToken({ provider: plan.provider, where: where.where, work: "repair", rights: plan.rights }, ends.screen, browser));

  return token === undefined ? { stop: STOPPED, line: at } : { plan, where: where.where, token, line: at };
}

/**
 * Look for the install with the token; a token that shows more than one place is asked which.
 *
 * @returns the whole install and the place it was found at; or why there is none to repair, with the line at the place the run knew by then, which a stop's next step carries
 */
async function look(request: Request, ends: InstallEnds, show: Show, secrets: Set<string>, placed: (where: unknown) => void): Promise<{ readonly found: Whole<unknown>; readonly where: unknown } | Unsettled> {
  const { plan, token, where } = request;
  const looked = await lookFor(
    { provider: plan.provider, token, where, asking: plan.asking, work: "repair" },
    ends,
    {
      looking: () => show.working(LOOKING),
      found: (found) => {
        if (found.state === "whole") show.line("note", foundWords(found));
      },
      placed,
    },
    secrets,
  );
  const line = { ...request.line, at: looked.where };
  if ("stop" in looked) return { stop: looked.stop, line };

  if (looked.found.state === "whole") return { found: looked.found, where: looked.where };

  return { stop: stopOf(looked.found, line), line };
}

/** Settle a plan's open answers, find the install, and mend it or say what a run would change. The token is hidden from the moment it is read. */
async function planned({ plan, line }: { readonly plan: RepairPlan; readonly line: Line }, io: Io, ends: InstallEnds, show: Show, secrets: Set<string>, retry: Retry): Promise<number> {
  const { provider, run, update } = plan;
  const command = { command: COMMAND, progress: { run } };
  const request = await settled(plan, line, ends, io, secrets);
  if ("stop" in request) return stopped(request.stop, show, { ...command, line: request.line });

  secrets.add(request.token);
  // The run keeps `retry` at the latest place it resolved, a person's answer to the account question included: a stop from outside its steps names the repair again there, with the user of the line.
  const placed = (where: unknown): Line => {
    const at = { ...request.line, at: where };
    retry.line = at;
    retry.progress ??= { run };

    return at;
  };
  placed(request.where);
  const ground = await look(request, ends, show, secrets, placed);
  if ("stop" in ground) return stopped(ground.stop, show, { ...command, line: ground.line });

  // The place the look settled on: every step named from here carries it.
  const at = placed(ground.where);

  const doing = run === "dry-run" ? "Planning the repair" : "Repairing the install";
  show.working(doing);

  const worded = rowWording(run);
  // A row that says to run something after names this line's repair, at the place of the run with its choices and its user.
  const thenWorded = withThen((then) => after(then, at));
  const rows: Record<string, unknown>[] = [];
  retry.progress = { run, rows };
  const mended = await provider.repair(ground.found, ground.where, { run, update, addUser: plan.addUser, rotate: true }, ends.reach, (said) => {
    const row = thenWorded(said);
    rows.push(rowValue(row, run));
    const { tone, text, hang } = worded(row);
    show.line(tone, text, hang);
    show.working(doing);
  });
  if (!mended.ok) return stopped(unmended(mended, at), show, { ...command, line: at });

  const repaired = { ...mended, rows: mended.rows.map(thenWorded) };
  for (const shown of repairedLines(repaired, run, at)) show.line(shown.tone, shown.text);

  show.value(repairedValue(repaired, run, ground.found, at));

  return exitCode({ kind: repaired.ready ? "done" : "failed" });
}

/**
 * Run the words after `poplin doctor`, of a line that carries `--repair`.
 *
 * @param io - the machine's ends: where to print, the environment, and whether a person is there to ask
 * @param ends - the providers the package carries, the screen, standard input, and what a provider reaches the world through
 * @returns the exit code: 0 nothing is left undone, or a dry run says a run would leave nothing; 1 something is, or would be, or no whole install is there; 2 written wrong or an answer missing; 5 no answer. Nothing throws
 */
export function runRepair(words: readonly string[], io: Io, ends: InstallEnds): Promise<number> {
  return runCommand({ ...COMMAND, parse: parseRepair, help: repairHelp, json: (plan) => plan.json, run: planned }, words, io, ends);
}
