package sc.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import sc.app.ui.*
import sc.core.*

/** One small thing done over whatever is on the screen: a task, a block, a line for the day, the habits. */
class QuickActivity : ComponentActivity() {
    private var what by mutableStateOf("add")
    /** Counts the openings, so that a second one begins empty. */
    private var turn by mutableIntStateOf(0)

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Look.inLanguage(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        what = intent.action.orEmpty().removePrefix(OPEN)
        setContent {
            val planner by repo.state.collectAsStateWithLifecycle()
            val theme by Look.theme.collectAsStateWithLifecycle()
            val s = planner.settings
            val scope = rememberCoroutineScope()
            val nav = remember { Nav() }
            val ui = QuickUi(this, planner, nav, scope)
            // a sheet that leads on to a screen opens the app there
            LaunchedEffect(nav.route) { if (nav.route != "home") { startActivity(Intent(this@QuickActivity, MainActivity::class.java).setAction(MainActivity.OPEN + nav.route).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish() } }
            LaunchedEffect(planner.available) { if (!planner.available) finish() }
            if (planner.available) PlannerTheme(theme, s.str("accent"), s.str("textSize"), s.str("density") == "compact") {
                key(what, turn) {
                    when (what) {
                        "block" -> QuickBlock(ui, ::finish)
                        "note" -> QuickNote(ui, ::finish)
                        "habits" -> QuickHabits(ui, ::finish)
                        else -> QuickTask(ui, ::finish)
                    }
                }
            }
        }
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); what = intent.action.orEmpty().removePrefix(OPEN); turn++ }

    companion object { const val OPEN = "sc.app.QUICK." }
}

/** The sheet is gone the moment it is done, so its last word is the system's to show. */
private class QuickUi(private val context: Context, planner: Planner, nav: Nav, scope: CoroutineScope) : Ui(context.repo, planner, nav, SnackbarHostState(), scope, "") {
    override fun undo(message: String, action: () -> Unit) = say(message)
    override fun say(message: String) = Toast.makeText(context.applicationContext, message, Toast.LENGTH_SHORT).show()
}
