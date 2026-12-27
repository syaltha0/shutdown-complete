package sc.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt

// What the day's plan can do beyond single blocks: redraw the rest of the day, split, make room, repeat, templates and
// a drafted schedule. The rules are those of client/src/lib (layout, blockSplit, repeat, templates, scheduleDraft).

const val MAX_COLUMNS = 4
private const val SNAP = 5

class Revised(val day: Doc, val left: List<JsonObject>, val moved: Int)

/** Crosses out the rest of the day at `at` and starts the next version: with what is left ("cut"), later ("shift") or empty. */
fun revise(day: Doc, at: Int, mode: String, end: Int, resumeNote: String? = null): Revised {
    val columns = day.rows("columns")
    val last = columns.last()
    val open = last.rows("blocks").filter { it.end > at }.sortedBy { it.start }
    val left = ArrayList<JsonObject>()
    var moved = 0
    fun kept(b: JsonObject) = b.with("id" to uid(), "start" to maxOf(b.start, at)).takeIf { it.end - it.start >= SNAP }
    val carried = when (mode) {
        "cut" -> open.mapNotNull(::kept)
        "shift" -> {
            // an appointment, also one drawn from a calendar, keeps its hour
            fun stays(b: JsonObject) = b.str("kind") == "meeting" || b.child("source") != null
            val fixed = open.filter(::stays).mapNotNull(::kept)
            var cursor = at
            val later = open.filter { !stays(it) }.mapNotNull { b ->
                val length = b.end - b.start
                var s = maxOf(cursor, b.start)
                for (f in fixed) if (s < f.end && s + length > f.start) s = f.end
                if (s + length > end) { left += b; return@mapNotNull null }
                if (s != maxOf(b.start, at)) moved++
                cursor = s + length
                b.with("id" to uid(), "start" to s, "end" to s + length)
            }
            (later + fixed).sortedBy { it.start }
        }
        else -> emptyList()
    }
    // a bookmark for the block the day broke in, on the version that is crossed out
    val note = resumeNote?.trim()?.ifEmpty { null }
    val under = open.find { it.start < at }
    val closed = last.with("closedAt" to at, "blocks" to if (note != null && under != null) last.rows("blocks").change(under.id) { it.with("resumeNote" to note) } else last.rows("blocks"))
    return Revised(day.with("columns" to columns.dropLast(1) + closed + obj("from" to at, "closedAt" to JsonNull, "blocks" to carried)), left, moved)
}

fun undoRevision(day: Doc): Doc = day.rows("columns").let { c -> if (c.size < 2) day else day.with("columns" to c.dropLast(2) + c[c.size - 2].with("closedAt" to JsonNull)) }

// ---- split and room ----

fun splitTimes(b: JsonObject): List<Int> =
    if (b.str("repeatId") != null || b.child("source") != null || b.end - b.start < 30) emptyList() else ((b.start / 15 + 1) * 15 until b.end step 15).toList()

fun splitBlock(day: Doc, b: JsonObject, at: Int): Doc = changeBlocks(day) { list ->
    list.flatMap { x -> if (x.id != b.id) listOf(x) else listOf(x.with("end" to at), obj("id" to uid(), "start" to at, "end" to x.end, "label" to x["label"], "note" to x["note"], "kind" to x["kind"], "subject" to x["subject"])) }
}

/** Moves a block and those it would touch later by `delta`; null when they do not fit before `until`. */
fun shiftLater(blocks: List<JsonObject>, id: String, delta: Int, until: Int): List<JsonObject>? {
    val first = blocks.find { it.id == id } ?: return null
    val chain = hashSetOf(id)
    var edge = first.end
    do {
        val more = blocks.filter { it.id !in chain && it.start >= first.start && it.start < edge + delta }
        more.forEach { chain += it.id; edge = maxOf(edge, it.end) }
    } while (more.isNotEmpty())
    if (edge + delta > until) return null
    return blocks.map { if (it.id in chain) it.with("start" to it.start + delta, "end" to it.end + delta) else it }
}

