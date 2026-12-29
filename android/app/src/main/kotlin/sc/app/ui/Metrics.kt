package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.Instant
import java.time.ZoneId

private const val FOCUS = "__focus"

@Composable fun Metrics(ui: Ui) {
    val context = LocalContext.current
    val today = ui.today
    NeedDays(ui, addDays(today, -98), today)
    val focusDef = obj("id" to FOCUS, "name" to stringResource(R.string.w_focusMetric), "kind" to "number", "unit" to stringResource(R.string.unit_h))
    val defs = ui.settings.rows("metrics").filter { !it.flag("archived") } + focusDef
    var chosen by rememberSaveable { mutableStateOf(defs[0].id) }
    var quarter by rememberSaveable { mutableStateOf(false) }
    var editing by rememberSaveable { mutableStateOf(false) }
    val m = defs.find { it.id == chosen } ?: defs[0]
    val check = m.str("kind") == "check"
    val unit = m.str("unit").orEmpty()
    val target = m.num("target")
    fun value(d: String): Double? = ui.planner.doc("day:$d").let { day ->
        if (m.id == FOCUS) focusMinutes(day).takeIf { it > 0 }?.let { it / 60.0 } else if (check) day?.child("metrics")?.bool(m.id)?.let { if (it) 1.0 else 0.0 } else day?.child("metrics")?.num(m.id)
    }
    fun f(v: Double) = "${java.text.NumberFormat.getInstance(locale(context)).apply { maximumFractionDigits = 1; roundingMode = java.math.RoundingMode.HALF_UP }.format(v)} $unit".trim()
    val week = weekDays(ui.thisWeek, ui.weekStart).filter { it <= today }
    val last = weekDays(addWeeks(ui.thisWeek, -1), ui.weekStart).take(week.size)
    class Sum(days: List<String>) { val v = days.mapNotNull(::value); val sum = v.sum(); val n = v.size; val hit = target?.let { t -> v.count { if (m.str("direction") == "avoid") it <= t else it >= t } } }
    val now = Sum(week)
    val before = Sum(last)
    val streak = generateSequence(if (closed(ui.planner.doc("day:$today"))) today else addDays(today, -1)) { addDays(it, -1) }.takeWhile { closed(ui.planner.doc("day:$it")) }.count()
    val weeks = (if (quarter) quarterWeeks(quarterOf(today)).filter { it <= ui.thisWeek } else (7 downTo 0).map { addWeeks(ui.thisWeek, -it) }).ifEmpty { listOf(ui.thisWeek) }
    if (quarter) NeedDays(ui, weekDays(weeks.first(), ui.weekStart)[0], today)
    val finding = if (check) stringResource(R.string.w_checkFinding, m.str("name").orEmpty(), now.v.count { it == 1.0 }, week.size) else "${stringResource(R.string.w_thisWeekKpi)}: ${f(now.sum)}"
    Screen(ui, stringResource(R.string.w_metricsTitle), finding, actions = { Tool(Icons.Pencil, stringResource(R.string.w_editMetrics), { editing = true }) }) {
        ChipRow(Modifier.padding(bottom = 12.dp)) { defs.forEach { d -> Choice(d.str("name").orEmpty(), d.id == m.id) { chosen = d.id } } }
        if (m.id != FOCUS) Card { MetricRow(ui, m, today, stringResource(R.string.w_logToday)) }
        Card {
            @Composable fun versus(a: Double, b: Double): String = if (before.n == 0) "" else (a - b).let { d -> if (kotlin.math.abs(d) < .05) stringResource(R.string.w_sameAsLastWeek) else stringResource(R.string.w_vsLastWeek, (if (d > 0) "+" else "−") + f(kotlin.math.abs(d))) }
            Facts((if (check) "${now.v.count { it == 1.0 }}/${week.size}" else f(now.sum)) to stringResource(if (check) R.string.w_daysThisWeek else R.string.w_thisWeekKpi), (if (now.n == 0 || check) now.n.toString() else f(now.sum / now.n)) to stringResource(if (check) R.string.w_daysLogged else R.string.w_dailyAverage), hue = true)
            Small(versus(now.sum, before.sum), Modifier.padding(top = 4.dp))
            Spacer(Modifier.height(14.dp))
            Facts((now.hit?.let { "$it/${now.n}" } ?: "—") to stringResource(R.string.w_daysOnTarget), streak.toString() to stringResource(R.string.w_streak))
        }
        Card(title = m.str("name").orEmpty()) {
            Segments(listOf(false to stringResource(R.string.w_eightWeeks), true to stringResource(R.string.w_thisQuarter)), quarter, { quarter = it }, Modifier.padding(bottom = 14.dp))
            if (check) weeks.forEach { w ->
                val ds = weekDays(w, ui.weekStart)
                Row(Modifier.padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    Small(stringResource(R.string.w_wk, weekNumber(w)), Modifier.width(48.dp))
                    ds.forEach { d -> val v = if (d > today) null else value(d); Box(Modifier.weight(1f).padding(2.dp).height(22.dp).clip(MaterialTheme.shapes.extraSmall).background(if (v == 1.0) (if (w == ui.thisWeek) ink.hue else ink.primary) else if (d > today) ink.rule else ink.raised)) }
                    Small("${ds.count { value(it) == 1.0 }}/7", Modifier.width(36.dp).padding(start = 8.dp))
                }
            } else {
                // by day while it stays readable: the last four weeks; the weeks before stand below in the table
                val days = weeks.takeLast(4).flatMap { weekDays(it, ui.weekStart) }
                val old = ink.control
                Bars(days.mapIndexed { i, d -> if (i % 7 == 0) dateText(context, d, "dMMM") else "" }, listOf(days.map { (value(it) ?: 0.0).toFloat() } to (if (weeks.size > 0) ink.hue else old)), unit, height = 150.dp, goal = target?.toFloat(), spoken = days.map { dateText(context, it, "dMMMM") }) { ui.go("day/${days[it]}") }
            }
        }
        if (!check) Card(title = stringResource(R.string.w_byWeekday)) {
            val means = weekDays(ui.thisWeek, ui.weekStart).map { d -> d to weeks.flatMap { weekDays(it, ui.weekStart) }.filter { it <= today && weekdayOf(it) == weekdayOf(d) }.mapNotNull(::value).let { if (it.isEmpty()) 0.0 else it.average() } }
            val top = means.maxOf { it.second }
            means.forEach { (d, v) -> Meter(dateText(context, d, "EEEE"), if (v == 0.0) "—" else f(v), (v / maxOf(top, .01)).toFloat(), if (v == top && v > 0) ink.hue else ink.primary) }
        }
        FocusHours(ui)
        Subjects(ui, weeks)
        PlanReality(ui, weeks)
        Card(title = stringResource(R.string.w_byWeek)) {
            weeks.reversed().forEachIndexed { i, w ->
                if (i > 0) Rule()
                val s = Sum(weekDays(w, ui.weekStart).filter { it <= today })
                Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { ui.go("week/$w") }.padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Text(stringResource(R.string.w_weekN, weekNumber(w)), style = MaterialTheme.typography.titleSmall, color = if (w == ui.thisWeek) ink.hue else ink.text); Small("${stringResource(R.string.w_shutdownsCol)} ${weekDays(w, ui.weekStart).count { closed(ui.planner.doc("day:$it")) }}/7") }
                    Column(horizontalAlignment = Alignment.End) { Text(if (s.n == 0) "—" else if (check) "${s.sum.toInt()}/${s.n}" else f(s.sum), style = MaterialTheme.typography.titleSmall); if (s.hit != null && s.n > 0) Small("${stringResource(R.string.w_onTargetCol)} ${s.hit}/${s.n}") }
                }
            }
        }
    }
    if (editing) MetricsEditor(ui) { editing = false }
}

