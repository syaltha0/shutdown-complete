package sc.app.ui

import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.content.Context
import android.content.Intent
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.core.net.toUri
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

private fun lists(ui: Ui, inbox: String): List<JsonObject> = listOf(obj("id" to "inbox", "name" to inbox)) + ui.planner.inbox.rows("lists")

private val VIEWS = listOf("today" to R.string.w_tkViews_today, "all" to R.string.w_tkViews_all, "week" to R.string.w_tkViews_week, "important" to R.string.w_tkViews_important, "current" to R.string.w_tkViews_current,
    "waiting" to R.string.w_tkViews_waiting, "blocked" to R.string.w_tkViews_blocked, "someday" to R.string.w_tkViews_someday, "completed" to R.string.w_tkViews_completed)
private val SORT = mapOf("due" to R.string.w_tkSorts_due, "priority" to R.string.w_tkSorts_priority, "start" to R.string.w_tkSorts_start, "created" to R.string.w_tkSorts_created, "title" to R.string.w_tkSorts_title, "manual" to R.string.w_tkSorts_manual)

/** The dot of a list's colour: greys and the one hue, told apart by weight as on the web. */
/** A task list's dot, in the web's colours (client/src/styles/tokens.css). */
@Composable fun listColor(c: String?): Color = when (c) {
    "blue" -> ink.hue; "red" -> ink.negative; "grey" -> ink.control
    "violet" -> if (ink.dark) Color(0xFFA68CF2) else Color(0xFF6A48C4)
    "green" -> if (ink.dark) Color(0xFF5FC38A) else Color(0xFF2E8B4F)
    "amber" -> if (ink.dark) Color(0xFFE5B93B) else Color(0xFFD08A00)
    else -> Color.Transparent
}
@Composable fun labelColor(c: String?): Color = when (c) { "blue" -> ink.hue; "green" -> ink.primary; "grey" -> ink.control; "amber" -> ink.muted; "red" -> ink.negative; else -> Color.Transparent }

