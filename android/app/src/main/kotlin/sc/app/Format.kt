package sc.app

import android.content.Context
import android.icu.text.DateIntervalFormat
import android.icu.util.DateInterval
import android.text.format.DateFormat
import sc.core.typedNumber
import sc.core.date
import sc.core.str
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** A minute of the day on the clock; past midnight it is the next morning's hour. The account's choice wins over the phone's. */
fun clock(context: Context, minute: Int): String =
    LocalTime.of(Math.floorMod(minute / 60, 24), Math.floorMod(minute, 60)).format(DateTimeFormatter.ofPattern(if (halfDay(context)) "h:mm a" else "HH:mm", locale(context)))
fun halfDay(context: Context): Boolean = when (context.repo.state.value.settings.str("timeFormat")) { "12h" -> true; "24h" -> false; else -> !DateFormat.is24HourFormat(context) }

fun locale(context: Context): Locale = context.resources.configuration.locales[0]

/** Seconds as a timer shows them; hours only when there are any. */
fun clockOf(seconds: Int): String = if (seconds >= 3600) "%d:%02d:%02d".format(Locale.ROOT, seconds / 3600, seconds / 60 % 60, seconds % 60) else "%02d:%02d".format(Locale.ROOT, seconds / 60, seconds % 60)

fun duration(context: Context, minutes: Int): String {
    val h = context.getString(R.string.unit_h)
    val m = context.getString(R.string.unit_m)
    return if (minutes < 60) "$minutes $m" else if (minutes % 60 == 0) "${minutes / 60} $h" else "${minutes / 60} $h ${minutes % 60} $m"
}

/** A date in the phone's words by skeleton: "EEEEdMMMM", "dMMM". */
fun dateText(context: Context, date: String, skeleton: String): String =
    date.date().format(DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale(context), skeleton), locale(context)))

// halves go up, as the web rounds them (Java would take the even neighbour: 1.25 as 1.2)
fun amount(context: Context, v: Double): String = java.text.NumberFormat.getInstance(locale(context)).apply { maximumFractionDigits = 2; roundingMode = java.math.RoundingMode.HALF_UP }.format(v)

/** A number for a field it is edited in: whole, with its thousands together. */
fun forInput(context: Context, v: Double): String = java.text.NumberFormat.getInstance(locale(context)).apply { isGroupingUsed = false; maximumFractionDigits = 12 }.format(v)
/** A number as it is typed in the app's language; null when it is none. */
fun typed(context: Context, text: String): Double? = typedNumber(text, java.text.DecimalFormatSymbols.getInstance(locale(context)).groupingSeparator)

/** "40%", in Turkish "%40". */
fun percent(context: Context, n: Int): String = if (locale(context).language == "tr") "%$n" else "$n%"

/** "21–27 December 2026", "December 21 – 27, 2026": as the language writes a span of days. */
fun rangeText(context: Context, from: String, to: String): String {
    fun noon(d: String) = d.date().atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    return DateIntervalFormat.getInstance("dMMMMy", locale(context)).format(DateInterval(noon(from), noon(to)))
}

fun money(context: Context, v: Double, currency: String): String = java.text.NumberFormat.getCurrencyInstance(locale(context)).apply { roundingMode = java.math.RoundingMode.HALF_UP; runCatching { this.currency = java.util.Currency.getInstance(currency) } }.format(v)
