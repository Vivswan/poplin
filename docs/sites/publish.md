---
title: Publish
order: 10
---

# Publish a site

How to publish a site, name it, and put new content on it; [who can open it](who-can-open.md) and [its other settings](manage.md#other-settings-of-a-site) have their own pages.

## How a site is named

```text
report--k3f9x2ab71qz
|       |
|       the id: 12 random characters
the name: taken from the folder or the file
```

That is the label. Every command and tool takes it to name one site. The bare id (`k3f9x2ab71qz`) works too, and so do the public name of a public site (`docs`) and the site's URL, pasted whole (`https://report--k3f9x2ab71qz-p-poplin.example.com/`).

## Publish

| Example                                        | Does                                                |
| ---------------------------------------------- | --------------------------------------------------- |
| `npx poplin ./report`                          | makes a new site, private, from a folder            |
| `poplin ./report.html`                         | makes a new site from one HTML file                 |
| `poplin ./report --site report--k3f9x2ab71qz`  | puts new content on that site; the URL stays        |
| `poplin ./report --name q3-report`             | makes a new site with that name                     |
| `poplin ./demo --unlisted --expires 7d`        | makes a new site with [settings](manage.md#other-settings-of-a-site)     |
| `poplin ./report --dry-run`                    | lists the files and the name, and uploads nothing   |

Every other example runs the same way, with `npx` before `poplin`.

```text
$ npx poplin ./report
uploaded  3 files, 48 kB
created   report--k3f9x2ab71qz
private   login required

https://report--k3f9x2ab71qz-p-poplin.example.com
```

- **No `--site` means a new site, every time.** Keep the label and pass it to update.
- **A folder needs an `index.html` at its top.**
- **On an install without a domain, a link that starts with `/` is refused:** an `href`, a `src`, or a `srcset` address in an `.html` or `.htm` file, such as `/css/site.css`. The refusal names the first one and nothing is sent. `poplin` and the agent's tool check this; `--dry-run` and a publish that reaches the install any other way are not checked.
- **Not uploaded:** hidden files (a name that starts with a dot) and anything named `node_modules`.
- **A name** is 3 to 40 lowercase letters, digits, and single dashes, with no dash first or last.
- **Each file is read before it is sent,** for its fingerprint, a SHA-256 of its bytes. `--dry-run` takes the fingerprints too.
- **A file whose bytes are not the ones fingerprinted is refused** through the install, with `hash_mismatch`, or `size_mismatch` where the install finds its length changed, and nothing of it is stored: it changed after it was read, or was damaged on its way. The publish is given up and no site changes.
- **A send that breaks off for the file's length,** on either route, counts as sent; the finish asks for the file again where it finds it missing.
- **Each file goes straight to the bucket,** by a ticket the install hands out for it, where the install holds its [upload key](../about/security.md#the-upload-key), past the first minutes of a new one, or on [a bucket of your own](../start/with-your-own-bucket.md#straight-to-the-bucket-or-through-the-install) that writes a name once. Without the key, or where the bucket writes one twice, it goes through the install.
- **A file whose ticket the bucket refuses twice, with status 403, goes through the install,** told once as `Storage rejected a direct upload. Uploading through the install instead.`.
- **A file that changed after it was read, sent straight to the bucket,** is not stored there, nor is one the bucket refuses as already written where it did not arrive. The publish sends it again up to twice, finishing again after each page of missing files, then is given up as `missing_files`, naming the path, and no site changes.
- **A file sent again** counts once on the progress line. An upload that ran out or was given up meanwhile is refused as `not_found` about `upload`: the publish is given up, and the next publish starts from the top.
- **A file the install fails on,** or gives no answer to, is sent up to 4 times, with a pause of seconds before each new try. After the fourth the publish is given up.
- **A connection cut before any answer** has its request sent once more, at once, when the request is a read or the first step of a publish or an import. It is told in a plain line on stderr: `Connection closed before a response: resending the request`.
- **A request that never left this machine,** the install's name not found or no connection opened, is tried once more after a second, whatever it asks: nothing of it was sent. It is told as `No connection to the install: retrying once in 1 s`. A second failure is `unreachable`. A file is sent again as every file the install gives no answer to is.
- **Ctrl-C** stops a publish, an import, or a copy: the upload on its way is given up, so its site is not made or changed, and the command exits 1. A second Ctrl-C ends it at once.
- **A file that is sent again is told,** as `Retrying index.html in 2 s, attempt 2 of 4`.

| Run                              | The line shows                                             |
| -------------------------------- | ---------------------------------------------------------- |
| with stderr on a terminal        | on the progress line, with `(Ctrl-C cancels)` after it       |
| with stderr in a pipe or a file, or with `TERM=dumb` | once, as a plain line on stderr        |
| with `--json`                    | on stderr, as above; stdout stays the one JSON value       |
| by an agent's tool               | in the log of `poplin mcp`, never in the tool's answer     |