@Composable fun Tasks(ui: Ui, start: String?) {
    val context = LocalContext.current
    val doc = ui.planner.inbox
    val items = doc.rows("items")
    val today = ui.today
    val saved = ui.settings.child("views")?.child("tasks")
    val lists = lists(ui, stringResource(R.string.inbox))
    val filters = doc.rows("filters")
    val tags = items.filter { !it.flag("done") }.flatMap { it.strings("tags") }.distinct().sorted()
    var wanted by rememberSaveable { mutableStateOf(start ?: saved?.str("collection") ?: "all") }
    var query by rememberSaveable { mutableStateOf("") }
    var limit by rememberSaveable { mutableStateOf<Int?>(null) }
    var searching by rememberSaveable { mutableStateOf(false) }
    var matrix by rememberSaveable { mutableStateOf(Look.text("tasks") == "matrix") }
    var picked by remember { mutableStateOf<Set<String>?>(null) }
    var sheet by remember { mutableStateOf<String?>(null) }
    var filtering by remember { mutableStateOf<JsonObject?>(null) }
    // a way of writing a task, put on the line to be read over; the number lets the same one be picked again
    var example by remember { mutableStateOf<Pair<String, Int>?>(null) }
    val filter = filters.find { it.id == wanted }
    val view = if (filter != null || VIEWS.any { it.first == wanted } || lists.any { it.id == wanted } || wanted == "trash" || wanted.startsWith("tag:") && wanted.drop(4) in tags) wanted else "all"
    val list = lists.find { it.id == view }
    val sort = saved?.str("sort") ?: "due"
    val inside = { t: JsonObject -> if (filter != null) filterMatches(t, filter, today, ui.weekStart) else inView(t, view, items, today) }
    val shown = remember(items, view, filter, query, limit, sort, matrix) { sortTasks(items.filter { inside(it) && taskMatches(it, query, limit) && (!matrix || isActive(it)) }, if (view == "completed") "" else sort).let { l -> if (view == "completed") l.sortedByDescending { it.str("doneAt").orEmpty() }.take(200) else l } }
    val done = if (list != null) items.filter { it.flag("done") && listIdOf(it) == view && taskMatches(it, query, limit) } else emptyList()
    var doneShown by rememberSaveable(view) { mutableStateOf(saved?.flag("showCompleted") == true) }
    val name = filter?.str("name") ?: list?.str("name") ?: VIEWS.find { it.first == view }?.let { stringResource(it.second) } ?: if (view == "trash") stringResource(R.string.w_tkTrash) else "@${view.drop(4)}"
    // the trash keeps a task for thirty days
    LaunchedEffect(Unit) { val old = iso(System.currentTimeMillis() - 30L * 86_400_000); if (doc.rows("trash").any { it.str("deletedAt").orEmpty() < old }) ui.repo.edit("inbox") { b -> b.with("trash" to b.rows("trash").filter { it.str("deletedAt").orEmpty() >= old }) } }
    val waiting = items.filter { isActive(it) && it.str("list") == null && it.str("due") == null && it.str("start") == null && !it.flag("waiting") && it.child("repeat") == null }

    // nothing has ever been written down: the ways to begin, without the lists and views there is nothing in
    val first = items.isEmpty() && doc.rows("trash").isEmpty() && view != "completed" && !matrix && query.isBlank() && limit == null && picked == null && view == "all" && lists.size == 1 && filters.isEmpty()

    Screen(ui, if (first) stringResource(R.string.w_tkTitle) else name, if (first) null else if (view == "completed" || view == "trash") null else stringResource(R.string.open_n, items.count { inside(it) && isOpen(it) }), bones = Bones.Rows, actions = {
        if (!first || searching) Tool(Icons.Search, stringResource(R.string.w_tkSearch), { searching = !searching; if (!searching) { query = ""; limit = null } })
        Menu(stringResource(R.string.w_tkTools), listOfNotNull(
            stringResource(if (matrix) R.string.w_tkLayout_list else R.string.w_tkLayout_matrix) to { matrix = !matrix; Look.keep("tasks", if (matrix) "matrix" else "list") },
            stringResource(R.string.w_tkSortLabel) to { sheet = "sort" },
            stringResource(R.string.w_tkSelect) to { picked = emptySet() },
            stringResource(R.string.w_tkTemplates_title) to { sheet = "templates" },
            stringResource(R.string.w_tkFilterNew) to { filtering = obj("id" to uid(), "name" to "", "list" to list?.id, "tag" to view.takeIf { it.startsWith("tag:") }?.drop(4), "query" to query.ifBlank { null }) },
            if (filter != null) stringResource(R.string.w_tkFilterEdit) to { filtering = filter } else null,
            if (list != null && list.id != "inbox") stringResource(R.string.edit_list) to { sheet = "list" } else null,
            stringResource(R.string.w_tkNewList) to { sheet = "newlist" },
            if (list != null) stringResource(R.string.w_tkExportList) to { share(context, "$name.csv", "text/csv", tasksCsv(items.filter { listIdOf(it) == list.id }, name).toByteArray()) } else null,
            stringResource(R.string.w_tkTrash) to { wanted = "trash" },
        ), tint = ink.text)
    }) {
        // the ways to look at the tasks, then the lists, tags and saved filters
        if (!first) ChipRow(Modifier.padding(bottom = 4.dp)) {
            VIEWS.forEach { (id, n) -> val c = items.count { inView(it, id, items, today) }; if (id !in setOf("waiting", "blocked", "current") || c > 0 || view == id) Choice(stringResource(n) + if (id == "today" && c > 0) "  $c" else "", view == id) { wanted = id } }
        }
        if (!first) ChipRow(Modifier.padding(bottom = 12.dp)) {
            lists.forEach { l -> Choice(l.str("name").orEmpty() + items.count { !it.flag("done") && listIdOf(it) == l.id }.let { if (it > 0) "  $it" else "" }, view == l.id) { wanted = l.id } }
            tags.forEach { g -> Choice("@$g", view == "tag:$g") { wanted = "tag:$g" } }
            filters.forEach { f -> Choice("⌕ ${f.str("name")}", view == f.id) { wanted = f.id } }
        }
        if (searching) {
            SearchField(query, { query = it }, stringResource(R.string.w_tkSearch), focus = true)
            ChipRow(Modifier.padding(bottom = 12.dp)) { Choice(stringResource(R.string.w_tkTimeFilter_any), limit == null) { limit = null }; listOf(15, 30, 60, 120).forEach { m -> Choice("≤ ${duration(context, m)}", limit == m) { limit = if (limit == m) null else m } }; Choice(stringResource(R.string.w_tkTimeFilter_missing), limit == 0) { limit = 0 } }
        }
        if (view == "trash") return@Screen Trash(ui, doc)
        if (picked == null) key(example) { QuickAdd(ui, list = list?.id, initial = example?.first.orEmpty(), focus = example != null, view = view) }
        if (view == "inbox" && waiting.size > 1 && picked == null) Quiet(stringResource(R.string.w_triage_start, waiting.size), { sheet = "triage" })
        Spacer(Modifier.height(12.dp))
        val row: @Composable (JsonObject) -> Unit = { t -> ListedRow(ui, t, named = list == null, picked = picked?.let { t.id in it }, onPick = { picked = picked.orEmpty().let { if (t.id in it) it - t.id else it + t.id } }) }
        if (first) return@Screen FirstUse(
            stringResource(R.string.w_firstUse_tasks_title), stringResource(R.string.w_firstUse_tasks_hint),
            listOf(R.string.w_firstUse_tasks_starters_0_0 to R.string.w_firstUse_tasks_starters_0_1, R.string.w_firstUse_tasks_starters_1_0 to R.string.w_firstUse_tasks_starters_1_1, R.string.w_firstUse_tasks_starters_2_0 to R.string.w_firstUse_tasks_starters_2_1)
                .map { (line, about) -> Starter(stringResource(line), stringResource(about)) { example = context.getString(line) to (example?.second ?: 0) + 1 } }) { TasksSample(today) }
        if (matrix && view != "completed") listOf(R.string.w_tkMatrix_doNow, R.string.w_tkMatrix_schedule, R.string.w_tkMatrix_quickWins, R.string.w_tkMatrix_later).forEachIndexed { q, n ->
            val l = shown.filter { quadrantOf(it, today) == q }
            Card(title = stringResource(n), trailing = l.size.toString()) { if (l.isEmpty()) Muted(stringResource(R.string.w_tkMatrix_empty)); l.forEachIndexed { i, t -> key(t.id) { if (i > 0) Rule(); row(t) } } }
        } else Card {
            if (shown.isEmpty()) Empty(stringResource(if (query.isNotBlank() || limit != null) R.string.w_tkNoMatch else when (view) {
                "today" -> R.string.w_tkEmpty_today; "week" -> R.string.w_tkEmpty_week; "important" -> R.string.w_tkEmpty_important; "current" -> R.string.w_tkEmpty_current; "blocked" -> R.string.w_tkEmpty_blocked
                "someday" -> R.string.w_tkEmpty_someday; "completed" -> R.string.w_tkEmpty_completed; "all" -> R.string.w_tkEmpty_all; else -> R.string.w_tkEmpty_list
            }))
            if (sort == "manual" && picked == null && query.isBlank()) Sortable(shown, { ids -> ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").map { t -> ids.indexOf(t.id).let { i -> if (i < 0) t else t.with("sortOrder" to (i + 1) * 1024) } }) } }) { row(it) }
            else shown.forEachIndexed { i, t -> key(t.id) {
                val group = if (sort == "due" && view != "completed" && shown.any { it.str("due") != null }) dayGroup(t, today) else null
                if (group != null && (i == 0 || dayGroup(shown[i - 1], today) != group)) Text(dayHeading(context, group, today), Modifier.padding(top = if (i == 0) 0.dp else 18.dp, bottom = 4.dp).semantics { heading() }, color = ink.muted, style = MaterialTheme.typography.labelMedium)
                else if (i > 0) Rule()
                row(t)
            } }
        }
        if (done.isNotEmpty() && !matrix) {
            Quiet((if (doneShown) "▾ " else "▸ ") + stringResource(R.string.w_tkViews_completed) + "  ${done.size}", { doneShown = !doneShown; ui.saveView("tasks", "showCompleted" to doneShown) }, color = ink.muted)
            if (doneShown) Card { done.sortedByDescending { it.str("doneAt") }.take(100).forEachIndexed { i, t -> key(t.id) { if (i > 0) Rule(); row(t) } } }
        }
        val finished = if (view == "completed") shown else if (doneShown) done else emptyList()
        if (finished.isNotEmpty() && picked == null) Row {
            Quiet(stringResource(R.string.w_tkReopenDone), { val ids = finished.map { it.id }.toSet(); ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").map { if (it.id in ids) it.with("done" to false, "doneAt" to null) else it }) }; ui.undo(context.resources.getQuantityString(R.plurals.w_tkReopenedN, ids.size, ids.size)) { ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").map { t -> finished.find { it.id == t.id } ?: t }) } } }, color = ink.muted)
            Quiet(stringResource(R.string.w_tkDeleteDone), { trash(ui, finished, context.resources.getQuantityString(R.plurals.w_tkDoneDeleted, finished.size, finished.size)) }, color = ink.negative)
        }
        if (picked != null) Spacer(Modifier.height(150.dp))
    }
    picked?.let { ids -> PickBar(ui, items.filter { it.id in ids }, lists, shown, { picked = it }) { sheet = "savetemplate" } }
    when (sheet) {
        "sort" -> Sheet({ sheet = null }, stringResource(R.string.w_tkSortLabel)) { Column { SORT.forEach { (id, n) -> Line(stringResource(n), onClick = { ui.saveView("tasks", "sort" to id); sheet = null }, end = { if (sort == id) Icon(Icons.Check, null) }) } } }
        "templates" -> TaskTemplates(ui, lists, list?.id) { sheet = null }
        "savetemplate" -> SaveTemplate(ui, items.filter { it.id in picked.orEmpty() }) { sheet = null; picked = null }
        "newlist" -> ListSheet(ui, null, { sheet = null }) { wanted = it }
        "list" -> ListSheet(ui, list, { sheet = null }) { wanted = it }
        "triage" -> Triage(ui, remember { waiting.map { it.id } }, lists) { sheet = null }
    }
    filtering?.let { f -> FilterSheet(ui, f, filters.any { it.id == f.id }, lists, tags, { filtering = null }) { wanted = it } }
}

/** Moves tasks to the trash, with one undo for all of them. */
private fun trash(ui: Ui, tasks: List<JsonObject>, message: String) {
    val now = iso(System.currentTimeMillis())
    ui.repo.edit("inbox") { b -> tasks.fold(b) { d, t -> trashTask(d, t.id, now) } }
    ui.undo(message) { ui.repo.edit("inbox") { b -> restore(b, tasks.map { it.id }.toSet()) } }
}
private fun restore(b: Doc, ids: Set<String>): Doc = b.with("items" to b.rows("items") + b.rows("trash").mapNotNull { it.child("item") }.filter { t -> t.id in ids && b.rows("items").none { it.id == t.id } }, "trash" to b.rows("trash").filter { it.child("item")?.id !in ids })

@Composable private fun Trash(ui: Ui, doc: Doc) {
    val gone = doc.rows("trash").sortedByDescending { it.str("deletedAt") }
    var sure by remember { mutableStateOf(false) }
    Muted(stringResource(R.string.w_tkTrashHelp), Modifier.padding(start = 4.dp, bottom = 12.dp))
    Card {
        if (gone.isEmpty()) Empty(stringResource(R.string.w_tkTrashEmpty))
        gone.forEachIndexed { i, x -> x.child("item")?.let { t -> if (i > 0) Rule(); Line(t.str("text").orEmpty(), x.str("deletedAt")?.take(10)?.let { dateText(LocalContext.current, it, "dMMM") }, end = { Quiet(stringResource(R.string.w_tkRestore), { ui.repo.edit("inbox") { restore(it, setOf(t.id)) } }) }) } }
    }
    if (gone.isNotEmpty()) Quiet(stringResource(R.string.w_tkEmptyTrash), { sure = true }, color = ink.negative)
    if (sure) Confirm(stringResource(R.string.w_tkPurgeConfirm), null, stringResource(R.string.w_tkPurge), true, { sure = false }) { ui.repo.edit("inbox") { it.with("trash" to emptyList<Any>()) } }
}

