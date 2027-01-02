package sc.app.ui

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import sc.app.R
import sc.app.locale
import sc.core.*
import java.time.LocalDate
import java.time.ZoneId

private fun size(context: Context, v: Double?): String {
    if (v == null) return context.getString(R.string.w_serverStatus_unknown)
    return android.text.format.Formatter.formatShortFileSize(context, v.toLong())
}

/** The server for the one who owns it: who may join, the accounts, backups, how it is doing. */
@Composable fun Server(ui: Ui) {
    val context = LocalContext.current
    val me by ui.repo.me.collectAsStateWithLifecycle()
    var part by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("people") }
    Screen(ui, stringResource(R.string.w_auth_tabServer), ui.repo.account.url.removeSuffix("/")) {
        if (!me.flag("isAdmin")) return@Screen Muted(stringResource(R.string.w_serverStatus_unknown))
        Segments(listOf("people" to stringResource(R.string.w_settingGroups_users), "backups" to stringResource(R.string.w_serverStatus_backup), "state" to stringResource(R.string.server_state), "log" to stringResource(R.string.w_settingsUi_logTitle)), part, { part = it }, Modifier.padding(bottom = 12.dp))
        when (part) { "people" -> People(ui, me.id); "backups" -> Backups(ui, context); "state" -> State(ui, context); else -> Log(ui, context) }
    }
}

