package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDateTime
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

@Composable fun Today(ui: Ui, date: String, onDate: (String) -> Unit, onFocus: () -> Unit) {
    val context = LocalContext.current
    val today = ui.planner.today
    val day = ui.planner.day(date)
    var tasksShown by rememberSaveable { mutableStateOf(false) }
    var editing by remember(date) { mutableStateOf<JsonObject?>(null) }
    LaunchedEffect(date) { ui.repo.fetchDay(date) }

    val listed = if (featureOn(ui.planner.settings, "inbox")) ui.planner.inbox.rows("items") else emptyList()
    val open = day.rows("tasks").count(::isActive) + listed.count { it.str("due") == date && isActive(it) }
    val deep = activeBlocks(day).filter { it.str("kind") == "deep" }.sumOf { (it.int("end") ?: 0) - (it.int("start") ?: 0) }
    val sub = listOfNotNull(if (date == today) stringResource(R.string.today) else null, if (deep > 0) stringResource(R.string.deep_planned, duration(context, deep)) else null).joinToString(" · ")

    Screen(ui, dateText(context, date, "EEEEdMMMM"), sub.ifEmpty { null }, actions = {
        Tool(Icons.Left, stringResource(R.string.previous_day), { onDate(addDays(date, -1)) })
        Tool(Icons.Right, stringResource(R.string.next_day), { onDate(addDays(date, 1)) })
    }) {
        if (date != today) Quiet(stringResource(R.string.back_to_today), { onDate(today) })
        Segments(listOf(false to stringResource(R.string.plan), true to if (open > 0) stringResource(R.string.tasks_n, open) else stringResource(R.string.tasks)), tasksShown, { tasksShown = it }, Modifier.padding(bottom = 12.dp))
        if (tasksShown) DayTasks(ui, date, day, listed)
        else Timeline(ui, date, day, { editing = it }) { start -> editing = newBlock(start, start + (ui.planner.settings.int("defaultBlockMinutes") ?: 60)) }
    }
    editing?.let { BlockSheet(ui, date, day, it, { editing = null }, onFocus) }
}

/** Blocks that overlap stand side by side: (lane, lanes) for each. */
private fun lanes(blocks: List<JsonObject>): Map<String, Pair<Int, Int>> {
    val out = HashMap<String, Pair<Int, Int>>()
    var cluster = ArrayList<Pair<JsonObject, Int>>()
    var end = -1
    fun flush() { val n = (cluster.maxOfOrNull { it.second } ?: 0) + 1; cluster.forEach { out[it.first.id] = it.second to n }; cluster = ArrayList() }
    for (b in blocks) {
        val start = b.int("start") ?: 0
        if (start >= end) flush()
        val used = cluster.filter { (it.first.int("end") ?: 0) > start }.map { it.second }
        cluster += b to generateSequence(0) { it + 1 }.first { it !in used }
        end = maxOf(end, b.int("end") ?: 0)
    }
    flush()
    return out
}

