package sc.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDate
import java.time.LocalDateTime

/** A card of the overview: its name, the feature it needs, the sizes the web knows it in. */
private enum class HomeCard(val id: String, val title: Int, val about: Int, val size: String, val stock: Boolean = true, val feature: (JsonObject) -> Boolean = { true }) {
    Hello("hello", R.string.w_homeEdit_titles_hello, R.string.w_homeEdit_descriptions_hello, "medium"),
    Timeline("timeline", R.string.w_bento_timeline, R.string.w_homeEdit_descriptions_timeline, "wide"),
    Today("today", R.string.w_bento_today, R.string.w_homeEdit_descriptions_today, "tall"),
    Habits("habits", R.string.w_nav_habits, R.string.w_homeEdit_descriptions_habits, "medium", feature = { featureOn(it, "habits") }),
    Focus("focus", R.string.w_bento_focus, R.string.w_homeEdit_descriptions_focus, "small"),
    Streak("streak", R.string.w_streak, R.string.w_homeEdit_descriptions_streak, "small"),
    Ahead("ahead", R.string.w_bento_ahead, R.string.w_homeEdit_descriptions_ahead, "tall"),
    Recent("recent", R.string.w_bento_recent, R.string.w_homeEdit_descriptions_recent, "medium"),
    Weeks("weeks", R.string.w_bento_weeks, R.string.w_homeEdit_descriptions_weeks, "medium"),
    Routines("routines", R.string.w_nav_routines, R.string.w_homeEdit_descriptions_routines, "medium", false, { featureOn(it, "routines") }),
    Bills("bills", R.string.w_nav_bills, R.string.w_homeEdit_descriptions_bills, "medium", false, { featureOn(it, "bills") }),
    Grades("grades", R.string.w_nav_grades, R.string.w_homeEdit_descriptions_grades, "medium", false, { featureOn(it, "grades") }),
    TimeWeek("timeWeek", R.string.w_homeCards_timeWeek, R.string.w_homeEdit_descriptions_timeWeek, "medium", false, { featureOn(it, "timeReport") }),
    Note("note", R.string.w_homeCards_note, R.string.w_homeEdit_descriptions_note, "medium", false),
    NextDate("nextDate", R.string.w_homeCards_nextDate, R.string.w_homeEdit_descriptions_nextDate, "small", false, { featureOn(it, "exams") || featureOn(it, "countdown") }),
    MetricChart("metricChart", R.string.w_homeCards_metricChart, R.string.w_homeEdit_descriptions_metricChart, "medium", false, { featureOn(it, "metrics") }),
}

/** The saved layout, or the stock one in its order for a phone. Cards this app does not know keep their place in it. */
private fun layoutOf(settings: JsonObject): List<JsonObject> = settings.child("home")?.takeIf { it.int("version") == 1 && it["cards"] is JsonArray }?.rows("cards")
    ?: HomeCard.entries.filter { it.stock }.map { obj("id" to it.id, "size" to it.size, "hidden" to false, "options" to obj()) }

@Composable fun Overview(ui: Ui) {
    val context = LocalContext.current
    val today = ui.today
    var editing by remember { mutableStateOf(false) }
    NeedDays(ui, addDays(today, -34), addDays(today, 28), events = false)
    LaunchedEffect(today) { ui.repo.needEvents(today, addDays(today, 14)) }
    val cards = layoutOf(ui.settings).filter { !it.flag("hidden") }.mapNotNull { c -> HomeCard.entries.find { it.id == c.id && it.feature(ui.settings) }?.let { it to (c.child("options") ?: obj()) } }
    val hour = LocalDateTime.now().hour
    val name = ui.repo.displayName.substringBefore(' ')
    val greeting = stringResource(if (hour < 5 || hour >= 18) R.string.good_evening else if (hour < 12) R.string.good_morning else R.string.good_afternoon)
    Screen(ui, if (name.isEmpty()) greeting else "$greeting, $name", dateText(context, today, "EEEEdMMMM"), actions = {
        Tool(Icons.Search, stringResource(R.string.w_historySearch_title), { ui.go("search") })
        Menu(stringResource(R.string.w_dayActions), listOf(stringResource(R.string.w_homeEdit_customize) to { editing = true }, stringResource(R.string.w_nav_settings) to { ui.go("settings") }), tint = ink.text)
    }) {
        if (ui.planner.pending > 0 && ui.planner.link == Link.Offline) Small(pluralStringResource(R.plurals.w_serverDown, ui.planner.pending, ui.planner.pending), Modifier.padding(start = 4.dp, bottom = 10.dp))
        val reviewDay = reviewDue(ui.settings, ui.weekStart, today)
        if (reviewDay) Once("review-$today") { close -> Text(stringResource(R.string.w_review_prompt)); Row(Modifier.padding(top = 10.dp)) { Primary(stringResource(R.string.w_review_open), { ui.go("review/${ui.thisWeek}") }); Quiet(stringResource(R.string.w_weekPlan_later), close, color = ink.muted) } }
        if (cards.isEmpty()) Card { Empty(stringResource(R.string.w_homeEdit_empty), stringResource(R.string.w_homeEdit_customize)) { editing = true } }
        // small cards that follow each other share a row
        var i = 0
        while (i < cards.size) {
            val (a, ao) = cards[i]
            val b = cards.getOrNull(i + 1)
            if (a.size == "small" && b != null && b.first.size == "small") {
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) { Box(Modifier.weight(1f)) { Show(ui, a, ao) }; Box(Modifier.weight(1f)) { Show(ui, b.first, b.second) } }
                i += 2
            } else { key(a.id) { Show(ui, a, ao) }; i++ }
        }
    }
    if (editing) HomeSheet(ui) { editing = false }
}

