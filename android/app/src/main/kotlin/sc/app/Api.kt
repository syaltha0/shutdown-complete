package sc.app

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import sc.core.Doc
import sc.core.bool
import sc.core.child
import sc.core.int
import sc.core.obj
import sc.core.flag
import sc.core.str
import java.io.IOException
import java.util.concurrent.TimeUnit

/** One document as the server has it; `value` is null when it was never written. */
class Remote(val key: String, val value: Doc?, val version: Int, val fmt: Int?)

/** The server said no: `code` is its error word ("wrong", "too-many", …). */
class Refused(val status: Int, val code: String, val current: Remote? = null, val wait: Int? = null) : Exception("$status $code")

/** The same HTTP API the web client uses, with the session cookie kept by the app. */
class Api(private val session: () -> Session?) {
    class Session(val url: HttpUrl, val token: String)

    private val http = OkHttpClient.Builder().callTimeout(25, TimeUnit.SECONDS).connectTimeout(8, TimeUnit.SECONDS).build()

    private class Reply(val url: HttpUrl, val body: JsonElement, val token: String?)

    private suspend fun call(base: HttpUrl, path: String, method: String = "GET", body: JsonObject? = null, token: String? = null, query: Map<String, String> = emptyMap()): Reply = withContext(Dispatchers.IO) {
        val url = base.newBuilder().addPathSegments(path).apply { query.forEach { (k, v) -> addQueryParameter(k, v) } }.build()
        val request = Request.Builder().url(url).header("User-Agent", "ShutdownComplete-Android/${BuildConfig.VERSION_NAME}")
            .apply { if (token != null) header("Cookie", "$COOKIE=$token") }
            .method(method, if (method == "GET") null else (body ?: obj()).toString().toRequestBody(JSON)).build()
        http.newCall(request).execute().use { res ->
            val json = runCatching { Json.parseToJsonElement(res.body.string()) }.getOrNull()
            if (!res.isSuccessful) {
                val o = json as? JsonObject
                throw Refused(res.code, o?.str("error").orEmpty(), o?.child("current")?.let(::remote), o?.int("wait"))
            }
            // a captive portal or another site answers 200 too, but not with the planner's JSON
            if (json == null) throw IOException("Not a planner")
            val cookie = res.headers("Set-Cookie").firstNotNullOfOrNull { c -> c.substringBefore(';').takeIf { it.startsWith("$COOKIE=") }?.substringAfter('=') }
            Reply(res.request.url, json, cookie?.takeIf { it.isNotEmpty() })
        }
    }

    suspend fun signed(path: String, method: String = "GET", body: JsonObject? = null, query: Map<String, String> = emptyMap()): JsonElement {
        val s = session() ?: throw Refused(401, "signed-out")
        return call(s.url, path, method, body, s.token, query).body
    }

    /** A file from the server, or with `upload` one sent to it; a whole backup can take a while. */
    suspend fun file(path: String, upload: ByteArray? = null): ByteArray = withContext(Dispatchers.IO) {
        val s = session() ?: throw Refused(401, "signed-out")
        val request = Request.Builder().url(s.url.newBuilder().addPathSegments(path).build()).header("User-Agent", "ShutdownComplete-Android/${BuildConfig.VERSION_NAME}").header("Cookie", "$COOKIE=${s.token}")
            .apply { if (upload != null) post(upload.toRequestBody("application/octet-stream".toMediaType())) }.build()
        http.newBuilder().callTimeout(5, TimeUnit.MINUTES).readTimeout(5, TimeUnit.MINUTES).build().newCall(request).execute().use { res ->
            val bytes = res.body.bytes()
            if (!res.isSuccessful) throw Refused(res.code, runCatching { (Json.parseToJsonElement(bytes.decodeToString()) as JsonObject).str("error") }.getOrNull().orEmpty())
            bytes
        }
    }

