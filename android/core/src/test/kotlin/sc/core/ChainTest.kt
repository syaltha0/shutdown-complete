package sc.core

import kotlinx.serialization.json.JsonObject
import org.junit.Assert.*
import org.junit.Test

/** The same rules as server/test/chain.test.mjs and planday.test.mjs. */
class ChainTest {
    private val today = "2026-12-23"
    private val w = "week:2026-W52"
    private val m = "month:2026-12"
    private val d = "day:2026-12-23"
    private fun todo(id: String, up: Pair<String, String>? = null) =
        obj("id" to id, "text" to "Call", "done" to false, "up" to up?.let { link(it.first, it.second) }, "same" to (if (up != null) true else null))
    private fun apply(docs: Map<String, Doc>, key: String, change: (Doc) -> Doc): Map<String, Doc> {
        val next = change(docs.getValue(key))
        return docs + (key to next) + followTicks(key, docs.getValue(key), next, docs, today)
    }

    @Test fun aTodoIsTickedInEveryPlanAtOnce() {
        val start = mapOf(
            m to obj("goals" to emptyList<Any>(), "todos" to listOf(todo("m1"), todo("m2"))),
            w to obj("items" to emptyList<Any>(), "todos" to listOf(todo("w1", m to "m1"))),
            d to emptyDay().with("tasks" to listOf(todo("d1", w to "w1"))),
        )
        fun state(x: Map<String, Doc>) = listOf(x.getValue(m).rows("todos")[0], x.getValue(w).rows("todos")[0], x.getValue(d).rows("tasks")[0]).map { it.flag("done") }
        val ticked = apply(start, d) { changeTask(it, "tasks", "d1") { t -> toggleTask(t, today, false) } }
        assertEquals(listOf(true, true, true), state(ticked))
        assertFalse(ticked.getValue(m).rows("todos")[1].flag("done"))
        assertEquals(listOf(false, false, false), state(apply(ticked, m) { changeTask(it, "todos", "m1") { t -> t.with("done" to false) } }))
    }

    @Test fun aGoalIsOnlyServed() {
        val docs = mapOf(
            m to obj("goals" to listOf(obj("id" to "g", "text" to "Read", "done" to false))),
            w to obj("items" to listOf(obj("id" to "a", "text" to "One book", "done" to true, "up" to link(m, "g")))),
        )
        assertEquals(emptyMap<String, Doc>(), followTicks(w, obj(), docs.getValue(w), docs, today))
    }

    @Test fun aRepeatingTaskPlannedOnADayMovesOnAndComesBack() {
        val task = obj("id" to "r", "text" to "Water", "done" to false, "due" to today, "repeat" to obj("every" to 1, "unit" to "day"), "doneCount" to 2, "lastDone" to "2026-12-22")
        val copy = forDay(task)
        assertEquals("r", copy.child("plannedRepeat")!!.id)
        val start = mapOf("inbox" to obj("items" to listOf(task)), d to emptyDay().with("tasks" to listOf(copy)))
        fun listed(x: Map<String, Doc>) = x.getValue("inbox").rows("items")[0]
        fun tick(x: Map<String, Doc>) = apply(x, d) { changeTask(it, "tasks", copy.id) { t -> toggleTask(t, today, false) } }
        val done = tick(start)
        assertEquals("2026-12-24", listed(done).str("due"))
        assertEquals(3, listed(done).int("doneCount"))
        val back = tick(done)
        assertEquals(today, listed(back).str("due"))
        assertEquals(2, listed(back).int("doneCount"))
        // another date chosen since then is kept
        val changed = done + ("inbox" to changeTask(done.getValue("inbox"), "items", "r") { it.with("due" to "2027-03-01") })
        assertEquals("2027-03-01", listed(tick(changed)).str("due"))
        assertNull(forDay(obj("id" to "x", "text" to "Once", "done" to false)).child("plannedRepeat"))
    }

    @Test fun aTaskPutOnADayKeepsWhatIsWrittenOnIt() {
        val task = obj("id" to "t", "text" to "Bank", "done" to false, "notes" to "Room 12", "tags" to listOf("a"), "priority" to 5, "spent" to 20, "someday" to true, "steps" to listOf(obj("id" to "s", "text" to "S", "done" to true)))
        val copy = forDay(task)
        assertEquals(listOf("Room 12", 5, 20, true, false), listOf(copy.str("notes"), copy.int("priority"), copy.int("spent"), copy.rows("steps").single().flag("done"), copy.flag("someday")))
    }