/** New times for the neighbours of a block that was just moved or resized: they give way where there is room. */
fun makeRoom(blocks: List<JsonObject>, id: String, start: Int, end: Int, until: Int): Map<String, Pair<Int, Int>> {
    val changes = HashMap<String, Pair<Int, Int>>()
    val later = HashMap<String, Pair<Int, Int>>()
    val was = blocks.find { it.id == id }
    fun over(a: Pair<Int, Int>, b: Pair<Int, Int>) = a.first < b.second && b.first < a.second
    fun worth(cut: Int, length: Int) = cut * 2 <= length && length - cut >= 15
    val others = blocks.filter { it.id != id }.sortedWith(compareBy({ it.start }, { it.end }))
    val fixed = others.filter { b -> b.str("kind") == "meeting" || b.child("source") != null || was != null && over(b.span, was.span) }
    var edge = end
    for (b in others) {
        if (b in fixed || b.end <= start) continue
        val length = b.end - b.start
        if (b.start < start && b.end <= end && worth(b.end - start, length)) { changes[b.id] = b.start to start; continue }
        if (b.start >= edge) break
        val next = if (b.start >= start && worth(edge - b.start, length)) edge to b.end else edge to edge + length
        if (next.second > until || fixed.any { over(it.span, next) }) return changes
        later[b.id] = next
        edge = next.second
    }
    return changes + later
}

/** Free stretches between the occupied ones, on quarter hours. */
fun freeIntervals(busy: List<Pair<Int, Int>>, from: Int, until: Int): List<Pair<Int, Int>> {
    val out = ArrayList<Pair<Int, Int>>()
    var cursor = from
    fun gap(to: Int) { val a = (cursor + 14) / 15 * 15; val b = to / 15 * 15; if (b > a) out += a to b }
    for ((s, e) in busy.sortedBy { it.first }) {
        if (s >= until) break
        if (e <= cursor || e <= s) continue
        if (s > cursor) gap(s)
        cursor = e
    }
    gap(until)
    return out
}

/** Deep blocks in a row, longer than `after` minutes without a pause. */
class LongRun(val start: Int, val end: Int, val blocks: List<JsonObject>)
fun longRuns(blocks: List<JsonObject>, after: Int): List<LongRun> {
    if (after <= 0) return emptyList()
    val out = ArrayList<LongRun>()
    var run = ArrayList<JsonObject>()
    fun close() { if (run.size > 1 && run.maxOf { it.end } - run[0].start > after) out += LongRun(run[0].start, run.maxOf { it.end }, run); run = ArrayList() }
    for (b in blocks.sortedBy { it.start }) {
        val deep = b.str("kind") == "deep" && b.child("source") == null
        if (!deep) { close(); continue }
        if (run.isNotEmpty() && b.start - run.maxOf { it.end } >= 5) close()
        run += b
    }
    close()
    return out
}
/** The blocks with a pause of `minutes` in the run, near the threshold; nothing before `from` changes. */
fun insertBreak(blocks: List<JsonObject>, run: LongRun, after: Int, minutes: Int, until: Int, from: Int): List<JsonObject>? {
    val ids = run.blocks.map { it.id }.toSet()
    val fixed = blocks.filter { it.id !in ids }
    fun free(a: Int, b: Int) = fixed.none { it.start < b && a < it.end }
    for (i in (1 until run.blocks.size).sortedBy { abs(run.blocks[it].start - run.start - after) }) {
        val before = run.blocks.take(i)
        val rest = run.blocks.drop(i)
        val right = rest[0].start
        val leftEnd = before.maxOf { it.end }
        val shift = minutes + maxOf(0, leftEnd - right)
        val end = rest.maxOf { it.end } + shift
        if (right >= from && end <= until && free(leftEnd, end)) {
            val moving = rest.map { it.id }.toSet()
            return blocks.map { if (it.id in moving) it.with("start" to it.start + shift, "end" to it.end + shift) else it }.sortedBy { it.start }
        }
        val previous = before.last()
        val trimmed = minOf(previous.end, right) - minutes
        if (trimmed >= from && trimmed - previous.start >= 5 && before.dropLast(1).all { it.end <= right - minutes } && free(right - minutes, right)) return blocks.map { if (it.id == previous.id) it.with("end" to trimmed) else it }
    }
    return null
}

