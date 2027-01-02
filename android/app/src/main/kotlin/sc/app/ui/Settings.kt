package sc.app.ui

import android.Manifest
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS
import android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS
import android.provider.Settings.EXTRA_APP_PACKAGE
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.util.TimeZone

const val SOURCE = "https://github.com/syaltha0/shutdown-complete"

/** The settings: one list that leads to a screen for each group. The address is "settings", then the group. */
@Composable fun Settings(ui: Ui, route: String) {
    if (ui.planner.local && route.substringAfterLast('/') in setOf("account", "server", "calendars", "apps")) return Hub(ui)
    when (route.substringAfter('/', if (route == "settings") "" else route)) {
        "appearance", "personalize" -> Screen(ui, stringResource(R.string.w_personalize_appearance)) { Appearance(ui) }
        "navigation" -> Screen(ui, stringResource(R.string.w_personalize_navigation)) { Navigation(ui) }
        "hours" -> Screen(ui, stringResource(R.string.w_personalize_dayWeek)) { DayWeek(ui) }
        "tasks" -> Screen(ui, stringResource(R.string.w_settingsSuggestions_tasks)) { TaskSettings(ui) }
        "pages" -> Screen(ui, stringResource(R.string.w_personalize_pages)) { Pages(ui) }
        "features" -> Screen(ui, stringResource(R.string.w_featuresTitle)) { Features(ui) }
        "schedule" -> Screen(ui, stringResource(R.string.w_scheduleTitle)) { Schedule(ui) }
        "notifications" -> Screen(ui, stringResource(R.string.w_notif_title)) { Notifications(ui) }
        "calendars" -> Screen(ui, stringResource(R.string.w_plannerGroups_calendars)) { Calendars(ui) }
        "data" -> Screen(ui, stringResource(R.string.w_plannerGroups_data)) { Data(ui) }
        "account" -> Screen(ui, stringResource(R.string.w_auth_account)) { AccountSettings(ui) }
        "apps" -> Screen(ui, stringResource(R.string.w_settingGroups_apps)) { TaskApps(ui) }
        "server" -> Server(ui)
        else -> Hub(ui)
    }
}

@Composable private fun Hub(ui: Ui) {
    val me by ui.repo.me.collectAsStateWithLifecycle()
    val account = ui.repo.account
    Screen(ui, stringResource(R.string.w_nav_settings)) {
        if (ui.planner.local) {
            var switching by remember { mutableStateOf(false) }
            Card(title = stringResource(R.string.local_title)) {
                Muted(stringResource(R.string.local_detail))
                Secondary(stringResource(R.string.local_connect), { switching = true }, Modifier.fillMaxWidth().padding(top = 12.dp))
            }
            if (switching) Confirm(stringResource(R.string.local_connect), stringResource(R.string.local_switch_hint),
                stringResource(R.string.local_switch), false, { switching = false }) { ui.repo.leaveLocal() }
        } else Card(onClick = { ui.go("account") }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val name = account.name.ifEmpty { account.email }
                Box(Modifier.size(52.dp).clip(CircleShape).background(ink.primary), contentAlignment = Alignment.Center) { Text(name.take(1).uppercase(), color = ink.onPrimary, style = MaterialTheme.typography.titleLarge) }
                Column(Modifier.weight(1f).padding(start = 14.dp)) { Text(name, style = MaterialTheme.typography.titleMedium); Small(account.email) }
                Icon(Icons.Right, null, tint = ink.muted)
            }
        }
        if (!ui.planner.local) SyncCard(ui)
        fun to(part: String) = { ui.go("settings/$part") }
        Card(title = stringResource(R.string.w_personalize_title)) {
            Line(stringResource(R.string.w_personalize_appearance), icon = Icons.Star, onClick = to("appearance"))
            Line(stringResource(R.string.w_personalize_navigation), icon = Icons.Menu, onClick = to("navigation"))
            Line(stringResource(R.string.w_personalize_dayWeek), icon = Icons.Day, onClick = to("hours"))
            Line(stringResource(R.string.w_personalize_pages), icon = Icons.Template, onClick = to("pages"))
            Line(stringResource(R.string.w_featuresTitle), icon = Icons.Boards, onClick = to("features"))
        }
        Card(title = stringResource(R.string.w_auth_tabPlanner)) {
            Line(stringResource(R.string.w_notif_title), icon = Icons.Sound, onClick = to("notifications"))
            Line(stringResource(R.string.w_settingsSuggestions_tasks), icon = Icons.Tasks, onClick = to("tasks"))
            Line(stringResource(R.string.w_scheduleTitle), icon = Icons.Routines, onClick = to("schedule"))
            if (!ui.planner.local) Line(stringResource(R.string.w_plannerGroups_calendars), icon = Icons.Month, onClick = to("calendars"))
            Line(stringResource(R.string.w_plannerGroups_data), icon = Icons.Share, onClick = to("data"))
        }
        if (!ui.planner.local) Card {
            Line(stringResource(R.string.w_settingGroups_apps), icon = Icons.Revise, onClick = to("apps"))
            if (me.flag("isAdmin")) Line(stringResource(R.string.w_auth_tabServer), icon = Icons.Metrics, trailing = me.int("attention")?.takeIf { it > 0 }?.toString(), onClick = { ui.go("server") })
        }
        Small(stringResource(R.string.version, BuildConfig.VERSION_NAME), Modifier.fillMaxWidth().padding(8.dp))
    }
}

/** How the exchange with the server stands, and what still waits for it. */
@Composable private fun SyncCard(ui: Ui) {
    val context = LocalContext.current
    val p = ui.planner
    Card {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(when {
                    p.link == Link.Working -> stringResource(R.string.syncing)
                    p.link == Link.Refused -> stringResource(R.string.sync_refused)
                    p.pending > 0 -> pluralStringResource(R.plurals.pending, p.pending, p.pending)
                    p.link == Link.Offline -> stringResource(R.string.offline)
                    else -> stringResource(R.string.up_to_date)
                })
                Small(ui.repo.account.url.removeSuffix("/"))
            }
            Quiet(stringResource(R.string.sync_now), { ui.repo.syncSoon() })
        }
        p.docs.filterValues { it.dirty }.keys.take(8).forEach { Small("· " + docName(context, it)) }
    }
}

