package sc.app.ui

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.io.IOException

private val Numerals: TextStyle @Composable get() = MaterialTheme.typography.displayLarge.copy(fontFeatureSettings = "tnum")
@Composable private fun phaseColor(phase: String?) = if (phase == "long") ink.long else if (phase == "short") ink.short else ink.hue

@Composable fun FocusScreen(ui: Ui) {
    val context = LocalContext.current
    val planner = ui.planner
    val day = planner.doc("day:${planner.focusDay}")
    val active = activeFocus(day)
    val today = planner.day(ui.today)
    val total = dayFocus(today, ui.settings)
    val sessions = today.child("focus")?.rows("sessions").orEmpty()
    var room by rememberSaveable { mutableStateOf(false) }
    var config by rememberSaveable { mutableStateOf(false) }
    val f = focusSettings(ui.settings)
    // a quieter break: the room opens by itself when one begins, and closes with it
    LaunchedEffect(active?.str("phase")) { if (f.flag("fullscreenBreak")) { if (active != null && active.str("phase") != "focus") room = true else if (active == null) room = false } }
    Screen(ui, stringResource(R.string.tab_focus), if (total > 0) stringResource(R.string.focused_today, duration(context, total), sessions.size) else stringResource(R.string.no_focus_today), actions = {
        Tool(Icons.Home, stringResource(R.string.w_roomOpen), { room = true })
        Tool(Icons.Settings, stringResource(R.string.w_focusSettings), { config = true })
    }) {
        Card { if (active != null) Running(ui, day!!, active) else Setup(ui) }
        Sounds()
        SessionsCard(ui, ui.today, today, true)
        NextBlocks(ui, today)
        FourWeeks(ui)
        if (ui.on("friends")) Friends(ui, active)
    }
    if (room) Room(ui, day, active) { room = false }
    if (config) FocusConfig(ui) { config = false }
}

/** The phase under way, to the second. */
@Composable private fun rememberNow(key: Any?): Long { val now by produceState(System.currentTimeMillis(), key) { while (true) { value = System.currentTimeMillis(); delay(1000 - System.currentTimeMillis() % 1000) } }; return now }

@Composable private fun Clock(a: JsonObject, size: androidx.compose.ui.unit.Dp = 256.dp) {
    val context = LocalContext.current
    val left = secondsLeft(a, rememberNow(a))
    val total = maxOf(1, (a.num("plannedMin")?.times(60))?.toInt() ?: 60)
    val up = isCountUp(a)
    val color by animateColorAsState(phaseColor(a.str("phase")), label = "phase")
    // the alarm ends the phase too; with the screen open it ends on the second
    LaunchedEffect(left, a) { if (left == 0 && !isPaused(a)) Alarms.refresh(context) }
    Ring(if (up) (total - left) % 3600 / 3600f else left / total.toFloat(), size, 7.dp, Modifier.alpha(if (isPaused(a)) .5f else 1f), color) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(Notify.phaseName(context, a), color = color, style = MaterialTheme.typography.labelLarge)
            Text(clockOf(if (up) total - left else left), style = Numerals)
            Small(if (isPaused(a)) stringResource(R.string.paused) else if (up) "" else phaseEnd(a)?.let { stringResource(R.string.w_miniEnds, timeText(context, it)) }.orEmpty())
        }
    }
}

/** Rounds of the cycle: done, the one under way, those to come. */
@Composable private fun Rounds(day: Doc?, a: JsonObject?, every: Int) {
    val done = cycleDone(day?.child("focus")).let { n -> if (n > 0 && n % every == 0 && a != null && a.str("phase") != "focus") every else n % every }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        repeat(every) { i -> Box(Modifier.size(if (i == done && a?.str("phase") == "focus") 22.dp else 8.dp, 8.dp).clip(CircleShape).background(if (i < done) ink.primary else if (i == done && a?.str("phase") == "focus") ink.hue else ink.control)) }
    }
}

