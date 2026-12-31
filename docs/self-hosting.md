# Self-hosting

## Run it with Docker

You need Docker with Compose v2.24 or newer. The recommended path uses the prebuilt GHCR image, pinned to `0.9.1`.

```bash
git clone https://github.com/syaltha0/shutdown-complete.git
cd shutdown-complete
cp deploy/compose.ghcr.yml compose.yml
cp .env.example .env
```

Set `APP_URL` to your public HTTPS address. For a local HTTP trial, set `APP_URL=http://localhost:3000`
and `COOKIE_SECURE=false`. Start with one command:

```bash
docker compose -f compose.yml up -d
```

The image is published as `ghcr.io/syaltha0/shutdown-complete` with a tag per release (`0.9.1`), per minor
line (`0.9`, which follows its patch releases) and `latest` (the main branch). Each image carries a software bill
of materials and build provenance; `docker buildx imagetools inspect ghcr.io/syaltha0/shutdown-complete:0.9.1
--format '{{json .SBOM}}'` prints the SBOM.

Open `http://localhost:3000` on the host (or the HTTPS address your reverse proxy serves). The port is bound to loopback only. The first visit shows a **setup screen**:
the account you create there is the owner of this installation. A new server takes only people you invite; each account has its own,
separate planner. In *Settings → Server* you can choose between open
sign-ups (optionally only some e-mail domains), sign-ups you approve, invite links only, or none, and make invite
links to send.

For API writes (`POST`, `PUT`, `PATCH`, and `DELETE`), send an `Origin` that matches the scheme, host, and port
of `APP_URL` when configured, or the request host and port otherwise (without `APP_URL` the scheme is not compared,
so a proxy that ends TLS works even without `X-Forwarded-Proto`). With `APP_URL` set, opening the planner under
another name (a LAN address or a Tailscale name) can read but not save; leave `APP_URL` empty if you need several
names. Non-browser clients such as curl can omit both `Origin` and `Sec-Fetch-Site`. With `Origin` absent,
`Sec-Fetch-Site: cross-site` or `same-site` yields a 403.

Data lives in `./data/planner.db` (SQLite). The server keeps a daily copy in `./data/backups` (see `BACKUP_HOUR`); copy that folder somewhere else too.

### Build from source (alternative)

After cloning and configuring `.env`, run `docker compose -f docker-compose.yml up -d --build`.
Both Compose files use the same port, environment and data directory. For image deployments, use
`docker compose -f compose.yml` wherever a command below starts with `docker compose`.

### Run it without Docker

You need Node 24 or newer and nothing else: the database is Node's built-in SQLite.

```bash
git clone https://github.com/syaltha0/shutdown-complete.git
cd shutdown-complete
npm ci
npm run build
cp .env.example .env        # then set APP_URL, or COOKIE_SECURE=false for a local http:// trial
NODE_ENV=production DATA_DIR="$PWD/data" node --env-file=.env server/src/index.mjs
```

In PowerShell set `$env:NODE_ENV='production'; $env:DATA_DIR="$PWD\data"` first, then run the `node` command.
Open `http://localhost:3000`. `PORT` and `HOST` change where it listens (`PLANNER_PORT` is for Compose only), and
`DATA_DIR` is where the database and backups live: give the command line tools the same one.

To keep it running on Linux, use the example systemd unit, which stores its data in `/var/lib/shutdown-complete`:

```bash
sudo useradd --system --shell /usr/sbin/nologin planner
sudo cp -r . /opt/shutdown-complete
sudo cp deploy/planner.service /etc/systemd/system/
sudo systemctl enable --now planner
journalctl -u planner -f
```

To update: `git pull`, `npm ci`, `npm run build`, copy again and `sudo systemctl restart planner`. Keep
`Restart=always` (or an equivalent in another service manager): restoring a backup from the settings stops the
server and expects it to be started again.

### HTTPS with nginx