/** A document as the person knows it: its date, or the name of its page. */
fun docName(context: Context, key: String): String {
    val id = key.substringAfter(':', "")
    fun s(r: Int) = context.getString(r)
    return when (key.substringBefore(':')) {
        "day" -> dateText(context, id, "EEEEdMMMM")
        "week" -> context.getString(R.string.w_weekN, weekNumber(id))
        "month" -> dateText(context, "$id-01", "LLLLy")
        "quarter" -> quarterName(context, id)
        "year" -> id
        "settings" -> s(R.string.w_nav_settings)
        "inbox" -> s(R.string.w_nav_inbox)
        "courses" -> s(R.string.w_nav_grades)
        "routines" -> s(R.string.w_nav_routines)
        "bills" -> s(R.string.w_nav_bills)
        else -> s(R.string.w_nav_boards)
    }
}

// ---- rows ----

/** A choice of a few, side by side under its name. */
@Composable fun <T> Few(title: String, about: String?, options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) = Column(Modifier.padding(vertical = 10.dp)) {
    Text(title, style = MaterialTheme.typography.bodyLarge)
    if (!about.isNullOrEmpty()) Small(about)
    Segments(options, selected, onSelect, Modifier.padding(top = 8.dp))
}

/** A choice of many: the row shows the chosen one and opens the rest. */
@Composable fun <T> Many(title: String, about: String?, options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Line(title, about, onClick = { open = true }, end = {
            Text(options.find { it.first == selected }?.second.orEmpty(), color = ink.muted, style = MaterialTheme.typography.bodyMedium)
            Icon(Icons.Down, null, Modifier.size(16.dp), tint = ink.muted)
        })
        Box(Modifier.align(Alignment.BottomEnd)) {
            DropdownMenu(open, { open = false }, containerColor = ink.surface, shape = MaterialTheme.shapes.small) {
                options.forEach { (v, name) -> DropdownMenuItem({ Text(name) }, { open = false; onSelect(v) }, trailingIcon = if (v == selected) ({ Icon(Icons.Check, null, Modifier.size(18.dp)) }) else null) }
            }
        }
    }
}
@Composable private fun words(vararg ids: Pair<String, Int>) = ids.map { (k, id) -> k to stringResource(id) }

// ---- how it looks and works ----

@Composable private fun Appearance(ui: Ui) {
    val s = ui.settings
    val context = LocalContext.current
    val theme by Look.theme.collectAsStateWithLifecycle()
    Card {
        Few(stringResource(R.string.w_language), stringResource(R.string.w_languageAbout), listOf("en" to "English", "tr" to "Türkçe"), s.str("lang") ?: locale(context).language) { lang ->
            ui.repo.edit("settings") { translated(context, it, lang) }
        }
        Few(stringResource(R.string.w_themeLabel), null, words("light" to R.string.w_themeLight, "dark" to R.string.w_themeDark, "system" to R.string.w_themeSystem), theme, Look::setTheme)
        Few(stringResource(R.string.w_personalize_textSize), null, words("small" to R.string.w_personalize_textSizes_small, "default" to R.string.w_personalize_textSizes_default, "large" to R.string.w_personalize_textSizes_large), s.str("textSize") ?: "default") { ui.saveSettings("textSize" to it) }
        Few(stringResource(R.string.w_personalize_density), stringResource(R.string.w_personalize_densityAbout), words("comfortable" to R.string.w_personalize_densities_comfortable, "compact" to R.string.w_personalize_densities_compact), s.str("density") ?: "comfortable") { ui.saveSettings("density" to it) }
        Column(Modifier.padding(vertical = 10.dp)) {
            Text(stringResource(R.string.w_personalize_accent), style = MaterialTheme.typography.bodyLarge)
            Small(stringResource(R.string.w_personalize_accentAbout))
            val names = listOf(R.string.w_personalize_accents_blue, R.string.w_personalize_accents_teal, R.string.w_personalize_accents_violet, R.string.w_personalize_accents_amber, R.string.w_personalize_accents_rose, R.string.w_personalize_accents_graphite)
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                ACCENTS.entries.forEachIndexed { i, (id, color) ->
                    val on = (s.str("accent") ?: "blue") == id
                    val name = stringResource(names[i])
                    Box(Modifier.size(46.dp).clip(CircleShape).background(if (ink.dark) color.second else color.first).clickable(role = Role.RadioButton) { ui.saveSettings("accent" to id) }.semantics { contentDescription = name }, contentAlignment = Alignment.Center) { if (on) Icon(Icons.Check, null, tint = ink.surface) }
                }
            }
        }
        if (s.str("textSize") != null || s.str("density") != null || s.str("accent") != null) Quiet(stringResource(R.string.w_personalize_resetAppearance), { ui.saveSettings("textSize" to null, "density" to null, "accent" to null) }, color = ink.muted)
    }
}

/** The settings in another language: names that still are the planner's own words change with it. */
private fun translated(context: Context, s: JsonObject, lang: String): JsonObject {
    fun book(l: String) = context.createConfigurationContext(android.content.res.Configuration(context.resources.configuration).apply { setLocale(java.util.Locale.forLanguageTag(l)) })
    val a = book(s.str("lang") ?: locale(context).language)
    val b = book(lang)
    fun turn(text: String?, ids: List<Int>): String? = ids.find { a.getString(it) == text }?.let(b::getString) ?: text
    return s.with("lang" to lang,
        "metrics" to s.rows("metrics").takeIf { it.isNotEmpty() }?.map { m -> METRIC_WORDS[m.id]?.let { (name, unit) -> m.with("name" to turn(m.str("name"), listOf(name)), "unit" to turn(m.str("unit"), listOf(unit))) } ?: m },
        "ritual" to s.rows("ritual").takeIf { it.isNotEmpty() }?.map { r -> r.with("text" to turn(r.str("text"), RITUAL_WORDS)) })
}
private val RITUAL_WORDS = listOf(R.string.ritual_inbox, R.string.ritual_capture, R.string.ritual_calendar, R.string.ritual_week, R.string.ritual_tomorrow)

