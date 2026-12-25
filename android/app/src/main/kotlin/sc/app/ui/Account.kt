package sc.app.ui

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import okhttp3.HttpUrl
import sc.app.*
import sc.app.R

@Composable fun Login(repo: Repo, expired: Boolean) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var address by rememberSaveable { mutableStateOf(repo.account.url) }
    var email by rememberSaveable { mutableStateOf(repo.account.email) }
    val password = rememberTextFieldState()
    var code by remember { mutableStateOf("") }
    var second by remember { mutableStateOf<Pair<HttpUrl, String>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun submit() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            var found = second != null
            try {
                val step = second
                if (step != null) repo.signIn(step.first, repo.login2fa(step.first, step.second, code))
                else {
                    val url = repo.find(address)
                    found = true
                    val (token, ticket) = repo.login(url, email, password.text.toString())
                    if (token != null) repo.signIn(url, token) else if (ticket != null) second = url to ticket else error = context.getString(R.string.error_server)
                }
            } catch (x: Refused) {
                error = context.getString(when (x.code) {
                    "wrong" -> R.string.error_wrong
                    "bad-code" -> R.string.error_code
                    "too-many" -> R.string.error_many
                    "unverified" -> R.string.error_unverified
                    "pending" -> R.string.error_pending
                    "expired" -> R.string.error_expired
                    else -> if (found) R.string.error_server else R.string.error_address
                })
                if (x.code == "expired") second = null
            } catch (_: java.io.IOException) {
                error = context.getString(if (found) R.string.error_connection else R.string.error_address)
            } finally { busy = false }
        }
    }

    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically)) {
        Image(painterResource(R.drawable.ic_logo), null, Modifier.size(44.dp))
        Text(stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium)
        Muted(stringResource(if (expired) R.string.login_expired else R.string.login_intro))
        if (second == null) {
            Line(address, { address = it }, stringResource(R.string.server_address), KeyboardType.Uri, placeholder = "plan.example.org")
            if (address.trim().startsWith("http://")) Muted(stringResource(R.string.http_warning))
            Line(email, { email = it }, stringResource(R.string.email), KeyboardType.Email, ContentType.Username)
            OutlinedSecureTextField(password, Modifier.fillMaxWidth().semantics { contentType = ContentType.Password }, label = { Text(stringResource(R.string.password)) }, shape = MaterialTheme.shapes.small,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done), onKeyboardAction = { submit() })
        } else {
            Muted(stringResource(R.string.code_intro))
            Line(code, { code = it }, stringResource(R.string.code), KeyboardType.Text, ContentType.SmsOtpCode, last = true, onDone = ::submit)
        }
        error?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Assertive }, color = ink.negative) }
        Primary(stringResource(if (busy) R.string.signing_in else R.string.sign_in), ::submit, Modifier.fillMaxWidth(), enabled = !busy && if (second != null) code.isNotBlank() else address.isNotBlank() && email.isNotBlank() && password.text.isNotEmpty())
        if (second != null) Quiet(stringResource(R.string.back), { second = null; code = "" })
    }
}

@Composable private fun Line(value: String, onChange: (String) -> Unit, label: String, type: KeyboardType, content: ContentType? = null, placeholder: String? = null, last: Boolean = false, onDone: () -> Unit = {}) = OutlinedTextField(
    value, onChange, Modifier.fillMaxWidth().then(if (content != null) Modifier.semantics { contentType = content } else Modifier), label = { Text(label) }, placeholder = placeholder?.let { { Text(it) } }, singleLine = true, shape = MaterialTheme.shapes.small,
    keyboardOptions = KeyboardOptions(keyboardType = type, autoCorrectEnabled = false, imeAction = if (last) ImeAction.Done else ImeAction.Next),
    keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { onDone() }),
)

/** The account, how the exchange with the server stands, and signing out. */
@Composable fun AccountSheet(repo: Repo, planner: Planner, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var sure by remember { mutableStateOf(false) }
    Sheet(onClose, repo.account.name.ifEmpty { repo.account.email }) {
        Column {
            Muted(repo.account.email)
            Muted(repo.account.url.removeSuffix("/"))
        }
        Text(when {
            planner.link == Link.Working -> stringResource(R.string.syncing)
            planner.link == Link.Refused -> stringResource(R.string.sync_refused)
            planner.pending > 0 -> pluralStringResource(R.plurals.pending, planner.pending, planner.pending)
            planner.link == Link.Offline -> stringResource(R.string.offline)
            else -> stringResource(R.string.up_to_date)
        })
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Secondary(stringResource(R.string.sync_now), { repo.syncSoon() })
            Quiet(stringResource(R.string.sign_out), { sure = true }, color = ink.negative)
        }
        val context = LocalContext.current
        val widgets = remember { AppWidgetManager.getInstance(context) }
        if (widgets.isRequestPinAppWidgetSupported) Secondary(stringResource(R.string.add_widget), { widgets.requestPinAppWidget(ComponentName(context, PlanWidgetReceiver::class.java), null, null) })
        Muted(stringResource(R.string.version, BuildConfig.VERSION_NAME))
    }
    if (sure) AlertDialog({ sure = false }, containerColor = ink.surface, shape = MaterialTheme.shapes.large,
        title = { Text(stringResource(R.string.sign_out_ask), style = MaterialTheme.typography.titleMedium) },
        text = { Text(if (planner.pending > 0) pluralStringResource(R.plurals.sign_out_pending, planner.pending, planner.pending) else stringResource(R.string.sign_out_text)) },
        confirmButton = { Quiet(stringResource(R.string.sign_out), { sure = false; onClose(); scope.launch { repo.signOut() } }, color = ink.negative) },
        dismissButton = { Quiet(stringResource(R.string.cancel), { sure = false }) })
}

/** Two devices changed the same thing: the person picks whose stays. */
@Composable fun ConflictCard(repo: Repo, planner: Planner) {
    val key = planner.conflicts.firstOrNull() ?: return
    val context = LocalContext.current
    val what = if (key.startsWith("day:")) dateText(context, key.drop(4), "EEEEdMMMM") else stringResource(R.string.tab_tasks)
    Card(Modifier.padding(horizontal = 16.dp).padding(top = 12.dp)) {
        Text(stringResource(R.string.conflict, what))
        Row { Quiet(stringResource(R.string.keep_mine), { repo.resolve(key, true) }); Quiet(stringResource(R.string.take_theirs), { repo.resolve(key, false) }) }
    }
}
