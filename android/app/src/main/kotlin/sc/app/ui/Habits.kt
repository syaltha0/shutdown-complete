package sc.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

private val SLOTS = listOf("morning" to R.string.w_habitB_slots_morning, "noon" to R.string.w_habitB_slots_noon, "evening" to R.string.w_habitB_slots_evening)

/** When a habit is due, in words. */
@Composable private fun frequencyWords(h: JsonObject): String {
    val context = LocalContext.current
    val f = h.child("frequency")
    val n = f?.int("count") ?: 1
    return when (f?.str("mode")) {
        "days" -> f.ints("days").sorted().joinToString(", ") { dateText(context, addDays("2024-01-01", it), "EEE") }
        "weekly" -> stringResource(R.string.w_habitWeeklySummary, n)
        "monthly" -> "${stringResource(R.string.w_habitA_monthly)}: $n"
        "interval" -> pluralStringResource(R.plurals.every_days, n, n)
        else -> stringResource(R.string.w_habitDaily)
    }
}
private fun changeHabit(ui: Ui, id: String, change: (JsonObject) -> JsonObject) = ui.repo.edit("settings") { s ->
    val list = s.rows("metrics").ifEmpty { ui.settings.rows("metrics") }
    s.with("metrics" to list.change(id) { changeHabitRule(it, change(it), ui.today) })
}

@Composable fun Habits(ui: Ui) {
    val context = LocalContext.current
    val today = ui.today
    NeedDays(ui, addDays(today, -371), today)
    val get = { d: String -> ui.planner.doc("day:$d") }
    val all = ui.settings.rows("metrics").filter(::isHabit)
    val (archived, habits) = all.partition { it.flag("archived") }
    val (list, done) = habitsToday(ui.settings, today, get)
    val view = ui.settings.child("views")?.child("habits")?.str("period") ?: "recent"
    var left by rememberSaveable { mutableStateOf(false) }
    var slot by rememberSaveable { mutableStateOf<String?>(null) }
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf<JsonObject?>(null) }
    var exporting by remember { mutableStateOf(false) }
    var old by rememberSaveable { mutableStateOf(false) }
    fun blank(name: String = "") = obj("id" to uid(), "since" to today, "name" to name, "kind" to "check", "unit" to "", "target" to JsonNull)
    Screen(ui, stringResource(R.string.w_nav_habits), stringResource(R.string.w_habitDesign_subtitle), bones = Bones.Rows, actions = {
        Tool(Icons.Plus, stringResource(R.string.w_addHabit), { adding = blank() })
        if (all.isNotEmpty()) Menu(stringResource(R.string.w_habitB_exportMore), listOf(stringResource(R.string.w_habitB_exportTitle) to { exporting = true }))
    }) {
        if (habits.isEmpty()) {
            val water = stringResource(R.string.w_habitB_starterAmount_name)
            val unit = stringResource(R.string.w_habitB_starterAmount_unit)
            val target = stringResource(R.string.w_habitB_starterAmount_target)
            FirstUse(stringResource(R.string.w_habitBegin),
                starters = listOf(R.string.w_habitSuggestions_0, R.string.w_habitSuggestions_1, R.string.w_habitSuggestions_2).map { n -> Starter(stringResource(n)) { adding = blank(context.getString(n)) } }
                    + Starter(water, "$target $unit") { adding = blank(water).with("kind" to "number", "unit" to unit, "target" to target.toInt()) },
                action = stringResource(R.string.w_addHabit) to { adding = blank() }) { HabitsSample(ui) }
        } else {
            Card {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Ring(if (list.isEmpty()) 0f else done / list.size.toFloat(), 68.dp, 7.dp) { Text("$done/${list.size}", style = MaterialTheme.typography.titleSmall) }
                    Column(Modifier.padding(start = 16.dp)) {
                        Text(if (list.isNotEmpty() && done == list.size) stringResource(R.string.w_bento_habitsComplete) else dateText(context, today, "EEEEdMMMM"), style = MaterialTheme.typography.titleMedium)
                        val next = habits.find { habitDue(it, today, get) }
                        Muted(next?.let { stringResource(R.string.w_habitDesign_nextStep) + ": " + it.str("name") } ?: stringResource(R.string.w_habitDesign_completedToday))
                    }
                }
            }
            Segments(listOf("recent" to stringResource(R.string.w_habitRecent), "month" to stringResource(R.string.w_habitMonthView), "chain" to stringResource(R.string.w_habitChain_view)), view, { ui.saveView("habits", "period" to it) }, Modifier.padding(bottom = 12.dp))
            if (view == "chain") ChainView(ui, habits, get) else {
                ChipRow(Modifier.padding(bottom = 12.dp)) {
                    Choice(stringResource(R.string.w_habitUx_remaining), left) { left = !left }
                    if (habits.any { it.str("slot") != null }) SLOTS.forEach { (id, n) -> Choice(stringResource(n), slot == id) { slot = if (slot == id) null else id } }
                }
                val shown = habits.filter { (!left || habitDue(it, today, get)) && (slot == null || it.str("slot") == slot) }
                if (shown.isEmpty()) Card { Muted(stringResource(R.string.w_habitUx_nothingRemaining)) }
                val groups = if (habits.any { it.str("slot") != null }) (SLOTS.map { it.first } + null).map { s -> s to shown.filter { it.str("slot") == s } }.filter { it.second.isNotEmpty() } else listOf(null to shown)
                groups.forEach { (s, l) ->
                    if (groups.size > 1) Text(stringResource(SLOTS.find { it.first == s }?.second ?: R.string.w_habitB_slots_any), Modifier.padding(start = 4.dp, top = 6.dp, bottom = 8.dp), style = MaterialTheme.typography.titleSmall, color = ink.muted)
                    l.forEach { h -> key(h.id) { HabitCard(ui, h, get, view == "month") { open = h.id } } }
                }
            }
        }
        if (archived.isNotEmpty()) {
            Quiet(stringResource(R.string.w_habitB_archiveSummary, archived.size), { old = !old }, color = ink.muted)
            if (old) Card { archived.forEach { h -> Line(h.str("name").orEmpty(), onClick = { open = h.id }) } }
        }
    }
    all.find { it.id == open }?.let { h -> HabitSheet(ui, h, get) { open = null } }
    adding?.let { HabitForm(ui, it, true) { adding = null } }
    if (exporting) ExportSheet(ui, all, get) { exporting = false }
}

