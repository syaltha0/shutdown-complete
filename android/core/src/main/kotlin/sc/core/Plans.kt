package sc.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlin.math.roundToInt

// Week, month, quarter and year: how their items hang together (client/src/lib/links.ts, goalProgress.ts) and what is
// carried from one to the next.

/** The list a document keeps its items in. */
fun itemsField(key: String): String = if (key.startsWith("day:")) "tasks" else if (key.startsWith("week:")) "items" else "goals"
/** The field a plan keeps one of its lists in: goals, priorities or todos (a day has one list for all). */
fun planField(key: String, list: String): String = if (list == "goals" || key.startsWith("day:")) itemsField(key) else list
/** Every item of a document, whichever of its lists holds it. */
fun planRows(key: String, doc: Doc): List<JsonObject> = listOf("goals", "priorities", "todos").map { planField(key, it) }.distinct().flatMap { doc.rows(it) }
/** Whether a day already has this task: the same one, or its own copy of the same item of a plan (a week's priority taken every day). */
fun alreadyOn(tasks: List<JsonObject>, t: JsonObject): Boolean = tasks.any { x -> x.id == t.id || t.child("up").let { it != null && it == x.child("up") } && x.str("text")?.trim() == t.str("text")?.trim() }

/** What a plan left open: its rows by list, without the ones done, dropped or empty. */
fun leftOpen(key: String, doc: Doc?): List<Pair<String, JsonObject>> = if (doc == null) emptyList() else listOf("goals", "priorities", "todos").flatMap { list ->
    doc.rows(planField(key, list)).filter { !it.flag("done") && !it.flag("cancelled") && !it.str("text").isNullOrBlank() }.map { list to it }
}
/** An unfinished item as it goes on in the next plan: with its open steps, and tied to what it serves while that is still a plan above (`above`). */
fun carriedInto(item: JsonObject, above: List<String>): JsonObject {
    val stays = item.child("up")?.str("key") in above
    return item.with("id" to uid(), "text" to item.str("text").orEmpty().trim(), "done" to false,
        "steps" to item.rows("steps").filter { !it.flag("done") }.map { it.with("id" to uid()) }.ifEmpty { null },
        "up" to if (stays) item["up"] else null, "same" to if (stays && item.flag("same")) true else null)
}
/** A plan with items added to its lists. */
fun withItems(key: String, doc: Doc, items: List<Pair<String, JsonObject>>): Doc =
    items.groupBy({ planField(key, it.first) }, { it.second }).entries.fold(doc) { d, (field, add) -> d.with(field to d.rows(field) + add) }

/** An item for the scale below made from one above: a to-do stays the same to-do (`same`), a goal or a priority is only served. */
fun takenFrom(key: String, item: JsonObject, list: String): JsonObject =
    obj("id" to uid(), "text" to item.str("text").orEmpty(), "done" to false, "up" to link(key, item.id), "same" to (if (list == "todos") true else null), "estimate" to item.int("estimate"))

fun link(key: String, id: String): JsonObject = obj("key" to key, "id" to id)
fun serves(item: JsonObject, key: String, id: String): Boolean = item.child("up")?.let { it.str("key") == key && it.id == id } == true

/** The scale below, at its current part when that lies inside, else at its first. */
fun belowKey(key: String, today: String, start: Int): String? {
    val (kind, id) = key.split(':')
    return when (kind) {
        "quarter" -> quarterMonths(id).let { ms -> "month:" + (monthOf(today).takeIf { it in ms } ?: ms[0]) }
        "month" -> monthWeeks(id, start).let { ws -> "week:" + (weekOf(today, start).takeIf { it in ws } ?: ws[0]) }
        "week" -> weekDays(id, start).let { ds -> "day:" + (today.takeIf { it in ds } ?: ds[0]) }
        else -> null
    }
}

/** The documents one scale up whose items this one's can serve. */
fun aboveKeys(key: String, start: Int): List<String> {
    val (kind, id) = key.split(':')
    return when (kind) {
        "quarter" -> listOf("year:${id.take(4)}")
        "month" -> listOf("quarter:${quarterOf("$id-01")}")
        "week" -> weekDays(id, start).let { listOf("month:${monthOf(it[0])}", "month:${monthOf(it[6])}").distinct() }
        "day" -> listOf("week:${weekOf(id, start)}")
        else -> emptyList()
    }
}

