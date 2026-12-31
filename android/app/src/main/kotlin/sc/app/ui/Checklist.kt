package sc.app.ui

import android.content.Context
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

/** The document a plan is in, in words: "Week 43", "October", "Q4 2026". */
fun whereOf(context: Context, key: String): String {
    val id = key.substringAfter(':')
    return when (key.substringBefore(':')) {
        "year" -> "${context.getString(R.string.w_year_title)} $id"
        "quarter" -> quarterName(context, id)
        "month" -> dateText(context, "$id-01", "LLLL")
        "week" -> context.getString(R.string.w_weekN, weekNumber(id))
        else -> dateText(context, id, "EEEdMMM")
    }
}
fun quarterName(context: Context, q: String): String = context.getString(R.string.quarter_name, q.takeLast(1), q.take(4))

/** The line at the foot of a list: write, press done, write the next. */
@Composable fun Adder(placeholder: String, icon: Boolean = true, onAdd: (String) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    fun add() { if (text.isNotBlank()) onAdd(text.trim()); text = "" }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        if (icon) Icon(Icons.Plus, null, Modifier.size(22.dp), tint = ink.muted)
        TextField(text, { text = it.replace("\n", " ") }, Modifier.weight(1f).semantics { contentDescription = placeholder }, placeholder = { Text(placeholder, color = ink.muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }, singleLine = true, textStyle = MaterialTheme.typography.bodyLarge,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { add() }),
            colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
        if (text.isNotBlank()) Tool(Icons.Check, stringResource(R.string.add), ::add)
    }
}

/**
 * Rows to tick, opened for their words and smaller steps. `line` stands under a row's words, `extra` in its sheet; both
 * get a way to change the row.
 */
@Composable fun Checklist(ui: Ui, items: List<JsonObject>, placeholder: String, onChange: ((List<JsonObject>) -> List<JsonObject>) -> Unit, line: @Composable (JsonObject) -> Unit = {}, extra: @Composable (JsonObject, (JsonObject.() -> JsonObject) -> Unit) -> Unit = { _, _ -> }) {
    val context = LocalContext.current
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    Column(Modifier.animateContentSize()) {
        items.forEachIndexed { i, it ->
            key(it.id) {
                if (i > 0) Rule()
                val steps = it.rows("steps")
                TickRow(it.str("text").orEmpty(), it.flag("done"), { onChange { l -> l.change(it.id) { x -> x.with("done" to !it.flag("done")) } } },
                    meta = if (steps.isEmpty()) null else pluralStringResource(R.plurals.w_stepsChip, steps.size, steps.count { s -> s.flag("done") }, steps.size), onOpen = { open = it.id })
                Box(Modifier.padding(start = 38.dp)) { line(it) }
            }
        }
        if (items.isNotEmpty()) Rule()
        Adder(placeholder) { text -> onChange { it + obj("id" to uid(), "text" to text, "done" to false) } }
    }
    items.find { it.id == open }?.let { item ->
        fun change(f: (JsonObject) -> JsonObject) = onChange { l -> l.change(item.id, f) }
        Sheet({ open = null }, item.str("text").orEmpty().ifEmpty { stringResource(R.string.untitled) }) {
            var words by remember(item.id) { mutableStateOf(item.str("text").orEmpty()) }
            Field(words, { words = it.replace("\n", " "); if (words.isNotBlank()) change { g -> g.with("text" to words.trim()) } }, stringResource(R.string.task))
            extra(item, ::change)
            StepsEditor(item.rows("steps")) { next -> change { g -> g.with("steps" to next.ifEmpty { null }) } }
            Quiet(stringResource(R.string.delete), {
                open = null
                val at = items.indexOf(item)
                onChange { l -> l.filter { it.id != item.id } }
                ui.undo(context.getString(R.string.deleted, item.str("text"))) { onChange { l -> if (l.any { it.id == item.id }) l else l.toMutableList().apply { add(at.coerceIn(0, size), item) } } }
            }, color = ink.negative)
        }
    }
}