/** Marks a habit for a day and offers to take exactly that back. */
private fun mark(ui: Ui, h: JsonObject, date: String, change: (Doc) -> Doc) {
    val was = ui.planner.doc("day:$date")
    ui.repo.editDay(date, change)
    ui.undo(ui.repo.words(R.string.w_habitUx_entrySaved)) {
        ui.repo.editDay(date) { d -> d.with("metrics" to (d.child("metrics") ?: obj()).with(h.id to was?.child("metrics")?.get(h.id)), "skippedHabits" to (d.strings("skippedHabits") - h.id + if (h.id in was?.strings("skippedHabits").orEmpty()) listOf(h.id) else emptyList())) }
    }
}

@Composable private fun HabitCard(ui: Ui, h: JsonObject, get: (String) -> Doc?, month: Boolean, onOpen: () -> Unit) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val today = ui.today
    val state = habitState(h, get(today), today)
    val number = h.str("kind") == "number"
    val value = get(today)?.child("metrics")?.num(h.id)
    val target = habitTarget(h, today)
    val unit = h.str("unit").orEmpty()
    val avoid = h.str("direction") == "avoid"
    var editing by remember { mutableStateOf<String?>(null) }
    Card(onClick = onOpen) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val fill = if (!number) (if (state == HabitState.Done) 1f else 0f) else if (avoid) (if (state == HabitState.Done) 1f else 0f) else ((value ?: 0.0) / (target?.takeIf { it > 0 } ?: 1.0)).toFloat()
            val label = "${h.str("name")}, ${stringResource(R.string.today)}"
            Box(Modifier.clip(CircleShape).clickable(role = androidx.compose.ui.semantics.Role.Checkbox) { haptics.performHapticFeedback(HapticFeedbackType.Confirm); if (state == HabitState.Skipped) ui.repo.editDay(today) { skipHabit(it, h.id, false) } else mark(ui, h, today) { tickHabit(h, it) } }.semantics { contentDescription = label }) {
                Ring(fill, 54.dp, 5.dp) {
                    if (state == HabitState.Done && !number) Icon(Icons.Check, null, tint = ink.hue) else if (state == HabitState.Skipped) Text("–", color = ink.muted) else if (number) Text(value?.let { amount(context, it) } ?: "0", style = MaterialTheme.typography.labelLarge) else Icon(Icons.Check, null, Modifier.size(20.dp), tint = ink.control)
                }
            }
            Column(Modifier.weight(1f).padding(start = 14.dp)) {
                Text(h.str("name").orEmpty(), style = MaterialTheme.typography.titleMedium)
                val cue = listOf(h.str("after"), h.str("smallest")).mapNotNull { it?.trim()?.ifEmpty { null } }.joinToString(" · ")
                val goal = if (number && target != null) stringResource(if (avoid) R.string.at_most else R.string.target, "${amount(context, target)} $unit".trim()) else frequencyWords(h)
                Small(listOf(goal, if (state == HabitState.Skipped) stringResource(R.string.skipped) else if (!habitPlanned(h, today)) stringResource(R.string.w_habitNotDue) else "", cue).filter { it.isNotEmpty() }.joinToString(" · "))
            }
            val s = habitStats(h, (0..89).map { addDays(today, -it) }.reversed(), today, get)
            if (s.streak > 1) Column(horizontalAlignment = Alignment.CenterHorizontally) { Text(s.streak.toString(), style = MaterialTheme.typography.titleLarge); Small(stringResource(R.string.w_streakCol)) }
        }
        Spacer(Modifier.height(12.dp))
        val days = if (month) monthDays(monthOf(today)) else weekDays(ui.thisWeek, ui.weekStart)
        if (month) {
            val lead = Math.floorMod(weekdayOf(days[0]) + 1 - ui.weekStart, 7)
            (List(lead) { "" } + days).chunked(7).forEach { w -> Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) { (w + List(7 - w.size) { "" }).forEach { d -> Box(Modifier.weight(1f), contentAlignment = Alignment.Center) { if (d.isNotEmpty()) DayDot(ui, h, d, get, 26.dp, d.takeLast(2).toInt().toString()) { editing = d } } } } }
        } else Row(Modifier.fillMaxWidth()) {
            days.forEach { d -> Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) { Text(dateText(context, d, "EEEEE"), Modifier.padding(bottom = 4.dp), style = MaterialTheme.typography.labelSmall, color = if (d == today) ink.text else ink.muted); DayDot(ui, h, d, get, 30.dp) { editing = d } } }
        }
    }
    editing?.let { d -> EntrySheet(ui, h, d, get) { editing = null } }
}

