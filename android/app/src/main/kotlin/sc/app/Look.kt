package sc.app

import android.app.LocaleManager
import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import android.os.Build
import android.os.LocaleList
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.Locale
import java.util.TimeZone

/** What belongs to this phone and not to the account: its theme, the language the app starts in, small answers given once. */
object Look {
    private lateinit var prefs: SharedPreferences
    private val _theme = MutableStateFlow("system")
    val theme: StateFlow<String> = _theme

    fun open(context: Context) {
        prefs = context.getSharedPreferences("look", Context.MODE_PRIVATE)
        _theme.value = prefs.getString("theme", "system") ?: "system"
    }
    fun setTheme(value: String) { prefs.edit { putString("theme", value) }; _theme.value = value }

    /** Android 13 keeps the language of an app itself; before that the app dresses its own contexts in it. */
    fun inLanguage(base: Context): Context {
        val lang = base.getSharedPreferences("look", Context.MODE_PRIVATE).getString("lang", null)
        if (Build.VERSION.SDK_INT >= 33 || lang == null) return base
        val locale = Locale.forLanguageTag(lang)
        Locale.setDefault(locale)
        return base.createConfigurationContext(Configuration(base.resources.configuration).apply { setLocale(locale) })
    }
    /**
     * The same for what speaks without a screen, a tile or a notification: a process the system starts for one of
     * these has the phone's language, whatever was chosen for the app.
     */
    fun spoken(base: Context): Context {
        if (Build.VERSION.SDK_INT < 33) return inLanguage(base)
        val chosen = base.getSystemService(LocaleManager::class.java).applicationLocales
        if (chosen.isEmpty || chosen[0].language == base.resources.configuration.locales[0].language) return base
        return base.createConfigurationContext(Configuration().apply { fontScale = 0f; setLocales(chosen) })
    }
    /** True when the screen has to be made again to show it. */
    fun setLanguage(context: Context, lang: String): Boolean {
        if (prefs.getString("lang", null) == lang) return false
        prefs.edit(commit = true) { putString("lang", lang) }
        if (context.resources.configuration.locales[0].language == lang) return false
        if (Build.VERSION.SDK_INT < 33) return true
        context.getSystemService(LocaleManager::class.java).applicationLocales = LocaleList.forLanguageTags(lang)
        return false
    }

    // ---- answers given once ----
    fun said(key: String): Boolean = prefs.getBoolean("said.$key", false)
    fun say(key: String) = prefs.edit { putBoolean("said.$key", true) }
    fun mark(key: String, on: Boolean) = prefs.edit { putBoolean("said.$key", on) }
    fun text(key: String): String = prefs.getString("text.$key", "").orEmpty()
    fun keep(key: String, value: String) = prefs.edit { putString("text.$key", value) }

    /** The zone the planner was last used in, when the phone is in another one now. */
    fun zoneChange(@Suppress("unused") repo: Repo): Pair<String, String>? {
        val now = TimeZone.getDefault().id
        val was = text("zone")
        if (was.isEmpty()) keep("zone", now)
        return if (was.isEmpty() || was == now) null else was to now
    }
    fun zoneSeen(@Suppress("unused") repo: Repo) = keep("zone", TimeZone.getDefault().id)
}
