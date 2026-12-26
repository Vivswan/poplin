---
title: What one action costs
order: 30
---

# What one action costs

Each action as the tests measure it on R2, on a Worker that is already running: a full page of the list, the longest file, a site that keeps every version it may. The queries and the storage calls are the most the action makes. The rows read are those of the measured case.

```text
Cloudflare's free plan     one request: 1,000 calls to the database and the storage together
                           one day: 5,000,000 rows read, 100,000 rows written
                           one request or one run: 50 calls to anything else, a database or a bucket of your own among them
poplin's own line          one request: 40 database queries
                           one request or one run: 40 calls to anything else; a request keeps 10 of them for a database of your own and 30 for a bucket of your own
```

| Action | Requests | Database queries | Rows read | Rows written | Storage reads | Storage writes and listings |
| --- | --- | --- | --- | --- | --- | --- |
| A visitor opens a page of a public site | 1 | 2 | 4 | 2 | 1 | 0 |
| A visitor opens a page of a private site | 1 | 2 | 4 | 2 | 1 | 0 |
| Publish a site of one page | 3 | 10 | 31 | 22 | 1 | 2 |
| Open the Sites screen | 1 | 2 | 470 | 0 | 0 | 0 |
| Open a folder of a site's files | 1 | 3 | 8 | 1 | 0 | 1 |
| Open the Access screen | 3 | 6 | 258 | 0 | 0 | 0 |
| Open the Activity screen | 2 | 4 | 607 | 0 | 0 | 0 |
| Open the Usage screen | 3 | 8 | 5,332 | 0 | 0 | 0 |
| Open the Settings screen | 1 | 2 | 3 | 0 | 0 | 0 |
| Open the Domain screen | 1 | 2 | 3 | 0 | 0 | 0 |
| Copy a site of 112 files | 1 | 8 | 31 | 24 | 112 | 114 |
| Download a file of the Activity log | 1 | 4 | 2,003 | 0 | 0 | 0 |

