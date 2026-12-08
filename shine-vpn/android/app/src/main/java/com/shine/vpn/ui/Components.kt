package com.shine.vpn.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.shine.vpn.data.Country

/* ------------------------------------------------------------------ layout */

/** Small uppercase-ish section heading with an optional trailing action. */
@Composable
fun SectionHeader(title: String, trailing: String? = null) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 22.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f),
        )
        if (trailing != null) {
            Text(
                text = trailing,
                style = MaterialTheme.typography.bodySmall,
                color = Shine.Faint,
            )
        }
    }
}

/** Recessed surface with the card shape: the container for grouped content. */
@Composable
fun ShineCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val base = Modifier
        .fillMaxWidth()
        .clip(ShineShape.card)
        .background(Shine.Fill)
        .border(1.dp, Shine.Line, ShineShape.card)
    Box(
        modifier = modifier
            .then(if (onClick != null) base.clickable(onClick = onClick) else base)
            .padding(16.dp),
    ) {
        content()
    }
}

/** Status pill. Text only: no dot, no glow. */
@Composable
fun StatusPill(text: String, active: Boolean) {
    val bg = if (active) MaterialTheme.colorScheme.primary else Shine.Fill
    val fg = if (active) MaterialTheme.colorScheme.onPrimary else Shine.Muted
    Box(
        modifier = Modifier
            .clip(ShineShape.pill)
            .background(bg)
            .border(1.dp, if (active) MaterialTheme.colorScheme.primary else Shine.Line, ShineShape.pill)
            .padding(horizontal = 14.dp, vertical = 7.dp),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge,
            color = fg,
            fontWeight = FontWeight.Medium,
        )
    }
}

/** The single bright action on a screen. */
@Composable
fun ShineButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    primary: Boolean = true,
    enabled: Boolean = true,
) {
    val bg = when {
        !enabled -> Shine.Fill
        primary -> MaterialTheme.colorScheme.primary
        else -> Shine.Fill
    }
    val fg = when {
        !enabled -> Shine.Faint
        primary -> MaterialTheme.colorScheme.onPrimary
        else -> MaterialTheme.colorScheme.onSurface
    }
    val scale by animateFloatAsState(
        targetValue = if (enabled) 1f else 0.97f,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "buttonScale",
    )
    Box(
        modifier = modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(ShineShape.action)
            .background(bg)
            .border(1.dp, if (primary && enabled) MaterialTheme.colorScheme.primary else Shine.Line, ShineShape.action)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 13.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, style = MaterialTheme.typography.labelLarge, color = fg)
    }
}

/* ----------------------------------------------------------------- content */

/** Empty state: what is missing and the one button that fixes it. */
@Composable
fun EmptyState(
    title: String,
    body: String,
    actionText: String? = null,
    onAction: (() -> Unit)? = null,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 34.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            text = body,
            style = MaterialTheme.typography.bodyMedium,
            color = Shine.Muted,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        if (actionText != null && onAction != null) {
            Spacer(Modifier.height(20.dp))
            ShineButton(text = actionText, onClick = onAction)
        }
    }
}

/**
 * One row in a list of servers or countries: flag, name, endpoint, and the
 * action this row offers right now.
 */
@Composable
fun ServerRow(
    flag: String,
    name: String,
    sub: String,
    badge: String? = null,
    meta: String = "",
    action: String,
    selected: Boolean,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(ShineShape.row)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = flag,
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.size(26.dp),
        )
        Spacer(Modifier.width(12.dp))

        Column(Modifier.weight(1f)) {
            Text(
                text = name,
                style = MaterialTheme.typography.titleSmall,
                color = if (enabled) MaterialTheme.colorScheme.onSurface else Shine.Faint,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (sub.isNotEmpty()) {
                Text(
                    text = sub,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (enabled) Shine.Faint else Shine.Faint.copy(alpha = 0.7f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        if (badge != null) {
            Spacer(Modifier.width(8.dp))
            Box(
                modifier = Modifier
                    .clip(ShineShape.pill)
                    .background(Shine.Fill)
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Text(
                    text = badge,
                    style = MaterialTheme.typography.labelSmall,
                    color = Shine.Muted,
                )
            }
        }

        if (meta.isNotEmpty()) {
            Spacer(Modifier.width(10.dp))
            Text(
                text = meta,
                style = MaterialTheme.typography.bodySmall,
                color = Shine.Faint,
                maxLines = 1,
            )
        }

        Spacer(Modifier.width(12.dp))
        Text(
            text = action,
            style = MaterialTheme.typography.labelMedium,
            color = when {
                !enabled -> Shine.Faint
                selected -> MaterialTheme.colorScheme.primary
                else -> Shine.Muted
            },
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
        )
    }
}

/** Row inside a grouped settings list. */
@Composable
fun SettingRow(
    title: String,
    subtitle: String? = null,
    trailing: @Composable (() -> Unit)? = null,
    onClick: (() -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurface,
            )
            if (subtitle != null) {
                Spacer(Modifier.height(3.dp))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = Shine.Faint,
                )
            }
        }
        if (trailing != null) {
            Spacer(Modifier.width(12.dp))
            trailing()
        }
    }
}

/** Fade-and-pop entrance used by list contents and the toast. */
@Composable
fun PopIn(visible: Boolean, content: @Composable () -> Unit) {
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn() + scaleIn(initialScale = 0.94f),
        exit = fadeOut(),
    ) { content() }
}

/* ------------------------------------------------------------------- utils */

fun formatDuration(totalSeconds: Long): String {
    val h = totalSeconds / 3600
    val m = (totalSeconds % 3600) / 60
    val s = totalSeconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s)
    else "%02d:%02d".format(m, s)
}

fun formatBytes(bytes: Long): String {
    if (bytes < 1024) return "$bytes B"
    val kb = bytes / 1024.0
    if (kb < 1024) return "%.0f KB".format(kb)
    val mb = kb / 1024.0
    if (mb < 1024) return "%.1f MB".format(mb)
    return "%.2f GB".format(mb / 1024.0)
}

/** Circular avatar behind a flag emoji, so rows line up even for wide glyphs. */
@Composable
fun FlagBadge(flag: String, size: Int = 26) {
    Box(
        modifier = Modifier
            .size(size.dp)
            .clip(CircleShape)
            .background(Shine.Fill),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = flag, style = MaterialTheme.typography.titleMedium)
    }
}

/** Convenience: the country's emoji flag. */
@Composable
fun Country.flagEmoji(): String = flag