@Composable private fun Show(ui: Ui, card: HomeCard, options: JsonObject) {
    when (card) {
        HomeCard.Hello -> Hello(ui, options)
        HomeCard.Timeline -> Strip(ui, options)
        HomeCard.Today -> TodayCard(ui, options)
        HomeCard.Habits -> HabitsCard(ui, options)
        HomeCard.Focus -> FocusCard(ui)
        HomeCard.Streak -> StreakCard(ui)
        HomeCard.Ahead -> AheadCard(ui, options)
        HomeCard.Recent -> RecentCard(ui, options)
        HomeCard.Weeks -> WeeksCard(ui, options)
        HomeCard.Routines -> RoutinesCard(ui)
        HomeCard.Bills -> BillsCard(ui)
        HomeCard.Grades -> GradesCard(ui)
        HomeCard.TimeWeek -> TimeCard(ui)
        HomeCard.Note -> Card(title = stringResource(card.title)) { Notes(ui.settings.str("homeScratchpad").orEmpty(), { ui.saveSettings("homeScratchpad" to it) }, stringResource(R.string.w_homeCards_notePlaceholder), lines = 3) }
        HomeCard.NextDate -> NextDate(ui)
        HomeCard.MetricChart -> MetricChart(ui, options)
    }
}
private fun hides(o: JsonObject, part: String) = part in o.strings("hide")

/** What is on now, what comes next, and one tap into either. */
@Composable private fun Hello(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val day = ui.planner.day(ui.today)
    val blocks = activeBlocks(day)
    val now = rememberMinute(ui.today)
    val on = blocks.find { now in it.start until it.end }
    val next = blocks.filter { it.start > now }
    val active = activeFocus(ui.planner.doc("day:${ui.planner.focusDay}"))
    fun name(b: JsonObject) = b.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) }
    Card(onClick = { ui.go("day") }) {
        Text(if (on != null) name(on) else if (next.isNotEmpty()) stringResource(R.string.next_at, clock(context, next[0].start), name(next[0])) else if (blocks.isEmpty()) stringResource(R.string.w_noBlocksYet) else stringResource(R.string.w_bento_ended), style = MaterialTheme.typography.headlineSmall)
        if (on != null) {
            Row(Modifier.padding(top = 4.dp, bottom = 10.dp)) { Muted("${clock(context, on.start)}–${clock(context, on.end)}", Modifier.weight(1f)); Text(stringResource(R.string.w_bento_left, duration(context, on.end - now)), color = ink.hue, style = MaterialTheme.typography.labelLarge) }
            Bar((now - on.start) / (on.end - on.start).toFloat())
        }
        if (active != null) Primary(stringResource(R.string.w_bento_focusOpen), { ui.go("focus") }, Modifier.fillMaxWidth().padding(top = 14.dp))
        else if (on != null && on.str("kind") != "personal") Primary(stringResource(R.string.start_focus), { Focus.start(ui.repo, on.id, name(on), focusSettings(ui.settings).int("focusMin") ?: 25, false); ui.go("focus") }, Modifier.fillMaxWidth().padding(top = 14.dp))
        else if (blocks.isEmpty()) Primary(stringResource(R.string.w_calendarViews_planDay), { ui.go("day") }, Modifier.fillMaxWidth().padding(top = 14.dp))
        if (!hides(o, "next") && next.isNotEmpty()) {
            Small(stringResource(R.string.w_bento_helloUpNext), Modifier.padding(top = 16.dp, bottom = 4.dp))
            next.take(3).forEach { b -> Row(Modifier.padding(vertical = 4.dp)) { Muted(clock(context, b.start), Modifier.width(74.dp)); Text(name(b), maxLines = 1, overflow = TextOverflow.Ellipsis) } }
        }
        if (!hides(o, "week")) {
            val week = weekDays(ui.thisWeek, ui.weekStart)
            Spacer(Modifier.height(16.dp))
            Facts("${week.count { activeBlocks(ui.planner.day(it)).isNotEmpty() }}/7" to stringResource(R.string.w_bento_helloWeekPlanned), duration(context, week.sumOf { dayFocus(ui.planner.doc("day:$it"), ui.settings) }) to stringResource(R.string.w_bento_helloWeekFocus), week.count { closed(ui.planner.doc("day:$it")) }.toString() to stringResource(R.string.w_bento_helloWeekClosed))
        }
    }
}

