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

    @Test fun draftedSchedule() = cases("drafts", 100).forEachIndexed { i, c ->
        val d = draftSchedule(today, c.rows("blocks").filter { it.end > c.int("from")!! }, c.rows("events").map { it.span }, c.rows("tasks").map { it to "inbox" }, c.rows("tasks"), c.int("from")!!, maxOf(c.int("from")!!, c.int("until")!!), c.strings("split").toSet(), c.int("reserve")!!, c.int("buffer")!!)
        check("draft $i", c["placed"], json(d.placed.map { listOf(it.child("task")!!.id, it.start, it.end, it.str("kind")) }))
        check("draft $i out", c["out"], JsonObject(d.out.associate { (t, why) -> t.id to json(listOf(why, d.longest[t.id], d.splits[t.id])) }))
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

    @Test fun habitStatistics() = cases("stats", 30).forEach { c ->
        val h = c.child("habit")!!
        val docs = c.child("docs")!!
        val dates = c.strings("dates")
        val s = habitStats(h, dates, today) { docs.child(it) }
        check("$h", c["value"], obj("done" to s.done, "total" to s.total, "streak" to s.streak))
        assertEquals("$h longest", c.int("longest"), habitLongest(h, dates, today) { docs.child(it) })
        assertEquals("$h chain", c.strings("chain"), habitChain(h, dates, today) { docs.child(it) }.map { it.name.lowercase() })
    }

    @Test fun calendar() = cases("calendar", 80).forEach { c ->
        val date = c.str("date")!!
        val start = c.int("start")!!
        val week = weekOf(date, start)
        val quarter = quarterOf(date)
        check("$date $start", JsonObject(c - "date" - "start"), obj("week" to week, "days" to weekDays(week, start), "next" to addWeeks(week, 3), "month" to monthDays(monthOf(date)).size, "later" to addMonths(monthOf(date), -14),
            "quarter" to quarter, "range" to quarterRange(quarter).toList(), "weeks" to quarterWeeks(quarter), "after" to addQuarters(quarter, 5)))
    }

    @Test fun quarters() = cases("quarters", 80).forEachIndexed { i, c ->
        val id = c.str("id")!!
        val start = c.int("start")!!
        val now = c.str("today")!!
        val doc = c.child("doc")!!
        val docs = c.child("docs")!!.map { (k, d) -> k to d.jsonObject }
        val shown = shownQuarterWeeks(id, start)
        check("quarter $i $id $now $start", c["value"], obj("shown" to shown, "due" to (quarterDue(id, doc, now) ?: JsonNull), "unsettled" to unsettled(doc).map { it.id },
            "marks" to marksIn(weekStart(shown.first(), start), addDays(weekStart(shown.last(), start), 6), c.child("settings")!!, docs.filter { it.first.startsWith("month:") }.map { it.second }, "Off").map { listOf(it.from, it.to, it.text) },
            "goals" to doc.rows("goals").map { g ->
                val w = goalWork("quarter:$id", g.id, docs, start)
                obj("linked" to w.linked.size, "months" to w.months.map { it.second.id }, "weeks" to JsonObject(w.weeks.mapValues { (_, l) -> json(l.map { it.second.id }) }),
                    "gap" to (goalGap(g.flag("done"), w, quarterWeeks(id), weekOf(now, start))?.let { listOf(it.first.name.lowercase(), it.second) } ?: JsonNull))
            }))
    }

    @Test fun reviewedGoals() {
        val was = obj("goals" to listOf("a", "b", "c").map { obj("id" to it, "text" to it, "done" to false) }, "nextReview" to "2027-02-15")
        val choices = mapOf("a" to "drop", "b" to "change", "c" to "change")
        val texts = mapOf("b" to " B2 ", "c" to " ")
        val done = reviewGoals(was, choices, texts, "2027-02-16")
        assertEquals(listOf("B2", "c"), done.rows("goals").map { it.str("text") })
        assertEquals("2027-02-16", done.str("reviewed"))
        assertEquals(null, done.str("nextReview"))
        check("undo", was, undoReview(done, was, choices, texts))
    }

    @Test fun repeatsAhead() = cases("ahead", 60).forEach { c ->
        val p = repeatPreview(c.child("rule")!!, c.str("after")!!, c.rows("exceptions"))
        check("${c["rule"]} ${c["after"]}", c["value"], obj("dates" to p.dates, "skipped" to p.skipped?.let { obj("date" to it.first, "label" to it.second) }))
    }

    @Test fun longStretches() = cases("runs", 50).forEach { c -> check(c["blocks"], c["value"], json(longRuns(c.rows("blocks"), 120).map { listOf(it.start, it.end) })) }

    @Test fun plansAndReality() = cases("plans", 30).forEach { c ->
        val i = insights(c.rows("docs"))
        fun half(p: Pair<Int, Int>) = obj("kept" to p.first, "total" to p.second)
        check(c["docs"], c.child("value")!!.let { if (it.ints("breakWindow").isEmpty()) it.with("breakWindow" to null) else it }, obj("days" to i.days, "revised" to i.revised, "breakWindow" to i.breaks?.toList(), "overruns" to i.overruns.map { listOf(it.key, it.name, it.count) }, "morning" to half(i.morning), "afternoon" to half(i.afternoon), "deep" to obj("planned" to i.deepPlanned, "done" to i.deepDone)))
        check(c["docs"], c["suggested"], json(listOf("Essay", "Mail", "Thesis").map { i.estimateFor(newBlock(600, 660, it))?.second }))
    }

    @Test fun bills() {
        val b = v.child("bills")!!
        val items = b.rows("items")
        b.rows("due").forEach { c -> check(c["from"], c["value"], json(dueIn(items, c.str("from")!!, c.str("to")!!).map { listOf(it.bill.id, it.date, it.paid(today)) })) }
        check("preview", b["preview"], json(items.map { billPreview(it, today) }))
        items.forEachIndexed { i, x -> assertEquals(b["monthly"]!!.jsonArray[i].jsonPrimitive.double, monthlyAmount(x), 1e-9) }
    }

    @Test fun grades() {
        val g = v.child("grades")!!
        val courses = g.rows("courses")
        assertEquals(g.num("overall")!!, overallGrade(courses)!!, 1e-9)
        courses.zip(g.rows("needed")).forEach { (c, want) ->
            val t = GradeTotals(c.rows("parts"))
            assertEquals("$c", want.num("average") ?: -1.0, t.average ?: -1.0, 1e-9)
            assertEquals("$c", want.num("projected") ?: -1.0, t.projected(70.0) ?: -1.0, 1e-9)
            val (status, score) = t.needed(75.0, 100.0)
            assertEquals("$c", want.str("status"), status)
            assertEquals("$c", want.num("score") ?: 0.0, score, 1e-9)
        }
    }
}
