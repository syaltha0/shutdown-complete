package sc.app.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.Instant
import java.time.ZoneOffset

/** What every screen needs: the documents as they are now, where edits go, the way to other screens, and a way to say "done" with an undo. */
open class Ui(val repo: Repo, val planner: Planner, private val nav: Nav, private val snackbar: SnackbarHostState, val scope: CoroutineScope, private val undoLabel: String) {
    val settings: JsonObject get() = planner.settings
    val today: String get() = planner.today
    /** The first day of the week as it is shown: 1 Monday, 0 Sunday, 6 Saturday. */
    val weekStart: Int = planner.settings.int("weekStart")?.takeIf { it == 0 || it == 6 } ?: 1
    val thisWeek: String get() = weekOf(today, weekStart)
    val deep: Boolean get() = nav.stack.size > 1

    fun on(feature: String) = !(planner.local && feature == "friends") && featureOn(settings, feature)
    fun go(route: String) = nav.go(route)
    /** Another day, week… of the screen that is open: no step back to each of them. */
    fun swap(route: String) = nav.swap(route)
    fun back() = nav.back()
    fun doc(key: String): Doc = planner.doc(key) ?: emptyFor(key)
    fun saveSettings(vararg fields: Pair<String, Any?>) { repo.edit("settings") { it.with(*fields) } }
    fun saveView(page: String, vararg fields: Pair<String, Any?>) { repo.edit("settings") { s -> (s.child("views") ?: obj()).let { v -> s.with("views" to v.with(page to (v.child(page) ?: obj()).with(*fields))) } } }

    open fun undo(message: String, action: () -> Unit) {
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            if (snackbar.showSnackbar(message, undoLabel, duration = SnackbarDuration.Short) == SnackbarResult.ActionPerformed) action()
        }
    }
    open fun say(message: String) { scope.launch { snackbar.currentSnackbarData?.dismiss(); snackbar.showSnackbar(message, duration = SnackbarDuration.Short) } }
    fun say(id: Int) = say(repo.words(id))
}

/** A flick to the side: to the one before or after. Vertical scrolling and drags inside keep their own gestures. */
fun Modifier.swipe(back: () -> Unit, on: () -> Unit): Modifier = composed {
    val b by rememberUpdatedState(back)
    val f by rememberUpdatedState(on)
    pointerInput(Unit) {
        var sum = 0f
        detectHorizontalDragGestures(onDragStart = { sum = 0f }, onDragEnd = { if (sum > 72.dp.toPx()) b() else if (sum < -72.dp.toPx()) f() }) { _, d -> sum += d }
    }
}

/** What the floating bar at the bottom covers: a screen runs on behind it and ends above it. */
val LocalBarSpace = compositionLocalOf { 0.dp }
/** Where seven days or five places share the width, letters grow only a little with the phone's text size: a cut number says less than a small one. */
@Composable fun Dense(content: @Composable () -> Unit) {
    val d = androidx.compose.ui.platform.LocalDensity.current
    CompositionLocalProvider(androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(d.density, minOf(d.fontScale, 1.15f)), content = content)
}
/** A phone lying on its side: wide and low, so what is stacked elsewhere stands side by side. */
val isFlat: Boolean @Composable get() = androidx.compose.ui.platform.LocalWindowInfo.current.containerSize.let { s -> s.width > s.height && s.height < with(androidx.compose.ui.platform.LocalDensity.current) { 480.dp.toPx() } }
/** The edge of what floats over the page: in the dark a shadow alone does not tell it from the cards behind. */
val floatEdge: androidx.compose.foundation.BorderStroke? @Composable get() = if (ink.dark) androidx.compose.foundation.BorderStroke(1.dp, ink.border) else null

