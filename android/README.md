# Shutdown Complete for Android

A native app (Kotlin, Jetpack Compose) that works on its own or with your own server. It needs Android 8 or later.
With a server it covers the same screens as the mobile web client, including the overview and its cards, the day with its blocks, week, month, quarter and year, tasks,
boards, focus with friends and sound, habits, metrics, countdowns and exams, grades, bills, routines, values, the time
report, search and the shutdown, and every setting of the planner, the account and the server.

- **On this device.** Choose **Use on this device** on the first screen. No server, account, sync or automatic
  backup is required. Your plans stay in a separate SQLite database on the phone. Uninstalling the app or clearing
  its storage deletes them. You can export a JSON file from Settings → Data if you want a copy.
  Connecting to a server from Settings leaves the local planner intact and uploads nothing from it.
  To reopen it, sign out of the server and choose **Use on this device** again. Only the active planner drives
  reminders and the widget. Shared boards, friends, calendar feeds and account management need a server.
- **With a server.** Every edit is kept on the phone first and sent when the server can be reached, also while the app is
  closed. Edits from other devices are merged by the web client's rules; when two devices changed the same thing, you
  choose which stays.
- **Focus timer.** The phase ends on time with the screen off, and a phase started on the web can be paused or ended
  here.
- **Reminders** run on the phone, even offline. If you also enabled web push on this phone, turn it off in the
  browser to avoid duplicate alerts. See [Phone notifications](#phone-notifications) for triggers and actions.
- **Do Not Disturb while focusing**, for whoever turns it on: silent with the session, back in the breaks.
- **Widgets** for today's plan, the habits and the focus timer, and tasks added by voice.
- **Buttons in the Quick Settings panel.** Add a task, a block or a note in a small sheet over the app you are in, tick
  habits, start or pause focus and its sound in place, and see the current block and whether the day is closed. Add
  them from Settings → Navigation (Android 13 or later) or with the panel's own edit button.

## Phone notifications

Android groups the alerts into channels. You can change their sound and visibility in system settings.
The phone controls the layout, including how much text fits before you expand a notification.

- **Blocks and breaks.** A block shows its time range and type at the lead time you chose. Expand for notes.
  Snooze for ten minutes or start focus on an eligible block. Scheduled breaks show their duration.
- **Tasks.** A task needs a due date, a time and a reminder. The alert shows the deadline, estimate and list
  when available. Expand for notes, mark the task done or snooze for an hour.
- **Habits and routines.** At the scheduled time, a habit shows its goal or streak when available.
  Increasing a count updates the progress bar for positive goals. A routine shows the step count and
  planned duration. Expand it for the numbered steps.
- **Morning, evening and bills.** On workdays the morning summary previews the schedule. With bills enabled,
  manual payments due today arrive separately. You can mark a single bill paid. The evening reminder
  summarizes open tasks and focus time unless you already closed the day.
- **Focus.** The ongoing timer shows the current phase and lets you control it within the session rules.
  Session and break endings can alert you separately. Automatic focus starts the timer without a separate alert.

Snoozing affects only this phone. It leaves the plan unchanged. After marking an item complete, you have
15 seconds to undo it. The test button in notification settings sends one sample through the task channel.

## Build

You need JDK 21 and the Android SDK (`ANDROID_HOME`, or `sdk.dir` in `local.properties`).

```
./gradlew :app:assembleDebug     # app/build/outputs/apk/debug
./gradlew :app:testDebugUnitTest # server discovery and local planner behavior
./gradlew :core:test             # the planner's rules, against the web client's answers
```

For a release build, put a `keystore.properties` next to this file with `storeFile`, `storePassword`, `keyAlias` and
`keyPassword`, then run `./gradlew :app:assembleRelease`. The file is ignored by git. Keep the key: Android only
updates an installed app with the same one.

## How it is built

- `core/` holds the rules as plain Kotlin: merging, the task line, repeats, habits, the timer, reminders. Documents
  stay JSON, so fields this version does not know survive an edit. `tools/android-vectors.mjs` computes the test cases
  from the web client's code; run it when one of those rules changes.
- `app/` holds storage and the exchange with the server (`Repo.kt`), alarms (`Alarms.kt`), notifications and their
  buttons (`Notify.kt`), the widgets (`Widget.kt`, `SmallWidgets.kt`),
  the Quick Settings buttons (`Tiles.kt`, their sheets in `QuickActivity.kt`) and the screens (`ui/`). It uses the same HTTP API and session as the web client.
- Words the app shares with the web client are named after their place in the web's dictionaries
  (`R.string.w_weekPlan_title` is `weekPlan.title`). `tools/android-words.mjs` writes `values/web.xml` and
  `values-tr/web.xml` from the names the code uses; run it after using a new one.

`node tools/android-demo.mjs` starts a throwaway planner that an emulator can sign in to.

Passkeys belong to a site, so the app uses the browser for them: "Sign in with a passkey" opens the planner there, and the
browser hands the app a code that only the app that asked can use, once and within two minutes. This needs HTTPS.
