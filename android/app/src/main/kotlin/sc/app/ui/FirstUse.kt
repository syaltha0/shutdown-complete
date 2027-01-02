package sc.app.ui

import android.provider.Settings
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

class Starter(val label: String, val detail: String? = null, val onPick: () -> Unit)

/**
 * A screen with nothing in it yet (client/src/components/FirstUse.tsx): what it is for, real ways to begin, each one
 * tap, and under them a labelled example of the screen in use.
 */
@Composable fun FirstUse(title: String, text: String? = null, starters: List<Starter> = emptyList(), action: Pair<String, () -> Unit>? = null, more: @Composable ColumnScope.() -> Unit = {}, sample: @Composable ColumnScope.() -> Unit) {
    Card {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
        if (text != null) Muted(text, Modifier.padding(top = 6.dp))
        if (starters.isNotEmpty()) Spacer(Modifier.height(12.dp))
        starters.forEachIndexed { i, s ->
            if (i > 0) Rule()
            Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = s.onPick).heightIn(min = 52.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Icon(Icons.Plus, null, Modifier.size(22.dp), tint = ink.muted)
                Column(Modifier.weight(1f)) { Text(s.label, style = MaterialTheme.typography.bodyLarge); if (s.detail != null) Small(s.detail) }
            }
        }
        more()
        if (action != null) Primary(action.first, action.second, Modifier.fillMaxWidth().padding(top = 14.dp))
    }
    Sample(sample)
}

/** Whether the example has been scrolled to: its scene waits until then. */
private val LocalSeen = compositionLocalOf { true }

/** An example of a screen in use: only to look at, so it is not read out and nothing in it can be pressed. */
@Composable fun Sample(content: @Composable ColumnScope.() -> Unit) {
    var seen by remember { mutableStateOf(false) }
    Surface(Modifier.fillMaxWidth().padding(bottom = 12.dp).clearAndSetSemantics {}.onGloballyPositioned { if (!seen && it.size.height > 0 && it.boundsInWindow().height > it.size.height * .35f) seen = true }, shape = MaterialTheme.shapes.medium, color = ink.raised) {
        Column(Modifier.padding(14.dp)) {
            Small(stringResource(R.string.w_firstUse_example), Modifier.padding(start = 4.dp, bottom = 10.dp))
            Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.small, color = ink.surface) { Column(Modifier.padding(16.dp)) { CompositionLocalProvider(LocalSeen provides seen) { content() } } }
        }
    }
}

