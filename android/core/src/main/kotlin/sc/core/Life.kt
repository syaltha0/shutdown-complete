package sc.core

import kotlinx.serialization.json.JsonObject
import java.time.YearMonth
import java.time.temporal.ChronoUnit

// Bills, course grades, routines and daily values, by the rules of client/src/lib/{bills,grades,routines,values}.ts.

// ---- bills ----

val CYCLES = listOf("weekly", "monthly", "quarterly", "yearly")

private fun onMonth(month: YearMonth, day: Int) = month.atDay(minOf(day, month.lengthOfMonth())).toString()
fun addMonthsTo(date: String, n: Int): String = onMonth(YearMonth.from(date.date()).plusMonths(n.toLong()), date.date().dayOfMonth)

/** When a bill falls due from one day to another; a short month never changes the day of the ones after it. */
fun billDates(bill: JsonObject, from: String, to: String): List<String> {
    val anchor = bill.str("anchor") ?: return emptyList()
    val start = maxOf(from, anchor)
    val end = bill.str("endsOn")?.takeIf { it.isNotEmpty() && it < to } ?: to
    if (bill.flag("archived") || end < start) return emptyList()
    if (bill.str("cycle") == "weekly") {
        val first = addDays(anchor, (daysBetween(anchor, start) + 6) / 7 * 7)
        return generateSequence(first) { addDays(it, 7) }.takeWhile { it <= end }.toList()
    }
    val step = when (bill.str("cycle")) { "yearly" -> 12; "quarterly" -> 3; else -> 1 }
    val base = YearMonth.from(anchor.date())
    val gap = ChronoUnit.MONTHS.between(base, YearMonth.from(start.date())).toInt()
    return generateSequence((gap + step - 1) / step * step) { it + step }.map { onMonth(base.plusMonths(it.toLong()), anchor.date().dayOfMonth) }.dropWhile { it < start }.takeWhile { it <= end }.toList()
}

class Due(val bill: JsonObject, val date: String) {
    fun autopaid(today: String) = bill.flag("autopay") && date < today
    fun paid(today: String) = date in bill.strings("paid") || autopaid(today)
    fun overdue(today: String) = date < today && !paid(today)
}
fun dueIn(bills: List<JsonObject>, from: String, to: String): List<Due> =
    bills.flatMap { b -> billDates(b, from, to).map { Due(b, it) } }.sortedWith(compareBy({ it.date }, { it.bill.str("name").orEmpty() }))
fun billPreview(bill: JsonObject, today: String): List<String> {
    val from = maxOf(bill.str("anchor") ?: today, today)
    return billDates(bill, from, addMonthsTo(from, when (bill.str("cycle")) { "weekly" -> 1; "quarterly" -> 9; "yearly" -> 36; else -> 3 })).take(3)
}
fun monthlyAmount(bill: JsonObject): Double = (bill.num("amount") ?: 0.0) * when (bill.str("cycle")) { "weekly" -> 52 / 12.0; "quarterly" -> 1 / 3.0; "yearly" -> 1 / 12.0; else -> 1.0 }
fun liveBills(bills: List<JsonObject>, today: String) = bills.filter { !it.flag("archived") && it.str("endsOn")?.let { e -> e.isNotEmpty() && e < today } != true }
/** Payments older than this are not kept, so an older date says nothing about being paid. */
fun paymentCutoff(today: String): String = addMonthsTo(today, -18)
fun setPaid(doc: Doc, id: String, date: String, paid: Boolean, today: String): Doc = doc.with("items" to doc.rows("items").map { b ->
    val kept = b.strings("paid").filter { it >= paymentCutoff(today) }
    if (b.id != id) (if (kept.size == b.strings("paid").size) b else b.with("paid" to kept)) else b.with("paid" to if (paid) (kept + date).distinct() else kept - date)
})
private val NUMBER = Regex("[0-9]+([.][0-9]*)?|[.][0-9]+")
/** A number as it is typed, "7,5" or "7.5"; with its thousands apart by `mark`, as the language sets them ("10.000" steps in Turkish). */
fun typedNumber(text: String, mark: Char): Double? {
    val value = text.trim().replace(APART, "")
    val (group, decimal) = if (mark == '.') "[.]" to "," else "," to "[.]"
    val plain = if (Regex("[1-9][0-9]{0,2}($group[0-9]{3})+($decimal[0-9]+)?").matches(value)) value.replace(if (mark == '.') "." else ",", "") else value
    return plain.replace(',', '.').takeIf { NUMBER.matches(it) }?.toDoubleOrNull()
}

