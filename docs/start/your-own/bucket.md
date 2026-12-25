---
title: With your own bucket
order: 10
---

# Install poplin with a bucket of your own

What differs when the sites' files live in a bucket you already own, at AWS S3, Backblaze B2, Wasabi, or an S3 server of your own, in place of the R2 bucket the install makes. The steps are those of [Install](../install.md), with `--storage s3` and the bucket's name, endpoint, and region. [Your agent can run them with you](../with-an-agent.md) too.

```text
you have:   a Cloudflare account, and a bucket at AWS S3, Backblaze B2, Wasabi, or a server of your own, with a key to it

you run:    npx poplin install cloudflare --domain example.com --storage s3 --bucket my-bucket --endpoint https://s3.us-east-1.amazonaws.com --region us-east-1
            Storage key id: AKIAEXAMPLE
            Storage key secret (hidden):

you get:    https://poplin.example.com    your dashboard, as before
            my-bucket/poplin/             where every file of every site sits
```

`my-bucket` stands for your bucket's name, `example.com` for your own domain, and `AKIAEXAMPLE` for the id of your key. On an install [without a domain](../without-a-domain.md), `--no-domain` stands in place of `--domain example.com`.

**Everything but the files stays at Cloudflare.** The Worker, the database, the login, and every address are as [Install](../install.md) makes them, unless the records go to [a database of your own](database.md) too. Only the bucket is yours, and poplin changes nothing of it: no setting, no rule, no folder but its own.

## What differs from an install with R2

