package sc.app.ui

import android.content.Context
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SecureTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl
import sc.app.*
import sc.app.R
import sc.core.*
import java.util.TimeZone

@Composable fun Login(repo: Repo, expired: Boolean, code: String?, onCode: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var address by rememberSaveable { mutableStateOf(repo.account.url) }
    var verified by remember { mutableStateOf<HttpUrl?>(null) }
    var email by remember { mutableStateOf(repo.account.email) }
    val password = remember { androidx.compose.foundation.text.input.TextFieldState() }
    val uri = LocalUriHandler.current
    val browserCode = code
    @Suppress("NAME_SHADOWING") var code by remember { mutableStateOf("") }
    var second by remember { mutableStateOf<Pair<HttpUrl, String>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // "in", "new" for an account to be made, "forgot" for a link to a new password
    var mode by remember { mutableStateOf("in") }
    var invite by remember { mutableStateOf("") }
    var told by remember { mutableStateOf<String?>(null) }

    // back from the browser
    LaunchedEffect(browserCode) {
        if (browserCode == null) return@LaunchedEffect
        busy = true
        error = null
        try { repo.browserSignedIn(browserCode) } catch (_: Refused) { error = context.getString(R.string.error_expired) } catch (_: java.io.IOException) { error = context.getString(R.string.error_connection) } finally { busy = false; onCode() }
    }
    fun browser() {
        val server = verified ?: return
        busy = true
        error = null
        scope.launch { try { uri.openUri(repo.browserSignIn(server)) } catch (_: Exception) { error = context.getString(R.string.error_address) } finally { busy = false } }
    }

    val ready = when {
        verified == null -> address.isNotBlank()
        second != null -> code.isNotBlank()
        else -> email.isNotBlank() && (mode == "forgot" || password.text.isNotEmpty())
    }

    fun submit() {
        if (busy || !ready) return
        busy = true
        error = null
        scope.launch {
            val server = verified
            val found = server != null
            try {
                if (server == null) {
                    verified = repo.find(address)
                    return@launch
                }
                val step = second
                if (step != null) repo.signIn(step.first, repo.login2fa(step.first, step.second, code))
                else {
                    val url = server
                    val lang = locale(context).language
                    if (mode == "forgot") { told = context.getString(if (repo.forgot(url, email, lang)) R.string.w_auth_linkSent else R.string.no_mail); return@launch }
                    if (mode == "new") {
                        val (made, waits) = repo.register(url, email, password.text.toString(), invite.trim().substringAfter("invite=").substringBefore('&').ifEmpty { null }, lang)
                        if (made != null) repo.signIn(url, made) else { password.edit { replace(0, length, "") }; invite = ""; told = if (waits == "verify") context.getString(R.string.w_auth_checkInboxBody, email.trim()) else context.getString(R.string.w_auth_pendingBody); mode = "in" }
                        return@launch
                    }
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
                    "signups-closed" -> R.string.w_auth_errors_signups_closed
                    "invite-invalid" -> R.string.w_auth_errors_invite_invalid
                    "domain" -> R.string.w_auth_errors_domain
                    "mail-setup" -> R.string.w_auth_errors_mail_setup
                    else -> PROBLEMS[x.code] ?: if (found) R.string.error_server else R.string.error_address
                })
                if (x.code == "expired") second = null
            } catch (_: java.io.IOException) {
                error = context.getString(if (found) R.string.error_connection else R.string.error_address)
            } finally { busy = false }
        }
    }

    fun back() {
        if (busy) return
        error = null
        told = null
        when {
            second != null -> { second = null; code = "" }
            mode != "in" -> { mode = "in"; invite = ""; password.edit { replace(0, length, "") } }
            else -> {
                verified = null
                password.edit { replace(0, length, "") }
                email = ""
            }
        }
    }
    androidx.activity.compose.BackHandler(verified != null) { back() }
    val server = verified
    val checking = server == null
    val challenge = second != null
    val heading = when {
        checking -> R.string.connect_title
        challenge -> R.string.confirm_code_title
        mode == "new" -> R.string.w_auth_register
        mode == "forgot" -> R.string.w_auth_forgotTitle
        else -> R.string.sign_in
    }
    val action = when {
        checking -> if (busy) R.string.checking_server else R.string.connect_server
        challenge -> R.string.confirm_code
        mode == "new" -> if (busy) R.string.w_auth_registering else R.string.w_auth_register
        mode == "forgot" -> R.string.w_auth_sendLink
        else -> if (busy) R.string.signing_in else R.string.sign_in
    }
    val scroll = rememberScrollState()
    LaunchedEffect(server, mode, challenge) { scroll.scrollTo(0) }
    Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding(), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 448.dp).fillMaxWidth().verticalScroll(scroll).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Logo(Modifier.size(36.dp))
                Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.height(4.dp))
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(heading), style = MaterialTheme.typography.headlineMedium)
                when {
                    checking -> Muted(stringResource(R.string.connect_hint))
                    challenge -> Muted(stringResource(R.string.code_intro))
                    mode == "new" -> Muted(stringResource(R.string.register_intro))
                    mode == "forgot" -> Muted(stringResource(R.string.w_auth_forgotSub))
                    expired -> Muted(stringResource(R.string.login_expired))
                }
            }
            if (server != null) {
                androidx.compose.material3.Surface(shape = MaterialTheme.shapes.large, color = ink.surface) {
                    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f).padding(vertical = 10.dp)) {
                            Small(stringResource(R.string.server_address))
                            Text(server.toString().trimEnd('/'), style = MaterialTheme.typography.bodyMedium)
                        }
                        if (!challenge && mode == "in") Quiet(stringResource(R.string.switch_server), ::back, enabled = !busy)
                    }
                }
            }
            told?.let { Card { Text(it) } }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                when {
                    checking -> {
                        Entry(address, { address = it; error = null }, stringResource(R.string.server_address), KeyboardType.Uri,
                            placeholder = "plan.example.org", last = true, onDone = ::submit, enabled = !busy)
                        if (address.trim().startsWith("http://", true)) Muted(stringResource(R.string.http_warning))
                    }
                    challenge -> Entry(code, { code = it }, stringResource(R.string.code), KeyboardType.Text, ContentType.SmsOtpCode, last = true, onDone = ::submit)
                    else -> {
                        Entry(email, { email = it }, stringResource(R.string.email), KeyboardType.Email, ContentType.Username,
                            last = mode == "forgot", onDone = ::submit)
                        if (mode != "forgot") SecureTextField(password, Modifier.fillMaxWidth().semantics { contentType = ContentType.Password },
                            label = { Text(stringResource(R.string.password)) }, shape = MaterialTheme.shapes.medium, colors = loginColors(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done), onKeyboardAction = { submit() })
                        if (mode == "new") {
                            Small(stringResource(R.string.w_auth_policyNote_basic))
                            Entry(invite, { invite = it }, stringResource(R.string.invite_link), KeyboardType.Uri, last = true, onDone = ::submit)
                        }
                    }
                }
            }
            error?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Assertive }, color = ink.negative) }
            Primary(stringResource(action), ::submit, Modifier.fillMaxWidth(), enabled = !busy && ready)
            if (checking) {
                androidx.compose.material3.HorizontalDivider(color = ink.border)
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Secondary(stringResource(R.string.local_start), {
                        busy = true
                        scope.launch { try { repo.openLocal() } finally { busy = false } }
                    }, Modifier.fillMaxWidth(), enabled = !busy)
                    Small(stringResource(R.string.local_hint))
                }
            } else if (!challenge && mode == "in") {
                Secondary(stringResource(R.string.w_signInWithPasskey), ::browser, Modifier.fillMaxWidth(), enabled = !busy)
                if (!expired) FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Quiet(stringResource(R.string.w_auth_register), { password.edit { replace(0, length, "") }; mode = "new"; error = null; told = null }, enabled = !busy)
                    Quiet(stringResource(R.string.w_auth_forgot), { mode = "forgot"; error = null; told = null }, color = ink.muted, enabled = !busy)
                }
            } else if (!checking) Quiet(stringResource(R.string.back), ::back, enabled = !busy)
        }
    }
}

