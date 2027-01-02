package sc.app.ui

import android.content.Context
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.math.roundToInt

fun kindName(kind: String?): Int = when (kind) {
    "shallow" -> R.string.kind_shallow
    "meeting" -> R.string.kind_meeting
    "overflow" -> R.string.kind_overflow
    "personal" -> R.string.kind_personal
    else -> R.string.kind_deep
}

/** The minute of `date` it is now, kept current while the screen is open. */
@Composable fun rememberMinute(date: String): Int {
    val minute by produceState(minuteOf(LocalDateTime.now(), date), date) { while (true) { value = minuteOf(LocalDateTime.now(), date); delay(10_000) } }
    return minute
}

/** The hours the plan shows: the workday, and whatever a block needs beyond it. */
class Hours(settings: JsonObject, day: Doc) {
    private val blocks = day.rows("columns").flatMap { it.rows("blocks") }
    val whole = day.bool("wholeDay") ?: settings.flag("wholeDay")
    private val start = settings.int("dayStart") ?: 0
    val from = minOf(if (whole) start else (settings.int("startHour") ?: 9) * 60, blocks.minOfOrNull { it.start } ?: 1440) / 60 * 60
    val to = maxOf(if (whole) 1440 + start else if (start > 0) maxOf((settings.int("endHour") ?: 17) * 60, 1440 + start) else (settings.int("endHour") ?: 17) * 60, ((blocks.maxOfOrNull { it.end } ?: 0) + 59) / 60 * 60)
    /** nothing is planned before this: a redrawn day begins where it was redrawn */
    val floor = maxOf(from, day.rows("columns").lastOrNull()?.int("from") ?: from)
}

@Composable fun Today(ui: Ui, date: String) {
    val context = LocalContext.current
    val today = ui.today
    val day = ui.planner.day(date)
    val s = ui.settings
    var part by rememberSaveable { mutableStateOf("plan") }
    var editing by remember(date) { mutableStateOf<JsonObject?>(null) }
    var sheet by remember(date) { mutableStateOf<String?>(null) }
    LaunchedEffect(date) { ui.repo.need("day:$date"); ui.repo.need("week:${weekOf(date, ui.weekStart)}"); ui.repo.need("day:${addDays(date, -7)}", "day:${addDays(date, 7)}"); ui.repo.needEvents(addDays(date, -7), addDays(date, 7)) }
    val events by ui.repo.events.collectAsStateWithLifecycle()
    val timed = events[date].orEmpty().filter { !it.flag("allDay") && !it.flag("declined") }
    val blocks = activeBlocks(day)
    val hours = Hours(s, day)
    val now = rememberMinute(date)
    val columns = day.rows("columns")

    val listed = if (ui.on("inbox")) ui.planner.inbox.rows("items").filter { !plannedAmong(day.rows("tasks"), it) } else emptyList()
    val open = day.rows("tasks").count(::isActive) + listed.count { it.str("due") == date && isActive(it) }
    val running = blocks.find { date == today && now in it.start until it.end }
    val next = blocks.find { it.start > now }
    val name = { b: JsonObject -> b.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) } }
    // the one thing to know about this day
    val sub = when {
        date > today -> if (blocks.isEmpty()) stringResource(R.string.w_nothingBlocked) else pluralStringResource(R.plurals.w_futureSummary, blocks.size, blocks.size, duration(context, minutesOfKind(day, "deep")))
        date < today -> stringResource(R.string.deep_planned, duration(context, minutesOfKind(day, "deep"))) + if (closed(day)) " · " + stringResource(R.string.w_shutdownComplete) else ""
        closed(day) -> stringResource(R.string.w_shutdownComplete)
        blocks.isEmpty() -> stringResource(R.string.w_noBlocksYet)
        running == null && next != null -> stringResource(R.string.next_at, clock(context, next.start), name(next))
        running == null -> stringResource(R.string.plan_over)
        else -> stringResource(R.string.deep_planned, duration(context, minutesOfKind(day, "deep")))
    }
    fun blank(start: Int, end: Int = start + (s.int("defaultBlockMinutes") ?: 60)) = newBlock(start, minOf(end, hours.to))
    fun add() { val slot = freeSlot(blocks + timed, if (date == today) maxOf(hours.floor, now) else hours.floor, hours.to, s.int("defaultBlockMinutes") ?: 60); editing = if (slot != null) newBlock(slot.first, slot.second) else blank(hours.floor) }
    fun to(d: String) = ui.swap(if (d == today) "day" else "day/$d")

    Screen(ui, if (date == today) stringResource(R.string.today) else dateText(context, date, "dMMMM"), listOf(dateText(context, date, if (date == today) "EEEEdMMMM" else "EEEE"), sub).filter { it.isNotEmpty() }.joinToString(" · "), bones = Bones.Hours, needs = "day:$date|day:$date", actions = {
        ViewMenu(ui, "day", date)
        val off = daysOff(s, date).isNotEmpty()
        Menu(stringResource(R.string.w_dayActions), listOfNotNull(
            stringResource(R.string.w_addBlock) to ::add,
            if (blocks.isNotEmpty() && columns.size < MAX_COLUMNS && date >= today) stringResource(R.string.w_reviseFromNow) to { sheet = "revise" } else null,
            if (columns.size > 1) stringResource(R.string.w_undoRevision) to { val was = day; ui.repo.editDay(date, ::undoRevision); ui.undo(context.getString(R.string.w_undoRevision)) { ui.repo.editDay(date) { it.with("columns" to was["columns"]) } } } else null,
            stringResource(R.string.w_tplTitle) to { sheet = "templates" },
            if (date >= today && !closed(day)) stringResource(R.string.w_draftButton) to { sheet = "draft" } else null,
            stringResource(if (hours.whole) R.string.w_showWorkHours else R.string.w_showWholeDay) to { ui.repo.editDay(date) { it.with("wholeDay" to !hours.whole) } },
            if (day.bool("wholeDay") != null) stringResource(R.string.w_resetDayHours) to { ui.repo.editDay(date) { it.with("wholeDay" to null) } } else null,
            stringResource(if (off) R.string.w_dayOff_remove else R.string.w_dayOff_make) to { ui.repo.edit("settings") { x -> x.with("exceptions" to toggleDayOff(x, date, context.getString(R.string.w_dayOff_title))) } },
            stringResource(R.string.w_shutdownRitual) to { ui.go("shutdown/$date") },
        ), tint = ink.text)
    }, swipe = { to(addDays(date, -1)) } to { to(addDays(date, 1)) }) {
        WeekStrip(ui, date, ::to)
        if (date == today && ui.on("values")) valueOfWeek(s, ui.thisWeek, ui.weekStart, ui.thisWeek)?.let { v ->
            val words = listOf("${stringResource(R.string.w_values_thisWeek)}: ${v.str("name").orEmpty()}", noteOf(context, v)).filter { it.isNotEmpty() }.joinToString(" · ")
            Text(words, Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).clickable(role = Role.Button) { ui.go("values/${ui.thisWeek}") }.padding(horizontal = 4.dp, vertical = 12.dp), color = ink.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DayNotes(ui, date, day, blocks, timed, now)
        Segments(listOf("plan" to stringResource(R.string.plan), "tasks" to if (open > 0) stringResource(R.string.tasks_n, open) else stringResource(R.string.tasks), "day" to stringResource(R.string.w_notes)), part, { part = it }, Modifier.padding(bottom = 12.dp))
        when (part) {
            "tasks" -> DayTasks(ui, date, day, listed)
            "day" -> DayPage(ui, date, day)
            else -> {
                if (running != null) NowCard(ui, running, now, day)
                Plan(ui, date, day, hours, timed, { editing = it }, { editing = blank(it) }) { sheet = "free" }
            }
        }
    }
    editing?.let { BlockSheet(ui, date, day, it, hours) { editing = null } }
    when (sheet) {
        "revise" -> ReviseSheet(ui, date, day, hours, now) { sheet = null }
        "templates" -> TemplatesSheet(ui, date, day, hours) { sheet = null }
        "draft" -> DraftSheet(ui, date, day, hours, now, timed) { sheet = null }
        "free" -> FreeSheet(ui, date, day, hours, now, timed, { sheet = null }) { sheet = null; editing = it }
    }
}

/** The week around the day, one tap to any of it; a flick goes a week further. */
@Composable private fun WeekStrip(ui: Ui, date: String, onDate: (String) -> Unit) {
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth().padding(bottom = 14.dp).swipe({ onDate(addDays(date, -7)) }, { onDate(addDays(date, 7)) }), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        weekDays(weekOf(date, ui.weekStart), ui.weekStart).forEach { d ->
            val on = d == date
            val today = d == ui.today
            val doc = ui.planner.doc("day:$d")
            val words = dateText(context, d, "EEEEdMMMM")
            Column(Modifier.weight(1f).clip(MaterialTheme.shapes.medium).background(if (on) ink.primary else Color.Transparent).clickable(role = Role.Tab) { onDate(d) }.semantics(mergeDescendants = true) { contentDescription = words }.padding(vertical = 9.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(dateText(context, d, "EEEEE"), style = MaterialTheme.typography.labelSmall, color = if (on) ink.onPrimary else ink.muted)
                Text(d.takeLast(2).toInt().toString(), Modifier.padding(vertical = 2.dp), style = MaterialTheme.typography.titleMedium, color = if (on) ink.onPrimary else if (today) ink.hue else ink.text)
                // closed days are full, days with a plan a ring
                Box(Modifier.size(5.dp).clip(CircleShape).background(if (closed(doc)) (if (on) ink.onPrimary else ink.primary) else if (activeBlocks(doc).isNotEmpty() || ui.planner.day(d).rows("columns").lastOrNull()?.rows("blocks").orEmpty().isNotEmpty()) (if (on) ink.muted else ink.control) else Color.Transparent))
            }
        }
    }
}

