package sc.core

import kotlinx.serialization.json.JsonObject
import java.security.MessageDigest
import java.time.LocalDate

/** Reads the CSV other apps export: quoted fields over several lines, commas or semicolons. Throws when a quote never closes. */
fun readCsv(input: String): List<List<String>> {
    val text = input.removePrefix("﻿").replace(Regex("\r\n?"), "\n")
    val lines = text.split('\n')
    val first = lines.find { "TYPE" in it || "Title" in it } ?: lines[0]
    val delimiter = if (first.count { it == ';' } > first.count { it == ',' }) ';' else ','
    val rows = ArrayList<List<String>>()
    var row = ArrayList<String>()
    val cell = StringBuilder()
    var quoted = false
    var i = 0
    while (i < text.length) {
        val c = text[i]
        if (c == '"') { if (quoted && text.getOrNull(i + 1) == '"') { cell.append('"'); i++ } else quoted = !quoted }
        else if (!quoted && (c == delimiter || c == '\n')) { row.add(cell.toString()); cell.clear(); if (c == '\n') { rows.add(row); row = ArrayList() } }
        else cell.append(c)
        i++
    }
    require(!quoted) { "CSV" }
    if (cell.isNotEmpty() || row.isNotEmpty()) { row.add(cell.toString()); rows.add(row) }
    return rows
}

/** Tasks another app exported, each with the name of its list, and how many rows had nothing to bring. */
class TaskFile(val tasks: List<Pair<String, JsonObject>>, val skipped: Int, val identity: String)

private fun dated(v: String): Pair<String?, String?> {
    val m = Regex("^(\\d{4}-\\d{2}-\\d{2})(?:[T ](\\d{2}):(\\d{2}))?").find(v) ?: return null to null
    val day = m.groupValues[1].takeIf { runCatching { LocalDate.parse(it) }.isSuccess } ?: return null to null
    val h = m.groupValues[2].toIntOrNull()
    return day to if (h != null && h < 24 && m.groupValues[3].toInt() < 60) "${m.groupValues[2]}:${m.groupValues[3]}" else null
}

/** `source` is "todoist" or "ticktick"; `file` names the list when the rows do not. Throws when it is not such a file. */
fun readTasks(text: String, source: String, file: String, completed: Boolean): TaskFile {
    val todoist = source == "todoist"
    val rows = readCsv(text)
    val header = rows.indexOfFirst { if (todoist) "TYPE" in it && "CONTENT" in it else "Title" in it && "Status" in it }
    require(header >= 0) { "CSV" }
    val identity = source + ":" + MessageDigest.getInstance("SHA-256").digest(text.removePrefix("﻿").replace("\r\n", "\n").toByteArray()).joinToString("") { "%02x".format(it) }
    class Draft(val list: String, var item: JsonObject, val steps: MutableList<JsonObject> = ArrayList())
    val out = ArrayList<Draft>()
    var skipped = 0
    var section = ""
    var parent: Draft? = null
    for (i in header + 1..rows.lastIndex) {
        val r = rows[i]
        if (r.all { it.isBlank() }) continue
        // a leading ' that a spreadsheet-safe export put before =, +, - or @ is not part of the text
        fun get(key: String) = r.getOrNull(rows[header].indexOf(key)).orEmpty().trim().replace(Regex("^'(?=\\s*[=+@-])"), "")
        val title = get(if (todoist) "CONTENT" else "Title")
        val type = if (todoist) get("TYPE") else "task"
        if (type == "section") { section = title; parent = null; continue }
        if (type == "note") { parent?.let { p -> p.item = p.item.with("notes" to listOfNotNull(p.item.str("notes")?.ifEmpty { null }, title).joinToString("\n")) }; continue }
        val inner = todoist && (get("INDENT").toIntOrNull() ?: 1) > 1
        if (!inner) parent = null
        val done = if (todoist) get("COMPLETED").lowercase() in setOf("1", "true", "2") else get("Status") == "2"
        if (type != "task" || !completed && done || title.isEmpty()) { skipped++; continue }
        val raw = get(if (todoist) "DATE" else "Due Date")
        val (due, time) = dated(raw)
        val p = get(if (todoist) "PRIORITY" else "Priority")
        val item = obj("id" to "$identity:$i", "text" to title, "done" to done, "due" to due, "dueTime" to time,
            "priority" to (if (todoist) mapOf("1" to 1, "2" to 5, "3" to 9) else mapOf("5" to 1, "3" to 5, "1" to 9))[p],
            "notes" to listOf(get(if (todoist) "DESCRIPTION" else "Content"), get("Repeat"), if (due == null) raw else "", get("DEADLINE")).filter { it.isNotEmpty() }.joinToString("\n"),
            "tags" to (listOf(section) + get("Tags").split(',').map { it.trim() }).filter { it.isNotEmpty() })
        val top = parent
        if (inner && top != null) top.steps += item.with("id" to "$identity:$i:step")
        else Draft(get(if (todoist) "PROJECT" else "List Name").ifEmpty { file.removeSuffix(".csv") }, item).let { out += it; parent = it }
    }
    return TaskFile(out.map { it.list to if (it.steps.isEmpty()) it.item else it.item.with("steps" to it.steps) }, skipped, identity)
}

