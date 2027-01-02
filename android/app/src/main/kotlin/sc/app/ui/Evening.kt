package sc.app.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.createBitmap
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.io.ByteArrayOutputStream
import java.time.LocalDate

/** The end of a day: every open loop gets a place, the ritual is gone through, and the day is said to be over. */
@Composable fun Shutdown(ui: Ui, date: String) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val s = ui.settings
    val today = ui.today
    val tomorrow = addDays(date, 1)
    LaunchedEffect(date) { ui.repo.need("day:$date", "day:$tomorrow"); ui.repo.need("week:${weekOf(date, ui.weekStart)}"); if (ui.on("bills")) ui.repo.need("bills"); ui.repo.needEvents(tomorrow, tomorrow) }
    val day = ui.planner.day(date)
    val shutdown = day.child("shutdown") ?: obj()
    val closed = shutdown.flag("done")
    val steps = ritualSteps(day, s)
    val ticked = steps.count { shutdown.child("steps")?.flag(it.id) == true }
    val open = day.rows("tasks").filter(::isActive).sortedByDescending { it.id == day.str("keyTaskId") }
    var sure by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    fun close(done: Boolean) { ui.repo.editDay(date) { closeDay(it, done, s.rows("ritual"), iso(System.currentTimeMillis())) }; if (done) haptics.performHapticFeedback(HapticFeedbackType.Confirm) }
    fun step(id: String, on: Boolean) = ui.repo.editDay(date) { setStep(it, id, on) }

    Screen(ui, if (date == today) stringResource(R.string.tab_shutdown) else stringResource(R.string.w_shutdownTitle, dateText(context, date, "EEEEdMMMM")), if (closed) null else stringResource(R.string.w_stepsDone, ticked, steps.size, open.size), bones = Bones.Rows, needs = "day:$date|day:$tomorrow", actions = {
        Tool(Icons.Day, stringResource(R.string.w_openTheDay), { ui.go("day/$date") })
    }) {
        if (closed) Card {
            Column(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Ring(1f, 92.dp, 7.dp) { Icon(Icons.Check, null, Modifier.size(40.dp), tint = ink.hue) }
                Text(stringResource(R.string.day_closed), style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                millis(shutdown.str("at"))?.let { Muted(stringResource(R.string.w_completeSub, timeText(context, it), dateText(context, tomorrow, "EEEE")).substringAfter(". ")); Small(timeText(context, it)) }
                Quiet(stringResource(R.string.reopen_day), { close(false) }, color = ink.muted)
            }
        }
        Card {
            Facts(duration(context, dayFocus(day, s)) to stringResource(R.string.focused), "${day.rows("tasks").count { it.flag("done") }}/${day.rows("tasks").size}" to stringResource(R.string.tasks), activeBlocks(day).size.toString() to stringResource(R.string.blocks), hue = true)
            val metrics = s.rows("metrics").filter { !it.flag("archived") }.take(4)
            if (metrics.isNotEmpty()) { Spacer(Modifier.height(10.dp)); metrics.forEach { m -> key(m.id) { MetricRow(ui, m, date) } } }
        }
        if (open.isNotEmpty() && !closed) Card(title = stringResource(R.string.w_stillOpen), trailing = open.size.toString()) { open.forEachIndexed { i, t -> key(t.id) { if (i > 0) Rule(); Loop(ui, date, t) } } }
        if (ui.on("bills")) ShutdownBills(ui)
        Card(title = stringResource(R.string.ritual), action = stringResource(R.string.w_editSteps) to { editing = true }) {
            if (steps.isEmpty()) Muted(stringResource(R.string.w_noSteps))
            steps.forEachIndexed { i, x ->
                if (i > 0) Rule()
                val on = shutdown.child("steps")?.flag(x.id) == true
                TickRow(x.str("text").orEmpty(), on, { step(x.id, !on) })
                if (x.id == "tomorrow") Tomorrow(ui, tomorrow)
            }
            if (ui.on("values") && activeValues(s).isNotEmpty()) {
                Text(stringResource(if (date == today) R.string.w_values_today else R.string.w_values_thatDay), Modifier.padding(top = 14.dp), style = MaterialTheme.typography.titleSmall)
                // the week's own value first, with what it means
                val own = valueOfWeek(s, weekOf(date, ui.weekStart), ui.weekStart, ui.thisWeek)?.id
                activeValues(s).sortedBy { it.id != own }.forEach { v ->
                    val meta = if (v.id == own) listOf(stringResource(R.string.w_values_thisWeek), noteOf(context, v)).filter { it.isNotEmpty() }.joinToString(" · ") else null
                    key(v.id) { TickRow(v.str("name").orEmpty(), v.id in day.strings("values"), { ui.repo.editDay(date) { toggleValue(it, v.id) } }, meta = meta, picks = true) }
                }
            }
            if (!closed) Primary(stringResource(R.string.w_scheduleShutdown), { if (ticked < steps.size) sure = true else close(true) }, Modifier.fillMaxWidth().padding(top = 14.dp))
        }
        if (steps.none { it.id == "tomorrow" }) Card(title = stringResource(R.string.w_firstBlocks, dateText(context, tomorrow, "EEEE"))) { Tomorrow(ui, tomorrow) }
        Ledger(ui, date, day)
        SessionsCard(ui, date, day)
        val week = "week:${weekOf(date, ui.weekStart)}".let { planRows(it, ui.doc(it)) }
        Card(title = stringResource(R.string.w_leftInWeek), onClick = { ui.go("week/${weekOf(date, ui.weekStart)}") }) {
            val left = week.filter { !it.flag("done") && !it.flag("cancelled") }
            if (left.isEmpty()) Muted(stringResource(if (week.isEmpty()) R.string.w_noWeeklyPlan else R.string.w_weekAllDone))
            left.take(5).forEach { Text("· " + it.str("text").orEmpty(), Modifier.padding(vertical = 3.dp)) }
            if (left.size > 5) Small(stringResource(R.string.w_andMore, left.size - 5))
        }
        if (closed) DayCard(ui, date, day)
    }
    if (editing) RitualEditor(ui) { editing = false }
    if (sure) Confirm(pluralStringResource(R.plurals.steps_left, steps.size - ticked, steps.size - ticked), null, stringResource(R.string.close_anyway), false, { sure = false }) { close(true) }
}