/** What stands above the plan: a day off, a week not planned yet, unfinished tasks of the last days, too much on the day. */
@Composable private fun DayNotes(ui: Ui, date: String, day: Doc, blocks: List<JsonObject>, events: List<JsonObject>, now: Int) {
    val context = LocalContext.current
    val today = ui.today
    val s = ui.settings
    daysOff(s, date).forEach { e -> Muted("${stringResource(R.string.w_dayOff_title)}${e.str("label")?.ifEmpty { null }?.let { ": $it" }.orEmpty()}", Modifier.padding(start = 4.dp, bottom = 12.dp)) }
    if (date == today) {
        val week = ui.thisWeek
        val review = reviewDue(s, ui.weekStart, today)
        if (review) Once("review-$today") { close -> Text(stringResource(R.string.w_review_prompt)); Row(Modifier.padding(top = 10.dp)) { Primary(stringResource(R.string.w_review_open), { ui.go("review/$week") }); Quiet(stringResource(R.string.w_weekPlan_later), close, color = ink.muted) } }
        if (weekdayOf(today) <= 1 && ui.planner.doc("week:$week")?.str("plannedAt") == null) Once("weekplan-$week") { close -> Text(stringResource(R.string.w_weekPlan_nudge)); Row(Modifier.padding(top = 10.dp)) { Primary(stringResource(R.string.w_weekPlan_start), { ui.go("plan/$week") }); Quiet(stringResource(R.string.w_weekPlan_later), close, color = ink.muted) } }
        Carry(ui, today)
        Drift(ui, date, day)
    }
    if (date < today) return
    val base = baseline(today) { ui.planner.doc("day:$it") }
    val planned = minutesOfKind(day, "deep")
    if (base != null && overCapacity(planned, base.perDay)) Once("capacity-day-$date") { close -> Muted(stringResource(R.string.w_capacity_day, duration(context, planned), duration(context, base.perDay.toInt()))); Quiet(stringResource(R.string.w_capacity_dismiss), close, color = ink.muted) }
    val work = unionMinutes(blocks.filter { it.str("kind") != "personal" }.map { it.span })
    if ((s.num("dailyWorkloadHours") ?: 0.0) > 0 && work > s.num("dailyWorkloadHours")!! * 60) Small(stringResource(R.string.w_researchSettings_warning), Modifier.padding(start = 4.dp, bottom = 10.dp), color = ink.negative)
    if (date == today && !closed(day)) forecast(maxOf(now, day.rows("columns").lastOrNull()?.int("from") ?: 0), blocks, day.rows("tasks"), events.map { it.span }, s).let { f ->
        val late = (f.finish ?: 0) - f.close
        if (f.finish != null && late > 0) Small(stringResource(R.string.w_forecast_overrun, clock(context, f.finish ?: 0), late), Modifier.padding(start = 4.dp, bottom = 12.dp))
    }
    val floor = maxOf(now.takeIf { date == today } ?: 0, day.rows("columns").lastOrNull()?.int("from") ?: 0)
    val after = s.int("suggestBreakAfter") ?: 120
    if (!closed(day)) longRuns(blocks, after).filter { it.end > floor }.take(1).forEach { run ->
        val with = insertBreak(blocks, run, after, 10, Hours(s, day).to, floor) ?: return@forEach
        Once("break-$date-${run.start}") { close ->
            Muted(stringResource(R.string.w_focusRun, duration(context, run.end - run.start), clock(context, run.start), clock(context, run.end)))
            Row { Quiet(stringResource(R.string.w_addFocusBreak), { ui.repo.editDay(date) { d -> changeBlocks(d) { with } }; close(); ui.undo(context.getString(R.string.w_focusBreakAdded)) { ui.repo.editDay(date) { d -> changeBlocks(d) { blocks } } } }); Quiet(stringResource(R.string.w_capacity_dismiss), close, color = ink.muted) }
        }
    }
}

/** Open tasks of the last seven days: offered to today, or brought by themselves when the settings say so. */
@Composable private fun Carry(ui: Ui, today: String) {
    val context = LocalContext.current
    val left = (1..7).map { addDays(today, -it) }.mapNotNull { d -> ui.planner.doc("day:$d")?.rows("tasks")?.filter { isOpen(it) && !it.str("text").isNullOrBlank() }?.ifEmpty { null }?.let { d to it } }
    if (left.isEmpty()) return
    var deciding by remember { mutableStateOf(false) }
    val all = left.reversed().flatMap { (d, l) -> l.map { it.with("since" to (it.str("since") ?: d)) } }
    fun bring(moving: List<JsonObject>, back: List<JsonObject> = emptyList(), gone: List<JsonObject> = emptyList()) {
        if (back.isNotEmpty() || gone.isNotEmpty()) ui.repo.edit("inbox") { b -> settle(b, back, gone, ui.today, iso(System.currentTimeMillis())) }
        ui.repo.editDay(today) { d -> d.with("tasks" to moving.filterIndexed { i, m -> !alreadyOn(d.rows("tasks"), m) && !alreadyOn(moving.take(i), m) }.map { it.with("deferCount" to (it.int("deferCount") ?: 0) + 1) } + d.rows("tasks")) }
        left.forEach { (d, l) -> ui.repo.editDay(d) { x -> x.with("tasks" to x.rows("tasks").filter { t -> l.none { it.id == t.id } }) } }
    }
    fun start() { if (all.any { (it.int("deferCount") ?: 0) >= 3 }) deciding = true else bring(all) }
    val auto = ui.settings.str("carryTasks") == "auto"
    if (auto) LaunchedEffect(today) { bring(all) } else Once("carry-$today") { close ->
        val yesterday = left[0].first == addDays(today, -1)
        Text(pluralStringResource(R.plurals.w_carryOffer, all.size, all.size, if (yesterday) stringResource(R.string.w_yesterday) else dateText(context, left[0].first, "dMMM")))
        Row(Modifier.padding(top = 10.dp)) { Primary(stringResource(R.string.w_carryBring), ::start); Quiet(stringResource(R.string.w_carryLeave), close, color = ink.muted) }
    }
    if (deciding) DeferDialog(all.filter { (it.int("deferCount") ?: 0) >= 3 }, { deciding = false }) { back, gone -> bring(all.filter { (it.int("deferCount") ?: 0) < 3 }, back, gone) }
}

/** Blocks made from calendar events that were moved or dropped since: follow the calendar, or keep the plan. */
@Composable private fun Drift(ui: Ui, date: String, day: Doc) {
    val context = LocalContext.current
    val events by ui.repo.events.collectAsStateWithLifecycle()
    for (b in activeBlocks(day)) {
        val src = b.child("source") ?: continue
        val was = src.int("start") ?: continue
        if (events[date] == null || src.str("calendar").orEmpty().let { cal -> !cal.startsWith("nc-") && ui.settings.rows("calendars").none { it.id == cal } }) continue
        val now = (-7..7).map { addDays(date, it) }.firstNotNullOfOrNull { d -> events[d].orEmpty().find { it.str("cal") == src.str("calendar") && eventId(it) == src.str("uid") }?.let { d to it } }
        if (now != null && now.first == date && now.second.start == was && now.second.end == src.int("end")) continue
        // an event that is nowhere near any more may only lie outside the days that were fetched
        if (now == null && events[addDays(date, -7)] == null) continue
        fun change(f: (JsonObject) -> JsonObject?) = ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.mapNotNull { if (it.id == b.id) f(it) else it } } }
        Card {
            val title = b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }
            Text(if (now == null) "$title: ${stringResource(R.string.w_calDrift_gone)}" else stringResource(R.string.w_calDrift_moved, title, "${clock(context, was)}–${clock(context, src.end)}", (if (now.first == date) "" else dateText(context, now.first, "EEEdMMM") + " ") + "${clock(context, now.second.start)}–${clock(context, now.second.end)}"))
            Row(Modifier.padding(top = 8.dp)) {
                if (now == null) Quiet(stringResource(R.string.w_calDrift_remove), { change { null } }) else Quiet(stringResource(R.string.w_calDrift_update), {
                    val moved = b.with("start" to now.second.start, "end" to now.second.end, "source" to src.with("date" to now.first, "start" to now.second.start, "end" to now.second.end))
                    if (now.first == date) change { moved } else { ui.repo.editDay(now.first) { d -> changeBlocks(d) { it + moved } }; change { null } }
                })
                Quiet(stringResource(R.string.w_calDrift_keep), { change { it.with("source" to if (now != null && now.first == date) src.with("start" to now.second.start, "end" to now.second.end) else null) } }, color = ink.muted)
            }
        }
        return
    }
}