@Composable private fun People(ui: Ui, mine: String) {
    val context = LocalContext.current
    var again by remember { mutableIntStateOf(0) }
    var open by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableStateOf<Triple<String, String, String>?>(null) }
    var acting by remember { mutableStateOf<Pair<JsonObject, String>?>(null) }
    val s = rememberCall(ui, "api/admin/state", again = again).obj()
    if (s.isEmpty()) return Unanswered(ui)
    fun act(path: String, method: String, body: JsonObject? = null, then: (JsonObject) -> Unit = {}) = ui.ask(context) { val r = ui.repo.call("api/admin/$path", method, body).obj(); again++; then(r); ui.repo.refreshMe() }
    val users = s.rows("users")
    val waiting = users.filter { !it.flag("approved") && !it.flag("isAdmin") }

    if (waiting.isNotEmpty()) Card(title = pluralStringResource(R.plurals.w_auth_waiting, waiting.size, waiting.size)) {
        waiting.forEach { u -> Column(Modifier.padding(vertical = 6.dp)) { Text(u.str("name").orEmpty()); Small(u.str("email").orEmpty()); Row { Quiet(stringResource(R.string.w_auth_approve), { act("users/${u.id}/approve", "POST") }); Quiet(stringResource(R.string.w_auth_decline), { act("users/${u.id}", "DELETE") }, color = ink.negative) } } }
    }
    val requests = s.rows("requests")
    if (requests.isNotEmpty()) Card(title = pluralStringResource(R.plurals.w_auth_requestsTitle, requests.size, requests.size)) {
        Small(stringResource(R.string.w_auth_requestsAbout))
        requests.forEach { q -> Column(Modifier.padding(vertical = 6.dp)) {
            Text(q.str("email").orEmpty()); Small(listOfNotNull(q.str("note")?.ifEmpty { null }, ago(context, q.str("created"))).joinToString(" · "))
            Row { Quiet(stringResource(R.string.w_auth_sendInvite), { act("requests/${q.id}/invite", "POST") { r -> shown = Triple(context.getString(R.string.w_auth_inviteMade, r.str("email").orEmpty()), r.str("link").orEmpty(), if (r.flag("sent")) context.getString(R.string.w_auth_inviteSent, r.str("email").orEmpty()) else context.getString(R.string.w_auth_inviteNotSent)) } }); Quiet(stringResource(R.string.w_auth_decline), { act("requests/${q.id}", "DELETE") }, color = ink.negative) }
        } }
    }
    Card(title = stringResource(R.string.w_settingsUi_usersTitle), trailing = users.size.toString()) {
        users.forEach { u ->
            val name = u.str("name").orEmpty()
            val tags = listOfNotNull(if (u.flag("isAdmin")) R.string.w_auth_ownerTag else null, if (u.flag("totp")) R.string.w_auth_twoTag else null, if (!u.flag("approved")) R.string.w_auth_waitingTag else null, if (u.flag("mustChange")) R.string.w_auth_mustTag else null, if (u.flag("suspended")) R.string.w_accountManagement_suspended else null).map { stringResource(it) }
            Line(name + if (tags.isEmpty()) "" else "  (${tags.joinToString(", ")})", "${u.str("email")} · ${stringResource(R.string.w_accountManagement_seen)}: ${u.str("lastSeen")?.let { ago(context, it) } ?: stringResource(R.string.w_accountManagement_never)} · ${size(context, u.num("bytes"))}", end = {
                val self = u.id == mine
                Menu(stringResource(R.string.more_for, name), listOfNotNull(
                    if (self) null else (if (u.flag("suspended")) "resume" to R.string.w_accountManagement_resume else "suspend" to R.string.w_accountManagement_suspend),
                    "logout" to R.string.w_accountManagement_logout, "reset-password" to R.string.w_accountManagement_reset,
                    if (!u.flag("isAdmin")) "promote" to R.string.w_accountManagement_promote else if (self) null else "demote" to R.string.w_accountManagement_demote,
                    if (self) null else "delete" to R.string.w_accountManagement_delete,
                ).map { (kind, label) -> stringResource(label) to { acting = u to kind } }, danger = stringResource(R.string.w_accountManagement_delete))
            })
        }
    }
    Card(title = stringResource(R.string.w_settingGroups_signups)) {
        val modes = listOf("open" to R.string.w_auth_modeOpen, "approve" to R.string.w_auth_modeApprove, "invite" to R.string.w_auth_modeInvite, "closed" to R.string.w_auth_modeClosed).map { (k, n) -> k to stringResource(n) }
        val mode = s.str("mode").orEmpty()
        Few(stringResource(R.string.w_auth_signupMode), stringResource(when (mode) { "open" -> R.string.w_auth_modeAbout_open; "approve" -> R.string.w_auth_modeAbout_approve; "invite" -> R.string.w_auth_modeAbout_invite; else -> R.string.w_auth_modeAbout_closed }), modes, mode) { act("state", "PUT", obj("mode" to it)) }
        if (mode == "open") Line(stringResource(R.string.w_settingsUi_domainsTitle), s.strings("domains").joinToString(", ").ifEmpty { stringResource(R.string.w_settingsUi_domainsAny) }, onClick = { open = "domains" })
        Few(stringResource(R.string.w_auth_policyTitle), stringResource(if (s.str("policy") == "strong") R.string.w_auth_policyNote_strong else R.string.w_auth_policyNote_basic), listOf("basic" to stringResource(R.string.w_auth_policyBasic), "strong" to stringResource(R.string.w_auth_policyStrong)), s.str("policy").orEmpty()) { p -> if (p == "strong") open = "policy" else act("password-policy", "PUT", obj("policy" to "basic")) }
        Line(stringResource(R.string.w_auth_noteTitle), s.str("note")?.ifEmpty { null } ?: stringResource(R.string.w_settingsUi_noteNone), onClick = { open = "note" })
        Line(stringResource(R.string.w_announcement_title), s.child("announcement")?.str("text")?.ifEmpty { null } ?: stringResource(R.string.w_settingsUi_announcementNone), onClick = { open = "announcement" })
    }
    Card(title = stringResource(R.string.w_auth_invitesTitle)) {
        Small(stringResource(if (s.str("mode") == "closed") R.string.w_auth_invitesNeedMode else R.string.w_auth_invitesAbout))
        s.rows("invites").forEach { i ->
            Line(i.str("note")?.ifEmpty { null } ?: i.str("email")?.ifEmpty { null } ?: ago(context, i.str("created")),
                if (i.flag("live")) "${stringResource(R.string.w_auth_inviteUsed, i.int("uses") ?: 0, i.int("maxUses")?.toString() ?: "∞")} · ${i.str("expires")?.let { stringResource(R.string.w_auth_inviteUntil, sc.app.dateText(context, it.take(10), "dMMM")) } ?: stringResource(R.string.w_auth_inviteNoEnd)}" else stringResource(R.string.w_auth_inviteDead),
                end = { Quiet(stringResource(R.string.w_auth_revoke), { act("invites/${i.id}", "DELETE") }) })
        }
        Secondary(stringResource(R.string.w_settingsUi_newLink), { open = "invite" }, Modifier.padding(top = 10.dp))
    }

    val close = { open = null }
    when (open) {
        "domains", "note" -> Sheet(close, stringResource(if (open == "note") R.string.w_auth_noteTitle else R.string.w_settingsUi_domainsTitle)) {
            val note = open == "note"
            var text by remember { mutableStateOf(if (note) s.str("note").orEmpty() else s.strings("domains").joinToString(", ")) }
            Muted(stringResource(if (note) R.string.w_auth_noteAbout else R.string.w_auth_domainsAbout))
            Field(text, { text = it.take(400) }, stringResource(if (note) R.string.w_auth_noteLabel else R.string.w_auth_domainsLabel), lines = if (note) 3 else 1, placeholder = stringResource(if (note) R.string.w_auth_notePh else R.string.w_auth_domainsPh))
            Primary(stringResource(R.string.save), { close(); act("state", "PUT", obj((if (note) "note" else "domains") to text)) }, Modifier.fillMaxWidth())
        }
        "announcement" -> Sheet(close, stringResource(R.string.w_announcement_title)) {
            val was = s.child("announcement")
            var text by remember { mutableStateOf(was?.str("text").orEmpty()) }
            var until by remember { mutableStateOf(was?.str("until")?.take(10)) }
            Muted(stringResource(R.string.w_announcement_about))
            Field(text, { text = it.take(200) }, stringResource(R.string.w_announcement_title), lines = 2)
            DateField(stringResource(R.string.w_announcement_until), until, { until = it })
            Primary(stringResource(R.string.w_announcement_save), { close(); act("announcement", "PUT", obj("text" to text.trim(), "until" to (until?.let { LocalDate.parse(it).plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toString() } ?: JsonNull))) }, Modifier.fillMaxWidth())
        }
        "policy" -> Sheet(close, stringResource(R.string.w_auth_policyTitle)) {
            var now by remember { mutableStateOf("") }
            var next by remember { mutableStateOf("") }
            Muted(stringResource(R.string.w_auth_policyConfirm))
            Secret(now, { now = it }, stringResource(R.string.w_auth_currentPassword))
            Small(stringResource(R.string.w_auth_policyOwnNew))
            Secret(next, { next = it }, stringResource(R.string.w_auth_newPassword), fresh = true)
            Primary(stringResource(R.string.w_auth_policyOn), { act("password-policy", "PUT", obj("policy" to "strong", "current" to now, "password" to next.ifEmpty { null })) { close(); ui.say(R.string.w_auth_policyDone) } }, Modifier.fillMaxWidth(), enabled = now.isNotEmpty())
        }
        "invite" -> Sheet(close, stringResource(R.string.w_settingsUi_newLink)) {
            var email by remember { mutableStateOf("") }
            var note by remember { mutableStateOf("") }
            var uses by remember { mutableIntStateOf(1) }
            var days by remember { mutableIntStateOf(7) }
            Field(email, { email = it.trim(); if (it.isNotBlank()) uses = 1 }, stringResource(R.string.w_auth_inviteEmail), type = KeyboardType.Email, placeholder = "nur@example.org")
            Field(note, { note = it.take(80) }, stringResource(R.string.w_auth_inviteNote))
            if (email.isEmpty()) Picker(stringResource(R.string.w_auth_inviteUses), listOf(1 to R.string.w_auth_usesOne, 5 to R.string.w_auth_usesFive, 0 to R.string.w_auth_usesAny).map { (k, n) -> k to stringResource(n) }, uses, { uses = it })
            Picker(stringResource(R.string.w_auth_inviteDays), listOf(1 to R.string.w_auth_days1, 7 to R.string.w_auth_days7, 30 to R.string.w_auth_days30, 0 to R.string.w_auth_daysAny).map { (k, n) -> k to stringResource(n) }, days, { days = it })
            Primary(stringResource(R.string.w_auth_makeLink), { act("invites", "POST", obj("uses" to uses, "days" to days, "note" to note, "email" to email, "lang" to locale(context).language)) { r -> close(); shown = Triple(context.getString(R.string.w_auth_invitesTitle), r.str("link").orEmpty(), context.getString(R.string.w_auth_linkOnce)) } }, Modifier.fillMaxWidth())
        }
    }
    acting?.let { (u, kind) ->
        Sheet({ acting = null }, stringResource(when (kind) { "suspend" -> R.string.w_accountManagement_suspend; "resume" -> R.string.w_accountManagement_resume; "logout" -> R.string.w_accountManagement_logout; "reset-password" -> R.string.w_accountManagement_reset; "promote" -> R.string.w_accountManagement_promote; "demote" -> R.string.w_accountManagement_demote; else -> R.string.w_accountManagement_delete })) {
            var password by remember { mutableStateOf("") }
            var email by remember { mutableStateOf("") }
            Text("${u.str("name")} · ${u.str("email")}")
            val guarded = kind in setOf("delete", "promote", "demote")
            if (kind == "delete") Field(email, { email = it.trim() }, stringResource(R.string.w_accountManagement_email), type = KeyboardType.Email)
            if (guarded) Secret(password, { password = it }, stringResource(R.string.w_accountManagement_password))
            val go = { act(if (kind == "delete") "users/${u.id}" else "users/${u.id}/$kind", if (kind == "delete") "DELETE" else "POST", obj("current" to password)) { acting = null } }
            val ready = (!guarded || password.isNotEmpty()) && (kind != "delete" || email == u.str("email"))
            if (kind == "delete") Danger(stringResource(R.string.w_accountManagement_confirm), go, Modifier.fillMaxWidth(), ready) else Primary(stringResource(R.string.w_accountManagement_confirm), go, Modifier.fillMaxWidth(), ready)
        }
    }
    shown?.let { (title, text, about) -> Once(ui, title, text, about) { shown = null } }
}

