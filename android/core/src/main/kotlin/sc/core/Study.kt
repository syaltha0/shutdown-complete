package sc.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

// Studying for an exam, the time report and the statistics of habits (client/src/lib/{exam,timeReport,habits}.ts).

// ---- a study plan ----

/** How a calendar's event is known across the web client and here. */
fun eventId(e: JsonObject): String = e.str("uid")?.ifEmpty { null } ?: JsonArray(listOf(json(e.str("title")), json(e.start), json(e.end))).toString()

private const val GAP = 15

class Sitting(val date: String, val start: Int, val end: Int, var label: String = "")
class StudyPlan(val sittings: List<Sitting>, val crowded: Boolean) { val days = sittings.map { it.date }.toSet().size }

/** Sittings in the free time of the days before the exam; `get` gives a day with its repeating blocks. */
fun planExam(e: JsonObject, topics: List<String>, today: String, now: Int, get: (String) -> Doc, review: String, again: String, events: Map<String, List<JsonObject>> = emptyMap()): StudyPlan {
    val dates = generateSequence(today) { addDays(it, 1) }.takeWhile { it < e.str("date").orEmpty() }.filter { weekdayOf(it) in e.ints("days") }.toList()
    val reviewDates = dates.takeLast(e.int("review") ?: 0).toSet()
    val session = maxOf(30, e.int("session") ?: 50)
    val slots = ArrayList<Sitting>()
    for (date in dates) {
        val day = get(date)
        val busy = activeBlocks(day).filter { it.str("examId") != e.id }.map { it.start - GAP to it.end + GAP }.toMutableList()
        // a calendar's event is busy too; one with a block of its own is where its block is
        val own = activeBlocks(day).mapNotNull { b -> b.child("source")?.let { "${it.str("calendar")}|${it.str("uid")}" } }.toSet()
        busy += events[date].orEmpty().filter { !it.flag("allDay") && !it.flag("declined") && "${it.str("cal")}|${eventId(it)}" !in own }.map { it.start - GAP to it.end + GAP }
        var s = maxOf(e.int("from") ?: 0, day.rows("columns").lastOrNull()?.int("from") ?: 0)
        if (date == today) s = maxOf(s, (now + GAP + 14) / 15 * 15)
        var left = e.int("daily") ?: 60
        while (s + session <= (e.int("to") ?: 1440) && left > 0) {
            val end = s + minOf(session, left)
            if (end - s < 30) break
            if (busy.any { it.first < end && it.second > s }) { s += 15; continue }
            slots += Sitting(date, s, end)
            busy += s - GAP to end + GAP
            left -= end - s
            s = end + GAP
        }
    }
    val study = slots.filter { it.date !in reviewDates }
    val n = study.size
    val crowded = topics.size > n && n > 0
    if (topics.isNotEmpty() && n > 0) study.forEachIndexed { i, x ->
        x.label = if (crowded) topics.subList(i * topics.size / n, (i + 1) * topics.size / n).joinToString(", ") else if (i < topics.size) topics[i] else "${topics[i % topics.size]} ($again)"
    }
    slots.forEach { if (it.date in reviewDates || it.label.isEmpty()) it.label = review }
    return StudyPlan(slots, crowded)
}
fun sittingBlock(e: JsonObject, x: Sitting): JsonObject = newBlock(x.start, x.end, x.label).with("note" to e.str("name").orEmpty(), "subject" to (e.str("subject")?.ifEmpty { null } ?: e.str("name")), "examId" to e.id)
/** Whether a sitting can still move when the plan is spread again. */
fun sittingAhead(date: String, b: JsonObject, today: String, now: Int) = date > today || date == today && b.start >= now
fun topicsLeft(e: JsonObject, today: String, now: Int, days: List<Pair<String, Doc>>): List<String> {
    // of a version the day was redrawn from, what had ended by then; a sitting the redraw cut short goes on in the next one
    val behind = days.flatMap { (d, day) -> day.rows("columns").flatMap { c -> c.rows("blocks").filter { it.str("examId") == e.id && !sittingAhead(d, it, today, now) && it.end <= (c.int("closedAt") ?: it.end) }.map { ", ${it.str("label").orEmpty()}, " } } }
    // a sitting names one topic, a topic "(again)", or several with commas between; a topic may have either in its own words
    return e.strings("topics").filter { x -> behind.none { ", $x, " in it || ", $x (" in it } }
}
/** A month's dates to remember with an exam put among them, or taken away. */
fun markExam(month: Doc, name: String, date: String, on: Boolean): Doc {
    val others = month.rows("dates").filter { it.str("date") != date || it.str("text") != name }
    return month.with("dates" to if (on) others + obj("id" to uid(), "date" to date, "text" to name) else others)
}

// ---- the time report ----

