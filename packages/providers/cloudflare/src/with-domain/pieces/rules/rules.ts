// The rules poplin owns in a phase of the zone. Each carries a fixed `ref`, the name the Rulesets API keeps on a rule, and poplin changes no rule without it.

import { BasePhases } from "cloudflare/resources/rulesets/phases/phases";
import { BaseRules } from "cloudflare/resources/rulesets/rules";
import { BaseRulesets } from "cloudflare/resources/rulesets/rulesets";
import { type CloudflareResult, type Connection, callCloudflare } from "../../../shared/install/client";
import { INSTALL_OBJECTS } from "../../../shared/install/install-objects";
import { applySteps, type Mode, reportOf, type Synced } from "../../../shared/install/sync";

/** The status Cloudflare answers for a phase that never had a rule. */
const NOT_FOUND_STATUS = 404;

/** The characters a hostname in a rule expression may hold. */
const LITERAL = /^[a-z0-9.-]+$/;

/** The name poplin gives the ruleset it makes in a phase that had none. A ruleset of another name was the zone's before, and poplin only keeps its rules in it. */
export const NEW_RULESET_NAMES = {
  http_ratelimit: INSTALL_OBJECTS.rateRuleset,
  http_request_firewall_custom: INSTALL_OBJECTS.guardRuleset,
  http_request_dynamic_redirect: INSTALL_OBJECTS.redirectRuleset,
} as const;

/** The phases poplin keeps a rule in: the rate limiting rules, the custom rules that run before them, and the redirects. */
export type Phase = keyof typeof NEW_RULESET_NAMES;

/** How a rate rule counts and for how long it blocks. */
interface RateLimit {
  readonly characteristics: string[];
  readonly period: number;
  readonly requests_per_period: number;
  readonly mitigation_timeout: number;
}

/** Where a redirect rule sends a request: an address the rule language computes, the status it answers with, and whether the query goes along. */
interface RedirectTo {
  readonly from_value: { readonly target_url: { readonly expression: string }; readonly status_code: 301; readonly preserve_query_string: boolean };
}

/** What every rule of poplin's carries. */
interface RuleText {
  readonly ref: string;
  readonly description: string;
  readonly expression: string;
  readonly enabled: true;
}

/** A rule as poplin writes it: one that blocks, with `ratelimit` on a rate rule alone, or one that redirects. */
export type RuleBody = (RuleText & { readonly action: "block"; readonly ratelimit?: RateLimit }) | (RuleText & { readonly action: "redirect"; readonly action_parameters: RedirectTo });

/** A rule as the zone has it now. */
interface ZoneRule {
  readonly id: string;
  readonly ref?: string;
  readonly description?: string;
  readonly expression?: string;
  readonly action?: string;
  readonly enabled?: boolean;
  readonly action_parameters?: unknown;
  readonly ratelimit?: {
    readonly characteristics: readonly string[];
    readonly period: number;
    readonly requests_per_period?: number;
    readonly mitigation_timeout?: number;
    readonly counting_expression?: string;
  };
}

/** A phase's entry point ruleset; a zone that never had a rule in the phase has none. */
export interface PhaseRules {
  readonly id: string;
  readonly rules: readonly ZoneRule[];
}

/** A phase's entry point ruleset as it was read, with the name it was made under. */
export interface NamedPhaseRules extends PhaseRules {
  readonly name: string;
}

/** A rule poplin wants in a phase. `hasRoom` says whether the plan allows one more rule there, and `full` is the reason given when it does not. */
interface OwnRule {
  readonly subject: string;
  readonly rule: RuleBody;
  readonly hasRoom: boolean;
  readonly full: string;
}

/** One step of a rules plan; `subject` names the rule. A `create` with no `rulesetId` makes the phase's ruleset too. */
export type RuleStep =
  | { readonly kind: "create"; readonly subject: string; readonly rulesetId: string | undefined; readonly rule: RuleBody }
  | { readonly kind: "change"; readonly subject: string; readonly rulesetId: string; readonly ruleId: string; readonly rule: RuleBody }
  | { readonly kind: "leave"; readonly subject: string }
  | { readonly kind: "remove"; readonly subject: string; readonly rulesetId: string; readonly ruleId: string }
  | { readonly kind: "skip"; readonly subject: string; readonly reason: string };