@Composable private fun Navigation(ui: Ui) {
    val s = ui.settings
    var tiles by remember { mutableStateOf(false) }
    var widgets by remember { mutableStateOf(false) }
    if (tiles) TilesSheet(ui) { tiles = false }
    if (widgets) WidgetsSheet(ui) { widgets = false }
    Card {
        Few(stringResource(R.string.w_startScreen), stringResource(R.string.w_settingDescriptions_startScreen), words("home" to R.string.w_nav_home, "day" to R.string.w_nav_today), s.str("startScreen") ?: "home") { ui.saveSettings("startScreen" to it) }
        SwitchRow(stringResource(R.string.w_quickCapture_preference), s.bool("phoneQuickCapture") != false, { ui.saveSettings("phoneQuickCapture" to it) }, stringResource(R.string.w_captureAbout))
        Line(stringResource(R.string.tiles_title), stringResource(R.string.tiles_about), onClick = { tiles = true })
        if (AppWidgetManager.getInstance(LocalContext.current).isRequestPinAppWidgetSupported) Line(stringResource(R.string.widgets_title), stringResource(R.string.widgets_about), onClick = { widgets = true })
    }
    Card(title = stringResource(R.string.w_personalize_phone)) {
        Small(stringResource(R.string.w_personalize_phoneAbout), Modifier.padding(bottom = 8.dp))
        val slots = Place.bar(s)
        Few(stringResource(R.string.w_personalize_barStyle), null,
            words("flat" to R.string.w_personalize_barFlat, "capsule" to R.string.w_personalize_barCapsule),
            if (s.child("nav")?.flag("capsule") == true) "capsule" else "flat") { style ->
            ui.repo.edit("settings") { it.with("nav" to (it.child("nav") ?: obj()).with("capsule" to (style == "capsule"))) }
        }
        val choices = Place.entries.filter { it != Place.Home && it.shown(s) }.map { it.id to stringResource(it.label) } + if (s.bool("phoneQuickCapture") != false) listOf(Place.CAPTURE to stringResource(R.string.w_quickCapture_add)) else emptyList()
        slots.forEachIndexed { i, id ->
            Many(stringResource(R.string.w_personalize_phoneSlot, i + 1), null, choices, id) { to ->
                // the place that was there goes where the chosen one came from
                val next = slots.toMutableList()
                val other = next.indexOf(to)
                if (other >= 0) next[other] = next[i]
                next[i] = to
                ui.repo.edit("settings") { it.with("nav" to (it.child("nav") ?: obj()).with("phone" to next)) }
            }
        }
    }
    Card { Line(stringResource(R.string.w_personalize_customizeHome), stringResource(R.string.w_personalize_homeAbout), onClick = { ui.go("home") }) }
}

@Composable private fun DayWeek(ui: Ui) {
    val s = ui.settings
    val context = LocalContext.current
    val min = stringResource(R.string.w_serverStatus_minutes)
    val off = stringResource(R.string.w_settingsUi_off)
    val start = s.int("startHour") ?: 9
    fun day(i: Int, skeleton: String) = dateText(context, addDays("2026-11-22", i), skeleton)
    Card {
        Many(stringResource(R.string.w_workday) + " · " + stringResource(R.string.w_startsAt), stringResource(R.string.w_settingsUi_hoursAbout), (0..23).map { it to clock(context, it * 60) }, start) { h -> ui.saveSettings("startHour" to h, "endHour" to maxOf(s.int("endHour") ?: 17, h + 1)) }
        Many(stringResource(R.string.w_workday) + " · " + stringResource(R.string.w_endsAt), null, ((start + 1)..24).map { it to clock(context, it * 60) } + (-1 to stringResource(R.string.w_dayOff_end)), if (s.flag("wholeDay")) -1 else s.int("endHour") ?: 17) { h -> if (h < 0) ui.saveSettings("wholeDay" to true) else ui.saveSettings("wholeDay" to false, "endHour" to h) }
        Many(stringResource(R.string.w_dayStartsAt), stringResource(R.string.w_dayStartAbout), (0..6).map { it * 60 to clock(context, it * 60) }, s.int("dayStart") ?: 0) { m -> ui.saveSettings("dayStart" to m.takeIf { it > 0 }) }
        Few(stringResource(R.string.w_firstDayOfWeek), null, listOf(1, 0, 6).map { it to day(it, "EEEE") }, s.int("weekStart") ?: 1) { ui.saveSettings("weekStart" to it) }
        Few(stringResource(R.string.w_timeFormatTitle), null, words("24h" to R.string.w_timeFormat24, "12h" to R.string.w_timeFormat12), s.str("timeFormat") ?: "24h") { ui.saveSettings("timeFormat" to it) }
        Many(stringResource(R.string.w_blockLength), stringResource(R.string.w_settingDescriptions_blockLength), listOf(15, 30, 45, 60, 90).map { it to "$it $min" }, s.int("defaultBlockMinutes") ?: 30) { ui.saveSettings("defaultBlockMinutes" to it) }
    }
    Card(title = stringResource(R.string.w_plannerGroups_day)) {
        val h = stringResource(R.string.w_serverStatus_hours)
        val limit = s.num("dailyWorkloadHours") ?: 0.0
        Many(stringResource(R.string.w_researchSettings_workload), stringResource(R.string.w_researchSettings_workloadAbout), (listOf(0.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 12.0) + limit).distinct().sorted().map { it to if (it == 0.0) off else "${amount(context, it)} $h" }, limit) { ui.saveSettings("dailyWorkloadHours" to it) }
        Few(stringResource(R.string.w_forecast_reserve), stringResource(R.string.w_forecast_reserveAbout), listOf(0, 10, 15, 20).map { it to percent(context, it) }, s.int("interruptionReserve") ?: 0) { ui.saveSettings("interruptionReserve" to it) }
        Few(stringResource(R.string.w_appointmentBuffer), stringResource(R.string.w_settingDescriptions_appointmentBuffer), listOf(0, 5, 10, 15).map { it to if (it == 0) off else "$it $min" }, s.int("appointmentBuffer") ?: 0) { ui.saveSettings("appointmentBuffer" to it) }
        Few(stringResource(R.string.w_suggestBreakAfter), stringResource(R.string.w_suggestBreakAbout), listOf(0, 90, 120, 150).map { it to if (it == 0) off else "$it" }, s.int("suggestBreakAfter") ?: 120) { ui.saveSettings("suggestBreakAfter" to it) }
        // the account counts work days from Sunday, the chips from Monday
        val work = (if (s["workDays"] == null) listOf(1, 2, 3, 4, 5) else s.ints("workDays")).map { (it + 6) % 7 }
        Column(Modifier.padding(vertical = 10.dp)) { Text(stringResource(R.string.w_settingsUi_workDaysTitle), style = MaterialTheme.typography.bodyLarge); Small(stringResource(R.string.w_settingsUi_workDaysAbout), Modifier.padding(bottom = 8.dp)); DayChips(ui, work) { days -> ui.repo.edit("settings") { it.with("workDays" to days.map { d -> (d + 1) % 7 }.sorted(), "notify" to it.child("notify")?.with("weekends" to null)) } } }
        Many(stringResource(R.string.w_reviewDayTitle), stringResource(R.string.w_reviewDayAbout), (0..6).map { (ui.weekStart + it) % 7 }.map { it to day(it, "EEEE") }, s.int("reviewDay") ?: Math.floorMod(ui.weekStart + 6, 7)) { ui.saveSettings("reviewDay" to it) }
        val me by ui.repo.me.collectAsStateWithLifecycle()
        if (me.flag("mail")) SwitchRow(stringResource(R.string.w_review_mailMe), s.flag("weeklyMail"), { ui.saveSettings("weeklyMail" to it) })
        SwitchRow(stringResource(R.string.w_researchSettings_zone), s.bool("warnTimeZoneChange") != false, { ui.saveSettings("warnTimeZoneChange" to it) }, stringResource(R.string.w_researchSettings_zoneAbout))
    }
}

