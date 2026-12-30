package sc.core

import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDateTime

class RemindersTest {
    private val wed = "2027-01-13"
    private fun t(s: String) = LocalDateTime.parse(s)
    private val day = changeBlocks(emptyDay()) { listOf(newBlock(600, 660, "Write").with("id" to "b")) }
    private fun ids(settings: kotlinx.serialization.json.JsonObject, from: String, to: String, inbox: Doc? = null, docs: Map<String, Doc> = mapOf(wed to day)) =
        reminders(t(from), t(to), settings, inbox, { docs[it] ?: emptyDay() }).map { "${it.at} ${it.kind} ${it.title}".trim() }

    @Test fun blocksComeAheadOfTheirStart() {
        val on = obj("reminders" to obj("before" to 10))
        assertEquals(listOf("2027-01-13T09:50 Block Write"), ids(on, "2027-01-13T09:00:00", "2027-01-13T12:00:00"))
        assertEquals("not again once it was said", emptyList<String>(), ids(on, "2027-01-13T09:50:00", "2027-01-13T12:00:00"))
        assertEquals("off unless chosen", emptyList<String>(), ids(obj(), "2027-01-13T09:00:00", "2027-01-13T12:00:00"))
    }

    @Test fun tasksRemindOnlyWhileOpen() {
        val task = obj("id" to "1", "text" to "Call", "done" to false, "due" to wed, "dueTime" to "14:00", "remind" to 30)
        assertEquals(listOf("2027-01-13T13:30 Task Call"), ids(obj(), "2027-01-13T09:00:00", "2027-01-13T20:00:00", obj("items" to listOf(task))))
        assertEquals(emptyList<String>(), ids(obj(), "2027-01-13T09:00:00", "2027-01-13T20:00:00", obj("items" to listOf(task.with("done" to true)))))
    }

    @Test fun habitsAreSilentOnceDone() {
        val s = obj("metrics" to listOf(obj("id" to "h", "name" to "Read", "kind" to "check", "remindAt" to "21:00", "reminders" to listOf("08:00", "bad"))))
        assertEquals(listOf("2027-01-13T08:00 Habit Read", "2027-01-13T21:00 Habit Read"), ids(s, "2027-01-13T00:00:00", "2027-01-13T23:00:00"))
        assertEquals(emptyList<String>(), ids(s, "2027-01-13T00:00:00", "2027-01-13T23:00:00", docs = mapOf(wed to setMetric(day, "h", true))))
    }

    @Test fun eveningFollowsTheWorkdayAndTheClosedDay() {
        val s = obj("setupDone" to true, "endHour" to 18, "notify" to obj("evening" to true, "morning" to true))
        assertEquals(listOf("2027-01-13T08:30 Morning", "2027-01-13T18:00 Evening"), ids(s, "2027-01-13T00:00:00", "2027-01-13T23:00:00"))
        assertEquals("closed", listOf("2027-01-13T08:30 Morning"), ids(s, "2027-01-13T00:00:00", "2027-01-13T23:00:00", docs = mapOf(wed to closeDay(day, true, emptyList(), ""))))
        assertEquals("Saturday", emptyList<String>(), ids(s, "2027-01-16T00:00:00", "2027-01-16T23:00:00"))
    }

    @Test fun quietHoursCrossMidnight() {
        val s = obj("quietHours" to obj("enabled" to true, "from" to "22:00", "to" to "07:00"))
        assertTrue(inQuietHours(s, t("2027-01-13T23:00:00")))
        assertTrue(inQuietHours(s, t("2027-01-13T06:59:00")))
        assertFalse(inQuietHours(s, t("2027-01-13T07:00:00")))
        val blocks = JsonPlus(s, "reminders" to obj("before" to 0))
        assertEquals(1, ids(blocks, "2027-01-13T00:00:00", "2027-01-13T23:00:00").size)
    }

    @Test fun hoursAfterMidnightBelongToTheLateDay() {
        val s = obj("dayStart" to 180, "notify" to obj("evening" to true, "eveningAt" to "01:00"))
        assertEquals(listOf("2027-01-14T01:00 Evening"), ids(s, "2027-01-13T12:00:00", "2027-01-14T12:00:00"))
    }

    @Test fun aReminderIsMootOnceItsThingIsDone() {
        val task = obj("id" to "1", "text" to "Call", "done" to false, "due" to wed, "dueTime" to "14:00", "remind" to 30)
        fun first(s: kotlinx.serialization.json.JsonObject, inbox: Doc? = null) = reminders(t("2027-01-13T00:00:00"), t("2027-01-13T23:00:00"), s, inbox, { if (it == wed) day else emptyDay() }).first()
        fun stands(r: Reminder, at: String, s: kotlinx.serialization.json.JsonObject = obj(), inbox: Doc? = null, d: Doc = day) = stillStands(r, t(at), s, inbox, { if (it == wed) d else emptyDay() })
        val call = first(obj(), obj("items" to listOf(task)))
        assertTrue(stands(call, "2027-01-13T18:00:00", inbox = obj("items" to listOf(task))))
        assertFalse("done", stands(call, "2027-01-13T18:00:00", inbox = obj("items" to listOf(task.with("done" to true)))))
        assertFalse("moved", stands(call, "2027-01-13T18:00:00", inbox = obj("items" to listOf(task.with("due" to "2027-01-14")))))
        assertFalse("deleted", stands(call, "2027-01-13T18:00:00", inbox = obj("items" to emptyList<Any>())))
        val write = first(obj("reminders" to obj("before" to 10)))
        assertTrue(stands(write, "2027-01-13T10:59:00"))
        assertFalse("over", stands(write, "2027-01-13T11:00:00"))
        assertFalse("moved", stands(write, "2027-01-13T10:00:00", d = changeBlocks(day) { l -> l.map { it.with("start" to 630) } }))
        val s = obj("metrics" to listOf(obj("id" to "h", "name" to "Read", "kind" to "check", "remindAt" to "21:00")))
        val read = first(s)
        assertTrue(stands(read, "2027-01-13T22:00:00", s))
        assertFalse("done", stands(read, "2027-01-13T22:00:00", s, d = setMetric(day, "h", true)))
        assertFalse("yesterday's", stands(read, "2027-01-14T08:00:00", s))
    }

    @Test fun aReminderPutOffComesBackWhole() {
        val r = Reminder(t("2027-01-13T09:50:00"), Remind.Block, "2027-01-13:b:600", "Write", 600, 660, wed, "b")
        assertEquals(r, reminderOf(r.toJson()))
        assertNull(reminderOf(obj("kind" to "Nothing")))
    }

    @Test fun aSpokenTimeIsReadAsOne() {
        val p = parseTask(spokenLine("Kargoyu al yarın 14.30"), emptyList(), wed)
        assertEquals("Kargoyu al 2027-01-14 14:30", "${p.str("text")} ${p.str("due")} ${p.str("dueTime")}")
        assertEquals("Oku 3.5 sayfa, 1.12.2027", spokenLine("Oku 3.5 sayfa, 1.12.2027"))
    }

    private fun JsonPlus(o: kotlinx.serialization.json.JsonObject, vararg p: Pair<String, Any?>) = o.with(*p)
}
