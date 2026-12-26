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

**With a bucket of your own,** R2 is not used, and the bill is your provider's: for what the bucket stores, and at some providers for the bytes of each page the Worker fetches, or per request. [What it costs](../../start/your-own/bucket.md#what-it-costs) has each provider's page.

The same three settings bound what the install asks of that bucket, so they protect against a bill in place of a free amount; what the provider keeps of its own, such as old versions, they do not cap: [What you need](../../start/your-own/bucket.md#what-you-need). Poplin cannot see that bill, and the budget alert below counts Cloudflare's charges alone.

**With a database of your own,** D1 is not used, and the records' bill is your provider's, by its plan: Turso's, free with a limit or paid, or what a libSQL server of your own costs. [What it costs](../../start/your-own/database.md#what-it-costs) has Turso's page.

No setting of poplin bounds those rows, and it counts none of them; the budget alert below counts Cloudflare's charges alone here too.

**The warning** is a budget alert in your Cloudflare account. It pauses nothing.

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
