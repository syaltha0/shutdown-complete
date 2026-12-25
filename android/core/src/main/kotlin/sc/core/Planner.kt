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
    key == "inbox" -> obj("items" to emptyList<Any>())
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
        else -> !t.flag("done") && listIdOf(t) == view
    }
}

fun sortByDue(items: List<JsonObject>): List<JsonObject> = items.sortedWith(
    compareBy({ !it.flag("pinned") }, { it.str("due") ?: "9999" }, { it.str("dueTime") ?: "99:99" }, { it.str("created").orEmpty() }),
)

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

/** A day's task put into the lists, without the date it is no longer planned for. */
fun receiveListed(inbox: Doc, task: JsonObject): Doc = if (inbox.rows("items").any { it.id == task.id }) inbox else inbox.with(
    "items" to inbox.rows("items") + task.with("due" to null, "dueTime" to null, "start" to null, "remind" to null),
)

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