@Composable private fun TaskSettings(ui: Ui) {
    val s = ui.settings
    val min = stringResource(R.string.w_serverStatus_minutes)
    Card {
        SwitchRow(stringResource(R.string.w_unifiedTasks), s.flag("unifiedTasks"), { ui.saveSettings("unifiedTasks" to it) }, stringResource(R.string.w_settingsUi_unifiedAbout))
        Few(stringResource(R.string.w_carryTitle), stringResource(R.string.w_settingsUi_carryAbout), words("ask" to R.string.w_carryAsk, "auto" to R.string.w_carryAuto), s.str("carryTasks") ?: "ask") { ui.saveSettings("carryTasks" to it) }
        SwitchRow(stringResource(R.string.w_smartTaskSyntax), s.bool("smartTaskSyntax") != false, { ui.saveSettings("smartTaskSyntax" to it) }, stringResource(R.string.w_smartTaskSyntaxAbout))
        val lists = listOf("" to stringResource(R.string.w_tkInbox)) + ui.planner.inbox.rows("lists").map { it.id to it.str("name").orEmpty() }
        Many(stringResource(R.string.w_researchSettings_capture), stringResource(R.string.w_researchSettings_captureAbout), lists, s.str("defaultCaptureList")?.takeIf { l -> lists.any { it.first == l } }.orEmpty()) { l -> ui.saveSettings("defaultCaptureList" to l.ifEmpty { null }) }
        Few(stringResource(R.string.w_researchSettings_position), stringResource(R.string.w_researchSettings_positionAbout), words("top" to R.string.w_researchSettings_top, "bottom" to R.string.w_researchSettings_bottom), s.str("newTaskPosition") ?: "bottom") { ui.saveSettings("newTaskPosition" to it) }
        Many(stringResource(R.string.w_defaultTaskReminder), stringResource(R.string.w_defaultTaskReminderAbout), listOf<Pair<Int?, String>>(null to stringResource(R.string.w_remindOff), 0 to stringResource(R.string.w_remindAt)) + listOf(5, 10, 15, 30, 60).map { it to "$it $min" }, s.int("defaultTaskReminder")) { ui.saveSettings("defaultTaskReminder" to it) }
    }
}

@Composable private fun Pages(ui: Ui) {
    val v = ui.settings.child("views") ?: obj()
    @Composable fun toggle(page: String, key: String, title: Int, about: Int, usual: Boolean = true) = SwitchRow(stringResource(title), v.child(page)?.bool(key) ?: usual, { ui.saveView(page, key to it) }, stringResource(about))
    Card(title = stringResource(R.string.w_personalize_pageViews_day)) {
        toggle("day", "notes", R.string.w_personalize_pageViews_dayNotes_0, R.string.w_personalize_pageViews_dayNotes_1)
        toggle("day", "metrics", R.string.w_personalize_pageViews_dayMetrics_0, R.string.w_personalize_pageViews_dayMetrics_1)
    }
    Card(title = stringResource(R.string.w_nav_week)) {
        toggle("week", "notes", R.string.w_personalize_pageViews_weekNotes_0, R.string.w_personalize_pageViews_weekNotes_1)
        toggle("week", "seasonGoals", R.string.w_personalize_pageViews_weekGoals_0, R.string.w_personalize_pageViews_weekGoals_1)
    }
    if (ui.on("longTerm")) Card(title = stringResource(R.string.w_nav_month)) {
        toggle("month", "notes", R.string.w_personalize_pageViews_monthNotes_0, R.string.w_personalize_pageViews_monthNotes_1)
    }
    if (ui.on("longTerm")) Card(title = stringResource(R.string.w_nav_quarter)) {
        Few(stringResource(R.string.w_personalize_pageViews_quarterWeeks_0), stringResource(R.string.w_personalize_pageViews_quarterWeeks_1), words("goals" to R.string.w_quarterMap_views_goals, "table" to R.string.w_quarterMap_views_table), v.child("quarter")?.str("weeks") ?: "goals") { ui.saveView("quarter", "weeks" to it) }
    }
    if (ui.on("inbox")) Card(title = stringResource(R.string.w_nav_inbox)) {
        Few(stringResource(R.string.w_personalize_pageViews_tasksStart_0), stringResource(R.string.w_personalize_pageViews_tasksStart_1), words("all" to R.string.w_tkViews_all, "inbox" to R.string.w_tkInbox, "today" to R.string.w_tkViews_today), v.child("tasks")?.str("collection") ?: "all") { ui.saveView("tasks", "collection" to it) }
        val names = listOf(R.string.w_personalize_pageViews_taskSortLabels_due, R.string.w_personalize_pageViews_taskSortLabels_priority, R.string.w_personalize_pageViews_taskSortLabels_start, R.string.w_personalize_pageViews_taskSortLabels_created, R.string.w_personalize_pageViews_taskSortLabels_title, R.string.w_personalize_pageViews_taskSortLabels_manual)
        Many(stringResource(R.string.w_personalize_pageViews_tasksSort_0), stringResource(R.string.w_personalize_pageViews_tasksSort_1), SORTS.mapIndexed { i, x -> x to stringResource(names[i]) }, v.child("tasks")?.str("sort") ?: "due") { ui.saveView("tasks", "sort" to it) }
        toggle("tasks", "showCompleted", R.string.w_personalize_pageViews_tasksDone_0, R.string.w_personalize_pageViews_tasksDone_1, false)
    }
    Card(title = stringResource(R.string.w_nav_focus)) {
        Few(stringResource(R.string.w_personalize_pageViews_focusMode_0), stringResource(R.string.w_personalize_pageViews_focusMode_1), words("fixed" to R.string.w_focusModeFixed, "flowtime" to R.string.w_focusModeFlowtime), v.child("focus")?.str("mode") ?: "fixed") { ui.saveView("focus", "mode" to it) }
        toggle("focus", "history", R.string.w_personalize_pageViews_focusHistory_0, R.string.w_personalize_pageViews_focusHistory_1)
    }
    if (ui.on("habits")) Card(title = stringResource(R.string.w_nav_habits)) {
        Few(stringResource(R.string.w_personalize_pageViews_habitLayout_0), stringResource(R.string.w_personalize_pageViews_habitLayout_1), words("grid" to R.string.w_habitLayout_grid, "list" to R.string.w_habitLayout_list), v.child("habits")?.str("layout") ?: "grid") { ui.saveView("habits", "layout" to it) }
        Few(stringResource(R.string.w_personalize_pageViews_habitPeriod_0), stringResource(R.string.w_personalize_pageViews_habitPeriod_1), words("recent" to R.string.w_habitRecent, "month" to R.string.w_habitMonthView), v.child("habits")?.str("period") ?: "recent") { ui.saveView("habits", "period" to it) }
    }
    if (ui.on("boards")) Card(title = stringResource(R.string.w_nav_boards)) {
        Few(stringResource(R.string.w_personalize_pageViews_projectSort_0), stringResource(R.string.w_personalize_pageViews_projectSort_1), words("recent" to R.string.w_kbSorts_recent, "name" to R.string.w_kbSorts_name, "created" to R.string.w_kbSorts_created), v.child("projects")?.str("sort") ?: "recent") { ui.saveView("projects", "sort" to it) }
    }
}

