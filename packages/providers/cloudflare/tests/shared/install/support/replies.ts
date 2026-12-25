// What the stand-in for the Cloudflare API is asked and what it answers: Cloudflare's documented envelopes, written by hand.

/** The pages a repeated list answers before an empty one: enough for a walk that never ends to show, few enough for the test to fail instead of hanging. */
const REPEATED_PAGES = 3;

/** One request the code under test sent. `path` holds the query string too; `jurisdiction` is the R2 jurisdiction the request names in its header, where it names one. */
export interface Asked {
  readonly method: string;
  readonly path: string;
  readonly key: string | null;
  readonly body: unknown;
  readonly jurisdiction?: string | undefined;
}

/** Wrap a result in Cloudflare's success envelope, with what a page says of its list where the result is one. */
export function reply(result: unknown, resultInfo?: Readonly<Record<string, number>>): Response {
  return Response.json({ success: true, errors: [], messages: [], result, result_info: resultInfo });
}

/** Cloudflare's failure envelope under an HTTP status. */
export function refusal(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ success: false, errors: [{ code, message }], messages: [], result: null }, { status, headers });
}

/** The page a list request asked for: the first where it named none. */
function pageAsked(asked: Asked): number {
  return Number(new URL(asked.path, "http://localhost").searchParams.get("page") ?? "1");
}

/** One page of a list: the items, and of the whole list its one page and its count. */
function paged(items: readonly unknown[], number: number, total: number): Response {
  return reply(items, { page: number, per_page: 20, total_pages: 1, count: items.length, total_count: total });
}

/** One page of a list: the items on page one and nothing after, as a list that fits one page answers. */
export function page(asked: Asked, items: readonly unknown[]): Response {
  const number = pageAsked(asked);

  return paged(number === 1 ? items : [], number, items.length);
}

/**
 * A list as Cloudflare answers `GET /accounts` to a token an account owns: the same items on every page asked, whatever its number, and one page named.
 * Cloudflare never answers that list empty. The fake does after a few pages, so a walk that stops only at an empty page fails its test on the extra calls instead of hanging it.
 */
export function repeatedPage(asked: Asked, items: readonly unknown[]): Response {
  const number = pageAsked(asked);

  return paged(number <= REPEATED_PAGES ? items : [], number, items.length);
}

/** What a request carried: its JSON, or for a form the JSON text of each field, read, and the whole text of each file. */
export async function bodyOf(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.startsWith("multipart/form-data") === true) {
    const fields = [...(await request.formData()).entries()].map(async ([name, value]) => [name, typeof value === "string" ? JSON.parse(value) : await (value as Blob).text()]);

    return Object.fromEntries(await Promise.all(fields));
  }

  const text = await request.text();

  return text === "" ? undefined : JSON.parse(text);
}
