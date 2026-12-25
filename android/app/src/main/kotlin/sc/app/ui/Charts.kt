package sc.app.ui

import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import sc.app.R
import sc.app.Refused
import java.io.File
import java.io.IOException
import kotlin.math.ceil

/** Upright bars, one or two to a name; `goal` draws a dashed line, `marks` a dot under each; `spoken` names every bar where only some have room for it. */
@Composable fun Bars(names: List<String>, series: List<Pair<List<Float>, Color>>, unit: String, modifier: Modifier = Modifier, height: Dp = 132.dp, goal: Float? = null, marks: List<Boolean>? = null, spoken: List<String> = names, onPick: ((Int) -> Unit)? = null) {
    val peak = maxOf(series.maxOf { it.first.maxOrNull() ?: 0f }, goal ?: 0f)
    val top = if (peak <= 1f) 1f else if (peak <= 2f) 2f else (ceil(peak / 2) * 2)
    var shown by remember { mutableStateOf(false) }
    val rise by animateFloatAsState(if (shown) 1f else 0f, tween(420), label = "bars")
    LaunchedEffect(Unit) { shown = true }
    val rule = ink.rule
    val dash = ink.muted
    Row(modifier.fillMaxWidth()) {
        Column(Modifier.height(height).width(34.dp), verticalArrangement = Arrangement.SpaceBetween) { listOf(top, top / 2, 0f).forEach { Text(if (it % 1f == 0f) "${it.toInt()} $unit" else "$it", style = MaterialTheme.typography.labelSmall, color = ink.muted, maxLines = 1) } }
        Box(Modifier.weight(1f)) {
            Canvas(Modifier.fillMaxWidth().height(height)) {
                listOf(0f, .5f, 1f).forEach { drawLine(rule, Offset(0f, size.height * it), Offset(size.width, size.height * it), 1.dp.toPx()) }
                if (goal != null && goal > 0) (size.height * (1 - goal / top)).let { y -> drawLine(dash, Offset(0f, y), Offset(size.width, y), 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 8f))) }
            }
            Row(Modifier.fillMaxWidth()) {
                names.forEachIndexed { i, name ->
                    val words = spoken[i] + ": " + series.joinToString(", ") { "%.1f %s".format(it.first[i], unit) }
                    Column(Modifier.weight(1f).then(if (onPick != null) Modifier.clickable { onPick(i) } else Modifier).semantics(mergeDescendants = true) { contentDescription = words }, horizontalAlignment = Alignment.CenterHorizontally) {
                        Row(Modifier.height(height), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            series.forEach { (values, color) -> Box(Modifier.widthIn(max = 18.dp).weight(1f, fill = false).fillMaxWidth(if (names.size > 14) .7f else 1f).padding(horizontal = if (series.size == 1 && names.size < 14) 4.dp else 0.dp).fillMaxHeight((values[i] / top * rise).coerceIn(0f, 1f)).clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp)).background(color)) }
                        }
                        if (name.isNotEmpty()) Text(name, Modifier.padding(top = 6.dp).wrapContentWidth(unbounded = true), style = MaterialTheme.typography.labelSmall, color = ink.muted, maxLines = 1, softWrap = false, overflow = TextOverflow.Visible, textAlign = TextAlign.Center)
                        marks?.let { Box(Modifier.padding(top = 5.dp).size(7.dp).clip(CircleShape).background(if (it[i]) ink.primary else ink.raised)) }
                    }
                }
            }
        }
    }
}

/** A name, its amount and a bar for its share. */
@Composable fun Meter(name: String, amount: String, share: Float, color: Color = ink.hue, onClick: (() -> Unit)? = null) = Column(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(vertical = 8.dp)) {
    Row(Modifier.padding(bottom = 6.dp)) { Text(name, Modifier.weight(1f).padding(end = 10.dp), maxLines = 1, overflow = TextOverflow.Ellipsis); Text(amount, style = MaterialTheme.typography.titleSmall) }
    Bar(share, color = color)
}

/** A ring that fills; what it is about stands in the middle. */
@Composable fun Ring(fraction: Float, size: Dp, stroke: Dp, modifier: Modifier = Modifier, color: Color = ink.hue, track: Color = ink.raised, content: @Composable BoxScope.() -> Unit = {}) {
    val f by animateFloatAsState(fraction.coerceIn(0f, 1f), tween(500), label = "ring")
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val s = Stroke(stroke.toPx(), cap = StrokeCap.Round)
            val at = Offset(s.width / 2, s.width / 2)
            val d = Size(this.size.width - s.width, this.size.height - s.width)
            drawArc(track, 0f, 360f, false, at, d, style = s)
            if (f > 0f) drawArc(color, -90f, 360f * f, false, at, d, style = s)
        }
        content()
    }
}

/** What the server answers to a question that is no document; null while it is asked and when it cannot be reached. */
@Composable fun rememberCall(ui: Ui, path: String, query: Map<String, String> = emptyMap(), again: Int = 0): JsonElement? {
    if (ui.planner.local) return null
    var answer by remember(path, query) { mutableStateOf<JsonElement?>(null) }
    LaunchedEffect(path, query, again) { try { answer = ui.repo.call(path, query = query) } catch (_: Refused) {} catch (_: IOException) {} }
    return answer
}

/** Hands a file made here to another app: to keep it, print it or send it on. */
fun share(context: Context, name: String, type: String, bytes: ByteArray) {
    val file = File(File(context.cacheDir, "shared").apply { mkdirs() }, name.replace(Regex("[/\\\\:]"), "-")).apply { writeBytes(bytes) }
    val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
}
@Composable fun Share(@Suppress("unused") ui: Ui, label: String, name: String, type: String, text: () -> String) {
    val context = LocalContext.current
    Tool(Icons.Share, label, { share(context, name, type, text().toByteArray()) })
}

/** Asks for a file and reads it. */
@Composable fun rememberFile(types: Array<String>, onRead: (String, ByteArray) -> Unit): () -> Unit {
    val context = LocalContext.current
    val open = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) context.contentResolver.openInputStream(uri)?.use { onRead(uri.lastPathSegment.orEmpty(), it.readBytes()) }
    }
    return { open.launch(types) }
}

/** The words for what went wrong with a question to the server. */
fun problem(context: Context, x: Exception): String = when {
    x is Refused && x.code == "wrong" -> context.getString(R.string.w_emailChange_errors_wrong)
    x is Refused && (x.code == "too-many" || x.status == 429) -> context.getString(R.string.error_many)
    x is Refused && x.code == "bad-code" -> context.getString(R.string.error_code)
    x is Refused -> context.getString(R.string.error_server)
    else -> context.getString(R.string.error_connection)
}
fun Ui.attempt(context: Context, onFail: (Refused) -> Boolean = { false }, block: suspend () -> Unit) {
    scope.launch { try { block() } catch (x: Refused) { if (!onFail(x)) say(problem(context, x)) } catch (x: IOException) { say(problem(context, x)) } }
}

fun JsonElement?.obj(): JsonObject = this as? JsonObject ?: JsonObject(emptyMap())
