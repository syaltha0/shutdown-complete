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
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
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
    var stopped by remember { mutableStateOf<Pair<String, String>?>(null) }
    val f = focusSettings(ui.settings)
    // a quieter break: the room opens by itself when one begins, and closes with it
    LaunchedEffect(active?.str("phase")) { if (f.flag("fullscreenBreak")) { if (active != null && active.str("phase") != "focus") room = true else if (active == null) room = false } }
    Screen(ui, stringResource(R.string.tab_focus), if (total > 0) stringResource(R.string.focused_today, duration(context, total), sessions.size) else stringResource(R.string.no_focus_today), bones = Bones.Dial, actions = {
        Tool(Icons.Expand, stringResource(R.string.w_roomOpen), { room = true })
        Tool(Icons.Settings, stringResource(R.string.w_focusSettings), { config = true })
    }) {
        // the timer stands on the page itself, with nothing around it; what it is about and the day follow in cards
        Column(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 26.dp), horizontalAlignment = Alignment.CenterHorizontally) { if (active != null) Running(ui, day!!, active) { d, id -> stopped = d to id } else Setup(ui) }
        if (active != null && active.str("phase") != "focus") AfterSession(ui, day!!, active)
        TodayFocus(ui, today, total)
        if (focusSounds(ui.settings)) Sounds()
        SessionsCard(ui, ui.today, today, true)
        NextBlocks(ui, today)
        FourWeeks(ui)
        if (ui.on("friends")) Friends(ui, active)
    }
    if (room) Room(ui, day, active) { room = false }
    if (config) FocusConfig(ui) { config = false }
    stopped?.let { (d, id) -> ResumeNote(ui, d, id) { stopped = null } }
}

/** A block's session was stopped: a line on where to go on, shown when the block is taken up again. */
@Composable private fun ResumeNote(ui: Ui, date: String, blockId: String, onClose: () -> Unit) {
    val block = remember(blockId) { ui.planner.day(date).rows("columns").flatMap { it.rows("blocks") }.find { it.id == blockId } } ?: return
    var note by remember(blockId) { mutableStateOf(block.str("resumeNote").orEmpty()) }
    fun save() { ui.repo.editDay(date) { setResumeNote(it, blockId, note) }; onClose() }
    Sheet(onClose, stringResource(R.string.w_resumeNoteLabel)) {
        Muted(block.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) })
        Field(note, { note = it }, stringResource(R.string.w_resumeNoteLabel), onDone = ::save)
        Row(verticalAlignment = Alignment.CenterVertically) { Quiet(stringResource(R.string.w_resumeNoteSkip), onClose, color = ink.muted); Spacer(Modifier.weight(1f)); Primary(stringResource(R.string.save), ::save) }
    }
}