The container listens on `127.0.0.1:3000` only. Put a reverse proxy with HTTPS in front of it; sign-in cookies are
marked `Secure`, so plain `http://` only works with `COOKIE_SECURE=false` (for trying it out).

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/planner
sudo nano /etc/nginx/sites-available/planner     # set server_name to your domain
sudo ln -s /etc/nginx/sites-available/planner /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d planner.example.com
```

Sign-in, two-step and app-password limits count requests per address. The planner believes `X-Forwarded-For` (its
last entry, the one your proxy appended) only from a proxy on the same machine or a private network, as with the nginx
example; reached directly from the internet it uses the connection's own address. Pages carry a content security
policy, and request bodies are capped (1 MB of JSON, 16 MB for an import, 6 MB for a calendar file, 1 MB over CalDAV).
The example nginx config disables access logging for `/ics/` because the path contains the feed credential.
Apply the same rule to access logs on any other proxy in front of the planner.

### E-mail (optional)

Set `SMTP_URL` (for example `smtps://user:password@smtp.example.com:465`), `MAIL_FROM` and `APP_URL` in `.env`.
Use your public HTTPS origin for `APP_URL`, or an explicit HTTP origin such as `http://localhost:3000` for a local trial.
If SMTP is configured and `APP_URL` is missing or invalid, the server logs a configuration error at startup and
skips delivery of password reset, address confirmation, address change and invite links.
With e-mail, new addresses are confirmed and people can reset their own passwords. Without it, sign-ups are not
confirmed and a forgotten password is reset by the server's owner from the command line.

### Task apps and Nextcloud

In your task app, add a CalDAV account using the server address, user name and per-device app password shown in Settings.

The task lists are served over CalDAV at `https://planner.example.com/dav/` (`/.well-known/caldav` leads there), so
DAVx⁵ with Tasks.org or OpenTasks, Thunderbird and Apple Reminders can keep them. Apps sign in with the account's
e-mail and an **app password** made in Settings → Account → Task apps, one per device. The nginx example above passes
everything through; another proxy must let the WebDAV methods (PROPFIND, REPORT, MKCALENDAR...) through.

Settings → Account → Nextcloud links the lists to a Nextcloud (its address, user name and an app password made in
Nextcloud): each list becomes a task calendar there, and changes go both ways every few minutes and soon after a change.
Time blocks from a week ago to two months ahead go to a "Time blocks" calendar there, and events moved, changed, deleted
or added in it change the plan here (all-day and repeating events are left alone). When both sides changed the same task
or block, the planner's version wins. The other calendars can be shown beside the plan, read-only.
Only the server's owner may link a Nextcloud on the server's own network.

### Command line

When e-mail is disabled, use `reset-password` below to help someone recover access.

```bash
docker compose exec planner node server/src/cli.mjs users
docker compose exec planner node server/src/cli.mjs reset-password person@example.com   # prints a temporary password (a new one is asked at sign-in)
docker compose exec planner node server/src/cli.mjs disable-2fa person@example.com
docker compose exec planner node server/src/cli.mjs make-admin person@example.com
docker compose exec planner node server/src/cli.mjs signups invite    # or: open, approve, closed
docker compose exec planner node server/src/cli.mjs approve person@example.com   # let in an account that waits for approval
docker compose exec planner node server/src/cli.mjs domains company.com,school.edu   # with open sign-ups, only these (or: none)
docker compose exec planner node server/src/cli.mjs invite 1 7        # an invite link for 1 sign-up, valid 7 days (0 = no limit)
```

### Updating

```bash
docker compose -f compose.yml pull
docker compose -f compose.yml up -d
```

For an image upgrade, first change the pinned tag in `compose.yml` to the desired release, then run the commands above.
For source builds, use `git pull` followed by `docker compose -f docker-compose.yml up -d --build`.

### Deploy behind a reverse proxy

For Nginx Proxy Manager, create an HTTPS Proxy Host for the planner, forward to its HTTP port,
enable Force SSL and forward the original Host and X-Forwarded-Proto headers. In Advanced,
use `client_max_body_size 10m;` (or your intended backup upload limit). Do not cache `/dav/` or `/api/`.

- Verify `/.well-known/caldav` returns **301** to `/dav/` on the same HTTPS host; do not send it to Nextcloud.
- Pass OPTIONS, GET, HEAD, PUT, PROPFIND, REPORT, MKCALENDAR, PROPPATCH and DELETE unchanged.
- Preserve Authorization, Content-Type, Depth, If-Match and If-None-Match request headers, ETag response headers and XML/calendar bodies.
- Avoid proxy authentication or method restrictions on `/dav/`; use a planner app password in DAVx5.
- Test discovery, task creation, update with ETag, stale ETag (412), and deletion through the public HTTPS address.
- In DAVx5, select each Nextcloud list from one account only. Synced lists are hidden on the planner's direct CalDAV by default; Settings → Account → Nextcloud can explicitly publish individual lists with a duplicate warning.
- Set `TZ` to the planner's intended timezone. New timed tasks are exported in UTC; imported timezone definitions and unchanged dates are preserved.