private val APART = Regex("(?<=[0-9])[ \u00a0\u202f](?=[0-9]{3})")
private val GROUPED = Regex("([1-9][0-9]{0,2}([.,])[0-9]{3}(?:\\2[0-9]{3})*)((?!\\2)[.,][0-9]+)?")
/** As typed: "1250,50", "1250.5", "1.250", "1,250.50". Money has no three decimals, so a mark before exactly three digits sets thousands apart. */
fun parseAmount(text: String): Double? = text.trim().replace(APART, "")
    .let { t -> GROUPED.matchEntire(t)?.let { m -> m.groupValues[1].replace(m.groupValues[2], "") + m.groupValues[3] } ?: t }
    .replace(',', '.').takeIf { Regex("[0-9]+([.][0-9]+)?|[.][0-9]+").matches(it) }?.toDoubleOrNull()

// ---- grades ----

class GradeTotals(parts: List<JsonObject>) {
    val scored = parts.filter { it.num("score") != null }.sumOf { it.num("weight") ?: 0.0 }
    val remaining = parts.filter { it.num("score") == null }.sumOf { it.num("weight") ?: 0.0 }
    val points = parts.sumOf { (it.num("score") ?: 0.0) * (it.num("weight") ?: 0.0) }
    val total = scored + remaining
    val average: Double? = if (scored > 0) points / scored else null
    fun projected(score: Double): Double? = if (total > 0) (points + score * remaining) / total else null
    /** What the rest must average for `target`: a score, or "secured", "impossible", "noWeights". */
    fun needed(target: Double, max: Double): Pair<String, Double> {
        if (total <= 0) return "noWeights" to 0.0
        val need = target * total - points
        val tolerance = Math.ulp(1.0) * maxOf(target, max) * total * 4
        return if (need <= tolerance) "secured" to 0.0 else if (need > remaining * max + tolerance || remaining == 0.0) "impossible" to max else "needed" to minOf(max, need / remaining)
    }
}
fun overallGrade(courses: List<JsonObject>): Double? {
    var points = 0.0
    var credits = 0.0
    for (c in courses) if (!c.flag("archived")) GradeTotals(c.rows("parts")).average?.let { a ->
        val w = c.num("credits")?.takeIf { it > 0 } ?: 1.0
        points += a * w
        credits += w
    }
    return if (credits > 0) points / credits else null
}
/** Another scale keeps each grade's share of the maximum. */
fun changeScale(doc: Doc, kind: String, max: Double): Doc {
    val scale = doc.child("scale") ?: obj()
    val old = scale.num("max") ?: 100.0
    fun conv(v: Double?) = v?.let { it / old * max }
    return doc.with("scale" to scale.with("kind" to kind, "max" to max, "pass" to conv(scale.num("pass"))), "courses" to doc.rows("courses").map { c ->
        c.with("target" to conv(c.num("target")), "parts" to c.rows("parts").map { it.with("score" to conv(it.num("score"))) })
    })
}
fun courseFromExam(e: JsonObject): JsonObject = obj("id" to uid(), "name" to (e.str("subject")?.trim()?.ifEmpty { null } ?: e.str("name")),
    "parts" to listOf(obj("id" to uid(), "name" to e["name"], "weight" to 100, "date" to e["date"], "examId" to e.id)))

// ---- routines ----

fun routineMinutes(r: JsonObject): Int = r.rows("steps").sumOf { it.int("minutes") ?: 0 }
fun routineDone(doc: Doc, id: String, date: String): Boolean = id in doc.child("log")?.strings(date).orEmpty()
fun routinesOf(doc: Doc, date: String): List<JsonObject> = doc.rows("routines").filter { it.rows("steps").isNotEmpty() && weekdayOf(date) in it.ints("days") }.sortedBy { it.str("time") ?: "99:99" }
/** Four months of the log stay. */
private fun trimLog(log: JsonObject, today: String) = JsonObject(log.filterKeys { it >= addDays(today, -119) }.filterKeys { log.strings(it).isNotEmpty() })
fun completeRoutine(doc: Doc, id: String, date: String): Doc = (doc.child("log") ?: obj()).let { log -> doc.with("log" to trimLog(log.with(date to (log.strings(date) + id).distinct()), date)) }
fun removeRoutine(doc: Doc, id: String, today: String): Doc {
    val log = doc.child("log") ?: obj()
    return doc.with("routines" to doc.rows("routines").filter { it.id != id }, "log" to trimLog(JsonObject(log.mapValues { (k, _) -> json(log.strings(k) - id) }), today))
}
/** A routine as a block of today, in the first room after its time (or now); the flag says it had to overlap. */
fun addRoutineBlock(day: Doc, r: JsonObject, now: Int, settings: JsonObject): Pair<Doc, Boolean> {
    val length = maxOf(5, routineMinutes(r))
    val floor = day.rows("columns").lastOrNull()?.int("from") ?: 0
    val wanted = maxOf(floor, maxOf((now + 4) / 5 * 5, r.str("time")?.let(::minuteOfTime) ?: 0))
    val until = if (settings.flag("wholeDay")) 1440 else maxOf(wanted + length, (settings.int("endHour") ?: 17) * 60)
    val busy = activeBlocks(day).map { it.span }
    var at = wanted
    for ((s, e) in busy) if (s < at + length && at < e) at = e
    val fits = at + length <= maxOf(until, 1440)
    val start = if (fits) at else minOf(wanted, 1440 - length)
    return changeBlocks(day) { it + newBlock(start, start + length, r.str("name").orEmpty(), "personal") } to !fits
}
fun minuteOfTime(t: String): Int? = Regex("([0-9]{1,2}):([0-9]{2})").matchEntire(t)?.let { it.groupValues[1].toInt() * 60 + it.groupValues[2].toInt() }
fun timeOf(minute: Int): String = "%02d:%02d".format(java.util.Locale.ROOT, Math.floorMod(minute / 60, 24), Math.floorMod(minute, 60))