/** The day as one strip, the present moment on it. */
@Composable private fun Strip(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val day = ui.planner.day(ui.today)
    val blocks = effectivePlan(day)
    val now = rememberMinute(ui.today)
    val hours = Hours(ui.settings, day)
    val (from, to) = when (o.str("view")) { "day" -> 0 to 1440; "now" -> maxOf(0, now / 60 * 60 - 120) to minOf(1440, now / 60 * 60 + 240); else -> hours.from to hours.to }
    Card(title = stringResource(R.string.w_bento_timeline), onClick = { ui.go("day") }) {
        if (blocks.isEmpty()) return@Card Muted(stringResource(R.string.w_bento_timelineEmpty))
        BoxWithConstraints(Modifier.fillMaxWidth().height(62.dp)) {
            val minute = maxWidth / (to - from)
            Box(Modifier.fillMaxWidth().height(38.dp).clip(MaterialTheme.shapes.extraSmall).background(ink.raised))
            blocks.filter { it.end > from && it.start < to }.forEach { b ->
                val a = maxOf(b.start, from)
                val w = minute * (minOf(b.end, to) - a)
                val deep = b.str("kind") == "deep"
                val words = "${b.str("label")}, ${clock(context, b.start)}–${clock(context, b.end)}"
                Box(Modifier.offset(x = minute * (a - from)).width(w - 2.dp).height(38.dp).clip(MaterialTheme.shapes.extraSmall).background(if (deep) ink.primary else ink.control).semantics { contentDescription = words }.padding(horizontal = 6.dp), contentAlignment = Alignment.CenterStart) {
                    if (w > 46.dp) Text(b.str("label").orEmpty(), color = if (deep) ink.onPrimary else ink.text, style = MaterialTheme.typography.labelSmall, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
            }
            // now, marked over and under the strip so that no name is struck through
            if (now in from..to) Box(Modifier.offset(x = minute * (now - from) - 4.dp, y = (-4).dp).size(8.dp).clip(CircleShape).background(ink.hue))
            if (now in from..to) Box(Modifier.offset(x = minute * (now - from) - 1.dp, y = 38.dp).width(2.dp).height(7.dp).background(ink.hue))
            Text(clock(context, from), Modifier.align(Alignment.BottomStart), style = MaterialTheme.typography.labelSmall, color = ink.muted)
            Text(clock(context, to), Modifier.align(Alignment.BottomEnd), style = MaterialTheme.typography.labelSmall, color = ink.muted)
        }
    }
}

@Composable private fun TodayCard(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val today = ui.today
    val day = ui.planner.day(today)
    val own = day.rows("tasks").filter { !it.flag("cancelled") }
    val listed = if (ui.on("inbox") && !hides(o, "inbox")) ui.planner.inbox.rows("items").let { l -> l.filter { inView(it, "today", l, today) && !plannedAmong(day.rows("tasks"), it) } } else emptyList()
    val open = own.filter { !it.flag("done") }
    val done = own.size - open.size
    Card(title = stringResource(R.string.w_bento_today), trailing = if (own.isEmpty()) null else "$done/${own.size}") {
        if (own.isNotEmpty()) Bar(done / own.size.toFloat(), Modifier.padding(bottom = 6.dp), height = 4.dp)
        if (ui.on("routines") && !hides(o, "routines")) { val doc = ui.doc("routines"); routinesOf(doc, today).filter { !routineDone(doc, it.id, today) }.forEach { r -> Line(r.str("name").orEmpty(), listOfNotNull(stringResource(R.string.w_routines_totalMinutes, routineMinutes(r)), r.str("time")?.let(::minuteOfTime)?.let { clock(context, it) }).joinToString(" · "), onClick = { ui.go("routines/${r.id}") }, end = { Quiet(stringResource(R.string.w_routines_start), { ui.go("routines/${r.id}") }) }) } }
        open.sortedByDescending { it.id == day.str("keyTaskId") }.take(6).forEach { t -> key(t.id) { TickRow(t.str("text").orEmpty(), false, { tickDayTask(ui, today, t) }) } }
        sortByDue(listed).take(6).forEach { t -> key(t.id) { ListedRow(ui, t) } }
        val more = maxOf(0, open.size - 6) + maxOf(0, listed.size - 6)
        if (more > 0) Quiet(stringResource(R.string.w_bento_openMore, more), { ui.go("inbox/today") }, color = ink.muted)
        if (open.isEmpty() && listed.isEmpty()) Muted(stringResource(if (own.isEmpty()) R.string.w_bento_tasksReady else R.string.w_bento_allDone), Modifier.padding(vertical = 8.dp))
        if (ui.on("grades") && !hides(o, "grades")) ui.doc("courses").rows("courses").filter { !it.flag("archived") }.flatMap { c -> c.rows("parts").filter { it.num("score") == null && (it.str("date") ?: "9") < today && it.str("date")!! >= addDays(today, -14) }.map { c to it } }.take(3).forEach { (c, p) -> Line("${c.str("name")} · ${p.str("name")}", stringResource(R.string.w_homeOptions_todayParts_grades), onClick = { ui.go("grades/${c.id}") }) }
        if (!hides(o, "metrics")) ui.settings.rows("metrics").count { !it.flag("archived") && !isHabit(it) && day.child("metrics")?.get(it.id) == null }.let { if (it > 0) Line(pluralStringResource(R.plurals.w_bento_openMetrics, it, it), icon = Icons.Metrics, onClick = { ui.go("metrics") }) }
        if (!hides(o, "shutdown")) Line(stringResource(if (closed(day)) R.string.w_shutdownComplete else R.string.w_bento_streakRun), icon = Icons.Power, onClick = { ui.go("shutdown") })
        Adder(stringResource(R.string.w_overviewTasksAdd)) { line -> val p = parseTask(line, emptyList(), today, dates = false); ui.repo.editDay(today) { d -> d.with("tasks" to d.rows("tasks") + obj("id" to uid(), "text" to (p.str("text") ?: line), "done" to false, "estimate" to p.int("estimate"), "tags" to p["tags"])) } }
    }
}

@Composable private fun HabitsCard(ui: Ui, o: JsonObject) {
    val haptics = LocalHapticFeedback.current
    val get = { d: String -> ui.planner.doc("day:$d") }
    val today = ui.today
    val only = o.strings("only")
    val all = ui.settings.rows("metrics").filter { isHabit(it) && !it.flag("archived") && (only.isEmpty() || it.id in only) }.filter { !o.flag("due") || habitPlanned(it, today) }
    val (list, done) = habitsToday(ui.settings, today, get)
    Card(title = stringResource(R.string.w_nav_habits), trailing = if (list.isEmpty()) null else "$done/${list.size}", onClick = { ui.go("habits") }) {
        if (all.isEmpty()) Muted(stringResource(R.string.w_bento_noHabits))
        all.take(6).forEach { h ->
            key(h.id) {
                val state = habitState(h, get(today), today)
                val name = h.str("name").orEmpty()
                Row(Modifier.padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Checkbox) { haptics.performHapticFeedback(HapticFeedbackType.ToggleOn); ui.repo.editDay(today) { tickHabit(h, it) } }.semantics { contentDescription = name }, contentAlignment = Alignment.Center) {
                        val target = habitTarget(h, today)
                        Ring(if (state == HabitState.Done) 1f else if (h.str("kind") == "number" && target != null && target > 0) ((get(today)?.child("metrics")?.num(h.id) ?: 0.0) / target).toFloat() else 0f, 34.dp, 3.5.dp) { if (state == HabitState.Done) Icon(Icons.Check, null, Modifier.size(18.dp), tint = ink.hue) }
                    }
                    Text(name, Modifier.weight(1f).padding(start = 10.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { (6 downTo 0).map { addDays(today, -it) }.forEach { d -> Box(Modifier.size(9.dp).clip(CircleShape).background(if (habitState(h, get(d), d) == HabitState.Done) ink.primary else if (habitPlanned(h, d)) ink.control.copy(alpha = .5f) else ink.rule)) } }
                }
            }
        }
        if (all.size > 6) Small(pluralStringResource(R.plurals.w_bento_habitsMore, all.size - 6, all.size - 6))
    }
}

@Composable private fun FocusCard(ui: Ui) {
    val context = LocalContext.current
    val day = ui.planner.doc("day:${ui.today}")
    val m = dayFocus(day, ui.settings)
    val goal = ui.settings.rows("metrics").find { it.id == (focusSettings(ui.settings).str("metricId") ?: "deep") }?.num("target")?.times(60)?.toInt() ?: 0
    Card(Modifier.fillMaxHeight(), title = stringResource(R.string.w_bento_focus), onClick = { ui.go("focus") }) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Ring(if (goal > 0) m / goal.toFloat() else 0f, 96.dp, 8.dp) { Text(duration(context, m), style = MaterialTheme.typography.titleSmall) }
            Small(if (goal > 0 && m >= goal) stringResource(R.string.w_bento_focusComplete) else if (goal > 0) stringResource(R.string.w_fwGoalLeft, duration(context, goal - m)) else pluralStringResource(R.plurals.w_bento_focusSessions, day?.child("focus")?.rows("sessions").orEmpty().size, day?.child("focus")?.rows("sessions").orEmpty().size), Modifier.padding(top = 10.dp))
        }
    }
}

