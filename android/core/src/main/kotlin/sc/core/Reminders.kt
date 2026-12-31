package sc.core

import kotlinx.serialization.json.JsonObject
import java.time.LocalDateTime

// What to remind of and when, by the rules of the server's push service (server/src/push.mjs). The phone knows them
// ahead, so they come on time without a connection.

enum class Remind { Block, Task, Habit, Morning, Evening, Routine, Bills,
    /** no news but something to do: a focus session on a deep block, a break at its hour */
    AutoFocus, Break }

/** `id` stays the same while the thing it is about does, so nothing is said twice. */
data class Reminder(val at: LocalDateTime, val kind: Remind, val id: String, val title: String = "", val start: Int? = null, val end: Int? = null,
    /** the planning day it belongs to; for a task the day it is due, which can be days after its reminder */
    val date: String = "",
    /** the block, task, habit or routine it is about */ val ref: String = "",
    /** the day whose plan holds the task or block; null for a task in the lists */ val plan: String? = null)

private val TIME = Regex("([01][0-9]|2[0-3]):[0-5][0-9]")
private fun minutes(t: String?): Int? = t?.takeIf { TIME.matches(it) }?.let { it.take(2).toInt() * 60 + it.drop(3).toInt() }

private val ACTS = setOf(Remind.AutoFocus, Remind.Break)

fun inQuietHours(settings: JsonObject, at: LocalDateTime): Boolean {
    val q = settings.child("quietHours") ?: return false
    val from = minutes(q.str("from"))
    val to = minutes(q.str("to"))
    if (!q.flag("enabled") || from == null || to == null || from == to) return false
    val now = at.hour * 60 + at.minute
    return if (from < to) now in from until to else now >= from || now < to
}

/** The work days, Monday = 0 (the settings count from Sunday). */
private fun workDays(settings: JsonObject): Set<Int> {
    val sunday0 = if (settings["workDays"] != null) settings.ints("workDays") else if (settings.child("notify")?.flag("weekends") == true) (0..6).toList() else (1..5).toList()
    return sunday0.map { (it + 6) % 7 }.toSet()
}

private fun taskReminder(t: JsonObject, plan: String? = null): Reminder? {
    val date = t.str("due") ?: return null
    val due = minutes(t.str("dueTime")) ?: return null
    val before = t.int("remind")?.takeIf { it >= 0 } ?: return null
    if (!isActive(t)) return null
    val at = runCatching { date.date().atStartOfDay().plusMinutes((due - before).toLong()) }.getOrNull() ?: return null
    val source = t.child("plannedRepeat")?.id ?: t.id
    return Reminder(at, Remind.Task, "task:$source:$date:$due:$before", t.str("text").orEmpty(), due, date = date, ref = t.id, plan = plan)
}

// A day owns its tasks even if the due date or reminder falls on another day.
private fun taskReminders(inbox: Doc?, plans: Sequence<Pair<String, Doc>>): Sequence<Reminder> = sequence {
    val copies = HashSet<Triple<String, String?, String?>>()
    fun occurrence(t: JsonObject) = Triple(t.id, t.str("due"), t.str("start"))
    for ((date, day) in plans) for (task in day.rows("tasks")) {
        task.child("plannedRepeat")?.let { copies.add(occurrence(it)) }
        if ("remind" in task) taskReminder(task, date)?.let { yield(it) }
    }
    for (task in inbox?.rows("items").orEmpty()) {
        if ("remind" !in task || task.child("repeat") != null && occurrence(task) in copies) continue
        taskReminder(task)?.let { yield(it) }
    }
}

/** Reminders of one planning day, whatever their hour. */
private fun remindersOf(date: String, settings: JsonObject, get: (String) -> Doc, extra: (String) -> Doc?): List<Reminder> {
    val day = get(date)
    val zero = date.date().atStartOfDay()
    val dayStart = settings.int("dayStart") ?: 0
    // an hour before the planning day begins belongs to its end
    fun at(minute: Int) = zero.plusMinutes((if (minute < dayStart) minute + 1440 else minute).toLong())
    val out = ArrayList<Reminder>()

    settings.child("reminders")?.int("before")?.takeIf { it in 0..1440 }?.let { before ->
        for (b in activeBlocks(day)) {
            val start = b.int("start") ?: continue
            out += Reminder(zero.plusMinutes((start - before).toLong()), Remind.Block, "$date:${b.id}:$start", b.str("label").orEmpty(), start, b.int("end"), ref = b.id, plan = date)
        }
    }
    if (featureOn(settings, "habits")) for (h in settings.rows("metrics")) {
        val times = (listOfNotNull(h.str("remindAt")) + h.strings("reminders")).mapNotNull(::minutes).distinct()
        if (times.isNotEmpty() && habitDue(h, date) { get(it) }) times.forEach { out += Reminder(at(it), Remind.Habit, "habit:$date:${h.id}:$it", h.str("name").orEmpty(), ref = h.id) }
    }
    if (settings.child("reminders")?.flag("autoFocus") == true) for (b in activeBlocks(day)) if (b.str("kind") == "deep") out += Reminder(zero.plusMinutes((b.int("start") ?: continue).toLong()), Remind.AutoFocus, "auto:$date:${b.id}", b.id, ref = b.id)
    settings.child("focus")?.takeIf { it.flag("scheduled") }?.rows("breaks").orEmpty().take(5).forEach { b -> minutes(b.str("time"))?.let { out += Reminder(at(it), Remind.Break, "break:$date:${b.id}", b.str("label").orEmpty(), end = b.int("minutes") ?: 15) } }
    if (featureOn(settings, "routines")) extra("routines")?.let { r -> for (x in routinesOf(r, date)) if (!routineDone(r, x.id, date)) minutes(x.str("time"))?.let { out += Reminder(at(it), Remind.Routine, "routine:$date:${x.id}", x.str("name").orEmpty(), ref = x.id) } }
    val n = settings.child("notify")
    if (n != null && weekdayOf(date) in workDays(settings)) {
        if (n.flag("morning") && featureOn(settings, "bills")) extra("bills")?.let { b -> unpaid(b, date).let { l -> if (l.isNotEmpty()) out += Reminder(zero.plusMinutes(maxOf(dayStart, minutes(n.str("morningAt")) ?: 510).toLong()), Remind.Bills, "bills:$date", l.joinToString(", ") { it.bill.str("name").orEmpty() }) } }
        if (n.flag("morning")) out += Reminder(zero.plusMinutes(maxOf(dayStart, minutes(n.str("morningAt")) ?: 510).toLong()), Remind.Morning, "morning:$date")
        val end = settings.int("endHour")?.takeIf { settings.flag("setupDone") && !settings.flag("wholeDay") && it in 12..23 }?.times(60) ?: 1050
        if (n.flag("evening") && day.child("shutdown")?.flag("done") != true) out += Reminder(at(minutes(n.str("eveningAt")) ?: end), Remind.Evening, "evening:$date")
    }
    return out.map { it.copy(date = date) }
}

