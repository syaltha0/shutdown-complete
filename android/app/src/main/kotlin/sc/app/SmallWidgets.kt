package sc.app

import android.content.Context
import android.os.SystemClock
import android.util.TypedValue
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.CheckBox
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import kotlinx.serialization.json.JsonObject
import sc.core.*
import java.time.LocalDateTime

private fun frame(onClick: Action) = GlanceModifier.fillMaxSize().appWidgetBackground().background(Surface).cornerRadius(24.dp).padding(14.dp).clickable(onClick)

/** Today's habits, ticked where they stand. */
class HabitsWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(DpSize(110.dp, 100.dp), DpSize(110.dp, 180.dp), DpSize(110.dp, 280.dp)))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = context.repo
        provideContent {
            val planner by repo.state.collectAsState()
            Content(planner)
        }
    }

    @Composable private fun Content(planner: Planner) {
        val context = Look.spoken(LocalContext.current)
        val (list, done) = if (planner.available) habitsToday(planner.settings, planner.today) { planner.doc("day:$it") } else emptyList<JsonObject>() to 0
        val rows = when { LocalSize.current.height < 150.dp -> 2; LocalSize.current.height < 240.dp -> 4; else -> 7 }
        val day = planner.doc("day:${planner.today}")
        // what is left comes first: a small widget has no room for what is done
        val shown = list.sortedBy { habitState(it, day, planner.today) != HabitState.Empty }.take(rows)
        Column(frame(open(context, "habits"))) {
            Row(GlanceModifier.fillMaxWidth().height(26.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(context.getString(R.string.w_nav_habits), GlanceModifier.defaultWeight(), TextStyle(Words, 14.sp, FontWeight.Medium), maxLines = 1)
                if (list.isNotEmpty()) Text("$done/${list.size}", style = TextStyle(if (done == list.size) Hue else Faint, 13.sp, FontWeight.Medium))
            }
            if (!planner.available) Text(context.getString(R.string.widget_signed_out), style = TextStyle(Faint, 13.sp))
            else if (list.isEmpty()) Text(context.getString(R.string.tile_no_habits), style = TextStyle(Faint, 13.sp))
            shown.forEach { h ->
                val on = habitState(h, day, planner.today) == HabitState.Done
                val tick = actionRunCallback<HabitAction>(actionParametersOf(HabitAction.ID to h.id, HabitAction.DATE to planner.today))
                val name = h.str("name").orEmpty()
                if (h.str("kind") != "number") CheckBox(on, tick, GlanceModifier.fillMaxWidth().height(32.dp), name, TextStyle(if (on) Faint else Words, 14.sp), maxLines = 1)
                else Row(GlanceModifier.fillMaxWidth().height(32.dp).clickable(tick), verticalAlignment = Alignment.CenterVertically) {
                    Image(ImageProvider(R.drawable.ic_plus), context.getString(R.string.more_of, name), GlanceModifier.size(30.dp).padding(4.dp), colorFilter = ColorFilter.tint(if (on) Hue else Words))
                    Spacer(GlanceModifier.width(10.dp))
                    Text(name, GlanceModifier.defaultWeight(), TextStyle(if (on) Faint else Words, 14.sp), maxLines = 1)
                    Text(amount(context, day?.child("metrics")?.num(h.id) ?: 0.0) + (habitTarget(h, planner.today)?.let { "/" + amount(context, it) }.orEmpty()), style = TextStyle(if (on) Hue else Faint, 13.sp))
                }
            }
        }
    }
}

class HabitAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[ID] ?: return
        val date = parameters[DATE] ?: return
        val h = context.repo.state.value.settings.rows("metrics").find { it.id == id } ?: return
        context.repo.editDay(date) { tickHabit(h, if (id in it.strings("skippedHabits")) skipHabit(it, id, false) else it) }
        HabitsWidget().update(context, glanceId)
    }

    companion object {
        val ID = ActionParameters.Key<String>("id")
        val DATE = ActionParameters.Key<String>("date")
    }
}

