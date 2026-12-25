# Development

Node 24 or newer.

```bash
npm install
npm run dev:server      # API on :3000
npm run dev:client      # Vite on :5173, proxies /api to :3000
```

Open `http://localhost:5173` and create the first account. The server is Hono on Node with the built-in `node:sqlite`;
the client is React + TypeScript built with Vite (type checking uses the native TypeScript 7 compiler). Every
visible string lives in paired files, `client/src/lib/words/en/<area>.tsx` and `client/src/lib/words/tr/<area>.tsx`
(sign-in screens: `client/src/lib/i18n-auth.ts`); the Turkish type follows the English one, so a missing key is a type
error. `npm run build` also writes brotli and gzip copies of the built scripts and styles
(`client/scripts/compress.mjs`), which the server sends to browsers that accept them.

```
client/   React app (screens, components, the shared document store in lib/useDoc.ts)
server/   API, accounts, sessions and passkeys (src/index.mjs, db.mjs, auth.mjs, webauthn.mjs, mail.mjs, cli.mjs),
          CalDAV and Nextcloud sync (caldav.mjs, vtodo.mjs, davsync.mjs, plansync.mjs), backups, week in review, friends and teams
deploy/   nginx example
tools/    recorder, screenshots and browser tests (below)
```

### Tools

The tools drive the built app in a real browser (Chrome, Edge or Chromium; set `CHROME_PATH` if it is somewhere
unusual). Each one starts its own throwaway server with a demo account in a temporary folder and deletes it when it
is done, so your own planner is never touched. Build first: `npm run build`.

A new browser check in `tools/e2e/` runs in the full suite only once its name is listed in `tools/e2e/run.mjs`.

| Command | What it does |
|---|---|
| `npm run test:e2e` | Browser checks of passkeys, templates, task drag, printing, the dark theme, the sign-in tutorial, the PWA files, creating an account (bot protection, the e-mail hint, the first-run setup, invites), calendars, shortcuts, undo, weekly planning, task lists, CalDAV and Nextcloud sync, the week in review, backups and the first-run setup at every screen size |
| `node tools/e2e/a11y-axe.mjs` | axe-core WCAG 2.2 A/AA check of the main screens in light and dark, desktop and phone (also part of the full suite) |
| `node tools/css-parity.mjs before <demo URL> <folder>` (then `after`) | Screenshots every screen of a running demo before and after a stylesheet change; the `after` run compares them pixel by pixel |
| `npm run tutorial:record` | Re-records the sign-in tutorial in every language (`-- --lang tr` for one) and renders the film. Needs ffmpeg (`FFMPEG_PATH`, Playwright's copy, or on the `PATH`). Run it after a UI change, then `npm run build` again |
| `npm run tutorial:render` | Renders the film again from the last recording (kept in `tools/tutorial/.cache/`), to change how it looks without recording again; `-- --stills 2,9.5 --out <dir>` writes just those frames, `-- --probe` prints where the camera looks |
| `node tools/screenshots.mjs` | Retakes the README screenshots in `docs/screenshots/` |
| `node tools/render-banner.mjs` | Renders the README banner from `docs/banner/banner.html` (design A; design B is kept beside it in `docs/banner/`) |
| `node tools/render-showcase.mjs` | Puts the README showcase together (desktop and phone, light and dark) from `docs/screenshots/`; run `tools/screenshots.mjs` first |
| `node tools/serve-demo.mjs` | A signed-in demo planner on `http://localhost:3200`, for design inspectors and quick looks (`?theme=dark` switches the theme) |
| `node tools/android-vectors.mjs` | Recomputes the cases the Android app's rules are tested against, from the web client's code. Run it after changing merging, quick add, repeats, habits or the timer |
| `node tools/android-demo.mjs` | A throwaway planner for trying the Android app in an emulator |
| `node tools/make-icons.mjs` | Redraws the app icons in `client/public/icons/` |

The tutorial is made in two passes. `tools/tutorial/record.mjs` drives the real app through five short scenes and
keeps the raw screen frames, where the cursor went and what each step is about. `tools/tutorial/render.mjs` then draws
every frame of the finished film in `compositor.html`: the app as a window on a quiet backdrop, a title card for each
chapter, a spring camera that moves in on the action, a soft spotlight, the cursor and a caption for each step. The
sign-in page only plays the result (`client/public/tutorial/<lang>/tutorial.webm`, its `poster.jpg`, and
`tutorial.json` with the chapter times for the progress bars). The words of the cards and captions live in
`client/src/lib/reel.ts`; after changing them, `npm run tutorial:render` is enough.

