// The steps that take a database on from 0.1.5.

import type { VersionSteps } from "./migrate";

/** The pieces a scheduled run does once for each start, a UTC day's beginning or an update, each with the moment of the start it last ran for; no row for one that never ran. */
const START_PIECES = `
CREATE TABLE start_pieces (
  piece TEXT NOT NULL PRIMARY KEY,
  since INTEGER NOT NULL
) STRICT, WITHOUT ROWID`;

/** The problems table as 0.1.5 made it, with one kind more, `logs_not_stated`: SQLite changes no check in place, so the table is made anew, filled from the one before, and takes its name. */
const PROBLEMS_WIDENED = `
CREATE TABLE problems_widened (
  day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  kind TEXT NOT NULL CHECK (kind IN ('request_failed', 'api_failed', 'sweep_failed', 'count_unwritten', 'login_unwritten', 'login_unchecked', 'update_failed', 'update_went_back', 'users_not_carried',
    'rules_not_carried', 'logs_not_stated', 'copy_failed', 'direct_upload_refused', 'login_not_repaired', 'files_limit_reached', 'writes_limit_reached', 'requests_limit_reached')),
  count INTEGER NOT NULL CHECK (count >= 1),
  more INTEGER NOT NULL DEFAULT 0 CHECK (more IN (0, 1)),
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  name TEXT,
  message TEXT,
  PRIMARY KEY (day, kind),
  CHECK (last_at >= first_at)
) STRICT, WITHOUT ROWID`;

/** Every problem noted so far, carried into the table made anew. */
const PROBLEMS_CARRIED = "INSERT INTO problems_widened (day, kind, count, more, first_at, last_at, name, message) SELECT day, kind, count, more, first_at, last_at, name, message FROM problems";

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
    {
      name: "note-the-setting-of-the-logs-that-did-not-take-effect",
      description: "note the setting of the logs that did not take effect, as the kind logs_not_stated",
      by: "install",
      statements: [PROBLEMS_WIDENED, PROBLEMS_CARRIED, "DROP TABLE problems", "ALTER TABLE problems_widened RENAME TO problems"],
    },
  ],
};
