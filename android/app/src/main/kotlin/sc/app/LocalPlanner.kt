package sc.app

import kotlinx.serialization.json.JsonArray
import sc.core.*

/** Only user-visible fields are indexed. Never search credentials, IDs or sync metadata. */
fun Planner.localSearch(query: String): JsonArray {
    check(local)
    fun fold(text: String) = text.lowercase().replace('ı', 'i').replace("\u0307", "")
    val words = fold(query.trim()).split(Regex("\\s+"))
    val hits = mutableListOf<Doc>()
    for ((key, entry) in docs.toSortedMap(reverseOrder())) {
        val doc = entry.value ?: continue
        val date = key.substringAfter(':', "")
        val route = key.replace(':', '/')
        fun add(kind: String, title: String?, note: String? = null, href: String = route, day: String = date) {
            val text = listOfNotNull(title, note).joinToString(" ")
            if (text.isBlank() || hits.size >= 50) return
            val folded = fold(text)
            if (!words.all { it in folded }) return
            val start = (folded.indexOf(words.first()) - 36).coerceIn(0, text.length)
            hits.add(obj("kind" to kind, "key" to key, "date" to day, "href" to href,
                "title" to title.orEmpty(), "snippet" to if (note.isNullOrBlank()) title.orEmpty() else text.drop(start).take(140)))
        }
        when (key) {
            "inbox" -> {
                doc.rows("items").forEach { add("inbox", it.str("text"), it.str("notes"), "tasks") }
                doc.rows("lists").forEach { add("list", it.str("name"), href = "tasks/${it.id}") }
            }
            "settings" -> for (kind in listOf("countdown", "exam")) doc.rows(kind + "s").forEach {
                add(kind, it.str("name"), (listOfNotNull(it.str("subject")) + it.strings("topics")).joinToString(" "), "countdown", it.str("date").orEmpty())
            }
            "boards" -> doc.rows("projects").forEach { p -> p.rows("boards").forEach { b ->
                b.rows("lists").flatMap { it.rows("cards") }.forEach { c ->
                    add("card", c.str("title"), c.str("description"), "project/${p.id}/${b.id}/${c.id}")
                }
            } }
            "courses" -> doc.rows("courses").forEach { c ->
                (listOf(c) + c.rows("parts")).forEach { add("grades", it.str("name"), href = "grades?course=${c.id}") }
            }
            "routines" -> doc.rows("routines").forEach { r ->
                add("routines", r.str("name"))
                r.rows("steps").forEach { add("routines", it.str("text")) }
            }
            "bills" -> doc.rows("items").forEach { add("bills", it.str("name")) }
            else -> if (date.isNotEmpty()) {
                add(if (key.startsWith("day:")) "day-note" else "note", null, doc.str("notes"))
                for (field in listOf("experiment", "good", "change")) add("note", null, doc.str(field))
                for (field in listOf("tasks", "items", "goals", "priorities", "todos", "dates")) doc.rows(field).forEach {
                    add(if (field == "tasks") "task" else "goal", it.str("text"), it.str("notes"))
                }
                doc.rows("columns").flatMap { it.rows("blocks") }.forEach { add("block", it.str("label"), it.str("note")) }
            }
        }
        if (hits.size >= 50) break
    }
    return JsonArray(hits)
}

fun Planner.localReview(days: List<String>): Doc {
    check(local)
    val week = days.mapNotNull { doc("day:$it") }
    val sessions = week.flatMap { it.child("focus")?.rows("sessions").orEmpty() }
    val focus = sessions.groupBy { it.str("label").orEmpty() }.map { (name, entries) ->
        obj("name" to name, "minutes" to entries.sumOf { it.int("minutes") ?: 0 })
    }.sortedByDescending { it.int("minutes") }
    val revisions = week.sumOf { (it.rows("columns").size - 1).coerceAtLeast(0) }
    val habits = settings.rows("metrics").filter { !it.flag("archived") && isHabit(it) }.map { metric ->
        obj("name" to metric.str("name"), "days" to days.count { habitPlanned(metric, it) && habitState(metric, doc("day:$it"), it) == HabitState.Done })
    }
    return obj("focusOn" to focus, "habits" to habits, "totals" to obj("revisions" to revisions))
}

fun Planner.localExport(): Doc {
    check(local)
    return obj("app" to "shutdown-complete", "exportedAt" to iso(System.currentTimeMillis()),
        "docs" to docs.map { (key, entry) -> obj("key" to key, "value" to entry.value) })
}
