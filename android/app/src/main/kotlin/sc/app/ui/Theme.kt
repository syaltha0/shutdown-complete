package sc.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import sc.app.R

/** The web client's tokens (client/src/styles/tokens.css): ink on white, and one hue for the main data only. */
class Ink(
    val ground: Color, val surface: Color, val raised: Color, val border: Color, val rule: Color, val control: Color,
    val text: Color, val muted: Color, val hue: Color, val primary: Color, val onPrimary: Color, val negative: Color,
    /** the chosen one of a few, on `raised` */
    val chosen: Color,
    /** the focus screen alone tells its phases apart by colour */
    val short: Color, val long: Color,
)

private val Light = Ink(
    Color(0xFFF8F8F8), Color.White, Color(0xFFEEEEEE), Color(0xFFE6E6E6), Color(0xFFF0F0F0), Color(0xFFD4D4D4), Color(0xFF0A0A0A), Color(0xFF6B6B6B),
    Color(0xFF1D5FBF), Color(0xFF141414), Color.White, Color(0xFFC4242A), Color.White, Color(0xFF2E7D32), Color(0xFF6D3FC0),
)
private val Dark = Ink(
    Color(0xFF161616), Color(0xFF1E1E1E), Color(0xFF2A2A2A), Color(0xFF383838), Color(0xFF2C2C2C), Color(0xFF5C5C5C), Color(0xFFE6E6E6), Color(0xFFA3A3A3),
    Color(0xFF5B93EF), Color(0xFFEDEDED), Color(0xFF141414), Color(0xFFF28B82), Color(0xFF4A4A4A), Color(0xFF7CC47F), Color(0xFFB596F2),
)

private val LocalInk = staticCompositionLocalOf { Light }
val ink: Ink @Composable get() = LocalInk.current

@OptIn(ExperimentalTextApi::class)
private fun jost(weight: FontWeight) = Font(R.font.jost, weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))
private val Jost = FontFamily(jost(FontWeight.Normal), jost(FontWeight.Medium), jost(FontWeight.SemiBold))

private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(fontFamily = Jost, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight)
private val Type = Typography(
    headlineMedium = style(26, 32, FontWeight.Medium), headlineSmall = style(24, 30, FontWeight.Medium),
    titleLarge = style(20, 26, FontWeight.Medium), titleMedium = style(17, 24, FontWeight.Medium), titleSmall = style(15, 20, FontWeight.Medium),
    bodyLarge = style(16, 22), bodyMedium = style(15, 21), bodySmall = style(13, 18),
    labelLarge = style(15, 20, FontWeight.Medium), labelMedium = style(13, 16, FontWeight.Medium), labelSmall = style(12, 16),
    displayLarge = style(52, 60, FontWeight.Medium),
)

@Composable fun PlannerTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val c = if (dark) Dark else Light
    val base = if (dark) darkColorScheme() else lightColorScheme()
    CompositionLocalProvider(LocalInk provides c) {
        MaterialTheme(
            colorScheme = base.copy(
                primary = c.primary, onPrimary = c.onPrimary, primaryContainer = c.raised, onPrimaryContainer = c.text,
                secondary = c.primary, onSecondary = c.onPrimary, secondaryContainer = c.raised, onSecondaryContainer = c.text,
                tertiary = c.hue, tertiaryContainer = c.raised, onTertiaryContainer = c.text,
                background = c.ground, onBackground = c.text, surface = c.surface, onSurface = c.text, surfaceVariant = c.raised, onSurfaceVariant = c.muted, surfaceTint = c.surface,
                surfaceContainerLowest = c.surface, surfaceContainerLow = c.surface, surfaceContainer = c.surface, surfaceContainerHigh = c.surface, surfaceContainerHighest = c.raised,
                outline = c.control, outlineVariant = c.border, error = c.negative,
                inverseSurface = c.primary, inverseOnSurface = c.onPrimary, inversePrimary = c.onPrimary,
            ),
            typography = Type,
            shapes = Shapes(RoundedCornerShape(4.dp), RoundedCornerShape(6.dp), RoundedCornerShape(8.dp), RoundedCornerShape(12.dp), RoundedCornerShape(16.dp)),
            content = content,
        )
    }
}

/** Line icons on a 24 grid, one stroke width throughout. */
object Icons {
    private fun line(name: String, d: String) = ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
        .addPath(addPathNodes(d), stroke = SolidColor(Color.Black), strokeLineWidth = 1.6f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round).build()

    val Plus = line("plus", "M12 6v12M6 12h12")
    val Minus = line("minus", "M6 12h12")
    val Left = line("left", "M14.5 6l-6 6 6 6")
    val Right = line("right", "M9.5 6l6 6-6 6")
    val Check = line("check", "M5.5 12.5l4.5 4.5 8.5-9.5")
    val Close = line("close", "M7 7l10 10M17 7L7 17")
    val More = line("more", "M12 5.5v.01M12 12v.01M12 18.5v.01")
    val Day = line("day", "M5 6.5h14v13H5zM5 10.5h14M9 4v3M15 4v3")
    val Tasks = line("tasks", "M4.5 7l1.5 1.5L8.5 6M4.5 16l1.5 1.5L8.5 15M12 7.5h7.5M12 16.5h7.5")
    val Focus = line("focus", "M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM12 10v3.5M10 3h4")
    val Habits = line("habits", "M5 9.5a5 5 0 0 1 5-4h8M15.5 3L18 5.5 15.5 8M19 14.5a5 5 0 0 1-5 4H6M8.5 21L6 18.5 8.5 16")
    val Power = line("power", "M12 4v7M7 7a7.5 7.5 0 1 0 10 0")
    val Person = line("person", "M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20a7 7 0 0 1 14 0")
}
