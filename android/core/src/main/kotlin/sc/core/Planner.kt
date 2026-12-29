package sc.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject

// Every change the app makes to a document, as pure functions of the document: no clock, no storage.

fun emptyDay(): Doc = obj(
    "columns" to listOf(obj("from" to JsonNull, "closedAt" to JsonNull, "blocks" to emptyList<Any>())),
    "tasks" to emptyList<Any>(), "notes" to "", "metrics" to obj(),
    "shutdown" to obj("done" to false, "at" to JsonNull, "steps" to obj()),
)

fun emptyFor(key: String): Doc = when {
    key.startsWith("day:") -> emptyDay()
    key.startsWith("week:") -> obj("items" to emptyList<Any>(), "notes" to "")
    key.startsWith("month:") -> obj("goals" to emptyList<Any>(), "notes" to "", "dates" to emptyList<Any>())
    key.startsWith("quarter:") -> obj("goals" to emptyList<Any>(), "notes" to "")
    key.startsWith("year:") -> obj("good" to "", "change" to "", "less" to "")
    key.startsWith("team:") -> obj("name" to "", "boards" to emptyList<Any>(), "created" to "")
    key == "inbox" -> obj("items" to emptyList<Any>())
    key == "boards" -> obj("projects" to emptyList<Any>())
    key == "courses" -> obj("scale" to obj("kind" to "percent", "max" to 100), "courses" to emptyList<Any>())
    key == "routines" -> obj("routines" to emptyList<Any>(), "log" to obj())
    key == "bills" -> obj("currency" to if (java.util.Locale.getDefault().language == "tr") "TRY" else "EUR", "items" to emptyList<Any>())
    else -> obj()
}

/** Features an account turns on by itself; every other one is on unless turned off. */
private val OPT_IN = setOf("grades", "timeReport", "routines", "bills", "values")
fun featureOn(settings: JsonObject, f: String): Boolean = settings.child("features")?.bool(f).let { if (f in OPT_IN) it == true else it != false }

// ---- blocks ----

val KINDS = listOf("deep", "shallow", "meeting", "overflow", "personal")

fun activeBlocks(day: Doc?): List<JsonObject> = day?.rows("columns")?.lastOrNull()?.rows("blocks").orEmpty().sortedBy { it.num("start") }

fun changeBlocks(day: Doc, change: (List<JsonObject>) -> List<JsonObject>): Doc {
    val columns = day.rows("columns").ifEmpty { emptyDay().rows("columns") }
    return day.with("columns" to columns.mapIndexed { i, c ->
        if (i == columns.lastIndex) c.with("blocks" to change(c.rows("blocks")).sortedBy { it.num("start") }) else c
    })
}

fun newBlock(start: Int, end: Int, label: String = "", kind: String = "deep", task: JsonObject? = null): JsonObject =
    obj("id" to uid(), "start" to start, "end" to end, "label" to label, "note" to "", "kind" to kind, "task" to task)

/** The first free stretch of `minutes` from `from` on (on quarter hours), else the longest one left of 15 or more. */
fun freeSlot(blocks: List<JsonObject>, from: Int, until: Int, minutes: Int): Pair<Int, Int>? {
    fun quarter(m: Int) = (m + 14) / 15 * 15
    var at = quarter(from)
    var best: Pair<Int, Int>? = null
    val busy = blocks.map { (it.int("start") ?: 0) to (it.int("end") ?: 0) }.sortedBy { it.first } + (until to until)
    for ((start, end) in busy) {
        val stop = minOf(start, until) / 15 * 15
        if (stop - at >= minutes) return at to at + minutes
        if (stop - at >= 15 && stop - at > (best?.let { it.second - it.first } ?: 0)) best = at to stop
        at = maxOf(at, quarter(end))
    }
    return best
}

// ---- tasks (client/src/lib/tasks.ts) ----

fun isOpen(t: JsonObject) = !t.flag("done") && !t.flag("cancelled")
fun isActive(t: JsonObject) = isOpen(t) && !t.flag("someday")
fun listIdOf(t: JsonObject) = t.str("list") ?: "inbox"

fun isBlocked(t: JsonObject, items: List<JsonObject>): Boolean {
    val after = t.strings("after")
    return isOpen(t) && after.isNotEmpty() && items.any { it.id in after && isOpen(it) }
}

