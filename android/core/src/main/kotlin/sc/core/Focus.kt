package sc.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.abs

// The focus timer lives in the day's document, as on the web (client/src/lib/focus.ts): any device can show, pause or
// end a phase another one started.

const val FLOWTIME_MAX = 180
private const val MAX_PLANNED = 240
private const val SKIP_FREE_SEC = 60

private val ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)
/** The time as JavaScript writes it, milliseconds always there. */
fun iso(ms: Long): String = ISO.format(Instant.ofEpochMilli(ms))
fun millis(iso: String?): Long? = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull()

private val DEFAULTS = obj(
    "focusMin" to 25, "shortMin" to 5, "longMin" to 15, "longEvery" to 4, "metricId" to "deep",
    "flowBreakPct" to 20, "flowBreakMin" to 5, "flowBreakMax" to 20,
)
fun focusSettings(settings: JsonObject): JsonObject = JsonObject(DEFAULTS + settings.child("focus").orEmpty())

/** Whether rain, waves and the like are offered to focus by. */
fun focusSounds(settings: JsonObject): Boolean = focusSettings(settings).bool("ambient") != false

fun activeFocus(day: Doc?): JsonObject? = day?.child("focus")?.child("active")
fun isPaused(a: JsonObject) = a.num("pausedLeft") != null
fun isCountUp(a: JsonObject) = a.flag("countUp") && a.str("phase") == "focus"
private fun planned(a: JsonObject) = a.num("plannedMin") ?: 0.0

fun secondsLeft(a: JsonObject, now: Long): Int {
    val total = planned(a) * 60
    a.num("pausedLeft")?.let { return it.coerceIn(0.0, total).toInt() }
    val started = millis(a.str("startedAt")) ?: return 0
    return Math.round(total - (now - started) / 1000.0).toDouble().coerceIn(0.0, total).toInt()
}

/** When the running phase ends, null while it is paused. */
fun phaseEnd(a: JsonObject): Long? = if (isPaused(a)) null else millis(a.str("startedAt"))?.plus((planned(a) * 60_000).toLong())

private fun setActive(day: Doc, active: JsonObject?): Doc =
    day.with("focus" to (day.child("focus") ?: obj("sessions" to emptyList<Any>())).with("active" to (active ?: JsonNull)))

fun startFocus(day: Doc, blockId: String?, label: String, minutes: Int, countUp: Boolean, now: Long): Doc {
    val ref = activeBlocks(day).find { it.id == blockId }?.child("task")
    val task = when {
        ref == null -> null
        ref.str("list") == "inbox" -> obj("id" to ref.id, "text" to label)
        else -> day.rows("tasks").find { it.id == ref.id }?.let { obj("id" to it.id, "text" to it["text"], "day" to true) }
    }
    return setActive(day, obj(
        "phase" to "focus", "startedAt" to iso(now), "plannedMin" to if (countUp) FLOWTIME_MAX else minutes.coerceIn(1, MAX_PLANNED),
        "pausedLeft" to JsonNull, "blockId" to (blockId ?: JsonNull), "label" to label.take(200), "task" to task,
        "countUp" to if (countUp) true else null,
    ))
}

/** A session begun somewhere else too: with friends (`roomId`, from the moment they all began), on a task, with a purpose. */
fun startFocusWith(day: Doc, label: String, minutes: Int, startedAt: String, countUp: Boolean = false, roomId: String? = null, task: JsonObject? = null, intent: String? = null, phase: String = "focus", blockId: String? = null): Doc = setActive(day, obj(
    "phase" to phase, "startedAt" to startedAt, "plannedMin" to if (countUp) FLOWTIME_MAX else minutes.coerceIn(1, MAX_PLANNED), "pausedLeft" to JsonNull, "blockId" to (blockId ?: JsonNull), "label" to label.take(200),
    "roomId" to roomId, "task" to task, "intent" to intent?.trim()?.ifEmpty { null }, "countUp" to if (countUp) true else null,
))

/** Counts the rounds from here on again. */
fun resetCycle(day: Doc): Doc = day.child("focus")?.let { f -> day.with("focus" to f.with("cycleFrom" to f.rows("sessions").count { it.str("source") != "manual" }, "skippedRounds" to 0)) } ?: day
/** The running phase from its beginning; one shared with friends keeps its common end. */
fun restartPhase(day: Doc, now: Long): Doc = activeFocus(day)?.takeIf { it.str("roomId") == null }?.let { setActive(day, it.with("startedAt" to iso(now), "pausedLeft" to JsonNull)) } ?: day
/** Counts a focus phase as if it had run to its end, or not at all, and goes on to the break. */
fun skipFocus(day: Doc, full: Boolean, now: Long): Doc {
    val a = activeFocus(day) ?: return day
    return setActive(day, if (full) a.with("startedAt" to iso(now - (planned(a) * 60_000).toLong()), "pausedLeft" to JsonNull) else a)
}

