# Set up poplin with the user

Open this when the user asks you to set poplin up, or when you have no poplin tools and no login. It is the whole script: a first install from nothing, or connecting yourself to an install that exists.

**You act as the user, with their own login, and you ask before you change your own configuration.** The login is the one stored on this machine. You leave a stored login as it is.

Poplin publishes a static site (a folder, or one HTML file) to an install: the user's own copy of poplin, in their own Cloudflare account. Once you are set up, the user can ask you to put a page online and you hand back its address.

| Step | What happens                                          | Who does it                                         |
| ---- | ----------------------------------------------------- | --------------------------------------------------- |
| 1    | Say what is about to happen, and ask                  | you                                                 |
| 2    | Check what exists: Node.js, a stored login, an install | you                                                 |
| 3    | Make the install, when there is none                  | the user: in a browser, then two lines of one command in a terminal of their own: the dry run, and the run. You run both in a script alone |
| 4    | Log this machine in, when no login is stored          | you run it, or the user at the end of step 3; the user approves it in a browser |
| 5    | Add the MCP server to your own configuration          | you                                                 |
| 6    | Confirm that it works, and tell the user              | you                                                 |

The user's page, [With an agent](https://github.com/Vivswan/poplin/blob/main/docs/start/with-an-agent.md), counts the same steps. Its steps 3a to 3e are parts a to e of step 3 here: name a step to the user by that number, such as "step 3d".

`example.com` stands for the user's own domain, and `https://poplin.example.com` for the address of their dashboard, here and below. On an install without a domain the dashboard is at `https://poplin.your-name.workers.dev`, where `your-name` is a word of the user's account. The poplin repository and the place you read this page from are neither. `npx` may ask to download the `poplin` package the first time it runs: answer yes.

## 1. Say what is about to happen, and ask

Tell the user first, in a sentence or two, and wait for a yes before you go on.

Something like this, in your own words:

> Poplin lets me publish pages to your own Cloudflare account and give you a link. I will check what is set up, take you through making an install if you have none, and add poplin's tools to my own configuration. Shall I go ahead?

If the user says no, stop.

Your own tool may ask the user to approve each command you run, such as `node --version`. Say so with the question: those prompts are expected, and they are apart from this one yes.

A yes here covers the setup and nothing else. It is no permission to publish, share, or delete anything.

## 2. Check what exists

```sh
node --version
npx poplin whoami
```

The first line prints the version of Node.js, which must be 24 or higher. When it prints an error or a lower version, ask the user to run the LTS installer from <https://nodejs.org> and to tell you when it is done. Then run both lines again: do not install it yourself.

If the new Node.js is still not found, the terminal you run in is older than the install, and starting you again inside it changes nothing. Ask the user to restart you in a new terminal window, the way step 5 has it.

| `npx poplin whoami` prints                      | Means                      | Next                                             |
| ----------------------------------------------- | -------------------------- | ------------------------------------------------ |
| lines for `install`, `role`, `token`, `expires` | this machine is logged in | tell the user which install; go to step 5        |
| `Not logged in`                                 | there is no login          | ask the question below                           |
| `The token is missing or expired`                      | the stored login ran out    | tell the user, and ask whether to log in again   |
| `Cannot reach the install`                      | the address or the network | tell the user and stop until it is sorted        |
| any other sentence                              | a refusal                  | read its hint, then [`refusals.md`](refusals.md) |

A last line names where the login comes from: stored on this machine, or `POPLIN_SERVER` and `POPLIN_TOKEN` in the environment. Either is the user's own login, and you use it as it is.

If it is logged in to an install the user did not expect, say so and ask before you go on. Do not log out: the stored login is the user's to change. A login that ran out is replaced only on the user's yes, in step 4.

With no login, ask: "Do you already have a poplin install? If so, what is the address of its dashboard?" Do not guess an address, and do not search the machine for one.

| The user answers                         | Next   |
| ---------------------------------------- | ------ |
| an address, `https://poplin.example.com` | step 4 |
| no install yet                           | step 3 |

## 3. Make the install

One command makes the install: `npx poplin install cloudflare`. It looks for an install first, and where one is, it says so and changes nothing.

```text
a  ask four things         a domain or none; the email of the first user; R2, or a bucket of their own; D1, or a database of their own
b  the browser             the user switches on Zero Trust and R2, in the dashboard
c  the account token       the user makes it; it never passes through the chat, and nor does the key of a bucket of their own, nor the token of a database of their own
d  the dry run             reads everything, changes nothing, and says what blocks a run
e  the run                 makes the install, and prints the dashboard's URL
```