/** The smaller steps of something, ticked, renamed and removed in place. */
@Composable fun StepsEditor(steps: List<JsonObject>, title: String = stringResource(R.string.w_tkSubtasks), onChange: (List<JsonObject>) -> Unit) = Column {
    Small(title, Modifier.padding(bottom = 2.dp))
    for (s in steps) key(s.id) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { TickRow(s.str("text").orEmpty(), s.flag("done"), { onChange(steps.change(s.id) { it.with("done" to !s.flag("done")) }) }) }
            Tool(Icons.Close, stringResource(R.string.remove_of, s.str("text").orEmpty()), { onChange(steps.filter { it.id != s.id }) }, tint = ink.muted)
        }
    }
    Adder(stringResource(R.string.w_tkSubPh)) { onChange(steps + obj("id" to uid(), "text" to it, "done" to false)) }
}

@Composable fun Chip(text: String, icon: ImageVector? = null, onClick: (() -> Unit)? = null, color: Color = ink.muted) = Row(
    Modifier.padding(bottom = 8.dp, end = 6.dp).clip(CircleShape).background(ink.raised).then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).padding(horizontal = 10.dp, vertical = 5.dp),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
) {
    if (icon != null) Icon(icon, null, Modifier.size(14.dp), tint = color)
    Text(text, color = color, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** What an item is part of, one scale up: shown under its words and chosen in its sheet. */
@Composable fun PartOf(ui: Ui, key: String, item: JsonObject) {
    val up = item.child("up") ?: return
    val at = up.str("key").orEmpty()
    val above = if (at.startsWith("year:")) ui.doc(at).str("intention") else planRows(at, ui.doc(at)).find { it.id == up.id }?.str("text")
    if (!above.isNullOrBlank() && at.substringBefore(':') != key.substringBefore(':')) Chip(if (above.trim() == item.str("text")?.trim()) whereOf(LocalContext.current, at) else above, Icons.Up, { ui.go(at.replace(':', '/')) })
}

@Composable fun PartOfField(ui: Ui, key: String, item: JsonObject, change: ((JsonObject) -> JsonObject) -> Unit) {
    val context = LocalContext.current
    val above = aboveKeys(key, ui.weekStart)
    LaunchedEffect(above) { above.forEach { ui.repo.need(it) } }
    val choices = above.flatMap { k ->
        if (k.startsWith("year:")) listOfNotNull(ui.doc(k).str("intention")?.takeIf { it.isNotBlank() }?.let { link(k, "intention") to it })
        else planRows(k, ui.doc(k)).filter { !it.str("text").isNullOrBlank() }.map { link(k, it.id) to "${it.str("text")} · ${whereOf(context, k)}" }
    }
    val level = stringResource(when (key.substringBefore(':')) { "day" -> R.string.w_levels_week; "week" -> R.string.w_levels_month; "month" -> R.string.w_levels_quarter; else -> R.string.w_levels_year })
    if (choices.isEmpty()) return Small(stringResource(R.string.w_linkNoChoices, level))
    val now = item.child("up")
    Picker(stringResource(R.string.w_linkPartOf), listOf(null to stringResource(R.string.none)) + choices, choices.find { (l, _) -> same(l, now) }?.first, { l -> change { g -> g.with("up" to l, "same" to null) } })
}

/** What an item is broken down into, one scale down. */
@Composable fun BrokenDown(ui: Ui, key: String, item: JsonObject, below: List<Pair<String, Doc>>, list: String = "goals") {
    val context = LocalContext.current
    val serving = below.flatMap { (k, d) -> planRows(k, d).filter { serves(it, key, item.id) }.map { k to it } }
    val target = belowKey(key, ui.today, ui.weekStart) ?: return
    Column {
        if (serving.isNotEmpty()) Small(stringResource(R.string.w_linkDownTitle))
        serving.forEach { (k, x) -> Line((if (x.flag("done")) "✓ " else "") + x.str("text").orEmpty(), whereOf(context, k), onClick = { ui.go(k.replace(':', '/')) }) }
        Secondary(stringResource(R.string.w_linkAddTo, whereOf(context, target)), {
            ui.repo.edit(target) { addServing(it, target, key, item, list) }
            ui.say(context.getString(R.string.moved_to, item.str("text"), whereOf(context, target)))
        })
    }
}

/** What the plan above still has open and this one has not taken: one press brings it here. */
@Composable fun FromAbove(ui: Ui, offers: List<Triple<String, JsonObject, String>>, onTake: (JsonObject) -> Unit) {
    if (offers.isEmpty()) return
    val context = LocalContext.current
    var all by rememberSaveable { mutableStateOf(false) }
    Small(stringResource(R.string.w_planLists_fromAbove), Modifier.padding(top = 12.dp))
    (if (all) offers else offers.take(4)).forEach { (k, x, list) -> key(k + x.id) { Line(x.str("text").orEmpty(), whereOf(context, k), icon = Icons.Plus, onClick = { onTake(takenFrom(k, x, list)) }, end = {}) } }
    if (offers.size > 4) Quiet(if (all) stringResource(R.string.w_planLists_less) else stringResource(R.string.w_planLists_more, offers.size - 4), { all = !all }, color = ink.muted)
}

private fun openRows(ui: Ui, k: String, list: String) = ui.doc(k).rows(planField(k, list)).filter { !it.flag("done") && !it.flag("cancelled") && !it.str("text").isNullOrBlank() }

/** What the plans above offer one of this plan's lists. */
@Composable fun FromPlans(ui: Ui, key: String, list: String) {
    val above = aboveKeys(key, ui.weekStart).filter { !it.startsWith("year:") }
    LaunchedEffect(above) { above.forEach { ui.repo.need(it) } }
    val field = planField(key, list)
    FromPlans(ui, above, list, planRows(key, ui.doc(key))) { x -> ui.repo.edit(key) { d -> d.with(field to d.rows(field) + x) } }
}
/** What the plans `above` still have open in a list and `here` has not taken. */
@Composable fun FromPlans(ui: Ui, above: List<String>, list: String, here: List<JsonObject>, onTake: (JsonObject) -> Unit) =
    FromAbove(ui, above.flatMap { k -> openRows(ui, k, list).filter { x -> here.none { serves(it, k, x.id) } }.map { Triple(k, it, list) } }, onTake)

/** On a day: the open priorities and to-dos of its week. A to-do is on one day of the week only. */
@Composable fun FromWeek(ui: Ui, date: String) {
    if (date < ui.today) return
    val k = "week:${weekOf(date, ui.weekStart)}"
    LaunchedEffect(k) { ui.repo.need(k) }
    val own = ui.planner.day(date).rows("tasks")
    val week = weekDays(k.substringAfter(':'), ui.weekStart).flatMap { ui.planner.doc("day:$it")?.rows("tasks").orEmpty() }
    FromAbove(ui, listOf("priorities", "todos").flatMap { list -> openRows(ui, k, list).filter { x -> (if (list == "todos") week + own else own).none { serves(it, k, x.id) } }.map { Triple(k, it, list) } }) { x -> ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + x) } }
}

