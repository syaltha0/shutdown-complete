package sc.core

import kotlinx.serialization.json.JsonObject
import java.time.LocalDateTime

// What to remind of and when, by the rules of the server's push service (server/src/push.mjs). The phone knows them
// ahead, so they come on time without a connection.

enum class Remind { Block, Task, Habit, Morning, Evening }

/** `id` stays the same while the thing it is about does, so nothing is said twice. */
data class Reminder(val at: LocalDateTime, val kind: Remind, val id: String, val title: String = "", val start: Int? = null, val end: Int? = null)

private val TIME = Regex("([01][0-9]|2[0-3]):[0-5][0-9]")
private fun minutes(t: String?): Int? = t?.takeIf { TIME.matches(it) }?.let { it.take(2).toInt() * 60 + it.drop(3).toInt() }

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

/** Reminders of one planning day, whatever their hour. */
private fun remindersOf(date: String, settings: JsonObject, inbox: Doc?, get: (String) -> Doc): List<Reminder> {
    val day = get(date)
    val zero = date.date().atStartOfDay()
    val dayStart = settings.int("dayStart") ?: 0
    // an hour before the planning day begins belongs to its end
    fun at(minute: Int) = zero.plusMinutes((if (minute < dayStart) minute + 1440 else minute).toLong())
    val out = ArrayList<Reminder>()

    settings.child("reminders")?.int("before")?.takeIf { it in 0..1440 }?.let { before ->
        for (b in activeBlocks(day)) {
            val start = b.int("start") ?: continue
            out += Reminder(zero.plusMinutes((start - before).toLong()), Remind.Block, "$date:${b.id}:$start", b.str("label").orEmpty(), start, b.int("end"))
        }
    }
    for (t in day.rows("tasks") + inbox?.rows("items").orEmpty()) {
        val due = minutes(t.str("dueTime")) ?: continue
        val before = t.int("remind") ?: continue
        if (t.str("due") == date && isActive(t)) out += Reminder(zero.plusMinutes((due - before).toLong()), Remind.Task, "task:${t.id}:$date:$due:$before", t.str("text").orEmpty(), due)
    }
    if (featureOn(settings, "habits")) for (h in settings.rows("metrics")) {
        val times = (listOfNotNull(h.str("remindAt")) + h.strings("reminders")).mapNotNull(::minutes).distinct()
        if (times.isNotEmpty() && habitDue(h, date) { get(it) }) times.forEach { out += Reminder(at(it), Remind.Habit, "habit:$date:${h.id}:$it", h.str("name").orEmpty()) }
    }
    val n = settings.child("notify")
    if (n != null && weekdayOf(date) in workDays(settings)) {
        if (n.flag("morning")) out += Reminder(zero.plusMinutes(maxOf(dayStart, minutes(n.str("morningAt")) ?: 510).toLong()), Remind.Morning, "morning:$date")
        val end = settings.int("endHour")?.takeIf { settings.flag("setupDone") && !settings.flag("wholeDay") && it in 12..23 }?.times(60) ?: 1050
        if (n.flag("evening") && day.child("shutdown")?.flag("done") != true) out += Reminder(at(minutes(n.str("eveningAt")) ?: end), Remind.Evening, "evening:$date")
    }
    val quiet = settings.flag("quietAfterShutdown") && day.child("shutdown")?.flag("done") == true
    return out.filter { !quiet && !inQuietHours(settings, it.at) }
}

/** Reminders after `from` up to and including `to`, the earliest first. */
fun reminders(from: LocalDateTime, to: LocalDateTime, settings: JsonObject, inbox: Doc?, get: (String) -> Doc): List<Reminder> {
    // a reminder can stand up to a day before what it is about
    val first = from.toLocalDate().minusDays(1)
    return generateSequence(first) { it.plusDays(1) }.takeWhile { it <= to.toLocalDate().plusDays(1) }
        .flatMap { remindersOf(it.toString(), settings, inbox, get) }.filter { it.at > from && it.at <= to }.sortedBy { it.at }.toList()
}