// ---- values ----

fun activeValues(settings: JsonObject): List<JsonObject> = settings.rows("values").filter { !it.flag("archived") }

/** The value the week looks at most closely: they take turns, so every device shows the same one. Until the list changes
 *  the turn is counted from the date; a change writes the weeks so far down, and it goes on from there
 *  (client/src/lib/values.ts). `now` is the week of today. */
fun valueOfWeek(settings: JsonObject, week: String, start: Int, now: String): JsonObject? {
    val list = activeValues(settings)
    val turns = settings.child("valueWeeks") ?: obj()
    val past = week < now
    val id = turns.str(week)
    val written = (if (past) settings.rows("values") else list).find { it.id == id }
    if (written != null || past && id != null) return written
    if (list.size < 2) return null
    val last = turns.keys.filter { w -> w < week && list.any { it.id == turns.str(w) } }.maxOrNull()
    // earlier than anything written down: the list of that time is not known
    if (last == null && past && turns.isNotEmpty()) return null
    fun number(w: String) = Math.round(daysBetween("2024-01-01", weekStart(w, start)) / 7.0)
    val n = if (last == null) number(week) else list.indexOfFirst { it.id == turns.str(last) } + number(week) - number(last)
    return list[Math.floorMod(n, list.size.toLong()).toInt()]
}

/** Changes the list without changing which value this week and the weeks before it had. When this week's own value leaves
 *  the list, the one after it takes its place. */
fun changeValues(settings: JsonObject, start: Int, now: String, change: (List<JsonObject>) -> List<JsonObject>): JsonObject {
    val was = settings.child("valueWeeks") ?: obj()
    val turns = was.keys.associateWith { was.str(it) }.toMutableMap()
    var w = was.keys.filter { it < now }.maxOrNull() ?: addWeeks(now, -11)
    while (w <= now) { valueOfWeek(settings, w, start, now)?.let { turns[w] = it.id }; w = addWeeks(w, 1) }
    val values = change(settings.rows("values"))
    val before = activeValues(settings)
    val at = before.indexOfFirst { it.id == turns[now] }.coerceAtLeast(0)
    val stays = (before.drop(at) + before.take(at)).find { v -> values.any { it.id == v.id && !it.flag("archived") } }
    if (stays != null && turns[now] != null) turns[now] = stays.id else turns.remove(now)
    return settings.with("values" to values, "valueWeeks" to obj(*turns.toList().toTypedArray()))
}

/** The list with its values in the order of `ids`; archived ones keep their place between them. */
fun orderValues(list: List<JsonObject>, ids: List<String>): List<JsonObject> {
    val next = ids.mapNotNull { id -> list.find { it.id == id } }.iterator()
    return list.map { if (it.id in ids) next.next() else it }
}

/** Gives a week another value; the weeks after it go on from that one. What was before stays as it was. */
fun setWeekValue(settings: JsonObject, week: String, id: String, start: Int, now: String): JsonObject =
    changeValues(settings, start, now) { it }.let { s -> s.with("valueWeeks" to (s.child("valueWeeks") ?: obj()).with(week to id)) }

fun toggleValue(day: Doc, id: String): Doc = day.strings("values").let { v -> day.with("values" to if (id in v) v - id else v + id) }

// ---- countdowns ----

/** A yearly date's next return; any other date is itself. */
fun nextCountdown(c: JsonObject, today: String): String {
    val date = c.str("date") ?: today
    if (!c.flag("yearly") || date >= today) return date
    // a 29 February comes back on the 28th when there is none
    fun inYear(y: Int) = YearMonth.of(y, date.substring(5, 7).toInt()).let { m -> onMonth(m, date.takeLast(2).toInt()) }
    val year = today.take(4).toInt()
    return inYear(year).takeIf { it >= today } ?: inYear(year + 1)
}