/** A scene played once: how many of its moments (in ms) have passed. With the system's animations off it is over at once. */
@Composable private fun scene(vararg moments: Int): Int {
    val context = LocalContext.current
    val still = remember { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    var at by remember { mutableIntStateOf(if (still) moments.size else 0) }
    val seen = LocalSeen.current
    LaunchedEffect(seen) { if (seen) while (at < moments.size) { delay((moments[at] - if (at > 0) moments[at - 1] else 0).toLong()); at++ } }
    return at
}

/** From nothing to `to` once the example is in sight; a later change runs on from where it is. */
@Composable private fun grown(to: Float, ms: Int = 800, wait: Int = 0): Float =
    animateFloatAsState(if (LocalSeen.current) to else 0f, tween(ms, wait, LinearOutSlowInEasing), label = "example").value

/** Comes in as the i-th of its kind. */
@Composable private fun Modifier.turn(i: Int): Modifier { val a = grown(1f, 420, 150 + i * 70); return graphicsLayer { alpha = a; translationY = (1 - a) * 12.dp.toPx() } }

@Composable private fun Figure(about: String?, value: String) {
    if (about != null) Small(about)
    Text(value, Modifier.padding(bottom = 8.dp), style = MaterialTheme.typography.headlineMedium.copy(fontFeatureSettings = "tnum"))
}

@Composable private fun SampleRow(i: Int, name: String, meta: String? = null, end: String? = null, done: Boolean? = null) =
    Row(Modifier.turn(i).fillMaxWidth().heightIn(min = 50.dp).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (done != null) Tick(done)
        Column(Modifier.weight(1f)) { Text(name, color = if (done == true) ink.muted else ink.text, style = MaterialTheme.typography.bodyLarge); if (meta != null) Small(meta) }
        if (end != null) Text(end, color = if (done == true) ink.muted else ink.text, style = MaterialTheme.typography.titleSmall)
    }

/** The electricity bill is paid, and what is left to pay runs down. */
@Composable fun BillsSample(today: String, currency: String) {
    val context = LocalContext.current
    val paid = if (scene(1500) > 0) 2 else 1
    val amounts = if (currency == "TRY") listOf(18000, 640, 450, 320, 60) else listOf(900, 64, 35, 18, 11)
    val names = listOf(R.string.w_firstUse_bills_starters_0_name, R.string.w_firstUse_bills_starters_1_name, R.string.w_firstUse_bills_starters_2_name, R.string.w_firstUse_bills_starters_3_name, R.string.w_firstUse_bills_starters_4_name)
    Figure(stringResource(R.string.w_bills_upcoming), money(context, Math.round(grown(amounts.drop(paid).sum().toFloat())).toDouble(), currency))
    Bar(paid / 5f, Modifier.padding(bottom = 6.dp))
    listOf(-2, 3, 8, 10, 12).forEachIndexed { i, day ->
        if (i > 0) Rule()
        SampleRow(i, stringResource(names[i]), dateText(context, addDays(today, day), "dMMM"), money(context, amounts[i].toDouble(), currency), i < paid)
    }
}

/** One step after the other is ticked; the last one is where it stands. */
@Composable fun RoutineSample() {
    val done = scene(900, 1900)
    Figure(stringResource(R.string.w_routines_totalMinutes, 10), stringResource(R.string.w_routines_templates_0_name))
    Row(Modifier.padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) { repeat(3) { Bar(if (it < done) 1f else if (it == done) .5f else 0f, Modifier.weight(1f)) } }
    listOf(R.string.w_routines_templates_0_steps_0_text to 2, R.string.w_routines_templates_0_steps_1_text to 5, R.string.w_routines_templates_0_steps_2_text to 3).forEachIndexed { i, (n, m) ->
        if (i > 0) Rule()
        SampleRow(i, stringResource(n), end = stringResource(R.string.w_routines_totalMinutes, m), done = i < done)
    }
}

/** Names with the days of this week beside them; the marks come in day by day. */
@Composable private fun WeekMarks(ui: Ui, rows: List<Pair<String, Set<Int>>>) {
    val context = LocalContext.current
    Row { Spacer(Modifier.weight(1f)); weekDays(ui.thisWeek, ui.weekStart).forEach { Text(dateText(context, it, "EEEEE"), Modifier.width(24.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall, color = ink.muted) } }
    rows.forEachIndexed { at, (name, on) ->
        Row(Modifier.turn(at).padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(name, Modifier.weight(1f).padding(end = 8.dp), style = MaterialTheme.typography.titleSmall)
            repeat(7) { i -> Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.size(17.dp).border(1.5.dp, ink.control, CircleShape))
                if (i in on) { val a = grown(1f, 320, 500 + i * 110 + at * 55); Box(Modifier.size(17.dp).graphicsLayer { scaleX = a; scaleY = a }.clip(CircleShape).background(ink.primary)) }
            } }
        }
    }
}

@Composable fun HabitsSample(ui: Ui) = WeekMarks(ui, listOf(R.string.w_habitSuggestions_0 to setOf(0, 1, 2, 3, 4), R.string.w_habitSuggestions_1 to setOf(0, 2, 4, 5), R.string.w_habitSuggestions_2 to setOf(1, 2, 3, 5), R.string.w_habitB_starterAmount_name to setOf(0, 1, 3, 4)).map { (n, on) -> stringResource(n) to on })

