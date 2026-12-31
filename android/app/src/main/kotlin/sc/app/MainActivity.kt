package sc.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import sc.app.ui.*
import sc.core.*

class MainActivity : ComponentActivity() {
    /** Where a notification, the widget, a shortcut or a share leads; taken once. */
    private var request by mutableStateOf<Pair<String, String>?>(null)

    /** What the browser brought back from signing in; taken once. */
    private var code by mutableStateOf<String?>(null)

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Look.inLanguage(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) read(intent)
        setContent {
            val planner by repo.state.collectAsStateWithLifecycle()
            val theme by Look.theme.collectAsStateWithLifecycle()
            LaunchedEffect(theme) {
                val style = when (theme) {
                    "light" -> SystemBarStyle.light(0, 0)
                    "dark" -> SystemBarStyle.dark(0)
                    else -> SystemBarStyle.auto(0, android.graphics.Color.argb(0x80, 0x1b, 0x1b, 0x1b))
                }
                enableEdgeToEdge(style, style)
            }
            // the account's language wins once it is known, as on the web
            val lang = planner.settings.str("lang")?.takeIf { planner.available }
            LaunchedEffect(lang) { if (lang != null && Look.setLanguage(this@MainActivity, lang)) recreate() }
            val s = planner.settings
            PlannerTheme(theme, s.str("accent"), s.str("textSize"), s.str("density") == "compact") { Root(repo, planner, request, code, { code = null }) { request = null } }
        }
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); read(intent) }

    private fun read(intent: Intent) {
        val action = intent.action.orEmpty()
        if (action == Intent.ACTION_SEND) request = "add" to listOfNotNull(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TEXT)).distinct().joinToString(" ").replace(Regex("\\s+"), " ").take(500)
        else if (action == Intent.ACTION_VIEW) intent.data?.getQueryParameter("code")?.let { code = it }
        else if (action.startsWith(OPEN)) {
            val taskId = intent.data?.takeIf { it.scheme == "sc" && it.authority == "task" }?.lastPathSegment
            request = action.removePrefix(OPEN) to taskId.orEmpty()
        }
    }

    companion object { const val OPEN = "sc.app.OPEN." }
}