/** One day of a habit: a tap ticks a check, a long press (or a tap on a number) opens the entry. */
@Composable private fun DayDot(ui: Ui, h: JsonObject, d: String, get: (String) -> Doc?, size: Dp, text: String? = null, onEdit: () -> Unit) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val s = habitState(h, get(d), d)
    val on = s == HabitState.Done
    val open = d <= ui.today
    val planned = habitPlanned(h, d)
    val number = h.str("kind") == "number"
    val partial = number && !on && (get(d)?.child("metrics")?.num(h.id) ?: 0.0) > 0
    val words = "${h.str("name")}, ${dateText(context, d, "EEEEdMMMM")}"
    val current by rememberUpdatedState { if (number) onEdit() else { haptics.performHapticFeedback(HapticFeedbackType.ToggleOn); ui.repo.editDay(d) { setMetric(it, h.id, if (on) null else true) } } }
    val edit by rememberUpdatedState(onEdit)
    Box(Modifier.size(size).clip(CircleShape).background(if (on) (if (d == ui.today) ink.hue else ink.primary) else if (partial) ink.raised else Color.Transparent)
        .border(1.5.dp, if (on) Color.Transparent else if (d == ui.today) ink.hue else if (planned && open) ink.control else ink.rule, CircleShape)
        .then(if (open) Modifier.pointerInput(h.id, d) { detectTapGestures(onLongPress = { haptics.performHapticFeedback(HapticFeedbackType.LongPress); edit() }, onTap = { current() }) }.semantics { contentDescription = words; onClick { current(); true } } else Modifier), contentAlignment = Alignment.Center) {
        if (text != null) Text(text, style = MaterialTheme.typography.labelSmall, color = if (on) ink.surface else if (planned) ink.text else ink.muted)
        else if (on) Icon(Icons.Check, null, Modifier.size(size * .6f), tint = ink.surface)
        else if (s == HabitState.Skipped) Box(Modifier.width(10.dp).height(1.5.dp).background(ink.muted))
    }
}

