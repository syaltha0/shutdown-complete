package sc.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.temporal.ChronoUnit
import java.time.temporal.IsoFields
import java.util.Locale

// Dates are plain YYYY-MM-DD strings, as in the documents. Weekdays: Monday = 0.
fun String.date(): LocalDate = LocalDate.parse(this)
fun addDays(d: String, n: Int): String = d.date().plusDays(n.toLong()).toString()
fun weekdayOf(d: String): Int = d.date().dayOfWeek.value - 1
fun daysBetween(a: String, b: String): Int = ChronoUnit.DAYS.between(a.date(), b.date()).toInt()

/** The planning day: until `dayStart` minutes past midnight it is still the day before. */
fun planningDay(now: LocalDateTime, dayStart: Int): String = now.minusMinutes(dayStart.toLong()).toLocalDate().toString()

/** Minutes since `day` began; past 1440 in the small hours that still belong to it. */
fun minuteOf(now: LocalDateTime, day: String): Int = ChronoUnit.MINUTES.between(day.date().atStartOfDay(), now).toInt()

private fun monday(d: String): LocalDate = d.date().minusDays(weekdayOf(d).toLong())
fun weekId(d: String): String = d.date().let {
    "%04d-W%02d".format(Locale.ROOT, it.get(IsoFields.WEEK_BASED_YEAR), it.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR))
}

// ---- tasks that come back (server/src/recur.mjs) ----

internal fun addMonthsKeep(s: String, n: Int, keep: Int?): String {
    val x = s.date()
    val month = YearMonth.from(x).plusMonths(n.toLong())
    return month.atDay(minOf(keep ?: x.dayOfMonth, month.lengthOfMonth())).toString()
}

fun nextDate(r: JsonObject, from: String): String {
    val every = maxOf(1, r.int("every") ?: 1)
    return when (r.str("unit")) {
        "month" -> addMonthsKeep(from, every, r.int("monthDay"))
        "year" -> addMonthsKeep(from, 12 * every, r.int("monthDay"))
        "week" -> {
            val days = r.ints("days").distinct().sorted()
            if (days.isEmpty()) return addDays(from, 7 * every)
            val w = weekdayOf(from)
            val later = days.find { it > w }
            if (later != null) addDays(from, later - w) else addDays(from, -w + 7 * every + days[0])
        }
        else -> addDays(from, every)
    }
}

/** Skip whole periods while keeping the original weekdays and the preferred day of the month. */
private fun nextOutstanding(r: JsonObject, base: String, now: String): String {
    val first = nextDate(r, base)
    if (first >= now) return first
    val every = maxOf(1, r.int("every") ?: 1)
    val unit = r.str("unit")
    if (unit == "month" || unit == "year") {
        val step = every * if (unit == "year") 12 else 1
        val months = ChronoUnit.MONTHS.between(YearMonth.from(first.date()), YearMonth.from(now.date())).toInt()
        val candidate = addMonthsKeep(first, months - months % step, r.int("monthDay"))
        return if (candidate < now) nextDate(r, candidate) else candidate
    }
    val step = every * if (unit == "week") 7 else 1
    val gap = daysBetween(first, now)
    val days = r.ints("days").sorted()
    if (unit == "week" && days.isNotEmpty()) {
        val offset = (weekdayOf(first) + gap) % step
        val target = days.find { it >= offset } ?: (step + days.first())
        return addDays(now, target - offset)
    }
    return addDays(first, ((gap + step - 1) / step) * step)
}

/** A repeating task done: the fields that bring it back on its next date, today's own included when it was late (null = the field goes). */
fun rollOn(t: JsonObject, now: String): Map<String, Any?> {
    val rule = t.child("repeat")
    if (t.flag("cancelled") || rule == null) return emptyMap()
    val due = t.str("due")
    val start = t.str("start")
    val base = if (rule.flag("after")) now else due ?: start ?: now
    // a monthly or yearly rule keeps the day it began on; one counted from when it is done has no such day
    val r = if (rule.flag("after")) rule.with("monthDay" to null) else if (rule.str("unit") in setOf("month", "year") && rule.int("monthDay") == null) {
        rule.with("monthDay" to base.date().dayOfMonth)
    } else rule
    val next = nextOutstanding(r, base, now)
    val count = (t.int("doneCount") ?: 0) + 1
    val limit = r.int("count") ?: 0
    if (limit > 0 && count >= limit || r.str("until")?.let { next > it } == true) {
        return mapOf("repeat" to r, "done" to true, "doneAt" to now, "doneCount" to count, "lastDone" to now)
    }
    return buildMap {
        put("repeat", r)
        put("percent", null)
        put("deferCount", null)
        put("doneCount", count)
        put("lastDone", now)
        put("steps", (t["steps"] as? JsonArray)?.let { t.rows("steps").map { s -> s.with("done" to false) } })
        if (due != null || start == null) put("due", next)
        if (start != null) put("start", if (due != null) addDays(next, -daysBetween(start, due)) else next)
    }
}

// ---- the weekly schedule (client/src/lib/repeat.ts) ----

