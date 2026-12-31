package sc.core

import org.junit.Assert.*
import org.junit.Test

class ImportTest {
    @Test fun timetablesAsLines() = assertEquals(
        listOf(Slot("Maths", listOf(0), 540, 630), Slot("Fizik", listOf(1, 3), 780, 870)),
        readTimetable("Mon 09:00-10:30 Maths\nSalı, Per 13.00 - 14.30 Fizik\nno hours here"),
    )

    @Test fun timetablesInTurkishCapitals() = assertEquals(
        listOf(Slot("Fizik", listOf(0, 1, 2, 3, 5), 540, 630)),
        readTimetable("PAZARTESİ, SALI, ÇARŞAMBA, Prş, Cts 09:00-10:30 Fizik"),
    )

    @Test fun timetablesAsTables() = assertEquals(
        listOf(Slot("Maths", listOf(0, 2), 540, 600), Slot("Art", listOf(1), 600, 660)),
        readTimetable("Hours\tMon\tTue\tWed\n09:00-10:00\tMaths\t\tMaths\n10:00-11:00\t\tArt\t"),
    )

    private val todoist = "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE\r\nsection,School,,,,\r\ntask,\"Essay, part 1\",\"two\r\nlines\",1,1,2027-01-20\r\ntask,Outline,,4,2,\r\nnote,Ask Ece,,,,\r\ntask,Milk,,4,1,every day\r\n"

    @Test fun todoist() {
        val f = readTasks(todoist, "todoist", "Uni.csv", false, "2027-01-13")
        val inbox = mergeTasks(emptyFor("inbox"), f)
        val (essay, milk) = inbox.rows("items")
        assertEquals("Uni", inbox.rows("lists").single().str("name"))
        assertEquals("Essay, part 1", essay.str("text"))
        assertEquals("two\nlines\nAsk Ece", essay.str("notes"))
        assertEquals("2027-01-20", essay.str("due"))
        assertEquals(listOf("School"), essay.strings("tags"))
        assertEquals("Outline", essay.rows("steps").single().str("text"))
        assertEquals("a date in words is read", "2027-01-13" to obj("every" to 1, "unit" to "day"), milk.str("due") to milk.child("repeat"))
        assertEquals("", milk.str("notes").orEmpty())
        assertEquals("the same file twice adds nothing", inbox, mergeTasks(inbox, f))
    }

    @Test fun ticktickSkipsWhatIsDone() {
        val text = "Date: 2027\n\"List Name\";\"Title\";\"Status\";\"Priority\";\"Due Date\";\"Timezone\"\nHome;Fix;0;5;2027-01-20T09:30:00+0000;Europe/Istanbul\nHome;Old;2;0;\n"
        val f = readTasks(text, "ticktick", "x.csv", false)
        assertEquals(1, f.skipped)
        val (list, t) = f.tasks.single()
        assertEquals("Home" to "12:30", list to t.str("dueTime"))
        assertThrows(IllegalArgumentException::class.java) { readTasks("a,b\n1,2", "ticktick", "x.csv", false) }
    }

    @Test fun ticktickDaysRepeatsAndReminders() {
        val text = "\"Title\",\"Status\",\"Start Date\",\"Due Date\",\"Reminder\",\"Repeat\",\"Timezone\",\"Is All Day\"\n" +
            "a,0,2026-11-28T21:00:00+0000,2026-11-30T21:00:00+0000,TRIGGER:-PT15M,\"RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,MO\",Europe/Istanbul,true\n" +
            "b,0,,2026-12-01T06:00:00+0000,TRIGGER:-P1DT2H0M0S,\"RRULE:FREQ=MONTHLY;BYDAY=1MO\",Europe/Istanbul,false\n"
        val (a, b) = readTasks(text, "ticktick", "x.csv", false).tasks.map { it.second }
        assertEquals(listOf("2026-12-01", null, "2026-11-29", null), listOf(a.str("due"), a.str("dueTime"), a.str("start"), a.int("remind")))
        assertEquals(obj("every" to 2, "unit" to "week", "days" to listOf(0, 2)), a.child("repeat"))
        assertEquals(listOf("2026-12-01", "09:00", 1560, null), listOf(b.str("due"), b.str("dueTime"), b.int("remind"), b.child("repeat")))
        assertEquals("a rule without words here stays to read", "RRULE:FREQ=MONTHLY;BYDAY=1MO", b.str("notes"))
    }