    @Test fun aGoalKeptAtTheCheckInGoesOnWhole() {
        val goal = todo("g", "year:2026" to "intention").with("ifThen" to "If Monday, then write", "checkpoints" to listOf(obj("date" to "2026-08-01")), "steps" to listOf(obj("id" to "o", "text" to "Open", "done" to false)))
        val kept = checkinGoals(listOf(goal), mapOf("g" to "keep"), mapOf("g" to "Next"), "2026-Q4").single()
        assertEquals(listOf("If Monday, then write", listOf("Open", "Next"), "year:2026"), listOf(kept.str("ifThen"), kept.rows("steps").map { it.str("text") }, kept.child("up")?.str("key")))
        assertNull(kept["checkpoints"])
        assertNull(checkinGoals(listOf(goal), mapOf("g" to "keep"), emptyMap(), "2027-Q1").single().child("up"))
    }

    @Test fun aRepeatingTaskGoesBackToTheListsWithoutASecondOne() {
        val own = obj("id" to "water", "text" to "Water", "done" to false, "due" to "2026-12-22", "repeat" to obj("every" to 3, "unit" to "day"), "doneCount" to 2)
        val copy = forDay(own).with("id" to "copy")
        val inbox = obj("items" to listOf(own))
        fun after(shaped: JsonObject, how: String?) = intoLists(inbox, copy, shaped, how, "2026-12-22").rows("items").single()
        assertEquals(own, receiveListed(inbox, copy, "2026-12-22").rows("items").single())
        assertEquals(true, after(copy, "someday").flag("someday"))
        assertEquals("2026-12-25" to 2, after(copy, "drop").let { it.str("due") to it.int("doneCount") })
        assertEquals("2026-12-30", after(copy.with("due" to "2026-12-30"), null).str("due"))
        val gone = settle(inbox, emptyList(), listOf(copy, obj("id" to "p", "text" to "P", "done" to false)), "2026-12-22", "now")
        assertEquals(listOf("2026-12-25") to listOf("p"), gone.rows("items").map { it.str("due") } to gone.rows("trash").map { it.child("item")!!.id })
        assertEquals(inbox, outOfLists(intoLists(inbox, copy, copy, "drop", "2026-12-22"), copy, own))
        assertEquals(listOf("copy"), intoLists(obj("items" to emptyList<Any>()), copy, copy, "list", "2026-12-22").rows("items").map { it.id })
    }

    @Test fun aGoalSettledAtTheCheckInIsNotOfferedAgain() {
        fun goal(id: String, vararg more: Pair<String, Any?>) = obj("id" to id, "text" to id, "done" to false, *more)
        val quarter = obj("goals" to listOf(goal("open"), goal("kept"), goal("off", "cancelled" to true), goal("gone")), "checkin" to obj("choices" to obj("kept" to "keep")), "carried" to obj("gone" to "2027-Q1"))
        assertEquals(listOf("open"), carriable(quarter).map { it.id })
    }

    @Test fun searchFindsTurkishNames() {
        assertTrue(holds("İngilizce çalış", "ing"))
        assertTrue(holds("Işık", "isik"))
        assertFalse(holds("Matematik", "ing"))
    }

    @Test fun studyLeavesOutTheTopicsBehindIt() {
        val exam = obj("id" to "x", "topics" to listOf("Limits (part 1)", "Series, sums", "Integrals"))
        fun day(label: String) = emptyDay().with("columns" to listOf(obj("from" to null, "closedAt" to null, "blocks" to listOf(newBlock(600, 660, label).with("examId" to "x")))))
        val days = listOf("2027-01-11" to day("Limits (part 1) (again)"), "2027-01-12" to day("Series, sums"), "2027-01-20" to day("Integrals"))
        assertEquals(listOf("Integrals"), topicsLeft(exam, "2027-01-13", 540, days))
        // studied in the morning of a day that was redrawn at noon; the sitting the redraw cut short is not
        val redrawn = emptyDay().with("columns" to listOf(obj("from" to null, "closedAt" to 720, "blocks" to listOf(newBlock(540, 600, "Integrals").with("examId" to "x"), newBlock(690, 750, "Series, sums").with("examId" to "x"))), obj("from" to 720, "closedAt" to null, "blocks" to emptyList<Any>())))
        assertEquals(listOf("Limits (part 1)", "Series, sums"), topicsLeft(exam, "2027-01-13", 540, listOf("2027-01-12" to redrawn)))
        assertEquals(listOf("Integrals" to 60, "Series, sums" to 30), report(listOf("2027-01-12" to redrawn), "2027-01-13", 540).rows.map { it.block.str("label") to it.minutes })
    }