/** What each feature is called, by the group it stands in. */
private val FEATURES = listOf(
    Triple("core", R.string.w_featureGroups_core_title to R.string.w_featureGroups_core_about, listOf("inbox" to (R.string.w_featureNames_inbox_0 to R.string.w_featureNames_inbox_1), "longTerm" to (R.string.w_featureNames_longTerm_0 to R.string.w_featureNames_longTerm_1), "habits" to (R.string.w_featureNames_habits_0 to R.string.w_featureNames_habits_1), "values" to (R.string.w_featureNames_values_0 to R.string.w_featureNames_values_1),
        "metrics" to (R.string.w_featureNames_metrics_0 to R.string.w_featureNames_metrics_1), "routines" to (R.string.w_featureNames_routines_0 to R.string.w_featureNames_routines_1), "friends" to (R.string.w_featureNames_friends_0 to R.string.w_featureNames_friends_1))),
    Triple("study", R.string.w_featureGroups_study_title to R.string.w_featureGroups_study_about, listOf("exams" to (R.string.w_featureNames_exams_0 to R.string.w_featureNames_exams_1), "grades" to (R.string.w_featureNames_grades_0 to R.string.w_featureNames_grades_1), "countdown" to (R.string.w_featureNames_countdown_0 to R.string.w_featureNames_countdown_1))),
    Triple("work", R.string.w_featureGroups_work_title to R.string.w_featureGroups_work_about, listOf("boards" to (R.string.w_featureNames_boards_0 to R.string.w_featureNames_boards_1), "timeReport" to (R.string.w_featureNames_timeReport_0 to R.string.w_featureNames_timeReport_1))),
    Triple("life", R.string.w_featureGroups_life_title to R.string.w_featureGroups_life_about, listOf("bills" to (R.string.w_featureNames_bills_0 to R.string.w_featureNames_bills_1))),
)
val FEATURE_IDS: List<String> = FEATURES.flatMap { g -> g.third.map { it.first } }
private val PRESETS = mapOf("study" to (R.string.w_featureGroups_study_preset to listOf("exams", "grades", "countdown")), "work" to (R.string.w_featureGroups_work_preset to listOf("boards", "timeReport")), "life" to (R.string.w_featureGroups_life_preset to listOf("bills", "habits", "metrics", "routines")))
fun withPreset(features: JsonObject?, preset: String): JsonObject = (features ?: obj()).patch(PRESETS.getValue(preset).second.associateWith { true })

@Composable private fun Features(ui: Ui) {
    Muted(stringResource(R.string.w_settingsUi_featuresAbout), Modifier.padding(start = 4.dp, bottom = 12.dp))
    FEATURES.forEach { (id, words, list) ->
        Card(title = stringResource(words.first)) {
            Small(stringResource(words.second))
            PRESETS[id]?.let { (name, all) -> if (all.any { !ui.on(it) }) Secondary(stringResource(name), { ui.saveSettings("features" to withPreset(ui.settings.child("features"), id)) }, Modifier.padding(top = 10.dp, bottom = 4.dp)) }
            list.filterNot { ui.planner.local && it.first == "friends" }.forEach { (f, n) -> SwitchRow(stringResource(n.first), ui.on(f), { on -> ui.saveSettings("features" to (ui.settings.child("features") ?: obj()).with(f to on)) }, stringResource(n.second)) }
        }
    }
}

// ---- the weekly schedule ----

