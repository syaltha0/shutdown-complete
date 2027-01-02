package sc.app

import android.content.Context
import android.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import sc.core.*
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.LocalDateTime

/** How the last exchange with the server went. */
enum class Link { Ok, Working, Offline, Refused }

data class Planner(
    val docs: Map<String, Entry> = emptyMap(),
    val signedIn: Boolean = false,
    val local: Boolean = false,
    /** the server ended the session: edits stay here until the person signs in again */
    val expired: Boolean = false,
    val link: Link = Link.Ok,
    /** signed in, and the account's documents are on their way for the first time: nothing is known yet, which is not "nothing there" */
    val filling: Boolean = false,
    /** documents asked for of which this phone has none yet, as "from|to" */
    val arriving: Set<String> = emptySet(),
    /** the account's settings, with the web's defaults for what is missing */
    val settings: JsonObject = obj(),
) {
    val today: String get() = planningDay(LocalDateTime.now(), settings.int("dayStart") ?: 0)
    val available: Boolean get() = local || signedIn
    /** A local change has no sync baseline or outgoing version. */
    fun edited(previous: Entry, from: Doc, next: Doc): Entry =
        if (local) Entry(next) else previous.copy(value = next, dirty = true, base = if (previous.dirty) previous.base else from)

    val pending: Int get() = docs.values.count { it.dirty }
    val conflicts: List<String> get() = docs.filterValues { it.theirs != null }.keys.sorted()
    fun doc(key: String): Doc? = docs[key]?.value
    /** A day as it looks once opened: its repeating blocks are there, saved or not. */
    fun day(date: String): Doc = (doc("day:$date") ?: emptyDay()).let { placeRepeats(it, date, settings, today) ?: it }
    val inbox: Doc get() = doc("inbox") ?: emptyFor("inbox")
    /** The day whose document holds the running timer: today, or yesterday for a phase begun before midnight. */
    val focusDay: String get() = today.let { t -> if (activeFocus(doc("day:$t")) == null && activeFocus(doc("day:${addDays(t, -1)}")) != null) addDays(t, -1) else t }
}

/**
 * The planner's documents on this phone. Every edit is applied and stored at once, then sent; what another device
 * changed meanwhile is merged as on the web.
 */
class Repo(private val context: Context) {
    val account = Account(context)
    private val store = Store(context)
    private val localStore = Store(context, "local-planner.db")
    @Volatile private var token: String? = if (account.local) null else account.readToken()
    private val api = Api { token?.let { Api.Session(account.url.toHttpUrl(), it) } }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val exchange = Mutex()
    private var sending: Job? = null

    private val _state = MutableStateFlow(if (account.local) localPlanner() else loginPlanner())
    val state: StateFlow<Planner> = _state.asStateFlow()

    private fun Planner.withSettings(): Planner = copy(settings = defaults(context).let { d ->
        // a field the account has wins; the lists it never saved come from the defaults, as on the web
        JsonObject(d + doc("settings").orEmpty())
    })

    fun words(id: Int, vararg args: Any): String = context.getString(id, *args)

    private fun localPlanner(): Planner {
        val docs = localStore.all()
        val initial = if ("settings" in docs) docs else {
            val settings = Entry(defaults(context))
            localStore.put("settings", settings)
            docs + ("settings" to settings)
        }
        return Planner(docs = initial, local = true).withSettings()
    }

    private fun loginPlanner() = store.all().let { docs -> Planner(docs = docs, signedIn = token != null,
        expired = token == null && account.userId.isNotEmpty(), filling = token != null && "inbox" !in docs) }.withSettings()

    /** Only the login screen switches stores. No local document becomes an outgoing edit. */
    suspend fun openLocal() = exchange.withLock {
        if (token != null || state.value.local) return@withLock
        val next = localPlanner()
        SyncWorker.stop(context)
        _me.value = obj()
        _announcement.value = null
        _events.value = emptyMap()
        fetched.clear()
        account.local = true
        _state.value = next
    }

    @Synchronized fun leaveLocal() {
        if (!state.value.local) return
        account.local = false
        _state.value = loginPlanner()
    }

