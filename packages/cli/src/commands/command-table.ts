// The command table: every command, its arguments, and its flags. The parser accepts what it lists, the help prints what it lists, and a hint is written with its names, so the three cannot disagree.

import { TOKEN_VARIABLES } from "../local/current-login";

/** The word of the program, which every command line starts with. */
export const PROGRAM = "poplin";

/** The flag that asks for a command's help. */
export const HELP_FLAG = "--help";

/** The flag that asks for the version. */
export const VERSION_FLAG = "--version";

/** The flag that turns `poplin doctor` into a repair with an account token, whose words its own parser reads. */
export const REPAIR_FLAG = "--repair";

/** The flag that asks for the help of every command at once, which works with no command alone. */
export const FULL_HELP = { name: "--full-help", about: "Show every command's help" } as const satisfies FlagSpec;

/** What the flags that more than one parser reads mean, the same in every help that lists them. */
export const FLAG_WORDS = {
  dryRun: "Show what would change. Change nothing.",
  repair: "Repair the install with an account token",
  update: "Update to the latest version first",
  addUser: "Add one user",
  yes: "Never prompt. A missing answer stops the run.",
  tokenStdin: `Read the account token from stdin\nOr set ${TOKEN_VARIABLES.install}.`,
  allPermissions: "Ask for a token with the optional permissions too",
  server: "Refuse to use a login for another install",
} as const;

/** The two flags every command takes, whose names say what they do. */
const EVERYWHERE = [
  { name: HELP_FLAG, about: "" },
  { name: VERSION_FLAG, about: "" },
] as const satisfies readonly FlagSpec[];

/** The flag that asks for the one JSON value in place of the lines. */
const JSON_FLAG = { name: "--json", about: "" } as const satisfies FlagSpec;

/** The flags of a command that talks to an install. */
const INSTALL_FLAGS = installFlags(FLAG_WORDS.server);

/** The variables a command reads beside its flags, for the help of `poplin` itself. */
export const ENVIRONMENT: readonly (readonly [name: string, about: string])[] = [
  ["POPLIN_SERVER", "URL of the install, set with POPLIN_TOKEN"],
  ["POPLIN_TOKEN", "Token used instead of the stored login"],
  ["POPLIN_CONFIG_DIR", "Folder of the stored login"],
];

/** The flag that asks what a command would do, with nothing changed. */
const DRY_RUN = { name: "--dry-run", about: FLAG_WORDS.dryRun } as const satisfies FlagSpec;

/** The argument that names one site. */
const SITE = { name: "site", about: "Site label, id, public name, or URL" };

/** The settings of a site, the same when it is published and when it is changed. */
const SITE_SETTINGS = [
  { name: "--private", about: "Only users of this install can open it" },
  { name: "--unlisted", about: "Anyone with the URL can open it" },
  { name: "--public", about: "Everyone can open it, at its public name" },
  { name: "--public-name", value: "<name>", about: "Public name\nDefaults to the site's public name, else to its name.", with: "--public" },
  { name: "--title", value: "<title>", about: 'Dashboard title\n"" uses the page title.' },
  { name: "--search-engines", value: "on|off", about: "Allow search indexing, if the install permits" },
  { name: "--embeddable", value: "on|off", about: "Allow other pages to frame it and load its files" },
  { name: "--expires", value: "<when>", about: "Move to the trash after 7d, on 2026-12-01, or never" },
] as const satisfies readonly FlagSpec[];

/** The command the bare form `poplin <path>` runs. */
export const BARE_COMMAND = "publish";

/** A short session from the first publish to the trash, for the help of `poplin` itself. */
export const SESSION = [
  "poplin ./report",
  "poplin ./report --site report--k3f9x2ab71qz",
  "poplin set report--k3f9x2ab71qz --public",
  "poplin delete report",
];