/** An unfinished task and where it can go. */
@Composable private fun Loop(ui: Ui, date: String, t: JsonObject) {
    val context = LocalContext.current
    val tomorrow = addDays(date, 1)
    var picking by remember { mutableStateOf(false) }
    var deferring by remember { mutableStateOf(false) }
    fun gone(where: String, put: () -> Unit, back: () -> Unit) {
        put()
        ui.repo.editDay(date) { removeTask(it, t.id) }
        ui.undo(context.getString(R.string.moved_to, t.str("text"), where)) { ui.repo.editDay(date) { d -> d.with("tasks" to d.rows("tasks") + t) }; back() }
    }
    fun toDay(d: String) { if ((t.int("deferCount") ?: 0) >= 3) deferring = true else gone(dateText(context, d, "EEEEdMMMM"), { ui.repo.editDay(d) { receiveTask(it, t, date) } }, { ui.repo.editDay(d) { removeTask(it, t.id) } }) }
    val own = ownOf(ui.planner.inbox, t)
    fun toList(where: Int, how: String, f: (JsonObject) -> JsonObject) = gone(context.getString(where), { ui.repo.edit("inbox") { b -> intoLists(b, t, f(t), how, ui.today) } }, { ui.repo.edit("inbox") { b -> outOfLists(b, t, own) } })
    val waits = t.flag("waiting") && (t.str("review") ?: "9") < ui.today
    Column(Modifier.padding(bottom = 8.dp)) {
        TickRow(t.str("text").orEmpty(), false, { tickDayTask(ui, date, t) }, meta = listOfNotNull(if ((t.int("deferCount") ?: 0) >= 3) stringResource(R.string.w_openLoopDeferred) else null, if (waits) stringResource(R.string.w_openLoopReviewDue) else null).joinToString(" · "), late = true)
        ChipRow {
            Choice(stringResource(R.string.w_handoffTomorrow), false) { toDay(tomorrow) }
            Choice(stringResource(R.string.w_handoffDate), false) { picking = true }
            if (ui.on("inbox")) {
                Choice(stringResource(R.string.w_openLoopTaskList), false) { toList(R.string.w_openLoopTaskList, "list") { it.with("someday" to null, "due" to null, "dueTime" to null, "start" to null, "remind" to null, "waiting" to null, "waitingNote" to null, "review" to null) } }
                Choice(stringResource(R.string.someday), false) { toList(R.string.someday, "someday") { it.with("someday" to true) } }
                Choice(stringResource(R.string.w_openLoopDrop), false) { toList(R.string.w_openLoopDrop, "drop") { it.with("done" to false, "doneAt" to null, "cancelled" to true) } }
            }
        }
    }
    if (picking) DateDialog(addDays(date, 2), { picking = false }) { if (it > date) toDay(it) }
    if (deferring) DeferDialog(listOf(t), { deferring = false }) { back, deleted ->
        ui.repo.editDay(date) { removeTask(it, t.id) }
        ui.repo.edit("inbox") { b -> settle(b, back, deleted, ui.today, iso(System.currentTimeMillis())) }
    }
}

