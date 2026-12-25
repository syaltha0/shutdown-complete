package sc.app

import android.content.Context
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
import java.time.LocalDateTime

/** How the last exchange with the server went. */
enum class Link { Ok, Working, Offline, Refused }

data class Planner(
    val docs: Map<String, Entry> = emptyMap(),
    val signedIn: Boolean = false,
    /** the server ended the session: edits stay here until the person signs in again */
    val expired: Boolean = false,
    val link: Link = Link.Ok,
    /** the account's settings, with the web's defaults for what is missing */
    val settings: JsonObject = obj(),
) {
    val today: String get() = planningDay(LocalDateTime.now(), settings.int("dayStart") ?: 0)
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
    private var token: String? = account.readToken()
    private val api = Api { token?.let { Api.Session(account.url.toHttpUrl(), it) } }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val exchange = Mutex()
    private var sending: Job? = null

    private val _state = MutableStateFlow(Planner(docs = store.all(), signedIn = token != null, expired = token == null && account.userId.isNotEmpty()).withSettings())
    val state: StateFlow<Planner> = _state.asStateFlow()

    private fun Planner.withSettings(): Planner = copy(settings = defaults(context).let { d ->
        // a field the account has wins; the lists it never saved come from the defaults, as on the web
        JsonObject(d + doc("settings").orEmpty())
    })

    // ---- documents ----

    @Synchronized private fun set(key: String, e: Entry) {
        store.put(key, e)
        _state.update { s -> s.copy(docs = s.docs + (key to e)).let { if (key == "settings") it.withSettings() else it } }
    }

    /** Changes a document here and sends it soon. Returns it as it is now. */
    @Synchronized fun edit(key: String, change: (Doc) -> Doc): Doc {
        val s = _state.value
        val e = s.docs[key] ?: Entry(null)
        val from = e.value ?: emptyFor(key)
        val next = change(if (key.startsWith("day:")) placeRepeats(from, key.drop(4), s.settings, s.today) ?: from else from)
        if (same(from, next)) return from
        set(key, e.copy(value = next, dirty = true, base = if (e.dirty) e.base else from))
        send()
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
    suspend fun sync(): Boolean = push() && pull()

    private suspend fun push(): Boolean = guarded {
        var refused: Refused? = null
        for ((key, _) in _state.value.docs.filterValues { it.dirty && it.theirs == null }) {
            for (attempt in 0 until 4) {
                val e = _state.value.docs[key]?.takeIf { it.dirty && it.theirs == null } ?: break
                try {
                    sent(key, e.value!!, api.put(key, e.value, e.version, e.fmt))
                } catch (x: Refused) {
                    // 409: another device was first; its version comes with the answer
                    if (x.status == 409 && x.current != null) receive(x.current)
                    else if (x.status == 401 || x.status == 429 || x.status >= 500) throw x
                    else { refused = x; break } // this document only: the others still go
                }
            }
        }
        refused?.let { throw it }
    }

    private suspend fun pull(): Boolean = guarded {
        receive(api.get("settings"))
        val today = _state.value.today
        val from = addDays(today, -BACK)
        val to = addDays(today, AHEAD)
        receive(api.get("inbox"))
        api.range("day:$from", "day:$to").forEach(::receive)
        prune(addDays(from, -7))
    }

    /** A day outside the usual range, when it is opened. */
    fun fetchDay(date: String) {
        val today = _state.value.today
        if (token == null || date >= addDays(today, -BACK) && date <= addDays(today, AHEAD)) return
        scope.launch { guarded { receive(api.get("day:$date")) } }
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
    suspend fun login2fa(url: HttpUrl, ticket: String, code: String) = api.login2fa(url, ticket, code)

    suspend fun signIn(url: HttpUrl, newToken: String) {
        val user = api.user(url, newToken) ?: throw Refused(401, "wrong")
        exchange.withLock {
            // unsent edits belong to the account they were made on
            if (account.userId.isNotEmpty() && (account.userId != user.id || account.url != url.toString())) wipe()
            account.save(url.toString(), user.str("email").orEmpty(), user.str("name").orEmpty(), user.id, newToken)
            token = newToken
        }
        _state.update { it.copy(signedIn = true, expired = false) }
        SyncWorker.regularly(context)
        sync()
    }

    /** Signs out and removes everything of the account from this phone. */
    suspend fun signOut() {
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

        fun defaults(context: Context): JsonObject = obj(
            "startHour" to 9, "endHour" to 17,
            "metrics" to listOf(obj("id" to "deep", "name" to context.getString(R.string.kind_deep), "kind" to "number", "unit" to context.getString(R.string.unit_h), "target" to 3)),
            "ritual" to listOf("inbox" to R.string.ritual_inbox, "capture" to R.string.ritual_capture, "calendar" to R.string.ritual_calendar, "week" to R.string.ritual_week, "tomorrow" to R.string.ritual_tomorrow)
                .map { (id, text) -> obj("id" to id, "text" to context.getString(text)) },
        )
    }
}
