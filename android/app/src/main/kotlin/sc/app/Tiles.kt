package sc.app

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import sc.app.ui.timeText
import sc.core.*
import java.time.LocalDateTime

/** A button of the Quick Settings panel. `feature` is the part of the planner it belongs to. */
enum class Button(val service: Class<out PlanTile>, val label: Int, val about: Int, val icon: Int, val feature: String? = null) {
    Task(TaskTile::class.java, R.string.add_task, R.string.tile_task_about, R.drawable.ic_tile_task, "inbox"),
    Block(BlockTile::class.java, R.string.w_addBlock, R.string.tile_block_about, R.drawable.ic_tile_block),
    Focus(FocusTile::class.java, R.string.tab_focus, R.string.tile_focus_about, R.drawable.ic_tile_focus, "focus"),
    Habits(HabitsTile::class.java, R.string.w_nav_habits, R.string.tile_habits_about, R.drawable.ic_tile_habits, "habits"),
    Note(NoteTile::class.java, R.string.tile_note, R.string.tile_note_about, R.drawable.ic_tile_note),
    Now(NowTile::class.java, R.string.widget_name, R.string.tile_plan_about, R.drawable.ic_tile_plan),
    Sound(SoundTile::class.java, R.string.w_ambientLabel, R.string.tile_sound_about, R.drawable.ic_tile_sound, "focus"),
    Shutdown(ShutdownTile::class.java, R.string.w_nav_shutdown, R.string.tile_shutdown_about, R.drawable.ic_tile_shutdown),
}

/** What a tile shows: a second line, whether it is lit, and a name of its own in place of the button's. */
class Face(val sub: String?, val on: Boolean = false, val label: String? = null)

/** The panel listens only while it is open, so a tile costs nothing the rest of the time. */
abstract class PlanTile(private val button: Button) : TileService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var listening: Job? = null

    protected abstract fun face(p: Planner): Face
    protected abstract fun tap(p: Planner)

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Look.spoken(base))
    override fun onStartListening() {
        listening?.cancel()
        listening = scope.launch { combine(repo.state, Ambient.playing) { p, _ -> p }.collect(::show) }
    }
    override fun onStopListening() { listening?.cancel() }
    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    private fun off(p: Planner) = button.feature != null && !featureOn(p.settings, button.feature)

    private fun show(p: Planner) {
        val tile = qsTile ?: return
        val face = when { !p.available -> Face(getString(R.string.widget_signed_out)); off(p) -> Face(getString(R.string.tile_off)); else -> face(p) }
        val name = face.label ?: getString(button.label)
        tile.state = if (p.available && off(p)) Tile.STATE_UNAVAILABLE else if (face.on) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        // before Android 10 a tile has one line: what is going on matters more than the name, which its icon says
        if (Build.VERSION.SDK_INT >= 29) { tile.label = name; tile.subtitle = face.sub } else tile.label = if (face.on && face.sub != null) face.sub else name
        tile.contentDescription = listOfNotNull(name, face.sub).joinToString(", ")
        tile.updateTile()
    }

    override fun onClick() {
        val p = repo.state.value
        if (!p.available) open("home") else if (!off(p)) tap(p)
    }

    /** A screen of the app. */
    protected fun open(screen: String) = start(Intent(this, MainActivity::class.java).setAction(MainActivity.OPEN + screen))
    /** A sheet over whatever is on the screen. */
    protected fun sheet(what: String) = start(Intent(this, QuickActivity::class.java).setAction(QuickActivity.OPEN + what))

    /** What is written in the planner stays behind the lock: the phone is unlocked first. */
    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun start(intent: Intent) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // from Android 14 on the panel does the asking itself, and keeps the request though it lets go of this service
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
        else @Suppress("DEPRECATION") if (isLocked) unlockAndRun { startActivityAndCollapse(intent) } else startActivityAndCollapse(intent)
    }
}