/** Ties a logged session to a block of the day afterwards, or to none. */
fun linkSession(day: Doc, id: String, block: JsonObject?, freeLabel: String): Doc {
    val f = day.child("focus") ?: return day
    return day.with("focus" to f.with("sessions" to f.rows("sessions").change(id) { s ->
        s.with("blockId" to (block?.id ?: JsonNull), "label" to if (block == null) freeLabel else block.str("label")?.ifEmpty { null } ?: s["label"], "kind" to (block?.get("kind") ?: JsonNull), "subject" to block?.get("subject"))
    }))
}
fun changeSession(day: Doc, id: String, change: (JsonObject) -> JsonObject?): Doc = day.child("focus")?.let { f -> day.with("focus" to f.with("sessions" to f.rows("sessions").mapNotNull { if (it.id == id) change(it) else it })) } ?: day

fun pauseFocus(day: Doc, now: Long): Doc {
    val a = activeFocus(day) ?: return day
    return if (isPaused(a)) day else setActive(day, a.with("pausedLeft" to secondsLeft(a, now)))
}

/** Restarts the clock so that exactly the paused seconds remain. */
fun resumeFocus(day: Doc, now: Long): Doc {
    val a = activeFocus(day) ?: return day
    val left = a.num("pausedLeft") ?: return day
    return setActive(day, a.with("startedAt" to iso(now - ((planned(a) * 60 - left) * 1000).toLong()), "pausedLeft" to JsonNull))
}

fun extendFocus(day: Doc, min: Int, now: Long): Doc {
    val a = activeFocus(day) ?: return day
    val add = minOf(min, MAX_PLANNED - planned(a).toInt())
    if (isCountUp(a) || add <= 0) return day
    val more = a.with("plannedMin" to planned(a) + add)
    return setActive(day, if (isPaused(a)) more.with("pausedLeft" to secondsLeft(a, now) + add * 60) else more)
}

/** How many minutes further back a running focus phase can be said to have begun: a minute stays to run, and it does not reach into the session before. */
fun earlierBy(day: Doc?, now: Long): Int {
    val a = activeFocus(day) ?: return 0
    if (a.str("phase") != "focus" || a.str("roomId") != null) return 0
    val left = secondsLeft(a, now)
    val began = now - ((planned(a) * 60 - left) * 1000).toLong()
    val before = day!!.child("focus")!!.rows("sessions").filter { it.str("source") != "manual" }.mapNotNull { millis(it.str("end")) }.maxOrNull()
    return minOf((left - 60) / 60, if (before == null) MAX_PLANNED else Math.floorDiv(began - before, 60_000L).toInt()).coerceAtLeast(0)
}
/** The running focus phase began `min` minutes before it was started. */
fun beganEarlier(day: Doc, min: Int, now: Long): Doc {
    val a = activeFocus(day) ?: return day
    val by = minOf(min, earlierBy(day, now))
    if (by <= 0) return day
    return setActive(day, if (isPaused(a)) a.with("pausedLeft" to secondsLeft(a, now) - by * 60) else a.with("startedAt" to iso((millis(a.str("startedAt")) ?: now) - by * 60_000L)))
}

fun cancelFocus(day: Doc): Doc = if (day.child("focus") == null) day else setActive(day, null)

/** Rounds of the cycle now under way; time added by hand at the end of the day is no round. */
fun cycleDone(focus: JsonObject?): Int {
    val n = focus?.rows("sessions").orEmpty().count { it.str("source") != "manual" }
    return n - (focus?.int("cycleFrom") ?: 0).coerceIn(0, n) + maxOf(0, focus?.int("skippedRounds") ?: 0)
}

private fun flowBreak(minutes: Int, f: JsonObject): Int {
    val min = f.num("flowBreakMin") ?: 5.0
    val max = maxOf(min, f.num("flowBreakMax") ?: 20.0)
    return Math.round(minutes * (f.num("flowBreakPct") ?: 20.0) / 100).toDouble().coerceIn(min, max).toInt()
}

enum class Finish { Logged, Skipped, BreakOver, None }

/** `listed`: a task of the lists and the minutes to add to it in the inbox document. */
class Finished(val day: Doc, val result: Finish, val listed: Pair<String, Int>? = null)

/**
 * Ends the running phase. A focus phase that ran at least a minute is logged and the right break starts; a break ends.
 * `startedAt` names the phase the caller saw, so a late alarm cannot end the phase after it.
 */