/** The timer, counting on the home screen, with what starts, pauses and ends it. */
class FocusWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Single

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = context.repo
        provideContent {
            val planner by repo.state.collectAsState()
            Content(planner)
        }
    }

    @Composable private fun Content(planner: Planner) {
        val context = Look.spoken(LocalContext.current)
        val a = if (planner.available) activeFocus(planner.doc("day:${planner.focusDay}")) else null
        Column(frame(open(context, "focus")), verticalAlignment = Alignment.CenterVertically) {
            val label = a?.str("label").orEmpty()
            val phase = if (a == null) context.getString(R.string.tab_focus) else if (isPaused(a)) context.getString(R.string.paused) else Notify.phaseName(context, a)
            Text(label.ifEmpty { phase }, style = TextStyle(if (label.isEmpty()) Faint else Words, 13.sp, FontWeight.Medium), maxLines = 1)
            if (!planner.available) { Text(context.getString(R.string.widget_signed_out), style = TextStyle(Faint, 13.sp)); return@Column }
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (a == null || isPaused(a)) Text(clockOf(if (a == null) (focusSettings(planner.settings).int("focusMin") ?: 25) * 60 else shownSeconds(a)), GlanceModifier.defaultWeight(), TextStyle(Words, 26.sp, FontWeight.Medium), maxLines = 1)
                else AndroidRemoteViews(clockView(context, a), GlanceModifier.defaultWeight())
                if (a == null || !Focus.fixed(planner.settings, a)) Round(if (a == null || isPaused(a)) R.drawable.ic_play else R.drawable.ic_pause, context.getString(if (a == null) R.string.start_focus else if (isPaused(a)) R.string.resume else R.string.pause), true, FocusAction.TOGGLE)
                if (a != null && !Focus.strict(planner.settings, a)) { Spacer(GlanceModifier.width(6.dp)); Round(R.drawable.ic_check, context.getString(if (a.str("phase") == "focus") R.string.finish else R.string.end_break), false, FocusAction.FINISH) }
            }
        }
    }

    private fun shownSeconds(a: JsonObject) = secondsLeft(a, System.currentTimeMillis()).let { if (isCountUp(a)) FLOWTIME_MAX * 60 - it else it }

    /** The system counts by itself, second by second, without waking the app. */
    private fun clockView(context: Context, a: JsonObject) = RemoteViews(context.packageName, R.layout.widget_clock).apply {
        val s = shownSeconds(a) * 1000L
        val now = SystemClock.elapsedRealtime()
        setChronometerCountDown(R.id.clock, !isCountUp(a))
        setChronometer(R.id.clock, if (isCountUp(a)) now - s else now + s, null, true)
        setTextViewTextSize(R.id.clock, TypedValue.COMPLEX_UNIT_SP, 26f)
    }

    @Composable private fun Round(icon: Int, label: String, main: Boolean, what: String) = Image(ImageProvider(icon), label,
        GlanceModifier.size(40.dp).background(if (main) Words else Surface).cornerRadius(20.dp).padding(9.dp).clickable(actionRunCallback<FocusAction>(actionParametersOf(FocusAction.WHAT to what))), colorFilter = ColorFilter.tint(if (main) Surface else Words))
}

class FocusAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        if (parameters[WHAT] == FINISH) { val s = context.repo.state.value; if (activeFocus(s.doc("day:${s.focusDay}"))?.let { !Focus.strict(s.settings, it) } == true) Focus.finish(context.repo, early = true) }
        else Focus.press(context.repo)
        Alarms.refresh(context)
        FocusWidget().update(context, glanceId)
    }

    companion object {
        val WHAT = ActionParameters.Key<String>("what")
        const val TOGGLE = "toggle"
        const val FINISH = "finish"
    }
}

class HabitsWidgetReceiver : GlanceAppWidgetReceiver() { override val glanceAppWidget = HabitsWidget() }
class FocusWidgetReceiver : GlanceAppWidgetReceiver() { override val glanceAppWidget = FocusWidget() }
