---
title: Settings
order: 60
---

# Settings

The settings of an install; a site's own settings are in [Manage sites](../sites/manage.md#other-settings-of-a-site).

## Change a setting

```sh
npx poplin config
npx poplin config trash_days 30
```

The dashboard's Settings screen changes the same settings, all but `users`: change them, then press Save in the bar at the foot. Each setting is a row, with its key beside its name: the name `poplin config` takes.

| In a row                        | Means                                                                    |
| ------------------------------- | ------------------------------------------------------------------------ |
| `max_total_size`, in small letters beside the name | the setting's key, as text to select and copy. On a screen too narrow for both it stands under the name |
| `(Default: 9,000 MB)`           | the setting's default                                                    |
| Reset                           | beside a default the row differs from: puts it back                      |
| a warning under the field, in plain words after a mark | follows the number as it is typed. A number above a free limit earns one: [Limits and cost](../upkeep/cost/what-can-cost-money.md). So does One site above All sites together: `More than all sites together may hold, so that limit is reached first.` And One visitor per minute above One site per minute: `More than one site answers in a minute, so that limit is reached first.` |
| no warning under All sites together, One site, Files per day, and Storage writes per day, and no storage reads under Requests per day | on an install with [a bucket of your own](../start/your-own/bucket.md): no free amount stands behind them. The warning between One site and All sites together stays, and so do the free-plan ones on Files per publish and Requests per day |
| a sentence under the field      | Save refused that value; every refused row gets one at the first Save    |
| `Use a whole number from 1 to 1,000,000,000.` | such a sentence, for a number typed with a fraction, such as `1.5`, or above its top. A count goes up to 1,000,000,000, but Files per publish to 10,000 and One site's share to 100. A size goes up to 1,000,000,000 MB, days and a span of time to 36,500 days |
| `Needs the install's key to work. Open Domain and press Repair.` | under Update automatically, on an install that holds no key |
| `Takes effect at the next update or Repair.` | under Keep logs, on an install that holds no key |
| `Switch on the check above first.` | under Update automatically while Check for new versions is off. Switching the check off switches Update automatically off with it, and its switch takes no change until the check is on again |

The line after Save says when the change takes effect:

| The line says | Means |
| ------------- | ----- |
| `Saved.` | in effect |
| `Saved. Takes effect at the next Repair.` | a setting under Visitors whose rule only a Repair writes: `block_bots` on every install under a domain, and the other two on one that holds no key. Also Send alerts to, on an install that holds no key. On Domain, press Repair |
| `Saved. Takes effect at the next update or Repair.` | Keep logs, on an install that holds no key |
| `Saved. 1 setting takes effect at the next Repair.` | one such setting, saved together with others that are in effect |

| Heading    | Settings                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------- |
| New sites  | `default_expires`, `default_search_engines`, `versions_kept`, `trash_days`                         |
| Visitors   | `search_engines_allowed`, `outside_pages`, `block_bots`                                            |
| Storage    | `max_total_size`, `max_site_size`, `max_sites`                                                     |
| Publishing | `max_files_per_publish`, `max_files_per_day`, `max_storage_writes_per_day`                         |
| Traffic    | `requests_per_day`, `site_share_of_day`, `site_requests_per_minute`, `visitor_requests_per_minute` |
| Alerts     | `alert_users`                                                                                      |
| Logs       | `provider_logs`                                                                                    |
| Updates    | `update_check`, `auto_update`                                                                      |

