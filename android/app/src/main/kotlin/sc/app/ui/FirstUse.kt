package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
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

/** An example of a screen in use: only to look at, so it is not read out and nothing in it can be pressed. */
@Composable fun Sample(content: @Composable ColumnScope.() -> Unit) =
    Surface(Modifier.fillMaxWidth().padding(bottom = 12.dp).clearAndSetSemantics {}, shape = MaterialTheme.shapes.medium, color = ink.raised) {
        Column(Modifier.padding(14.dp)) {
            Small(stringResource(R.string.w_firstUse_example), Modifier.padding(start = 4.dp, bottom = 10.dp))
            Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.small, color = ink.surface) { Column(Modifier.padding(16.dp), content = content) }
        }
    }

@Composable private fun Figure(about: String?, value: String) {
    if (about != null) Small(about)
    Text(value, Modifier.padding(bottom = 8.dp), style = MaterialTheme.typography.headlineMedium)
}

@Composable private fun SampleRow(name: String, meta: String? = null, end: String? = null, done: Boolean? = null) =
    Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (done != null) Tick(done)
        Column(Modifier.weight(1f)) { Text(name, color = if (done == true) ink.muted else ink.text, style = MaterialTheme.typography.bodyLarge); if (meta != null) Small(meta) }
        if (end != null) Text(end, color = if (done == true) ink.muted else ink.text, style = MaterialTheme.typography.titleSmall)
    }

@Composable fun BillsSample(today: String, currency: String) {
    val context = LocalContext.current
    fun m(v: Double) = money(context, v, currency)
    fun day(n: Int) = dateText(context, addDays(today, n), "dMMM")
    val (rent, power, net, music) = if (currency == "TRY") listOf(18000.0, 640.0, 450.0, 60.0) else listOf(900.0, 64.0, 35.0, 11.0)
    Figure(stringResource(R.string.w_bills_upcoming), m(power + net + music))
    SampleRow(stringResource(R.string.w_firstUse_bills_rent), day(-2), m(rent), true); Rule()
    SampleRow(stringResource(R.string.w_firstUse_bills_power), day(3), m(power), false); Rule()
    SampleRow(stringResource(R.string.w_firstUse_bills_internet), day(8), m(net), false); Rule()
    SampleRow(stringResource(R.string.w_firstUse_bills_music), day(12), m(music), false)
}

@Composable fun RoutineSample() {
    Figure(stringResource(R.string.w_routines_totalMinutes, 10), stringResource(R.string.w_routines_templates_0_name))
    SampleRow(stringResource(R.string.w_routines_templates_0_steps_0_text), end = stringResource(R.string.w_routines_totalMinutes, 2), done = true); Rule()
    SampleRow(stringResource(R.string.w_routines_templates_0_steps_1_text), end = stringResource(R.string.w_routines_totalMinutes, 5), done = false); Rule()
    SampleRow(stringResource(R.string.w_routines_templates_0_steps_2_text), end = stringResource(R.string.w_routines_totalMinutes, 3), done = false)
}

/** Names with the days of this week beside them, a mark where the day was kept. */
@Composable private fun WeekMarks(ui: Ui, rows: List<Pair<String, Set<Int>>>) {
    val context = LocalContext.current
    Row { Spacer(Modifier.weight(1f)); weekDays(ui.thisWeek, ui.weekStart).forEach { Text(dateText(context, it, "EEEEE"), Modifier.width(24.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall, color = ink.muted) } }
    rows.forEach { (name, on) ->
        Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(name, Modifier.weight(1f).padding(end = 8.dp), style = MaterialTheme.typography.titleSmall)
            repeat(7) { i -> Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) { Box(Modifier.size(17.dp).clip(CircleShape).background(if (i in on) ink.primary else Color.Transparent).border(1.5.dp, if (i in on) Color.Transparent else ink.control, CircleShape)) } }
        }
    }
}

@Composable fun HabitsSample(ui: Ui) = WeekMarks(ui, listOf(
    stringResource(R.string.w_firstUse_habits_rows_0) to setOf(0, 1, 2, 3, 4), stringResource(R.string.w_firstUse_habits_rows_1) to setOf(0, 2, 4, 5), stringResource(R.string.w_firstUse_habits_rows_2) to setOf(0, 1, 3, 4)))

@Composable fun ValuesSample(ui: Ui) = WeekMarks(ui, listOf(
    stringResource(R.string.w_values_starters_0) to setOf(0, 1, 3, 4, 5), stringResource(R.string.w_values_starters_1) to setOf(0, 1, 2, 4),
    stringResource(R.string.w_values_starters_2) to setOf(1, 3, 4), stringResource(R.string.w_values_starters_3) to setOf(0, 1, 2, 3, 4, 5)))

