// The line a command of the family was read from, as the provider's tests build it: at a place, with the choices a test names. The CLI's one writer renders every command from it.

import type { Line, Provider } from "../../../../../../cli/src/install/records";

/**
 * A line at a place, as the parser would have read it: the provider named, the package carrying it alone, no choice unless given.
 *
 * @param at - the place as the provider read it; `undefined` for a line that gave none
 */
export function lineAt(provider: Provider | undefined, at: unknown, more: Partial<Line> = {}): Line {
  return { provider, several: false, at, dryRun: false, keepData: false, update: false, user: undefined, platform: "linux", ...more };
}
