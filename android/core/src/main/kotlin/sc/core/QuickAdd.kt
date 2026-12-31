package sc.core

import kotlinx.serialization.json.JsonObject
import java.text.Normalizer
import java.time.LocalDate
import java.util.Locale

// The task line, read as the web client reads it (client/src/lib/taskQuickAdd.ts): "Rapor yarın 14:30 ~45dk #iş !1 @ofis".
// Android's regex engine and the JVM's disagree on inline flags and on \s, \d for Unicode, so the patterns avoid them.

private const val WS = "[\\s\\u00a0]"
private const val START = "(?:^|$WS)"
private const val END = "(?=$WS|$)"
private const val QUOTES = "\"“”"
private val TR = Locale.forLanguageTag("tr")
private fun fold(s: String) = s.lowercase(TR)

// as `plain` leaves them: lower case, no marks
private val WEEKDAYS = listOf(
    listOf("pazartesi", "monday"), listOf("sali", "tuesday"), listOf("carsamba", "wednesday"), listOf("persembe", "thursday"),
    listOf("cuma", "friday"), listOf("cumartesi", "saturday"), listOf("pazar", "sunday"),
)
private val MONTHS = listOf(
    listOf("ocak", "oca", "january", "jan"), listOf("subat", "sub", "february", "feb"), listOf("mart", "mar", "march"), listOf("nisan", "nis", "april", "apr"),
    listOf("mayis", "may"), listOf("haziran", "haz", "june", "jun"), listOf("temmuz", "tem", "july", "jul"), listOf("agustos", "agu", "august", "aug"),
    listOf("eylul", "eyl", "september", "sept", "sep"), listOf("ekim", "eki", "october", "oct"), listOf("kasim", "kas", "november", "nov"), listOf("aralik", "ara", "december", "dec"),
)
private val MARKS = Regex("\\p{Mn}+")
private fun plain(s: String) = Normalizer.normalize(fold(s).replace('ı', 'i'), Normalizer.Form.NFD).replace(MARKS, "")
private val TO = Regex("y?[ea]$")

/** The place of a name, also as Turkish says "to" it: "cumaya kadar", "5 ocağa". */
private fun named(names: List<List<String>>, word: String): Int {
    val w = plain(word)
    // "2 şube" is two branches, not "şub"
    return names.indexOfFirst { w in it }.takeIf { it >= 0 } ?: w.replace(TO, "").let { if (it.endsWith("g")) it.dropLast(1) + "k" else it }.let { s -> if (s.length > 3) names.indexOfFirst { s in it } else -1 }
}
private fun realDay(y: Int, m: Int, d: Int): String? = if (y in 1900..2199) runCatching { LocalDate.of(y, m, d).toString() }.getOrNull() else null
/** A day of a month written without its year is the next one to come (a leap day may take a few years). */
private fun comingDay(base: String, m: Int, d: Int): String? = base.take(4).toInt().let { y -> (y..y + 8).firstNotNullOfOrNull { realDay(it, m, d)?.takeIf { day -> day >= base } } }

private val LIST = Regex("$START#(?:\"([^\"\\r\\n]+)\"|“([^”\\r\\n]+)”|([^\\s#@$QUOTES]+))$END")
private val OPEN_LIST = Regex("$START(#(?:\"([^\"\\n]*)|“([^”\\n]*)|([^\\s#@$QUOTES]*)))$")
private val TAG = Regex("$START@([^\\s#@]+)")
private val PRIORITY = Regex("$START!([159])$END")
private val ESTIMATE = Regex("$START~(?:([0-9]{1,2})$WS*(?:h|sa)(?:$WS*([0-9]{1,2})$WS*(?:m|dk))?|([0-9]{1,4})$WS*(?:m|dk))$END", RegexOption.IGNORE_CASE)
private val SPACES = Regex("$WS+")

