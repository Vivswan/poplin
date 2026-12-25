// Cloudflare's free limits that a setting can be put above, and what the Settings tab says beside a value above one.
//
//   part              free limit                                  above it
//   totalBytes        R2: 10 GB stored                            storage is billed
//   siteBytes         R2: 10 GB stored                            storage is billed
//   filesPerPublish   Workers: 10 ms of processing a request      a publish of more files may not start
//   filesPerDay            R2: 1,000,000 Class A operations a month    operations are billed
//   storageWritesPerDay    R2: 1,000,000 Class A operations a month    operations are billed
//   storageReadsPerMonth   R2: 10,000,000 Class B operations a month   operations are billed
//   requestsPerDay         Workers: 100,000 requests a day             nothing more is served without the paid plan
//   users                 Access: 50 users                            seats are billed
//
// R2 counts every put, list, and copy as Class A and every get and head as Class B, the ones that fail included; a delete is free. https://developers.cloudflare.com/r2/pricing/
//
//   the default settings              a day                                             the worst month of 31 days
//   Class A, writes and listings      30,000 by the setting, 1,000 more by the sweep    31 x 31,000 = 961,000, and 30,000 counted the day before the month began: 991,000
//   Class B, reads                    100,000 requests x 3, and 15,000 copied files     31 x 315,000 = 9,765,000
//
// The bound on reads holds on the free Workers plan alone: its 100,000 requests a day are a site's and the API's together, and an API request reads the bucket once at most, but for a copy, whose reads are counted with its writes.
// On the paid Workers plan no setting bounds the API's reads.
//
// An install whose files are in a bucket of the person's own has no plan of Cloudflare's for them: its limits are the ones of Workers and of Access alone.

import type { FreeLimits } from "@poplin/app/src/console/settings/free-limits";
import { SWEEP_SPARE_WRITES } from "@poplin/core/src/actions/install/sweep";

import { CLOUDFLARE_FREE } from "./cloudflare-free";

/** The days of the longest month. */
const DAYS_A_MONTH = 31;

/** The most writes and listings a day whose month stays free: a month spends at most 31 days of the setting and of the sweep's own listings, and one more day of the setting, for the writes an upload counted the day before the month began. */
const FREE_WRITES_A_DAY = Math.floor((CLOUDFLARE_FREE.writesAMonth.most - DAYS_A_MONTH * SWEEP_SPARE_WRITES) / (DAYS_A_MONTH + 1));

/** The most files a publish declares and still starts within the processing time a Worker gets on the Free plan. */
const FREE_FILES_PER_PUBLISH = 5000;

/** The limits the dashboard of an install on Cloudflare warns against. */
export const FREE_LIMITS = {
  totalBytes: { most: CLOUDFLARE_FREE.storedBytes.most, warning: "Cloudflare bills storage past 10 GB." },
  siteBytes: { most: CLOUDFLARE_FREE.storedBytes.most, warning: "Cloudflare bills storage past 10 GB." },
  filesPerPublish: { most: FREE_FILES_PER_PUBLISH, warning: "A publish over 5,000 files may not start on the free plan." },
  filesPerDay: {
    most: Math.floor(CLOUDFLARE_FREE.writesAMonth.most / DAYS_A_MONTH),
    warning: "Past 1,000,000 writes a month, Cloudflare bills the rest.",
  },
  storageWritesPerDay: {
    most: FREE_WRITES_A_DAY,
    warning: "Past 1,000,000 writes a month, Cloudflare bills the rest.",
  },
  storageReadsPerMonth: {
    most: CLOUDFLARE_FREE.readsAMonth.most,
    warning: "Requests read the storage. Past 10,000,000 reads a month, Cloudflare bills the rest.",
  },
  requestsPerDay: { most: CLOUDFLARE_FREE.requestsADay.most, warning: "Past 100,000 requests a day you need Cloudflare's paid plan." },
  users: { most: 50, warning: "Past 50 users, Cloudflare bills each login." },
} satisfies FreeLimits;

/** The limits the dashboard of an install whose files are in a bucket of the person's own warns against: Cloudflare's for the Worker and the login, and none for the bucket, whose plan Cloudflare has no part in. */
export const OWN_BUCKET_LIMITS = { filesPerPublish: FREE_LIMITS.filesPerPublish, requestsPerDay: FREE_LIMITS.requestsPerDay, users: FREE_LIMITS.users } satisfies FreeLimits;
