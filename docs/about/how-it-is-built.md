---
title: How it is built
order: 30
---

# What the install is made of

What an install puts in your Cloudflare account; `npx poplin install cloudflare` makes each piece and prints a row for it, as [Install](../start/install.md#4-read-what-it-made) shows, and the optional part is in [Domain](../dashboard/domain.md#optional-block-junk-traffic-and-crawlers).

| In your Cloudflare account | Does                                                           | Its rows                                  |
| -------------------------- | -------------------------------------------------------------- | ----------------------------------------- |
| one Worker                 | serves every site, the dashboard, the login, and the API, and runs [the sweep](#the-sweep) | `Worker`, `Cron trigger`, `Worker variable`  |
| one bucket                 | holds every site's files: an R2 bucket the install makes, or [a bucket of your own](../start/your-own/bucket.md) at your provider, which the install reaches and leaves as it is | `R2 bucket`; for a bucket of your own, the rows that say it was reached and how uploads go |
| one database               | holds the list of sites, the users, and the settings: D1, which the install makes, or [a database of your own](../start/your-own/database.md) | `D1 database`, or `Database` with your server's host |
| two Access applications    | the login screen in front of the dashboard and private sites, and the open path of the API | `Access application`, `Access policy`                      |
| three login methods        | how a user passes that screen: the Cloudflare account, a code Cloudflare mails, and a passkey. They are the account's own | `Login method`                    |
| the account's subdomain    | its name at `workers.dev`, which [Cloudflare requires](../start/install.md#2-run-the-command). It is the account's own: the install makes it only where there is none | `Account subdomain` |
| DNS records and routes     | send your sites' addresses, and the dashboard's, to the Worker | `DNS record`, `Worker route`              |
| two keys                   | let the install update and repair itself, and sign uploads. With a bucket of your own, [the storage key](security.md#the-storage-key) you gave stands in the upload key's place | `Key`; `Upload key` with R2, `Storage key` with a bucket of your own |
| one Workflow               | finishes a copy too large for one request                      | `Workflow`                                |
| rules on the domain        | slow down and stop unwanted traffic before the Worker          | the optional part                         |

```text
the release     poplin's website names the newest version and the digest of its manifest, which states each file's
the files       fetched from the release's page; each digest and size is checked before anything is uploaded
the Worker      the first upload of those files: the same upload an update makes later
```

An install [without a domain](../start/without-a-domain.md) has no DNS record, no route, and no rule. The command makes two small Workers in their place, the forwarders: each gives the sites of one kind a hostname and hands every request to the Worker.

## The sweep

The sweep is the Worker's background run. Cloudflare starts it every 15 minutes, on the schedule `*/15 * * * *` of the row `Cron trigger`. A page that says the clean-up means it: the row of [Problems](../fix/problems.md) says `The clean-up did not finish`.

| When                                                                         | A run                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| the first run with room, `update_check` on, and no check recorded that UTC day | asks the website which version is the newest, and starts the update `auto_update` allows: [Update](../upkeep/update.md#optional-update-by-itself)                                                                 |
| the first run with room after a UTC day begins, and once after an update     | puts the login back and keeps the alerts, with the key, once for that start; a repair that reaches its count stops, is noted, and is done for the day; one Cloudflare did not answer stays due for the next run |
| the first run with room after a repair wrote the users' policy               | reads the users anew and writes them into Cloudflare's list, with the key, once for that writing: [Add a user](../dashboard/access.md#add-a-user)                                                                  |
| the first run with room after a UTC day begins                               | states the logs setting at Cloudflare, with the key: [Switch the logs off](../dashboard/activity.md#switch-the-logs-off)                                                                                           |
| the first run with room after an update                                      | writes the guard rules anew, with the key                                                                                                                                                                          |
| the first run with room for it                                               | carries to Cloudflare, where the install holds [its key](security.md#the-kept-key), a change of the users that waits there; one of the guard rules, or of who gets the alerts, once the last try is a minute old; a try that reaches its count of requests stops, and the change is noted as not carried |
| every run                                                                    | takes steps of the walk, as many as its call budget allows: expired sites go to the trash, sites past their days in the trash go for good with their files, and the files removed sites left behind go             |
| when the walk reaches the uploads                                            | removes uploads begun over 25 hours ago: one nobody finished goes with its files; a finished one's record goes with the versions its publish dropped, and its live files stay                                     |
| the run that ends a walk                                                     | removes the logins of machines that ran out, the problems past their days, and the Activity entries and ended tokens past theirs: [Activity](../dashboard/activity.md), [Tokens](../dashboard/access.md#tokens), [Problems](../fix/problems.md) |

A run is sized by the pool of calls [Limits](../upkeep/cost/limits.md#cloudflares-limit-and-poplins-own) states, so a large removal takes more runs, each going on where the one before stopped.

The pieces a day or an update brings are sized by the same pool, each admitted on the first run with room for it and kept as done for that start, so a run short of room leaves a piece to the next. A run that fails writes `poplin: the sweep failed` into [the Worker's log](../dashboard/activity.md#the-workers-log-at-cloudflare), and notes `sweep_failed` under [Problems](../fix/problems.md) where the database can still take the note.