/** Adds to a document an item that serves `parent`, in the same words. */
fun addServing(doc: Doc, key: String, parentKey: String, parent: JsonObject, list: String = "goals"): Doc = planField(key, list).let { f ->
    doc.with(f to doc.rows(f) + takenFrom(parentKey, parent, list))
}

class GoalProgress(val done: Int, val total: Int, val week: Int, val weeks: Int) {
    val donePct = (done * 100.0 / total).roundToInt()
    val elapsedPct = (week * 100.0 / weeks).roundToInt()
}

/** The items that serve a goal, straight or through others, each with the document it is in (`docs`: months first, then weeks, then days). */
fun linkedItems(goalKey: String, goalId: String, docs: List<Pair<String, Doc>>): List<Pair<String, JsonObject>> {
    val parents = hashSetOf("$goalKey#$goalId")
    val linked = ArrayList<Pair<String, JsonObject>>()
    for ((key, doc) in docs) for (item in planRows(key, doc)) {
        val up = item.child("up") ?: continue
        if ("${up.str("key")}#${up.id}" !in parents || !parents.add("$key#${item.id}")) continue
        if (!item.flag("cancelled")) linked += key to item
    }
    return linked
}

/** How far a goal is, by what serves it in the documents below. */
fun goalProgress(goalKey: String, goalId: String, weeks: List<String>, currentWeek: String, docs: List<Pair<String, Doc>>): GoalProgress? {
    val linked = linkedItems(goalKey, goalId, docs)
    if (linked.isEmpty()) return null
    val at = weeks.indexOf(currentWeek)
    val week = if (at >= 0) at + 1 else if (weeks.isNotEmpty() && currentWeek > weeks.last()) weeks.size else 0
    return GoalProgress(linked.count { it.second.flag("done") }, linked.size, week, maxOf(1, weeks.size))
}

// ---- what a quarter says about its goals (client/src/lib/quarter.ts) ----

class GoalWork(val linked: List<Pair<String, JsonObject>>, val months: List<Pair<String, JsonObject>>, val weeks: Map<String, List<Pair<String, JsonObject>>>) {
    val done: Int get() = linked.count { it.second.flag("done") }
}
/** A goal's work by week. A to-do taken into a day is the same one as in its week: there it counts once. */
fun goalWork(goalKey: String, goalId: String, docs: List<Pair<String, Doc>>, start: Int): GoalWork {
    val linked = linkedItems(goalKey, goalId, docs)
    val refs = linked.map { (k, x) -> "$k#${x.id}" }.toSet()
    val (months, rest) = linked.partition { it.first.startsWith("month:") }
    val weeks = rest.filterNot { (k, x) -> k.startsWith("day:") && x.flag("same") && x.child("up")?.let { "${it.str("key")}#${it.id}" } in refs }
        .groupBy { (k, _) -> k.substringAfter(':').let { if (k.startsWith("day:")) weekOf(it, start) else it } }
    return GoalWork(linked, months, weeks.toSortedMap())
}

enum class Gap { Unplanned, MonthOnly, Idle }
/** What holds an open goal back: nothing serves it, it is in a month but in no week, or the last weeks (so many) had no work for it and no later one has any. */
fun goalGap(done: Boolean, work: GoalWork, own: List<String>, current: String): Pair<Gap, Int>? {
    if (done) return null
    if (work.linked.isEmpty()) return Gap.Unplanned to 0
    if (work.weeks.isEmpty()) return Gap.MonthOnly to 0
    if (current > own.last() || work.weeks.keys.any { it > current }) return null
    val gone = own.filter { it <= current }
    val idle = gone.size - 1 - gone.indexOfLast { it in work.weeks }
    return if (idle >= 2) Gap.Idle to idle else null
}

data class Mark(val from: String, val to: String, val text: String)
/** What a stretch of days has to be planned around: exams, days off, countdowns and the dates kept with its months. */
fun marksIn(from: String, to: String, settings: JsonObject, months: List<Doc>, dayOff: String): List<Mark> {
    fun on(x: JsonObject, name: String) = x.str("date").orEmpty().let { Mark(it, it, x.str(name).orEmpty()) }
    return ((if (featureOn(settings, "exams")) settings.rows("exams").map { on(it, "name") } else emptyList()) +
        settings.rows("exceptions").map { Mark(it.str("from").orEmpty(), it.str("to").orEmpty(), it.str("label").orEmpty().ifEmpty { dayOff }) } +
        (if (featureOn(settings, "countdown")) settings.rows("countdowns").map { c -> nextCountdown(c, from).let { Mark(it, it, c.str("name").orEmpty()) } } else emptyList()) +
        months.flatMap { m -> m.rows("dates").map { on(it, "text") } })
        .distinctBy { it.from to it.text.trim() }.filter { it.text.isNotBlank() && it.to >= from && it.from <= to }.sortedBy { it.from }
}