@Composable private fun ColumnScope.Running(ui: Ui, day: Doc, a: JsonObject) {
    val context = LocalContext.current
    val focus = a.str("phase") == "focus"
    val f = focusSettings(ui.settings)
    val shared = a.str("roomId") != null
    val locked = f.flag("strict") && focus
    var skipping by remember { mutableStateOf(false) }
    val every = maxOf(1, f.int("longEvery") ?: 4)
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Clock(a)
        val label = a.str("label").orEmpty()
        if (label.isNotEmpty()) Text(label, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        a.str("intent")?.let { Muted(it) }
        if (!a.flag("countUp")) Rounds(day, a, every)
    }
    Primary(stringResource(if (isPaused(a)) R.string.resume else R.string.pause), { Focus.toggle(ui.repo) }, Modifier.fillMaxWidth().padding(top = 10.dp), enabled = !shared && !locked)
    Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!isCountUp(a) && !shared) Secondary(stringResource(R.string.plus5), { Focus.extend(ui.repo) }, Modifier.weight(1f))
        Secondary(stringResource(if (focus) R.string.finish else R.string.end_break), {
            // a phase that ran a while asks how much of it to count; a break or a short start just ends
            if (focus && !isCountUp(a) && (a.num("plannedMin") ?: 0.0) * 60 - secondsLeft(a, System.currentTimeMillis()) > 60) skipping = true else Focus.finish(ui.repo, early = true)
        }, Modifier.weight(1f), enabled = !locked)
        Menu(stringResource(R.string.w_dayActions), listOfNotNull(
            if (!shared && !locked) stringResource(R.string.w_focusReset) to { Focus.restart(ui.repo); Unit } else null,
            stringResource(R.string.w_cycleReset) to { ui.repo.editDay(ui.planner.focusDay, ::resetCycle); Unit },
            if (focus && !locked) stringResource(R.string.give_up) to {
                val date = ui.planner.focusDay
                Focus.cancel(ui.repo)
                ui.undo(context.getString(R.string.focus_dropped)) { ui.repo.editDay(date) { d -> if (activeFocus(d) == null) d.with("focus" to (d.child("focus") ?: obj()).with("active" to a)) else d } }
            } else null,
        ))
    }
    if (locked) Small(stringResource(R.string.w_focusGroups_strict), Modifier.padding(top = 8.dp))
    if (!focus) a.str("sessionId")?.let { id ->
        // the break is the moment to say how the session went
        val s = day.child("focus")?.rows("sessions")?.find { it.id == id } ?: return@let
        Spacer(Modifier.height(12.dp))
        key(id) { Notes(s.str("note").orEmpty(), { t -> ui.repo.editDay(ui.planner.focusDay) { d -> changeSession(d, id) { it.with("note" to t.trim().ifEmpty { null }) } } }, stringResource(R.string.session_note), lines = 2) }
        Secondary(stringResource(R.string.start_focus), { Focus.finish(ui.repo, early = true); Focus.startWith(ui.repo, a.str("label").orEmpty(), f.int("focusMin") ?: 25, task = a.child("task"), blockId = a.str("blockId")) }, Modifier.fillMaxWidth().padding(top = 10.dp))
    }
    if (skipping) {
        val ran = ((a.num("plannedMin") ?: 0.0) - secondsLeft(a, System.currentTimeMillis()) / 60.0).toInt()
        Sheet({ skipping = false }, stringResource(R.string.w_skipTitle)) {
            Muted(stringResource(R.string.w_skipRan, ran, a.int("plannedMin") ?: 0))
            Primary(stringResource(R.string.w_skipElapsed, maxOf(1, ran)), { skipping = false; Focus.finish(ui.repo, early = true) }, Modifier.fillMaxWidth())
            Secondary(stringResource(R.string.w_skipFull, a.int("plannedMin") ?: 0), { skipping = false; Focus.finishFull(ui.repo) }, Modifier.fillMaxWidth())
            Quiet(stringResource(R.string.w_skipCancel), { skipping = false }, Modifier.align(Alignment.CenterHorizontally))
        }
    }
}

