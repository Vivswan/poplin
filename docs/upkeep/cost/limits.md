---
title: Limits
order: 20
---

# Limits

What an install caps or protects, what a day counts, and Cloudflare's limits beside poplin's own; none of the limits is a cap on what Cloudflare bills.

## What is capped or protected

The limits and alerts below are the protection, and none of them is a cap on what Cloudflare bills.

| What is capped or protected | Where it is declared | What happens at the cap |
| --- | --- | --- |
| the bytes of every kept version, the trash, and every upload under way: 9 GB | the setting `max_total_size` | a publish that would pass it is refused with `too_large`. The files of an upload that was given up are not counted while they wait for the sweep |
| the files that the publishes begun in one UTC day declare: 25000 | the setting `max_files_per_day` | a publish that would pass it is refused with `too_large` |
| the writes and listings of the storage that poplin counts in one UTC day: 30000. An upload's files are counted on the day it begins, and the sweep has 1000 listings a day of its own | the setting `max_storage_writes_per_day` | what would pass it is refused with `allowance_spent` until the next UTC day. A file of an upload that is sent again is not written a second time |
| the day's requests for sites, counted from a sample: about 100000 | the setting `requests_per_day` | a site's visitors get status 429 until the next UTC day |
| one site's and one visitor's requests in a minute | the settings `site_requests_per_minute` and `visitor_requests_per_minute` | status 429, with the seconds to wait |
| the versions a publish leaves a site, and the days in the trash | the settings `versions_kept` and `trash_days` | a publish that goes live deletes the versions past the count, and the Worker's sweep deletes a site past its days in the trash, each with its files |
| one address at one Cloudflare location: 300 requests in 10 seconds, [counted in each data center](#where-a-limit-is-counted) | Repair: Rate rule, skipped on a Free plan domain with other hostnames and where the plan has no room for it. | Cloudflare blocks the address for 10 seconds, before the Worker runs |
| verified bots, methods other than GET and HEAD, and scanner paths, on site addresses. An assistant that opens one page for a person and a chat app's fetch for a link preview pass, and search engines pass while `search_engines_allowed` is on | Repair: WAF rule, skipped where the plan has no room for it. | Cloudflare blocks the request before the Worker runs |
| a call to the API, on the dashboard's address, with no `Authorization` header, but for `/api/logins` and `/api/logins/token` | Repair: WAF rule, skipped where the plan has no room for it; the install's own run within half an hour of an update | Cloudflare answers its 403 page before the Worker runs, not poplin's `not_logged_in` answer |
| AI crawlers: while `block_bots` is `auto`, on a domain with no other hostnames; while it is `on`, on any domain | Repair: Bot settings | Cloudflare blocks them on the whole domain |
| plain http | Repair: Redirect rule. The Worker does the same | the request is sent to https |
| the dashboard and private sites | Repair: Access application and Access policy | Cloudflare's login, for the `users` alone  |
| the bucket's public address | the bucket [the install](../../start/install.md#4-read-what-it-made) makes has none. [A bucket of your own](../../start/your-own/bucket.md) is as you made it: poplin changes no setting of it | files are read through the Worker alone; keep a bucket of your own private: [What you need](../../start/your-own/bucket.md#what-you-need) says why |
| uploads in parts that nobody finished | Cloudflare's own rule on the R2 bucket, after seven days. poplin starts none: it writes every file in one request, on R2 and on a bucket of your own, so it never needs the rule, and a bucket of your own needs none | Cloudflare removes them. No rule poplin sets deletes a stored file: a site's live files and its dropped ones sit under the same folder of random letters, so only the Worker removes dropped files, the files of an upload nobody finished among them. A rule of yours that expires live objects under the install's folder, `poplin/` unless you chose another, would delete them: set none such. A rule on old versions alone is wanted |
| the account's usage charges of a billing period: 1 US dollar | the install's key, within a day; or Repair: Budget alert, with Notifications: Edit: [The budget alert](what-can-cost-money.md#the-budget-alert) | Cloudflare emails the users `alert_users` chooses. Nothing is stopped |

Repair is the button on the Domain screen, and the command `npx poplin doctor --repair`.

**What no setting bounds.** Every request the Worker answers spends the Workers plan's requests of the day: a 404, a redirect to the login, a call of the API, and a request a limit refused with 429 too. `requests_per_day` counts the requests at the address of a live site alone.

**A publish spends requests too.** Each file sent through the install is one request, beside the publish's start, its finish, and one more for every 100 files of a publish of over 100: a site of 5,000 files is 5,052 of the day's 100,000, and `poplin publish` adds one request before them, for the install's layout.

With the upload key, past the first minutes of a new one, or a bucket of your own that takes an upload's files straight, a file goes to the storage and is no request to the install: a publish of 5 files is 2 requests in place of 7, and one of 500 files is 7 in place of 507.

| Workers plan | One address that keeps asking | What stops it before the Worker runs |
| --- | --- | --- |
| free, 100000 requests a day | can use up the day: every site and the dashboard stop until midnight UTC | the rate rule, at 300 requests in 10 seconds: about 2.6 million a day, far above the plan's day |
| paid | is billed as any request is | the same rule |

## Where a limit is counted

| Limit | Counted | For a visitor whose requests reach several Cloudflare data centers |
| --- | --- | --- |
| the rate rule: 300 requests in 10 seconds | in each data center, with a count of its own. The data centers at one geographical location share a count | more than 300 in 10 seconds can pass before the rule blocks |
| `site_requests_per_minute` and `visitor_requests_per_minute` | in each location, with a count of its own | more than the setting can pass in a minute |
| `requests_per_day` | in one place, the database, from a sample | one count takes the requests of every data center. It is an estimate, and each instance of the Worker keeps what it last read for up to half a minute, so more than the setting can pass |

## What a day counts

An import and a copy count as a publish, with every version an import holds. A publish that is given up or runs out gives none of the day's files back.

The day's writes to the storage are counted like this:

| What                                              | Counts                          |
| ------------------------------------------------- | ------------------------------- |
| a publish or an import, when it begins            | 1 for each file it declares     |
| a copy, when it begins                            | 2 for each file                 |
| a listing of the storage, when it is made         | 1                               |
| a file whose write fails                          | 1                               |
| a file the storage already holds, sent again      | nothing                         |
| a read, a delete                                  | nothing                         |

On the free Workers plan, a month at the settings a new install starts with stays inside what R2 takes for free:

| R2 operations         | Free a month | At most, in a month of 31 full days |
| --------------------- | ------------ | ----------------------------------- |
| writes and listings   | 1,000,000    | 991,000                             |
| reads                 | 10,000,000   | 9,765,000                           |

A finish, a look at an upload, a delete, a copy, and a backup's list of files each list the storage. At the limit they answer `allowance_spent` until 00:00 UTC; a delete still removes the site, and its files go later.

On a bucket of your own the same counts stand against your provider's price per request, where it has one, and `max_storage_writes_per_day` protects against a bill there.

The storage warnings of Settings that name a free amount, All sites together, One site, Files per day, Storage writes per day, and the storage reads under Requests per day, are not shown there. [What each provider bills](what-can-cost-money.md#what-each-provider-bills) has each provider, and how far the settings protect.

## Cloudflare's limit and poplin's own

Cloudflare's free plan limits what one request, one run of [the sweep](../../about/how-it-is-built.md#the-sweep), and one day may ask of the database and the storage, and what the database may hold. Under most of those limits poplin draws a line of its own.

| What is counted | Cloudflare's limit | poplin's own limit |
| --- | --- | --- |
| database queries, in one request or one run | [1,000](https://developers.cloudflare.com/d1/platform/limits/) | 40 |
| calls to the storage, in one request | [1,000](https://developers.cloudflare.com/workers/platform/limits/#subrequests) | 250 |
| reads of the storage, in one request to a site | 1,000 | 3 |
| queries and calls to the storage together, in one run | 1,000 | 300 |
| calls to anything else, in one request or one run, a database or a bucket of your own among them | [50](https://developers.cloudflare.com/workers/platform/limits/#subrequests) | 40 |
| rows the database reads, in one day | [5,000,000](https://developers.cloudflare.com/d1/platform/pricing/) | none |
| rows the database writes, in one day | 100,000 | none |
| what the database holds | [500 MB](https://developers.cloudflare.com/d1/platform/limits/) a database, 5 GB an account | none |

- **The 1,000** are one count: the calls one request or run makes to Cloudflare's own services, the database's queries and the storage's calls together.
- **A bucket of your own is another service:** [the free plan allows 50 calls to one per invocation](https://developers.cloudflare.com/workers/platform/limits/#subrequests), beside the 1,000 to its own. The install keeps each request and each run inside it, at 40 calls to the bucket at most; a removal lists three pages of the folder a run. So a copy or a removal takes more runs.
- **A database of your own draws on the same 50:** each query is one request. Beside a bucket of your own, a request keeps 10 of the 40 for the database and 30 for the bucket, and [the sweep](../../about/how-it-is-built.md#the-sweep) sizes each step by what the 40 have left after its queries, bucket calls, and requests to Cloudflare; beside the bucket poplin made, queries and those requests share the 40.
- **The runs after a start share its pieces out:** the run that begins a UTC day asks the website and takes a due release, 13 calls. The login's repair, 21, stopped before the request that would pass them, the logs, and after an update the guard rules, 12, each run on the first run with room and are kept as done. A piece Cloudflare did not answer stays due.
- **A run** is one scheduled run of the sweep, or one step of a job.
- **A Workers Free day includes [3,000](https://developers.cloudflare.com/workflows/reference/pricing/) Workflow steps**, two for each background round of a copy but one for the last:
  a copy of more than 9,000 files on a bucket and a database of your own, or two copies of 10,000 files in one day on a bucket of your own, spends more than a day's.
  Cloudflare documents no consequence on the Free plan.
- **A job's requests draw on the Worker's free day of [100,000](https://developers.cloudflare.com/workflows/reference/pricing/),** which Cloudflare's page says Workflow invocations share: each job started is one request beside the sites' own, and its steps count under the 3,000 above, not here.
- **The checks of every change to poplin** measure each action against these, and an action over a line of poplin's own fails them, unless it is marked there as known to be over. [What one action costs](what-one-action-costs.md) lists what an action spends.