/** A screen's title row, its actions, then its content in one scroll. The title stays in a slim bar once it has scrolled away. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Screen(ui: Ui, title: String, sub: String? = null, bones: Bones = Bones.Cards, needs: String? = null, actions: @Composable RowScope.() -> Unit = {}, swipe: Pair<() -> Unit, () -> Unit>? = null, scroll: ScrollState? = rememberScrollState(), content: @Composable ColumnScope.() -> Unit) {
    var pulling by remember { mutableStateOf(false) }
    LaunchedEffect(pulling, ui.planner.link) { if (pulling) { delay(700); if (ui.planner.link != Link.Working) pulling = false } }
    // what is still unknown is neither counted nor called empty; `needs` is the range the screen asked for, "from|to"
    val waiting = ui.planner.filling || needs != null && needs in ui.planner.arriving
    val body: @Composable BoxScope.() -> Unit = {
        Column(Modifier.fillMaxSize().then(if (swipe != null) Modifier.swipe(swipe.first, swipe.second) else Modifier).then(if (scroll != null) Modifier.verticalScroll(scroll) else Modifier.padding(bottom = LocalBarSpace.current)).padding(horizontal = 16.dp)) {
            Row(Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                if (ui.deep) Tool(Icons.Left, stringResource(R.string.back), ui::back, modifier = Modifier.offset(x = (-12).dp))
                Column(Modifier.weight(1f).then(if (ui.deep) Modifier.offset(x = (-8).dp) else Modifier.padding(start = 4.dp))) {
                    Text(title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (!sub.isNullOrEmpty() && !waiting) Text(sub, style = MaterialTheme.typography.bodyMedium, color = ink.muted)
                }
                actions()
            }
            if (waiting) Skeleton(bones) else content()
            if (scroll != null) Spacer(Modifier.height(40.dp + LocalBarSpace.current))
        }
        if (scroll != null) {
            val away by remember { derivedStateOf { scroll.value > 160 } }
            AnimatedVisibility(away, enter = fadeIn() + slideInVertically { -it }, exit = fadeOut() + slideOutVertically { -it }) {
                Column(Modifier.fillMaxWidth().background(ink.ground).clearAndSetSemantics {}) {
                    Row(Modifier.height(44.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (ui.deep) IconButton(ui::back) { Icon(Icons.Left, null, tint = ink.text) } else Spacer(Modifier.width(12.dp))
                        Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    HorizontalDivider(color = ink.border)
                }
            }
        }
    }
    if (ui.planner.local) Box(Modifier.fillMaxSize(), content = body)
    else PullToRefreshBox(pulling, { pulling = true; ui.repo.syncSoon() }, Modifier.fillMaxSize(), content = body)
}

@Composable fun Tool(icon: ImageVector, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, tint: Color = ink.text) =
    IconButton(onClick, modifier, enabled = enabled) { Icon(icon, label, tint = if (enabled) tint else ink.control) }

/** Three dots with what else can be done. A null label is a line between groups. */
@Composable fun Menu(label: String, items: List<Pair<String, () -> Unit>?>, icon: ImageVector = Icons.More, tint: Color = ink.muted, danger: String? = null) {
    var open by remember { mutableStateOf(false) }
    Box {
        Tool(icon, label, { open = true }, tint = tint)
        DropdownMenu(open, { open = false }, containerColor = ink.surface, shape = MaterialTheme.shapes.small) {
            for (it in items) if (it == null) Rule() else DropdownMenuItem({ Text(it.first, color = if (it.first == danger) ink.negative else ink.text) }, { open = false; it.second() })
        }
    }
}

@Composable fun Card(modifier: Modifier = Modifier, title: String? = null, trailing: String? = null, padding: Dp = 18.dp, action: Pair<String, () -> Unit>? = null, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val inside: @Composable () -> Unit = {
        Column(Modifier.padding(padding)) {
            if (title != null) Row(Modifier.fillMaxWidth().padding(bottom = 6.dp).then(if (padding == 0.dp) Modifier.padding(start = 18.dp, end = 18.dp, top = 16.dp) else Modifier), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).semantics { heading() })
                if (trailing != null) Text(trailing, style = MaterialTheme.typography.bodySmall, color = ink.muted)
                if (action != null) Quiet(action.first, action.second, Modifier.offset(x = 8.dp), color = ink.muted)
            }
            content()
        }
    }
    val m = modifier.fillMaxWidth().padding(bottom = 12.dp)
    if (onClick != null) Surface(onClick, m, shape = MaterialTheme.shapes.medium, color = ink.surface, content = inside) else Surface(m, shape = MaterialTheme.shapes.medium, color = ink.surface, content = inside)
}

