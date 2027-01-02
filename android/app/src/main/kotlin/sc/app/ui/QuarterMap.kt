package sc.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

// The quarter's goals against its weeks, the dates to plan around, and the look at the goals on their day
// (client/src/screens/quarter; the rules are in core Plans.kt).

fun markDates(context: Context, m: Mark): String = dateText(context, m.from, "dMMM") + if (m.to == m.from) "" else " – " + dateText(context, m.to, "dMMM")

/** Where each goal had work and how much of it is done. A tap on a goal lists the work. */
@Composable fun GoalMap(ui: Ui, key: String, goals: List<JsonObject>, shown: List<String>, own: List<String>, docs: List<Pair<String, Doc>>) {
    val context = LocalContext.current
    var open by rememberSaveable(key) { mutableStateOf<String?>(null) }
    @Composable fun Cells(height: Dp, cell: @Composable (String) -> Unit) = Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        shown.forEach { w -> Box(Modifier.weight(1f).height(height).alpha(if (w in own || w == ui.thisWeek) 1f else .55f), contentAlignment = Alignment.Center) { cell(w) } }
    }
    Box(Modifier.clearAndSetSemantics {}) {
        // fourteen numbers share a phone's width: they shrink to fit when the text is large
        Cells(with(LocalDensity.current) { 18.sp.toDp() }) { w ->
            BasicText(weekNumber(w).toString(), maxLines = 1, softWrap = false, style = MaterialTheme.typography.labelSmall.copy(color = if (w == ui.thisWeek) ink.hue else ink.muted), autoSize = TextAutoSize.StepBased(6.sp, 11.sp, .5.sp))
        }
    }
    goals.forEachIndexed { i, g ->
        if (i > 0) Rule()
        val work = goalWork(key, g.id, docs, ui.weekStart)
        val gap = goalGap(g.flag("done"), work, own, ui.thisWeek)
        val note = when (gap?.first) {
            Gap.Unplanned -> stringResource(R.string.w_quarterMap_unplanned)
            Gap.MonthOnly -> stringResource(R.string.w_quarterMap_monthOnly)
            Gap.Idle -> stringResource(R.string.w_quarterMap_idle, gap.second)
            null -> if (work.linked.isEmpty()) "" else stringResource(R.string.w_quarterMap_linked, work.done, work.linked.size)
        }
        val inWeeks = pluralStringResource(R.plurals.w_quarterMap_inWeeks, work.weeks.size, work.weeks.size)
        Column(Modifier.fillMaxWidth().clickable(role = Role.Button) { open = if (open == g.id) null else g.id }.semantics { stateDescription = inWeeks }.padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(g.str("text").orEmpty(), style = MaterialTheme.typography.bodyLarge, color = if (g.flag("done")) ink.muted else ink.text, textDecoration = if (g.flag("done")) TextDecoration.LineThrough else null)
                    if (note.isNotEmpty()) Small(note, color = if (gap != null) ink.text else ink.muted)
                }
                Icon(if (open == g.id) Icons.Up else Icons.Down, null, Modifier.size(18.dp), tint = ink.muted)
            }
            Cells(22.dp) { w -> WeekCell(work.weeks[w]?.let { l -> l.count { it.second.flag("done") } / l.size.toFloat() }) }
        }
        if (open == g.id) Column(Modifier.padding(bottom = 8.dp)) {
            if (work.weeks.isEmpty()) Muted(stringResource(R.string.w_quarterMap_none), Modifier.padding(bottom = 6.dp))
            (work.months + work.weeks.flatMap { (w, l) -> l.map { "week:$w" to it.second } }).forEach { (k, x) ->
                Line((if (x.flag("done")) "✓ " else "") + x.str("text").orEmpty(), whereOf(context, k), onClick = { ui.go(k.replace(':', '/')) })
            }
        }
    }
    FlowRow(Modifier.padding(top = 10.dp).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        listOf(0f to R.string.w_quarterMap_legend_planned, .5f to R.string.w_quarterMap_legend_part, 1f to R.string.w_quarterMap_legend_done).forEach { (f, n) ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) { Box(Modifier.size(12.dp)) { WeekCell(f) }; Small(stringResource(n)) }
        }
    }
}

/** A week of a goal: empty without work, outlined with it, and filled from the foot by what is done. */
@Composable private fun WeekCell(done: Float?) {
    val shape = RoundedCornerShape(3.dp)
    Box(Modifier.fillMaxSize().clip(shape).then(if (done == null) Modifier.background(ink.raised) else Modifier.border(1.5.dp, ink.hue, shape)), contentAlignment = Alignment.BottomCenter) {
        if (done != null && done > 0) Box(Modifier.fillMaxWidth().fillMaxHeight(done).background(ink.hue))
    }
}

@Composable fun QuarterDates(ui: Ui, marks: List<Mark>) {
    if (marks.isEmpty()) return
    val context = LocalContext.current
    Text(stringResource(R.string.w_quarterDates), Modifier.padding(top = 16.dp, bottom = 2.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall)
    marks.forEach { m -> Line(m.text, markDates(context, m), onClick = { ui.go("day/${m.from}") }) }
}

/** A goal no plan holds yet, and one press that puts it into the month. */
@Composable fun Unplanned(ui: Ui, key: String, goal: JsonObject) {
    val context = LocalContext.current
    val target = belowKey(key, ui.today, ui.weekStart) ?: return
    FlowRow(itemVerticalAlignment = Alignment.CenterVertically) {
        Small(stringResource(R.string.w_quarterMap_unplanned), Modifier.padding(end = 4.dp))
        Quiet(stringResource(R.string.w_linkAddTo, whereOf(context, target)), {
            ui.repo.edit(target) { d -> if (planRows(target, d).any { serves(it, key, goal.id) }) d else addServing(d, target, key, goal) }
            ui.say(context.getString(R.string.moved_to, goal.str("text"), whereOf(context, target)))
        })
    }
}

/** On the day chosen for it: keep, reword or drop each open goal. Nothing changes before it is saved. */
@Composable fun ReviewSheet(ui: Ui, id: String, goals: List<JsonObject>, onClose: () -> Unit) {
    val context = LocalContext.current
    val key = "quarter:$id"
    val choices = remember { mutableStateMapOf<String, String>() }
    val texts = remember { mutableStateMapOf<String, String>() }
    Sheet(onClose, "${stringResource(R.string.w_quarterCheck_dialog)} · ${quarterName(context, id)}") {
        Muted(stringResource(R.string.w_quarterCheck_help))
        goals.forEach { g ->
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(g.str("text").orEmpty(), style = MaterialTheme.typography.titleSmall)
                Segments(listOf("keep" to stringResource(R.string.w_year_keep), "change" to stringResource(R.string.w_year_changeGoal), "drop" to stringResource(R.string.w_year_drop)), choices[g.id] ?: "keep", { choices[g.id] = it })
                if (choices[g.id] == "change") Field(texts[g.id] ?: g.str("text").orEmpty(), { texts[g.id] = it }, stringResource(R.string.w_year_changeGoal))
            }
        }
        Primary(stringResource(R.string.w_quarterCheck_save), {
            val was = ui.doc(key)
            val chosen = choices.toMap()
            val words = texts.toMap()
            ui.repo.edit(key) { reviewGoals(it, chosen, words, ui.today) }
            ui.undo(context.getString(R.string.w_quarterCheck_saved)) { ui.repo.edit(key) { undoReview(it, was, chosen, words) } }
            onClose()
        }, Modifier.fillMaxWidth())
    }
}
