---
title: I cannot log in
order: 5
---

# I cannot log in

What to do when nobody gets into the dashboard. One command mends the login from a terminal, and can let one more email in. It asks for no login of poplin: it works with the Cloudflare account the install is in.

```text
you have:   the Cloudflare account the install is in

you run:    one of two lines
            npx poplin doctor --repair                              -> the login page is missing or broken
            npx poplin doctor --repair --add-user new@example.com   -> your mailbox is gone, or your email was mistyped

you get:    the login mended, and with --add-user one more email that can log in
```

`new@example.com` stands for the email you want to log in with, and `example.com` for your own domain.

## First: which case is it

| You see                                                               | It is                                                   | Do                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------- |
| a command says `Not logged in`, or `The token is missing or expired`         | this machine's own login ran out. The dashboard still opens | `npx poplin login`: [The machine is not logged in](an-install-step-fails.md#the-machine-is-not-logged-in) |
| the browser asks for your email, and no code arrives                  | the email is no user of the install, or its mailbox is gone | [the steps](#the-steps), with `--add-user`. With a mailbox that still works, check the spelling and the spam folder first |
| the login page has no box for your email: it offers only `Sign in with: Cloudflare` | the Cloudflare account has no login method that mails a code, so only its own members get in | [the steps](#the-steps), without `--add-user`: the run makes the two login methods the page lacks |
| the browser shows no login page: `The login is not set up yet.`, or an error | the login page in front of the dashboard is missing or broken | [the steps](#the-steps), without `--add-user`                  |
| the install said `Until then nobody can log in` when it was made      | Zero Trust was off, so the login page was never made    | switch Zero Trust on, as [step 1 of Install](../start/install.md#1-switch-on-what-no-command-can) has it. Then [the steps](#the-steps) |

Another user of the install who still gets in can add your email on the dashboard instead: [Add a user](../dashboard/access.md#add-a-user).

## What you need

| Thing                    | Where it comes from                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| the Cloudflare account   | the one the install is in. You must be able to log in at `https://dash.cloudflare.com`                 |
| a terminal, and Node.js 24 | the start of [step 2 of Install](../start/install.md#2-run-the-command), up to `node --version`      |
| the kind of your install | your dashboard's address ends in `workers.dev`: no domain. Else it is `poplin.` and then your domain   |
| an account token         | the command shows the way to the form that makes one, and asks for it. A token you kept from the install works too |

An **account token** is a long password that lets a program change your Cloudflare account.

## The steps

1. **Run the line of your case.** One run does everything: it mends the login, then adds the email.

   | Your case                              | The line                                                |
   | -------------------------------------- | ------------------------------------------------------- |
   | the login page is missing or broken    | `npx poplin doctor --repair`                            |
   | your email gets no code                | `npx poplin doctor --repair --add-user new@example.com` |

   The first time, it asks whether it may download poplin: answer `y`. Then it asks three things:

   | It asks                                  | Answer                                                                   |
   | ---------------------------------------- | ------------------------------------------------------------------------ |
   | `Custom domain (Enter for workers.dev):` | the install's domain alone, with no `https://` and no `www`; or press Enter, for an install at `workers.dev` |
   | `Open the form in your browser?`         | press Enter, to open Cloudflare's token form. Or answer `n`              |
   | `Account token (hidden):`                | leave the terminal at this question, and make the token: the next step   |

   Before the last it prints what to do on the form, with the permissions the form's summary must show. The form's address stands above that, unless the terminal made a short link and the browser started. Without a domain:

   ```text
   Custom domain (Enter for workers.dev):
   Account token
   Cloudflare's token form opens with 5 of 5 permissions chosen.
   Open the form in your browser? Yes
   The form's address
   https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=...
   On the form
   1. Account Resources: Include > your account
   2. Continue to summary. It should read:
      Entire <your account> account
        Access: Apps and Policies: Edit
        Workers Scripts: Edit
        Access: Organizations, Identity Providers, and Groups: Edit
        D1: Edit
        API Tokens: Edit
   3. Create Token > copy the token

   --all-permissions adds alerts
   Account token (hidden):
   ```

   With `--domain example.com` or `--no-domain` on the line, the first question is not asked.

2. **Make the account token.** Open the form, in the browser the command started or by the address it printed, and do the steps it printed. The table of your kind shows them too: [under a domain](../start/install.md#3-make-the-account-token), or [without a domain](../start/without-a-domain.md#the-account-token).

   The form of a repair has one row fewer than that table's on an install with R2: a repair needs no Workers R2 Storage: Edit. With a bucket of your own the counts are the same. The form names the token "poplin install", and an older token of that name can stay.

3. **Paste the token at the question, and press Enter.** Its letters do not show. Nothing keeps it: not the command, and not your terminal's history.

4. **Read the rows.** This is a run with `--add-user` on an install under a domain, where the login page was missing. It is cut short where the dots are:

   ```text
   poplin 0.1.0 is installed at https://poplin.example.com
   unchanged  Worker                poplin, runs 0.1.0
   unchanged  DNS record            poplin.example.com
   ...
   unchanged  Login method          Cloudflare
   created    Login method          One-time PIN
   created    Login method          Passkeys
   created    Access application    poplin: poplin.example.com, *-p-poplin.example.com
   created    Access policy         poplin logins
   ...
   unchanged  Workflow              poplin-jobs
   created    User                  new@example.com
   The repair is complete
   Dashboard: https://poplin.example.com
   The account token was not stored
   ```

   Without a domain, the address ends in `workers.dev`, and rows named `Forwarder` stand in place of `DNS record` and `Worker route`. Where the login page was fine, its rows say `unchanged`.

5. **Open the dashboard and log in.** Cloudflare's login page asks for your email, and sends a code to its inbox. After a run with `--add-user`, type the email you gave it. The page also offers a passkey: save one after the first code, and it alone logs you in from then on.

## What the rows say

Every piece of the install has a row. Five matter here:

| Row                  | It is                                                         |
| -------------------- | ------------------------------------------------------------- |
| `Worker`             | the version the install runs, and which release is out where it is behind: a repair takes none. `updated` where the line had `--update`, and the repair [brought it to the newest release](../upkeep/update.md#a-release-the-install-cannot-take) |
| `Login method`       | how that page lets a user in, a row each: `Cloudflare`, for a member of the Cloudflare account; `One-time PIN`, a code Cloudflare mails; and `Passkeys`. They are the Cloudflare account's own: a run makes either of the last two where the account lacks it, and no uninstall removes them |
| `Access application` | Cloudflare's login page in front of your dashboard, which offers those three methods and no other |
| `Access policy`      | the list of emails that page lets in: the users of the install |
| `User`               | the email `--add-user` named                                  |

| A row starts with    | Means                                                                 |
| -------------------- | --------------------------------------------------------------------- |
| `unchanged`          | the piece was as it should be                                         |
| `created`, `updated` | the piece was missing or differed, and is mended                      |
| `skipped`            | an optional piece the token cannot reach: it stays as it is. Nothing is wrong. Saying `not attempted`, the run did not reach it |
| `blocked`            | it cannot be mended until you act: [When it stops](#when-it-stops)    |
| `failed`             | Cloudflare refused the piece                                          |

| The last lines say                                    | Means                                         | Do                                                           |
| ----------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| `The repair is complete`                              | what was missing is made, the new user too    | log in                                                       |
| `The install needs no repair`                         | nothing was broken, and no user was added     | if no code arrives, run the line with `--add-user`           |
| `The run is incomplete:`, a count of rows, and `Next: rerun this command`, after `add the permission, then` where the token lacks one | a row says `blocked` or `failed` | [When it stops](#when-it-stops), then the same line again, with the `--account` it had: the shorthand prints no selector |

The login is mended to the users the install has stored. No site and no setting of yours is changed.

A repair takes no newer release, whatever `auto_update` says: where one is out, the row `Worker` says so. To take it in the same run, add `--update`: [Update](../upkeep/update.md#a-release-the-install-cannot-take).

**To look first**, add `--dry-run`: it lists the same rows as `would create` and `unchanged`, and changes nothing. Its last line starts `A run would` and counts what a run would create or update, or says `The install needs no repair`. It starts `A run would be incomplete` where a run would be stopped.

On an install with a bucket of your own, a dry run with `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET` set lists the bucket with the new key, which must list it, writes nothing, and prints `STORAGE_KEY: written once the bucket takes a write, a read, and a delete with the key`.

The run itself writes one object with the new key, checks it with a head request, and removes it, before it replaces the old one: [The storage key](../about/security.md#the-storage-key).

Where the run's probe meets an object poplin cannot read, it names it: move or delete that object, then run the same line again. A repair takes no `--prefix`: the folder is the install's.

## The row of the new user

| The row `User` says                                | Means                                                              | Do                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------- |
| `created`                                          | the email is a user now                                            | log in with it                                       |
| `unchanged`, ending `already a user`               | the email was a user before, and nothing was stored                | log in with it                                       |
| `blocked`, with a permission's name                | the token may not change who logs in, so nobody was added          | [the token it needs](#the-token-it-needs)            |
| `blocked`, ending in an address with `/api/whoami` | the install has never answered a request, so it has stored no users yet | open that address in your browser once, then run the line again |

The address with `/api/whoami` asks for no login. Your browser shows a short refusal there, and that is enough.

It adds one email and takes none away. Once you are in, in this order:

| Do                                         | Where                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| 1. remove the lost or mistyped email       | the dashboard, Access, Users: the menu at the end of that email's row, then Remove |
| 2. log your machines in again             | `npx poplin login`, with `--server` and your dashboard's URL: removing an email ends every login that email allowed     |
| 3. delete the account token, or keep it    | at Cloudflare, under My Profile, then API Tokens. Keep it where you keep passwords until step 1 is done |

The dashboard's Activity lists the new user as `Added a user:` and the email, by `doctor-repair@poplin.invalid`. No user of yours has that email: it marks a change made from a terminal.

## The token it needs

| The run                | Needs                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| under a domain         | 9 permissions, on the account and the domain: an install's 10 without Workers R2 Storage: Edit, or the 9 of an install with a bucket of your own |
| without a domain       | 5 permissions, on the account: an install's 6 without Workers R2 Storage: Edit, or the 5 of an install with a bucket of your own |
| `--add-user`, on both  | the same token. Of its permissions, Access: Apps and Policies: Edit is the one that lets a person in |

The form opens with every one of them chosen. A token you kept from the install has one permission more, and works too; one kept from an install with a bucket of your own has the same, since that install uses no R2. The optional permissions are not needed.

`npx poplin doctor --repair --help` lists the permissions of a repair's token. The run shows the way to the form before its question for the token.

**Why `--add-user` wants that one.** Whoever may change the login page at Cloudflare could let a person in there by hand. So the command first writes the list of emails at Cloudflare, with your token. The email is stored in the install only after Cloudflare took that write. A token that may only read adds nobody.

## When it stops

| It says                                                             | Means                                                   | Do                                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------- |
| `This account has no install. Nothing changed.`                     | the token is of an account with no install              | make the token in the account the install is in                 |
| `This install has no domain. Pass --no-domain.`                     | you named a domain, and the install has none            | run it again, and press Enter at the first question             |
| `This install is under example.com. Pass --domain example.com.`     | you named no domain, or another one          | run it again, and type that domain at the first question        |
| `This account has an incomplete install. Nothing changed.`          | the install was never set, so there is no login to mend | finish it with the whole line it prints: `npx poplin install cloudflare` with its place, its storage options, and `--account` where your line gave it |
| `This account has an incomplete install`, a place, and `Pass` with a line | the same, and it was begun for another place than you named | finish it with the line after `Fix:`: `npx poplin install cloudflare` with everything after `Pass`, the place and `--storage r2`, or the six storage options of a bucket of your own, and `--account` where your line gave it |
| `Cloudflare refused the account token for this install`             | the token does not reach the install's account, or its domain | on the token's form, choose that account, and that domain |
| a row `blocked`, saying `Access is off for the account`             | Zero Trust, the part of Cloudflare that holds the login page, is not switched on | pick the Free plan at the address under the rows, then run again |
| a row `blocked`, saying `The account token lacks` and a name        | the token lacks the permission of that name             | [add it to the token](an-install-step-fails.md#add-a-permission-to-the-token), then run again |
| `The install's database schema does not match this CLI.`            | the install is of another version of poplin than the command you ran | run the line it ends with: the newest poplin's repair, `npx poplin@latest doctor --repair`, with the `--domain` or `--no-domain` of the install. The line names a second way: the command of the install's own version |
| `The install runs`, a version, `and its database schema does not match this CLI` | the install is behind, and the command you ran is of a newer poplin than its records: a repair alone cannot read them | to mend only, run the first line it names: the poplin of the install's version, as `npx poplin@0.2.0 doctor --repair`. To take the newest release too, run the line it ends with: `npx poplin doctor --repair --update`. Both hold the `--domain` or `--no-domain` of the install, and the `--add-user` of your line where the terminal can hold its email |
| `The install runs`, a version, `newer than the latest release this CLI knows`, and an older one | the install is of a newer poplin than the command you ran; nothing is put back | run the line it ends with: `npx poplin@latest doctor --repair`, with the `--domain` or `--no-domain` of the install |
| `This CLI cannot deploy the latest release.` | you gave `--update`, and the install is behind a release that needs a newer poplin than the command you ran | run the line it ends with: `npx poplin@latest doctor --repair --update`, with the `--domain` or `--no-domain` of the install |
| `The install changed while it was read.`                            | something changed at Cloudflare during the run          | run it again                                                    |
| `Fix: set POPLIN_STORAGE_KEY_ID and POPLIN_STORAGE_KEY_SECRET together, for a new key` | on an install with a bucket of your own, the key's id or secret was given as an option. For the secret the line adds `: a secret on the line lands in the shell's history` | set both variables for that one run: [The storage key](../about/security.md#the-storage-key) |
| a variable's name, `is set and`, the other's, `is not` | one of `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET` is set without the other | set both for that one run, or neither |

A run that stopped changed only what its rows say. Run the same line again, and it goes on from what stands.

## From a script

A person gives the token at the question, where it is not shown. A script or a CI job cannot be asked, so it gives every answer as an option, and the token one of two ways:

| The token is given                      | Where it must come from                             |
| --------------------------------------- | --------------------------------------------------- |
| in the variable `POPLIN_INSTALL_TOKEN`  | the secret store of the CI, which sets the variable |
| on standard input, with `--token-stdin` | a program that writes the token and nothing else    |

```sh
npx poplin doctor --repair --domain example.com --add-user new@example.com --yes
npx poplin doctor --repair --no-domain --dry-run --json
```

Do not type an `export` line with the token into a terminal: the shell keeps the line, and the token in it, in its history. [Every answer as an option](../start/install.md#every-answer-as-an-option) has the variables.

| Exit code | Means                                                                         |
| --------- | ----------------------------------------------------------------------------- |
| 0         | nothing is left undone; or a dry run that says a run would leave nothing undone |
| 1         | something is left undone; or a dry run that says a run would be stopped       |
| 2         | the line is written wrong, or an answer is missing in a run that asks nothing |
| 5         | Cloudflare gave no answer                                                     |