private fun timed(source: String, bareHour: Boolean = false, last: Boolean = false): Regex {
    // "tomorrow 9" is shorthand, but "every day 3 pages" should keep its quantity
    val prefix = if (bareHour) "(?:(?:at|saat)$WS+)?" else "(?:(?:at|saat)$WS+|(?=[0-9]{1,2}(?::|$WS*(?:am|pm))|[0-9]{2}\\.[0-5][0-9]$END))"
    return Regex("$START$source(?:$WS+$prefix([0-9]{1,2})(?:[:.]([0-5][0-9]))?(?:$WS*(am|pm))?)?" + if (last) "$WS*$" else END, RegexOption.IGNORE_CASE)
}
private val EVERY_N_TR = timed("([0-9]{1,3})$WS+(günde|haftada|ayda|yılda|senede)$WS+(?:bir|1)")
private val EVERY_N = timed("(?:her|every)$WS+([0-9]{1,3})$WS+(\\p{L}+)")
private const val AND = "(?:$WS*,$WS*|$WS+(?:ve|and|&)$WS+)"
private val EVERY_DAYS = timed("(?:her|every)$WS+(\\p{L}+(?:$AND\\p{L}+)+)")
private val EVERY_PART = timed("(?:(?:her|every)$WS+(weekday|weekend|hafta$WS+(?:içi|sonu))|(hafta$WS+(?:içi|sonu))$WS+her$WS+gün)")
private val AND_WORDS = Regex(AND, RegexOption.IGNORE_CASE)
private val EVERY_MONTH_DAY = timed("(?:her$WS+ayın$WS+([0-9]{1,2})(?:['’]s?[ıiuü](?:nd[ae])?|\\.?$WS+günü)?|every$WS+month$WS+on$WS+(?:the$WS+)?([0-9]{1,2})(?:st|nd|rd|th)?)")
private val EVERY = timed("(?:her|every)$WS+(?!month$WS+on$WS+(?:the$WS+)?[0-9])(\\p{L}+)")
private val DATE = timed("(?:(?:by|due)$WS+)?(bugün|yarına$WS+kadar|yarına|yarın|today|tomorrow|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\\.[0-9]{1,2}\\.[0-9]{4})", bareHour = true)
// A weekday, a day of a month or a number of days is as often a word of the title ("Cuma namazı", "29 Ekim yazısı"):
// it is the date only where the entry ends.
private const val ON = "(?:(?:on|by|due)$WS+)?"
private val IN_DAYS = timed("in$WS+([0-9]{1,3})$WS+(days?|weeks?|months?)", bareHour = true, last = true)
private val DAYS_ON = timed("([0-9]{1,3})$WS+(gün|hafta|ay)$WS+(?:sonra|içinde)", bareHour = true, last = true)
private val DAY_MONTH = timed("$ON([0-9]{1,2})\\.?$WS+(\\p{L}+)(?:['’][ea])?(?:$WS+([0-9]{4}))?(?:$WS+(?:günü|kadar))?", bareHour = true, last = true)
private val MONTH_DAY = timed("$ON(\\p{L}+)\\.?$WS+([0-9]{1,2})(?:,?$WS+([0-9]{4}))?", bareHour = true, last = true)
private val WEEKDAY = timed("$ON(?:(next|this|gelecek|önümüzdeki|bu|haftaya)$WS+)?(\\p{L}+)(?:$WS+(?:günü|kadar))?", bareHour = true, last = true)
private val WEEK_ON = timed("(?:haftaya|next$WS+week)", bareHour = true, last = true)

private fun MatchResult.at(i: Int): String? = groups[i]?.value
private fun listName(m: MatchResult) = (m.at(1) ?: m.at(2) ?: m.at(3)).orEmpty().trim()

private fun findList(name: String, lists: List<JsonObject>): JsonObject? =
    lists.find { it.str("name") == name }
        ?: lists.find { fold(it.str("name").orEmpty()) == fold(name) }
        ?: lists.find { it.str("name").orEmpty().lowercase(Locale.ROOT) == name.lowercase(Locale.ROOT) }

private val SPOKEN_TIME = Regex("(?<![0-9.])([01]?[0-9]|2[0-3])\\.([0-5][0-9])(?![0-9.])")
/** A dictated line as one would type it: the recognizer writes half past two as "14.30". */
fun spokenLine(words: String): String = words.trim().replace(SPOKEN_TIME, "$1:$2")

/** Fields read from the line; `text` is what remains as the title. What is not understood stays in it, and so do the words
 *  of a date where there is no place for one (`dates` false: a task written straight onto a day). */
