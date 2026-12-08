package com.shine.vpn.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.shine.vpn.data.ConfigStore

@Composable
fun SettingsScreen(
    vm: AppViewModel,
    onImport: () -> Unit,
    onRequestVpnPermission: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp),
    ) {
        Spacer(Modifier.height(20.dp))
        Text(
            text = "Settings",
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = "Everything here stays on this machine. No account, no telemetry.",
            style = MaterialTheme.typography.bodyMedium,
            color = Shine.Muted,
        )

        /* --------------------------------------------------------- VPN access */

        SectionHeader(title = "VPN access")
        ShineCard {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = if (vm.needsVpnPermission) "Not allowed yet" else "Allowed",
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            text = if (vm.needsVpnPermission) {
                                "Android asks once, the first time you connect."
                            } else {
                                "Shine may create a VPN interface on this device."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = Shine.Faint,
                        )
                    }
                    if (vm.needsVpnPermission) {
                        Spacer(Modifier.width(12.dp))
                        ShineButton(text = "Allow", onClick = onRequestVpnPermission)
                    }
                }
            }
        }

        /* ----------------------------------------------------------- configs */

        SectionHeader(title = "Configs", trailing = "${vm.configs.size}")
        ShineCard {
            Column {
                SettingRow(
                    title = "Import configs",
                    subtitle = "Add WireGuard .conf files, or pick several at once.",
                    trailing = {
                        ShineButton(text = "Import", onClick = onImport)
                    },
                )
                if (vm.configs.isNotEmpty()) {
                    androidx.compose.material3.HorizontalDivider(color = Shine.Line, thickness = 0.5.dp)
                    SettingRow(
                        title = "Config folder",
                        subtitle = vm.pathOf(vm.configs.first().id)
                            ?.substringBeforeLast('/')
                            ?: "Not available",
                    )
                }
            }
        }

        if (vm.configs.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            ShineCard {
                Column {
                    vm.configs.forEachIndexed { i, cfg ->
                        if (i > 0) {
                            androidx.compose.material3.HorizontalDivider(
                                color = Shine.Line,
                                thickness = 0.5.dp,
                            )
                        }
                        ConfigRow(
                            config = cfg,
                            country = vm.countries.firstOrNull { it.code == cfg.country },
                            onRemove = { vm.remove(cfg.id) },
                        )
                    }
                }
            }
        }

        /* ------------------------------------------------------- preferences */

        SectionHeader(title = "Preferences")
        ShineCard {
            Column {
                SettingRow(
                    title = "Notifications",
                    subtitle = "Show a notice when the tunnel goes up or down.",
                    trailing = {
                        Switch(
                            checked = vm.notifications,
                            onCheckedChange = { vm.notifications = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = MaterialTheme.colorScheme.onPrimary,
                                checkedTrackColor = MaterialTheme.colorScheme.primary,
                                uncheckedThumbColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                uncheckedTrackColor = Shine.Fill,
                                uncheckedBorderColor = Shine.Line,
                            ),
                        )
                    },
                )
            }
        }

        /* ------------------------------------------------------------- about */

        SectionHeader(title = "About")
        ShineCard {
            Column {
                Text(
                    text = "Shine VPN",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    fontWeight = FontWeight.SemiBold,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "A free VPN client that ships with no servers of its own. " +
                        "Point it at any WireGuard config and it connects; every country " +
                        "in the list is available the moment you have a config for it.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Shine.Muted,
                )
                Spacer(Modifier.height(12.dp))
                Text(
                    text = "No kill switch, on purpose. A correct kill switch has to hold " +
                        "the network down while the tunnel is down, and an app that crashes " +
                        "in that window can leave the phone offline until it reboots. " +
                        "Your tunnel simply goes down if something fails.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Shine.Faint,
                )
            }
        }

        Spacer(Modifier.height(30.dp))
    }
}

@Composable
private fun ConfigRow(
    config: ConfigStore.StoredConfig,
    country: com.shine.vpn.data.Country?,
    onRemove: () -> Unit,
) {
    val source = androidx.compose.runtime.remember {
        androidx.compose.foundation.interaction.MutableInteractionSource()
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = country?.flag
                ?: config.name.firstOrNull()?.uppercaseChar()?.toString()
                ?: "?",
            style = MaterialTheme.typography.titleMedium,
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                text = config.name,
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = country?.name ?: "Country not set",
                style = MaterialTheme.typography.bodySmall,
                color = Shine.Faint,
                maxLines = 1,
            )
        }
        Spacer(Modifier.width(12.dp))
        Text(
            text = "Remove",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier
                .clip(ShineShape.row)
                .clickable(
                    interactionSource = source,
                    indication = null,
                    onClick = onRemove,
                )
                .padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }
}
