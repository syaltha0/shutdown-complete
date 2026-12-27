package sc.app.ui

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.Instant
import java.time.ZoneId
import java.util.TimeZone

// ---- the planner as files of its own ----

private fun md(s: String) = s.replace("\\", "\\\\").replace(Regex("([\\[\\]*_`<>#])"), "\\\\$1")
private fun shownBlocks(d: JsonObject) = d.rows("columns").lastOrNull { it.str("closedAt") == null }?.rows("blocks").orEmpty()
private fun days(docs: List<JsonObject>) = docs.sortedBy { it.str("key") }.mapNotNull { d -> d.str("key")?.takeIf { it.startsWith("day:") }?.let { k -> d.child("value")?.let { k.drop(4) to it } } }
private fun metricNames(docs: List<JsonObject>) = docs.find { it.str("key") == "settings" }?.child("value")?.rows("metrics").orEmpty().associate { it.id to it.str("name").orEmpty() }

fun markdownOf(context: Context, docs: List<JsonObject>): String = buildString {
    val names = metricNames(docs)
    append("# Shutdown Complete\n\n")
    for (doc in docs.sortedBy { it.str("key") }) {
        val key = doc.str("key").orEmpty()
        val d = doc.child("value") ?: continue
        if (key.startsWith("day:")) {
            append("## ${key.drop(4)}\n\n")
            for (b in shownBlocks(d)) {
                append("- ${timeOf(b.start)}–${timeOf(b.end)} ${md(b.str("label").orEmpty())} (${b.str("kind")})${b.str("subject")?.takeIf { it.isNotEmpty() }?.let { " — " + md(it) }.orEmpty()}\n")
                b.str("note")?.takeIf { it.isNotEmpty() }?.let { append("  ${md(it)}\n") }
            }
            for (t in d.rows("tasks")) append("- [${if (t.flag("done")) "x" else " "}] ${md(t.str("text").orEmpty())}\n")
            d.str("notes")?.takeIf { it.isNotEmpty() }?.let { append("### ${context.getString(R.string.w_publication_notes)}\n\n$it\n") }
            d.child("metrics")?.forEach { (id, v) -> if (v !is kotlinx.serialization.json.JsonNull) append("- ${md(names[id] ?: id)}: $v\n") }
            append("\n")
        } else if (Regex("^(week|month|quarter):").containsMatchIn(key) || key == "inbox") {
            append("## $key\n\n")
            for (t in d.rows("goals").ifEmpty { d.rows("items") }) append("- [${if (t.flag("done")) "x" else " "}] ${md(t.str("text").orEmpty())}\n")
            d.str("notes")?.takeIf { it.isNotEmpty() }?.let { append("$it\n") }
            append("\n")
        }
    }
}

private fun head(context: Context, vararg ids: Int) = ids.map { context.getString(it) }
fun blocksCsv(context: Context, docs: List<JsonObject>): String = csv(listOf(head(context, R.string.w_publication_date, R.string.w_publication_start, R.string.w_publication_end, R.string.w_publication_kind, R.string.w_publication_label, R.string.w_publication_subject)) +
    days(docs).flatMap { (date, d) -> shownBlocks(d).map { listOf(date, timeOf(it.start), timeOf(it.end), it.str("kind"), it.str("label"), it.str("subject")) } })
