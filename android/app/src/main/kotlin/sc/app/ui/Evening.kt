package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDateTime
import java.time.Instant
import java.time.ZoneId

// ---- habits ----

@Composable fun Habits(ui: Ui) {
    val today = ui.planner.today
    val get = { d: String -> ui.planner.doc("day:$d") }
    val habits = ui.planner.settings.rows("metrics").filter { isHabit(it) && !it.flag("archived") }
    val (planned, resting) = habits.partition { habitPlanned(it, today) }
    val done = planned.count { habitState(it, get(today), today) == HabitState.Done }
    Screen(ui, stringResource(R.string.tab_habits), if (planned.isEmpty()) null else stringResource(R.string.done_of, done, planned.size)) {
        if (habits.isEmpty()) Card { Muted(stringResource(R.string.no_habits)) }
        if (planned.isNotEmpty()) Card { planned.forEachIndexed { i, h -> key(h.id) { if (i > 0) Rule(); HabitRow(ui, h, today, get) } } }
        if (resting.isNotEmpty()) Card(title = stringResource(R.string.not_today)) { resting.forEachIndexed { i, h -> key(h.id) { if (i > 0) Rule(); HabitRow(ui, h, today, get) } } }
    }
}

@Composable private fun HabitRow(ui: Ui, h: JsonObject, today: String, get: (String) -> Doc?) {
    val context = LocalContext.current
    val number = h.str("kind") == "number"
    val state = habitState(h, get(today), today)
    val value = get(today)?.child("metrics")?.num(h.id)
    val target = habitTarget(h, today)
    val unit = h.str("unit").orEmpty()
    fun set(date: String, v: Any?) = ui.repo.editDay(date) { setMetric(it, h.id, v) }
    Column(Modifier.padding(vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(h.str("name").orEmpty(), style = MaterialTheme.typography.titleSmall)
                val goal = if (number && target != null) stringResource(if (h.str("direction") == "avoid") R.string.at_most else R.string.target, "${amount(context, target)} $unit".trim()) else h.str("after")
                if (state == HabitState.Skipped) Text(stringResource(R.string.skipped), color = ink.muted, style = MaterialTheme.typography.bodySmall)
                else if (!goal.isNullOrEmpty()) Text(goal, color = ink.muted, style = MaterialTheme.typography.bodySmall)
            }
            if (state != HabitState.Done) Quiet(stringResource(if (state == HabitState.Skipped) R.string.unskip else R.string.skip), { ui.repo.editDay(today) { skipHabit(it, h.id, state != HabitState.Skipped) } }, color = ink.muted)
            if (number) {
                // a step that suits the target: 1 for pages, a half for hours
                val step = if ((target ?: 0.0) in 0.01..5.0 && unit.lowercase() in setOf("h", "sa")) 0.5 else 1.0
                Stepper("", if (value == null) "–" else amount(context, value), { set(today, ((value ?: 0.0) - step).takeIf { it >= 0 }) }, { set(today, (value ?: 0.0) + step) })
            }
        }
        // the last seven days, each one a tick
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            for (n in -6..0) {
                val d = addDays(today, n)
                val s = habitState(h, get(d), d)
                val label = "${h.str("name")}, ${dateText(context, d, "EEEEdMMMM")}"
                val on = s == HabitState.Done
                val planned = habitPlanned(h, d)
                Column(Modifier.widthIn(min = 40.dp).clip(MaterialTheme.shapes.small).then(if (number) Modifier else Modifier.toggleable(on, role = Role.Checkbox) { set(d, if (it) true else null) }.semantics { contentDescription = label }).padding(vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(dateText(context, d, "EEEEE"), color = if (n == 0) ink.text else ink.muted, style = MaterialTheme.typography.labelSmall)
                    Spacer(Modifier.height(4.dp))
                    Box(Modifier.size(28.dp).clip(CircleShape).background(if (on) (if (n == 0) ink.hue else ink.text) else Color.Transparent).border(1.5.dp, if (on) Color.Transparent else if (n == 0) ink.hue else if (planned) ink.control else ink.rule, CircleShape), contentAlignment = Alignment.Center) {
                        if (on) Icon(Icons.Check, null, Modifier.size(18.dp), tint = ink.surface)
                        else if (s == HabitState.Skipped) Box(Modifier.width(10.dp).height(1.5.dp).background(ink.muted))
                    }
                }
            }
        }
    }
}

// ---- the shutdown ----

