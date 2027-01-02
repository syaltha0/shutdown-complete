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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDateTime

/** Brings the days of a range, with a little around it, and their calendar events. */
@Composable fun NeedDays(ui: Ui, from: String, to: String, events: Boolean = false) = LaunchedEffect(from, to) {
    ui.repo.need("day:$from", "day:$to")
    if (events) ui.repo.needEvents(from, to)
}

@Composable fun Week(ui: Ui, id: String) {
    val context = LocalContext.current
    val key = "week:$id"
    val days = weekDays(id, ui.weekStart)
    val week = ui.doc(key)
    val items = week.rows("items")
    val planned = planRows(key, week)
    val thisWeek = ui.thisWeek
    LaunchedEffect(id) { ui.repo.need(key); ui.repo.need("week:${addWeeks(id, -1)}"); aboveKeys(key, ui.weekStart).forEach { ui.repo.need(it) }; ui.repo.need("quarter:${quarterOf(days[3])}") }
    NeedDays(ui, days[0], days[6], events = true)
    val done = planned.count { it.flag("done") }
    val closed = days.count { closed(ui.planner.doc("day:$it")) }
    val sub = listOfNotNull(rangeText(context, days[0], days[6]), if (planned.isNotEmpty()) stringResource(R.string.done_of, done, planned.size) else null, if (id <= thisWeek && closed > 0) pluralStringResource(R.plurals.closed_n, closed, closed) else null).joinToString(" · ")
    fun to(n: Int) = ui.swap("week/${addWeeks(id, n)}")
    Screen(ui, stringResource(R.string.w_weekN, weekNumber(id)), sub, bones = Bones.Hours, needs = "day:${days[0]}|day:${days[6]}", actions = {
        ViewMenu(ui, "week", if (ui.today in days) ui.today else days[0])
        Stepper2(stringResource(R.string.w_prevWeek), stringResource(R.string.w_nextWeek), { to(-1) }, { to(1) })
    }, swipe = { to(-1) } to { to(1) }) {
        ChipRow(Modifier.padding(bottom = 12.dp)) {
            if (id != thisWeek) Secondary(stringResource(R.string.w_thisWeek), { ui.swap("week/$thisWeek") })
            if (id >= thisWeek) { val planned = week.str("plannedAt") != null; if (planned) Secondary(stringResource(R.string.w_weekPlan_replan), { ui.go("plan/$id") }) else Primary(stringResource(R.string.w_weekPlan_start), { ui.go("plan/$id") }) }
            if (id <= thisWeek) Secondary(stringResource(R.string.w_review_open), { ui.go("review/$id") })
        }
        Experiment(ui, id)
        WeekCapacity(ui, id, days)
        WeekGrid(ui, days)
        Card(title = stringResource(R.string.w_mustDeliver)) {
            Checklist(ui, items, stringResource(R.string.w_addToWeek), { f -> ui.repo.edit(key) { d -> d.with("items" to f(d.rows("items"))) } },
                line = { PartOf(ui, key, it) }, extra = { it, change ->
                    PartOfField(ui, key, it, change)
                    BrokenDown(ui, key, it, days.map { d -> "day:$d" to ui.doc("day:$d") })
                })
            FromPlans(ui, key, "goals")
        }
        PlanCards(ui, key, days.map { d -> "day:$d" to ui.doc("day:$d") })
        if (ui.settings.child("views")?.child("week")?.bool("notes") != false) Card(title = stringResource(R.string.w_weekNotes)) { Notes(week.str("notes").orEmpty(), { t -> ui.repo.edit(key) { it.with("notes" to t) } }, stringResource(R.string.w_weekNotesPh)) }
        Card(title = stringResource(R.string.w_theDays), action = if (ui.on("metrics")) stringResource(R.string.w_nav_metrics) to { ui.go("metrics") } else null) {
            days.forEachIndexed { i, d ->
                if (i > 0) Rule()
                val day = ui.planner.day(d)
                val first = effectivePlan(day).firstOrNull()
                val tasks = day.rows("tasks")
                Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { ui.go("day/$d") }.padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.width(58.dp)) { Text(dateText(context, d, "EEE"), style = MaterialTheme.typography.titleSmall, color = if (d == ui.today) ink.hue else ink.text); Small(dateText(context, d, "dMMM")) }
                    Text(if (first == null) "—" else "${clock(context, first.start)} ${first.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }}", Modifier.weight(1f).padding(end = 8.dp), style = MaterialTheme.typography.bodyMedium, color = if (first == null) ink.muted else ink.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Column(horizontalAlignment = Alignment.End) {
                        dayFocus(day, ui.settings).takeIf { it > 0 }?.let { Text(duration(context, it), style = MaterialTheme.typography.labelLarge) }
                        if (tasks.isNotEmpty()) Small("${tasks.count { it.flag("done") }}/${tasks.size}")
                    }
                    Box(Modifier.padding(start = 12.dp).size(9.dp).clip(CircleShape).background(if (closed(day)) ink.primary else ink.raised))
                }
            }
        }
        val q = quarterOf(days[3])
        if (ui.settings.child("views")?.child("week")?.bool("seasonGoals") != false && ui.on("longTerm")) Card(title = stringResource(R.string.w_seasonGoals), action = quarterName(context, q) to { ui.go("quarter/$q") }) {
            val goals = ui.doc("quarter:$q").rows("goals")
            if (goals.isEmpty()) Muted(stringResource(R.string.w_noGoalsFor, quarterName(context, q)))
            goals.forEach { g -> Row(Modifier.padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) { Tick(g.flag("done"), Modifier.padding(end = 12.dp).size(18.dp)); Text(g.str("text").orEmpty(), color = if (g.flag("done")) ink.muted else ink.text) } }
        }
    }
}

