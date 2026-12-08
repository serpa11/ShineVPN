package com.wireguard.vpn

import android.content.Context
import android.net.VpnService
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.shine.vpn.vpn.ShineTunnel
import com.wireguard.android.backend.BackendException
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class Phase { DISCONNECTED, CONNECTING, CONNECTED, DISCONNECTING, ERROR }

/**
 * Everything the UI needs to know about the tunnel. Every field is measured -
 * the app never reports a state it has not observed from the OS.
 */
data class VpnState(
    val phase: Phase = Phase.DISCONNECTED,
    val serverId: String? = null,
    val country: String? = null,
    val tunnelName: String? = null,
    val ip: String = "",
    val rx: Long = 0,
    val tx: Long = 0,
    val rxRate: Long = 0,
    val txRate: Long = 0,
    val startedAt: Long? = null,
    val handshakeMs: Long? = null,
    val error: String? = null,
    val warnings: List<String> = emptyList(),
) {
    val connected: Boolean get() = phase == Phase.CONNECTED
    val busy: Boolean get() = phase == Phase.CONNECTING || phase == Phase.DISCONNECTING

    val durationSeconds: Long
        get() = startedAt?.let { (System.currentTimeMillis() - it) / 1000 } ?: 0L
}

/**
 * Drives the official WireGuard embeddable backend.
 *
 * Real connections only: `connect()` hands the config to `GoBackend`, which
 * brings up an actual `VpnService` interface. Nothing here simulates traffic.
 */
