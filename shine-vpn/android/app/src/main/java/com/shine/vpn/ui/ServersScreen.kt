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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import com.wireguard.vpn.Phase

@Composable
fun ServersScreen(
    vm: AppViewModel,
    onImport: () -> Unit,
) {
    val connectedId = if (vm.state.phase == Phase.CONNECTED) vm.state.serverId else null
    val owned = vm.configs
    val rows = vm.visibleCountries

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 20.dp),
    ) {
        item {
            Spacer(Modifier.height(20.dp))
            Text(
                text = "Servers",
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Every country is here. A country unlocks once you have a config for it.",
                style = MaterialTheme.typography.bodyMedium,
                color = Shine.Muted,
            )
            Spacer(Modifier.height(16.dp))
            SearchField(
                value = vm.query,
                onValueChange = { vm.query = it },
            )
        }

        if (owned.isEmpty()) {
            item {
                Spacer(Modifier.height(26.dp))
                ShineCard {
                    EmptyState(
                        title = "Nothing imported yet",
                        body = "Drop in a WireGuard config and it shows up here, filed under its country.",
                        actionText = "Import configs",
                        onAction = onImport,
                    )
                }
            }
        } else {
            item {
                SectionHeader(title = "Your servers", trailing = "${owned.size}")
            }
            items(owned.size, key = { "cfg:${owned[it].id}" }) { index ->
                val cfg = owned[index]
                val country = vm.countries.firstOrNull { it.code == cfg.country }
                val live = connectedId == cfg.id
                ShineCard(
                    modifier = Modifier.padding(bottom = 8.dp),
                    onClick = {
                        vm.select(cfg.id)
                        if (live) vm.disconnect() else vm.connect(cfg.id)
                    },
                ) {
                    ServerRow(
                        flag = country?.flag ?: cfg.name.firstOrNull()?.uppercaseChar()?.toString() ?: "?",
                        name = cfg.name,
                        sub = cfg.endpoint ?: "No endpoint in this config",
                        badge = cfg.country,
                        meta = if (cfg.peers > 1) "${cfg.peers} peers" else "",
                        action = when {
                            live -> "Stop"
                            vm.selectedId == cfg.id -> "Selected"
                            else -> "Connect"
                        },
                        selected = vm.selectedId == cfg.id,
                        enabled = true,
                        onClick = {
                            vm.select(cfg.id)
                            if (live) vm.disconnect() else vm.connect(cfg.id)
                        },
                    )
                }
            }
        }

        item {
            SectionHeader(
                title = "All countries",
                trailing = "${rows.size}",
            )
        }

        items(rows.size, key = { "c:${rows[it].country.code}" }) { index ->
            val row = rows[index]
            val hasConfig = row.configs.isNotEmpty()
            val live = row.configs.any { it.id == connectedId }
            val selected = row.configs.any { it.id == vm.selectedId }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
                    .clip(ShineShape.card)
                    .background(if (hasConfig) Shine.Fill else androidx.compose.ui.graphics.Color.Transparent)
                    .then(
                        if (hasConfig) Modifier.border(1.dp, Shine.Line, ShineShape.card)
                        else Modifier,
                    ),
            ) {
                if (row.configs.size > 1) {
                    // Several configs for one country: pick between them.
                    row.configs.forEach { cfg ->
                        val isLive = cfg.id == connectedId
                        ServerRow(
                            flag = row.country.flag,
                            name = cfg.name,
                            sub = cfg.endpoint ?: "No endpoint in this config",
                            meta = if (cfg.peers > 1) "${cfg.peers} peers" else "",
                            action = when {
                                isLive -> "Stop"
                                cfg.id == vm.selectedId -> "Selected"
                                else -> "Connect"
                            },
                            selected = cfg.id == vm.selectedId,
                            onClick = {
                                vm.select(cfg.id)
                                if (isLive) vm.disconnect() else vm.connect(cfg.id)
                            },
                        )
                    }
                } else {
                    ServerRow(
                        flag = row.country.flag,
                        name = row.country.name,
                        sub = if (hasConfig) {
                            row.configs.first().endpoint ?: "No endpoint in this config"
                        } else {
                            "No config imported"
                        },
                        badge = row.country.code,
                        meta = "",
                        action = when {
                            live -> "Stop"
                            selected -> "Selected"
                            hasConfig -> "Connect"
                            else -> "Import"
                        },
                        selected = selected,
                        enabled = hasConfig,
                        onClick = {
                            if (!hasConfig) {
                                onImport()
                            } else {
                                val first = row.configs.first()
                                vm.select(first.id)
                                if (live) vm.disconnect() else vm.connect(first.id)
                            }
                        },
                    )
                }
            }
        }

        item { Spacer(Modifier.height(30.dp)) }
    }
}

@Composable
private fun SearchField(value: String, onValueChange: (String) -> Unit) {
    val shape = ShineShape.input
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Shine.Fill)
            .border(1.dp, Shine.Line, shape)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = "Search",
            style = MaterialTheme.typography.bodyMedium,
            color = Shine.Faint,
            modifier = Modifier.padding(end = 10.dp),
        )
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.weight(1f),
            textStyle = MaterialTheme.typography.bodyMedium.copy(
                color = MaterialTheme.colorScheme.onSurface,
            ),
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = {}),
            decorationBox = { inner ->
                if (value.isEmpty()) {
                    Text(
                        text = "Country name or code",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Shine.Faint.copy(alpha = 0.6f),
                    )
                }
                inner()
            },
        )
        if (value.isNotEmpty()) {
            Spacer(Modifier.width(8.dp))
            val clearSource = androidx.compose.runtime.remember {
                androidx.compose.foundation.interaction.MutableInteractionSource()
            }
            Text(
                text = "Clear",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(
                        interactionSource = clearSource,
                        indication = null,
                        onClick = { onValueChange("") },
                    )
                    .padding(horizontal = 6.dp, vertical = 3.dp),
            )
        }
    }
}
