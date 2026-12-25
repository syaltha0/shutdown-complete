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
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

class App : Application() {
    val repo by lazy { Repo(this) }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @OptIn(FlowPreview::class)
    override fun onCreate() {
        super.onCreate()
        Notify.channels(this)
        if (repo.state.value.signedIn) SyncWorker.regularly(this)
        // whatever changed a document (this screen, another device, a widget), the alarms and the widget follow
        scope.launch {
            repo.state.distinctUntilChanged { a, b -> a.docs === b.docs && a.signedIn == b.signedIn }.debounce(250).collect {
                Alarms.refresh(this@App)
                PlanWidget().updateAll(this@App)
            }
        }
    }
}

val Context.repo: Repo get() = (applicationContext as App).repo

/** Sends waiting edits once there is a network, and brings changes while the app is closed. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val repo = applicationContext.repo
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