@Composable fun Rule() = HorizontalDivider(color = ink.rule)
@Composable fun Muted(text: String, modifier: Modifier = Modifier) = Text(text, modifier, color = ink.muted, style = MaterialTheme.typography.bodyMedium)
@Composable fun Small(text: String, modifier: Modifier = Modifier, color: Color = ink.muted) = Text(text, modifier, color = color, style = MaterialTheme.typography.bodySmall)
/** Nothing here yet, and what to do about it. */
@Composable fun Empty(text: String, action: String? = null, onClick: () -> Unit = {}) = Column(Modifier.fillMaxWidth().padding(vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Text(text, color = ink.muted, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
    if (action != null) Secondary(action, onClick)
}

@Composable fun Primary(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) =
    Button(onClick, modifier.heightIn(min = 50.dp), enabled, shape = CircleShape) { Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis) }

@Composable fun Secondary(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) =
    Button(onClick, modifier.heightIn(min = 46.dp), enabled, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = ink.raised, contentColor = ink.text, disabledContainerColor = ink.raised, disabledContentColor = ink.muted),
        contentPadding = PaddingValues(horizontal = 18.dp)) { Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis) }

@Composable fun Danger(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) =
    Button(onClick, modifier.heightIn(min = 46.dp), enabled, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = ink.raised, contentColor = ink.negative, disabledContainerColor = ink.raised, disabledContentColor = ink.muted)) { Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis) }

@Composable fun Quiet(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = ink.text, enabled: Boolean = true) =
    TextButton(onClick, modifier.heightIn(min = 44.dp), enabled, colors = ButtonDefaults.textButtonColors(contentColor = color), contentPadding = PaddingValues(horizontal = 8.dp)) { Text(text) }

/** One choice of a few, side by side; the mark slides to the chosen one. */
@Composable fun <T> Segments(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    val haptics = LocalHapticFeedback.current
    val at by animateFloatAsState(options.indexOfFirst { it.first == selected }.coerceAtLeast(0).toFloat(), spring(dampingRatio = .82f, stiffness = 500f), label = "segment")
    val chosen = ink.chosen
    val any = options.any { it.first == selected }
    Row(modifier.fillMaxWidth().clip(CircleShape).background(ink.raised).padding(3.dp).drawBehind {
        val w = size.width / options.size
        if (any) drawRoundRect(chosen, Offset(w * at, 0f), Size(w, size.height), CornerRadius(size.height / 2))
    }.selectableGroup()) {
        for ((value, label) in options) {
            val on = value == selected
            Box(
                Modifier.weight(1f).heightIn(min = 40.dp).clip(CircleShape).selectable(on, role = Role.Tab) { if (!on) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick); onSelect(value) }.padding(horizontal = 6.dp, vertical = 9.dp),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) ink.text else ink.muted, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

@Composable fun Choice(label: String, selected: Boolean, onClick: () -> Unit) = FilterChip(
    selected, onClick, { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) }, Modifier.inSight(selected).heightIn(min = 40.dp).widthIn(max = 260.dp), shape = CircleShape,
    colors = FilterChipDefaults.filterChipColors(containerColor = ink.raised, labelColor = ink.text, selectedContainerColor = ink.primary, selectedLabelColor = ink.onPrimary), border = null,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable fun Choices(modifier: Modifier = Modifier, content: @Composable FlowRowScope.() -> Unit) =
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), content = content)

