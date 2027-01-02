package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

// ---- the month ----

@Composable fun Month(ui: Ui, id: String) {
    val context = LocalContext.current
    val key = "month:$id"
    val weeks = monthWeeks(id, ui.weekStart)
    val from = weekStart(weeks.first(), ui.weekStart)
    val to = addDays(weekStart(weeks.last(), ui.weekStart), 6)
    val q = quarterOf("$id-01")
    LaunchedEffect(id) { ui.repo.need(key); ui.repo.need("month:${addMonths(id, -1)}"); ui.repo.need("quarter:$q"); ui.repo.need("week:${weeks.first()}", "week:${weeks.last()}") }
    NeedDays(ui, from, to)
    val month = ui.doc(key)
    val goals = month.rows("goals")
    val days = monthDays(id).mapNotNull { ui.planner.doc("day:$it") }
    val deep = days.sumOf { d -> d.child("metrics")?.num("deep")?.let { (it * 60).toInt() } ?: minutesOfKind(d, "deep") }
    val below = weeks.map { "week:$it" to ui.doc("week:$it") }
    val under = below + weeks.flatMap { weekDays(it, ui.weekStart) }.mapNotNull { d -> ui.planner.doc("day:$d")?.let { "day:$d" to it } }
    var picking by rememberSaveable { mutableStateOf(false) }
    var range by remember { mutableStateOf<Pair<String, String>?>(null) }
    var off by remember { mutableStateOf<Pair<String, String>?>(null) }
    var exam by remember { mutableStateOf<JsonObject?>(null) }
    fun go(n: Int) = ui.swap("month/${addMonths(id, n)}")
    val now = monthOf(ui.today)

    Screen(ui, dateText(context, "$id-01", "LLLLy").replaceFirstChar { it.titlecase(locale(context)) }, pluralStringResource(R.plurals.w_monthFinding, days.count { closed(it) }, goals.count { it.flag("done") }, goals.size, days.count { closed(it) }, duration(context, deep)).let { if (goals.isEmpty()) it.substringAfter(" · ") else it }, bones = Bones.Grid, needs = "day:$from|day:$to", actions = {
        ViewMenu(ui, "month", if (id == now) ui.today else "$id-01")
        Stepper2(stringResource(R.string.w_prevMonth), stringResource(R.string.w_nextMonth), { go(-1) }, { go(1) })
    }, swipe = { go(-1) } to { go(1) }) {
        ChipRow(Modifier.padding(bottom = 12.dp)) {
            if (id != now) Secondary(stringResource(R.string.w_thisMonth), { ui.swap("month/$now") })
            Secondary(quarterName(context, q), { ui.go("quarter/$q") })
            if (ui.on("exams")) Secondary(stringResource(R.string.w_examPlan), { exam = newExam(ui) })
            Secondary(stringResource(if (picking) R.string.cancel else R.string.w_dayOff_select), { picking = !picking; range = null })
        }
        Card(padding = 10.dp) {
            Dense { Column {
            Row(Modifier.fillMaxWidth().padding(bottom = 4.dp)) { weekDays(weeks[0], ui.weekStart).forEach { Text(dateText(context, it, "EEEEE"), Modifier.weight(1f), textAlign = TextAlign.Center, color = ink.muted, style = MaterialTheme.typography.labelSmall) } }
            val habits = ui.settings.rows("metrics").filter { it.str("kind") == "check" && !it.flag("archived") }
            weeks.forEach { w ->
                Row(Modifier.fillMaxWidth()) {
                    weekDays(w, ui.weekStart).forEach { d ->
                        val doc = ui.planner.doc("day:$d")
                        val said = month.rows("dates").filter { it.str("date") == d }.map { it.str("text").orEmpty() } +
                            (if (ui.on("inbox")) ui.planner.inbox.rows("items").filter { it.str("due") == d && isActive(it) && it.child("repeat")?.str("unit") !in setOf("day", "week") }.map { it.str("text").orEmpty() } else emptyList())
                        val off2 = daysOff(ui.settings, d).isNotEmpty()
                        val done = habits.count { doc?.child("metrics")?.bool(it.id) == true }
                        val chosen = range?.let { d in it.first..it.second } == true
                        val words = (listOf(dateText(context, d, "EEEEdMMMM")) + said + listOfNotNull(if (closed(doc)) stringResource(R.string.w_legendShutdown) else null, if (off2) stringResource(R.string.w_dayOff_title) else null)).joinToString(", ")
                        val background = when {
                            chosen -> ink.control
                            d == ui.today -> ink.raised
                            weekdayOf(d) >= 5 -> ink.text.copy(alpha = .06f)
                            else -> Color.Transparent
                        }
                        Column(Modifier.weight(1f).aspectRatio(.82f).padding(1.5.dp).clip(MaterialTheme.shapes.small).background(background)
                            .clickable(role = Role.Button) {
                                if (!picking) ui.go("day/$d") else { val a = range; if (a == null) range = d to d else { off = minOf(a.first, d) to maxOf(a.first, d); range = off } }
                            }.semantics(mergeDescendants = true) { contentDescription = words }.padding(top = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(d.takeLast(2).toInt().toString(), style = MaterialTheme.typography.labelLarge, color = if (monthOf(d) != id) ink.control else if (d == ui.today) ink.hue else if (off2) ink.muted else ink.text, textDecoration = if (off2) TextDecoration.LineThrough else null)
                            doc?.child("metrics")?.num("deep")?.takeIf { it > 0 }?.let { Text(amount(context, it), style = MaterialTheme.typography.labelSmall, color = ink.muted, maxLines = 1) }
                            Spacer(Modifier.weight(1f))
                            Row(Modifier.padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
                                if (closed(doc)) Box(Modifier.size(6.dp).clip(CircleShape).background(ink.primary))
                                if (done > 0) Box(Modifier.width((4 + 10 * done / habits.size).dp).height(4.dp).clip(CircleShape).background(ink.control))
                                if (said.isNotEmpty()) Box(Modifier.size(6.dp).clip(CircleShape).background(ink.hue))
                            }
                        }
                    }
                }
            }
            } }
            FlowRow(Modifier.padding(start = 8.dp, top = 8.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                @Composable fun legend(color: Color, text: Int) = Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(6.dp).clip(CircleShape).background(color)); Small(stringResource(text), Modifier.padding(start = 5.dp)) }
                legend(ink.primary, R.string.w_legendShutdown); legend(ink.control, R.string.w_legendHabits); legend(ink.hue, R.string.w_legendDate)
            }
        }
        if (id >= now) CarryMonth(ui, id)
        Card(title = stringResource(R.string.w_mustDeliverMonth)) {
            Checklist(ui, goals, stringResource(R.string.w_addMonthGoal), { f -> ui.repo.edit(key) { it.with("goals" to f(it.rows("goals"))) } },
                line = { g -> Column { PartOf(ui, key, g); goalProgress(key, g.id, weeks, ui.thisWeek, under)?.let { Pace(it) }; g.str("ifThen")?.let { Small(it, Modifier.padding(bottom = 8.dp)) } } },
                extra = { g, change -> PartOfField(ui, key, g, change); BrokenDown(ui, key, g, below); GoalExtras(ui, g, goalProgress(key, g.id, weeks, ui.thisWeek, under), change) })
            FromPlans(ui, key, "goals")
        }
        PlanCards(ui, key, below)
        Dates(ui, id, month)
        if (ui.on("exams")) Exams(ui) { exam = it }
        if (ui.settings.child("views")?.child("month")?.bool("notes") != false) Card(title = stringResource(R.string.w_monthNotes)) { Notes(month.str("notes").orEmpty(), { t -> ui.repo.edit(key) { it.with("notes" to t) } }, stringResource(R.string.w_monthNotesPh)) }
        DaysOff(ui) { off = it }
    }
    off?.let { DayOffSheet(ui, it) { off = null; range = null; picking = false } }
    exam?.let { ExamSheet(ui, it) { exam = null } }
}

