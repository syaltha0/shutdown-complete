package sc.core

import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.ChronoUnit
import java.time.temporal.IsoFields

// Names of weeks (2026-W43), months (2026-10) and quarters (2026-Q4), as in client/src/lib/dates.ts. A week keeps the
// name of the ISO week its Monday lies in, whatever weekday it is shown from: `start` is 1 (Monday), 0 (Sunday) or 6.

fun weekOf(d: String, start: Int = 1): String {
    if (start == 1) return weekId(d)
    val sunday0 = d.date().dayOfWeek.value % 7
    return weekId(addDays(d, -Math.floorMod(sunday0 - start, 7) + Math.floorMod(1 - start, 7)))
}

private fun mondayOf(week: String): LocalDate = LocalDate.of(week.take(4).toInt(), 1, 4)
    .with(IsoFields.WEEK_OF_WEEK_BASED_YEAR, week.takeLast(2).toLong()).let { it.minusDays((it.dayOfWeek.value - 1).toLong()) }

fun weekStart(week: String, start: Int = 1): String = mondayOf(week).minusDays(Math.floorMod(1 - start, 7).toLong()).toString()
fun weekDays(week: String, start: Int = 1): List<String> = weekStart(week, start).let { s -> (0..6).map { addDays(s, it) } }
fun weekNumber(week: String): Int = week.takeLast(2).toInt()
fun addWeeks(week: String, n: Int): String = weekId(addDays(weekStart(week), 7 * n))

fun monthOf(d: String): String = d.take(7)
fun addMonths(month: String, n: Int): String = YearMonth.parse(month).plusMonths(n.toLong()).toString()
fun monthDays(month: String): List<String> = YearMonth.parse(month).let { m -> (1..m.lengthOfMonth()).map { m.atDay(it).toString() } }
/** The weeks that touch the month, as they are shown. */
fun monthWeeks(month: String, start: Int = 1): List<String> {
    val days = monthDays(month)
    return generateSequence(weekOf(days.first(), start)) { addWeeks(it, 1) }.takeWhile { weekStart(it, start) <= days.last() }.toList()
}

fun quarterOf(d: String): String = "${d.take(4)}-Q${(d.substring(5, 7).toInt() - 1) / 3 + 1}"
fun quarterMonths(q: String): List<String> = ((q.takeLast(1).toInt() - 1) * 3).let { m -> (1..3).map { "%s-%02d".format(java.util.Locale.ROOT, q.take(4), m + it) } }
fun quarterRange(q: String): Pair<String, String> = quarterMonths(q).let { monthDays(it.first()).first() to monthDays(it.last()).last() }
fun addQuarters(q: String, n: Int): String {
    val i = q.take(4).toInt() * 4 + q.takeLast(1).toInt() - 1 + n
    return "${Math.floorDiv(i, 4)}-Q${Math.floorMod(i, 4) + 1}"
}
/** The weeks whose Thursday falls in the quarter: a week belongs to one quarter. */
fun quarterWeeks(q: String): List<String> {
    val (from, to) = quarterRange(q)
    val first = weekId(from).let { if (addDays(weekStart(it), 3) < from) addWeeks(it, 1) else it }
    return generateSequence(first) { addWeeks(it, 1) }.takeWhile { addDays(weekStart(it), 3) <= to }.toList()
}

/** A quarter's own weeks, and before and after them the ones it shares with its neighbours. */
fun shownQuarterWeeks(q: String, start: Int = 1): List<String> = quarterRange(q).let { (from, to) -> (listOf(weekOf(from, start)) + quarterWeeks(q) + weekOf(to, start)).distinct() }

fun yearDays(year: String): List<String> = LocalDate.of(year.toInt(), 1, 1).let { d -> (0 until d.lengthOfYear()).map { d.plusDays(it.toLong()).toString() } }
fun weeksBetween(a: String, b: String): Int = (ChronoUnit.DAYS.between(a.date(), b.date()) / 7).toInt()