/** The block under way, how much of it is left, and one tap into focus on it. */
@Composable private fun NowCard(ui: Ui, b: JsonObject, now: Int, day: Doc) {
    val context = LocalContext.current
    Card {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Text(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Small("${clock(context, b.start)}–${clock(context, b.end)} · ${stringResource(R.string.w_bento_left, duration(context, b.end - now))}")
            }
            val active = activeFocus(ui.planner.doc("day:${ui.planner.focusDay}")) != null
            if (b.str("kind") != "personal") Primary(stringResource(if (active) R.string.w_openFocus else R.string.w_homeOptions_recent_focus), {
                if (!active) Focus.start(ui.repo, b.id, b.str("label").orEmpty(), focusSettings(ui.settings).int("focusMin") ?: 25, false)
                ui.go("focus")
            })
        }
        Bar((now - b.start) / (b.end - b.start).toFloat(), Modifier.padding(top = 12.dp))
        b.str("resumeNote")?.let { Small(it, Modifier.padding(top = 8.dp)) }
        check(day.isNotEmpty())
    }
}

/** Blocks that overlap stand side by side: (lane, lanes) for each. */
private fun lanes(blocks: List<JsonObject>): Map<String, Pair<Int, Int>> {
    val out = HashMap<String, Pair<Int, Int>>()
    var cluster = ArrayList<Pair<JsonObject, Int>>()
    var end = -1
    fun flush() { val n = (cluster.maxOfOrNull { it.second } ?: 0) + 1; cluster.forEach { out[it.first.id] = it.second to n }; cluster = ArrayList() }
    for (b in blocks) {
        if (b.start >= end) flush()
        val used = cluster.filter { it.first.end > b.start }.map { it.second }
        cluster += b to generateSequence(0) { it + 1 }.first { it !in used }
        end = maxOf(end, b.end)
    }
    flush()
    return out
}

@Composable private fun ColumnScope.Plan(ui: Ui, date: String, day: Doc, hours: Hours, events: List<JsonObject>, onOpen: (JsonObject) -> Unit, onNew: (Int) -> Unit, onFree: () -> Unit) {
    val context = LocalContext.current
    val columns = day.rows("columns")
    var shown by rememberSaveable(date, columns.size) { mutableIntStateOf(columns.lastIndex) }
    val blocks = activeBlocks(day)
    val s = ui.settings
    // what the day adds up to; the free time opens to be filled
    val busy = blocks.map { it.span } + events.map { it.span }
    val floor = if (date == ui.today) maxOf(hours.floor, rememberMinute(date)) else hours.floor
    val free = freeIntervals(busy, floor, hours.to).sumOf { it.second - it.first }
    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        @Composable fun sum(name: Int, m: Int, onClick: (() -> Unit)? = null) = Column(Modifier.weight(1f).then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)) { Text(duration(context, m), style = MaterialTheme.typography.titleMedium); Small(stringResource(name) + if (onClick != null) " ›" else "") }
        sum(R.string.w_deep, minutesOfKind(day, "deep")); sum(R.string.w_shallow, minutesOfKind(day, "shallow")); sum(R.string.w_open, free, onFree)
    }
    if (columns.size > 1) Segments(columns.indices.map { it to if (it == 0) stringResource(R.string.w_plan) else stringResource(R.string.w_revShort, it) }, shown, { shown = it }, Modifier.padding(bottom = 12.dp))
    if (blocks.isEmpty() && columns.size == 1 && date >= ui.today) Starters(ui, date, day, hours)
    val offered = events.filter { e -> e.end > hours.floor && date >= ui.today && columns.flatMap { it.rows("blocks") }.none { b -> b.child("source")?.let { it.str("calendar") == e.str("cal") && it.str("uid") == eventId(e) } == true } }
    if (offered.isNotEmpty()) Quiet(stringResource(R.string.w_calBlockOut, offered.size), {
        val add = ArrayList<JsonObject>()
        offered.forEach { e -> if ((blocks + add).none { it.start < e.end && it.end > e.start }) add += eventBlock(e, date, hours) }
        ui.repo.editDay(date) { d -> changeBlocks(d) { it + add } }
        ui.undo(context.getString(R.string.w_calBatchResult, add.size, offered.size - add.size)) { ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.filter { b -> add.none { it.id == b.id } } } } }
    })
    ui.repo.events.collectAsStateWithLifecycle().value[date].orEmpty().filter { it.flag("allDay") }.let { l -> if (l.isNotEmpty()) Choices(Modifier.padding(bottom = 8.dp)) { l.forEach { Chip(it.str("title").orEmpty()) } } }
    Timeline(ui, date, day, hours, columns.getOrNull(shown)?.takeIf { shown < columns.lastIndex }, offered, onOpen, onNew)
    if (s.rows("columns").isEmpty()) Small(stringResource(R.string.plan_hint), Modifier.padding(start = 4.dp))
}

fun eventBlock(e: JsonObject, date: String, hours: Hours): JsonObject = newBlock(maxOf(hours.floor, e.start), minOf(hours.to, e.end).coerceAtLeast(maxOf(hours.floor, e.start) + 5), e.str("title").orEmpty(), "shallow")
    .with("note" to listOf(e.str("location"), e.str("description")).filter { !it.isNullOrBlank() }.joinToString("\n").take(1000), "source" to obj("calendar" to e["cal"], "uid" to eventId(e), "date" to date, "start" to e.start, "end" to e.end))

/** An empty day has something to begin from: its template, or an example while the planner is new. */
@Composable private fun Starters(ui: Ui, date: String, day: Doc, hours: Hours) {
    val context = LocalContext.current
    val s = ui.settings
    val template = s.rows("templates").find { weekdayOf(date) in it.ints("days") && daysOff(s, date).none { e -> e.str("applies") == "all" || it.id in e.strings("applies") } }
    if (template != null) return Primary(stringResource(R.string.w_tplApplyNamed, template.str("name").orEmpty()), { ui.repo.editDay(date) { applyTemplate(it, template, hours.floor) } }, Modifier.fillMaxWidth().padding(bottom = 12.dp))
    val since = s.str("setupAt") ?: return
    if (s.rows("templates").isNotEmpty() || date > addDays(since, 3)) return
    val from = maxOf(hours.floor, if (date == ui.today) minuteOf(LocalDateTime.now(), date) else 0)
    if (hours.to - from < 120) return
    Secondary(stringResource(R.string.w_starterDay_offer), {
        val uses = s.child("profile")?.strings("uses").orEmpty()
        val main = mapOf("school" to R.string.w_starterDay_labels_study, "work" to R.string.w_starterDay_labels_focus, "projects" to R.string.w_starterDay_labels_project, "personal" to R.string.w_starterDay_labels_home)
        val picks = uses.mapNotNull { main[it] }
        fun kind(n: Int) = if (n == R.string.w_starterDay_labels_home) "personal" else if (n == R.string.w_starterDay_labels_small) "shallow" else "deep"
        val first = picks.getOrNull(0) ?: R.string.w_starterDay_labels_focus
        val second = picks.getOrNull(1) ?: R.string.w_starterDay_labels_small
        val out = ArrayList<JsonObject>()
        var at = (from + 14) / 15 * 15
        var eaten = at > 810
        for ((n, m) in listOf(first to 90, null to 15, second to 60, null to 15, first to 60)) {
            if (n == null) { at += m; continue }
            if (!eaten && at + m > 750 && at >= 660) { if (at + 45 > hours.to) break; out += newBlock(at, at + 45, context.getString(R.string.w_starterDay_labels_meal), "personal"); at += 45; eaten = true }
            if (at + m > hours.to) break
            out += newBlock(at, at + m, context.getString(n), kind(n)); at += m
        }
        ui.repo.editDay(date) { d -> changeBlocks(d) { it + out } }
        ui.undo(context.getString(R.string.w_starterDay_added)) { ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.filter { b -> out.none { it.id == b.id } } } } }
    }, Modifier.fillMaxWidth().padding(bottom = 12.dp))
    check(day.isNotEmpty())
}

/** How a held block changes: moved whole, or by one of its edges. */
private enum class Grip { Move, Start, End }
private data class Held(val id: String, val grip: Grip, val by: Float)

