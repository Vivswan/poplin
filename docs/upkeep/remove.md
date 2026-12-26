---
title: Remove
order: 30
---

# Remove an install

Run `npx poplin uninstall cloudflare --domain example.com` (or `--no-domain`). It lists what it would remove, asks you to type the install's host, and removes it; `--dry-run` only lists, and `--keep-data` leaves the sites' files and the database. The steps [by hand](#by-hand-at-cloudflare) are the same removal.

```text
1  save a copy of your sites    npx poplin export --all-versions --out backup.zip
2  on each machine             npx poplin logout
3  look first                   npx poplin uninstall cloudflare --no-domain --dry-run
4  remove                       npx poplin uninstall cloudflare --no-domain
```

```text
lost for good:   every site's files and every kept version, the settings, the users, the activity log
stops working:   every address of the install, each link you shared included
stays:           your Cloudflare account, your domain, every record and rule poplin did not make, and every route to another Worker
```

With [a bucket](../start/your-own/bucket.md) or [a database of your own](../start/your-own/database.md), your piece is left as it is: [With a bucket or a database of your own](#with-a-bucket-or-a-database-of-your-own) has its row, and what to do once the run is through.

The files of an R2 bucket go with the Worker in an ordinary removal: save a copy first.

The block shows an install without a domain. Under a domain, `--domain example.com` stands in place of `--no-domain`, in every line of this page. `example.com` stands for your own domain, and `your-name` for your account's subdomain at `workers.dev`.

## What you need

| Thing                              | For                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| a terminal, and Node.js 24         | every line here: the start of [step 2 of Install](../start/install.md#2-run-the-command), up to `node --version` |
| this machine logged in to poplin  | step 1 alone, with a login approved with Can change: Admin. `npx poplin whoami` says whether it is; [step 5 of Install](../start/install.md#5-log-this-machine-in-and-check) logs it in |
| the Cloudflare account             | the one the install is in. You must be able to log in at `https://dash.cloudflare.com`                |
| an account token                   | steps 3 and 4, which each ask for it: a removal takes the token an install takes. If yours is gone, the command shows the way to the form that makes a new one |

## 1. Save a copy

```sh
npx poplin export --all-versions --out backup.zip
```

It downloads every site and the settings as one zip, into the folder the terminal is in. [Back up](back-up.md) says what the zip holds and how an import puts it back.

## 2. Log each machine out

The command logs no machine out. Do this before the removal, while the install still answers, on each machine that was logged in:

```sh
npx poplin logout
```

It prints `Logged out of` and the install's URL. On the machine of step 1, run it after the export.

**On a machine you reach only after the removal**, the same line says `Cannot reach the install`, and its hint says `The stored login is deleted`. The removal's own last lines say the same. That is enough where the database went too: the tokens were in it. A database kept with `--keep-data` still holds them, so log out before such a removal.

| Piece                                 | It is there                                           | Remove it                                                                   |
| ------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------- |
| the stored login                       | on each machine you logged in                        | `npx poplin logout`                                                         |
| a login in two variables              | only if you set `POPLIN_SERVER` and `POPLIN_TOKEN` yourself, as a build server does | delete the two lines where you set them, before the logout, and open a new terminal |
| an agent's own login                  | only if you set `POPLIN_CONFIG_DIR` for the agent yourself | `npx poplin logout` with that variable set; then delete the folder it names |
| poplin's tools in your agent          | the MCP server named `poplin`, where a setup added it | ask the agent: `Remove the poplin MCP server from your configuration.` Then restart it |
| poplin's skills in your agent         | only if you ran `npx skills add Vivswan/poplin`       | `npx skills remove`, with `-g` where you installed them for you: it asks which |
| poplin's plugin in Claude Code        | only if you ran `claude plugin install poplin@poplin` | `claude plugin uninstall poplin@poplin`                                     |
| poplin installed with npm             | only if you ran `npm install -g poplin`               | `npm uninstall -g poplin`                                                   |

While the two variables are set, `poplin logout` works on that login and leaves the stored one on the machine. So their lines go first. `poplin logout --dry-run` says which login a logout would end, and ends none.

`npx` keeps the copy it downloaded in npm's own cache. With the rows above done, it runs only when you type the command, and there is nothing to do about it.

## 3. Look first

```sh
npx poplin uninstall cloudflare --no-domain --dry-run
```

It asks whether to open the token's form, lists the steps on it, then asks for the token without showing what you paste. The form is filled as [without a domain](../start/without-a-domain.md#the-account-token) or [under a domain](../start/install.md#3-make-the-account-token) shows.

| The form                                             | Workers R2 Storage: Edit           | D1: Edit                             |
| ---------------------------------------------------- | ---------------------------------- | ------------------------------------ |
| the one the command opens, before any token exists   | on every install                   | on every install                     |
| the link on a `blocked` row, once the Worker is read | left out with a bucket of your own | left out with a database of your own |

An own-bucket removal needs the R2 right only to take a leftover `poplin-sites` bucket; a token without it is refused nothing else, and a denied listing reads as no bucket of poplin's.

**Step 4 asks for the token again.** Cloudflare shows a new token once: leave its page open until step 4 is done. If the page is gone, choose Roll in the token's menu, under My Profile, then API Tokens: it shows a new text.

**Use a token of the person who made the install, or its keys.** A token whose right is to list its own tokens sees only the ones it made: Cloudflare's pages give that right to members below Administrator. Such a token sees none of the install's keys it did not make.

A run whose listing lacks a key the Worker records keeps the Worker, whose row says `the Worker stays as the record of what is this install's, for the run after it; a key its record no longer names is left to your judgment, as its row says`.

That key's row says `not listed to this token: a token whose right is to list its own sees only the tokens it made`, with the account's API tokens page. That is a key another token made, or a token already deleted whose binding remains.

Its row names two ways out: run it again with the token that made the keys; or delete the key's token at Cloudflare and remove its binding on the Worker's Bindings page, then run it again.

A key the Worker no longer records, the kept key or the upload key, is another case, and so is an upload key left with the Worker and the bucket gone, or with the account's buckets unlisted, where a listed kept key is taken.

The retry shows such a key as one nothing vouches for, `nothing says whether it is this install's or another's; if it is this install's, delete it at Cloudflare`, with the page, and completes. No Bindings step there.

A deletion that failed after the key's binding went can leave the token at Cloudflare after that retry: look at the account's API tokens page, and delete it by hand.

Then it lists, and removes nothing. With `--keep-data` on the line too, it lists the data as `unchanged`. Without a domain, for an install that has the budget alert:

```text
poplin 0.1.0 is installed at https://poplin.your-name.workers.dev
would remove  Forwarder             poplin-sites, poplin-private
would remove  Access application    poplin open paths, poplin
would remove  Access policy         poplin open paths policy, poplin logins
would remove  Budget alert          poplin: usage charges reached 1 dollar
would remove  Key                   poplin kept key
would remove  Upload key            poplin upload key
would remove  R2 bucket             poplin-sites (files: 2, 15 B)
would remove  Workflow              poplin-jobs
would remove  Worker                poplin
would remove  D1 database           poplin (sites: 3)
unchanged     Login method          Cloudflare, One-time PIN, and Passkeys are login methods of the account, which its other applications may use, and are left in place
unchanged     Account subdomain     left in place where the account has one: it is the account's own, and its other Workers may answer under it
unchanged     Account token         delete it at Cloudflare: https://dash.cloudflare.com/profile/api-tokens
A real run prompts for poplin.your-name.workers.dev, or accepts --confirm poplin.your-name.workers.dev
Uninstall does not log machines out. Run npx poplin logout on each machine first.
A run would remove 10 resource types
```

Each row is one kind of piece, with the names of its pieces. A kind the command looked for and found no piece of has no row: an install with no budget alert has one kind less.

The command removes the tokens and the storage before the Worker, and the database last, once the Worker is gone, so a run that stops partway never leaves an R2 bucket's files behind a missing Worker; a bucket of your own keeps its files in any case, and an inventory that cannot be read holds the Worker and the database.

A key whose deletion failed after its binding went can remain, for your hand.

Where the Worker is already gone and a `poplin-sites` bucket stands, the run offers the bucket under the typed `poplin-sites` question, as [Keep the data](#keep-the-data) has it.

The typed question before a leftover removal takes the name of what the run deletes: `poplin-sites`, the bucket's name, for a run that deletes the bucket, its upload key token, or both; `poplin`, the database's name, for one that deletes the leftover database alone; nothing, for one that deletes neither.

Before you type the word, make sure each piece the run matched by its name is this install's: a `poplin-sites` bucket or a "poplin upload key" token of another install's goes with the word too. Decline it where one is not yours.

A dry run shows the word its plan needs. A word that differs from the current plan's is refused before anything is deleted; the same word confirms a run with `--keep-data` and one without, so read the line before you type it.

Under a domain, five rows stand in place of `Forwarder`: `Worker route`, `DNS record`, `Redirect rule`, `WAF rule`, and `Rate rule`. Each kind of rule has a second row for its rule set, such as `Redirect ruleset`.

A `Certificate alert` row follows `Budget alert`, for an install that has that alert. A `Bot settings` row says what stays there. A run under a domain removes 18 resource types at most.

The `Login method` row is of both kinds. The three login methods are your Cloudflare account's own, and another application of the account may use them, so an uninstall leaves them. To remove them, open Zero Trust at Cloudflare.

A rule set is Cloudflare's holder for rules of one kind. One that poplin made goes once no rule but poplin's is in it. One of the domain's own, which poplin only added a rule to, stays and has no row.

| A row starts with            | Means                                                                  |
| ---------------------------- | ---------------------------------------------------------------------- |
| `would remove`, `removed`    | pieces that carry poplin's name, or the comment or tag poplin put on them |
| `unchanged`                  | not removed by the command: the row says why, or where it is. With `--keep-data`, the R2 bucket and the D1 database; with a bucket of your own, the database, since the files stay in any case; with a database of your own, that database, in every run |
| `not found`                  | it went between the list and the removal                               |
| `would skip`, `skipped`      | a thing of poplin's name that is not this install's, a kind the token lacks the permission to look for, or a piece that waits for an earlier one: it stays |
| `blocked`                    | the token lacks the permission the row names, or Cloudflare asked to wait for more than 5 minutes |
| `failed`                     | Cloudflare refused that removal                                        |

`poplin-sites` names two things without a domain: a forwarder, which is a small Worker, and the bucket with the sites' files. A bucket made in a jurisdiction is named with it, `poplin-sites (in eu)`. A bucket or a database the run found by its name, with no Worker to vouch for it, says `matched by its name alone`.

A bucket made in a jurisdiction chosen at its creation, the EU, the US, or a FedRAMP location (`fedramp`, `fedramp-high`), is removed there too, as the Worker's binding names it; a leftover removal with the Worker gone looks in the account's default jurisdiction.

When the bucket is to go, one bound in a jurisdiction the removal does not know is reported in its row as `the Worker binds it in a jurisdiction this removal cannot read`, and a listing the token is denied in a known one is a permission row; with `--keep-data` the bucket is left in place in both cases.

With the Worker gone, a denied listing of the account's buckets can leave a leftover bucket undiscovered, with no row for it.

## 4. Remove

| Your install is   | The line                                               | You type, when asked           |
| ----------------- | ------------------------------------------------------ | ------------------------------ |
| under your domain | `npx poplin uninstall cloudflare --domain example.com` | `poplin.example.com`           |
| without a domain  | `npx poplin uninstall cloudflare --no-domain`          | `poplin.your-name.workers.dev` |

For a whole install, what you type is your dashboard's host, without the `https://`. An install that was never finished, its Worker still standing, asks for `poplin@` and the account's id instead.

The command prints the word in its question, and a script gives the exact word its dry run shows. With neither option on the line, it first asks `Custom domain (Enter for workers.dev):`.

It asks for the token again, as step 3 said, lists the same rows, and then asks. The sample is of an install under a domain that has every optional piece, removed with a token that holds the optional permissions. It is cut short where the dots are:

```text
$ npx poplin uninstall cloudflare --domain example.com
...
Account token (hidden):
poplin 0.1.0 is installed at https://poplin.example.com
would remove  Worker route          *-poplin.example.com/*, *-page.example.com/*, poplin.example.com/*
would remove  DNS record            *.example.com, poplin.example.com
...
would remove  R2 bucket             poplin-sites (files: 2, 15 B)
would remove  Workflow              poplin-jobs
would remove  Worker                poplin
would remove  D1 database           poplin (sites: 3)
unchanged     Bot settings          AI crawler blocking and Bot Fight Mode are zone settings and keep their values
...
unchanged     Account token         delete it at Cloudflare: https://dash.cloudflare.com/profile/api-tokens
An uninstall cannot be undone
Uninstall does not log machines out. Run npx poplin logout on each machine first.
Type poplin.example.com to confirm: poplin.example.com
removed    Worker route          *-poplin.example.com/*, *-page.example.com/*, poplin.example.com/*
...
removed    D1 database           poplin (sites: 3)
The install is removed: 18 resource types removed, 4 unchanged
Next: npx poplin logout on each machine with a stored login, to delete it
```

Nothing is removed before you type the host. Another text than the install's own removes nothing.

## What stays, and what to do

The line that ends the rows counts the ones that say `removed` or `not found`, then the ones that say `skipped` and `unchanged`. Where the token lacks an optional permission, the line under it names the permission and each kind the run skipped:

```text
The install is removed: 16 resource types removed, 2 skipped, 4 unchanged
Fix: add Notifications: Edit and rerun this command, or delete Budget alert and Certificate alert at Cloudflare
```

The form the command opens makes a token without the optional permissions. With `--all-permissions` on the line, the command lists each one a removal uses as one more step on the form.

Under a domain a removal uses three: Single Redirect: Edit, Zone WAF: Edit, and Notifications: Edit. Without a domain it uses the last alone.

[Domain](../dashboard/domain.md#optional-block-junk-traffic-and-crawlers) has the boxes of the first two on the form, and [its part on the email](../dashboard/domain.md#optional-an-email-when-charges-reach-1-dollar) those of the third. Bot Management: Edit, which the first of the two also lists, is none of a removal's.

Read the rows that say `unchanged`:

| Stays                                   | When                                                         | Do                                                                    |
| --------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------- |
| the account token                       | always                                                       | delete the token you used for this install at Cloudflare, under My Profile, then API Tokens. [Tell it by its account and domain](#which-token-to-delete) |
| the budget alert, and under a domain the certificate alert and the redirect, guard, and rate rules | when the token lacks the optional permission the row names. The command then cannot see whether the install has them | look for them [by hand](#by-hand-at-cloudflare), and delete what is there; or add the permission, and run the command again |
| a rule set of poplin's name             | under a domain, when it holds a rule that is not poplin's: its row says so | nothing: the rule in it is yours. [The list by hand](#by-hand-at-cloudflare) names the three |
| the two bot switches                    | under a domain                                               | [switch off what you do not want](#by-hand-at-cloudflare)             |
| a key the listing lacks, and with it the Worker | when the token lists only its own and did not make that key, or the key was deleted by hand and its binding remains; a key the listing shows goes in the same run | run it again with the token that made it; or delete it on the account's API tokens page, which the row prints, where it still exists, remove its binding on the Worker's Bindings page, then run it again |
| the account's `workers.dev` subdomain   | always, also where the install made it                       | nothing: it is your account's own, and its other Workers may answer under it |
| the files, with a bucket of your own, and the records, with a database of your own | always. With `--keep-data` they are the kept data: leave them, and the key or the token | [With a bucket or a database of your own](#with-a-bucket-or-a-database-of-your-own) has the rows, and what to do once you have a copy |
| what you switched on in [step 1 of Install](../start/install.md#1-switch-on-zero-trust-and-r2) | always: the Zero Trust team with its Free plan, the payment method, and R2 where the install used it | nothing: they are not poplin's. They are yours, to keep or to cancel at Cloudflare |

### Which token to delete

| In the list, a token named "poplin install" | Do |
| --- | --- |
| its resources name the account of the removed install, and under a domain that domain | delete it, and every other token this row fits |
| its resources name another account or another domain | leave it: it is of another install |

Every token made from poplin's link is named "poplin install", so the name alone does not say which install a token is of. An install, a repair, and a removal may each have made one: all of them are this install's, and all can go. A token of another account's install, such as the one a CI job holds, has the same name.

Cloudflare shows with each token the resources it reaches: its accounts and its domains. A token you named otherwise is told the same way.

### With a bucket or a database of your own

The command removes the Worker, the login, and whichever of the bucket and the database the install made, and touches your piece not at all. The piece alone makes no site: which file is which site's and version's is in the records, and the files are in the bucket. So [save a copy](#1-save-a-copy) before the run.

```text
with a bucket of your own     stays:   every file, under the folder in your bucket; your key, at your provider
                              goes:    with D1, the settings, the users, the activity log, and the records of which file is which site's
with a database of your own   stays:   the database, and every record in it: the settings, the users, the activity log, and the list of sites; your token, at your provider
                              goes:    with R2, every site's files and every kept version, in the bucket the install made
with both                     stays:   both, as they are
```

The Bucket rows are of a run that read the install's folders from the database, and found at least one; an inventory the database refuses, or that cannot be read, stops the run, and its row says so instead: [When it stops](#when-it-stops) has it.

| The run                                           | Its row `Bucket`, with a bucket of your own                                                                                                                                                                                                                                                             | Its row `Database`, with a database of your own, after `unchanged` and your host                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| an ordinary removal, without `--keep-data`, that removes the Worker | `my-bucket at s3.us-east-1.amazonaws.com, under poplin/: your own bucket is left as it is; the install's files are its folders under that one`, names those folders, and ends `remove those folders yourself; an adopted folder may hold others' folders of the same shape, which are not the install's` | `your own database is left as it is; the install's records are its tables: drop them yourself, or delete the database`                              |
| its dry run                                       | `your own bucket will be left as it is; once the run is through, remove the install's files yourself: its folders under that one`, names those folders, and ends with the same words on an adopted folder                                                                                                                                                                                                                                                                    | `your own database will be left as it is; once the run is through, remove the install's records yourself: drop its tables, or delete the database`  |
| an ordinary removal that leaves the Worker standing, as a blocked one does | `your own bucket is left as it is, the install's files with it`, naming no folders; its dry run says `your own bucket will be left as it is, the install's files with it`, with the Worker's not-run row beside it                                                                                                                                                      | `your own database is left as it is, the install's records with it`; its dry run says `will be left`                                                |
| a removal with `--keep-data`, the Worker gone or not | `your own bucket is left as it is, the install's files with it; its folders under that one`, then names them where the database answers, in the run and in its dry run alike, the last run that can: write them down                                                                                                                                                                                                                  | `your own database is left as it is, the install's records with it`, in the run and in its dry run alike; the R2 bucket is kept beside the records  |

Your bucket, host, and folder stand in place of the example's: `poplin/`, or the one you gave `--prefix`.

A run that found no folder says `the install has no folder under that one` after the bucket's words; one whose database poplin made is gone, or whose Worker binds none, goes on and says `which no database is left to name` in place of the names.

A database of your own that does not answer leaves the folders unread, and the run holds the Worker, as [When it stops](#when-it-stops) has it.

With a bucket and a database both of your own, the run reads the install's folders from your database, with its token: it asks `Database token (hidden):` where `POPLIN_DATABASE_TOKEN` is not set, and writes a token it is given there nowhere.

Once the run is through without `--keep-data`, and you have a copy, clear your piece with your provider's tool, and the secret after it:

| With                   | Remove                                                                                                                                                                                                                                                                                                                                                      | Then                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| a bucket of your own   | the install's own folders the row named, read from the database before anything went: its sites' folders, its unfinished uploads' folders, and the folders of deleted sites still awaiting cleanup. Those alone, wherever anything else may be under the folder: in an adopted folder, objects of yours sit beside poplin's, and what you cannot place stays | delete the storage key at your provider |
| a database of your own | the install's tables; or delete the database                                                                                                                                                                                                                                                                                                               | revoke the token at your provider       |

In a folder that was empty at install, and that nobody wrote into since, everything under it is poplin's: one line removes it all, with your bucket and folder in place of `my-bucket` and `poplin/`. Where you cannot be sure of that, remove the recorded folders alone. At AWS:

```sh
aws s3 rm s3://my-bucket/poplin/ --recursive
```

A bucket that keeps versions, as one at Backblaze B2 always does, keeps each file's old versions after the files go: remove those too, as your provider's page says.

What is left is a leftover a new install takes up, at its question or with `--adopt`: [Keep the data](#keep-the-data) has the line, and what goes on it again.

## Keep the data

```sh
npx poplin uninstall cloudflare --no-domain --keep-data
```

This is for an install of the same kind, made again in the same account over the data as it stands. It is not the way to move an install to a domain, off one, to another account, between R2 and a bucket of your own, or between D1 and a database of your own: [Move an install](back-up.md#move-an-install) has that.

The list before the question says `unchanged` for both, and so do their rows after it. The two keys go with the rest. With a bucket or a database of your own, the files, or the records, are kept data in any case, and the kept key alone goes with a bucket of your own: [With a bucket or a database of your own](#with-a-bucket-or-a-database-of-your-own) has each row's words.

A "poplin upload key" token left behind with the Worker already gone goes under the typed `poplin-sites` question where a `poplin-sites` bucket stands to vouch for it, with `--keep-data` too: the word covers the bucket or its upload key. With no such bucket the key stays, as [Look first](#3-look-first) has it.

A run that left a kind undone ends `Next: rerun this command with --keep-data`, after `add the permission, then` where the token lacks one, and `next` of its `--json` value names the command with `--keep-data`, and with `--account` where the line gave it: a line without `--keep-data` removes the data too.

| Then                                   | Do                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| take the data up in a new install of the same kind | `npx poplin install cloudflare`: it finds the data, and asks `Reuse these resources and their data?`. With a bucket of your own, the same storage options go on the line again, since the suggested line carries none, and the folder that holds the files is offered at the same question, or taken with `--adopt` ahead of it: the install writes beside what is there and removes only what it wrote. The key goes in its two variables or at its two questions. With a database of your own, the same database options go on the line again, and the records are offered at the question, or taken with `--adopt`: [A database that holds records](../start/your-own/database.md#a-database-that-holds-records). The token goes in its variable or at its question |
| remove the data too                    | the same `uninstall` line without `--keep-data`: it asks you to type the name of what it deletes. `poplin-sites` where the bucket or its upload key goes: the question names what goes with it, and none of it goes without the word. `poplin` where the leftover database alone goes. The files of a bucket of your own stay until you remove them yourself |

The new install takes its users and its settings from the kept database:

| The kept database holds | Who the login lets in             | `--user`                                                                           |
| ----------------------- | --------------------------------- | ---------------------------------------------------------------------------------- |
| users                   | those users, and nobody else      | not used. For an email that is none of them, the row `skipped  First user` says so |
| no users yet            | the email you give for `--user`   | used                                                                               |
| records this poplin cannot read | the email you give for `--user` | used, and the row of the database says that its users were not read          |

The last row is D1's. A database of your own at a newer schema, or with settings this poplin does not read, stops the install earlier, on the rows [A database that holds records](../start/your-own/database.md#a-database-that-holds-records) names.

To let one more person in afterwards: `npx poplin doctor --repair --no-domain --add-user you@example.com`, with their email. Under a domain the line holds `--domain` and your domain in place of `--no-domain`. Where the email of `--user` is none of the kept users, the run ends with that line, after `Add you@example.com as a user:`, and offers no login of this machine.

A dry run with `--keep-data` lists the same. The kept bucket, with R2, and the database, with D1, stay in your account as they are, and a bucket or a database of your own stays at your provider: [What can cost money](cost/what-can-cost-money.md) says what stored files count toward.

## When it stops

| It says                                                  | Means                                                | Do                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| `This account has no install. Nothing changed.`          | the token is of an account with no install           | make the token in the account the install is in                               |
| `Only the data remains, and --keep-data keeps it.`       | the install is removed, and only its kept data is left | to remove the data too, run the line without `--keep-data`; to take it up again, [Keep the data](#keep-the-data) |
| `The install in this account is`, a place, `not` yours, and `Pass` with a line | the line named another place than the install's: `--no-domain` for an install under a domain, the other way round, or another domain | run it again with what the sentence gives after `Pass`, which the `Fix:` line under it prints: `--domain` and its domain, or `--no-domain`, and `--account` where your line gave it |
| `This account has an incomplete install`, a place, and `Pass` with a line | an install that was never finished was started for another place than the line named | the line after `Pass` is that install's place, `--domain` and that domain, or `--no-domain`, with `--account` where your line gave it; `next.command` holds it too, under a `Fix:` line. Run the removal again with it |
| `The confirmation does not match`, and the text          | the text you typed is not the install's own; before a leftover removal, not the name of what this run deletes, `poplin-sites` or `poplin`; or `--confirm` was given for a plan that asks for no word | run it again, and type the text the line names, or give no `--confirm` where the dry run shows no word: nothing was deleted |
| `This plan asks for a confirmation word: rerun with --confirm`, and the word | a run that asks nothing, with `--yes` or `--token-stdin`, or with no terminal to ask at, gave no `--confirm` where the plan names a word | run it again with `--confirm` and the word the line names: nothing was deleted |
| `The run is incomplete:`, a count of rows, and `Next: rerun this command` | a row says `blocked`, `failed`, or `skipped` | fix what the row names, then run the same line again: it removes what is left |
| a row `blocked`, saying `The account token lacks` and a name | the token lacks the permission of that name         | [add it to the token](../fix/an-install-step-fails.md#add-a-permission-to-the-token) |
| `Cloudflare asked to wait. Retrying in`, and seconds     | Cloudflare asked to wait: a busy answer, which a bucket of many files reaches, or a failure of its own worth a new try that names a readable wait; the bucket's name held after a removal is handled apart | nothing: the command waits as for a busy answer, up to 5 minutes a call, with no limit on the command; Ctrl-C ends the wait at once. The removal's own settings write is sent once, a busy answer included, which the key rows then show as `blocked`, saying `Cloudflare asked to wait` with no five minutes passed; the removal goes on to the files and the Workflow, and the Worker and the database stay |
| a row `blocked`, saying `Cloudflare asked to wait for more than 5 minutes` | the limit did not lift while the command waited | run the same line again: it removes what is left |
| a key's row `blocked`, saying `Cloudflare asked to wait` and no more | the Worker's settings write, sent once, met a busy answer | run the same line again |
| `The account changed after it was checked.`              | something changed at Cloudflare during the run       | run it again                                                                  |
| `Cancelled`, and what stayed untouched                   | you pressed Ctrl-C: the run stops at once, during a call to Cloudflare too, with its rows kept; a Worker settings change is sent once; a confirmation that ended stops as the dry run shown | run it again |
| rows saying the database stays as the record, with a bucket of your own | the database exists, and the install's own folders could not be read from it; the run is not done | run it again. With `--keep-data` the database stays as kept data, its folders read all the same |
| `Missing database token`, then `Fix: set POPLIN_DATABASE_TOKEN`, with a bucket and a database both of your own | a run that asks nothing, with `--yes` or `--token-stdin`, has no token in its environment, and the install's folders are in your database | set the variable for that run; nothing was removed |
| the folders' row ending `the server refused the token`, or another of [the server's fixed words](../start/your-own/database.md#before-anything-is-made), with a bucket and a database both of your own | the token the run was given could not read the install's folders from your database | run it again, with a token that reads the database: at the question, or in `POPLIN_DATABASE_TOKEN` |
| a key's row saying `not listed to this token`, with the account's API tokens page | this token lists only its own and did not make the install's keys, or a key was deleted by hand and its binding remains; the Worker is kept | as the row says: run it again with the token that made the keys; or delete each key's token at that page and remove its binding on the Worker's Bindings page, then run it again |
| `--dry-run and --confirm are mutually exclusive`             | the two options were on one line                     | take one of them off                                                          |

## From a script

A person gives the token at the question, where it is not shown. A script or a CI job cannot be asked: it gives the text with `--confirm`, and adds `--yes`. A run that cannot ask and has no `--confirm` removes nothing while the plan names a word: it stops with `This plan asks for a confirmation word: rerun with --confirm` and the word.

Before a leftover removal the text is the word the plan needs, `poplin-sites` or `poplin`: a dry run shows it.

Where the dry run says the run prompts for nothing, as when the Worker is gone and only a Workflow, routes, or Access rules are left, `--yes` alone runs it, and `--confirm` is not needed.

| The token is given                      | Where it must come from                             |
| --------------------------------------- | --------------------------------------------------- |
| in the variable `POPLIN_INSTALL_TOKEN`  | the secret store of the CI, which sets the variable |
| on standard input, with `--token-stdin` | a program that writes the token and nothing else    |

Do not type an `export` line with the token into a terminal: the shell keeps the line, and the token in it, in its history.

```sh
npx poplin uninstall cloudflare --no-domain --confirm poplin.your-name.workers.dev --yes --json
```

| Exit code | Means                                                                         |
| --------- | ----------------------------------------------------------------------------- |
| 0         | removed; or a dry run that is ready                                           |
| 1         | nothing was removed, or not all of it                                         |
| 2         | the line is written wrong, or an answer is missing in a run that asks nothing |
| 5         | Cloudflare gave no answer                                                     |

## By hand, at Cloudflare

The same removal without the command. Each piece carries the name poplin gave it: find that name in the place the table says, and delete it there. The command removes every row but the last, and but the files and the key of a bucket of your own, and the records and the token of a database of your own.

Go from the top row down: what points at the Worker goes first, then the Worker, then what it kept. The first five rows are in your domain, the last in your own profile, and the rest in your account.

**With a bucket of your own, write down the bucket and the folder first**, from the row Bucket on the Settings screen: the Worker holds them, and they go with it.

Write down the install's own folders under it too, from a dry run with `--keep-data`, whose row `Bucket` names them from the database while the Worker still stands (an ordinary dry run that keeps the Worker names none): once the Worker and the database are gone, nothing names them, so keep the database until the list is in hand. The files' row below is read from those notes.

| Piece                                 | Its name                                                                                              | Where                                               |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Worker routes                         | every route that names the Worker `poplin`: `poplin.example.com/*`, `*-poplin.example.com/*`, `*-page.example.com/*` | the domain's Workers Routes                         |
| DNS records                           | `poplin` and `*`, each with a comment that starts `poplin: `                                           | the domain's DNS records                            |
| Redirect rule, if it is there         | `poplin: send http to https`                                                                          | the domain's redirect rules                         |
| Guard rules, if they are there        | `poplin: stop pages of other domains`, `poplin: stop verified bots, other methods, and scanner paths`, `poplin: stop API requests with no token` | the domain's custom rules, under its security rules |
| Rate rule, if it is there             | `poplin: 300 requests per 10 seconds per address`                                                     | the domain's rate limiting rules                    |
| the login applications                | `poplin` and "poplin open paths"                                                                      | Zero Trust, under Access, the applications          |
| the login's policies                  | "poplin logins" and "poplin open paths policy"                                                        | Zero Trust, under Access, the policies              |
| the Workflow                          | `poplin-jobs`                                                                                         | Workflows, under Workers & Pages                    |
| the Worker                            | `poplin`                                                                                              | Workers & Pages                                     |
| the database, with D1                 | `poplin`                                                                                              | the account's D1 databases                          |
| the records, with a database of your own | the tables poplin made in the database you named at install, and the token you made for it          | your database and your tokens, at your provider. Such an install has no D1 database: the row above is not yours. Drop the tables, or delete the database, once you have a copy; then revoke the token |
| the bucket, with R2                   | `poplin-sites`                                                                                        | the account's R2 buckets, under the jurisdiction chosen at its creation where one was |
| the files, with a bucket of your own  | the folder the Settings row named before you began, `poplin/` unless you chose another, and the storage key you made | your bucket and your keys, at your provider. Such an install has no R2 bucket: the row above is not yours. Everything under the folder where it was empty at install and nobody else wrote into it; else the install's own folders alone, its sites', its unfinished uploads', and those of deleted sites awaiting cleanup, as the command's dry run named them |
| the budget alert, if it is there      | `poplin: usage charges reached 1 dollar`                                                              | the account's Notifications                         |
| the certificate alert, if it is there | `poplin: certificates of every domain of the account`                                                 | the account's Notifications                         |
| the two keys, with R2; the kept key alone with a bucket of your own | "poplin kept key"; and "poplin upload key" with R2                                       | the account's Settings, then Account settings, Access management, Account API tokens |
| the account token of the install      | "poplin install", unless you named it otherwise: [the one of this account and domain alone](#which-token-to-delete) | My Profile, then API Tokens                         |

- **The redirect, guard, and rate rules** are there when the token of the install or of a Repair held an [optional permission](../dashboard/domain.md#optional-block-junk-traffic-and-crawlers). The guard rules can also be there once `search_engines_allowed` or `outside_pages` was saved on an install that holds its key, or once such an install took an update.
- **A rule set** is poplin's where the domain had none before: "poplin redirect rule", "poplin guard rules", "poplin rate rule". Delete it once it is empty, after its rules. One of another name is the domain's own: leave it.
- **The wildcard record** `*` is there only when the domain had none of its own. A `*` record with no `poplin: ` comment is yours: leave it.
- **The second application** lets `/api` pass the login. It has a policy of its own.
- **A policy** goes after the application that uses it.
- **The Workflow** stays when the Worker is deleted, so it is a row of its own. It runs the copy of a large site, and holds no site's files.
- **The Worker** takes its values, its 15-minute timer, and its `workers.dev` address with it.
- **Without a domain** the first five rows do not exist. Two more Workers do, `poplin-sites` and `poplin-private`: delete them under Workers & Pages, before the Worker `poplin`.
- **The bucket**, with R2, holds every site's files. If Cloudflare asks for an empty bucket, empty it there, then delete it. With a bucket of your own, nothing of the files is at Cloudflare.
- **The database**, with D1, holds every record. With a database of your own, nothing of the records is at Cloudflare.
- **The budget alert** is there where the install's key or a Repair made it, on an install of either kind: [Domain](../dashboard/domain.md#optional-an-email-when-charges-reach-1-dollar) says when. **The certificate alert** is made the same way, under a domain alone.
- **The two keys** are there from the install, on an install of either kind with R2; one with a bucket of your own has the kept key alone. They are tokens the account owns, and they stay when the Worker is deleted. A key that ran out is still in the list.

**Two bot switches** belong to the whole domain and carry no name. The install and Repair can switch them on, with a token that held Bot Management: Edit. Nothing of poplin switches one off: look at the domain's bot settings, and switch off what you do not want.

| Switch               | It was switched on when the setting `block_bots` was                    |
| -------------------- | ----------------------------------------------------------------------- |
| the AI crawler block | `on`, or `auto` on a domain with no other hostnames                     |
| Bot Fight Mode       | `on`, on a Free plan domain                                             |