/** The running timer on every other screen: what it is about, the time, and pause. A tap leads to it. */
@Composable fun MiniTimer(ui: Ui, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val a = activeFocus(ui.planner.doc("day:${ui.planner.focusDay}")) ?: return
    val left = secondsLeft(a, rememberNow(a))
    val total = maxOf(1, (a.num("plannedMin")?.times(60))?.toInt() ?: 60)
    val up = isCountUp(a)
    val color = phaseColor(a.str("phase"))
    val phase = Notify.phaseName(context, a)
    val fixed = a.str("roomId") != null || focusSettings(ui.settings).flag("strict") && a.str("phase") == "focus"
    LaunchedEffect(left, a) { if (left == 0 && !isPaused(a)) Alarms.refresh(context) }
    Surface({ ui.go("focus") }, modifier.fillMaxWidth(), shape = CircleShape, color = ink.surface, shadowElevation = 3.dp, border = floatEdge) {
        Row(Modifier.heightIn(min = 54.dp).padding(start = 10.dp, end = 6.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Ring(if (up) (total - left) % 3600 / 3600f else left / total.toFloat(), 32.dp, 3.dp, color = color, track = ink.border)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(a.str("label").orEmpty().ifEmpty { phase }, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                Small(if (isPaused(a)) stringResource(R.string.paused) else if (a.str("label").isNullOrEmpty()) phaseEnd(a)?.takeIf { !up }?.let { stringResource(R.string.w_miniEnds, timeText(context, it)) } ?: phase else phase)
            }
            Text(clockOf(if (up) total - left else left), style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"))
            if (fixed) Spacer(Modifier.width(12.dp)) else Tool(if (isPaused(a)) Icons.Play else Icons.Pause, stringResource(if (isPaused(a)) R.string.resume else R.string.pause), { Focus.toggle(ui.repo) }, tint = color)
        }
    }
}

/** The day against its goal: what was focused, what the plan still holds. */
@Composable private fun TodayFocus(ui: Ui, day: Doc, total: Int) {
    val context = LocalContext.current
    val now = rememberMinute(ui.today)
    val metric = ui.settings.rows("metrics").find { it.id == (focusSettings(ui.settings).str("metricId") ?: "deep") }
    val goal = metric?.num("target")?.let { (it * 60).toInt() }?.takeIf { it > 0 }
    val blocks = activeBlocks(day).filter { it.str("kind") != "personal" }
    val left = blocks.filter { it.end > now }
    Card(title = stringResource(R.string.today)) {
        if (goal != null) Row(Modifier.padding(bottom = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Ring(total / goal.toFloat(), 58.dp, 5.dp)
            Column(Modifier.padding(start = 16.dp)) {
                Row(verticalAlignment = Alignment.Bottom) { Text(duration(context, total), style = MaterialTheme.typography.headlineSmall); Muted(" / " + duration(context, goal), Modifier.padding(bottom = 3.dp)) }
                Small(if (total >= goal) metric.str("name").orEmpty() else metric.str("name").orEmpty() + " · " + stringResource(R.string.w_bento_left, duration(context, goal - total)))
            }
        }
        Facts(duration(context, minutesOfKind(day, "deep")) to stringResource(R.string.w_fwDeepPlanned), left.size.toString() to stringResource(R.string.w_fwBlocksLeft), duration(context, maxOf(0, Hours(ui.settings, day).to - now)) to stringResource(R.string.w_fwDayLeft))
    }
}

/** One of the timer's controls: a mark in a circle with its word under it. */
@Composable private fun RowScope.Act(icon: androidx.compose.ui.graphics.vector.ImageVector?, label: String, enabled: Boolean = true, mark: String? = null, onClick: () -> Unit) = Column(
    Modifier.weight(1f).clip(MaterialTheme.shapes.medium).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics(mergeDescendants = true) {}.alpha(if (enabled) 1f else .38f).padding(vertical = 4.dp),
    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
) {
    Box(Modifier.size(46.dp).clip(CircleShape).background(ink.raised), contentAlignment = Alignment.Center) {
        if (icon != null) Icon(icon, null, Modifier.size(21.dp), tint = ink.text) else Text(mark.orEmpty(), style = MaterialTheme.typography.titleSmall)
    }
    Text(label, color = ink.muted, style = MaterialTheme.typography.labelSmall, maxLines = 1)
}
/** The one that matters most, in the colour of the phase. */
@Composable private fun MainAct(running: Boolean, label: String, color: Color, enabled: Boolean, onClick: () -> Unit) = Box(
    Modifier.size(78.dp).alpha(if (enabled) 1f else .38f).clip(CircleShape).background(color).clickable(enabled = enabled, role = Role.Button, onClickLabel = label, onClick = onClick).semantics { contentDescription = label },
    contentAlignment = Alignment.Center,
) { Icon(if (running) Icons.Pause else Icons.Play, null, Modifier.size(32.dp), tint = if (ink.dark) Color(0xFF101010) else Color.White) }

/** Reset, five more minutes, pause, skip and stop: the same on the screen and in the room. */
@Composable private fun Controls(ui: Ui, a: JsonObject, onStopped: (String, String) -> Unit) {
    val context = LocalContext.current
    val focus = a.str("phase") == "focus"
    val shared = a.str("roomId") != null
    val locked = focusSettings(ui.settings).flag("strict") && focus
    val color by animateColorAsState(phaseColor(a.str("phase")), label = "act")
    var skipping by remember { mutableStateOf(false) }
    var back by remember { mutableStateOf(false) }
    val now = rememberNow(a)
    fun ran() = ((a.num("plannedMin") ?: 0.0) * 60 - secondsLeft(a, System.currentTimeMillis())).toInt()
    Row(Modifier.fillMaxWidth().widthIn(max = 420.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Act(Icons.Restart, stringResource(R.string.w_focusReset), !shared && !locked) { Focus.restart(ui.repo); if (ran() > 60) ui.undo(context.getString(R.string.w_focusReset)) { Focus.restore(ui.repo, a) } }
        Act(null, stringResource(R.string.unit_m), !isCountUp(a) && !shared && (a.int("plannedMin") ?: 0) < 240, "+5") { Focus.extend(ui.repo) }
        MainAct(!isPaused(a), stringResource(if (isPaused(a)) R.string.resume else R.string.pause), color, !shared && !locked) { Focus.toggle(ui.repo) }
        // a phase that ran a while asks how much of it to count; a break or a short start just ends
        Act(Icons.Skip, stringResource(if (isCountUp(a)) R.string.finish else R.string.w_skip), !locked) { if (focus && !isCountUp(a) && ran() > 60) skipping = true else Focus.finish(ui.repo, early = true) }
        Act(Icons.Stop, stringResource(R.string.w_stop), !locked) {
            val date = ui.planner.focusDay
            Focus.cancel(ui.repo)
            if (focus) a.str("blockId")?.let { b -> onStopped(date, b) }
            ui.undo(context.getString(R.string.focus_dropped)) { ui.repo.editDay(date) { d -> if (activeFocus(d) == null) d.with("focus" to (d.child("focus") ?: obj()).with("active" to a)) else d } }
        }
    }
    val most = earlierBy(ui.planner.doc("day:${ui.planner.focusDay}"), now)
    if (locked) Small(stringResource(R.string.w_focusGroups_strict), Modifier.padding(top = 12.dp))
    else if (most >= 5) Quiet(stringResource(R.string.w_earlier_open), { back = true }, Modifier.padding(top = 6.dp), color = ink.muted)
    if (back) Sheet({ back = false }, stringResource(R.string.w_earlier_title)) {
        Muted(stringResource(R.string.w_earlier_hint))
        Choices { listOf(5, 10, 15, 20, 30, 45, 60, 90).filter { it <= most }.forEach { m -> Choice(duration(context, m), false) { back = false; Focus.earlier(ui.repo, m); ui.undo(context.getString(R.string.w_earlier_done, duration(context, m))) { Focus.restore(ui.repo, a) } } } }
    }
    if (skipping) {
        val minutes = ran() / 60
        Sheet({ skipping = false }, stringResource(R.string.w_skipTitle)) {
            Muted(stringResource(R.string.w_skipRan, minutes, a.int("plannedMin") ?: 0))
            Primary(stringResource(R.string.w_skipElapsed, maxOf(1, minutes)), { skipping = false; Focus.finish(ui.repo, early = true) }, Modifier.fillMaxWidth())
            Secondary(stringResource(R.string.w_skipFull, a.int("plannedMin") ?: 0), { skipping = false; Focus.finishFull(ui.repo) }, Modifier.fillMaxWidth())
            Quiet(stringResource(R.string.w_skipCancel), { skipping = false }, Modifier.align(Alignment.CenterHorizontally))
        }
    }
}

/** The phase under way, to the second. */
@Composable private fun rememberNow(key: Any?): Long { val now by produceState(System.currentTimeMillis(), key) { while (true) { value = System.currentTimeMillis(); delay(1000 - System.currentTimeMillis() % 1000) } }; return now }

@Composable private fun Clock(a: JsonObject, size: androidx.compose.ui.unit.Dp = 288.dp) {
    val context = LocalContext.current
    val left = secondsLeft(a, rememberNow(a))
    val total = maxOf(1, (a.num("plannedMin")?.times(60))?.toInt() ?: 60)
    val up = isCountUp(a)
    val color by animateColorAsState(phaseColor(a.str("phase")), label = "phase")
    // the alarm ends the phase too; with the screen open it ends on the second
    LaunchedEffect(left, a) { if (left == 0 && !isPaused(a)) Alarms.refresh(context) }
    Face(if (up) (total - left) % 3600 / 3600f else left / total.toFloat(), size, color, Notify.phaseName(context, a), clockOf(if (up) total - left else left),
        if (isPaused(a)) stringResource(R.string.paused) else if (up) "" else phaseEnd(a)?.let { stringResource(R.string.w_miniEnds, timeText(context, it)) }.orEmpty(), isPaused(a))
}
/** The timer's face, running or waiting: a thin ring, the phase, the time and one line under it. */
@Composable private fun Face(fraction: Float, size: androidx.compose.ui.unit.Dp, color: Color, phase: String, time: String, under: String, dim: Boolean = false) =
    Ring(fraction, size, 5.dp, Modifier.alpha(if (dim) .55f else 1f), color, ink.border) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(phase, color = color, style = MaterialTheme.typography.labelLarge)
            Text(time, Modifier.padding(vertical = 2.dp), style = Numerals)
            Small(under)
        }
    }

/** Rounds of the cycle: done, the one under way, those to come. */
@Composable private fun Rounds(day: Doc?, a: JsonObject?, every: Int) {
    val done = cycleDone(day?.child("focus")).let { n -> if (n > 0 && n % every == 0 && a != null && a.str("phase") != "focus") every else n % every }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        repeat(every) { i -> Box(Modifier.size(if (i == done && a?.str("phase") == "focus") 22.dp else 8.dp, 8.dp).clip(CircleShape).background(if (i < done) ink.primary else if (i == done && a?.str("phase") == "focus") ink.hue else ink.control)) }
    }
}

/** Which round this is, in marks and in words. */
@Composable private fun Cycle(ui: Ui, day: Doc?, a: JsonObject?) {
    val every = maxOf(1, focusSettings(ui.settings).int("longEvery") ?: 4)
    val done = cycleDone(day?.child("focus")).let { n -> if (n > 0 && n % every == 0 && a != null && a.str("phase") != "focus") every else n % every }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Rounds(day, a, every)
        Small(stringResource(R.string.w_sessionN, if (a?.str("phase") == "focus") done + 1 else done, every))
        if (a == null && done > 0) Text(stringResource(R.string.w_cycleReset), Modifier.clip(CircleShape).clickable(role = Role.Button) { ui.repo.editDay(ui.planner.focusDay, ::resetCycle) }.padding(horizontal = 8.dp, vertical = 6.dp), color = ink.muted, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable private fun ColumnScope.Running(ui: Ui, day: Doc, a: JsonObject, onStopped: (String, String) -> Unit) {
    @Composable fun ColumnScope.rest() {
    Column(Modifier.padding(top = 20.dp, bottom = 26.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (!a.flag("countUp")) Cycle(ui, day, a)
        val label = a.str("label").orEmpty()
        if (label.isNotEmpty()) Text(label, Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        a.str("intent")?.let { Muted(it) }
        if (a.str("phase") == "focus") findResumeNote(day, activeBlocks(day).find { it.id == a.str("blockId") })?.let { Small(it) }
    }
    Controls(ui, a, onStopped)
    }
    Beside({ Clock(a, it) }) { rest() }
}

/** The timer's face above what belongs to it, or beside it on a phone lying on its side. */
@Composable private fun ColumnScope.Beside(face: @Composable (androidx.compose.ui.unit.Dp) -> Unit, rest: @Composable ColumnScope.() -> Unit) {
    // two halves of one width, as in the room
    if (isFlat) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) { face(196.dp) }
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) { Column(Modifier.widthIn(max = 380.dp), horizontalAlignment = Alignment.CenterHorizontally) { rest() } }
    } else { face(288.dp); rest() }
}

/** The break is the moment to say how the session went, or to go straight on. */
@Composable private fun AfterSession(ui: Ui, day: Doc, a: JsonObject) {
    val id = a.str("sessionId") ?: return
    val s = day.child("focus")?.rows("sessions")?.find { it.id == id } ?: return
    val f = focusSettings(ui.settings)
    Card {
        key(id) { Notes(s.str("note").orEmpty(), { t -> ui.repo.editDay(ui.planner.focusDay) { d -> changeSession(d, id) { it.with("note" to t.trim().ifEmpty { null }) } } }, stringResource(R.string.session_note), lines = 2) }
        Secondary(stringResource(R.string.start_focus), { Focus.finish(ui.repo, early = true); Focus.startWith(ui.repo, a.str("label").orEmpty(), f.int("focusMin") ?: 25, task = a.child("task"), blockId = a.str("blockId")) }, Modifier.fillMaxWidth().padding(top = 10.dp))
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
    var choosing by remember { mutableStateOf(false) }
    fun start() {
        val ref = block?.child("task")
        val task = if (ref == null) null else if (ref.str("list") == "inbox") obj("id" to ref.id, "text" to block["label"]) else ui.planner.day(ui.today).rows("tasks").find { it.id == ref.id }?.let { obj("id" to it.id, "text" to it["text"], "day" to true) }
        Focus.startWith(ui.repo, block?.str("label") ?: label.trim(), minutes, countUp = flow, task = task, intent = intent, blockId = block?.id)
    }
    // the timer runs either way; without the permission it just cannot say so
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { start() }
    val untitled = stringResource(R.string.untitled)

    @Composable fun modes() = Segments(listOf(false to stringResource(R.string.fixed), true to stringResource(R.string.flowtime)), flow, { ui.saveView("focus", "mode" to if (it) "flowtime" else "fixed") }, Modifier.width(232.dp).padding(bottom = if (isFlat) 0.dp else 20.dp))
    if (!isFlat) modes()
    @Composable fun face(size: androidx.compose.ui.unit.Dp) = Face(if (flow) 0f else 1f, size, ink.hue, stringResource(R.string.phase_focus), if (flow) "00:00" else clockOf(minutes * 60), if (flow) "" else stringResource(R.string.w_miniEnds, timeText(context, System.currentTimeMillis() + minutes * 60_000L)))
    @Composable fun ColumnScope.rest() {
    if (isFlat) modes()
    if (flow) Muted(stringResource(R.string.flowtime_hint), Modifier.padding(top = 18.dp, start = 16.dp, end = 16.dp))
    else {
        Box(Modifier.padding(top = if (isFlat) 10.dp else 18.dp)) { Cycle(ui, ui.planner.doc("day:${ui.today}"), null) }
        // five minutes more or less; the usual lengths are a tap away in the settings
        Row(Modifier.padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Tool(Icons.Minus, stringResource(R.string.focus_less), { minutes = maxOf(5, (minutes - 1) / 5 * 5) }, enabled = minutes > 5, tint = ink.muted)
            Text(duration(context, minutes), Modifier.widthIn(min = 88.dp), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
            Tool(Icons.Plus, stringResource(R.string.focus_more), { minutes = minOf(240, minutes / 5 * 5 + 5) }, enabled = minutes < 240, tint = ink.muted)
        }
    }
    // what it is for: a block of the day, or words of one's own
    val current = blocks.find { now in it.start until it.end }
    Surface({ choosing = true }, Modifier.padding(top = 10.dp).widthIn(max = 340.dp), shape = CircleShape, color = ink.surface) {
        Row(Modifier.padding(horizontal = 18.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val name = block?.str("label")?.ifEmpty { untitled } ?: label.trim()
            Box(Modifier.size(8.dp).clip(CircleShape).background(if (name.isEmpty()) ink.control else ink.hue))
            Text(name.ifEmpty { stringResource(R.string.work_on) }, Modifier.weight(1f, false), color = if (name.isEmpty()) ink.muted else ink.text, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Icon(Icons.Down, null, Modifier.size(18.dp), tint = ink.muted)
        }
    }
    if (picked == null && label.isBlank() && current != null) Quiet("+ " + current.str("label").orEmpty().ifEmpty { untitled }, { picked = current.id }, color = ink.muted)
    findResumeNote(ui.planner.day(ui.today), block)?.let { Small(it, Modifier.padding(top = 8.dp)) }
    Surface({ if (Build.VERSION.SDK_INT >= 33 && !Notify.allowed(context)) ask.launch(Manifest.permission.POST_NOTIFICATIONS) else start() }, Modifier.padding(top = 18.dp).height(58.dp), shape = CircleShape, color = ink.hue, contentColor = if (ink.dark) Color(0xFF101010) else Color.White) {
        Row(Modifier.padding(horizontal = 30.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Icon(Icons.Play, null, Modifier.size(20.dp)); Text(stringResource(R.string.start_focus), style = MaterialTheme.typography.titleMedium) }
    }
    }
    Beside({ face(it) }) { rest() }
    if (choosing) Sheet({ choosing = false }, stringResource(R.string.work_on)) {
        blocks.forEach { b -> Line(b.str("label").orEmpty().ifEmpty { untitled }, "${clock(context, b.start)}–${clock(context, b.end)}" + if (now in b.start until b.end) " · ●" else "", onClick = { picked = if (picked == b.id) null else b.id; label = "" }, end = { if (picked == b.id) Icon(Icons.Check, null, tint = ink.hue) }) }
        if (picked == null) Field(label, { label = it }, stringResource(R.string.focus_label))
        if (picked != null || label.isNotBlank()) Field(intent, { intent = it }, stringResource(R.string.w_intentLabel))
        Primary(stringResource(R.string.ok), { choosing = false }, Modifier.fillMaxWidth())
    }
}

/** Rain, waves, a fire, brown noise. */
@Composable private fun Sounds() {
    val context = LocalContext.current
    val playing by Ambient.playing.collectAsStateWithLifecycle()
    var volume by remember { mutableFloatStateOf(Look.text("volume").toFloatOrNull() ?: .5f) }
    Card(title = stringResource(R.string.w_ambientLabel)) {
        ChipRow {
            Choice(stringResource(R.string.w_ambient_off), playing == null) { Ambient.stop(context) }
            Ambient.KINDS.forEach { k -> Choice(stringResource(Ambient.name(k)), playing == k) { Ambient.play(context, if (playing == k) null else k) } }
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
            // a session of the morning belongs to a block of the morning, though the day was redrawn since
            val blocks = effectivePlan(day)
            if (blocks.isNotEmpty()) Picker(stringResource(R.string.w_linkSessionTitle), listOf<Pair<String?, String>>(null to stringResource(R.string.w_freeFocus)) + blocks.map { it.id to "${clock(context, it.start)} ${it.str("label").orEmpty()}" }, s.str("blockId")?.takeIf { b -> blocks.any { it.id == b } }, { b ->
                ui.repo.editDay(date) { d -> linkSession(d, s.id, effectivePlan(d).find { it.id == b }, context.getString(R.string.w_freeFocus)) }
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
    // the same days of last week, so that Monday is not held against a whole week
    val before = weekDays(addWeeks(ui.thisWeek, -1), ui.weekStart).filter { addDays(it, 7) <= ui.today }.sumOf { dayFocus(ui.planner.doc("day:$it"), ui.settings) }
    Card(title = stringResource(R.string.w_focusFourWeeks)) {
        Facts(duration(context, week) to stringResource(R.string.w_focusStats_week), duration(context, m.filter { it > 0 }.average().toInt()) to stringResource(R.string.w_focusStats_avg), duration(context, m.max()) to stringResource(R.string.w_focusStats_best), modifier = Modifier.padding(bottom = if (before > 0 && before != week) 6.dp else 16.dp))
        if (before > 0 && before != week) Small("${if (week > before) "+" else "−"}${duration(context, kotlin.math.abs(week - before))} · ${stringResource(R.string.w_focusStats_vsLastWeek)}", Modifier.padding(bottom = 16.dp))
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
            // up into the strip beside the camera too, not a black band there
            if (Build.VERSION.SDK_INT >= 28) window?.let { w -> w.attributes = w.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES } }
            onDispose { window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        }
        // Hidden again each time the room comes back to the front: a window that is not there yet may not hide them, and a
        // sheet, the notification panel or a locked phone brings them back. A swipe from the edge shows them for a moment only.
        val front = LocalWindowInfo.current.isWindowFocused
        LaunchedEffect(window, front) {
            if (front) window?.let { WindowInsetsControllerCompat(it, it.decorView) }?.run { systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; hide(WindowInsetsCompat.Type.systemBars()) }
        }
        Surface(Modifier.fillMaxSize(), color = ink.ground) {
            // the camera takes its strip from one side only: the other gives as much, so the middle stays the middle
            val safe = WindowInsets.safeDrawing.asPaddingValues()
            val way = LocalLayoutDirection.current
            val side = maxOf(safe.calculateLeftPadding(way), safe.calculateRightPadding(way), 20.dp)
            var tasks by rememberSaveable { mutableStateOf(false) }
            var stopped by remember { mutableStateOf<Pair<String, String>?>(null) }
            stopped?.let { (d, id) -> ResumeNote(ui, d, id) { stopped = null } }
            val usual = focusSettings(ui.settings).int("focusMin") ?: 25
            val sounds = focusSounds(ui.settings)
            @Composable fun face(size: androidx.compose.ui.unit.Dp) { if (a != null) Clock(a, size) else Face(1f, size, ink.hue, stringResource(R.string.phase_focus), clockOf(usual * 60), "") }
            @Composable fun act() {
                if (a != null) {
                    a.str("label")?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis) }
                    Cycle(ui, day, a)
                    Controls(ui, a) { date, id -> stopped = date to id }
                } else MainAct(false, stringResource(R.string.start_focus), ink.hue, true) { Focus.startWith(ui.repo, "", usual) }
            }
            @Composable fun more() { if (tasks) RoomTasks(ui, a) else if (sounds) Sounds() }
            Column(Modifier.fillMaxSize().imePadding().padding(top = safe.calculateTopPadding(), bottom = maxOf(safe.calculateBottomPadding(), 12.dp)).padding(horizontal = side)) {
                // one thing on either side, the time between them
                Box(Modifier.fillMaxWidth().padding(top = 4.dp)) {
                    Tool(if (!tasks) Icons.Tasks else if (sounds) Icons.Sound else Icons.Focus, stringResource(if (!tasks) R.string.tasks else if (sounds) R.string.w_ambientLabel else R.string.tab_focus), { tasks = !tasks }, Modifier.align(Alignment.CenterStart))
                    TimeOfDay(Modifier.align(Alignment.Center))
                    Tool(Icons.Close, stringResource(R.string.w_roomLeave), onClose, Modifier.align(Alignment.CenterEnd))
                }
                // on its side: two halves of one width, each with its own in the middle
                if (isFlat) Row(Modifier.weight(1f).padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    BoxWithConstraints(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) { face(minOf(280.dp, maxHeight, maxWidth)) }
                    Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                        Column(Modifier.widthIn(max = 380.dp).verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(18.dp)) { act(); more() }
                    }
                } else {
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(22.dp, Alignment.CenterVertically)) { face(280.dp); act() }
                    more()
                }
            }
        }
    }
}

/** What time it is, now that the phone's own clock is out of sight. */
@Composable private fun TimeOfDay(modifier: Modifier) {
    fun minute() = java.time.LocalTime.now().let { it.hour * 60 + it.minute }
    val now by produceState(minute()) { while (true) { delay(60_000 - System.currentTimeMillis() % 60_000 + 20); value = minute() } }
    Text(clock(LocalContext.current, now), modifier, style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"))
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
            HushRow()
            SwitchRow(stringResource(R.string.w_scheduledFocus), ui.settings.child("reminders")?.flag("autoFocus") == true, { on -> ui.repo.edit("settings") { s -> s.with("reminders" to (s.child("reminders") ?: obj("before" to JsonNull)).with("autoFocus" to on)) } })
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.w_focusGroups_audio), style = MaterialTheme.typography.titleSmall)
            SwitchRow(stringResource(R.string.w_focusOptions_ambient), focusSounds(ui.settings), { set("ambient" to it) }, stringResource(R.string.w_focusGroups_ambient))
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