// ---- repeats ----

fun repeatFromBlock(b: JsonObject, days: List<Int>, date: String, every: Int, until: String?): JsonObject = obj(
    "id" to uid(), "label" to b["label"], "note" to b["note"], "kind" to b["kind"], "subject" to b["subject"], "start" to b.start, "end" to b.end,
    "days" to days, "since" to date, "every" to if (every > 1) every else null, "until" to until,
)

private fun phase(since: String, every: Int, date: String): Int = if (every <= 1) 0 else Math.floorMod(weeksBetween(weekStart(weekId(since)), weekStart(weekId(date))), every)

/** The rule at another frequency, still coming on `date`. */
fun changeFrequency(rule: JsonObject, every: Int, date: String): JsonObject {
    val since = rule.str("since") ?: date
    if ((rule.int("every") ?: 1) == every) return rule
    val next = rule.with("every" to if (every > 1) every else null)
    val p = phase(since, every, date)
    if (date < since || p == 0) return next
    return next.with("since" to minOf(addDays(since, p * 7), date))
}

/** The next dates of a rule after `after`, and the first one a day off skips. */
class RepeatPreview(val dates: List<String>, val skipped: Pair<String, String>?)
fun repeatPreview(rule: JsonObject, after: String, exceptions: List<JsonObject>): RepeatPreview {
    val dates = ArrayList<String>()
    var skipped: Pair<String, String>? = null
    val days = rule.ints("days")
    if (days.isEmpty()) return RepeatPreview(dates, null)
    val since = rule.str("since") ?: after
    var d = if (after < since) since else addDays(after, 1)
    var i = 0
    while (dates.size < 3 && i++ < 400) {
        if (rule.str("until")?.let { d > it } == true) break
        if (weekdayOf(d) in days && phase(since, rule.int("every") ?: 1, d) == 0) {
            val off = exceptions.find { e -> (e.str("from") ?: "9") <= d && d <= (e.str("to") ?: "") && (e.str("applies") == "all" || rule.id in e.strings("applies")) }
            if (off == null) dates += d else if (skipped == null) skipped = d to off.str("label").orEmpty()
        }
        d = addDays(d, 1)
    }
    return RepeatPreview(dates, skipped)
}

private val CARRIED = setOf("label", "note", "kind", "subject", "start", "end")
/** What of a change to a repeating block goes on to the weeks ahead. */
fun changeRule(schedule: List<JsonObject>, id: String, fields: Map<String, Any?>): List<JsonObject> = schedule.change(id) { it.patch(fields.filterKeys { k -> k in CARRIED }) }

// ---- days off ----

fun daysOff(settings: JsonObject, date: String): List<JsonObject> = settings.rows("exceptions").filter { (it.str("from") ?: "9") <= date && date <= (it.str("to") ?: "") }
/** Turns a day off or on again; a longer absence is cut around it. */
fun toggleDayOff(settings: JsonObject, date: String, label: String): List<JsonObject> {
    val on = daysOff(settings, date)
    val all = settings.rows("exceptions")
    if (on.isEmpty()) return all + obj("id" to uid(), "from" to date, "to" to date, "label" to label, "applies" to "all")
    return all.flatMap { e ->
        if (e !in on) listOf(e) else listOfNotNull(
            if (e.str("from")!! < date) e.with("to" to addDays(date, -1)) else null,
            if (date < e.str("to")!!) e.with("id" to uid(), "from" to addDays(date, 1)) else null,
        )
    }
}

// ---- templates ----

