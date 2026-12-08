package com.shine.vpn.ui

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.wireguard.vpn.Phase

@Composable
fun ConnectScreen(
    vm: AppViewModel,
    onPickServers: () -> Unit,
    onImport: () -> Unit,
) {
    val state = vm.state
    val configs = vm.configs
    val connected = state.phase == Phase.CONNECTED
    val busy = state.phase == Phase.CONNECTING || state.phase == Phase.DISCONNECTING

    val selected = configs.firstOrNull { it.id == vm.selectedId }
    val country = selected?.country?.let { code ->
        vm.countries.firstOrNull { it.code == code }
    }

    val statusText = when (state.phase) {
        Phase.DISCONNECTED -> "Disconnected"
        Phase.CONNECTING -> "Connecting"
        Phase.CONNECTED -> "Connected"
        Phase.DISCONNECTING -> "Disconnecting"
        Phase.ERROR -> "Could not connect"
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(26.dp))

        StatusPill(text = statusText, active = connected)

        Spacer(Modifier.height(30.dp))

        PowerButton(
            connected = connected,
            busy = busy,
            enabled = selected != null,
            onClick = {
                if (connected) vm.disconnect()
                else selected?.let { vm.connect(it.id) }
            },
        )

        Spacer(Modifier.height(30.dp))

        if (selected == null) {
            Text(
                text = if (configs.isEmpty()) "No config imported yet" else "Choose a server",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = if (configs.isEmpty()) {
                    "Shine ships with no servers. Import a WireGuard config and every " +
                        "country in the list unlocks."
                } else {
                    "Pick which imported config to use."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = Shine.Muted,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(20.dp))
            ShineButton(
                text = if (configs.isEmpty()) "Import configs" else "Choose server",
                onClick = if (configs.isEmpty()) onImport else onPickServers,
            )
        } else {
            // Server line: what is currently selected, tappable to change it.
            ShineCard(onClick = onPickServers) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = country?.flag ?: selected.flagFallback(),
                        style = MaterialTheme.typography.headlineSmall,
                    )
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = country?.name ?: selected.name,
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = selected.endpoint ?: "No endpoint in this config",
                            style = MaterialTheme.typography.bodySmall,
                            color = Shine.Faint,
                            maxLines = 1,
                        )
                    }
                    Text(
                        text = "Change",
                        style = MaterialTheme.typography.labelMedium,
                        color = Shine.Muted,
                    )
                }
            }

            Spacer(Modifier.height(14.dp))

            // Measurements only: nothing here is a guess.
            ShineCard {
                Column {
                    StatLine(
                        label = "IP address",
                        value = if (connected && state.ip.isNotEmpty()) state.ip else "Not connected",
                    )
                    StatLine(
                        label = "Duration",
                        value = if (connected) formatDuration(state.durationSeconds) else "00:00",
                    )
                    StatLine(
                        label = "Handshake",
                        value = state.handshakeMs?.let { "$it ms" } ?: if (connected) "Waiting" else "0 ms",
                    )
                    StatLine(
                        label = "Traffic",
                        value = "↓ ${formatBytes(state.rx)}   ↑ ${formatBytes(state.tx)}",
                        last = true,
                    )
                }
            }
        }

        // Errors and warnings, in plain words.
        val notice = state.error ?: state.warnings.firstOrNull()
        if (notice != null) {
            Spacer(Modifier.height(14.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(ShineShape.row)
                    .background(MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.35f))
                    .border(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.4f), ShineShape.row)
                    .padding(14.dp),
            ) {
                Column {
                    Text(
                        text = if (state.error != null) "Could not connect" else "Heads up",
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = notice,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onErrorContainer.copy(alpha = 0.85f),
                    )
                }
            }
        }

        Spacer(Modifier.height(30.dp))
    }
}

@Composable
private fun PowerButton(
    connected: Boolean,
    busy: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    val interactionSource = androidx.compose.runtime.remember {
        androidx.compose.foundation.interaction.MutableInteractionSource()
    }
    val pressed by interactionSource.collectIsPressedAsState()

    val scale by animateFloatAsState(
        targetValue = when {
            !enabled -> 0.94f
            pressed -> 0.93f
            connected -> 1f
            else -> 1f
        },
        animationSpec = spring(
            dampingRatio = if (pressed) 0.6f else Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "powerScale",
    )

    val bg = when {
        !enabled -> Shine.Fill
        connected -> MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.primaryContainer
    }
    val fg = when {
        !enabled -> Shine.Faint
        connected -> MaterialTheme.colorScheme.onPrimary
        else -> MaterialTheme.colorScheme.onPrimaryContainer
    }

    Box(
        modifier = Modifier
            .size(132.dp)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(CircleShape)
            .background(bg)
            .border(1.5.dp, if (connected) MaterialTheme.colorScheme.primary else Shine.Line, CircleShape)
            .clickable(
                enabled = enabled && !busy,
                interactionSource = interactionSource,
                indication = null,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = if (busy) "…" else if (connected) "Stop" else "Connect",
            style = MaterialTheme.typography.titleLarge,
            color = fg,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun StatLine(label: String, value: String, last: Boolean = false) {
    if (!last) {
        androidx.compose.material3.HorizontalDivider(
            modifier = Modifier.padding(vertical = 1.dp),
            color = Shine.Line,
            thickness = 0.5.dp,
        )
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = Shine.Muted,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            fontWeight = FontWeight.Medium,
        )
    }
}

/**
 * A config whose country could not be detected still needs a leading glyph.
 * The name's first letter, not a globe: the list already says what it is.
 */
private fun com.shine.vpn.data.ConfigStore.StoredConfig.flagFallback(): String =
    name.firstOrNull()?.uppercaseChar()?.toString() ?: "?"