fun finishPhase(day: Doc, date: String, settings: JsonObject, now: Long, early: Boolean = false, startedAt: String? = null): Finished {
    val a = activeFocus(day)
    if (a == null || startedAt != null && a.str("startedAt") != startedAt) return Finished(day, Finish.None)
    val f = focusSettings(settings)
    val focus = day.child("focus")!!
    val left = secondsLeft(a, now)
    val started = millis(a.str("startedAt")) ?: now
    val plannedEnd = started + (planned(a) * 60_000).toLong()
    val ran = planned(a) * 60 - left
    val countUp = if (a.flag("countUp")) true else null
    if (!early && left > 0) return Finished(day, Finish.None)
    if (a.str("phase") != "focus") {
        val next = if (early || !f.flag("autoFocus")) null else obj(
            "phase" to "focus", "startedAt" to iso(if (abs(now - plannedEnd) < 5_000) plannedEnd else now),
            "plannedMin" to if (countUp != null) FLOWTIME_MAX else f["focusMin"], "pausedLeft" to JsonNull,
            "blockId" to (a["blockId"] ?: JsonNull), "label" to a["label"], "task" to a["task"], "countUp" to countUp,
        )
        return Finished(setActive(day, next), Finish.BreakOver)
    }
    if (early && ran <= SKIP_FREE_SEC) return Finished(setActive(day, null), Finish.Skipped)
    val minutes = Math.round(ran / 60).toInt()
    if (minutes < 1) return Finished(setActive(day, null), Finish.None)

    val block = day.rows("columns").flatMap { it.rows("blocks") }.find { it.id == a.str("blockId") }
    val task = a.child("task")
    val ownTask = task?.flag("day") == true
    // named after the phase: two devices that end it at the same moment write the same record, not two
    val phaseId = "f" + started.toString(36)
    // a phase that ran out while the phone slept ended at its planned time, not now
    val end = if (!isPaused(a) && left == 0) plannedEnd else now
    val session = obj(
        "id" to if (focus.rows("sessions").any { it.id == phaseId }) uid() else phaseId, "blockId" to (a["blockId"] ?: JsonNull),
        "label" to a["label"], "kind" to (block?.get("kind") ?: JsonNull), "subject" to block?.get("subject"),
        "start" to iso(end - minutes * 60_000L), "end" to iso(end), "minutes" to minutes,
        "taskId" to task?.id, "taskText" to task?.get("text"), "taskDay" to task?.let { if (ownTask) date else JsonNull }, "intent" to a["intent"],
    )
    var next = day
    if (ownTask) next = changeTask(next, "tasks", task.id) { it.with("spent" to (it.int("spent") ?: 0) + minutes) }
    val metric = settings.rows("metrics").find { it.id == f.str("metricId") && it.str("kind") == "number" }
    if (metric != null && block?.str("kind") == "deep") {
        val metrics = next.child("metrics") ?: obj()
        next = next.with("metrics" to metrics.with(metric.id to Math.round(((metrics.num(metric.id) ?: 0.0) + minutes / 60.0) * 100) / 100.0))
    }
    val logged = focus.with("sessions" to focus.rows("sessions") + session, "skippedRounds" to (focus.int("skippedRounds") ?: 0))
    val long = countUp == null && cycleDone(logged) % maxOf(1, f.int("longEvery") ?: 4) == 0
    val rest = if (countUp != null) flowBreak(minutes, f) else if (long) f.int("longMin") ?: 15 else a.int("breakMin") ?: f.int("shortMin") ?: 5
    val pause = obj(
        "phase" to if (long) "long" else "short", "startedAt" to iso(end), "plannedMin" to rest,
        "pausedLeft" to if (f.bool("autoBreak") == false) rest * 60 else JsonNull, "blockId" to (a["blockId"] ?: JsonNull),
        "label" to a["label"], "sessionId" to session.id, "task" to a["task"], "countUp" to countUp,
    )
    return Finished(next.with("focus" to logged.with("active" to pause)), Finish.Logged, if (task != null && !ownTask) task.id to minutes else null)
}

/** The line left on a block about where to go on; an earlier block of the same task, or of the same name, passes its own on. */
fun findResumeNote(day: Doc?, block: JsonObject?): String? {
    fun note(b: JsonObject) = b.str("resumeNote")?.trim()?.ifEmpty { null }
    if (block == null) return null
    note(block)?.let { return it }
    val task = block.child("task")?.id
    fun name(b: JsonObject) = b.str("label").orEmpty().trim().lowercase()
    return day?.rows("columns").orEmpty().asReversed().flatMap { it.rows("blocks").asReversed() }.find { b ->
        b.id != block.id && note(b) != null && if (task != null) b.child("task")?.id == task else b.child("task") == null && name(b).isNotEmpty() && name(b) == name(block)
    }?.let(::note)
}
fun setResumeNote(day: Doc, blockId: String, note: String): Doc =
    day.with("columns" to day.rows("columns").map { c -> c.with("blocks" to c.rows("blocks").change(blockId) { it.with("resumeNote" to note.trim().ifEmpty { null }) }) })

fun focusMinutes(day: Doc?): Int = day?.child("focus")?.rows("sessions").orEmpty().sumOf { it.int("minutes") ?: 0 }
