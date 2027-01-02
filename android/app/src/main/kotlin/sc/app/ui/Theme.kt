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
import androidx.compose.ui.graphics.luminance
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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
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
) {
    val dark: Boolean get() = ground.luminance() < .5f
    fun withHue(h: Color) = Ink(ground, surface, raised, border, rule, control, text, muted, h, primary, onPrimary, negative, chosen, short, long)
}

private val Light = Ink(
    Color(0xFFF5F5F5), Color.White, Color(0xFFEFEFEF), Color(0xFFE6E6E6), Color(0xFFF0F0F0), Color(0xFFD4D4D4), Color(0xFF0A0A0A), Color(0xFF6B6B6B),
    Color(0xFF1D5FBF), Color(0xFF141414), Color.White, Color(0xFFC4242A), Color.White, Color(0xFF2E7D32), Color(0xFF6D3FC0),
)
private val Dark = Ink(
    Color(0xFF161616), Color(0xFF1E1E1E), Color(0xFF2A2A2A), Color(0xFF383838), Color(0xFF2C2C2C), Color(0xFF5C5C5C), Color(0xFFE6E6E6), Color(0xFFA3A3A3),
    Color(0xFF5B93EF), Color(0xFFEDEDED), Color(0xFF141414), Color(0xFFF28B82), Color(0xFF4A4A4A), Color(0xFF7CC47F), Color(0xFFB596F2),
)

private val LocalInk = staticCompositionLocalOf { Light }
val ink: Ink @Composable get() = LocalInk.current
/** Rows stand closer together (Personalize: density). */
val LocalCompact = staticCompositionLocalOf { false }

/** The one data colour, as chosen for the account; each pair reads on white and on the dark surface. */
val ACCENTS = linkedMapOf(
    "blue" to (Color(0xFF1D5FBF) to Color(0xFF5B93EF)), "teal" to (Color(0xFF0B7373) to Color(0xFF3CBDBD)), "violet" to (Color(0xFF6A48C4) to Color(0xFFA68CF2)),
    "amber" to (Color(0xFF9A5600) to Color(0xFFE2A04C)), "rose" to (Color(0xFFB3305F) to Color(0xFFEE7FA6)), "graphite" to (Color(0xFF2B2B2B) to Color(0xFFE6E6E6)),
)

@OptIn(ExperimentalTextApi::class)
private fun jost(weight: FontWeight) = Font(R.font.jost, weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))
private val Jost = FontFamily(jost(FontWeight.Normal), jost(FontWeight.Medium), jost(FontWeight.SemiBold))

private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(fontFamily = Jost, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight)
private val Type = Typography(
    headlineLarge = style(34, 40, FontWeight.Medium), headlineMedium = style(28, 34, FontWeight.Medium), headlineSmall = style(24, 30, FontWeight.Medium),
    titleLarge = style(20, 26, FontWeight.Medium), titleMedium = style(17, 24, FontWeight.Medium), titleSmall = style(15, 20, FontWeight.Medium),
    bodyLarge = style(16, 22), bodyMedium = style(15, 21), bodySmall = style(13, 18),
    labelLarge = style(15, 20, FontWeight.Medium), labelMedium = style(13, 16, FontWeight.Medium), labelSmall = style(12, 16),
    displayLarge = style(56, 62, FontWeight.Medium), displayMedium = style(44, 50, FontWeight.Medium), displaySmall = style(36, 42, FontWeight.Medium),
)

@Composable fun PlannerTheme(theme: String = "system", accent: String? = null, textSize: String? = null, compact: Boolean = false, content: @Composable () -> Unit) {
    val dark = if (theme == "system") isSystemInDarkTheme() else theme == "dark"
    val c = (if (dark) Dark else Light).withHue((ACCENTS[accent] ?: ACCENTS.getValue("blue")).let { if (dark) it.second else it.first })
    val density = LocalDensity.current
    val scale = when (textSize) { "small" -> 0.93f; "large" -> 1.12f; else -> 1f }
    val base = if (dark) darkColorScheme() else lightColorScheme()
    CompositionLocalProvider(LocalInk provides c, LocalCompact provides compact, LocalDensity provides Density(density.density, density.fontScale * scale)) {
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
            shapes = Shapes(RoundedCornerShape(6.dp), RoundedCornerShape(12.dp), RoundedCornerShape(18.dp), RoundedCornerShape(22.dp), RoundedCornerShape(28.dp)),
            content = content,
        )
    }
}

/** Line icons, one stroke width throughout: the web client's (Lucide, ISC) where it has one. */
object Icons {
    private fun line(name: String, d: String, box: Float = 24f, weight: Float = 1.6f) = ImageVector.Builder(name, 24.dp, 24.dp, box, box)
        .addPath(addPathNodes(d), stroke = SolidColor(Color.Black), strokeLineWidth = weight * box / 24, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round).build()