/** Dates kept with the month before the calendars took them over: still on it, and removable. */
@Composable private fun Dates(ui: Ui, id: String, month: Doc) {
    val context = LocalContext.current
    val key = "month:$id"
    val exams = ui.settings.rows("exams")
    val dates = month.rows("dates").filter { d -> exams.none { it.str("date") == d.str("date") && it.str("name") == d.str("text") } }.sortedBy { it.str("date") }
    if (dates.isEmpty()) return
    Card(title = stringResource(R.string.w_datesToRemember)) {
        dates.forEach { d ->
            Line(d.str("text").orEmpty(), dateText(context, d.str("date") ?: ui.today, "EEEdMMM"), onClick = { ui.go("day/${d.str("date")}") }, end = { Tool(Icons.Close, stringResource(R.string.remove_of, d.str("text").orEmpty()), {
                ui.repo.edit(key) { m -> m.with("dates" to m.rows("dates").filter { it.id != d.id }) }
                ui.undo(context.getString(R.string.deleted, d.str("text"))) { ui.repo.edit(key) { m -> m.with("dates" to m.rows("dates") + d) } }
            }, tint = ink.muted) })
        }
    }
}

/** What last month left open in its three lists, offered once. */
@Composable private fun CarryMonth(ui: Ui, id: String) {
    val context = LocalContext.current
    val from = addMonths(id, -1)
    val before = ui.planner.doc("month:$from")
    val left = leftOpen("month:$from", before).filter { (_, it) -> before?.child("carried")?.str(it.id) == null }
    if (left.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    var dropped by remember { mutableStateOf(setOf<String>()) }
    val name = dateText(context, "$from-01", "LLLL")
    Card(onClick = { open = true }) { Line(pluralStringResource(R.plurals.w_monthCarry_offer, left.size, name, left.size), end = { }) }
    if (open) Sheet({ open = false }, stringResource(R.string.w_monthCarry_title, name)) {
        Muted(stringResource(R.string.w_monthCarry_help, name))
        Column { left.forEach { (_, g) -> TickRow(g.str("text").orEmpty(), g.id !in dropped, { dropped = if (g.id in dropped) dropped - g.id else dropped + g.id }, picks = true) } }
        val n = left.size - dropped.size
        Primary(if (n > 0) pluralStringResource(R.plurals.w_monthCarry_confirm, n, n) else stringResource(R.string.w_monthCarry_leave), {
            val added = left.filter { (_, it) -> it.id !in dropped }.map { (list, it) -> list to carriedInto(it, aboveKeys("month:$id", ui.weekStart)) }
            val ids = added.map { it.second.id }.toSet()
            if (added.isNotEmpty()) ui.repo.edit("month:$id") { withItems("month:$id", it, added) }
            ui.repo.edit("month:$from") { markCarried(it, left.associate { (_, g) -> g.id to if (g.id in dropped) "left" else id }) }
            open = false
            ui.undo(if (n > 0) context.resources.getQuantityString(R.plurals.w_monthCarry_done, n, n) else context.getString(R.string.w_monthCarry_leftBehind)) {
                ui.repo.edit("month:$id") { m -> listOf("goals", "priorities", "todos").filter { m.rows(it).isNotEmpty() }.fold(m) { d, list -> d.with(list to d.rows(list).filter { it.id !in ids }) } }
                ui.repo.edit("month:$from") { markCarried(it, left.associate { (_, g) -> g.id to null }) }
            }
        }, Modifier.fillMaxWidth())
    }
}

/** Days without the weekly schedule: holidays, leave, exam weeks. */
@Composable fun DaysOff(ui: Ui, onAdd: (Pair<String, String>) -> Unit) {
    val context = LocalContext.current
    val all = ui.settings.rows("exceptions").filter { (it.str("to") ?: "") >= ui.today }.sortedBy { it.str("from") }
    Card(title = stringResource(R.string.w_dayOff_title), action = stringResource(R.string.add) to { onAdd(ui.today to ui.today) }) {
        if (all.isEmpty()) Muted(stringResource(R.string.no_days_off))
        all.forEach { e ->
            val a = e.str("from").orEmpty()
            val z = e.str("to").orEmpty()
            Line(e.str("label").orEmpty().ifEmpty { stringResource(R.string.w_dayOff_title) }, if (a == z) dateText(context, a, "EEEEdMMMM") else rangeText(context, a, z), end = { Tool(Icons.Close, stringResource(R.string.w_scheduleExceptions_remove), {
                ui.repo.edit("settings") { s -> s.with("exceptions" to s.rows("exceptions").filter { it.id != e.id }) }
                ui.undo(context.getString(R.string.deleted, e.str("label").orEmpty().ifEmpty { a })) { ui.repo.edit("settings") { s -> s.with("exceptions" to s.rows("exceptions") + e) } }
            }, tint = ink.muted) })
        }
    }
}
@Composable fun DayOffSheet(ui: Ui, days: Pair<String, String>, onClose: () -> Unit) {
    var from by remember { mutableStateOf(days.first) }
    var to by remember { mutableStateOf(days.second) }
    var name by remember { mutableStateOf("") }
    var only by remember { mutableStateOf<Set<String>?>(null) }
    val schedule = ui.settings.rows("schedule")
    Sheet(onClose, stringResource(R.string.w_dayOff_title)) {
        Field(name, { name = it }, stringResource(R.string.w_dayOff_name))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DateField(stringResource(R.string.w_scheduleExceptions_from), from, { if (it != null) { from = it; to = maxOf(to, it) } }, Modifier.weight(1f), clear = false)
            DateField(stringResource(R.string.w_scheduleExceptions_to), to, { if (it != null) to = maxOf(it, from) }, Modifier.weight(1f), clear = false)
        }
        if (schedule.isNotEmpty()) {
            Segments(listOf(true to stringResource(R.string.w_scheduleExceptions_all), false to stringResource(R.string.w_scheduleExceptions_selected)), only == null, { only = if (it) null else emptySet() })
            only?.let { chosen -> Column { schedule.forEach { r -> TickRow(r.str("label").orEmpty(), r.id in chosen, { only = if (r.id in chosen) chosen - r.id else chosen + r.id }, picks = true) } } }
        }
        Primary(stringResource(R.string.save), {
            ui.repo.edit("settings") { s -> s.with("exceptions" to s.rows("exceptions") + obj("id" to uid(), "from" to from, "to" to to, "label" to name.trim(), "applies" to (only?.toList() ?: "all"))) }
            onClose()
        }, Modifier.fillMaxWidth(), enabled = only?.isEmpty() != true)
    }
}

