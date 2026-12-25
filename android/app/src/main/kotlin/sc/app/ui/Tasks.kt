package sc.app.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.Instant
import java.time.ZoneOffset

private fun lists(ui: Ui, inbox: String): List<JsonObject> = listOf(obj("id" to "inbox", "name" to inbox)) + ui.planner.inbox.rows("lists")

@Composable fun Tasks(ui: Ui) {
    val items = ui.planner.inbox.rows("items")
    val today = ui.planner.today
    val lists = lists(ui, stringResource(R.string.inbox))
    var chosen by rememberSaveable { mutableStateOf("today") }
    val views = listOf("today" to stringResource(R.string.today), "all" to stringResource(R.string.all), "week" to stringResource(R.string.next7)) +
        lists.map { it.id to it.str("name").orEmpty() } +
        listOf("waiting" to stringResource(R.string.waiting), "someday" to stringResource(R.string.someday), "completed" to stringResource(R.string.completed))
    val view = if (views.any { it.first == chosen }) chosen else "today"
    val shown = items.filter { inView(it, view, items, today) }.let { l -> if (view == "completed") l.sortedByDescending { it.str("doneAt").orEmpty() }.take(100) else sortByDue(l) }

    Screen(ui, stringResource(R.string.tab_tasks), stringResource(R.string.open_n, items.count(::isActive))) {
        QuickAdd(ui, list = view.takeIf { v -> lists.any { it.id == v } })
        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((id, name) in views) if (id !in setOf("waiting") || items.any { inView(it, id, items, today) }) Choice(name, id == view, { chosen = id })
        }
        Card {
            if (shown.isEmpty()) Muted(stringResource(if (view == "today") R.string.nothing_today else R.string.nothing_here), Modifier.padding(vertical = 12.dp))
            shown.forEachIndexed { i, t -> key(t.id) { if (i > 0) Rule(); ListedRow(ui, t) } }
        }
    }
}

/** The line a task is typed on, with what was understood from it said below before it is saved. */
@Composable fun QuickAdd(ui: Ui, list: String? = null, initial: String = "", focus: Boolean = false, onSaved: () -> Unit = {}) {
    val context = LocalContext.current
    var line by rememberSaveable(initial, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue(initial, TextRange(initial.length))) }
    val text = line.text
    val lists = lists(ui, stringResource(R.string.inbox))
    val smart = ui.planner.settings.bool("smartTaskSyntax") != false
    val parsed = remember(text, lists, smart) { parseTask(text, lists, ui.planner.today, smart) }
    val target = lists.find { it.id == (parsed.str("list") ?: list ?: ui.planner.settings.str("defaultCaptureList")) } ?: lists[0]
    val requester = remember { FocusRequester() }
    if (focus) LaunchedEffect(Unit) { requester.requestFocus() }
    fun save() {
        if (text.isBlank()) return
        val task = newTask(ui.planner.inbox, parsed, ui.planner.settings, iso(System.currentTimeMillis()), list)
        ui.repo.edit("inbox") { addTask(it, task, ui.planner.settings) }
        line = TextFieldValue("")
        ui.undo(context.getString(R.string.added_to, task.str("text"), target.str("name"))) { ui.repo.edit("inbox") { d -> d.with("items" to d.rows("items").filter { it.id != task.id }) } }
        onSaved()
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Field(line, { line = it.copy(text = it.text.replace("\n", " ")) }, stringResource(R.string.add_task),Modifier.weight(1f).focusRequester(requester), onDone = ::save, placeholder = stringResource(R.string.add_task_example))
        Tool(Icons.Plus, stringResource(R.string.add), ::save, enabled = text.isNotBlank())
    }
    if (text.isNotBlank()) {
        val completions = if (smart) listCompletions(text, lists) else emptyList()
        if (completions.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            completions.forEach { (name, whole) -> SuggestionChip({ line = TextFieldValue(whole, TextRange(whole.length)) }, { Text("#$name") }) }
        }
        val unknown = if (smart && completions.isEmpty()) unknownLists(text, lists) else emptyList()
        Column(Modifier.padding(top = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
            Muted(listOf(meta(context, ui.planner, parsed, false).orEmpty(), "#" + target.str("name")).filter { it.isNotEmpty() }.joinToString(" · "))
            unknown.forEach { Muted(stringResource(R.string.unknown_list, it, target.str("name").orEmpty())) }
        }
    }
}