    val displayName: String get() = if (state.value.local) state.value.settings.str("localName").orEmpty() else account.name

    @Synchronized fun importLocal(docs: List<Doc>) {
        check(state.value.local)
        val changes = docs.associate { it.str("key")!! to Entry(it.child("value")!!) }
        localStore.putAll(changes)
        _state.update { it.copy(docs = it.docs + changes).withSettings() }
    }

    // ---- documents ----

    @Synchronized private fun set(key: String, e: Entry) {
        if (state.value.local) localStore.put(key, e) else store.put(key, e)
        _state.update { s -> s.copy(docs = s.docs + (key to e)).let { if (key == "settings") it.withSettings() else it } }
    }

    /** Persist immediately. Only a signed-in account queues a server update. */
    @Synchronized fun edit(key: String, change: (Doc) -> Doc): Doc {
        val s = _state.value
        val e = s.docs[key] ?: Entry(null)
        val from = e.value ?: emptyFor(key)
        if (!s.available) return from
        val next = change(if (key.startsWith("day:")) placeRepeats(from, key.drop(4), s.settings, s.today) ?: from else from)
        if (same(from, next)) return from
        set(key, s.edited(e, from, next))
        // the server lets other documents follow a tick; a planner kept on this phone does it itself
        if (s.local) followTicks(key, from, next, s.docs.mapNotNull { (k, v) -> v.value?.let { k to it } }.toMap(), s.today).forEach { (k, v) -> set(k, Entry(v)) }
        if (s.signedIn) send()
        return next
    }
    fun editDay(date: String, change: (Doc) -> Doc) = edit("day:$date", change)

    /** The server's version of a document: taken, merged into unsent edits, or kept aside when the two clash. */
    @Synchronized private fun receive(r: Remote) {
        val e = _state.value.docs[r.key]
        // exchanges run one at a time, so another version is a newer one (or a backup restored on the server)
        if (e != null && r.version == e.version) return
        val theirs = r.value ?: emptyFor(r.key)
        if (e == null || !e.dirty) return set(r.key, Entry(r.value, r.version, r.fmt))
        val merged = mergeDocs(e.base, e.value!!, theirs) as? JsonObject
        set(r.key, when {
            merged == null -> e.copy(theirs = theirs, theirsVersion = r.version, fmt = r.fmt)
            same(merged, theirs) -> Entry(theirs, r.version, r.fmt)
            else -> Entry(merged, r.version, r.fmt, dirty = true, base = theirs)
        })
    }

    /** Many documents at once: one write to the database, one new state for the screens. */
    @Synchronized private fun receiveAll(list: List<Remote>) {
        val docs = _state.value.docs
        val (plain, rest) = list.partition { r -> docs[r.key].let { it == null || !it.dirty } }
        val fresh = plain.filter { docs[it.key]?.version != it.version }.associate { it.key to Entry(it.value, it.version, it.fmt) }
        if (fresh.isNotEmpty()) {
            store.putAll(fresh)
            _state.update { s -> s.copy(docs = s.docs + fresh).let { if ("settings" in fresh) it.withSettings() else it } }
        }
        rest.forEach(::receive)
    }

    /** What was sent is saved; edits made while it was on its way stay to be sent. */
    @Synchronized private fun sent(key: String, value: Doc, saved: Remote) {
        val e = _state.value.docs[key] ?: return
        if (same(e.value, value)) set(key, Entry(saved.value, saved.version, saved.fmt))
        else set(key, e.copy(base = value)).also { receive(saved) }
    }

    /** Settles a clash: this phone's version goes over the other one, or gives way to it. */
    @Synchronized fun resolve(key: String, mine: Boolean) {
        val e = _state.value.docs[key] ?: return
        val theirs = e.theirs ?: return
        set(key, if (mine) Entry(e.value, e.theirsVersion, e.fmt, dirty = true, base = theirs) else Entry(theirs, e.theirsVersion, e.fmt))
        send()
    }

    // ---- the exchange with the server ----

