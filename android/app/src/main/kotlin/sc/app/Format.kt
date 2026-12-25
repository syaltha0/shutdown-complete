package sc.app

import android.content.Context
import android.text.format.DateFormat
import sc.core.date
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/** A minute of the day on the clock; past midnight it is the next morning's hour. The account's choice wins over the phone's. */
fun clock(context: Context, minute: Int): String {
    val half = when (context.repo.state.value.settings["timeFormat"]?.toString()) { "\"12h\"" -> true; "\"24h\"" -> false; else -> !DateFormat.is24HourFormat(context) }
    return LocalTime.of(Math.floorMod(minute / 60, 24), Math.floorMod(minute, 60)).format(DateTimeFormatter.ofPattern(if (half) "h:mm a" else "HH:mm", locale(context)))
}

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

fun amount(context: Context, v: Double): String = java.text.NumberFormat.getInstance(locale(context)).apply { maximumFractionDigits = 2 }.format(v)