/** Whether a task belongs in a collection, or in a list by its id. */
fun inView(t: JsonObject, view: String, items: List<JsonObject>, now: String): Boolean {
    val due = t.str("due")
    val start = t.str("start")
    val waiting = t.flag("waiting")
    val review = waiting && t.str("review")?.let { it <= now } == true
    return when (view) {
        "all" -> !t.flag("done")
        "someday" -> isOpen(t) && t.flag("someday")
        "waiting" -> isOpen(t) && waiting
        "today" -> !isBlocked(t, items) && isActive(t) && (!waiting || review) && (review || due != null && due <= now || start != null && start <= now)
        "week" -> !isBlocked(t, items) && isActive(t) && due != null && daysBetween(now, due) <= 7
        "completed" -> t.flag("done")
        "blocked" -> isBlocked(t, items)
        "important" -> isActive(t) && t.int("priority") == 1
        // begun: started, partly done, or some of its steps ticked
        "current" -> isActive(t) && (start != null && start <= now || (t.int("percent") ?: 0) > 0 || t.rows("steps").any { it.flag("done") })
        else -> !t.flag("done") && if (view.startsWith("tag:")) view.drop(4) in t.strings("tags") else listIdOf(t) == view
    }
}

fun sortByDue(items: List<JsonObject>): List<JsonObject> = items.sortedWith(
    compareBy({ !it.flag("pinned") }, { it.str("due") ?: "9999" }, { it.str("dueTime") ?: "99:99" }, { it.str("created").orEmpty() }),
)

val SORTS = listOf("due", "priority", "start", "created", "title", "manual")
/** A view's order; pinned tasks lead in every one, tasks without the field come last. */
fun sortTasks(items: List<JsonObject>, by: String): List<JsonObject> {
    val created = { t: JsonObject -> t.str("created").orEmpty() }
    val order: Comparator<JsonObject> = when (by) {
        "manual" -> compareBy({ it.int("sortOrder") == null }, { it.int("sortOrder") ?: 0 }, { if (it.int("sortOrder") != null) created(it) else "" })
        "priority" -> compareBy({ it.int("priority") ?: 99 }, created) // low is 9, and still comes before none
        "start" -> compareBy({ it.str("start") ?: "9999" }, created)
        "created" -> compareByDescending(created)
        "title" -> compareBy({ it.str("text").orEmpty().lowercase() }, created)
        else -> compareBy({ it.str("due") ?: "9999" }, { it.str("dueTime") ?: "99:99" }, created)
    }
    return items.sortedWith(compareByDescending<JsonObject> { it.flag("pinned") }.then(order))
}

/** Where a task stands between important and urgent. */
fun quadrantOf(t: JsonObject, today: String): Int {
    val important = t.int("priority") in 1..4
    val urgent = t.str("due")?.let { it <= addDays(today, 2) } == true
    return if (important) (if (urgent) 0 else 1) else if (urgent) 2 else 3
}

/** True when `id` waiting for `other` would come round to itself. */
fun wouldCycle(id: String, other: String, items: List<JsonObject>): Boolean {
    val by = items.associateBy { it.id }
    val seen = HashSet<String>()
    val stack = ArrayDeque(listOf(other))
    while (stack.isNotEmpty()) {
        val x = stack.removeLast()
        if (x == id) return true
        if (seen.add(x)) stack += by[x]?.strings("after").orEmpty()
    }
    return false
}

private fun fold(s: String) = s.lowercase().replace('ı', 'i').let { java.text.Normalizer.normalize(it, java.text.Normalizer.Form.NFD) }.replace(Regex("[\\u0300-\\u036f]"), "")
/** Whether a text holds what was typed, whichever keyboard typed it: "ing" finds "İngilizce". */
fun holds(text: String?, query: String): Boolean = fold(query.trim()) in fold(text.orEmpty())
/** Whether a task has every word, in its text, notes, tags or steps, and takes no longer than `limit` minutes (0: has no estimate). */
fun taskMatches(t: JsonObject, query: String, limit: Int? = null): Boolean {
    val takes = t.int("estimate") ?: 0
    if (limit != null && (if (limit == 0) takes > 0 else takes == 0 || takes > limit)) return false
    val words = fold(query).split(' ').filter { it.isNotBlank() }
    if (words.isEmpty()) return true
    val hay = fold((listOf(t.str("text"), t.str("notes")) + t.strings("tags") + t.rows("steps").map { it.str("text") }).filterNotNull().joinToString("\n"))
    return words.all { it in hay }
}
/** A saved filter's own search. */
fun filterMatches(t: JsonObject, f: JsonObject, today: String, weekStart: Int): Boolean {
    if (if (f.str("status") == "completed") !t.flag("done") else !isOpen(t)) return false
    if (!f.str("list").isNullOrEmpty() && listIdOf(t) != f.str("list")) return false
    if (!f.str("tag").isNullOrEmpty() && f.str("tag") !in t.strings("tags")) return false
    if (!f.str("priority").isNullOrEmpty() && t.int("priority")?.toString() != f.str("priority")) return false
    if (!taskMatches(t, f.str("query").orEmpty(), if (f.str("estimate") == "none") 0 else f.int("estimate"))) return false
    val due = t.str("due")
    return when (f.str("date")) {
        null, "" -> true
        "none" -> due == null
        "today" -> due == today
        "week" -> due != null && weekOf(due, weekStart) == weekOf(today, weekStart)
        "late" -> due != null && due < today
        else -> due != null && (f.str("from").isNullOrEmpty() || due >= f.str("from")!!) && (f.str("to").isNullOrEmpty() || due <= f.str("to")!!)
    }
}