class TaskTile : PlanTile(Button.Task) {
    override fun face(p: Planner) = Face(todaysTasks(p).size.takeIf { it > 0 }?.let { getString(R.string.open_n, it) })
    override fun tap(p: Planner) = sheet("add")
}

class BlockTile : PlanTile(Button.Block) {
    override fun face(p: Planner) = Face(null)
    override fun tap(p: Planner) = sheet("block")
}

class NoteTile : PlanTile(Button.Note) {
    override fun face(p: Planner) = Face(null)
    override fun tap(p: Planner) = sheet("note")
}

/** Starts on the block that is on now, or on nothing in particular; then pauses and resumes. */
class FocusTile : PlanTile(Button.Focus) {
    private fun usual(p: Planner) = focusSettings(p.settings).int("focusMin") ?: 25

    override fun face(p: Planner): Face {
        val a = activeFocus(p.doc("day:${p.focusDay}")) ?: return Face(duration(this, usual(p)))
        val end = phaseEnd(a) ?: return Face(getString(R.string.paused))
        val name = if (a.str("phase") == "focus") null else Notify.phaseName(this, a)
        return Face(if (isCountUp(a)) millis(a.str("startedAt"))?.let { timeText(this, it) + "–" } else getString(R.string.until, timeText(this, end)), true, name)
    }
    override fun tap(p: Planner) {
        val a = activeFocus(p.doc("day:${p.focusDay}"))
        // a phase shared with friends, or a strict one, is not stopped by a stray tap
        if (a != null && (a.str("roomId") != null || focusSettings(p.settings).flag("strict") && a.str("phase") == "focus")) return open("focus")
        val now = minuteOf(LocalDateTime.now(), p.today)
        val block = activeBlocks(p.day(p.today)).find { it.str("kind") != "personal" && now >= (it.int("start") ?: 0) && now < (it.int("end") ?: 0) }
        if (a != null) Focus.toggle(repo)
        else if (block != null) Focus.start(repo, block.id, block.str("label").orEmpty(), usual(p), false)
        else Focus.startWith(repo, "", usual(p))
        // at once: the panel may let go of the app before its own watch on the documents comes round
        Alarms.refresh(this)
    }
}

class HabitsTile : PlanTile(Button.Habits) {
    override fun face(p: Planner): Face {
        val (list, done) = habitsToday(p.settings, p.today) { p.doc("day:$it") }
        return if (list.isEmpty()) Face(getString(R.string.tile_no_habits)) else Face(getString(R.string.done_of, done, list.size), done == list.size)
    }
    override fun tap(p: Planner) = sheet("habits")
}

/** The block that is on, else the next one. */
class NowTile : PlanTile(Button.Now) {
    override fun face(p: Planner): Face {
        val now = minuteOf(LocalDateTime.now(), p.today)
        val blocks = activeBlocks(p.day(p.today)).filter { (it.int("end") ?: 0) > now }
        val b = blocks.firstOrNull() ?: return Face(getString(R.string.widget_empty))
        val on = (b.int("start") ?: 0) <= now
        val time = if (on) getString(R.string.until, clock(this, b.int("end") ?: 0)) else clock(this, b.int("start") ?: 0)
        return Face(time, on, if (isLocked) null else b.str("label").orEmpty().ifEmpty { getString(R.string.untitled) })
    }
    override fun tap(p: Planner) = open("today")
}

class SoundTile : PlanTile(Button.Sound) {
    override fun face(p: Planner) = Ambient.playing.value.let { Face(getString(if (it != null) Ambient.name(it) else R.string.tile_off_sound), it != null) }
    override fun tap(p: Planner) = Ambient.play(this, if (Ambient.playing.value == null) Ambient.usual else null)
}

class ShutdownTile : PlanTile(Button.Shutdown) {
    override fun face(p: Planner) = closed(p.doc("day:${p.today}")).let { Face(getString(if (it) R.string.day_closed else R.string.tile_open_day), it) }
    override fun tap(p: Planner) = open("shutdown")
}