/** One metric of a day, entered in place. */
@Composable fun MetricRow(ui: Ui, m: JsonObject, date: String, title: String = m.str("name").orEmpty()) {
    val context = LocalContext.current
    val day = ui.planner.doc("day:$date")
    val target = m.num("target")
    val unit = m.str("unit").orEmpty()
    val goal = target?.let { stringResource(R.string.w_target, "${amount(context, it)} $unit".trim()) }
    if (m.str("kind") == "check") return TickRow(title, day?.child("metrics")?.bool(m.id) == true, { ui.repo.editDay(date) { d -> setMetric(d, m.id, d.child("metrics")?.bool(m.id) != true) } }, picks = true)
    val value = day?.child("metrics")?.num(m.id)
    // half steps suit hours and one to five, whole ones everything else
    val step = if (unit.lowercase() in setOf("h", "sa") || (target ?: 0.0) in .01..3.0) .5 else if ((target ?: 0.0) >= 1000) 500.0 else 1.0
    var typing by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).clickable { typing = true }) { Text(title, style = MaterialTheme.typography.bodyLarge); if (goal != null) Small(goal); if (target != null && target > 0) Bar(((value ?: 0.0) / target).toFloat(), Modifier.padding(top = 6.dp, end = 14.dp), height = 4.dp) }
        Stepper("", if (value == null) "–" else "${amount(context, value)} $unit".trim(), { ui.repo.editDay(date) { setMetric(it, m.id, ((value ?: 0.0) - step).takeIf { v -> v >= 0 }) } }, { ui.repo.editDay(date) { setMetric(it, m.id, (value ?: 0.0) + step) } })
    }
    if (typing) Sheet({ typing = false }, m.str("name").orEmpty()) {
        var text by remember { mutableStateOf(value?.let { if (it % 1 == 0.0) it.toLong().toString() else it.toString() }.orEmpty()) }
        fun save() { val v = text.trim().replace(',', '.'); if (v.isEmpty()) ui.repo.editDay(date) { setMetric(it, m.id, null) } else v.toDoubleOrNull()?.takeIf { it >= 0 }?.let { x -> ui.repo.editDay(date) { setMetric(it, m.id, x) } }; typing = false }
        Field(text, { text = it }, unit.ifEmpty { m.str("name").orEmpty() }, onDone = ::save, type = KeyboardType.Decimal)
        Primary(stringResource(R.string.save), ::save, Modifier.fillMaxWidth())
    }
}