@Composable private fun Backups(ui: Ui, context: Context) {
    var again by remember { mutableIntStateOf(0) }
    var sure by remember { mutableStateOf<JsonObject?>(null) }
    val b = rememberCall(ui, "api/admin/backups", again = again).obj()
    if (b.isEmpty()) return Unanswered(ui)
    val words = mapOf("restore-pending" to R.string.w_backup_errors_restore_pending, "wrong" to R.string.w_emailChange_errors_wrong, "damaged" to R.string.w_backup_errors_damaged, "not-found" to R.string.w_backup_errors_not_found, "too-large" to R.string.w_backup_errors_too_large)
    val upload = rememberFile(arrayOf("*/*")) { _, bytes -> ui.ask(context, words) { ui.repo.file("api/admin/backups/upload", bytes); again++ } }
    Card(title = stringResource(R.string.w_settingsUi_backupTitle)) {
        Muted(stringResource(R.string.w_settingsUi_backupAbout))
        Row(Modifier.padding(vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Primary(stringResource(R.string.w_backup_makeNow), { ui.ask(context, words) { ui.repo.call("api/admin/backups", "POST"); again++ } })
            Secondary(stringResource(R.string.w_backup_upload), upload, Modifier.weight(1f, fill = false))
        }
        if (b.isNotEmpty() && b.rows("list").isEmpty()) Muted(stringResource(R.string.w_backup_none))
        b.rows("list").forEach { x ->
            Line(whenText(context, x.str("at")), "${size(context, x.num("size"))} · ${stringResource(when (x.str("kind")) { "auto" -> R.string.w_backup_kinds_auto; "manual" -> R.string.w_backup_kinds_manual; "upload" -> R.string.w_backup_kinds_upload; else -> R.string.w_backup_kinds_before_restore })}", end = {
                Menu(stringResource(R.string.more_for, whenText(context, x.str("at"))), listOf(
                    stringResource(R.string.w_serverStatus_download) to { ui.ask(context, words) { share(context, x.str("name").orEmpty(), "application/octet-stream", ui.repo.file("api/admin/backups/${x.str("name")}")) } },
                    stringResource(R.string.w_backup_restore) to { sure = x },
                ))
            })
        }
    }
    sure?.let { x -> Sheet({ sure = null }, stringResource(R.string.w_backup_restore)) {
        var password by remember { mutableStateOf("") }
        Text(stringResource(R.string.w_backup_sure, whenText(context, x.str("at"))))
        Secret(password, { password = it }, stringResource(R.string.w_backup_password))
        Danger(stringResource(R.string.w_backup_restoreNow), { ui.ask(context, words) { ui.repo.call("api/admin/backups/${x.str("name")}/restore", "POST", obj("password" to password)); sure = null; ui.say(R.string.w_backup_restarting) } }, Modifier.fillMaxWidth(), enabled = password.isNotEmpty())
    } }
}

private fun whenText(context: Context, iso: String?): String = millis(iso)?.let { ms -> val z = java.time.Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()); "${sc.app.dateText(context, z.toLocalDate().toString(), "dMMM")} ${sc.app.clock(context, z.hour * 60 + z.minute)}" } ?: context.getString(R.string.w_serverStatus_unknown)