@Composable private fun StreakCard(ui: Ui) {
    val today = ui.today
    val done = { d: String -> closed(ui.planner.doc("day:$d")) }
    val run = generateSequence(if (done(today)) today else addDays(today, -1)) { addDays(it, -1) }.takeWhile(done).count()
    // the phone keeps a month at first: a run as long as that may have begun earlier
    if (run >= 28) NeedDays(ui, addDays(today, -400), today)
    Card(Modifier.fillMaxHeight(), title = stringResource(R.string.w_streak), onClick = { ui.go("shutdown") }) {
        Row(verticalAlignment = Alignment.Bottom) { Text(run.toString(), style = MaterialTheme.typography.displaySmall); Muted(stringResource(R.string.w_bento_streakUnit), Modifier.padding(start = 6.dp, bottom = 6.dp)) }
        Spacer(Modifier.height(8.dp))
        (13 downTo 0).map { addDays(today, -it) }.chunked(7).forEach { w -> Row(Modifier.padding(bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) { w.forEach { d -> Box(Modifier.size(13.dp).clip(MaterialTheme.shapes.extraSmall).background(if (done(d)) ink.primary else ink.raised).then(if (d == today && !done(d)) Modifier.border(1.5.dp, ink.hue, MaterialTheme.shapes.extraSmall) else Modifier)) } } }
        if (!done(today)) Small(stringResource(if (run > 0) R.string.w_bento_streakTonight else R.string.w_bento_streakStart), Modifier.padding(top = 4.dp))
    }
}

/** Dates of the coming days, wherever they were written down. */
fun datesAhead(ui: Ui, days: Int, hide: List<String> = emptyList()): List<Triple<String, String, String>> {
    val today = ui.today
    val end = addDays(today, days)
    val out = ArrayList<Triple<String, String, String>>()
    fun add(d: String?, text: String?, route: String) { if (d != null && d in today..end && !text.isNullOrBlank()) out += Triple(d, text, route) }
    if ("dates" !in hide) generateSequence(monthOf(today)) { addMonths(it, 1) }.takeWhile { it <= monthOf(end) }.forEach { m -> ui.doc("month:$m").rows("dates").forEach { add(it.str("date"), it.str("text"), "day/${it.str("date")}") } }
    if (ui.on("exams") && "exams" !in hide) ui.settings.rows("exams").forEach { add(it.str("date"), it.str("name"), "month/${it.str("date")?.take(7)}") }
    if (ui.on("countdown") && "countdown" !in hide) ui.settings.rows("countdowns").forEach { add(nextCountdown(it, today), it.str("name"), "countdown") }
    if (ui.on("grades") && "grades" !in hide) ui.doc("courses").rows("courses").filter { !it.flag("archived") }.forEach { c -> c.rows("parts").forEach { p -> add(p.str("date"), "${c.str("name")} · ${p.str("name")}", "grades/${c.id}") } }
    if (ui.on("bills") && "bills" !in hide) dueIn(ui.doc("bills").rows("items"), today, end).filter { !it.paid(today) }.forEach { add(it.date, it.bill.str("name"), "bills") }
    return out.distinctBy { it.first to it.second }.sortedBy { it.first }
}

@Composable private fun AheadCard(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val days = o.int("days")?.takeIf { it == 7 || it == 28 } ?: 14
    LaunchedEffect(Unit) { ui.repo.need("month:${monthOf(ui.today)}", "month:${monthOf(addDays(ui.today, 28))}") }
    val list = datesAhead(ui, days, o.strings("hide"))
    Card(title = if (days == 14) stringResource(R.string.w_bento_ahead) else stringResource(R.string.w_bento_aheadDays, days), action = stringResource(R.string.w_calendarViews_agenda) to { ui.go("agenda") }) {
        if (list.isEmpty()) Muted(stringResource(R.string.w_bento_aheadHint))
        list.take(8).forEach { (d, text, route) -> val n = daysBetween(ui.today, d); Line(text, dateText(context, d, "EEEdMMM"), if (n == 0) stringResource(R.string.today) else if (n == 1) stringResource(R.string.tomorrow) else stringResource(R.string.w_bento_inDays, n), onClick = { ui.go(route) }, end = {}) }
        val tomorrow = activeBlocks(ui.planner.day(addDays(ui.today, 1)))
        if (tomorrow.isNotEmpty()) Small(stringResource(R.string.w_bento_aheadTomorrow, clock(context, tomorrow[0].start), tomorrow.size), Modifier.padding(top = 8.dp))
    }
}

@Composable private fun RecentCard(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val n = if (o.int("days") == 14) 14 else 7
    val tasks = o.str("measure") == "tasks"
    val days = (n - 1 downTo 0).map { addDays(ui.today, -it) }
    val get = { d: String -> ui.planner.doc("day:$d") }
    val v = days.map { d -> if (tasks) get(d)?.rows("tasks").orEmpty().count { it.flag("done") } else dayFocus(get(d), ui.settings) }
    Card(title = if (n == 7) stringResource(R.string.w_bento_recent) else stringResource(R.string.w_bento_recentDays, n), trailing = if (tasks) v.sum().toString() else duration(context, v.sum())) {
        if (o.str("look") == "list") days.reversed().forEachIndexed { i, d -> Meter(dateText(context, d, "EEEE"), if (tasks) v.reversed()[i].toString() else duration(context, v.reversed()[i]), v.reversed()[i] / maxOf(1, v.max()).toFloat(), if (d == ui.today) ink.hue else ink.primary) { ui.go("day/$d") } }
        else Bars(days.map { dateText(context, it, if (n == 7) "EEE" else "EEEEE") }, listOf(v.map { if (tasks) it.toFloat() else it / 60f } to ink.hue), if (tasks) "" else stringResource(R.string.unit_h), height = 110.dp, marks = days.map { closed(get(it)) }) { ui.go("day/${days[it]}") }
    }
}

@Composable private fun WeeksCard(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val n = o.int("weeks")?.takeIf { it == 4 || it == 8 } ?: 12
    val first = weekStart(addWeeks(ui.thisWeek, 1 - n), ui.weekStart)
    NeedDays(ui, first, ui.today)
    val weeks = (0 until n).map { w -> (0..6).map { addDays(first, w * 7 + it) } }
    val sums = weeks.map { w -> w.sumOf { dayFocus(ui.planner.doc("day:$it"), ui.settings) } }
    Card(title = if (n == 12) stringResource(R.string.w_bento_weeks) else stringResource(R.string.w_bento_weeksN, n), onClick = { ui.go("year") }) {
        if (o.str("look") == "bars") Bars(weeks.map { weekNumber(weekOf(it[0], ui.weekStart)).toString() }, listOf(sums.map { it / 60f } to ink.hue), stringResource(R.string.unit_h), height = 110.dp)
        else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) { weeks.forEach { w -> Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) { w.forEach { d -> Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(MaterialTheme.shapes.extraSmall).background(if (d > ui.today) Color.Transparent else heat(heatLevel(dayFocus(ui.planner.doc("day:$d"), ui.settings))))) } } } }
        Small(if (sums.sum() == 0) stringResource(R.string.w_bento_noHistory) else stringResource(R.string.w_bento_weeksSummary, duration(context, sums.sum()), duration(context, sums.sum() / n), duration(context, sums.max())), Modifier.padding(top = 10.dp))
    }
}