@Composable fun ValuesSample(ui: Ui) = WeekMarks(ui, listOf(R.string.w_values_starters_0 to setOf(0, 1, 3, 4, 5), R.string.w_values_starters_1 to setOf(0, 1, 2, 4), R.string.w_values_starters_2 to setOf(1, 3, 4), R.string.w_values_starters_3 to setOf(0, 1, 2, 3, 4, 5)).map { (n, on) -> stringResource(n) to on })

/** (74 × 30 + 88 × 20) ÷ 50 so far; the final has to bring (80 − 39.8) ÷ 0.5 for a target of 80. */
@Composable fun GradesSample() {
    val context = LocalContext.current
    val asked = scene(1300) > 0
    Figure(stringResource(R.string.w_firstUse_grades_course) + " · " + stringResource(R.string.w_grades_targetValue, "80"), amount(context, Math.round(grown(79.6f, 1000) * 10) / 10.0))
    listOf(Triple(R.string.w_firstUse_grades_midterm, 30, 74f), Triple(R.string.w_firstUse_grades_project, 20, 88f), Triple(R.string.w_firstUse_grades_final, 50, null)).forEachIndexed { i, (n, weight, score) ->
        if (i > 0) Rule()
        Row(Modifier.turn(i).fillMaxWidth().heightIn(min = 52.dp).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Text(stringResource(n), style = MaterialTheme.typography.bodyLarge); Small(percent(context, weight)) }
            Bar((score ?: if (asked) 80.4f else 0f) / 100, Modifier.weight(1f), if (score != null) ink.primary else ink.hue)
            Text(if (score != null) score.toInt().toString() else if (asked) "≥ ${amount(context, 80.4)}" else "—", Modifier.width(64.dp), textAlign = TextAlign.End, style = MaterialTheme.typography.titleSmall)
        }
    }
    val a by animateFloatAsState(if (asked) 1f else 0f, label = "note")
    Small(stringResource(R.string.w_grades_needed, amount(context, 80.4)), Modifier.padding(top = 6.dp).graphicsLayer { alpha = a })
}

/** The week fills up, and the projects it adds up to. */
@Composable fun TimeSample(ui: Ui) {
    val context = LocalContext.current
    Figure(stringResource(R.string.w_timeReport_total), duration(context, Math.round(grown(1070f, 1400))))
    Row(Modifier.fillMaxWidth().height(110.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) {
        weekDays(ui.thisWeek, ui.weekStart).zip(listOf(150, 210, 180, 240, 170, 90, 30)).forEachIndexed { i, (d, m) ->
            val a = grown(1f, 700, 250 + i * 70)
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.fillMaxWidth().height((m / 3).dp).graphicsLayer { scaleY = a; transformOrigin = TransformOrigin(.5f, 1f) }.clip(MaterialTheme.shapes.extraSmall).background(ink.primary))
                Text(dateText(context, d, "EEEEE"), Modifier.padding(top = 4.dp), style = MaterialTheme.typography.labelSmall, color = ink.muted)
            }
        }
    }
    Spacer(Modifier.height(8.dp))
    listOf(R.string.w_firstUse_time_projects_0 to 500, R.string.w_firstUse_time_projects_1 to 390, R.string.w_firstUse_time_projects_2 to 180).forEachIndexed { i, (n, m) -> Meter(stringResource(n), duration(context, m), if (LocalSeen.current) m / 500f else 0f) }
}