For split DNS (a public Nextcloud hostname resolving to a LAN address), the server owner may link
Nextcloud directly. For ICS subscriptions, set `CALENDAR_PRIVATE_HOSTS=cloud.example.org`
on the planner service and restart it. Every signed-in account can use an allowlisted private ICS
hostname, and the grant covers that exact hostname on any HTTP(S) port. Redirects are re-checked on
every hop, so a redirect from an allowed host to an unlisted private host stays blocked; still, do not
list untrusted hosts. `CALENDAR_ALLOW_PRIVATE=on` is a broad switch that grants private HTTP(S) access
server-wide (for every signed-in account and any private destination) and is intended for isolated test
servers only; keep it unset in production. Default SSRF checks remain in force for all other hosts.
A private-address error can mean split DNS; ask the administrator to grant the exact calendar hostname.
Public ICS publication is read-only; keep its bearer URL secret, and use CalDAV for task edits.
Detailed feeds omit dated tasks marked `CLASS:PRIVATE` or `CLASS:CONFIDENTIAL`. Blocks linked to these tasks
show only their scheduled times and a localized “Busy” summary, with no notes or categories.

Busy-only feeds use event UIDs unique to the feed URL. The UIDs stay stable across refreshes and title edits.
The upgrade changes the UIDs for existing busy-only subscriptions once. Calendar clients may display the
entries as new events until they remove cached entries. Rotating the feed URL also changes its busy-only UIDs.

### Backups and recovery

Daily and manual `.db.gz` backups contain the entire SQLite database: accounts, documents,
authentication records, calendar tokens, push subscriptions, social data, and `meta.dav_key`.
The latter decrypts Nextcloud credentials; no separate DAV key file is needed. Treat backups
as secrets. User JSON exports contain documents only and cannot recover a server.
Deleting an account leaves its data in existing backups until those copies rotate.
Daily and manual backups share the `BACKUP_KEEP` limit. The `BACKUP_KEEP_EXTRA` limit applies separately
to uploaded backups, compressed pre-restore backups and uncompressed startup copies under `DATA_DIR`.
The oldest copies rotate first. Rotation preserves the backup just uploaded and the backup selected for restore.

Keep an off-host copy of `data/backups`. Use the same application release for recovery.
Restore validates SQLite integrity, foreign keys, required core columns and schema version
(`PRAGMA user_version`, currently 0); newer versions are rejected. Deploy configuration
(`.env`, SMTP, proxy/TLS and any external push keys) is separate and must be retained separately.