// ---- the quarter ----

private val SEASONS = listOf("light" to R.string.w_year_seasons_light, "normal" to R.string.w_year_seasons_normal, "heavy" to R.string.w_year_seasons_heavy, "rest" to R.string.w_year_seasons_rest)

@Composable fun Quarter(ui: Ui, id: String) {
    val context = LocalContext.current
    val key = "quarter:$id"
    val weeks = quarterWeeks(id)
    val (from, to) = quarterRange(id)
    val shown = shownQuarterWeeks(id, ui.weekStart)
    val first = weekStart(shown.first(), ui.weekStart)
    val last = addDays(weekStart(shown.last(), ui.weekStart), 6)
    val months = quarterMonths(id)
    LaunchedEffect(id) { ui.repo.need(key); ui.repo.need("year:${id.take(4)}"); ui.repo.need("quarter:${id.take(4).toInt() - 1}-Q1", "quarter:${id.take(4).toInt() - 1}-Q4"); ui.repo.need("month:${months[0]}", "month:${months[2]}"); ui.repo.need("week:${shown.first()}", "week:${shown.last()}") }
    NeedDays(ui, first, last)
    val q = ui.doc(key)
    val goals = q.rows("goals")
    val below = months.map { "month:$it" to ui.doc("month:$it") }
    val under = below + shown.map { "week:$it" to ui.doc("week:$it") } + generateSequence(first) { addDays(it, 1) }.takeWhile { it <= last }.mapNotNull { d -> ui.planner.doc("day:$d")?.let { "day:$d" to it } }
    val at = weeks.indexOf(ui.thisWeek)
    var checkin by remember { mutableStateOf(false) }
    var reviewing by remember { mutableStateOf(false) }
    var summary by rememberSaveable { mutableStateOf(false) }
    val named = goals.filter { !it.str("text").isNullOrBlank() && !it.flag("cancelled") }
    val asked = unsettled(q)
    val due = quarterDue(id, q, ui.today)
    val marks = marksIn(first, last, ui.settings, below.map { it.second }, stringResource(R.string.w_dayOff_title))
    fun go(n: Int) = ui.swap("quarter/${addQuarters(id, n)}")
    val now = quarterOf(ui.today)
    Screen(ui, stringResource(R.string.w_quarterTitle, id.takeLast(1), id.take(4)), listOfNotNull(rangeText(context, from, to), if (at >= 0) stringResource(R.string.w_weekOfN, at + 1, weeks.size) else null).joinToString(" · "), bones = Bones.Rows, needs = "day:$first|day:$last", actions = {
        Stepper2(stringResource(R.string.w_prevQuarter), stringResource(R.string.w_nextQuarter), { go(-1) }, { go(1) })
    }, swipe = { go(-1) } to { go(1) }) {
        ChipRow(Modifier.padding(bottom = 12.dp)) {
            if (id != now) Secondary(stringResource(R.string.w_thisQuarter), { ui.swap("quarter/$now") })
            Secondary("${stringResource(R.string.w_year_title)} ${id.take(4)}", { ui.go("year/${id.take(4)}") })
            if (due == null && asked.isNotEmpty() && q.child("checkin") == null && ui.today >= addDays(to, -30)) Secondary(stringResource(R.string.w_year_checkin), { checkin = true })
        }
        Card {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                months.forEach { m ->
                    val days = monthDays(m)
                    val gone = if (ui.today < days.first()) 0f else if (ui.today > days.last()) 1f else ui.today.takeLast(2).toInt() / days.size.toFloat()
                    Column(Modifier.weight(1f).clip(MaterialTheme.shapes.extraSmall).clickable(role = Role.Button) { ui.go("month/$m") }.padding(vertical = 6.dp)) { Text(dateText(context, "$m-01", "LLL"), Modifier.padding(bottom = 6.dp), style = MaterialTheme.typography.labelLarge); Bar(gone, color = ink.primary) }
                }
            }
            Small(if (ui.today < from) pluralStringResource(R.plurals.w_quarterStarts, daysBetween(ui.today, from), daysBetween(ui.today, from)) else if (ui.today <= to) pluralStringResource(R.plurals.w_quarterTime, daysBetween(ui.today, to), daysBetween(ui.today, to)) else "", Modifier.padding(top = 6.dp))
        }
        if (due != null) Card(title = stringResource(if (due == "end") R.string.w_quarterCheck_endTitle else R.string.w_quarterCheck_title)) {
            Muted(stringResource(if (due == "end") R.string.w_quarterCheck_endBody else R.string.w_quarterCheck_body), Modifier.padding(bottom = 12.dp))
            Secondary(stringResource(R.string.w_quarterCheck_start), { if (due == "end") checkin = true else reviewing = true })
        }
        if (id.endsWith("Q1")) CarryYear(ui, id.take(4), id)
        Card(title = stringResource(R.string.w_seasonFor), trailing = if (goals.isEmpty()) null else "${goals.count { it.flag("done") }}/${goals.size}") {
            if (goals.isEmpty()) Muted(stringResource(R.string.w_goalsMeta))
            Checklist(ui, goals, stringResource(R.string.w_addGoal), { f -> ui.repo.edit(key) { it.with("goals" to f(it.rows("goals"))) } },
                line = { g -> Column { PartOf(ui, key, g); val p = goalProgress(key, g.id, weeks, ui.thisWeek, under)
                    if (p != null) Pace(p) else if (ui.today <= to && !g.flag("done") && !g.str("text").isNullOrBlank()) Unplanned(ui, key, g)
                    g.str("ifThen")?.let { Small(it, Modifier.padding(bottom = 8.dp)) } } },
                extra = { g, change -> PartOfField(ui, key, g, change); BrokenDown(ui, key, g, below); GoalExtras(ui, g, goalProgress(key, g.id, weeks, ui.thisWeek, under), change) })
            FromPlans(ui, key, "goals")
        }
        PlanCards(ui, key, below)
        Card(title = stringResource(R.string.w_theWeeks)) {
            val byGoal = named.isNotEmpty() && ui.settings.child("views")?.child("quarter")?.str("weeks") != "table"
            if (named.isNotEmpty()) Segments(listOf(true to stringResource(R.string.w_quarterMap_views_goals), false to stringResource(R.string.w_quarterMap_views_table)), byGoal, { ui.saveView("quarter", "weeks" to if (it) "goals" else "table") }, Modifier.padding(bottom = 10.dp))
            if (byGoal) {
                GoalMap(ui, key, named, shown, weeks, under)
                QuarterDates(ui, marks)
            } else shown.forEachIndexed { i, w ->
                if (i > 0) Rule()
                val items = ui.doc("week:$w").rows("items")
                val ds = weekDays(w, ui.weekStart)
                Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { ui.go("week/$w") }.padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Text(stringResource(R.string.w_weekN, weekNumber(w)), style = MaterialTheme.typography.titleSmall, color = if (w == ui.thisWeek) ink.hue else if (w < ui.thisWeek || w !in weeks) ink.muted else ink.text)
                        val inside = ds.count { it in from..to }
                        Small("${dateText(context, ds[0], "dMMM")} – ${dateText(context, ds[6], "dMMM")}" + if (w in weeks) "" else " · " + pluralStringResource(R.plurals.w_quarterEdge, inside, inside))
                        marks.filter { it.to >= ds[0] && it.from <= ds[6] }.forEach { Small("${markDates(context, it)} ${it.text}", color = ink.text) }
                    }
                    if (items.isNotEmpty()) Text("${items.count { it.flag("done") }}/${items.size}", Modifier.padding(end = 14.dp), style = MaterialTheme.typography.labelLarge)
                    else if (w >= ui.thisWeek) Quiet(stringResource(R.string.w_year_plan), { ui.go("plan/$w") }, color = ink.muted)
                    if (w <= ui.thisWeek) Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) { ds.forEach { d -> Box(Modifier.size(6.dp).clip(CircleShape).background(if (closed(ui.planner.doc("day:$d"))) ink.primary else ink.raised)) } }
                }
            }
        }
        Card(title = stringResource(R.string.w_strategy)) { Notes(q.str("notes").orEmpty(), { t -> ui.repo.edit(key) { it.with("notes" to t) } }, stringResource(R.string.w_strategyPh)) }
        Card {
            Picker(stringResource(R.string.w_year_season), listOf<Pair<String?, String>>(null to stringResource(R.string.none)) + SEASONS.map { (k, n) -> k to stringResource(n) }, q.str("season"), { s -> ui.repo.edit(key) { it.with("season" to s) } })
            DateField(stringResource(R.string.w_year_reviewDate), q.str("nextReview") ?: to, { d -> ui.repo.edit(key) { it.with("nextReview" to d) } }, Modifier.padding(top = 10.dp), clear = q.str("nextReview") != null)
            val middle = "${months[1]}-15"
            if (middle > ui.today && q.str("nextReview") != middle) Quiet(stringResource(R.string.w_quarterMidpoint, dateText(context, middle, "dMMM")), { ui.repo.edit(key) { it.with("nextReview" to middle) } })
            q.str("reviewed")?.let { Small(stringResource(R.string.w_quarterReviewed, dateText(context, it, "dMMM")), Modifier.padding(top = 10.dp)) }
            q.child("checkin")?.str("at")?.let { Small(stringResource(R.string.w_year_checkinDone, dateText(context, it.take(10), "dMMMy")), Modifier.padding(top = 10.dp)) }
        }
        if (ui.today >= from) Card(title = stringResource(R.string.w_quarterSummary)) {
            Segments(listOf(false to stringResource(R.string.w_quarterByMonth), true to stringResource(R.string.w_quarterByWeekday)), summary, { summary = it }, Modifier.padding(bottom = 10.dp))
            val days = generateSequence(from) { addDays(it, 1) }.takeWhile { it <= minOf(to, ui.today) }.map { it to dayFocus(ui.planner.doc("day:$it"), ui.settings) }.toList()
            if (!summary) {
                val sums = months.map { m -> days.filter { monthOf(it.first) == m }.sumOf { it.second } }
                months.forEachIndexed { i, m -> Meter(dateText(context, "$m-01", "LLLL"), if (m > monthOf(ui.today)) "—" else duration(context, sums[i]), sums[i] / maxOf(1, sums.max()).toFloat()) { ui.go("month/$m") } }
            } else {
                val means = weekDays(ui.thisWeek, ui.weekStart).map { d -> days.filter { weekdayOf(it.first) == weekdayOf(d) }.let { l -> d to if (l.isEmpty()) 0.0 else l.sumOf { it.second }.toDouble() / l.size } }
                if (means.all { it.second == 0.0 }) Muted(stringResource(R.string.w_quarterNoFocus)) else Small(stringResource(R.string.w_quarterAverage))
                means.forEach { (d, m) -> Meter(dateText(context, d, "EEEE"), duration(context, m.toInt()), (m / maxOf(1.0, means.maxOf { it.second })).toFloat()) }
            }
        }
    }
    if (checkin) CheckinSheet(ui, id, asked) { checkin = false }
    if (reviewing) ReviewSheet(ui, id, named.filter { !it.flag("done") }) { reviewing = false }
}