@Composable private fun Timeline(ui: Ui, date: String, day: Doc, hours: Hours, past: JsonObject?, events: List<JsonObject>, onOpen: (JsonObject) -> Unit, onNew: (Int) -> Unit) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    // larger text needs taller hours, or a half-hour block cuts its name
    val scale = maxOf(1f, density.fontScale)
    val perMinute = 1.2.dp * scale
    val old = past != null
    val blocks = past?.rows("blocks")?.sortedBy { it.start } ?: activeBlocks(day)
    val from = hours.from
    val to = hours.to
    val now = rememberMinute(date)
    var held by remember(date) { mutableStateOf<Held?>(null) }
    val pixels = with(density) { perMinute.toPx() }
    fun moved(b: JsonObject, h: Held): Pair<Int, Int> {
        fun snap(m: Float) = (m / 5).roundToInt() * 5
        val length = b.end - b.start
        return when (h.grip) {
            Grip.Move -> snap(b.start + h.by / pixels).coerceIn(hours.floor, maxOf(hours.floor, to - length)).let { it to it + length }
            Grip.Start -> snap(b.start + h.by / pixels).coerceIn(hours.floor, b.end - 10) to b.end
            Grip.End -> b.start to snap(b.end + h.by / pixels).coerceIn(b.start + 10, to)
        }
    }
    val sessions = day.child("focus")?.rows("sessions").orEmpty().filter { it.str("source") != "manual" }

    Card(padding = 0.dp) {
        BoxWithConstraints(
            Modifier.fillMaxWidth().padding(vertical = 16.dp).height(perMinute * (to - from))
                .then(if (old) Modifier else Modifier.pointerInput(from, hours.floor) { detectTapGestures { onNew(maxOf(hours.floor, from + (it.y / pixels / 30).toInt() * 30)) } }),
        ) {
            val left = 14.dp + 42.dp * scale
            val width = maxWidth - left - 12.dp
            for (m in from..to step 60) {
                Text(clock(context, m), Modifier.offset(y = perMinute * (m - from) - 9.dp).width(left - 6.dp).padding(start = 12.dp), color = ink.muted, style = MaterialTheme.typography.labelSmall, maxLines = 1, softWrap = false)
                Box(Modifier.offset(left, perMinute * (m - from)).width(width).height(1.dp).background(ink.rule))
            }
            if (hours.floor > from && !old) Box(Modifier.offset(left, 0.dp).width(width).height(perMinute * (hours.floor - from)).background(ink.ground.copy(alpha = .6f)))
            if (blocks.isEmpty() && events.isEmpty()) Muted(stringResource(R.string.empty_plan), Modifier.offset(left, perMinute * 75).width(width))
            if (!old) for (e in events) {
                val a = maxOf(e.start, from)
                val z = minOf(e.end, to)
                if (z > a) Box(Modifier.offset(left + width * .5f, perMinute * (a - from) + 1.dp).width(width * .5f).height(maxOf(perMinute * (z - a) - 2.dp, 20.dp)).clip(MaterialTheme.shapes.extraSmall).border(1.dp, ink.control, MaterialTheme.shapes.extraSmall)
                    .clickable(role = Role.Button) { onOpen(eventBlock(e, date, hours)) }.padding(horizontal = 8.dp, vertical = 2.dp)) { Text(e.str("title").orEmpty(), style = MaterialTheme.typography.labelMedium, color = ink.muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
            val lanes = lanes(blocks)
            // while a block is held, its neighbours show where they would go
            val room = held?.let { h -> blocks.find { it.id == h.id }?.let { b -> moved(b, h).let { (s, e) -> makeRoom(blocks, b.id, s, e, to) } } }.orEmpty()
            for (b in blocks) key(b.id) {
                val current by rememberUpdatedState(b)
                val others by rememberUpdatedState(blocks)
                val (lane, n) = lanes[b.id] ?: (0 to 1)
                val mine = held?.takeIf { it.id == b.id }
                val (start, end) = mine?.let { moved(b, it) } ?: room[b.id] ?: b.span
                val length = end - start
                val running = !old && date == ui.today && now in start until end
                val gone = old && past.int("closedAt")?.let { b.start >= it } == true
                val top by animateDpAsState(perMinute * (start - from) + 1.dp, androidx.compose.animation.core.spring(stiffness = 900f), label = "block")
                Box(
                    Modifier.offset { IntOffset((left + width / n * lane).roundToPx(), (if (mine != null) perMinute * (start - from) + 1.dp else top).roundToPx()) }.width(width / n - 3.dp).height(maxOf(perMinute * length - 2.dp, 22.dp * scale)).zIndex(if (mine != null) 1f else 0f)
                        .blockLook(b.str("kind"), running, mine != null)
                        .then(if (old) Modifier else Modifier.clickable(role = Role.Button) { onOpen(b) }.pointerInput(b.id, from, to) {
                            detectDragGesturesAfterLongPress(
                                onDragStart = { at ->
                                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                    val edge = 18.dp.toPx()
                                    held = Held(b.id, if (size.height > edge * 3 && at.y < edge) Grip.Start else if (size.height > edge * 2 && at.y > size.height - edge) Grip.End else Grip.Move, 0f)
                                },
                                onDragCancel = { held = null },
                                onDragEnd = {
                                    val x = current
                                    val h = held
                                    held = null
                                    if (h != null) {
                                        val (s, e) = moved(x, h)
                                        if (s != x.start || e != x.end) {
                                            val was = others
                                            val gives = makeRoom(was, x.id, s, e, to)
                                            ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.map { o -> if (o.id == x.id) o.with("start" to s, "end" to e) else gives[o.id]?.let { o.with("start" to it.first, "end" to it.second) } ?: o } } }
                                            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                                            ui.undo(context.getString(R.string.moved_to, x.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) }, "${clock(context, s)}–${clock(context, e)}")) { ui.repo.editDay(date) { d -> changeBlocks(d) { was } } }
                                        }
                                    }
                                },
                            ) { change, amount ->
                                change.consume()
                                held?.let { h ->
                                    val next = h.copy(by = h.by + amount.y)
                                    if (moved(current, next) != moved(current, h)) haptics.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                                    held = next
                                }
                            }
                        }).padding(start = 12.dp, end = 8.dp, top = if (length >= 30) 6.dp else 1.dp),
                ) {
                    Column {
                        Text(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, style = MaterialTheme.typography.titleSmall, color = if (gone || b.str("kind") == "personal") ink.muted else ink.text, textDecoration = if (gone) TextDecoration.LineThrough else null, maxLines = if (length >= 75) 2 else 1, overflow = TextOverflow.Ellipsis)
                        if (length >= 40) Text("${clock(context, start)}–${clock(context, end)}" + if (length >= 60) " · ${duration(context, length)}" else "", style = MaterialTheme.typography.labelSmall, color = ink.muted, maxLines = 1)
                    }
                    if (mine != null && mine.grip != Grip.Move) Box(Modifier.align(if (mine.grip == Grip.End) Alignment.BottomCenter else Alignment.TopCenter).padding(bottom = 3.dp).size(28.dp, 4.dp).clip(CircleShape).background(ink.text))
                }
            }
            // where focus really ran, as a thin strip at the edge
            for (x in sessions) {
                val a = millis(x.str("start")) ?: continue
                val start = minuteOf(LocalDateTime.ofInstant(Instant.ofEpochMilli(a), ZoneId.systemDefault()), date)
                val end = start + (x.int("minutes") ?: 0)
                if (end > from && start < to) Box(Modifier.offset(left - 5.dp, perMinute * (maxOf(start, from) - from)).size(4.dp, maxOf(perMinute * (minOf(end, to) - maxOf(start, from)), 3.dp)).zIndex(1f).clip(CircleShape).background(ink.hue))
            }
            // the hour of now runs behind the blocks, so that no name is struck through; its dot stays on top
            if (date == ui.today && now in from..to && !old) {
                Box(Modifier.offset(left, perMinute * (now - from) - 1.dp).width(width).height(2.dp).zIndex(-1f).background(ink.hue))
                Box(Modifier.offset(left - 5.dp, perMinute * (now - from) - 5.dp).size(10.dp).zIndex(2f).clip(CircleShape).background(ink.hue))
            }
        }
    }
}

/** The kinds as the web draws them: weight and border tell them apart, not colour. */
@Composable private fun Modifier.blockLook(kind: String?, running: Boolean, held: Boolean): Modifier {
    val c = ink
    val shape = RoundedCornerShape(10.dp)
    val deep = kind == "deep" || kind == null
    return clip(shape).background(if (held) c.control else if (deep) c.raised else c.surface).then(when (kind) {
        "shallow" -> Modifier.border(1.dp, c.control, shape)
        "meeting" -> Modifier.border(1.5.dp, c.text, shape)
        "personal" -> Modifier.border(1.dp, c.border, shape).drawBehind { var x = -size.height; while (x < size.width) { drawLine(c.rule, Offset(x, size.height), Offset(x + size.height, 0f), 1.dp.toPx()); x += 9.dp.toPx() } }
        "overflow" -> Modifier.drawBehind { drawRoundRect(c.muted, style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f))), cornerRadius = CornerRadius(10.dp.toPx())) }
        else -> Modifier
    }).drawBehind { if (running || deep) drawRect(if (running) c.hue else c.text, size = size.copy(width = 4.dp.toPx())) }
}