@Composable private fun RoutinesCard(ui: Ui) {
    val context = LocalContext.current
    val doc = ui.doc("routines")
    val due = routinesOf(doc, ui.today)
    Card(title = stringResource(R.string.w_nav_routines), action = stringResource(R.string.w_homeCards_open) to { ui.go("routines") }) {
        if (due.isEmpty()) Muted(stringResource(R.string.w_homeCards_routinesNone))
        due.forEach { r -> val done = routineDone(doc, r.id, ui.today); Line(r.str("name").orEmpty(), listOfNotNull(stringResource(R.string.w_routines_totalMinutes, routineMinutes(r)), r.str("time")?.let(::minuteOfTime)?.let { clock(context, it) }).joinToString(" · "), end = { if (done) Icon(Icons.Check, null, tint = ink.hue) else Quiet(stringResource(R.string.w_routines_start), { ui.go("routines/${r.id}") }) }) }
    }
}

@Composable private fun BillsCard(ui: Ui) {
    val context = LocalContext.current
    val doc = ui.doc("bills")
    val today = LocalDate.now().toString()
    val c = doc.str("currency") ?: "EUR"
    val month = dueIn(doc.rows("items"), "${monthOf(today)}-01", monthDays(monthOf(today)).last())
    val left = month.filter { !it.paid(today) }.sumOf { it.bill.num("amount") ?: 0.0 }
    Card(title = stringResource(R.string.w_nav_bills), action = stringResource(R.string.w_homeCards_open) to { ui.go("bills") }) {
        Text(money(context, left, c), style = MaterialTheme.typography.titleLarge); Small(stringResource(R.string.w_homeCards_billsLeft))
        if (month.isNotEmpty()) Bar(month.count { it.paid(today) } / month.size.toFloat(), Modifier.padding(vertical = 10.dp))
        dueIn(doc.rows("items"), addDays(today, -30), addDays(today, 29)).filter { !it.paid(today) }.take(3).forEach { Line(it.bill.str("name").orEmpty(), dateText(context, it.date, "EEEdMMM"), money(context, it.bill.num("amount") ?: 0.0, c)) }
    }
}

