---
title: What can cost money
order: 10
---

# What can cost money

```text
billed by use on an install        R2, the storage that holds the sites' files; or your provider, with a bucket of your own
billed by your provider's plan     Turso, with a database of your own there; a libSQL server of yours costs what the server costs
everything else an install uses    a free plan with a limit, until the account's owner buys another plan
```

Cloudflare's pricing page for R2 names what a month takes for free: 10 GB stored, 1,000,000 writes and listings, 10,000,000 reads. Past that, on an account with a payment method, Cloudflare bills. Cloudflare has no setting that stops R2 at an amount.

The other way to a bill is a plan the account's owner buys. Poplin and its setup buy nothing and change no plan.

**What poplin does.** Three settings bound what an install asks of R2, and poplin refuses what would pass one: `max_total_size`, `max_storage_writes_per_day`, and `requests_per_day`. [What is capped or protected](limits.md#what-is-capped-or-protected) lists every limit and what happens at it.

On the free Workers plan, a month at the settings a new install starts with stays inside R2's free writes, listings, and reads. [What a day counts](limits.md#what-a-day-counts) has the arithmetic.

**What poplin cannot do.** It cannot stop Cloudflare from billing. Every limit is a refusal by the Worker, from poplin's own count, and Cloudflare's count decides the bill. Outside poplin's count:

- the files of an upload that was given up, until the sweep removes them
- a setting raised above a free allowance: it is taken, with a warning beside it
- what reaches the storage without the Worker

Cloudflare's changelog of 2026-11-13 describes spend limits for Workers and Durable Objects. It does not name R2, and it says recorded spend can exceed a limit.

## What each provider bills

Each provider's pricing page of December 2026 decides; the number is on that page. With a bucket of your own R2 is not used, and with a database of your own D1 is not used: each piece you bring is billed by its provider, and the piece poplin made beside it by Cloudflare. Poplin cannot see that bill, and the budget alert below counts Cloudflare's charges alone.

| Provider                    | Bills                                                                                                                                                                                                                                                                                                                                                                      | Poplin's own figures                                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| R2                          | what is stored, and each write, listing, and read, past the free amounts above; no byte of a visitor's page: [R2 pricing](https://developers.cloudflare.com/r2/pricing/)                                                                                                                                                                                                   | its own count, against the free amounts: [Usage](../../dashboard/usage.md)                                          |
| AWS S3                      | what is stored; the bytes of each visitor's page, as data transfer out to the internet, past a free amount a month; and each request: [S3 pricing](https://aws.amazon.com/s3/pricing/)                                                                                                                                                                                     | its own count, for the caps; no figures of the bucket on [Usage](../../dashboard/usage.md)                          |
| Backblaze B2                | what is stored. The bytes: not to Cloudflare and the other partners its page lists; to other destinations, not up to a multiple of what you store in a month, and past that yes. No request: its [transaction pricing](https://www.backblaze.com/cloud-storage/transaction-pricing) page makes every request poplin sends free on a pay-as-you-go account, its daily allowance being on event notifications alone, which poplin uses none of: [B2 pricing](https://www.backblaze.com/cloud-storage/pricing) | the same                                                                                                            |
| Wasabi                      | what is stored, with a least bill a month and a least storage time for each object, deleted sooner or not; no byte, under a fair-use policy that bounds a month's downloads by what you store; no request: [Wasabi pricing](https://wasabi.com/pricing)                                                                                                                     | the same                                                                                                            |
| an S3 server of your own    | nothing: the bytes cost what your network costs                                                                                                                                                                                                                                                                                                                            | the same                                                                                                            |
| D1                          | nothing: a free plan with a limit, 500 MB a database and 5 GB an account, 5,000,000 rows read and 100,000 written a day; past the day's rows D1 refuses the rest of the day, and [the install pauses](../../dashboard/usage.md)                                                                                                                                            | its own count of the rows, against those amounts: [Usage](../../dashboard/usage.md)                                 |
| Turso                       | by its plan: the free plan holds 5 GB over its databases, and 500 million rows read and 10 million written a month, past which the database takes no more until the month turns or the plan changes; overage is a paid plan's option: [Turso pricing](https://turso.tech/pricing)                                                                                           | none: no count of the rows, and no line of them on [Usage](../../dashboard/usage.md); your provider's page has them |
| a libSQL server of your own | nothing: it counts nothing                                                                                                                                                                                                                                                                                                                                                 | none: no count of the rows, and no line of them on [Usage](../../dashboard/usage.md)                                |

**The three settings above the table,** `max_total_size`, `max_storage_writes_per_day`, and `requests_per_day`, bound what the install asks of a bucket of your own too, so they protect against a bill in place of a free amount; what the provider keeps of its own, such as old versions, they do not cap: [What you need](../../start/your-own/bucket.md#what-you-need). [Settings](../../dashboard/settings.md#change-a-setting) raises one.

**A publish through the install** spends the Workers plan's requests of the day, one a file: with R2, where the install holds no upload key, or a new one in its first minutes; with a bucket of your own, where the bucket writes a name twice. [A publish spends requests too](limits.md#what-is-capped-or-protected) has the count.

With a database of your own, no setting of poplin bounds its rows, and poplin counts none of them; the budget alert below counts Cloudflare's charges alone here too.

## The warning

The warning is a budget alert in your Cloudflare account. It pauses nothing.

```text
when     the account's usage charges for the billing period reach 1 US dollar
who      Cloudflare emails the users alert_users chooses: your first user by default
made by  the install, with the key it keeps: when the users or alert_users change, and once a day
sooner   Repair, with an account token that also holds Notifications: Edit
```

[`alert_users`](../../dashboard/settings.md#who-gets-the-alerts) picks other users. One who is not a member of your Cloudflare account confirms one mail from Cloudflare first.

An install of either kind, under a domain or without one, holds [its key](../../about/security.md#the-kept-key) from the run that made it, and makes the alert with it. No permission is added for that.

| The token of a Repair | The alert |
| --- | --- |
| holds Notifications: Edit | is made by that Repair |
| does not | is made by the key within a day, or sooner when a user is added or removed |

An install with no key, or with one Cloudflare no longer takes, makes none until a Repair makes a new key. [Domain](../../dashboard/domain.md#optional-an-email-when-charges-reach-1-dollar) has the permission's three boxes. You can also make an alert by hand: Manage Account, then Billing, then Billable Usage, then Create budget alert.