fun parseTask(input: String, lists: List<JsonObject>, base: String, smart: Boolean = true, dates: Boolean = true): JsonObject {
    val asTyped = obj("text" to input.trim())
    if (!smart) return asTyped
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
    fun takeTimed(re: Regex, apply: (MatchResult) -> Boolean) = if (!dates) Unit else take(re) { m ->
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
            "yıl", "yılda", "sene", "senede", "year", "years" -> "year"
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
    // several weekdays: "her salı ve perşembe", "every monday, friday", "her hafta içi", "hafta içi her gün", "every weekend"
    fun onDays(days: List<Int>): Boolean {
        if (out["repeat"] != null || days.any { it < 0 }) return false
        out["repeat"] = obj("every" to 1, "unit" to "week", "days" to days.distinct().sorted())
        out["due"] = base
        return true
    }
    takeTimed(EVERY_DAYS) { m -> onDays(m.at(1)!!.split(AND_WORDS).map { w -> WEEKDAYS.indexOfFirst { plain(w) in it } }) }
    takeTimed(EVERY_PART) { m -> onDays(if (plain((m.at(1) ?: m.at(2))!!).let { it.endsWith("end") || it.endsWith("sonu") }) listOf(5, 6) else listOf(0, 1, 2, 3, 4)) }
    takeTimed(EVERY_MONTH_DAY) { m ->
        val day = (m.at(1) ?: m.at(2)!!).toInt()
        if (out["repeat"] != null || day !in 1..31) return@takeTimed false
        out["repeat"] = obj("unit" to "month", "every" to 1, "monthDay" to day)
        out["due"] = base
        true
    }
    takeTimed(EVERY) { m ->
        val word = fold(m.at(1)!!)
        val day = WEEKDAYS.indexOfFirst { plain(word) in it }
        val unit = when (word) {
            "gün", "day" -> "day"
            "hafta", "week" -> "week"
            "ay", "month" -> "month"
            "yıl", "sene", "year" -> "year"
            else -> null
        }
        if (day < 0 && unit == null) return@takeTimed false
        out["repeat"] = if (day >= 0) obj("every" to 1, "unit" to "week", "days" to listOf(day)) else obj("every" to 1, "unit" to unit)
        out["due"] = if (day >= 0) addDays(base, Math.floorMod(day - weekdayOf(base), 7)) else base
        true
    }
    var dated = false
    takeTimed(DATE) { m ->
        val word = fold(m.at(1)!!)
        val due = when {
            word.startsWith("yarın") || word == "tomorrow" -> addDays(base, 1)
            !word[0].isDigit() -> base
            else -> (if ('-' in word) word.split('-') else word.split('.').reversed()).map { it.toInt() }.let { (y, month, d) -> realDay(y, month, d) }
        } ?: return@takeTimed false
        out["due"] = due
        dated = true
        true
    }
    fun ending(re: Regex, read: (MatchResult) -> String?) {
        if (!dated) takeTimed(re) { m -> read(m)?.let { out["due"] = it; dated = true } != null }
    }
    fun distance(m: MatchResult): String? = m.at(1)!!.toInt().takeIf { it in 1..365 }?.let { n ->
        when (plain(m.at(2)!!)[0]) { 'd', 'g' -> addDays(base, n); 'w', 'h' -> addDays(base, 7 * n); else -> addMonthsTo(base, n) }
    }
    fun written(name: String, day: String, year: String?): String? {
        // "5 ara" is as well five breaks
        val month = if (plain(name) == "ara") 0 else named(MONTHS, name) + 1
        return if (month == 0) null else if (year != null) realDay(year.toInt(), month, day.toInt()) else comingDay(base, month, day.toInt())
    }
    ending(IN_DAYS, ::distance)
    ending(DAYS_ON, ::distance)
    ending(DAY_MONTH) { written(it.at(2)!!, it.at(1)!!, it.at(3)) }
    ending(MONTH_DAY) { written(it.at(1)!!, it.at(2)!!, it.at(3)) }
    ending(WEEKDAY) { m ->
        val day = named(WEEKDAYS, m.at(2)!!)
        val which = m.at(1)?.let(::plain)
        val away = Math.floorMod(day - weekdayOf(base), 7)
        when {
            day < 0 -> null
            // "haftaya cuma" is the Friday of the week after this one; a bare weekday is the next one to come
            which == "haftaya" -> addDays(base, 7 - weekdayOf(base) + day)
            else -> addDays(base, if (away == 0 && which != "this" && which != "bu") 7 else away)
        }
    }
    ending(WEEK_ON) { addDays(base, 7) }
    // a weekly rule counts from one of its own weekdays: a date beside it moves on to the next such day
    val repeat = out["repeat"] as? JsonObject
    val days = repeat?.ints("days").orEmpty()
    val due = out["due"] as String?
    if (due != null && days.isNotEmpty()) out["due"] = (0..6).map { addDays(due, it) }.first { weekdayOf(it) in days }
    if (due != null) repeat?.int("monthDay")?.let { day ->
        val first = addMonthsKeep(due, 0, day)
        out["due"] = if (first >= due) first else addMonthsKeep(due, 1, day)
    }
    val title = text.replace(SPACES, " ").trim()
    // never turn a metadata-only entry into an unnamed task
    return if (title.isEmpty()) asTyped else obj("text" to title).patch(out)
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
