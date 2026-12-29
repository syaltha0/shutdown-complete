package sc.app

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import kotlinx.serialization.json.JsonObject
import sc.core.*
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

/** What the timer's buttons do, on the screen and in the notification alike. */
object Focus {
    private fun change(repo: Repo, f: (Doc) -> Doc) = repo.editDay(repo.state.value.focusDay, f)
    private val now get() = System.currentTimeMillis()

    fun start(repo: Repo, blockId: String?, label: String, minutes: Int, countUp: Boolean) =
        repo.editDay(repo.state.value.today) { startFocus(it, blockId, label, minutes, countUp, now) }
    fun startWith(repo: Repo, label: String, minutes: Int, startedAt: String = iso(now), countUp: Boolean = false, roomId: String? = null, task: JsonObject? = null, intent: String? = null, phase: String = "focus", blockId: String? = null) =
        repo.editDay(repo.state.value.today) { startFocusWith(it, label, minutes, startedAt, countUp, roomId, task, intent, phase, blockId) }
    fun restart(repo: Repo) = change(repo) { restartPhase(it, now) }
    /** Ends the focus phase counting all of it, though it did not run to its end. */
    fun finishFull(repo: Repo) { change(repo) { skipFocus(it, true, now) }; finish(repo, early = false) }
    fun toggle(repo: Repo) = change(repo) { d -> activeFocus(d)?.let { if (isPaused(it)) resumeFocus(d, now) else pauseFocus(d, now) } ?: d }
    fun extend(repo: Repo) = change(repo) { extendFocus(it, 5, now) }
    fun earlier(repo: Repo, minutes: Int) = change(repo) { beganEarlier(it, minutes, now) }
    /** The phase as it was, after a change that is taken back; one that has gone on since is left alone. */
    fun restore(repo: Repo, a: JsonObject) = change(repo) { d -> if (activeFocus(d)?.str("phase") == a.str("phase")) d.with("focus" to d.child("focus")!!.with("active" to a)) else d }
    fun cancel(repo: Repo) = change(repo, ::cancelFocus)

    /** Ends the phase and writes its minutes where they belong. */
    fun finish(repo: Repo, early: Boolean, startedAt: String? = null): Finish {
        val date = repo.state.value.focusDay
        var done: Finished? = null
        repo.editDay(date) { d -> finishPhase(d, date, repo.state.value.settings, now, early, startedAt).also { done = it }.day }
        done?.listed?.let { (id, minutes) -> repo.edit("inbox") { d -> changeTask(d, "items", id) { it.with("spent" to (it.int("spent") ?: 0) + minutes) } } }
        return done?.result ?: Finish.None
    }
}

object Alarms {
    private const val FOCUS = 1
    private const val REMIND = 2
    /** A reminder this late is no news any more. */
    private const val LATE_MIN = 20L