@Composable private fun Tomorrow(ui: Ui, date: String) {
    val context = LocalContext.current
    val events by ui.repo.events.collectAsStateWithLifecycle()
    val day = ui.planner.day(date)
    val blocks = activeBlocks(day)
    Column(Modifier.padding(start = 38.dp, bottom = 10.dp)) {
        if (blocks.isEmpty()) Muted(stringResource(R.string.w_nothingBlockedFor, dateText(context, date, "EEEE")))
        blocks.take(4).forEach { b -> Row(Modifier.padding(vertical = 4.dp)) { Muted(clock(context, b.start), Modifier.width(70.dp)); Text(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }) } }
        val f = forecast((ui.settings.int("startHour") ?: 9) * 60, blocks, day.rows("tasks"), events[date].orEmpty().filter { !it.flag("allDay") }.map { it.span }, ui.settings)
        f.finish?.let { end -> Small(if (end > f.close) stringResource(R.string.w_forecast_overrun, clock(context, end), end - f.close) else stringResource(R.string.w_forecast_fits, clock(context, f.close)), Modifier.padding(top = 4.dp)) }
        Quiet(stringResource(R.string.w_planDay, dateText(context, date, "EEEE")), { ui.go("day/$date") }, Modifier.offset(x = (-8).dp))
    }
}

@Composable private fun ShutdownBills(ui: Ui) {
    val context = LocalContext.current
    val today = LocalDate.now().toString()
    val doc = ui.doc("bills")
    val due = dueIn(doc.rows("items"), paymentCutoff(today), addDays(today, 1)).filter { !it.paid(today) }
    if (due.isEmpty()) return
    Card(title = stringResource(R.string.w_nav_bills), action = stringResource(R.string.w_bills_all) to { ui.go("bills") }) {
        due.forEach { d -> Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Text(d.bill.str("name").orEmpty()); Small("${money(context, d.bill.num("amount") ?: 0.0, doc.str("currency") ?: "EUR")} · ${dateText(context, d.date, "dMMM")}", color = if (d.overdue(today)) ink.negative else ink.muted) }
            Quiet(stringResource(R.string.w_bills_markPaid), { payBill(ui, context, d, true) })
        } }
    }
}

/** The steps of the ritual: rewritten, moved, added. */
@Composable fun RitualEditor(ui: Ui, onClose: () -> Unit) {
    val steps = ui.settings.rows("ritual")
    fun save(l: List<JsonObject>) = ui.saveSettings("ritual" to l)
    Sheet(onClose, stringResource(R.string.w_editSteps)) {
        steps.forEachIndexed { i, x ->
            key(x.id) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    var words by remember { mutableStateOf(x.str("text").orEmpty()) }
                    Field(words, { words = it; save(steps.change(x.id) { s -> s.with("text" to words) }) }, stringResource(R.string.w_stepN, i + 1), Modifier.weight(1f))
                    Menu(stringResource(R.string.more_for, x.str("text").orEmpty()), listOfNotNull(
                        if (i > 0) stringResource(R.string.w_habitUp) to { save(steps.toMutableList().apply { add(i - 1, removeAt(i)) }) } else null,
                        if (i < steps.lastIndex) stringResource(R.string.w_habitDown) to { save(steps.toMutableList().apply { add(i + 1, removeAt(i)) }) } else null,
                        stringResource(R.string.delete) to { save(steps.filter { it.id != x.id }) },
                    ))
                }
            }
        }
        Adder(stringResource(R.string.w_addStep)) { save(steps + obj("id" to uid(), "text" to it)) }
    }
}