class ReportRow(val date: String, val block: JsonObject, val minutes: Int, val focus: Int)
class Report(val rows: List<ReportRow>, val focus: Int, val planned: Int?) {
    val total = rows.sumOf { it.minutes }
    private fun by(key: (ReportRow) -> String) = rows.groupBy(key).mapValues { (_, r) -> r.sumOf { it.minutes } }.toList().sortedByDescending { it.second }
    val byKind = by { it.block.str("kind").orEmpty() }.toMap()
    val byProject = by { it.block.str("subject").orEmpty().trim() }
    val byLabel = by { it.block.str("label").orEmpty() }
    val byDay = rows.groupBy { it.date }.mapValues { (_, r) -> r.sumOf { it.minutes } }
}
/** Blocks that are behind, from one day to another; a block under way counts up to now. */
fun report(days: List<Pair<String, Doc>>, today: String, now: Int): Report {
    val rows = ArrayList<ReportRow>()
    var focus = 0
    var planned: Int? = null
    for ((date, day) in days) {
        if (date > today) continue
        // of today, only what was planned up to now: the actual time stops there too
        day.rows("columns").firstOrNull()?.let { c -> planned = (planned ?: 0) + c.rows("blocks").sumOf { maxOf(0, (if (date == today) minOf(it.end, now) else it.end) - it.start) } }
        val sessions = day.child("focus")?.rows("sessions").orEmpty()
        focus += sessions.sumOf { it.int("minutes") ?: 0 }
        for (b in effectivePlan(day)) {
            val end = if (date == today) minOf(b.end, now) else b.end
            if (end > b.start) rows += ReportRow(date, b, end - b.start, sessions.filter { it.str("blockId") == b.id }.sumOf { it.int("minutes") ?: 0 })
        }
    }
    return Report(rows, focus, planned)
}
/** Lines a spreadsheet opens; words that would read as a formula are marked as text. */
fun csv(rows: List<List<Any?>>): String = "﻿" + rows.joinToString("") { row ->
    row.joinToString(",") { v ->
        val field = v?.toString().orEmpty().let { if (v is String && Regex("[\\s]*[=+@-].*", RegexOption.DOT_MATCHES_ALL).matches(it)) "'$it" else it }
        if (field.any { it in ",\"\r\n" }) "\"${field.replace("\"", "\"\"")}\"" else field
    } + "\r\n"
}

// ---- how a habit goes ----

class HabitStats(val done: Int, val total: Int, val streak: Int) { val rate = if (total > 0) done.toDouble() / total else 0.0 }

private fun mondayBefore(d: String) = addDays(d, -weekdayOf(d))
private fun frequencyOn(h: JsonObject, date: String): JsonObject? = (h.rows("ruleHistory").sortedBy { it.str("from") }.find { date < it.str("from").orEmpty() } ?: h).child("frequency")

/** Weekly and monthly goals are counted whole; a skip lowers what was possible, never what was done. */
fun habitStats(h: JsonObject, dates: List<String>, today: String, get: (String) -> Doc?): HabitStats {
    class Unit(val from: String, val quota: Boolean, val length: Int, val count: Int)
    val units = LinkedHashMap<String, Unit>()
    for (d in dates) {
        if (d > today || !habitPlanned(h, d)) continue
        val f = frequencyOn(h, d)
        val u = when (f?.str("mode")) {
            "weekly" -> Unit(mondayBefore(d), true, 7, f.int("count") ?: 1)
            "monthly" -> Unit(d.take(7) + "-01", true, monthDays(d.take(7)).size, f.int("count") ?: 1)
            else -> Unit(d, false, 1, 1)
        }
        units.putIfAbsent("${u.from}:${u.quota}:${u.count}", u)
    }
    var done = 0
    var total = 0
    val marks = units.values.map { u ->
        val all = if (u.quota) (0 until u.length).map { addDays(u.from, it) }.filter { habitPlanned(h, it) } else listOf(u.from)
        val states = all.filter { it <= today }.map { habitState(h, get(it), it) }
        val n = states.count { it == HabitState.Done }
        val skips = states.count { it == HabitState.Skipped }
        val target = if (u.quota) maxOf(0, minOf(maxOf(1, u.count), all.size - skips)) else states.size - skips
        done += minOf(n, target)
        total += target
        Triple(target == 0, n >= target, if (u.quota) addDays(u.from, u.length - 1) >= today else u.from == today)
    }
    var streak = 0
    for ((neutral, complete, pending) in marks.asReversed()) {
        if (neutral) continue
        if (complete) streak++ else if (!pending) break
    }
    return HabitStats(done, total, streak)
}
fun habitLongest(h: JsonObject, dates: List<String>, today: String, get: (String) -> Doc?): Int {
    val mode = h.child("frequency")?.str("mode")
    val units = dates.filter { it <= today && habitPlanned(h, it) }.map { if (mode == "monthly") it.take(7) + "-01" else if (mode == "weekly") mondayBefore(it) else it }.distinct().sorted()
    var best = 0
    var run = 0
    for (u in units) {
        val ds = if (mode == "monthly") monthDays(u.take(7)) else if (mode == "weekly") (0..6).map { addDays(u, it) } else listOf(u)
        val s = habitStats(h, ds, today, get)
        if (s.total == 0) continue
        if (s.done >= s.total) best = maxOf(best, ++run) else if (ds.last() < today) run = 0
    }
    return best
}

