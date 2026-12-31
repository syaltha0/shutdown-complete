package sc.app

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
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
import androidx.glance.appwidget.CheckBox
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.color.ColorProvider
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
import sc.app.ui.timeText
import sc.core.*
import java.time.LocalDateTime

internal val Surface = ColorProvider(Color.White, Color(0xFF1E1E1E))
internal val Words = ColorProvider(Color(0xFF0A0A0A), Color(0xFFE6E6E6))
internal val Faint = ColorProvider(Color(0xFF6B6B6B), Color(0xFFA3A3A3))
internal val Hue = ColorProvider(Color(0xFF1D5FBF), Color(0xFF5B93EF))

internal fun open(context: Context, screen: String): Action = actionStartActivity(Intent(context, MainActivity::class.java).setAction(MainActivity.OPEN + screen))

/** What is still to do today, with the document each task lives in. */
fun todaysTasks(planner: Planner): List<Pair<JsonObject, String>> = planner.day(planner.today).rows("tasks").filter(::isActive).map { it to "day" } +
    planner.inbox.rows("items").filter { featureOn(planner.settings, "inbox") && inView(it, "today", planner.inbox.rows("items"), planner.today) && !plannedAmong(planner.day(planner.today).rows("tasks"), it) }.map { it to "inbox" }

/** Today at a glance: what is on, what comes next, and the tasks, ticked in place. */
class PlanWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(DpSize(180.dp, 100.dp), DpSize(250.dp, 180.dp), DpSize(250.dp, 280.dp)))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = context.repo
        provideContent {
            val planner by repo.state.collectAsState()
            Content(planner)
        }
    }

    @Composable private fun Content(planner: Planner) {
        val context = Look.spoken(LocalContext.current)
        // a running timer takes the first line; the tasks and blocks share the rest
        val timer = if (planner.available) activeFocus(planner.doc("day:${planner.focusDay}")) else null
        val rows = when { LocalSize.current.height < 150.dp -> 2; LocalSize.current.height < 240.dp -> 4; else -> 7 } - if (timer != null) 1 else 0
        Column(GlanceModifier.fillMaxSize().appWidgetBackground().background(Surface).cornerRadius(24.dp).padding(16.dp).clickable(open(context, "today"))) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(dateText(context, planner.today, "EEEEdMMMM"), GlanceModifier.defaultWeight(), TextStyle(Words, 15.sp, FontWeight.Medium), maxLines = 1)
                Image(ImageProvider(R.drawable.ic_plus), context.getString(R.string.add_task), GlanceModifier.size(36.dp).background(Words).cornerRadius(12.dp).padding(7.dp).clickable(open(context, "add")), colorFilter = ColorFilter.tint(Surface))
            }
            if (!planner.available) { Text(context.getString(R.string.widget_signed_out), style = TextStyle(Faint, 14.sp)); return@Column }
            if (timer != null) Row(GlanceModifier.fillMaxWidth().height(28.dp).clickable(open(context, "focus")), verticalAlignment = Alignment.CenterVertically) {
                val end = phaseEnd(timer)
                Text(if (end == null) context.getString(R.string.paused) else if (isCountUp(timer)) Notify.phaseName(context, timer) else context.getString(R.string.until, timeText(context, end)), style = TextStyle(Hue, 13.sp, FontWeight.Medium), maxLines = 1)
                Spacer(GlanceModifier.width(10.dp))
                Text(timer.str("label").orEmpty().ifEmpty { Notify.phaseName(context, timer) }, style = TextStyle(Words, 14.sp, FontWeight.Medium), maxLines = 1)
            }
            val day = planner.day(planner.today)
            val now = minuteOf(LocalDateTime.now(), planner.today)
            val blocks = activeBlocks(day).filter { (it.int("end") ?: 0) > now }
            val tasks = todaysTasks(planner)
            val shownBlocks = blocks.take(if (tasks.isEmpty()) rows else maxOf(1, rows / 2))
            shownBlocks.forEach { BlockLine(context, it, now) }
            tasks.take(maxOf(0, rows - shownBlocks.size)).forEach { (t, list) ->
                CheckBox(false, actionRunCallback<TickAction>(actionParametersOf(TickAction.ID to t.id, TickAction.LIST to list, TickAction.DATE to planner.today)), GlanceModifier.fillMaxWidth().height(32.dp), t.str("text").orEmpty().ifEmpty { context.getString(R.string.untitled) }, TextStyle(Words, 14.sp), maxLines = 1)
            }
            if (blocks.isEmpty() && tasks.isEmpty()) Text(context.getString(if (day.child("shutdown")?.flag("done") == true) R.string.day_closed else R.string.widget_empty), GlanceModifier.padding(top = 6.dp), TextStyle(Faint, 14.sp))
        }
    }

    @Composable private fun BlockLine(context: Context, b: JsonObject, now: Int) {
        val start = b.int("start") ?: 0
        val on = start <= now
        Row(GlanceModifier.fillMaxWidth().height(28.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (on) context.getString(R.string.until, clock(context, b.int("end") ?: 0)) else clock(context, start), style = TextStyle(if (on) Hue else Faint, 13.sp), maxLines = 1)
            Spacer(GlanceModifier.width(10.dp))
            Text(b.str("label").orEmpty().ifEmpty { context.getString(R.string.untitled) }, style = TextStyle(Words, 14.sp, if (on) FontWeight.Medium else FontWeight.Normal), maxLines = 1)
        }
    }
}

class TickAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[ID] ?: return
        val date = parameters[DATE] ?: return
        val listed = parameters[LIST] == "inbox"
        // only ticks: a second tap on a widget that has not redrawn yet must not untick it
        val repo = context.repo
        val card = if (listed) null else repo.state.value.day(date).rows("tasks").find { it.id == id && !it.flag("done") }?.child("card")
        repo.edit(if (listed) "inbox" else "day:$date") { d -> changeTask(d, if (listed) "items" else "tasks", id) { if (it.flag("done")) it else toggleTask(it, date, listed) } }
        // a task made from a board's card takes the card to the last list, as it does in the app
        if (card != null) sc.app.ui.cardDone(repo, card)
        PlanWidget().update(context, glanceId)
    }

    companion object {
        val ID = ActionParameters.Key<String>("id")
        val LIST = ActionParameters.Key<String>("list")
        val DATE = ActionParameters.Key<String>("date")
    }
}

class PlanWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget = PlanWidget()
}
