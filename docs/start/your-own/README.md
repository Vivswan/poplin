---
order: 30
---

# With your own bucket or database

What differs when the sites' files live in a bucket you already own, or the install's records in a database you already have, in place of the R2 bucket and the D1 database the install makes. The rules the two share are on this page, once; each page below has what is its own piece's.

| Page                                        | What it covers                                                    |
| ------------------------------------------- | ----------------------------------------------------------------- |
| [With your own bucket](bucket.md)           | what differs when the files live in a bucket you already own      |
| [With your own database](database.md)       | what differs when the records live in a database you already have |

## The two, side by side

| The same rule                          | A bucket of your own                                                                                           | A database of your own                                                                                                     |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| what says so on the line               | `--storage s3`, with `--bucket`, `--endpoint`, and `--region`                                                  | `--database libsql`, with `--database-url`                                                                                 |
| the secret                             | the storage key: an id and a secret                                                                            | the database token                                                                                                         |
| its questions                          | `Storage key id:`, then `Storage key secret (hidden):`                                                         | `Database token (hidden):`                                                                                                 |
| its variables, for a script            | `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET`                                                        | `POPLIN_DATABASE_TOKEN`                                                                                                    |
| its name on the Worker                 | `STORAGE_KEY`, beside the kept key and in the upload key's place: [The storage key](../../about/security.md#the-storage-key) | `DATABASE_TOKEN`, with the server's address beside it as a plain variable, `DATABASE`: [The database token](../../about/security.md#the-database-token) |
| the permission the install drops       | Workers R2 Storage: Edit; and R2 is not switched on in [step 1 of Install](../install.md#1-switch-on-zero-trust-and-r2) | D1: Edit                                                                                                                   |
| the row the run stops on               | `Bucket`                                                                                                       | `Database`; `Database steps` for the release                                                                               |
| a release that lacks the piece says    | `keeps its files in the bucket poplin makes alone`                                                             | `keeps its records in the database poplin makes alone`                                                                     |
| its remedy, where the newest lacks it too | `a bucket of your own needs a newer release`                                                                | `a database of your own needs a newer release`                                                                             |
| what an earlier install may have left  | a folder that holds files                                                                                      | a database that holds records                                                                                              |
| the removal's row                      | `Bucket`, and the folders to remove                                                                            | `Database`, and what to drop                                                                                               |

The account token's form the command prints has no row for the dropped permission: [The account token](../install.md#3-make-the-account-token) counts its rows under a domain, and [Without a domain](../without-a-domain.md#the-account-token) without one.

## The options and the secret

The piece's options belong to `poplin install` alone: a repair and a removal read the piece from the install, and take none of them. The other answers, the domain, the first user, and the account token, are given as [Every answer as an option](../options.md) has them.

The secret is never an option: a question, or a variable.

| Who runs the command | The secret is given                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| a person             | at its questions. What you type at a hidden one is not shown, and nothing keeps it on this machine           |
| a script or a CI job | in its variables, which the secret store of the CI sets                                                      |

**Do not type an `export` line with the secret into a terminal.** The shell may keep every line you type in its history, and the secret with it. The variables are for a program that nobody types into.

The secret goes onto the Worker as an encrypted secret, under the name the table above gives, and nowhere else: not this machine, not the database, not a backup, not an export.

## The look, the release, then the probe

Before anything lasting is made, the piece you gave is checked three times, in this order. With both pieces, [the database comes before the bucket](#with-both) each time.

| In order    | What it does to the piece                                                                                                                                                                                                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| the look    | reads it: a walk of the bucket's folder where it holds anything, which [A folder that holds files](bucket.md#a-folder-that-holds-files) has; the database's tables, and one write it rolls back                                                                                                                          |
| the release | is held to it: the Worker's code must serve the piece you bring, each piece checked only where it is yours, and keep a database at the schema this poplin brings yours to                                                                                                                                               |
| the probe   | writes to it: the bucket, three signed writes, a wrong hash, a right one, and the right one again, none on a dry run, which [Straight to the bucket, or through the install](bucket.md#straight-to-the-bucket-or-through-the-install) has; the database, the read and the rolled-back write again, on a dry run too, which [Before anything is made](database.md#before-anything-is-made) has |

A release the Worker's code cannot run stops the run `blocked`, on `Bucket` or on `Database steps`, with your bucket or your host and why; nothing lasting was changed. A probe the piece fails stops it `failed`, on `Bucket` or on `Database`, with why. [Straight to the bucket, or through the install](bucket.md#straight-to-the-bucket-or-through-the-install) has what the bucket's probe cleans up, and may leave.

The release is the newest the website lists on a new install. On a run that goes on from a Worker an earlier run left, it is the release that Worker states in its own variable, `RELEASE`, which the run reads as the look read it: from the website's list, and from that release's own manifest, which the website's digest vouches for.

| The Worker would run                                                                         | The install says, after your bucket or your host                                                                                                                                                                                | Do                                                                                                   |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| the newest release, whose Worker lacks the piece: a poplin ahead of the website               | `the newest release 0.1.5 keeps its files in the bucket poplin makes alone: a bucket of your own needs a newer release`, or the database's words and remedy from [the table above](#the-two-side-by-side)                                   | wait for the release that serves the bucket, or reads the database, then run `npx poplin@latest install cloudflare` with your line |
| the newest release, at another schema than this poplin's, with a database of your own         | `this CLI keeps a database at schema 2, and the newest release 0.1.5 keeps a database at schema 3: run the install with the poplin of that release`                                                                             | `npx poplin@0.1.5 install cloudflare`, with your line's options                                      |
| the standing Worker's release, at another schema than this poplin's                           | the same words, with `the standing Worker's release` and its version                                                                                                                                                            | the install with that release's poplin, the same way                                                 |
| the standing Worker's release, whose Worker lacks the piece, which the website does not list, or whose manifest is not the one the website published; or a Worker that states no release | `the standing Worker's release 0.1.5` and the piece's words, `the standing Worker's release 0.1.5 is one the website does not list`, `the standing Worker's release 0.1.5 has a manifest that is not the one the website published`, or `the standing Worker states no release, so what its code keeps is unknown`, then the way past it: `remove the Worker at Cloudflare, then run the install again`; with a database of your own, where the newest release keeps a database at another schema than this poplin's, `remove the Worker at Cloudflare, then run the install with the poplin of release` and its version; where the newest release lacks the piece too, the piece's remedy, `a bucket of your own needs a newer release` or `a database of your own needs a newer release`; and where it lacks the other piece of yours, `the newest release`, that piece's words, and its remedy | as the words say. `needs a newer release`: keep the Worker as it stands until a release serves the bucket, and reads the database, whichever you have; then, since the install never replaces a standing Worker's code, remove `poplin` on the account's Workers page and run `npx poplin@latest install cloudflare` with your line. `remove the Worker`: remove `poplin` on that page, then run the same line, or the line with the poplin of the release named |
| the standing Worker's release, whose manifest this poplin does not read                       | `the standing Worker's release 0.4.0 has a manifest this poplin does not read: run the install with the poplin of that release`                                                                                                 | `npx poplin@0.4.0 install cloudflare`, with your line's options                                      |
| the standing Worker's release, whose page at the website gives no answer                      | nothing: the run ends as it does when the website gives no answer for the newest release, `Cloudflare or the project website gave no valid response`                                                                            | run the same line again in a minute                                                                  |

The versions and the schemas stand in for yours.

## What an earlier install left

A folder that holds files, or a database that holds an earlier install's records, is taken only on your word. In a terminal the install asks, as it asks for a kept bucket or database in [Keep the data](../../upkeep/remove.md#keep-the-data); `--adopt` on the line says yes ahead of it, and a run that asks nothing, a dry run among them, stops without it.

What uninstall leaves is such a leftover: a new install over it asks the same question, or takes `--adopt`. [A folder that holds files](bucket.md#a-folder-that-holds-files) has what a folder may hold and what the install writes beside it; [A database that holds records](database.md#a-database-that-holds-records) has what counts as an earlier install's records, and what each schema does.

## With both

- **One line:** the options of both go on the same line, and each secret at its questions or in its variables.
- **The database first:** the look, the release, and the probe each take the database before the bucket; a release that lacks both stops on the database's row.
- **The account token's form** loses both rows, as the paragraph under the table above says.
- **The 50 calls are one pool.** Every database batch and every call to the bucket is one of the 50 calls to another service the free plan allows a request or a run; poplin's line is 40 of them. A request keeps 10 for the database and 30 for the bucket; a run shares the 40 as it goes. [Limits](../../upkeep/cost/limits.md#cloudflares-limit-and-poplins-own) has the lines.
- **Uninstall reads your database before anything goes,** for the install's folders in your bucket, with the token: [With a bucket or a database of your own](../../upkeep/remove.md#with-a-bucket-or-a-database-of-your-own) has its question, and both rows.

## Afterwards

| To                                                                | Run                                                                                                                                                                                                                                                                       | Page                                                                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| give the install a new key or token                               | `npx poplin doctor --repair`, with the secret's variables set for that run: it proves the new one on the piece first, as the probe does at install, and only then replaces the Worker's. Without the variables a repair leaves the key alone, and asks for the token, reads the records with it, and writes it nowhere. `poplin install` never changes either | [The storage key](../../about/security.md#the-storage-key), [The database token](../../about/security.md#the-database-token) |
| update the install                                                | `npx poplin update`, or Update on the dashboard, as [Update](../../upkeep/update.md) has it. A release whose Worker lacks the piece is refused, `release_refused`, and the install runs what it ran; `npx poplin doctor --repair --update` refuses it on the Worker's row the same way | [With the kept key](../../upkeep/update.md#with-the-kept-key)                                                              |
| get back in when nobody can log in                                | `npx poplin doctor --repair`: it reads the piece from the install, and takes none of its options                                                                                                                                                                          | [I cannot log in](../../fix/cannot-log-in.md)                                                                              |
| take the install down                                             | `npx poplin uninstall cloudflare --domain example.com`: it removes the Worker, the login, and whichever of the bucket and the database the install made, and touches your piece not at all                                                                                                                                   | [With a bucket or a database of your own](../../upkeep/remove.md#with-a-bucket-or-a-database-of-your-own)                          |
| move the install between R2 and your bucket, or D1 and your database | no command does: back up, install anew with the other store, and import; R2 and your bucket both speak S3, so a tool such as rclone copies the files, and a copy of the files alone makes no site                                                                                                                | [Move an install](../../upkeep/back-up.md#move-an-install)                                                                 |