/** A line is typed, what it says is understood, and it stands in the list as a task. */
@Composable fun TasksSample(today: String) {
    val context = LocalContext.current
    val moment = scene(1300, 2100)
    val line = stringResource(R.string.w_firstUse_tasks_starters_0_0)
    val name = stringResource(R.string.w_firstUse_tasks_report)
    val typed = line.take(Math.round(grown(line.length.toFloat(), 1100)))
    val added = moment > 1
    Row(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(MaterialTheme.shapes.small).background(ink.raised).padding(horizontal = 14.dp, vertical = 12.dp)) {
        if (added) Muted(stringResource(R.string.add_task)) else { Text(typed.take(name.length)); Text(typed.drop(name.length), color = if (moment > 0) ink.hue else ink.text) }
    }
    if (added) { SampleRow(0, name, dateText(context, addDays(today, 1), "dMMM") + " · " + clock(context, 540), done = false); Rule() }
    SampleRow(1, stringResource(R.string.w_firstUse_tasks_shop), dateText(context, addDays(today, 3), "dMMM"), done = false); Rule()
    SampleRow(2, stringResource(R.string.w_firstUse_tasks_call), duration(context, 15), done = false); Rule()
    SampleRow(3, stringResource(R.string.w_firstUse_tasks_book), done = true)
}

/** The days left, counted out. */
@Composable fun CountdownSample(ui: Ui) {
    val context = LocalContext.current
    Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.w_firstUse_countdown_sample), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge); Chip(stringResource(R.string.w_cdKinds_exam)) }
    Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(Math.round(grown(23f, 900)).toString(), style = MaterialTheme.typography.displayLarge.copy(fontFeatureSettings = "tnum"), color = ink.hue)
        Muted(stringResource(R.string.w_cdDays), Modifier.padding(bottom = 10.dp))
    }
    Muted(dateText(context, addDays(ui.today, 23), "EEEEdMMMM") + " · " + clock(context, 600))
    Box(Modifier.turn(3)) { Dots(ui, 23) }
}

/** Two whole days to begin from (client/src/components/firstUseSamples.tsx): the names are words, the hours are the same in every language. */
@Composable fun dayTemplates(): List<JsonObject> {
    val context = LocalContext.current
    fun day(name: Int, vararg blocks: Triple<Int, Int, Pair<String, Int>>) = obj("name" to context.getString(name), "days" to emptyList<Int>(),
        "blocks" to blocks.map { (start, end, b) -> obj("start" to start, "end" to end, "label" to context.getString(b.second), "note" to "", "kind" to b.first) })
    return listOf(
        day(R.string.w_firstUse_templates_days_0_name,
            Triple(540, 660, "shallow" to R.string.w_firstUse_templates_days_0_blocks_0), Triple(660, 750, "deep" to R.string.w_firstUse_templates_days_0_blocks_1), Triple(750, 810, "personal" to R.string.w_firstUse_templates_days_0_blocks_2),
            Triple(810, 930, "shallow" to R.string.w_firstUse_templates_days_0_blocks_3), Triple(960, 1050, "deep" to R.string.w_firstUse_templates_days_0_blocks_4)),
        day(R.string.w_firstUse_templates_days_1_name,
            Triple(540, 660, "deep" to R.string.w_firstUse_templates_days_1_blocks_0), Triple(660, 750, "shallow" to R.string.w_firstUse_templates_days_1_blocks_1), Triple(750, 810, "personal" to R.string.w_firstUse_templates_days_1_blocks_2),
            Triple(810, 930, "deep" to R.string.w_firstUse_templates_days_1_blocks_3), Triple(930, 1020, "shallow" to R.string.w_firstUse_templates_days_1_blocks_4)),
    )
}

