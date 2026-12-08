package com.shine.vpn

import android.content.Intent
import android.net.VpnService
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.viewmodel.compose.viewModel
import com.shine.vpn.ui.AppShell
import com.shine.vpn.ui.AppViewModel
import com.shine.vpn.ui.ShineTheme

class MainActivity : ComponentActivity() {

    private var vm: AppViewModel? = null

    /** Android's own consent dialog, answered before anything tries to connect. */
    private val vpnPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            vm?.onVpnPermissionResult(result.resultCode == RESULT_OK)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            val model: AppViewModel = viewModel()
            vm = model

            ShineTheme {
                AppShell(
                    vm = model,
                    onRequestVpnPermission = ::askForVpnPermission,
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Coming back from the consent dialog (or from Settings) can change the
        // answer, so re-read it instead of caching the old one.
        vm?.refreshVpnPermission()
    }

    /**
     * Ask for VPN access. `VpnService.prepare` returns null when it was
     * already granted, in which case there is nothing to show and the pending
     * connect can go straight ahead.
     */
    private fun askForVpnPermission() {
        val intent: Intent? = VpnService.prepare(this)
        if (intent == null) {
            vm?.onVpnPermissionResult(true)
        } else {
            vpnPermissionLauncher.launch(intent)
        }
    }
}