@Composable private fun ColumnScope.Setup(ui: Ui) {
    val context = LocalContext.current
    val s = ui.settings
    val f = focusSettings(s)
    val usual = f.int("focusMin") ?: 25
    val flow = s.child("views")?.child("focus")?.str("mode") == "flowtime"
    var minutes by rememberSaveable(usual) { mutableIntStateOf(usual) }
    val now = rememberMinute(ui.today)
    val blocks = activeBlocks(ui.planner.day(ui.today)).filter { it.end > now && it.str("kind") != "personal" }
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    val block = blocks.find { it.id == picked }
    var label by rememberSaveable { mutableStateOf("") }
    var intent by rememberSaveable { mutableStateOf("") }
    fun start() {
        val ref = block?.child("task")
        val task = if (ref == null) null else if (ref.str("list") == "inbox") obj("id" to ref.id, "text" to block["label"]) else ui.planner.day(ui.today).rows("tasks").find { it.id == ref.id }?.let { obj("id" to it.id, "text" to it["text"], "day" to true) }
        Focus.startWith(ui.repo, block?.str("label") ?: label.trim(), minutes, countUp = flow, task = task, intent = intent, blockId = block?.id)
    }
    // the timer runs either way; without the permission it just cannot say so
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { start() }

    Segments(listOf(false to stringResource(R.string.fixed), true to stringResource(R.string.flowtime)), flow, { ui.saveView("focus", "mode" to if (it) "flowtime" else "fixed") })
    Column(Modifier.fillMaxWidth().padding(vertical = 18.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Ring(if (flow) 0f else 1f, 256.dp, 7.dp) { Text(if (flow) "00:00" else clockOf(minutes * 60), style = Numerals) }
        if (!flow) Rounds(ui.planner.doc("day:${ui.today}"), null, maxOf(1, f.int("longEvery") ?: 4))
    }
    if (!flow) ChipRow { listOf(15, 25, 45, 50, 60, 90, usual).distinct().sorted().forEach { m -> Choice(duration(context, m), minutes == m, { minutes = m }) } }
    else Muted(stringResource(R.string.flowtime_hint))
    if (blocks.isNotEmpty()) {
        Small(stringResource(R.string.work_on), Modifier.padding(top = 14.dp, bottom = 4.dp))
        ChipRow { blocks.take(8).forEach { b -> Choice((if (now in b.start until b.end) "● " else "") + b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, block?.id == b.id, { picked = if (picked == b.id) null else b.id }) } }
    }
    if (block == null) Field(label, { label = it }, stringResource(R.string.focus_label), Modifier.padding(top = 10.dp))
    if (block != null || label.isNotBlank()) Field(intent, { intent = it }, stringResource(R.string.w_intentLabel), Modifier.padding(top = 8.dp))
    block?.str("resumeNote")?.let { Small(it, Modifier.padding(top = 8.dp)) }
    Primary(stringResource(R.string.start_focus), { if (Build.VERSION.SDK_INT >= 33 && !Notify.allowed(context)) ask.launch(Manifest.permission.POST_NOTIFICATIONS) else start() }, Modifier.fillMaxWidth().padding(top = 16.dp))
}

/** Rain, waves, a fire, brown noise. */
@Composable private fun Sounds() {
    val context = LocalContext.current
    val playing by Ambient.playing.collectAsStateWithLifecycle()
    var volume by remember { mutableFloatStateOf(Look.text("volume").toFloatOrNull() ?: .5f) }
    Card(title = stringResource(R.string.w_ambientLabel)) {
        ChipRow {
            Choice(stringResource(R.string.w_ambient_off), playing == null) { Ambient.stop(context) }
            listOf("rain" to R.string.w_ambient_rain, "waves" to R.string.w_ambient_waves, "fire" to R.string.w_ambient_fire, "brown" to R.string.w_ambient_brown).forEach { (k, n) -> Choice(stringResource(n), playing == k) { Ambient.play(context, if (playing == k) null else k) } }
        }
        if (playing != null) LevelSlider(stringResource(R.string.w_volume), volume) { volume = it; Ambient.setVolume(it) }
    }
}
@Composable private fun LevelSlider(label: String, value: Float, range: ClosedFloatingPointRange<Float> = 0f..1f, steps: Int = 0, text: String? = null, onDone: () -> Unit = {}, onChange: (Float) -> Unit) = Column(Modifier.padding(top = 8.dp)) {
    Row { Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge); if (text != null) Text(text, style = MaterialTheme.typography.titleSmall) }
    Slider(value, onChange, valueRange = range, steps = steps, onValueChangeFinished = onDone, colors = SliderDefaults.colors(thumbColor = ink.primary, activeTrackColor = ink.primary, inactiveTrackColor = ink.raised, activeTickColor = Color.Transparent, inactiveTickColor = Color.Transparent))
}