/** (74 × 40 + 88 × 20) ÷ 60 so far; the final has to bring (80 − 47.2) ÷ 0.4 for a target of 80. */
@Composable fun GradesSample() {
    val context = LocalContext.current
    fun weight(n: Int) = percent(context, n)
    Figure(stringResource(R.string.w_firstUse_grades_course) + " · " + stringResource(R.string.w_grades_targetValue, "80"), amount(context, 78.7))
    SampleRow(stringResource(R.string.w_firstUse_grades_midterm), weight(40), "74"); Rule()
    SampleRow(stringResource(R.string.w_firstUse_grades_project), weight(20), "88"); Rule()
    SampleRow(stringResource(R.string.w_firstUse_grades_final), weight(40), "—")
    Small(stringResource(R.string.w_grades_needed, "82"), Modifier.padding(top = 6.dp))
}

@Composable fun TimeSample(ui: Ui) {
    val context = LocalContext.current
    Figure(stringResource(R.string.w_timeReport_total), duration(context, 1070))
    listOf(R.string.w_firstUse_time_projects_0 to 500, R.string.w_firstUse_time_projects_1 to 390, R.string.w_firstUse_time_projects_2 to 180).forEach { (n, m) -> Meter(stringResource(n), duration(context, m), m / 500f) }
    Spacer(Modifier.height(12.dp))
    Row(Modifier.fillMaxWidth().height(110.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) {
        weekDays(ui.thisWeek, ui.weekStart).zip(listOf(150, 210, 180, 240, 170, 90, 30)).forEach { (d, m) ->
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.fillMaxWidth().height((m / 3).dp).clip(MaterialTheme.shapes.extraSmall).background(ink.primary))
                Text(dateText(context, d, "EEEEE"), Modifier.padding(top = 4.dp), style = MaterialTheme.typography.labelSmall, color = ink.muted)
            }
        }
    }
}

@Composable fun TasksSample(today: String) {
    val context = LocalContext.current
    SampleRow(stringResource(R.string.w_firstUse_tasks_report), dateText(context, addDays(today, 1), "dMMM") + " · " + clock(context, 540), done = false); Rule()
    SampleRow(stringResource(R.string.w_firstUse_tasks_call), duration(context, 15), done = false); Rule()
    SampleRow(stringResource(R.string.w_firstUse_tasks_shop), dateText(context, addDays(today, 3), "dMMM"), done = false); Rule()
    SampleRow(stringResource(R.string.w_firstUse_tasks_book), done = true)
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

@Composable fun TemplateSample(day: JsonObject) {
    val context = LocalContext.current
    Figure(null, day.str("name").orEmpty())
    day.rows("blocks").forEach { b ->
        val deep = b.str("kind") == "deep"
        Row(Modifier.fillMaxWidth().padding(bottom = 4.dp).heightIn(min = ((b.end - b.start) / 2).dp).clip(MaterialTheme.shapes.extraSmall).background(if (deep) ink.raised else Color.Transparent)
            .border(1.dp, if (deep) ink.raised else ink.border, MaterialTheme.shapes.extraSmall).padding(horizontal = 10.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Small(clock(context, b.start)); Text(b.str("label").orEmpty(), style = MaterialTheme.typography.titleSmall)
        }
    }
}

@Composable fun BoardSample() = Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    listOf(
        R.string.w_firstUse_boards_lists_0_name to listOf(R.string.w_firstUse_boards_lists_0_cards_0, R.string.w_firstUse_boards_lists_0_cards_1),
        R.string.w_firstUse_boards_lists_1_name to listOf(R.string.w_firstUse_boards_lists_1_cards_0),
        R.string.w_firstUse_boards_lists_2_name to listOf(R.string.w_firstUse_boards_lists_2_cards_0, R.string.w_firstUse_boards_lists_2_cards_1),
    ).forEach { (name, cards) ->
        Column(Modifier.weight(1f).clip(MaterialTheme.shapes.extraSmall).background(ink.raised).padding(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(name), Modifier.padding(2.dp), style = MaterialTheme.typography.labelMedium)
            cards.forEach { Text(stringResource(it), Modifier.fillMaxWidth().clip(MaterialTheme.shapes.extraSmall).background(ink.surface).padding(8.dp), style = MaterialTheme.typography.bodySmall) }
        }
    }
}