@Composable fun BlockSheet(ui: Ui, date: String, day: Doc, block: JsonObject, hours: Hours, onClose: () -> Unit) {
    val context = LocalContext.current
    val existing = activeBlocks(day).any { it.id == block.id }
    val s = ui.settings
    var label by remember(block.id) { mutableStateOf(block.str("label").orEmpty()) }
    var note by remember(block.id) { mutableStateOf(block.str("note").orEmpty()) }
    var kind by remember(block.id) { mutableStateOf(block.str("kind") ?: "deep") }
    var subject by remember(block.id) { mutableStateOf(block.str("subject").orEmpty()) }
    var start by remember(block.id) { mutableIntStateOf(block.start) }
    var end by remember(block.id) { mutableIntStateOf(block.end) }
    val rule = s.rows("schedule").find { it.id == block.str("repeatId") }
    var days by remember(block.id) { mutableStateOf(rule?.ints("days").orEmpty()) }
    var every by remember(block.id) { mutableIntStateOf(rule?.int("every") ?: 1) }
    var until by remember(block.id) { mutableStateOf(rule?.str("until")) }
    var more by rememberSaveable(block.id) { mutableStateOf(rule != null || !block.str("subject").isNullOrEmpty() || !block.str("note").isNullOrEmpty()) }
    fun save() {
        var fields: Map<String, Any?> = mapOf("label" to label.trim(), "note" to note, "kind" to kind, "subject" to subject.trim().ifEmpty { null }, "start" to start, "end" to end, "taskLabelCustom" to if (label.trim() != block.str("label")) true else block["taskLabelCustom"])
        // the weekly schedule goes along: a new rule, changes for the weeks ahead, or no more of it
        if (rule != null && days.isEmpty()) { ui.repo.edit("settings") { x -> x.with("schedule" to x.rows("schedule").filter { it.id != rule.id }) }; fields = fields + ("repeatId" to null) }
        else if (rule != null) ui.repo.edit("settings") { x -> x.with("schedule" to changeRule(x.rows("schedule"), rule.id, fields).change(rule.id) { changeFrequency(it, every, date).with("days" to days, "until" to until) }) }
        else if (days.isNotEmpty()) {
            val made = repeatFromBlock(block.patch(fields), days, date, every, until)
            ui.repo.editDay(date) { d -> d.with("repeats" to d.strings("repeats") + made.id) }
            ui.repo.edit("settings") { x -> x.with("schedule" to x.rows("schedule") + made) }
            fields = fields + ("repeatId" to made.id)
        }
        subject.trim().let { x -> if (x.isNotEmpty() && x !in s.strings("subjects")) ui.repo.edit("settings") { it.with("subjects" to (it.strings("subjects") + x).takeLast(40)) } }
        ui.repo.editDay(date) { d -> changeBlocks(d) { list -> if (list.any { it.id == block.id }) list.change(block.id) { it.patch(fields) } else list + block.patch(fields) } }
        onClose()
    }
    val others = activeBlocks(day).filter { it.id != block.id }
    val clash = others.find { it.start < end && it.end > start }
    Sheet(onClose, stringResource(if (existing) R.string.edit_block else R.string.new_block)) {
        Field(label, { label = it }, stringResource(R.string.what_for), onDone = ::save, placeholder = stringResource(R.string.w_labelPh))
        val length = end - start
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            TimeField(stringResource(R.string.starts), start, { if (it != null) { start = it.let { m -> if (m < (s.int("dayStart") ?: 0)) m + 1440 else m }; end = start + length } }, Modifier.weight(1f))
            TimeField(stringResource(R.string.ends), end, { if (it != null) end = (if (it <= start) it + 1440 else it) }, Modifier.weight(1f))
        }
        ChipRow { listOf(15, 30, 45, 60, 90, 120, 180).forEach { m -> Choice(duration(context, m), length == m) { end = start + m } } }
        // how long blocks of this name really took over the last eight weeks
        NeedDays(ui, addDays(date, -56), addDays(date, -1))
        val past = remember(date, ui.planner.docs) { insights((1..56).mapNotNull { ui.planner.doc("day:${addDays(date, -it)}") }) }
        past.estimateFor(obj("label" to label, "subject" to subject, "start" to start, "end" to end))?.let { (o, minutes) ->
            val longer = minOf(hours.to, start + minutes)
            if (longer > end) Row(verticalAlignment = Alignment.CenterVertically) {
                Small(stringResource(R.string.w_estHint, Math.round((o.ratio - 1) * 100), o.count), Modifier.weight(1f))
                Quiet(stringResource(R.string.w_estApply, duration(context, longer - start)), { end = longer })
            }
        }
        if (clash != null) Small(stringResource(R.string.overlaps, clash.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }), color = ink.negative)
        Choices { KINDS.forEach { k -> Choice(stringResource(kindName(k)), kind == k, { kind = k }) } }
        Small(stringResource(when (kind) { "shallow" -> R.string.w_kinds_shallow_hint; "meeting" -> R.string.w_kinds_meeting_hint; "overflow" -> R.string.w_kinds_overflow_hint; "personal" -> R.string.w_kinds_personal_hint; else -> R.string.w_kinds_deep_hint }))
        if (!more) Quiet(stringResource(R.string.more_options), { more = true }, color = ink.muted) else {
            Field(subject, { subject = it }, stringResource(R.string.w_subject), placeholder = stringResource(R.string.w_subjectPh))
            s.strings("subjects").filter { it != subject && it.contains(subject.trim(), true) }.takeLast(8).let { l -> if (l.isNotEmpty()) ChipRow { l.reversed().forEach { x -> Choice(x, false) { subject = x } } } }
            if (date >= ui.today) Column(Modifier.animateContentSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Small(stringResource(R.string.w_repeatWeekly))
                DayChips(ui, days) { days = it }
                if (days.isNotEmpty()) {
                    Segments(listOf(1 to stringResource(R.string.w_everyWeek), 2 to stringResource(R.string.w_everyOtherWeek)), every, { every = it })
                    DateField(stringResource(R.string.w_repeatEnd), until, { until = it?.let { d -> maxOf(d, date) } })
                    val p = repeatPreview((rule ?: obj("id" to "", "since" to date)).let { changeFrequency(it, every, date) }.with("days" to days, "until" to until), date, s.rows("exceptions"))
                    Small(if (p.dates.isEmpty()) stringResource(R.string.w_repeatOver) else stringResource(R.string.w_repeatNext) + ": " + p.dates.joinToString(", ") { dateText(context, it, "EEEdMMM") })
                    p.skipped?.let { Small(stringResource(R.string.w_repeatSkipped, dateText(context, it.first, "dMMM"), it.second)) }
                    if (rule != null) Small(stringResource(R.string.w_repeatChanges))
                }
            }
            Field(note, { note = it }, stringResource(R.string.note), lines = 2, placeholder = stringResource(if (kind == "overflow") R.string.w_notePhOverflow else R.string.w_notePh))
        }
        if (existing) ChipRow {
            if (date == ui.today && activeFocus(ui.planner.doc("day:${ui.planner.focusDay}")) == null) Choice(stringResource(R.string.start_focus), false) { save(); Focus.start(ui.repo, block.id, label.trim(), focusSettings(s).int("focusMin") ?: 25, false); ui.go("focus") }
            splitTimes(block).let { l -> if (l.isNotEmpty()) (l.minByOrNull { kotlin.math.abs(it - (block.start + block.end) / 2) }!!).let { at -> Choice("${stringResource(R.string.w_splitBlock)} · ${clock(context, at)}", false) {
                val was = activeBlocks(day)
                ui.repo.editDay(date) { splitBlock(it, block, at) }
                onClose()
                ui.undo(context.getString(R.string.w_blockSplitDone, label)) { ui.repo.editDay(date) { d -> changeBlocks(d) { was } } }
            } } }
            if (others.any { it.end == block.start || it.start == block.end }) Choice(stringResource(R.string.w_insertBreakBetween), false) {
                val was = activeBlocks(day)
                val later = others.find { it.start == block.end }?.id ?: block.id
                val with = shiftLater(was, later, 15, hours.to)
                if (with == null) ui.say(R.string.w_insertBreakNoRoom) else { ui.repo.editDay(date) { d -> changeBlocks(d) { with } }; ui.undo(context.getString(R.string.w_insertBreakDone)) { ui.repo.editDay(date) { d -> changeBlocks(d) { was } } } }
                onClose()
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (existing) Quiet(stringResource(R.string.delete), {
                ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.filter { it.id != block.id } } }
                onClose()
                ui.undo(context.getString(R.string.deleted, block.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) })) { ui.repo.editDay(date) { d -> changeBlocks(d) { l -> if (l.any { it.id == block.id }) l else l + block } } }
            }, color = ink.negative)
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), ::save, enabled = end > start)
        }
    }
}