function sameLimit(limit: ZoneRule["ratelimit"], wanted: RateLimit | undefined): boolean {
  if (limit === undefined || wanted === undefined) return limit === wanted;

  const sameNumbers =
    limit.period === wanted.period && limit.requests_per_period === wanted.requests_per_period && limit.mitigation_timeout === wanted.mitigation_timeout;

  // A counting expression would count other requests than the ones the rule matches.
  const countsMatches = (limit.counting_expression ?? "") === "";

  return sameNumbers && countsMatches && [...limit.characteristics].sort().join(" ") === wanted.characteristics.join(" ");
}

// A redirect goes where the rule says only while its target is the wanted expression and no fixed address stands beside it.
function sameRedirect(parameters: unknown, wanted: RedirectTo): boolean {
  const from = (parameters as Partial<RedirectTo> | undefined)?.from_value;
  const target: { readonly expression?: string; readonly value?: string } | undefined = from?.target_url;
  const sameTarget = target?.expression === wanted.from_value.target_url.expression && target.value === undefined;

  return sameTarget && from?.status_code === wanted.from_value.status_code && from.preserve_query_string === wanted.from_value.preserve_query_string;
}

function sameRule(rule: ZoneRule, body: RuleBody): boolean {
  const sameText = rule.expression === body.expression && rule.description === body.description;
  if (!sameText || rule.action !== body.action || rule.enabled === false) return false;

  if (body.action === "redirect") return sameRedirect(rule.action_parameters, body.action_parameters);

  return sameLimit(rule.ratelimit, body.ratelimit);
}

/**
 * Write a hostname, or the ending of the site hostnames, as a string of the rule language.
 *
 * @throws {Error} a hostname that was cast instead of checked holds a character outside `a-z`, `0-9`, `.`, and `-`
 */
export function quoted(text: string): string {
  // The brand already proves these characters; the check holds the line if a string is ever cast to one.
  if (!LITERAL.test(text)) throw new Error("only a checked hostname may enter a rule expression");

  return `"${text}"`;
}

/**
 * Write the terms that are true for a request to a site hostname, one per ending.
 *
 * @param endings - what a site hostname ends with, from the layout's `siteEndings`
 * @throws {Error} an ending that was cast instead of checked holds a character outside `a-z`, `0-9`, `.`, and `-`
 */
export function siteTerms(endings: readonly string[]): string[] {
  return endings.map((ending) => `ends_with(http.host, ${quoted(ending)})`);
}

/**
 * Write the expression that is true for a request to a site hostname and for no other, the admin hostname included.
 *
 * @returns one term, or several joined by `or` inside brackets, so the expression stands whole in front of an `and`
 * @throws {Error} an ending that was cast instead of checked holds a character outside `a-z`, `0-9`, `.`, and `-`
 */
export function sitesExpression(endings: readonly string[]): string {
  const terms = siteTerms(endings);

  return terms.length === 1 ? (terms[0] ?? "") : `(${terms.join(" or ")})`;
}

/**
 * Compute the removal of a rule poplin no longer wants.
 *
 * @returns one `remove` for the rule with this `ref`, or no step when the phase has none
 */
export function removeOwnRule(subject: string, ref: string, current: PhaseRules | undefined): RuleStep[] {
  const own = current?.rules.find((rule) => rule.ref === ref);
  if (current === undefined || own === undefined) return [];

  return [{ kind: "remove", subject, rulesetId: current.id, ruleId: own.id }];
}

/**
 * Compute the step that makes one rule of poplin's match what it wants.
 *
 * @param current - the phase's entry point ruleset as it is now
 * @returns a step that names the rule with the wanted `ref` and no other rule of the phase
 */
