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
        val f = readTasks(todoist, "todoist", "Uni.csv", false)
        val inbox = mergeTasks(emptyFor("inbox"), f)
        val (essay, milk) = inbox.rows("items")
        assertEquals("Uni", inbox.rows("lists").single().str("name"))
        assertEquals("Essay, part 1", essay.str("text"))
        assertEquals("two\nlines\nAsk Ece", essay.str("notes"))
        assertEquals("2027-01-20", essay.str("due"))
        assertEquals(listOf("School"), essay.strings("tags"))
        assertEquals("Outline", essay.rows("steps").single().str("text"))
        assertEquals("a date in words is kept as a note", "every day", milk.str("notes"))
        assertEquals("the same file twice adds nothing", inbox, mergeTasks(inbox, f))
    }

    @Test fun ticktickSkipsWhatIsDone() {
        val text = "Date: 2027\n\"List Name\";\"Title\";\"Status\";\"Priority\";\"Due Date\"\nHome;Fix;0;5;2027-01-20T09:30:00+0000\nHome;Old;2;0;\n"
        val f = readTasks(text, "ticktick", "x.csv", false)
        assertEquals(1, f.skipped)
        val (list, t) = f.tasks.single()
        assertEquals("Home" to "09:30", list to t.str("dueTime"))
        assertThrows(IllegalArgumentException::class.java) { readTasks("a,b\n1,2", "ticktick", "x.csv", false) }
    }
}