@Composable private fun State(ui: Ui, context: Context) {
    var again by remember { mutableIntStateOf(0) }
    val d = rememberCall(ui, "api/admin/server-status", again = again).obj()
    if (d.isEmpty()) return Unanswered(ui)
    val warnings = d.strings("warnings")
    val config = d.child("config") ?: obj()
    Card(title = if (warnings.isEmpty()) stringResource(R.string.w_serverStatus_allGood) else pluralStringResource(R.plurals.w_serverStatus_attentionCount, warnings.size, warnings.size), action = stringResource(R.string.w_serverStatus_refresh) to { again++ }) {
        warnings.forEach { w ->
            val (title, about) = when (w) {
                "backupOld" -> R.string.w_serverStatus_issues_backupOld_title to R.string.w_serverStatus_issues_backupOld_about
                "backupFailed" -> R.string.w_serverStatus_issues_backupFailed_title to R.string.w_serverStatus_issues_backupFailed_about
                "appUrlMissing" -> R.string.w_serverStatus_issues_appUrlMissing_title to R.string.w_serverStatus_issues_appUrlMissing_about
                "signupModeInvalid" -> R.string.w_serverStatus_issues_signupModeInvalid_title to R.string.w_serverStatus_issues_signupModeInvalid_about
                "diskFull" -> R.string.w_serverStatus_issues_diskFull_title to R.string.w_serverStatus_issues_diskFull_about
                else -> R.string.w_serverStatus_issues_syncFailed_title to R.string.w_serverStatus_issues_syncFailed_about
            }
            Line(stringResource(title), stringResource(about))
        }
        val up = d.int("uptime") ?: 0
        val release = d.child("release")
        Line(stringResource(R.string.w_serverStatus_version), if (release == null) stringResource(R.string.w_serverStatus_notChecked) else if (release.flag("update")) stringResource(R.string.w_serverStatus_available, release.str("version").orEmpty().removePrefix("v")) else stringResource(R.string.w_serverStatus_upToDate), d.str("version"))
        Line(stringResource(R.string.w_serverStatus_uptime), trailing = if (up >= 86400) "${up / 86400} ${stringResource(R.string.w_serverStatus_days)} ${up / 3600 % 24} ${stringResource(R.string.w_serverStatus_hours)}" else sc.app.duration(context, up / 60))
        Line(stringResource(R.string.w_serverStatus_accounts), trailing = (d.int("accounts") ?: 0).toString())
        Line(stringResource(R.string.w_serverStatus_pending), trailing = (d.int("pending") ?: 0).toString())
        Line(stringResource(R.string.w_serverStatus_last), trailing = whenText(context, d.child("backup")?.child("last")?.str("at")))
        Line(stringResource(R.string.w_serverStatus_next), trailing = whenText(context, d.child("backup")?.str("next")))
    }
    val st = d.child("storage") ?: obj()
    Card(title = stringResource(R.string.w_serverStatus_storage)) {
        st.num("used")?.let { u -> Meter(stringResource(R.string.w_serverStatus_disk), sc.app.percent(context, (u * 100).toInt()), u.toFloat(), if (u > .9) ink.negative else ink.hue); Small(stringResource(R.string.w_serverStatus_diskUse, sc.app.percent(context, (u * 100).toInt()), size(context, st.num("free")), size(context, st.num("total")))) }
        Line(stringResource(R.string.w_serverStatus_dataFolder), trailing = size(context, st.num("data")))
        Line(stringResource(R.string.w_serverStatus_databaseFiles), trailing = size(context, st.num("database")))
    }
    Card(title = stringResource(R.string.w_serverStatus_connections)) {
        val tests = mapOf("smtp-disabled" to R.string.w_serverStatus_smtpDisabled, "push-disabled" to R.string.w_serverStatus_pushDisabled, "no-subscriptions" to R.string.w_serverStatus_noSubscriptions, "mail-failed" to R.string.w_serverStatus_mailFailed, "push-failed" to R.string.w_serverStatus_pushFailed, "too-many" to R.string.w_serverStatus_testLimited)
        @Composable fun row(name: Int, ready: Boolean, about: String?, test: String?) = Line(stringResource(name), about, end = {
            Text(stringResource(if (ready) R.string.w_serverStatus_ready else R.string.w_serverStatus_notSet), color = ink.muted, style = MaterialTheme.typography.bodyMedium)
            if (test != null && ready) Quiet(stringResource(R.string.w_settingsUi_pushTest), { ui.ask(context, tests) { ui.repo.call("api/admin/test-$test", "POST"); ui.say(R.string.w_serverStatus_testSent) } })
        })
        row(R.string.w_serverStatus_email, config.flag("smtp"), null, "email")
        row(R.string.w_serverStatus_devices, config.flag("vapid"), pluralStringResource(R.plurals.w_serverStatus_deviceCount, d.int("push") ?: 0, d.int("push") ?: 0), "push")
        row(R.string.w_serverStatus_appUrlName, config.flag("appUrl"), null, null)
        @Composable fun links(name: Int, n: Int, errors: Int, count: Int, none: Int) = Line(stringResource(name), if (n == 0) stringResource(none) else "${pluralStringResource(count, n, n)} · ${if (errors > 0) stringResource(R.string.w_serverStatus_failing, errors) else stringResource(R.string.w_serverStatus_noErrors)}")
        d.child("nextcloud")?.let { links(R.string.w_serverStatus_nextcloud, it.int("count") ?: 0, it.int("errors") ?: 0, R.plurals.w_serverStatus_linkCount, R.string.w_serverStatus_noLinks) }
        d.child("calendars")?.let { links(R.string.w_serverStatus_calendarFeeds, it.int("checked") ?: 0, it.int("errors") ?: 0, R.plurals.w_serverStatus_feedCount, R.string.w_serverStatus_noFeeds) }
    }
}

