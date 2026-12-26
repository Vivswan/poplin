---
title: When the install stops
order: 10
---

# When the install stops

Each line `npx poplin install cloudflare` can stop at, and what to do next; the steps themselves are in [Install](../start/install.md). An install [without a domain](../start/without-a-domain.md) stops the same way, but for the lines about a domain.

```text
stopped before any change    a line says "Nothing changed", or "Missing" and an answer: fix the cause, run the same command again
stopped part way             rows say blocked, failed, or skipped: what is made stays, and every piece reads before it writes
```

## Before any change

| The command says                                                       | Means                                                           | Do                                                                    |
| ---------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `The input is not a Cloudflare account token`                          | what you pasted is not a whole token                            | paste the whole text of the token                                     |
| `Cloudflare refused the account token, or it can access no account.`   | Cloudflare does not take the token, or it reaches no account    | paste the whole text; check the token's Account Resources             |
| `The account token can access no active zone for example.com.`         | the domain is mistyped, not Active, or not the token's zone     | correct the domain, or edit the token's Zone Resources                |
| `example.com is not a domain name`                                     | the answer holds more than a domain                             | type the domain alone                                                 |
| a domain, then `is too long`                                           | a domain of more than 52 characters cannot hold an install      | use a shorter domain, or install without one                          |
| `The input is not an email address`                                    | the email is mistyped                                           | type it again                                                         |
| `The account token can access several accounts`, and a list            | the token reaches several accounts                              | type the number of the one the install goes to                        |
| `R2 is not enabled for this account, or the account token cannot use it.` | R2 is off, or the token lacks Workers R2 Storage: Edit. With `--storage s3` the line does not come: R2 is not used | finish the R2 row of [step 1](../start/install.md#1-switch-on-zero-trust-and-r2); check the token's row Workers R2 Storage |
| `Access is not enabled for this account.`                              | Zero Trust is off: nobody could log in                          | answer no at `Continue anyway?`, pick the Free plan at the address it prints, then run again |
| a name, then `is not a workers.dev subdomain`; or `A workers.dev subdomain needs a name` | the name for the account's subdomain breaks its rule, or is empty | give a name by [its rule](../start/install.md#2-run-the-command) |
| a name, then `is taken. Choose another name.`                          | Cloudflare gives that subdomain to no account: another has it, or Cloudflare keeps it back | type another name. In a run that asks nothing, give another with `--subdomain` |
| `This account's workers.dev subdomain is too long for the login hostname` | without a domain: the account has a subdomain of more than 36 characters | install under a domain. Or change the subdomain at the address it prints: the `workers.dev` address of every other Worker of the account changes with it |
| a line that says `The account token lacks` and a name                  | the token lacks the permission of that name                  | add it to the token: [the table below](#add-a-permission-to-the-token) |
| `This account has a D1 database named poplin but no poplin Worker.` | an earlier install left its database, its bucket, or both      | answer yes at `Reuse these resources and their data?` to keep its sites; or delete it at the address it prints |
| `This account has a Worker named poplin that is not marked as poplin's` | the name the install needs is taken, or poplin's own Worker was uploaded a moment ago and Cloudflare does not show its marks yet | right after an install or an update: wait a minute, and run the line again. Else rename that Worker at the address it prints |
| `This account has a Worker named poplin that is marked as poplin's but lacks`, and a list | an install whose Worker lost a binding, as one deployed again by hand does | keep it. Put the bindings back on the Worker's Bindings page, then run the repair, or the install, again, as the sentence ends: the `Fix:` line under it prints the command, `npx poplin doctor --repair` with the install's place for a Worker that is set, `npx poplin install cloudflare` with its place, storage options, and database options for one never finished; keep the options printed there |
| `poplin 0.1.0 is already installed at https://poplin.example.com`      | an install is there, and nothing was changed                    | the line under it names what to run next: the login where the install `needs no repair`, and the repair where it `needs a repair`: [the second run](#the-second-run) |
| `The project website lists no release.`                                | poplin's website names no version to install: its list of releases is empty for the moment | run it again in a few minutes |
| `This release requires a newer CLI`                                    | the newest version needs a newer command                        | `npx poplin@latest install cloudflare`, with the place of your line, as the block's next command has it |
| `The release files failed validation.`                                 | the release's files are not the ones poplin's website names for that version | run it again; if it comes back, [report it](https://github.com/Vivswan/poplin/issues) |
| `Cloudflare gave no valid response.`                                   | no answer came, from Cloudflare or from poplin's website        | run it again in a minute                                              |
| `Missing` and its name                                                 | a run that asks nothing lacks an answer                         | give the option or the variable the line under it names               |
| `--storage takes r2 or s3`                                             | the value is neither                                            | write `--storage s3`, or leave the option out for R2                   |
| an option's or a variable's name, then `needs --storage s3`            | a bucket option or variable was given with R2                   | add `--storage s3`, or remove the option or unset the variable         |
| `--storage s3 needs`, then the missing ones of `--bucket <name>`, `--endpoint <url>`, and `--region <name>`, with their variables in brackets | one or more of the three is missing | give them: [With your own bucket](../start/your-own/bucket.md#the-command) |
| `--bucket takes a bucket name: 3 to 63 lowercase letters, digits, dots, and hyphens` | the name breaks that rule                         | type the bucket's name as your provider shows it                       |
| `--endpoint takes an origin, such as https://s3.us-east-1.amazonaws.com: a scheme and a host, with no path` | the address holds a path, more than one slash at its end, a login, or no scheme | give the origin alone: [Your provider](../start/your-own/bucket.md#your-provider) has each form |
| `--region takes a region name, such as us-east-1`                      | the region is empty, longer than 32 characters, or not a letter followed by letters, digits, and hyphens; case does not matter | the word your provider gives the bucket's region                       |
| `--addressing takes path or host`                                      | another word was given                                          | `path`, or `host`                                                      |
| `--prefix takes a folder name of letters, digits, dots, dashes, underscores, and slashes, of 512 bytes at most: the install writes only under it, so a shared bucket's other data stays apart` | the value is empty, longer than 512 bytes with the slash at its end, holds another character, or has a segment that is empty, `.`, or `..` | a folder name of those alone, `poplin` by default |
| `--endpoint names an IP address, which the Worker cannot reach: name the endpoint by its hostname` | the endpoint is an IP address             | the hostname your provider gives the endpoint                          |
| `--endpoint names this machine, which the Worker cannot reach: name the endpoint by a hostname the internet resolves` | the endpoint is a loopback or local address | a hostname the internet resolves; a server of yours needs one      |
| `--bucket`, `--endpoint`, and `--addressing`, then `make no address together` | the three cannot form one bucket address                        | check the bucket's name and the endpoint, and try the other addressing |
| the folder already holds objects, in the install's own words           | the folder under `--prefix` is not empty                        | with no records left behind, pick an empty folder with `--prefix`, or `--adopt`, to take the folder over; where the line says `rerun with --adopt to take the records and the folder together`, keep the folder and adopt both, so the database and its files stay one: [A folder that holds files](../start/your-own/bucket.md#a-folder-that-holds-files) |
| a name in the folder that poplin cannot read                           | the look walks a folder that holds anything, `--adopt` or not, and an object there has a name poplin cannot read, such as one with an empty segment, a leading slash, a `.` or `..` segment, or a control character; a resume names the object | on a fresh install with no records left behind, pick an empty folder with `--prefix`; with kept records, keep the folder, move the object, and adopt records and folder together. A resume cannot change its folder: move or delete that object, then run the same line again |
| `Unexpected argument`, a word, and `See:` with the command's help | a word the line cannot place, such as an extra operand; `--` ends the options, so a value option before it still wants its value and says `requires a value` | take it off, or give it as the option's value |
| an option's name, then `is an option of` and a provider | the option belongs to that provider, and the line named none or another; where it named none, a `Usage:` line under it names the provider and the option; the step is the command without it | name the provider, or take the option off |
| `Unknown option` and the word | this command does not take it: a `Fix:` follows where the command knows the remedy, another command's line or a variable to set; `Did you mean` for a close match; `See:` with the help otherwise, a lone number such as `-1` among it | the line it points to |
| an option's name, then `requires a value` | the value is missing, or spells one of the line's own options, a prefix written as the no-domain option included | give the value; one that starts with a dash and spells no option still reads, such as a prefix of -team/ |
| `Fix: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET, or answer the questions` | the key's id or secret was given as an option. For the secret the line adds `: a secret on the line lands in the shell's history` | give the key at the two questions, or in the two variables: no option carries it |
| `The input is empty`, or `The input holds a space or a character a key cannot`, at `Storage key id:` or `Storage key secret (hidden):` | the id or the secret was typed wrong | paste it whole, as your provider shows it |
| a key variable's name, then `holds a space or a character a key cannot` | `POPLIN_STORAGE_KEY_ID` or `POPLIN_STORAGE_KEY_SECRET` holds a character a key cannot | set it to the key as your provider shows it |
| `--database takes d1 or libsql`                                        | the value is neither                                            | write `--database libsql`, or leave the option out for D1              |
| `--database-url needs --database libsql`, or `POPLIN_DATABASE_URL needs --database libsql` | an address was given with D1                 | add `--database libsql`, or remove the option or unset the variable    |
| `--database libsql needs --database-url <url> (or POPLIN_DATABASE_URL)` | the address is missing                                          | give it: [With your own database](../start/your-own/database.md#the-command) |
| `--database-url takes an origin, such as https://my-database-example.turso.io: a scheme and a host, with no path` | the address holds a path, more than one slash at its end, a login, no scheme, or one that is neither `https` nor `libsql` | give the origin alone, as [Your provider](../start/your-own/database.md#your-provider) prints it |
| `--database-url takes an https address: the Worker sends the token with every request, and http would send it in clear` | the address begins with `http://` | the server's `https://` address; a server of yours needs one |
| `--database-url names an IP address, which the Worker cannot reach: name the server by its hostname` | the address is an IP address              | the hostname your provider gives the server                            |
| `--database-url names this machine, which the Worker cannot reach: name the server by a hostname the internet resolves` | the address is a loopback or local name | a hostname the internet resolves; a server of yours needs one |
| a host, then `holds an earlier install's records. Rerun with --adopt to take them as they are, or give the install an empty database.` | the database of your own holds poplin's tables from an earlier install | answer yes at the question, or add `--adopt`, to take them; or give an empty database: [A database that holds records](../start/your-own/database.md#a-database-that-holds-records) |
| a host, then `holds tables that are not poplin's: give the install an empty database` | the database holds a table poplin did not make, beside its own or alone | an empty database                                   |
| a host, then `could not be read:` and why                              | the server did not answer the look: `the server refused the token`, `no libSQL server answers at the address`, `no answer from the server`, or `the server gave no usable answer` | check the address and the token: [Before anything is made](../start/your-own/database.md#before-anything-is-made) |
| a host, a colon, and `the token can read the database but not write it` | the token reads alone, as a read-only token of Turso's or a sqld's does | make a token with full access: [The token](../start/your-own/database.md#the-token) |
| a host, a colon, and `the database took no write with the token`       | the database itself refused the install's scratch write: a database over its plan's quota, for one | your provider's page says why; then run the same line again |
| `Fix: set POPLIN_DATABASE_TOKEN, or answer the question: a secret on the line lands in the shell's history` | the token was given as an option | give the token at the question, or in the variable: no option carries it |
| `The input is empty`, or `The input holds a space or a character a token cannot`, at `Database token (hidden):` | the token was typed wrong      | paste it whole, as your provider shows it                              |
| `POPLIN_DATABASE_TOKEN holds a space or a character a token cannot`    | the variable holds a character a token cannot                   | set it to the token as your provider shows it                          |

## Part way

A row says what happened to one piece. [Step 4 of Install](../start/install.md#4-read-what-it-made) has every word a row starts with.

| A row                                                              | Means                                                   | Do                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------- |
| `skipped`, saying `needs` and a name                              | nothing is wrong: an optional permission is not on the token. An alert's row adds `or wait a day: the install creates it` where the install holds a working key | nothing; or add the permission, and go on as [the line under the rows](../start/install.md#4-read-what-it-made) says |
| `blocked`, saying `The account token lacks` and a name            | the token lacks the permission of that name             | add it to the token: [the table below](#add-a-permission-to-the-token) |
| `blocked`, saying `Access is off for the account`                  | Zero Trust is off, and the run went on without the login | pick the Free plan at the address under the rows, then [finish with the repair](#the-second-run) |
| `failed`, saying `refused with status` and a number                | Cloudflare refused that one call                        | run the command again                                             |
| `Cloudflare still holds the bucket name poplin-sites after a removal. Retrying in 15 s` | a bucket of that name was removed a moment ago, as an uninstall does, and Cloudflare still refuses the name to a new one | nothing: the command sends the call again every 15 seconds, 12 times at most, 3 minutes in all, and goes on. Ctrl-C cancels it |
| `failed` at `R2 bucket`, saying `refused with status 409 and codes 10073` | Cloudflare still held the name after those 3 minutes   | run the command again in a few minutes: it goes on from the bucket |
| `R2 bucket`, its name with `(in` a jurisdiction `)`, and `the Worker binds it in a jurisdiction this install cannot read` | the install goes on with a started Worker whose bucket binding names a jurisdiction Cloudflare's API does not list, so no bucket is made; a binding in a listed one, the EU for instance, is read and left where it is, and the row names it `(in eu)` | give the Worker a bucket binding in a listed jurisdiction, then run the command again |
| `R2 bucket`, its name, and `the Worker binds a bucket the account does not have` | the started Worker binds a bucket that is gone; the line ends `make it yourself, or bind SITES to the bucket poplin makes on the Worker's Bindings page, then rerun` | one of those two, then run the command again |
| `Cancelled`                                                            | you pressed Ctrl-C, during a call to Cloudflare or the bucket's probe too: the rows so far and the retry line are kept, and the probe's object is removed; a cleanup that fails names the object that may remain | run the same line again |
| `Database`, a host, and one of the look's sentences above: `holds an earlier install's records` after the host alone; the others after the host and a colon, and for a database that could not be read the why alone, without `could not be read:` | the run read the database of your own again before anything was made, and met what the look refuses: records written since the look among them | as the sentence says; nothing at Cloudflare was made |
| `Database steps`, a host, and `step`, a number, `failed and was rolled back` | one schema step failed on the database of your own; nothing of it was kept | run the same line again; if it comes back, [report it](https://github.com/Vivswan/poplin/issues) |
| `Database steps`, a host, and `its schema does not match this CLI, so no step ran` | the records are of a newer poplin than the command you ran | `npx poplin@latest install cloudflare`, with your line's options |
| `Database steps`, a host, and `the newest release`, `the standing Worker's release`, `the standing Worker states no release`, or `this CLI keeps a database at schema` | the Worker's code could not run on your database: a release of D1 alone, at another schema, or one the website does not vouch for; the look read the database, and nothing lasting was changed | what the words say after the last colon: [The look, the release, then the probe](../start/your-own/README.md#the-look-the-release-then-the-probe) has each |
| `Bucket`, your bucket, and `the newest release`, `the standing Worker's release`, or `the standing Worker states no release` | the Worker's code could not serve your bucket: a release of R2 alone, or one the website does not vouch for; the look read the bucket, and nothing lasting was changed | what the words say after the last colon: [The look, the release, then the probe](../start/your-own/README.md#the-look-the-release-then-the-probe) has each |
| `Database`, a host, and `its stored settings are not the ones this build reads` | the records are an older poplin's, whose settings this one does not read | bring them over with a backup and an import, as [Move an install](../upkeep/back-up.md#move-an-install) has it |
| `Database token`, `DATABASE_TOKEN:`, a host, and the server's fixed words | a repair's token was refused at its probe: [I cannot log in](cannot-log-in.md#when-it-stops) | as that page says |
| `failed`, saying `this account has no workers.dev subdomain` | Cloudflare refused that call because the account has no subdomain. poplin 0.1.2 printed `refused with status 403 and codes 10063` for it, at `Cron trigger` | the install: run its line again as `npx poplin@latest install cloudflare`, with the same `--domain` or `--no-domain`. It resumes, and makes the subdomain first, under the name you type or give with `--subdomain`. Another command: set a subdomain under Workers & Pages at Cloudflare, then run that command again |
| `failed`, with other words                                         | the row says why, such as a Worker of the name that is not poplin's | do what the row asks                                  |
| `Cloudflare asked to wait. Retrying in`, and seconds              | Cloudflare asked to wait: a busy answer, or a failure of its own worth a new try that names a readable wait; the bucket's name held after a removal is handled apart | nothing: the command waits as for a busy answer, up to 5 minutes a call, with no limit on the command; Ctrl-C ends the wait at once |
| `failed`, ending `Cloudflare asked to wait` or `no answer from Cloudflare` | Cloudflare was still busy after the command waited 5 minutes, or gave no answer; on a call Cloudflare gets once, the settings change, the logs' write, the release's upload, and the going back, which runs inside the Worker, an answer that names a wait is that call's answer, a busy one too, so the words can come with no five minutes passed; the token's creation alone waits out a busy answer, which comes before Cloudflare processes it | run the command again in a minute                                 |
| `skipped`, saying `not attempted`                                 | the run did not reach this piece                        | fix each `blocked` and `failed` row, then run the command again   |
| the address and `has not responded yet`, then `is installed, but its URL does not respond yet` | the install is made, and its new address does not answer yet | wait a few minutes, then log in: [step 5](../start/install.md#5-log-this-machine-in-and-check). If it still does not answer, run the repair the run printed: `npx poplin doctor --repair` with your `--domain` or `--no-domain`. Where the last line names a repair with `--add-user`, run that line |

## The second run

The last line of a run that left something undone names the command that goes on. It is one of three:

| The last line says                               | The install is                                        | Run, after the fix                                         |
| ------------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------- |
| `Next: rerun this command`, after `add the permission, then` where the token lacks one | not set yet: started, or not begun | the same `npx poplin install cloudflare` line, with the same `--domain` or `--no-domain`, and the selectors it had, `--account` and `--subdomain`, which the shorthand does not print: it goes on, and says `This account has an incomplete install. A run resumes it.` where one was started. The other place is refused |
| `Next: run npx poplin doctor --repair` and    your `--domain` or `--no-domain` | set: its address is written, and pieces are missing   | that line as it is written, with the same token. Where the line has `--add-user` and an email, keep both: [the install kept its users](../upkeep/remove.md#keep-the-data) |
| `Nothing changed. Fix the above, then rerun this command.` | as it was before the run: the run printed no row, and changed nothing | the same line, once the line above it no longer holds: [Before any change](#before-any-change) has each |

The first two go on from what stands: every piece reads before it writes. `poplin install` only makes a new install, so a second `install` on one that is set says `is already installed`, and changes nothing.

**A run that went on with Zero Trust switched off** is finished this way. Switch Zero Trust on first, then:

```sh
npx poplin doctor --repair
```

```text
poplin 0.1.0 is installed at https://poplin.example.com
created    Access application    poplin: poplin.example.com, *-p-poplin.example.com
created    Access policy         poplin logins
The repair is complete
Dashboard: https://poplin.example.com
The account token was not stored
```

The sample shows a few of the rows. [I cannot log in](cannot-log-in.md) has every line it can stop at.

The repair asks for the domain, or Enter for none, and for the token, as the install did. The line the install printed has `--domain` or `--no-domain` on it, and that repair asks for the token, after the question whether to open its form.

**A first user whose email was mistyped** gets no code, so nobody can log in. The repair lets the right email in:

```sh
npx poplin doctor --repair --add-user you@example.com
```

Then log in with it, and remove the mistyped one under Access, Users. [The row of the new user](cannot-log-in.md#the-row-of-the-new-user) has what each answer means.

## Add a permission to the token

Your tokens are listed at Cloudflare under My Profile, then API Tokens. Each token's row ends in a menu.

| You                         | Do, in the token's menu                                                           |
| --------------------------- | --------------------------------------------------------------------------------- |
| still have the token's text | choose Edit, add the permission, save. Paste the same text at the next run        |
| no longer have it           | choose Roll. Roll makes a new token text. Add the permission, and paste the new text |

A permission's name holds two of the form's three boxes. `Zone WAF: Edit` means Zone WAF in the second box and Edit in the third. The first box is in the table of [the empty form](#the-token-form-opens-empty), or of [the optional part](../dashboard/domain.md#optional-block-junk-traffic-and-crawlers).

## The token form opens empty

Press Create Token, then Create Custom Token. For each row below, press Add more and choose in its three boxes:

| First box | Second box                                            | Third box | For                                         |
| --------- | ----------------------------------------------------- | --------- | ------------------------------------------- |
| Account   | Workers Scripts                                       | Edit      | the Worker and its values                   |
| Account   | Workers R2 Storage                                    | Edit      | the bucket the install makes; left out with a bucket of your own |
| Account   | D1                                                    | Edit      | the database the install makes; left out with a database of your own |
| Account   | Access: Apps and Policies                             | Edit      | the login                                   |
| Account   | Access: Organizations, Identity Providers, and Groups | Edit      | your team's name, and the login methods |
| Account   | Account API Tokens                                    | Edit      | making the key poplin keeps                 |
| Zone      | Zone                                                  | Read      | finding your domain                         |
| Zone      | DNS                                                   | Edit      | the addresses                               |
| Zone      | Workers Routes                                        | Edit      | sending the addresses to the Worker         |
| Zone      | Zone Settings                                         | Read      | seeing whether the domain redirects already |

Then finish the form as in the table of [step 3](../start/install.md#3-make-the-account-token). [The two, side by side](../start/your-own/README.md#the-two-side-by-side) has the row each piece of your own leaves out.

**Without a domain**, add the Account rows alone and no Zone row: [Without a domain](../start/without-a-domain.md#the-account-token) counts them, and says how its form is finished.

## No code arrives

Cloudflare's login sends its code only to an email that is a login of the install. The first one is the email you gave the command. If that email was mistyped, or its mailbox is gone, [I cannot log in](cannot-log-in.md) has the way back in.

## The machine is not logged in

The login line is `npx poplin login`, with `--server` and your dashboard's URL: [step 5](../start/install.md#5-log-this-machine-in-and-check) shows it. A machine with no stored login needs the URL each time.

| You see                                                    | Means                                                | Do                                                        |
| ---------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| the terminal does not know `npx`                           | Node.js is not installed                             | run the LTS installer from nodejs.org, then open a new terminal |
| on Windows, `npx` answers that running scripts is disabled on this system | the terminal is PowerShell, which does not run the script that `npx` starts with | run the same line from Command Prompt: press the Windows key, type Command Prompt, press Enter |
| `node --version` prints a number below `v24`               | poplin runs on Node.js 24 or higher                  | run the LTS installer from nodejs.org                     |
| the browser cannot find the dashboard                      | a new address takes a few minutes                    | wait a few minutes and reload                             |
| the page says `That is not this login's code.`             | the code is not whole, or that login is not the one your terminal began | paste the whole code again; if the page still refuses it, press Deny, and run the login line again |
| `poplin doctor` says `publisher token`                     | the page was left at Publisher: this login reaches [the sites it published, and no settings](../dashboard/access.md#tokens) | on a machine of your own, run the login line again, and choose Admin |
| `The login was denied on the dashboard`                    | Deny was pressed; nothing was stored                  | run the login line again                                  |
| `The login expired before approval`               | the code expired before Approve; nothing was stored   | run the login line again                                  |
| `Not logged in`                                            | the login did not finish                             | run the login line again                                  |
| `The token is missing or expired`                                 | the login expired or was revoked: an admin login expires after 30 days unless another expiry was set for it                | `npx poplin login`, and approve it again                  |
| `Cannot reach the install`                                 | the URL is mistyped, or the network is down          | check the URL after `--server`                            |
| a line of `poplin doctor` that starts with `failed`        | that one read failed; the rest of the line says why  | fix what it names, then run `npx poplin doctor` again     |
| `failed  problems`, then kinds                             | something went wrong in the install today            | [Problems](problems.md#what-is-noted) has each kind |

Any other sentence is a refusal: [When poplin refuses](poplin-refuses.md) has each.
