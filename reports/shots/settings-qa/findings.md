# Settings QA findings

The browser tests use disposable accounts and real server routes. Phone coverage uses Chromium touch emulation at 390 × 844.

## 1. Guided tour and Review setup

Passed in English and Turkish at desktop and phone sizes in `settings-onboarding.mjs`. The test visits all nine tour steps, checks back navigation and viewport fit, finishes the tour, and verifies the return to Data & help and the saved dismissal. It then opens Review setup from the same menu, goes back a step, finishes setup, and verifies the saved profile after reload.

## 2. Planner preferences

`settings-planner-effects.mjs` exercises the Settings controls and checks their effects in the planner. The added checks cover both start screens, both clock formats on the Day grid, three numeric date formats in the Day heading, notes spellcheck in Day, Week, Month and Quarter, and workload warnings above the limit, at the limit and when disabled. Feature coverage includes route and navigation changes plus the Focus and Month controls for focusing together and exam planning. The existing checks cover timetable edits, theme and motion on Day, language, carry offers and automatic carry, metrics, focus length, rituals, templates, calendar subscriptions and import/restore.

Existing `week-start.mjs` checks Monday, Sunday and Saturday in Week, Month, Metrics and Habits. `settings-research.mjs` covers language-default dates, capture destination and ordering, and time-zone notices.

The Overview tomorrow card formatted its time directly as 24-hour text. It now uses the shared clock formatter, and the test checks both formats on the day grid and the Overview card. See `client/src/components/overview/Ahead.tsx:90`.

Turning off Long-term plans redirected Month, Quarter and Year routes while still surfacing links and commands for those destinations. The desktop rail, calendar view picker, Week and Overview links, countdown exam links, shortcuts and command palette now respect the flag. See `client/src/App.tsx:329`, `client/src/components/CalendarView.tsx:18`, `client/src/screens/Week.tsx:57`, `client/src/components/overview/Ahead.tsx:29`, `client/src/components/overview/Weeks.tsx:13`, `client/src/screens/Countdown.tsx:164`, `client/src/components/Shortcuts.tsx:61` and `client/src/components/CommandPalette.tsx:36`.

## 3. Passkey and two-step errors

`settings-account.mjs` checks the cancellation message and retries enrollment with a virtual WebAuthn authenticator, removes the last key and reloads, then checks the wrong-code message and retries with a code calculated from the displayed TOTP secret. The password-only disable form checks the error message, retries, and verifies the disabled state after reload. Chromium's native prompt dismissal is simulated at the browser credential API boundary.

The password-only two-step confirmation previously used the login error for both e-mail and password. The form now uses the existing localized current-password error for a rejected password. The menu action opens the form with standard styling, and the final Turn off button retains the danger styling. See `client/src/screens/AccountSettings.tsx:249` and `:258`.

## 4. Server confirmations

`settings-account.mjs` checks reload persistence for invitation-request approval and rejection, password-policy confirmation, and account suspend, reactivate, sign out sessions, require password reset, promote, demote and delete. `settings-backup-confirmation.mjs` covers cancel, password failure and restore across a server restart. It uses a separate disposable server so other account operations cannot exhaust the shared password confirmation quota before the restore.

The backup action menu marked Restore as dangerous before it opened the confirmation. The final submit button remains the point that uses the danger styling. See `client/src/screens/ServerStatus.tsx:103`.

The targeted runs reported four passing onboarding scenarios, 89 Planner effect checks, 120 Account and Server checks, and a passing backup confirmation and restore scenario.
