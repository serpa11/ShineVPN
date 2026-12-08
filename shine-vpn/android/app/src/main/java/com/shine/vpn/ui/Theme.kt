package com.shine.vpn.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Shine on Android: Material 3 Expressive on top of Material You.
 *
 * Colour comes from the wallpaper through [dynamicDarkColorScheme], which is
 * why the floor is Android 12 (API 31) - Android 11 has no dynamic colour and
 * no expressive components, so it is not supported.
 *
 * The layout still follows the desktop design language from
 * `aishine.lovable.app`: a single narrow column, one bright primary action,
 * hairline separators, everything else recessive.
 */
object Shine {

    /** Hairline separator, equivalent to `border-white/10` on the desktop. */
    val Line: Color
        @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f)

    /** Recessed fill, equivalent to `bg-white/5`. */
    val Fill: Color
        @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.surfaceContainerHighest.copy(alpha = 0.55f)

    /** Muted body text. */
    val Muted: Color
        @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.62f)

    /** Fainter text, for metadata. */
    val Faint: Color
        @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.42f)
}

/**
 * The shape scale. Each size is a different radius rather than one radius
 * reused everywhere, which is what gives the interface its "boing": cards,
 * chips, sheets and the search field each read as their own object instead of
 * the same rounded rectangle at different scales.
 */
val ShineShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(32.dp),
)

/** Named shapes for components that need more character than the scale gives. */
object ShineShape {

    /** Server and country cards: rounded on three corners, tucked in bottom-left. */
    val card = RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomStart = 6.dp, bottomEnd = 18.dp)

    /** Row inside a grouped list: flat against its neighbours. */
    val row = RoundedCornerShape(14.dp)

    /** Anything that acts as a single choice: full pill. */
    val pill = RoundedCornerShape(50)

    /** Bottom navigation bar: rounded top only, flat where it meets the screen edge. */
    val bar = RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp)

    /** Search field and other text inputs. */
    val input = RoundedCornerShape(50)

    /** Big primary actions. */
    val action = RoundedCornerShape(22.dp)

    /** Modal sheets and dialogs. */
    val sheet = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp)
}

/**
 * Type scale. Sizes track Material 3 but the tracking is tightened and the
 * weights pushed harder, matching the desktop build.
 */
val ShineTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 34.sp,
        lineHeight = 40.sp,
        letterSpacing = (-0.5).sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 26.sp,
        lineHeight = 32.sp,
        letterSpacing = (-0.3).sp,
    ),
    headlineSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
        letterSpacing = (-0.2).sp,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp,
        lineHeight = 24.sp,
        letterSpacing = (-0.1).sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 15.sp,
        lineHeight = 20.sp,
    ),
    titleSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 13.sp,
        lineHeight = 18.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.5.sp,
        lineHeight = 19.sp,
    ),
    bodySmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 16.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 14.5.sp,
        letterSpacing = 0.1.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        letterSpacing = 0.2.sp,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        letterSpacing = 0.3.sp,
    ),
)

/** Reads a colour out of the active Material You scheme. */
val LocalShineColors = compositionLocalOf { Color.Unspecified }

@Composable
fun ShineTheme(content: @Composable () -> Unit) {
    val context = LocalContext.current

    // Always dark: this is a utility app that sits in the notification shade,
    // and the desktop build it mirrors has no light theme either.
    val colors = dynamicDarkColorScheme(context)

    MaterialTheme(
        colorScheme = colors,
        shapes = ShineShapes,
        typography = ShineTypography,
        content = content,
    )
}

/**
 * The spring every interactive element uses.
 *
 * Material 3's expressive motion scheme is still internal in this version of
 * the library, so the bounce is declared here instead: a low damping ratio
 * past the resting point is what makes a press feel like it lands rather than
 * snapping. Anything that moves in this app springs off these numbers.
 */
object ShineMotion {
    const val dampingRatio = 0.55f
    const val stiffness = 380f
}