/** Rows that can be held and carried to another place; `onOrder` gets the ids as they then stand. */
@Composable fun Sortable(items: List<JsonObject>, onOrder: (List<String>) -> Unit, row: @Composable (JsonObject) -> Unit) = Sortable(items, { _, ids -> onOrder(ids) }, grip = false) { t, _ -> row(t) }

/** With `grip` only what the row gives the modifier to takes hold of it, at once; otherwise the whole row does, held for a moment. */
@Composable fun Sortable(items: List<JsonObject>, onOrder: (String, List<String>) -> Unit, grip: Boolean, row: @Composable (JsonObject, Modifier) -> Unit) {
    val haptics = LocalHapticFeedback.current
    var held by remember { mutableStateOf<String?>(null) }
    var by by remember { mutableFloatStateOf(0f) }
    var order by remember(items.map { it.id }) { mutableStateOf(items.map { it.id }) }
    val heights = remember { HashMap<String, Int>() }
    val all = items.associateBy { it.id }
    order.mapNotNull { all[it] }.forEachIndexed { i, t ->
        key(t.id) {
            val drop = { held = null; by = 0f }
            val drag = { change: PointerInputChange, amount: Offset ->
                change.consume()
                by += amount.y
                val at = order.indexOf(t.id)
                val step = if (by > 0) 1 else -1
                val h = order.getOrNull(at + step)?.let { heights[it] }
                if (h != null && kotlin.math.abs(by) > h / 2f) {
                    order = order.toMutableList().apply { removeAt(at); add(at + step, t.id) }
                    by -= step * h
                    haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                }
            }
            val take = { _: Offset -> held = t.id; by = 0f; haptics.performHapticFeedback(HapticFeedbackType.LongPress) }
            val hold = Modifier.pointerInput(t.id, items.map { it.id }) {
                if (grip) detectDragGestures(onDragStart = take, onDragCancel = drop, onDragEnd = { drop(); onOrder(t.id, order) }, onDrag = drag)
                else detectDragGesturesAfterLongPress(onDragStart = take, onDragCancel = drop, onDragEnd = { drop(); onOrder(t.id, order) }, onDrag = drag)
            }
            Row(Modifier.fillMaxWidth().zIndex(if (held == t.id) 1f else 0f).graphicsLayer { translationY = if (held == t.id) by else 0f; shadowElevation = if (held == t.id) 12f else 0f }.background(ink.surface).onSizeChanged { heights[t.id] = it.height }
                .then(if (grip) Modifier else hold), verticalAlignment = Alignment.CenterVertically) { Box(Modifier.weight(1f)) { row(t, if (grip) hold else Modifier) } }
            if (i < order.lastIndex) Rule()
        }
    }
}

/** The line a task is typed on, with what was understood from it said below before it is saved. */
@Composable fun QuickAdd(ui: Ui, list: String? = null, initial: String = "", focus: Boolean = false, view: String? = null, onSaved: () -> Unit = {}) {
    val context = LocalContext.current
    var line by rememberSaveable(initial, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue(initial, TextRange(initial.length))) }
    var literal by rememberSaveable { mutableStateOf(false) }
    val text = line.text
    val lists = lists(ui, stringResource(R.string.inbox))
    val smart = ui.settings.bool("smartTaskSyntax") != false && !literal
    val parsed = remember(text, lists, smart, ui.today) { parseTask(text, lists, ui.today, smart) }
    val target = lists.find { it.id == (parsed.str("list") ?: list ?: ui.settings.str("defaultCaptureList")) } ?: lists[0]
    val requester = remember { FocusRequester() }
    if (focus) LaunchedEffect(Unit) { requester.requestFocus() }
    fun save() {
        if (text.isBlank()) return
        // a task written in a collection gets what the collection is about
        val about = when (view) { "today", "week" -> obj("due" to ui.today); "important" -> obj("priority" to 1); "current" -> obj("start" to ui.today); "someday" -> obj("someday" to true); else -> if (view?.startsWith("tag:") == true) obj("tags" to listOf(view.drop(4))) else obj() }
        val task = newTask(ui.planner.inbox, JsonObject(about + parsed).let { if (about["tags"] != null) it.with("tags" to (about.strings("tags") + parsed.strings("tags")).distinct()) else it }, ui.settings, iso(System.currentTimeMillis()), list)
        ui.repo.edit("inbox") { addTask(it, task, ui.settings) }
        line = TextFieldValue("")
        ui.undo(context.getString(R.string.added_to, task.str("text"), target.str("name"))) { ui.repo.edit("inbox") { d -> d.with("items" to d.rows("items").filter { it.id != task.id }) } }
        onSaved()
    }
    // what was said lands in the line, to be read over and saved with a tap
    val said = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { words -> spokenLine(words).let { line = TextFieldValue(it, TextRange(it.length)) } }
    }
    val listen = remember { Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale(context).toLanguageTag()) }
    val hears = remember { listen.resolveActivity(context.packageManager) != null }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Field(line, { line = it.copy(text = it.text.replace("\n", " ")) }, stringResource(R.string.add_task), Modifier.weight(1f).focusRequester(requester), onDone = ::save, placeholder = stringResource(R.string.add_task_example))
        if (text.isBlank() && hears) Tool(Icons.Mic, stringResource(R.string.speak_task), { runCatching { said.launch(listen) } })
        else FilledIconButton(::save, enabled = text.isNotBlank(), colors = IconButtonDefaults.filledIconButtonColors(ink.primary, ink.onPrimary, ink.raised, ink.muted)) { Icon(Icons.Plus, stringResource(R.string.add)) }
    }
    if (text.isNotBlank()) {
        val completions = if (smart) listCompletions(text, lists) else emptyList()
        if (completions.isNotEmpty()) ChipRow(Modifier.padding(top = 6.dp)) { completions.forEach { (name, whole) -> Choice("#$name", false) { line = TextFieldValue(whole, TextRange(whole.length)) } } }
        val unknown = if (smart && completions.isEmpty()) unknownLists(text, lists) else emptyList()
        Row(Modifier.padding(top = 6.dp, start = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }) {
                Muted(listOf(meta(context, ui, parsed, false).orEmpty(), "#" + target.str("name")).filter { it.isNotEmpty() }.joinToString(" · "))
                unknown.forEach { Muted(stringResource(R.string.unknown_list, it, target.str("name").orEmpty())) }
            }
            if (smart && parsed.size > 1 || literal) Quiet(stringResource(if (literal) R.string.w_tkSmart else R.string.w_tkLiteral), { literal = !literal }, color = ink.muted)
        }
    }
}

/** Due, length, repeat and tags in one line. */
@Composable private fun meta(context: Context, ui: Ui, t: JsonObject, listed: Boolean, named: Boolean = listed): String? = listOfNotNull(
    if (t.flag("cancelled")) stringResource(R.string.w_tkCancelled) else null,
    t.str("due")?.let { d -> dateText(context, d, if (d.take(4) == ui.today.take(4)) "EEEdMMM" else "EEEdMMMy") + (t.str("dueTime")?.let(::minuteOfTime)?.let { " " + clock(context, it) } ?: "") },
    if (t.str("due") == null) t.str("start")?.let { stringResource(R.string.w_tkStarts, dateText(context, it, "dMMM")) } else null,
    t.int("estimate")?.let { duration(context, it) },
    t.child("repeat")?.let { r -> repeatWords(context, r) },
    if (t.int("priority") == 1) stringResource(R.string.important) else null,
    if (t.flag("waiting")) stringResource(R.string.w_tkWaiting) + (t.str("waitingNote")?.ifBlank { null }?.let { ": $it" } ?: "") else null,
    if (named) t.str("list")?.let { id -> ui.planner.inbox.rows("lists").find { it.id == id }?.str("name") }?.let { "#$it" } else null,
    t.strings("tags").joinToString(" ") { "@$it" }.ifEmpty { null },
    t.rows("steps").takeIf { it.isNotEmpty() }?.let { s -> "${s.count { it.flag("done") }}/${s.size}" },
    t.int("percent")?.takeIf { it > 0 }?.let { percent(context, it) },
    if (listed && isOpen(t)) ui.planner.inbox.rows("items").filter { it.id in t.strings("after") && isOpen(it) }.joinToString(", ") { it.str("text").orEmpty() }.ifEmpty { null }?.let { stringResource(R.string.w_tkWaitsForRow, it) } else null,
).joinToString(" · ").ifEmpty { null }