/** At which hours the timer ran, over the last four weeks; quiet until there is enough to say. */
@Composable private fun FocusHours(ui: Ui) {
    val context = LocalContext.current
    val hours = remember(ui.planner.docs) {
        val out = DoubleArray(24)
        var n = 0
        for (i in 0..27) for (s in ui.planner.doc("day:${addDays(ui.today, -i)}")?.child("focus")?.rows("sessions").orEmpty()) {
            if (s.str("source") == "manual") continue
            val a = millis(s.str("start")) ?: continue
            val z = millis(s.str("end")) ?: continue
            n++
            var t = a
            while (t < z) { val at = Instant.ofEpochMilli(t).atZone(ZoneId.systemDefault()); val next = minOf(z, at.plusHours(1).withMinute(0).withSecond(0).withNano(0).toInstant().toEpochMilli()); out[at.hour] += (next - t) / 60_000.0; t = maxOf(next, t + 1) }
        }
        if (n < 10) null else out
    } ?: return
    val first = hours.indexOfFirst { it > 0 }
    val last = hours.indexOfLast { it > 0 }
    if (first < 0) return
    val peak = (0..22).maxBy { hours[it] + hours[it + 1] }
    Card(title = stringResource(R.string.w_focusByHour)) {
        Muted(stringResource(R.string.w_focusPeakWindow, clock(context, peak * 60), clock(context, peak * 60 + 120)), Modifier.padding(bottom = 12.dp))
        Bars((first..last).map { it.toString() }, listOf((first..last).map { (hours[it] / 60).toFloat() } to ink.hue), stringResource(R.string.unit_h), height = 100.dp)
        Small(stringResource(R.string.w_focusByHourNote), Modifier.padding(top = 6.dp))
    }
}