    @Test fun numbersWithTheirThousandsApart() {
        assertEquals(listOf(1250.0, 1250.0, 1250.5, 1250.5, 1234567.0, 0.5, 12.5), listOf("1.250", "1,250", "1.250,50", "1,250.50", "1.234.567", "0.500", "12,5").map(::parseAmount))
        assertEquals(listOf(null, null), listOf("1.25.0", "-1").map(::parseAmount))
        assertEquals(listOf(10000.0, 1.25, 1234.5, 7.5, 7.5, null), listOf("10.000", "1,250", "1.234,5", "7,5", "7.5", "x").map { typedNumber(it, '.') })
        assertEquals(listOf(10000.0, 1.25, 1234.5, 7.5), listOf("10,000", "1.250", "1,234.5", "7,5").map { typedNumber(it, ',') })
    }

    @Test fun theFirstListAndTheStepsComeBack() {
        val tasks = listOf(obj("id" to "1", "text" to "Shop", "done" to false, "notes" to "Two shops", "steps" to listOf(obj("id" to "a", "text" to "Milk", "done" to true), obj("id" to "b", "text" to "Bread", "done" to false))))
        val file = readTasks(tasksCsv(tasks, "Gelen kutusu"), "ticktick", "x.csv", false)
        val t = mergeTasks(emptyFor("inbox"), file).also { assertEquals(0, it.rows("lists").size) }.rows("items").single()
        assertEquals(null, t.str("list"))
        assertEquals("Two shops", t.str("notes"))
        assertEquals(listOf("Milk" to true, "Bread" to false), t.rows("steps").map { it.str("text") to it.flag("done") })
        val named = obj("items" to emptyList<Any>(), "lists" to listOf(obj("id" to "mine", "name" to "Gelen kutusu")))
        assertEquals("mine", mergeTasks(named, file).rows("items").single().str("list"))
    }

    @Test fun aListComesBackAsItWasWritten() {
        val tasks = listOf(
            obj("id" to "1", "text" to "Gym", "done" to false, "due" to "2026-12-29", "dueTime" to "18:30", "remind" to 90, "start" to "2026-12-28", "repeat" to obj("every" to 2, "unit" to "week", "days" to listOf(1, 3), "until" to "2027-03-01")),
            obj("id" to "2", "text" to "Rent", "done" to false, "due" to "2027-01-31", "repeat" to obj("every" to 1, "unit" to "month", "monthDay" to 31, "count" to 4)),
            obj("id" to "3", "text" to "Call", "done" to false, "due" to "2026-12-30", "dueTime" to "09:00", "remind" to 0, "priority" to 1),
            obj("id" to "4", "text" to "Prepare", "done" to false, "start" to "2027-03-01", "repeat" to obj("every" to 2, "unit" to "day")),
            obj("id" to "5", "text" to "Trip", "done" to false, "cancelled" to true, "due" to "2027-01-01", "dueTime" to "09:00", "remind" to 15),
        )
        val back = readTasks(tasksCsv(tasks, "Home"), "ticktick", "x.csv", false).tasks.map { it.second }
        assertEquals(tasks.size, back.size)
        for ((a, b) in tasks.zip(back)) for (k in listOf("text", "cancelled", "due", "dueTime", "remind", "start", "repeat", "priority")) assertEquals("${a.str("text")} $k", a[k], b[k])
    }
}