`users` is the list under Access, Users: [Add a user](access.md#add-a-user).

A saved `search_engines_allowed` or `outside_pages` also changes its rule at Cloudflare by itself, with [the key poplin keeps](../about/security.md#the-kept-key); `block_bots` changes there at the next Repair on [Domain](domain.md), and so do all three on an install that holds no key.

After a save, each run of [the sweep](../about/how-it-is-built.md#the-sweep) that comes a minute or more after poplin last tried the rules reads them again and writes one that differs from its setting, until a run finds both as their settings ask.

A saved `provider_logs` changes the Worker's logs at Cloudflare by itself, with the same key, on an install of either kind: [Switch the logs off](activity.md#switch-the-logs-off).

## Who gets the alerts

`alert_users` chooses who Cloudflare emails the install's alerts to: the [budget alert](domain.md#optional-an-email-when-charges-reach-1-dollar) on every install, and the [certificate alert](domain.md#an-email-about-certificates) under a domain.

| `alert_users`                 | The alerts go to                                                    |
| ----------------------------- | ------------------------------------------------------------------- |
| `first`, the default          | the first user, also after the users are put in another order       |
| `ada@example.com,bo@example.com` | those users: 20 at most, each one of `users`                     |

```sh
npx poplin config alert_users ada@example.com,bo@example.com
npx poplin config alert_users first
```

| What happens                               | Then                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------- |
| you tick users under Send alerts to, and Save | the same setting is stored                                        |
| an email that is no user is named          | refused with `not_a_user`; nothing changes                           |
| a chosen user is removed                   | leaves `alert_users` with the removal; with none left, the first user gets the alerts |
| the choice is saved                        | Cloudflare's alerts change by itself, with [the key poplin keeps](../about/security.md#the-kept-key); on an install that holds no key, at the next Repair |

A chosen user who is not a member of your Cloudflare account gets one mail from Cloudflare to confirm, and no alert before confirming it. poplin cannot see whether an address is confirmed.

On an install [without a domain](../start/without-a-domain.md), the control of `block_bots` is disabled and says `Needs a domain.`: what it asks for is a switch of a domain at Cloudflare. `search_engines_allowed` and `outside_pages` work there through the Worker alone, and nothing is sent to Cloudflare for them.

## The bucket

Storage starts with Bucket, a row that is no setting: where every site's files are kept, in one line the install states, and no Save.

| The line                                                                              | The install                                                                                                                                                                      |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `the bucket bound to the install`                                                     | keeps the files in the R2 bucket its Worker binds: the one it made, unless you bound another                                                                                     |
| `my-bucket at s3.us-east-1.amazonaws.com, under poplin/, uploads straight to it`      | keeps them in [a bucket of your own](../start/your-own/bucket.md), and a publish's files go straight to it                                                                 |
| `my-bucket at s3.us-east-1.amazonaws.com, under poplin/, uploads through the install` | the same bucket; a publish's files go through the install, since the bucket [writes a name twice](../start/your-own/bucket.md#straight-to-the-bucket-or-through-the-install) |

The four facts of the line, the bucket, its endpoint, the folder, and the way uploads go, are chosen at install. No setting changes them; a repair with [a new key](../about/security.md#the-storage-key) probes the bucket again, and saves the way uploads go.

## The database

Bucket is followed by Database, a row that is no setting either: where the install's records are kept, in one line the install states, and no Save.

| The line                                              | The install                                                                                        |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `the database bound to the install`                   | keeps the records in the D1 database its Worker binds: the one it made, unless you bound another   |
| `the libSQL database at my-database-example.turso.io` | keeps them in a libSQL database of your own, such as sqld or Turso, named by the host of its address |

The database is chosen at install, and no setting changes it. On a libSQL database a repair with `POPLIN_DATABASE_TOKEN` set replaces the Worker's token, and one typed at a repair's question replaces nothing: [The database token](../about/security.md#the-database-token).

## The version

Updates starts with Version, a row that is no setting. The version the install runs stands beside the name, as `0.3.1`, and the row takes no Save.

What else the row holds is one line at its right, with one grey line under it at most. On a phone that line stands under the name. Where the line has no room for a button, on any screen, the button goes under the rest.

| In the row                                | Means                                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `0.3.2 is out`, What changed              | a newer version, and its notes: [A newer version](../upkeep/update.md#a-newer-version)  |
| Update now, after them                    | the start of the update to it, on an install that holds its key: [With the kept key](../upkeep/update.md#with-the-kept-key) |
| Check now, while no newer version is known | one press has the install ask at once which version is the newest: [A newer version](../upkeep/update.md#a-newer-version) |
| Go back to 0.3.0                          | the way back to the version before, on an install that holds its key: [Go back](../upkeep/update.md#go-back) |
| the grey line                             | what keeps the update from starting, by itself or from this page, that one has started, or that a press of Check now found none: `Up to date. Checked just now.` |
| a red line under Check now                | why a press learned nothing: the project's website did not answer, or a check was made in the same minute |

## The install

| Example                                                              | Does                                              |
| -------------------------------------------------------------------- | ------------------------------------------------- |
| `poplin config`                                                      | shows every setting                               |
| `poplin config versions_kept`                                        | shows one setting                                 |
| `poplin config versions_kept 10`                                     | changes one setting                               |
| `poplin config versions_kept 10 --dry-run`                           | says what the setting would be, or why the install refuses it; changes nothing |
| `poplin doctor`                                                      | checks that the install answers, and prints its version beside this poplin's, as `install 0.1.0, CLI 0.1.0`; changes nothing |
| `poplin update`                                                      | starts an update of the install to the newest version; `--dry-run` says what it would do |
| `poplin update --to 0.2.0`                                           | takes that version in place of the newest: a lower one [goes back](../upkeep/update.md#go-back) |
| `poplin install cloudflare --domain example.com --user you@example.com` | makes a new install under a domain; `--no-domain` makes one without. Where an install is, it says so and changes nothing: [Install](../start/install.md) |
| `poplin install cloudflare --no-domain --user you@example.com --dry-run` | lists what that would make, with the same options; changes nothing |
| `poplin doctor --repair`                                             | mends the install at Cloudflare, the way back in when nobody can log in; `--dry-run` lists what it would change: [I cannot log in](../fix/cannot-log-in.md) |
| `poplin doctor --repair --add-user new@example.com`                  | the same, and lets one more email log in          |
| `poplin uninstall cloudflare --domain example.com --dry-run`         | lists what a removal would remove; changes nothing |
| `poplin uninstall cloudflare --no-domain`                            | removes the install, after you type its host; `--keep-data` leaves the sites' files and the database: [Remove](../upkeep/remove.md)    |
| `poplin help rollback`                                               | shows the help of one command                     |
| `poplin --full-help`                                                 | shows the help of every command on one page       |

`poplin update` works on an install that holds its key: [Update the install](../upkeep/update.md#with-the-kept-key) shows what it does. An install that holds none answers `no_key`, and updates as [Update the install](../upkeep/update.md#update-the-install) says.

`poplin install`, `poplin doctor --repair`, and `poplin uninstall` work at Cloudflare and need no login of poplin. Each asks for an account token, without showing it; a script gives it in `POPLIN_INSTALL_TOKEN`. `poplin doctor` without `--repair` works with this machine's login, and only reads.

The settings `poplin config` takes:

| Setting                                                                                 | Holds                                                    |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `default_expires`, `default_search_engines`                                             | what a new site starts with                              |
| `versions_kept`, `trash_days`                                                           | how much is kept, and for how long                       |
| `users`                                                                                 | the emails that may log in                               |
| `alert_users`                                                                           | which users get the install's alerts: `first` in a new install, the first user, [Who gets the alerts](#who-gets-the-alerts) |
| `outside_pages`, `search_engines_allowed`, `block_bots`                                 | what the install lets in                                 |
| `max_total_size`, `max_site_size`, `max_sites`                                          | size limits                                              |
| `max_files_per_publish`, `max_files_per_day`                                            | how many files one publish holds, and all publishes begun in one UTC day |
| `max_storage_writes_per_day`                                                            | how many times a day the storage is written to or listed |
| `requests_per_day`, `site_share_of_day`, `site_requests_per_minute`, `visitor_requests_per_minute` | request limits                                |
| `update_check`                                                                          | whether the install asks which version is the newest     |
| `auto_update`                                                                           | whether the install starts an update by itself: off in a new install, and on only while `update_check` is on, [Update](../upkeep/update.md#optional-update-by-itself) |
| `provider_logs`                                                                         | whether Cloudflare keeps the lines the Worker writes: on in a new install, [Switch the logs off](activity.md#switch-the-logs-off) |

Every command that talks to the install also takes `--json`, for the answer as JSON, and `--server`, to name the install. The three that work at Cloudflare take `--json` and no `--server`.
