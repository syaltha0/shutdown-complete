package sc.core

import kotlinx.serialization.json.JsonObject

// What the server does when a document is saved (server/src/chain.mjs and the repeating tasks in server/src/db.mjs),
// for a planner kept on this phone alone: a to-do handed down the plans is ticked in all of them, and a repeating task
// planned on a day moves on in the lists when it is ticked there.

private val PLANS = listOf("quarter", "month", "week", "day")
private fun kind(key: String) = key.substringBefore(':')
private fun rows(key: String, doc: Doc?) = if (doc == null || kind(key) !in PLANS) emptyList() else planRows(key, doc)

/** The other documents that follow when `key` goes from `before` to `after`: key to new value. */
fun followTicks(key: String, before: Doc, after: Doc, docs: Map<String, Doc>, today: String): Map<String, Doc> {
    if (kind(key) !in PLANS) return emptyMap()
    val changed = LinkedHashMap<String, Doc>()
    val was = rows(key, before).associate { it.id to it.flag("done") }
    val ticked = rows(key, after).filter { it.flag("done") != (was[it.id] ?: false) }
    fun read(k: String): Doc? = if (k == key) after else changed[k] ?: docs[k]

    val queue = ArrayDeque(ticked.map { key to it })
    val seen = ticked.mapTo(HashSet()) { "$key#${it.id}" }
    fun set(k: String, id: String, done: Boolean) {
        if (k == key || !seen.add("$k#$id")) return
        val doc = read(k) ?: return
        val item = rows(k, doc).find { it.id == id } ?: return
        if (item.flag("cancelled")) return
        if (item.flag("done") != done) {
            val field = listOf("goals", "priorities", "todos").map { planField(k, it) }.first { f -> doc.rows(f).any { it.id == id } }
            changed[k] = changeTask(doc, field, id) { it.with("done" to done) }
        }
        queue += k to item.with("done" to done)
    }
    var steps = 0
    while (queue.isNotEmpty() && steps++ < 500) {
        val (k, item) = queue.removeFirst()
        val done = item.flag("done")
        val up = item.child("up")
        if (item.flag("same") && up != null) set(up.str("key").orEmpty(), up.id, done)
        val below = PLANS.getOrNull(PLANS.indexOf(kind(k)) + 1) ?: continue
        for (at in docs.keys.filter { kind(it) == below }) for (x in rows(at, read(at))) if (x.flag("same") && serves(x, k, item.id)) set(at, x.id, done)
    }

    val planned = if (kind(key) == "day") ticked.mapNotNull { t -> t.child("plannedRepeat")?.let { t to it } } else emptyList()
    val inbox = docs["inbox"]
    if (planned.isNotEmpty() && inbox != null) {
        val items = inbox.rows("items").map { t -> planned.find { (_, p) -> t.child("repeat") != null && p.id == t.id }?.let { (copy, p) -> moved(t, copy.flag("done"), p, today) } ?: t }
        if (items != inbox.rows("items")) changed["inbox"] = inbox.with("items" to items)
    }
    return changed
}

/** A repeating task of the lists after its copy on a day was ticked, or unticked: on to its next date, or back. */
private fun moved(t: JsonObject, done: Boolean, p: JsonObject, today: String): JsonObject {
    val count = t.int("doneCount") ?: 0
    val then = p.int("doneCount") ?: 0
    if (done) return if (p.str("due") == t.str("due") && p.str("start") == t.str("start") && then == count) t.patch(rollOn(t, today)) else t
    val last = t.str("lastDone")
    if (count != then + 1 || last == null) return t
    val before = t.with("due" to p.str("due"), "start" to p.str("start"), "doneCount" to then.takeIf { it > 0 }, "lastDone" to null, "done" to false, "doneAt" to null)
    // done again or given another date since then: left as it is
    val after = before.patch(rollOn(before, last))
    return if (after.str("due") == t.str("due") && after.str("start") == t.str("start") && after.flag("done") == t.flag("done")) before else t
}

/** Whether this date of a repeating task is among a day's tasks already: the lists do not offer it there a second time. */
fun plannedAmong(tasks: List<JsonObject>, t: JsonObject): Boolean = t.child("repeat") != null && tasks.any { x -> x.child("plannedRepeat")?.let { it.id == t.id && it.str("due") == t.str("due") && it.str("start") == t.str("start") } == true }

private val DAY_FIELDS = setOf(
    "text", "privacy", "list", "waiting", "waitingNote", "review", "deferCount", "due", "dueTime", "remind", "estimate", "priority",
    "tags", "notes", "steps", "url", "location", "card", "start", "created",
)
/** What a day keeps of a task from the lists; a repeating one remembers which of its dates this is. */
fun forDay(t: JsonObject): JsonObject = JsonObject(t.filterKeys { it in DAY_FIELDS || t.child("repeat") == null && it in setOf("spent", "percent") }).with(
    "id" to uid(), "done" to false,
    "steps" to t.rows("steps").map { if (t.child("repeat") == null) it else it.with("done" to false) }.ifEmpty { null },
    "plannedRepeat" to if (t.child("repeat") == null) null else obj("id" to t.id, "due" to t.str("due"), "start" to t.str("start"), "doneCount" to (t.int("doneCount") ?: 0)),
)