/** What the server calls each event, and its words. */
private val EVENTS = mapOf(
    "login.success" to R.string.w_securityLog_kinds_login_success, "login.failed" to R.string.w_securityLog_kinds_login_failed, "account.password" to R.string.w_securityLog_kinds_account_password, "account.email-change" to R.string.w_securityLog_kinds_account_email_change, "account.password-reset" to R.string.w_securityLog_kinds_account_password_reset,
    "account.totp-enable" to R.string.w_securityLog_kinds_account_totp_enable, "account.totp-disable" to R.string.w_securityLog_kinds_account_totp_disable, "account.recovery" to R.string.w_securityLog_kinds_account_recovery, "account.passkey-add" to R.string.w_securityLog_kinds_account_passkey_add, "account.passkey-remove" to R.string.w_securityLog_kinds_account_passkey_remove, "account.passkey-rename" to R.string.w_securityLog_kinds_account_passkey_rename,
    "account.app-passwords-revoke" to R.string.w_securityLog_kinds_account_app_passwords_revoke, "admin.restore" to R.string.w_securityLog_kinds_admin_restore, "admin.restore-failed" to R.string.w_securityLog_kinds_admin_restore_failed, "admin.approve" to R.string.w_securityLog_kinds_admin_approve, "admin.suspend" to R.string.w_securityLog_kinds_admin_suspend, "admin.resume" to R.string.w_securityLog_kinds_admin_resume, "admin.logout" to R.string.w_securityLog_kinds_admin_logout,
    "admin.reset-password" to R.string.w_securityLog_kinds_admin_reset_password, "admin.promote" to R.string.w_securityLog_kinds_admin_promote, "admin.demote" to R.string.w_securityLog_kinds_admin_demote, "admin.delete" to R.string.w_securityLog_kinds_admin_delete, "settings.registration" to R.string.w_securityLog_kinds_settings_registration, "settings.password-policy" to R.string.w_securityLog_kinds_settings_password_policy, "settings.announcement" to R.string.w_securityLog_kinds_settings_announcement,
)