    /** Finds the planner at an address as typed; https unless http is spelled out. */
    suspend fun find(typed: String): HttpUrl {
        val text = typed.trim().trimEnd('/')
        val base = (if ("://" in text) text else "https://$text").toHttpUrlOrNull() ?: throw IOException("Bad address")
        if (base.username.isNotEmpty() || base.password.isNotEmpty() || base.query != null || base.fragment != null) throw IOException("Bad address")
        val reply = call(base, "api/auth/state")
        val state = reply.body as? JsonObject ?: throw IOException("Not a planner")
        if (state.bool("signups") == null || state.bool("setup") == null || !reply.url.encodedPath.endsWith("/api/auth/state") ||
            (base.isHttps && !reply.url.isHttps)) throw IOException("Not a planner")
        // where redirects ended: a POST must go straight there
        return reply.url.newBuilder().encodedPath(reply.url.encodedPath.removeSuffix("api/auth/state")).query(null).build()
    }

    /** A session token, or the ticket a two-step code has to be sent with. */
    suspend fun login(url: HttpUrl, email: String, password: String): Pair<String?, String?> {
        val r = call(url, "api/auth/login", "POST", obj("email" to email.trim(), "password" to password, "remember" to true))
        return r.token to (r.body as? JsonObject)?.str("ticket")
    }

    suspend fun login2fa(url: HttpUrl, ticket: String, code: String): String =
        call(url, "api/auth/login/2fa", "POST", obj("ticket" to ticket, "code" to code.trim())).token ?: throw IOException("No session")

    /** Makes an account: a session token, or what it waits for ("verify": the link in an e-mail, "pending": the owner). */
    suspend fun register(url: HttpUrl, email: String, password: String, invite: String?, lang: String): Pair<String?, String?> {
        val form = (call(url, "api/auth/state").body as? JsonObject)?.str("form")
        suspend fun send() = call(url, "api/auth/register", "POST", obj("email" to email.trim(), "password" to password, "invite" to invite, "lang" to lang, "website" to "", "form" to form))
        // the server wants a form to have been open for a moment, and says how long is left
        val r = try { send() } catch (x: Refused) { if (x.code != "too-fast") throw x; kotlinx.coroutines.delay((x.wait ?: 3000) + 200L); send() }
        val o = r.body as? JsonObject
        return r.token to if (o?.flag("verify") == true) "verify" else if (o?.flag("pending") == true) "pending" else null
    }

    /** Asks for a link to choose a new password; false when the server cannot send e-mail. */
    suspend fun forgot(url: HttpUrl, email: String, lang: String): Boolean = (call(url, "api/auth/forgot", "POST", obj("email" to email.trim(), "lang" to lang)).body as? JsonObject)?.flag("mail") == true

    /** Turns the code the browser came back with into a session; only the secret this app kept fits it. */
    suspend fun exchange(url: HttpUrl, code: String, verifier: String): String = call(url, "api/auth/app-code/exchange", "POST", obj("code" to code, "verifier" to verifier)).token ?: throw IOException("No session")

    suspend fun user(url: HttpUrl, token: String): JsonObject? = (call(url, "api/auth/state", token = token).body as? JsonObject)?.child("user")

    suspend fun logout() { signed("api/auth/logout", "POST") }

    suspend fun get(key: String): Remote = remote(signed("api/doc/$key") as JsonObject)

    suspend fun range(from: String, to: String): List<Remote> =
        (signed("api/docs", query = mapOf("from" to from, "to" to to)) as JsonArray).filterIsInstance<JsonObject>().map(::remote)

    suspend fun put(key: String, value: Doc, version: Int, fmt: Int?): Remote =
        remote(signed("api/doc/$key", "PUT", obj("value" to value, "version" to version, "fmt" to fmt)) as JsonObject)

    private fun remote(o: JsonObject) = Remote(o.str("key").orEmpty(), (o["value"] ?: JsonNull) as? JsonObject, o.int("version") ?: 0, o.int("fmt"))

    private companion object {
        const val COOKIE = "sc_session"
        val JSON = "application/json".toMediaType()
    }
}