/** Goals the check-in still has to ask about: those already taken into the next quarter are settled. */
fun unsettled(doc: Doc): List<JsonObject> = doc.rows("goals").filter { !it.str("text").isNullOrBlank() && !it.flag("cancelled") && doc.child("carried")?.str(it.id) == null }

/** What the goals ask for today: a look at them on the day chosen for it ("middle"), or the check-in from the last day on, through the next quarter ("end"). */
fun quarterDue(id: String, doc: Doc, today: String): String? {
    val (from, to) = quarterRange(id)
    if (doc.child("checkin") != null || today < from || unsettled(doc).none { !it.flag("done") }) return null
    if (today >= to) return if (today <= quarterRange(addQuarters(id, 1)).second) "end" else null
    return if (doc.str("nextReview")?.let { it.isNotEmpty() && it <= today } == true) "middle" else null
}

/** The goals looked over: dropped ones leave the list, others may be reworded, and the next look is at the quarter's end. */
fun reviewGoals(doc: Doc, choices: Map<String, String>, texts: Map<String, String>, today: String): Doc = doc.with("reviewed" to today, "nextReview" to null,
    "goals" to doc.rows("goals").filter { choices[it.id] != "drop" }.map { g -> texts[g.id]?.trim()?.takeIf { choices[g.id] == "change" && it.isNotEmpty() }?.let { g.with("text" to it) } ?: g })
/** Puts a review back; what was added or changed meanwhile stays. */
fun undoReview(now: Doc, was: Doc, choices: Map<String, String>, texts: Map<String, String>): Doc {
    val goals = now.rows("goals").map { g -> if (choices[g.id] == "change" && g.str("text") == texts[g.id]?.trim()) g.with("text" to was.rows("goals").find { it.id == g.id }?.str("text")) else g }.toMutableList()
    was.rows("goals").forEachIndexed { i, g -> if (choices[g.id] == "drop" && goals.none { it.id == g.id }) goals.add(minOf(i, goals.size), g) }
    return now.with("reviewed" to was.str("reviewed"), "nextReview" to was.str("nextReview"), "goals" to goals)
}

/** Goals of a quarter left open, offered once to the next year. One settled at the check-in (kept, changed or dropped) is not asked about again. */
fun carriable(doc: Doc?): List<JsonObject> = doc?.rows("goals").orEmpty().filter {
    !it.flag("done") && !it.flag("cancelled") && !it.str("text").isNullOrBlank() && doc?.child("carried")?.str(it.id) == null && doc?.child("checkin")?.child("choices")?.str(it.id) == null
}
/** A goal as it goes on in a later quarter: with its if-then plan and open steps; the checkpoints were for the one that ends. */
fun intoQuarter(goal: JsonObject, quarter: String): JsonObject = carriedInto(goal, listOf("year:${quarter.take(4)}")).with("checkpoints" to null)

fun markCarried(doc: Doc, went: Map<String, String?>): Doc = doc.with("carried" to (doc.child("carried") ?: obj()).patch(went))

/** The goals a quarter's check-in adds to the next one. */
fun checkinGoals(goals: List<JsonObject>, choices: Map<String, String>, steps: Map<String, String>, next: String): List<JsonObject> = goals.mapNotNull { g ->
    val step = steps[g.id]?.trim().orEmpty()
    when (choices[g.id]) {
        "keep" -> intoQuarter(g, next).let { k -> k.with("steps" to if (step.isEmpty()) k["steps"] else k.rows("steps") + obj("id" to uid(), "text" to step, "done" to false)) }
        "change" -> obj("id" to uid(), "text" to step.ifEmpty { g.str("text").orEmpty() }, "done" to false)
        else -> null
    }
}

// ---- how days went ----

/** Focused minutes of a day; the number written in the metric wins over what the timer measured. */
fun dayFocus(day: Doc?, settings: JsonObject): Int {
    val id = settings.child("focus")?.let { if (it["metricId"] is JsonNull) null else it.str("metricId") ?: "deep" } ?: if (settings.child("focus") == null) "deep" else null
    return id?.let { day?.child("metrics")?.num(it) }?.let { maxOf(0, (it * 60).roundToInt()) } ?: focusMinutes(day)
}
fun closed(day: Doc?): Boolean = day?.child("shutdown")?.flag("done") == true