/** At the end of a quarter: what happens to each goal. Nothing is added before it is confirmed. */
@Composable private fun CheckinSheet(ui: Ui, id: String, goals: List<JsonObject>, onClose: () -> Unit) {
    val context = LocalContext.current
    val choices = remember { mutableStateMapOf<String, String>() }
    val steps = remember { mutableStateMapOf<String, String>() }
    val next = addQuarters(id, 1)
    Sheet(onClose, "${stringResource(R.string.w_year_checkinTitle)} · ${quarterName(context, id)}") {
        Muted(stringResource(R.string.w_year_checkinHelp))
        goals.filter { !it.str("text").isNullOrBlank() }.forEach { g ->
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(g.str("text").orEmpty(), style = MaterialTheme.typography.titleSmall)
                Segments(listOf("keep" to stringResource(R.string.w_year_keep), "change" to stringResource(R.string.w_year_changeGoal), "drop" to stringResource(R.string.w_year_drop)), choices[g.id].orEmpty(), { choices[g.id] = it })
                if (choices[g.id] == "keep" || choices[g.id] == "change") Field(steps[g.id].orEmpty(), { steps[g.id] = it }, stringResource(R.string.w_year_nextStep))
            }
        }
        val n = choices.values.count { it != "drop" }
        Small(pluralStringResource(R.plurals.w_year_checkinCount, n, n, quarterName(context, next)))
        Primary(stringResource(R.string.w_year_confirm), {
            val added = checkinGoals(goals, choices, steps, next)
            if (added.isNotEmpty()) ui.repo.edit("quarter:$next") { it.with("goals" to it.rows("goals") + added) }
            ui.repo.edit("quarter:$id") { it.with("checkin" to obj("at" to ui.today, "choices" to JsonObject(choices.mapValues { (_, v) -> json(v) }), "added" to added.size)) }
            onClose()
        }, Modifier.fillMaxWidth())
    }
}