@Composable private fun Schedule(ui: Ui) {
    val context = LocalContext.current
    val list = ui.settings.rows("schedule").sortedBy { it.start }
    var importing by remember { mutableStateOf(false) }
    var off by remember { mutableStateOf<Pair<String, String>?>(null) }
    Muted(stringResource(R.string.w_settingsUi_scheduleAbout), Modifier.padding(start = 4.dp, bottom = 12.dp))
    Row(Modifier.padding(bottom = 12.dp)) { Primary(stringResource(R.string.w_schedImport_open), { importing = true }) }
    if (list.isEmpty()) Card { Empty(stringResource(R.string.w_settingsUi_scheduleHint)) }
    list.forEach { r ->
        key(r.id) {
            fun set(vararg f: Pair<String, Any?>) = ui.repo.edit("settings") { s -> s.with("schedule" to s.rows("schedule").change(r.id) { it.with(*f) }) }
            val name = r.str("label").orEmpty()
            Card {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        var label by remember { mutableStateOf(name) }
                        Field(label, { label = it; set("label" to it) }, "", placeholder = stringResource(R.string.untitled), onDone = {})
                        Small(listOfNotNull("${clock(context, r.start)}–${clock(context, r.end)}", r.str("subject")?.takeIf { it != name }, stringResource(kindName(r.str("kind"))), if ((r.int("every") ?: 1) > 1) stringResource(R.string.w_everyOtherWeek) else null, if ((r.str("until") ?: "9") < ui.today) stringResource(R.string.w_repeatEnded) else null).joinToString(" · "), Modifier.padding(top = 6.dp, bottom = 8.dp, start = 4.dp))
                    }
                    Tool(Icons.Close, stringResource(R.string.w_scheduleRemove, name), {
                        val was = ui.settings.rows("schedule")
                        ui.saveSettings("schedule" to was.filter { it.id != r.id })
                        ui.undo(context.getString(R.string.deleted, name)) { ui.saveSettings("schedule" to was) }
                    }, tint = ink.muted)
                }
                DayChips(ui, r.ints("days")) { d -> if (d.isNotEmpty()) set("days" to d) }
                DateField(stringResource(R.string.w_repeatEnd), r.str("until"), { set("until" to it) }, Modifier.padding(top = 10.dp))
            }
        }
    }
    DaysOff(ui) { off = it }
    off?.let { DayOffSheet(ui, it) { off = null } }
    if (importing) TimetableSheet(ui) { importing = false }
}

// ---- notifications ----

@Composable private fun Notifications(ui: Ui) {
    val s = ui.settings
    val context = LocalContext.current
    val n = s.child("notify") ?: obj()
    var allowed by remember { mutableStateOf(Notify.allowed(context)) }
    fun unbound() = context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)
    var free by remember { mutableStateOf(unbound()) }
    LifecycleResumeEffect(Unit) { allowed = Notify.allowed(context); free = unbound(); onPauseOrDispose {} }
    fun note(vararg f: Pair<String, Any?>) = ui.repo.edit("settings") { it.with("notify" to (it.child("notify") ?: obj()).with(*f)) }
    fun system() = context.startActivity(Intent(ACTION_APP_NOTIFICATION_SETTINGS).putExtra(EXTRA_APP_PACKAGE, context.packageName))
    // refused twice, the system asks no more: its own page is the way then
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> allowed = ok; if (!ok) system() }
    Card { Line(stringResource(R.string.w_settingsUi_pushTitle), stringResource(if (allowed) R.string.w_settingsUi_pushOn else R.string.notify_off), stringResource(if (allowed) R.string.w_settingsUi_on else R.string.w_settingsUi_off), onClick = { if (allowed || Build.VERSION.SDK_INT < 33) system() else ask.launch(Manifest.permission.POST_NOTIFICATIONS) })
        if (allowed) Quiet(stringResource(R.string.w_settingsUi_pushTest), { Notify.test(context) }, color = ink.muted)
        if (!free) Line(stringResource(R.string.late_title), stringResource(R.string.late_about), onClick = { context.startActivity(Intent(ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri())) })
    }
    Card {
        val before = listOf<Pair<Int?, String>>(null to stringResource(R.string.w_remindOff), 0 to stringResource(R.string.w_remindAt)) + listOf(5, 10, 15, 30).map { it to stringResource(R.string.w_remindBefore, it) }
        Many(stringResource(R.string.w_remindTitle), stringResource(R.string.remind_blocks_about), before, s.child("reminders")?.int("before")) { v -> ui.repo.edit("settings") { it.with("reminders" to (it.child("reminders") ?: obj("autoFocus" to false)).patch(mapOf("before" to v))) } }
        SwitchRow(stringResource(R.string.w_settingsUi_focusEndsTitle), n.bool("focus") != false, { note("focus" to it) }, stringResource(R.string.w_notif_focusEnds))
        HushRow()
        SwitchRow(stringResource(R.string.w_settingsUi_morningTitle), n.flag("morning"), { note("morning" to it) }, stringResource(R.string.w_notif_morning))
        if (n.flag("morning")) {
            TimeField(stringResource(R.string.w_notif_at), minuteOfTime(n.str("morningAt") ?: "08:30"), { m -> note("morningAt" to m?.let(::timeOf)) })
            SwitchRow(stringResource(R.string.w_morningTasks_label), n.bool("morningTasks") != false, { note("morningTasks" to it) }, stringResource(R.string.w_morningTasks_about))
        }
        SwitchRow(stringResource(R.string.w_settingsUi_eveningTitle), n.flag("evening"), { note("evening" to it) }, stringResource(R.string.w_notif_evening))
        if (n.flag("evening")) TimeField(stringResource(R.string.w_notif_at), n.str("eveningAt")?.let(::minuteOfTime) ?: closingMinute(s), { m -> note("eveningAt" to m?.let(::timeOf)) })
    }
    Card {
        val q = s.child("quietHours") ?: obj()
        fun quiet(vararg f: Pair<String, Any?>) = ui.repo.edit("settings") { it.with("quietHours" to obj("enabled" to false, "from" to "22:00", "to" to "07:00").patch((it.child("quietHours") ?: obj()).toMap()).with(*f)) }
        SwitchRow(stringResource(R.string.w_quietHours), q.flag("enabled"), { quiet("enabled" to it) }, stringResource(R.string.w_settingDescriptions_quietHours))
        if (q.flag("enabled")) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TimeField(stringResource(R.string.w_startsAt), minuteOfTime(q.str("from") ?: "22:00"), { m -> quiet("from" to m?.let(::timeOf)) }, Modifier.weight(1f))
            TimeField(stringResource(R.string.w_endsAt), minuteOfTime(q.str("to") ?: "07:00"), { m -> quiet("to" to m?.let(::timeOf)) }, Modifier.weight(1f))
        }
        SwitchRow(stringResource(R.string.w_quietAfterShutdown), s.flag("quietAfterShutdown"), { ui.saveSettings("quietAfterShutdown" to if (it) true else null) }, stringResource(R.string.w_settingDescriptions_quietAfterShutdown))
    }
}

// ---- linked calendars ----

private fun calError(context: Context, code: String): String = context.getString(when (code.removePrefix("cal-")) { "url" -> R.string.w_calErrors_url; "private" -> R.string.w_calErrors_private; "denied" -> R.string.w_calErrors_denied; "not-calendar" -> R.string.w_calErrors_not_calendar; "too-big" -> R.string.w_calErrors_too_big; else -> R.string.w_calErrors_unreachable })
private fun hostOf(url: String): String = runCatching { java.net.URI(url.replace(Regex("^webcals?:"), "https:")).host }.getOrNull().orEmpty()

