package sc.app.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

/** The planner's own metrics: name and unit in the app's language. */
val METRIC_WORDS: Map<String, Pair<Int, Int>> = mapOf(
    "deep" to (R.string.kind_deep to R.string.unit_h), "words" to (R.string.w_defaults_metrics_words_name to R.string.w_defaults_metrics_words_unit),
    "exercise" to (R.string.w_defaults_metrics_exercise_name to R.string.w_defaults_metrics_exercise_unit), "read" to (R.string.w_defaults_metrics_read_name to R.string.w_defaults_metrics_read_unit), "sleep" to (R.string.w_defaults_metrics_sleep_name to R.string.w_defaults_metrics_sleep_unit),
    "meditate" to (R.string.w_defaults_metrics_meditate_name to R.string.w_defaults_metrics_meditate_unit), "nophone" to (R.string.w_defaults_metrics_nophone_name to R.string.w_defaults_metrics_nophone_unit), "journal" to (R.string.w_defaults_metrics_journal_name to R.string.w_defaults_metrics_journal_unit),
)
private val HINTS = mapOf("deep" to R.string.w_welcome_metricHints_deep, "words" to R.string.w_welcome_metricHints_words, "exercise" to R.string.w_welcome_metricHints_exercise, "read" to R.string.w_welcome_metricHints_read, "sleep" to R.string.w_welcome_metricHints_sleep, "meditate" to R.string.w_welcome_metricHints_meditate, "nophone" to R.string.w_welcome_metricHints_nophone, "journal" to R.string.w_welcome_metricHints_journal)
private val TARGETS = mapOf("deep" to 3, "words" to 500)

private class Use(val id: String, val name: Int, val hint: Int, val preset: String, val metrics: List<String>, val activities: List<String>)
private val USES = listOf(
    Use("school", R.string.w_welcome_uses_school, R.string.w_welcome_usesHint_school, "study", listOf("deep"), listOf("study", "exams")),
    Use("work", R.string.w_welcome_uses_work, R.string.w_welcome_usesHint_work, "work", listOf("deep"), listOf("meetings")),
    Use("personal", R.string.w_welcome_uses_personal, R.string.w_welcome_usesHint_personal, "life", listOf("exercise", "sleep"), listOf("routines")),
    Use("projects", R.string.w_welcome_uses_projects, R.string.w_welcome_usesHint_projects, "work", listOf("deep", "words"), listOf("make")),
)

/** Three short questions before the first day: what the planner is for, which hours, what to keep count of. */
@Composable fun Welcome(ui: Ui) {
    val context = LocalContext.current
    val s = ui.settings
    val again = s.flag("setupAgain")
    var step by rememberSaveable { mutableIntStateOf(0) }
    var name by rememberSaveable { mutableStateOf(ui.repo.displayName) }
    var uses by rememberSaveable { mutableStateOf(s.child("profile")?.strings("uses").orEmpty()) }
    var start by rememberSaveable { mutableIntStateOf(s.int("startHour") ?: 9) }
    var end by rememberSaveable { mutableIntStateOf(s.int("endHour") ?: 17) }
    // until the person picks some, the answers bring their own
    var picked by rememberSaveable { mutableStateOf(if (again) s.rows("metrics").map { it.id }.filter { it in METRIC_WORDS } else null) }
    val chosen = picked ?: USES.filter { it.id in uses }.flatMap { it.metrics }.distinct()

    fun finish(skip: Boolean) {
        val called = name.trim()
        if (!ui.planner.local && !skip && called.isNotEmpty() && called != ui.repo.displayName) ui.attempt(context, { true }) { ui.repo.call("api/account", "PATCH", obj("name" to called)); ui.repo.refreshMe() }
        ui.repo.edit("settings") { old ->
            val profile = if (ui.planner.local && !skip) old.with("localName" to called) else old
            val base = profile.with("setupDone" to true, "tourDone" to true, "setupAgain" to false, "setupAt" to if (again) old["setupAt"] else ui.today, "lang" to (old.str("lang") ?: locale(context).language))
            if (skip) return@edit base
            var features: JsonObject = if (again) old.child("features") ?: obj() else obj().patch(FEATURE_IDS.associateWith { it in setOf("inbox", "habits", "metrics", "sounds") })
            USES.filter { it.id in uses }.forEach { features = withPreset(features, it.preset) }
            val was = old.rows("metrics")
            val metrics = METRIC_WORDS.keys.filter { it in chosen }.map { id -> was.find { it.id == id } ?: METRIC_WORDS.getValue(id).let { (n, u) -> obj("id" to id, "name" to context.getString(n), "unit" to context.getString(u), "kind" to if (id in TARGETS) "number" else "check", "target" to (TARGETS[id] ?: kotlinx.serialization.json.JsonNull)) } } + was.filter { it.id !in METRIC_WORDS }
            val counts = metrics.find { it.id == "deep" } ?: metrics.find { it.str("kind") == "number" }
            base.with("features" to features, "startHour" to start, "endHour" to end, "metrics" to metrics, "focus" to old.child("focus")?.with("metricId" to counts?.id.orEmpty()),
                "profile" to obj("uses" to uses, "activities" to USES.filter { it.id in uses }.flatMap { it.activities }.distinct(), "together" to (old.child("profile")?.bool("together") ?: true)))
        }
    }

    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding().padding(horizontal = 20.dp)) {
        Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp)) { repeat(3) { Box(Modifier.size(width = if (it == step) 28.dp else 10.dp, height = 6.dp).clip(CircleShape).background(if (it <= step) ink.primary else ink.control)) } }
            Quiet(stringResource(if (again) R.string.w_welcome_cancel else R.string.w_welcome_skip), { finish(true) }, color = ink.muted)
        }
        AnimatedContent(step, Modifier.weight(1f), transitionSpec = { (fadeIn() + slideInHorizontally { it / 8 * if (targetState > initialState) 1 else -1 }) togetherWith fadeOut() }, label = "step") { at ->
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                when (at) {
                    0 -> {
                        Title(if (again) stringResource(R.string.w_welcome_againTitle) else stringResource(R.string.w_welcome_helloNoName), stringResource(if (again) R.string.w_welcome_againBody else R.string.w_welcome_helloBody))
                        Field(name, { name = it.take(80) }, stringResource(R.string.w_welcome_nameLabel), placeholder = stringResource(R.string.w_welcome_namePh), onDone = {})
                        Text(stringResource(R.string.w_welcome_useTitle), Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleMedium)
                        USES.forEach { u -> Pick(stringResource(u.name), stringResource(u.hint), u.id in uses) { uses = if (u.id in uses) uses - u.id else uses + u.id } }
                    }
                    1 -> {
                        Title(stringResource(R.string.w_welcome_dayTitle), stringResource(R.string.w_welcome_dayBody))
                        Choices { listOf(Triple(R.string.w_welcome_days_early, 6, 14), Triple(R.string.w_welcome_days_school, 8, 18), Triple(R.string.w_welcome_days_office, 9, 17), Triple(R.string.w_welcome_days_late, 12, 22), Triple(R.string.w_welcome_days_long, 7, 23)).forEach { (n, a, b) -> Choice(stringResource(n), start == a && end == b) { start = a; end = b } } }
                        Card { Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                            TimeStepper(stringResource(R.string.starts), start * 60, { start = it / 60 }, Modifier.weight(1f), 60, 0..((end - 1) * 60))
                            TimeStepper(stringResource(R.string.w_welcome_shutdownAt), end * 60, { end = it / 60 }, Modifier.weight(1f), 60, ((start + 1) * 60)..1440)
                        } }
                        if (end - start > 12) Muted(stringResource(R.string.w_welcome_longDay))
                    }
                    else -> {
                        Title(stringResource(R.string.w_welcome_trackTitle), stringResource(R.string.w_welcome_trackBody))
                        METRIC_WORDS.forEach { (id, n) -> Pick(stringResource(n.first), stringResource(HINTS.getValue(id)), id in chosen) { picked = if (id in chosen) chosen - id else chosen + id } }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (step > 0) Secondary(stringResource(R.string.back), { step-- })
            Primary(stringResource(if (step == 2) R.string.w_welcome_finish else R.string.w_welcome_next), { if (step == 2) finish(false) else step++ }, Modifier.weight(1f), enabled = step > 0 || again || uses.isNotEmpty())
        }
    }
}