fun metricsCsv(context: Context, docs: List<JsonObject>): String {
    val names = metricNames(docs)
    return csv(listOf(head(context, R.string.w_publication_date, R.string.w_publication_name, R.string.w_publication_value)) + days(docs).flatMap { (date, d) -> d.child("metrics").orEmpty().filterValues { it !is kotlinx.serialization.json.JsonNull }.map { (id, v) -> listOf(date, names[id] ?: id, v.toString()) } })
}
fun focusCsv(context: Context, docs: List<JsonObject>, from: String, to: String): String {
    fun at(s: String?) = s?.let { runCatching { Instant.parse(it).atZone(ZoneId.systemDefault()).let { z -> timeOf(z.hour * 60 + z.minute) } }.getOrDefault(it) }.orEmpty()
    return csv(listOf(head(context, R.string.w_publication_date, R.string.w_publication_start, R.string.w_publication_end, R.string.w_publication_minutes, R.string.w_publication_label, R.string.w_publication_subject, R.string.w_publication_task, R.string.w_publication_source, R.string.w_publication_reason)) +
        days(docs).filter { it.first in from..to }.flatMap { (date, d) -> d.child("focus")?.rows("sessions").orEmpty().map { s ->
            val manual = s.str("source") == "manual"
            listOf(date, if (manual) "" else at(s.str("start")), if (manual) "" else at(s.str("end")), s.int("minutes"), s.str("label"), s.str("subject"), s.str("taskText"), if (manual) "manual" else "timer", s.str("reason"))
        } })
}
fun gradesCsv(context: Context, doc: JsonObject): String = csv(listOf(head(context, R.string.w_settingsUi_gradesColumns_0, R.string.w_settingsUi_gradesColumns_1, R.string.w_settingsUi_gradesColumns_2, R.string.w_settingsUi_gradesColumns_3, R.string.w_settingsUi_gradesColumns_4, R.string.w_settingsUi_gradesColumns_5, R.string.w_settingsUi_gradesColumns_6, R.string.w_settingsUi_gradesColumns_7, R.string.w_settingsUi_gradesColumns_8)) +
    doc.rows("courses").flatMap { c -> c.rows("parts").map { p -> listOf(c.str("name"), p.str("name"), p.num("weight"), p.num("score"), doc.child("scale")?.num("max"), p.str("date"), c.num("credits"), c.num("target"), if (c.flag("archived")) "archived" else "") } })
fun billsCsv(context: Context, doc: JsonObject): String = csv(listOf(head(context, R.string.w_settingsUi_billsColumns_0, R.string.w_settingsUi_billsColumns_1, R.string.w_settingsUi_billsColumns_2, R.string.w_settingsUi_billsColumns_3, R.string.w_settingsUi_billsColumns_4, R.string.w_settingsUi_billsColumns_5, R.string.w_settingsUi_billsColumns_6, R.string.w_settingsUi_billsColumns_7, R.string.w_settingsUi_billsColumns_8, R.string.w_settingsUi_billsColumns_9)) +
    doc.rows("items").map { b -> listOf(b.str("name"), b.num("amount"), doc.str("currency"), b.str("kind"), b.str("cycle"), b.str("anchor"), if (b.flag("autopay")) "yes" else "", b.str("endsOn"), if (b.flag("archived")) "archived" else "", b.strings("paid").joinToString(" ")) })

// ---- what other apps wrote ----

/** Tasks from a Todoist or TickTick export: the file, what is in it, then into the lists. */
@Composable fun TaskImportSheet(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    var source by remember { mutableStateOf("todoist") }
    var completed by remember { mutableStateOf(false) }
    var file by remember { mutableStateOf<Pair<String, String>?>(null) }
    val parsed = remember(file, source, completed) { file?.let { (name, text) -> runCatching { readTasks(text, source, name, completed) }.getOrNull() } }
    val open = rememberFile(arrayOf("text/*", "application/vnd.ms-excel", "application/octet-stream")) { name, bytes -> file = name.substringAfterLast('/').substringAfterLast(':') to bytes.decodeToString() }
    Sheet(onClose, stringResource(R.string.w_taskImport_title)) {
        Segments(listOf("todoist" to "Todoist", "ticktick" to "TickTick"), source, { source = it })
        SwitchRow(stringResource(R.string.w_taskImport_completed), completed, { completed = it })
        Secondary(file?.first ?: stringResource(R.string.w_taskImport_file), open, Modifier.fillMaxWidth())
        if (file != null && parsed == null) Text(stringResource(R.string.w_taskImport_error), color = ink.negative)
        parsed?.let { p ->
            val inbox = ui.planner.inbox
            val next = mergeTasks(inbox, p)
            val added = next.rows("items").size - inbox.rows("items").size
            Text(stringResource(R.string.w_taskImport_count, added, next.rows("lists").size - inbox.rows("lists").size))
            Column { p.tasks.take(5).forEach { (list, t) -> Muted("$list: ${t.str("text")}") } }
            Small("${stringResource(R.string.w_taskImport_duplicates, p.tasks.size - added)} · ${stringResource(R.string.w_taskImport_skipped, p.skipped)}")
            Primary(stringResource(R.string.w_taskImport_confirm), {
                onClose()
                ui.repo.edit("inbox") { mergeTasks(it, p) }
                ui.undo(context.getString(R.string.w_taskImport_result, added)) {
                    val known = inbox.rows("items").mapTo(HashSet()) { it.id }
                    val mine = p.tasks.mapTo(HashSet()) { it.second.id }
                    ui.repo.edit("inbox") { b -> b.rows("items").filter { it.id !in mine || it.id in known }.let { left -> b.with("items" to left, "lists" to b.rows("lists").filter { l -> inbox.rows("lists").any { it.id == l.id } || left.any { it.str("list") == l.id } }) } }
                }
            }, Modifier.fillMaxWidth(), enabled = added > 0)
        }
    }
}