/** The day broke: cross out the rest and draw it again from here. */
@Composable private fun ReviseSheet(ui: Ui, date: String, day: Doc, hours: Hours, now: Int, onClose: () -> Unit) {
    val context = LocalContext.current
    val today = date == ui.today
    var at by remember { mutableIntStateOf((if (today) now / 15 * 15 else hours.floor + 60).coerceIn(hours.floor + 15, hours.to - 15)) }
    var mode by remember { mutableStateOf("cut") }
    val under = activeBlocks(day).find { it.start < at && it.end > at }
    var bookmark by remember(under?.id) { mutableStateOf(under?.str("resumeNote").orEmpty()) }
    Sheet(onClose, stringResource(R.string.w_reviseTitle)) {
        Muted(stringResource(R.string.w_reviseBody) + " " + pluralStringResource(R.plurals.w_columnsLeft, MAX_COLUMNS - day.rows("columns").size - 1, MAX_COLUMNS - day.rows("columns").size - 1))
        TimeStepper(stringResource(R.string.w_redrawFromLabel), at, { at = it }, range = hours.floor + 15..hours.to - 15)
        if (under != null) Field(bookmark, { bookmark = it }, stringResource(R.string.w_resumeNoteLabel))
        Segments(listOf("cut" to stringResource(R.string.w_reviseModes_cut), "shift" to stringResource(R.string.w_reviseModes_shift), "none" to stringResource(R.string.w_reviseModes_none)), mode, { mode = it })
        Small(stringResource(when (mode) { "cut" -> R.string.w_reviseModeHint_cut; "shift" -> R.string.w_reviseModeHint_shift; else -> R.string.w_reviseModeHint_none }))
        if (mode == "shift") revise(day, at, mode, hours.to).let { Small(pluralStringResource(R.plurals.w_shiftPreview, it.moved, it.moved, it.left.size)) }
        Primary(stringResource(R.string.w_reviseFrom, clock(context, at)), {
            val was = day
            ui.repo.editDay(date) { d ->
                val r = revise(d, at, mode, hours.to, bookmark)
                // what no longer fits stays as a task of the day
                r.day.with("tasks" to r.day.rows("tasks") + r.left.filter { !it.str("label").isNullOrBlank() && it.child("task") == null }.map { obj("id" to uid(), "text" to it["label"], "done" to false, "estimate" to it.end - it.start) })
            }
            onClose()
            ui.undo(context.getString(R.string.w_revShort, was.rows("columns").size)) { ui.repo.editDay(date) { it.with("columns" to was["columns"], "tasks" to was["tasks"]) } }
        }, Modifier.fillMaxWidth())
    }
}

@Composable private fun TemplatesSheet(ui: Ui, date: String, day: Doc, hours: Hours, onClose: () -> Unit) {
    val context = LocalContext.current
    var preview by remember { mutableStateOf<JsonObject?>(null) }
    var name by remember { mutableStateOf("") }
    var days by remember { mutableStateOf(listOf(weekdayOf(date))) }
    val templates = ui.settings.rows("templates")
    // another day copied over is a template that is not kept
    val copies = listOf(addDays(date, -1), addDays(date, -7)).mapNotNull { d -> ui.planner.doc("day:$d")?.takeIf { activeBlocks(it).isNotEmpty() }?.let { templateFrom(it, if (d == addDays(date, -1)) context.getString(R.string.w_tplFromYesterday) else dateText(context, d, "EEEEdMMM"), emptyList()) } }
    Sheet(onClose, stringResource(R.string.w_tplTitle)) {
        preview?.let { t ->
            val plan = planTemplate(day, t, hours.floor)
            Text(t.str("name").orEmpty(), style = MaterialTheme.typography.titleSmall)
            val n = plan.count { it.second == Fit.Add }
            Small(pluralStringResource(R.plurals.w_tplPreviewSummary, n, n, plan.size - n))
            Column { plan.forEach { (b, fit) -> Line(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, "${clock(context, b.start)}–${clock(context, b.end)}" + when (fit) { Fit.Add -> ""; Fit.Before -> " · " + stringResource(R.string.w_tplOutcomeBeforeRevision); Fit.Overlap -> " · " + stringResource(R.string.w_tplOutcomeOverlap) }) } }
            Primary(pluralStringResource(R.plurals.w_tplConfirmApply, n, n), { val was = activeBlocks(day); ui.repo.editDay(date) { applyTemplate(it, t, hours.floor) }; onClose(); ui.undo(context.resources.getQuantityString(R.plurals.w_tplApplied, n, n)) { ui.repo.editDay(date) { d -> changeBlocks(d) { was } } } }, Modifier.fillMaxWidth(), enabled = n > 0)
            Quiet(stringResource(R.string.back), { preview = null })
            return@Sheet
        }
        if (templates.isEmpty()) Muted(stringResource(R.string.w_tplNone))
        Column { templates.forEach { t -> Line(t.str("name").orEmpty(), pluralStringResource(R.plurals.w_tplBlocks, t.rows("blocks").size, t.rows("blocks").size), onClick = { preview = t }) } }
        if (copies.isNotEmpty()) Column { Text(stringResource(R.string.w_tplFromDayTitle), style = MaterialTheme.typography.titleSmall); copies.forEach { t -> Line(t.str("name").orEmpty(), pluralStringResource(R.plurals.w_tplBlocks, t.rows("blocks").size, t.rows("blocks").size), onClick = { preview = t }) } }
        if (activeBlocks(day).isNotEmpty()) {
            Rule()
            Text(stringResource(R.string.w_tplSaveTitle), style = MaterialTheme.typography.titleSmall)
            Field(name, { name = it }, stringResource(R.string.w_tplName), placeholder = stringResource(R.string.w_tplNamePh))
            Small(stringResource(R.string.w_tplDays))
            DayChips(ui, days) { days = it }
            Secondary(stringResource(R.string.w_tplSave), { ui.repo.edit("settings") { s -> s.with("templates" to s.rows("templates") + templateFrom(day, name.trim(), days)) }; onClose(); ui.say(context.getString(R.string.w_kbTplSaved, name.trim())) }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
        }
        Quiet(stringResource(R.string.w_editTemplates), { onClose(); ui.go("templates") }, color = ink.muted)
    }
}

/** Templates on their own screen: renamed, given other days, deleted. */
@Composable fun Templates(ui: Ui) {
    val context = LocalContext.current
    val all = ui.settings.rows("templates")
    fun change(f: (List<JsonObject>) -> List<JsonObject>) = ui.repo.edit("settings") { it.with("templates" to f(it.rows("templates"))) }
    Screen(ui, stringResource(R.string.w_tplTitle)) {
        if (all.isNotEmpty()) Muted(stringResource(R.string.w_tplSettingsAbout), Modifier.padding(start = 4.dp, end = 4.dp, bottom = 14.dp))
        if (all.isEmpty()) {
            val days = dayTemplates()
            FirstUse(stringResource(R.string.w_firstUse_templates_title), stringResource(R.string.w_firstUse_templates_text),
                days.map { d -> Starter(d.str("name").orEmpty(), d.rows("blocks").joinToString(" · ") { "${clock(context, it.start)} ${it.str("label")}" }) { change { it + d.with("id" to uid()) } } },
                stringResource(R.string.w_firstUse_templates_plan) to { ui.go("day/${ui.today}") }) { TemplateSample(days[0]) }
        }
        all.forEach { t ->
            key(t.id) {
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(t.str("name").orEmpty(), { v -> change { l -> l.change(t.id) { it.with("name" to v) } } }, stringResource(R.string.w_tplName), Modifier.weight(1f))
                        Tool(Icons.Close, stringResource(R.string.w_tplDelete, t.str("name").orEmpty()), { change { l -> l.filter { it.id != t.id } }; ui.undo(context.getString(R.string.deleted, t.str("name"))) { change { it + t } } }, tint = ink.muted)
                    }
                    Small(t.rows("blocks").sortedBy { it.start }.joinToString(" · ") { "${clock(context, it.start)} ${it.str("label")}" }, Modifier.padding(vertical = 10.dp))
                    DayChips(ui, t.ints("days")) { d -> change { l -> l.change(t.id) { it.with("days" to d) } } }
                }
            }
        }
    }
}

/** Every task that asks for the day, put into its free time in one go; seen before it is applied, as a new version. */
/** A draft of any day from tasks chosen in the lists. */
@Composable fun DraftPicked(ui: Ui, date: String, picked: List<JsonObject>, onClose: () -> Unit) {
    LaunchedEffect(date) { ui.repo.need("day:$date"); ui.repo.needEvents(date, date) }
    val events by ui.repo.events.collectAsStateWithLifecycle()
    val day = ui.planner.day(date)
    DraftSheet(ui, date, day, Hours(ui.settings, day), rememberMinute(date), events[date].orEmpty().filter { !it.flag("allDay") && !it.flag("declined") }, picked, onClose)
}