@Composable private fun Title(title: String, body: String) = Column(Modifier.padding(bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Text(title, style = MaterialTheme.typography.headlineMedium); Muted(body) }

@Composable private fun Pick(title: String, sub: String, on: Boolean, onToggle: () -> Unit) = Row(
    Modifier.fillMaxWidth().clip(MaterialTheme.shapes.medium).background(ink.surface).toggleable(on, role = Role.Checkbox) { onToggle() }.padding(16.dp), verticalAlignment = Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f).padding(end = 12.dp)) { Text(title, style = MaterialTheme.typography.titleMedium); Small(sub) }
    Tick(on)
}

/** What each part of the planner is for, a page at a time; it opens once after a first setup and again from the settings. */
private val TOUR = listOf(
    Triple(Icons.Day, R.string.w_tour_0_title, R.string.w_tour_0_body), Triple(Icons.Week, R.string.w_tour_1_title, R.string.plan_hint), Triple(Icons.Revise, R.string.w_tour_2_title, R.string.w_tour_2_body), Triple(Icons.Plus, R.string.w_tour_3_title, R.string.w_tour_3_body),
    Triple(Icons.Metrics, R.string.w_tour_4_title, R.string.w_tour_4_body), Triple(Icons.Focus, R.string.w_tour_5_title, R.string.w_tour_5_body), Triple(Icons.Quarter, R.string.w_tour_6_title, R.string.w_tour_6_body), Triple(Icons.Habits, R.string.w_tour_7_title, R.string.w_tour_7_body), Triple(Icons.Power, R.string.w_tour_8_title, R.string.w_tour_8_body),
)
@Composable fun TourSheet(onClose: () -> Unit) {
    val pages = rememberPagerState { TOUR.size }
    val scope = rememberCoroutineScope()
    val last = pages.currentPage == TOUR.lastIndex
    Sheet(onClose, stringResource(R.string.w_tourSettings)) {
        HorizontalPager(pages, Modifier.fillMaxWidth(), pageSpacing = 20.dp, verticalAlignment = Alignment.Top) { i ->
            val (icon, title, body) = TOUR[i]
            Column(Modifier.fillMaxWidth().heightIn(min = 230.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(56.dp).clip(MaterialTheme.shapes.medium).background(ink.raised), contentAlignment = Alignment.Center) { Icon(icon, null, tint = ink.hue) }
                Text(stringResource(title), style = MaterialTheme.typography.headlineSmall)
                Text(stringResource(body), color = ink.muted)
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) { TOUR.indices.forEach { Box(Modifier.size(width = if (it == pages.currentPage) 18.dp else 6.dp, height = 6.dp).clip(CircleShape).background(if (it == pages.currentPage) ink.primary else ink.control)) } }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!last) Quiet(stringResource(R.string.w_tourSkip), onClose, color = ink.muted)
            Primary(stringResource(if (last) R.string.w_tourDone else R.string.w_tourNext), { if (last) onClose() else scope.launch { pages.animateScrollToPage(pages.currentPage + 1) } }, Modifier.weight(1f))
        }
    }
}