@Composable private fun Root(repo: Repo, planner: Planner, request: Pair<String, String>?, code: String?, onCode: () -> Unit, onTaken: () -> Unit) {
    if (!planner.available) return Surface(Modifier.fillMaxSize(), color = ink.ground) { Login(repo, planner.expired, code, onCode) }
    val s = planner.settings
    val nav = rememberSaveable(saver = Nav.Saver) { Nav(listOf(request?.first?.takeIf { Place.of(it) != null } ?: if (s.str("startScreen") == "day") "day" else "home")) }
    var reminderTask by rememberSaveable { mutableStateOf<String?>(null) }
    var adding by rememberSaveable { mutableStateOf<String?>(null) }
    var more by remember { mutableStateOf(false) }
    var toured by remember { mutableStateOf(Look.said("tour")) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val ui = Ui(repo, planner, nav, snackbar, scope, stringResource(R.string.undo))

    LaunchedEffect(request) {
        val (where, text) = request ?: return@LaunchedEffect
        reminderTask = text.takeIf { it.isNotEmpty() && (where == "inbox" || where.startsWith("day/")) }
        when (where) { "add" -> adding = text; "today" -> nav.tab("day"); "tasks" -> nav.tab("inbox"); else -> if (Place.of(where) != null) nav.tab(where) }
        onTaken()
    }
    // while the planner is on screen, what other devices change shows up by itself
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner, planner.local) { if (!planner.local) owner.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { repo.syncSoon(); delay(60_000) } } }
    BackHandler(nav.stack.size > 1 || nav.route != "home") { nav.back() }

    // a new account sets up its days first; an account that took the web's tour never sees this
    if ("settings" in planner.docs && !s.flag("setupDone") && !s.flag("tourDone")) return Surface(Modifier.fillMaxSize(), color = ink.ground) { Welcome(ui) }

    Scaffold(
        containerColor = ink.ground,
        snackbarHost = { SnackbarHost(snackbar) { Snackbar(it, shape = MaterialTheme.shapes.small, containerColor = ink.primary, contentColor = ink.onPrimary, actionColor = ink.onPrimary) } },
        bottomBar = {
            val capsule = s.child("nav")?.flag("capsule") == true
            val timed = Place.of(nav.route) != Place.Focus && ui.on("focus") && activeFocus(planner.doc("day:${planner.focusDay}")) != null
            @Composable fun bar() = BottomBar(nav, s, { adding = "" }) { more = true }
            // on its side a phone has no height to spare: the timer stands beside the bar
            if (timed && isFlat) Surface(color = if (capsule) androidx.compose.ui.graphics.Color.Transparent else ink.surface) { Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { bar() }
                MiniTimer(ui, Modifier.navigationBarsPadding().padding(end = 12.dp).width(270.dp))
            } } else Column {
                if (timed) MiniTimer(ui, Modifier.padding(horizontal = 12.dp).padding(top = 6.dp, bottom = if (capsule) 0.dp else 8.dp))
                bar()
            }
        },
    ) { pad ->
        // a capsule floats: nothing is kept free behind it, the screen runs on to the edge
        val floats = s.child("nav")?.flag("capsule") == true
        val room = if (floats) PaddingValues(top = pad.calculateTopPadding()) else pad
        androidx.compose.runtime.CompositionLocalProvider(LocalBarSpace provides if (floats) pad.calculateBottomPadding() else 0.dp) { Column(Modifier.fillMaxSize().padding(room).consumeWindowInsets(pad)) {
            Notices(ui)
            val states = rememberSaveableStateHolder()
            AnimatedContent(nav.route, Modifier.weight(1f).fillMaxWidth(), transitionSpec = {
                val way = nav.way
                if (way == 0) fadeIn(tween(200, 60)) togetherWith fadeOut(tween(90))
                else (fadeIn(tween(220, 40)) + slideInHorizontally(tween(260)) { it / 9 * way }) togetherWith (fadeOut(tween(110)) + slideOutHorizontally(tween(260)) { -it / 9 * way })
            }, label = "screen") { route -> states.SaveableStateProvider(route) { Show(ui, route) } }
        } }
    }
    if (more) MoreSheet(ui, nav) { more = false }
    reminderTask?.let { id ->
        val plan = nav.route.takeIf { it.startsWith("day/") }?.drop(4)
        val tasks = when {
            plan != null -> planner.doc("day:$plan")?.rows("tasks")
            nav.route == "inbox" && ui.on("inbox") -> planner.inbox.rows("items")
            else -> null
        }
        val task = tasks?.find { it.id == id }
        key(nav.route, id) {
            when {
                task == null -> LaunchedEffect(Unit) { reminderTask = null }
                plan != null -> DayTaskSheet(ui, plan, task) { reminderTask = null }
                else -> TaskSheet(ui, task) { reminderTask = null }
            }
        }
    }
    // once, after a first setup
    if (s.str("setupAt") == ui.today && !toured) TourSheet { Look.say("tour"); toured = true }
    adding?.let { text -> Sheet({ adding = null }, stringResource(R.string.add_task)) { QuickAdd(ui, initial = text, focus = true) { adding = null } } }
}

@Composable private fun Show(ui: Ui, route: String) {
    val parts = route.split('/')
    val arg = parts.getOrNull(1)
    // a part that is turned off has no screen; its address leads to the overview
    val place = Place.of(route)?.takeIf { it.shown(ui.settings) }
    when (if (place == null) "home" else parts[0]) {
        "day" -> Today(ui, arg ?: ui.today)
        "week" -> Week(ui, arg ?: ui.thisWeek)
        "plan" -> WeekPlan(ui, arg ?: ui.thisWeek)
        "review" -> WeekReview(ui, arg ?: ui.thisWeek)
        "month" -> Month(ui, arg ?: monthOf(ui.today))
        "quarter" -> Quarter(ui, arg ?: quarterOf(ui.today))
        "year" -> Year(ui, arg ?: ui.today.take(4))
        "agenda" -> Agenda(ui, arg ?: ui.today)
        "focus" -> FocusScreen(ui)
        "inbox" -> Tasks(ui, arg)
        "boards" -> Boards(ui)
        "project" -> Project(ui, arg.orEmpty(), false, parts.getOrNull(2), parts.getOrNull(3))
        "team" -> Project(ui, arg.orEmpty(), true, parts.getOrNull(2), parts.getOrNull(3))
        "habits" -> Habits(ui)
        "metrics" -> Metrics(ui)
        "countdown" -> Countdowns(ui)
        "grades" -> Grades(ui, arg)
        "timeReport" -> TimeReport(ui)
        "routines" -> Routines(ui, arg)
        "bills" -> Bills(ui)
        "values" -> Values(ui, arg ?: ui.thisWeek)
        "shutdown" -> Shutdown(ui, arg ?: ui.today)
        "templates" -> Templates(ui)
        "search" -> Search(ui)
        "settings", "personalize", "account", "server" -> Settings(ui, route)
        else -> Overview(ui)
    }
}