/** What last week was to try out, and how that went. */
@Composable fun Experiment(ui: Ui, id: String) {
    val last = "week:${addWeeks(id, -1)}"
    val prev = ui.doc(last)
    val tried = prev.str("experiment")?.trim().orEmpty()
    if (tried.isEmpty()) return
    var editing by rememberSaveable(id) { mutableStateOf(false) }
    Card {
        Muted("${stringResource(R.string.w_experiment_previous)}: $tried", Modifier.padding(bottom = 10.dp))
        Segments(listOf("worked" to stringResource(R.string.w_experiment_worked), "change" to stringResource(R.string.w_experiment_change), "drop" to stringResource(R.string.w_experiment_drop)), prev.str("experimentResult").orEmpty(), { r ->
            ui.repo.edit(last) { it.with("experimentResult" to r) }
            if (r == "change") ui.repo.edit("week:$id") { if (it.str("experiment").isNullOrBlank()) it.with("experiment" to tried) else it }
            editing = r == "change"
        })
        if (editing) Field(ui.doc("week:$id").str("experiment").orEmpty(), { t -> ui.repo.edit("week:$id") { it.with("experiment" to t) } }, stringResource(R.string.w_experiment_current), Modifier.padding(top = 10.dp))
    }
}

@Composable private fun WeekCapacity(ui: Ui, id: String, days: List<String>) {
    if (id < ui.thisWeek) return
    val from = minOf(days[0], ui.today)
    NeedDays(ui, addDays(from, -28), addDays(from, -1))
    val base = baseline(from) { ui.planner.doc("day:$it") } ?: return
    val planned = days.sumOf { minutesOfKind(ui.planner.day(it), "deep") }
    val context = LocalContext.current
    if (overCapacity(planned, base.perWeek)) Once("capacity-week-$id") { close -> Muted(stringResource(R.string.w_capacity_week, duration(context, planned), duration(context, base.perWeek.toInt()))); Quiet(stringResource(R.string.w_capacity_dismiss), close, color = ink.muted) }
}

/** A note that stays away once it was dismissed on this phone. */
@Composable fun Once(key: String, content: @Composable ColumnScope.(() -> Unit) -> Unit) {
    var gone by remember(key) { mutableStateOf(Look.said(key)) }
    if (!gone) Card { content { Look.say(key); gone = true } }
}

