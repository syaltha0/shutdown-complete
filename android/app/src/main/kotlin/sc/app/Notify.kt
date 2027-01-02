package sc.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.StyleSpan
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import sc.app.ui.cardDone
import sc.app.ui.kindName
import sc.core.*
import java.time.LocalDateTime

private fun parse(s: String?): JsonObject? = s?.let { runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull() }

/** Alarms, the buttons of the notifications, and a restart of the phone (which forgets alarms). */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val repo = context.repo
        val s = repo.state.value
        val a = activeFocus(s.doc("day:${s.focusDay}"))
        val r = parse(intent.getStringExtra(REMINDER))?.let(::reminderOf)
        val speaking = Look.spoken(context)
        when (intent.action) {
            TOGGLE -> { if (a != null && !Focus.fixed(s.settings, a)) Focus.toggle(repo); Notify.dropEnded(context) }
            FINISH -> { if (a != null && !Focus.strict(s.settings, a)) Focus.finish(repo, early = true); Notify.dropEnded(context) }
            EXTEND -> Focus.extend(repo)
            AGAIN -> {
                val was = parse(intent.getStringExtra(PHASE))
                if (a == null && was != null) Focus.startWith(repo, was.str("label").orEmpty(), focusSettings(s.settings).int("focusMin") ?: 25, task = was.child("task"), blockId = was.str("blockId"))
                Notify.dropEnded(context)
            }
            START -> if (r != null) { if (a == null) Focus.start(repo, r.ref, r.title, focusSettings(s.settings).int("focusMin") ?: 25, false); Notify.drop(context, r.id) }
            LATER -> if (r != null) { Later.put(context, r, Notify.pause(r.kind)); Notify.drop(context, r.id) }
            DONE -> if (r != null) Done.mark(speaking, r)
            UNDO -> if (r != null) { Done.undo(context, r, parse(intent.getStringExtra(WAS))); Notify.drop(context, r.id); if (Alarms.stands(context, r)) Notify.reminder(speaking, r, again = true) }
        }
        Alarms.fired(context)
    }

    companion object {
        const val TOGGLE = "sc.app.TOGGLE"
        const val FINISH = "sc.app.FINISH"
        const val EXTEND = "sc.app.EXTEND"
        const val AGAIN = "sc.app.AGAIN"
        const val START = "sc.app.START"
        const val LATER = "sc.app.LATER"
        const val DONE = "sc.app.DONE"
        const val UNDO = "sc.app.UNDO"
        const val REMINDER = "reminder"
        const val PHASE = "phase"
        const val WAS = "was"
    }
}

/** Doing what a reminder is about from the reminder itself, and taking that back. */
private object Done {
    fun mark(context: Context, r: Reminder) {
        val repo = context.repo
        val s = repo.state.value
        // the notification may be older than what was done elsewhere: a tick must not become an untick
        if (!Alarms.stands(context, r)) return Notify.drop(context, r.id)
        val was: JsonObject = when (r.kind) {
            Remind.Task -> {
                val plan = r.plan ?: r.date
                val own = s.day(plan).rows("tasks").find { it.id == r.ref }
                val t = own ?: s.inbox.rows("items").find { it.id == r.ref } ?: return
                if (own != null) repo.editDay(plan) { d -> changeTask(d, "tasks", t.id) { toggleTask(it, s.today, false) } } else repo.edit("inbox") { d -> changeTask(d, "items", t.id) { toggleTask(it, s.today, true) } }
                own?.child("card")?.let { cardDone(repo, it) }
                obj("task" to t, "own" to (own != null))
            }
            Remind.Habit -> {
                val h = s.settings.rows("metrics").find { it.id == r.ref } ?: return
                val before = s.day(r.date).child("metrics")?.get(h.id)
                repo.editDay(r.date) { tickHabit(h, it) }
                // a counted habit goes on asking until its goal is met
                if (Alarms.stands(context, r)) return Notify.reminder(context, r, again = true)
                obj("value" to before)
            }
            Remind.Routine -> { repo.edit("routines") { completeRoutine(it, r.ref, r.date) }; obj() }
            Remind.Bills -> { val b = unpaid(s.doc("bills"), r.date).singleOrNull()?.bill ?: return; repo.edit("bills") { setPaid(it, b.id, r.date, true, s.today) }; obj("bill" to b.id) }
            else -> return
        }
        Notify.done(context, r, was)
    }

