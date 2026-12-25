package sc.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import sc.app.ui.*
import sc.core.featureOn

class MainActivity : ComponentActivity() {
    /** Where a notification, the widget, a shortcut or a share leads; taken once. */
    private var request by mutableStateOf<Pair<String, String>?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) read(intent)
        setContent { PlannerTheme { Root(repo, request) { request = null } } }
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); read(intent) }

    private fun read(intent: Intent) {
        val action = intent.action.orEmpty()
        if (action == Intent.ACTION_SEND) request = "add" to listOfNotNull(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TEXT)).distinct().joinToString(" ").replace(Regex("\\s+"), " ").take(500)
        else if (action.startsWith(OPEN)) request = action.removePrefix(OPEN) to ""
    }

    companion object { const val OPEN = "sc.app.OPEN." }
}

private enum class Tab(val id: String, val label: Int, val icon: ImageVector, val feature: String? = null) {
    Today("today", R.string.tab_today, Icons.Day),
    Tasks("tasks", R.string.tab_tasks, Icons.Tasks, "inbox"),
    Focus("focus", R.string.tab_focus, Icons.Focus),
    Habits("habits", R.string.tab_habits, Icons.Habits, "habits"),
    Shutdown("shutdown", R.string.tab_shutdown, Icons.Power),
}

@Composable private fun Root(repo: Repo, request: Pair<String, String>?, onTaken: () -> Unit) {
    val planner by repo.state.collectAsStateWithLifecycle()
    if (!planner.signedIn) return Surface(Modifier.fillMaxSize(), color = ink.ground) { Login(repo, planner.expired) }

    var tab by rememberSaveable { mutableStateOf(Tab.Today) }
    var date by rememberSaveable { mutableStateOf<String?>(null) }
    var account by rememberSaveable { mutableStateOf(false) }
    var adding by rememberSaveable { mutableStateOf<String?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val ui = Ui(repo, planner, snackbar, scope, stringResource(R.string.undo)) { account = true }

    LaunchedEffect(request) {
        val (where, text) = request ?: return@LaunchedEffect
        if (where == "add") adding = text else Tab.entries.find { it.id == where }?.let { tab = it; date = null }
        onTaken()
    }
    // while the planner is on screen, what other devices change shows up by itself
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) { owner.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { repo.syncSoon(); delay(60_000) } } }
    BackHandler(tab != Tab.Today || date != null) { if (tab == Tab.Today) date = null else tab = Tab.Today }

    Scaffold(
        containerColor = ink.ground,
        snackbarHost = { SnackbarHost(snackbar) },
        floatingActionButton = {
            if (tab == Tab.Today) FloatingActionButton({ adding = "" }, containerColor = ink.primary, contentColor = ink.onPrimary, shape = MaterialTheme.shapes.large) { Icon(Icons.Plus, stringResource(R.string.add_task)) }
        },
        bottomBar = {
            NavigationBar(containerColor = ink.surface, tonalElevation = 0.dp) {
                for (t in Tab.entries) if (t.feature == null || featureOn(planner.settings, t.feature)) NavigationBarItem(
                    tab == t, { if (tab == t && t == Tab.Today) date = null; tab = t }, { Icon(t.icon, null) }, label = { Text(stringResource(t.label), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelSmall) },
                    colors = NavigationBarItemDefaults.colors(selectedIconColor = ink.text, selectedTextColor = ink.text, indicatorColor = ink.raised, unselectedIconColor = ink.muted, unselectedTextColor = ink.muted),
                )
            }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            ConflictCard(repo, planner)
            when (tab) {
                Tab.Today -> Today(ui, date ?: planner.today, { date = it.takeIf { d -> d != planner.today } }, { tab = Tab.Focus })
                Tab.Tasks -> Tasks(ui)
                Tab.Focus -> FocusScreen(ui)
                Tab.Habits -> Habits(ui)
                Tab.Shutdown -> Shutdown(ui)
            }
        }
    }
    if (account) AccountSheet(repo, planner) { account = false }
    adding?.let { text -> Sheet({ adding = null }, stringResource(R.string.add_task)) { QuickAdd(ui, initial = text, focus = true) { adding = null } } }
}
