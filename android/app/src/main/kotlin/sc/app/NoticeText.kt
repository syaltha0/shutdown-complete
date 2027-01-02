package sc.app

import kotlinx.serialization.json.JsonObject
import sc.core.*

private val whitespace = Regex("[\\s\\p{Z}]+")

/** Keep pasted line breaks out of the title and reserve space for every row. */
internal fun String.noticeLine(limit: Int = 160): String {
    val text = trim().replace(whitespace, " ")
    if (text.codePointCount(0, text.length) <= limit) return text
    return text.substring(0, text.offsetByCodePoints(0, limit - 1)).trimEnd() + "…"
}

internal fun noticeRows(rows: List<String>, more: (Int) -> String): List<String> {
    val visible = rows.take(5).map { it.noticeLine(48) }
    return if (rows.size <= visible.size) visible else visible + more(rows.size - visible.size)
}

/** A limit is not a goal to fill. Keep the exact quantities beside the bar. */
internal fun habitProgress(habit: JsonObject, day: Doc, date: String): Int? {
    if (habit.str("kind") != "number" || habit.str("direction") == "avoid") return null
    val goal = habitTarget(habit, date)?.takeIf { it > 0 } ?: return null
    val value = day.child("metrics")?.num(habit.id) ?: 0.0
    return (value / goal * 100).toInt().coerceIn(0, 100)
}