/** Minutes the ranges cover; where they overlap, a minute counts once. */
fun unionMinutes(spans: List<Pair<Int, Int>>, from: Int = Int.MIN_VALUE, to: Int = Int.MAX_VALUE): Int {
    var total = 0
    var edge = Int.MIN_VALUE
    for ((s, e) in spans.map { maxOf(it.first, from) to minOf(it.second, to) }.filter { it.second > it.first }.sortedBy { it.first }) {
        if (e <= edge) continue
        total += e - maxOf(s, edge)
        edge = e
    }
    return total
}

val JsonObject.start: Int get() = int("start") ?: 0
val JsonObject.end: Int get() = int("end") ?: 0
val JsonObject.span: Pair<Int, Int> get() = start to end

/** The plan as it stood at the end: each version's blocks up to where it was redrawn, then the last version. */
fun effectivePlan(day: Doc?): List<JsonObject> = day?.rows("columns").orEmpty().flatMap { c ->
    val closed = c.int("closedAt") ?: return@flatMap c.rows("blocks")
    c.rows("blocks").filter { it.start < closed }.map { it.with("end" to minOf(it.end, closed)) }
}.sortedBy { it.start }
fun minutesOfKind(day: Doc?, kind: String): Int = unionMinutes(effectivePlan(day).filter { it.str("kind") == kind }.map { it.span })

fun heatLevel(minutes: Int): Int = if (minutes <= 0) 0 else if (minutes < 30) 1 else if (minutes < 60) 2 else if (minutes < 120) 3 else 4
fun longestStreak(marks: List<Boolean>): Int { var best = 0; var run = 0; for (m in marks) { run = if (m) run + 1 else 0; best = maxOf(best, run) }; return best }

/** What the 28 days before `anchor` usually held, per focused day and per week; null with too little to tell. */
class Baseline(val perDay: Double, val perWeek: Double)
fun baseline(anchor: String, get: (String) -> Doc?): Baseline? {
    val minutes = (1..28).map { focusMinutes(get(addDays(anchor, -it))) }.filter { it > 0 }
    return if (minutes.size < 5) null else Baseline(minutes.sum().toDouble() / minutes.size, minutes.sum() / 4.0)
}
fun overCapacity(planned: Int, usual: Double): Boolean = planned > usual * 1.4 && planned - usual >= 60

/** How much of a day is left once the fixed time, the deep work and the tasks' estimates are taken out. */
class DayCapacity(val available: Int, val fixed: Int, val planned: Int, val estimated: Int, val unestimated: Int) { val left = available - fixed - planned - estimated }
fun dayCapacity(day: Doc, events: List<Pair<Int, Int>>, settings: JsonObject, from: Int?, adding: List<JsonObject>): DayCapacity {
    fun fold(s: String?) = s.orEmpty().trim().lowercase()
    val blocks = effectivePlan(day)
    val r0 = (settings.int("startHour") ?: 9) * 60
    val r1 = (settings.int("endHour") ?: 17) * 60
    val lo = maxOf(r0, from ?: r0)
    val (deep, other) = blocks.partition { it.str("kind") == "deep" }
    val fixed = unionMinutes(events + other.map { it.span }, lo, r1)
    val planned = unionMinutes(events + blocks.map { it.span }, lo, r1) - fixed
    val onGrid = blocks.map { fold(it.str("label")) }.toSet()
    val linked = blocks.mapNotNull { it.child("task")?.id }.toSet()
    val own = day.rows("tasks").filter { !it.flag("done") && !it.str("text").isNullOrBlank() }
    val more = adding.filter { a -> !a.flag("done") && !a.str("text").isNullOrBlank() && day.rows("tasks").none { fold(it.str("text")) == fold(a.str("text")) } }
    val open = (own + more).filter { fold(it.str("text")) !in onGrid && it.id !in linked }
    check(deep.size + other.size == blocks.size)
    return DayCapacity(maxOf(0, r1 - lo), fixed, planned, open.sumOf { it.int("estimate") ?: 0 }, open.count { it.int("estimate") == null })
}

/** The day the week is looked back at; who has only just set the planner up has no week behind them yet. */
fun reviewDue(settings: JsonObject, weekStart: Int, today: String): Boolean =
    (settings.int("reviewDay") ?: Math.floorMod(weekStart + 6, 7)) == today.date().dayOfWeek.value % 7 && settings.str("setupAt").let { it == null || today >= addDays(it, 3) }