@Composable private fun EntrySheet(ui: Ui, h: JsonObject, first: String, get: (String) -> Doc?, onClose: () -> Unit) {
    val context = LocalContext.current
    var date by remember { mutableStateOf(first) }
    val day = get(date)
    val state = habitState(h, day, date)
    val number = h.str("kind") == "number"
    val value = day?.child("metrics")?.num(h.id)
    Sheet(onClose, h.str("name").orEmpty()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Tool(Icons.Left, stringResource(R.string.previous_day), { date = addDays(date, -1) })
            Text(dateText(context, date, "EEEEdMMMM"), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            Tool(Icons.Right, stringResource(R.string.next_day), { date = addDays(date, 1) }, enabled = date < ui.today)
        }
        if (number) {
            key(date) {
                var text by remember { mutableStateOf(value?.let { forInput(context, it) }.orEmpty()) }
                Field(text, { t -> text = t; if (t.isBlank()) ui.repo.editDay(date) { setMetric(it, h.id, null) } else typed(context, t)?.let { x -> ui.repo.editDay(date) { setMetric(it, h.id, x) } } }, listOf(stringResource(R.string.w_habitA_value), h.str("unit").orEmpty()).filter { it.isNotEmpty() }.joinToString(" · "), type = KeyboardType.Decimal)
            }
        } else Segments(listOf(HabitState.Done to stringResource(R.string.w_habitCompleted), HabitState.Empty to stringResource(R.string.w_habitEmptyDay), HabitState.Skipped to stringResource(R.string.w_habitSkipped)), state, { s ->
            ui.repo.editDay(date) { if (s == HabitState.Skipped) skipHabit(it, h.id, true) else setMetric(skipHabit(it, h.id, false), h.id, if (s == HabitState.Done) true else null) }
        })
        if (number) SwitchRow(stringResource(R.string.w_habitSkipped), state == HabitState.Skipped, { on -> ui.repo.editDay(date) { skipHabit(it, h.id, on) } })
        key(date) { Notes(day?.child("habitNotes")?.str(h.id).orEmpty(), { t -> ui.repo.editDay(date) { d -> d.with("habitNotes" to (d.child("habitNotes") ?: obj()).with(h.id to t.trim().ifEmpty { null })) } }, stringResource(R.string.w_habitA_note), lines = 2) }
    }
}

