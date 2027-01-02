package sc.app

import org.junit.Assert.*
import org.junit.Test
import sc.core.*

class NoticeTextTest {
    @Test fun pastedTextStaysOnOneLine() {
        assertEquals("Öğle arası", "  Öğle\n\t arası  ".noticeLine())
        assertEquals("A𐐀…", "A𐐀BC".noticeLine(3))
        assertEquals("abc", "abc".noticeLine(3))
    }

    @Test fun expandedListLeavesRoomForTheRemainder() {
        val items = listOf("a".repeat(90), "b", "c", "d", "e", "f", "g")
        val rows = noticeRows(items) { "+$it more" }
        assertEquals("a".repeat(47) + "…", rows.first())
        assertEquals(listOf("b", "c", "d", "e", "+2 more"), rows.drop(1))
        assertEquals(5, noticeRows(items.take(5)) { error("No overflow") }.size)
    }

    @Test fun progressUsesTheDaysTargetAndSkipsLimits() {
        val habit = obj("id" to "water", "kind" to "number", "target" to 4,
            "ruleHistory" to listOf(obj("from" to "2027-01-02", "target" to 8)))
        val day = obj("metrics" to obj("water" to 2.0))
        val date = "2027-01-02"
        assertEquals(25, habitProgress(habit, day, "2027-01-01"))
        assertEquals(50, habitProgress(habit, day, date))
        assertEquals(0, habitProgress(habit, obj(), date))
        assertEquals(100, habitProgress(habit.with("target" to 1), day, date))
        assertNull(habitProgress(habit.with("target" to 0), day, date))
        assertNull(habitProgress(habit.with("direction" to "avoid"), day, date))
        assertNull(habitProgress(habit.with("kind" to "check"), day, date))
    }
}