@Composable private fun Entry(value: String, onChange: (String) -> Unit, label: String, type: KeyboardType, content: ContentType? = null, placeholder: String? = null, last: Boolean = false, onDone: () -> Unit = {}, enabled: Boolean = true) = TextField(
    value, onChange, Modifier.fillMaxWidth().then(if (content != null) Modifier.semantics { contentType = content } else Modifier), label = { Text(label) }, placeholder = placeholder?.let { { Text(it) } }, singleLine = true, enabled = enabled, shape = MaterialTheme.shapes.medium, colors = loginColors(),
    keyboardOptions = KeyboardOptions(keyboardType = type, autoCorrectEnabled = false, imeAction = if (last) ImeAction.Done else ImeAction.Next),
    keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { onDone() }),
)

private val BOX = PathParser().parsePathString("M144 52H64a20 20 0 0 0-20 20v112a20 20 0 0 0 20 20h112a20 20 0 0 0 20-20v-40").toPath()
private val TICK = PathParser().parsePathString("M72 124l36 36 106-106").toPath()
/** The mark in the theme chosen in the app, which can differ from the phone's. */
@Composable private fun Logo(modifier: Modifier) {
    val box = ink.text
    val tick = ink.hue
    Canvas(modifier) {
        val stroke = Stroke(30f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        scale(size.width / 256, Offset.Zero) { drawPath(BOX, box, style = stroke); drawPath(TICK, tick, style = stroke) }
    }
}
@Composable private fun loginColors() = TextFieldDefaults.colors(focusedContainerColor = ink.surface, unfocusedContainerColor = ink.surface, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, focusedLabelColor = ink.muted, unfocusedLabelColor = ink.muted)

/** What the server's error words mean to the person. */
private val PROBLEMS = mapOf(
    "wrong" to R.string.w_emailChange_errors_wrong, "too-many" to R.string.error_many, "bad-code" to R.string.error_code, "taken" to R.string.w_auth_errors_taken, "invalid-email" to R.string.w_auth_errors_invalid_email, "email-same" to R.string.w_emailChange_errors_email_same,
    "email-send-failed" to R.string.w_emailChange_errors_email_send_failed, "smtp-disabled" to R.string.w_emailChange_mailRequired, "weak-short" to R.string.w_auth_errors_weak_short, "weak-upper" to R.string.w_auth_errors_weak_upper, "weak-lower" to R.string.w_auth_errors_weak_lower, "weak-digit" to R.string.w_auth_errors_weak_digit,
    "weak-special" to R.string.w_auth_errors_weak_special, "weak-common" to R.string.w_auth_errors_weak_common, "weak-personal" to R.string.w_auth_errors_weak_personal, "weak-pattern" to R.string.w_auth_errors_weak_guessable, "weak-guessable" to R.string.w_auth_errors_weak_guessable, "weak-email" to R.string.w_auth_errors_weak_personal,
    "own-password" to R.string.w_auth_errors_own_password, "same" to R.string.w_auth_errors_same, "last-admin" to R.string.w_accountManagement_lastAdmin, "name" to R.string.w_auth_errors_name, "expired" to R.string.w_auth_errors_expired,
)
/** Asks the server for something that changes the account, and says it when that goes wrong. */
fun Ui.ask(context: Context, words: Map<String, Int> = emptyMap(), block: suspend () -> Unit) = attempt(context, { x -> (words[x.code] ?: PROBLEMS[x.code])?.let { say(it) } != null }, block)

/** A password or another secret; dots, and never kept by the screen. */
@Composable fun Secret(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, fresh: Boolean = false) = TextField(value, onChange, modifier.fillMaxWidth().semantics { contentType = if (fresh) ContentType.NewPassword else ContentType.Password }, label = { Text(label) }, singleLine = true,
    visualTransformation = PasswordVisualTransformation(), shape = MaterialTheme.shapes.small, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
    colors = TextFieldDefaults.colors(focusedContainerColor = ink.raised, unfocusedContainerColor = ink.raised, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, focusedLabelColor = ink.muted, unfocusedLabelColor = ink.muted))

/** A device's name as the server noted it, in the phone's language. */
private fun deviceName(context: Context, name: String): String = Regex("(Browser|Chrome|Edge|Firefox|Safari)(?: on (Windows|Mac|Linux|Android|iPhone))?").matchEntire(name)?.let { m ->
    val browser = if (m.groupValues[1] == "Browser") context.getString(R.string.w_browserName) else m.groupValues[1]
    if (m.groupValues[2].isEmpty()) browser else context.getString(R.string.w_deviceOn, browser, m.groupValues[2])
} ?: name

/** Who the person is here, how they sign in, and where they are signed in. */
@Composable fun AccountSettings(ui: Ui) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = ui.repo
    val me by repo.me.collectAsStateWithLifecycle()
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    var again by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { repo.refreshMe() }
    Card(title = stringResource(R.string.w_settingGroups_profile)) {
        Line(stringResource(R.string.w_settingsUi_nameTitle), stringResource(R.string.w_settingsUi_nameAbout), repo.account.name, onClick = { open = "name" })
        Line(stringResource(R.string.w_settingsUi_emailTitle), if (me.flag("mail")) repo.account.email else stringResource(R.string.w_emailChange_mailRequired), onClick = if (me.flag("mail")) ({ open = "email" }) else null)
    }
    Card(title = stringResource(R.string.w_settingGroups_security)) {
        Line(stringResource(R.string.w_auth_changePassword), stringResource(R.string.w_settingsUi_passwordAbout), onClick = { open = "password" })
        Line(stringResource(R.string.w_auth_twoStep), if (me.flag("totp")) pluralStringResource(R.plurals.w_auth_recoveryLeft, me.int("recoveryLeft") ?: 0, me.int("recoveryLeft") ?: 0) else stringResource(R.string.w_settingsUi_twoStepAbout), stringResource(if (me.flag("totp")) R.string.w_auth_twoOn else R.string.w_auth_twoOff), onClick = { open = if (me.flag("totp")) "two" else "scan" })
    }
    val keys = (rememberCall(ui, "api/account/passkeys", again = again) as? JsonArray)?.filterIsInstance<JsonObject>().orEmpty()
    if (keys.isNotEmpty()) Card(title = stringResource(R.string.w_passkeys_title)) {
        var renaming by remember { mutableStateOf<JsonObject?>(null) }
        keys.forEach { k ->
            val name = deviceName(context, k.str("name").orEmpty())
            Line(name, k.str("lastUsed")?.let { stringResource(R.string.w_auth_passkeyLast, ago(context, it)) } ?: stringResource(R.string.w_auth_passkeyNever), end = {
                Menu(stringResource(R.string.more_for, name), listOf(stringResource(R.string.w_accountTools_rename) to { renaming = k }, stringResource(R.string.delete) to { ui.ask(context) { repo.call("api/account/passkeys/${k.id}", "DELETE"); again++ } }), danger = stringResource(R.string.delete))
            })
        }
        renaming?.let { k -> Sheet({ renaming = null }, stringResource(R.string.w_accountTools_passkeyName)) {
            var name by remember { mutableStateOf(k.str("name").orEmpty()) }
            Field(name, { name = it.take(60) }, stringResource(R.string.w_accountTools_passkeyName))
            Primary(stringResource(R.string.save), { renaming = null; ui.ask(context) { repo.call("api/account/passkeys/${k.id}", "PATCH", obj("name" to name.trim())); again++ } }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
        } }
    }
    val uri = LocalUriHandler.current
    // made in the browser, where a passkey belongs to the server's address
    Card { Line(stringResource(R.string.w_passkeys_add), stringResource(R.string.passkey_browser), onClick = { uri.openUri(repo.account.url.trimEnd('/') + "/settings/account#a-pk") }) }
    val sessions = (rememberCall(ui, "api/account/sessions", again = again) as? JsonArray)?.filterIsInstance<JsonObject>().orEmpty()
    Card(title = stringResource(R.string.w_auth_sessions), trailing = sessions.size.takeIf { it > 0 }?.toString()) {
        sessions.forEach { x ->
            Line(deviceName(context, x.str("device").orEmpty()), "${stringResource(R.string.w_auth_lastActive, ago(context, x.str("lastSeen")))} · ${x.str("ip").orEmpty()}", end = {
                if (x.flag("current")) Small(stringResource(R.string.w_auth_thisDevice), color = ink.hue) else Quiet(stringResource(R.string.w_auth_signOutDevice), { ui.ask(context) { repo.call("api/account/sessions/${x.id}", "DELETE"); again++ } })
            })
        }
        if (sessions.size > 1) Secondary(stringResource(R.string.w_auth_signOutOthers), { ui.ask(context) { repo.call("api/account/sessions/others", "POST"); again++ } }, Modifier.padding(top = 8.dp))
    }
    Card {
        Line(stringResource(R.string.sign_out), stringResource(R.string.sign_out_text), icon = Icons.Power, onClick = { open = "out" }, end = {})
        Line(stringResource(R.string.w_auth_deleteTitle), stringResource(R.string.w_settingsUi_deleteAbout), danger = true, onClick = { open = "delete" })
    }
    val close = { open = null }
    when (open) {
        "name" -> Sheet(close, stringResource(R.string.w_settingsUi_nameTitle)) {
            var name by remember { mutableStateOf(repo.account.name) }
            Field(name, { name = it.take(80) }, stringResource(R.string.w_auth_name))
            Primary(stringResource(R.string.save), { close(); ui.ask(context) { repo.call("api/account", "PATCH", obj("name" to name.trim())); repo.refreshMe(); ui.say(R.string.w_auth_saved) } }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
        }
        "email" -> Sheet(close, stringResource(R.string.w_settingsUi_emailTitle)) {
            var email by remember { mutableStateOf("") }
            var password by remember { mutableStateOf("") }
            Muted(repo.account.email)
            Field(email, { email = it.trim() }, stringResource(R.string.w_emailChange_newAddress), type = KeyboardType.Email)
            Secret(password, { password = it }, stringResource(R.string.w_auth_currentPassword))
            Primary(stringResource(R.string.w_emailChange_send), { ui.ask(context) { repo.call("api/account/email", "POST", obj("email" to email, "current" to password)); close(); ui.say(R.string.w_emailChange_sent) } }, Modifier.fillMaxWidth(), enabled = "@" in email && password.isNotEmpty())
        }
        "password" -> Sheet(close, stringResource(R.string.w_auth_changePassword)) {
            var now by remember { mutableStateOf("") }
            var next by remember { mutableStateOf("") }
            Secret(now, { now = it }, stringResource(R.string.w_auth_currentPassword))
            Secret(next, { next = it }, stringResource(R.string.w_auth_newPassword), fresh = true)
            Small(stringResource(if (me.str("policy") == "strong") R.string.w_auth_policyNote_strong else R.string.w_auth_policyNote_basic))
            Primary(stringResource(R.string.w_auth_changePassword), { ui.ask(context) { repo.call("api/account/password", "POST", obj("current" to now, "password" to next)); close(); again++; ui.say(R.string.w_auth_passwordChanged) } }, Modifier.fillMaxWidth(), enabled = now.isNotEmpty() && next.length >= 8)
        }
        "scan", "two" -> TwoStep(ui, me.flag("totp"), close)
        "out" -> Confirm(stringResource(R.string.sign_out_ask), if (ui.planner.pending > 0) pluralStringResource(R.plurals.sign_out_pending, ui.planner.pending, ui.planner.pending) else stringResource(R.string.sign_out_text), stringResource(R.string.sign_out), true, close) { scope.launch { repo.signOut() } }
        "delete" -> Sheet(close, stringResource(R.string.w_auth_deleteTitle)) {
            var password by remember { mutableStateOf("") }
            Text(stringResource(R.string.w_auth_deleteAbout))
            Quiet(stringResource(R.string.w_accountTools_exportFirst), { close(); ui.go("settings/data") })
            Secret(password, { password = it }, stringResource(R.string.w_auth_passwordToConfirm))
            Danger(stringResource(R.string.w_auth_deleteConfirm), { ui.ask(context) { repo.call("api/account/delete", "POST", obj("password" to password)); close(); repo.signOut() } }, Modifier.fillMaxWidth(), enabled = password.isNotEmpty())
        }
    }
}

/** A code from an authenticator app after the password: turned on, renewed, turned off. */
@Composable private fun TwoStep(ui: Ui, on: Boolean, onClose: () -> Unit) {
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    var setup by remember { mutableStateOf<JsonObject?>(null) }
    var codes by remember { mutableStateOf<List<String>?>(null) }
    var code by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    if (!on) LaunchedEffect(Unit) { ui.ask(context) { setup = ui.repo.call("api/account/totp/start", "POST").obj() } }
    Sheet(onClose, stringResource(if (codes != null) R.string.w_auth_recoveryTitle else R.string.w_auth_twoStep)) {
        val list = codes
        if (list != null) {
            Text(stringResource(R.string.w_auth_recoveryBody))
            Text(list.joinToString("\n"), style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Secondary(stringResource(R.string.w_auth_copy), { copy(context, list.joinToString("\n")); ui.say(R.string.w_auth_copied) })
                Secondary(stringResource(R.string.w_auth_download), { share(context, "shutdown-complete-recovery-codes.txt", "text/plain", list.joinToString("\n").toByteArray()) })
            }
            Primary(stringResource(R.string.w_auth_done), onClose, Modifier.fillMaxWidth())
        } else if (on) {
            Secret(password, { password = it }, stringResource(R.string.w_auth_passwordToConfirm))
            Primary(stringResource(R.string.w_auth_newCodes), { ui.ask(context) { codes = ui.repo.call("api/account/totp/recovery", "POST", obj("password" to password)).obj().strings("recoveryCodes"); ui.repo.refreshMe() } }, Modifier.fillMaxWidth(), enabled = password.isNotEmpty())
            Danger(stringResource(R.string.w_auth_turnOff), { ui.ask(context) { ui.repo.call("api/account/totp/disable", "POST", obj("password" to password)); ui.repo.refreshMe(); onClose() } }, Modifier.fillMaxWidth(), enabled = password.isNotEmpty())
        } else {
            val s = setup ?: return@Sheet Muted(stringResource(R.string.w_auth_loading))
            // the authenticator is on this phone: its app takes the key by itself
            Text(stringResource(R.string.two_step_here))
            Primary(stringResource(R.string.two_step_open), { runCatching { uri.openUri(s.str("uri").orEmpty()) }.onFailure { ui.say(R.string.two_step_none) } }, Modifier.fillMaxWidth())
            Muted(stringResource(R.string.w_auth_orKey))
            Row(verticalAlignment = Alignment.CenterVertically) { Text(s.str("secret").orEmpty().chunked(4).joinToString(" "), Modifier.weight(1f)); Quiet(stringResource(R.string.w_auth_copy), { copy(context, s.str("secret").orEmpty()); ui.say(R.string.w_auth_copied) }) }
            Field(code, { code = it.filter(Char::isDigit).take(6) }, stringResource(R.string.w_auth_code), type = KeyboardType.Number)
            Primary(stringResource(R.string.w_auth_confirmCode), { ui.ask(context) { codes = ui.repo.call("api/account/totp/enable", "POST", obj("code" to code)).obj().strings("recoveryCodes"); ui.repo.refreshMe() } }, Modifier.fillMaxWidth(), enabled = code.length == 6)
        }
    }
}

/** Something shown once: a password for an app, a token, an invite's address. */
@Composable fun Once(ui: Ui, title: String, text: String, about: String, onClose: () -> Unit) {
    val context = LocalContext.current
    Sheet(onClose, title) {
        androidx.compose.foundation.text.selection.SelectionContainer { Text(text, style = MaterialTheme.typography.titleMedium) }
        Muted(about)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Primary(stringResource(R.string.w_auth_copy), { copy(context, text); ui.say(R.string.w_auth_copied) }); Secondary(stringResource(R.string.share), { sendText(context, text) }) }
    }
}

/** What other apps may see and do: a calendar address, app passwords for task apps, tokens for scripts, a Nextcloud. */
@Composable fun TaskApps(ui: Ui) {
    val context = LocalContext.current
    var again by remember { mutableIntStateOf(0) }
    var open by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableStateOf<Triple<String, String, String>?>(null) }
    val feed = rememberCall(ui, "api/account/calendar-feed", again = again)
    val dav = rememberCall(ui, "api/account/app-passwords", again = again).obj()
    val tokens = rememberCall(ui, "api/account/api-tokens", again = again).obj()
    val cloud = rememberCall(ui, "api/account/nextcloud", again = again)
    val active = feed is JsonObject

    Card(title = stringResource(R.string.w_publication_title), trailing = if (feed == null) null else stringResource(if (active) R.string.w_settingsUi_on else R.string.w_settingsUi_off)) {
        Muted(stringResource(R.string.w_settingsUi_publishAbout))
        Secondary(stringResource(if (active) R.string.w_settingsUi_edit else R.string.w_settingsUi_setUp), { open = "feed" }, Modifier.padding(top = 10.dp), enabled = feed != null)
    }
    Card(title = stringResource(R.string.w_dav_appsTitle)) {
        Muted(stringResource(R.string.w_settingsUi_davAbout))
        if (dav.isNotEmpty()) {
            Line(stringResource(R.string.w_dav_serverAddress), dav.str("url"), onClick = { copy(context, dav.str("url").orEmpty()); ui.say(R.string.w_dav_copied) }, end = { Small(stringResource(R.string.w_dav_copy)) })
            Line(stringResource(R.string.w_dav_userName), dav.str("user"), onClick = { copy(context, dav.str("user").orEmpty()); ui.say(R.string.w_dav_copied) }, end = { Small(stringResource(R.string.w_dav_copy)) })
        }
        dav.rows("passwords").forEach { p -> Line(p.str("name").orEmpty(), p.str("lastUsed")?.let { stringResource(R.string.w_dav_lastUsed, ago(context, it)) } ?: stringResource(R.string.w_dav_neverUsed), end = { Tool(Icons.Close, stringResource(R.string.w_dav_revoke, p.str("name").orEmpty()), { ui.ask(context) { ui.repo.call("api/account/app-passwords/${p.id}", "DELETE"); again++ } }, tint = ink.muted) }) }
        Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Secondary(stringResource(R.string.w_dav_makePassword), { open = "dav" })
            if (dav.rows("passwords").size > 1) Quiet(stringResource(R.string.w_accountTools_revokeAll), { open = "dav-all" }, color = ink.negative)
        }
    }
    Card(title = stringResource(R.string.w_dav_apiTokensTitle)) {
        Muted(stringResource(R.string.w_settingsUi_apiTokensAbout))
        if (tokens.isNotEmpty()) Line(stringResource(R.string.w_dav_apiTokensEndpoint), tokens.str("url"), onClick = { copy(context, tokens.str("url").orEmpty()); ui.say(R.string.w_dav_copied) }, end = { Small(stringResource(R.string.w_dav_copy)) })
        tokens.rows("tokens").forEach { t -> Line(t.str("name").orEmpty(), "${stringResource(if (t.str("scope") == "read") R.string.w_dav_apiScopeReadShort else R.string.w_dav_apiScopeCaptureShort)} · ${t.str("lastUsed")?.let { stringResource(R.string.w_dav_lastUsed, ago(context, it)) } ?: stringResource(R.string.w_dav_neverUsed)}", end = { Tool(Icons.Close, stringResource(R.string.w_dav_apiTokenRevoke, t.str("name").orEmpty()), { ui.ask(context) { ui.repo.call("api/account/api-tokens/${t.id}", "DELETE"); again++ } }, tint = ink.muted) }) }
        Secondary(stringResource(R.string.w_dav_apiTokenMake), { open = "token" }, Modifier.padding(top = 10.dp))
    }
    val link = cloud as? JsonObject
    fun failed(code: String?) = when (code) { "url" -> R.string.w_dav_errors_url; "missing" -> R.string.w_dav_errors_missing; "private" -> R.string.w_dav_errors_private; "conflict" -> R.string.w_dav_errors_conflict; "unreachable" -> R.string.w_dav_errors_unreachable; "auth" -> R.string.w_dav_errors_auth; "report" -> R.string.w_dav_errors_report; "mkcalendar" -> R.string.w_dav_errors_mkcalendar; "no-caldav" -> R.string.w_dav_errors_no_caldav; "busy" -> R.string.w_dav_errors_busy; "too-many" -> R.string.error_many; else -> R.string.w_dav_errors_failed }
    fun nextcloud(path: String, method: String, body: JsonObject? = null) = ui.attempt(context, { ui.say(failed(it.code)); true }) { 
        ui.repo.call("api/account/nextcloud$path", method, body); again++; open = null
        // what came from there is on the server now: the lists and the day show it at once
        ui.repo.syncSoon(); ui.repo.needEvents(ui.today, addDays(ui.today, 14), true)
    }
    Card(title = stringResource(R.string.w_dav_ncTitle)) {
        if (link == null) {
            Muted(stringResource(R.string.w_settingsUi_ncAbout))
            Secondary(stringResource(R.string.w_settingsUi_setUp), { open = "cloud" }, Modifier.padding(top = 10.dp), enabled = cloud != null)
        } else {
            Text(stringResource(R.string.w_dav_linkedTo, link.str("url").orEmpty()))
            Small(listOfNotNull(stringResource(R.string.w_dav_as, link.str("username").orEmpty()), pluralStringResource(R.plurals.w_dav_listsN, link.int("lists") ?: 0, link.int("lists") ?: 0), link.str("lastSync")?.let { stringResource(R.string.w_dav_synced, ago(context, it)) }).joinToString(" · "))
            link.str("error")?.let { Small(stringResource(failed(it)), color = ink.negative) }
            SwitchRow(stringResource(R.string.w_dav_planSync), link.flag("plan"), { on -> nextcloud("/calendars", "PUT", obj("plan" to on, "timezone" to TimeZone.getDefault().id)) }, stringResource(R.string.w_dav_planSyncAbout))
            if (link.rows("calendars").isNotEmpty()) {
                Text(stringResource(R.string.w_dav_ncCalendars), Modifier.padding(top = 10.dp), style = MaterialTheme.typography.titleSmall)
                Small(stringResource(R.string.w_dav_ncCalendarsAbout))
                link.rows("calendars").forEach { c -> SwitchRow(c.str("name").orEmpty(), c.flag("shown"), { on -> nextcloud("/calendars", "PUT", obj("id" to c.id, "shown" to on, "timezone" to TimeZone.getDefault().id)) }) }
                Rule()
            }
            link.rows("routes").forEach { l -> SwitchRow(l.str("name").orEmpty(), l.flag("published"), { on -> nextcloud("/lists/${l.id}", "PUT", obj("published" to on)) }, stringResource(R.string.w_dav_publishDirect)) }
            link.rows("history").firstOrNull()?.let { run ->
                Rule()
                Line(stringResource(R.string.w_dav_syncLog_last), stringResource(if (run.flag("ok")) R.string.w_dav_syncLog_success else R.string.w_dav_syncLog_failed), ago(context, run.str("at")), onClick = { open = "log" })
            }
            Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Secondary(stringResource(R.string.w_dav_syncNow), { nextcloud("/sync", "POST") })
                Quiet(stringResource(R.string.w_dav_unlink), { nextcloud("", "DELETE") }, color = ink.negative)
            }
        }
    }
    val close = { open = null }
    when (open) {
        "feed" -> Sheet(close, stringResource(R.string.w_publication_title)) {
            val was = feed.obj()
            var busy by remember { mutableStateOf(was.int("busy") == 1) }
            var tasks by remember { mutableStateOf(was.int("tasks") == 1) }
            var bills by remember { mutableStateOf(was.int("bills") == 1) }
            var grades by remember { mutableStateOf(was.int("assessments") == 1) }
            Muted(stringResource(R.string.w_publication_about))
            Segments(listOf(false to stringResource(R.string.w_publication_fullDetails), true to stringResource(R.string.w_publication_busyOnly)), busy, { busy = it })
            if (!busy) Column {
                SwitchRow(stringResource(R.string.w_publication_tasks), tasks, { tasks = it })
                SwitchRow(stringResource(R.string.w_publication_bills), bills, { bills = it }, stringResource(R.string.w_publication_billsAbout))
                SwitchRow(stringResource(R.string.w_publication_assessments), grades, { grades = it }, stringResource(R.string.w_publication_assessmentsAbout))
            }
            val title = stringResource(R.string.w_publication_title)
            val about = stringResource(R.string.w_publication_about)
            Primary(stringResource(if (active) R.string.w_publication_renew else R.string.w_publication_create), { ui.ask(context) {
                val r = ui.repo.call("api/account/calendar-feed", "POST", obj("timezone" to (was.str("timezone") ?: TimeZone.getDefault().id), "busy" to busy, "tasks" to tasks, "bills" to bills, "assessments" to grades)).obj()
                close(); again++; shown = Triple(title, ui.repo.account.url.removeSuffix("/") + r.str("path"), about)
            } }, Modifier.fillMaxWidth())
            if (active) Quiet(stringResource(R.string.w_publication_disable), { ui.ask(context) { ui.repo.call("api/account/calendar-feed", "DELETE"); close(); again++ } }, color = ink.negative)
        }
        "dav", "token" -> Sheet(close, stringResource(if (open == "dav") R.string.w_dav_makePassword else R.string.w_dav_apiTokenMake)) {
            val token = open == "token"
            var name by remember { mutableStateOf("") }
            var scope by remember { mutableStateOf("capture") }
            Field(name, { name = it.take(80) }, stringResource(if (token) R.string.w_dav_apiTokenName else R.string.w_dav_deviceName), placeholder = stringResource(if (token) R.string.w_dav_apiTokenPh else R.string.w_dav_devicePh))
            if (token) Segments(listOf("capture" to stringResource(R.string.w_dav_apiScopeCaptureShort), "read" to stringResource(R.string.w_dav_apiScopeReadShort)), scope, { scope = it })
            if (token) Small(stringResource(if (scope == "read") R.string.w_dav_apiScopeRead else R.string.w_dav_apiScopeCapture))
            Primary(stringResource(if (token) R.string.w_dav_apiTokenMake else R.string.w_dav_makePassword), { ui.ask(context) {
                val r = ui.repo.call(if (token) "api/account/api-tokens" else "api/account/app-passwords", "POST", obj("name" to name.trim(), "scope" to if (token) scope else null)).obj()
                close(); again++
                shown = Triple(context.getString(if (token) R.string.w_dav_apiTokenMadeFor else R.string.w_dav_madeFor, name.trim()), r.str(if (token) "token" else "password").orEmpty(), context.getString(if (token) R.string.w_dav_apiTokenOnlyNow else R.string.w_dav_onlyNow))
            } }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
        }
        "dav-all" -> Confirm(stringResource(R.string.w_accountTools_revokeConfirm), dav.rows("passwords").joinToString("\n") { it.str("name").orEmpty() }, stringResource(R.string.w_accountTools_revokeAll), true, close) { ui.ask(context) { ui.repo.call("api/account/app-passwords", "DELETE"); again++ } }
        "cloud" -> Sheet(close, stringResource(R.string.w_dav_ncTitle)) {
            var url by remember { mutableStateOf("") }
            var user by remember { mutableStateOf("") }
            var password by remember { mutableStateOf("") }
            Field(url, { url = it.trim() }, stringResource(R.string.w_dav_ncAddress), type = KeyboardType.Uri, placeholder = "https://cloud.example.org")
            Field(user, { user = it.trim() }, stringResource(R.string.w_dav_ncUser), type = KeyboardType.Email)
            Secret(password, { password = it }, stringResource(R.string.w_dav_ncPassword))
            Small(stringResource(R.string.w_dav_ncPasswordHint))
            Primary(stringResource(R.string.w_dav_link), { nextcloud("", "PUT", obj("url" to url, "username" to user, "password" to password.trim(), "timezone" to TimeZone.getDefault().id)) }, Modifier.fillMaxWidth(), enabled = url.isNotEmpty() && user.isNotEmpty() && password.isNotBlank())
        }
        "log" -> Sheet(close, stringResource(R.string.w_dav_syncLog_last)) {
            Small(stringResource(R.string.w_dav_syncLog_counts))
            link?.rows("history").orEmpty().forEach { run ->
                Column {
                    Text("${ago(context, run.str("at"))} · ${stringResource(if (run.flag("ok")) R.string.w_dav_syncLog_success else R.string.w_dav_syncLog_failed)}", style = MaterialTheme.typography.titleSmall)
                    run.rows("lists").forEach { l -> Line(l.str("name").orEmpty(), "${stringResource(R.string.w_dav_syncLog_received)} ${l.int("received")} · ${stringResource(R.string.w_dav_syncLog_sent)} ${l.int("sent")} · ${stringResource(R.string.w_dav_syncLog_deleted)} ${l.int("deleted")} · ${stringResource(R.string.w_dav_syncLog_skipped)} ${l.int("skipped")}") }
                    run.rows("errors").forEach { e -> Small("${e.str("title") ?: stringResource(R.string.w_dav_syncLog_unknown)} · ${stringResource(failed(e.str("reason")))}", color = ink.negative) }
                }
            }
        }
    }
    shown?.let { (title, text, about) -> Once(ui, title, text, about) { shown = null } }
}

/** Two devices changed the same thing: the person picks whose stays. */
@Composable fun ConflictCard(repo: Repo, planner: Planner) {
    val key = planner.conflicts.firstOrNull() ?: return
    val context = LocalContext.current
    val what = docName(context, key)
    Card(Modifier.padding(horizontal = 16.dp).padding(top = 12.dp)) {
        Text(stringResource(R.string.conflict, what))
        Row { Quiet(stringResource(R.string.keep_mine), { repo.resolve(key, true) }); Quiet(stringResource(R.string.take_theirs), { repo.resolve(key, false) }) }
    }
}
