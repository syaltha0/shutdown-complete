package sc.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.edit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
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
    /** A strict focus phase runs to its end, and one shared with friends keeps their time: neither can be paused. */
    fun strict(settings: JsonObject, a: JsonObject) = a.str("phase") == "focus" && focusSettings(settings).flag("strict")
    fun fixed(settings: JsonObject, a: JsonObject) = a.str("roomId") != null || strict(settings, a)
    /** The one button of the tile and the widget: starts on the block that is on now, or on nothing in particular; then pauses and resumes. */
    fun press(repo: Repo) {
        val p = repo.state.value
        val a = activeFocus(p.doc("day:${p.focusDay}"))
        if (a != null) { if (!fixed(p.settings, a)) toggle(repo); return }
        val usual = focusSettings(p.settings).int("focusMin") ?: 25
        val minute = minuteOf(LocalDateTime.now(), p.today)
        val block = activeBlocks(p.day(p.today)).find { it.str("kind") != "personal" && minute >= (it.int("start") ?: 0) && minute < (it.int("end") ?: 0) }
        if (block != null) start(repo, block.id, block.str("label").orEmpty(), usual, false) else startWith(repo, "", usual)
    }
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

/** Reminders put off for a while. They stay on this phone: the plan itself does not move. */
object Later {
    private fun prefs(context: Context) = context.getSharedPreferences("alarms", Context.MODE_PRIVATE)
    fun all(context: Context): List<Pair<Long, Reminder>> = runCatching { Json.parseToJsonElement(prefs(context).getString("later", null) ?: "[]").jsonArray }.getOrNull().orEmpty()
        .mapNotNull { it as? JsonObject }.mapNotNull { j -> reminderOf(j)?.let { (j.num("until") ?: 0.0).toLong() to it } }
    private fun keep(context: Context, list: List<Pair<Long, Reminder>>) = prefs(context).edit(commit = true) { putString("later", json(list.map { (at, r) -> r.toJson().with("until" to at) }).toString()) }

    @Synchronized fun put(context: Context, r: Reminder, minutes: Int) = keep(context, all(context).filter { it.second.id != r.id } + (System.currentTimeMillis() + minutes * 60_000L to r))
    /** Those whose time has come; they are taken off the list. */
    @Synchronized fun take(context: Context): List<Reminder> {
        val (due, rest) = all(context).partition { it.first <= System.currentTimeMillis() }
        if (due.isNotEmpty()) keep(context, rest)
        return due.map { it.second }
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
    @Synchronized fun refresh(from: Context) {
        val context = Look.spoken(from)
        val s = context.repo.state.value
        val a = activeFocus(s.doc("day:${s.focusDay}"))?.takeIf { s.available }
        val end = a?.let(::phaseEnd)
        if (a != null && end != null && end <= System.currentTimeMillis() && ended(context, a)) return refresh(context)
        set(context, FOCUS, end)
        Hush.follow(context, a)
        Notify.timer(context, a, end)
        Notify.tidy(context)
        val now = LocalDateTime.now()
        set(context, REMIND, next(context, maxOf(now.minusMinutes(1), said(context)), now.plusHours(36)).map { ms(it.at) }.plus(Later.all(context).map { it.first }).minOrNull())
    }

    /** Whether a reminder still has something to say. */
    fun stands(context: Context, r: Reminder): Boolean = context.repo.state.value.let { s -> s.available && stillStands(r, LocalDateTime.now(), s.settings, s.inbox, s::day, s::doc) }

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
        if (result != Finish.None) context.repo.state.value.let { Hush.follow(context, activeFocus(it.doc("day:${it.focusDay}"))) }
        if (result != Finish.None && late < LATE_MIN * 60_000 && context.repo.state.value.settings.child("notify")?.bool("focus") != false) Notify.phaseEnded(context, result, a)
        if (result == Finish.Logged) Ambient.stop(context)
        return result != Finish.None
    }

    fun fired(by: Context) {
        val context = Look.spoken(by)
        val now = LocalDateTime.now()
        val from = maxOf(said(context), now.minusMinutes(LATE_MIN))
        // of those due at one moment the block and the task go last, so they stand on top
        // an alarm the system held back may come after quiet hours have begun; one put off by hand still rings
        val quiet = Notify.quiet(context.repo.state.value)
        for (r in next(context, from, now).sortedWith(compareBy({ it.at }, { -it.kind.ordinal }))) when (r.kind) {
            Remind.AutoFocus -> context.repo.state.value.let { s -> activeBlocks(s.day(s.today)).find { it.id == r.title }?.takeIf { activeFocus(s.doc("day:${s.focusDay}")) == null }?.let { Focus.start(context.repo, it.id, it.str("label").orEmpty(), focusSettings(s.settings).int("focusMin") ?: 25, false) } }
            Remind.Break -> context.repo.state.value.let { s ->
                val a = activeFocus(s.doc("day:${s.focusDay}"))
                if (a?.str("roomId") == null) {
                    if (a != null) Focus.finish(context.repo, early = true)
                    Focus.startWith(context.repo, r.title.ifEmpty { context.getString(R.string.phase_long) }, r.end ?: 15, phase = "long")
                    if (!quiet) Notify.reminder(context, r)
                }
            }
            else -> if (!quiet) Notify.reminder(context, r)
        }
        for (r in Later.take(context)) if (stands(context, r)) Notify.reminder(context, r)
        prefs(context).edit(commit = true) { putLong("said", ms(now)) }
        refresh(context)
    }
}
