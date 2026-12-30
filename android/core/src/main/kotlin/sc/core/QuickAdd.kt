package sc.core

import kotlinx.serialization.json.JsonObject
import java.util.Locale

// The task line, read as the web client reads it (client/src/lib/taskQuickAdd.ts): "Rapor yarın 14:30 ~45dk #iş !1 @ofis".
// Android's regex engine and the JVM's disagree on inline flags and on \s, \d for Unicode, so the patterns avoid them.

private const val WS = "[\\s\\u00a0]"
private const val START = "(?:^|$WS)"
private const val END = "(?=$WS|$)"
private const val QUOTES = "\"“”"
private val TR = Locale.forLanguageTag("tr")
private fun fold(s: String) = s.lowercase(TR)

private val WEEKDAYS = listOf(
    listOf("pazartesi", "monday"), listOf("salı", "tuesday"), listOf("çarşamba", "wednesday"), listOf("perşembe", "thursday"),
    listOf("cuma", "friday"), listOf("cumartesi", "saturday"), listOf("pazar", "sunday"),
)
private val LIST = Regex("$START#(?:\"([^\"\\r\\n]+)\"|“([^”\\r\\n]+)”|([^\\s#@$QUOTES]+))$END")
private val OPEN_LIST = Regex("$START(#(?:\"([^\"\\n]*)|“([^”\\n]*)|([^\\s#@$QUOTES]*)))$")
private val TAG = Regex("$START@([^\\s#@]+)")
private val PRIORITY = Regex("$START!([159])$END")
private val ESTIMATE = Regex("$START~(?:([0-9]{1,2})$WS*(?:h|sa)(?:$WS*([0-9]{1,2})$WS*(?:m|dk))?|([0-9]{1,4})$WS*(?:m|dk))$END", RegexOption.IGNORE_CASE)
private val SPACES = Regex("$WS+")

private fun timed(source: String, bareHour: Boolean = false): Regex {
    // "tomorrow 9" is shorthand, but "every day 3 pages" should keep its quantity
    val prefix = if (bareHour) "(?:(?:at|saat)$WS+)?" else "(?:(?:at|saat)$WS+|(?=[0-9]{1,2}(?::|$WS*(?:am|pm))))"
    return Regex("$START$source(?:$WS+$prefix([0-9]{1,2})(?::([0-5][0-9]))?(?:$WS*(am|pm))?)?$END", RegexOption.IGNORE_CASE)
}
private val EVERY_N_TR = timed("([0-9]{1,3})$WS+(günde|haftada|ayda)$WS+(?:bir|1)")
private val EVERY_N = timed("(?:her|every)$WS+([0-9]{1,3})$WS+(\\p{L}+)")
private val EVERY = timed("(?:her|every)$WS+(\\p{L}+)")
private val DATE = timed("(bugün|yarın|today|tomorrow|[0-9]{4}-[0-9]{2}-[0-9]{2})", bareHour = true)

private fun MatchResult.at(i: Int): String? = groups[i]?.value
private fun listName(m: MatchResult) = (m.at(1) ?: m.at(2) ?: m.at(3)).orEmpty().trim()

private fun findList(name: String, lists: List<JsonObject>): JsonObject? =
    lists.find { it.str("name") == name }
        ?: lists.find { fold(it.str("name").orEmpty()) == fold(name) }
        ?: lists.find { it.str("name").orEmpty().lowercase(Locale.ROOT) == name.lowercase(Locale.ROOT) }

private val SPOKEN_TIME = Regex("(?<![0-9.])([01]?[0-9]|2[0-3])\\.([0-5][0-9])(?![0-9.])")
/** A dictated line as one would type it: the recognizer writes half past two as "14.30". */
fun spokenLine(words: String): String = words.trim().replace(SPOKEN_TIME, "$1:$2")

