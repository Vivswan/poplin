---
title: Domain
order: 50
---

# Domain

What the dashboard's Domain screen shows and does, the last check it keeps, and the optional rules at Cloudflare with what makes each. An install needs no Repair: [the command](../start/install.md#4-read-what-it-made) makes every piece an install needs.

| On the screen       | What it is                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| the line at the top | how the domain stands, such as `Nothing to repair` or `2 to repair`, then the last run and who made it, then the version the install runs. A count of what is to repair is of everything on the screen a Repair ends: the rows that need repair, and each problem over the table that asks for a Repair |
| the line after a Repair | counts what the Repair ended the same way, such as `3 repaired`: the rows it changed, and each problem that asked for it. Such a problem is named under the line: `Repaired: A change of the users or the alerts did not take effect` |
| Copy status         | copies the line and every row as plain text: the version, `under a domain` or `without a domain`, when the run was in UTC, the count, each problem that asks for a Repair or that one ended, and each row as State, Piece, and Detail. It leaves out who made the run and the steps a run asks of you. It is off while a check runs |
| Check               | lists every piece and changes nothing                                                          |
| Repair              | fixes every piece that needs it                                                                |
| the table           | one row per piece, in the columns Piece, State, and Detail                                     |

With no login, the same repair runs from a terminal, as `npx poplin doctor --repair`: [I cannot log in](../fix/cannot-log-in.md).

## Check needs no token

