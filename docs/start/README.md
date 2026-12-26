---
order: 1
---

# Get your own install

One command makes an install of your own. Choose one of two first:

| You install       | The command                                           | A site answers at                                                    |
| ----------------- | ----------------------------------------------------- | -------------------------------------------------------------------- |
| under your domain | `npx poplin install cloudflare --domain example.com`  | a hostname of its own: `report--k3f9x2ab71qz-p-poplin.example.com`   |
| without a domain  | `npx poplin install cloudflare --no-domain`           | a path: `poplin-private.your-name.workers.dev/report--k3f9x2ab71qz/` |

**Which to choose:** a domain, if you have one at Cloudflare. With none, install without one.

| The kind          | Two sites in one browser                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------ |
| under your domain | are kept apart: a page of one site cannot read another                                     |
| without a domain  | a page of one site can read the other sites of its kind: an open one the open ones, a private one the private ones. Publish only pages you trust |

An open site is an unlisted or a public one. [What differs](without-a-domain.md#what-differs-from-an-install-under-a-domain) has every row. The kind is chosen once: poplin has no command and no screen that changes it on an install that is made. To have the other kind, [move the install](../upkeep/back-up.md#move-an-install): back up, install anew, and import. Every site then gets a new address.

**A second choice is where the sites' files live:** an R2 bucket the install makes, or [a bucket of your own](your-own/bucket.md) at AWS S3, Backblaze B2, Wasabi, or an S3 server of yours.

R2 bills nothing for the bytes of a page and counts its reads against the account's monthly allowance. A bucket of your own holds a key to itself on the Worker, and at some providers bills the bytes.

**A third choice is where the install's records live:** a D1 database the install makes, or [a database of your own](your-own/database.md) at Turso or on a libSQL server of yours. A database of your own holds a token to itself on the Worker, and every read of the records is one more request over the internet.

| Page                                            | What it covers                                                  |
| ----------------------------------------------- | --------------------------------------------------------------- |
| [With an agent](with-an-agent.md)               | paste the prompt; the agent runs the command with you           |
| [Install](install.md)                           | what you need, the command, the account token, what it prints   |
| [Every answer as an option](options.md)         | the options and the variables that answer the install's questions; `--yes`, `--json`, and the exit codes |
| [Without a domain](without-a-domain.md)         | what differs at the address Cloudflare gives                    |
| [With your own bucket or database](your-own/README.md) | what differs when the files live in a bucket you already own, or the records in a database you already have |