For bare Node, obtain a backup with `node server/src/cli.mjs backup`, then recover into
a **new, empty directory** (never the running server's DATA_DIR):

```sh
node server/src/cli.mjs restore-new /safe/planner-manual-DATE.db.gz /srv/planner-recovered
DATA_DIR=/srv/planner-recovered node server/src/index.mjs
```

In PowerShell set `$env:DATA_DIR='C:\planner-recovered'` before starting Node.
Stop the original server before exposing the recovered one: both can send notifications
and synchronize remote calendars. Keep the original data directory until login, documents,
CalDAV and Nextcloud have been checked. `restore-new` refuses every nonempty destination.

For Docker Compose (the service mounts `./data` at `/data`):

```sh
docker compose exec planner node server/src/cli.mjs backup
docker compose stop planner
mkdir data-recovered
docker compose run --rm --no-deps -v ./data-recovered:/recovered planner node server/src/cli.mjs restore-new /data/backups/planner-manual-DATE.db.gz /recovered
```

Change the Compose data volume to `./data-recovered:/data`, then run `docker compose up -d`.
Keep `./data` unchanged for rollback. The Server settings UI and the `restore <backup name>` CLI
stage an in-place restore for the next restart. The UI checks that the administrator's session and
authority are still valid immediately before it stages the restore. One restore can be staged at a time.
Staging saves a compressed before-restore backup, and startup snapshots the current database before
replacing it. Only one server process may use a `DATA_DIR`. Avoid running database-writing CLI commands
while the server is starting, and leave the SQLite WAL files in place.

For accounts present in both databases, an in-place restore keeps the entire current account record,
including e-mail, verification, role, approval, suspension, language, password, and two-step sign-in.
Their current passkeys, task API tokens, calendar subscriptions, and CalDAV app passwords also carry
over. Planner documents come from the backup. Accounts created since the backup are omitted. If
the live database has an active administrator, at least one of its active administrators must be
present in the backup.

Backup-only accounts return suspended with their planner data. Their administrator role, passwords,
two-step settings, recovery codes, passkeys, task API tokens, calendar subscriptions, and CalDAV app
passwords are cleared. An administrator must arrange a new password and reactivate an account before
it can sign in. The restored database keeps the live security history and appends the restore outcome.
The security log also shows the names and e-mail addresses of any accounts restored in suspension.

If startup cannot prepare the staged database, save the current copy, or reconcile the two databases,
it leaves the live database in service and moves the pending file to `restore-failed-<timestamp>.db`.
The server logs the error and records the failure in the security log if the live database opens.

Both restore methods clear every session and pending authentication token. Everyone signs in again.
When recovering into a new directory, account credentials come from the backup because there is no live account state to keep.

## Task API

Create scoped bearer tokens in **Settings → Account → API tokens** for scripts and self-hosted automations (Home Assistant, shortcuts, cron). Each token is shown once and stored only as a SHA-256 hash. Cookies are ignored on `/api/v1/*`, requests are rate-limited to 60/min per token, and request bodies are limited to 16 KB.

- `capture` scope — add a task (`POST /api/v1/tasks`, `text` ≤ 500 chars; optional `list`, `due` `YYYY-MM-DD`, `priority` `1|5|9`, `tags`):

```sh
curl -X POST https://planner.example.com/api/v1/tasks \
  -H "Authorization: Bearer $CAPTURE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"Renew domain","list":"Admin","due":"2026-12-20","priority":1,"tags":["ops"]}'
```

- `read` scope — list open tasks (`GET /api/v1/tasks`, optional `?list=` and `?due=YYYY-MM-DD`):

```sh
curl -H "Authorization: Bearer $READ_TOKEN" \
  "https://planner.example.com/api/v1/tasks?list=Admin"
```

For tasks marked `CLASS:PRIVATE` or `CLASS:CONFIDENTIAL`, the read API returns `Private task` as the title
and returns `tags: []`. The task ID, list (including custom list names), due date and priority are still visible.
Notes, location and URL are omitted for all tasks.

Uploads in the account UI are streamed to a private staging file. Two limits apply; exceeding either answers
413 and stores nothing:

- `BACKUP_UPLOAD_MAX_MB` caps the bytes sent, for a `.db.gz` and for a raw `.db` alike.
- `BACKUP_EXPAND_MAX_MB` caps the uncompressed database. A gzip may not expand past it; a raw `.db` is its
  own expanded size, so a raw file larger than this is refused too, even if it is under the upload limit.

Restoring a stored backup from the account UI applies the expand limit as well (413 if over). The offline
`restore-new` route above has no upload limit but honours `BACKUP_EXPAND_MAX_MB` for gzip and raw files
alike; raise it for that command if needed. Uploads are stored as `planner-upload-<time>-<random>.db.gz`, so
two finishing in the same second never overwrite each other. You can also put a file into `data/backups` by
hand under a `planner-upload-*.db.gz` name.

Run `node tools/e2e/backup-restore.mjs` after `npm run build` for an isolated recovery rehearsal.

### Settings

| Variable | Default | What it does |
|---|---|---|
| `APP_URL` | empty | HTTP(S) origin required for sending password reset, address confirmation, address change and invite links. Use only the scheme, host and optional port. |
| `TZ` | system timezone | IANA timezone for planner task dates and new timed CalDAV exports |
| `CALENDAR_PRIVATE_HOSTS` | empty | Comma-separated exact hostnames on private networks that every signed-in account may reach on any HTTP(S) port for ICS feeds (and DAV sync) |
| `CALENDAR_ALLOW_PRIVATE` | unset | `on` grants private-network HTTP(S) access server-wide (all accounts, any private destination); isolated test servers only |
| `SMTP_URL` | empty (e-mail off) | SMTP server for confirmations and password resets |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | Push service contact URI; set to your HTTPS site or administrator mailto address |
| `MAIL_FROM` | `Shutdown Complete <no-reply@localhost>` | Sender of those e-mails |
| `COOKIE_SECURE` | `true` in production, `false` otherwise when unset or empty | Use `true`, `1`, or `yes` for Secure sign-in cookies. Use `false`, `0`, or `no` for plain HTTP. Values are case-insensitive. Any other nonempty value stops startup. |
| `SOURCE_URL` | this repository | Link to the source code shown in the app (see License) |
| `PLANNER_PORT` | `3000` | Host port the container is published on (127.0.0.1 only) |
| `BACKUP_HOUR` | `3` | Hour (server time, 0-23) after which the daily backup is made |
| `BACKUP_KEEP` | `7` | Number of daily and manual backups kept together |
| `BACKUP_KEEP_EXTRA` | `3` | Positive count kept separately for uploaded backups, compressed pre-restore backups and uncompressed startup copies |
| `METRICS_TOKEN` | — | Serves Prometheus metrics at `/api/metrics` (see Monitoring) to `Authorization: Bearer <token>`; at least 24 characters (`openssl rand -hex 32`), otherwise the endpoint stays off |
| `BACKUP_UPLOAD_MAX_MB` | `512` | Largest backup file the account UI accepts (MB); larger uploads get 413 |
| `BACKUP_EXPAND_MAX_MB` | `2048` | Largest size an uploaded or restored `.db.gz` may expand to (MB); a bigger one gets 413 |
| `WEEKLY_HOUR` | `18` | Hour on Sunday the week-in-review e-mail is sent (with e-mail set up) |


### Mobile reminders and offline edits

Settings → Notifications → **Even when the app is closed** subscribes this device to block and task reminders.
Choose a reminder time too. HTTPS and browser notification permission are required; on iPhone install the app
on the Home Screen first. The server generates and retains VAPID keys in its database, checks reminders every
minute in the subscription's time zone and removes expired subscriptions. Push carries only an encrypted
reminder signal with the block's or task's id, never its title or schedule details: the device asks your server for the
name when the reminder arrives, and shows general words when it cannot (signed out, no connection). Tapping opens the
day's plan or the task; delivery depends on the OS and push service. Active subscriptions replace in-page block and
task notifications, while automatic focus still works. A task reminds at the time chosen in its details.
Signing out unsubscribes this browser. Set `VAPID_SUBJECT` to a real contact URI before enabling push.

Settings → Notifications also covers a subscribed device while the app is closed: a push when a focus session or a
break ends (on by default; the server reads the running phase from the day document, plans the push for its end
time, reads it again when that time comes, and re-plans on every restart), a morning "plan your day" reminder
(08:30, says how many blocks are planned) and an evening "time to shut down" reminder (the end of your workday,
else 17:30; not sent once the day's shutdown is done), each at a time of your choice in the device's time zone, with
weekends optional. An open page in front announces a phase end itself, so the service worker stays quiet then. The
notification's button ("Start break" / "Start focus", only when the next phase does not start by itself) opens the
app, where that phase starts. One account causes at most 240 pushes an hour. These need no new settings of the server.

Offline access shows the last loaded plan from the service worker cache; it is not full offline editing.
Edits are queued by account in IndexedDB (localStorage fallback), survive reloads, and retry when connectivity
or window focus returns. The status line reports waiting changes. Concurrent edits retain the existing conflict
behavior: a 409 loads the newer server copy instead of overwriting it. Home Screen shortcuts open Today, Focus,
or the new-task input.


### Calendar subscription and readable exports

To link an external calendar, use its secret iCal address: Google Calendar > Settings > calendar > Secret address in iCal format; Outlook > Settings > Shared calendars > Publish; iCloud > share the calendar as Public.

Settings > Account > Calendar subscription creates a private, read-only ICS address for calendar apps.
In a full-details feed, the Bills and Assessments switches separately opt in to unpaid bill names, dates and amounts
and upcoming course and assessment names and dates. Both switches default to off for existing and new feeds.
Busy-only feeds include only busy blocks.
Copy it when shown: only its SHA-256 hash is stored. Renewing the address immediately revokes the old one;
disable the subscription to revoke access entirely. Anyone with the address can read the feed, so keep it private.
Select your account time zone and optionally include dated tasks, then create or renew the address to save those options.
The feed contains active-column blocks from seven days ago through thirty days ahead, and optionally top-level dated tasks as all-day events.
Block times are converted from the selected zone to UTC, including daylight saving changes.

Settings > Your data also downloads Markdown (daily blocks, tasks, notes, metrics and weekly/monthly/quarterly goals),
blocks CSV, and metrics CSV. These are generated in your browser; JSON remains the full backup/import format.
CSV fields are quoted, use UTF-8 with a BOM, and spreadsheet formula prefixes are neutralised.

## Monitoring

`GET /api/health` answers `{"ok":true}` when the server and its database respond, and 503 otherwise; the image's
health check uses it. For Prometheus, set `METRICS_TOKEN` and scrape `/api/metrics` with that bearer token:

```yaml
scrape_configs:
  - job_name: shutdown-complete
    metrics_path: /api/metrics
    authorization: { type: Bearer, credentials: <METRICS_TOKEN> }
    static_configs: [{ targets: ['planner.example.org'] }]
```

It reports totals about the installation only: uptime, memory, the number of accounts, the database size, the
number and time of backups and whether the last scheduled one succeeded, and responses by status class. No names,
addresses, documents or per-account figures.

## Privacy

What the server stores, logs and sends elsewhere, and what deleting an account removes, is listed in
[Privacy and data](privacy.md).
