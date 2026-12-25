<p align="center">
  <img src="docs/banner-light.png" alt="Shutdown Complete — Plan with intention. Finish with peace of mind." width="900">
</p>

<h3 align="center">Plan by the hour, revise when the day breaks, and close the day with a shutdown ritual, on your own server.</h3>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> •
  <a href="docs/self-hosting.md"><b>Self-hosting</b></a> •
  <a href="docs/features.md"><b>Features</b></a> •
  <a href="docs/development.md"><b>Development</b></a> •
  <a href="https://github.com/syaltha0/shutdown-complete/releases"><b>Releases</b></a>
</p>

<p align="center">
  <a href="https://github.com/syaltha0/shutdown-complete/actions/workflows/ci.yml"><img src="https://github.com/syaltha0/shutdown-complete/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/syaltha0/shutdown-complete/actions/workflows/codeql.yml"><img src="https://github.com/syaltha0/shutdown-complete/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/syaltha0/shutdown-complete"><img src="https://api.scorecard.dev/projects/github.com/syaltha0/shutdown-complete/badge" alt="OpenSSF Scorecard"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-black" alt="License: AGPL-3.0"></a>
</p>

<img src="docs/showcase-light.jpg" alt="The day as time blocks on a desktop, and the focus timer on a phone">

## A day, start to shutdown

The planner follows one day the way the paper method does: a plan in the morning, a new plan when the first one
breaks, focused work inside the blocks, and a ritual that closes the day so the evening is yours.

### Morning: give every hour a job

The overview shows the day as a line through the hours, what is left to do, the week so far and what is coming up.

<img src="docs/screenshots/home.jpg" alt="The overview: today's blocks, what is left to do, the week and what is coming up">

### When the plan breaks, draw a new one

*Revise from now* crosses out the rest of the day and redraws it in the next column (up to four on a day). Metrics,
tasks and notes stay beside the grid.

<img src="docs/screenshots/day.jpg" alt="The day with its first plan crossed out and a revision beside it">

### Work inside the block

A focus timer runs in the block you are in, or in a quiet full-screen room with rain, waves or a fire. Time spent in
deep blocks fills your deep focus metric by itself.

<img src="docs/screenshots/focus.jpg" alt="The focus timer with today's goal, sessions and four weeks of focus">

### Evening: schedule shutdown, complete

A short ritual of your own steps checks what is still open, moves it on, looks at tomorrow and ends with the words
the app is named after.

<img src="docs/screenshots/shutdown.jpg" alt="The shutdown ritual with the day's metrics, open tasks and the week's plan">

## Beyond the day

Weeks, months, quarters and the year are planned at their own scale, each showing the one above it. The year keeps
every day's focus in one heatmap.

<table>
  <tr>
    <td><img src="docs/screenshots/month.jpg" alt="The month with goals, dates to remember and a calendar"></td>
    <td><img src="docs/screenshots/year.jpg" alt="The year with a focus heatmap"></td>
  </tr>
</table>

## Also in the box

- **Tasks that travel.** Lists with repeats, subtasks, saved filters and a trash; phone and desktop task apps keep
  them over CalDAV, and they can stay in step with Nextcloud.
- **Habits and metrics.** Yes-or-no habits as a month grid with streaks, and any number you want to watch over weeks.
- **For study, work and the rest of life.** Turn on only what you need, grouped in Settings by study, work and
  life, each switch open to anyone: course grades with weighted averages and what you need on what is left; a time
  report of where your hours went by project and kind, with a CSV export; routines you run step by step; and bills
  and subscriptions with what is still to pay this month.
- **Other people.** Multiple accounts, invites and sign-up approval; focus together with friends; boards for shared
  projects.
- **Your server.** Daily backups you can restore, push notifications, two-step sign-in and passkeys, and the last
  plan offline when installed on a phone.
- **Two languages.** The whole app speaks English and Türkçe, in light and dark.
- **Accessible.** Keyboard first, screen-reader names that match the screen, high-contrast and "more contrast"
  support, checked against WCAG 2.2 AA in the test suite.
- **Private by design.** No analytics, no tracking and no requests to other services: even the typeface ships with
  the app. What is stored and for how long is in [Privacy and data](docs/privacy.md).

Everything else is listed in [docs/features.md](docs/features.md).

| On your device | Support and requirements |
| --- | --- |
| Install as a PWA | Android: Chrome → Install app. iPhone: Safari → Share → Add to Home Screen. Use HTTPS. |
| Android app | A native app for Android 8 and later is in [`android/`](android/README.md): the day, tasks, focus, habits and shutdown, with full offline editing, a widget and exact alarms. Build it from source. |
| Offline | On the web, view the last loaded plan; pending changes are queued and retried when connected. This is not full offline editing. |
| Push reminders | HTTPS, browser permission and VAPID keys are required. Keys are generated and stored by the server; set `VAPID_SUBJECT` to a contact URI and `APP_URL` to your public HTTPS address in `.env`. On iPhone, install on the Home Screen first. |

## Quick start

### 1. Run the prebuilt image (recommended)

You need Docker with Compose v2.24 or newer. The supplied [GHCR Compose file](deploy/compose.ghcr.yml) pins version `0.9.1`:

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

Open `http://localhost:3000` and create the owner account on the setup screen. HTTPS, e-mail, CalDAV, backups and
every setting are in the [self-hosting guide](docs/self-hosting.md).

| Backup setting | Default | Copies retained |
| --- | --- | --- |
| `BACKUP_KEEP` | `7` | Daily and manual backups combined |
| `BACKUP_KEEP_EXTRA` | `3` | Separate limits for uploads, compressed pre-restore backups, and uncompressed startup copies |
| `METRICS_TOKEN` | — | Set (24+ characters, e.g. `openssl rand -hex 32`) to serve Prometheus metrics at `/api/metrics` to a scraper that sends it as a bearer token; unset or shorter, the endpoint does not exist |

### 2. Build from source

After cloning and configuring `.env` as above, use the repository build instead:

```bash
docker compose -f docker-compose.yml up -d --build
```

Without Docker it needs only Node 24: see [Run it without Docker](docs/self-hosting.md#run-it-without-docker).

> [!TIP]
> The server keeps a daily backup in `data/backups`. Copy it somewhere else too.

## Development and testing

After `npm ci` and `npm run build`, run `npm run test:e2e` for the full parallel suite or `npm run test:e2e:quick` for ten core smoke files.
Use `npm run test:e2e -- --jobs 2 --only signup,planner` to limit workers or select files; set `CHROME_PATH` to your Chromium executable.
Per-file logs and timings are saved under `reports/tmp-e2e/`; CI runs the full parallel suite.

See [Contributing](CONTRIBUTING.md) for contribution guidelines and
[Security](SECURITY.md) for private vulnerability reporting. [Privacy and data](docs/privacy.md) lists what an
installation stores, logs and sends elsewhere.

## Disclaimer

Shutdown Complete is inspired by the time-blocking method and the end-of-day shutdown ritual that Cal Newport
describes in *Deep Work* and builds into the paper *Time-Block Planner*; the app's name comes from the words that
close his ritual. It is an independent project, written from scratch, and it is not affiliated with or endorsed by
Cal Newport or the planner's publishers. If the method works for you, the book and the paper planner are worth a look.

## License

Free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). If you run a modified
version for other people over a network, you must offer them its source code; set `SOURCE_URL` to where your version
lives. Third-party code and fonts are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
