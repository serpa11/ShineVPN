package com.shine.vpn.vpn

import com.wireguard.android.backend.Tunnel

/**
 * WireGuard tunnel handle. `GoBackend` identifies tunnels purely by name, so
 * this is the only thing it needs from us.
 */
class ShineTunnel(
    private val tunnelName: String,
    private val onStateChange: (Tunnel.State) -> Unit,
) : Tunnel {
    override fun getName(): String = tunnelName

    override fun onStateChange(state: Tunnel.State) {
        onStateChange(state)
    }
}