private fun repeatWords(context: Context, r: JsonObject): String {
    val every = maxOf(1, r.int("every") ?: 1)
    val days = r.ints("days").sorted().joinToString(", ") { dateText(context, addDays("2024-01-01", it), "EEE") }
    val plural = when (r.str("unit")) { "week" -> R.plurals.every_weeks; "month" -> R.plurals.every_months; "year" -> R.plurals.every_years; else -> R.plurals.every_days }
    val day = r.int("monthDay")
    val rule = if (r.str("unit") == "month" && day != null && !r.flag("after")) {
        context.resources.getQuantityString(R.plurals.w_tkMonthDayRule, every, every, day)
    } else context.resources.getQuantityString(plural, every, every) + (if (days.isEmpty()) "" else " ($days)")
    return rule + (if (r.flag("after")) context.getString(R.string.w_tkAfterDone) else "") +
        (r.int("count")?.let { context.getString(R.string.w_tkTimes, it) } ?: r.str("until")?.let { context.getString(R.string.w_tkUntil, dateText(context, it, "dMMM")) } ?: "")
}

fun tickListed(ui: Ui, context: Context, t: JsonObject) {
    ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) { toggleTask(it, ui.today, true) } }
    val next = ui.repo.state.value.inbox.rows("items").find { it.id == t.id }
    val message = if (t.child("repeat") != null && next?.flag("done") == false) context.getString(R.string.comes_back, t.str("text"), next.str("due")?.let { dateText(context, it, "EEEdMMM") }.orEmpty())
    else context.getString(if (t.flag("done")) R.string.reopened else R.string.completed_task, t.str("text"))
    ui.undo(message) { ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) { t } } }
}

/** The colour of a task's priority on its tick, as on the web. */
@Composable fun priorityInk(t: JsonObject): Color = when (t.int("priority")) { 1 -> ink.negative; 5 -> if (ink.dark) Color(0xFFE5B93B) else Color(0xFFB86E00); 9 -> ink.hue; else -> ink.control }

/** What stands over a task in order of due date: its day, or the late, the pinned, the undated. */
private fun dayGroup(t: JsonObject, today: String): String = if (t.flag("pinned")) "pinned" else t.str("due")?.let { if (it < today) "late" else it } ?: "none"
private fun dayHeading(context: Context, group: String, today: String): String = when (group) {
    "pinned" -> context.getString(R.string.w_tkGroups_pinned); "late" -> context.getString(R.string.w_tkGroups_late); "none" -> context.getString(R.string.w_tkGroups_none)
    today -> context.getString(R.string.today) + ", " + dateText(context, group, "dMMMM")
    addDays(today, 1) -> context.getString(R.string.tomorrow) + ", " + dateText(context, group, "dMMMM")
    else -> dateText(context, group, if (group.take(4) == today.take(4)) "EEEEdMMMM" else "EEEEdMMMMy")
}

/** A task of the lists: ticked in place, opened for the rest, or picked along with others. */
@Composable fun ListedRow(ui: Ui, t: JsonObject, onDay: String? = null, named: Boolean = true, picked: Boolean? = null, onPick: () -> Unit = {}) {
    val context = LocalContext.current
    var open by rememberSaveable(t.id) { mutableStateOf(false) }
    val late = isActive(t) && (t.str("due") ?: "9") < ui.today
    if (picked != null) return Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).background(if (picked) ink.raised else Color.Transparent).clickable(role = Role.Checkbox, onClick = onPick).padding(vertical = 10.dp, horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Tick(picked, Modifier.padding(end = 14.dp).size(24.dp))
        Column { Text(t.str("text").orEmpty(), color = if (t.flag("done")) ink.muted else ink.text); meta(context, ui, t, true, named)?.let { Small(it, color = if (late) ink.negative else ink.muted) } }
    }
    TickRow((if (t.flag("pinned")) "⌃ " else "") + t.str("text").orEmpty(), t.flag("done"), { if (!t.flag("cancelled")) tickListed(ui, context, t) }, meta = meta(context, ui, t, true, named), late = late, onOpen = { open = true }, again = t.child("repeat") != null, line = priorityInk(t), later = isActive(t) && (t.str("start") ?: "") > ui.today, trailing = {
        if (onDay != null && isOpen(t)) Tool(Icons.Plus, stringResource(R.string.w_tkAddToDay, t.str("text").orEmpty()), { putOnDay(ui, listOf(t), onDay) }, tint = ink.muted)
        else if (t.int("priority") == 1 && isOpen(t)) Icon(Icons.Star, stringResource(R.string.important), Modifier.size(18.dp), tint = ink.negative)
    })
    if (open) TaskSheet(ui, t) { open = false }
}

private val PRESETS = listOf(
    "daily" to obj("every" to 1, "unit" to "day"), "every2" to obj("every" to 2, "unit" to "day"), "weekdays" to obj("every" to 1, "unit" to "week", "days" to listOf(0, 1, 2, 3, 4)),
    "weekly" to obj("every" to 1, "unit" to "week"), "biweekly" to obj("every" to 2, "unit" to "week"), "monthly" to obj("every" to 1, "unit" to "month"), "yearly" to obj("every" to 1, "unit" to "year"),
)

