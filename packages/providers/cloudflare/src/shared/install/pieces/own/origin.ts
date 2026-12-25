// An origin the Worker can reach: a scheme and a host of the internet, which a bucket of the person's own and a database of their own are each named by.
//
//   https://s3.example.com         an origin: a scheme, a host, a port where it has one, and nothing else
//   https://s3.example.com/        the same origin, with the slash a person types at its end by habit: taken, and spelled without it
//   https://s3.example.com:443     the same origin, naming its scheme's own port: taken, and spelled without it
//   https://s3.example.com/data    no origin: it has a path
//   https://203.0.113.5            an IP address, which a Worker's fetch refuses
//   http://localhost:9000          this machine, which no Worker reaches
//
// The parser lowercases a scheme and a host and leaves the scheme's own port out, so an origin typed in capitals or with that port is one, and is spelled as the parser spells it.

import { isLoopback } from "@poplin/core/src/api/loopback";
import { parseHostname } from "@poplin/core/src/names/hostname";
import * as v from "valibot";

/** An IP address, which a Worker cannot fetch from: four numbers, or an IPv6 address. */
const IP = v.pipe(v.string(), v.ip());

/** Why a text is no origin the Worker can reach: no origin at all, an IP address, or a name of the installing machine. */
export type OriginRefusal = "origin" | "ip" | "local";

/**
 * Whether a text is an origin: a scheme and a host, with a port or the scheme's own named or not, in any case, and nothing else, which is a text the parser reads as its origin and a slash. A path, a
 * search, a hash, or a login before the host makes it another text than its own origin.
 */
function isOrigin(text: string): boolean {
  if (!URL.canParse(text)) return false;

  const url = new URL(text);

  return (url.protocol === "https:" || url.protocol === "http:") && url.href === `${url.origin}/`;
}

/** Whether a host is an IP address; a URL keeps an IPv6 address in brackets, which are no part of it. */
function isIpHost(hostname: string): boolean {
  return v.safeParse(IP, hostname.replace(/^\[|\]$/g, "")).success;
}

/** Whether a host names the machine itself: the loopback names a URL writes, and any name under `localhost`, which no Worker's fetch reaches. */
function isLocalHost(hostname: string): boolean {
  return isLoopback(hostname) || hostname.endsWith(".localhost");
}

/**
 * Why a text is no origin the Worker can reach: no origin, or a host that is no hostname of the internet; an IP address, which a Worker's fetch refuses; or a name of the installing machine, which it never reaches.
 *
 * @returns the refusal, which a line's reader words and a variable's schema refuses on; `undefined` for an origin the Worker can reach
 */
export function originRefusal(text: string): OriginRefusal | undefined {
  if (!isOrigin(text)) return "origin";

  const { hostname } = new URL(text);
  if (isIpHost(hostname)) return "ip";

  if (isLocalHost(hostname)) return "local";

  return parseHostname(hostname).ok ? undefined : "origin";
}

/** An origin as the parser spells it, the scheme and the host in lowercase and the scheme's own port left out, for a text that is one; any other text as it is, for the refusal to name. */
export function spelledOrigin(text: string): string {
  return isOrigin(text) ? new URL(text).origin : text;
}

/** The host of an origin, with its port where it has one: the one part of the address a person reads it by. */
export function hostOf(origin: string): string {
  return URL.parse(origin)?.host ?? origin;
}