    private fun prefs(context: Context) = context.getSharedPreferences("alarms", Context.MODE_PRIVATE)
    private fun ms(t: LocalDateTime) = t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    private fun local(ms: Long) = LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault())

    private fun next(context: Context, from: LocalDateTime, to: LocalDateTime): List<Reminder> {
        val s = context.repo.state.value
        if (!s.available) return emptyList()
        val plans = s.docs.asSequence().filter { it.key.startsWith("day:") }.mapNotNull { (key, entry) ->
            entry.value?.let { key.drop(4) to it }
        }
        return reminders(from, to, s.settings, if (featureOn(s.settings, "inbox")) s.inbox else null, s::day, s::doc, plans)
    }

    /** Sets the timer's end and the next reminder, and keeps the timer's notification true. */
    @Synchronized fun refresh(context: Context) {
        val s = context.repo.state.value
        val a = activeFocus(s.doc("day:${s.focusDay}"))?.takeIf { s.available }
        val end = a?.let(::phaseEnd)
        if (a != null && end != null && end <= System.currentTimeMillis() && ended(context, a)) return refresh(context)
        set(context, FOCUS, end)
        Notify.timer(context, a, end)
        val now = LocalDateTime.now()
        set(context, REMIND, next(context, maxOf(now.minusMinutes(1), said(context)), now.plusHours(36)).firstOrNull()?.let { ms(it.at) })
    }

    private fun said(context: Context): LocalDateTime = local(prefs(context).getLong("said", 0))

    private fun set(context: Context, code: Int, at: Long?) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val intent = PendingIntent.getBroadcast(context, code, Intent(context, AlarmReceiver::class.java).setAction("alarm.$code"), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        if (at == null) return alarms.cancel(intent)
        // to the second: a timer that ends a minute late is broken. Without the permission the system picks a moment nearby.
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
    }

    /** False when nothing ended after all (another device was first), so refresh() cannot go round for ever. */
    private fun ended(context: Context, a: JsonObject): Boolean {
        val late = System.currentTimeMillis() - (phaseEnd(a) ?: 0)
        val result = Focus.finish(context.repo, early = false, startedAt = a.str("startedAt"))
        // ended hours ago on a phone that was off: recorded, but nothing to ring about
        if (result != Finish.None && late < LATE_MIN * 60_000 && context.repo.state.value.settings.child("notify")?.bool("focus") != false) Notify.phaseEnded(context, result)
        if (result == Finish.Logged) Ambient.stop(context)
        return result != Finish.None
    }

    fun fired(context: Context) {
        val now = LocalDateTime.now()
        val from = maxOf(said(context), now.minusMinutes(LATE_MIN))
        for (r in next(context, from, now)) when (r.kind) {
            Remind.AutoFocus -> context.repo.state.value.let { s -> activeBlocks(s.day(s.today)).find { it.id == r.title }?.takeIf { activeFocus(s.doc("day:${s.focusDay}")) == null }?.let { Focus.start(context.repo, it.id, it.str("label").orEmpty(), focusSettings(s.settings).int("focusMin") ?: 25, false) } }
            Remind.Break -> context.repo.state.value.let { s ->
                val a = activeFocus(s.doc("day:${s.focusDay}"))
                if (a?.str("roomId") == null) {
                    if (a != null) Focus.finish(context.repo, early = true)
                    Focus.startWith(context.repo, r.title.ifEmpty { context.getString(R.string.phase_long) }, r.end ?: 15, phase = "long")
                    Notify.reminder(context, r)
                }
            }
            else -> Notify.reminder(context, r)
        }
        prefs(context).edit(commit = true) { putLong("said", ms(now)) }
        refresh(context)
    }
}

/** Alarms, the timer's buttons in the notification, and a restart of the phone (which forgets alarms). */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            TOGGLE -> Focus.toggle(context.repo)
            FINISH -> Focus.finish(context.repo, early = true)
        }
        Alarms.fired(context)
    }

    companion object {
        const val TOGGLE = "sc.app.TOGGLE"
        const val FINISH = "sc.app.FINISH"
    }
}

object Notify {
    const val TIMER = "timer"
    private const val ENDED = "ended"
    /** the end of a phase with the account's own bell: the channel itself stays silent */
    private const val BELL = "bell"
    private const val REMINDERS = "reminders"
    private const val TIMER_ID = 1
    private const val ENDED_ID = 2