/** One task in full. Every change is kept at once, so an edit made elsewhere meanwhile stays. */
@Composable internal fun TaskSheet(ui: Ui, t: JsonObject, onClose: () -> Unit) {
    val context = LocalContext.current
    val today = ui.today
    val items = ui.planner.inbox.rows("items")
    val lists = lists(ui, stringResource(R.string.inbox))
    var text by remember { mutableStateOf(t.str("text").orEmpty()) }
    var more by rememberSaveable { mutableStateOf(false) }
    var picking by remember { mutableStateOf<String?>(null) }
    var tag by remember { mutableStateOf("") }
    fun set(vararg f: Pair<String, Any?>) { ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) { it.with(*f) } } }
    /** A rule counts from a date, on one of its weekdays when it names them. */
    fun repeat(r: JsonObject?) {
        val from = t.str("due") ?: if (t.str("start") == null) today else null
        val days = r?.ints("days").orEmpty()
        val due = if (r == null || from == null) null else if (days.isEmpty()) from else (0..6).map { addDays(from, it) }.first { weekdayOf(it) in days }
        if (due != null) set("repeat" to r, "due" to due) else set("repeat" to r)
    }
    fun due(d: String?) = set("due" to d, "repeat" to t.child("repeat")?.with("monthDay" to null), *(if (d == null) arrayOf("dueTime" to null, "remind" to null) else emptyArray()))
    val due = t.str("due")
    Sheet(onClose, stringResource(R.string.edit_task)) {
        Field(text, { text = it.replace("\n", " "); if (text.isNotBlank()) set("text" to text.trim()) }, stringResource(R.string.task))
        Column {
            Small(stringResource(R.string.due), Modifier.padding(bottom = 4.dp))
            ChipRow {
                val tomorrow = addDays(today, 1)
                val own = due != null && due != today && due != tomorrow
                Choice(if (own) dateText(context, due, "EEEdMMM") else stringResource(R.string.pick_date), own) { picking = "due" }
                Choice(stringResource(R.string.none), due == null) { due(null) }
                Choice(stringResource(R.string.today), due == today) { due(today) }
                Choice(stringResource(R.string.tomorrow), due == tomorrow) { due(tomorrow) }
                Choice(stringResource(R.string.w_tkInAWeek), false) { due(addDays(today, 7)) }
            }
        }
        if (due != null) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TimeField(stringResource(R.string.w_tkDueTime), t.str("dueTime")?.let(::minuteOfTime), { m -> set("dueTime" to m?.let(::timeOf), "remind" to if (m == null) null else t.int("remind") ?: if (t.str("dueTime") == null) ui.settings.int("defaultTaskReminder") else null) }, Modifier.weight(1f), clear = true)
            if (t.str("dueTime") != null) Picker(stringResource(R.string.w_tkRemind), listOf<Pair<Int?, String>>(null to stringResource(R.string.w_tkRemindNone), 0 to stringResource(R.string.w_tkRemindAt)) + (listOf(5, 10, 15, 30, 60, 120, 1440) + listOfNotNull(t.int("remind")?.takeIf { it > 0 })).distinct().sorted().map { it to stringResource(R.string.w_tkRemindBefore, if (it >= 1440) pluralStringResource(R.plurals.w_tkDaysN, it / 1440, it / 1440) else duration(context, it)) }, t.int("remind"), { set("remind" to it) }, Modifier.weight(1f))
        }
        Column {
            Small(stringResource(R.string.estimate), Modifier.padding(bottom = 4.dp))
            EstimateChips(t.int("estimate")) { set("estimate" to it) }
            val spent = t.int("spent") ?: 0
            if (spent > 0) Small(stringResource(R.string.w_tkFocusedFor, duration(context, spent)), Modifier.padding(top = 4.dp))
            calibrate(t, items, ui.planner.docs.filterKeys { it.startsWith("day:") }.mapNotNull { (k, v) -> v.value?.let { k.drop(4) to it } }, today)?.let { c ->
                val ratio = amount(context, Math.round(c.ratio * 10) / 10.0)
                Small(if (c.tag != null) stringResource(R.string.w_tkEstimateTag, c.tag.orEmpty(), ratio, c.count) else stringResource(R.string.w_tkEstimateList, lists.find { it.id == listIdOf(t) }?.str("name").orEmpty(), ratio, c.count), Modifier.padding(top = 4.dp))
            }
        }
        if (lists.size > 1) Column { Small(stringResource(R.string.list), Modifier.padding(bottom = 4.dp)); ChipRow { lists.forEach { l -> Choice(l.str("name").orEmpty(), listIdOf(t) == l.id) { set("list" to l.id.takeIf { it != "inbox" }) } } } }
        Column { Small(stringResource(R.string.w_tkPriority), Modifier.padding(bottom = 4.dp)); Segments(listOf(null to stringResource(R.string.w_tkPrios_0), 9 to stringResource(R.string.w_tkPrios_9), 5 to stringResource(R.string.w_tkPrios_5), 1 to stringResource(R.string.w_tkPrios_1)), t.int("priority"), { set("priority" to it) }) }
        StepsEditor(t.rows("steps")) { set("steps" to it.ifEmpty { null }) }
        Notes(t.str("notes").orEmpty(), { set("notes" to it.ifBlank { null }) }, stringResource(R.string.w_tkNotesPh), stringResource(R.string.note), 3)

        // coming back
        val r = t.child("repeat")
        val preset = if (r == null) "none" else PRESETS.find { (_, p) -> p.int("every") == (r.int("every") ?: 1) && p.str("unit") == r.str("unit") && p.ints("days") == r.ints("days") }?.first ?: "custom"
        Picker(stringResource(R.string.w_tkRepeat), listOf("none" to stringResource(R.string.w_tkRepeats_none), "daily" to stringResource(R.string.w_tkRepeats_daily), "every2" to stringResource(R.string.w_tkRepeats_every2), "weekdays" to stringResource(R.string.w_tkRepeats_weekdays), "weekly" to stringResource(R.string.w_tkRepeats_weekly), "biweekly" to stringResource(R.string.w_tkRepeats_biweekly), "monthly" to stringResource(R.string.w_tkRepeats_monthly), "yearly" to stringResource(R.string.w_tkRepeats_yearly), "custom" to stringResource(R.string.w_tkRepeats_custom)), preset, { p ->
            repeat(if (p == "none") null else if (p == "custom") (r ?: obj("unit" to "day")).with("every" to 3) else PRESETS.first { it.first == p }.second.with("after" to r?.get("after"), "count" to r?.get("count"), "until" to r?.get("until")))
        })
        if (r != null) {
            if (preset == "custom") Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val n = r.int("every") ?: 1
                Stepper(stringResource(R.string.w_tkEveryWord), n.toString(), { repeat(r.with("every" to maxOf(1, n - 1))) }, { repeat(r.with("every" to minOf(365, n + 1))) })
                Picker(stringResource(R.string.w_tkUnitLabel), listOf("day" to stringResource(R.string.w_tkUnits_day), "week" to stringResource(R.string.w_tkUnits_week), "month" to stringResource(R.string.w_tkUnits_month), "year" to stringResource(R.string.w_tkUnits_year)), r.str("unit") ?: "day", { u -> repeat(r.with("unit" to u, "days" to if (u == "week") r["days"] else null)) }, Modifier.weight(1f))
            }
            if (r.str("unit") == "week") DayChips(ui, r.ints("days")) { repeat(r.with("days" to it.ifEmpty { null })) }
            Picker(stringResource(R.string.w_tkEnds), listOf("never" to stringResource(R.string.w_tkEndNever), "count" to stringResource(R.string.w_tkEndCount), "until" to stringResource(R.string.w_tkEndUntil)), if (r.int("count") != null) "count" else if (r.str("until") != null) "until" else "never", { e ->
                repeat(r.with("count" to if (e == "count") maxOf(2, (t.int("doneCount") ?: 0) + 5) else null, "until" to if (e == "until") addDays(due ?: today, 90) else null))
            })
            r.int("count")?.let { n -> Stepper(stringResource(R.string.w_tkEndCount), n.toString(), { repeat(r.with("count" to maxOf(1, n - 1))) }, { repeat(r.with("count" to minOf(999, n + 1))) }) }
            r.str("until")?.let { d -> DateField(stringResource(R.string.w_tkEndUntil), d, { x -> if (x != null) repeat(r.with("until" to x)) }, clear = false) }
            SwitchRow(stringResource(R.string.w_tkAfter), r.flag("after"), { repeat(r.with("after" to if (it) true else null)) })
            Small(repeatWords(context, r) + (t.int("doneCount")?.takeIf { it > 0 }?.let { " · " + pluralStringResource(R.plurals.w_tkDoneTimes, it, it) } ?: ""))
        }

        if (!more) Quiet(stringResource(R.string.more_options), { more = true }, color = ink.muted) else Column(Modifier.animateContentSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DateField(stringResource(R.string.w_tkStart), t.str("start"), { set("start" to it) })
            val tags = t.strings("tags")
            Column {
                Small(stringResource(R.string.w_tkTags), Modifier.padding(bottom = 4.dp))
                Choices { tags.forEach { g -> Choice("@$g  ×", true) { set("tags" to (tags - g).ifEmpty { null }) } }; items.flatMap { it.strings("tags") }.distinct().filter { it !in tags }.take(8).forEach { g -> Choice("@$g", false) { set("tags" to tags + g) } } }
                Field(tag, { tag = it.replace(" ", "").replace("@", "") }, stringResource(R.string.w_tkTagPh), onDone = { if (tag.isNotBlank()) set("tags" to (tags + tag.trim()).distinct()); tag = "" })
            }
            val percent = t.int("percent") ?: 0
            Stepper(stringResource(R.string.w_tkProgress), percent(context, percent), { set("percent" to (percent - 10).coerceAtLeast(0).takeIf { it > 0 }) }, { set("percent" to minOf(100, percent + 10)) })
            SwitchRow(stringResource(R.string.w_tkPin), t.flag("pinned"), { set("pinned" to if (it) true else null) })
            SwitchRow(stringResource(R.string.someday), t.flag("someday"), { set("someday" to if (it) true else null) })
            SwitchRow(stringResource(R.string.w_tkCancelled), t.flag("cancelled"), { set("cancelled" to if (it) true else null, "done" to false, "doneAt" to null) })
            SwitchRow(stringResource(R.string.w_tkWaiting), t.flag("waiting"), { set("waiting" to if (it) true else null) })
            if (t.flag("waiting")) { Field(t.str("waitingNote").orEmpty(), { set("waitingNote" to it.ifBlank { null }) }, stringResource(R.string.w_tkWaitingNote)); DateField(stringResource(R.string.w_tkReview), t.str("review"), { set("review" to it) }) }
            val after = t.strings("after")
            Column {
                Small(stringResource(R.string.w_tkWaitsFor), Modifier.padding(bottom = 4.dp))
                items.filter { it.id in after }.forEach { x -> Line(x.str("text").orEmpty(), end = { Tool(Icons.Close, stringResource(R.string.w_tkWaitsForRemove, x.str("text").orEmpty()), { set("after" to (after - x.id).ifEmpty { null }) }, tint = ink.muted) }) }
                Secondary(stringResource(R.string.add), { picking = "after" })
            }
            Segments(listOf("PUBLIC" to stringResource(R.string.w_tkPrivacies_PUBLIC), "PRIVATE" to stringResource(R.string.w_tkPrivacies_PRIVATE), "CONFIDENTIAL" to stringResource(R.string.w_tkPrivacies_CONFIDENTIAL)), t.str("privacy") ?: "PUBLIC", { set("privacy" to it.takeIf { p -> p != "PUBLIC" }) })
            Field(t.str("location").orEmpty(), { set("location" to it.ifBlank { null }) }, stringResource(R.string.w_tkLocation))
            Field(t.str("url").orEmpty(), { set("url" to it.trim().ifEmpty { null }) }, stringResource(R.string.w_tkUrl), placeholder = "https://…", type = KeyboardType.Uri)
            t.str("url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }?.let { u -> Secondary(stringResource(R.string.w_tkUrlOpen), { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, u.toUri())) } }) }
        }
        if (isOpen(t)) Column {
            Small(stringResource(R.string.w_tkPlan), Modifier.padding(bottom = 4.dp))
            ChipRow {
                fun plan(d: String) { putOnDay(ui, listOf(t), d); onClose(); ui.say(context.getString(R.string.w_tkPlanned, dateText(context, d, "EEEEdMMMM"))) }
                Choice(stringResource(R.string.today), false) { plan(today) }
                Choice(stringResource(R.string.tomorrow), false) { plan(addDays(today, 1)) }
                Choice(stringResource(R.string.pick_date), false) { picking = "plan" }
                Choice(stringResource(R.string.give_time_today), false) { giveTime(ui, context, today, t, "inbox"); onClose() }
                if (activeFocus(ui.planner.doc("day:${ui.planner.focusDay}")) == null) Choice(stringResource(R.string.start_focus), false) { Focus.startWith(ui.repo, t.str("text").orEmpty(), focusSettings(ui.settings).int("focusMin") ?: 25, task = obj("id" to t.id, "text" to t["text"])); onClose(); ui.go("focus") }
            }
            Small(stringResource(if (r != null) R.string.w_tkPlanRepeat else R.string.w_tkPlanMoves), Modifier.padding(top = 4.dp))
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Quiet(stringResource(R.string.delete), { onClose(); trash(ui, listOf(t), context.getString(R.string.deleted, t.str("text"))) }, color = ink.negative)
            Spacer(Modifier.weight(1f))
            t.str("created")?.take(10)?.let { d -> runCatching { d.date() }.getOrNull()?.let { Small(stringResource(R.string.w_tkCreated, dateText(context, d, "dMMMy"))) } }
        }
    }
    when (picking) {
        "due" -> DateDialog(due ?: today, { picking = null }) { due(it) }
        "plan" -> DateDialog(addDays(today, 2), { picking = null }) { d -> if (d >= today) { putOnDay(ui, listOf(t), d); onClose(); ui.say(context.getString(R.string.w_tkPlanned, dateText(context, d, "EEEEdMMMM"))) } }
        "after" -> {
            var q by remember { mutableStateOf("") }
            Sheet({ picking = null }, stringResource(R.string.w_tkWaitsFor)) {
                Field(q, { q = it }, stringResource(R.string.w_tkWaitsForPh))
                val found = items.filter { isOpen(it) && it.id != t.id && it.id !in t.strings("after") && taskMatches(it, q) && !wouldCycle(t.id, it.id, items) }.take(20)
                if (found.isEmpty()) Muted(stringResource(R.string.w_tkWaitsForEmpty))
                Column { found.forEach { x -> Line(x.str("text").orEmpty(), onClick = { set("after" to t.strings("after") + x.id); picking = null }, end = {}) } }
            }
        }
    }
}

