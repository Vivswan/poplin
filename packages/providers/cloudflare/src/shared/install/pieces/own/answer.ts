// One answer of an option the person's own bucket and database are each named by: the line's option, or its variable where the line gave none. An option outranks its variable.

import type { Given } from "@poplin/core/src/install/installer";

/** An option a person names a thing of their own by, with the variable that answers the same. */
export interface Answer {
  readonly flag: string;
  readonly variable: string;
}

/** The name an option is typed by, without its dashes, which a line's reading keys it by. */
function nameOf(answer: Answer): string {
  return answer.flag.slice(2);
}

/** The answer as its option or its variable gave it; `undefined` where neither did, or the variable holds nothing. An option with nothing in it is kept, and refused by its own rule. */
export function saidOf(given: Given, answer: Answer): string | undefined {
  const typed = given.flags.get(nameOf(answer));
  if (typeof typed === "string") return typed.trim();

  const held = given.env[answer.variable]?.trim() ?? "";

  return held === "" ? undefined : held;
}

/** Which gave the answer: the line's option, or the variable; a command named next repeats the first, and the next run's environment holds the second. */
export function sourceOf(given: Given, answer: Answer): "line" | "variable" {
  return given.flags.has(nameOf(answer)) ? "line" : "variable";
}
