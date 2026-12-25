// What `poplin uninstall` is read into, and what it works through. The words of the command line become one request that can only be valid.
//
//   words         -> parseUninstall -> UninstallPlan: every answer given, or still to ask where a person can be asked
//   UninstallPlan -> settled        -> UninstallRequest: where the install is, the token, and how to run
//
// A removal is confirmed by the word its plan asks for, the install's own address as a rule: typed when a person is asked, or given with the line. A plan that takes nothing a name vouches for asks none,
// and a line that gave none with nobody to ask goes on with such a plan alone.

import type { Token } from "../../../../core/src/install/installer";
import type { GivenToken, Known, Line, Provider, Rights } from "../records";

/** The proof of which install is meant, given with the line. */
interface Given {
  readonly by: "flag";
  readonly typed: string;
}

/** No proof given, on a line with nobody to ask: the provider takes it for a plan that asks for no word, and refuses it for one that names a word. */
export interface Absent {
  readonly by: "none";
}

/** The proof of which install is meant, typed once the list was shown. */
interface Typing {
  readonly by: "typing";
}

/**
 * How a run goes. A dry run lists what a run with the same `data` would do, and removes nothing, so it has no proof.
 *
 * @typeParam Asked - `Typing` for a run that can ask a person, and `Absent` for one that cannot: then the proof is the line's, or none
 */
export type RemovalMode<Asked> = { readonly mode: "dry-run"; readonly data: "remove" | "keep" } | { readonly mode: "apply"; readonly confirm: Given | Asked; readonly data: "remove" | "keep" };

/**
 * The command line, read. A run that asks nothing holds every answer; one on a terminal holds each answer given, and asks for the rest.
 *
 * `where` on a terminal is the provider's own answer, or the questions it still has. `token` there is the one the variable held, and `rights` what a person is asked to make one with.
 */
export type UninstallPlan = { readonly provider: Provider; readonly json: boolean } & (
  | { readonly asking: "never"; readonly mode: RemovalMode<Absent>; readonly where: unknown; readonly token: GivenToken }
  | {
      readonly asking: "terminal";
      readonly mode: RemovalMode<Typing>;
      readonly where: Known;
      readonly token: Token | undefined;
      readonly rights: Rights;
    }
);

/** Everything a run needs, each answer checked where it was read. */
export type UninstallRequest = { readonly provider: Provider; readonly json: boolean; readonly where: unknown; readonly token: Token; readonly line: Line } & (
  | { readonly asking: "terminal"; readonly mode: RemovalMode<Typing> }
  | { readonly asking: "never"; readonly mode: RemovalMode<Absent> }
);