    /** Sends edits after a short pause, and leaves a job behind for when the network is back. */
    private fun send() {
        if (token == null) return
        SyncWorker.soon(context)
        sending?.cancel()
        sending = scope.launch { delay(700); push() }
    }

    fun syncSoon() { if (token != null) scope.launch { sync() } }

    /** Sends what is waiting, then brings the recent and coming days. False when it should be tried again. */
    suspend fun sync(): Boolean = if (state.value.local) true else (push() && pull()).also {
        // brought or not: without a connection the screens show what there is, not a wait without an end. An exchange
        // that was cancelled (the sign-in screen closed) does not get here: the next one is already bringing them.
        _state.update { s -> s.copy(filling = false) }
        if (it) refreshMe()
    }

    private suspend fun push(): Boolean = guarded {
        var refused: Refused? = null
        // what the server changes along with a tick (other copies of a to-do, a repeating task in the lists) is brought at once
        val followed = LinkedHashSet<String>()
        for ((key, _) in _state.value.docs.filterValues { it.dirty && it.theirs == null }) {
            for (attempt in 0 until 4) {
                val e = _state.value.docs[key]?.takeIf { it.dirty && it.theirs == null } ?: break
                try {
                    sent(key, e.value!!, api.put(key, e.value, e.version, e.fmt))
                    e.base?.let { from -> followed += followTicks(key, from, e.value, _state.value.docs.mapNotNull { (k, v) -> v.value?.let { k to it } }.toMap(), _state.value.today).keys }
                } catch (x: Refused) {
                    // 409: another device was first; its version comes with the answer
                    if (x.status == 409 && x.current != null) receive(x.current)
                    else if (x.status == 401 || x.status == 429 || x.status >= 500) throw x
                    else { refused = x; break } // this document only: the others still go
                }
            }
        }
        followed.forEach { receive(api.get(it)) }
        refused?.let { throw it }
    }

    private suspend fun pull(): Boolean = guarded {
        receive(api.get("settings"))
        val today = _state.value.today
        val from = addDays(today, -BACK)
        val to = addDays(today, AHEAD)
        receive(api.get("inbox"))
        receiveAll(api.range("day:$from", "day:$to"))
        receiveAll(api.range("week:${weekId(addDays(today, -14))}", "week:${weekId(addDays(today, 14))}"))
        receiveAll(api.range("month:${monthOf(addDays(today, -31))}", "month:${monthOf(addDays(today, 31))}"))
        for ((key, feature) in EXTRA) if (featureOn(_state.value.settings, feature)) receive(api.get(key))
        prune(addDays(today, -KEEP))
    }

    private val fetched = java.util.concurrent.ConcurrentHashMap<String, Long>()
    /** Documents outside the usual range, when a screen shows them; asked again after a minute. */
    fun need(from: String, to: String = from) {
        val now = System.currentTimeMillis()
        if (token == null || now - (fetched["$from|$to"] ?: 0) < 60_000) return
        fetched["$from|$to"] = now
        if (_state.value.docs.keys.none { it in from..to }) _state.update { it.copy(arriving = it.arriving + "$from|$to") }
        scope.launch {
            try { if (!guarded { if (from == to) receive(api.get(from)) else receiveAll(api.range(from, to)) }) fetched.remove("$from|$to") }
            finally { _state.update { it.copy(arriving = it.arriving - "$from|$to") } }
        }
    }

    /** Whatever is no document: the account, friends, calendars, the server. Throws Refused or IOException. */
    suspend fun call(path: String, method: String = "GET", body: JsonObject? = null, query: Map<String, String> = emptyMap()): kotlinx.serialization.json.JsonElement = try {
        if (state.value.local) throw java.io.IOException("Local planner")
        api.signed(path, method, body, query)
    } catch (x: Refused) {
        if (!state.value.local && x.status == 401 && x.code == "signed-out") { token = null; account.dropToken(); _state.update { it.copy(signedIn = false, expired = true) } }
        throw x
    }
    suspend fun file(path: String, upload: ByteArray? = null): ByteArray = api.file(path, upload)
    /** Forgets what is known of a document and brings it again: another account can have changed a shared one. */
    suspend fun refresh(key: String) { guarded { receive(api.get(key)) } }