private val LocalChips = staticCompositionLocalOf<ScrollState?> { null }
/** Chips that run off to the side instead of wrapping. The row begins where the chosen one can be seen. */
@Composable fun ChipRow(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    val scroll = rememberScrollState()
    CompositionLocalProvider(LocalChips provides scroll) {
        Row(modifier.fillMaxWidth().horizontalScroll(scroll), horizontalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}
@Composable private fun Modifier.inSight(selected: Boolean): Modifier {
    val row = LocalChips.current ?: return this
    // only the one that is chosen as the row appears: a tap must not move the row under the finger
    val waiting = remember { booleanArrayOf(selected) }
    val scope = rememberCoroutineScope()
    val next = with(LocalDensity.current) { 32.dp.toPx() }
    return if (!waiting[0]) this else onPlaced { at ->
        val end = at.positionInParent().x + at.size.width
        if (waiting[0] && row.viewportSize > 0) {
            waiting[0] = false
            if (end > row.viewportSize) scope.launch { row.scrollTo((end - row.viewportSize + next).toInt().coerceAtMost(row.maxValue)) }
        }
    }
}

/** Weekdays to choose from, in the order the week is shown; Monday = 0. */
@Composable fun DayChips(ui: Ui, days: List<Int>, onChange: (List<Int>) -> Unit) {
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (d in weekDays(ui.thisWeek, ui.weekStart)) {
            val i = weekdayOf(d)
            val on = i in days
            val name = dateText(context, d, "EEEE")
            Box(Modifier.weight(1f).height(42.dp).clip(CircleShape).background(if (on) ink.primary else ink.raised).toggleable(on, role = Role.Checkbox) { onChange(if (on) days - i else (days + i).sorted()) }.semantics { contentDescription = name }, contentAlignment = Alignment.Center) {
                Text(dateText(context, d, "EEE").take(3), color = if (on) ink.onPrimary else ink.text, style = MaterialTheme.typography.labelSmall, maxLines = 1)
            }
        }
    }
}

/** The square tick of the web client, drawn in with a small spring; the whole row around it is the target.
 *  A repeating task shows the repeat arrows until it is done for good: ticking it brings the next date. `line` is the colour of its priority. */
@Composable fun Tick(on: Boolean, modifier: Modifier = Modifier, again: Boolean = false, line: Color = ink.control) {
    val full by animateFloatAsState(if (on) 1f else 0f, spring(dampingRatio = .55f, stiffness = 700f), label = "tick")
    val shape = MaterialTheme.shapes.extraSmall
    val edge = if (!again || on) Modifier.clip(shape).border(1.6.dp, if (on) ink.primary else line, shape) else Modifier.drawBehind {
        val u = size.minDimension / 18f
        val arrows = Path().apply {
            fun arrow(vararg p: Float) = p.toList().chunked(2).forEachIndexed { i, (x, y) -> if (i == 0) moveTo((x - 1f) * u, (y - 1f) * u) else lineTo((x - 1f) * u, (y - 1f) * u) }
            arrow(3f, 9f, 3f, 5f, 17f, 5f); arrow(14f, 2f, 17f, 5f, 14f, 8f)
            arrow(17f, 11f, 17f, 15f, 3f, 15f); arrow(6f, 12f, 3f, 15f, 6f, 18f)
        }
        drawPath(arrows, line, style = Stroke(1.5f * u, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
    Box(modifier.size(24.dp).then(edge), contentAlignment = Alignment.Center) {
        Box(Modifier.fillMaxSize().scale(full.coerceIn(0f, 1.1f)).clip(shape).background(ink.primary))
        if (full > .2f) Icon(Icons.Check, null, Modifier.size(18.dp).scale(full), tint = ink.onPrimary)
    }
}

/** A ticked line: the box toggles, the words open it when there is something to open. With `picks` the tick chooses and nothing is crossed out. */
@Composable fun TickRow(text: String, done: Boolean, onToggle: () -> Unit, meta: String? = null, late: Boolean = false, onOpen: (() -> Unit)? = null, picks: Boolean = false, again: Boolean = false, line: Color = ink.control, later: Boolean = false, trailing: @Composable () -> Unit = {}) {
    val haptics = LocalHapticFeedback.current
    val toggle = { haptics.performHapticFeedback(if (done) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn); onToggle() }
    Row(Modifier.fillMaxWidth().heightIn(min = if (LocalCompact.current) 44.dp else 52.dp), verticalAlignment = Alignment.CenterVertically) {
        val label = text.ifEmpty { stringResource(R.string.untitled) }
        val color by animateColorAsState(if (done && !picks || later) ink.muted else ink.text, label = "words")
        val words: @Composable (Modifier) -> Unit = { m ->
            Column(m.padding(vertical = 8.dp)) {
                Text(label, color = color, textDecoration = if (done && !picks) TextDecoration.LineThrough else null, style = MaterialTheme.typography.bodyLarge)
                if (!meta.isNullOrEmpty()) Text(meta, color = if (late) ink.negative else ink.muted, style = MaterialTheme.typography.bodySmall)
            }
        }
        if (onOpen == null) Row(Modifier.weight(1f).toggleable(done, role = Role.Checkbox) { toggle() }, verticalAlignment = Alignment.CenterVertically) {
            Tick(done, Modifier.padding(end = 14.dp).size(24.dp), again, line)
            words(Modifier.weight(1f))
        } else {
            Box(Modifier.size(48.dp).offset(x = (-12).dp).toggleable(done, role = Role.Checkbox) { toggle() }.semantics { contentDescription = label }, contentAlignment = Alignment.Center) { Tick(done, again = again, line = line) }
            words(Modifier.weight(1f).offset(x = (-10).dp).clickable(onClick = onOpen))
        }
        trailing()
    }
}

/** A line that leads somewhere, or says something. */
@Composable fun Line(title: String, sub: String? = null, trailing: String? = null, icon: ImageVector? = null, onClick: (() -> Unit)? = null, danger: Boolean = false, end: (@Composable () -> Unit)? = null) =
    Row(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).heightIn(min = 52.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        if (icon != null) Icon(icon, null, tint = if (danger) ink.negative else ink.text)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, color = if (danger) ink.negative else ink.text)
            if (!sub.isNullOrEmpty()) Small(sub)
        }
        if (trailing != null) Text(trailing, color = ink.muted, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 170.dp))
        if (end != null) end() else if (onClick != null) Icon(Icons.Right, null, Modifier.size(18.dp), tint = ink.muted)
    }

@Composable fun SwitchRow(title: String, on: Boolean, onChange: (Boolean) -> Unit, sub: String? = null, enabled: Boolean = true) =
    Row(Modifier.fillMaxWidth().toggleable(on, enabled, Role.Switch, onValueChange = onChange).heightIn(min = 56.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 14.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, color = if (enabled) ink.text else ink.muted)
            if (!sub.isNullOrEmpty()) Small(sub)
        }
        Switch(on, null, enabled = enabled, colors = SwitchDefaults.colors(uncheckedTrackColor = ink.raised, uncheckedBorderColor = ink.control, uncheckedThumbColor = ink.muted))
    }

