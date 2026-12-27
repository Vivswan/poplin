---
title: Every answer as an option
order: 22
---

# Every answer as an option

The page has three parts:

- **Every answer as an option:** the first table, a row for each answer of [step 2 of Install](install.md#2-run-the-command). The storage key and the database token have variables alone.
- **The options of a run:** where an option may stand, the options no answer has, and the `next` a run names.
- **[The exit codes](#exit-codes)**, and **[the commands of the install](#the-commands-of-the-install)**.

Each answer in the table of [step 2 of Install](install.md#2-run-the-command) has an option and a variable, but the storage key and the database token, which have their variables alone, so a run can ask nothing. An agent and a script run it this way.

An option may stand anywhere on the line, before the provider's name too. `--help` or `--version` as a word of its own, where a value is expected, is the help or the version; written into an option with an equals sign, it is a missing value.

The question about the browser has neither: a run that is given the token does not ask it.

| Answer                   | Option                                 | Variable                             |
| ------------------------ | -------------------------------------- | ------------------------------------ |
| under a domain           | `--domain example.com`                 | `POPLIN_DOMAIN`                      |
| without a domain         | `--no-domain`                          | `POPLIN_DOMAIN` set to the word none |
| the first user           | `--user you@example.com`               | `POPLIN_USER`                        |
| the account token, for a script alone | `--token-stdin` reads it from standard input | `POPLIN_INSTALL_TOKEN` |
| the account, when the token shows more than one | `--account` and the account's id | `POPLIN_ACCOUNT`    |
| the name of the account's subdomain, on an account that has none | `--subdomain your-name` | `POPLIN_SUBDOMAIN` |
| the sites' files in a bucket of your own | `--storage s3`, with `--bucket`, `--endpoint`, and `--region`; `--addressing` and `--prefix` where the defaults do not fit | `POPLIN_STORAGE`, `POPLIN_BUCKET`, `POPLIN_ENDPOINT`, `POPLIN_REGION`, `POPLIN_ADDRESSING`, `POPLIN_PREFIX`: [With your own bucket](your-own/bucket.md#the-command) |
| the key to that bucket, for a script alone | none                               | `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET` |
| the records in a database of your own | `--database libsql`, with `--database-url` and the server's address | `POPLIN_DATABASE` and `POPLIN_DATABASE_URL`: [With your own database](your-own/database.md#the-command) |
| the token to that database, for a script alone | none                        | `POPLIN_DATABASE_TOKEN`                                  |

No option carries the token itself, and none the storage key or the database token, which are questions or variables alone: [The two, side by side](your-own/README.md#the-two-side-by-side) names them.

| Who runs the command | The token is given                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------- |
| a person             | at the question `Account token (hidden):`. What you paste is not shown, and nothing keeps it |
| a script or a CI job | in the variable `POPLIN_INSTALL_TOKEN`, which the secret store of the CI sets; or on standard input, with `--token-stdin` |

**Do not type an `export` line with the token into a terminal.** The shell keeps every line you type in its history, and the token with it. The variable is for a program that nobody types into.

A script's line names every answer but the token, the storage key, and the database token, which it sets in their variables, and adds `--yes`:

```sh
npx poplin install cloudflare --no-domain --user you@example.com --yes
```

On an account that has no `workers.dev` subdomain yet, the line needs its name too. Without it the run stops before any change, and names the option:

```sh
npx poplin install cloudflare --no-domain --subdomain your-name --user you@example.com --yes
```

An account that has a subdomain keeps it: leave the option out there.

| Option        | Does                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------- |
| `--yes`       | asks nothing. A missing answer stops the run before any change, and is named             |
| `--json`      | prints one JSON value, and nothing else on standard output                               |
| `--adopt`     | uses a bucket or a database named like poplin's that no install holds, with what it holds. Where the database holds users, they log in, and [`--user` is not used](../upkeep/remove.md#keep-the-data). With a bucket of your own, also [a folder that holds files](your-own/bucket.md#a-folder-that-holds-files); with a database of your own, also [one that holds an earlier install's records](your-own/database.md#a-database-that-holds-records) |
| `--log-in`    | logs this machine in when the install is made; `--no-log-in` does not, and does not ask |
| `--no-wait`   | does not wait for the new install to answer                                              |

A run that asks nothing logs no machine in unless `--log-in` says so. Once the install is made, it prints the login line instead. A run that kept the users of a database and did not use the email of `--user` logs no machine in. It ends with the line that lets that email in, also where its address does not answer yet.

With `--json`, the value of a run, and of a run that stopped, names what to run next in `next`: a `step`, and its `command`. A run without `--json` names the same command in its last lines. After an install that could not be read, that line adds `--dry-run`.

`next` names a command of poplin alone. The line `npx skills add Vivswan/poplin` is in no value: it asks a question, and is for the person at the terminal.

| The `command` holds                                    | When                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------- |
| the place: `--domain example.com`, or `--no-domain`    | the run knew it: from your line, the variable, or your answer         |
| `--dry-run`, and a removal's `--keep-data`             | `next` names the same command again, after a stop or a run not ready  |
| `--add-user` and an email                              | an install kept its users and did not use `--user`; or a repair given it has something to mend yet |
| a repair's `--update`                                  | the repair's own line had it; or a repair stopped at an install that is behind, with records only an update brings to this poplin |
| no token, no login, no proof, no `--adopt` | always: these are yours to add                          |
| `--account`, and `--subdomain` on an install | where your line gave them: the command repeats each selector the line gave, never one the environment chose |

So a repair it names runs as written where nothing can be asked, with the token in `POPLIN_INSTALL_TOKEN`. On an install with a database of your own it needs that database's token in `POPLIN_DATABASE_TOKEN` too: every run proves it, and a run without `--dry-run` writes it to the Worker; without the variable the run stops before any row: [I cannot log in](../fix/cannot-log-in.md#when-it-stops) has the line.

On Windows, an email with a character that cmd.exe or PowerShell gives a meaning, such as `&` or `'`, is left out of the `command`. `next.add` is then `--add-user <email>`, and an install that prints the line says under it to add the email yourself.

A stop keeps the place, the selectors, and the storage and database options the line or the environment gave and the command read so far, and names no place only where none valid was read yet: a line written wrong before its place, or a command that stopped or failed with no word for it.

Every next install, repair, or removal command with a resolved place carries the place, from the line or the environment, and the selectors the line gave, `--account`, and `--subdomain` on an install, never one the environment chose: a retry never lands in the environment's account.

An install's command writes every storage option out, `--storage r2`, or the six of a bucket of your own with the defaults in place, `--addressing path --prefix poplin/`, where the bucket's description was complete; a refused description keeps the fields it accepted, with no defaults filled in. It writes the database out the same way: `--database d1`, or `--database libsql --database-url` and the address.

A login line carries `--server` alone. A stop before a valid place was read carries no place, with the selectors, storage, and database read so far kept; the shorthand `rerun this command` prints none: run your line as it was. A stop before the provider is read names it as `<provider>` where the package carries several; the published package carries one, and names it.

`other_place` is the exception: an install was begun for another place than your line named, or with its files or its records elsewhere, and its sentence gives the whole line to pass, which `next.command` carries too, and a `Fix:` line prints that command, `--dry-run` kept.

The sentence ends `Pass --domain example.com --storage r2 --database d1.` with R2 and D1; `Pass` and the six storage options with a bucket of your own; `--database libsql --database-url` and the address with a database of your own.

A repair that found an install started for another place names the install with the whole line of that place: its option, its storage options, and its database options.

| `next.step` | Run next                                                                    |
| ----------- | --------------------------------------------------------------------------- |
| `install`   | the install, as `command` writes it, with the login added                   |
| `repair`    | the repair, as `command` writes it: the newest poplin's where it says `npx poplin@latest` |
| `login`     | `npx poplin login`, with `--server` and the install's URL                   |
| `uninstall` | the removal, as `command` writes it, with its proof added: a removal's dry run, one that left a kind, or one whose token could not look for a kind |
| `none`      | nothing                                                                     |

`npx poplin install --help` lists the options, and `npx poplin install cloudflare --help` the permissions. The run shows the way to the token form before its question for the token.

## Exit codes

| Exit code | Means                                                                              |
| --------- | ---------------------------------------------------------------------------------- |
| 0         | installed; or a dry run that is ready                                              |
| 1         | nothing was made, or not all of it; or a dry run that is not ready                 |
| 2         | the line is written wrong, or an answer is missing in a run that asks nothing      |
| 5         | Cloudflare or poplin's website gave no answer; or, with a bucket of your own, its folder could not be read, or holds a name poplin cannot read: [A folder that holds files](your-own/bucket.md#a-folder-that-holds-files); or, with a database of your own, it could not be read, holds a table or a view that is not poplin's, or took no write with the token: [Before anything is made](your-own/database.md#before-anything-is-made) |

## The commands of the install

| Example                                                              | Does                                              |
| -------------------------------------------------------------------- | ------------------------------------------------- |
| `poplin config`                                                      | shows every setting                               |
| `poplin config versions_kept`                                        | shows one setting                                 |
| `poplin config versions_kept 10`                                     | changes one setting                               |
| `poplin config versions_kept 10 --dry-run`                           | says what the setting would be, or why the install refuses it; changes nothing |
| `poplin doctor`                                                      | checks that the install answers, and prints its version beside this poplin's, as `install 0.1.0, CLI 0.1.0`; changes nothing |
| `poplin update`                                                      | starts an update of the install to the newest version; `--dry-run` says what it would do |
| `poplin update --to 0.2.0`                                           | takes that version in place of the newest: a lower one [goes back](../upkeep/update.md#go-back) |
| `poplin install cloudflare --domain example.com --user you@example.com` | makes a new install under a domain; `--no-domain` makes one without. Where an install is, it says so and changes nothing: [Install](install.md) |
| `poplin install cloudflare --no-domain --user you@example.com --dry-run` | lists what that would make, with the same options; changes nothing |
| `poplin doctor --repair`                                             | mends the install at Cloudflare, the way back in when nobody can log in; `--dry-run` lists what it would change: [I cannot log in](../fix/cannot-log-in.md) |
| `poplin doctor --repair --add-user new@example.com`                  | the same, and lets one more email log in          |
| `poplin uninstall cloudflare --domain example.com --dry-run`         | lists what a removal would remove; changes nothing |
| `poplin uninstall cloudflare --no-domain`                            | removes the install, after you type its host; `--keep-data` leaves the sites' files and the database: [Remove](../upkeep/remove.md)    |
| `poplin help rollback`                                               | shows the help of one command                     |
| `poplin --full-help`                                                 | shows the help of every command on one page       |

`poplin update` works on an install that holds its key: [Update the install](../upkeep/update.md#with-the-kept-key) shows what it does. An install that holds none answers `no_key`, and updates as [Update the install](../upkeep/update.md#update-the-install) says.

`poplin install`, `poplin doctor --repair`, and `poplin uninstall` work at Cloudflare and need no login of poplin. Each asks for an account token, without showing it; a script gives it in `POPLIN_INSTALL_TOKEN`. `poplin doctor` without `--repair` works with this machine's login, and only reads.

Every command that talks to the install also takes `--json`, for the answer as JSON, and `--server`, to name the install. The three that work at Cloudflare take `--json` and no `--server`.