@Composable private fun DraftSheet(ui: Ui, date: String, day: Doc, hours: Hours, now: Int, events: List<JsonObject>, picked: List<JsonObject>? = null, onClose: () -> Unit) {
    val context = LocalContext.current
    val blocks = activeBlocks(day)
    val inbox = if (ui.on("inbox")) ui.planner.inbox.rows("items") else emptyList()
    val placed = blocks.mapNotNull { it.child("task")?.id }.toSet()
    val tasks = (picked?.map { it to "inbox" } ?: (day.rows("tasks").filter(::isOpen).map { it to "day" } + inbox.filter { isOpen(it) && !plannedAmong(day.rows("tasks"), it) && !it.flag("someday") && !it.flag("waiting") && it.str("due") != null && it.str("due")!! <= date }.map { it to "inbox" })).filter { (t, _) -> t.id !in placed && blocks.none { b -> b.str("label").orEmpty().trim().equals(t.str("text").orEmpty().trim(), true) } }
    var out by remember { mutableStateOf(setOf<String>()) }
    var split by remember { mutableStateOf(setOf<String>()) }
    val guess = remember { mutableStateMapOf<String, Int>() }
    val from = maxOf(hours.floor, if (date == ui.today) (now + 14) / 15 * 15 else 0)
    val draft = draftSchedule(date, blocks.filter { it.end > from }, events.map { it.span }, tasks.filter { it.first.id !in out }.map { (t, l) -> guess[t.id]?.let { t.with("estimate" to it) }.let { (it ?: t) to l } }, day.rows("tasks") + inbox, from, minOf(hours.to, maxOf(from, if (hours.whole) hours.to else closingMinute(ui.settings.with("wholeDay" to false)))),
        split, ui.settings.int("interruptionReserve") ?: 0, ui.settings.int("appointmentBuffer") ?: 0)
    Sheet(onClose, stringResource(R.string.w_draftTitle)) {
        if (picked != null) Muted(dateText(context, date, "EEEEdMMMM"))
        if (tasks.isEmpty()) { Muted(stringResource(R.string.no_tasks_day)); return@Sheet }
        Column {
            Small(stringResource(R.string.w_draftTasksHeading))
            tasks.forEach { (t, _) ->
                val why = draft.out.find { it.first.id == t.id }?.second
                TickRow(t.str("text").orEmpty(), t.id !in out, { out = if (t.id in out) out - t.id else out + t.id }, picks = true, meta = listOfNotNull((guess[t.id] ?: t.int("estimate"))?.let { duration(context, it) }, when (why) { "no-estimate" -> stringResource(R.string.w_draftReasonNoEstimate); "blocked" -> stringResource(R.string.w_draftReasonBlocked); "too-long" -> stringResource(R.string.w_draftReasonTooLong, duration(context, draft.longest[t.id] ?: 0)); "past-closing" -> stringResource(R.string.w_draftReasonPastClosing); else -> null }).joinToString(" · "))
                if (why == "no-estimate" && t.id !in out) EstimateChips(null) { if (it != null) guess[t.id] = it }
                // a long task goes into parts only when asked to; one that ends after it is due says so
                val parts = draft.splits[t.id]
                if (parts != null) Quiet(stringResource(R.string.w_draftSplit, parts), { split = split + t.id })
                else if (t.id in split && t.id !in out) Quiet(stringResource(R.string.w_draftWhole), { split = split - t.id }, color = ink.muted)
                val end = draft.placed.filter { it.child("task")?.id == t.id }.maxOfOrNull { it.end }
                if (end != null) t.str("due")?.let { due ->
                    val time = t.str("dueTime")?.let(::minuteOfTime)
                    val at = addDays(date, end / 1440)
                    val name = (if (due == date) "" else dateText(context, due, "dMMM")) + (time?.let { (if (due == date) "" else " · ") + clock(context, it) }.orEmpty())
                    if (at > due) Small(stringResource(R.string.draft_after_due, name), color = ink.negative)
                    else if (at == due && time != null && end % 1440 > time) Small(stringResource(R.string.w_draftLate, name, duration(context, end % 1440 - time)), color = ink.negative)
                }
            }
        }
        if (draft.placed.isEmpty()) Muted(stringResource(R.string.w_draftNoBlocks)) else Column { Small(stringResource(R.string.w_draftBlocksHeading)); draft.placed.forEach { b ->
            val parts = draft.placed.filter { it.child("task")?.id == b.child("task")?.id }
            Line(b.str("label").orEmpty(), "${clock(context, b.start)}–${clock(context, b.end)} · ${stringResource(kindName(b.str("kind")))}" + if (parts.size > 1) " · " + stringResource(R.string.w_draftPart, parts.indexOf(b) + 1, parts.size) else "")
        } }
        val fits = day.rows("columns").size < MAX_COLUMNS || blocks.isEmpty()
        if (!fits) Small(stringResource(R.string.w_draftColumnLimit), color = ink.negative)
        Primary(stringResource(R.string.w_draftApply), {
            val was = day
            // a day with nothing on it yet needs no second version
            ui.repo.editDay(date) { d -> if (activeBlocks(d).isEmpty()) changeBlocks(d) { it + draft.placed } else revise(d, maxOf(from, hours.floor + 15), "cut", hours.to).day.let { r -> changeBlocks(r) { it + draft.placed.filter { b -> b.start >= maxOf(from, hours.floor + 15) } } } }
            onClose()
            ui.undo(context.resources.getQuantityString(R.plurals.w_draftApplied, draft.placed.size, draft.placed.size)) { ui.repo.editDay(date) { it.with("columns" to was["columns"]) } }
        }, Modifier.fillMaxWidth(), enabled = draft.placed.isNotEmpty() && fits)
    }
}

/** The free stretches of the day, and the tasks that fit in each. */
@Composable private fun FreeSheet(ui: Ui, date: String, day: Doc, hours: Hours, now: Int, events: List<JsonObject>, onClose: () -> Unit, onPick: (JsonObject) -> Unit) {
    val context = LocalContext.current
    val blocks = activeBlocks(day)
    val gaps = freeIntervals(blocks.map { it.span } + events.map { it.span }, if (date == ui.today) maxOf(hours.floor, now) else hours.floor, hours.to)
    val placed = blocks.mapNotNull { it.child("task")?.id }.toSet()
    val tasks = (day.rows("tasks").filter(::isActive).map { it to "day" } + (if (ui.on("inbox")) ui.planner.inbox.rows("items").filter { isActive(it) && !plannedAmong(day.rows("tasks"), it) && it.str("due") != null && it.str("due")!! <= date } else emptyList()).map { it to "inbox" }).filter { it.first.id !in placed }
    Sheet(onClose, stringResource(R.string.w_dayFreeTitle)) {
        Small(stringResource(if (gaps.isEmpty()) R.string.w_dayFull else R.string.w_dayFreeHint))
        gaps.forEach { (a, z) ->
            Column {
                Line("${clock(context, a)}–${clock(context, z)}", duration(context, z - a), onClick = { onPick(newBlock(a, minOf(z, a + (ui.settings.int("defaultBlockMinutes") ?: 60)))) }, end = { androidx.compose.material3.Icon(Icons.Plus, null) })
                val fit = tasks.filter { (it.first.int("estimate") ?: 9999) <= z - a }
                if (fit.isNotEmpty()) ChipRow { fit.take(6).forEach { (t, l) -> Choice("${t.str("text")} · ${duration(context, t.int("estimate")!!)}", false) { onPick(taskBlock(t, l, date, a, a + (t.int("estimate")!! + 14) / 15 * 15)) } } }
            }
        }
    }
}
fun taskBlock(t: JsonObject, list: String, date: String, start: Int, end: Int): JsonObject =
    newBlock(start, end, t.str("text").orEmpty(), if (end - start >= 45) "deep" else "shallow", if (list == "day") obj("id" to t.id, "list" to "day", "day" to date) else obj("id" to t.id, "list" to "inbox")).with("taskLabel" to t["text"], "subject" to t.strings("tags").firstOrNull())

// ---- the day's tasks ----

/** Ticks a day's task; the board card it came from goes to its last list. */
fun tickDayTask(ui: Ui, date: String, t: JsonObject) {
    ui.repo.editDay(date) { d -> changeTask(d, "tasks", t.id) { toggleTask(it, ui.today, false) } }
    if (!t.flag("done")) t.child("card")?.let { cardDone(ui.repo, it) }
}

