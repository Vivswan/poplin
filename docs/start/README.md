---
order: 1
---

# Get your own install

One command makes an install of your own. Choose one of two first:

| You install       | The command                                           | A site answers at                                                    |
| ----------------- | ----------------------------------------------------- | -------------------------------------------------------------------- |
| under your domain | `npx poplin install cloudflare --domain example.com`  | a hostname of its own: `report--k3f9x2ab71qz-p-poplin.example.com`   |
| without a domain  | `npx poplin install cloudflare --no-domain`           | a path: `poplin-private.your-name.workers.dev/report--k3f9x2ab71qz/` |

[Install](install.md#choose-a-domain-or-none) says which to choose, and has the two choices after it: where the sites' files live, and where the install's records live.

| Page                                            | What it covers                                                  |
| ----------------------------------------------- | --------------------------------------------------------------- |
| [With an agent](with-an-agent.md)               | paste the prompt; the agent runs the command with you           |
| [Install](install.md)                           | what you need, the command, the account token, what it prints   |
| [Every answer as an option](options.md)         | the options and the variables that answer the install's questions; `--yes`, `--json`, the exit codes, and the install's commands from a terminal |
| [Without a domain](without-a-domain.md)         | what differs at the address Cloudflare gives                    |
| [With your own bucket or database](your-own/README.md) | what differs when the files live in a bucket you already own, or the records in a database you already have |