/** Planned and focused time by what blocks are about. */
@Composable private fun Subjects(ui: Ui, weeks: List<String>) {
    val context = LocalContext.current
    val planned = HashMap<String, Int>()
    val focused = HashMap<String, Int>()
    for (d in weeks.flatMap { weekDays(it, ui.weekStart) }) {
        if (d > ui.today) continue
        val day = ui.planner.doc("day:$d") ?: continue
        effectivePlan(day).forEach { b -> b.str("subject")?.trim()?.ifEmpty { null }?.let { planned[it] = (planned[it] ?: 0) + b.end - b.start } }
        day.child("focus")?.rows("sessions").orEmpty().forEach { s -> s.str("subject")?.trim()?.ifEmpty { null }?.let { focused[it] = (focused[it] ?: 0) + (s.int("minutes") ?: 0) } }
    }
    Card(title = stringResource(R.string.w_bySubject)) {
        if (planned.isEmpty()) return@Card Muted(stringResource(R.string.w_noSubjects))
        val top = planned.maxOf { it.value }
        planned.toList().sortedByDescending { it.second }.take(8).forEach { (n, m) -> Meter(n, duration(context, m) + (focused[n]?.let { " · ${stringResource(R.string.w_focusedLbl)} ${duration(context, it)}" } ?: ""), m / top.toFloat(), ink.primary) }
    }
}

/** How plans held up over these weeks, in a few sentences, and how task estimates compare with the time tasks took. */
@Composable private fun PlanReality(ui: Ui, weeks: List<String>) {
    val context = LocalContext.current
    NeedDays(ui, addDays(ui.today, -89), ui.today)
    val lines = remember(ui.planner.docs, weeks) {
        val i = insights(weeks.flatMap { weekDays(it, ui.weekStart) }.mapNotNull { ui.planner.doc("day:$it") })
        fun share(p: Pair<Int, Int>) = Math.round(p.first * 100f / maxOf(1, p.second))
        if (i.days < 3) emptyList() else listOfNotNull(
            if (i.revised == 0) context.getString(R.string.w_neverRevised, i.days) else context.getString(R.string.w_revisedDays, i.revised, i.days) + i.breaks?.let { (a, z) -> context.getString(R.string.w_breakWindow, clock(context, a), clock(context, z)) }.orEmpty() + ".",
            *i.overruns.take(3).map { context.getString(R.string.w_overrun, it.name, Math.round((it.ratio - 1) * 100), it.count) }.toTypedArray(),
            // the two halves of the day, only when they differ enough to mean something
            if (i.morning.second >= 3 && i.afternoon.second >= 3 && kotlin.math.abs(share(i.morning) - share(i.afternoon)) >= 10) context.getString(R.string.w_halves, share(i.morning), share(i.afternoon)) else null,
            if (i.deepPlanned >= 60) context.getString(R.string.w_deepDone, share(i.deepDone to i.deepPlanned), duration(context, i.deepDone), duration(context, i.deepPlanned)) else null,
        )
    }
    val tags = remember(ui.planner.docs) { calibratedTags(ui.planner.inbox.rows("items"), (0..89).map { addDays(ui.today, -it) }.mapNotNull { d -> ui.planner.doc("day:$d")?.let { d to it } }, ui.today) }
    Card(title = stringResource(R.string.w_planReal)) {
        if (lines.isEmpty() && tags.isEmpty()) Muted(stringResource(R.string.w_planRealEmpty))
        lines.forEach { Text(it, Modifier.padding(vertical = 6.dp)) }
        if (tags.isNotEmpty()) {
            Small(stringResource(R.string.w_estimateCalibration), Modifier.padding(top = 10.dp))
            tags.forEach { Line("@${it.tag}", stringResource(R.string.w_estimateRatio), "${amount(context, Math.round(it.ratio * 10) / 10.0)}× · ${it.count}") }
        }
    }
}

