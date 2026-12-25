package sc.core

import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same answers as the web client, case by case; tools/android-vectors.mjs computes them from its code. */
class ParityTest {
    private val v = Json.parseToJsonElement(javaClass.getResource("/vectors.json")!!.readText()).jsonObject
    private val today = v.str("today")!!

    private fun check(what: Any?, expected: JsonElement?, got: JsonElement?) =
        assertTrue("$what\nexpected $expected\n     got $got", same(expected?.takeIf { it !is JsonNull }, got?.takeIf { it !is JsonNull }))
    private fun cases(k: String, min: Int) = v.rows(k).also { assertTrue("$k: only ${it.size} cases", it.size >= min) }

    @Test fun merges() = cases("merge", 500).forEachIndexed { i, c -> check("merge $i", c["value"], mergeDocs(c["base"], c["mine"]!!, c["theirs"]!!)) }

    @Test fun taskLines() {
        for (c in cases("parse", 60)) {
            check(c["text"], c["value"], parseTask(c.str("text")!!, v.rows("lists"), today, c.flag("smart")))
            assertEquals(c.str("text"), c.strings("unknown"), unknownLists(c.str("text")!!, v.rows("lists")))
        }
        for (c in cases("complete", 8)) check(c["text"], c["value"], json(listCompletions(c.str("text")!!, v.rows("lists")).map { listOf(it.first, it.second) }))
    }

    @Test fun repeatingTasks() = cases("roll", 200).forEach { c -> check(c["task"], c["value"], c.child("task")!!.patch(rollOn(c.child("task")!!, today))) }

    @Test fun weeklySchedule() = cases("repeats", 200).forEach { c ->
        check("${c["date"]} ${c["day"]}", c["value"], placeRepeats(c.child("day")!!, c.str("date")!!, c.child("settings")!!, today))
    }

    @Test fun habits() = cases("habits", 100).forEach { c ->
        val h = c.child("habit")!!
        val date = c.str("date")!!
        val docs = c.child("docs")!!
        assertEquals("$h $date planned", c.bool("planned"), habitPlanned(h, date))
        assertEquals("$h $date state", c.str("state"), habitState(h, docs.child(date), date).name.lowercase())
        assertEquals("$h $date due", c.bool("due"), habitDue(h, date) { docs.child(it) })
    }

    @Test fun focusTimer() = cases("timer", 50).forEach { c ->
        val settings = c.child("settings")!!
        var day = c.child("start")!!
        val block = c.str("blockId")
        c.rows("steps").forEachIndexed { i, s ->
            val now = s.num("now")!!.toLong()
            when (s.str("op")) {
                "start" -> day = startFocus(day, block, block.orEmpty(), s.int("arg")!!, false, now)
                "flow" -> day = startFocus(day, block, block.orEmpty(), 25, true, now)
                "pause" -> day = pauseFocus(day, now)
                "resume" -> day = resumeFocus(day, now)
                "extend" -> day = extendFocus(day, 5, now)
                "cancel" -> day = cancelFocus(day)
                "finish" -> {
                    val done = finishPhase(day, today, settings, now, early = s.flag("arg"))
                    day = done.day
                    assertEquals(s.str("result"), mapOf(Finish.Logged to "logged", Finish.Skipped to "skipped", Finish.BreakOver to "break-over", Finish.None to "none")[done.result])
                }
            }
            // a second session of one phase gets a random id on both sides
            check("step $i of ${c.rows("steps").map { it.str("op") }} on $block", s["day"], day)
        }
    }

    @Test fun views() = cases("views", 8).forEach { c ->
        assertEquals(c.str("view"), c.strings("value"), c.rows("items").filter { inView(it, c.str("view")!!, c.rows("items"), today) }.map { it.id })
    }

    @Test fun weeks() = cases("weeks", 30).forEach { assertEquals(it.str("value"), weekId(it.str("date")!!)) }
}