/** What can be done to several tasks at once, in a bar over the foot of the screen. */
@Composable private fun PickBar(ui: Ui, chosen: List<JsonObject>, lists: List<JsonObject>, shown: List<JsonObject>, onPicked: (Set<String>?) -> Unit, onTemplate: () -> Unit) {
    val context = LocalContext.current
    var sheet by remember { mutableStateOf<String?>(null) }
    val n = chosen.size
    fun bulk(message: String, change: (JsonObject) -> JsonObject) {
        val ids = chosen.map { it.id }.toSet()
        ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").map { if (it.id in ids) change(it) else it }) }
        ui.undo(message) { ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").map { t -> chosen.find { it.id == t.id } ?: t }) } }
        onPicked(emptySet())
    }
    fun plan(d: String) { putOnDay(ui, chosen.filter(::isOpen), d); onPicked(null); ui.say(context.getString(R.string.w_tkPlanned, dateText(context, d, "EEEEdMMMM"))) }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
        Surface(Modifier.padding(bottom = LocalBarSpace.current).padding(12.dp).fillMaxWidth(), shape = MaterialTheme.shapes.large, color = ink.surface, shadowElevation = 10.dp, border = floatEdge) {
            Column(Modifier.padding(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.w_tkPickedN, n), Modifier.weight(1f).padding(start = 8.dp), style = MaterialTheme.typography.titleSmall)
                    val all = shown.isNotEmpty() && shown.all { t -> chosen.any { it.id == t.id } }
                    Quiet(stringResource(if (all) R.string.w_tkPickNone else R.string.w_tkPickAll), { onPicked(if (all) emptySet() else shown.map { it.id }.toSet()) })
                    Tool(Icons.Close, stringResource(R.string.w_tkSelectDone), { onPicked(null) })
                }
                if (n > 0) ChipRow {
                    Choice(stringResource(R.string.w_tkMarkDone), false) { bulk(context.getString(R.string.w_tkDoneN, n)) { if (isOpen(it)) toggleTask(it, ui.today, true) else it } }
                    Choice(stringResource(R.string.w_tkPlanToday), false) { plan(ui.today) }
                    Choice(stringResource(R.string.w_tkPlanTomorrow), false) { plan(addDays(ui.today, 1)) }
                    Choice(stringResource(R.string.w_tkPlanDate), false) { sheet = "plan" }
                    Choice(stringResource(R.string.w_tkDraftIntoDay), false) { sheet = "draftday" }
                    Choice(stringResource(R.string.due), false) { sheet = "due" }
                    Choice(stringResource(R.string.w_tkMoveTo), false) { sheet = "list" }
                    Choice(stringResource(R.string.w_tkStarAll), false) { val star = chosen.any { it.int("priority") != 1 }; bulk(context.getString(if (star) R.string.w_tkStarredN else R.string.w_tkUnstarredN, n)) { it.with("priority" to if (star) 1 else null) } }
                    Choice(stringResource(R.string.w_tkTags), false) { sheet = "tag" }
                    Choice(stringResource(R.string.w_tkTemplates_saveAs), false, onTemplate)
                    Choice(stringResource(R.string.delete), false) { trash(ui, chosen, context.resources.getQuantityString(R.plurals.w_tkDeletedN, n, n)); onPicked(emptySet()) }
                }
            }
        }
    }
    var target by remember { mutableStateOf<String?>(null) }
    target?.let { d -> DraftPicked(ui, d, chosen.filter(::isOpen)) { target = null; onPicked(null) } }
    when (sheet) {
        "plan" -> DateDialog(addDays(ui.today, 2), { sheet = null }) { d -> plan(maxOf(d, ui.today)) }
        "draftday" -> DateDialog(ui.today, { sheet = null }) { d -> target = maxOf(d, ui.today) }
        "due" -> Sheet({ sheet = null }, stringResource(R.string.due)) {
            fun to(d: String?) { sheet = null; bulk(context.getString(R.string.w_tkDatedN, n)) { it.with("due" to d, *(if (d == null) arrayOf("dueTime" to null, "remind" to null) else emptyArray())) } }
            Column { Line(stringResource(R.string.today), onClick = { to(ui.today) }, end = {}); Line(stringResource(R.string.tomorrow), onClick = { to(addDays(ui.today, 1)) }, end = {}); Line(stringResource(R.string.w_tkInAWeek), onClick = { to(addDays(ui.today, 7)) }, end = {}); Line(stringResource(R.string.w_tkNoDue), onClick = { to(null) }, end = {}); Line(stringResource(R.string.pick_date), onClick = { sheet = "date" }) }
        }
        "date" -> DateDialog(ui.today, { if (sheet == "date") sheet = null }) { d -> bulk(context.getString(R.string.w_tkDatedN, n)) { it.with("due" to d) } }
        "list" -> Sheet({ sheet = null }, stringResource(R.string.w_tkMoveTo)) { Column { lists.forEach { l -> Line(l.str("name").orEmpty(), onClick = { sheet = null; bulk(context.getString(R.string.w_tkMovedN, n, l.str("name"))) { it.with("list" to l.id.takeIf { x -> x != "inbox" }) } }, end = {}) } } }
        "tag" -> Sheet({ sheet = null }, stringResource(R.string.w_tkTags)) { Adder(stringResource(R.string.w_tkTagPh)) { g -> sheet = null; bulk(context.getString(R.string.w_tkTaggedN, n, g)) { it.with("tags" to (it.strings("tags") + g.trim('@', ' ')).distinct()) } } }
    }
}