@Composable private fun GradesCard(ui: Ui) {
    val context = LocalContext.current
    val courses = ui.doc("courses").rows("courses").filter { !it.flag("archived") }
    Card(title = stringResource(R.string.w_nav_grades), trailing = overallGrade(courses)?.let { amount(context, it) }, onClick = { ui.go("grades") }) {
        if (courses.isEmpty()) Muted(stringResource(R.string.w_homeCards_gradesNone))
        val max = ui.doc("courses").child("scale")?.num("max") ?: 100.0
        courses.take(5).forEach { c -> val a = GradeTotals(c.rows("parts")).average; Meter(c.str("name").orEmpty(), a?.let { amount(context, it) } ?: "—", ((a ?: 0.0) / max).toFloat(), ink.primary) { ui.go("grades/${c.id}") } }
    }
}

@Composable private fun TimeCard(ui: Ui) {
    val context = LocalContext.current
    val now = rememberMinute(ui.today)
    val r = remember(ui.planner.docs, now) { report(weekDays(ui.thisWeek, ui.weekStart).mapNotNull { d -> ui.planner.doc("day:$d")?.let { d to it } }, ui.today, now) }
    Card(title = stringResource(R.string.w_homeCards_timeWeek), trailing = duration(context, r.total), onClick = { ui.go("timeReport") }) {
        if (r.total == 0) Muted(stringResource(R.string.w_timeReport_empty))
        r.byProject.take(4).forEach { (n, m) -> Meter(n.ifEmpty { stringResource(R.string.w_timeReport_noProject) }, duration(context, m), m / r.byProject[0].second.toFloat()) }
        Small(stringResource(R.string.w_homeCards_timeFocus, duration(context, r.focus)))
    }
}

@Composable private fun NextDate(ui: Ui) {
    val context = LocalContext.current
    val next = (ui.settings.rows("exams").takeIf { ui.on("exams") }.orEmpty().map { it.str("name") to it.str("date") } + ui.settings.rows("countdowns").takeIf { ui.on("countdown") }.orEmpty().map { it.str("name") to nextCountdown(it, ui.today) }).filter { (it.second ?: "") >= ui.today }.minByOrNull { it.second!! }
    Card(title = stringResource(R.string.w_homeCards_nextDate), onClick = { ui.go(if (ui.on("countdown")) "countdown" else "month") }) {
        if (next == null) return@Card Muted(stringResource(R.string.w_homeCards_nextDateNone))
        val n = daysBetween(ui.today, next.second!!)
        Text(if (n == 0) stringResource(R.string.today) else pluralStringResource(R.plurals.w_homeCards_daysLeft, n, n), style = MaterialTheme.typography.headlineMedium, color = ink.hue)
        Text(next.first.orEmpty(), Modifier.padding(top = 4.dp)); Small(dateText(context, next.second!!, "EEEEdMMMM"))
    }
}

@Composable private fun MetricChart(ui: Ui, o: JsonObject) {
    val context = LocalContext.current
    val defs = ui.settings.rows("metrics").filter { it.str("kind") == "number" && !it.flag("archived") }
    val m = defs.find { it.id == o.str("metric") } ?: defs.firstOrNull()
    val n = if (o.int("days") == 30 || o.int("days") == 28) 28 else 14
    val days = (n - 1 downTo 0).map { addDays(ui.today, -it) }
    Card(title = m?.str("name") ?: stringResource(R.string.w_homeCards_metricChart), onClick = { ui.go("metrics") }) {
        if (m == null) return@Card Muted(stringResource(R.string.w_homeCards_metricNoMetrics))
        val v = days.map { ui.planner.doc("day:$it")?.child("metrics")?.num(m.id) }
        if (v.all { it == null }) return@Card Muted(stringResource(R.string.w_homeCards_metricNone))
        Bars(days.mapIndexed { i, d -> if (i % 7 == 0) dateText(context, d, "dMMM") else "" }, listOf(v.map { (it ?: 0.0).toFloat() } to ink.hue), m.str("unit").orEmpty(), height = 110.dp, goal = m.num("target")?.toFloat(), spoken = days.map { dateText(context, it, "dMMMM") })
        Small("${amount(context, v.filterNotNull().average())} ${m.str("unit").orEmpty()} · ${stringResource(R.string.w_homeCards_metricAverage, n)}", Modifier.padding(top = 8.dp))
    }
}