    fun undo(context: Context, r: Reminder, was: JsonObject?) {
        val repo = context.repo
        if (was != null) when (r.kind) {
            Remind.Task -> was.child("task")?.let { t -> if (was.flag("own")) repo.editDay(r.plan ?: r.date) { d -> changeTask(d, "tasks", t.id) { t } } else repo.edit("inbox") { d -> changeTask(d, "items", t.id) { t } } }
            Remind.Habit -> repo.editDay(r.date) { setMetric(it, r.ref, was["value"]) }
            Remind.Routine -> repo.edit("routines") { d -> val log = d.child("log") ?: obj(); d.with("log" to log.with(r.date to log.strings(r.date) - r.ref)) }
            Remind.Bills -> was.str("bill")?.let { id -> repo.edit("bills") { setPaid(it, id, r.date, false, repo.state.value.today) } }
            else -> {}
        }
    }
}

object Notify {
    const val TIMER = "timer"
    private const val ENDED = "ended"
    /** the end of a phase with the account's own bell: the channel itself stays silent */
    private const val BELL = "bell"
    /** one kind a channel, so the phone can hush habits and keep appointments */
    private const val BLOCKS = "blocks"
    private const val TASKS = "tasks"
    private const val HABITS = "habits"
    private const val DAY = "day"
    private const val TIMER_ID = 1
    private const val ENDED_ID = 2
    private const val REMIND_ID = 3

