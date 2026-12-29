package sc.app

import org.junit.Assert.*
import org.junit.Test
import sc.core.*

class LocalPlannerTest {
    private val date = "2026-12-25"
    private val settings = obj("localName" to "Private", "metrics" to listOf(obj("id" to "walk", "name" to "Walk", "kind" to "check")))
    private val day = emptyDay().with("notes" to "İstanbul meeting", "metrics" to obj("walk" to true),
        "focus" to obj("sessions" to listOf(obj("label" to "Read", "minutes" to 25), obj("label" to "Read", "minutes" to 10))))
    private val planner = Planner(local = true, settings = settings, docs = mapOf(
        "settings" to Entry(settings), "day:$date" to Entry(day), "inbox" to Entry(obj("items" to listOf(obj("text" to "Buy paper", "notes" to "Recycled")))),
        "bills" to Entry(obj("items" to listOf(obj("name" to "Rent")))), "week:2026-W52" to Entry(obj("items" to emptyList<Any>(), "todos" to listOf(obj("text" to "Call the bank"))))))

    @Test fun tappingAReminderReturnsToItsSource() {
        val reminder = Reminder(java.time.LocalDateTime.parse("2026-12-25T10:00"), Remind.Task, "task:1", date = "2026-12-28", taskId = "a/b")
        assertEquals("inbox", reminder.screen())
        assertEquals("day/2026-12-27", reminder.copy(plan = "2026-12-27").screen())
        assertEquals("day/2026-12-26", reminder.copy(kind = Remind.Block, plan = "2026-12-26").screen())
    }

    @Test fun availableWithoutASessionOrOutgoingChanges() {
        assertTrue(planner.available)
        assertFalse(planner.signedIn)
        assertEquals(0, planner.pending)
        assertFalse(Planner().available)
        assertTrue(Planner(signedIn = true).available)
    }

    @Test fun onlyServerAccountsQueueEdits() {
        val next = day.with("notes" to "Edited on the phone")
        val previous = Entry(day, version = 7)
        val local = planner.edited(previous, day, next)
        assertEquals(Entry(next), local)
        val connected = Planner(signedIn = true).edited(previous, day, next)
        assertTrue(connected.dirty)
        assertEquals(day, connected.base)
        assertEquals(7, connected.version)
    }

    @Test fun searchUsesContentOnly() {
        assertEquals("day/$date", planner.localSearch("istanbul meet").single().let { (it as Doc).str("href") })
        assertEquals("inbox", planner.localSearch("paper").single().let { (it as Doc).str("kind") })
        assertEquals(listOf("inbox", "bills", "goal"), listOf("recycled", "rent", "the bank").map { (planner.localSearch(it).single() as Doc).str("kind") })
        assertTrue(planner.localSearch("Private").isEmpty())
        assertTrue(planner.localSearch("missing").isEmpty())
    }

    @Test fun summaryAndManualExportNeedNoNetwork() {
        val review = planner.localReview(listOf(date))
        assertEquals(35, review.rows("focusOn").single().int("minutes"))
        assertEquals(1, review.rows("habits").single().int("days"))
        val backup = planner.localExport()
        assertEquals(planner.docs.mapValues { it.value.value }, backup.rows("docs").associate { it.str("key") to it.child("value") })
        assertThrows(IllegalStateException::class.java) { Planner(signedIn = true).localExport() }
    }
}