@Composable private fun Calendars(ui: Ui) {
    val context = LocalContext.current
    val cals = ui.settings.rows("calendars")
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var again by remember { mutableIntStateOf(0) }
    var preview by remember { mutableStateOf<Pair<String, JsonObject>?>(null) }
    val feeds = rememberCall(ui, "api/calendar/feeds", again = again).obj().rows("feeds")
    fun ask(address: String, onFound: (JsonObject) -> Unit) {
        busy = true
        ui.attempt(context, { busy = false; if (it.code.startsWith("cal-")) { ui.say(calError(context, it.code)); true } else false }) {
            try { onFound(ui.repo.call("api/calendar/check", "POST", obj("url" to address, "tz" to TimeZone.getDefault().id)).obj()) } finally { busy = false }
        }
    }
    @Composable fun found(r: JsonObject) = Column(Modifier.padding(top = 8.dp)) {
        Small(pluralStringResource(R.plurals.w_calPreviewCount, r.int("upcoming") ?: 0, r.int("upcoming") ?: 0))
        r.rows("preview").forEach { e -> val date = e.str("date").orEmpty().take(10); if (date.length == 10) Row(Modifier.padding(vertical = 3.dp)) { Text(dateText(context, date, "EEEdMMM") + e.int("minute")?.let { " · " + clock(context, it) }.orEmpty(), Modifier.weight(1f)); Small(when (e.str("treatment")) { "unknown" -> stringResource(R.string.w_calPreviewUnknown, e.str("zone").orEmpty()); "named" -> stringResource(R.string.w_calPreviewNamed, e.str("zone").orEmpty()); "all-day" -> stringResource(R.string.w_calPreviewTreatment_all_day); "utc" -> "UTC"; else -> stringResource(R.string.w_calPreviewTreatment_floating) }) } }
        if (r.rows("preview").isEmpty()) Small(stringResource(R.string.w_calPreviewEmpty))
    }
    Muted(stringResource(R.string.w_settingsUi_calAbout), Modifier.padding(start = 4.dp, bottom = 12.dp))
    cals.forEach { c ->
        val f = feeds.find { it.id == c.id }
        val n = c.str("name").orEmpty()
        Card {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(n, style = MaterialTheme.typography.titleMedium)
                    Small(listOf(if (f?.str("error") != null) stringResource(R.string.w_calFailing) else hostOf(c.str("url").orEmpty()), f?.num("fetchedAt")?.toLong()?.let { stringResource(R.string.w_settingsUi_calRefreshed, ago(context, it)) } ?: stringResource(R.string.w_settingsUi_calNotRefreshed)).joinToString(" · "))
                }
                Menu(stringResource(R.string.more_for, n), listOf(
                    stringResource(R.string.w_calPreview) to { ask(c.str("url").orEmpty()) { preview = c.id to it } },
                    stringResource(R.string.w_refreshNow) to { ui.attempt(context) { val r = ui.repo.call("api/calendar/refresh", "POST", obj("id" to c.id)).obj(); again++; ui.repo.needEvents(ui.today, addDays(ui.today, 14), true); r.rows("errors").firstOrNull()?.let { ui.say(calError(context, it.str("error").orEmpty())) } } },
                    stringResource(R.string.delete) to { val was = ui.settings.rows("calendars"); ui.saveSettings("calendars" to was.filter { it.id != c.id }); ui.undo(context.getString(R.string.deleted, n)) { ui.saveSettings("calendars" to was) } },
                ), danger = stringResource(R.string.delete))
            }
            preview?.takeIf { it.first == c.id }?.let { found(it.second) }
        }
    }
    Card(title = stringResource(R.string.w_settingsUi_calAddTitle)) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Field(name, { name = it.take(40) }, stringResource(R.string.w_calName), placeholder = stringResource(R.string.w_calNamePh))
            Field(url, { url = it.trim(); preview = null }, stringResource(R.string.w_calUrl), type = KeyboardType.Uri, placeholder = "https://…/basic.ics")
            preview?.takeIf { it.first.isEmpty() }?.let { found(it.second) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Primary(stringResource(if (busy) R.string.w_calChecking else R.string.w_calAdd), { ask(url) { r ->
                    ui.repo.edit("settings") { it.with("calendars" to it.rows("calendars") + obj("id" to uid(), "name" to name.trim().ifEmpty { hostOf(url) }, "url" to url)) }
                    ui.say(context.resources.getQuantityString(R.plurals.w_calAdded, r.int("upcoming") ?: 0, r.int("upcoming") ?: 0)); name = ""; url = ""; preview = null; again++
                    ui.repo.needEvents(ui.today, addDays(ui.today, 14), true)
                } }, enabled = url.isNotBlank() && !busy)
                Secondary(stringResource(R.string.w_calPreview), { ask(url) { preview = "" to it } }, enabled = url.isNotBlank() && !busy)
            }
        }
    }
}

/** How long ago, in the phone's words. */
fun ago(context: Context, ms: Long): String = if (System.currentTimeMillis() - ms < 60_000) context.getString(R.string.w_auth_justNow) else android.text.format.DateUtils.getRelativeTimeSpanString(ms, System.currentTimeMillis(), android.text.format.DateUtils.MINUTE_IN_MILLIS).toString()
fun ago(context: Context, iso: String?): String = millis(iso)?.let { ago(context, it) }.orEmpty()

// ---- data and help ----

/** The preferences a reset touches; what the person wrote stays. */
private val PREFERENCES = listOf("smartTaskSyntax", "newTaskPosition", "dateFormat", "dailyWorkloadHours", "interruptionReserve", "warnTimeZoneChange", "spellcheckNotes", "quietHours", "quietAfterShutdown", "defaultBlockMinutes", "appointmentBuffer", "suggestBreakAfter", "startScreen", "weekStart", "reviewDay", "timeFormat", "workDays", "phoneQuickCapture", "weeklyMail", "features", "wholeDay", "defaultTaskReminder", "reminders", "notify", "unifiedTasks", "carryTasks", "dayStart")