    /** Tells the server how the timer stands; it shows that only to friends, and only when sharing is on. */
    suspend fun presence(a: JsonObject) {
        val body = if (a.isEmpty()) obj() else obj("state" to if (isPaused(a)) "paused" else a.str("phase"), "label" to a.str("label").orEmpty(), "endsAt" to (phaseEnd(a)?.let(::iso) ?: kotlinx.serialization.json.JsonNull), "roomId" to (a["roomId"] ?: kotlinx.serialization.json.JsonNull))
        runCatching { api.signed("api/presence", "PUT", body) }
    }

    private val _announcement = MutableStateFlow<String?>(null)
    /** A line from the server's owner, until it is put away on this phone. */
    val announcement: StateFlow<String?> = _announcement.asStateFlow()
    fun dismissAnnouncement() { _announcement.value?.let { Look.keep("announcement", it) }; _announcement.value = null }
    /** Who is signed in as the server knows it: an owner, how many people wait for them, two-step on or off. */
    private val _me = MutableStateFlow(obj())
    val me: StateFlow<JsonObject> = _me.asStateFlow()
    suspend fun refreshMe() {
        if (token == null) return
        val s = runCatching { api.signed("api/auth/state") as? JsonObject }.getOrNull() ?: return
        if (token == null) return
        _me.value = (s.child("user") ?: obj()).with("attention" to s.int("attention"), "mail" to s.bool("mail"), "policy" to s.str("policy"))
        s.child("user")?.let { account.rename(it.str("name").orEmpty(), it.str("email").orEmpty()) }
        val text = s.child("announcement")?.takeIf { a -> a.str("until")?.let { (millis(it) ?: Long.MAX_VALUE) > System.currentTimeMillis() } != false }?.str("text")
        _announcement.value = text?.takeIf { it.isNotBlank() && it != Look.text("announcement") }
    }

    // ---- linked calendars ----

    private val _events = MutableStateFlow<Map<String, List<JsonObject>>>(emptyMap())
    /** The events of the linked calendars by planning day, for the days that were asked for. */
    val events: StateFlow<Map<String, List<JsonObject>>> = _events.asStateFlow()
    fun needEvents(from: String, to: String, again: Boolean = false) {
        val s = _state.value.settings
        val key = "events|$from|$to|${s.rows("calendars").joinToString { it.str("url").orEmpty() }}"
        val now = System.currentTimeMillis()
        if (token == null || !again && now - (fetched[key] ?: 0) < 5 * 60_000) return
        fetched[key] = now
        scope.launch {
            val dayStart = s.int("dayStart") ?: 0
            val days = runCatching { api.signed("api/calendar", query = mapOf("from" to from, "to" to if (dayStart > 0) addDays(to, 1) else to, "tz" to java.util.TimeZone.getDefault().id)) as JsonObject }
                .getOrElse { fetched.remove(key); return@launch }.child("days") ?: return@launch
            val out = HashMap<String, MutableList<JsonObject>>()
            var d = from
            while (d <= to) { out[d] = ArrayList(); d = addDays(d, 1) }
            for (date in days.keys) for (e in days.rows(date)) {
                if (e.flag("allDay") || dayStart == 0) { out[date]?.add(e); continue }
                // the small hours belong to the planning day before
                if (e.start < dayStart) out[addDays(date, -1)]?.add(e.with("start" to e.start + 1440, "end" to minOf(dayStart, e.end) + 1440))
                if (e.end > dayStart) out[date]?.add(e.with("start" to maxOf(dayStart, e.start)))
            }
            if (token != null) _events.update { it + out }
        }
    }

    @Synchronized private fun prune(before: String) {
        val old = _state.value.docs.filter { (k, e) -> k.startsWith("day:") && k.drop(4) < before && !e.dirty }.keys
        if (old.isEmpty()) return
        store.remove(old)
        _state.update { it.copy(docs = it.docs - old) }
    }