    fun channels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        fun channel(id: String, name: Int, importance: Int) = NotificationChannel(id, context.getString(name), importance)
        // the one channel all reminders had: whoever turned it down or off meant every kind
        val old = manager.getNotificationChannel("reminders")?.importance?.takeIf { it != NotificationManager.IMPORTANCE_DEFAULT }
        manager.createNotificationChannels(listOf(
            channel(TIMER, R.string.channel_timer, NotificationManager.IMPORTANCE_LOW),
            channel(ENDED, R.string.channel_ended, NotificationManager.IMPORTANCE_HIGH).apply {
                enableVibration(true)
                setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
            },
            channel(BELL, R.string.channel_bell, NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true); setSound(null, null) },
            // these have a minute they are for, so they come up over the screen
            channel(BLOCKS, R.string.channel_blocks, old ?: NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) },
            channel(TASKS, R.string.channel_tasks, old ?: NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) },
            channel(HABITS, R.string.channel_habits, old ?: NotificationManager.IMPORTANCE_DEFAULT),
            channel(DAY, R.string.channel_day, old ?: NotificationManager.IMPORTANCE_DEFAULT),
        ))
        manager.deleteNotificationChannel("reminders")
    }

    fun allowed(context: Context) = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun open(context: Context, screen: String, taskId: String? = null): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).setAction(MainActivity.OPEN + screen).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        // Extras alone do not distinguish two pending intents. Keep each task's tap bound to its own id.
        if (taskId != null) intent.data = android.net.Uri.Builder().scheme("sc").authority("task").appendPath(taskId).build()
        return PendingIntent.getActivity(context, screen.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun build(context: Context, channel: String, title: String, text: String?, screen: String, taskId: String? = null) = NotificationCompat.Builder(context, channel)
        .setSmallIcon(R.drawable.ic_mark).setColor(context.getColor(R.color.icon_tick)).setContentTitle(title.noticeLine()).setContentText(text?.noticeLine()).setContentIntent(open(context, screen, taskId)).setAutoCancel(true)

    private fun phaseIcon(a: JsonObject) = if (a.str("phase") == "focus") R.drawable.ic_tile_focus else R.drawable.ic_notice_cup

    private fun post(context: Context, id: Int, n: Notification, tag: String? = null) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        NotificationManagerCompat.from(context).notify(tag, id, n)
    }

    /** `key` keeps the buttons of two notifications apart. */
    private fun button(context: Context, action: String, key: String = "", vararg extras: Pair<String, String>): PendingIntent = PendingIntent.getBroadcast(context, 0,
        Intent(context, AlarmReceiver::class.java).setAction(action).setData("sc:$key".toUri()).apply { extras.forEach { (k, v) -> putExtra(k, v) } }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun drop(context: Context, tag: String) = NotificationManagerCompat.from(context).cancel(tag, REMIND_ID)
    fun dropEnded(context: Context) = NotificationManagerCompat.from(context).cancel(ENDED_ID)

    fun phaseName(context: Context, a: JsonObject) = context.getString(if (a.str("phase") == "focus") R.string.phase_focus else if (a.str("phase") == "long") R.string.phase_long else R.string.phase_short)

    /** The running phase, counted by the system itself: no service has to stay awake for it. */
    fun timer(context: Context, a: JsonObject?, end: Long?) {
        if (a == null) return NotificationManagerCompat.from(context).cancel(TIMER_ID)
        val settings = context.repo.state.value.settings
        val label = a.str("label").orEmpty().noticeLine()
        val name = phaseName(context, a)
        val until = end?.takeIf { !isCountUp(a) }?.let { context.getString(R.string.until, sc.app.ui.timeText(context, it)) }
        val detail = until ?: a.int("plannedMin")?.takeUnless { isCountUp(a) }?.let { duration(context, it) }
        val n = build(context, TIMER, label.ifEmpty { name }, detail, "focus")
            .setSmallIcon(if (end == null) R.drawable.ic_pause else phaseIcon(a))
            .setSubText(name.takeIf { label.isNotEmpty() && label != name })
            .setAutoCancel(false).setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setRequestPromotedOngoing(true)
        if (end != null) {
            val started = millis(a.str("startedAt")) ?: end
            n.setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(!isCountUp(a)).setWhen(if (isCountUp(a)) started else end)
        } else {
            val s = secondsLeft(a, 0).let { if (isCountUp(a)) FLOWTIME_MAX * 60 - it else it }
            n.setShowWhen(false).setContentText(context.getString(R.string.paused_at, clockOf(s)))
        }
        // the same doors as on the screen: what is locked there is locked here
        if (!Focus.fixed(settings, a)) n.addAction(0, context.getString(if (end == null) R.string.resume else R.string.pause), button(context, AlarmReceiver.TOGGLE))
        if (!isCountUp(a) && a.str("roomId") == null && (a.int("plannedMin") ?: 0) < 240) n.addAction(0, "+5 " + context.getString(R.string.unit_m), button(context, AlarmReceiver.EXTEND))
        if (!Focus.strict(settings, a)) n.addAction(0, context.getString(if (a.str("phase") == "focus") R.string.finish else R.string.end_break), button(context, AlarmReceiver.FINISH))
        post(context, TIMER_ID, n.build())
    }

    /** Whether the person asked for silence at this moment. */
    fun quiet(s: Planner) = inQuietHours(s.settings, LocalDateTime.now()) || s.settings.flag("quietAfterShutdown") && s.day(s.today).child("shutdown")?.flag("done") == true

    /** `was` is the phase that ended. */
    fun phaseEnded(context: Context, result: Finish, was: JsonObject) {
        if (inQuietHours(context.repo.state.value.settings, LocalDateTime.now())) return
        val a = context.repo.state.value.let { activeFocus(it.doc("day:${it.focusDay}")) }
        val over = result == Finish.BreakOver
        val label = was.str("label").orEmpty()
        val next = if (a != null && !over) context.getString(R.string.break_now, a.int("plannedMin") ?: 0) else null
        val text = listOfNotNull(next, label.takeIf { it.isNotBlank() && it != phaseName(context, was) }).joinToString(" · ").ifEmpty { null }
        val f = focusSettings(context.repo.state.value.settings)
        // "sound" off means quiet; a chosen bell is rung here, the usual one by the phone's own sound
        val own = f.bool("sound") == false || f.str("bell") != null || f.num("volume") != null
        if (allowed(context) && f.bool("sound") != false && own) Bell.ring(f)
        if (allowed(context) && f.flag("voice")) Bell.say(context, context.getString(if (over) R.string.w_focusOptions_focusVoice else R.string.w_focusOptions_breakVoice))
        val n = build(context, if (own) BELL else ENDED, context.getString(if (over) R.string.break_over else R.string.focus_over), text, "focus")
            .setSmallIcon(phaseIcon(was))
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH).setTimeoutAfter(HOUR)
        if (over && a == null) n.addAction(0, context.getString(R.string.act_focus), button(context, AlarmReceiver.AGAIN, "", AlarmReceiver.PHASE to obj("label" to label, "task" to was.child("task"), "blockId" to was.str("blockId")).toString()))
        if (!over && a != null) {
            if (isPaused(a)) n.addAction(0, context.getString(R.string.start_break), button(context, AlarmReceiver.TOGGLE))
            n.addAction(0, context.getString(R.string.skip_break), button(context, AlarmReceiver.FINISH))
        }
        post(context, ENDED_ID, n.build())
    }

    /** One to see that they arrive. */
    fun test(context: Context) = post(context, REMIND_ID, build(context, TASKS, context.getString(R.string.notice_test), context.getString(R.string.notice_test_body), "settings").build(), tag = "test")

    /** How long "later" is: a block is soon over, the rest can wait an hour. */
    fun pause(kind: Remind) = if (kind == Remind.Block) 10 else 60

    /** `again`: it is there already and only says something new. */
    fun reminder(context: Context, r: Reminder, again: Boolean = false) {
        val s = context.repo.state.value
        val bills = if (r.kind == Remind.Bills) unpaid(s.doc("bills"), r.date) else emptyList()
        val untitled = context.getString(R.string.untitled)
        val title = when (r.kind) {
            Remind.Morning -> context.getString(R.string.remind_morning)
            Remind.Evening -> context.getString(R.string.remind_evening)
            Remind.Bills -> when (bills.size) {
                0 -> return drop(context, r.id)
                1 -> bills.first().bill.str("name").orEmpty().ifBlank { untitled }
                else -> context.resources.getQuantityString(R.plurals.notice_bills, bills.size, bills.size)
            }
            Remind.Break -> r.title.ifBlank { context.getString(R.string.notice_break) }
            Remind.AutoFocus -> return
            else -> r.title.ifBlank { untitled }
        }
        val (channel, icon) = when (r.kind) {
            Remind.Block -> BLOCKS to R.drawable.ic_tile_plan
            Remind.Break -> BLOCKS to R.drawable.ic_notice_cup
            Remind.Task -> TASKS to R.drawable.ic_mark
            Remind.Habit -> HABITS to R.drawable.ic_tile_habits
            Remind.Routine -> HABITS to R.drawable.ic_notice_routine
            Remind.Morning -> DAY to R.drawable.ic_tile_plan
            Remind.Evening -> DAY to R.drawable.ic_tile_shutdown
            Remind.Bills -> DAY to R.drawable.ic_notice_bill
            Remind.AutoFocus -> return
        }
        val (text, more) = words(context, r, bills)
        val data = (if (r.kind == Remind.Bills) r.copy(title = title) else r).toJson().toString()
        val n = build(context, channel, title, text, r.screen(), r.ref.takeIf { r.kind == Remind.Task })
            .setSmallIcon(icon).setCategory(NotificationCompat.CATEGORY_REMINDER).setSilent(again)
            .addExtras(Bundle().apply { putString(AlarmReceiver.REMINDER, data) })
        if (more.isNotEmpty()) {
            val expanded = SpannableStringBuilder()
            if (text != null && r.kind != Remind.Bills) {
                expanded.append(text.noticeLine(), StyleSpan(Typeface.BOLD), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            for (row in more) {
                if (expanded.isNotEmpty()) expanded.append('\n')
                expanded.append(row)
            }
            n.setStyle(NotificationCompat.BigTextStyle().bigText(expanded))
        }
        fun act(label: Int, action: String) = n.addAction(0, context.getString(label), button(context, action, r.id, AlarmReceiver.REMINDER to data))
        when (r.kind) {
            Remind.Block -> {
                val kind = activeBlocks(s.day(r.date)).find { it.id == r.ref }?.str("kind")
                if (kind != "personal" && kind != "meeting" && r.date == s.today && featureOn(s.settings, "focus") && activeFocus(s.doc("day:${s.focusDay}")) == null) act(R.string.act_focus, AlarmReceiver.START)
                act(R.string.later_ten, AlarmReceiver.LATER)
                // over with the block itself
                r.end?.let { e -> java.time.Duration.between(LocalDateTime.now(), r.date.date().atStartOfDay().plusMinutes(e.toLong())).toMillis().takeIf { it > 0 }?.let(n::setTimeoutAfter) }
            }
            Remind.Task -> { act(R.string.act_done, AlarmReceiver.DONE); act(R.string.later_hour, AlarmReceiver.LATER) }
            Remind.Habit -> {
                val habit = s.settings.rows("metrics").find { it.id == r.ref }
                habit?.let { habitProgress(it, s.day(r.date), r.date) }?.let { n.setProgress(100, it, false) }
                act(if (habit?.str("kind") == "number") R.string.act_plus else R.string.act_did, AlarmReceiver.DONE)
                act(R.string.later_hour, AlarmReceiver.LATER)
            }
            Remind.Routine -> { act(R.string.act_done, AlarmReceiver.DONE); act(R.string.later_hour, AlarmReceiver.LATER) }
            Remind.Bills -> { if (bills.size == 1) act(R.string.act_paid, AlarmReceiver.DONE); act(R.string.later_hour, AlarmReceiver.LATER) }
            Remind.Evening, Remind.Morning -> act(R.string.later_hour, AlarmReceiver.LATER)
            else -> {}
        }
        post(context, REMIND_ID, n.build(), tag = r.id)
    }

    /** What a reminder says under its title: a line, and what shows once it is opened out. */
    private fun words(context: Context, r: Reminder, bills: List<Due>): Pair<String?, List<String>> {
        val s = context.repo.state.value
        val day = s.day(r.date)
        val time = r.start?.let { clock(context, it) + (r.end?.let { e -> "–" + clock(context, e) }.orEmpty()) }
        fun rows(items: List<String>) = noticeRows(items) { context.getString(R.string.notice_more, it) }
        fun line(vararg parts: String?) = parts.filter { !it.isNullOrEmpty() }.joinToString(" · ").ifEmpty { null }
        return when (r.kind) {
            Remind.Block -> {
                val b = activeBlocks(day).find { it.id == r.ref }
                line(time, context.getString(kindName(b?.str("kind")))) to listOfNotNull(findResumeNote(day, b), b?.str("note")).map { it.noticeLine(240) }.filter { it.isNotEmpty() }.distinct()
            }
            Remind.Task -> {
                val t = taskOf(r, s.inbox, s::day)
                val list = t?.str("list")?.let { id -> s.inbox.rows("lists").find { it.id == id }?.str("name") }?.noticeLine(40)?.takeIf { it.isNotEmpty() }
                val due = time?.let { if (r.date == s.today) it else "${dateText(context, r.date, "dMMM")} · $it" }
                line(due?.let { context.getString(R.string.due_at, it) }, t?.int("estimate")?.let { duration(context, it) }, list) to
                    listOfNotNull(t?.str("notes")?.noticeLine(300)?.ifEmpty { null })
            }
            Remind.Habit -> {
                val h = s.settings.rows("metrics").find { it.id == r.ref }
                val get = { d: String -> s.doc("day:$d") }
                val goal = h?.takeIf { it.str("kind") == "number" }?.let { x -> habitTarget(x, r.date)?.let { "${amount(context, day.child("metrics")?.num(x.id) ?: 0.0)}/${amount(context, it)} ${x.str("unit").orEmpty()}".trim() } }
                val streak = h?.let { x -> habitStats(x, (0..89).map { addDays(r.date, -it) }.reversed(), r.date, get).streak }?.takeIf { it > 1 }?.let { context.getString(R.string.streak_n, it) }
                (line(goal, streak) ?: context.getString(R.string.tab_habits)) to listOfNotNull(h?.str("after"), h?.str("smallest")).map { it.noticeLine(240) }.filter { it.isNotEmpty() }
            }
            Remind.Morning -> {
                val blocks = activeBlocks(day)
                val tasks = if (s.settings.child("notify")?.bool("morningTasks") == false) 0 else todaysTasks(s).size
                val all = line(if (blocks.isEmpty()) null else context.resources.getQuantityString(R.plurals.blocks_n, blocks.size, blocks.size), if (tasks == 0) null else context.resources.getQuantityString(R.plurals.tasks_today, tasks, tasks))
                (all ?: context.getString(R.string.remind_morning_text)) to
                    rows(blocks.map { clock(context, it.start) + " · " + it.str("label").orEmpty().ifBlank { context.getString(R.string.untitled) } })
            }
            Remind.Evening -> {
                val open = todaysTasks(s).size
                val focus = dayFocus(day, s.settings)
                (line(if (open == 0) null else context.resources.getQuantityString(R.plurals.tasks_left, open, open), if (focus == 0) null else context.getString(R.string.focused_for, duration(context, focus))) ?: context.getString(R.string.remind_evening_text)) to emptyList()
            }
            Remind.Routine -> {
                val routine = s.doc("routines")?.rows("routines")?.find { it.id == r.ref }
                val steps = routine?.rows("steps").orEmpty().mapNotNull { it.str("text") ?: it.str("name") }.filter { it.isNotBlank() }
                val count = context.resources.getQuantityString(R.plurals.notice_steps, steps.size, steps.size)
                val length = routine?.let(::routineMinutes)?.takeIf { it > 0 }?.let { duration(context, it) }
                line(count, length) to rows(steps.mapIndexed { i, step -> "${i + 1}. $step" })
            }
            Remind.Bills -> {
                val names = bills.map { it.bill.str("name").orEmpty().ifBlank { context.getString(R.string.untitled) } }
                if (names.size == 1) context.getString(R.string.notice_bill) to emptyList()
                else names.take(2).joinToString(" · ") { it.noticeLine(24) } to rows(names)
            }
            Remind.Break -> r.end?.let { context.getString(R.string.break_now, it) } to emptyList()
            Remind.AutoFocus -> null to emptyList()
        }
    }

    /** What a button did, for a moment, with the way back. */
    fun done(context: Context, r: Reminder, was: JsonObject) = post(context, REMIND_ID, build(context, TIMER, context.getString(R.string.completed_task, r.title), null, r.screen(), r.ref.takeIf { r.kind == Remind.Task }).setSilent(true).setTimeoutAfter(15_000)
        .addAction(0, context.getString(R.string.undo), button(context, AlarmReceiver.UNDO, r.id, AlarmReceiver.REMINDER to r.toJson().toString(), AlarmReceiver.WAS to was.toString())).build(), tag = r.id)

    /** Takes away reminders of what was done meanwhile, in the app or on another device. */
    fun tidy(context: Context) {
        for (n in context.getSystemService(NotificationManager::class.java).activeNotifications) {
            val r = parse(n.notification.extras.getString(AlarmReceiver.REMINDER))?.let(::reminderOf) ?: continue
            if (!Alarms.stands(context, r)) drop(context, n.tag)
        }
    }

    private const val HOUR = 3_600_000L
}

/** Keeps the phone silent while a focus phase runs, for whoever asked for it. Alarms still ring. */
object Hush {
    private const val WANTED = "hush"
    fun can(context: Context) = context.getSystemService(NotificationManager::class.java).isNotificationPolicyAccessGranted
    fun on(context: Context) = Look.said(WANTED) && can(context)
    fun want(context: Context, on: Boolean) { Look.mark(WANTED, on); Alarms.refresh(context) }

    /** Only what this turned on is turned off again: silence the person chose stays. */
    fun follow(context: Context, a: JsonObject?) {
        if (!can(context)) return
        val manager = context.getSystemService(NotificationManager::class.java)
        val wanted = Look.said(WANTED) && a != null && a.str("phase") == "focus" && !isPaused(a)
        if (wanted == Look.said("hushed")) return
        if (wanted && manager.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL) return
        manager.setInterruptionFilter(if (wanted) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
        Look.mark("hushed", wanted)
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