/** A day's sessions; each opens to be noted on, tied to a block or taken out. */
@Composable fun SessionsCard(ui: Ui, date: String, day: Doc, always: Boolean = false) {
    val context = LocalContext.current
    val sessions = day.child("focus")?.rows("sessions").orEmpty()
    if (sessions.isEmpty() && !always) return
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    fun line(s: JsonObject): String {
        val a = millis(s.str("start"))
        val z = millis(s.str("end"))
        return listOfNotNull(if (s.str("source") == "manual") context.getString(R.string.w_ledger_addedAfter) else if (a != null && z != null) "${timeText(context, a)}–${timeText(context, z)}" else null, s.str("reason")?.let { r -> context.getString(when (r) { "ranLong" -> R.string.w_ledger_reasons_ranLong; "energy" -> R.string.w_ledger_reasons_energy; "changed" -> R.string.w_ledger_reasons_changed; else -> R.string.w_ledger_reasons_interrupted }) }, s.str("intent"), s.str("note")).joinToString(" · ")
    }
    Card(title = stringResource(if (date == ui.today) R.string.sessions_today else R.string.w_focusJournal), trailing = if (sessions.isEmpty()) null else duration(context, sessions.sumOf { it.int("minutes") ?: 0 })) {
        if (sessions.isEmpty()) Muted(stringResource(R.string.w_noSessionsHint))
        sessions.asReversed().forEachIndexed { i, s -> if (i > 0) Rule(); Line(s.str("label").orEmpty().ifEmpty { stringResource(R.string.focus_free) }, line(s), duration(context, s.int("minutes") ?: 0), onClick = { open = s.id }, end = {}) }
    }
    sessions.find { it.id == open }?.let { s ->
        Sheet({ open = null }, s.str("label").orEmpty().ifEmpty { stringResource(R.string.focus_free) }) {
            Muted("${duration(context, s.int("minutes") ?: 0)} · ${line(s)}")
            key(s.id) { Notes(s.str("note").orEmpty(), { t -> ui.repo.editDay(date) { d -> changeSession(d, s.id) { it.with("note" to t.trim().ifEmpty { null }) } } }, stringResource(R.string.session_note), lines = 3) }
            val blocks = activeBlocks(day)
            if (blocks.isNotEmpty()) Picker(stringResource(R.string.w_linkSessionTitle), listOf<Pair<String?, String>>(null to stringResource(R.string.w_freeFocus)) + blocks.map { it.id to "${clock(context, it.start)} ${it.str("label").orEmpty()}" }, s.str("blockId")?.takeIf { b -> blocks.any { it.id == b } }, { b ->
                ui.repo.editDay(date) { d -> linkSession(d, s.id, activeBlocks(d).find { it.id == b }, context.getString(R.string.w_freeFocus)) }
            })
            Quiet(stringResource(R.string.delete), {
                open = null
                ui.repo.editDay(date) { d -> changeSession(d, s.id) { null } }
                ui.undo(context.getString(R.string.deleted, s.str("label").orEmpty())) { ui.repo.editDay(date) { d -> (d.child("focus") ?: obj("active" to JsonNull)).let { f -> d.with("focus" to f.with("sessions" to (f.rows("sessions") + s).sortedBy { it.str("start") })) } } }
            }, color = ink.negative)
        }
    }
}

@Composable private fun NextBlocks(ui: Ui, day: Doc) {
    val context = LocalContext.current
    val now = rememberMinute(ui.today)
    val blocks = activeBlocks(day).filter { it.str("kind") != "personal" }
    val sessions = day.child("focus")?.rows("sessions").orEmpty()
    fun of(b: JsonObject) = sessions.filter { it.str("blockId") == b.id || !b.str("label").isNullOrEmpty() && it.str("label") == b.str("label") }.sumOf { it.int("minutes") ?: 0 }
    val done = blocks.filter { of(it) > 0 }
    if (done.isNotEmpty()) Card(title = stringResource(R.string.w_focusByBlock)) { done.forEach { b -> Meter(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, stringResource(R.string.w_focusedOf, duration(context, of(b)), duration(context, b.end - b.start)), of(b) / (b.end - b.start).toFloat()) } }
    val next = blocks.filter { it.start > now }.take(3)
    if (next.isNotEmpty()) Card(title = stringResource(R.string.w_planNext), onClick = { ui.go("day") }) { next.forEach { b -> Row(Modifier.padding(vertical = 6.dp)) { Muted(clock(context, b.start), Modifier.width(74.dp)); Text(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }) } } }
}