@Composable private fun Data(ui: Ui) {
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    var restoring by remember { mutableStateOf<JsonObject?>(null) }
    var tasks by remember { mutableStateOf(false) }
    var focus by remember { mutableStateOf(false) }
    var resetting by remember { mutableStateOf(false) }
    var touring by remember { mutableStateOf(false) }
    fun export(name: String, type: String, make: (List<JsonObject>, JsonObject) -> String) = ui.attempt(context) { val all = if (ui.planner.local) ui.planner.localExport() else ui.repo.call("api/export").obj(); share(context, name, type, make(all.rows("docs"), all).toByteArray()) }
    val open = rememberFile(arrayOf("application/json", "*/*")) { _, bytes ->
        val data = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(bytes.decodeToString()) as JsonObject }.getOrNull()
        val key = Regex("(day:\\d{4}-\\d{2}-\\d{2}|week:\\d{4}-W\\d{2}|month:\\d{4}-\\d{2}|quarter:\\d{4}-Q[1-4]|year:\\d{4}|[a-z]+)")
        if (data != null && data.rows("docs").isNotEmpty() && data.rows("docs").all { key.matches(it.str("key").orEmpty()) && it.child("value") != null }) restoring = data else ui.say(R.string.w_restoreError)
    }
    Card(title = stringResource(R.string.w_settingsUi_downloadTitle)) {
        Line(stringResource(R.string.w_settingsUi_downloadBackup), stringResource(R.string.w_settingsUi_downloadHints_json), onClick = { export("shutdown-complete-${ui.today}.json", "application/json") { _, all -> all.toString() } })
        Line(stringResource(R.string.w_settingsUi_downloadMarkdown), stringResource(R.string.w_settingsUi_downloadHints_markdown), onClick = { export("shutdown-complete.md", "text/markdown") { d, _ -> markdownOf(context, d) } })
        Line(stringResource(R.string.w_settingsUi_downloadBlocks), stringResource(R.string.w_settingsUi_downloadHints_blocks), onClick = { export("shutdown-complete-blocks.csv", "text/csv") { d, _ -> blocksCsv(context, d) } })
        Line(stringResource(R.string.w_settingsUi_downloadMetrics), stringResource(R.string.w_settingsUi_downloadHints_metrics), onClick = { export("shutdown-complete-metrics.csv", "text/csv") { d, _ -> metricsCsv(context, d) } })
        Line(stringResource(R.string.w_publication_focusCsvTitle), stringResource(R.string.w_publication_focusCsvAbout), onClick = { focus = true })
        if (ui.on("grades")) Line(stringResource(R.string.w_settingsUi_downloadGrades), stringResource(R.string.w_settingsUi_downloadHints_grades), onClick = { share(context, "shutdown-complete-grades.csv", "text/csv", gradesCsv(context, ui.doc("courses")).toByteArray()) })
        if (ui.on("bills")) Line(stringResource(R.string.w_settingsUi_downloadBills), stringResource(R.string.w_settingsUi_downloadHints_bills), onClick = { share(context, "shutdown-complete-bills.csv", "text/csv", billsCsv(context, ui.doc("bills")).toByteArray()) })
    }
    Card(title = stringResource(R.string.w_settingsUi_importTitle)) {
        Line(stringResource(R.string.w_settingsUi_importApps), stringResource(R.string.w_settingsUi_importAppsHint), onClick = { tasks = true })
        Line(stringResource(R.string.w_settingsUi_importRestore), stringResource(R.string.w_settingsUi_importRestoreHint), onClick = open)
    }
    Card {
        Line(stringResource(R.string.w_showTour), stringResource(R.string.w_tourAbout), onClick = { touring = true })
        Line(stringResource(R.string.w_reviewSetup), onClick = { ui.saveSettings("setupDone" to false, "tourDone" to false, "setupAgain" to true) })
        Line(stringResource(R.string.w_auth_source), stringResource(R.string.w_auth_sourceAbout), onClick = { uri.openUri(SOURCE) })
        Line(stringResource(R.string.w_settingsSuggestions_reset), stringResource(R.string.w_settingsSuggestions_resetAbout), danger = true, onClick = { resetting = true })
    }
    if (touring) TourSheet { touring = false }
    if (tasks) TaskImportSheet(ui) { tasks = false }
    if (resetting) Confirm(stringResource(R.string.w_settingsSuggestions_reset), stringResource(R.string.w_settingsSuggestions_resetAbout), stringResource(R.string.w_settingsDraft_reset), true, { resetting = false }) {
        val was = ui.settings
        ui.repo.edit("settings") { s -> s.patch(PREFERENCES.associateWith { null } + mapOf("startHour" to 9, "endHour" to 17)) }
        ui.undo(context.getString(R.string.w_settingsSuggestions_reset)) { ui.repo.edit("settings") { s -> s.patch((PREFERENCES + "startHour" + "endHour").associateWith { was[it] }) } }
    }
    if (focus) Sheet({ focus = false }, stringResource(R.string.w_publication_focusCsvTitle)) {
        var from by remember { mutableStateOf<String?>(addDays(ui.today, -30)) }
        var to by remember { mutableStateOf<String?>(ui.today) }
        DateField(stringResource(R.string.w_publication_focusCsvFrom), from, { from = it })
        DateField(stringResource(R.string.w_publication_focusCsvTo), to, { to = it })
        Primary(stringResource(R.string.w_publication_focusCsvDownload), { focus = false; export("shutdown-complete-focus.csv", "text/csv") { d, _ -> focusCsv(context, d, from.orEmpty(), to ?: "9") } }, Modifier.fillMaxWidth(), enabled = (from ?: "") <= (to ?: "9"))
    }
    restoring?.let { data ->
        val docs = data.rows("docs")
        val days = docs.mapNotNull { it.str("key")?.takeIf { k -> k.startsWith("day:") }?.drop(4) }.sorted()
        Sheet({ restoring = null }, stringResource(R.string.w_restorePreview)) {
            Text(stringResource(R.string.w_restoreCount, docs.size))
            Muted("${stringResource(R.string.w_restoreDates)}: " + if (days.isEmpty()) stringResource(R.string.w_restoreNoDays) else rangeText(context, days.first(), days.last()))
            Text(stringResource(R.string.w_restoreWarning), color = ink.negative)
            Primary(stringResource(R.string.w_restoreConfirm), { restoring = null; ui.attempt(context) { if (ui.planner.local) ui.repo.importLocal(docs) else { ui.repo.call("api/import", "POST", data); ui.repo.syncSoon() }; ui.say(context.getString(R.string.w_restoreCount, docs.size)) } }, Modifier.fillMaxWidth())
        }
    }
}