/** What really happened on each block: time worked away from the timer, and why it went differently. */
@Composable private fun Ledger(ui: Ui, date: String, day: Doc) {
    val context = LocalContext.current
    val blocks = effectivePlan(day).filter { it.end > it.start }
    if (blocks.isEmpty()) return
    var open by remember { mutableStateOf<JsonObject?>(null) }
    val sessions = day.child("focus")?.rows("sessions").orEmpty()
    Card(title = stringResource(R.string.w_ledger_title)) {
        Small(stringResource(R.string.w_ledger_about), Modifier.padding(bottom = 4.dp))
        blocks.forEachIndexed { i, b ->
            if (i > 0) Rule()
            val n = sessions.filter { it.str("blockId") == b.id }.sumOf { it.int("minutes") ?: 0 }
            Line(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, "${clock(context, b.start)}–${clock(context, b.end)}", if (n > 0) duration(context, n) else null, onClick = { open = b })
        }
    }
    open?.let { b ->
        var minutes by remember(b.id) { mutableIntStateOf(30) }
        var reason by remember(b.id) { mutableStateOf<String?>(null) }
        fun change(f: (List<JsonObject>) -> List<JsonObject>) = ui.repo.editDay(date) { d -> (d.child("focus") ?: obj("active" to kotlinx.serialization.json.JsonNull)).let { x -> d.with("focus" to x.with("sessions" to f(x.rows("sessions")))) } }
        Sheet({ open = null }, b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }) {
            sessions.filter { it.str("blockId") == b.id }.forEach { x ->
                Line(duration(context, x.int("minutes") ?: 0), listOfNotNull(if (x.str("source") == "manual") stringResource(R.string.w_ledger_addedAfter) else millis(x.str("start"))?.let { timeText(context, it) }, x.str("reason")?.let { reasonName(it) }).joinToString(" · "),
                    end = { if (x.str("source") == "manual") Tool(Icons.Close, stringResource(R.string.w_ledger_remove), { change { l -> l.filter { it.id != x.id } } }, tint = ink.muted) })
            }
            Stepper(stringResource(R.string.w_ledger_minutesLabel, b.str("label").orEmpty()), duration(context, minutes), { minutes = maxOf(5, minutes - 5) }, { minutes = minOf(600, minutes + 5) })
            Picker(stringResource(R.string.w_ledger_weekReasons), listOf<Pair<String?, String>>(null to stringResource(R.string.w_ledger_noReason)) + listOf("interrupted", "ranLong", "energy", "changed").map { it to reasonName(it) }, reason, { reason = it })
            Primary(stringResource(R.string.add), {
                val now = iso(System.currentTimeMillis())
                change { it + obj("id" to uid(), "blockId" to b.id, "label" to b["label"], "kind" to b["kind"], "subject" to b["subject"], "start" to now, "end" to now, "minutes" to minutes, "source" to "manual", "reason" to reason) }
                open = null
            }, Modifier.fillMaxWidth())
        }
    }
}

/** The finished day as a picture, to keep or share. */
@Composable private fun DayCard(ui: Ui, date: String, day: Doc) {
    val context = LocalContext.current
    val picture = remember(day, ui.settings) { drawDay(context, ui, date, day) }
    Card(title = stringResource(R.string.w_cardTitle)) {
        Image(picture.asImageBitmap(), stringResource(R.string.w_cardAlt, dateText(context, date, "EEEEdMMMM")), Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small))
        Secondary(stringResource(R.string.w_cardShare), { share(context, "shutdown-$date.png", "image/png", ByteArrayOutputStream().also { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()) }, Modifier.fillMaxWidth().padding(top = 12.dp))
    }
}