- **A screen** counts its own requests. The frame around every screen is one more, of 2 queries.
- **A site's panel** reads its site each time it opens: one request, with no listing of the storage.
- **A site's files**, in its panel, are read a page of up to 200 rows at a time: one request with one listing of the storage for each folder that is first opened, and for each Show more. A panel that opens with Files left open opens the top folder, unless that folder is kept from before. [Sites](../../dashboard/sites.md) says when a folder is read.
- **A publish** is three requests: its start, its one file, its finish. One of more than 100 files adds a request for every 100 files, which reads 2 rows and writes none.
- **With the upload key**, past [the first minutes of a new one](../../about/security.md#the-upload-key), or a bucket of your own that takes an upload's files straight, a file is no request to the install: a publish of 5 files is 2 requests in place of 7, and one of 500 files is 7 in place of 507; `poplin publish` adds one request before them, for the install's layout.
- **The bucket's writes stay the same** either way, and the read before each write goes.
- **On a bucket of your own** the table does not hold. Each call to the bucket is a request to another service, and [Cloudflare's free plan allows 50 of those per invocation](https://developers.cloudflare.com/workers/platform/limits/#subrequests), beside the 1,000 to its own services.
- **So the install keeps each request and each run**, the sweep's or a step of a job's, inside that, at 40 calls to the bucket at most, and a large copy takes more rounds of its job, a large removal more runs of the sweep. The bytes a read returns are egress at your provider.
- **A database of your own draws on [the same 50](limits.md#cloudflares-limit-and-poplins-own)**: each query is one request. Beside a bucket of your own, a request keeps 10 calls for the database and 30 for the bucket, and the clean-up sizes each step by what the 40 have left after its queries, bucket calls, and requests to Cloudflare; beside the bucket poplin made, only the queries and those requests share the 40.
- **A copy** of up to 112 files is one request, on R2. A larger one goes on in rounds, each with a read and a write for every file it copies and a listing for every 1,000 files of the site.
- **On a bucket of your own the first request copies fewer**: 14 files of a site of up to a thousand, 15 up to two thousand, 11 at ten thousand, and the job takes the rest; beside a database of your own, 9, 10, and 6. A copy of 15 files, one request on R2, takes one instance of the Workflow there.
- **A search** reads every site it passes over, so one that finds few reads more rows on an install with more sites. A sort reads the page it shows, however many sites there are.
- **A page view** is measured on a Worker that served the site a moment before. A request for a site after a minute without one costs up to 3 queries.
- **The day's count** is written for every request of a day's first 2,000, then for 1 in 2, then 1 in 3, and so on down to 1 in 50 from 98,000 on. A request that is not counted writes no row, and is 1 query on a Worker that served the site a moment before.
- **The storage** is read once for a page view. A path that names no file reads it up to 3 times.
- **A Worker that starts** with a request asks 2 queries more for it.
- **The clean-up**, every 15 minutes, removes at most 100 Activity entries and 25 ended tokens that are over 90 days old: 125 rows written. With none that old it writes no row. A run moves to the trash or removes for good at most 15 sites: a site removed for good writes about 11 rows, so a run that finds a full trash writes 168.
- **The Usage screen** reads the most rows when its graph shows 90 days of 50 sites: a row for each day of each site. A longer stretch is drawn week by week and reads one row a week of each site, so a year of 50 sites reads 3,012 rows.
- **The Activity screen** reads the most rows when it is narrowed to a site or a kind: it then looks at up to 5,000 entries.

**A copy of more than 112 files**, on R2, is a background job of the Worker's Workflow, `JOBS`; on a bucket of your own a copy of more than 14 files is, with smaller rounds, as above, and of more than 9 beside a database of your own.

A job is a chain of instances, one a round, each starting the next; a round's step is held to one request's budget.

```text
the first request               checks the name, copies the first files, starts the first instance
each instance of the job        one round: up to 113 files on R2, 15 on a bucket of your own, 10 beside a database of your own, 2 database queries, 3 when the listing takes more than one page (the day's count of listings is written too), then the start of the next instance
the last instance               makes the site: 6 database queries
a round that fails for good     an attempt can cost a few more queries than a clean round, and the give-up a few more: the database queries alone. With its storage calls a round is held to 290 calls, poplin's own line;
                                whether a step's six attempts count against one invocation's 1,000 or each against its own is what the retry probe of the live checks asks (packages/providers/cloudflare/live/README.md);
                                on a bucket of your own a round is held to 40 calls to the bucket, under the 50 the free plan allows one invocation to another service, and the same question holds for its attempts;
                                beside a database of your own it is held to 30, the database keeping 10 of the 50 for its queries
a Worker that starts            2 database queries more for that round
a copy of 5,000 files           1 request and 46 instances, 91 steps, on R2
a copy of 10,000 files          1 request and 92 instances, 183 steps, on R2
Cloudflare's free plan          3,000 steps a day, and 100,000 requests a day shared with Worker requests; poplin gives a job 1,668 instances at the most, one shared cap; a copy of ten thousand files takes 1,667 instances, 3,333 steps, more than a free day holds, on a bucket and a database of your own, 910 on a bucket of your own alone, and 92 on R2
```

The page or the command that began the copy only asks whether it is a site yet: a poll costs a few queries, the one that returns the finished site a few more, and nothing of the storage. Closing the page leaves the copy running. Cancel ends the job.

A round that fails is tried five more times; then the copy is given up, its files are removed, or left for the sweep when the cleanup itself failed, and [Problems](../../fix/problems.md) shows `A copy of a site was not made`.

A job that stops without giving its copy up leaves an upload nobody finishes. The sweep removes it and its files once 25 hours have passed, and notes `copy_failed`: one query more in that run.

**A Worker with no binding to a Workflow** runs no job. The install's first upload binds it and an update keeps it, so only a Worker uploaded some other way has none. There the page or the command that began the copy sends one request for every round, and the copy stops when it is closed.