@Composable private fun Timeline(ui: Ui, date: String, day: Doc, onOpen: (JsonObject) -> Unit, onNew: (Int) -> Unit) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    // larger text needs taller hours, or a half-hour block cuts its name
    val scale = maxOf(1f, density.fontScale)
    val perMinute = 1.15.dp * scale
    val blocks = activeBlocks(day)
    val s = ui.planner.settings
    val whole = s.flag("wholeDay")
    val from = minOf(if (whole) 0 else (s.int("startHour") ?: 9) * 60, blocks.minOfOrNull { it.int("start") ?: 1440 } ?: 1440) / 60 * 60
    val to = maxOf(if (whole) 1440 else (s.int("endHour") ?: 17) * 60, ((blocks.maxOfOrNull { it.int("end") ?: 0 } ?: 0) + 59) / 60 * 60)
    val now = rememberMinute(date)
    var dragged by remember(date) { mutableStateOf<Pair<String, Float>?>(null) }
    val pixels = with(density) { perMinute.toPx() }
    fun moved(b: JsonObject, delta: Float): Int {
        val length = (b.int("end") ?: 0) - (b.int("start") ?: 0)
        return ((((b.int("start") ?: 0) + delta / pixels) / 15).roundToInt() * 15).coerceIn(from, maxOf(from, to - length))
    }

    Card(padding = 0.dp) {
        BoxWithConstraints(
            Modifier.fillMaxWidth().padding(vertical = 14.dp).height(perMinute * (to - from))
                .pointerInput(from) { detectTapGestures { onNew(from + (it.y / pixels / 30).toInt() * 30) } },
        ) {
            val left = 14.dp + 42.dp * scale
            val width = maxWidth - left - 12.dp
            for (m in from..to step 60) {
                Text(clock(context, m), Modifier.offset(y = perMinute * (m - from) - 9.dp).width(left - 6.dp).padding(start = 10.dp), color = ink.muted, style = MaterialTheme.typography.labelSmall, maxLines = 1, softWrap = false)
                Box(Modifier.offset(left, perMinute * (m - from)).width(width).height(1.dp).background(ink.rule))
            }
            if (blocks.isEmpty()) Muted(stringResource(R.string.empty_plan), Modifier.offset(left, perMinute * 75).width(width))
            val lanes = lanes(blocks)
            for (b in blocks) key(b.id) {
                val current by rememberUpdatedState(b)
                val (lane, n) = lanes[b.id] ?: (0 to 1)
                val held = dragged?.takeIf { it.first == b.id }
                val start = held?.let { moved(b, it.second) } ?: b.int("start") ?: 0
                val length = (b.int("end") ?: 0) - (b.int("start") ?: 0)
                val running = date == ui.planner.today && now in start until start + length
                Box(
                    Modifier.offset(left + width / n * lane, perMinute * (start - from) + 1.dp).width(width / n - 3.dp).height(maxOf(perMinute * length - 2.dp, 22.dp * scale)).zIndex(if (held != null) 1f else 0f)
                        .blockLook(b.str("kind"), running, held != null)
                        .clickable(role = Role.Button) { onOpen(b) }
                        .pointerInput(b.id, from, to) {
                            detectDragGesturesAfterLongPress(
                                onDragStart = { haptics.performHapticFeedback(HapticFeedbackType.LongPress); dragged = b.id to 0f },
                                onDragCancel = { dragged = null },
                                onDragEnd = {
                                    val x = current
                                    val at = moved(x, dragged?.second ?: 0f)
                                    val was = x.int("start") ?: 0
                                    dragged = null
                                    if (at != was) {
                                        fun put(start: Int) = ui.repo.editDay(date) { d -> changeBlocks(d) { list -> list.change(x.id) { it.with("start" to start, "end" to start + (x.int("end") ?: 0) - was) } } }
                                        put(at)
                                        ui.undo(context.getString(R.string.moved_to, x.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) }, clock(context, at))) { put(was) }
                                    }
                                },
                            ) { change, amount -> change.consume(); dragged = b.id to (dragged?.second ?: 0f) + amount.y }
                        }.padding(start = 10.dp, end = 6.dp, top = if (length >= 30) 5.dp else 1.dp),
                ) {
                    Column {
                        Text(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, style = MaterialTheme.typography.titleSmall, maxLines = if (length >= 75) 2 else 1, overflow = TextOverflow.Ellipsis)
                        if (length >= 40) Text("${clock(context, start)}–${clock(context, start + length)}", style = MaterialTheme.typography.labelSmall, color = ink.muted, maxLines = 1)
                    }
                }
            }
            if (date == ui.planner.today && now in from..to) Box(Modifier.offset(left - 6.dp, perMinute * (now - from)).width(width + 6.dp).height(2.dp).zIndex(2f).background(ink.hue))
        }
    }
    Muted(stringResource(R.string.plan_hint))
}