/** Due, length, repeat and tags in one line. */
@Composable private fun meta(context: android.content.Context, planner: Planner, t: JsonObject, listed: Boolean): String? = listOfNotNull(
    t.str("due")?.let { d -> dateText(context, d, if (d.take(4) == planner.today.take(4)) "EEEdMMM" else "dMMMy") + (t.str("dueTime")?.let { " " + clock(context, it.take(2).toInt() * 60 + it.drop(3).take(2).toInt()) } ?: "") },
    t.int("estimate")?.let { duration(context, it) },
    t.child("repeat")?.let { r -> repeatWords(context, r) },
    if (t.int("priority") == 1) stringResource(R.string.important) else null,
    if (listed) t.str("list")?.let { id -> planner.inbox.rows("lists").find { it.id == id }?.str("name") }?.let { "#$it" } else null,
    t.strings("tags").joinToString(" ") { "@$it" }.ifEmpty { null },
    t.rows("steps").takeIf { it.isNotEmpty() }?.let { s -> "${s.count { it.flag("done") }}/${s.size}" },
).joinToString(" · ").ifEmpty { null }

private fun repeatWords(context: android.content.Context, r: JsonObject): String {
    val every = maxOf(1, r.int("every") ?: 1)
    val days = r.ints("days").sorted().joinToString(", ") { dateText(context, addDays("2024-01-01", it), "EEE") }
    val plural = when (r.str("unit")) { "week" -> R.plurals.every_weeks; "month" -> R.plurals.every_months; "year" -> R.plurals.every_years; else -> R.plurals.every_days }
    return context.resources.getQuantityString(plural, every, every) + if (days.isEmpty()) "" else " ($days)"
}

