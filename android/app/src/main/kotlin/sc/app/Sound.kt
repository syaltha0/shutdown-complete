package sc.app

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.IBinder
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonObject
import sc.core.num
import sc.core.str
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/** Sounds to focus by, made here from shaped noise as in the web client: nothing is downloaded and nothing loops audibly. */
object Ambient {
    val KINDS = listOf("rain", "waves", "fire", "brown")
    fun name(kind: String) = when (kind) { "waves" -> R.string.w_ambient_waves; "fire" -> R.string.w_ambient_fire; "brown" -> R.string.w_ambient_brown; else -> R.string.w_ambient_rain }
    /** The one played last, for the button that only says "on". */
    val usual: String get() = Look.text("ambient").takeIf { it in KINDS } ?: KINDS[0]
    private const val RATE = 32_000
    private val _playing = MutableStateFlow<String?>(null)
    val playing: StateFlow<String?> = _playing
    @Volatile var volume: Float = .5f
        private set
    @Volatile private var turn = 0

    fun setVolume(v: Float) { volume = v; Look.keep("volume", v.toString()) }

    fun play(context: Context, kind: String?) {
        if (kind == null) return stop(context)
        volume = Look.text("volume").toFloatOrNull() ?: .5f
        Look.keep("ambient", kind)
        _playing.value = kind
        val mine = ++turn
        context.startForegroundService(Intent(context, SoundService::class.java))
        thread(name = "ambient") { run(kind) { turn == mine } }
    }
    fun stop(context: Context) {
        turn++
        _playing.value = null
        context.stopService(Intent(context, SoundService::class.java))
    }

    private fun run(kind: String, on: () -> Boolean) {
        val size = maxOf(AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), RATE / 2)
        val track = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build()).setBufferSizeInBytes(size).build()
        val voice = Voice(kind)
        val chunk = ShortArray(RATE / 20)
        var gain = 0f
        track.play()
        // fades in, and out once it is no longer wanted
        while (on() || gain > .002f) {
            val goal = if (on()) volume * .9f else 0f
            for (i in chunk.indices) {
                gain += (goal - gain) * .00008f
                chunk[i] = (voice.next() * gain * 32000).coerceIn(-32000f, 32000f).toInt().toShort()
            }
            track.write(chunk, 0, chunk.size)
        }
        track.stop()
        track.release()
    }

    private class Voice(private val kind: String) {
        private val random = Random(System.nanoTime())
        private var brown = 0f
        private var low = 0f
        private var low2 = 0f
        private var time = 0.0
        private var level = .3f
        private var goal = .3f
        private var crackle = 0f
        private var wait = 0

        fun next(): Float {
            val white = random.nextFloat() * 2 - 1
            brown = (brown + .02f * white) / 1.02f
            time += 1.0 / RATE
            return when (kind) {
                "rain" -> {
                    // hiss without its lowest part, its loudness rippling like drops on a window
                    low += (white - low) * .09f
                    low2 += (white - low - low2) * .62f
                    if (random.nextInt(4000) == 0) goal = .22f + random.nextFloat() * .16f
                    level += (goal - level) * .0008f
                    low2 * level * 1.3f
                }
                "waves" -> { low += (brown * 3.5f - low) * .2f; low * (.42f + .36f * sin(2 * PI * .12 * time).toFloat() + .08f * sin(2 * PI * .047 * time).toFloat()) }
                "fire" -> {
                    low += (brown * 3.5f - low) * .08f
                    if (--wait <= 0) { wait = random.nextInt(if (random.nextInt(5) == 0) RATE else RATE / 5) + 400; crackle = .25f + random.nextFloat() * .5f }
                    crackle *= .9965f
                    low * .9f + white * crackle * crackle * 1.4f
                }
                else -> { low += (brown * 3.5f - low) * .17f; low * .8f }
            }
        }
    }
}

/** Keeps the sound going with the screen off. */
class SoundService : Service() {
    private var focus: AudioFocusRequest? = null
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) { Ambient.stop(this); return START_NOT_STICKY }
        val stop = android.app.PendingIntent.getService(this, 7, Intent(this, SoundService::class.java).setAction(STOP), android.app.PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(this, Notify.TIMER).setSmallIcon(R.drawable.ic_mark).setContentTitle(getString(R.string.w_ambientLabel)).setOngoing(true).setSilent(true).addAction(0, getString(R.string.w_stop), stop).build()
        ServiceCompat.startForeground(this, 9, n, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        // a call or another player ends it, as with any music
        if (focus == null) {
            val r = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
                .setOnAudioFocusChangeListener { if (it == AudioManager.AUDIOFOCUS_LOSS || it == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) Ambient.stop(this) }.build()
            focus = r
            getSystemService(AudioManager::class.java).requestAudioFocus(r)
        }
        return START_NOT_STICKY
    }
    override fun onDestroy() { focus?.let { getSystemService(AudioManager::class.java).abandonAudioFocusRequest(it) }; super.onDestroy() }

    companion object { const val STOP = "sc.app.STOP_SOUND" }
}

/** The bell at the end of a phase, by the account's choice, and the words said aloud after it. */
object Bell {
    fun ring(focus: JsonObject) = thread(name = "bell") {
        val tones = when (focus.str("bell")) { "soft" -> listOf(440, 660); "single" -> listOf(880); else -> listOf(660, 880, 1320) }
        val loud = (focus.num("volume") ?: 1.0).coerceIn(0.0, 1.0)
        val rate = 44_100
        val length = rate * (tones.size * 16 + 70) / 100
        val out = ShortArray(length)
        for (i in 0 until length) {
            var v = 0.0
            tones.forEachIndexed { k, f ->
                val t = i / rate.toDouble() - k * .16
                if (t in 0.0..0.65) v += sin(2 * PI * f * t) * min(1.0, t / .02) * exp(-t * 8.5)
            }
            out[i] = (v * loud * .45 * 32000).toInt().coerceIn(-32000, 32000).toShort()
        }
        val track = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
            .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(length * 2).build()
        track.write(out, 0, length)
        track.play()
        Thread.sleep(length * 1000L / rate + 150)
        track.release()
    }

    fun say(context: Context, text: String) {
        var speech: TextToSpeech? = null
        speech = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) speech?.run { language = locale(context); speak(text, TextToSpeech.QUEUE_FLUSH, null, "phase") }
        }
    }
}
