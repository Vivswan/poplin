---
title: With your own database
order: 20
---

# Install poplin with a database of your own

What differs when the install's records live in a libSQL database you already have, at Turso or on a libSQL server of your own, in place of the D1 database the install makes. The steps are those of [Install](../install.md), with `--database libsql` and the server's address. [Your agent can run them with you](../with-an-agent.md) too.

[With your own bucket or database](README.md) has the rules a bucket and a database of your own share, once: how the token is given and kept, what the install probes and holds before anything lasting, what an earlier install left, and what comes after. This page has what is the database's own.

```text
you have:   a Cloudflare account, and an empty database at Turso or on a libSQL server of your own, with a token that writes it

you run:    npx poplin install cloudflare --domain example.com --database libsql --database-url https://my-database-example.turso.io
            Database token (hidden):

you get:    https://poplin.example.com       your dashboard, as before
            my-database-example.turso.io     where every record of the install sits: its sites, its users, its settings, its activity
```

`my-database-example.turso.io` stands for your server's host, and `example.com` for your own domain. On an install [without a domain](../without-a-domain.md), `--no-domain` stands in place of `--domain example.com`.

**Everything but the records stays at Cloudflare, with R2.** The Worker, the bucket, the login, and every address are as [Install](../install.md) makes them, unless the files go to [a bucket of your own](bucket.md) too: [With both](README.md#with-both). Only the database is yours, and poplin writes nothing into it but its own tables.

## What differs from an install with D1

| Thing                              | With D1, as Install makes it                                                        | With a database of your own                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| where the records sit              | a D1 database the install makes, `poplin`                                           | your database, in poplin's own tables                                                                                            |
| D1: Edit on the token              | needed, to make the database                                                        | not needed: [the install drops it](README.md#the-two-side-by-side)                                                               |
| a record read or written           | inside Cloudflare, by the Worker's binding                                          | over https, by the Worker's own request to your server: one more hop on every request that reads the records, and a token on it |
| a token outside Cloudflare         | none                                                                                | the database token you made, [a Worker secret and nowhere else](README.md#the-options-and-the-secret)                            |
| the rows a day                     | counted by poplin against D1's free amounts: [Usage](../../dashboard/usage.md)         | not counted, and D1's limits do not bind it: Usage shows no line of them, and your provider's page has the count                   |
| calls in one invocation of the Worker | the database's queries count among the 1,000 calls to Cloudflare's own services | every batch to your server is one of the 50 calls to another service the free plan allows a request or a run: [What it costs](#what-it-costs) |
| Usage                              | Cloudflare's figures for the database: its size, and the account's                  | no line of the database, with the key or without: [Usage](../../dashboard/usage.md) names the four left out                        |
| Domain                             | a row `D1 database` among the Worker's pieces                                       | `Database`, with your server's host, and `Database token`, with `DATABASE_TOKEN`, in its place: [Domain](../../dashboard/domain.md#repair-asks-for-an-account-token) |
| `poplin uninstall`                 | removes the database and every record                                               | leaves the database as it is, the records with it: [What uninstall leaves](#what-uninstall-leaves)                               |

## What you need

| Thing                                           | Why                                                                                                                                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| what [Install](../install.md#what-you-need) lists  | the Worker, the bucket, and the login are still at Cloudflare. Zero Trust and R2 still ask for the payment method                                        |
| a database                                      | you make it at Turso, or on your server, before the run. Poplin makes none, and deletes none                                                              |
| an empty database                               | one with no table but the server's own. One holding an earlier install's records is taken only [on your word](README.md#what-an-earlier-install-left); one holding any other table, or a view, is refused: [A database that holds records](#a-database-that-holds-records) |
| a token that writes                             | the install writes its tables with it, and proves that first: a token that reads alone is refused. [The token](#the-token) has each provider's way to one |
| the server's address                            | an origin: `https://` and the host. Turso's `libsql://` form is read as `https://`, or give `https://` directly. [Your provider](#your-provider) has the forms |

## The command

Each fact is an option and a variable. The token is one question, or one variable, never an option: [The options and the secret](README.md#the-options-and-the-secret) has how it is given and kept.

| Answer                   | Option                                                   | Variable                | Value                                                                                                                                                 |
| ------------------------ | -------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| where the records live   | `--database libsql`                                      | `POPLIN_DATABASE`       | `libsql`. Without it, `d1`: the database the install makes                                                                                            |
| the server               | `--database-url https://my-database-example.turso.io`    | `POPLIN_DATABASE_URL`   | an origin: `https://`, or `libsql://`, which is read as `https://`, and a host, with no path after it, typed in any case and kept in lowercase; one slash at its end, or the scheme's own port, is taken and the origin kept without it. A port of your own stays: `https://sqld.example.com:8443`. An IP address, this machine, or `http://` is refused: the Worker cannot reach the first two, and the third would send the token in clear |
| the token                | none                                                     | `POPLIN_DATABASE_TOKEN` | the token, for a script alone                                                                                                                         |

A repair and a removal read an address left in their environment as nothing: [the options belong to `poplin install` alone](README.md#the-options-and-the-secret).

An address in `POPLIN_DATABASE_URL` beside `d1` said outright is refused, and the line the command prints to run next keeps `d1`: beside `--database d1` on the line it says `POPLIN_DATABASE_URL is set beside --database d1: unset it, or pass --database libsql`; beside `POPLIN_DATABASE=d1` in the environment, `POPLIN_DATABASE_URL is set beside POPLIN_DATABASE, which says d1: unset one of them, or set POPLIN_DATABASE to libsql`.

The same line run again on an install that is whole asks for the token as well: the check that finds it whole reads the install's records with it, as a repair does. The variable serves that run too, with the database named on the line or not.

With `--yes`, or in a script with no variable, that run stops before any row with `Missing database token`, then `Fix: set POPLIN_DATABASE_TOKEN`, as [I cannot log in](../../fix/cannot-log-in.md#when-it-stops) has it for the repair. A variable that holds a text no token can be, a space among it, stops a run in one of two ways, by what its line says:

| The line                                               | The run                                                                                                                                              |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| says `--database libsql`, on the first run or a rerun  | is refused before anything, as a line the command cannot take: `POPLIN_DATABASE_TOKEN holds a space or a character a token cannot`                   |
| names no database, and learns libSQL from the Worker   | stops before any row: `Missing database token`, then `Fix: set POPLIN_DATABASE_TOKEN to the token: it holds a space or a character a token cannot`   |

The variable is read where the records are read with it, and at no point by an install on D1, a repair of one, or a removal whose files are in R2: a stray value there stops none of them.

### Before anything is made

The look reads your database's tables and tries one write it rolls back, before [the release is held to it](README.md#the-look-the-release-then-the-probe); then the probe does both again, as below.

The command reads the database's tables with the token, then makes a scratch table inside a transaction it rolls back whole: nothing of it stays, not even the schema's version, and a token that reads but may not write is refused there. The dry run does the same, and writes nothing that stays.

The probe runs before anything at Cloudflare is written: a database it refuses leaves the account as it was, with no subdomain and no bucket made for it. The schema steps and the settings' read come once the subdomain is settled, and either can still stop the run, with the subdomain made, which is the account's own and stays, and no bucket.

| The database holds                   | The install says                                                                                                                                              | Do                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| nothing but the server's own tables  | nothing: the run goes on, and its row `Database` says `unchanged` with your host                                                                              | nothing                                                                                                      |
| an earlier install's records         | `my-database-example.turso.io holds an earlier install's records. Rerun with --adopt to take them as they are, or give the install an empty database.`         | [adopt them, or give an empty database](#a-database-that-holds-records)                                      |
| a table or a view that is not poplin's | `my-database-example.turso.io holds tables that are not poplin's: give the install an empty database`, the ledger of poplin's steps beside it or not, and for a view whatever its name | an empty database: poplin writes beside nobody's tables, and makes no view                                   |
| what cannot be read                  | `my-database-example.turso.io could not be read:` and why: `the server refused the token`, `no libSQL server answers at the address`, `no answer from the server`, or `the server gave no usable answer` | check the address and the token; a `libsql://` address of Turso's is right as printed |
| no write for the token               | `my-database-example.turso.io: the token can read the database but not write it`, the host and a colon before the words                                       | a token with full access: [The token](#the-token)                                                            |
| no write at all                      | `my-database-example.turso.io: the database took no write with the token`, the same way                                                                       | your provider's page says why the database refuses a write: a database over its plan's quota, for one       |

Your host stands in place of the example's. The dry run's row `Database token` says `DATABASE_TOKEN: written once the server answers a batch with the token`; the run's says `DATABASE_TOKEN` once it is on the Worker.

### A database that holds records

A database that holds an earlier install's records is taken only on your word, [at the question or with `--adopt`](README.md#what-an-earlier-install-left): poplin's own tables, the ledger of its schema steps among them, and no other. One with poplin's tables and no ledger, or with any table or view beside them, is refused as somebody's.

| Taken over, the records are      | The run                                                                                                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| at this version's schema         | runs no step, reads the users, and names the first login as unused where the records hold users: they log in, as [the kept database's](../../upkeep/remove.md#keep-the-data) do |
| at an older schema               | applies the steps that bring them to this version, which its row `Database steps` says as `updated`, `would update` in a dry run, with `schema` and the two numbers; then reads the users |
| at an older schema, with settings this version does not read | applies the steps, then stops on the row `Database`, `blocked`, saying `its stored settings are not the ones this build reads`: an older poplin's install, which [Update](../../upkeep/update.md) or a backup brings over |
| at a newer schema                | stops on the row `Database steps`, `blocked`, saying `its schema does not match this CLI, so no step ran`: run the newer poplin, `npx poplin@latest install cloudflare` |

Records that stood where the look saw none, written in between, fail the run as the look refuses them: a `failed` row named `Database`, with the same sentence. Run it again, and answer the question.

A run that stopped after its first upload finds its own records on its rerun, and goes on over them without asking.

## Your provider

| Provider                | Address                                                                                                      | A token that writes                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Turso                   | `turso db show --url my-db` prints the database's address, `libsql://my-db-my-org.turso.io` in the form [its authentication page](https://docs.turso.tech/sdk/authentication) gives: give it as it is, or as `https://`, which [its page](https://docs.turso.tech/cli/db/show) says the command also prints | `turso db tokens create my-db`: full access, which never expires unless its expiration flag says so. Not its read-only flag: the install refuses such a token. [Its page](https://docs.turso.tech/cli/db/tokens/create) has both flags |
| a libSQL server of yours | the address it answers at, behind https on a hostname the internet resolves: `https://sqld.example.com:8443` | a JWT signed with the key whose public half the server's key file flag gave it at its start; its rights come from its claims, `p` first and the older `a` where `p` is absent, and a token of neither writes ([jwt.rs](https://github.com/tursodatabase/libsql/blob/main/libsql-server/src/auth/user_auth_strategies/jwt.rs)). A read-only one is refused. A server started with its legacy basic authentication ([main.rs](https://github.com/tursodatabase/libsql/blob/main/libsql-server/src/main.rs)) in place of a key refuses the install, which sends every token as a bearer and never as a username and password ([http_basic.rs](https://github.com/tursodatabase/libsql/blob/main/libsql-server/src/auth/user_auth_strategies/http_basic.rs)): start it with a key; one started with neither takes any token, and checks nothing of it |

The forms are the providers' pages' of December 2026; each provider's own page decides. `my-db` stands for your database's name at Turso, and `my-org` for your organization's.

### The token

Make the token for that one database, with full access. The install proves the token [before anything is made](#before-anything-is-made): a write the server refuses with its not-authorized or forbidden status, after the tables were read, is told as `the token can read the database but not write it`, and the token is written nowhere.

Whoever holds the token holds every record of the install: its users, its settings, its sites' list, and its activity; the files are in the bucket, which the token does not reach.

## What it costs

| What                           | D1                                                                                                                    | A database of your own                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| storing the records            | 500 MB a database and 5 GB an account free: [Limits](../../upkeep/cost/limits.md)                                        | your provider's plan: Turso's free plan holds 5 GB over its databases, by [its pricing page](https://turso.tech/pricing)           |
| rows read and written          | 5,000,000 read and 100,000 written a day free; past that, D1 refuses the rest of the day, and [the install pauses](../../dashboard/usage.md) | Turso's free plan: 500 million read and 10 million written a month, by the same page, past which the database takes no more until the month turns or the plan changes; overage is a paid plan's option. A server of yours counts nothing |
| what poplin counts             | its own count of the rows, against those amounts, on Usage                                                            | no count, and no line of them on Usage: your provider's page has the figures                                                       |
| calls to the server            | none: the database is a binding inside Cloudflare                                                                     | every batch is one of the 50 calls to another service the Workers free plan allows one request or one scheduled run                |

## What uninstall leaves

```text
lost for good:   every site's files and every kept version, in the R2 bucket the install made; a bucket of your own keeps them
stays:           the database, and every record in it: the settings, the users, the activity log, and the list of sites; your token, at your provider
```

| The run                                     | Its row `Database` says, after `unchanged` and your host                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| removes the Worker                          | `your own database is left as it is; the install's records are its tables: drop them yourself, or delete the database`                                     |
| its dry run                                 | `your own database will be left as it is; once the run is through, remove the install's records yourself: drop its tables, or delete the database`         |
| leaves the Worker standing, as a blocked one does | `your own database is left as it is, the install's records with it`; its dry run says `will be left`                                                  |
| keeps the data, with `--keep-data`          | `your own database is left as it is, the install's records with it`, in the run and in its dry run alike                                                   |
