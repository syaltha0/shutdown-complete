package sc.core

import kotlinx.serialization.json.JsonNull
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDateTime

class PlannerTest {
    @Test fun aLineForADayKeepsTheWordsOfADate() {
        val t = parseTask("Ödev cuma 14.30 ~45dk @okul", emptyList(), "2027-01-13", dates = false)
        assertEquals(listOf("Ödev cuma 14.30", null, 45), listOf(t.str("text"), t.str("due"), t.int("estimate")))
    }

    @Test fun aChangedListLeavesTheWeeksTheirValues() {
        val now = "2026-W48"
        val start = obj("values" to listOf("a", "b", "c", "d").map { obj("id" to it, "name" to it) })
        fun turns(s: kotlinx.serialization.json.JsonObject) = (-11..0).map { valueOfWeek(s, addWeeks(now, it), 1, now)?.id }
        val had = turns(start)
        val added = changeValues(start, 1, now) { listOf(obj("id" to "x", "name" to "x")) + it }
        assertEquals(had, turns(added))
        assertEquals(had, turns(changeValues(added, 1, now) { orderValues(it, listOf("a", "x", "d", "b", "c")) }))
        val next = valueOfWeek(start, addWeeks(now, 1), 1, now)?.id
        val archived = changeValues(start, 1, now) { l -> l.change(had.last()!!) { it.with("archived" to true) } }
        assertEquals(had.dropLast(1) + next, turns(archived))
        val gone = changeValues(start, 1, now) { l -> l.filter { it.id != had.last() } }
        assertEquals(had.dropLast(1).map { id -> id.takeIf { it != had.last() } } + next, turns(gone))
        val other = listOf("a", "b", "c", "d").first { it != had.last() }
        val chosen = setWeekValue(start, now, other, 1, now)
        assertEquals(had.dropLast(1) + other, turns(chosen))
        val order = listOf("a", "b", "c", "d")
        assertEquals(order[(order.indexOf(other) + 1) % 4], valueOfWeek(chosen, addWeeks(now, 1), 1, now)?.id)
        assertEquals(had, turns(setWeekValue(start, addWeeks(now, 2), other, 1, now)))
        assertEquals(listOf("c", "b", "a"), orderValues(listOf(obj("id" to "a"), obj("id" to "b", "archived" to true), obj("id" to "c")), listOf("c", "a")).map { it.id })
        assertNull(valueOfWeek(obj("values" to start.rows("values").take(1)), now, 1, now))
    }

    @Test fun unknownFieldsSurviveEdits() {
        val day = emptyDay().with("future" to obj("x" to 1), "tasks" to listOf(obj("id" to "1", "text" to "a", "done" to false, "card" to obj("k" to 2))))
        val next = changeTask(setMetric(day, "deep", 2.0), "tasks", "1") { toggleTask(it, "2027-01-13", false) }
        assertEquals(day["future"], next["future"])
        assertEquals(2, next.rows("tasks")[0].child("card")!!.int("k"))
        assertEquals("2", next.child("metrics")!!["deep"].toString()) // written as the web writes it
    }

    @Test fun freeTimeIsFoundBetweenBlocks() {
        val blocks = listOf(newBlock(540, 600), newBlock(620, 700))
        assertEquals(705 to 765, freeSlot(blocks, 540, 1020, 60))
        assertEquals(600 to 615, freeSlot(blocks, 540, 1020, 15))
        assertEquals("the longest one left", 600 to 615, freeSlot(blocks, 540, 720, 60))
        assertNull(freeSlot(blocks, 540, 600, 60))
    }

    @Test fun aSkippedHabitIsTakenBackByAMark() {
        val skipped = skipHabit(setMetric(emptyDay(), "h", true), "h", true)
        assertEquals(listOf("h"), skipped.strings("skippedHabits"))
        assertNull(skipped.child("metrics")!!["h"])
        assertEquals(emptyList<String>(), setMetric(skipped, "h", true).strings("skippedHabits"))
    }

    @Test fun closingKeepsTheRitualAndReopeningDropsIt() {
        val ritual = listOf(obj("id" to "a", "text" to "Look", "extra" to 1))
        val closed = closeDay(setStep(emptyDay(), "a", true), true, ritual, "2027-01-13T17:00:00.000Z")
        assertEquals("Look", ritualSteps(closed, obj("ritual" to emptyList<Any>()))[0].str("text"))
        val open = closeDay(closed, false, ritual, "").child("shutdown")!!
        assertEquals(JsonNull, open["at"])
        assertNull(open["ritual"])
        assertTrue(open.child("steps")!!.flag("a"))
    }

    @Test fun movingATaskTwiceKeepsOneCopy() {
        val task = obj("id" to "1", "text" to "a", "done" to false)
        val once = receiveTask(emptyDay(), task, "2027-01-13")
        assertEquals("2027-01-13", once.rows("tasks")[0].str("since"))
        assertSame(once, receiveTask(once, task, "2027-01-13"))
    }

    @Test fun captureUsesTheAccountDefaults() {
        val inbox = obj("items" to listOf(obj("id" to "old")), "lists" to listOf(obj("id" to "work", "name" to "Work")))
        val settings = obj("defaultCaptureList" to "work", "defaultTaskReminder" to 10, "newTaskPosition" to "top")
        val task = newTask(inbox, parseTask("Call tomorrow 9", inbox.rows("lists"), "2027-01-13"), settings, "now")
        assertEquals("work", task.str("list"))
        assertEquals(10, task.int("remind"))
        assertEquals("Call", addTask(inbox, task, settings).rows("items")[0].str("text"))
        assertNull(newTask(inbox, obj("text" to "x"), settings, "now", list = "inbox").str("list"))
    }

    @Test fun theSmallHoursBelongToTheDayBefore() {
        val late = LocalDateTime.parse("2027-01-14T01:30:00")
        assertEquals("2027-01-13", planningDay(late, 120))
        assertEquals(25 * 60 + 30, minuteOf(late, "2027-01-13"))
        assertEquals("2027-01-14", planningDay(late, 0))
    }
}