/** The commands that work at a provider, as their rows of the help: the providers and their options are known only when one runs, so its own parser reads its words. The first leads the group of the commands about an install, and the last ends it. */
export const PROVIDER_COMMANDS = [
  {
    name: "install",
    group: "Install:",
    about: "Install poplin in your provider account",
    arguments: [{ name: "provider", about: "Where to install (default: list the providers)", required: false }],
  },
  {
    name: "uninstall",
    group: "Install:",
    about: "Remove the install from the provider",
    arguments: [{ name: "provider", about: "Where the install is (default: list the providers)", required: false }],
  },
] as const;

/** Every command, in the order the help lists them. */
export const COMMANDS = [
  {
    name: "publish",
    group: "Publish:",
    about: "Publish a folder or one HTML file",
    arguments: [{ name: "path", about: "A folder with an index.html, or one HTML file\nWith no publish command, prefix the path: ./report", required: true }],
    flags: [
      { name: "--site", value: "<site>", about: "Update this site: label, id, public name, or URL" },
      { name: "--name", value: "<name>", about: "Name the site. With --site, rename it." },
      DRY_RUN,
      ...SITE_SETTINGS,
      ...INSTALL_FLAGS,
    ],
    examples: [
      "poplin ./report",
      "poplin ./report.html",
      "poplin ./demo --unlisted --expires 7d",
      "poplin ./report --site report--k3f9x2ab71qz",
    ],
  },
  {
    name: "set",
    group: "Sites:",
    about: "Change a site's settings",
    arguments: [{ ...SITE, required: true }],
    flags: [
      { name: "--name", value: "<name>", about: "Rename the site. Old URLs keep working." },
      DRY_RUN,
      ...SITE_SETTINGS,
      ...INSTALL_FLAGS,
    ],
    examples: [
      "poplin set report--k3f9x2ab71qz --unlisted",
      "poplin set report--w8t1c5n0ze4u --public --public-name docs",
      'poplin set report--k3f9x2ab71qz --title "Q3 sales"',
    ],
  },
  {
    name: "show",
    group: "Sites:",
    about: "Show a site's details",
    arguments: [{ ...SITE, required: true }],
    flags: INSTALL_FLAGS,
    examples: [],
  },
  {
    name: "rollback",
    group: "Sites:",
    about: "Roll back a site to its previous version",
    arguments: [{ ...SITE, required: true }],
    flags: [
      { name: "--to", value: "<version>", about: "Roll back to this version instead" },
      DRY_RUN,
      ...INSTALL_FLAGS,
    ],
    examples: ["poplin rollback report--k3f9x2ab71qz --to 4"],
  },
  {
    name: "new-link",
    group: "Sites:",
    about: "Rotate a site id. URLs with the old id stop working.",
    arguments: [{ ...SITE, required: true }],
    flags: [DRY_RUN, ...INSTALL_FLAGS],
    examples: [],
  },
  {
    name: "duplicate",
    group: "Sites:",
    about: "Make a private copy of a site",
    arguments: [{ ...SITE, required: true }],
    flags: [
      { name: "--name", value: "<name>", about: "Name of the copy (default: the site's name)" },
      DRY_RUN,
      ...INSTALL_FLAGS,
    ],
    examples: ["poplin duplicate report--k3f9x2ab71qz --name report-draft"],
  },
  {
    name: "delete",
    group: "Sites:",
    about: "Move a site to the trash",
    arguments: [{ ...SITE, required: true }],
    flags: [
      { name: "--no-trash", about: "Delete permanently. Prompts for the site's label.\nPermanent deletion needs a terminal." },
      DRY_RUN,
      ...INSTALL_FLAGS,
    ],
    examples: ["poplin delete report --no-trash --dry-run"],
  },
  {
    name: "restore",
    group: "Sites:",
    about: "Restore a site from the trash",
    arguments: [{ ...SITE, required: true }],
    flags: [DRY_RUN, ...INSTALL_FLAGS],
    examples: [],
  },
  {
    name: "list",
    group: "Sites:",
    about: "List sites",
    arguments: [],
    flags: [{ name: "--trash", about: "List trashed sites instead" }, ...INSTALL_FLAGS],
    examples: [],
  },
  {
    name: "login",
    group: "Auth:",
    about: "Log this machine in. Approve it in the dashboard.",
    arguments: [],
    flags: [
      { name: "--publisher", about: "Store a publisher token, limited to its own sites" },
      { name: "--machine", value: "<name>", about: "Machine name in the dashboard" },
      { name: "--no-browser", about: "" },
      ...installFlags("Install to log in to (default: the stored login's)"),
    ],
    examples: ["poplin login --server https://poplin.example.com", "poplin login --publisher --machine ci-runner"],
  },
  {
    name: "logout",
    group: "Auth:",
    about: "Revoke and delete the stored token",
    arguments: [],
    flags: [DRY_RUN, ...INSTALL_FLAGS],
    examples: [],
  },
  {
    name: "whoami",
    group: "Auth:",
    about: "Show the install, role, and token id",
    arguments: [],
    flags: INSTALL_FLAGS,
    examples: [],
  },
  {
    name: "config",
    group: "Install:",
    about: "Get or set install settings",
    arguments: [
      { name: "key", about: "Setting to get or set (default: get all)", required: false },
      { name: "value", about: "New value, written as its key's example below", required: false },
    ],
    flags: [DRY_RUN, ...INSTALL_FLAGS],
    examples: ["poplin config versions_kept 10", "poplin config outside_pages allowed"],
  },
  {
    name: "doctor",
    group: "Install:",
    about: "Check the install, or repair it with --repair",
    arguments: [],
    flags: [
      { name: REPAIR_FLAG, about: `${FLAG_WORDS.repair}\nMore options: poplin doctor --repair --help` },
      { name: "--update", about: FLAG_WORDS.update, with: REPAIR_FLAG },
      { ...DRY_RUN, with: REPAIR_FLAG },
      { name: "--add-user", value: "<email>", about: FLAG_WORDS.addUser, with: REPAIR_FLAG },
      { name: "--yes", about: FLAG_WORDS.yes, with: REPAIR_FLAG },
      { name: "--token-stdin", about: FLAG_WORDS.tokenStdin, with: REPAIR_FLAG },
      { name: "--all-permissions", about: FLAG_WORDS.allPermissions, with: REPAIR_FLAG },
      ...installFlags(`${FLAG_WORDS.server}\n--repair takes no --server.`),
    ],
    examples: ["poplin doctor --repair --dry-run", "poplin doctor --repair --add-user you@example.com", "poplin doctor --repair --update"],
  },
  {
    name: "update",
    group: "Install:",
    about: "Update the install to the latest version",
    arguments: [],
    flags: [
      { name: "--to", value: "<version>", about: "Update to this version instead\nA downgrade can only undo the last update.\nA downgrade fails if the update changed the schema." },
      DRY_RUN,
      ...INSTALL_FLAGS,
    ],
    examples: ["poplin update --to 0.2.0"],
  },
  {
    name: "export",
    group: "Backup:",
    about: "Export all sites with the settings, or one, as a zip",
    arguments: [{ ...SITE, about: `${SITE.about} (default: all)`, required: false }],
    flags: [
      { name: "--out", value: "<file>", about: "Output zip (default: poplin-backup-<day>.zip)" },
      { name: "--overwrite", about: "" },
      { name: "--all-versions", about: "Include kept versions (default: live only)" },
      ...INSTALL_FLAGS,
    ],
    examples: ["poplin export --all-versions --out backup.zip", "poplin export report--k3f9x2ab71qz"],
  },
  {
    name: "import",
    group: "Backup:",
    about: "Import a backup zip without overwriting sites",
    arguments: [{ name: "zip", about: "A zip made by export", required: true }],
    flags: [
      { name: "--site", value: "<site>", about: "Import only this site" },
      { name: "--settings", about: "Replace the install's settings\nKeeps users and alert_users" },
      { name: "--users", about: "Replace users and alert_users too", with: "--settings" },
      DRY_RUN,
      ...INSTALL_FLAGS,
    ],
    examples: ["poplin import backup.zip --site report--k3f9x2ab71qz", "poplin import backup.zip --settings --users"],
  },
  {
    name: "mcp",
    group: "Agent:",
    about: "Run the MCP server over stdio",
    arguments: [],
    flags: EVERYWHERE,
    examples: [],
  },
  {
    name: "help",
    group: "Help:",
    about: "Show help for a command",
    arguments: [{ name: "command", about: "Command to explain (default: the overview)", required: false }],
    flags: EVERYWHERE,
    examples: [],
  },
] as const satisfies readonly CommandSpec[];