Before part a, ask what the user has. Say which of these is missing, and stop until they have it.

| The user needs                  | For                               |
| ------------------------------- | --------------------------------- |
| a Cloudflare account            | the Free plan is enough           |
| an email inbox they can read    | the login's code goes there       |
| a payment method on the account | part b asks for one               |

Say when the payment method can be charged, in the words of [What can cost money](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/cost/what-can-cost-money.md): R2 past what a month takes for free, a provider of their own by its own terms, or a plan the account's owner buys at Cloudflare. Poplin's caps bound what poplin itself stores and asks, and nothing else: they stop no bill of Cloudflare's.

### a. Ask four things

Ask which of the two kinds the user wants, and keep the answer. Fetch [Choose: a domain, or none](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#choose-a-domain-or-none) and show the user its table.

Before the user chooses, say its consequence aloud: without a domain, a page of one site can read the user's other sites of its kind, so only trusted pages belong there.

When the user asks which to take: a domain, if they have one at Cloudflare; without one otherwise, as that page's line Which to choose says. The kind is chosen once; to have the other kind later, the user backs up, installs anew, and imports: [moving the install](#when-the-user-asks-to-move-the-install).

Then ask for the email of the first user: one whose inbox the user can read. It goes after `--user`.

Then ask where the sites' files live: R2, or a bucket the user already owns. Fetch [Choose: R2, or a bucket of your own](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#choose-r2-or-a-bucket-of-your-own) and show the user its table; its step 1 is part b here.

Before the user chooses, say aloud what differs: with R2, `poplin uninstall` removes the bucket poplin made; with a bucket of their own, it leaves every file where it is.

The install's caps protect against a bill, at the same defaults, for what poplin stores and asks; what the provider keeps of its own, such as old versions it is told to keep, they do not cap: [What each provider bills](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/cost/what-can-cost-money.md#what-each-provider-bills).

When the user asks which to take: R2, unless they already keep data in a bucket, or a rule names where their files must live, as that page's line Which to choose says. The store is chosen once, like the kind.

[With your own bucket](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/bucket.md) has each provider's endpoint, region, and addressing, and the words for the key's rights. Send the user there for the bucket and the key, and ask them for the bucket's name, endpoint, and region; never for the key.

Three more options go on the line where they apply, as [The command](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/bucket.md#the-command) has them: `--addressing host` where the provider wants the bucket's name before the host, `--prefix` for another folder than `poplin`, and `--adopt` for a folder that already holds files, on the user's word.

Then ask where the install's records live: D1, or a libSQL database the user already has. Fetch [Choose: D1, or a database of your own](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#choose-d1-or-a-database-of-your-own) and show the user its table.

Before the user chooses, say aloud what differs: with D1, `poplin uninstall` removes the database poplin made; with a database of their own, it leaves the database as it is, the records with it.

The rows a day are not counted: Turso's page has the count, and on Turso the plan governs whether the install keeps answering: past the free plan's month the database takes no more until the month turns, and a paid plan can bill the overage instead, where that option is on; a server of their own counts nothing: [What each provider bills](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/cost/what-can-cost-money.md#what-each-provider-bills) and [What differs from an install with D1](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/database.md#what-differs-from-an-install-with-d1).

When the user asks which to take: D1, unless they already keep data at Turso or on a libSQL server, or a rule names where their records must live, as that page's line Which to choose says. The store is chosen once, like the kind.

[With your own database](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/database.md) has each provider's address and token, and what the look refuses. Send the user there for the database and the token. Ask them for the address; never for the token.

### b. The browser: what poplin's command does not switch on

Ask the user to open <https://dash.cloudflare.com> and log in. Fetch [step 1 of Install](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#1-switch-on-zero-trust-and-r2) and show the user its table of two rows; the step has the team name and the payment method, and says the account's subdomain is no step of theirs: the command asks for its name, at part d's question.

With a bucket of their own, the R2 row is not needed: [The two, side by side](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/README.md#the-two-side-by-side) names the permission it drops.

The dry run of part d tells you when one is still off, and when the account needs a name for its subdomain.

### c. The account token, the storage key, and the database token

**Never take the account token in the chat.** It changes the user's Cloudflare account. The user gives it to the command, which sends it to Cloudflare and stores it nowhere.

After the install, three things take a token again: the Domain screen's Repair, and its Check where the install holds no key; `npx poplin doctor --repair`; and `npx poplin uninstall cloudflare`: [step 4 of Install](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#4-read-what-it-made). Send the user to no other page with it.

If the user pastes it to you all the same, do not repeat it. Ask them to open My Profile, then API Tokens, at Cloudflare, to choose Roll in that token's menu, and to use the new text.

| You run                                     | The token reaches the command                                  | Parts d and e are run by |
| ------------------------------------------- | -------------------------------------------------------------- | ------------------------ |
| on the user's machine, in a chat           | at its question `Account token (hidden):`, typed by the user | the user, in a terminal of their own |
| in a script or a CI job, with nobody to ask | in `POPLIN_INSTALL_TOKEN`, which the job's secret store set    | you                      |

Never ask the user to set that variable for you: [Every answer as an option](https://github.com/Vivswan/poplin/blob/main/docs/start/options.md) says why. The first run of part d tells you which row you are in.

**The storage key of a bucket of their own, and the token of a database of their own, follow the same rule: never in the chat.** The command asks for each at its questions, or a script sets its variables, `POPLIN_STORAGE_KEY_ID` and `POPLIN_STORAGE_KEY_SECRET` for the key and `POPLIN_DATABASE_TOKEN` for the token, and keeps neither on the machine: [The two, side by side](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/README.md#the-two-side-by-side) names the questions.

Never ask the user to set those for you either. If the user pastes one to you all the same, do not repeat it: ask them to make a new key and remove the old one, or to revoke the token and make a new one. At Turso the revocation takes every token of the database, so it comes first.

The key is an id and a secret, with no place for a session token: [The key](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/bucket.md#the-key). The token must write: [The token](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/database.md#the-token). A new key or token goes in by a repair: [The storage key](https://github.com/Vivswan/poplin/blob/main/docs/about/security.md#the-storage-key) and [The database token](https://github.com/Vivswan/poplin/blob/main/docs/about/security.md#the-database-token) have the run.

The run the user starts in a terminal of their own shows the way to Cloudflare's token form, before its question for the token. It asks `Open the form in your browser?`.

Then it prints the form's address, unless the browser started and the terminal made a short link. It lists the steps on the form either way.

This prints the permissions the token needs, and no link:

```sh
npx poplin install cloudflare --help
```

The form opens with every permission chosen. Fetch [step 3 of Install](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#3-make-the-account-token) and show the user its table of the form: the form the command printed is the one, and parts d and e both ask for the token, so the page stays open until the install is made.

Without a domain: no Zone Resources row, one group in the summary, and six rows, five with a bucket or a database of their own, four with both: [The account token](https://github.com/Vivswan/poplin/blob/main/docs/start/without-a-domain.md#the-account-token).

The optional permissions are no part of that form. With `--all-permissions` on the line, the command lists each as one more step, `Add more`. If the form opens empty, the [install guide](https://github.com/Vivswan/poplin/blob/main/docs/fix/an-install-step-fails.md#the-token-form-opens-empty) has the rows to add by hand.

### d. The dry run

Run it with the user's answers. It changes nothing.

```sh
npx poplin install cloudflare --domain example.com --user you@example.com --dry-run --json
```

Without a domain, `--no-domain` stands in place of `--domain example.com`. With a bucket of their own, the line carries the storage options of part a too, and with a database of their own its database options; with no key or no database token in your environment it ends with `missing_answer`, as it does with no token, and the user runs parts d and e.

`--json` stops no question: the command asks where its input and its error output are both a terminal. If yours are, add `--yes`, which asks nothing. With no token, no storage key for a bucket of their own, or no database token for a database of their own, in your environment the line then ends at once with `missing_answer`.

It prints one JSON value:

```json
{ "ok": true, "run": "dry-run", "ready": true, "address": "https://poplin.example.com",
  "rows": [{ "object": "R2 bucket", "will": "make", "detail": "poplin-sites" }],
  "blocked": [], "steps": [],
  "next": { "step": "install", "command": "npx poplin install cloudflare --domain example.com --storage r2 --database d1" } }
```

Every value of a run of this command, of the repair, and of the removal names what to run next in `next`, and so does a run that stopped.

For an install, a repair, or a removal with a resolved place, its `command` holds that place, `--domain example.com` or `--no-domain`, from your line or the environment, `POPLIN_DOMAIN`, the storage variables, and the database variables among it.

It holds each selector your line gave, `--account`, and `--subdomain` on an install, and on an install every storage option written out: `--storage r2`, or the six of a bucket of their own with the defaults in place, `--addressing path --prefix poplin/`, where the description was complete; a refused one keeps the fields it accepted.

The database is written out the same way: `--database d1`, or `--database libsql --database-url` and the address.

A repair named next also holds `--update`, where your line had it or the stop needs it, and your `--add-user` after a run that reached its rows. The `command` holds no other answer your line gave, such as `--user` or a consent.

| `command` names | It runs as written, with the token in your environment | Add                                   |
| --------------- | ------------------------------------------------------ | ------------------------------------- |
| the repair      | yes; on an install with a database of their own, with `POPLIN_DATABASE_TOKEN` set for the run too | `--json`, to read its value           |
| the install     | once it has the login                                  | `--user`, `--yes`, and `--json`. The place, `--account`, `--subdomain`, and the storage and database options your dry run's line gave are already in it |
| the removal     | never by you: the user runs it                         | nothing                               |

A stop keeps the resolved place, the selectors, and the storage and database options read so far, a `usage` and a provider question's `missing_answer` among them; only a stop before a valid place was read names none, with whatever selectors, storage, or database were read kept, as `stopped` and `crashed` may.

`other_place` is the exception: the install is at, or was begun for, another place than your line named, or an unfinished one's files or records go elsewhere than the line says, and its sentence gives what to pass after `Pass`; the terminal prints `Fix:` with the full command under it, and `command` carries that command.

For the install command that is the whole line: the place, the selectors the line gave, `--storage r2` or the six storage options of a bucket of their own, and `--database d1` or the two database options of a database of their own.

A `missing_answer` for the subdomain comes after the account was read, and keeps the place.

Where `next.step` is the command you just ran, its `command` keeps `--keep-data` of a removal, and `--dry-run` of a dry run that stopped or is not ready: leave both on the line.

A consent is never in `command`. Where a repair found kept data and no install, its sentence names `--adopt`: ask the user before you add it, since it uses the data with what it holds.

That command carries no `--storage` and no `--database`, since no Worker remains to say where the files and the records were. Its sentence says: pass the storage and database options the install had, none for poplin's own, and clear any such variable left in the environment. The token goes on no line: the user gives it at the hidden question, or the job's secret store sets its variable.

Where a repair found an install started for another place, `command` holds that place's option: use it in place of yours.

The same consent covers a folder or records of the user's own: [What an earlier install left](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/README.md#what-an-earlier-install-left).

| `next.step` | Run next                                                        |
| ----------- | --------------------------------------------------------------- |
| `install`   | the line of part e                                              |
| `repair`    | the repair of part f, as `command` writes it                    |
| `login`     | step 4, with the URL in `command`                               |
| `uninstall` | a removal's own line again: the user's to run                   |
| `none`      | nothing                                                         |

| The value says                                         | Exit code | Means                                          | Next                                                  |
| ------------------------------------------------------ | --------- | ---------------------------------------------- | ----------------------------------------------------- |
| `missing_answer`, and its list holds the word token, the words storage_key or storage_key_secret, or the word database_token | 2 | your environment holds no token, no key for a bucket of their own, or no token for a database of their own | the user runs parts d and e: see below |
| `missing_answer`, and its list holds the word subdomain | 2        | the account has no `workers.dev` subdomain yet: the install makes it, and needs its name | ask the user for a name, as below; then add `--subdomain` and the name to this line: its ready `next.command` carries it into part e |
| `ready` is true                                        | 0         | no read found anything that blocks a run       | part e                                                |
| `ready` is false, and `blocked` has entries            | 1         | the user must act first                        | the table of blocks below, then this part again       |
| `ready` is false, `blocked` is empty, and no `problem` | 1         | a row says failed, and why                     | do what the row asks; a call Cloudflare refused or did not answer: run the same line again: [Part way](https://github.com/Vivswan/poplin/blob/main/docs/fix/an-install-step-fails.md#part-way) has each row |
| `already_installed`                                    | 1         | the account holds an install; nothing changed  | keep the address under `found`. `next.step` is `login` for an install that is as it should be: step 4. It is `repair` for the rest: part f, as `next.command` writes it |
| `leftover`                                             | 1         | an earlier install left a bucket or a database; or the folder of the user's own bucket holds objects; or the user's own database holds an earlier install's records | ask the user whether to use it; if yes, add `--adopt` |
| any other `problem`                                    | 1, 2, 5   | a stop                                         | [`refusals.md`](refusals.md)                          |

**The name of the subdomain** is the user's to choose, by [the rule of step 2](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#2-run-the-command): letters, digits, and hyphens, with no hyphen first or last, and 36 characters at most. Ask them for it, and say first what it is for. An account that has a subdomain keeps it: its lines need no `--subdomain`.

| The install      | The name is                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| under a domain   | in no address of the install. Cloudflare runs no Worker on a timer in an account without one    |
| without a domain | the `your-name` of every address: `https://poplin.your-name.workers.dev`                        |

Each entry of `blocked` has the address to open, and says what blocks:

| It says         | Ask the user to                                                               |
| --------------- | ----------------------------------------------------------------------------- |
| `storage_off`   | finish the R2 row of part b, and check the token's row Workers R2 Storage; never with `--storage s3` |
| `login_off`     | finish the Zero Trust row of part b                                           |
| `right_lacking` | add the permission it names to the token: Edit in the token's menu, then save |
| `no_address`    | choose: without a domain, the account's own subdomain has more than 36 characters. Install under a domain, or change the subdomain under Workers & Pages, which changes the `workers.dev` address of every other Worker of the account |
| `no_release`    | wait: poplin's website names no version to install yet                        |
| `newer_release` | nothing: run `next.command`, which names `npx poplin@latest install cloudflare` with the place, the selectors, and the storage and database options |
| `bad_release`   | nothing: run the line again, and tell the user if it comes back               |

**When your environment holds no token**, the user runs the command in a terminal of their own, where you do not see the token. Give them this one line, with their answers in it:

```sh
npx poplin install cloudflare --domain example.com --user you@example.com --dry-run
```

Say how to open that terminal: a new window, beside the one you run in. Fetch [You run steps 3d and 3e](https://github.com/Vivswan/poplin/blob/main/docs/start/with-an-agent.md#you-run-steps-3d-and-3e) and show the user its lines for Mac, Windows, and Linux.

With a bucket of their own, it asks `Storage key id:` and `Storage key secret (hidden):` first, and with a database of their own `Database token (hidden):`, in this dry run and in the run of part e: [The two, side by side](https://github.com/Vivswan/poplin/blob/main/docs/start/your-own/README.md#the-two-side-by-side) has both. A key page the provider shows once stays open through both.

It asks `Open the form in your browser?`, where Enter hands the token form to the browser, and then `Account token (hidden):`. Where no browser starts, it prints the form's address.

The user pastes the token at `Account token (hidden):` and presses Enter: a row of small marks shows, never the letters. Ask them to copy you everything it printed: the token, a key's secret, and a database token are in no line; the key's id is, and is no secret.

On an account that has no subdomain yet, it then asks `workers.dev subdomain`, and says in brackets what the name is for. The user types the name they chose, in this dry run and in the run of part e.

**The token is asked for twice**, by this dry run and by the run of part e, and what the user copies for you takes its place on their clipboard: say so before the dry run. For part e they copy the token from Cloudflare's page again, or press Roll in its menu where the page is gone: [You run steps 3d and 3e](https://github.com/Vivswan/poplin/blob/main/docs/start/with-an-agent.md#you-run-steps-3d-and-3e) and [step 3 of Install](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#3-make-the-account-token).

Its last line says whether a run would go through; [the dry run](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#check-first-the-dry-run) has what each means, and its exit code:

| Its last line starts with   | Next                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `A run would`, and a count  | part e                                                                                |
| `A run would be incomplete` | not part e. Lines above it that say what to switch on, and where: the user acts on them first, then runs this dry run again. A row that says failed, and why, with nothing to switch on: do what the row asks; a call Cloudflare refused or did not answer: run this dry run again: [Part way](https://github.com/Vivswan/poplin/blob/main/docs/fix/an-install-step-fails.md#part-way) has the rows |
| anything else               | look the line up in the [install guide](https://github.com/Vivswan/poplin/blob/main/docs/fix/an-install-step-fails.md)           |

### e. The run

The same line, with `--yes` in place of `--dry-run`:

```sh
npx poplin install cloudflare --domain example.com --storage r2 --database d1 --user you@example.com --yes --json
```

| The value says                          | Exit code | Next                                                                   |
| --------------------------------------- | --------- | ---------------------------------------------------------------------- |
| a `problem`                             | 1, 2, 5   | a stop, with no rows: the table of part d, then [`refusals.md`](refusals.md) |
| `ok` is true                            | 0         | the install is made: keep `address`, the dashboard's, and go to step 4 |
| `ready` is true, and `answers` is false | 1         | the install is made, and its new address does not answer yet: wait a few minutes, then step 4. If it still does not answer: the repair of part f |
| `ready` is false, and no `problem`      | 1         | not all was made: tell the user each entry of `blocked`, each row that did not come to make, change, or leave, and each entry of `steps`. There may be no rows. Then part f, by the run's `next.step` |

Where `next.step` is `repair` and its `command` holds `--add-user`, the run kept a database's users and did not use `--user`. Tell the user who can log in, as the row `First user` names them: [Keep the data](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/remove.md#keep-the-data) has the rule. Run that `command` as it is written, in place of step 4 and of the repair of part f.

On Windows, `next.add` may be `--add-user <email>` instead: the email holds a character a Windows shell gives a meaning, so the `command` leaves it out. The user adds the option and the email to the line by hand.

A run that stopped is looked up in the [install guide](https://github.com/Vivswan/poplin/blob/main/docs/fix/an-install-step-fails.md#part-way), by the words of its rows.

**When the user runs it**, the line has no `--dry-run`, no `--yes`, and no `--json`. It asks for the token again: the user copies it from Cloudflare's page a second time, or rolls it, as part d has it. It prints a row for each thing it makes, then comes to its last question:

```text
poplin 0.1.0 is installed
Dashboard: https://poplin.example.com
The account token was not stored
Log this machine in now?
```

Tell the user to answer yes: that is the login of step 4, in their own terminal. Their browser opens Cloudflare's login, which sends a code to their email, and then the question `Approve this login?`. Tell them the two choices of Can change first, as step 4 has them. Then run the check of step 4.

After the login, the last lines of their run name `npx skills add Vivswan/poplin`, under `Next: give your agent poplin`. That line installs this skill for the agents the user picks at its question, so it is theirs to run, in their own terminal. Go on with the check of step 4 either way.

A run that kept a database's users and did not use the email of `--user` asks no such question: its last line is the repair with `--add-user`, as above, and the user runs that line.

The token is stored nowhere; the user keeps or deletes it: [step 4 of Install](https://github.com/Vivswan/poplin/blob/main/docs/start/install.md#4-read-what-it-made).

### f. When a run left something undone

The user first does what `blocked` and `steps` name, such as switching Zero Trust on. The value of the run that left something undone says which command goes on from what stands, in `next`.

| `next.step` of that run                     | The install is                          | Run next                                    |
| ------------------------------------------- | --------------------------------------- | ------------------------------------------- |
| `install`                                   | not set yet: started, or not begun      | the line of part e again                    |
| `repair`                                    | set, with pieces missing: often the login, made with Zero Trust off | the repair below    |

A run without `--json`, as the user's is, names the same in a line led by `Next:`: `rerun this command`, after `add the permission, then` where the token lacks one, or the repair.

Every install, repair, or removal `next.command` with a resolved place, and every `Next:` line that prints one, repeats each selector the line gave, `--account`, and `--subdomain` on the install, never one the environment chose: a retry never lands in the environment's account.

`poplin install` only makes a new install: a second run on one that is set answers `already_installed` and changes nothing. The repair mends it, with the same token and the option of the install's kind. `next.command` is that line, and `--yes` and `--json` are yours to add:

```sh
npx poplin doctor --repair --domain example.com --yes --json
```

Without a domain, `--no-domain` stands in place of `--domain example.com`. When the user runs it, the line is `npx poplin doctor --repair` alone: it asks for the domain, or Enter for none, and for the token.

| The value says                              | Exit code | Next                                                                  |
| ------------------------------------------- | --------- | --------------------------------------------------------------------- |
| a `problem`                                 | 1, 2, 5   | a stop, with no rows: [`refusals.md`](refusals.md) says what to change first, or to wait |
| `ok` is true                                | 0         | nothing is left undone: keep `address` under `found`, and go to step 4 |
| `ready` is false, and no `problem`          | 1         | tell the user each row that did not come to make, change, or leave, and each entry of `blocked` and `steps`; then this line again |

With `--dry-run` in place of `--yes` it changes nothing, and `changes` counts what a run would make or change. It exits as the run after it would: with 0 where a run would go through, also while `changes` is above 0. `next.step` is `repair` then, with `--add-user` where your line had it, and `login` once nothing is left to mend.

## 4. Log this machine in

Do this when step 2 found no login. For a login that ran out, do it only on the user's yes. Never replace a login that works.

Run the login with the dashboard's URL: the one the user gave you, or the one the install printed. It prints a URL and a short code, and then waits for the user, so run it in a way that lets you read its output while it is still running:

```sh
npx poplin login --server https://poplin.example.com
```

Give the user both, each on its own line. The URL opens the dashboard on the question `Approve this login?`. The page asks for the whole code. Neither the page nor the URL holds any part of it, so the user needs the code you gave them.

On a new install Cloudflare's login comes first: it asks for the user's email and sends a code to its inbox. A new address can take a few minutes to answer: until then the browser cannot find it.

| The user                              | Does                                                   |
| ------------------------------------- | ------------------------------------------------------ |
| asked you for this login              | pastes or types the whole code, then presses Approve   |
| sees the page refuse the code         | pastes the whole code again, as you gave it            |
| sees the page refuse the code again   | presses Deny: that page is of some other login         |

The page asks what the login can change, and it starts at Publisher. Tell the user both roles before they press Approve, and what the guide says: Admin on the user's own machine; Publisher for a machine or a script that should only publish, such as a build server or a shared machine. The choice is theirs: you use the login they approve.

| Can change | You then reach                                    | The login lasts           |
| ---------- | ------------------------------------------------- | ------------------------- |
| Admin      | every site of the install, and its settings       | 30 days                   |
| Publisher  | the sites that one login published, and no other  | until the user revokes it |

[Tokens](https://github.com/Vivswan/poplin/blob/main/docs/dashboard/access.md#tokens) has what each reaches, and [This machine](https://github.com/Vivswan/poplin/blob/main/docs/dashboard/access.md#this-machine) the expiries, and the pencil that sets another moment. As a publisher, a site another login published is refused with `not_found` or `not_allowed`, as [When poplin refuses](https://github.com/Vivswan/poplin/blob/main/docs/fix/poplin-refuses.md) lists them; after a new login, that holds for every site you published before it.

If you read output as JSON, add `--json`: the first line then carries the URL and the code.

| The command says                                | Next                                           |
| ----------------------------------------------- | ---------------------------------------------- |
| `Logged in. The token is stored on this machine.` | the check below                                |
| a sentence that it was denied, or ran out       | tell the user; run it again only on their word |

The login stores a token on this machine, and the commands read it from there. You never need to see it, so do not ask the user to paste one into the chat, and do not print one.

Then check the install:

```sh
npx poplin doctor
```

| It prints                                                | Exit code | Next                                                 |
| -------------------------------------------------------- | --------- | ---------------------------------------------------- |
| lines that all start with ok, then `Nothing changed`     | 0         | step 5                                               |
| the same, where the login line says publisher token, and the settings line says `skipped: requires an admin token` | 0 | the login is a publisher's, and nothing is wrong: step 5 |
| a line that starts with failed                           | 1         | tell the user that line, and stop until it is sorted |

## 5. Add the MCP server to your own configuration

**You already have the poplin tools, `list_sites` among them? Leave this step out, and go to step 6.** A plugin, the add-on installed beside this skill, or an earlier setup added the server. A second one would show every tool twice.

**In Claude Code, look before you add.** `claude plugin list` names `poplin@poplin` or `poplin-mcp@skills-dir` where the plugin or the add-on is installed, each with its status.

| Its status        | Means                              | You                                                     |
| ----------------- | ---------------------------------- | ------------------------------------------------------- |
| enabled or loaded | its tools come with a restart      | ask the user for one, as below, and add nothing         |
| disabled          | the user switched it off           | say so, add nothing, and do step 6 with the command     |

The server has one name, `poplin`, one command, `npx`, and two arguments, `poplin mcp`. [`mcp-server.md`](mcp-server.md) says how each kind of agent adds it.

Edit your own configuration only, and only after the yes of step 1. The tools may not appear until you are restarted: if so, tell the user, and do step 6 with the command.

Before a restart, tell the user four things, since the chat may not come back:

| Tell the user      | In words like                                           |
| ------------------ | ------------------------------------------------------- |
| what is done       | only what is done by then. From step 2: Node.js is installed. From step 5: this machine is logged in and the tools are added |
| what is left       | from step 2: every step after the check. From step 5: the last check                                                          |
| how to restart you | close the agent, open a new terminal window, and start the agent again there, in the same folder                              |
| what to say next   | `Go on with the poplin setup.`                                                                                                |

## 6. Confirm, and tell the user

| You have         | Check               | Good looks like                      |
| ---------------- | ------------------- | ------------------------------------ |
| the poplin tools | call `list_sites`   | a list of sites, which may be empty  |
| no tools yet     | `npx poplin whoami` | the install's URL and its `role`     |

A check that answers a refusal goes to [`refusals.md`](refusals.md).

Then tell the user, in a line or two: poplin is ready, which install it talks to, and that they can now ask you to put a page or a folder online. If a step was skipped or failed, say which one and what is still missing.

## When the user cannot log in, or asks to remove the install

Both are commands the user's account token runs, so the rule of part c holds: the token never passes through the chat.

| The user says                               | The command                                      | You                                                                                   |
| ------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| nobody can log in to the dashboard          | `npx poplin doctor --repair`                     | give the user the line, and read what it printed with them: the table of part f       |
| an update says the install cannot take the release by itself | `npx poplin doctor --repair --update`            | with `--update` the repair first brings the install to the newest release: its row says `updated  Worker`. Without it a repair only mends, and that row says which release is out |
| their mailbox is gone, or the first email was mistyped | `npx poplin doctor --repair`, with `--add-user` and the email | add the option only with an email the user gave you for this                        |
| remove the install                          | `npx poplin uninstall cloudflare --dry-run`      | give the user the line, and read its list with them: it asks for the token. The removal itself is the user's too: they type the install's host at its question    |

Never pass `--confirm` on your own: it is the proof that the user means this install, and a removal cannot be undone. The guide has both: [I cannot log in](https://github.com/Vivswan/poplin/blob/main/docs/fix/cannot-log-in.md) and [Remove](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/remove.md).

## When the user asks to move the install

No command moves an install, of any kind to any other: say so, and say the one way, back up, install anew, and bring the data back, as [Move an install](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/back-up.md#move-an-install) has it.

Do not offer `--keep-data` and `--adopt` for it: they make the same kind again over kept data.

| Step | The line                                            | Who                                                     |
| ---- | --------------------------------------------------- | ------------------------------------------------------- |
| 1    | `npx poplin export --all-versions --out backup.zip` | you, on the user's yes, with an admin's login          |
| 2    | `npx poplin import backup.zip --dry-run`            | you: it checks the zip, and sends nothing               |
| 3    | the new install. In one account, the removal of the old install comes first | the user: the install as [3. Make the install](#3-make-the-install) has it, the removal as the last row of the table before this one has it |
| 4    | the login of this machine to the new install       | the user: yes at `Log this machine in now?`, the last question of their install, with Can change: Admin. It replaces the stored login of the old install |
| 5    | `npx poplin import backup.zip --settings`           | you, once `npx poplin whoami` names the new install     |
| 6    | to another account: the removal of the old install  | the user, once step 5 put every site back               |

You log this machine out of nothing and in to nothing for a move: step 4 is the user's own answer, in their own terminal.

Tell the user what changes before step 1, and wait for their yes: [Move an install](https://github.com/Vivswan/poplin/blob/main/docs/upkeep/back-up.md#move-an-install) has every row.

- Under another domain, or of the other kind, every site gets a new address, and each link they shared stops.
- In one account the old install goes before the new one is made: the zip is then the only copy.
- `--all-versions` on step 1 carries every kept version of each site; without it, the live version alone, and the others are lost.
- `--settings` on step 5 carries every setting but the users and who gets the alerts; without it the new install keeps its own settings.
- `--settings --users` carries the list of users too, and who gets the alerts with it; without it the users are the new install's first login. The import is refused with `no_working_user` where no user of the old list is a user of the new install, which on a fresh install means its first email.
- No line carries a token, a key of the install, or the activity log: each machine logs in again, the log starts anew, and the storage key of a bucket of their own, or the token of a database of their own, is the user's to give again.
- Off a domain, a site with a root link, or with a public name in the form of an id, is not put back: mend those on the old install before step 1.

Nothing is published by the setup. When the user later asks you to publish, [`../SKILL.md`](../SKILL.md) holds the rules. The two that matter most: a new site is private until the user asks otherwise, and you keep the label a publish returns so the next publish updates the same site.
