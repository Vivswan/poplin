// The help of `poplin doctor --repair`: its usage, the providers, its options and the provider's, the permissions, and the related commands.

import { commandLine, REPAIR_FLAG } from "../../commands/command-table";
import { type HelpPage, helpPage } from "../../commands/line/help-page";
import { type Look, PLAIN_LOOK } from "../../local/screen";
import { permissionsPart } from "../ask";
import type { Provider } from "../records";
import { optionRows } from "../report";
import { optionsOf } from "../line/words";
import { REPAIR_OPTIONS } from "./parse";

/**
 * Print the help of `poplin doctor --repair`.
 *
 * @param providers - the providers the built package carries
 * @param provider - the provider whose own options and token the help also lists; the only one the package carries when absent
 * @param look - how wide the stream shows it and whether in colour; plain lines of at most 80 characters when absent
 * @returns lines with no trailing newline
 */
export function repairHelp(providers: readonly Provider[], provider?: Provider, look: Look = PLAIN_LOOK): string {
  const [first, ...others] = providers;
  const shown = provider ?? (others.length === 0 ? first : undefined);
  const named = shown !== undefined && others.length > 0 ? shown.id : undefined;
  const page: HelpPage = {
    usage: [commandLine("doctor", REPAIR_FLAG, named, shown === undefined ? "<provider>" : shown.usage, "[options]")],
    about: "Repair the install at its provider. It needs no login.",
    parts: [
      { title: "Providers:", rows: shown === undefined ? providers.map((one) => [one.id, one.about]) : [] },
      { title: "Options:", rows: optionRows([...(shown === undefined ? [] : optionsOf(shown, "repair")), ...REPAIR_OPTIONS]) },
      permissionsPart("repair", shown),
      { title: "Related:", commands: [commandLine("doctor"), commandLine("update")] },
    ],
  };

  return helpPage(page, look);
}