/** The kinds as the web draws them: weight and border tell them apart, not colour. */
@Composable private fun Modifier.blockLook(kind: String?, running: Boolean, held: Boolean): Modifier {
    val c = ink
    val shape = MaterialTheme.shapes.extraSmall
    val fill = if (kind == "deep" || kind == null) c.raised else c.surface
    return clip(shape).background(if (held) c.control else fill).then(when (kind) {
        "shallow" -> Modifier.border(1.dp, c.control, shape)
        "meeting" -> Modifier.border(1.dp, c.text, shape)
        "personal" -> Modifier.border(1.dp, c.border, shape)
        "overflow" -> Modifier.drawBehind { drawRoundRect(c.muted, style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f))), cornerRadius = CornerRadius(4.dp.toPx())) }
        else -> Modifier
    }).drawBehind { if (running || kind == "deep" || kind == null) drawRect(if (running) c.hue else c.text, size = size.copy(width = 3.dp.toPx())) }
}

@Composable private fun BlockSheet(ui: Ui, date: String, day: Doc, block: JsonObject, onClose: () -> Unit, onFocus: () -> Unit) {
    val context = LocalContext.current
    val existing = activeBlocks(day).any { it.id == block.id }
    var label by remember(block.id) { mutableStateOf(block.str("label").orEmpty()) }
    var note by remember(block.id) { mutableStateOf(block.str("note").orEmpty()) }
    var kind by remember(block.id) { mutableStateOf(block.str("kind") ?: "deep") }
    var start by remember(block.id) { mutableIntStateOf(block.int("start") ?: 0) }
    var end by remember(block.id) { mutableIntStateOf(block.int("end") ?: 60) }
    fun save() {
        val fields = arrayOf("label" to label.trim(), "note" to note, "kind" to kind, "start" to start, "end" to end, "taskLabelCustom" to if (label.trim() != block.str("label")) true else block["taskLabelCustom"])
        ui.repo.editDay(date) { d -> changeBlocks(d) { list -> if (list.any { it.id == block.id }) list.change(block.id) { it.with(*fields) } else list + block.with(*fields) } }
        onClose()
    }
    val clash = activeBlocks(day).find { it.id != block.id && (it.int("start") ?: 0) < end && (it.int("end") ?: 0) > start }
    Sheet(onClose, stringResource(if (existing) R.string.edit_block else R.string.new_block)) {
        Field(label, { label = it }, stringResource(R.string.what_for), onDone = ::save)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            val length = end - start
            TimeStepper(stringResource(R.string.starts), start, { start = it; end = it + length }, Modifier.weight(1f))
            TimeStepper(stringResource(R.string.ends), end, { end = maxOf(it, start + 15) }, Modifier.weight(1f))
        }
        if (clash != null) Muted(stringResource(R.string.overlaps, clash.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }))
        Choices { KINDS.forEach { k -> Choice(stringResource(kindName(k)), kind == k, { kind = k }) } }
        Field(note, { note = it }, stringResource(R.string.note), lines = 2)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (existing) {
                Quiet(stringResource(R.string.delete), {
                    ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.filter { it.id != block.id } } }
                    onClose()
                    ui.undo(context.getString(R.string.deleted, block.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) })) { ui.repo.editDay(date) { d -> changeBlocks(d) { l -> if (l.any { it.id == block.id }) l else l + block } } }
                }, color = ink.negative)
                if (date == ui.planner.today && activeFocus(ui.planner.doc("day:${ui.planner.focusDay}")) == null) Quiet(stringResource(R.string.start_focus), {
                    save()
                    Focus.start(ui.repo, block.id, label.trim(), focusSettings(ui.planner.settings).int("focusMin") ?: 25, false)
                    onFocus()
                })
            }
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), ::save)
        }
    }
}