/** The priorities and the to-dos of a week, a month or a quarter, beside its goals. */
@Composable fun PlanCards(ui: Ui, key: String, below: List<Pair<String, Doc>>) {
    for ((list, title, add) in listOf(Triple("priorities", R.string.w_planLists_priorities, R.string.w_planLists_addPriority), Triple("todos", R.string.w_planLists_todos, R.string.w_planLists_addTodo))) {
        val items = ui.doc(key).rows(list)
        Card(title = stringResource(title), trailing = if (items.isEmpty()) null else "${items.count { it.flag("done") }}/${items.size}") {
            Checklist(ui, items, stringResource(add), { f -> ui.repo.edit(key) { it.with(list to f(it.rows(list))) } }, line = { PartOf(ui, key, it) },
                extra = { it, change -> PartOfField(ui, key, it, change); BrokenDown(ui, key, it, below, list) })
            FromPlans(ui, key, list)
        }
    }
}

/** How far a goal is by what serves it, against how much of its time is gone. */
@Composable fun Pace(p: GoalProgress) = Column(Modifier.padding(bottom = 10.dp)) {
    Small(stringResource(R.string.w_goalProgress, p.done, p.total) + if (p.week > 0) " · " + stringResource(R.string.w_weekOfN, p.week, p.weeks) else "")
    val words = stringResource(R.string.w_goalPaceLabel, p.donePct, p.elapsedPct)
    Box(Modifier.padding(top = 6.dp).fillMaxWidth().height(8.dp).semantics { contentDescription = words }) {
        Bar(p.donePct / 100f, Modifier.align(Alignment.Center))
        if (p.elapsedPct in 1..100) Box(Modifier.fillMaxWidth(p.elapsedPct / 100f), contentAlignment = Alignment.CenterEnd) { Box(Modifier.width(2.dp).height(12.dp).background(ink.text)) }
    }
}

