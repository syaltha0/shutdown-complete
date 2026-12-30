package sc.app

import android.app.Application
import android.content.Context
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import androidx.glance.appwidget.updateAll
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import sc.core.activeFocus
import sc.core.featureOn
import sc.core.focusSounds
import sc.core.obj
import java.util.concurrent.TimeUnit

class App : Application() {
    val repo by lazy { Repo(this) }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Look.inLanguage(base))

    @OptIn(FlowPreview::class)
    override fun onCreate() {
        super.onCreate()
        Look.open(this)
        Notify.channels(Look.spoken(this))
        if (repo.state.value.signedIn) SyncWorker.regularly(this)
        // whatever changed a document (this screen, another device, a widget), the alarms and the widget follow
        scope.launch {
            repo.state.distinctUntilChanged { a, b -> a.docs === b.docs && a.available == b.available }.debounce(250).collect {
                if (Ambient.playing.value != null && !focusSounds(repo.state.value.settings)) Ambient.stop(this@App)
                Alarms.refresh(this@App)
                PlanWidget().updateAll(this@App)
                HabitsWidget().updateAll(this@App)
                FocusWidget().updateAll(this@App)
            }
        }
        // friends who may see it learn that a session began, was paused or ended
        scope.launch {
            repo.state.map { s -> if (!s.signedIn || !featureOn(s.settings, "friends")) null else activeFocus(s.doc("day:${s.focusDay}")) ?: obj() }.distinctUntilChanged().debounce(800).collect { if (it != null) repo.presence(it) }
        }
    }
}

val Context.repo: Repo get() = (applicationContext as App).repo

/** Sends waiting edits once there is a network, and brings changes while the app is closed. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val repo = applicationContext.repo
        if (repo.state.value.local) return Result.success()
        val done = repo.sync()
        Alarms.refresh(applicationContext)
        // an edit made while this ran did not queue another run
        return if (done && repo.state.value.docs.values.none { it.dirty && it.theirs == null }) Result.success() else Result.retry()
    }

    companion object {
        // any network that is up: a planner at home answers without the internet, or only through a VPN. The plain
        // "connected" waits until the system has reached the internet itself.
        private val network = Constraints.Builder().setRequiredNetworkRequest(
            NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(), NetworkType.CONNECTED,
        ).build()

        /** A fresh start with every edit: one kept from before may be hours into its pauses between tries. */
        fun soon(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork("send", ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(network).setInitialDelay(5, TimeUnit.SECONDS).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build())
        }
        fun regularly(context: Context) {
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("refresh", ExistingPeriodicWorkPolicy.UPDATE,
                PeriodicWorkRequestBuilder<SyncWorker>(30, TimeUnit.MINUTES).setConstraints(network).build())
        }
        fun stop(context: Context) {
            WorkManager.getInstance(context).apply { cancelUniqueWork("send"); cancelUniqueWork("refresh") }
        }
    }
}