/** The lists with the file's tasks in them; what came in from the same file before stays as it is. */
fun mergeTasks(inbox: JsonObject, f: TaskFile): JsonObject {
    val lists = inbox.rows("lists").toMutableList()
    val items = inbox.rows("items").toMutableList()
    val known = items.mapTo(HashSet()) { it.id }
    for ((name, t) in f.tasks) {
        if (!known.add(t.id)) continue
        val list = lists.find { it.str("name") == name } ?: obj("id" to "${f.identity}:list:${lists.size}", "name" to name).also { lists += it }
        items += t.with("list" to list.id)
    }
    return inbox.with("lists" to lists, "items" to items)
}

/** A class of a timetable: what, on which weekdays (Monday = 0), from and to in minutes; a calendar file also knows its room and its first and last day. */
data class Slot(val title: String, val days: List<Int>, val start: Int, val end: Int, val note: String = "", val since: String? = null, val until: String? = null)

// weekday names as people write them, English and Turkish, long and short
private val DAYS = listOf("mon(day)?|mo|pzt|pazartesi|pts", "tue(s(day)?)?|tu|sal[ıi]?", "wed(nesday)?|we|[çc]ar([şs]amba)?|[çc]r[şs]", "thu(r(s(day)?)?)?|th|per([şs]embe)?|pr[şs]", "fri(day)?|fr|cum(a)?", "sat(urday)?|sa|cmt|cts|cumartesi", "sun(day)?|su|paz(ar)?|pzr")
    .map { Regex("^($it)$", setOf(RegexOption.IGNORE_CASE)) }
private fun dayOf(w: String): Int? = w.trim().trimEnd('.', ',', ':').replace('İ', 'i').lowercase(java.util.Locale.ROOT).let { t -> DAYS.indexOfFirst { it.matches(t) }.takeIf { it >= 0 } }
private val HOURS = Regex("(\\d{1,2})[:.](\\d{2})\\s*[-–—]\\s*(\\d{1,2})[:.](\\d{2})")

/**
 * A timetable pasted as text: either lines ("Mon 09:00-10:30 Maths"), or a table copied from a spreadsheet (a row of
 * weekday names, then rows that start with the hours and have a class in each day's column).
 */
fun readTimetable(text: String): List<Slot> {
    val lines = text.lines().map { it.trimEnd() }.filter { it.isNotBlank() }
    fun cells(l: String) = l.split(Regex("\t|\\s{2,}|;|\\|")).map { it.trim() }
    fun MatchResult.from() = groupValues[1].toInt() * 60 + groupValues[2].toInt()
    fun MatchResult.to() = groupValues[3].toInt() * 60 + groupValues[4].toInt()
    val found = ArrayList<Slot>()
    val head = lines.indexOfFirst { l -> cells(l).count { dayOf(it) != null } >= 2 && HOURS.find(l) == null }
    if (head >= 0) {
        val columns = cells(lines[head]).map(::dayOf)
        for (l in lines.drop(head + 1)) {
            val cs = cells(l)
            val at = cs.indexOfFirst { HOURS.containsMatchIn(it) }
            if (at < 0) continue
            val m = HOURS.find(cs[at])!!
            cs.forEachIndexed { i, c -> val d = columns.getOrNull(i); if (i != at && d != null && c.isNotEmpty() && !HOURS.containsMatchIn(c)) found += Slot(c, listOf(d), m.from(), m.to()) }
        }
    } else for (l in lines) {
        val m = HOURS.find(l) ?: continue
        val words = l.replaceRange(m.range, " ").split(Regex("[\\s,]+")).filter { it.isNotEmpty() }
        val title = words.filter { dayOf(it) == null }.joinToString(" ").trim('-', '–', ':', '·', ' ')
        words.mapNotNull(::dayOf).forEach { found += Slot(title, listOf(it), m.from(), m.to()) }
    }
    // the same class at the same hours is one block on several days
    return found.filter { it.title.isNotBlank() && it.end > it.start }.groupBy { Triple(it.title.lowercase(), it.start, it.end) }
        .map { (_, same) -> same[0].copy(days = same.flatMap { it.days }.distinct().sorted()) }.sortedWith(compareBy({ it.days[0] }, { it.start }))
}