@Composable private fun DayTasks(ui: Ui, date: String, day: Doc, listed: List<JsonObject>) {
    val context = LocalContext.current
    val today = ui.today
    var text by rememberSaveable { mutableStateOf("") }
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf(false) }
    var deferring by remember { mutableStateOf<JsonObject?>(null) }
    val tasks = day.rows("tasks").filter { !it.flag("cancelled") }.sortedByDescending { it.id == day.str("keyTaskId") }
    val due = listed.filter { it.str("due") == date || date == today && isActive(it) && ((it.str("due") ?: "9") < today || (it.str("start") ?: "9") <= today) }
    val tomorrow = addDays(date, 1)
    val need = tasks.filter(::isActive).sumOf { it.int("estimate") ?: 0 }
    fun move(t: JsonObject, to: String) {
        if ((t.int("deferCount") ?: 0) >= 3) { deferring = t; return }
        ui.repo.editDay(to) { receiveTask(it, t, date) }
        ui.repo.editDay(date) { removeTask(it, t.id) }
        ui.undo(context.getString(R.string.moved_to, t.str("text"), dateText(context, to, "EEEE"))) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) }; ui.repo.editDay(to) { removeTask(it, t.id) } }
    }

    Card(title = if (tasks.isEmpty()) null else stringResource(R.string.done_of, tasks.count { it.flag("done") }, tasks.size), trailing = if (need > 0) duration(context, need) else null) {
        if (tasks.isNotEmpty()) Bar(tasks.count { it.flag("done") } / tasks.size.toFloat(), Modifier.padding(bottom = 6.dp), height = 4.dp)
        if (tasks.isEmpty() && due.isEmpty()) Muted(stringResource(R.string.no_tasks_day), Modifier.padding(vertical = 12.dp))
        tasks.forEachIndexed { i, t ->
            key(t.id) {
                if (i > 0) Rule()
                val steps = t.rows("steps")
                val waited = t.str("since")?.takeIf { it < date }?.let { daysBetween(it, date) }
                TickRow(t.str("text").orEmpty(), t.flag("done"), { tickDayTask(ui, date, t) }, onOpen = { open = t.id },
                    meta = listOfNotNull(if (t.id == day.str("keyTaskId")) "★ " + stringResource(R.string.w_keyTask) else null, t.int("estimate")?.let { duration(context, it) }, if (steps.isEmpty()) null else "${steps.count { it.flag("done") }}/${steps.size}", waited?.let { pluralStringResource(R.plurals.w_waitingDays, it, it) }, t.child("card")?.let { stringResource(R.string.w_linkCard) }).joinToString(" · "),
                    trailing = { Menu(stringResource(R.string.more_for, t.str("text").orEmpty()), listOfNotNull(
                        if (!t.flag("done")) stringResource(R.string.give_time) to { giveTime(ui, context, date, t, "day") } else null,
                        if (!t.flag("done")) stringResource(R.string.to_tomorrow) to { move(t, tomorrow) } else null,
                        if (!t.flag("done") && ui.on("inbox")) stringResource(R.string.to_lists) to {
                            val own = ownOf(ui.planner.inbox, t)
                            ui.repo.edit("inbox") { receiveListed(it, t, ui.today) }
                            ui.repo.editDay(date) { removeTask(it, t.id) }
                            ui.undo(context.getString(R.string.moved_to, t.str("text"), context.getString(R.string.inbox))) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) }; ui.repo.edit("inbox") { d -> outOfLists(d, t, own) } }
                        } else null,
                        stringResource(R.string.w_keyTask) to { ui.repo.editDay(date) { d -> d.with("keyTaskId" to if (d.str("keyTaskId") == t.id) null else t.id) } },
                        stringResource(R.string.delete) to { ui.repo.editDay(date) { removeTask(it, t.id) }; ui.undo(context.getString(R.string.deleted, t.str("text"))) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) } } },
                    )) })
                PartOf(ui, "day:$date", t)
            }
        }
        if (tasks.isNotEmpty()) Rule()
        Adder(stringResource(R.string.add_task_day)) { line ->
            val parsed = parseTask(line, emptyList(), date, dates = false)
            ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + obj("id" to uid(), "text" to (parsed.str("text") ?: line), "done" to false, "estimate" to parsed.int("estimate"), "priority" to parsed.int("priority"), "tags" to parsed["tags"])) }
            text = ""
        }
        if (ui.on("longTerm")) FromWeek(ui, date)
    }
    if (due.isNotEmpty()) Card(title = stringResource(R.string.from_lists)) { sortByDue(due).forEachIndexed { i, t -> key(t.id) { if (i > 0) Rule(); ListedRow(ui, t, onDay = date) } } }
    if (ui.on("inbox") && listed.any(::isOpen)) Secondary(stringResource(R.string.w_fromInbox), { picking = true }, Modifier.fillMaxWidth())
    if (picking) PickSheet(ui, date, listed.filter(::isOpen)) { picking = false }
    deferring?.let { t -> DeferDialog(listOf(t), { deferring = null }) { back, gone ->
        ui.repo.editDay(date) { removeTask(it, t.id) }
        ui.repo.edit("inbox") { b -> settle(b, back, gone, ui.today, iso(System.currentTimeMillis())) }
    } }
    day.rows("tasks").find { it.id == open }?.let { t -> DayTaskSheet(ui, date, t) { open = null } }
}

@Composable internal fun DayTaskSheet(ui: Ui, date: String, t: JsonObject, onClose: () -> Unit) {
    fun change(f: JsonObject.() -> JsonObject) = ui.repo.editDay(date) { d -> changeTask(d, "tasks", t.id, f) }
    Sheet(onClose, stringResource(R.string.edit_task)) {
        var words by remember(t.id) { mutableStateOf(t.str("text").orEmpty()) }
        Field(words, { words = it.replace("\n", " "); if (words.isNotBlank()) change { with("text" to words.trim()) } }, stringResource(R.string.task))
        Column { Small(stringResource(R.string.estimate), Modifier.padding(bottom = 4.dp)); EstimateChips(t.int("estimate")) { m -> change { with("estimate" to m) } } }
        StepsEditor(t.rows("steps")) { next -> change { with("steps" to next.ifEmpty { null }) } }
        PartOfField(ui, "day:$date", t, ::change)
        Column { Small(stringResource(R.string.note), Modifier.padding(bottom = 4.dp)); Notes(t.str("notes").orEmpty(), { n -> change { with("notes" to n.ifBlank { null }) } }, stringResource(R.string.w_tkNotesPh), lines = 2) }
        t.child("card")?.let { c -> Secondary(stringResource(R.string.w_linkCard), { onClose(); ui.go(c.str("project").orEmpty().let { p -> if (p.startsWith("t:")) "team/${p.drop(2)}" else "project/${p.drop(2)}" } + "/${c.str("board")}/${c.str("card")}") }) }
    }
}

/** Open tasks of the lists to put on this day; a repeating one is copied and stays. */
@Composable private fun PickSheet(ui: Ui, date: String, tasks: List<JsonObject>, onClose: () -> Unit) {
    var chosen by remember { mutableStateOf(setOf<String>()) }
    var query by remember { mutableStateOf("") }
    val context = LocalContext.current
    Sheet(onClose, stringResource(R.string.w_fromInbox)) {
        if (tasks.size > 8) Field(query, { query = it }, stringResource(R.string.w_tkSearch))
        Column { sortByDue(tasks).filter { holds(it.str("text"), query) }.take(60).forEach { t -> key(t.id) { TickRow(t.str("text").orEmpty(), t.id in chosen, { chosen = if (t.id in chosen) chosen - t.id else chosen + t.id }, picks = true, meta = t.str("due")?.let { dateText(context, it, "EEEdMMM") }) } } }
        Primary(stringResource(R.string.w_addToToday, chosen.size), { putOnDay(ui, tasks.filter { it.id in chosen }, date); onClose() }, Modifier.fillMaxWidth(), enabled = chosen.isNotEmpty())
    }
}

/** Tasks of the lists put on a day: a one-off one moves there, a repeating one is copied and comes back on its date. */
fun putOnDay(ui: Ui, tasks: List<JsonObject>, date: String): List<JsonObject> {
    val copies = tasks.map(::forDay)
    // a repeating task that is on the day already is not put there a second time
    ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + copies.filterIndexed { i, _ -> !plannedAmong(d.rows("tasks"), tasks[i]) }) }
    val gone = tasks.filter { it.child("repeat") == null }.map { it.id }.toSet()
    ui.repo.edit("inbox") { b -> b.with("items" to b.rows("items").filter { it.id !in gone }) }
    return copies
}

/** Puts a task into the day's next free stretch, linked to it so its focus time counts. */
fun giveTime(ui: Ui, context: Context, date: String, t: JsonObject, list: String) {
    val s = ui.planner.settings
    val today = ui.planner.today
    val day = ui.planner.day(date)
    val hours = Hours(s, day)
    val from = maxOf(hours.floor, if (date == today) minuteOf(LocalDateTime.now(), date) else 0)
    val slot = freeSlot(activeBlocks(day) + ui.repo.events.value[date].orEmpty().filter { !it.flag("allDay") }, from, hours.to, t.int("estimate") ?: s.int("defaultBlockMinutes") ?: 60)
        ?: return ui.say(R.string.no_room)
    val block = taskBlock(t, list, date, slot.first, slot.second)
    ui.repo.editDay(date) { d -> changeBlocks(d) { it + block } }
    ui.undo(context.getString(R.string.moved_to, t.str("text"), "${clock(context, slot.first)}–${clock(context, slot.second)}")) { ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.filter { it.id != block.id } } } }
}

// ---- notes, numbers and how it went ----

@Composable private fun DayPage(ui: Ui, date: String, day: Doc) {
    val context = LocalContext.current
    val views = ui.settings.child("views")?.child("day")
    if (views?.bool("notes") != false) Card(title = stringResource(R.string.w_notes)) { key(date) { Notes(day.str("notes").orEmpty(), { t -> ui.repo.editDay(date) { it.with("notes" to t) } }, stringResource(R.string.w_notesPh), lines = 5) } }
    if (views?.bool("metrics") != false) {
        val defs = ui.settings.rows("metrics").filter { !it.flag("archived") }
        Card(title = stringResource(R.string.w_dailyMetrics), action = if (ui.on("metrics")) stringResource(R.string.w_homeCards_open) to { ui.go("metrics") } else null) {
            if (defs.isEmpty()) Muted(stringResource(R.string.w_noMetricsAddBelow))
            defs.forEachIndexed { i, m -> key(m.id) { if (i > 0) Rule(); MetricRow(ui, m, date) } }
        }
    }
    SessionsCard(ui, date, day)
    Card(onClick = { ui.go("shutdown/$date") }) { Line(stringResource(if (closed(day)) R.string.w_shutdownComplete else R.string.w_shutdownRitual), day.child("shutdown")?.str("at")?.let { millis(it) }?.let { timeText(context, it) }, icon = Icons.Power) }
}

fun timeText(context: Context, ms: Long): String = LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault()).let { clock(context, it.hour * 60 + it.minute) }