@Composable private fun Log(ui: Ui, context: Context) {
    var group by remember { mutableStateOf("") }
    var items by remember { mutableStateOf(emptyList<JsonObject>()) }
    var more by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(true) }
    suspend fun load(before: Int?) { val r = ui.repo.call("api/admin/security-log", query = mapOf("limit" to "50", "group" to group) + (before?.let { mapOf("before" to it.toString()) } ?: emptyMap())).obj().rows("items"); items = if (before == null) r else items + r; more = r.size == 50 }
    LaunchedEffect(group) { items = emptyList(); asking = true; try { load(null) } catch (_: sc.app.Refused) { ui.say(R.string.w_securityLog_error) } catch (_: java.io.IOException) { ui.say(R.string.w_securityLog_error) }; asking = false }
    ChipRow(Modifier.padding(bottom = 12.dp)) { listOf("" to R.string.w_securityLog_all, "login." to R.string.w_securityLog_login, "admin." to R.string.w_securityLog_admin, "settings." to R.string.w_securityLog_settings).forEach { (k, n) -> Choice(stringResource(n), group == k) { group = k } } }
    Card {
        if (asking) Loading { BoneRows(6) } else if (items.isEmpty()) Muted(stringResource(R.string.w_securityLog_empty))
        items.forEach { e ->
            val gone = stringResource(R.string.w_securityLog_deleted)
            val who = listOfNotNull(e.str("actor_id")?.let { e.str("actor_name") ?: gone }, e.str("target_id")?.takeIf { it != e.str("actor_id") }?.let { "→ " + (e.str("target_name") ?: gone) }).joinToString(" ")
            Line(stringResource(EVENTS[e.str("kind")] ?: R.string.w_securityLog_title), listOf(whenText(context, e.str("at")), who, e.str("ip").orEmpty()).filter { it.isNotEmpty() }.joinToString(" · "))
        }
        if (more) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) { Quiet(stringResource(R.string.w_securityLog_more), { ui.ask(context) { load(items.last().int("id")) } }) }
    }
}