private fun occursOn(r: JsonObject, date: String): Boolean {
    val since = r.str("since") ?: return false
    if (date < since || r.str("until")?.let { date > it } == true || weekdayOf(date) !in r.ints("days")) return false
    val every = maxOf(1, r.int("every") ?: 1)
    val weeks = ChronoUnit.DAYS.between(monday(since), monday(date)) / 7
    return Math.floorMod(weeks, every.toLong()) == 0L
}

private fun excepted(exceptions: List<JsonObject>, date: String, id: String) = exceptions.any { e ->
    (e.str("from") ?: "9") <= date && date <= (e.str("to") ?: "") && (e.str("applies") == "all" || id in e.strings("applies"))
}

// A stable id lets two devices place the same occurrence on their own.
private fun occurrence(r: JsonObject, date: String) = obj(
    "id" to "${r.id}-$date", "start" to r["start"], "end" to r["end"], "label" to r["label"], "note" to r["note"],
    "kind" to r["kind"], "subject" to r["subject"], "repeatId" to r.id,
)

/** The day with the repeating blocks it does not have yet, or null when nothing is due. */
fun placeRepeats(source: Doc, date: String, settings: JsonObject, today: String): Doc? {
    val schedule = settings.rows("schedule")
    val exceptions = settings.rows("exceptions")
    if (schedule.isEmpty() || date < today) return null
    var day = source
    var changed = false
    if (date > today) {
        val blocked = schedule.filter { excepted(exceptions, date, it.id) }.map { it.id }.toSet()
        val expired = schedule.filter { r -> r.str("until")?.let { date > it } == true }.associateBy { it.id }
        val single = day.rows("columns").size == 1
        val removed = HashSet<String>()
        val columns = day.rows("columns").map { c ->
            c.with("blocks" to c.rows("blocks").filter { b ->
                val rid = b.str("repeatId") ?: return@filter true
                val rule = expired[rid]
                val untouched = rule != null && single && same(b, occurrence(rule, date))
                if (rid !in blocked && !untouched) return@filter true
                removed += rid
                false
            })
        }
        changed = removed.isNotEmpty()
        if (changed) day = day.with("columns" to columns, "repeats" to day["repeats"]?.let { _ -> day.strings("repeats").filter { it !in removed } })
    }
    val seen = day.strings("repeats").toSet()
    val due = schedule.filter { it.id !in seen && occursOn(it, date) && !excepted(exceptions, date, it.id) }
    if (due.isEmpty()) return if (changed) day else null
    val columns = day.rows("columns")
    val floor = columns.last().num("from") ?: 0.0
    val add = due.filter { (it.num("start") ?: 0.0) >= floor }.map { occurrence(it, date) }
    return day.with(
        "repeats" to day.strings("repeats") + due.map { it.id },
        "columns" to columns.mapIndexed { i, c ->
            if (i == columns.lastIndex) c.with("blocks" to (c.rows("blocks") + add).sortedBy { it.num("start") }) else c
        },
    )
}

// ---- habits (server/src/habit-rules.mjs) ----

fun isHabit(h: JsonObject) = h.str("kind") == "check" || h.flag("trackAsHabit")
private fun ruleAt(h: JsonObject, date: String) = h.rows("ruleHistory").sortedBy { it.str("from") }.find { date < it.str("from").orEmpty() } ?: h
fun habitTarget(h: JsonObject, date: String): Double? = ruleAt(h, date).num("target")

fun habitPlanned(h: JsonObject, date: String): Boolean {
    val f = ruleAt(h, date).child("frequency")
    val since = h.str("since")
    if (!since.isNullOrEmpty() && date < since) return false
    if (h.rows("pauseRanges").any { r -> date >= r.str("from").orEmpty() && (r.str("to").isNullOrEmpty() || date <= r.str("to")!!) }) return false
    return when (f?.str("mode")) {
        "days" -> weekdayOf(date) in f.ints("days")
        "interval" -> daysBetween(f.str("anchor") ?: since ?: date, date) % maxOf(1, f.int("count") ?: 1) == 0
        else -> true
    }
}

enum class HabitState { Done, Skipped, Empty }

fun habitState(h: JsonObject, day: Doc?, date: String): HabitState {
    val metrics = day?.child("metrics")
    val rule = ruleAt(h, date)
    val done = if (h.str("kind") == "number") {
        val v = metrics?.num(h.id)
        v != null && if (h.str("direction") == "avoid") v <= (rule.num("target") ?: 0.0) else v >= (rule.num("target") ?: 1.0)
    } else metrics?.bool(h.id) == true
    return if (done) HabitState.Done else if (h.id in day?.strings("skippedHabits").orEmpty()) HabitState.Skipped else HabitState.Empty
}

fun habitDue(h: JsonObject, date: String, get: (String) -> Doc?): Boolean {
    if (!isHabit(h) || h.flag("archived") || !habitPlanned(h, date) || habitState(h, get(date), date) != HabitState.Empty) return false
    val f = ruleAt(h, date).child("frequency")
    val mode = f?.str("mode")
    if (mode != "weekly" && mode != "monthly") return true
    var d = if (mode == "monthly") date.take(7) + "-01" else monday(date).toString()
    var done = 0
    while (d <= date) {
        if (habitPlanned(h, d) && habitState(h, get(d), d) == HabitState.Done) done++
        d = addDays(d, 1)
    }
    return done < maxOf(1, f.int("count") ?: 1)
}