/** Numbers side by side, each over its name. */
@Composable fun Facts(vararg facts: Pair<String, String>, modifier: Modifier = Modifier, hue: Boolean = false) = Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    facts.forEachIndexed { i, (value, label) ->
        Column(Modifier.weight(1f)) {
            // a long number shrinks: half of one would be wrong
            val style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum", lineHeight = MaterialTheme.typography.titleLarge.fontSize * 1.3f, color = if (hue && i == 0) ink.hue else ink.text)
            androidx.compose.foundation.text.BasicText(value, style = style, maxLines = 1, softWrap = false, autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(11.sp, style.fontSize, 0.5.sp))
            Small(label)
        }
    }
}

/** How far along something is; the change is animated. */
@Composable fun Bar(fraction: Float, modifier: Modifier = Modifier, color: Color = ink.hue, height: Dp = 6.dp) {
    val f by animateFloatAsState(fraction.coerceIn(0f, 1f), spring(stiffness = 200f), label = "bar")
    Box(modifier.fillMaxWidth().height(height).clip(CircleShape).background(ink.raised)) { Box(Modifier.fillMaxHeight().fillMaxWidth(f).clip(CircleShape).background(color)) }
}

@Composable fun Confirm(title: String, text: String? = null, confirm: String, danger: Boolean = false, onClose: () -> Unit, onConfirm: () -> Unit) = AlertDialog(onClose, containerColor = ink.surface, shape = MaterialTheme.shapes.large,
    title = { Text(title, style = MaterialTheme.typography.titleMedium) }, text = text?.let { { Text(it) } },
    confirmButton = { Quiet(confirm, { onClose(); onConfirm() }, color = if (danger) ink.negative else ink.text) }, dismissButton = { Quiet(stringResource(R.string.cancel), onClose) })

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun DateDialog(date: String, onClose: () -> Unit, onPick: (String) -> Unit) {
    val state = rememberDatePickerState(date.date().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
    DatePickerDialog(onClose, confirmButton = {
        Quiet(stringResource(R.string.ok), { onClose(); state.selectedDateMillis?.let { onPick(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) } })
    }, dismissButton = { Quiet(stringResource(R.string.cancel), onClose) }) { DatePicker(state) }
}

/** A date that opens a calendar; with `onClear` it can also be none. */
@Composable fun DateField(label: String, date: String?, onPick: (String?) -> Unit, modifier: Modifier = Modifier, clear: Boolean = true, none: String = stringResource(R.string.none), start: String? = null) {
    var open by remember { mutableStateOf(false) }
    PickField(label, date?.let { dateText(LocalContext.current, it, "EEEdMMMy") } ?: none, { open = true }, modifier, if (clear && date != null) ({ onPick(null) }) else null)
    if (open) DateDialog(date ?: start ?: java.time.LocalDate.now().toString(), { open = false }) { onPick(it) }
}

@Composable fun TimeField(label: String, minute: Int?, onPick: (Int?) -> Unit, modifier: Modifier = Modifier, clear: Boolean = false) {
    var open by remember { mutableStateOf(false) }
    val context = LocalContext.current
    PickField(label, minute?.let { clock(context, it) } ?: stringResource(R.string.none), { open = true }, modifier, if (clear && minute != null) ({ onPick(null) }) else null)
    if (open) PickTime(minute ?: 540, { open = false }) { onPick(it) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun PickTime(minute: Int, onClose: () -> Unit, onPick: (Int) -> Unit) {
    val state = rememberTimePickerState(minute / 60 % 24, minute % 60, !halfDay(LocalContext.current))
    AlertDialog(onClose, containerColor = ink.surface, confirmButton = { Quiet(stringResource(R.string.ok), { onClose(); onPick(state.hour * 60 + state.minute) }) },
        dismissButton = { Quiet(stringResource(R.string.cancel), onClose) }, text = { TimePicker(state) })
}

@Composable private fun PickField(label: String, value: String, onClick: () -> Unit, modifier: Modifier, onClear: (() -> Unit)?) = Column(modifier) {
    if (label.isNotEmpty()) Small(label, Modifier.padding(start = 4.dp, bottom = 4.dp))
    Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).background(ink.raised).clickable(role = Role.Button, onClickLabel = label, onClick = onClick).heightIn(min = 50.dp).padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(value, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (onClear != null) Tool(Icons.Close, stringResource(R.string.remove_of, label), onClear, tint = ink.muted) else Spacer(Modifier.width(14.dp))
    }
}

/** One of a list, chosen from a menu. */
@Composable fun <T> Picker(label: String, options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        PickField(label, options.find { it.first == selected }?.second.orEmpty(), { open = true }, Modifier, null)
        DropdownMenu(open, { open = false }, containerColor = ink.surface, shape = MaterialTheme.shapes.small) {
            options.forEach { (v, name) -> DropdownMenuItem({ Text(name) }, { open = false; onSelect(v) }, trailingIcon = if (v == selected) ({ Icon(Icons.Check, null, Modifier.size(18.dp)) }) else null) }
        }
    }
}

/** The way between the day, the week, the month and the list of days ahead. */
@Composable fun ViewMenu(ui: Ui, view: String, date: String) {
    var jumping by remember { mutableStateOf(false) }
    Menu(stringResource(R.string.view), listOf(
    R.string.w_calendarViews_day to "day/$date", R.string.w_calendarViews_week to "week/${weekOf(date, ui.weekStart)}", R.string.w_calendarViews_month to "month/${monthOf(date)}", R.string.w_calendarViews_agenda to "agenda/$date",
).filter { (_, r) -> !r.startsWith("$view/") && (ui.on("longTerm") || !r.startsWith("month")) }.map { (name, r) -> stringResource(name) to { ui.go(r) } } + listOf(null, stringResource(R.string.w_calendarViews_jump) to { jumping = true }), icon = Icons.Month, tint = ink.text)
    if (jumping) DateDialog(date, { jumping = false }) { d -> ui.swap(when (view) { "week" -> "week/${weekOf(d, ui.weekStart)}"; "month" -> "month/${monthOf(d)}"; else -> "$view/$d" }) }
}

/** Before and after, and back to the present one. */
@Composable fun RowScope.Stepper2(before: String, after: String, onBefore: () -> Unit, onAfter: () -> Unit) {
    Tool(Icons.Left, before, onBefore)
    Tool(Icons.Right, after, onAfter)
}

@Composable fun SearchField(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, focus: Boolean = false) {
    val requester = remember { FocusRequester() }
    if (focus) LaunchedEffect(Unit) { requester.requestFocus() }
    TextField(value, onChange, modifier.fillMaxWidth().padding(bottom = 10.dp).focusRequester(requester), placeholder = { Text(label, color = ink.muted, maxLines = 1) }, singleLine = true, shape = CircleShape, textStyle = MaterialTheme.typography.bodyLarge,
        leadingIcon = { Icon(Icons.Search, null, tint = ink.muted) }, trailingIcon = if (value.isNotEmpty()) ({ Tool(Icons.Close, stringResource(R.string.w_historySearch_clear), { onChange("") }, tint = ink.muted) }) else null,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), colors = TextFieldDefaults.colors(focusedContainerColor = ink.surface, unfocusedContainerColor = ink.surface, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
}

/** A longer text that is saved as it is written. */
@Composable fun Notes(value: String, onSave: (String) -> Unit, placeholder: String, label: String = placeholder, lines: Int = 4) {
    var own by rememberSaveable { mutableStateOf(value) }
    var sent by remember { mutableStateOf(value) }
    // what another device wrote comes in while nothing here waits to be saved
    LaunchedEffect(value) { if (own == sent && value != own) { own = value }; sent = value }
    LaunchedEffect(own) { if (own != sent) { delay(500); sent = own; onSave(own) } }
    val now by rememberUpdatedState(own)
    DisposableEffect(Unit) { onDispose { if (now != sent) onSave(now) } }
    TextField(own, { own = it }, Modifier.fillMaxWidth().semantics { contentDescription = label }, placeholder = { Text(placeholder, color = ink.muted) }, minLines = lines, shape = MaterialTheme.shapes.small, textStyle = MaterialTheme.typography.bodyLarge,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), colors = TextFieldDefaults.colors(focusedContainerColor = ink.raised, unfocusedContainerColor = ink.raised.copy(alpha = .6f), focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
}

@Composable fun Field(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, lines: Int = 1, onDone: (() -> Unit)? = null, placeholder: String? = null, type: KeyboardType = KeyboardType.Text, error: Boolean = false) {
    // the field owns the cursor; the text is the caller's
    var own by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    val shown = if (own.text == value) own else TextFieldValue(value, TextRange(value.length))
    Field(shown, { own = it; if (it.text != value) onChange(it.text) }, label, modifier, lines, onDone, placeholder, type, error)
}

@Composable fun Field(value: TextFieldValue, onChange: (TextFieldValue) -> Unit, label: String, modifier: Modifier = Modifier, lines: Int = 1, onDone: (() -> Unit)? = null, placeholder: String? = null, type: KeyboardType = KeyboardType.Text, error: Boolean = false) =
    TextField(
        value, onChange, modifier.fillMaxWidth(), label = if (label.isEmpty()) null else ({ Text(label) }), placeholder = placeholder?.let { { Text(it, color = ink.muted) } }, minLines = lines, maxLines = if (onDone != null) 4 else lines + 4,
        singleLine = false, shape = MaterialTheme.shapes.small, textStyle = MaterialTheme.typography.bodyLarge, isError = error,
        keyboardOptions = KeyboardOptions(capitalization = if (type == KeyboardType.Text) KeyboardCapitalization.Sentences else KeyboardCapitalization.None, keyboardType = type, imeAction = if (onDone != null) ImeAction.Done else ImeAction.Default), keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        colors = TextFieldDefaults.colors(focusedContainerColor = ink.raised, unfocusedContainerColor = ink.raised, errorContainerColor = ink.raised, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, focusedLabelColor = ink.muted, unfocusedLabelColor = ink.muted),
    )

/** A time moved by quarter hours. */
@Composable fun TimeStepper(label: String, minute: Int, onChange: (Int) -> Unit, modifier: Modifier = Modifier, step: Int = 15, range: IntRange = 0..(30 * 60)) {
    val time = clock(LocalContext.current, minute)
    Stepper(label, time, { onChange((minute - step).coerceIn(range)) }, { onChange((minute + step).coerceIn(range)) }, modifier)
}

@Composable fun Stepper(label: String, value: String, onLess: () -> Unit, onMore: () -> Unit, modifier: Modifier = Modifier, style: TextStyle = MaterialTheme.typography.titleMedium) = Column(modifier) {
    if (label.isNotEmpty()) Text(label, color = ink.muted, style = MaterialTheme.typography.bodySmall)
    Row(Modifier.clip(CircleShape).background(ink.raised), verticalAlignment = Alignment.CenterVertically) {
        Tool(Icons.Minus, stringResource(R.string.less_of, label), onLess)
        Text(value, Modifier.weight(1f, fill = false).widthIn(min = 52.dp), style = style, textAlign = androidx.compose.ui.text.style.TextAlign.Center, maxLines = 1)
        Tool(Icons.Plus, stringResource(R.string.more_of, label), onMore)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Sheet(onClose: () -> Unit, title: String, content: @Composable ColumnScope.() -> Unit) {
    ModalBottomSheet(onClose, sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded)), containerColor = ink.surface, shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 20.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
            content()
        }
    }
}
