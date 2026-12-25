// The first value of each binding a release keeps by name, for a Worker that does not exist yet: an update names such a binding `inherit`, and a first upload has nothing to inherit.
//
//   SITES         the bucket poplin made; none on an install that keeps its files in a bucket of the person's own, whose Worker reads `STORAGE` in its place
//   DB            the database poplin made, by its id; none on an install that keeps its records in a database of the person's own, whose Worker reads `DATABASE` in its place
//   JOBS          the Workflow named after the Worker, which is registered right after the upload
//   WORKER_NAME   the Worker's own name
//
// Beside them the first upload writes the values the install knows before the Worker runs, which no release keeps by name: `INSTALL_PLACE`, where the install goes; `STORAGE`, the bucket of the person's own
// with the way its uploads go, on an install that has one; and `DATABASE`, the database of the person's own, on an install that has one. Every other value is written by the repair that follows the upload:
// where it answers, its first login, its account, its login, and its keys, the bucket's `STORAGE_KEY` and the database's `DATABASE_TOKEN` among them, once the bucket took the key's writes and the server the token's.
// A release that keeps a binding with no row here was built after this code: no first upload of it is sent.

import { workflowNameOf } from "../../jobs/workflow-name";
import type { SentBinding } from "../../release/update/upload";
import { INSTALL_OBJECTS } from "../install-objects";

/** What each kept binding is first bound to, by its name; `undefined` for one the install leaves unbound. */
const FIRST: Readonly<Record<string, (made: Made) => Readonly<Record<string, unknown>> | undefined>> = {
  [INSTALL_OBJECTS.bucketBinding]: (made) => (made.bucket === undefined ? undefined : { type: "r2_bucket", bucket_name: made.bucket }),
  [INSTALL_OBJECTS.databaseBinding]: (made) => (made.databaseId === undefined ? undefined : { type: "d1", database_id: made.databaseId }),
  [INSTALL_OBJECTS.jobsBinding]: (made) => ({ type: "workflow", workflow_name: workflowNameOf(made.script), class_name: INSTALL_OBJECTS.jobsClass }),
  [INSTALL_OBJECTS.workerBinding]: (made) => ({ type: "plain_text", text: made.script }),
};

/** What an install made before its first upload. */
interface Made {
  /** The Worker's name. */
  readonly script: string;

  /** The name of the bucket; `undefined` on an install whose files are in a bucket of the person's own. */
  readonly bucket: string | undefined;

  /** The id of the database; `undefined` on an install whose records are in a database of the person's own. */
  readonly databaseId: string | undefined;
}

/**
 * Find what writes the first value of every binding a release keeps by name.
 *
 * @param kept - the names of those bindings, as the release's manifest lists them
 * @returns what states each one once the bucket and the database are made, in the manifest's order, less the bucket or the database on an install that has none; `undefined` when one of them has no first value here
 */
export function firstBindings(kept: readonly string[]): ((made: Made) => SentBinding[]) | undefined {
  const writers = kept.flatMap((name) => (Object.hasOwn(FIRST, name) && FIRST[name] !== undefined ? [{ name, first: FIRST[name] }] : []));
  if (writers.length !== kept.length) return undefined;

  return (made) =>
    writers.flatMap(({ name, first }) => {
      const bound = first(made);

      return bound === undefined ? [] : [{ ...bound, name }];
    });
}