/** Unfinished goals of the year before, brought along by choice. */
@Composable private fun CarryYear(ui: Ui, year: String, target: String) {
    val context = LocalContext.current
    if (year < ui.today.take(4)) return
    val before = (1..4).map { "${year.toInt() - 1}-Q$it" }
    val found = before.flatMap { q -> carriable(ui.planner.doc("quarter:$q")).map { q to it } }
    if (found.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    var picked by remember { mutableStateOf(setOf<String>()) }
    var to by remember { mutableStateOf(target) }
    Card(onClick = { open = true }) { Line(stringResource(R.string.w_year_carry), end = {}) }
    if (open) Sheet({ open = false }, stringResource(R.string.w_year_carryTitle)) {
        Muted(stringResource(R.string.w_year_carryHelp, year.toInt() - 1))
        Picker(stringResource(R.string.w_year_carryTarget), (1..4).map { "$year-Q$it" to quarterName(context, "$year-Q$it") }, to, { to = it })
        Column { found.forEach { (q, g) -> TickRow(g.str("text").orEmpty(), g.id in picked, { picked = if (g.id in picked) picked - g.id else picked + g.id }, picks = true, meta = stringResource(R.string.w_year_carryFrom, quarterName(context, q))) } }
        Primary(pluralStringResource(R.plurals.w_year_carryConfirm, picked.size, picked.size), {
            val chosen = found.filter { it.second.id in picked }
            ui.repo.edit("quarter:$to") { d -> d.with("goals" to d.rows("goals") + chosen.map { (_, g) -> intoQuarter(g, to) }) }
            chosen.groupBy({ it.first }, { it.second.id }).forEach { (q, ids) -> ui.repo.edit("quarter:$q") { markCarried(it, ids.associateWith { to }) } }
            open = false
        }, Modifier.fillMaxWidth(), enabled = picked.isNotEmpty())
    }
}

// ---- the year ----

@Composable fun Year(ui: Ui, id: String) {
    val context = LocalContext.current
    val key = "year:$id"
    val today = ui.today
    val start = "$id-01-01"
    val end = if (today.startsWith(id)) today else "$id-12-31"
    val prior = (id.toInt() - 1).toString()
    val priorEnd = addMonthsTo(end, -12)
    LaunchedEffect(id) { ui.repo.need(key); ui.repo.need("quarter:$id-Q1", "quarter:$id-Q4"); ui.repo.need("quarter:$prior-Q1", "quarter:$prior-Q4") }
    NeedDays(ui, start, end); NeedDays(ui, "$prior-01-01", priorEnd)
    val year = ui.doc(key)
    val docs = ui.planner.docs
    val s = ui.settings
    val focus = remember(docs, id, s) { yearDays(id).associateWith { if (it <= today) dayFocus(docs["day:$it"]?.value, s) else 0 } }
    val before = remember(docs, id, s) { yearDays(prior).filter { it <= priorEnd }.map { docs["day:$it"]?.value } }
    val byMonth = (1..12).map { m -> "%s-%02d".format(java.util.Locale.ROOT, id, m) }.associateWith { m -> focus.filterKeys { it.startsWith(m) }.values.sum() }
    val total = focus.values.sum()
    val top = remember(docs, id) {
        docs.filterKeys { it.startsWith("day:$id") }.values.flatMap { it.value?.child("focus")?.rows("sessions").orEmpty() }.groupBy { (it.str("subject")?.ifEmpty { null } ?: it.str("label").orEmpty()).trim() }.filterKeys { it.isNotEmpty() }
            .mapValues { (_, l) -> l.sumOf { it.int("minutes") ?: 0 } }.toList().sortedByDescending { it.second }.take(5)
    }
    val intention = year.str("intention")?.trim().orEmpty()
    var editing by remember { mutableStateOf(false) }
    val quarters = (1..4).map { "$id-Q$it" }
    val best = byMonth.maxBy { it.value }
    val review = quarters.filter { ui.doc("quarter:$it").child("checkin") == null }.map { it to (ui.doc("quarter:$it").str("nextReview") ?: quarterRange(it).second) }.filter { it.second >= today }.minByOrNull { it.second }
    fun go(n: Int) = ui.swap("year/${id.toInt() + n}")
    Screen(ui, "${stringResource(R.string.w_year_title)} $id", if (total > 0 && start <= today) stringResource(R.string.w_year_headline, dateText(context, "${best.key}-01", "LLLL"), top.firstOrNull()?.first ?: "—") else null, bones = Bones.Grid, needs = "day:$start|day:$end", actions = {
        Stepper2(stringResource(R.string.w_year_prev), stringResource(R.string.w_year_next), { go(-1) }, { go(1) })
    }, swipe = { go(-1) } to { go(1) }) {
        if (id != today.take(4)) Quiet(stringResource(R.string.w_year_current), { ui.swap("year/${today.take(4)}") })
        Card(onClick = { editing = true }) {
            Small(stringResource(R.string.w_year_intention))
            Text(intention.ifEmpty { stringResource(R.string.w_year_addIntention) }, style = MaterialTheme.typography.titleMedium, color = if (intention.isEmpty()) ink.muted else ink.text)
            val linked = quarters.sumOf { q -> ui.doc("quarter:$q").rows("goals").count { serves(it, key, "intention") } }
            if (intention.isNotEmpty()) Small(pluralStringResource(R.plurals.w_year_linkedGoals, linked, linked), Modifier.padding(top = 4.dp))
        }
        if (start <= today) Card {
            Facts(duration(context, total) to stringResource(R.string.w_year_heat), focus.count { it.value > 0 }.toString() to stringResource(R.string.w_year_days), hue = true)
            Spacer(Modifier.height(16.dp))
            Facts(pluralStringResource(R.plurals.w_year_dayCount, longestStreak(focus.values.map { it > 0 }), longestStreak(focus.values.map { it > 0 })) to stringResource(R.string.w_year_streak), yearDays(id).count { closed(docs["day:$it"]?.value) }.toString() to stringResource(R.string.w_year_shutdowns))
            val was = before.sumOf { dayFocus(it, s) }
            if (was > 0 || before.any { closed(it) }) Small(stringResource(R.string.w_year_baseline, prior, duration(context, was), before.count { dayFocus(it, s) > 0 }, before.count { closed(it) }), Modifier.padding(top = 14.dp))
        }
        Card(title = stringResource(R.string.w_year_heatmap)) { HeatMonths(ui, id, focus) }
        if (start <= today) Card(title = stringResource(R.string.w_year_monthly)) {
            Bars(byMonth.keys.map { dateText(context, "$it-01", "LLLLL") }, listOf(byMonth.values.map { it / 60f } to ink.hue), stringResource(R.string.unit_h)) { ui.go("month/${byMonth.keys.elementAt(it)}") }
            if (top.isNotEmpty()) { Text(stringResource(R.string.w_year_top), Modifier.padding(top = 16.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall); top.forEach { (n, m) -> Meter(n, duration(context, m), m / top[0].second.toFloat(), ink.primary) } }
        }
        CarryYear(ui, id, if (id == today.take(4)) quarterOf(today) else "$id-Q1")
        Card(title = stringResource(R.string.w_year_quarters), trailing = review?.let { stringResource(R.string.w_year_nextReview, dateText(context, it.second, "dMMM")) }) {
            quarters.forEachIndexed { i, q ->
                if (i > 0) Rule()
                val doc = ui.doc("quarter:$q")
                val goals = doc.rows("goals")
                Line(quarterName(context, q), listOfNotNull(if (goals.isEmpty()) stringResource(R.string.w_year_noGoals) else stringResource(R.string.w_year_progress, goals.count { it.flag("done") }, goals.size), SEASONS.find { it.first == doc.str("season") }?.let { stringResource(it.second) }).joinToString(" · "), onClick = { ui.go("quarter/$q") })
                goals.forEach { g -> TickRow(g.str("text").orEmpty(), g.flag("done"), { ui.repo.edit("quarter:$q") { d -> d.with("goals" to d.rows("goals").change(g.id) { it.with("done" to !g.flag("done")) }) } }) }
            }
        }
        Card(title = stringResource(R.string.w_year_review)) {
            for ((f, title, cue) in listOf(Triple("good", R.string.w_year_good, R.string.w_year_cues_good), Triple("change", R.string.w_year_change, R.string.w_year_cues_change), Triple("less", R.string.w_year_less, R.string.w_year_cues_less))) {
                Text(stringResource(title), Modifier.padding(top = 10.dp, bottom = 6.dp), style = MaterialTheme.typography.titleSmall)
                Notes(year.str(f).orEmpty(), { t -> ui.repo.edit(key) { it.with(f to t) } }, stringResource(cue), stringResource(title), 2)
            }
        }
    }
    if (editing) Sheet({ editing = false }, stringResource(R.string.w_year_intention)) {
        var text by remember { mutableStateOf(intention) }
        Muted(stringResource(R.string.w_year_intentionHelp_0) + " " + stringResource(R.string.w_year_intentionHelp_1))
        Field(text, { text = it }, stringResource(R.string.w_year_intention), lines = 3, placeholder = stringResource(R.string.w_year_intentionPh))
        Primary(stringResource(R.string.save), { ui.repo.edit(key) { it.with("intention" to text.trim().ifEmpty { null }) }; editing = false }, Modifier.fillMaxWidth())
    }
}

@Composable fun heat(level: Int): Color = if (level == 0) ink.raised else ink.hue.copy(alpha = listOf(.25f, .45f, .7f, 1f)[level - 1]).compositeOver(ink.surface)

@Composable private fun HeatMonths(ui: Ui, id: String, focus: Map<String, Int>) {
    val context = LocalContext.current
    val colors = (0..4).map { heat(it) }
    (1..12).map { "%s-%02d".format(java.util.Locale.ROOT, id, it) }.chunked(3).forEach { row ->
        Row(Modifier.fillMaxWidth().padding(bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            row.forEach { m ->
                val days = monthDays(m)
                val lead = Math.floorMod(weekdayOf(days[0]) + 1 - ui.weekStart, 7)
                val total = days.sumOf { focus[it] ?: 0 }
                val words = "${dateText(context, "$m-01", "LLLLy")}: ${duration(context, total)}"
                Column(Modifier.weight(1f).clip(MaterialTheme.shapes.extraSmall).clickable(role = Role.Button) { ui.go("month/$m") }.semantics(mergeDescendants = true) { contentDescription = words }) {
                    Text(dateText(context, "$m-01", "LLL"), Modifier.padding(bottom = 5.dp), style = MaterialTheme.typography.labelMedium)
                    (List(lead) { null } + days).chunked(7).forEach { w ->
                        Row(Modifier.fillMaxWidth()) {
                            (w + List(7 - w.size) { null }).forEach { d ->
                                Box(Modifier.weight(1f).aspectRatio(1f).padding(1.dp).then(if (d == null) Modifier else Modifier.clip(MaterialTheme.shapes.extraSmall.copy(all = androidx.compose.foundation.shape.CornerSize(3.dp))).background(if (d > ui.today) Color.Transparent else colors[heatLevel(focus[d] ?: 0)])
                                    .then(if (d > ui.today) Modifier.border(1.dp, ink.rule, MaterialTheme.shapes.extraSmall) else if (d == ui.today) Modifier.border(1.5.dp, ink.text, MaterialTheme.shapes.extraSmall) else Modifier)))
                            }
                        }
                    }
                }
            }
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        listOf(R.string.w_year_legend_0, R.string.w_year_legend_1, R.string.w_year_legend_2, R.string.w_year_legend_3, R.string.w_year_legend_4).forEachIndexed { i, t ->
            Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(9.dp).clip(CircleShape).background(colors[i])); Text(stringResource(t), Modifier.padding(start = 3.dp), style = MaterialTheme.typography.labelSmall, color = ink.muted, maxLines = 1) }
        }
    }
}
