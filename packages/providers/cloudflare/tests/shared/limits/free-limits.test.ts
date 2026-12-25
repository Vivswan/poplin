import { freeLimitMarks } from "@poplin/app/src/console/settings/free-limits";
import type { Login } from "@poplin/core/src/auth/logins";
import { MOST_STORE_CALLS } from "@poplin/app/src/sites/serve";
import { COPY_CALLS } from "@poplin/core/src/actions/sites/duplicate";
import { SWEEP_SPARE_WRITES } from "@poplin/core/src/actions/install/sweep";
import { defaultSettings, sizeBytes } from "@poplin/core/src/records/settings";
import { expect, test } from "vitest";

import { FREE_LIMITS, OWN_BUCKET_LIMITS } from "../../../src/shared/limits/free-limits";

const settings = defaultSettings({ installer: "owner@example.com" as Login });
/** The warnings of each setting that is above a mark of the free plan, by its key: a size counted in bytes, the users as how many there are. */
function told(changed: Partial<typeof settings>): Map<string, string[]> {
  const values = { ...settings, ...changed };
  const counts: Readonly<Record<string, unknown>> = { ...values, max_total_size: sizeBytes(values.max_total_size), max_site_size: sizeBytes(values.max_site_size), users: values.users.length };
  const above = Object.entries(freeLimitMarks(values, FREE_LIMITS)).map(([key, marks]) => [key, marks.filter((mark) => Number(counts[key]) > mark.over).map((mark) => mark.warning)] as const);

  return new Map(above.filter(([, warnings]) => warnings.length > 0));
}

const warned = (changed: Partial<typeof settings>): string[] => [...told(changed).keys()];

// Drift: the defaults are core's and the free plan's numbers are this package's. A default raised past one of them would put a new install outside the free plan, warning and all, on its first day.
test("a new install's settings are within every free limit; a day of 32,258 files is the last within the free month, and a publish of 5,001 files is above the free processing time", () => {

  expect([warned({}), warned({ max_files_per_day: 32_258 }), warned({ max_files_per_day: 32_259 }), warned({ max_files_per_publish: 5001 })]).toEqual([[], [], ["max_files_per_day"], ["max_files_per_publish"]]);
});

// Drift: R2 bills every operation past a month's free million writes and ten million reads. A default raised, a fourth read added to a request, or a larger share for the sweep would put a new install's fullest month past one of them.
test("a month of the fullest days the default settings allow stays inside R2's free operations: 991,000 writes and listings of 1,000,000, and 9,765,000 reads of 10,000,000", () => {
  const days = 31;
  const writes = days * (settings.max_storage_writes_per_day + SWEEP_SPARE_WRITES) + settings.max_storage_writes_per_day;
  const reads = days * (settings.requests_per_day * MOST_STORE_CALLS + settings.max_storage_writes_per_day / COPY_CALLS);

  expect({ writes, reads, warned: warned({}) }).toEqual({ writes: 991_000, reads: 9_765_000, warned: [] });
  expect([writes <= 1_000_000, reads <= FREE_LIMITS.storageReadsPerMonth.most]).toEqual([true, true]);
});

test.each([
  ["30,281 writes a day are the last within the free month", { max_storage_writes_per_day: 30_281 }, []],
  ["30,282 writes a day are above it", { max_storage_writes_per_day: 30_282 }, ["max_storage_writes_per_day"]],
  ["45,160 writes a day copy few enough files for a month's reads to stay free", { max_storage_writes_per_day: 45_160 }, ["max_storage_writes_per_day"]],
  ["45,162 writes a day can copy enough files to put a month's reads above the free ten million", { max_storage_writes_per_day: 45_162 }, ["max_storage_writes_per_day", "requests_per_day"]],
] as const)("%s", (_name, changed, keys) => {
  expect(warned(changed)).toEqual([...keys]);
});

// Drift: a bucket of the person's own has no plan of Cloudflare's. A storage mark kept for it would warn of R2's free numbers on a bucket that is not R2's, and a Workers mark dropped with them would let a publish of 5,001 files pass unwarned.
test("an install whose files are in a bucket of the person's own is warned of the Worker's and the login's limits alone, and of no limit of the storage", () => {
  const marks = freeLimitMarks({ ...settings, max_total_size: { count: 900, unit: "GB" }, max_storage_writes_per_day: 900_000, max_files_per_publish: 5001, requests_per_day: 110_000 }, OWN_BUCKET_LIMITS);

  expect(Object.entries(marks).filter(([, bounds]) => bounds.length > 0).map(([key]) => key)).toEqual(["max_files_per_publish", "requests_per_day", "users"]);
  expect(marks.requests_per_day).toEqual([{ over: 100_000, warning: FREE_LIMITS.requestsPerDay.warning }]);
});

// Drift: two limits are compared with `requests_per_day`. One warning kept by the setting's key would say that nothing more is served, and leave out that the reads are billed on a paid plan.
test("a day of requests above both the free requests and the free month of reads is told both", () => {
  expect(told({ requests_per_day: 110_000 }).get("requests_per_day")).toEqual([FREE_LIMITS.storageReadsPerMonth.warning, FREE_LIMITS.requestsPerDay.warning]);
});