An install that holds [its key](../about/security.md#the-kept-key) reads every piece with it. The screen shows the pieces with no press and no token:

| You                                                    | The screen                                                             |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| open Domain, and the last check is under 10 minutes old | shows that check                                                       |
| open Domain, and the last check is older, or there is none | shows the last check at once, checks again by itself, then shows the new one |
| press Check                                            | checks again, with no dialog                                           |
| press Repair                                           | opens the dialog that asks for an account token                        |

The check the screen opens on is a remembered one. Its State column has four words:

| State          | Means                                                                                  |
| -------------- | -------------------------------------------------------------------------------------- |
| `Unchanged`    | the piece stood as it should                                                           |
| `Needs repair` | the piece was missing, or differed: press Repair. Detail of a remembered row ends in `missing or changed`: the install keeps no more of why |
| `Failed`       | the run could not read the piece, or could not change it. Detail says why, such as a permission that is lacking |
| `Skipped`      | the run left the piece as it is: an optional piece, where Detail says why, nothing is wrong, and the install works without it; or a piece the run did not get to, since a piece it rests on stopped the run |

A run you press writes more words there: `Missing` and `Differs` for a piece to repair, and `Created`, `Updated`, or `Removed` for what a Repair did. They are the words `poplin doctor` prints for the same rows. The screen writes each word with a capital, and the tables below write them small.

No other screen starts a check. A check sends Cloudflare requests that only read: fewer where a piece is missing, more where a list fills more than one page or a request is sent again. A check the screen ran by itself writes no line into Activity, and a pressed one writes one.

Six rows read otherwise in a check made with the key:

| Row                                  | It says                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| a piece the key has no permission to read | `failed`, with the permission and `Press Repair.` The other pieces are still read, and Repair makes a key with every permission |
| `D1 database`                        | `unchanged`, with `the install is running on it`. The key holds no permission for a database, so Cloudflare is not asked |
| `Database` and `Database token`, with a database of your own | `unchanged`, the host of your server and `DATABASE_TOKEN`, in place of `D1 database`; `skipped` after an earlier piece failed: [the rows below](#repair-asks-for-an-account-token) |
| an optional piece that is not set up | `skipped`, with the permission that switches it on                                                              |
| `Key`                                | `unchanged` while Cloudflare takes the key, and `differs` once Cloudflare refused it or a piece lacked a permission    |
| `Upload key`, with R2; `Storage key` and `Bucket` with a bucket of your own | `Upload key`: `unchanged` where the install holds one, and `missing` where it holds none. `Storage key` and `Bucket`: `unchanged` once the check reaches them, from the Worker's own bindings; an earlier failure leaves both `skipped`. The key reads no token of the account, so Cloudflare is not asked |

An install that holds no key says `Not checked yet` before any run, and its Check opens the same dialog as Repair. It holds a key after a Repair on this screen.

Cloudflare's login page keeps its own list of users. After a user is added or removed, under Access or [another way](access.md#add-a-user), poplin writes the new list there by itself, with [the key it keeps](../about/security.md#the-kept-key).

On an install that holds no key, the line says `Users or alerts changed. Press Repair.` until a Repair, after a change of the users or of [who gets the alerts](settings.md#who-gets-the-alerts). Where a piece is to repair or was not done, the line counts those first, such as `2 to repair` or `2 not done`.

A saved `search_engines_allowed` or `outside_pages` is written into its WAF rule the same way, with the key, and makes a rule the domain lacks: [which rule is made when](#optional-block-junk-traffic-and-crawlers). `block_bots`, the DNS records, the routes, and the redirect change only when you press Repair.

## Repair asks for an account token

The key may not change a DNS record, a route, or a redirect, so Repair opens a dialog:

| Step | In the dialog         | Do                                                                                                         |
| ---- | --------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1    | Make an account token | press Open the account token form, or take the token you kept from [step 3](../start/install.md#3-make-the-account-token) |
| 2    | Paste it              | paste the token into the box Account token, then press the dialog's Repair                                 |

Three rows named `Login method` are how a user logs in, one row each:

| Detail         | It is                                                                           |
| -------------- | ------------------------------------------------------------------------------- |
| `Cloudflare`   | a user who is a member of your Cloudflare account logs in with that account     |
| `One-time PIN` | Cloudflare mails a code to the email a user types                               |
| `Passkeys`     | a user who proved the email once by the code saves a passkey, and logs in with it alone from then on |

All three are the account's own, as [step 4 of Install](../start/install.md#4-read-what-it-made) says, so its other applications may use them, and an uninstall leaves them. Repair leaves one the account has, and makes `One-time PIN` or `Passkeys` where the account lacks it; every account comes with `Cloudflare`, so Repair makes none.

| The row says | Means                                                                                     | Do                           |
| ------------ | ----------------------------------------------------------------------------------------- | ---------------------------- |
| `missing`    | the account has no such method. Without `One-time PIN`, no user gets a code by email | press Repair |
| `failed`, with a permission | the account token may read the methods and make none                       | add the permission to the token, and press Repair |
| `skipped`, on `Passkeys` | Cloudflare made the account no passkeys. Users log in with the code            | nothing                      |
| `skipped`, on `Cloudflare` | the account's own method was removed. Users log in with the code             | nothing                      |

Four rows are Cloudflare's login, two objects twice. The first of them names the three login methods as the only ones its page offers; one that offers others says `differs`:

| Piece                | It is                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Access application`, named `poplin` | the login in front of every address of the dashboard and of every private site |
| `Access policy`, named "poplin logins" | who that login lets in: your users |
| `Access application`, named "poplin open paths" | the one path of the dashboard's address that passes the login: `/api`, where a caller gives its own token |
| `Access policy`, named "poplin open paths policy" | what lets every caller reach that path |

The row `Key` is the key poplin keeps at Cloudflare. Repair makes one where the install has none, or one Cloudflare no longer takes: [The kept key](../about/security.md#the-kept-key).

The row `Upload key` is the key that sends a publish's files straight to the bucket. Repair makes it the same way: [The upload key](../about/security.md#the-upload-key). An install without it still publishes, through the Worker.

On an install with [a bucket of your own](../start/your-own/bucket.md) there is no upload key: a row `Storage key`, [the key you gave the install](../about/security.md#the-storage-key), and a row `Bucket` stand in its place.

| Row           | Says                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Bucket`      | `unchanged`, with `my-bucket at s3.us-east-1.amazonaws.com, under poplin/`: your bucket, host, and folder, from the Worker's `STORAGE` variable |
| `Storage key` | `unchanged`, with `STORAGE_KEY`: the Worker holds its secret                                                                          |
| `Storage key` | `blocked`, with `STORAGE_KEY: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET, and run the repair again`: the Worker holds no key |
| `Storage key` | `failed`, with `STORAGE_KEY: not written, as the Worker variables' row says`: the repair could not write it                          |

The `blocked` and `failed` rows are `poplin doctor --repair`'s: a Worker without its key does not start, so the screen itself shows the two rows `unchanged`.

On an install with [a database of your own](../start/your-own/database.md) there is no row `D1 database`: a row `Database` and a row `Database token`, [the token you gave the install](../about/security.md#the-database-token), stand in its place.

| Row              | Says                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `Database`       | `unchanged`, with `my-database-example.turso.io`: your server's host, from the Worker's `DATABASE` variable                           |
| `Database token` | `unchanged`, with `DATABASE_TOKEN`: the Worker holds its secret                                                                       |
| `Database token` | `blocked`, with `DATABASE_TOKEN: set POPLIN_DATABASE_TOKEN, and run the repair again`: the Worker holds no token                       |
| `Database token` | `failed`, with `DATABASE_TOKEN: not written, as the Worker variables' row says`: the repair could not write it                         |

Those two are `poplin doctor --repair`'s as well: a Worker without its token does not start, and the screen shows the two rows `unchanged`. The repair proves a token on the server before it writes it: [The database token](../about/security.md#the-database-token) has the steps and the dry run's words, and [I cannot log in](../fix/cannot-log-in.md) the rows a token can fail with.

The row `Workflow` is what runs the install's background jobs: the copy of a site of more than 112 files on R2, and of more than 14 on a bucket of your own: [What one action costs](../upkeep/cost/what-one-action-costs.md) has both. Repair makes it where the account has none. Until then the page that began such a copy finishes it in the requests that follow, while it stays open: [Sites](sites.md) says how.

## Without a domain

On an install [without a domain](../start/without-a-domain.md) the screen is the same, with other rows. Its first line says `No domain: your sites answer at Cloudflare's free address.`

| Piece              | It is                                                                  |
| ------------------ | ---------------------------------------------------------------------- |
| Forwarder          | one for the unlisted and public sites, one for the private sites: its row names the address |
| Login method       | how a user logs in, a row each: `Cloudflare`, the account's own members; `One-time PIN`, a code Cloudflare mails; and `Passkeys` |
| Access application | the login in front of the dashboard and of every private site         |
| Access policy      | who may log in: your users only                                        |
| Access application and Access policy, a second time | the paths a program reaches without the login: Detail names them "poplin open paths" |
| Worker variable    | what the Worker reads at its start                                     |
| Key                | [the key poplin keeps](../about/security.md#the-kept-key)              |
| Upload key         | [the key that sends files straight to the bucket](../about/security.md#the-upload-key); with a bucket of your own, `Storage key` and `Bucket` [in its place](#repair-asks-for-an-account-token) |
| Worker logs        | whether Cloudflare keeps the Worker's lines, as [the setting](activity.md#switch-the-logs-off) says: `enabled` or `disabled` |
| D1 database        | the database of the install; with a database of your own, `Database`, with your server's host, and `Database token` in its place |
| Budget alert       | [the email when charges reach 1 dollar](#optional-an-email-when-charges-reach-1-dollar): `skipped` until the key or a Repair made it |
| Workflow           | what runs the install's background jobs: the copy of a large site      |

It has no DNS record, route, or rule, and its account token needs no permission of a zone. The optional rules below are of an install under a domain alone. The optional email is of both kinds.

## The last check of the domain

```text
$ poplin doctor
ok  domain    The login for private sites is missing or changed, so private sites may be locked. Run poplin doctor --repair.
```

| Question          | Answer                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| What is kept      | the last Check or Repair of the Domain screen, a check the screen ran by itself among them: when it ran, who ran it, and how each piece stood |
| What is not kept  | the token, which is used for the one request                                                             |
| What the row says | the most serious thing to act on: the login, then records and routes, changed users, any other piece     |
| When there is one | only when that run left something to act on, and only for an admin; `domain` under `--json` has the same |
| After 30 days     | the row only asks for a new Check, or a Repair after changed users: no look at the domain between runs   |
| Optional pieces   | a rule that was left out, or that only lacks an optional permission, raises no row                            |

## Optional: block junk traffic and crawlers

The install works without this part. Cloudflare can stop unwanted requests before they reach the Worker, with six rules:

| Rule                     | Stops                                                         | Made                                                                                      |
| ------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| the bots rule            | verified bots, crawlers among them, and scanner paths         | by a Repair with Zone WAF: Edit, or when one of two settings is saved                     |
| the outside pages rule   | pages of other domains, while `outside_pages` is `blocked`    | the same two ways                                                                         |
| the API rule             | a call to the API with no token header, but for the two routes a login goes through | the same two ways, and by the install itself within half an hour of an update |
| the rate rule            | floods                                                        | by a Repair with Zone WAF: Edit                                                           |
| the redirect             | plain http, which it sends to https                           | by a Repair with Single Redirect: Edit                                                    |
| the block of AI crawlers | AI crawlers on the whole domain, as `block_bots` says         | by a Repair with Bot Management: Edit                                                     |

**An assistant and a link preview pass the bots rule.** Cloudflare gives each verified bot a kind, and the rule reads it:

| Kind of verified bot                                                                  | The bots rule                                         |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `AI Assistant`: opens one page when a person asks, as a chat assistant's fetch does    | lets it through                                       |
| `Page Preview`: fetches a shared link, as a chat app does to show its preview card    | lets it through                                       |
| `Search Engine Crawler`                                                               | lets it through while `search_engines_allowed` is on  |
| any other: a crawler that reads sites in bulk to train a model or for an AI search    | stops it                                              |

A bot the rule lets through reaches the Worker as any visitor does: a private site still shows it the login page alone.

**Where the API rule stands, a call to the API with no token meets Cloudflare's 403 page.** The rule turns away a call to `/api` of the dashboard's hostname that carries no `Authorization` header, before the Worker runs, so a scanner's hit costs the install nothing. The two routes a machine calls to get a token, `/api/logins` and `/api/logins/token`, pass it. The edge reads only that the header is there: the Worker reads the scheme and the token in any case.

The Worker still checks the token on every other call that reaches it. A call whose header holds no live token gets poplin's `not_logged_in` answer, and so does a call with no header on a domain where the rule was left out, such as a Free plan zone whose five slots are full. Only a call with no header on a domain whose zone holds the rule gets Cloudflare's 403 page.

**A saved setting makes three of them.** On an install that holds its key, saving `search_engines_allowed` or `outside_pages` writes the bots rule, the API rule, and the outside pages rule while `outside_pages` is `blocked`. Saving `outside_pages` as `allowed` removes the outside pages rule and keeps the other two.

A rule the domain lacks is made, and one its plan has no room for is left out. No permission is added for it, and no Repair is pressed. The install writes the same three rules by itself within half an hour of an update, so a rule a version adds stands without a Repair.

An install holds its key from the run that made it: Account API Tokens: Edit is one of the permissions the install's token form lists, and the key holds the permission to write WAF rules whatever else the token held.

An install [without a domain](../start/without-a-domain.md) has none of the five rules: no Repair and no saved setting makes one.

Four permissions on the token are optional. Three of them let Repair make the rules, and [the fourth](#optional-an-email-when-charges-reach-1-dollar) an email about charges at once. Add any of them, on any day.

| First box | Second box      | Third box | With it, Repair makes                                         | Without it                                                                                  |
| --------- | --------------- | --------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Zone      | Zone WAF        | Edit      | the bots rule, the outside pages rule, the API rule, and the rate rule | Repair makes none of the four. Requests no rule stops reach the Worker, which refuses pages of other domains while `outside_pages` is `blocked`, and a call to the API with no live token |
| Zone      | Single Redirect | Edit      | the redirect                                                  | the Worker sends the same redirect                                                          |
| Zone      | Bot Management  | Edit      | the block of AI crawlers                                      | poplin switches no such block on                                                            |

| Step | Where                              | Do                                                                          |
| ---- | ---------------------------------- | --------------------------------------------------------------------------- |
| 1    | Cloudflare, My Profile, API Tokens | in the token's menu choose Edit, or Roll when you no longer have its text   |
| 2    | the token's form                   | for each row above, press Add more and choose in its three boxes; then save |
| 3    | the dashboard, Domain              | press Repair, paste the token, and press Repair in the dialog               |

A row that said `skipped` now says what Repair did, such as `created`.

Three settings save without these permissions. The dashboard has them in Settings, under Visitors. What Cloudflare does for `block_bots` starts once you press Repair, in step 3 of this table.

| Setting                  | In the dashboard              |
| ------------------------ | ----------------------------- |
| `search_engines_allowed` | Let search engines in         |
| `outside_pages`          | Let outside pages embed sites |
| `block_bots`             | Block bots                    |

## Optional: an email when charges reach 1 dollar

Cloudflare emails your first user, or the users [`alert_users`](settings.md#who-gets-the-alerts) chooses, when the account's usage charges for the billing period reach 1 US dollar. The install makes that budget alert by itself, with [the key it keeps](../about/security.md#the-kept-key), under a domain and without one:

| When                                   | The install                                                         |
| -------------------------------------- | ------------------------------------------------------------------- |
| a user is added or removed, or `alert_users` changes | makes the alert where the account has none, and sends it to the chosen users |
| the first run of [the sweep](../about/how-it-is-built.md#the-sweep) a minute or more after poplin last wrote the list | reads the alert again, and sends it to the chosen users where it goes to someone else |
| the sweep's run that begins a UTC day | the same: a missing alert is made within a day, or sooner when a user is added or removed |
| it holds no key, or one Cloudflare no longer takes | makes none: press Repair, which makes a key             |

The fourth optional permission on the account token lets Repair make the alert at once. It is the one optional permission of an install without a domain. Add it the same way, in the three steps above.

| First box | Second box    | Third box | With it, Repair                                      | Without it                                                        |
| --------- | ------------- | --------- | ---------------------------------------------------- | ----------------------------------------------------------------- |
| Account   | Notifications | Edit      | makes the alert, and sends it to the chosen users    | makes no alert, and leaves one that is there. Its row says `skipped` |

The alert is named `poplin: usage charges reached 1 dollar`, under Notifications in Cloudflare. It counts the whole account's charges, and it stops nothing. [Limits and cost](../upkeep/cost/what-can-cost-money.md) says what can cost money.

You can also make an alert by hand at Cloudflare: Manage Account, then Billing, then Billable Usage, then Create budget alert.

A key that may not make the alert shows in a check: the row `Budget alert` says `failed`, with the permission and `Press Repair.`

## An email about certificates

Under a domain the install keeps a second alert: Cloudflare emails the same users when a certificate it issues for a domain fails to validate, is issued, is renewed, or runs out.

| Question               | Answer                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| What it covers         | every domain of the account, not this install's alone: Cloudflare takes no narrower choice for this alert |
| Who makes it           | the install's key, when and as it makes the budget alert; or a Repair at once, with Notifications: Edit   |
| Its row                | `Certificate alert`: `skipped` until the key or a Repair made it                                          |
| Its name at Cloudflare | `poplin: certificates of every domain of the account`, under Notifications                                |
| Without a domain       | there is none: the address is Cloudflare's own, and so is its certificate                                 |

An account that holds other domains gets their certificate emails too. poplin is best in an account that holds only poplin, as [the key's page](../about/security.md#the-kept-key) says.