export function planOwnRule(wanted: OwnRule, current: PhaseRules | undefined): RuleStep {
  const own = current?.rules.find((rule) => rule.ref === wanted.rule.ref);

  if (current === undefined || own === undefined) {
    if (!wanted.hasRoom) return { kind: "skip", subject: wanted.subject, reason: wanted.full };

    return { kind: "create", subject: wanted.subject, rulesetId: current?.id, rule: wanted.rule };
  }

  if (sameRule(own, wanted.rule)) return { kind: "leave", subject: wanted.subject };

  return { kind: "change", subject: wanted.subject, rulesetId: current.id, ruleId: own.id, rule: wanted.rule };
}

/**
 * Read a phase's entry point ruleset as the zone has it now.
 *
 * @returns the ruleset with its rules, or `undefined` for a phase that never had a rule
 */
export async function readPhase(connection: Connection, zoneId: string, phase: Phase): Promise<CloudflareResult<NamedPhaseRules | undefined>> {
  const ruleset = await callCloudflare(connection, (api) => new BasePhases(api).get(phase, { zone_id: zoneId }));
  if (ruleset.ok) {
    // The SDK types the answer as nullable and its id and name as optional: a null answer is a phase with no ruleset, and the rest is read as a rule's id is.
    const read = ruleset.value;
    if (read === null) return { ok: true, value: undefined };

    return { ok: true, value: { id: read.id ?? "", name: read.name ?? "", rules: (read.rules ?? []).map((rule) => ({ ...rule, id: rule.id ?? "" })) } };
  }

  // Cloudflare answers 404 for a phase that never had a rule.
  if (ruleset.failure === "refused" && ruleset.status === NOT_FOUND_STATUS) return { ok: true, value: undefined };

  return ruleset;
}

// Each change is sent for one rule by its id, so the phase's other rules are in no request.
export async function applyRuleSteps(connection: Connection, zoneId: string, phase: Phase, steps: readonly RuleStep[], mode: Mode): Promise<Synced> {
  // A phase with no ruleset gets its new rules in the one request that makes the ruleset.
  const founding = steps.filter((step) => step.kind === "create" && step.rulesetId === undefined);
  const foundingRules = founding.flatMap((step) => (step.kind === "create" ? [step.rule] : []));

  return applySteps(steps, async (step) => {
    if (step.kind === "remove")
      return callCloudflare(connection, (api) => new BaseRules(api).delete(step.ruleId, { zone_id: zoneId, ruleset_id: step.rulesetId }));

    if (step.kind === "change")
      return callCloudflare(connection, (api) => new BaseRules(api).edit(step.ruleId, { zone_id: zoneId, ruleset_id: step.rulesetId, ...step.rule }));

    const rulesetId = step.rulesetId;
    if (rulesetId !== undefined) return callCloudflare(connection, (api) => new BaseRules(api).create(rulesetId, { zone_id: zoneId, ...step.rule }));

    // The first founding step sent this rule already.
    if (step !== founding[0]) return { ok: true, value: undefined };

    return callCloudflare(connection, (api) => new BaseRulesets(api).create({ zone_id: zoneId, kind: "zone", phase, name: NEW_RULESET_NAMES[phase], rules: foundingRules }));
  }, mode);
}

/**
 * Make poplin's rules in one phase of the zone match a plan.
 *
 * @param plan - computes the steps from the phase's entry point ruleset as it is now; a phase that never had a rule has none
 * @param mode - `plan` reads the phase and sends no change
 * @returns what was created, changed, left, removed, and skipped, or the failure with the report of the steps done before it
 */
export async function syncPhase(
  connection: Connection,
  zoneId: string,
  phase: Phase,
  plan: (current: NamedPhaseRules | undefined) => RuleStep[],
  mode: Mode,
): Promise<Synced> {
  const current = await readPhase(connection, zoneId, phase);
  if (!current.ok) return { ...current, report: reportOf([]) };

  return applyRuleSteps(connection, zoneId, phase, plan(current.value), mode);
}
