package sc.app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import androidx.core.database.sqlite.transaction
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import sc.core.Doc
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * A document on this phone. `base` is the server's version the unsent edits started from; `theirs` is set when another
 * device changed the same thing, until the person picks one.
 */
data class Entry(
    val value: Doc?, val version: Int = 0, val fmt: Int? = null,
    val dirty: Boolean = false, val base: Doc? = null, val theirs: Doc? = null, val theirsVersion: Int = 0,
)

/** The documents in SQLite, so an edit survives the app being closed before it is sent. */
class Store(context: Context, name: String = "planner.db") : SQLiteOpenHelper(context, name, null, 1) {
    override fun onCreate(db: SQLiteDatabase) = db.execSQL(
        "CREATE TABLE docs (key TEXT PRIMARY KEY, value TEXT, version INTEGER NOT NULL, fmt INTEGER, dirty INTEGER NOT NULL, base TEXT, theirs TEXT, theirs_version INTEGER NOT NULL)",
    )
    override fun onUpgrade(db: SQLiteDatabase, from: Int, to: Int) = Unit

    private fun parse(s: String?): Doc? = s?.let { Json.parseToJsonElement(it) as? JsonObject }

    fun all(): Map<String, Entry> = readableDatabase.query("docs", null, null, null, null, null, null).use { c ->
        buildMap {
            while (c.moveToNext()) put(
                c.getString(0),
                Entry(parse(c.getString(1)), c.getInt(2), if (c.isNull(3)) null else c.getInt(3), c.getInt(4) == 1, parse(c.getString(5)), parse(c.getString(6)), c.getInt(7)),
            )
        }
    }

    fun put(key: String, e: Entry) {
        writableDatabase.replaceOrThrow("docs", null, ContentValues().apply {
            put("key", key)
            put("value", e.value?.toString())
            put("version", e.version)
            put("fmt", e.fmt)
            put("dirty", if (e.dirty) 1 else 0)
            put("base", e.base?.toString())
            put("theirs", e.theirs?.toString())
            put("theirs_version", e.theirsVersion)
        })
    }

    fun putAll(entries: Map<String, Entry>) {
        writableDatabase.transaction { entries.forEach { (k, e) -> put(k, e) } }
    }

    fun remove(keys: Collection<String>) = keys.forEach { writableDatabase.delete("docs", "key = ?", arrayOf(it)) }
    fun clear() { writableDatabase.delete("docs", null, null) }
}

/** Who is signed in where. The session token is sealed with a key that never leaves the phone's keystore. */
class Account(context: Context) {
    private val prefs = context.getSharedPreferences("account", Context.MODE_PRIVATE)
    var local: Boolean
        get() = prefs.getBoolean("local", false)
        set(value) = prefs.edit(commit = true) { putBoolean("local", value) }
    val url: String get() = prefs.getString("url", "").orEmpty()
    val email: String get() = prefs.getString("email", "").orEmpty()
    val name: String get() = prefs.getString("name", "").orEmpty()
    val userId: String get() = prefs.getString("user", "").orEmpty()

    fun readToken(): String? = prefs.getString("token", null)?.let { runCatching { open(it) }.getOrNull() }

    fun save(url: String, email: String, name: String, userId: String, token: String) = prefs.edit(commit = true) {
        putString("url", url).putString("email", email).putString("name", name).putString("user", userId).putString("token", seal(token))
    }
    fun rename(name: String, email: String) { if (name != this.name || email != this.email) prefs.edit { putString("name", name).putString("email", email) } }
    /** The session ended; the address and e-mail stay for signing in again. */
    fun dropToken() = prefs.edit(commit = true) { remove("token") }
    fun forget() = prefs.edit(commit = true) { remove("token").remove("user").remove("name") }

    private fun key(): SecretKey = (KeyStore.getInstance(KEYSTORE).apply { load(null) }.getKey(ALIAS, null) as? SecretKey)
        ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).apply {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()

    private fun seal(text: String): String {
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }
    private fun open(sealed: String): String {
        val raw = Base64.decode(sealed, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12)) }
        return String(cipher.doFinal(raw, 12, raw.size - 12))
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "session"
        const val CIPHER = "AES/GCM/NoPadding"
    }
}