@Composable private fun ListSheet(ui: Ui, list: JsonObject?, onClose: () -> Unit, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    var name by remember { mutableStateOf(list?.str("name").orEmpty()) }
    var color by remember { mutableStateOf(list?.str("color")) }
    Sheet(onClose, stringResource(if (list == null) R.string.w_tkNewList else R.string.edit_list)) {
        Field(name, { name = it }, stringResource(R.string.w_tkListPh))
        Column { Small(stringResource(R.string.w_tkColour), Modifier.padding(bottom = 6.dp)); ListDots(color) { color = it } }
        if (list != null) {
            val all = ui.planner.inbox.rows("lists")
            val at = all.indexOfFirst { it.id == list.id }
            fun move(n: Int) { val to = at + n; if (to in all.indices) ui.repo.edit("inbox") { b -> b.with("lists" to b.rows("lists").toMutableList().apply { add(to, removeAt(at)) }) } }
            Row { Quiet(stringResource(R.string.w_habitUp), { move(-1) }); Quiet(stringResource(R.string.w_habitDown), { move(1) }) }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (list != null) Quiet(stringResource(R.string.w_tkDeleteList), {
                val was = ui.planner.inbox
                val gone = was.rows("items").filter { it.str("list") == list.id }
                val now = iso(System.currentTimeMillis())
                ui.repo.edit("inbox") { b -> gone.fold(b) { d, t -> trashTask(d, t.id, now) }.let { d -> d.with("lists" to d.rows("lists").filter { it.id != list.id }) } }
                onClose(); onOpen("all")
                ui.undo(context.getString(R.string.w_tkListDeleted, list.str("name"))) { ui.repo.edit("inbox") { b -> restore(b, gone.map { it.id }.toSet()).let { d -> d.with("lists" to d.rows("lists") + list) } } }
            }, color = ink.negative)
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), {
                val x = (list ?: obj("id" to uid())).with("name" to name.trim(), "color" to color)
                ui.repo.edit("inbox") { b -> b.with("lists" to if (list != null) b.rows("lists").change(x.id) { x } else b.rows("lists") + x) }
                onClose(); onOpen(x.id)
            }, enabled = name.isNotBlank())
        }
    }
}
@Composable fun ColorDots(color: String?, onPick: (String?) -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    (listOf<String?>(null) + listOf("grey", "blue", "green", "amber", "red")).forEach { c ->
        val name = stringResource(when (c) { "grey" -> R.string.w_kbColors_grey; "blue" -> R.string.w_kbColors_blue; "green" -> R.string.w_kbColors_green; "amber" -> R.string.w_kbColors_amber; "red" -> R.string.w_kbColors_red; else -> R.string.w_tkNoColour })
        Box(Modifier.size(44.dp).clip(CircleShape).background(if (color == c) ink.raised else Color.Transparent).clickable(role = Role.RadioButton, onClickLabel = name) { onPick(c) }, contentAlignment = Alignment.Center) { Box(Modifier.size(22.dp).clip(CircleShape).background(if (c == null) ink.rule else labelColor(c))) }
    }
}
@Composable private fun ListDots(color: String?, onPick: (String?) -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
    (listOf<String?>(null) + listOf("blue", "violet", "green", "amber", "red", "grey")).forEach { c ->
        val name = stringResource(when (c) { "violet" -> R.string.w_tkTints_violet; "grey" -> R.string.w_tkTints_grey; "blue" -> R.string.w_tkTints_blue; "green" -> R.string.w_tkTints_green; "amber" -> R.string.w_tkTints_amber; "red" -> R.string.w_tkTints_red; else -> R.string.w_tkNoColour })
        Box(Modifier.size(44.dp).clip(CircleShape).background(if (color == c) ink.raised else Color.Transparent).clickable(role = Role.RadioButton, onClickLabel = name) { onPick(c) }, contentAlignment = Alignment.Center) { Box(Modifier.size(22.dp).clip(CircleShape).background(if (c == null) ink.rule else listColor(c))) }
    }
}