/** One flag of a command: a switch, or with a `value` one that takes it. One `with` another is listed under it in the help. An empty `about` is for a name that says it all; a case to know before a run is a sentence on a line of its own. */
interface FlagSpec {
  readonly name: `--${string}`;
  readonly value?: string;
  readonly about: string;
  readonly with?: `--${string}`;
}

/** One command: the word that runs it, the arguments it takes in order, the flags it accepts, and the command lines its help shows. */
export interface CommandSpec {
  readonly name: string;
  readonly group: string;
  readonly about: string;
  readonly arguments: readonly { readonly name: string; readonly about: string; readonly required: boolean }[];
  readonly flags: readonly FlagSpec[];
  readonly examples: readonly string[];
}

/** One command as the table lists it, with the names of its own: the parser narrows a line to one of these, and a hint is written with its names. */
export type ListedCommand = (typeof COMMANDS)[number];

/** The word of a command in the table. */
export type CommandName = ListedCommand["name"];

/** A word that runs a command: one of the table's, or one of the two that work at a provider. */
export type CommandWord = CommandName | (typeof PROVIDER_COMMANDS)[number]["name"];

/** The flags one command declares, by its word. A command that works at a provider declares none here, since its provider's parser reads its words, so any flag passes for it. */
type FlagsOf<Name extends CommandWord> = Name extends CommandName ? Extract<ListedCommand, { readonly name: Name }>["flags"][number] : FlagSpec;