/** The metrics a day has: their names, units and goals. */
@Composable fun MetricsEditor(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    val all = ui.settings.rows("metrics")
    var open by remember { mutableStateOf<JsonObject?>(null) }
    Sheet(onClose, stringResource(R.string.w_editMetrics)) {
        Column {
            all.filter { !it.flag("archived") }.forEach { m -> Line(m.str("name").orEmpty(), if (m.str("kind") == "check") stringResource(R.string.w_yesNo) else m.num("target")?.let { stringResource(R.string.w_target, "${amount(context, it)} ${m.str("unit").orEmpty()}".trim()) } ?: m.str("unit"), onClick = { open = m }) }
            Line(stringResource(R.string.w_addMetric), icon = Icons.Plus, onClick = { open = obj("id" to uid(), "name" to "", "kind" to "number", "unit" to "", "target" to JsonNull) }, end = {})
        }
        val have = all.map { it.str("name") }
        val ideas = listOf(Triple(R.string.w_metricSuggestions_sleep_name, R.string.w_metricSuggestions_sleep_unit, 8), Triple(R.string.w_metricSuggestions_energy_name, R.string.w_metricSuggestions_energy_unit, null), Triple(R.string.w_metricSuggestions_mood_name, R.string.w_metricSuggestions_mood_unit, null), Triple(R.string.w_metricSuggestions_water_name, R.string.w_metricSuggestions_water_unit, 8), Triple(R.string.w_metricSuggestions_steps_name, R.string.w_metricSuggestions_steps_unit, 8000)).filter { context.getString(it.first) !in have }
        if (ideas.isNotEmpty()) Column { Small(stringResource(R.string.w_metricSuggestTitle), Modifier.padding(bottom = 4.dp)); Choices { ideas.forEach { (n, u, t) -> Choice(stringResource(n), false) { ui.saveSettings("metrics" to all + obj("id" to uid(), "name" to context.getString(n), "kind" to "number", "unit" to context.getString(u), "target" to (t ?: JsonNull))) } } } }
    }
    open?.let { first ->
        val known = all.any { it.id == first.id }
        var m by remember(first.id) { mutableStateOf(first) }
        var target by remember(first.id) { mutableStateOf(first.num("target")?.let { if (it % 1 == 0.0) it.toLong().toString() else it.toString() }.orEmpty()) }
        val number = m.str("kind") != "check"
        Sheet({ open = null }, first.str("name").orEmpty().ifEmpty { stringResource(R.string.w_addMetric) }) {
            Field(m.str("name").orEmpty(), { m = m.with("name" to it) }, stringResource(R.string.w_habitName))
            Segments(listOf("number" to stringResource(R.string.w_habitA_amount), "check" to stringResource(R.string.w_yesNo)), m.str("kind") ?: "number", { m = m.with("kind" to it) })
            if (number) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Field(target, { target = it }, stringResource(R.string.w_habitA_target), Modifier.weight(1f), type = KeyboardType.Decimal)
                Field(m.str("unit").orEmpty(), { m = m.with("unit" to it) }, stringResource(R.string.w_habitA_unit), Modifier.weight(1f))
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (known) Quiet(stringResource(R.string.delete), { open = null; ui.saveSettings("metrics" to all.filter { it.id != first.id }); ui.undo(context.getString(R.string.deleted, first.str("name"))) { ui.saveSettings("metrics" to all) } }, color = ink.negative)
                Spacer(Modifier.weight(1f))
                Primary(stringResource(R.string.save), {
                    val x = m.with("name" to m.str("name")!!.trim(), "target" to if (number) (target.trim().replace(',', '.').toDoubleOrNull() ?: JsonNull) else JsonNull)
                    ui.repo.edit("settings") { s -> val l = s.rows("metrics").ifEmpty { all }; s.with("metrics" to if (known) l.change(x.id) { changeHabitRule(it, x, ui.today) } else l + x) }
                    open = null
                }, enabled = !m.str("name").isNullOrBlank())
            }
        }
    }
}