    val Play = line("play", "M8.5 5.8l10 6.2-10 6.2z", weight = 2f)
    val Pause = line("pause", "M9 6.5v11M15 6.5v11", weight = 2.6f)
    val Restart = line("restart", "M5.2 12a6.8 6.8 0 1 0 2.1-4.9M5 4.6v3.6h3.6")
    val Skip = line("skip", "M6.5 6.2l8.5 5.8-8.5 5.8zM17.8 6.5v11")
    val Stop = line("stop", "M7 7h10v10H7z")
    val Expand = line("expand", "M9 5H5v4M15 5h4v4M9 19H5v-4M15 19h4v-4")
    val Plus = line("plus", "M12 5.5v13M5.5 12h13")
    val Minus = line("minus", "M6 12h12")
    val Left = line("left", "M14.5 6l-6 6 6 6")
    val Right = line("right", "M9.5 6l6 6-6 6")
    val Down = line("down", "M6 9.5l6 6 6-6")
    val Up = line("up", "M6 14.5l6-6 6 6")
    val Check = line("check", "M5.5 12.5l4.5 4.5 8.5-9.5", weight = 2f)
    val Close = line("close", "M7 7l10 10M17 7L7 17")
    val Grip = line("grip", "M6 6v.01M12 6v.01M18 6v.01M6 12v.01M12 12v.01M18 12v.01M6 18v.01M12 18v.01M18 18v.01", weight = 2.4f)
    val More = line("more", "M12 5.5v.01M12 12v.01M12 18.5v.01", weight = 2.4f)
    val Menu = line("menu", "M5.5 12h.01M12 12h.01M18.5 12h.01", weight = 3f)
    val Home = line("home", "M4 3h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4 16h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z")
    val Day = line("day", "M16 2v3M17 15.5v1.7l1 .625M21 8.936V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.935M3 9h9.873M8 2v3M12 17a5 5 0 1 0 10 0 5 5 0 0 0-10 0z")
    val Week = line("week", "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM16 2v3M3 9h18M8 2v3M17 13h-6M13 17H7M7 13h.01M17 17h.01")
    val Month = line("month", "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM16 2v3M3 9h18M8 2v3M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01")
    val Quarter = line("quarter", "M12 13V2l8 4-8 4M20.561 10.222a9 9 0 1 1-12.55-5.29M8.002 9.997a5 5 0 1 0 8.9 2.02")
    val Year = line("year", "M12 2v2M15.726 21.01A2 2 0 0 1 14 22H4a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2M18 2v2M2 13h2M10 4h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 9h14")
    val Agenda = line("agenda", "M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h7")
    val Tasks = line("tasks", "M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M4 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z")
    val Focus = line("focus", "M10 2h4M12 14l3-3M4 14a8 8 0 1 0 16 0 8 8 0 0 0-16 0z")
    val Habits = line("habits", "M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3")
    val Metrics = line("metrics", "M3 3v16a2 2 0 0 0 2 2h16M19 9l-5 5-4-4-3 3")
    val Power = line("power", "M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04")
    val Boards = line("boards", "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 7v7M12 7v4M16 7v9")
    val Hourglass = line("hourglass", "M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2")
    val Grades = line("grades", "M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5")
    val Report = line("report", "M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1zM21.21 15.89A10 10 0 1 1 8 2.83")
    val Routines = line("routines", "M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M3 7l2 2 4-4")
    val Bills = line("bills", "M13 16H8M14 8H8M16 12H8M5 2.5L7.3 4l2.35-1.5L12 4l2.35-1.5L16.7 4 19 2.5q1-.3 1 .7v17.600q0 1-1 .7L16.7 20l-2.35 1.5L12 20l-2.35 1.5L7.3 20 5 21.500q-1 .3-1-.7V3.200q0-1 1-.7z")
    val Values = line("values", "M2 12a10 10 0 1 0 20 0 10 10 0 0 0-20 0zM16.24 7.76l-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z")
    val Search = line("search", "M21 21l-4.34-4.34M3 11a8 8 0 1 0 16 0 8 8 0 0 0-16 0z")
    val Settings = line("settings", "M10 5H3M12 19H3M14 3v4M16 17v4M21 12h-9M21 19h-5M21 5h-7M8 10v4M8 12H3")
    val Person = line("person", "M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20a7 7 0 0 1 14 0")
    val Pencil = line("pencil", "M12.5 4.5l3 3L7 16H4v-3zM11 6l3 3", 20f)
    val Revise = line("revise", "M4 6h9M4 10h5M12 10l4 4M16 10l-4 4", 20f)
    val Template = line("template", "M5 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM6 7h8M6 10h5M6 13h6", 20f)
    val Star = line("star", "M12 3.5l2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.65l5.9-.85z")
    val Branch = line("branch", "M4.4 5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 0 0-3.2 0zM4.4 15a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 0 0-3.2 0zM12.4 15a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 0 0-3.2 0zM6 6.6v6.8M6 10h5a3 3 0 0 1 3 3v.4", 20f)
    val Share = line("share", "M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7")
    val Mic = line("mic", "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3")
    val Sound = line("sound", "M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13")
}