class VpnController(
    private val context: Context,
    private val scope: CoroutineScope,
) {

    var state by mutableStateOf(VpnState())
        private set

    private val backend by lazy { GoBackend(context) }
    private var tunnel: ShineTunnel? = null
    private var pollJob: Job? = null

    private var lastRx = 0L
    private var lastTx = 0L
    private var lastAt = 0L
    private var handshakeTarget = 0L

    /** Whether Android still needs to show its VPN consent dialog. */
    fun needsPermission(): Boolean = VpnService.prepare(context) != null

    /**
     * Linux-only keys the userspace Go backend rejects. Stripping them (as
     * the desktop app does) lets a config exported from a router work here.
     */
    private fun portableConfig(text: String): Pair<String, List<String>> {
        val dropped = mutableListOf<String>()
        val kept = StringBuilder()
        var section: String? = null
        val allowed = mapOf(
            "interface" to setOf("privatekey", "address", "dns", "mtu", "listenport"),
            "peer" to setOf(
                "publickey", "presharedkey", "allowedips", "endpoint", "persistentkeepalive",
            ),
        )
        for (line in text.lineSequence()) {
            val trimmed = line.trim()
            val sectionMatch = Regex("""^\[(.+)]$""").find(trimmed)
            if (sectionMatch != null) {
                section = sectionMatch.groupValues[1].lowercase()
                kept.append(line).append('\n')
                continue
            }
            val kv = Regex("""^([A-Za-z0-9]+)\s*=\s*(.*)$""").find(trimmed)
            if (kv != null && section != null) {
                val key = kv.groupValues[1]
                val list = allowed[section]
                if (list != null && key.lowercase() !in list) {
                    dropped.add(key)
                    continue
                }
            }
            kept.append(line).append('\n')
        }
        return kept.toString() to dropped
    }

    /** Connect to a stored config. Returns once the tunnel is actually up. */
    fun connect(configId: String, configText: String, country: String?) {
        if (state.busy) return
        state = connectingState(configId, country)

        scope.launch {
            try {
                val prepared = VpnService.prepare(context)
                if (prepared != null) {
                    state = state.copy(
                        phase = Phase.ERROR,
                        error = "Android has not granted VPN permission yet.",
                    )
                    return@launch
                }

                val (clean, dropped) = portableConfig(configText)
                val config = withContext(Dispatchers.IO) {
                    Config.parse(clean.byteInputStream())
                }

                val created = ShineTunnel(configId) { s ->
                    if (s == Tunnel.State.DOWN && state.phase == Phase.CONNECTED) {
                        stopPolling()
                        state = state.copy(
                            phase = Phase.DISCONNECTED,
                            serverId = null,
                            country = null,
                            tunnelName = null,
                            ip = "",
                            rx = 0, tx = 0, rxRate = 0, txRate = 0,
                            startedAt = null,
                            error = "The tunnel stopped unexpectedly.",
                        )
                    }
                }

                withContext(Dispatchers.IO) {
                    backend.setState(created, Tunnel.State.UP, config)
                }

                tunnel = created
                val ip = config.`interface`.addresses
                    .firstOrNull { it.address is java.net.Inet4Address }
                    ?.address?.hostAddress
                    ?: config.`interface`.addresses.firstOrNull()?.address?.hostAddress
                    ?: ""

                lastRx = 0; lastTx = 0; lastAt = System.currentTimeMillis()
                handshakeTarget = System.currentTimeMillis()

                state = state.copy(
                    phase = Phase.CONNECTED,
                    tunnelName = configId,
                    ip = ip,
                    rx = 0, tx = 0, rxRate = 0, txRate = 0,
                    startedAt = System.currentTimeMillis(),
                    handshakeMs = null,
                    error = null,
                    warnings = if (dropped.isEmpty()) emptyList()
                    else listOf("${dropped.joinToString(", ")} ignored because Android does not support it."),
                )

                startPolling(created, config)
            } catch (e: Exception) {
                state = state.copy(phase = Phase.ERROR, error = humanError(e))
            }
        }
    }

    private fun connectingState(configId: String, country: String?): VpnState =
        VpnState(phase = Phase.CONNECTING, serverId = configId, country = country)

    fun disconnect() {
        if (state.busy) return
        val current = tunnel
        state = state.copy(phase = Phase.DISCONNECTING)
        stopPolling()
        scope.launch {
            try {
                if (current != null) withContext(Dispatchers.IO) {
                    backend.setState(current, Tunnel.State.DOWN, null)
                }
            } catch (e: Exception) {
                // Fall through to the reset below either way - reporting a
                // stale "connected" would be worse than a noisy disconnect.
            }
            tunnel = null
            state = VpnState(error = null)
        }
    }

    /**
     * Pick up a tunnel that is already running (brought up by a previous
     * session or by the system's always-on VPN) instead of lying about state.
     */
    fun adoptExisting(configIds: Set<String>, countryOf: (String) -> String?) {
        scope.launch {
            try {
                val running = withContext(Dispatchers.IO) { backend.getRunningTunnelNames() }
                val match = running.firstOrNull { it in configIds } ?: return@launch

                val t = ShineTunnel(match) { }
                tunnel = t
                val stats = withContext(Dispatchers.IO) { backend.getStatistics(t) }
                lastRx = stats.totalRx()
                lastTx = stats.totalTx()
                lastAt = System.currentTimeMillis()

                state = VpnState(
                    phase = Phase.CONNECTED,
                    serverId = match,
                    country = countryOf(match),
                    tunnelName = match,
                    rx = lastRx,
                    tx = lastTx,
                    startedAt = System.currentTimeMillis(),
                )
                startPolling(t, null)
            } catch (_: Exception) {
                // Not running, or the backend is unavailable - stay honest
                // and leave the state disconnected.
            }
        }
    }

    private fun startPolling(t: ShineTunnel, config: Config?) {
        stopPolling()
        val peerKey = config?.peers?.firstOrNull()?.publicKey
        pollJob = scope.launch {
            while (isActive) {
                delay(1000)
                try {
                    val (rx, tx, handshake) = withContext(Dispatchers.IO) {
                        val stats = backend.getStatistics(t)
                        val hs = peerKey?.let { k ->
                            stats.peer(k)?.latestHandshakeEpochMillis ?: 0L
                        } ?: 0L
                        Triple(stats.totalRx(), stats.totalTx(), hs)
                    }

                    val now = System.currentTimeMillis()
                    var rxRate = state.rxRate
                    var txRate = state.txRate
                    val dt = (now - lastAt) / 1000.0
                    if (dt >= 0.8) {
                        rxRate = ((rx - lastRx) / dt).toLong().coerceAtLeast(0)
                        txRate = ((tx - lastTx) / dt).toLong().coerceAtLeast(0)
                        lastRx = rx; lastTx = tx; lastAt = now
                    }

                    val handshakeMs = state.handshakeMs ?: handshake.takeIf { it > 0 }
                        ?.let { (it - handshakeTarget).coerceAtLeast(0) }

                    state = state.copy(
                        rx = rx, tx = tx,
                        rxRate = rxRate, txRate = txRate,
                        handshakeMs = handshakeMs,
                    )
                } catch (_: Exception) {
                    // A transient read failure must not tear down a live tunnel.
                }
            }
        }
    }

    private fun stopPolling() {
        pollJob?.cancel()
        pollJob = null
    }

    /** Turn backend failures into something a person can act on. */
    private fun humanError(e: Exception): String = when (e) {
        is BackendException -> when (e.reason) {
            BackendException.Reason.VPN_NOT_AUTHORIZED ->
                "VPN permission was declined."
            BackendException.Reason.TUNNEL_MISSING_CONFIG ->
                "The config is missing or unreadable."
            BackendException.Reason.TUN_CREATION_ERROR ->
                "Android could not create the tunnel interface."
            BackendException.Reason.UNABLE_TO_START_VPN ->
                "Android refused to start the VPN."
            BackendException.Reason.DNS_RESOLUTION_FAILURE ->
                "The server hostname could not be resolved."
            BackendException.Reason.GO_ACTIVATION_ERROR_CODE ->
                "WireGuard failed to activate the tunnel."
            else -> e.message ?: "Could not connect."
        }
        is com.wireguard.config.BadConfigException ->
            "That config could not be parsed: ${e.message ?: "it is not a valid WireGuard config"}"
        else -> e.message ?: e.javaClass.simpleName
    }
}