/** Fields read from the line; `text` is what remains as the title. What is not understood stays in it. */
fun parseTask(input: String, lists: List<JsonObject>, base: String, smart: Boolean = true): JsonObject {
    val plain = obj("text" to input.trim())
    if (!smart) return plain
    val out = LinkedHashMap<String, Any?>()
    var text = input.trim()
    fun take(re: Regex, apply: (MatchResult) -> Boolean) {
        text = re.replace(text) { m -> if (apply(m)) " " else m.value }
    }

    take(LIST) { m ->
        val name = listName(m)
        if (name.isNotEmpty()) findList(name, lists)?.let { out["list"] = it.id }
        name.isNotEmpty()
    }
    val tags = LinkedHashSet<String>()
    take(TAG) { tags.add(it.at(1)!!); true }
    if (tags.isNotEmpty()) out["tags"] = tags.toList()
    take(PRIORITY) { out["priority"] = it.at(1)!!.toInt(); true }
    take(ESTIMATE) { m ->
        val extra = m.at(2)?.toInt() ?: 0
        val minutes = m.at(3)?.toInt() ?: (m.at(1)!!.toInt() * 60 + extra)
        val ok = out["estimate"] == null && extra < 60 && minutes in 1..1440
        if (ok) out["estimate"] = minutes
        ok
    }

    // a clock counts only as part of a recognised date or repeat; it is the pattern's last three groups
    fun takeTimed(re: Regex, apply: (MatchResult) -> Boolean) = take(re) { m ->
        val n = m.groups.size
        val hour = m.at(n - 3)?.toInt()
        val period = m.at(n - 1)?.lowercase(Locale.ROOT)
        if (hour != null && (if (period != null) hour !in 1..12 else hour > 23)) return@take false
        if (!apply(m)) return@take false
        if (hour != null) {
            val h = if (period != null) hour % 12 + (if (period == "pm") 12 else 0) else hour
            out["dueTime"] = "%02d:%s".format(Locale.ROOT, h, m.at(n - 2) ?: "00")
        }
        true
    }
    fun interval(m: MatchResult): Boolean {
        val unit = when (fold(m.at(2)!!)) {
            "gün", "günde", "day", "days" -> "day"
            "hafta", "haftada", "week", "weeks" -> "week"
            "ay", "ayda", "month", "months" -> "month"
            else -> null
        }
        val every = m.at(1)!!.toInt()
        if (unit == null || every !in 1..365) return false
        out["repeat"] = obj("every" to every, "unit" to unit)
        out.putIfAbsent("due", base)
        return true
    }
    takeTimed(EVERY_N_TR, ::interval)
    takeTimed(EVERY_N, ::interval)
    takeTimed(EVERY) { m ->
        val word = fold(m.at(1)!!)
        val day = WEEKDAYS.indexOfFirst { word in it }
        val unit = when (word) {
            "gün", "day" -> "day"
            "hafta", "week" -> "week"
            "ay", "month" -> "month"
            else -> null
        }
        if (day < 0 && unit == null) return@takeTimed false
        out["repeat"] = if (day >= 0) obj("every" to 1, "unit" to "week", "days" to listOf(day)) else obj("every" to 1, "unit" to unit)
        out["due"] = if (day >= 0) addDays(base, Math.floorMod(day - weekdayOf(base), 7)) else base
        true
    }
    takeTimed(DATE) { m ->
        val word = fold(m.at(1)!!)
        if (word[0].isDigit() && runCatching { word.date() }.isFailure) return@takeTimed false
        out["due"] = if (word == "yarın" || word == "tomorrow") addDays(base, 1) else if (word[0].isDigit()) word else base
        true
    }
    // a weekly rule counts from one of its own weekdays: a date beside it moves on to the next such day
    val days = (out["repeat"] as? JsonObject)?.ints("days").orEmpty()
    val due = out["due"] as String?
    if (due != null && days.isNotEmpty()) out["due"] = (0..6).map { addDays(due, it) }.first { weekdayOf(it) in days }
    val title = text.replace(SPACES, " ").trim()
    // never turn a metadata-only entry into an unnamed task
    return if (title.isEmpty()) plain else obj("text" to title).patch(out)
}

/** Names after # that are no list: said in the preview, never saved. */
fun unknownLists(input: String, lists: List<JsonObject>): List<String> =
    LIST.findAll(input).map(::listName).filter { it.isNotEmpty() && findList(it, lists) == null }.distinct().toList()

/** Lists that finish the name being typed after #, as (name, whole line with it filled in). */
fun listCompletions(text: String, lists: List<JsonObject>): List<Pair<String, String>> {
    val m = OPEN_LIST.find(text) ?: return emptyList()
    val prefix = m.at(2) ?: m.at(3) ?: m.at(4).orEmpty()
    val typed = m.at(1)!!
    return lists.mapNotNull { list ->
        val name = list.str("name").orEmpty()
        val starts = fold(name).startsWith(fold(prefix)) || name.lowercase(Locale.ROOT).startsWith(prefix.lowercase(Locale.ROOT))
        val token = if (name.none { it.isWhitespace() || it in "#@$QUOTES" }) name else if ('"' !in name) "\"$name\"" else "“$name”"
        if (!starts || typed == "#$token" || '"' in name && '”' in name) null else name to text.dropLast(typed.length) + "#$token "
    }.take(5)
}
