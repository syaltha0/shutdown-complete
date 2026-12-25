package sc.app.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

@Composable fun FocusScreen(ui: Ui) {
    val context = LocalContext.current
    val planner = ui.planner
    val day = planner.doc("day:${planner.focusDay}")
    val active = activeFocus(day)
    val sessions = planner.doc("day:${planner.today}")?.child("focus")?.rows("sessions").orEmpty()
    val total = sessions.sumOf { it.int("minutes") ?: 0 }
    Screen(ui, stringResource(R.string.tab_focus), if (total > 0) stringResource(R.string.focused_today, duration(context, total), sessions.size) else stringResource(R.string.no_focus_today)) {
        Card { if (active != null) Running(ui, day!!, active) else Setup(ui) }
        if (sessions.isNotEmpty()) Card(title = stringResource(R.string.sessions_today)) {
            sessions.asReversed().forEachIndexed { i, s ->
                if (i > 0) Rule()
                Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(s.str("label").orEmpty().ifEmpty { stringResource(R.string.focus_free) }, style = MaterialTheme.typography.bodyLarge)
                        val from = millis(s.str("start"))
                        val to = millis(s.str("end"))
                        if (from != null && to != null) Text("${time(context, from)}–${time(context, to)}", style = MaterialTheme.typography.bodySmall, color = ink.muted)
                    }
                    Text(duration(context, s.int("minutes") ?: 0), style = MaterialTheme.typography.titleSmall)
                }
            }
        }
    }
}

private fun time(context: android.content.Context, ms: Long) = LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault()).let { clock(context, it.hour * 60 + it.minute) }

@Composable private fun ColumnScope.Ring(fraction: Float, color: androidx.compose.ui.graphics.Color, content: @Composable ColumnScope.() -> Unit) {
    val track = ink.raised
    Box(Modifier.align(Alignment.CenterHorizontally).padding(vertical = 12.dp).size(248.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = Stroke(6.dp.toPx(), cap = StrokeCap.Round)
            val inset = stroke.width / 2
            val size = Size(size.width - stroke.width, size.height - stroke.width)
            drawArc(track, 0f, 360f, false, Offset(inset, inset), size, style = stroke)
            if (fraction > 0f) drawArc(color, -90f, 360f * fraction, false, Offset(inset, inset), size, style = stroke)
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally, content = content)
    }
}

private val Numerals: TextStyle @Composable get() = MaterialTheme.typography.displayLarge.copy(fontFeatureSettings = "tnum")

@Composable private fun ColumnScope.Running(ui: Ui, day: Doc, a: JsonObject) {
    val context = LocalContext.current
    val now by produceState(System.currentTimeMillis(), a) { while (true) { value = System.currentTimeMillis(); delay(1000 - System.currentTimeMillis() % 1000) } }
    val left = secondsLeft(a, now)
    val total = (a.int("plannedMin") ?: 1) * 60
    val up = isCountUp(a)
    val focus = a.str("phase") == "focus"
    val color = if (focus) ink.hue else if (a.str("phase") == "long") ink.long else ink.short
    // the alarm ends the phase too; with the screen open it ends on the second
    LaunchedEffect(left, a) { if (left == 0 && !isPaused(a)) Alarms.refresh(context) }
    Ring(if (up) (total - left) % 3600 / 3600f else left / total.toFloat(), color) {
        Text(Notify.phaseName(context, a), color = color, style = MaterialTheme.typography.labelLarge)
        Text(clockOf(if (up) total - left else left), style = Numerals)
        if (isPaused(a)) Text(stringResource(R.string.paused), color = ink.muted, style = MaterialTheme.typography.bodySmall)
    }
    val label = a.str("label").orEmpty()
    if (label.isNotEmpty()) Text(label, Modifier.fillMaxWidth(), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
    val every = maxOf(1, focusSettings(ui.planner.settings).int("longEvery") ?: 4)
    if (!a.flag("countUp")) Text(stringResource(R.string.round_of, cycleDone(day.child("focus")) % every + if (focus) 1 else 0, every), Modifier.fillMaxWidth().padding(top = 4.dp), color = ink.muted, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
    Primary(stringResource(if (isPaused(a)) R.string.resume else R.string.pause), { Focus.toggle(ui.repo) }, Modifier.fillMaxWidth().padding(top = 16.dp))
    Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!up) Secondary(stringResource(R.string.plus5), { Focus.extend(ui.repo) }, Modifier.weight(1f))
        Secondary(stringResource(if (focus) R.string.finish else R.string.end_break), { Focus.finish(ui.repo, early = true) }, Modifier.weight(1f))
        if (focus) Secondary(stringResource(R.string.give_up), {
            val date = ui.planner.focusDay
            Focus.cancel(ui.repo)
            ui.undo(context.getString(R.string.focus_dropped)) { ui.repo.editDay(date) { d -> if (activeFocus(d) == null) d.with("focus" to (d.child("focus") ?: obj()).with("active" to a)) else d } }
        }, Modifier.weight(1f))
    }
}

@Composable private fun ColumnScope.Setup(ui: Ui) {
    val context = LocalContext.current
    val s = ui.planner.settings
    val usual = focusSettings(s).int("focusMin") ?: 25
    var flow by rememberSaveable { mutableStateOf(s.child("views")?.child("focus")?.str("mode") == "flowtime") }
    var minutes by rememberSaveable(usual) { mutableIntStateOf(usual) }
    val now = rememberMinute(ui.planner.today)
    val blocks = activeBlocks(ui.planner.day(ui.planner.today)).filter { (it.int("end") ?: 0) > now && it.str("kind") != "personal" }
    val current = blocks.find { (it.int("start") ?: 0) <= now }?.id
    var picked by rememberSaveable { mutableStateOf<String?>("auto") }
    val block = blocks.find { it.id == if (picked == "auto") current else picked }
    var label by rememberSaveable { mutableStateOf("") }
    fun start() { Focus.start(ui.repo, block?.id, block?.str("label") ?: label.trim(), minutes, flow) }
    // the timer runs either way; without the permission it just cannot say so
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { start() }

    Segments(listOf(false to stringResource(R.string.fixed), true to stringResource(R.string.flowtime)), flow, { flow = it })
    Ring(if (flow) 0f else 1f, ink.hue) { Text(if (flow) "00:00" else clockOf(minutes * 60), style = Numerals) }
    if (!flow) Choices(Modifier.align(Alignment.CenterHorizontally)) { listOf(15, 25, 45, 60, usual).distinct().sorted().forEach { m -> Choice(duration(context, m), minutes == m, { minutes = m }) } }
    else Muted(stringResource(R.string.flowtime_hint))
    if (blocks.isNotEmpty()) {
        Text(stringResource(R.string.work_on), Modifier.padding(top = 12.dp), style = MaterialTheme.typography.titleSmall)
        Choices {
            blocks.take(6).forEach { b -> Choice(b.str("label").orEmpty().ifEmpty { stringResource(R.string.untitled) }, block?.id == b.id, { picked = b.id }) }
            Choice(stringResource(R.string.something_else), block == null, { picked = null })
        }
    }
    if (block == null) Field(label, { label = it }, stringResource(R.string.focus_label), Modifier.padding(top = 8.dp))
    Primary(stringResource(R.string.start_focus), { if (Build.VERSION.SDK_INT >= 33 && !Notify.allowed(context)) ask.launch(Manifest.permission.POST_NOTIFICATIONS) else start() }, Modifier.fillMaxWidth().padding(top = 16.dp))
}