@Composable private fun DayTasks(ui: Ui, date: String, day: Doc, listed: List<JsonObject>) {
    val context = LocalContext.current
    val today = ui.planner.today
    var text by rememberSaveable { mutableStateOf("") }
    val tasks = day.rows("tasks").filter { !it.flag("cancelled") }
    val due = listed.filter { it.str("due") == date || date == today && isActive(it) && (it.str("due") ?: "9") < today }
    val tomorrow = addDays(date, 1)

    Card {
        Field(text, { text = it }, stringResource(R.string.add_task_day), onDone = {
            val parsed = parseTask(text, emptyList(), date)
            if (text.isNotBlank()) ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + obj("id" to uid(), "text" to (parsed.str("text") ?: text.trim()), "done" to false, "estimate" to parsed.int("estimate"), "priority" to parsed.int("priority"))) }
            text = ""
        })
        Spacer(Modifier.height(6.dp))
        if (tasks.isEmpty() && due.isEmpty()) Muted(stringResource(R.string.no_tasks_day), Modifier.padding(vertical = 12.dp))
        tasks.forEachIndexed { i, t ->
            if (i > 0) Rule()
            var menu by remember(t.id) { mutableStateOf(false) }
            TickRow(t.str("text").orEmpty(), t.flag("done"), { ui.repo.editDay(date) { d -> changeTask(d, "tasks", t.id) { toggleTask(it, today, false) } } },
                meta = listOfNotNull(t.int("estimate")?.let { duration(context, it) }, t.str("since")?.takeIf { it < date }?.let { stringResource(R.string.since, dateText(context, it, "dMMM")) }).joinToString(" · "),
                trailing = {
                    Box {
                        Tool(Icons.More, stringResource(R.string.more_for, t.str("text").orEmpty()), { menu = true }, tint = ink.muted)
                        DropdownMenu(menu, { menu = false }, containerColor = ink.surface) {
                            @Composable fun item(text: Int, act: () -> Unit) = DropdownMenuItem({ Text(stringResource(text)) }, { menu = false; act() })
                            if (!t.flag("done")) {
                                item(R.string.give_time) { giveTime(ui, context, date, t, "day") }
                                item(R.string.to_tomorrow) {
                                    ui.repo.editDay(tomorrow) { receiveTask(it, t, date) }
                                    ui.repo.editDay(date) { removeTask(it, t.id) }
                                    ui.undo(context.getString(R.string.moved_to, t.str("text"), dateText(context, tomorrow, "EEEE"))) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) }; ui.repo.editDay(tomorrow) { removeTask(it, t.id) } }
                                }
                                item(R.string.to_lists) {
                                    ui.repo.edit("inbox") { receiveListed(it, t) }
                                    ui.repo.editDay(date) { removeTask(it, t.id) }
                                    ui.undo(context.getString(R.string.moved_to, t.str("text"), context.getString(R.string.inbox))) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) }; ui.repo.edit("inbox") { d -> d.with("items" to d.rows("items").filter { it.id != t.id }) } }
                                }
                            }
                            item(R.string.delete) {
                                ui.repo.editDay(date) { removeTask(it, t.id) }
                                ui.undo(context.getString(R.string.deleted, t.str("text"))) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) } }
                            }
                        }
                    }
                })
        }
    }
    if (due.isNotEmpty()) Card(title = stringResource(R.string.from_lists)) { due.forEachIndexed { i, t -> if (i > 0) Rule(); ListedRow(ui, t) } }
}

/** Puts a task into the day's next free stretch, linked to it so its focus time counts. */
fun giveTime(ui: Ui, context: android.content.Context, date: String, t: JsonObject, list: String) {
    val s = ui.planner.settings
    val today = ui.planner.today
    val until = if (s.flag("wholeDay")) 1440 else (s.int("endHour") ?: 17) * 60
    val from = maxOf(if (s.flag("wholeDay")) 0 else (s.int("startHour") ?: 9) * 60, if (date == today) minuteOf(LocalDateTime.now(), date) else 0)
    val slot = freeSlot(activeBlocks(ui.planner.day(date)), from, until, t.int("estimate") ?: s.int("defaultBlockMinutes") ?: 60)
        ?: return ui.undo(context.getString(R.string.no_room)) {}
    val block = newBlock(slot.first, slot.second, t.str("text").orEmpty(), kind = "shallow", task = if (list == "day") obj("id" to t.id, "list" to "day", "day" to date) else obj("id" to t.id, "list" to "inbox")).with("taskLabel" to t["text"])
    ui.repo.editDay(date) { d -> changeBlocks(d) { it + block } }
    ui.undo(context.getString(R.string.moved_to, t.str("text"), "${clock(context, slot.first)}–${clock(context, slot.second)}")) { ui.repo.editDay(date) { d -> changeBlocks(d) { l -> l.filter { it.id != block.id } } } }
}
