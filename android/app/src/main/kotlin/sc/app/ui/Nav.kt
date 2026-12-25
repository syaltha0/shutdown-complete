package sc.app.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.ui.graphics.vector.ImageVector
import kotlinx.serialization.json.JsonObject
import sc.app.R
import sc.core.*

/** Where the person is and how they came there. A route is the web's address without its first slash: "day/2026-12-25". */
class Nav(first: List<String> = listOf("home")) {
    val stack: SnapshotStateList<String> = mutableStateListOf(*first.toTypedArray())
    val route: String get() = stack.last()
    /** Which way the next screen comes in: 1 deeper or later, -1 back, 0 another place altogether. */
    var way by mutableIntStateOf(0)
        private set

    /** A tab: a fresh start there. */
    fun tab(route: String) { way = 0; stack.clear(); stack += route }
    fun go(route: String) {
        if (route == this.route) return
        way = 1
        stack.remove(route)
        stack += route
    }
    fun swap(route: String) { way = if (route > this.route) 1 else -1; stack[stack.lastIndex] = route }
    fun back() { way = -1; if (stack.size > 1) stack.removeAt(stack.lastIndex) else if (route != "home") tab("home") }

    companion object { val Saver = listSaver<Nav, String>({ it.stack.toList() }, { Nav(it) }) }
}

/** A screen the menus can lead to. */
enum class Place(val id: String, val label: Int, val icon: ImageVector, val feature: String? = null) {
    Home("home", R.string.w_nav_home, Icons.Home),
    Search("search", R.string.w_historySearch_title, Icons.Search),
    Day("day", R.string.w_nav_today, Icons.Day),
    Week("week", R.string.w_nav_week, Icons.Week),
    Focus("focus", R.string.w_nav_focus, Icons.Focus),
    Agenda("agenda", R.string.w_calendarViews_agenda, Icons.Agenda),
    Boards("boards", R.string.w_nav_boards, Icons.Boards, "boards"),
    Countdown("countdown", R.string.w_nav_countdown, Icons.Hourglass, "countdown"),
    Tasks("inbox", R.string.w_nav_inbox, Icons.Tasks, "inbox"),
    Month("month", R.string.w_nav_month, Icons.Month, "longTerm"),
    Year("year", R.string.w_nav_year, Icons.Year, "longTerm"),
    Quarter("quarter", R.string.w_nav_quarter, Icons.Quarter, "longTerm"),
    Habits("habits", R.string.w_nav_habits, Icons.Habits, "habits"),
    Metrics("metrics", R.string.w_nav_metrics, Icons.Metrics, "metrics"),
    Grades("grades", R.string.w_nav_grades, Icons.Grades, "grades"),
    TimeReport("timeReport", R.string.w_nav_timeReport, Icons.Report, "timeReport"),
    Routines("routines", R.string.w_nav_routines, Icons.Routines, "routines"),
    Bills("bills", R.string.w_nav_bills, Icons.Bills, "bills"),
    Values("values", R.string.w_nav_values, Icons.Values, "values"),
    Shutdown("shutdown", R.string.w_nav_shutdown, Icons.Power),
    Settings("settings", R.string.w_nav_settings, Icons.Settings);

    fun shown(settings: JsonObject) = feature == null || featureOn(settings, feature)

    companion object {
        const val CAPTURE = "capture"
        fun of(route: String): Place? = when (val head = route.substringBefore('/')) {
            "plan", "review" -> Week
            "templates" -> Day
            "project", "team" -> Boards
            "personalize", "account", "server" -> Settings
            else -> entries.find { it.id == head }
        }

        /** The three places between the overview and "More", as the web client's phone bar picks them. */
        fun bar(settings: JsonObject): List<String> {
            val capture = settings.bool("phoneQuickCapture") != false
            fun on(id: String) = if (id == CAPTURE) capture else entries.find { it.id == id && it != Home }?.shown(settings) == true
            val saved = settings.child("nav")?.strings("phone").orEmpty().take(3)
            val slots = arrayOfNulls<String>(3)
            saved.forEachIndexed { i, id -> if (on(id) && saved.indexOf(id) == i) slots[i] = id }
            val usual = listOf("day") + if (capture) listOf("focus", CAPTURE) else listOf("week", "focus")
            for (i in slots.indices) if (slots[i] == null) slots[i] = (usual + entries.map { it.id }).first { it !in slots && on(it) }
            return slots.filterNotNull()
        }
    }
}
