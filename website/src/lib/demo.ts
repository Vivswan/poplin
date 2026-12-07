/** One way into the running demo: what the top bar calls it, its https address, and the install's dashboard when the build gave one. */
export interface DemoLink {
  readonly label: string;
  readonly href: string;
  readonly dashboard?: string;
}

/** What a build may be given of one install: the address of its demo, and of its dashboard. */
interface InstallValues {
  readonly demo?: string;
  readonly dashboard?: string;
}

/** The values a build may be given: the addresses of each kind of install. */
interface DemoValues {
  /** The build's `DEMO_URL` and `DASHBOARD_URL`: the install under a domain. */
  readonly domain: InstallValues;

  /** The build's `DEMO_URL_NO_DOMAIN` and `DASHBOARD_URL_NO_DOMAIN`: the install without a domain. */
  readonly noDomain: InstallValues;
}

/** What the top bar holds for the demo: no entry, one plain link, or a menu of both kinds of install. */
type DemoEntry = { readonly kind: "none" } | { readonly kind: "one"; readonly link: DemoLink } | { readonly kind: "two"; readonly links: readonly [DemoLink, DemoLink] };

/** A value as an address, written as a browser writes it; nothing unless it is an https address. */
function httpsAddress(value: string | undefined): string | undefined {
  const given = URL.parse(value ?? "");

  return given?.protocol === "https:" ? given.href : undefined;
}

/** The running demo's address, from the build's `DEMO_URL`; nothing unless that is an https address. */
export function demoAddress(): string | undefined {
  return httpsAddress(process.env.DEMO_URL);
}

/** The way into one install's demo: nothing unless the demo's value is an https address; its dashboard rides along when that value is one too. */
function demoLink(label: string, values: InstallValues): DemoLink | undefined {
  const href = httpsAddress(values.demo);
  if (href === undefined) return undefined;

  const dashboard = httpsAddress(values.dashboard);

  return dashboard === undefined ? { label, href } : { label, href, dashboard };
}

/** The top bar's demo entry from the build's values: a value that is no https address counts as not given. */
export function demoEntry(values: DemoValues): DemoEntry {
  const [first, second] = [demoLink("With a domain", values.domain), demoLink("Without a domain", values.noDomain)].filter((link) => link !== undefined);
  if (first === undefined) return { kind: "none" };
  if (second === undefined) return { kind: "one", link: first };

  return { kind: "two", links: [first, second] };
}