/** 1080 × 1350, in the planner's own look whatever the phone's theme: the picture leaves the phone. */
private fun drawDay(context: Context, ui: Ui, date: String, day: Doc): Bitmap {
    val bitmap = createBitmap(1080, 1350)
    val c = Canvas(bitmap)
    val jost = ResourcesCompat.getFont(context, R.font.jost)
    val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    val dark = 0xFF0A0A0A.toInt(); val soft = 0xFF6B6B6B.toInt(); val pale = 0xFFECECEC.toInt(); val hue = 0xFF1D5FBF.toInt()
    fun text(s: String, x: Float, y: Float, size: Float, color: Int, medium: Boolean = true, max: Float = 9999f) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.create(jost, if (medium) Typeface.BOLD else Typeface.NORMAL); textSize = size; this.color = color; isFakeBoldText = false }
        val shown = if (p.measureText(s) <= max) s else s.take(p.breakText(s, true, max - p.measureText("…"), null)) + "…"
        c.drawText(shown, x, y, p)
    }
    fun box(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int) { fill.color = color; c.drawRoundRect(x, y, x + w, y + h, r, r, fill) }
    fun tick(x: Float, y: Float, s: Float, w: Float) { line.color = hue; line.strokeWidth = w; c.drawPath(Path().apply { moveTo(x, y + s * .5f); lineTo(x + s * .38f, y + s * .85f); lineTo(x + s, y) }, line) }
    c.drawColor(0xFFF5F5F5.toInt())
    box(48f, 48f, 984f, 1254f, 48f, 0xFFFFFFFF.toInt())
    text("Shutdown Complete", 96f, 134f, 30f, soft)
    text(dateText(context, date, "EEEEdMMMM"), 96f, 226f, 58f, dark, max = 888f)
    val blocks = effectivePlan(day)
    val top = 300f
    val bottom = 1130f
    if (blocks.isNotEmpty()) {
        val r0 = blocks.minOf { it.start } / 60 * 60
        val r1 = (blocks.maxOf { it.end } + 59) / 60 * 60
        val ppm = (bottom - top) / maxOf(60, r1 - r0)
        for (m in r0..r1 step if (r1 - r0 > 600) 120 else 60) { val y = top + (m - r0) * ppm; line.color = pale; line.strokeWidth = 2f; c.drawLine(192f, y, 560f, y, line); text(clock(context, m), 96f, y + 9, 24f, soft, false) }
        for (b in blocks) {
            val y = top + (b.start - r0) * ppm + 3
            val h = maxOf(6f, (b.end - b.start) * ppm - 6)
            val deep = b.str("kind") == "deep"
            box(200f, y, 360f, h, minOf(14f, h / 2), if (deep) dark else if (b.str("kind") == "personal") pale else 0xFFE2E2E2.toInt())
            if (h >= 34) text(b.str("label").orEmpty(), 220f, y + minOf(h / 2 + 10, 40f), 26f, if (deep) -1 else dark, max = 320f)
        }
    }
    var y = top + 20
    val tasks = day.rows("tasks")
    for ((name, value) in listOf(context.getString(R.string.w_focusMetric) to duration(context, dayFocus(day, ui.settings)), context.getString(R.string.kind_deep) to duration(context, minutesOfKind(day, "deep")), context.getString(R.string.tasks) to "${tasks.count { it.flag("done") }}/${tasks.size}")) {
        text(name, 640f, y, 26f, soft, false); text(value, 640f, y + 62, 54f, dark, max = 344f); y += 150
    }
    ui.settings.rows("metrics").filter { isHabit(it) && !it.flag("archived") && habitPlanned(it, date) && habitState(it, day, date) != HabitState.Skipped }.take(5).forEach { h ->
        val done = habitState(h, day, date) == HabitState.Done
        line.color = if (done) dark else 0xFFD4D4D4.toInt(); line.strokeWidth = 3f
        c.drawRoundRect(640f, y - 26, 672f, y + 6, 8f, 8f, line)
        if (done) tick(648f, y - 18, 17f, 4f)
        text(h.str("name").orEmpty(), 690f, y, 28f, if (done) dark else soft, false, 294f); y += 52
    }
    line.color = pale; line.strokeWidth = 2f; c.drawLine(96f, 1190f, 984f, 1190f, line)
    line.color = dark; line.strokeWidth = 3.5f; c.drawRoundRect(96f, 1222f, 140f, 1266f, 10f, 10f, line)
    tick(106f, 1232f, 25f, 5f)
    text(context.getString(R.string.day_closed) + (millis(day.child("shutdown")?.str("at"))?.let { " · " + timeText(context, it) } ?: ""), 160f, 1256f, 34f, dark, max = 824f)
    return bitmap
}