@Composable fun Shutdown(ui: Ui) {
    val context = LocalContext.current
    val today = ui.planner.today
    val tomorrow = addDays(today, 1)
    val day = ui.planner.day(today)
    val shutdown = day.child("shutdown") ?: obj()
    val closed = shutdown.flag("done")
    val steps = ritualSteps(day, ui.planner.settings)
    val ticked = steps.count { shutdown.child("steps")?.flag(it.id) == true }
    val open = day.rows("tasks").filter(::isActive)
    var sure by remember { mutableStateOf(false) }
    fun close(done: Boolean) = ui.repo.editDay(today) { closeDay(it, done, ui.planner.settings.rows("ritual"), iso(System.currentTimeMillis())) }
    fun move(t: JsonObject, where: String, put: () -> Unit, back: () -> Unit) {
        put()
        ui.repo.editDay(today) { removeTask(it, t.id) }
        ui.undo(context.getString(R.string.moved_to, t.str("text"), where)) { ui.repo.editDay(today) { d -> d.with("tasks" to d.rows("tasks") + t) }; back() }
    }

    Screen(ui, stringResource(R.string.tab_shutdown), if (closed) null else stringResource(R.string.steps_done, ticked, steps.size)) {
        if (closed) Card {
            val at = millis(shutdown.str("at"))?.let { LocalDateTime.ofInstant(Instant.ofEpochMilli(it), ZoneId.systemDefault()) }
            Text(stringResource(R.string.day_closed), Modifier.fillMaxWidth().padding(top = 16.dp), style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            if (at != null) Text(clock(context, at.hour * 60 + at.minute), Modifier.fillMaxWidth(), color = ink.muted, textAlign = TextAlign.Center)
            Quiet(stringResource(R.string.reopen_day), { close(false) }, Modifier.align(Alignment.CenterHorizontally))
        }
        Card(title = stringResource(R.string.the_day)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Fact(duration(context, focusMinutes(day)), stringResource(R.string.focused), Modifier.weight(1f))
                Fact("${day.rows("tasks").count { it.flag("done") }}/${day.rows("tasks").size}", stringResource(R.string.tasks), Modifier.weight(1f))
                Fact(activeBlocks(day).size.toString(), stringResource(R.string.blocks), Modifier.weight(1f))
            }
        }
        if (open.isNotEmpty() && !closed) Card(title = stringResource(R.string.loose_ends), trailing = open.size.toString()) {
            open.forEachIndexed { i, t ->
                key(t.id) {
                    if (i > 0) Rule()
                    TickRow(t.str("text").orEmpty(), false, { ui.repo.editDay(today) { d -> changeTask(d, "tasks", t.id) { toggleTask(it, today, false) } } })
                    Row(Modifier.padding(start = 28.dp, bottom = 6.dp)) {
                        Quiet(stringResource(R.string.tomorrow), { move(t, dateText(context, tomorrow, "EEEE"), { ui.repo.editDay(tomorrow) { receiveTask(it, t, today) } }, { ui.repo.editDay(tomorrow) { removeTask(it, t.id) } }) })
                        Quiet(stringResource(R.string.to_lists), { move(t, context.getString(R.string.inbox), { ui.repo.edit("inbox") { receiveListed(it, t) } }, { ui.repo.edit("inbox") { d -> d.with("items" to d.rows("items").filter { it.id != t.id }) } }) })
                    }
                }
            }
        }
        Card(title = stringResource(R.string.ritual)) {
            steps.forEachIndexed { i, s ->
                if (i > 0) Rule()
                val on = shutdown.child("steps")?.flag(s.id) == true
                TickRow(s.str("text").orEmpty(), on, { ui.repo.editDay(today) { setStep(it, s.id, !on) } })
            }
            if (!closed) Primary(stringResource(R.string.close_day), { if (ticked < steps.size) sure = true else close(true) }, Modifier.fillMaxWidth().padding(top = 12.dp))
        }
        val first = activeBlocks(ui.planner.day(tomorrow)).take(3)
        if (first.isNotEmpty()) Card(title = stringResource(R.string.tomorrow)) {
            first.forEach { b -> Row(Modifier.padding(vertical = 6.dp)) { Text(clock(context, b.int("start") ?: 0), Modifier.width(64.dp), color = ink.muted); Text(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }) } }
        }
    }
    if (sure) AlertDialog({ sure = false }, containerColor = ink.surface, shape = MaterialTheme.shapes.large,
        title = { Text(pluralStringResource(R.plurals.steps_left, steps.size - ticked, steps.size - ticked), style = MaterialTheme.typography.titleMedium) },
        confirmButton = { Quiet(stringResource(R.string.close_anyway), { sure = false; close(true) }) }, dismissButton = { Quiet(stringResource(R.string.cancel), { sure = false }) })
}

@Composable private fun Fact(value: String, label: String, modifier: Modifier) = Column(modifier) {
    Text(value, style = MaterialTheme.typography.titleLarge, maxLines = 1)
    Text(label, color = ink.muted, style = MaterialTheme.typography.bodySmall)
}