| Thing                                                     | With R2, as Install makes it                                                                                         | With a bucket of your own                                                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| where the files sit                                       | an R2 bucket the install makes, `poplin-sites`                                                                       | your bucket, every file under the folder `poplin/`                                                                                            |
| R2                                                        | switched on in [step 1 of Install](../install.md#1-switch-on-what-no-command-can); Workers R2 Storage: Edit on the token | not used: that row of step 1 and that permission are not needed                                                                               |
| a visitor's page                                          | read by the Worker from R2, inside Cloudflare                                                                        | fetched by the Worker from your bucket: one more hop, and bytes your provider may bill: [What it costs](#what-it-costs)                        |
| a publish's files                                         | straight to the bucket, by a ticket the install signs with its upload key, past [the first minutes of a new one](../../about/security.md#the-upload-key) | straight to the bucket where it [writes a name once](#straight-to-the-bucket-or-through-the-install); else through the install                   |
| a key outside Cloudflare                                  | none                                                                                                                 | the storage key you made, kept as a Worker secret and nowhere else                                                                            |
| the caps, `max_total_size` and `max_storage_writes_per_day` | protect R2's free amounts                                                                                          | protect against a bill, at the same defaults, for what poplin stores and asks: [What it costs](#what-it-costs)                              |
| calls to the bucket in one invocation of the Worker: a request, a scheduled run, or a round of a job | up to 250 a request and 290 a run, of the 1,000 Cloudflare allows to its own services              | at most 40, of the 50 the free plan allows to another service: [Limits](../../upkeep/cost/limits.md#cloudflares-limit-and-poplins-own)           |
| Usage                                                     | Cloudflare's figures for the bucket                                                                                  | no figures of the bucket: Storage, all sites counts the stored bytes from the records                                                         |
| Settings                                                  | a row `Bucket` under Storage, saying `the bucket bound to the install`                                               | the same row, naming your bucket, its endpoint, the folder, and how uploads go: [The bucket](../../dashboard/settings.md#the-bucket)             |
| Domain                                                    | a row `Upload key`                                                                                                   | a row `Storage key` and a row `Bucket` in its place                                                                                          |
| `poplin uninstall`                                        | removes the bucket and every file                                                                                    | leaves every file where it is, and names the folder: [What uninstall leaves](#what-uninstall-leaves)                                          |

## What you need

| Thing                                               | Why                                                                                                                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| what [Install](../install.md#what-you-need) lists, but for R2 | the Worker, the database, and the login are still at Cloudflare. Zero Trust still asks for the payment method; R2 is not switched on           |
| a bucket                                            | you make it at your provider before the run. Poplin makes none, and deletes none                                                                    |
| a bucket that allows no anonymous read              | poplin serves a private site through the login. A bucket that is public at your provider shows the site's files at the provider's address too       |
| no rule on the bucket that expires objects under the folder | poplin sets none, and a rule of yours would delete live files                                                                               |
| old versions removed by a rule on the bucket, or versioning off where the provider allows it | poplin writes each file once and deletes it once. A bucket that keeps versions keeps and bills every file poplin deleted. At Backblaze B2 versioning is always on, and a lifecycle rule is the way. A rule on old versions is fine; one on live objects is not |
| an empty folder of the bucket                       | `poplin/`, or the one you give `--prefix`, with nothing else in it: an unused name, not a folder made in a console, which puts an object there. A folder that holds objects is taken only on your word, at a question or with `--adopt`. [A folder that holds files](#a-folder-that-holds-files) has what that means |
| a key to that bucket                                | with read, write, delete, list, and head on it, and on no other bucket: [The key](#the-key) has each provider's words. The probe at install checks the bucket you named; what else the key reaches is your provider's policy. An id and a secret, with no place for a session token |
| the bucket's name, endpoint, and region             | three facts the command needs on its line, or in its variables: it asks for none, and without them `--storage s3` stops with `--storage s3 needs` and the missing ones. [Your provider](#your-provider) has them. Its addressing is a fourth, where `path` does not fit |

## The command

Each fact is an option and a variable. The key is two questions, or two variables: never an option.

| Answer                    | Option                                           | Variable                                              | Value                                                                                           |
| ------------------------- | ------------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| where the files live      | `--storage s3`                                   | `POPLIN_STORAGE`                                      | `s3`. Without it, `r2`: the bucket the install makes                                            |
| the bucket                | `--bucket my-bucket`                             | `POPLIN_BUCKET`                                       | its name at your provider                                                                       |
| the endpoint              | `--endpoint https://s3.us-east-1.amazonaws.com`  | `POPLIN_ENDPOINT`                                     | an origin: a scheme, `https://` as a rule, and a host, with no path after it, typed in any case and kept in lowercase; one slash at its end, or the scheme's own port, is taken and the origin kept without it. An IP address, or this machine, is refused: the Worker cannot reach either |
| the region                | `--region us-east-1`                             | `POPLIN_REGION`                                       | the word your provider gives the bucket's region                                                |
| the addressing            | `--addressing path`                              | `POPLIN_ADDRESSING`                                   | `path`, the default: the bucket's name in the path. `host`: the bucket's name before the host    |
| the folder in the bucket  | `--prefix poplin`                                | `POPLIN_PREFIX`                                       | `poplin` by default. Every file sits under it. Letters, digits, dots, dashes, underscores, and slashes, 512 bytes at most with the slash at its end, which the command adds; a blank or another character is refused |
| the key                   | none                                             | `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET` | the two parts of the key, for a script alone                                                  |

The other answers, the domain, the first user, and the account token, are given as [Every answer as an option](../install.md#every-answer-as-an-option) has them. The storage options belong to `poplin install` alone: a repair and a removal read the bucket from the install.

| Who runs the command | The key is given                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| a person             | at the two questions, `Storage key id:` and `Storage key secret (hidden):`. What you type at the second is not shown, and nothing keeps it on this machine |
| a script or a CI job | in the two variables, which the secret store of the CI sets                                                                   |

**Do not type an `export` line with the key into a terminal.** The shell may keep every line you type in its history, and the secret with it. The variables are for a program that nobody types into.

The key goes onto the Worker as an encrypted secret, `STORAGE_KEY`, beside the kept key and in the upload key's place. It is not written to this machine, the database, a backup, or an export. [The storage key](../../about/security.md#the-storage-key) says what it reaches and how to replace it.

### Before anything is made

The Worker's code must serve a bucket of your own. The look checks the bucket you gave, as [A folder that holds files](#a-folder-that-holds-files) has it, after the database where you have one of your own too.

Then, before any lasting change, the command holds the release the Worker will run to the bucket, and one that does not serve it stops the run on the row `Bucket`, `blocked`, with your bucket and why.

The release is the newest the website lists on a new install. On a run that goes on from a Worker an earlier run left, it is the release that Worker states, read from the website's list and from that release's own manifest, which the website's digest vouches for.

| The Worker would run                                                                         | The install says, after the bucket                                                                                                                                                                                          | Do                                                                                                   |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| the newest release, whose Worker keeps its files in R2 alone: a poplin ahead of the website   | `the newest release 0.1.5 keeps its files in the bucket poplin makes alone: a bucket of your own needs a newer release`                                                                                                     | wait for the release that serves one, then run `npx poplin@latest install cloudflare` with your line |
| the standing Worker's release, whose Worker keeps its files in R2 alone, which the website does not list, or whose manifest is not the one the website published; or a Worker that states no release | `the standing Worker's release 0.1.5 keeps its files in the bucket poplin makes alone`, `the standing Worker's release 0.1.5 is one the website does not list`, `the standing Worker's release 0.1.5 has a manifest that is not the one the website published`, or `the standing Worker states no release, so what its code keeps is unknown`, then the way past it: `remove the Worker at Cloudflare, then run the install again`; with [a database of your own](database.md#before-anything-is-made) beside the bucket, where the newest release keeps a database at another schema than this poplin's, `remove the Worker at Cloudflare, then run the install with the poplin of release` and its version; where the newest release keeps its files in R2 alone too, `a bucket of your own needs a newer release`; and where the newest release does not read that database, `the newest release keeps its records in the database poplin makes alone: a database of your own needs a newer release` | as the words say. `needs a newer release`: keep the Worker as it stands until a release serves the bucket, and reads the database where you have one; then, since the install never replaces a standing Worker's code, remove `poplin` on the account's Workers page and run `npx poplin@latest install cloudflare` with your line. `remove the Worker`: remove `poplin` on that page, then run the same line, or the line with the poplin of the release named |
| the standing Worker's release, whose manifest this poplin does not read                       | `the standing Worker's release 0.4.0 has a manifest this poplin does not read: run the install with the poplin of that release`                                                                                            | `npx poplin@0.4.0 install cloudflare`, with your line's options                                      |
| the standing Worker's release, whose page at the website gives no answer                      | nothing: the run ends as it does when the website gives no answer for the newest release, `Cloudflare or the project website gave no valid response`                                                                       | run the same line again in a minute                                                                  |

The versions stand in for yours. With a database of your own beside the bucket, the database's row comes first, and a release that lacks both stops on it.

### A folder that holds files

A folder that already holds objects is taken only on your word. In a terminal the install asks, as it asks for a kept bucket or database in [Keep the data](../../upkeep/remove.md#keep-the-data); `--adopt` on the line says yes ahead of it, and a run that asks nothing, a dry run among them, stops without it. Else pick an empty folder with `--prefix`.

An empty folder is no choice where records of an earlier install were left behind: then the line says to `rerun with --adopt to take the records and the folder together`, since an empty folder elsewhere would part the database from its files.

Taken over, the install writes beside the objects already there, and removes only what it wrote.

Before it asks about `--adopt`, the look walks a folder that holds anything to its end, and refuses the folder outright if any object there has a name poplin cannot read, such as one with an empty segment, as in `a//b`, a leading slash, a `.` or `..` segment, or a control character. `--adopt` takes over a folder whose names all read.

On a fresh install with no records left behind, pick an empty folder with `--prefix`. A resumed install cannot change its folder, nor can one over kept records: it names the object, and goes on once you move or delete it and run the same line again.

What it wrote is everything under the folders of its own sites. An object someone places inside a site's folder goes with that site; objects elsewhere under the folder stay, and uninstall leaves them.

A key under a site's folder that poplin's rules refuse, a console-made folder marker among them, stops no listing: the sweep removes it with the site's folder it sits in. A files listing and each page of an export count such objects as `foreign`, skipped.

On an S3 bucket a key holding a character XML cannot carry is refused by the batch removal, by name, once the rest went: its folder stays a leftover.

## Your provider

The endpoint is the address your provider gives the bucket's region, with no bucket and no path in it. The region is the word your provider uses for it. A server of your own has one address, and the region its settings name.

| Provider                              | Endpoint                                                                               | Region                                                             | Addressing                                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| AWS S3                                | `https://s3.us-east-1.amazonaws.com`, with the bucket's region in place of `us-east-1` | the bucket's: `us-east-1`                                          | `path`, the default, as the examples here use. AWS recommends `host` for new work and keeps `path` working; poplin's advice is `path` for a bucket whose name holds a dot, which [AWS's page](https://docs.aws.amazon.com/AmazonS3/latest/userguide/VirtualHosting.html) says the certificate of `host` does not cover |
| Backblaze B2                          | `https://s3.us-west-004.backblazeb2.com`: the Endpoint field of the bucket             | the word in the endpoint: `us-west-004`                            | `path` or `host`; `path` for a name with a dot, which [its page](https://www.backblaze.com/apidocs/b2-create-bucket) keeps from `host` over HTTPS                                               |
| Wasabi                                | `https://s3.us-east-1.wasabisys.com`, with the bucket's region                         | the bucket's: `us-east-1`                                          | `path`, which Wasabi recommends. `host` works                                                             |
| RustFS, on a server of yours          | the server's address: `https://s3.example.com`                                         | `us-east-1`, unless the server is set to another                   | `path`. `host` where the server is set up for it: [its page](https://docs.rustfs.com/en/administration/protocols/s3) says how |
| VersityGW                             | not supported: its posix backend cannot hold a file beside a folder of the same name, which a site may have, and refuses the second of the two writes with 409: [its page](https://github.com/versity/versitygw) | | |
| MinIO, on a server that still runs it | the server's address                                                                   | `us-east-1`, unless the server is set to another                   | `path`. `host` where the server is set up for it                                                          |

The forms are the providers' pages' of December 2026; each provider's own page decides. MinIO is [archived upstream](https://github.com/minio/minio) since 2026-04-25, with no release after its last one of October 2025: its row holds for a server that still runs it. A new server of your own is RustFS, the server poplin's own checks run against.

### The key

Make the key for that one bucket. Each provider names the rights its own way, and its own page says how a key is made:

| Provider     | Make it as                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS S3       | an IAM user with an access key, and a policy of its own: `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject` on the bucket's objects, `s3:ListBucket` on the bucket. The policy below |
| Backblaze B2 | an application key restricted to the bucket, that may read, write, delete, and list it, and list buckets for a head of the bucket: [its page](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys) names the capabilities, `listFiles`, `readFiles`, `writeFiles`, `deleteFiles`, and `listBuckets` |
| Wasabi       | a sub-user with programmatic access, and a policy in AWS's words that may read, write, delete, and list the bucket                                 |
| RustFS       | a bucket, as [its page](https://docs.rustfs.com/en/administration/protocols/s3) says; a user with an access key, and a policy in AWS's words that may read, write, delete, and list the bucket: [its page](https://docs.rustfs.com/en/security-compliance/iam) |
| MinIO        | a bucket, a user, and a policy in AWS's words that may read, write, delete, and list the bucket, as [its repository's guide to users and policies at its final release's tag](https://raw.githubusercontent.com/minio/minio/RELEASE.2025-10-15T17-29-55Z/docs/multi-user/README.md) says |

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::my-bucket/*" },
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::my-bucket" }
  ]
}
```

The key is an id and a secret, which the Worker keeps as a secret, with no place for a session token. A temporary credential, such as one from AWS STS, therefore signs wrong, and the bucket refuses it at the install's probe, which reports that the bucket refused the key.

At AWS, a head of an object is allowed by `s3:GetObject` and a head of the bucket by `s3:ListBucket`, so the four actions cover the five rights. Elsewhere the probe at install proves the key. A key that reaches other buckets works too, and reaches more than poplin needs: whoever holds it holds those buckets.

## Straight to the bucket, or through the install

At install, the command tries the bucket for the two things a direct upload needs:

- **A checked put.** A write whose bytes are not the SHA-256 the header `x-amz-checksum-sha256` declares must be refused, so a file is stored only as it was fingerprinted. A bucket that takes it fails the install, as `the bucket does not check the hash of a write: pick one that does`: the Worker trusts the bucket's check, and such a bucket would keep wrong bytes unseen.
- **A write-once put.** A second write of a name that exists, asked with `If-None-Match: *`, is refused, so a ticket writes once. A bucket that takes it is allowed, and gets a publish's files through the install.

A bucket that does both takes a publish's files straight from your machine, by one ticket a file, as [The upload key](../../about/security.md#the-upload-key) describes for R2. One that writes a name twice gets them through the install, which sends each file with its declared hash and writes it with the key.

The install's row `Direct uploads` says which: `on: an upload's files go to the bucket straight`, or `off: an upload's files pass through the Worker` and the reason, `the bucket took a second signed upload for the same key`.

A dry run's row says `decided by the install: on where the bucket writes a key once, off where it writes one twice; one that takes a signed upload with the wrong hash is refused`. [The bucket](../../dashboard/settings.md#the-bucket) on the Settings screen shows which too.

A bucket that refuses the probe's own valid write, or answers it with an unexpected status, stops the install, and the `Bucket` row says why. A failure of the bucket's own, or of a gateway before it, stops it too, as `the bucket, or a gateway before it, failed a signed write, which it may have taken`.

The probe removes its own object at the end. If the cleanup fails, the row names the object that may remain, by its key under the folder, after one of three lines:

- `the key may write to the bucket and not delete from it; the probe's object is left under the folder as`, for a refused delete of a write the bucket took
- `the bucket refused the probe's cleanup; its object, if the bucket took the write, is left under the folder as`, for a refused delete of one it may have taken
- `the probe's object may be left under the folder as`, the key, and the failure's words, for a cleanup that failed otherwise

Through the install, each file is one request to the Worker: [A publish spends requests too](../../upkeep/cost/limits.md#what-is-capped-or-protected). Straight to the bucket, a publish of 500 files is 7 requests in place of 507, and `poplin publish` adds one more before them, for the install's layout.

| Provider             | Straight to the bucket, or through the install                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS S3               | straight: its pages state [conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html) and [checksums](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html) |
| Backblaze B2         | the probe decides: [its reference of a put](https://www.backblaze.com/apidocs/s3-put-object) lists no `If-None-Match`                                                                                                                  |
| Wasabi               | the probe decides: [its reference](https://docs.wasabi.com/apidocs/operations-on-objects) lists no `If-None-Match` on a put                                                                                                            |
| RustFS               | straight: poplin's own checks run against RustFS 1.1.0, which refuses a second put under a ticket with 412 and other bytes under a ticket with 400                                                                                   |
| MinIO                | the probe decides: [its release of 2024-05-07](https://github.com/minio/minio/releases/tag/RELEASE.2024-05-07T06-41-25Z) took `*` as an ETag in `If-None-Match`, and [its change of 2022](https://github.com/minio/minio/pull/15433) the checksum |

## What it costs

| What                           | R2                                                                                            | A bucket of your own                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| storing the files              | 10 GB a month free, then Cloudflare bills: [What can cost money](../../upkeep/cost/what-can-cost-money.md) | your provider's price for what is stored                                                                                     |
| a visitor's page               | the bytes cost nothing, and each read counts against the account's monthly allowance          | the bytes the Worker fetches, billed as the table below says                                                                           |
| writes and listings            | 1,000,000 a month free                                                                        | your provider's price per request, where it has one                                                                                    |
| a publish through the install  | each file is one of the Workers plan's requests of the day, where the install holds no upload key, or a new one in its first minutes | the same, where the bucket writes a name twice                                                                                    |
| what poplin counts             | its own count, against the free amounts                                                       | its own count. It cannot see your provider's bill, and the budget alert at Cloudflare counts Cloudflare's charges alone                |

Who bills the bytes a visitor's page costs, by each provider's pricing page in December 2026; the number is on that page, and the page decides:

| Provider              | Bills per byte served                                                                                                                      | Bills per request                                                                                   | Its pricing page                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| AWS S3                | yes, as data transfer out to the internet, past a free amount a month                                                                      | yes                                                                                                 | [S3 pricing](https://aws.amazon.com/s3/pricing/)                 |
| Backblaze B2          | no for bytes that go to Cloudflare and the other partners its page lists; to other destinations no up to a multiple of what you store in a month, and yes past that | no: its [transaction pricing](https://www.backblaze.com/cloud-storage/transaction-pricing) page makes every request poplin sends free | [B2 pricing](https://www.backblaze.com/cloud-storage/pricing)    |
| Wasabi                | no, under a fair-use policy that bounds a month's downloads by what you store. Its page names a least bill a month, and bills a least storage time for each object, deleted sooner or not | no                                                                      | [Wasabi pricing](https://wasabi.com/pricing)                     |
| a server of your own  | no: the bytes cost what your network costs                                                                                                 | no                                                                                                  | none                                                             |
| R2                    | no                                                                                                                                         | yes, past a free amount a month                                                                     | [R2 pricing](https://developers.cloudflare.com/r2/pricing/)      |

**The caps keep their defaults.** `max_total_size` bounds what is stored, `max_storage_writes_per_day` what is written and listed in a day, and `requests_per_day` what visitors ask. On R2 they keep an install inside the free amounts.

Here they protect against a bill for what poplin stores and asks, and cap nothing the provider keeps of its own, such as the old versions of [What you need](#what-you-need). [Limits](../../upkeep/cost/limits.md#what-is-capped-or-protected) has each, and [Settings](../../dashboard/settings.md#change-a-setting) raises one.

## What uninstall leaves

```text
lost for good:   with D1, the settings, the users, the activity log, and the records of which file is which site's
stays:           every file, under the folder in your bucket; your key, at your provider
stays too:       with a database of your own, every one of those records: the database is left as it is
```

`npx poplin uninstall cloudflare --domain example.com` removes the Worker, the D1 database, and the login as [Remove](../../upkeep/remove.md) has it, and touches the bucket not at all; [a database of your own](database.md#what-uninstall-leaves) is left as it is too.

Its row `Bucket` says `my-bucket at s3.us-east-1.amazonaws.com, under poplin/: your own bucket is left as it is; the install's files are its folders under that one`, names those folders, and ends `remove those folders yourself; an adopted folder may hold others' folders of the same shape, which are not the install's`.

Your bucket, host, and folder stand in place of the example's.

The command reads the install's folders from the database and removes the kept key before the Worker, and removes the D1 database last, once the Worker is gone. A database of your own it reads with its token, and leaves.

Your files stay in any case; an inventory that cannot be read holds the Worker and the database; a key whose deletion failed after its binding went is yours to delete at Cloudflare.

The files alone make no site: which file belongs to which site and version is in the database. So save a copy first, as [step 1 of Remove](../../upkeep/remove.md#1-save-a-copy) has it, and only then remove the files, with your provider's tool.

In an adopted folder, objects of yours sit beside poplin's. There, remove the install's own folders alone: the removal's row names them, read from the database before anything goes. They are its sites' folders, its unfinished uploads' folders, and the folders of deleted sites still awaiting cleanup; the rest is yours, and what you cannot place stays.

Where the database exists but those folders cannot be read from it, the removal keeps the database as the record, and is not done. With `--keep-data` the row still names them, the last run that can: write them down.

In a folder that was empty at install, and that nobody wrote into since, everything under it is poplin's: one line removes it all, with your bucket and folder in place of `my-bucket` and `poplin/`. Where you cannot be sure of that, remove the recorded folders alone. At AWS:

```sh
aws s3 rm s3://my-bucket/poplin/ --recursive
```

Then delete the key at your provider. A bucket that keeps versions, as one at Backblaze B2 always does, keeps each file's old versions after that: remove those too, as your provider's page says.

A new install over the same folder, with the files still in it, asks the reuse question, or takes `--adopt` on the line; a run that asks nothing needs the flag: [A folder that holds files](#a-folder-that-holds-files).

## Moving an install

Poplin has no command that moves an install's files between R2 and a bucket of your own: the store is chosen at install, as the kind is. The way to the other store is [Move an install](../../upkeep/back-up.md#move-an-install): back up, install anew with the other store, and import.

R2 and your bucket both speak S3, so a tool such as rclone copies one to the other. A copy of the files alone makes no site: the records are in the database.

## Afterwards

| To                                 | Run                                                                                                                                               | Page                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| give the install a new key         | `npx poplin doctor --repair`, with `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET` set for that run: it proves the new key on the bucket first. Without them a repair leaves the key alone, and `poplin install` never changes it | [The storage key](../../about/security.md#the-storage-key) |
| get back in when nobody can log in | `npx poplin doctor --repair`: it reads the bucket from the install, and takes no storage option                                                   | [I cannot log in](../../fix/cannot-log-in.md)            |
| take the install down              | `npx poplin uninstall cloudflare --domain example.com`: the files stay                                                                            | [Remove](../../upkeep/remove.md)                         |
