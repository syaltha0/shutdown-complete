# Shutdown Complete for Android

A native app (Kotlin, Jetpack Compose) for a planner you already run. It needs Android 8 or later. Accounts, boards,
goals and settings stay on the web; the app has what a day needs: the plan, tasks, focus, habits and the shutdown.

- **Offline.** Every edit is kept on the phone first and sent when the server can be reached, also while the app is
  closed. Edits from other devices are merged by the web client's rules; when two devices changed the same thing, you
  choose which stays.
- **Focus timer.** The phase ends on time with the screen off, and a phase started on the web can be paused or ended
  here.
- **Reminders** for blocks, tasks, habits, the morning and the evening follow the choices made on the web. They are
  set on the phone itself, so they need no push service. If the web planner also sends push messages to the same phone,
  turn those off in the browser to avoid hearing everything twice.

## Build

You need JDK 21 and the Android SDK (`ANDROID_HOME`, or `sdk.dir` in `local.properties`).

```
./gradlew :app:assembleDebug     # app/build/outputs/apk/debug
./gradlew :core:test             # the planner's rules, against the web client's answers
```

For a release build, put a `keystore.properties` next to this file with `storeFile`, `storePassword`, `keyAlias` and
`keyPassword`, then run `./gradlew :app:assembleRelease`. The file is ignored by git. Keep the key: Android only
updates an installed app with the same one.

## How it is built

- `core/` holds the rules as plain Kotlin: merging, the task line, repeats, habits, the timer, reminders. Documents
  stay JSON, so fields this version does not know survive an edit. `tools/android-vectors.mjs` computes the test cases
  from the web client's code; run it when one of those rules changes.
- `app/` holds storage and the exchange with the server (`Repo.kt`), alarms and notifications (`Alarms.kt`), the widget
  and the screens (`ui/`). It uses the same HTTP API and session as the web client.

`node tools/android-demo.mjs` starts a throwaway planner that an emulator can sign in to.

Passkeys do not work in the app; sign in with your password and, when it is on, a two-step code.