/** Seven columns of blocks: the week's shape at a glance. A coming block opens to be moved to another day. */
@Composable private fun WeekGrid(ui: Ui, days: List<String>) {
    val context = LocalContext.current
    val events by ui.repo.events.collectAsStateWithLifecycle()
    val s = ui.settings
    // only what is still to come can be moved; a day behind shows what stood before it was redrawn too
    val all = days.map { d -> d to ui.planner.day(d).let { if (d > ui.today) activeBlocks(it) else effectivePlan(it) } }
    val whole = days.any { ui.planner.day(it).bool("wholeDay") ?: s.flag("wholeDay") }
    val from = minOf(if (whole) 0 else (s.int("startHour") ?: 9) * 60, all.minOf { (_, b) -> b.minOfOrNull { it.start } ?: 1440 }) / 60 * 60
    val to = maxOf(if (whole) 1440 else (s.int("endHour") ?: 17) * 60, all.maxOf { (_, b) -> b.maxOfOrNull { it.end } ?: 0 })
    val now = rememberMinute(ui.today)
    var moving by remember { mutableStateOf<Pair<String, JsonObject>?>(null) }
    Card(padding = 0.dp) {
        Dense {
        val minute = 0.62.dp
        Column(Modifier.padding(horizontal = 8.dp, vertical = 14.dp)) {
            Row {
                Spacer(Modifier.width(22.dp))
                days.forEach { d ->
                    val today = d == ui.today
                    Column(Modifier.weight(1f).clip(MaterialTheme.shapes.small).clickable(role = Role.Button) { ui.go("day/$d") }.padding(vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Small(dateText(context, d, "EEEEE"), color = if (today) ink.hue else ink.muted)
                        Box(Modifier.size(28.dp).clip(CircleShape).background(if (today) ink.hue else androidx.compose.ui.graphics.Color.Transparent), contentAlignment = Alignment.Center) { Text(d.takeLast(2).toInt().toString(), style = MaterialTheme.typography.labelLarge, color = if (today) ink.surface else ink.text) }
                    }
                }
            }
            Box(Modifier.padding(top = 6.dp).fillMaxWidth().height(minute * (to - from))) {
                for (m in from..to step 120) {
                    Text((m / 60 % 24).toString(), Modifier.offset(y = minute * (m - from) - 7.dp).width(18.dp), color = ink.muted, style = MaterialTheme.typography.labelSmall, maxLines = 1)
                    Box(Modifier.offset(y = minute * (m - from)).padding(start = 22.dp).fillMaxWidth().height(1.dp).background(ink.rule))
                }
                Row(Modifier.padding(start = 22.dp).fillMaxSize()) {
                    all.forEach { (d, blocks) ->
                        Box(Modifier.weight(1f).fillMaxHeight().padding(horizontal = 1.5.dp)) {
                            events[d].orEmpty().filter { !it.flag("allDay") && it.end > from && it.start < to }.forEach { e -> Box(Modifier.offset(y = minute * (maxOf(e.start, from) - from)).fillMaxWidth().height(minute * (minOf(e.end, to) - maxOf(e.start, from))).border(1.dp, ink.border, MaterialTheme.shapes.extraSmall)) }
                            // now: a line behind the blocks, so that no name is struck through, and a dot over them
                            if (d == ui.today && now in from..to) Box(Modifier.offset(y = minute * (now - from)).fillMaxWidth().height(2.dp).background(ink.hue))
                            blocks.forEach { b ->
                                val name = "${b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }}, ${dateText(context, d, "EEEE")} ${clock(context, b.start)}"
                                val deep = b.str("kind") == "deep"
                                Box(Modifier.offset(y = minute * (b.start - from) + 1.dp).fillMaxWidth().height(maxOf(minute * (b.end - b.start) - 2.dp, 5.dp)).clip(MaterialTheme.shapes.extraSmall)
                                    .background(if (deep) ink.primary else ink.raised).clickable(role = Role.Button) { if (d > ui.today) moving = d to b else ui.go("day/$d") }.semantics { contentDescription = name }) {
                                    if (b.end - b.start >= 45) Text(b.str("label").orEmpty(), Modifier.padding(horizontal = 3.dp, vertical = 2.dp), color = if (deep) ink.onPrimary else ink.text, style = MaterialTheme.typography.labelSmall.copy(fontSize = MaterialTheme.typography.labelSmall.fontSize * .8f, lineHeight = MaterialTheme.typography.labelSmall.lineHeight * .8f), maxLines = ((b.end - b.start) / 24).coerceIn(1, 4), overflow = TextOverflow.Ellipsis)
                                }
                            }
                            if (d == ui.today && now in from..to) Box(Modifier.offset(x = (-3).dp, y = minute * (now - from) - 2.dp).size(6.dp).clip(CircleShape).background(ink.hue))
                        }
                    }
                }
            }
        }
        }
    }
    moving?.let { (d, b) -> MoveSheet(ui, days, d, b) { moving = null } }
}

/** Puts a coming block on another day, at its hour or the free time nearest to it. */
@Composable private fun MoveSheet(ui: Ui, days: List<String>, from: String, b: JsonObject, onClose: () -> Unit) {
    val context = LocalContext.current
    var start by remember { mutableIntStateOf(b.start) }
    var day by remember { mutableStateOf(from) }
    val length = b.end - b.start
    Sheet(onClose, b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }) {
        Muted("${dateText(context, from, "EEEEdMMMM")} · ${clock(context, b.start)}–${clock(context, b.end)}")
        Choices { days.filter { it > ui.today }.forEach { d -> Choice(dateText(context, d, "EEEd"), day == d) { day = d } } }
        TimeField(stringResource(R.string.starts), start, { if (it != null) start = it })
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Quiet(stringResource(R.string.w_weekCalendar_openDay), { onClose(); ui.go("day/$from") })
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), {
                val s = ui.settings
                val whole = ui.planner.day(day).bool("wholeDay") ?: s.flag("wholeDay")
                val lo = if (whole) 0 else minOf(start, (s.int("startHour") ?: 9) * 60)
                val hi = if (whole) 1440 else maxOf(start + length, (s.int("endHour") ?: 17) * 60)
                val busy = activeBlocks(ui.planner.day(day)).filter { it.id != b.id }.map { it.span }
                val at = if (busy.none { it.first < start + length && start < it.second }) start else freeIntervals(busy, lo, hi).filter { it.second - it.first >= length }.map { start.coerceIn(it.first, it.second - length) }.minByOrNull { kotlin.math.abs(it - start) }
                if (at == null) ui.say(R.string.w_weekCalendar_noFreeSlot) else {
                    fun put(d: String, x: JsonObject) = ui.repo.editDay(d) { doc -> changeBlocks(doc) { l -> l.filter { it.id != x.id } + x } }
                    fun drop(d: String) = ui.repo.editDay(d) { doc -> changeBlocks(doc) { l -> l.filter { it.id != b.id } } }
                    put(day, b.with("start" to at, "end" to at + length))
                    if (day != from) drop(from)
                    ui.undo(context.getString(if (at == start) R.string.w_weekCalendar_moved else R.string.w_weekCalendar_movedSnapped, b.str("label"), dateText(context, day, "EEEE"), clock(context, at))) { if (day != from) drop(day); put(from, b) }
                    onClose()
                }
            })
        }
    }
}

