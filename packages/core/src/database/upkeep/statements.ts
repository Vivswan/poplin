// The statements that read the install's own rows: the last asking for a newer version, where the scheduled sweep's walk stopped, and the start each piece of a scheduled run last ran for, and what each answers.

import { eq } from "drizzle-orm";
import * as v from "valibot";

import { MOMENT } from "../../records/fields";
import { SWEEP_PLACE, type SweepPlace } from "../../records/sweep-place";
import { UPDATE_CHECK, type UpdateCheck } from "../../records/update";
import type { StatementResult } from "../driver";
import { startPieces, sweepPlace, updateCheck } from "../schema";
import { BUILD, built } from "../statements";

/** The last asking for a newer version, its news and its start as JSON text. */
export const READ_UPDATE_CHECK = built(
  BUILD.select({ checked_at: updateCheck.checked_at, news: updateCheck.news, seen_at: updateCheck.seen_at, auto: updateCheck.auto }).from(updateCheck).where(eq(updateCheck.id, 1)),
);

/** Where the scheduled sweep's walk stopped, as JSON text. */
export const READ_SWEEP_PLACE = built(BUILD.select({ place: sweepPlace.place }).from(sweepPlace).where(eq(sweepPlace.id, 1)));

/** The start each piece of a scheduled run last ran for. */
export const READ_START_PIECES = built(BUILD.select({ piece: startPieces.piece, since: startPieces.since }).from(startPieces));

export function placeIn(result: StatementResult | undefined): SweepPlace | undefined {
  const text = result?.rows[0]?.place;
  if (typeof text !== "string") return undefined;

  const place = v.safeParse(SWEEP_PLACE, JSON.parse(text));

  return place.success ? place.output : undefined;
}

/** The start each piece last ran for, by name; a row whose moment is no moment is left out, as a piece that never ran. */
export function piecesIn(result: StatementResult | undefined): ReadonlyMap<string, number> {
  const pieces = new Map<string, number>();
  for (const row of result?.rows ?? []) {
    const since = v.safeParse(MOMENT, row.since);
    if (typeof row.piece === "string" && since.success) pieces.set(row.piece, since.output);
  }

  return pieces;
}

export function updateCheckIn(result: StatementResult | undefined): UpdateCheck | undefined {
  const row = result?.rows[0];
  if (row === undefined) return undefined;

  const news: unknown = typeof row.news === "string" ? JSON.parse(row.news) : null;
  const auto: unknown = typeof row.auto === "string" ? JSON.parse(row.auto) : null;
  const check = v.safeParse(UPDATE_CHECK, { checked_at: row.checked_at, news, seen_at: row.seen_at, auto });

  return check.success ? check.output : undefined;
}