/** How a habit has gone: runs, the last weeks, by month and weekday, and everything that can be changed about it. */
@Composable private fun HabitSheet(ui: Ui, h: JsonObject, get: (String) -> Doc?, onClose: () -> Unit) {
    val context = LocalContext.current
    val today = ui.today
    var year by rememberSaveable { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var pausing by remember { mutableStateOf(false) }
    var sure by remember { mutableStateOf(false) }
    val history = remember(today) { (0..363).map { addDays(today, it - 363) } }
    val run = habitStats(h, history, today, get)
    val month = habitStats(h, history.takeLast(30), today, get)
    val paused = h.rows("pauseRanges").any { (it.str("from") ?: "9") <= today && (it.str("to").isNullOrEmpty() || it.str("to")!! >= today) }
    Sheet(onClose, h.str("name").orEmpty()) {
        Small(frequencyWords(h) + (h.str("why")?.let { " · $it" }.orEmpty()))
        Facts(run.streak.toString() to stringResource(R.string.w_streakCol), percent(context, (month.rate * 100).toInt()) to stringResource(R.string.w_habitDesign_consistency), habitLongest(h, history, today, get).toString() to stringResource(R.string.w_habitB_bestRun), hue = true)
        Segments(listOf(false to stringResource(R.string.w_habitA_weeks), true to stringResource(R.string.w_habitB_fullYear)), year, { year = it })
        val weeks = if (year) 52 else 12
        val from = addDays(weekStart(ui.thisWeek, ui.weekStart), -7 * (weeks - 1))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(if (year) 1.dp else 4.dp)) {
            (0 until weeks).forEach { w ->
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(if (year) 1.dp else 4.dp)) {
                    (0..6).forEach { i ->
                        val d = addDays(from, 7 * w + i)
                        val s = habitState(h, get(d), d)
                        val part = h.str("kind") == "number" && (get(d)?.child("metrics")?.num(h.id) ?: 0.0) > 0
                        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(if (year) CircleShape else MaterialTheme.shapes.extraSmall).background(if (d > today) Color.Transparent else if (s == HabitState.Done) ink.hue else if (part) ink.control else if (habitPlanned(h, d)) ink.raised else ink.rule))
                    }
                }
            }
        }
        Column {
            Text(stringResource(R.string.w_habitMonthly), style = MaterialTheme.typography.titleSmall)
            (5 downTo 0).map { addMonths(monthOf(today), -it) }.forEach { m -> habitStats(h, monthDays(m), today, get).takeIf { it.total > 0 }?.let { Meter(dateText(context, "$m-01", "LLLL"), "${it.done}/${it.total}", it.rate.toFloat()) } }
        }
        Column {
            Text(stringResource(R.string.w_habitB_byWeekday), style = MaterialTheme.typography.titleSmall)
            val last = history.takeLast(84)
            Row(Modifier.fillMaxWidth().padding(top = 8.dp)) { weekDays(ui.thisWeek, ui.weekStart).forEach { d ->
                val ds = last.filter { weekdayOf(it) == weekdayOf(d) && habitPlanned(h, it) }
                val rate = if (ds.isEmpty()) 0f else ds.count { habitState(h, get(it), it) == HabitState.Done } / ds.size.toFloat()
                Column(Modifier.weight(1f).padding(horizontal = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) { Bar(rate, color = ink.primary); Small(dateText(context, d, "EEEEE"), Modifier.padding(top = 4.dp)) }
            } }
        }
        Small(stringResource(R.string.w_habitB_statNote))
        Column {
            Line(stringResource(R.string.w_habitEdit), icon = Icons.Pencil, onClick = { editing = true })
            Line(stringResource(if (paused) R.string.w_habitA_resume else R.string.w_habitA_pause), icon = Icons.Hourglass, onClick = {
                if (paused) changeHabit(ui, h.id) { x -> x.with("pauseRanges" to x.rows("pauseRanges").mapNotNull { r -> if ((r.str("from") ?: "9") > today || !r.str("to").isNullOrEmpty() && r.str("to")!! < today) r else if (r.str("from") == today) null else r.with("to" to addDays(today, -1)) }) } else pausing = true
            })
            val order = ui.settings.rows("metrics")
            val at = order.indexOfFirst { it.id == h.id }
            fun move(n: Int) { val all = order.toMutableList(); val other = (if (n < 0) (at - 1 downTo 0) else (at + 1..order.lastIndex)).firstOrNull { isHabit(order[it]) && !order[it].flag("archived") } ?: return; all.add(other, all.removeAt(at)); ui.saveSettings("metrics" to all) }
            Line(stringResource(R.string.w_habitUp), icon = Icons.Up, onClick = { move(-1) }, end = {})
            Line(stringResource(R.string.w_habitDown), icon = Icons.Down, onClick = { move(1) }, end = {})
            Line(stringResource(if (h.flag("archived")) R.string.w_habitRestore else R.string.w_habitArchive), icon = Icons.Boards, onClick = { changeHabit(ui, h.id) { it.with("archived" to if (h.flag("archived")) null else true) }; onClose() }, end = {})
            Line(stringResource(R.string.w_habitDelete), icon = Icons.Close, danger = true, onClick = { sure = true }, end = {})
        }
    }
    if (editing) HabitForm(ui, h, false) { editing = false }
    if (pausing) {
        var a by remember { mutableStateOf(today) }
        var z by remember { mutableStateOf<String?>(null) }
        Sheet({ pausing = false }, stringResource(R.string.w_habitA_pause)) {
            DateField(stringResource(R.string.w_habitA_from), a, { if (it != null) a = it }, clear = false)
            DateField(stringResource(R.string.w_habitA_to), z, { z = it }, start = a)
            Primary(stringResource(R.string.w_habitA_pause), { changeHabit(ui, h.id) { it.with("pauseRanges" to it.rows("pauseRanges") + obj("from" to a, "to" to z)) }; pausing = false }, Modifier.fillMaxWidth())
        }
    }
    if (sure) Confirm(stringResource(R.string.w_habitDelete), stringResource(R.string.w_habitDeleteConfirm, h.str("name").orEmpty()), stringResource(R.string.w_habitDelete), true, { sure = false }) { onClose(); ui.saveSettings("metrics" to ui.settings.rows("metrics").filter { it.id != h.id }) }
}