/** Which cards stand on the overview, in what order, and what each of them shows. */
@Composable private fun HomeSheet(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    val future = (ui.settings.child("home")?.int("version") ?: 1) > 1
    val layout = layoutOf(ui.settings)
    var open by remember { mutableStateOf<String?>(null) }
    fun save(cards: List<JsonObject>) = ui.repo.edit("settings") { s -> s.with("home" to (s.child("home")?.takeIf { it.int("version") == 1 } ?: obj("version" to 1)).with("cards" to cards)) }
    Sheet(onClose, stringResource(R.string.w_homeEdit_toolbar)) {
        if (future) return@Sheet Muted(stringResource(R.string.w_homeEdit_future))
        val shown = layout.filter { c -> !c.flag("hidden") && HomeCard.entries.any { it.id == c.id && it.feature(ui.settings) } }
        Column {
            Small(stringResource(R.string.w_homeEdit_shown))
            Sortable(shown, { ids -> save(ids.mapNotNull { id -> layout.find { it.id == id } } + layout.filter { it.id !in ids }) }) { c ->
                val card = HomeCard.entries.first { it.id == c.id }
                Row(Modifier.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Text(stringResource(card.title)); Small(stringResource(card.about)) }
                    if (card in WITH_OPTIONS) Tool(Icons.Settings, stringResource(R.string.w_homeOptions_title), { open = card.id }, tint = ink.muted)
                    Tool(Icons.Close, stringResource(R.string.w_homeEdit_hide), { save(layout.change(c.id) { it.with("hidden" to true) }) }, tint = ink.muted)
                }
            }
            Small(stringResource(R.string.hold_to_move), Modifier.padding(vertical = 8.dp))
        }
        Column {
            Small(stringResource(R.string.w_homeEdit_addCards))
            HomeCard.entries.filter { c -> c.feature(ui.settings) && shown.none { it.id == c.id } }.forEach { c ->
                Line(stringResource(c.title), stringResource(c.about), onClick = { save(if (layout.any { it.id == c.id }) (layout.filter { it.id != c.id } + layout.first { it.id == c.id }.with("hidden" to false)) else layout + obj("id" to c.id, "size" to c.size, "hidden" to false, "options" to obj())) }, end = { Icon(Icons.Plus, null) })
            }
        }
        Quiet(stringResource(R.string.w_personalize_resetHome), { val was = ui.settings["home"]; ui.saveSettings("home" to null); ui.undo(context.getString(R.string.w_personalize_resetHome)) { ui.saveSettings("home" to was) } }, color = ink.muted)
    }
    val c = layout.find { it.id == open } ?: return
    val o = c.child("options") ?: obj()
    fun set(vararg f: Pair<String, Any?>) = save(layout.change(c.id) { it.with("options" to o.with(*f)) })
    @Composable fun <T> pick(label: Int, options: List<Pair<T, String>>, now: T, key: String) = Column { Small(stringResource(label), Modifier.padding(bottom = 4.dp)); Segments(options, now, { set(key to it) }) }
    @Composable fun parts(list: List<Pair<String, Int>>) = Column { Small(stringResource(R.string.w_homeOptions_show)); list.forEach { (k, n) -> SwitchRow(stringResource(n), !hides(o, k), { on -> set("hide" to if (on) o.strings("hide") - k else o.strings("hide") + k) }) } }
    fun n(vararg x: Int) = x.map { it to it.toString() }
    Sheet({ open = null }, stringResource(HomeCard.entries.first { it.id == c.id }.title)) {
        when (c.id) {
            "hello" -> parts(listOf("next" to R.string.w_homeOptions_hello_next, "week" to R.string.w_homeOptions_hello_week))
            "timeline" -> pick(R.string.w_homeOptions_show, listOf("work" to stringResource(R.string.w_homeOptions_timeline_work), "now" to stringResource(R.string.w_homeOptions_timeline_now), "day" to stringResource(R.string.w_homeOptions_timeline_day)), o.str("view") ?: "work", "view")
            "today" -> parts(listOf("routines" to R.string.w_homeOptions_todayParts_routines, "grades" to R.string.w_homeOptions_todayParts_grades, "metrics" to R.string.w_homeOptions_todayParts_metrics, "shutdown" to R.string.w_homeOptions_todayParts_shutdown, "inbox" to R.string.w_homeOptions_todayParts_inbox))
            "ahead" -> { pick(R.string.w_homeOptions_days, n(7, 14, 28), o.int("days") ?: 14, "days"); parts(listOf("grades" to R.string.w_homeOptions_sources_grades, "exams" to R.string.w_homeOptions_sources_exams, "dates" to R.string.w_homeOptions_sources_dates, "countdown" to R.string.w_homeOptions_sources_countdown, "bills" to R.string.w_homeOptions_sources_bills)) }
            "recent" -> { pick(R.string.w_homeOptions_days, n(7, 14), o.int("days") ?: 7, "days"); pick(R.string.w_homeOptions_measure, listOf("focus" to stringResource(R.string.w_homeOptions_recent_focus), "tasks" to stringResource(R.string.w_homeOptions_recent_tasks)), o.str("measure") ?: "focus", "measure"); pick(R.string.w_homeOptions_look, listOf("bars" to stringResource(R.string.w_homeOptions_recent_bars), "list" to stringResource(R.string.w_homeOptions_recent_list)), o.str("look") ?: "bars", "look") }
            "weeks" -> { pick(R.string.w_homeOptions_weeks, n(4, 8, 12), o.int("weeks") ?: 12, "weeks"); pick(R.string.w_homeOptions_look, listOf("heat" to stringResource(R.string.w_homeOptions_weeksLook_heat), "bars" to stringResource(R.string.w_homeOptions_weeksLook_bars)), o.str("look") ?: "heat", "look") }
            "habits" -> { SwitchRow(stringResource(R.string.w_homeOptions_habits_due), o.flag("due"), { set("due" to it) }); Column { Small(stringResource(R.string.w_homeOptions_show)); val only = o.strings("only"); ui.settings.rows("metrics").filter { isHabit(it) && !it.flag("archived") }.forEach { h -> val all = ui.settings.rows("metrics").filter { isHabit(it) && !it.flag("archived") }.map { it.id }; val now = only.ifEmpty { all }; SwitchRow(h.str("name").orEmpty(), h.id in now, { on -> set("only" to (if (on) now + h.id else now - h.id).let { if (it.size == all.size) null else it }) }) } } }
            "metricChart" -> { Picker(stringResource(R.string.w_homeOptions_metric), ui.settings.rows("metrics").filter { it.str("kind") == "number" && !it.flag("archived") }.map { it.id to it.str("name").orEmpty() }, o.str("metric").orEmpty(), { set("metric" to it) }); pick(R.string.w_homeOptions_days, n(14, 28), if ((o.int("days") ?: 14) > 14) 28 else 14, "days") }
        }
    }
}
private val WITH_OPTIONS = setOf(HomeCard.Hello, HomeCard.Timeline, HomeCard.Today, HomeCard.Ahead, HomeCard.Recent, HomeCard.Weeks, HomeCard.Habits, HomeCard.MetricChart)