    @Test fun aCalendarsAppointmentKeepsItsHourWhenTheRestIsPushed() {
        val day = emptyDay().with("columns" to listOf(obj("from" to null, "closedAt" to null, "blocks" to listOf(newBlock(540, 600, "Write"), newBlock(600, 660, "Dentist").with("source" to obj("uid" to "u")), newBlock(660, 720, "Mail")))))
        assertEquals(listOf("Dentist" to 600, "Write" to 660, "Mail" to 720), activeBlocks(revise(day, 555, "shift", 1080).day).map { it.str("label") to it.start })
    }

    @Test fun aTimerStartedLateMovesBackButNotIntoTheSessionBefore() {
        val now = millis("2027-01-13T10:00:00.000Z")!!
        fun day(vararg ended: String) = emptyDay().with("focus" to obj("active" to obj("phase" to "focus", "startedAt" to iso(now - 60_000), "plannedMin" to 25, "pausedLeft" to null), "sessions" to ended.map { obj("id" to it, "end" to it, "minutes" to 5) }))
        assertEquals(23, earlierBy(day(), now))
        assertEquals(11 * 60, secondsLeft(activeFocus(beganEarlier(day(), 13, now))!!, now))
        assertEquals(6, earlierBy(day("2027-01-13T09:53:00.000Z"), now))
        assertEquals(iso(now - 7 * 60_000), activeFocus(beganEarlier(day("2027-01-13T09:53:00.000Z"), 30, now))!!.str("startedAt"))
    }

    @Test fun aDayHasOneCopyOfAPlansItem() {
        val today = listOf(todo("d3", w to "p"))
        assertTrue(alreadyOn(today, todo("d2", w to "p")))
        assertFalse(alreadyOn(today, todo("d2", w to "p").with("text" to "Part two")))
        assertFalse(alreadyOn(listOf(todo("a")), todo("b")))
    }

    @Test fun whatIsLeftOpenGoesOnInItsOwnList() {
        val next = "week:2027-W01"
        val doc = obj("items" to listOf(todo("g").with("estimate" to 90), todo("x").with("done" to true)),
            "todos" to listOf(todo("t", m to "m1").with("steps" to listOf(obj("id" to "a", "text" to "A", "done" to true), obj("id" to "b", "text" to "B", "done" to false))), todo("z").with("cancelled" to true)))
        val left = leftOpen(w, doc)
        assertEquals(listOf("goals" to "g", "todos" to "t"), left.map { it.first to it.second.id })
        val plan = withItems(next, obj("items" to emptyList<Any>()), left.map { (list, it) -> list to carriedInto(it, listOf(m)) })
        assertEquals(90, plan.rows("items").single().int("estimate"))
        val t = plan.rows("todos").single()
        assertEquals(link(m, "m1"), t.child("up"))
        assertTrue(t.flag("same"))
        assertEquals(listOf("B"), t.rows("steps").map { it.str("text") })
        assertNotEquals("t", t.id)
        val away = carriedInto(left[1].second, listOf("month:2027-01"))
        assertNull(away.child("up"))
        assertFalse(away.flag("same"))
    }

    @Test fun aNoteOnWhereToGoOnReachesTheNextBlock() {
        fun block(id: String, at: Int, label: String) = obj("id" to id, "start" to at, "end" to at + 60, "label" to label, "kind" to "deep")
        val day = changeBlocks(emptyDay()) { listOf(block("a", 540, "Thesis"), block("b", 660, "thesis "), block("c", 780, "Mail")) }
        val noted = setResumeNote(day, "a", " chapter two ")
        val blocks = activeBlocks(noted)
        assertEquals(listOf("chapter two", "chapter two", null), blocks.map { findResumeNote(noted, it) })
        assertNull(findResumeNote(setResumeNote(noted, "a", " "), blocks[1]))
    }

    @Test fun aNewPlannerIsNotAskedToReviewItsWeek() {
        val sunday = "2026-12-27"
        assertTrue(reviewDue(obj(), 1, sunday))
        assertFalse(reviewDue(obj(), 1, "2026-12-26"))
        assertFalse(reviewDue(obj("setupAt" to "2026-12-25"), 1, sunday))
        assertTrue(reviewDue(obj("setupAt" to "2026-12-24"), 1, sunday))
        assertTrue(reviewDue(obj("reviewDay" to 5), 1, "2026-12-25"))
    }
}