@Composable private fun HabitForm(ui: Ui, first: JsonObject, fresh: Boolean, onClose: () -> Unit) {
    val context = LocalContext.current
    var h by remember { mutableStateOf(first) }
    var target by remember { mutableStateOf(first.num("target")?.let { forInput(context, it) } ?: "") }
    val f = h.child("frequency")
    val mode = f?.str("mode") ?: "daily"
    val number = h.str("kind") == "number"
    val avoid = h.str("direction") == "avoid"
    var picking by remember { mutableStateOf(false) }
    fun set(vararg x: Pair<String, Any?>) { h = h.with(*x) }
    fun save() {
        val goal = typed(context, target)
        val x = h.with("name" to h.str("name").orEmpty().trim(), "target" to if (number) (goal ?: if (avoid) 0.0 else 1.0) else JsonNull, "trackAsHabit" to if (number) true else h["trackAsHabit"])
        if (fresh) ui.saveSettings("metrics" to ui.settings.rows("metrics") + x) else changeHabit(ui, h.id) { x }
        onClose()
    }
    Sheet(onClose, stringResource(if (fresh) R.string.w_addHabit else R.string.w_habitEdit)) {
        Field(h.str("name").orEmpty(), { set("name" to it) }, stringResource(R.string.w_habitName), placeholder = stringResource(R.string.w_habitPh))
        if (fresh) Segments(listOf("check" to stringResource(R.string.w_habitA_check), "number" to stringResource(R.string.w_habitA_amount)), h.str("kind") ?: "check", { set("kind" to it) })
        if (number) {
            Segments(listOf(false to stringResource(R.string.w_habitB_build), true to stringResource(R.string.w_habitB_avoid)), avoid, { set("direction" to if (it) "avoid" else null) })
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Field(target, { target = it }, stringResource(if (avoid) R.string.w_habitB_avoidLimit else R.string.w_habitA_target), Modifier.weight(1f), type = KeyboardType.Decimal)
                Field(h.str("unit").orEmpty(), { set("unit" to it) }, stringResource(R.string.w_habitA_unit), Modifier.weight(1f))
            }
        }
        Picker(stringResource(R.string.w_habitFrequency), listOf("daily" to stringResource(R.string.w_habitDaily), "days" to stringResource(R.string.w_habitSelected), "weekly" to stringResource(R.string.w_habitWeekly), "monthly" to stringResource(R.string.w_habitA_monthly), "interval" to stringResource(R.string.w_habitA_interval)), mode, { m ->
            set("frequency" to when (m) { "daily" -> null; "days" -> obj("mode" to m, "days" to listOf(0, 1, 2, 3, 4)); "interval" -> obj("mode" to m, "count" to 2, "anchor" to ui.today); else -> obj("mode" to m, "count" to 3) })
        })
        if (mode == "days") DayChips(ui, f!!.ints("days")) { if (it.isNotEmpty()) set("frequency" to f.with("days" to it)) }
        if (mode in setOf("weekly", "monthly", "interval")) {
            val n = f!!.int("count") ?: 1
            Stepper("", n.toString(), { set("frequency" to f.with("count" to maxOf(1, n - 1))) }, { set("frequency" to f.with("count" to minOf(if (mode == "weekly") 7 else 31, n + 1))) })
        }
        Column { Small(stringResource(R.string.w_habitB_slotLabel), Modifier.padding(bottom = 4.dp)); ChipRow { Choice(stringResource(R.string.w_habitB_slots_any), h.str("slot") == null) { set("slot" to null) }; SLOTS.forEach { (id, n) -> Choice(stringResource(n), h.str("slot") == id) { set("slot" to id) } } } }
        val times = (listOfNotNull(h.str("remindAt")) + h.strings("reminders")).distinct().sorted()
        Column {
            Small(stringResource(R.string.w_habitB_remindList), Modifier.padding(bottom = 4.dp))
            Choices { times.forEach { t -> Choice(clock(context, minuteOfTime(t) ?: 0) + "  ×", true) { (times - t).let { set("remindAt" to it.firstOrNull(), "reminders" to it.drop(1).ifEmpty { null }) } } }; Choice(stringResource(R.string.w_habitB_remindAdd), false) { picking = true } }
        }
        Text(stringResource(R.string.w_habitB_cue), style = MaterialTheme.typography.titleSmall)
        Field(h.str("why").orEmpty(), { set("why" to it.ifBlank { null }) }, stringResource(R.string.w_habitB_why))
        Field(h.str("after").orEmpty(), { set("after" to it.ifBlank { null }) }, stringResource(R.string.w_habitB_after), placeholder = stringResource(R.string.w_habitB_afterPh))
        Field(h.str("smallest").orEmpty(), { set("smallest" to it.ifBlank { null }) }, stringResource(R.string.w_habitB_smallest), placeholder = stringResource(R.string.w_habitB_smallestPh))
        DateField(stringResource(R.string.w_habitA_start), h.str("since"), { set("since" to it) })
        Primary(stringResource(if (fresh) R.string.add else R.string.save), ::save, Modifier.fillMaxWidth(), enabled = !h.str("name").isNullOrBlank())
    }
    if (picking) PickTime(540, { picking = false }) { m -> ((listOfNotNull(h.str("remindAt")) + h.strings("reminders")) + timeOf(m)).distinct().sorted().let { set("remindAt" to it.first(), "reminders" to it.drop(1).ifEmpty { null }) } }
}