/** The members of a union as one intersection: what every one of them is. */
type Intersected<Union> = (Union extends unknown ? (member: Union) => void : never) extends (member: infer Member) => void ? Member : never;

/** The flag names of each command of a union, boxed one command at a time, so that the intersection of the boxes holds the flags every command declares. */
type BoxedFlagNames<Name extends CommandWord> = Name extends unknown ? { readonly flags: FlagsOf<Name>["name"] } : never;

/** A flag a hint may write for a command, or for one of several it may end up naming: one every one of them declares, so the line rendered cannot name a flag its command lacks. */
type FlagName<Name extends CommandWord> = Intersected<BoxedFlagNames<Name>> extends { readonly flags: infer Flags } ? Flags : never;

/** A flag that takes a value, of any command a hint may name: the word after it is its value. */
type ValuedFlagName<Name extends CommandWord> = Name extends unknown ? Extract<FlagsOf<Name>, { readonly value: string }>["name"] : never;

/** Whether the word at an index of a hint's words is the last. */
type IsLast<Words extends readonly unknown[], Index> = Words extends readonly [...infer Init, unknown] ? (`${Init["length"]}` extends Index ? true : false) : false;

/** The word before the one at an index of a hint's words; none before the first. */
type WordBefore<Words extends readonly unknown[], Index> = Words extends readonly [...infer Init, unknown]
  ? `${Init["length"]}` extends Index
    ? Init extends readonly [...unknown[], infer Before]
      ? Before
      : undefined
    : WordBefore<Init, Index>
  : undefined;

/** A blank between two words of a line, as a shell splits them, the no-break space among them. */
type Blank = " " | "\t" | "\n" | "\r" | "\u00a0";

/** A word in a value's place, after a flag that takes one: neither a flag, empty, absent, nor blank at its start. */
type ValueWord<Word> = Word extends `-${string}` | "" | undefined | `${Blank}${string}` ? never : Word;