/** Reminders after `from` up to and including `to`, the earliest first. */
fun reminders(from: LocalDateTime, to: LocalDateTime, settings: JsonObject, inbox: Doc?, get: (String) -> Doc, extra: (String) -> Doc? = { null },
    taskDays: Sequence<Pair<String, Doc>>? = null): List<Reminder> {
    // a reminder can stand up to a day before what it is about
    val first = from.toLocalDate().minusDays(1)
    val last = to.toLocalDate().plusDays(1)
    val dates = generateSequence(first) { it.plusDays(1) }.takeWhile { it <= last }.map { it.toString() }
    val tasks = taskReminders(inbox, taskDays ?: dates.map { it to get(it) })
    // Quiet after shutdown belongs to the time of the alert, even for a task due days later.
    val dayStart = settings.int("dayStart") ?: 0
    fun quiet(at: LocalDateTime) = inQuietHours(settings, at) ||
        settings.flag("quietAfterShutdown") && get(planningDay(at, dayStart)).child("shutdown")?.flag("done") == true
    return (dates.flatMap { remindersOf(it, settings, get, extra) } + tasks)
        .filter { it.at > from && it.at <= to && (it.kind in ACTS || !quiet(it.at)) }
        .distinctBy { it.id }.sortedBy { it.at }.toList()
}

/** The task a reminder is about, as it stands now: on the plan that holds it, or in the lists. */
fun taskOf(r: Reminder, inbox: Doc?, get: (String) -> Doc): JsonObject? =
    get(r.plan ?: r.date).rows("tasks").find { it.id == r.ref } ?: inbox?.rows("items")?.find { it.id == r.ref }

/** Whether a reminder already given, or put off, still has something to say: the task is open, the block is not over. */
fun stillStands(r: Reminder, now: LocalDateTime, settings: JsonObject, inbox: Doc?, get: (String) -> Doc, extra: (String) -> Doc? = { null }): Boolean {
    val today = planningDay(now, settings.int("dayStart") ?: 0)
    val day = get(r.date)
    return when (r.kind) {
        Remind.Block -> activeBlocks(day).any { it.id == r.ref && it.int("start") == r.start } && now < r.date.date().atStartOfDay().plusMinutes((r.end ?: 1440).toLong())
        Remind.Task -> taskOf(r, inbox, get)?.let { isActive(it) && it.str("due") == r.date } == true
        Remind.Habit -> r.date == today && settings.rows("metrics").any { it.id == r.ref && habitDue(it, r.date, get) }
        Remind.Routine -> r.date == today && extra("routines")?.let { !routineDone(it, r.ref, r.date) } == true
        Remind.Bills -> r.date == today && unpaid(extra("bills"), r.date).isNotEmpty()
        Remind.Morning, Remind.Evening -> r.date == today && !closed(day)
        else -> true
    }
}

/** The day's bills somebody still has to pay by hand. */
fun unpaid(bills: Doc?, date: String): List<Due> = dueIn(bills?.rows("items").orEmpty(), date, date).filter { !it.paid(date) && !it.bill.flag("autopay") }

fun Reminder.toJson(): JsonObject = obj("at" to at.toString(), "kind" to kind.name, "id" to id, "title" to title, "start" to start, "end" to end, "date" to date, "ref" to ref, "plan" to plan)
fun reminderOf(j: JsonObject): Reminder? = runCatching {
    Reminder(LocalDateTime.parse(j.str("at")), Remind.valueOf(j.str("kind")!!), j.id, j.str("title").orEmpty(), j.int("start"), j.int("end"), j.str("date").orEmpty(), j.str("ref").orEmpty(), j.str("plan"))
}.getOrNull()