/** What goals have beyond their words: an if-then plan and dated checkpoints. */
@Composable fun GoalExtras(ui: Ui, goal: JsonObject, progress: GoalProgress?, change: ((JsonObject) -> JsonObject) -> Unit) {
    var ifThen by remember(goal.id) { mutableStateOf(goal.str("ifThen").orEmpty()) }
    Field(ifThen, { ifThen = it; change { g -> g.with("ifThen" to it.trim().ifEmpty { null }) } }, stringResource(R.string.w_ifThenLabel), placeholder = stringResource(R.string.w_ifThenPh))
    val points = goal.rows("checkpoints")
    Column {
        Small(stringResource(R.string.w_goalCheckpoints_label, points.size))
        points.sortedByDescending { it.str("date") }.forEach { p ->
            Line(p.str("text").orEmpty(), listOfNotNull(p.str("date")?.let { dateText(LocalContext.current, it, "dMMMy") }, p.child("progress")?.let { stringResource(R.string.w_goalCheckpoints_recorded, it.int("done") ?: 0, it.int("total") ?: 0) }).joinToString(" · "),
                end = { Tool(Icons.Close, stringResource(R.string.remove_of, p.str("text").orEmpty()), { change { g -> g.with("checkpoints" to points.filter { it !== p }.ifEmpty { null }) } }, tint = ink.muted) })
        }
        Adder(stringResource(R.string.w_goalCheckpoints_add)) { text ->
            val point = obj("date" to ui.today, "text" to text, "progress" to progress?.let { obj("done" to it.done, "total" to it.total) })
            change { g -> g.with("checkpoints" to listOf(point) + points) }
        }
    }
}

/** Tasks put off three times already: each needs a decision before anything moves. */
@Composable fun DeferDialog(tasks: List<JsonObject>, onClose: () -> Unit, onDone: (back: List<JsonObject>, deleted: List<JsonObject>) -> Unit) {
    val choice = remember { mutableStateMapOf<String, String>() }
    val dates = remember { mutableStateMapOf<String, String>() }
    val steps = remember { mutableStateMapOf<String, String>() }
    fun ready(t: JsonObject) = when (choice[t.id] ?: "split") { "split" -> !steps[t.id].isNullOrBlank(); "date" -> dates[t.id] != null; else -> true }
    Sheet(onClose, stringResource(R.string.w_tkDeferred)) {
        for (t in tasks) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(t.str("text").orEmpty(), style = MaterialTheme.typography.titleSmall)
            Choices {
                for ((id, name) in listOf("split" to R.string.w_tkSplit, "date" to R.string.w_tkChooseDay, "back" to R.string.w_tkBackList, "delete" to R.string.w_tkDeleteAll))
                    Choice(stringResource(name), (choice[t.id] ?: "split") == id) { choice[t.id] = id }
            }
            when (choice[t.id] ?: "split") {
                "split" -> Field(steps[t.id].orEmpty(), { steps[t.id] = it }, stringResource(R.string.w_tkSubPh), lines = 3)
                "date" -> DateField(stringResource(R.string.w_tkChooseDay), dates[t.id], { if (it != null) dates[t.id] = it }, clear = false)
            }
        }
        Primary(stringResource(R.string.w_tkDecisionApply), {
            val back = ArrayList<JsonObject>()
            val gone = ArrayList<JsonObject>()
            for (t in tasks) {
                val x = t.with("deferCount" to 0)
                when (choice[t.id] ?: "split") {
                    "delete" -> gone += x
                    "back" -> back += x.with("due" to null, "dueTime" to null, "remind" to null, "start" to null)
                    "date" -> back += x.with("due" to dates[t.id])
                    else -> back += x.with("steps" to x.rows("steps") + steps[t.id].orEmpty().lines().filter { it.isNotBlank() }.map { obj("id" to uid(), "text" to it.trim(), "done" to false) })
                }
            }
            onClose()
            onDone(back, gone)
        }, Modifier.fillMaxWidth(), enabled = tasks.all(::ready))
    }
}