enum class Fit { Add, Before, Overlap }
fun planTemplate(day: Doc, template: JsonObject, floor: Int): List<Pair<JsonObject, Fit>> {
    val busy = activeBlocks(day).map { it.span }.toMutableList()
    return template.rows("blocks").map { t ->
        t to if (t.start < floor) Fit.Before else if (busy.any { it.first < t.end && it.second > t.start }) Fit.Overlap else Fit.Add.also { busy += t.span }
    }
}
fun applyTemplate(day: Doc, template: JsonObject, floor: Int): Doc {
    val add = planTemplate(day, template, floor).filter { it.second == Fit.Add }.map { (t, _) -> t.with("id" to uid()) }
    return changeBlocks(day) { it + add }
}
fun templateFrom(day: Doc, name: String, days: List<Int>): JsonObject = obj("id" to uid(), "name" to name, "days" to days, "blocks" to activeBlocks(day).map { b -> JsonObject(b.filterKeys { it in CARRIED }) })

// ---- a drafted schedule ----

/** What was placed and what was not, and why. A task too long for any opening says in `splits` how many blocks would hold it; `longest` is the widest opening it met. */
class Draft(val placed: List<JsonObject>, val out: List<Pair<JsonObject, String>>, val splits: Map<String, Int> = emptyMap(), val longest: Map<String, Int> = emptyMap())
private const val MIN_PART = 30
/** Where a length goes in the free time: whole in the first opening that holds it, else in the fewest parts of half an hour or more, else nowhere. */
fun proposeSlots(free: List<Pair<Int, Int>>, earliest: Int, minutes: Int): List<Pair<Int, Int>> {
    val open = free.map { (a, z) -> maxOf(a, earliest) to z }
    open.find { (a, z) -> z - a >= minutes }?.let { (a, _) -> return listOf(a to a + minutes) }
    val usable = open.filter { (a, z) -> z - a >= MIN_PART }
    fun size(s: Pair<Int, Int>) = s.second - s.first
    val longestFirst = compareBy<Pair<Int, Int>>({ -size(it) }, { it.first })
    var held = 0
    var count = 0
    for (s in usable.sortedWith(longestFirst)) { held += size(s); count++; if (held >= minutes) break }
    if (held < minutes || count * MIN_PART > minutes) return emptyList()
    // the longest openings so far are kept until that many of them can hold it all: the earliest finish
    var chosen = emptyList<Pair<Int, Int>>()
    for (s in usable) { chosen = (chosen + s).sortedWith(longestFirst).take(count); if (chosen.sumOf(::size) >= minutes) break }
    var left = minutes
    return chosen.sortedBy { it.first }.mapIndexed { i, s -> val take = minOf(size(s), left - (count - i - 1) * MIN_PART); left -= take; s.first to s.first + take }
}
/** Places tasks (each with "list": day or inbox) into the free time from `from` on: important first, then due, then long. A share of the time stays free for interruptions, and room stays around appointments; the tasks in `split` may go in parts. */
fun draftSchedule(date: String, blocks: List<JsonObject>, events: List<Pair<Int, Int>>, tasks: List<Pair<JsonObject, String>>, all: List<JsonObject>, from: Int, until: Int, split: Set<String> = emptySet(), reserve: Int = 0, buffer: Int = 0): Draft {
    fun wide(s: Pair<Int, Int>) = maxOf(from, s.first - buffer) to s.second + buffer
    val close = until - ceil(maxOf(0, until - from) * reserve / 100.0).toInt()
    val free = freeIntervals(blocks.map { if (it.child("source") != null) wide(it.span) else it.span } + events.map(::wide), from, maxOf(from, close)).toMutableList()
    val splits = HashMap<String, Int>()
    val longest = HashMap<String, Int>()
    val placed = ArrayList<JsonObject>()
    val out = ArrayList<Pair<JsonObject, String>>()
    val ends = HashMap<String, Int>()
    for (b in blocks) b.child("task")?.let { ends[it.id] = maxOf(ends[it.id] ?: 0, b.end) }
    val waiting = tasks.sortedWith(compareBy(
        { when (it.first.int("priority")) { 1 -> 0; 5 -> 1; 9 -> 2; else -> 3 } }, { it.first.str("due") ?: "9999" }, { it.first.str("dueTime") ?: "99:99" }, { -(it.first.int("estimate") ?: 0) }, { it.first.str("created") ?: "9999" },
    )).toMutableList()
    // one without an estimate is said to lack it even when it also waits: giving it one is what helps
    waiting.removeAll { (t, _) -> ((t.int("estimate") ?: 0) <= 0).also { if (it) out += t to "no-estimate" } }
    while (waiting.isNotEmpty()) {
        // a task comes after the ones it waits for; when only such are left, they are said to be blocked
        val next = waiting.find { (t, _) -> t.strings("after").none { a -> all.any { it.id == a && isOpen(it) } && a !in ends } }
        if (next == null) { waiting.forEach { out += it.first to "blocked" }; break }
        waiting -= next
        val (t, list) = next
        val length = ((t.int("estimate") ?: 0) + 14) / 15 * 15
        val earliest = t.strings("after").mapNotNull { ends[it] }.maxOrNull() ?: from
        val first = (earliest + 14) / 15 * 15
        val slots = proposeSlots(free, first, length)
        if (slots.isEmpty() || slots.size > 1 && t.id !in split) {
            val gap = free.maxOfOrNull { it.second - maxOf(it.first, first) } ?: 0
            out += t to if (gap <= 0) "past-closing" else "too-long"
            if (gap > 0) longest[t.id] = gap
            if (slots.size > 1) splits[t.id] = slots.size
            continue
        }
        for ((at, end) in slots) {
            val i = free.indexOfFirst { at >= it.first && end <= it.second }
            val (a, z) = free.removeAt(i)
            if (end < z) free.add(i, end to z)
            if (a < at) free.add(i, a to at)
            placed += newBlock(at, end, t.str("text").orEmpty(), if (end - at >= 45) "deep" else "shallow", if (list == "day") obj("id" to t.id, "list" to "day", "day" to date) else obj("id" to t.id, "list" to "inbox"))
                .with("taskLabel" to if (list == "day") t["text"] else null, "subject" to t.strings("tags").firstOrNull())
        }
        ends[t.id] = slots.last().second
    }
    return Draft(placed.sortedBy { it.start }, out, splits, longest)
}