@Composable private fun FourWeeks(ui: Ui) {
    val context = LocalContext.current
    NeedDays(ui, addDays(ui.today, -34), ui.today)
    val days = (27 downTo 0).map { addDays(ui.today, -it) }
    val m = days.map { dayFocus(ui.planner.doc("day:$it"), ui.settings) }
    if (m.all { it == 0 }) return
    val goal = ui.settings.rows("metrics").find { it.id == (focusSettings(ui.settings).str("metricId") ?: "deep") }?.num("target")
    val week = weekDays(ui.thisWeek, ui.weekStart).filter { it <= ui.today }.sumOf { dayFocus(ui.planner.doc("day:$it"), ui.settings) }
    Card(title = stringResource(R.string.w_focusFourWeeks)) {
        Facts(duration(context, week) to stringResource(R.string.w_focusStats_week), duration(context, m.filter { it > 0 }.average().toInt()) to stringResource(R.string.w_focusStats_avg), duration(context, m.max()) to stringResource(R.string.w_focusStats_best), modifier = Modifier.padding(bottom = 16.dp))
        Bars(days.mapIndexed { i, d -> if (i % 7 == 0) dateText(context, d, "dMMM") else "" }, listOf(m.map { it / 60f } to ink.hue), stringResource(R.string.unit_h), goal = goal?.toFloat(), spoken = days.map { dateText(context, it, "dMMMM") }) { ui.go("day/${days[it]}") }
    }
}

/** The timer alone on the whole screen, which stays awake. */
@Composable private fun Room(ui: Ui, day: Doc?, a: JsonObject?, onClose: () -> Unit) {
    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        BackHandler(onBack = onClose)
        // the room is a window of its own: it hides the bars and keeps the screen on while it is open
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        DisposableEffect(window) {
            window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            window?.let { WindowInsetsControllerCompat(it, it.decorView) }?.hide(WindowInsetsCompat.Type.systemBars())
            onDispose { window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        }
        Surface(Modifier.fillMaxSize(), color = ink.ground) {
            Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 20.dp)) {
                var tasks by rememberSaveable { mutableStateOf(false) }
                Row(Modifier.align(Alignment.End)) {
                    Tool(if (tasks) Icons.Sound else Icons.Tasks, stringResource(if (tasks) R.string.w_ambientLabel else R.string.tasks), { tasks = !tasks })
                    Tool(Icons.Close, stringResource(R.string.w_roomLeave), onClose)
                }
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(22.dp, Alignment.CenterVertically)) {
                    if (a != null) {
                        Clock(a, 280.dp)
                        a.str("label")?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center) }
                        Rounds(day, a, maxOf(1, focusSettings(ui.settings).int("longEvery") ?: 4))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (a.str("roomId") == null) Primary(stringResource(if (isPaused(a)) R.string.resume else R.string.pause), { Focus.toggle(ui.repo) })
                            if (a.str("phase") != "focus") Secondary(stringResource(R.string.end_break), { Focus.finish(ui.repo, early = true) })
                        }
                    } else {
                        Ring(1f, 280.dp, 7.dp) { Text(clockOf((focusSettings(ui.settings).int("focusMin") ?: 25) * 60), style = Numerals) }
                        Primary(stringResource(R.string.start_focus), { Focus.startWith(ui.repo, "", focusSettings(ui.settings).int("focusMin") ?: 25) })
                    }
                }
                if (tasks) RoomTasks(ui, a) else Sounds()
            }
        }
    }
}

/** The day's open tasks inside the room: tick one, add one, or give the running session to it. */
@Composable private fun RoomTasks(ui: Ui, a: JsonObject?) {
    val open = ui.planner.day(ui.today).rows("tasks").filter { !it.flag("done") && !it.flag("cancelled") }
    val strict = focusSettings(ui.settings).flag("strict") && a?.str("phase") == "focus"
    Card(Modifier.heightIn(max = 320.dp), title = stringResource(R.string.tasks_n, open.size)) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            open.forEach { t -> key(t.id) { TickRow(t.str("text").orEmpty(), false, { tickDayTask(ui, ui.today, t) }, trailing = {
                if (a?.child("task")?.id == t.id) Icon(Icons.Focus, null, tint = ink.hue)
                else if (!strict && a?.str("roomId") == null) Quiet(stringResource(R.string.w_roomTaskFocus), {
                    // the time so far belongs to what was worked on; the rest of the phase goes to this task
                    val left = a?.let { maxOf(1, (secondsLeft(it, System.currentTimeMillis()) + 59) / 60) } ?: focusSettings(ui.settings).int("focusMin") ?: 25
                    if (a != null) Focus.finish(ui.repo, early = true)
                    Focus.startWith(ui.repo, t.str("text").orEmpty(), left, task = obj("id" to t.id, "text" to t["text"], "day" to true), blockId = a?.str("blockId"))
                })
            }) } }
            Adder(stringResource(R.string.w_captureTask)) { line -> ui.repo.editDay(ui.today) { d -> d.with("tasks" to d.rows("tasks") + obj("id" to uid(), "text" to line, "done" to false)) } }
        }
    }
}