@Composable private fun FilterSheet(ui: Ui, first: JsonObject, known: Boolean, lists: List<JsonObject>, tags: List<String>, onClose: () -> Unit, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    var f by remember { mutableStateOf(first) }
    val any = "" to stringResource(R.string.w_tkFilterAny)
    val found = ui.planner.inbox.rows("items").filter { filterMatches(it, f, ui.today, ui.weekStart) }
    Sheet(onClose, stringResource(if (known) R.string.w_tkFilterEdit else R.string.w_tkFilterNew)) {
        Field(f.str("name").orEmpty(), { f = f.with("name" to it) }, stringResource(R.string.w_tkRename))
        Field(f.str("query").orEmpty(), { f = f.with("query" to it.ifEmpty { null }) }, stringResource(R.string.w_tkSearch))
        fun set(k: String, v: String) { f = f.with(k to v.ifEmpty { null }) }
        Picker(stringResource(R.string.w_tkList), listOf(any) + lists.map { it.id to it.str("name").orEmpty() }, f.str("list").orEmpty(), { set("list", it) })
        if (tags.isNotEmpty()) Picker(stringResource(R.string.w_tkTags), listOf(any) + tags.map { it to "@$it" }, f.str("tag").orEmpty(), { set("tag", it) })
        Picker(stringResource(R.string.w_tkPriority), listOf(any, "1" to stringResource(R.string.w_tkPrios_1), "5" to stringResource(R.string.w_tkPrios_5), "9" to stringResource(R.string.w_tkPrios_9)), f.str("priority").orEmpty(), { set("priority", it) })
        Picker(stringResource(R.string.w_tkFilterStatus), listOf("" to stringResource(R.string.w_tkFilterOpen), "completed" to stringResource(R.string.w_tkViews_completed)), f.str("status").orEmpty(), { set("status", it) })
        Picker(stringResource(R.string.due), listOf(any, "today" to stringResource(R.string.today), "week" to stringResource(R.string.w_tkFilterWeek), "late" to stringResource(R.string.w_tkFilterLate), "none" to stringResource(R.string.w_tkNoDue), "range" to stringResource(R.string.w_tkFilterRange)), f.str("date").orEmpty(), { set("date", it) })
        if (f.str("date") == "range") Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { DateField(stringResource(R.string.w_timeReport_from), f.str("from"), { f = f.with("from" to it) }, Modifier.weight(1f)); DateField(stringResource(R.string.w_timeReport_to), f.str("to"), { f = f.with("to" to it) }, Modifier.weight(1f)) }
        Picker(stringResource(R.string.estimate), listOf<Pair<Int?, String>>(null to stringResource(R.string.w_tkTimeFilter_any), 0 to stringResource(R.string.w_tkTimeFilter_missing)) + (listOf(15, 30, 45, 60, 90, 120) + listOfNotNull(f.int("estimate"))).distinct().sorted().map { it to "≤ ${duration(context, it)}" }, if (f.str("estimate") == "none") 0 else f.int("estimate"), { f = f.with("estimate" to if (it == 0) "none" else it) })
        Small(pluralStringResource(R.plurals.w_tkTimeFilter_matches, found.size, found.size) + found.sumOf { it.int("estimate") ?: 0 }.let { if (it > 0) " · " + stringResource(R.string.w_tkTimeFilter_total, duration(context, it)) else "" })
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (known) Quiet(stringResource(R.string.delete), { ui.repo.edit("inbox") { b -> b.with("filters" to b.rows("filters").filter { it.id != f.id }) }; onClose(); onOpen("all"); ui.undo(context.getString(R.string.w_tkFilterDeleted, first.str("name"))) { ui.repo.edit("inbox") { b -> b.with("filters" to b.rows("filters") + first) } } }, color = ink.negative)
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), { val x = f.with("name" to f.str("name")!!.trim()); ui.repo.edit("inbox") { b -> b.with("filters" to if (known) b.rows("filters").change(x.id) { x } else b.rows("filters") + x) }; onClose(); onOpen(x.id) }, enabled = !f.str("name").isNullOrBlank())
        }
    }
}

// ---- templates of tasks ----

private fun pattern(t: JsonObject): JsonObject = JsonObject(t.filterKeys { it in setOf("text", "estimate", "tags", "notes", "priority") }).with("steps" to t.rows("steps").map(::pattern).ifEmpty { null })
private fun fromPattern(p: JsonObject): JsonObject = p.with("id" to uid(), "done" to false, "steps" to p.rows("steps").map(::fromPattern).ifEmpty { null })

@Composable private fun SaveTemplate(ui: Ui, tasks: List<JsonObject>, onClose: () -> Unit) {
    var name by remember { mutableStateOf("") }
    Sheet(onClose, stringResource(R.string.w_tkTemplates_saveAs)) {
        Field(name, { name = it }, stringResource(R.string.w_tkTemplates_name))
        Primary(stringResource(R.string.save), { ui.repo.edit("inbox") { b -> b.with("templates" to b.rows("templates") + obj("id" to uid(), "name" to name.trim(), "items" to tasks.map(::pattern))) }; onClose() }, Modifier.fillMaxWidth(), enabled = name.isNotBlank() && tasks.isNotEmpty())
    }
}
@Composable private fun TaskTemplates(ui: Ui, lists: List<JsonObject>, list: String?, onClose: () -> Unit) {
    val context = LocalContext.current
    val all = ui.planner.inbox.rows("templates")
    var target by remember { mutableStateOf(list ?: "inbox") }
    Sheet(onClose, stringResource(R.string.w_tkTemplates_title)) {
        if (all.isEmpty()) return@Sheet Muted(stringResource(R.string.w_tkTemplates_empty))
        Picker(stringResource(R.string.w_tkTemplates_target), lists.map { it.id to it.str("name").orEmpty() }, target, { target = it })
        all.forEach { t ->
            Line(t.str("name").orEmpty(), t.rows("items").joinToString(", ") { it.str("text").orEmpty() }.take(80), onClick = {
                val now = iso(System.currentTimeMillis())
                val add = t.rows("items").map { fromPattern(it).with("list" to target.takeIf { x -> x != "inbox" }, "created" to now) }
                ui.repo.edit("inbox") { b -> b.with("items" to if (ui.settings.str("newTaskPosition") == "top") add + b.rows("items") else b.rows("items") + add) }
                onClose()
                ui.undo(context.getString(R.string.added_to, t.str("name"), lists.find { it.id == target }?.str("name"))) { ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").filter { x -> add.none { it.id == x.id } }) } }
            }, end = { Tool(Icons.Close, stringResource(R.string.w_tkTemplates_delete), { ui.repo.edit("inbox") { b -> b.with("templates" to b.rows("templates").filter { it.id != t.id }) }; ui.undo(context.getString(R.string.w_tkTemplates_deleted, t.str("name"))) { ui.repo.edit("inbox") { b -> b.with("templates" to b.rows("templates") + t) } } }, tint = ink.muted) })
        }
    }
}

/** Through the inbox one task at a time, a decision for each. */
@Composable private fun Triage(ui: Ui, ids: List<String>, lists: List<JsonObject>, onClose: () -> Unit) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    var at by rememberSaveable { mutableIntStateOf(0) }
    var step by remember { mutableStateOf<String?>(null) }
    val items = ui.planner.inbox.rows("items")
    while (at < ids.size && items.none { it.id == ids[at] }) at++
    val t = ids.getOrNull(at)?.let { id -> items.find { it.id == id } }
    fun next() { haptics.performHapticFeedback(HapticFeedbackType.Confirm); step = null; at++ }
    fun set(vararg f: Pair<String, Any?>) { if (t != null) ui.repo.edit("inbox") { d -> changeTask(d, "items", t.id) { it.with(*f) } }; next() }
    Sheet(onClose, stringResource(R.string.w_triage_title)) {
        if (t == null) { Empty(stringResource(R.string.w_triage_leftTitle), stringResource(R.string.w_triage_close), onClose); return@Sheet }
        Small(stringResource(R.string.w_triage_progress, at + 1, ids.size)); Bar(at / ids.size.toFloat(), color = ink.primary, height = 4.dp)
        Text(t.str("text").orEmpty(), Modifier.padding(vertical = 18.dp), style = MaterialTheme.typography.headlineSmall)
        if (step == "list") Column { Small(stringResource(R.string.w_triage_pickList)); lists.drop(1).forEach { l -> Line(l.str("name").orEmpty(), onClick = { set("list" to l.id) }, end = {}) }; Quiet(stringResource(R.string.back), { step = null }) } else {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Primary(stringResource(R.string.today), { putOnDay(ui, listOf(t), ui.today); next() }, Modifier.weight(1f)); Primary(stringResource(R.string.tomorrow), { putOnDay(ui, listOf(t), addDays(ui.today, 1)); next() }, Modifier.weight(1f)) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Secondary(stringResource(R.string.w_triage_pickDate), { step = "date" }, Modifier.weight(1f)); if (lists.size > 1) Secondary(stringResource(R.string.w_triage_toList), { step = "list" }, Modifier.weight(1f)) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Secondary(stringResource(R.string.w_triage_star), { set("priority" to 1) }, Modifier.weight(1f)); Secondary(stringResource(R.string.someday), { set("someday" to true) }, Modifier.weight(1f)) }
            Row { Quiet(stringResource(R.string.delete), { trash(ui, listOf(t), context.getString(R.string.deleted, t.str("text"))); next() }, color = ink.negative); Spacer(Modifier.weight(1f)); Quiet(stringResource(R.string.w_triage_skip), { next() }, color = ink.muted) }
        }
    }
    if (step == "date" && t != null) DateDialog(addDays(ui.today, 2), { if (step == "date") step = null }) { d -> putOnDay(ui, listOf(t), maxOf(d, ui.today)); next() }
}
