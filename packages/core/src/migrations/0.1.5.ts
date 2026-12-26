// The steps that take a database on from 0.1.5.

import type { VersionSteps } from "./migrate";

/** The pieces a scheduled run does once for each start, a UTC day's beginning or an update, each with the moment of the start it last ran for; no row for one that never ran. */
const START_PIECES = `
CREATE TABLE start_pieces (
  piece TEXT NOT NULL PRIMARY KEY,
  since INTEGER NOT NULL
) STRICT, WITHOUT ROWID`;

/** The steps that leave 0.1.5. */
export const V0_1_5: VersionSteps = {
  version: "0.1.5",
  steps: [
    {
      name: "keep-the-start-each-piece-of-a-scheduled-run-last-ran-for",
      description: "keep the start each piece of a scheduled run last ran for",
      by: "install",
      statements: [START_PIECES],
    },
  ],
};