// ---- the timer's settings ----

@Composable fun FocusConfig(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    val f = focusSettings(ui.settings)
    fun set(vararg x: Pair<String, Any?>) = ui.repo.edit("settings") { s -> s.with("focus" to (s.child("focus") ?: obj()).with(*x)) }
    @Composable fun number(key: String, label: Int, usual: Int, range: IntRange, unit: String, step: Int = 1) {
        var v by remember(f.int(key)) { mutableFloatStateOf((f.int(key) ?: usual).toFloat()) }
        val at = (v / step).toInt() * step
        LevelSlider(stringResource(label), v, range.first.toFloat()..range.last.toFloat(), (range.last - range.first) / step - 1, "${maxOf(range.first, at)} $unit", { set(key to maxOf(range.first, at)) }) { v = it }
    }
    Sheet(onClose, stringResource(R.string.w_focusSettings)) {
        val m = stringResource(R.string.unit_m)
        Column {
            Text(stringResource(R.string.w_focusGroups_durations), style = MaterialTheme.typography.titleSmall)
            number("focusMin", R.string.w_focusLen, 25, 5..120, m, 5); number("shortMin", R.string.w_shortLen, 5, 1..30, m); number("longMin", R.string.w_longLen, 15, 5..60, m, 5); number("longEvery", R.string.w_longEveryLabel, 4, 2..8, stringResource(R.string.w_sessionsWord))
        }
        Column {
            Text(stringResource(R.string.flowtime), style = MaterialTheme.typography.titleSmall)
            number("flowBreakPct", R.string.w_flowBreakPct, 20, 5..50, "%", 5); number("flowBreakMin", R.string.w_flowBreakMin, 5, 1..30, m); number("flowBreakMax", R.string.w_flowBreakMax, 20, 5..60, m, 5)
        }
        Column {
            Text(stringResource(R.string.w_focusGroups_flow), style = MaterialTheme.typography.titleSmall)
            SwitchRow(stringResource(R.string.w_focusOptions_autoBreak), f.bool("autoBreak") != false, { set("autoBreak" to it) }, stringResource(R.string.w_focusGroups_autoBreak))
            SwitchRow(stringResource(R.string.w_focusOptions_autoFocus), f.flag("autoFocus"), { set("autoFocus" to it) }, stringResource(R.string.w_focusGroups_autoFocus))
            SwitchRow(stringResource(R.string.w_focusOptions_fullscreenBreak), f.flag("fullscreenBreak"), { set("fullscreenBreak" to it) }, stringResource(R.string.w_focusGroups_fullscreenBreak))
            SwitchRow(stringResource(R.string.w_focusOptions_strict), f.flag("strict"), { set("strict" to it) }, stringResource(R.string.w_focusGroups_strict))
            SwitchRow(stringResource(R.string.w_scheduledFocus), ui.settings.child("reminders")?.flag("autoFocus") == true, { on -> ui.repo.edit("settings") { s -> s.with("reminders" to (s.child("reminders") ?: obj("before" to JsonNull)).with("autoFocus" to on)) } })
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.w_focusGroups_audio), style = MaterialTheme.typography.titleSmall)
            SwitchRow(stringResource(R.string.w_focusOptions_sound), f.bool("sound") != false, { set("sound" to it) })
            Segments(listOf("classic" to stringResource(R.string.w_focusOptions_classic), "soft" to stringResource(R.string.w_focusOptions_soft), "single" to stringResource(R.string.w_focusOptions_single)), f.str("bell") ?: "classic", { set("bell" to it); Bell.ring(f.with("bell" to it)) })
            var v by remember { mutableFloatStateOf((f.num("volume") ?: 1.0).toFloat()) }
            LevelSlider(stringResource(R.string.w_volume), v, text = percent(LocalContext.current, (v * 100).toInt()), onDone = { set("volume" to (v * 20).toInt() / 20.0); Bell.ring(f.with("volume" to v.toDouble())) }) { v = it }
            SwitchRow(stringResource(R.string.w_focusOptions_voice), f.flag("voice"), { set("voice" to it) })
            val metrics = ui.settings.rows("metrics").filter { it.str("kind") == "number" }
            Picker(stringResource(R.string.w_metricFor), listOf<Pair<String?, String>>(null to stringResource(R.string.w_noneOpt)) + metrics.map { it.id to it.str("name").orEmpty() }, f.str("metricId"), { set("metricId" to (it ?: JsonNull)) })
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SwitchRow(stringResource(R.string.w_focusOptions_scheduled), f.flag("scheduled"), { set("scheduled" to it) }, stringResource(R.string.w_focusGroups_empty))
            if (f.flag("scheduled")) {
                val breaks = f.rows("breaks")
                breaks.forEach { b ->
                    key(b.id) {
                        Row(verticalAlignment = Alignment.CenterVertically) { Field(b.str("label").orEmpty(), { v -> set("breaks" to breaks.change(b.id) { it.with("label" to v) }) }, stringResource(R.string.w_focusOptions_breakName), Modifier.weight(1f)); Tool(Icons.Close, stringResource(R.string.w_focusOptions_removeBreak), { set("breaks" to breaks.filter { it.id != b.id }) }, tint = ink.muted) }
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            TimeField(stringResource(R.string.w_focusOptions_breakTime), b.str("time")?.let(::minuteOfTime), { t -> if (t != null) set("breaks" to breaks.change(b.id) { it.with("time" to timeOf(t)) }) }, Modifier.weight(1f))
                            Picker(stringResource(R.string.w_lengthLabel), listOf(5, 10, 15, 20, 30, 45, 60, 90).let { l -> (l + (b.int("minutes") ?: 30)).distinct().sorted() }.map { it to duration(context, it) }, b.int("minutes") ?: 30, { v -> set("breaks" to breaks.change(b.id) { it.with("minutes" to v) }) }, Modifier.weight(1f))
                        }
                    }
                }
                if (breaks.size < 5) Secondary(stringResource(R.string.w_focusOptions_addBreak), { set("breaks" to breaks + obj("id" to uid(), "time" to "12:30", "minutes" to 30, "label" to "")) }, Modifier.fillMaxWidth())
            }
        }
    }
}