// ---- search ----

private val KINDS_FOUND = listOf("day-note" to R.string.w_historySearch_kinds_day_note, "note" to R.string.w_historySearch_kinds_note, "block" to R.string.w_historySearch_kinds_block, "task" to R.string.w_historySearch_kinds_task, "goal" to R.string.w_historySearch_kinds_goal, "inbox" to R.string.w_historySearch_kinds_inbox,
    "list" to R.string.w_historySearch_kinds_list, "card" to R.string.w_historySearch_kinds_card, "countdown" to R.string.w_historySearch_kinds_countdown, "exam" to R.string.w_historySearch_kinds_exam, "grades" to R.string.w_historySearch_kinds_grades, "routines" to R.string.w_historySearch_kinds_routines, "bills" to R.string.w_historySearch_kinds_bills)

@Composable fun Search(ui: Ui) {
    val context = LocalContext.current
    var query by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("") }
    var kind by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf<String?>(null) }
    var asked by remember { mutableStateOf("") }
    val searching = query.trim().length >= 2
    LaunchedEffect(query) { kotlinx.coroutines.delay(220); asked = if (searching) query.trim() else "" }
    val answer = if (asked.isEmpty()) null else if (ui.planner.local) {
        produceState<JsonArray?>(null, asked, ui.planner.docs) {
            value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { ui.planner.localSearch(asked) }
        }.value
    } else rememberCall(ui, "api/search", mapOf("q" to asked)) as? JsonArray
    val found = answer?.filterIsInstance<JsonObject>().orEmpty().distinctBy { Triple(it["key"], it["kind"], it["title"]) }.filter { r -> r.str("kind").let { it !in setOf("grades", "routines", "bills") || ui.on(it!!) } }
    fun dateOf(d: String): String = when { d.length == 10 -> dateText(context, d, "EEEEdMMMMy"); "-W" in d -> "${context.getString(R.string.w_weekN, weekNumber(d))}, ${d.take(4)}"; "-Q" in d -> quarterName(context, d); d.length == 7 -> dateText(context, "$d-01", "LLLLy"); else -> d }
    Screen(ui, stringResource(R.string.w_historySearch_title)) {
        SearchField(query, { query = it }, stringResource(R.string.w_historySearch_placeholder), focus = true)
        if (!searching) return@Screen Muted(stringResource(R.string.w_historySearch_sub), Modifier.padding(4.dp))
        val kinds = KINDS_FOUND.filter { (k, _) -> found.any { it.str("kind") == k } }
        if (kinds.size > 1) ChipRow(Modifier.padding(bottom = 12.dp)) { Choice(stringResource(R.string.w_historySearch_all), kind == null) { kind = null }; kinds.forEach { (k, n) -> Choice("${stringResource(n)}  ${found.count { it.str("kind") == k }}", kind == k) { kind = if (kind == k) null else k } } }
        if (answer == null) return@Screen Muted(stringResource(R.string.w_historySearch_loading), Modifier.padding(4.dp))
        val shown = found.filter { kind == null || it.str("kind") == kind }
        if (shown.isEmpty()) Card { Empty(stringResource(R.string.w_historySearch_none)) }
        shown.groupBy { it.str("date").orEmpty() }.forEach { (d, list) ->
            Card(title = if (d.isEmpty()) stringResource(R.string.w_historySearch_undated) else dateOf(d)) {
                list.forEach { r -> Line(r.str("title").orEmpty().ifEmpty { r.str("snippet").orEmpty() }, listOfNotNull(KINDS_FOUND.find { it.first == r.str("kind") }?.let { stringResource(it.second) }, r.str("snippet")?.takeIf { it != r.str("title") }).joinToString(" · ").take(160), onClick = { ui.go(routeOf(r.str("href").orEmpty())) }) }
            }
        }
    }
}
/** The app's route for an address of the web client. */
private fun routeOf(href: String): String {
    val path = href.substringBefore('?').substringBefore('#').trim('/')
    val query = href.substringAfter('?', "").split('&').associate { it.substringBefore('=') to it.substringAfter('=', "") }
    return when (path.substringBefore('/')) { "tasks" -> "inbox/" + path.substringAfter('/', "all"); "time" -> "timeReport"; "grades" -> "grades" + (query["course"]?.let { "/$it" } ?: ""); "routines" -> "routines"; "" -> "home"; else -> path }
}
