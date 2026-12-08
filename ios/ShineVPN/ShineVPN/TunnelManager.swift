import Foundation
import NetworkExtension
import Combine

/// Owns the `NETunnelProviderManager` that actually brings the tunnel up.
///
/// The main app never creates a tunnel interface itself: it hands the config
/// to the packet tunnel extension and asks the system to start it. Every value
/// published here is read back from `NEVPNStatus`, so the UI never claims a
/// state the OS has not reported.
@MainActor
final class TunnelManager: ObservableObject {

    static let shared = TunnelManager()

    /// Must match the packet tunnel target's bundle identifier.
    static let providerBundleID = "com.shine.vpn.tunnel"

    @Published private(set) var status: NEVPNStatus = .invalid
    @Published private(set) var activeConfigId: String?

    // Live counters, read back from the packet tunnel once a second. They stay
    // at zero until the OS reports a real connection, so the screen never shows
    // a rate for a tunnel that is not up.
    @Published private(set) var ip: String?
    @Published private(set) var rx: Int64 = 0
    @Published private(set) var tx: Int64 = 0
    @Published private(set) var rxRate: Int64 = 0
    @Published private(set) var txRate: Int64 = 0
    @Published private(set) var connectedAt: Date?
    @Published private(set) var errorText: String?

    private var manager: NETunnelProviderManager?
    private var statusObserver: NSObjectProtocol?
    private var pollTimer: Timer?
    private var lastRx: Int64 = 0
    private var lastTx: Int64 = 0
    private var lastSample = Date()

    private init() {
        // `NEVPNStatusDidChange` is posted for every manager, so re-read ours
        // whenever any tunnel moves. The handler holds `self` weakly and the
        // singleton outlives the app, so there is nothing to unregister.
        statusObserver = NotificationCenter.default.addObserver(
            forName: .NEVPNStatusDidChange,
            object: nil,
            queue: .main
        ) { [weak self] note in
            guard let self, let connection = note.object as? NEVPNConnection else { return }
            self.apply(connection)
        }
    }

    var isConnected: Bool { status == .connected }
    var isBusy: Bool { status == .connecting || status == .disconnecting }

    /// Only react to our own tunnel; the user may be running other VPNs.
    private func apply(_ connection: NEVPNConnection) {
        guard let proto = connection.protocolConfiguration as? NETunnelProviderProtocol,
              proto.providerBundleIdentifier == Self.providerBundleID
        else { return }

        status = connection.status
        switch status {
        case .connected:
            activeConfigId = proto.providerConfiguration?["configName"] as? String
            // Only stamp the start once per session: the status notification
            // fires repeatedly while connected and would otherwise reset the
            // duration back to zero every time.
            if connectedAt == nil {
                connectedAt = Date()
                resetCounters()
            }
            startPolling()
        case .connecting:
            activeConfigId = proto.providerConfiguration?["configName"] as? String
        case .disconnected, .invalid:
            activeConfigId = nil
            stopPolling()
        default:
            break
        }
    }

    // ------------------------------------------------------------ live stats

    /**
     Ask the extension for a byte count and derive the rates from the delta.

     iOS exposes no traffic counters to the host app, so the numbers have to
     come across the app's message channel. Counting in the extension and
     differencing here keeps the arithmetic off the tunnel's own thread.
     */
    private func startPolling() {
        guard pollTimer == nil else { return }
        lastSample = Date()
        pollTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.poll() }
        }
        poll()
    }

    private func stopPolling() {
        pollTimer?.invalidate()
        pollTimer = nil
        rxRate = 0
        txRate = 0
        connectedAt = nil
        ip = nil
        lastRx = 0
        lastTx = 0
    }

    private func resetCounters() {
        lastRx = rx
        lastTx = tx
        lastSample = Date()
        rxRate = 0
        txRate = 0
    }

    private func poll() {
        guard let session = manager?.connection as? NETunnelProviderSession else { return }
        session.sendProviderMessage(Data("stats".utf8)) { [weak self] reply in
            guard let self, let reply else { return }
            Task { @MainActor in
                self.applyStats(reply)
            }
        }
    }

    private func applyStats(_ reply: Data) {
        guard let obj = try? JSONSerialization.jsonObject(with: reply) as? [String: Any] else { return }

        if let message = obj["error"] as? String, !message.isEmpty {
            errorText = message
        }

        if let address = obj["ip"] as? String { ip = address }

        let newRx = (obj["rx"] as? NSNumber)?.int64Value ?? rx
        let newTx = (obj["tx"] as? NSNumber)?.int64Value ?? tx

        let now = Date()
        let elapsed = now.timeIntervalSince(lastSample)
        if elapsed >= 0.5 {
            rxRate = Int64(Double(newRx - lastRx) / elapsed)
            txRate = Int64(Double(newTx - lastTx) / elapsed)
            lastRx = newRx
            lastTx = newTx
            lastSample = now
        }
        rx = newRx
        tx = newTx
    }

    /// Find the manager we created earlier, or create the first one.
    private func loadManager() async throws -> NETunnelProviderManager {
        if let manager { return manager }
        let all = try await NETunnelProviderManager.loadAllFromPreferences()
        if let existing = all.first(where: {
            ($0.protocolConfiguration as? NETunnelProviderProtocol)?.providerBundleIdentifier == Self.providerBundleID
        }) {
            manager = existing
            return existing
        }
        let fresh = NETunnelProviderManager()
        fresh.localizedDescription = "Shine VPN"
        manager = fresh
        return fresh
    }

    /**
     Start the tunnel for one stored config.

     The config text is written into the app group first, because the
     extension runs in its own sandbox and cannot see this app's documents.
     */
    func start(configId: String, configText: String, displayName: String) async throws {
        let cfg = ConfigStore.shared
        let url = URL(fileURLWithPath: cfg.folderPath).appendingPathComponent("\(configId).conf")
        try configText.data(using: .utf8)?.write(to: url, options: .atomic)

        let m = try await loadManager()

        let proto = NETunnelProviderProtocol()
        proto.providerBundleIdentifier = Self.providerBundleID
        proto.serverAddress = displayName
        proto.providerConfiguration = [
            "configName": configId,
            "configFile": url.lastPathComponent,
            "displayName": displayName,
        ]
        m.protocolConfiguration = proto
        m.isEnabled = true
        m.localizedDescription = "Shine VPN"

        try await m.saveToPreferences()
        // Reading back after save is required: the system may rewrite the
        // protocol configuration, and starting a stale copy fails silently.
        try await m.loadFromPreferences()

        activeConfigId = configId
        errorText = nil
        try m.connection.startVPNTunnel()
    }

    func stop() {
        manager?.connection.stopVPNTunnel()
    }

    /// Adopt a tunnel that is already up (started by a previous launch or by
    /// the system) instead of reporting "disconnected" while traffic flows.
    func adopt() async {
        guard let m = try? await loadManager() else { return }
        manager = m
        apply(m.connection)
    }
}