    fun channels(context: Context) {
        fun channel(id: String, name: Int, importance: Int) = NotificationChannel(id, context.getString(name), importance)
        context.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(
            channel(TIMER, R.string.channel_timer, NotificationManager.IMPORTANCE_LOW),
            channel(ENDED, R.string.channel_ended, NotificationManager.IMPORTANCE_HIGH).apply {
                enableVibration(true)
                setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
            },
            channel(BELL, R.string.channel_bell, NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true); setSound(null, null) },
            channel(REMINDERS, R.string.channel_reminders, NotificationManager.IMPORTANCE_DEFAULT),
        ))
    }

    fun allowed(context: Context) = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun open(context: Context, screen: String, taskId: String? = null): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).setAction(MainActivity.OPEN + screen).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        // Extras alone do not distinguish two pending intents. Keep each task's tap bound to its own id.
        if (taskId != null) intent.data = android.net.Uri.Builder().scheme("sc").authority("task").appendPath(taskId).build()
        return PendingIntent.getActivity(context, screen.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun build(context: Context, channel: String, title: String, text: String?, screen: String, taskId: String? = null) = NotificationCompat.Builder(context, channel)
        .setSmallIcon(R.drawable.ic_mark).setContentTitle(title).setContentText(text).setContentIntent(open(context, screen, taskId)).setAutoCancel(true)

    private fun post(context: Context, id: Int, n: Notification, tag: String? = null) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        NotificationManagerCompat.from(context).notify(tag, id, n)
    }

    private fun button(context: Context, action: String): PendingIntent = PendingIntent.getBroadcast(context, action.hashCode(),
        Intent(context, AlarmReceiver::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun phaseName(context: Context, a: JsonObject) = context.getString(if (a.str("phase") == "focus") R.string.phase_focus else if (a.str("phase") == "long") R.string.phase_long else R.string.phase_short)

    /** The running phase, counted by the system itself: no service has to stay awake for it. */
    fun timer(context: Context, a: JsonObject?, end: Long?) {
        if (a == null) return NotificationManagerCompat.from(context).cancel(TIMER_ID)
        val label = a.str("label").orEmpty()
        val n = build(context, TIMER, label.ifEmpty { phaseName(context, a) }, if (label.isEmpty()) null else phaseName(context, a), "focus")
            .setAutoCancel(false).setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setRequestPromotedOngoing(true)
        if (end != null) {
            val started = millis(a.str("startedAt")) ?: end
            n.setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(!isCountUp(a)).setWhen(if (isCountUp(a)) started else end)
        } else {
            val s = secondsLeft(a, 0).let { if (isCountUp(a)) FLOWTIME_MAX * 60 - it else it }
            n.setShowWhen(false).setContentText(context.getString(R.string.paused_at, clockOf(s)))
        }
        n.addAction(0, context.getString(if (end == null) R.string.resume else R.string.pause), button(context, AlarmReceiver.TOGGLE))
        n.addAction(0, context.getString(if (a.str("phase") == "focus") R.string.finish else R.string.end_break), button(context, AlarmReceiver.FINISH))
        post(context, TIMER_ID, n.build())
    }

    fun phaseEnded(context: Context, result: Finish) {
        if (inQuietHours(context.repo.state.value.settings, LocalDateTime.now())) return
        val a = context.repo.state.value.let { activeFocus(it.doc("day:${it.focusDay}")) }
        val over = result == Finish.BreakOver
        val text = if (a != null && !over) context.getString(R.string.break_now, a.int("plannedMin") ?: 0) else null
        val f = focusSettings(context.repo.state.value.settings)
        // "sound" off means quiet; a chosen bell is rung here, the usual one by the phone's own sound
        val own = f.bool("sound") == false || f.str("bell") != null || f.num("volume") != null
        if (allowed(context) && f.bool("sound") != false && own) Bell.ring(f)
        if (allowed(context) && f.flag("voice")) Bell.say(context, context.getString(if (over) R.string.w_focusOptions_focusVoice else R.string.w_focusOptions_breakVoice))
        post(context, ENDED_ID, build(context, if (own) BELL else ENDED, context.getString(if (over) R.string.break_over else R.string.focus_over), text, "focus")
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH).build())
    }

    /** One to see that they arrive. */
    fun test(context: Context) = post(context, 3, build(context, REMINDERS, context.getString(R.string.w_notif_test), null, "settings").build(), tag = "test")

    fun reminder(context: Context, r: Reminder) {
        // A delayed alarm or scheduled break may fire after quiet hours have started.
        val state = context.repo.state.value
        if (inQuietHours(state.settings, LocalDateTime.now()) ||
            state.settings.flag("quietAfterShutdown") && state.day(state.today).child("shutdown")?.flag("done") == true) return
        val title = r.title.ifEmpty { context.getString(if (r.kind == Remind.Morning) R.string.remind_morning else if (r.kind == Remind.Break) R.string.phase_long else if (r.kind == Remind.Evening) R.string.remind_evening else R.string.untitled) }
        val time = r.start?.let { clock(context, it) + (r.end?.let { e -> "–" + clock(context, e) }.orEmpty()) }
        val text = when (r.kind) {
            Remind.Block -> time
            Remind.Task -> context.getString(R.string.due_at, if (r.date == null || r.date == context.repo.state.value.today) time else "${dateText(context, r.date!!, "EEEEdMMMM")}, $time")
            Remind.Habit -> context.getString(R.string.tab_habits)
            Remind.Morning -> context.getString(R.string.remind_morning_text)
            Remind.Evening -> context.getString(R.string.remind_evening_text)
            Remind.Routine -> context.getString(R.string.w_routines_pushTitle)
            Remind.Bills -> context.getString(R.string.w_nav_bills)
            Remind.Break -> r.end?.let { context.getString(R.string.break_now, it) }
            Remind.AutoFocus -> null
        }
        post(context, 3, build(context, REMINDERS, title, text, r.screen(), r.taskId)
            .setCategory(NotificationCompat.CATEGORY_REMINDER).build(), tag = r.id)
    }
}

internal fun Reminder.screen(): String = when (kind) {
    Remind.Habit -> "habits"
    Remind.Evening -> "shutdown"
    Remind.Task -> plan?.let { "day/$it" } ?: "inbox"
    Remind.Block -> plan?.let { "day/$it" } ?: "today"
    Remind.Routine -> "routines"
    Remind.Bills -> "bills"
    Remind.Break -> "focus"
    else -> "today"
}