    /** One exchange at a time; keeps the link state. True when there is nothing to retry. */
    private suspend fun guarded(block: suspend () -> Unit): Boolean = exchange.withLock {
        if (token == null) return true
        _state.update { it.copy(link = Link.Working) }
        try {
            block()
            _state.update { it.copy(link = Link.Ok) }
            true
        } catch (x: Refused) {
            if (x.status == 401) {
                token = null
                account.dropToken()
                _state.update { it.copy(signedIn = false, expired = true, link = Link.Ok) }
            } else _state.update { it.copy(link = if (x.status == 429 || x.status >= 500) Link.Offline else Link.Refused) }
            x.status != 429 && x.status < 500
        } catch (_: java.io.IOException) {
            _state.update { it.copy(link = Link.Offline) }
            false
        }
    }

    // ---- signing in ----

    suspend fun find(address: String): HttpUrl = api.find(address)
    suspend fun login(url: HttpUrl, email: String, password: String) = api.login(url, email, password)
    suspend fun register(url: HttpUrl, email: String, password: String, invite: String?, lang: String) = api.register(url, email, password, invite, lang)
    suspend fun forgot(url: HttpUrl, email: String, lang: String) = api.forgot(url, email, lang)
    /** Where to sign in with the browser. The secret stays here until the browser comes back. */
    fun browserSignIn(url: HttpUrl): String {
        val flags = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
        val verifier = Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, flags)
        Look.keep("browser", "$verifier $url")
        return "${url}app-sign-in#" + Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()), flags)
    }
    suspend fun browserSignedIn(code: String) {
        val (verifier, address) = Look.text("browser").split(' ').takeIf { it.size == 2 } ?: throw Refused(410, "expired")
        Look.keep("browser", "")
        val url = address.toHttpUrl()
        signIn(url, api.exchange(url, code, verifier))
    }
    suspend fun login2fa(url: HttpUrl, ticket: String, code: String) = api.login2fa(url, ticket, code)

    suspend fun signIn(url: HttpUrl, newToken: String) {
        if (state.value.local) throw Refused(401, "signed-out")
        val user = api.user(url, newToken) ?: throw Refused(401, "wrong")
        exchange.withLock {
            if (state.value.local) throw Refused(401, "signed-out")
            // unsent edits belong to the account they were made on
            if (account.userId.isNotEmpty() && (account.userId != user.id || account.url != url.toString())) wipe()
            account.save(url.toString(), user.str("email").orEmpty(), user.str("name").orEmpty(), user.id, newToken)
            token = newToken
        }
        _state.update { it.copy(signedIn = true, expired = false, filling = "inbox" !in it.docs) }
        SyncWorker.regularly(context)
        sync()
    }

    /** Signs out and removes everything of the account from this phone. */
    suspend fun signOut() {
        if (state.value.local) return leaveLocal()
        sending?.cancel()
        runCatching { api.logout() }
        exchange.withLock {
            token = null
            account.forget()
            wipe()
        }
        SyncWorker.stop(context)
        _state.value = Planner().withSettings()
    }

    @Synchronized private fun wipe() {
        store.clear()
        _state.update { it.copy(docs = emptyMap()).withSettings() }
    }

    private companion object {
        /** Days kept here: a month back, for habits counted by the month, and three weeks ahead. */
        const val BACK = 31
        const val AHEAD = 21
        /** Days that were looked at stay this long, for the year's screens without a connection. */
        const val KEEP = 400
        /** Documents of single features, brought only while the feature is on. */
        val EXTRA = mapOf("boards" to "boards", "courses" to "grades", "routines" to "routines", "bills" to "bills")

        fun defaults(context: Context): JsonObject = obj(
            "startHour" to 9, "endHour" to 17,
            "metrics" to listOf(obj("id" to "deep", "name" to context.getString(R.string.kind_deep), "kind" to "number", "unit" to context.getString(R.string.unit_h), "target" to 3)),
            "ritual" to listOf("inbox" to R.string.ritual_inbox, "capture" to R.string.ritual_capture, "calendar" to R.string.ritual_calendar, "week" to R.string.ritual_week, "tomorrow" to R.string.ritual_tomorrow)
                .map { (id, text) -> obj("id" to id, "text" to context.getString(text)) },
        )
    }
}