/** Habits that count toward a day: done, or still open. */
fun habitsToday(settings: JsonObject, date: String, get: (String) -> Doc?): Pair<List<JsonObject>, Int> {
    val list = settings.rows("metrics").filter { isHabit(it) && !it.flag("archived") && habitPlanned(it, date) && (habitState(it, get(date), date) == HabitState.Done || habitDue(it, date, get)) }
    return list to list.count { habitState(it, get(date), date) == HabitState.Done }
}

enum class Chain { Done, Rest, Miss, Open, Future, Idle }
/** The "don't break the chain" calendar: rest days may be passed over, a miss breaks it. */
fun habitChain(h: JsonObject, dates: List<String>, today: String, get: (String) -> Doc?): List<Chain> {
    val mode = h.child("frequency")?.str("mode")
    val quota = mode == "weekly" || mode == "monthly"
    val met = HashMap<String, Boolean>()
    fun unitMet(d: String): Boolean {
        val from = if (mode == "monthly") d.take(7) + "-01" else mondayBefore(d)
        return met.getOrPut(from) {
            val days = if (mode == "monthly") monthDays(d.take(7)) else (0..6).map { addDays(from, it) }
            days.last() >= today || habitStats(h, days, today, get).let { it.done >= it.total }
        }
    }
    return dates.map { d ->
        val since = h.str("since")
        if (d > today) Chain.Future else if (!since.isNullOrEmpty() && d < since) Chain.Idle else if (!habitPlanned(h, d)) Chain.Rest else when (habitState(h, get(d), d)) {
            HabitState.Done -> Chain.Done
            HabitState.Skipped -> Chain.Rest
            HabitState.Empty -> if (quota && unitMet(d)) Chain.Rest else if (d == today) Chain.Open else Chain.Miss
        }
    }
}

/** A tap where one control must do: a check toggles, a number goes up by one, a limit first says "none". */
fun tickHabit(h: JsonObject, day: Doc): Doc {
    val v = day.child("metrics")?.num(h.id)
    val avoid = h.str("direction") == "avoid"
    return setMetric(day, h.id, when {
        h.str("kind") != "number" -> if (day.child("metrics")?.bool(h.id) == true) false else true
        avoid && v == 0.0 -> null
        avoid && v == null -> 0
        else -> (v ?: 0.0) + 1
    })
}

fun habitsCsv(habits: List<JsonObject>, dates: List<String>, today: String, get: (String) -> Doc?): String {
    val out = arrayListOf<List<Any?>>(listOf("habit_id", "habit", "direction", "date", "status", "value", "unit", "target", "schedule", "note", "archived"))
    val names = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
    for (d in dates) for (h in habits) {
        val day = get(d)
        val raw = day?.child("metrics")?.get(h.id)
        val note = day?.child("habitNotes")?.str(h.id).orEmpty()
        val skipped = h.id in day?.strings("skippedHabits").orEmpty()
        val logged = raw != null || skipped || note.isNotEmpty()
        val planned = habitPlanned(h, d)
        if (!logged && (d > today || !planned)) continue
        val number = day?.child("metrics")?.num(h.id)
        val avoid = h.str("direction") == "avoid"
        val status = when (habitState(h, day, d)) {
            HabitState.Done -> "done"
            HabitState.Skipped -> "skipped"
            HabitState.Empty -> if (!planned) "not_planned" else if (avoid && number != null) "over_limit" else "not_logged"
        }
        val f = frequencyOn(h, d)
        val schedule = when (val m = f?.str("mode")) { null, "daily" -> "daily"; "days" -> "days:" + f.ints("days").joinToString("+") { names[it] }; else -> "$m:${f.int("count") ?: 1}" }
        out += listOf(h.id, h.str("name"), if (avoid) "avoid" else "build", d, status, number?.let { json(it) } ?: when (day?.child("metrics")?.bool(h.id)) { true -> 1; false -> if (skipped) null else 0; null -> null },
            if (h.str("kind") == "number") h.str("unit") else null, habitTarget(h, d)?.let { json(it) }, schedule, note, if (h.flag("archived")) "yes" else "no")
    }
    return csv(out)
}

/** A changed goal or schedule applies from today: the rule it replaces is kept for the days before. */
fun changeHabitRule(h: JsonObject, next: JsonObject, today: String): JsonObject {
    if (same(h["target"], next["target"]) && same(h["frequency"], next["frequency"])) return next
    val history = h.rows("ruleHistory").filter { it.str("from") != today }
    val known = h.rows("ruleHistory").find { it.str("from") == today }
    return next.with("ruleHistory" to JsonArray(history + (known ?: JsonObject(buildMap {
        put("from", json(today)); put("target", h["target"] ?: json(null)); h["frequency"]?.let { put("frequency", it) }
    }))))
}