/** A word in a flag's or an argument's place: a flag the command declares, and every command the hint may name, one that takes a value never last; or any word that is no flag, such as a label. */
type FlagOrArgument<Name extends CommandWord, Words extends readonly (string | undefined)[], Index extends keyof Words, Word> = Word extends ValuedFlagName<Name>
  ? IsLast<Words, Index> extends true
    ? never
    : Extract<Word, FlagName<Name>>
  : Word extends `-${string}`
    ? Extract<Word, FlagName<Name>>
    : Word;

/** What no word of a hint holds, since the shell would read it as two words or as two commands: a flag after a blank, or a semicolon. */
type Split = `${string}${Blank}-${string}` | `${string};${string}`;

/**
 * One word of a hint after the command's, in its place: a placeholder, `<site>` or `<public name>`, as it is, one whole with no second mark and nothing the shell splits inside; the value of the flag before
 * it, where any flag that word may be takes one; or a flag or an argument. No word holds a flag after a blank or a semicolon, since the shell would split it in two.
 */
type WordAt<Name extends CommandWord, Words extends readonly (string | undefined)[], Index extends keyof Words, Word extends string | undefined> = Word extends `<${infer Inside}>`
  ? Inside extends `${string}<${string}` | `${string}>${string}` | "" | Split
    ? never
    : Word
  : Word extends Split
    ? never
    : [Extract<WordBefore<Words, Index>, ValuedFlagName<Name>>] extends [never]
      ? FlagOrArgument<Name, Words, Index, Word>
      : ValueWord<Word>;

/** The word at an index of a hint's words, each member of a union checked on its own, since `WordAt` takes the word as a type parameter of its own, so a flag that is one of two words is checked as the flag it may be. */
type HintWord<Name extends CommandWord, Words extends readonly (string | undefined)[], Index extends keyof Words> = Words[Index] extends string | undefined ? WordAt<Name, Words, Index, Words[Index]> : never;

/** The flags of a command that talks to an install, as a tuple of their own names: `--server` means something different on each such command. */
type InstallFlags = readonly [typeof JSON_FLAG, { readonly name: "--server"; readonly value: "<url>"; readonly about: string }, ...typeof EVERYWHERE];

/** The words of a hint, each checked in its place: a list of a known length, since a spread of an array of any length would leave no place to check. */
type HintWords<Name extends CommandWord, Words extends readonly (string | undefined)[]> = number extends Words["length"] ? readonly never[] : { readonly [Index in keyof Words]: HintWord<Name, Words, Index> };

/**
 * The flags of a command that talks to an install.
 *
 * @param server - what `--server` means on that command
 */
function installFlags(server: string): InstallFlags {
  return [JSON_FLAG, { name: "--server", value: "<url>", about: server }, ...EVERYWHERE];
}

/** The words of a command line, joined: an empty word or none is left out, so a usage with no argument ends at the command's word. */
function joined(words: readonly (string | undefined)[]): string {
  return words.filter((word) => word !== undefined && word !== "").join(" ");
}

/**
 * Write a command as it is typed after the program, for a hint, a usage, or a help's related line: its word, then the words given in their order.
 *
 * A flag among the words must be one the table declares for the command, and one that takes a value is followed by its value as the next word, so a hint cannot name a flag the command lacks.
 * A word of any other shape, such as `<site>` or a label, is written as it is.
 *
 * @param words - the words after the command's word; an empty word or none is left out
 */
export function afterProgram<Name extends CommandWord, const Words extends readonly (string | undefined)[]>(name: Name, ...words: HintWords<Name, Words>): string {
  return joined([name, ...words]);
}

/**
 * Write a command line as a person types it: the program, then the command and its words as `afterProgram` writes them.
 *
 * @param words - the words after the command's word, as `afterProgram` takes them
 */
export function commandLine<Name extends CommandWord, const Words extends readonly (string | undefined)[]>(name: Name, ...words: HintWords<Name, Words>): string {
  return joined([PROGRAM, name, ...words]);
}