/** Classes brought into the weekly schedule from a calendar file or a pasted timetable, each looked over first. */
@Composable fun TimetableSheet(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    var pasted by remember { mutableStateOf(ui.planner.local) }
    var text by remember { mutableStateOf("") }
    var slots by remember { mutableStateOf<List<Slot>?>(null) }
    var out by remember { mutableStateOf(emptySet<Int>()) }
    var kind by remember { mutableStateOf("meeting") }
    var until by remember { mutableStateOf<String?>(null) }
    // the last day offered for all of them: the latest, when each class has one
    fun last(l: List<Slot>) = if (l.all { it.until != null }) l.maxOfOrNull { it.until!! } else null
    fun show(l: List<Slot>) { slots = l; out = emptySet(); until = last(l) }
    val open = rememberFile(arrayOf("text/calendar", "text/*", "application/octet-stream")) { _, bytes ->
        ui.attempt(context, { ui.say(if (it.code == "not-a-calendar") R.string.w_schedImport_notCalendar else R.string.w_schedImport_failed); true }) {
            show(ui.repo.call("api/schedule/ics", "POST", obj("ics" to bytes.decodeToString(), "tz" to TimeZone.getDefault().id)).obj().rows("slots").map { Slot(it.str("title").orEmpty(), it.ints("days"), it.start, it.end, it.str("note").orEmpty(), it.str("since"), it.str("until")) })
        }
    }
    Sheet(onClose, stringResource(R.string.w_schedImport_title)) {
        if (!ui.planner.local) Segments(listOf(false to stringResource(R.string.w_schedImport_fromFile), true to stringResource(R.string.w_schedImport_fromText)), pasted, { pasted = it; slots = null })
        if (pasted) {
            Field(text, { text = it; if (it.isBlank()) slots = null else show(readTimetable(it)) }, stringResource(R.string.w_schedImport_textLabel), lines = 5, placeholder = stringResource(R.string.w_schedImport_textPh))
            Small(stringResource(R.string.w_schedImport_textHint))
        } else {
            Secondary(stringResource(R.string.w_schedImport_fileLabel), open, Modifier.fillMaxWidth())
            Small(stringResource(R.string.w_schedImport_fileHint))
        }
        val list = slots ?: return@Sheet
        if (list.isEmpty()) return@Sheet Text(stringResource(R.string.w_schedImport_nothing), color = ink.negative)
        Muted(pluralStringResource(R.plurals.w_schedImport_found, list.size, list.size))
        val week = weekDays(ui.thisWeek, 1)
        Column { list.forEachIndexed { i, s -> TickRow(s.title, i !in out, { out = if (i in out) out - i else out + i }, "${s.days.joinToString(", ") { dateText(context, week[it], "EEE") }} · ${clock(context, s.start)}–${clock(context, s.end)}" + if (s.note.isEmpty()) "" else " · ${s.note}", picks = true) } }
        Picker(stringResource(R.string.w_schedImport_kindLabel), listOf("meeting", "deep", "shallow", "personal").map { it to stringResource(kindName(it)) }, kind, { kind = it })
        DateField(stringResource(R.string.w_repeatEnd), until, { until = it })
        val chosen = list.filterIndexed { i, _ -> i !in out }
        Primary(stringResource(R.string.w_schedImport_add, chosen.size), {
            onClose()
            // left as offered, each class ends when it does; a day chosen here counts for all
            val own = until == last(list)
            val add = chosen.map { obj("id" to uid(), "label" to it.title, "note" to it.note, "kind" to kind, "subject" to it.title, "start" to it.start, "end" to it.end, "days" to it.days, "since" to (it.since ?: ui.today), "until" to if (own) it.until else until) }
            ui.repo.edit("settings") { it.with("schedule" to it.rows("schedule") + add) }
            ui.undo(context.getString(R.string.w_schedImport_added, add.size)) { ui.repo.edit("settings") { s -> s.with("schedule" to s.rows("schedule").filter { x -> add.none { it.id == x.id } }) } }
        }, Modifier.fillMaxWidth(), enabled = chosen.isNotEmpty())
    }
}
