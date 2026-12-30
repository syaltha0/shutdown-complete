package sc.app.ui

import android.app.StatusBarManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import android.graphics.drawable.Icon
import android.os.Build
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDateTime

/** What the buttons of the Quick Settings panel open, each in a sheet of its own. */
@Composable fun QuickTask(ui: Ui, onClose: () -> Unit) = Sheet(onClose, stringResource(R.string.add_task)) { QuickAdd(ui, focus = true, onSaved = onClose) }

/** A block in the first free stretch from now on, past the workday if need be: a button pressed in the evening means the evening. */
@Composable fun QuickBlock(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    val date = rememberSaveable { ui.today }
    val day = ui.planner.day(date)
    val hours = Hours(ui.settings, day)
    val block = remember {
        val length = ui.settings.int("defaultBlockMinutes") ?: 60
        val now = minuteOf(LocalDateTime.now(), date)
        val busy = activeBlocks(day) + ui.repo.events.value[date].orEmpty().filter { !it.flag("allDay") && !it.flag("declined") }
        val slot = freeSlot(busy, maxOf(hours.floor, now), maxOf(hours.to, now + 360), length) ?: ((now + 14) / 15 * 15).let { it to it + length }
        newBlock(slot.first, slot.second)
    }
    BlockSheet(ui, date, day, block, hours) {
        activeBlocks(ui.repo.state.value.day(date)).find { it.id == block.id }?.let { b ->
            ui.say(context.getString(R.string.block_added, b.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) }, clock(context, b.start) + "–" + clock(context, b.end)))
        }
        onClose()
    }
}

/** A line under what the day's notes already hold. */
@Composable fun QuickNote(ui: Ui, onClose: () -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    val requester = remember { FocusRequester() }
    LaunchedEffect(Unit) { requester.requestFocus() }
    fun save() {
        if (text.isBlank()) return
        ui.repo.editDay(ui.today) { d -> d.with("notes" to listOf(d.str("notes").orEmpty().trimEnd(), text.trim()).filter { it.isNotEmpty() }.joinToString("\n")) }
        ui.say(R.string.note_added)
        onClose()
    }
    Sheet(onClose, stringResource(R.string.tile_note)) {
        Field(text, { text = it }, stringResource(R.string.note_today), Modifier.focusRequester(requester), lines = 3)
        Primary(stringResource(R.string.save), ::save, Modifier.fillMaxWidth(), enabled = text.isNotBlank())
    }
}

/** Today's habits, ticked in place; a counted one goes up by one with each tap. */
@Composable fun QuickHabits(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    val today = ui.today
    val (list, done) = habitsToday(ui.settings, today) { ui.planner.doc("day:$it") }
    fun change(h: JsonObject, f: (Doc) -> Doc) = ui.repo.editDay(today) { d -> f(if (h.id in d.strings("skippedHabits")) skipHabit(d, h.id, false) else d) }
    Sheet(onClose, stringResource(R.string.w_nav_habits)) {
        if (list.isEmpty()) Muted(stringResource(R.string.tile_no_habits)) else {
            Bar(done / list.size.toFloat())
            Column {
                list.forEach { h ->
                    key(h.id) {
                        val day = ui.planner.doc("day:$today")
                        val on = habitState(h, day, today) == HabitState.Done
                        if (h.str("kind") != "number") TickRow(h.str("name").orEmpty(), on, { change(h) { tickHabit(h, it) } }, if (h.id in day?.strings("skippedHabits").orEmpty()) stringResource(R.string.skipped) else null)
                        else {
                            val value = day?.child("metrics")?.num(h.id)
                            val target = habitTarget(h, today)
                            Line(h.str("name").orEmpty(), target?.let { stringResource(if (h.str("direction") == "avoid") R.string.at_most else R.string.target, "${amount(context, it)} ${h.str("unit").orEmpty()}".trim()) }, amount(context, value ?: 0.0), end = {
                                Tool(Icons.Minus, stringResource(R.string.less_of, h.str("name").orEmpty()), { change(h) { setMetric(it, h.id, ((value ?: 0.0) - 1).takeIf { v -> v > 0 }) } }, enabled = (value ?: 0.0) > 0)
                                Tool(Icons.Plus, stringResource(R.string.more_of, h.str("name").orEmpty()), { change(h) { tickHabit(h, it) } }, tint = if (on) ink.hue else ink.text)
                            })
                        }
                    }
                }
            }
        }
    }
}

/** The buttons there are; Android 13 and later put one in the panel after asking once. */
@Composable fun TilesSheet(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    var said by remember { mutableStateOf(emptyMap<Button, Int>()) }
    Sheet(onClose, stringResource(R.string.tiles_title)) {
        Muted(stringResource(R.string.tiles_how))
        Column {
            Button.entries.filter { it.feature == null || ui.on(it.feature) }.forEach { b ->
                val name = stringResource(b.label)
                Line(name, stringResource(said[b] ?: b.about), icon = ImageVector.vectorResource(b.icon), end = {
                    if (Build.VERSION.SDK_INT >= 33 && b !in said) Quiet(stringResource(R.string.add), {
                        context.getSystemService(StatusBarManager::class.java).requestAddTileService(ComponentName(context, b.service), name, Icon.createWithResource(context, b.icon), context.mainExecutor) { r ->
                            if (r == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED) said = said + (b to R.string.tiles_added)
                            else if (r == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED) said = said + (b to R.string.tiles_there)
                        }
                    })
                })
            }
        }
    }
}

/** The widgets there are, each put on the home screen by the launcher itself. */
@Composable fun WidgetsSheet(ui: Ui, onClose: () -> Unit) {
    val context = LocalContext.current
    val widgets = remember { AppWidgetManager.getInstance(context) }
    @Composable fun one(name: Int, about: Int, icon: ImageVector, receiver: Class<*>) = Line(stringResource(name), stringResource(about), icon = icon, end = { Quiet(stringResource(R.string.add), { widgets.requestPinAppWidget(ComponentName(context, receiver), null, null) }) })
    Sheet(onClose, stringResource(R.string.widgets_title)) {
        Column {
            one(R.string.widget_name, R.string.widget_about, Icons.Day, PlanWidgetReceiver::class.java)
            if (ui.on("habits")) one(R.string.widget_habits, R.string.widget_habits_about, Icons.Habits, HabitsWidgetReceiver::class.java)
            if (ui.on("focus")) one(R.string.widget_focus, R.string.widget_focus_about, Icons.Focus, FocusWidgetReceiver::class.java)
        }
    }
}

/** Do Not Disturb while focusing. The phone wants to be asked for it on a page of its own, once. */
@Composable fun HushRow() {
    val context = LocalContext.current
    var on by remember { mutableStateOf(Hush.on(context)) }
    LifecycleResumeEffect(Unit) { on = Hush.on(context); onPauseOrDispose {} }
    SwitchRow(stringResource(R.string.hush_title), on, { want ->
        Hush.want(context, want)
        on = Hush.on(context)
        if (want && !on) runCatching { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)) }
    }, stringResource(R.string.hush_about))
}