/** A task of the lists: ticked in place, opened for the rest. */
@Composable fun ListedRow(ui: Ui, t: JsonObject) {
    val context = LocalContext.current
    val today = ui.planner.today
    var open by remember(t.id) { mutableStateOf(false) }
    TickRow(t.str("text").orEmpty(), t.flag("done"), {
        ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) { toggleTask(it, today, true) } }
        val next = ui.repo.state.value.inbox.rows("items").find { it.id == t.id }
        val message = if (t.child("repeat") != null && next?.flag("done") == false) context.getString(R.string.comes_back, t.str("text"), next.str("due")?.let { dateText(context, it, "EEEdMMM") }.orEmpty())
        else context.getString(if (t.flag("done")) R.string.reopened else R.string.completed_task, t.str("text"))
        ui.undo(message) { ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) { t } } }
    }, meta = meta(context, ui.planner, t, true), late = isActive(t) && (t.str("due") ?: "9") < today, onOpen = { open = true })
    if (open) TaskSheet(ui, t) { open = false }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun TaskSheet(ui: Ui, t: JsonObject, onClose: () -> Unit) {
    val context = LocalContext.current
    val lists = lists(ui, stringResource(R.string.inbox))
    var text by remember { mutableStateOf(t.str("text").orEmpty()) }
    var notes by remember { mutableStateOf(t.str("notes").orEmpty()) }
    var due by remember { mutableStateOf(t.str("due")) }
    var time by remember { mutableStateOf(t.str("dueTime")) }
    var estimate by remember { mutableStateOf(t.int("estimate")) }
    var important by remember { mutableStateOf(t.int("priority") == 1) }
    var someday by remember { mutableStateOf(t.flag("someday")) }
    var list by remember { mutableStateOf(listIdOf(t)) }
    var picking by remember { mutableStateOf(false) }
    val today = ui.planner.today
    fun save() {
        ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) {
            // only what was changed here is written, so an edit made elsewhere meanwhile stays
            val now = ArrayList<Pair<String, Any?>>()
            if (text.isNotBlank() && text.trim() != t.str("text")) now += "text" to text.trim()
            if (notes != t.str("notes").orEmpty()) now += "notes" to notes.ifBlank { null }
            if (due != t.str("due")) now += "due" to due
            if (time != t.str("dueTime") || due == null) now += "dueTime" to time.takeIf { due != null }
            if (estimate != t.int("estimate")) now += "estimate" to estimate
            if (important != (t.int("priority") == 1)) now += "priority" to if (important) 1 else null
            if (someday != t.flag("someday")) now += "someday" to if (someday) true else null
            if (list != listIdOf(t)) now += "list" to list.takeIf { l -> l != "inbox" }
            it.with(*now.toTypedArray())
        } }
        onClose()
    }
    Sheet(onClose, stringResource(R.string.edit_task)) {
        Field(text, { text = it.replace("\n", " ") }, stringResource(R.string.task), onDone = ::save)
        Column {
            Muted(stringResource(R.string.due))
            Choices {
                Choice(stringResource(R.string.none), due == null, { due = null })
                Choice(stringResource(R.string.today), due == today, { due = today })
                Choice(stringResource(R.string.tomorrow), due == addDays(today, 1), { due = addDays(today, 1) })
                Choice(due?.takeIf { it != today && it != addDays(today, 1) }?.let { dateText(context, it, "EEEdMMM") } ?: stringResource(R.string.pick_date), due != null && due != today && due != addDays(today, 1), { picking = true })
            }
            if (due != null) Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val at = time
                if (at == null) Quiet(stringResource(R.string.add_time), { time = "09:00" })
                else {
                    TimeStepper(stringResource(R.string.time), at.take(2).toInt() * 60 + at.drop(3).take(2).toInt(), { time = "%02d:%02d".format(java.util.Locale.ROOT, it / 60, it % 60) }, range = 0..(23 * 60 + 45))
                    Quiet(stringResource(R.string.remove_time), { time = null })
                }
            }
        }
        Column {
            Muted(stringResource(R.string.estimate))
            Choices { (listOf(null, 15, 30, 45, 60, 90, 120) + estimate).distinct().sortedBy { it ?: 0 }.forEach { m -> Choice(m?.let { duration(context, it) } ?: stringResource(R.string.none), estimate == m, { estimate = m }) } }
        }
        if (lists.size > 1) Column {
            Muted(stringResource(R.string.list))
            Choices { lists.forEach { l -> Choice(l.str("name").orEmpty(), list == l.id, { list = l.id }) } }
        }
        Choices {
            Choice(stringResource(R.string.important), important, { important = !important })
            Choice(stringResource(R.string.someday), someday, { someday = !someday })
        }
        Field(notes, { notes = it }, stringResource(R.string.note), lines = 3)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Quiet(stringResource(R.string.delete), {
                ui.repo.edit("inbox") { trashTask(it, t.id, iso(System.currentTimeMillis())) }
                onClose()
                ui.undo(context.getString(R.string.deleted, t.str("text"))) {
                    ui.repo.edit("inbox") { d -> if (d.rows("items").any { it.id == t.id }) d else d.with("items" to d.rows("items") + t, "trash" to d.rows("trash").filter { it.child("item")?.id != t.id }) }
                }
            }, color = ink.negative)
            if (isOpen(t)) Quiet(stringResource(R.string.give_time_today), { save(); giveTime(ui, context, today, ui.repo.state.value.inbox.rows("items").find { it.id == t.id } ?: t, "inbox") })
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), ::save)
        }
    }
    if (picking) {
        val state = rememberDatePickerState((due ?: today).date().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
        DatePickerDialog({ picking = false }, confirmButton = {
            Quiet(stringResource(R.string.ok), { state.selectedDateMillis?.let { due = Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString() }; picking = false })
        }, dismissButton = { Quiet(stringResource(R.string.cancel), { picking = false }) }) { DatePicker(state) }
    }
}
