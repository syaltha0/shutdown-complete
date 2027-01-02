package sc.app.ui

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import sc.app.Link
import sc.app.R

/** What a screen will hold, as far as its placeholders need to know (the web's components/Skeleton.tsx). */
enum class Bones { Cards, Rows, Chart, Grid, Hours, Dial }

/** The shapes breathe, the cards under them do not. Read while drawing only, so a pulse redraws and composes nothing. */
private val LocalPulse = compositionLocalOf<State<Float>> { mutableFloatStateOf(1f) }
@Composable private fun Modifier.bone(shape: Shape): Modifier { val pulse = LocalPulse.current; return graphicsLayer { alpha = pulse.value }.background(ink.raised, shape) }

private val WIDTHS = listOf(.72f, .54f, .83f, .61f, .47f, .76f, .58f, .68f)
private val BARS = listOf(.46f, .68f, .58f, .82f, .4f, .62f, .74f, .52f, .88f, .66f, .36f, .56f)

/** Quiet shapes while something is on its way: nothing on a quick load, then a slow pulse. One sentence for a screen reader.
 *  The phone's "remove animations" setting holds them still. */
@Composable fun Loading(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val words = stringResource(R.string.w_auth_loading)
    var here by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { here = true }
    val shown by animateFloatAsState(if (here) 1f else 0f, tween(220, delayMillis = 140), label = "appear")
    val pulse = rememberInfiniteTransition(label = "wait").animateFloat(1f, .5f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "pulse")
    CompositionLocalProvider(LocalPulse provides pulse) {
        Column(modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = words }.graphicsLayer { alpha = shown }, content = content)
    }
}

@Composable private fun Bone(modifier: Modifier, height: Dp = 12.dp) = Box(modifier.height(height).bone(CircleShape))

@Composable fun BoneRows(n: Int = 4, mark: Boolean = true) = repeat(n) { i ->
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        if (mark) Box(Modifier.size(24.dp).bone(CircleShape))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Bone(Modifier.fillMaxWidth(WIDTHS[i % 8]))
            Bone(Modifier.fillMaxWidth(WIDTHS[(i + 4) % 8] / 2), 10.dp)
        }
    }
}

@Composable private fun BoneBars(n: Int = 7) = Row(Modifier.fillMaxWidth().height(140.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) {
    repeat(n) { i -> Box(Modifier.weight(1f).fillMaxHeight(BARS[i % BARS.size]).bone(RoundedCornerShape(topStart = 6.dp, topEnd = 6.dp))) }
}

@Composable private fun BoneGrid(rows: Int = 5) = Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    repeat(rows) { Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { repeat(7) { Box(Modifier.weight(1f).height(38.dp).bone(RoundedCornerShape(8.dp))) } } }
}

@Composable private fun BoneHours() = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    listOf(36, 92, 36, 64, 92, 52).forEachIndexed { i, height ->
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Bone(Modifier.padding(top = 6.dp).width(36.dp), 10.dp)
            Box(Modifier.weight(1f).height(height.dp).bone(RoundedCornerShape(10.dp)).padding(12.dp)) { Box(Modifier.fillMaxWidth(WIDTHS[i] * .6f).height(10.dp).background(ink.surface, CircleShape)) }
        }
    }
}

@Composable private fun BoneCard(content: @Composable () -> Unit) = Card { Bone(Modifier.padding(bottom = 16.dp).width(120.dp), 14.dp); content() }

/** What the server has not answered yet: shapes, or a word about the connection when there is none. */
@Composable fun Unanswered(ui: Ui, rows: Int = 5) = if (ui.planner.link == Link.Offline) Muted(stringResource(R.string.offline), Modifier.padding(4.dp)) else Loading { Card { BoneRows(rows) } }

/** A whole screen on its way, under its own title. */
@Composable fun Skeleton(bones: Bones) = Loading {
    when (bones) {
        Bones.Cards -> { BoneCard { BoneRows(2, mark = false) }; BoneCard { BoneRows(3) }; BoneCard { BoneBars() } }
        Bones.Rows -> BoneCard { BoneRows(8) }
        Bones.Chart -> { BoneCard { BoneRows(1, mark = false) }; BoneCard { BoneBars() }; BoneCard { BoneRows(4, mark = false) } }
        Bones.Grid -> { BoneCard { BoneGrid() }; BoneCard { BoneRows(4) } }
        Bones.Dial -> {
            val pulse = LocalPulse.current
            Box(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 32.dp), contentAlignment = Alignment.Center) { Box(Modifier.size(260.dp).graphicsLayer { alpha = pulse.value }.border(8.dp, ink.border, CircleShape)) }
            BoneCard { BoneRows(3) }
        }
        Bones.Hours -> { BoneCard { BoneRows(3) }; BoneCard { BoneHours() } }
    }
}
