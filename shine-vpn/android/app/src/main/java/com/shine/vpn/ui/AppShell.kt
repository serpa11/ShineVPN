package com.shine.vpn.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

private enum class Dest(val label: String, val icon: ImageVector) {
    CONNECT("Connect", Icons.Filled.PlayArrow),
    SERVERS("Servers", Icons.Filled.List),
    SETTINGS("Settings", Icons.Filled.Settings),
}

/**
 * The frame around every screen: a bottom bar, the active screen, and the
 * toast. The file picker lives here because it is shared by Connect and
 * Servers, both of which offer "Import".
 */
@Composable
fun AppShell(vm: AppViewModel, onRequestVpnPermission: () -> Unit) {
    var dest by remember { mutableStateOf(Dest.CONNECT) }

    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris ->
        if (uris.isNotEmpty()) {
            // The store resolves each document's display name itself.
            vm.importAll(uris, List(uris.size) { null })
        }
    }

    val pickFiles = remember { { picker.launch(arrayOf("*/*")) } }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(
                containerColor = MaterialTheme.colorScheme.surfaceContainer,
                contentColor = MaterialTheme.colorScheme.onSurface,
                tonalElevation = 0.dp,
            ) {
                Dest.entries.forEach { d ->
                    NavigationBarItem(
                        selected = dest == d,
                        onClick = { dest = d },
                        icon = { Icon(d.icon, contentDescription = d.label) },
                        label = { Text(d.label, style = MaterialTheme.typography.labelMedium) },
                        alwaysShowLabel = true,
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            selectedTextColor = MaterialTheme.colorScheme.onSurface,
                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                            unselectedIconColor = Shine.Faint,
                            unselectedTextColor = Shine.Faint,
                        ),
                    )
                }
            }
        },
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            AnimatedContent(
                targetState = dest,
                transitionSpec = {
                    fadeIn(animationSpec = androidx.compose.animation.core.tween(180)) +
                        scaleIn(initialScale = 0.98f) togetherWith
                        fadeOut(animationSpec = androidx.compose.animation.core.tween(120))
                },
                label = "screen",
            ) { d ->
                when (d) {
                    Dest.CONNECT -> ConnectScreen(
                        vm = vm,
                        onPickServers = { dest = Dest.SERVERS },
                        onImport = pickFiles,
                    )

                    Dest.SERVERS -> ServersScreen(
                        vm = vm,
                        onImport = pickFiles,
                    )

                    Dest.SETTINGS -> SettingsScreen(
                        vm = vm,
                        onImport = pickFiles,
                        onRequestVpnPermission = onRequestVpnPermission,
                    )
                }
            }

            Toast(vm)
        }
    }
}

/** Transient confirmation, anchored above the bottom bar. */
@Composable
private fun androidx.compose.foundation.layout.BoxScope.Toast(vm: AppViewModel) {
    val message = vm.toast
    LaunchedEffect(message) {
        if (message != null) delay(3200)
        if (message != null) vm.clearToast()
    }

    if (message != null) {
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(bottom = 84.dp)
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .background(MaterialTheme.colorScheme.inverseSurface)
                    .padding(horizontal = 16.dp, vertical = 11.dp),
            ) {
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.inverseOnSurface,
                )
            }
            Spacer(Modifier.height(4.dp))
        }
    }
}
