// What a `fetch` throws, as each runtime shapes it, for the tests of whoever reads those errors.

/**
 * What a `fetch` throws, as a runtime shapes it: Node a `TypeError` with the code on its cause; Bun a `TypeError` with the code on itself for a connection, and a plain `Error` with the code for a body it broke off.
 *
 * @param shape - `node`; `bun` for a connection Bun lost; `bun-body` for a body Bun broke off
 * @param code - the code the runtime names, such as `ECONNRESET`
 */
export function thrownBy(shape: "bun" | "bun-body" | "node", code: string): Error {
  if (shape === "bun") return Object.assign(new TypeError("The socket connection was closed unexpectedly."), { code });

  if (shape === "bun-body") return Object.assign(new Error("Request body of 2 bytes does not match the Content-Length of 5"), { code });

  return new TypeError("fetch failed", { cause: Object.assign(new Error(`read ${code}`), { code }) });
}