/** How long tasks of a tag or list really took against their estimates, from the last 90 days; null with fewer than five. */
class Calibration(val ratio: Double, val count: Int, val tag: String?)
fun calibrate(t: JsonObject, inbox: List<JsonObject>, days: List<Pair<String, Doc>>, today: String): Calibration? {
    val from = addDays(today, -89)
    val seen = HashSet<String>()
    val done = (inbox.map { null to it } + days.sortedByDescending { it.first }.flatMap { (d, x) -> x.rows("tasks").map { d to it } }).filter { (d, x) ->
        val at = x.str("doneAt")?.take(10) ?: d
        x.flag("done") && !x.flag("cancelled") && (x.int("estimate") ?: 0) > 0 && (x.int("spent") ?: 0) > 0 && at != null && at in from..today && seen.add(x.id)
    }
    fun of(l: List<Pair<String?, JsonObject>>, tag: String?): Calibration? = if (l.size < 5) null else l.map { it.second.int("spent")!! / it.second.num("estimate")!! }.sorted().let { r -> Calibration((r[(r.size - 1) / 2] + r[r.size / 2]) / 2, r.size, tag) }
    return t.strings("tags").firstOrNull()?.let { g -> of(done.filter { g in it.second.strings("tags") }, g) } ?: of(done.filter { (d, x) -> (x.str("list") ?: if (d == null) "inbox" else null) == listIdOf(t) }, null)
}

/** Ticks or unticks a task; a repeating one of the lists comes back on its next date. */
fun toggleTask(t: JsonObject, now: String, listed: Boolean): JsonObject = when {
    t.flag("done") -> t.with("done" to false, "doneAt" to null)
    listed && t.child("repeat") != null -> t.patch(rollOn(t, now))
    else -> t.with("done" to true, "doneAt" to now)
}

/** A task as it is saved: the parsed line with the account's defaults. */
fun newTask(inbox: Doc, parsed: JsonObject, settings: JsonObject, nowIso: String, list: String? = null): JsonObject {
    val chosen = parsed.str("list") ?: list ?: settings.str("defaultCaptureList")
    val timed = parsed.str("due") != null && parsed.str("dueTime") != null
    return obj("id" to uid(), "text" to "", "done" to false, "created" to nowIso).patch(parsed).with(
        "remind" to (parsed.int("remind") ?: if (timed) settings.int("defaultTaskReminder") else null),
        "list" to chosen?.takeIf { c -> c != "inbox" && inbox.rows("lists").any { it.id == c } },
    )
}

fun addTask(inbox: Doc, task: JsonObject, settings: JsonObject): Doc =
    inbox.with("items" to if (settings.str("newTaskPosition") == "top") listOf(task) + inbox.rows("items") else inbox.rows("items") + task)

fun changeTask(doc: Doc, field: String, id: String, change: (JsonObject) -> JsonObject): Doc = doc.with(field to doc.rows(field).change(id, change))

fun trashTask(inbox: Doc, id: String, nowIso: String): Doc {
    val item = inbox.rows("items").find { it.id == id } ?: return inbox
    return inbox.with("items" to inbox.rows("items").filter { it.id != id }, "trash" to inbox.rows("trash") + obj("item" to item, "deletedAt" to nowIso))
}

fun removeTask(day: Doc, id: String): Doc = day.with("tasks" to day.rows("tasks").filter { it.id != id })

/** A task put on a later day; the day it was first written down stays with it. */
fun receiveTask(target: Doc, task: JsonObject, from: String): Doc = if (target.rows("tasks").any { it.id == task.id }) target else target.with(
    "tasks" to target.rows("tasks") + task.with("since" to (task.str("since") ?: from), "deferCount" to (task.int("deferCount") ?: 0) + 1),
)

