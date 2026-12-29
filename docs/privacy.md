# Privacy and data

Shutdown Complete runs on your server and keeps everything in one SQLite database in `DATA_DIR`. It has no
analytics, no tracking, no advertising and no calls home. This page is for whoever runs an installation: what is
stored, for how long, what leaves the server, and what deleting an account removes. It is a description of the
software, not legal advice; your own obligations depend on where and for whom you run it.

## What each account stores

- **The account:** name, e-mail address, language, account flags (owner, suspended, verified), a scrypt password
  hash, the two-step secret and hashed recovery codes, and the public half of each passkey.
- **The planner:** the documents the person writes — days, weeks, months, quarters, the year, tasks and lists,
  notes, boards, habits, metrics, focus sessions, and, when those features are turned on, bills and grades.
- **Sessions:** a hash of the session token, the browser's user agent (at most 300 characters) and the last IP
  address seen. Sessions end after 12 hours, or 30 days with "remember me", counted from last use; expired
  sessions and one-time tokens are removed at startup and every hour.
- **Credentials for other apps:** calendar feed links, task API tokens and CalDAV app passwords are stored as
  hashes only; the plain value is shown once, when it is made.
- **Sharing:** friend links, focus rooms, team memberships and team documents. A team keeps its last 50 history
  entries, with the names they had then, until they are replaced or the team is deleted.
- **Push notifications:** the browser's push endpoint, its keys and the time zone, until the device is removed,
  the push service reports it gone, or the account is deleted. Push messages are encrypted; the push service sees
  only that a message was sent.
- **Nextcloud sync:** the server address, user name and the password encrypted at rest, and the last ten sync
  results.

## Logs

- **Security log** (Settings → Server): sign-ins, failed sign-ins, password and two-step changes, administrator
  actions — with time, the accounts involved, the IP address and a short device description. At most 1,000
  entries, each kept 90 days.
- **Process output** (what `docker logs` shows): server start, configuration warnings, backup and restore events
  (with the account id and backup name), and sync errors (account id and an error code). It does not contain
  e-mail addresses or passwords. How long it is kept depends on your Docker or system log settings.
- **Your reverse proxy:** calendar feed addresses and e-mail confirmation links carry a secret in the URL. If your
  proxy writes access logs, treat them as sensitive or leave those paths out of them.

## What leaves the server

Only what you set up:

- **E-mail** through your SMTP server (`SMTP_URL`): confirmations, password resets, invites, e-mail changes, and
  the weekly review for people who ask for it.
- **Calendars** a person links by their iCal address: the server fetches them; nothing is sent back.
- **Published calendar feeds:** whoever has the link sees the planner's blocks (or only busy times). Tasks, bills
  and assessments are included only when the owner turns each one on.
- **Push services** of the browser maker (Google, Mozilla, Apple, Microsoft) receive encrypted reminders, without the names of blocks or tasks: the device asks your server for those.
- **Nextcloud**, when a person connects it, receives their tasks and, unless that is turned off, their time blocks; events of the calendars they choose are read from it.

- **Metrics**, only if you set `METRICS_TOKEN`: installation totals (accounts, database size, backups, responses by
  status) for your own Prometheus; nothing about any person.

Fonts and all other assets are served by the installation itself. Every page asks search engines not to index it (robots.txt and an `X-Robots-Tag` header).

## Deleting an account

A person can delete their own account in Settings → Account; the owner can delete any account in Settings →
Server. Deleting removes, at once: the account, its sessions and credentials, its planner documents, push
devices, links to calendars and Nextcloud, friendships and its pending invites. Teams and focus rooms it owned
pass to a remaining member, or are deleted with it.

Some copies stay until they age out:

- **Backups** in `data/backups` are whole-database copies and still contain the account until they rotate
  (`BACKUP_KEEP` daily copies, `BACKUP_KEEP_EXTRA` uploads and pre-restore copies).
- **The security log** keeps its entries about the account (ids and IP addresses) for up to 90 days.
- **Team history** keeps the name the person had in entries written before they left.
- **Elsewhere:** e-mail already sent, calendars that subscribed to a published feed, and Nextcloud keep what they
  received.

## Export

Everyone can download their whole planner as JSON in Settings → Your data (also Markdown and CSV), and import
the JSON on another installation.
The owner can download a full server backup in Settings → Server.