/** The blocks fill the day from its top, and the line of the present comes down to where it is. */
@Composable fun TemplateSample(day: JsonObject) {
    val context = LocalContext.current
    Figure(null, day.str("name").orEmpty())
    val down = grown(.36f, 1100, 850)
    val hue = ink.hue
    Column(Modifier.drawWithContent { drawContent(); val y = size.height * down; if (down > 0f) { drawLine(hue, Offset(0f, y), Offset(size.width, y), 2.dp.toPx()); drawCircle(hue, 4.dp.toPx(), Offset(0f, y)) } }) {
        day.rows("blocks").forEachIndexed { i, b ->
            val deep = b.str("kind") == "deep"
            Row(Modifier.turn(i).fillMaxWidth().padding(bottom = 4.dp).heightIn(min = ((b.end - b.start) / 2).dp).clip(MaterialTheme.shapes.extraSmall).background(if (deep) ink.raised else Color.Transparent)
                .border(1.dp, if (deep) ink.raised else ink.border, MaterialTheme.shapes.extraSmall).padding(horizontal = 10.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Small(clock(context, b.start)); Text(b.str("label").orEmpty(), style = MaterialTheme.typography.titleSmall)
            }
        }
    }
}

private val CARRIED = 96.dp

/** A project's board: the last step of the card under way is ticked, and it is carried over to the last list. */
@Composable fun BoardSample() {
    val context = LocalContext.current
    val moment = scene(1300, 2000)
    val moved = moment > 1
    val way by animateFloatAsState(if (moved) 1f else 0f, tween(900, easing = FastOutSlowInEasing), label = "carried")
    Figure(stringResource(R.string.w_kbProgress, (if (moved) 3 else 2).toString(), "6"), stringResource(R.string.w_firstUse_boards_project))
    Bar(if (moved) .5f else 2 / 6f, Modifier.padding(bottom = 12.dp))
    @Composable fun card(title: Int, label: Int?, blue: Boolean = false, steps: String? = null, over: Boolean = false, modifier: Modifier = Modifier) = Column(modifier.fillMaxWidth().clip(MaterialTheme.shapes.extraSmall).background(ink.surface).border(1.dp, ink.border, MaterialTheme.shapes.extraSmall).padding(9.dp)) {
        if (label != null) Text(stringResource(label), Modifier.padding(bottom = 4.dp).clip(MaterialTheme.shapes.extraSmall).background(if (blue) ink.hue.copy(alpha = .16f) else ink.raised).padding(horizontal = 6.dp, vertical = 1.dp), color = if (blue) ink.hue else ink.text, style = MaterialTheme.typography.labelSmall)
        Text(stringResource(title), color = if (over) ink.muted else ink.text, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (steps != null) Small(steps, Modifier.padding(top = 2.dp), color = if (steps == "4/4") ink.hue else ink.muted)
    }
    @Composable fun RowScope.list(name: Int, count: Int, cards: @Composable ColumnScope.() -> Unit) = Column(Modifier.weight(1f).fillMaxHeight().clip(MaterialTheme.shapes.small).background(ink.raised).padding(7.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.padding(horizontal = 3.dp)) { Text(stringResource(name), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall); Small(count.toString()) }
        cards()
    }
    BoxWithConstraints {
        val column = (maxWidth - 8.dp) / 2
        Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            // the room the carried card leaves and takes; the card itself is drawn over both lists
            list(R.string.w_firstUse_boards_lists_1_name, if (moved) 1 else 2) {
                Spacer(Modifier.height(CARRIED * (1 - way)))
                card(R.string.w_firstUse_boards_lists_1_cards_1, R.string.w_firstUse_boards_labels_0, true, "1/5")
            }
            list(R.string.w_firstUse_boards_lists_2_name, if (moved) 3 else 2) {
                Spacer(Modifier.height(CARRIED * way))
                card(R.string.w_firstUse_boards_lists_2_cards_0, R.string.w_firstUse_boards_labels_1, over = true)
                card(R.string.w_firstUse_boards_lists_2_cards_1, null, over = true)
            }
        }
        card(R.string.w_firstUse_boards_lists_1_cards_0, R.string.w_firstUse_boards_labels_1, steps = if (moment > 0) "4/4" else "3/4", over = moved,
            modifier = Modifier.offset { IntOffset((7.dp + (column + 8.dp) * way).roundToPx(), 33.dp.roundToPx()) }.width(column - 14.dp).height(CARRIED).graphicsLayer { rotationZ = 10 * way * (1 - way); val s = 1 + .16f * way * (1 - way); scaleX = s; scaleY = s })
    }
}