/** The task of the lists that a day's copy of a repeating one came from. */
fun ownOf(inbox: Doc, t: JsonObject): JsonObject? = t.child("plannedRepeat")?.let { p -> inbox.rows("items").find { it.id == p.id && it.child("repeat") != null && isOpen(it) } }
/** A repeating task whose date on a day was let go: on to its next date, as one not done. */
private fun skipped(t: JsonObject, today: String): JsonObject = rollOn(t, today).let { p -> if (p["done"] == true) t.with("cancelled" to true) else t.patch(p - setOf("doneCount", "lastDone", "doneAt")) }

/**
 * A day's task given (back) to the lists as `shaped`. A copy of a repeating task has its task there already, so that one
 * takes what was decided and no second one is made. `how`: "list", "someday", "drop", or null for one put off to a date
 * or split into steps (as on the web, client/src/lib/intoLists.ts).
 */
fun intoLists(inbox: Doc, t: JsonObject, shaped: JsonObject, how: String?, today: String): Doc {
    val own = ownOf(inbox, t) ?: return if (inbox.rows("items").any { it.id == t.id }) inbox else inbox.with("items" to inbox.rows("items") + shaped.with("plannedRepeat" to null))
    val p = t.child("plannedRepeat")!!
    val same = own.str("due") == p.str("due") && own.str("start") == p.str("start")
    val due = shaped.str("due")?.takeIf { same && it != p.str("due") }
    val steps = shaped.rows("steps").filter { s -> own.rows("steps").none { it.id == s.id } }
    val next = when (how) {
        "someday" -> own.with("someday" to true)
        "drop" -> if (same) skipped(own, today) else own
        null -> own.with("due" to (due ?: own.str("due")), "steps" to (own.rows("steps") + steps).ifEmpty { null })
        else -> own
    }
    return inbox.with("items" to inbox.rows("items").map { if (it.id == own.id) next else it })
}
/** What was decided of tasks put off too often: these go back to the lists, those are deleted (a repeating one only moves on). */
fun settle(inbox: Doc, back: List<JsonObject>, gone: List<JsonObject>, today: String, now: String): Doc {
    val given = back.fold(inbox) { d, t -> intoLists(d, t, t, null, today) }
    val (repeating, plain) = gone.partition { ownOf(given, it) != null }
    return repeating.fold(given) { d, t -> intoLists(d, t, t, "drop", today) }.let { d -> d.with("trash" to d.rows("trash") + plain.map { obj("item" to it, "deletedAt" to now) }) }
}
/** Takes that back: the task leaves the lists again, or the repeating one is as it was (`own`). */
fun outOfLists(inbox: Doc, t: JsonObject, own: JsonObject?): Doc = inbox.with("items" to inbox.rows("items").filter { it.id != t.id }.map { if (own != null && it.id == own.id) own else it })

/** A day's task put into the lists, without the date it is no longer planned for. */
fun receiveListed(inbox: Doc, task: JsonObject, today: String): Doc = intoLists(inbox, task, task.with("due" to null, "dueTime" to null, "start" to null, "remind" to null), "list", today)

// ---- habits ----

/** Marks a check, writes a number, or clears with null; writing takes back a skip. */
fun setMetric(day: Doc, id: String, value: Any?): Doc {
    val next = day.with("metrics" to (day.child("metrics") ?: obj()).with(id to value))
    return if (value != null && id in day.strings("skippedHabits")) next.with("skippedHabits" to day.strings("skippedHabits") - id) else next
}

fun skipHabit(day: Doc, id: String, skip: Boolean): Doc {
    val rest = day.strings("skippedHabits") - id
    val metrics = day.child("metrics") ?: obj()
    return day.with("skippedHabits" to if (skip) rest + id else rest, "metrics" to if (skip) metrics.with(id to null) else metrics)
}

// ---- the shutdown ----

private fun shutdownOf(day: Doc) = day.child("shutdown") ?: emptyDay().child("shutdown")!!

fun setStep(day: Doc, id: String, on: Boolean): Doc =
    day.with("shutdown" to shutdownOf(day).let { s -> s.with("steps" to (s.child("steps") ?: obj()).with(id to on)) })

/** Closing records the ritual as it reads now; reopening drops that record. */
fun closeDay(day: Doc, done: Boolean, ritual: List<JsonObject>, nowIso: String): Doc = day.with(
    "shutdown" to shutdownOf(day).with(
        "done" to done, "at" to if (done) nowIso else JsonNull,
        "ritual" to if (done) ritual.map { obj("id" to it.id, "text" to it.str("text").orEmpty()) } else null,
    ),
)

fun ritualSteps(day: Doc?, settings: JsonObject): List<JsonObject> {
    val s = day?.child("shutdown")
    return if (s?.flag("done") == true && s.rows("ritual").isNotEmpty()) s.rows("ritual") else settings.rows("ritual")
}