// ---- focusing together ----

@Composable private fun Friends(ui: Ui, active: JsonObject?) {
    val context = LocalContext.current
    var again by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { while (true) { delay(10_000); again++ } }
    val s = rememberCall(ui, "api/friends", again = again).obj()
    val friends = s.rows("friends")
    val online = s.rows("online")
    val share = s.child("share") ?: obj()
    var link by rememberSaveable { mutableStateOf("") }
    var minutes by rememberSaveable { mutableIntStateOf(focusSettings(ui.settings).int("focusMin") ?: 25) }
    var options by rememberSaveable { mutableStateOf(false) }
    var email by rememberSaveable { mutableStateOf("") }
    fun act(block: suspend () -> Unit) = ui.attempt(context, { if (it.code == "self") { ui.say(R.string.w_friendSelf); true } else { ui.say(R.string.w_friendFailed); true } }) { block(); again++ }
    fun join(r: JsonObject) = act { val room = ui.repo.call("api/rooms/${r.id}/join", "POST").obj(); Focus.startWith(ui.repo, room.str("label").orEmpty().ifEmpty { context.getString(R.string.w_togetherLabel) }, room.int("minutes") ?: 25, room.str("startsAt")!!, roomId = room.id) }
    /** The room everyone meets in: the one already open, or a new one from now. */
    suspend fun room(): String {
        s.child("room")?.takeIf { it.flag("isHost") }?.let { return it.id }
        active?.str("roomId")?.let { return it }
        if (active != null) throw IOException()
        val r = ui.repo.call("api/rooms", "POST", obj("minutes" to minutes, "invite" to emptyList<String>(), "label" to "")).obj()
        Focus.startWith(ui.repo, context.getString(R.string.w_togetherLabel), r.int("minutes") ?: minutes, r.str("startsAt")!!, roomId = r.id)
        return r.id
    }
    fun status(f: JsonObject): String {
        val x = f.child("status") ?: return context.getString(if (online.any { it.id == f.id }) R.string.w_friendOnline else R.string.w_friendIdle)
        val left = millis(x.str("endsAt"))?.let { maxOf(0, ((it - System.currentTimeMillis()) / 60_000).toInt() + 1) }
        return listOfNotNull(context.getString(when (x.str("state")) { "paused" -> R.string.w_friendPaused; "focus" -> R.string.w_friendFocusing; else -> R.string.w_friendBreak }), left?.let { context.getString(R.string.w_minutesLeft, duration(context, it)) }, x.str("label")?.ifEmpty { null }).joinToString(" · ")
    }
    Card(title = stringResource(R.string.w_together), action = stringResource(if (options) R.string.w_friendsDone else R.string.w_friendsOptions) to { options = !options }) {
        s.rows("invites").forEach { r ->
            Text(stringResource(R.string.w_roomInvite, r.str("host").orEmpty(), r.int("minutes") ?: 0), style = MaterialTheme.typography.titleSmall)
            Row { Primary(stringResource(R.string.w_join), { join(r) }, enabled = active == null); Quiet(stringResource(R.string.w_decline), { act { ui.repo.call("api/rooms/${r.id}/invite", "DELETE") } }) }
        }
        s.rows("incoming").forEach { r ->
            Text(stringResource(R.string.w_wantsFriend, r.str("name").orEmpty().ifEmpty { r.str("email").orEmpty() }), style = MaterialTheme.typography.titleSmall)
            Row { Primary(stringResource(R.string.w_accept), { act { ui.repo.call("api/friends/${r.id}/accept", "POST") } }); Quiet(stringResource(R.string.w_decline), { act { ui.repo.call("api/friends/${r.id}", "DELETE") } }) }
        }
        if (!options) {
            Muted(stringResource(R.string.w_togetherHint))
            if (link.isEmpty()) {
                ChipRow(Modifier.padding(vertical = 8.dp)) { listOf(15, 25, 30, 45, 50, 60, 90).forEach { m -> Choice(duration(context, m), minutes == m) { minutes = m } } }
                Secondary(stringResource(R.string.w_togetherLink), { act { link = ui.repo.account.url.trimEnd('/') + ui.repo.call("api/rooms/${room()}/link", "POST").obj().str("path") } }, Modifier.fillMaxWidth(), enabled = active == null || active.str("roomId") != null)
            } else {
                Text(link, Modifier.padding(vertical = 8.dp), style = MaterialTheme.typography.bodySmall)
                Row { Primary(stringResource(R.string.w_cardShare), { sendText(context, link) }); Quiet(stringResource(R.string.w_copyLink), { copy(context, link); ui.say(R.string.w_linkCopied) }) }
            }
            friends.forEach { f -> Line(f.str("name").orEmpty(), status(f), end = { if (online.any { it.id == f.id }) Quiet(stringResource(R.string.w_invite), { act { ui.repo.call("api/rooms/${room()}/invite", "POST", obj("userId" to f.id)); ui.say(R.string.w_togetherSent) } }) }) }
            if (friends.isEmpty()) Small(stringResource(R.string.w_friendsNone), Modifier.padding(top = 10.dp))
        } else {
            fun shareIt(k: String, on: Boolean) = act { ui.repo.call("api/friends/share", "PUT", obj(k to on)) }
            SwitchRow(stringResource(R.string.w_showOnline), share.flag("online"), { shareIt("online", it) })
            SwitchRow(stringResource(R.string.w_shareFocus), share.flag("focus"), { shareIt("focus", it) })
            SwitchRow(stringResource(R.string.w_shareLabel), share.flag("label"), { shareIt("label", it) }, if (share.flag("focus")) null else stringResource(R.string.w_shareLabelOff), share.flag("focus"))
            friends.forEach { f -> Line(f.str("name").orEmpty(), end = { Tool(Icons.Close, stringResource(R.string.remove_of, f.str("name").orEmpty()), { act { ui.repo.call("api/friends/${f.id}", "DELETE") } }, tint = ink.muted) }) }
            s.rows("outgoing").forEach { f -> Line(f.str("email").orEmpty(), stringResource(R.string.w_friendWaiting), end = { Tool(Icons.Close, stringResource(R.string.w_cancelRequest, f.str("email").orEmpty()), { act { ui.repo.call("api/friends/${f.id}", "DELETE") } }, tint = ink.muted) }) }
            Field(email, { email = it.trim() }, stringResource(R.string.w_friendEmailPh), Modifier.padding(top = 8.dp), type = KeyboardType.Email)
            Secondary(stringResource(R.string.w_addFriend), { act { ui.repo.call("api/friends", "POST", obj("email" to email)); email = ""; ui.say(R.string.w_friendAsked) } }, Modifier.fillMaxWidth().padding(top = 8.dp), enabled = '@' in email)
        }
    }
}

fun copy(context: Context, text: String) = context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", text))
fun sendText(context: Context, text: String) = context.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, text), null))