// ---- planning the week, step by step ----

@Composable fun WeekPlan(ui: Ui, id: String) {
    val context = LocalContext.current
    val key = "week:$id"
    val days = weekDays(id, ui.weekStart)
    val last = addWeeks(id, -1)
    val lastDays = weekDays(last, ui.weekStart)
    // a week can lie in two months: both have a say in it
    val months = listOf(days[0], days[6]).map { "month:${monthOf(it)}" }.distinct()
    LaunchedEffect(id) {
        ui.repo.need(key); ui.repo.need("week:$last"); ui.repo.need("quarter:${quarterOf(days[3])}")
        months.forEach { ui.repo.need(it) }
    }
    NeedDays(ui, lastDays[0], days[6]); NeedDays(ui, days[0], days[6], events = true)
    val events by ui.repo.events.collectAsStateWithLifecycle()
    var step by rememberSaveable { mutableIntStateOf(0) }
    val week = ui.doc(key)
    val before = planRows("week:$last", ui.doc("week:$last"))
    val open = leftOpen("week:$last", ui.doc("week:$last"))
    var left by rememberSaveable { mutableStateOf(listOf<String>()) }
    var plan by remember { mutableStateOf<Doc?>(null) }
    val assign = remember { mutableStateMapOf<String, List<Int>>() }
    val titles = listOf(R.string.w_weekPlan_lookBack, R.string.w_weekPlan_lookUp, R.string.w_weekPlan_write, R.string.w_weekPlan_spread)
    val draft = plan ?: week
    val items = listOf("goals", "priorities", "todos").flatMap { list -> draft.rows(planField(key, list)).map { list to it } }
    fun change(list: String, f: (List<JsonObject>) -> List<JsonObject>) { val field = planField(key, list); plan = draft.with(field to f(draft.rows(field))) }

    fun save() {
        ui.repo.edit(key) { it.with("items" to draft.rows("items"), "priorities" to draft.rows("priorities"), "todos" to draft.rows("todos"), "plannedAt" to iso(System.currentTimeMillis())) }
        for ((list, it) in items) for (d in assign[it.id].orEmpty()) ui.repo.editDay(days.first { x -> weekdayOf(x) == d }) { doc ->
            if (doc.rows("tasks").any { t -> serves(t, key, it.id) || t.str("text").orEmpty().trim().equals(it.str("text").orEmpty().trim(), true) }) doc
            else doc.with("tasks" to doc.rows("tasks") + takenFrom(key, it, list))
        }
        ui.back()
    }

    Screen(ui, stringResource(R.string.w_weekPlan_title, weekNumber(id)), rangeText(context, days[0], days[6])) {
        Row(Modifier.fillMaxWidth().padding(bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) { titles.indices.forEach { Bar(if (it <= step) 1f else 0f, Modifier.weight(1f), ink.primary, 4.dp) } }
        Card(title = stringResource(titles[step])) {
            when (step) {
                0 -> {
                    Muted(stringResource(R.string.w_weekPlan_lookBackBody), Modifier.padding(bottom = 14.dp))
                    Facts(
                        (if (before.isEmpty()) "—" else "${before.size - open.size}/${before.size}") to stringResource(R.string.w_weekPlan_statPlan),
                        lastDays.count { closed(ui.planner.doc("day:$it")) }.toString() to stringResource(R.string.w_weekPlan_statShutdowns),
                        duration(context, lastDays.sumOf { dayFocus(ui.planner.doc("day:$it"), ui.settings) }) to stringResource(R.string.w_weekPlan_statDeep),
                    )
                    Spacer(Modifier.height(12.dp))
                    if (open.isEmpty()) Muted(stringResource(if (before.isEmpty()) R.string.w_weekPlan_nothingLastWeek else R.string.w_weekPlan_allDone))
                    else { Small(stringResource(R.string.w_weekPlan_carryLabel)); open.forEach { (_, i) -> TickRow(i.str("text").orEmpty(), i.id !in left, { left = if (i.id in left) left - i.id else left + i.id }, picks = true) } }
                }
                1 -> {
                    Muted(stringResource(R.string.w_weekPlan_lookUpBody), Modifier.padding(bottom = 10.dp))
                    @Composable fun goals(title: Int, keys: List<String>) {
                        val list = keys.flatMap { k -> planRows(k, ui.doc(k)).filter { !it.str("text").isNullOrBlank() && !it.flag("cancelled") }.map { k to it } }
                        Text(stringResource(title), Modifier.padding(top = 10.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall)
                        if (list.isEmpty()) Muted(stringResource(R.string.w_weekPlan_noGoals))
                        list.forEach { (k, it) -> Text("· " + it.str("text").orEmpty() + if (keys.size > 1) "  (${whereOf(context, k)})" else "", Modifier.padding(vertical = 2.dp), color = if (it.flag("done")) ink.muted else ink.text) }
                    }
                    goals(R.string.w_weekPlan_monthGoals, months)
                    goals(R.string.w_weekPlan_seasonGoals, listOf("quarter:${quarterOf(days[3])}"))
                    val dates = months.flatMap { ui.doc(it).rows("dates") }.filter { (it.str("date") ?: "") in days[0]..days[6] }.sortedBy { it.str("date") }
                    if (dates.isNotEmpty()) { Text(stringResource(R.string.w_weekPlan_datesThisWeek), Modifier.padding(top = 10.dp), style = MaterialTheme.typography.titleSmall); dates.forEach { Text("${dateText(context, it.str("date")!!, "dMMM")} · ${it.str("text")}", Modifier.padding(vertical = 2.dp)) } }
                    Text(stringResource(R.string.w_weekPlan_calendarWeek), Modifier.padding(top = 10.dp), style = MaterialTheme.typography.titleSmall)
                    if (ui.settings.rows("calendars").isEmpty() && days.all { events[it].isNullOrEmpty() }) Muted(stringResource(R.string.w_weekPlan_noCalendar))
                    else days.forEach { d -> val e = events[d].orEmpty().filter { !it.flag("allDay") }; Line(dateText(context, d, "EEEE"), trailing = if (e.isEmpty()) "—" else "${pluralStringResource(R.plurals.w_weekPlan_meetings, e.size, e.size)} · ${duration(context, e.sumOf { it.end - it.start })}") }
                }
                2 -> {
                    Muted(stringResource(R.string.w_weekPlan_writeBody), Modifier.padding(bottom = 6.dp))
                    for ((list, title, add) in listOf(Triple("goals", R.string.w_mustDeliver, R.string.w_addToWeek), Triple("priorities", R.string.w_planLists_priorities, R.string.w_planLists_addPriority), Triple("todos", R.string.w_planLists_todos, R.string.w_planLists_addTodo))) {
                        Text(stringResource(title), Modifier.padding(top = 10.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall)
                        Checklist(ui, draft.rows(planField(key, list)), stringResource(add), { f -> change(list, f) })
                        FromPlans(ui, months, list, items.map { it.second }) { x -> change(list) { it + x } }
                    }
                }
                else -> {
                    Muted(stringResource(R.string.w_weekPlan_spreadBody), Modifier.padding(bottom = 10.dp))
                    if (items.isEmpty()) Muted(stringResource(R.string.w_weekPlan_emptyPlan))
                    items.filter { (_, it) -> !it.flag("done") }.forEachIndexed { i, (list, it) ->
                        if (i > 0) Rule()
                        Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(it.str("text").orEmpty(), style = MaterialTheme.typography.titleSmall)
                            DayChips(ui, assign[it.id].orEmpty()) { d -> assign[it.id] = d }
                            EstimateChips(it.int("estimate")) { m -> change(list) { l -> l.change(it.id) { x -> x.with("estimate" to m) } } }
                        }
                    }
                }
            }
        }
        if (step == 3 && items.isNotEmpty()) Card(title = stringResource(R.string.w_weekPlan_capacityTitle)) {
            val now = minuteOf(LocalDateTime.now(), ui.today)
            days.forEach { d ->
                val c = if (d < ui.today) null else dayCapacity(ui.planner.day(d), events[d].orEmpty().filter { !it.flag("allDay") }.map { it.span }, ui.settings, if (d == ui.today) now else null, items.map { it.second }.filter { weekdayOf(d) in assign[it.id].orEmpty() })
                Row(Modifier.padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(dateText(context, d, "EEE"), Modifier.width(48.dp), style = MaterialTheme.typography.titleSmall)
                    if (c == null) Muted(stringResource(R.string.w_weekPlan_capacityPast)) else {
                        val whole = maxOf(1, c.available, c.fixed + c.planned + c.estimated).toFloat()
                        Row(Modifier.weight(1f).height(8.dp).clip(CircleShape).background(ink.raised)) {
                            listOf(c.fixed to ink.control, c.planned to ink.primary, c.estimated to ink.hue).forEach { (m, color) -> if (m > 0) Box(Modifier.fillMaxHeight().weight(m / whole).background(color)) }
                            (whole - c.fixed - c.planned - c.estimated).takeIf { it > 0 }?.let { Spacer(Modifier.weight(it / whole)) }
                        }
                        Small(if (c.left < 0) stringResource(R.string.w_weekPlan_capacityOver, duration(context, -c.left)) else stringResource(R.string.w_weekPlan_capacityFree, duration(context, c.left)), Modifier.width(104.dp).padding(start = 10.dp), color = if (c.left < 0) ink.negative else ink.muted)
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (step > 0) Quiet(stringResource(R.string.back), { step-- })
            Spacer(Modifier.weight(1f))
            if (step == 3) Primary(stringResource(R.string.w_weekPlan_save), ::save) else Primary(stringResource(R.string.w_welcome_next), {
                // the plan starts from what the week holds and what comes along, once each
                if (step == 1 && plan == null) planRows(key, week).let { have ->
                    val seen = have.map { it.str("text").orEmpty().trim().lowercase() }.toSet()
                    val above = aboveKeys(key, ui.weekStart)
                    plan = withItems(key, week, open.filter { (_, it) -> it.id !in left && it.str("text").orEmpty().trim().lowercase() !in seen }.map { (list, it) -> list to carriedInto(it, above) }
                        // a to-do of the month taken into this week already is there under its own words
                        .filter { (_, it) -> !it.flag("same") || have.none { x -> x.flag("same") && x["up"] == it["up"] } })
                }
                step++
            })
        }
    }
}

@Composable fun EstimateChips(value: Int?, onChange: (Int?) -> Unit) {
    val context = LocalContext.current
    ChipRow { (listOf(null, 15, 30, 45, 60, 90, 120, 180) + value).distinct().sortedBy { it ?: 0 }.forEach { m -> Choice(m?.let { duration(context, it) } ?: stringResource(R.string.none), value == m) { onChange(m) } } }
}

// ---- looking back at it ----

@Composable fun WeekReview(ui: Ui, id: String) {
    val context = LocalContext.current
    val days = weekDays(id, ui.weekStart)
    val before = weekDays(addWeeks(id, -1), ui.weekStart)
    val r = if (ui.planner.local) ui.planner.localReview(days) else rememberCall(ui, "api/review/$id") as? JsonObject
    NeedDays(ui, before[0], days[6])
    LaunchedEffect(id) { ui.repo.need("week:$id") }
    val get = { d: String -> ui.planner.doc("day:$d") }
    fun focus(ds: List<String>) = ds.sumOf { dayFocus(get(it), ui.settings) }
    val focused = focus(days)
    val deep = days.sumOf { minutesOfKind(get(it), "deep") }
    val closed = days.count { closed(get(it)) }
    fun tasks(ds: List<String>) = ds.flatMap { get(it)?.rows("tasks").orEmpty() }
    val totals = r?.child("totals")
    val week = ui.doc("week:$id")
    val plan = planRows("week:$id", week).filter { !it.str("text").isNullOrBlank() && !it.flag("cancelled") }
    fun to(n: Int) { if (n < 0 || id < ui.thisWeek) ui.swap("review/${addWeeks(id, n)}") }
    @Composable fun delta(now: Int, was: Int, text: (Int) -> String) = if (was == 0 || now == was) "" else (if (now > was) "+" else "−") + text(kotlin.math.abs(now - was))
    Screen(ui, stringResource(R.string.w_review_title, weekNumber(id)), rangeText(context, days[0], days[6]), bones = Bones.Chart, needs = "day:${before[0]}|day:${days[6]}", actions = {
        Share(ui, stringResource(R.string.w_review_download), stringResource(R.string.w_review_file, id), "text/markdown") { reviewText(context, ui, id, days, focused, deep, closed, r) }
        Tool(Icons.Left, stringResource(R.string.w_review_prev), { to(-1) }); Tool(Icons.Right, stringResource(R.string.w_review_next), { to(1) }, enabled = id < ui.thisWeek)
    }, swipe = { to(-1) } to { to(1) }) {
        Card {
            Facts(duration(context, focused) to stringResource(R.string.w_review_focused) + "  " + delta(focused, focus(before)) { duration(context, it) }, "$closed/7" to stringResource(R.string.w_review_shutdowns) + "  " + delta(closed, before.count { closed(get(it)) }) { it.toString() }, hue = true)
            Spacer(Modifier.height(16.dp))
            val done = tasks(days).count { it.flag("done") } + (totals?.int("listDone") ?: 0)
            Facts(done.toString() to stringResource(R.string.w_review_tasksDone), (if (plan.isEmpty()) "—" else "${plan.count { it.flag("done") }}/${plan.size}") to stringResource(R.string.w_review_weekPlan))
        }
        if (ui.on("values")) valueOfWeek(ui.settings, id, ui.weekStart, ui.thisWeek)?.let { v ->
            val kept = days.count { v.id in get(it)?.strings("values").orEmpty() }
            Card(title = stringResource(R.string.w_values_thisWeek), onClick = { ui.go("values/$id") }) {
                Text(v.str("name").orEmpty(), style = MaterialTheme.typography.titleMedium)
                Small(listOfNotNull(pluralStringResource(R.plurals.w_values_keptDays, kept, kept), valueOfWeek(ui.settings, addWeeks(id, 1), ui.weekStart, ui.thisWeek)?.let { stringResource(R.string.w_values_nextWeek, it.str("name").orEmpty()) }).joinToString(" · "))
            }
        }
        Card(title = stringResource(R.string.w_review_byDay)) {
            val planned = days.map { d -> unionMinutes(effectivePlan(get(d)).filter { it.str("kind") != "personal" }.map { it.span }) }
            val sessions = days.map { dayFocus(get(it), ui.settings) }
            Bars(days.map { dateText(context, it, "EEE") }, listOf(planned.map { it / 60f } to ink.control, sessions.map { it / 60f } to ink.hue), unit = stringResource(R.string.unit_h), marks = days.map { closed(get(it)) }) { ui.go("day/${days[it]}") }
            Small("${stringResource(R.string.w_review_planned)} ▪  ${stringResource(R.string.w_review_focusedShort)} ", Modifier.padding(top = 6.dp))
            totals?.int("revisions")?.takeIf { it > 0 }?.let { Small(pluralStringResource(R.plurals.w_review_revisions, it, it), Modifier.padding(top = 6.dp)) }
            r?.child("reasons")?.takeIf { it.isNotEmpty() }?.let { x -> Small(stringResource(R.string.w_ledger_weekReasons) + ": " + x.keys.map { k -> "${reasonName(k)} ×${x.int(k)}" }.joinToString(", "), Modifier.padding(top = 6.dp)) }
        }
        val where = r?.rows("focusOn").orEmpty()
        Card(title = stringResource(R.string.w_review_where)) {
            if (where.isEmpty()) Muted(stringResource(R.string.w_review_noFocus))
            val most = where.maxOfOrNull { it.int("minutes") ?: 0 } ?: 1
            where.forEach { x -> Meter(x.str("name").orEmpty(), duration(context, x.int("minutes") ?: 0), (x.int("minutes") ?: 0) / most.toFloat()) }
        }
        val habits = r?.rows("habits").orEmpty()
        if (habits.isNotEmpty()) Card(title = stringResource(R.string.w_review_habits)) { habits.forEach { Meter(it.str("name").orEmpty(), "${it.int("days")}/7", (it.int("days") ?: 0) / 7f, ink.primary) } }
        val notes = days.flatMap { d -> get(d)?.child("focus")?.rows("sessions").orEmpty().filter { !it.str("note").isNullOrBlank() }.map { d to it } }
        if (notes.isNotEmpty()) Card(title = stringResource(R.string.w_review_focusNotes)) { notes.forEach { (d, n) -> Line(n.str("note").orEmpty(), "${dateText(context, d, "EEE")} · ${n.str("label").orEmpty()}") } }
        Card {
            Field(week.str("experiment").orEmpty(), { t -> ui.repo.edit("week:$id") { it.with("experiment" to t) } }, stringResource(R.string.w_experiment_label))
            if (r?.flag("mail") == true) SwitchRow(stringResource(R.string.w_review_mailMe), ui.settings.flag("weeklyMail"), { ui.saveSettings("weeklyMail" to it) }) else if (r != null && !ui.planner.local) Small(stringResource(R.string.w_review_noMail), Modifier.padding(top = 10.dp))
        }
    }
}

@Composable fun reasonName(id: String): String = stringResource(when (id) { "ranLong" -> R.string.w_ledger_reasons_ranLong; "energy" -> R.string.w_ledger_reasons_energy; "changed" -> R.string.w_ledger_reasons_changed; else -> R.string.w_ledger_reasons_interrupted })

private fun reviewText(context: android.content.Context, ui: Ui, id: String, days: List<String>, focused: Int, deep: Int, closed: Int, r: JsonObject?): String = buildString {
    val w = { i: Int -> context.getString(i) }
    appendLine("# ${context.getString(R.string.w_review_title, weekNumber(id))}\n\n${rangeText(context, days[0], days[6])}\n")
    appendLine("- ${w(R.string.w_review_focused)}: ${duration(context, focused)} (${context.getString(R.string.w_review_ofDeep, duration(context, deep))})\n- ${w(R.string.w_review_shutdowns)}: $closed/7")
    planRows("week:$id", ui.doc("week:$id")).takeIf { it.isNotEmpty() }?.let { l -> appendLine("\n## ${w(R.string.w_review_weekPlan)}\n"); l.forEach { appendLine("- [${if (it.flag("done")) "x" else " "}] ${it.str("text")}") } }
    appendLine("\n## ${w(R.string.w_review_byDay)}\n")
    days.forEach { d -> appendLine("- ${dateText(context, d, "EEEEdMMMM")}: ${duration(context, dayFocus(ui.planner.doc("day:$d"), ui.settings))}") }
    r?.rows("focusOn")?.takeIf { it.isNotEmpty() }?.let { l -> appendLine("\n## ${w(R.string.w_review_where)}\n"); l.forEach { appendLine("- ${it.str("name")}: ${duration(context, it.int("minutes") ?: 0)}") } }
    r?.rows("habits")?.takeIf { it.isNotEmpty() }?.let { l -> appendLine("\n## ${w(R.string.w_review_habits)}\n"); l.forEach { appendLine("- ${it.str("name")}: ${it.int("days")}/7") } }
}

// ---- the days ahead ----

@Composable fun Agenda(ui: Ui, date: String) {
    val context = LocalContext.current
    var count by rememberSaveable { mutableIntStateOf(14) }
    val end = addDays(date, count - 1)
    NeedDays(ui, date, end, events = true)
    LaunchedEffect(date, end) { ui.repo.need("month:${monthOf(date)}", "month:${monthOf(end)}") }
    val events by ui.repo.events.collectAsStateWithLifecycle()
    Screen(ui, stringResource(R.string.w_calendarViews_agenda), rangeText(context, date, end), bones = Bones.Rows, needs = "day:$date|day:$end", actions = {
        ViewMenu(ui, "agenda", date)
        Stepper2(stringResource(R.string.w_prevWeek), stringResource(R.string.w_nextWeek), { ui.swap("agenda/${addDays(date, -7)}") }, { ui.swap("agenda/${addDays(date, 7)}") })
    }) {
        if (date != ui.today) Quiet(stringResource(R.string.back_to_today), { ui.swap("agenda/${ui.today}") })
        val shown = (0 until count).map { d -> addDays(date, d).let { it to agendaOf(ui, it, events[it].orEmpty()) } }
        // free days in a row stand together; today always has its own place
        val groups = ArrayList<MutableList<Pair<String, AgendaDay>>>()
        for (x in shown) if (x.second.empty && x.first != ui.today && groups.lastOrNull()?.let { it[0].second.empty && it[0].first != ui.today } == true) groups.last() += x else groups += mutableListOf(x)
        for (g in groups) key(g[0].first) {
            val (d, a) = g[0]
            if (a.empty && d != ui.today) FreeDays(ui, g.map { it.first }) else
            Card(title = dateText(context, d, "EEEEdMMMM"), trailing = if (d == ui.today) stringResource(R.string.today) else null, onClick = { ui.go("day/$d") }) {
                a.said.forEach { Text(it, Modifier.padding(vertical = 4.dp), style = MaterialTheme.typography.titleSmall) }
                a.own.forEach { t -> TickRow(t.str("text").orEmpty(), t.flag("done"), { tickDayTask(ui, d, t) }) }
                a.listed.forEach { t -> ListedRow(ui, t) }
                val now = rememberMinute(d)
                a.times.forEach { (from, to, text) ->
                    val past = from >= 0 && to <= now
                    Row(Modifier.padding(vertical = 6.dp)) { Text(if (from < 0) stringResource(R.string.w_allDay) else clock(context, from), Modifier.width(76.dp), color = ink.muted, style = MaterialTheme.typography.bodyMedium); Text(text.ifEmpty { stringResource(R.string.untitled) }, color = if (past) ink.muted else ink.text) }
                }
                if (a.empty) Muted(stringResource(R.string.w_calendarViews_empty))
            }
        }
        Secondary(stringResource(R.string.w_calendarViews_more), { count += 14 }, Modifier.align(Alignment.CenterHorizontally))
    }
}

private class AgendaDay(val said: List<String>, val own: List<JsonObject>, val listed: List<JsonObject>, val times: List<Triple<Int, Int, String>>) { val empty = said.isEmpty() && own.isEmpty() && listed.isEmpty() && times.isEmpty() }
private fun agendaOf(ui: Ui, d: String, events: List<JsonObject>): AgendaDay {
    val day = ui.planner.day(d)
    val blocks = effectivePlan(day)
    // an event with a block of its own is already on the day
    val planned = blocks.mapNotNull { b -> b.child("source")?.takeIf { it.str("date") == d }?.let { "${it.str("calendar")}|${it.str("uid")}" } }.toSet()
    return AgendaDay(
        ui.doc("month:${monthOf(d)}").rows("dates").filter { it.str("date") == d }.map { it.str("text").orEmpty() } +
            (if (ui.on("exams")) ui.settings.rows("exams").filter { it.str("date") == d }.map { it.str("name").orEmpty() } else emptyList()) +
            (if (ui.on("countdown")) ui.settings.rows("countdowns").filter { nextCountdown(it, d) == d && it.str("date") != null }.map { it.str("name").orEmpty() } else emptyList()),
        day.rows("tasks").filter { !it.flag("cancelled") },
        if (ui.on("inbox")) ui.planner.inbox.rows("items").filter { it.str("due") == d && !it.flag("cancelled") && !plannedAmong(day.rows("tasks"), it) } else emptyList(),
        (blocks.map { Triple(it.start, it.end, it.str("label").orEmpty()) } + events.filter { !it.flag("declined") && "${it.str("cal")}|${eventId(it)}" !in planned }.map { Triple(if (it.flag("allDay")) -1 else it.start, it.end, it.str("title").orEmpty()) }).sortedBy { it.first },
    )
}

@Composable private fun FreeDays(ui: Ui, days: List<String>) {
    val context = LocalContext.current
    Column(Modifier.padding(start = 6.dp, bottom = 12.dp)) {
        Small(stringResource(R.string.w_calendarViews_empty), Modifier.padding(bottom = 4.dp))
        Choices { days.forEach { d -> Choice(dateText(context, d, "EEEd"), false) { ui.go("day/$d") } } }
    }
}