/** The overview, three places of the person's own choice, and the rest. Adding a task stands out: it is the one thing always at hand. */
@Composable private fun BottomBar(nav: Nav, s: JsonObject, onAdd: () -> Unit, onMore: () -> Unit) {
    val here = Place.of(nav.route)
    val slots = Place.bar(s)
    val capsule = s.child("nav")?.flag("capsule") == true
    val outer = if (capsule) Modifier.navigationBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp) else Modifier
    Dense { Surface(modifier = outer, color = ink.surface, shape = if (capsule) CircleShape else androidx.compose.ui.graphics.RectangleShape,
        shadowElevation = if (capsule) 3.dp else 0.dp, border = if (capsule) floatEdge else null) {
        Row(Modifier.fillMaxWidth().then(if (capsule) Modifier else Modifier.navigationBarsPadding()).height(64.dp).padding(horizontal = if (capsule) 10.dp else 6.dp), verticalAlignment = Alignment.CenterVertically) {
            BarItem(Place.Home.icon, stringResource(Place.Home.label), here == Place.Home) { nav.tab("home") }
            for (id in slots) {
                val p = Place.entries.find { it.id == id }
                if (p != null) BarItem(p.icon, stringResource(p.label), here == p) { nav.tab(p.id) }
                else Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    val haptics = LocalHapticFeedback.current
                    FilledIconButton({ haptics.performHapticFeedback(HapticFeedbackType.ContextClick); onAdd() }, Modifier.size(48.dp), shape = CircleShape, colors = IconButtonDefaults.filledIconButtonColors(ink.primary, ink.onPrimary)) { Icon(Icons.Plus, stringResource(R.string.w_quickCapture_title), Modifier.size(26.dp)) }
                }
            }
            BarItem(Icons.Menu, stringResource(R.string.w_nav_more), here != Place.Home && here?.id !in slots, onMore)
        }
    } }
}

@Composable private fun RowScope.BarItem(icon: ImageVector, label: String, on: Boolean, onClick: () -> Unit) = Column(
    Modifier.weight(1f).fillMaxHeight().selectable(on, interactionSource = remember { MutableInteractionSource() }, indication = ripple(bounded = false, radius = 36.dp), role = Role.Tab, onClick = onClick),
    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
) {
    val color by androidx.compose.animation.animateColorAsState(if (on) ink.text else ink.muted, label = "bar")
    Icon(icon, null, Modifier.size(23.dp), tint = color)
    Text(label, Modifier.padding(top = 3.dp, start = 2.dp, end = 2.dp), color = color, style = MaterialTheme.typography.labelSmall, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
    Box(Modifier.padding(top = 3.dp).size(4.dp).clip(CircleShape).background(if (on) ink.hue else androidx.compose.ui.graphics.Color.Transparent))
}

@Composable private fun MoreSheet(ui: Ui, nav: Nav, onClose: () -> Unit) {
    val slots = Place.bar(ui.settings)
    val rest = Place.entries.filter { it != Place.Home && it.shown(ui.settings) && it.id !in slots }
    Sheet(onClose, stringResource(R.string.w_nav_more)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            rest.chunked(3).forEach { row ->
                Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { p ->
                        Surface({ onClose(); if (p.id != Place.of(nav.route)?.id) nav.go(p.id) }, Modifier.weight(1f).fillMaxHeight(), shape = MaterialTheme.shapes.medium, color = ink.raised) {
                            Column(Modifier.heightIn(min = 84.dp).padding(horizontal = 6.dp, vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically)) {
                                Icon(p.icon, null, tint = ink.text)
                                Text(stringResource(p.label), style = MaterialTheme.typography.labelMedium, color = ink.text, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

/** What has to be said on every screen: a clash between devices, a changed time zone, the owner's announcement. */
@Composable private fun Notices(ui: Ui) {
    ConflictCard(ui.repo, ui.planner)
    var note by remember { mutableStateOf(Look.zoneChange(ui.repo)) }
    note?.let { (was, now) ->
        if (ui.settings.bool("warnTimeZoneChange") != false) Card(Modifier.padding(horizontal = 16.dp).padding(top = 12.dp)) {
            Text("$was → $now", style = MaterialTheme.typography.titleSmall)
            Muted(stringResource(R.string.w_researchSettings_zoneExplanation))
            Quiet(stringResource(R.string.ok), { Look.zoneSeen(ui.repo); note = null })
        }
    }
    val said by ui.repo.announcement.collectAsStateWithLifecycle()
    said?.let { text -> Card(Modifier.padding(horizontal = 16.dp).padding(top = 12.dp)) { Text(text); Quiet(stringResource(R.string.ok), { ui.repo.dismissAnnouncement() }) } }
}