// ---- the end of the work ----

/** When the work of today ends at this pace, against the hour it should. */
class Forecast(val finish: Int?, val close: Int, val unestimated: Int)
fun closingMinute(settings: JsonObject): Int = settings.int("endHour")?.takeIf { settings.flag("setupDone") && !settings.flag("wholeDay") && it in 12..23 }?.times(60) ?: 1050
fun forecast(from: Int, blocks: List<JsonObject>, tasks: List<JsonObject>, events: List<Pair<Int, Int>>, settings: JsonObject): Forecast {
    fun fold(s: String?) = s.orEmpty().trim().lowercase()
    val close = closingMinute(settings)
    val ids = blocks.mapNotNull { it.child("task")?.id }.toSet()
    val names = blocks.filter { it.child("task") == null }.map { fold(it.str("label")) }.toSet()
    val open = tasks.filter { isActive(it) && !it.str("text").isNullOrBlank() }
    val need = open.filter { it.id !in ids && fold(it.str("text")) !in names }.sumOf { it.int("estimate") ?: 0 }
    val none = open.count { (it.int("estimate") ?: 0) <= 0 }
    val lastEnd = maxOf(from, blocks.maxOfOrNull { it.end } ?: from)
    if (lastEnd == from && need == 0) return Forecast(null, close, none)
    var left = need + (maxOf(0, close - from) * (settings.int("interruptionReserve") ?: 0) / 100.0).roundToInt()
    var cursor = from
    for ((s, e) in (blocks.map { it.span } + events).sortedBy { it.first }) {
        if (left == 0 || s >= cursor + left) break
        left -= maxOf(0, s - cursor)
        cursor = maxOf(cursor, e)
    }
    return Forecast(maxOf(lastEnd, cursor + left), close, none)
}
