package com.shine.vpn.ui

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.shine.vpn.data.ConfigStore
import com.shine.vpn.data.Countries
import com.shine.vpn.data.Country
import com.wireguard.vpn.Phase
import com.wireguard.vpn.VpnController
import com.wireguard.vpn.VpnState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One row in the country list: the country plus everything imported for it. */
data class CountryRow(
    val country: Country,
    val configs: List<ConfigStore.StoredConfig>,
)

/**
 * Single source of truth for every screen.
 *
 * The tunnel itself lives in [VpnController], which is deliberately not a
 * ViewModel: it has to outlive a configuration change so the tunnel is never
 * torn down by rotating the phone. This class only mirrors its state.
 */
class AppViewModel(app: Application) : AndroidViewModel(app) {

    private val store = ConfigStore(app)
    private val prefs: SharedPreferences =
        app.getSharedPreferences("shine", Context.MODE_PRIVATE)

    val vpn = VpnController(app, viewModelScope)

    var configs by mutableStateOf<List<ConfigStore.StoredConfig>>(emptyList())
        private set

    var countries by mutableStateOf<List<Country>>(emptyList())
        private set

    var selectedId by mutableStateOf<String?>(null)
        private set

    var query by mutableStateOf("")

    var toast by mutableStateOf<String?>(null)

    private var notifyState = mutableStateOf(prefs.getBoolean("notify", true))

    /**
     * Notification preference. Backed explicitly rather than delegated so the
     * setter can also persist the choice; reads still subscribe to state, so
     * the Settings switch redraws when it flips.
     */
    var notifications: Boolean
        get() = notifyState.value
        set(value) {
            notifyState.value = value
            prefs.edit().putBoolean("notify", value).apply()
        }

    /** True while Android's VPN consent dialog still has to be shown. */
    var needsVpnPermission by mutableStateOf(false)
        private set

    /** Set when a connect was asked for but is waiting on that consent. */
    var pendingConnectId by mutableStateOf<String?>(null)
        private set

    init {
        refresh()
        countries = Countries.all(app)
        needsVpnPermission = vpn.needsPermission()
        // Pick up a tunnel a previous session or the system brought up, rather
        // than reporting "disconnected" while traffic is flowing.
        vpn.adoptExisting(configs.map { it.id }.toSet()) { id ->
            configs.firstOrNull { it.id == id }?.country
        }
    }

    fun refresh() {
        configs = store.list()
        if (selectedId != null && configs.none { it.id == selectedId }) selectedId = null
        if (selectedId == null) selectedId = configs.firstOrNull()?.id
    }

    fun select(id: String) {
        selectedId = id
    }

    fun importAll(uris: List<Uri>, names: List<String?>) {
        viewModelScope.launch {
            var ok = 0
            var failed = 0
            var firstError: String? = null
            withContext(Dispatchers.IO) {
                uris.forEachIndexed { i, uri ->
                    val outcome = store.importFrom(uri, names.getOrNull(i))
                    if (outcome.ok) ok++ else {
                        failed++
                        if (firstError == null) firstError = outcome.error
                    }
                }
            }
            refresh()
            toast = when {
                ok > 0 && failed == 0 ->
                    "Imported $ok config${if (ok == 1) "" else "s"}."
                ok > 0 ->
                    "Imported $ok config${if (ok == 1) "" else "s"}. $failed could not be read."
                else -> firstError ?: "Nothing could be imported."
            }
        }
    }

    fun remove(id: String) {
        viewModelScope.launch {
            withContext(Dispatchers.IO) { store.remove(id) }
            refresh()
            toast = "Config removed."
        }
    }

    fun assignCountry(id: String, code: String?) {
        viewModelScope.launch {
            withContext(Dispatchers.IO) { store.setCountry(id, code) }
            refresh()
        }
    }

    /**
     * Ask for the VPN consent dialog if it is missing, remember what was
     * requested, and connect as soon as the user grants it.
     */
    fun connect(id: String) {
        if (vpn.state.busy) return
        needsVpnPermission = vpn.needsPermission()
        if (needsVpnPermission) {
            pendingConnectId = id
            return
        }
        startConnect(id)
    }

    /** Called by the activity once the consent dialog has been answered. */
    fun onVpnPermissionResult(granted: Boolean) {
        needsVpnPermission = !granted
        val pending = pendingConnectId
        pendingConnectId = null
        if (!granted) {
            toast = "VPN permission was declined."
            return
        }
        if (pending != null) startConnect(pending)
    }

    private fun startConnect(id: String) {
        val text = store.textOf(id) ?: run {
            toast = "That config is missing or unreadable."
            return
        }
        vpn.connect(id, text, configs.firstOrNull { it.id == id }?.country)
    }

    fun disconnect() = vpn.disconnect()

    /** Re-read Android's answer to the VPN consent prompt. */
    fun refreshVpnPermission() {
        needsVpnPermission = vpn.needsPermission()
    }

    fun clearToast() {
        toast = null
    }

    fun pathOf(id: String): String? = store.pathOf(id)

    /** Countries with at least one imported config, for the "yours" section. */
    val ownedRows: List<CountryRow>
        get() = countries.mapNotNull { c ->
            val mine = configs.filter { it.country == c.code }
            if (mine.isEmpty()) null else CountryRow(c, mine)
        }

    /** Filtered country list for the servers screen. */
    val visibleCountries: List<CountryRow>
        get() {
            val q = query.trim()
            val all = countries.map { c ->
                CountryRow(c, configs.filter { it.country == c.code })
            }
            if (q.isEmpty()) return all
            return all.filter {
                it.country.name.contains(q, ignoreCase = true) ||
                    it.country.code.contains(q, ignoreCase = true)
            }
        }

    val phase: Phase get() = vpn.state.phase

    val state: VpnState get() = vpn.state
}