/** "Don't break the chain": a year of crosses, joined where nothing was missed. */
@Composable private fun ChainView(ui: Ui, habits: List<JsonObject>, get: (String) -> Doc?) {
    val context = LocalContext.current
    val today = ui.today
    val views = ui.settings.child("views")?.child("habits")
    val h = habits.find { it.id == views?.str("chain") } ?: habits.first()
    var year by rememberSaveable { mutableStateOf(today.take(4)) }
    NeedDays(ui, "$year-01-01", minOf("$year-12-31", today))
    val style = views?.str("chainStyle") ?: "calendar"
    val days = yearDays(year)
    val chain = remember(ui.planner.docs, h, year) { days.zip(habitChain(h, days, today, get)).toMap() }
    val stats = habitStats(h, (0..363).map { addDays(today, it - 363) }, today, get)
    val longest = habitLongest(h, days, today, get)
    val done = habitState(h, get(today), today) == HabitState.Done
    if (habits.size > 1) ChipRow(Modifier.padding(bottom = 12.dp)) { habits.forEach { x -> Choice(x.str("name").orEmpty(), x.id == h.id) { ui.saveView("habits", "chain" to x.id) } } }
    Card {
        Facts(stats.streak.toString() to stringResource(R.string.w_habitChain_current), longest.toString() to stringResource(R.string.w_habitChain_longest), chain.count { it.value == Chain.Done }.toString() to stringResource(R.string.w_habitChain_marks), hue = true)
        Primary(stringResource(if (done) R.string.w_habitChain_markedToday else R.string.w_habitChain_markToday), { mark(ui, h, today) { tickHabit(h, it) } }, Modifier.fillMaxWidth().padding(top = 16.dp), enabled = !done)
        Small(stringResource(R.string.w_habitChain_rule), Modifier.padding(top = 10.dp))
    }
    Segments(listOf("calendar" to stringResource(R.string.w_habitChain_calendar), "months" to stringResource(R.string.w_habitChain_months), "links" to stringResource(R.string.w_habitChain_links)), style, { ui.saveView("habits", "chainStyle" to it) }, Modifier.padding(bottom = 12.dp))
    Card {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(year, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            Tool(Icons.Left, stringResource(R.string.w_habitChain_prevYear), { year = (year.toInt() - 1).toString() }); Tool(Icons.Right, stringResource(R.string.w_habitChain_nextYear), { year = (year.toInt() + 1).toString() }, enabled = year < today.take(4))
        }
        val hue = ink.hue; val miss = ink.control; val rest = ink.raised; val idle = ink.rule; val text = ink.primary
        @Composable fun cross(d: String, size: Modifier) {
            val s = chain[d] ?: Chain.Idle
            Canvas(size.clip(MaterialTheme.shapes.extraSmall)) {
                val p = this.size.minDimension * .24f
                val w = this.size.minDimension * .13f
                when (s) {
                    Chain.Done -> { drawLine(hue, Offset(p, p), Offset(this.size.width - p, this.size.height - p), w, StrokeCap.Round); drawLine(hue, Offset(this.size.width - p, p), Offset(p, this.size.height - p), w, StrokeCap.Round) }
                    Chain.Rest -> drawCircle(rest, this.size.minDimension * .2f)
                    Chain.Miss -> drawCircle(miss, this.size.minDimension * .12f)
                    Chain.Open -> drawCircle(text, this.size.minDimension * .3f, style = androidx.compose.ui.graphics.drawscope.Stroke(1.5.dp.toPx()))
                    else -> drawCircle(idle, this.size.minDimension * .08f)
                }
            }
        }
        if (style == "links") {
            // the run under way as links, newest first
            val run = generateSequence(minOf(today, "$year-12-31")) { addDays(it, -1) }.takeWhile { it >= "$year-01-01" }.toList().take(120)
            run.chunked(7).forEach { row -> Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) { row.forEach { d ->
                val s = chain[d]
                Box(Modifier.weight(1f).padding(horizontal = 1.dp).height(26.dp).clip(CircleShape).then(if (s == Chain.Done) Modifier.border(5.dp, hue, CircleShape) else if (s == Chain.Rest) Modifier.border(3.dp, ink.control, CircleShape) else Modifier.border(1.5.dp, idle, CircleShape)))
            }; repeat(7 - row.size) { Spacer(Modifier.weight(1f)) } } }
        } else (1..12).map { "$year-%02d".format(java.util.Locale.ROOT, it) }.filter { it <= monthOf(today) || year < today.take(4) }.let { if (style == "calendar") it.reversed() else it }.chunked(if (style == "months") 2 else 1).forEach { row ->
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                row.forEach { m ->
                    val ds = monthDays(m)
                    val lead = Math.floorMod(weekdayOf(ds[0]) + 1 - ui.weekStart, 7)
                    val n = ds.count { chain[it] == Chain.Done }
                    Column(Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "${dateText(context, "$m-01", "LLLL")}: $n" }) {
                        Row { Text(dateText(context, "$m-01", "LLLL"), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall); Small(n.toString()) }
                        (List(lead) { "" } + ds).chunked(7).forEach { w -> Row(Modifier.fillMaxWidth()) { (w + List(7 - w.size) { "" }).forEach { d -> if (d.isEmpty()) Spacer(Modifier.weight(1f)) else cross(d, Modifier.weight(1f).aspectRatio(1f)) } } }
                    }
                }
                repeat((if (style == "months") 2 else 1) - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable private fun ExportSheet(ui: Ui, habits: List<JsonObject>, get: (String) -> Doc?, onClose: () -> Unit) {
    val context = LocalContext.current
    var from by remember { mutableStateOf(addDays(ui.today, -89)) }
    var to by remember { mutableStateOf(ui.today) }
    var old by remember { mutableStateOf(false) }
    NeedDays(ui, from, to)
    Sheet(onClose, stringResource(R.string.w_habitB_exportTitle)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DateField(stringResource(R.string.w_habitB_exportFrom), from, { if (it != null) from = it }, Modifier.weight(1f), clear = false)
            DateField(stringResource(R.string.w_habitB_exportTo), to, { if (it != null) to = it }, Modifier.weight(1f), clear = false)
        }
        SwitchRow(stringResource(R.string.w_habitB_exportArchived), old, { old = it })
        Primary(stringResource(R.string.w_habitB_exportDownload), {
            val dates = generateSequence(from) { addDays(it, 1) }.takeWhile { it <= to }.toList()
            share(context, "habits-$from-$to.csv", "text/csv", habitsCsv(habits.filter { old || !it.flag("archived") }, dates, ui.today, get).toByteArray())
            onClose()
        }, Modifier.fillMaxWidth(), enabled = from <= to)
    }
}
