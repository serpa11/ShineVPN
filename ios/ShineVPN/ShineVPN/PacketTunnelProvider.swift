import Foundation
import NetworkExtension
import WireGuardKit
import os.log

/**
 The packet tunnel extension: the half of the app that actually holds the
 tun interface.

 Everything here is deliberately conservative. The config is read from the
 app group, handed to WireGuard's own adapter, and nothing is invented if
 that fails: the error that goes back to the app is the one WireGuard gave,
 turned into a sentence a person can act on.
 */
final class PacketTunnelProvider: NEPacketTunnelProvider {

    private var adapter: WireGuardAdapter?

    /// The tunnel's own address, reported back as "IP address". Taken from
    /// the config rather than probed, so it is always the real interface.
    private var localAddress: String?

    /// Set when the tunnel failed to come up, so the app can show the reason
    /// instead of a generic "disconnected".
    private var startError: String?

    private let logger = Logger(subsystem: "com.shine.vpn.tunnel", category: "tunnel")

    // MARK: - Lifecycle

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        let proto = protocolConfiguration as? NETunnelProviderProtocol
        guard let fileName = proto?.providerConfiguration?["configFile"] as? String, !fileName.isEmpty else {
            let error = Self.failure("This config could not be read.")
            startError = "This config could not be read."
            completionHandler(error)
            return
        }

        guard let url = Self.configURL(fileName: fileName), let data = try? Data(contentsOf: url) else {
            let error = Self.failure("That config is missing or unreadable.")
            startError = "That config is missing or unreadable."
            completionHandler(error)
            return
        }

        // TunnelManager always writes what it hands us back as UTF-8, so a
        // plain read is enough here; the encoding mess is handled on import.
        let text = String(decoding: data, as: UTF8.self)

        let configuration: TunnelConfiguration
        do {
            configuration = try TunnelConfiguration(from: text)
        } catch {
            let message = "That config could not be read."
            startError = message
            completionHandler(Self.failure(message))
            return
        }

        localAddress = Self.interfaceAddress(in: text)

        let adapter = WireGuardAdapter(with: self) { [weak self] _, message in
            self?.logger.log("\(message, privacy: .public)")
        }
        self.adapter = adapter

        adapter.start(tunnelConfiguration: configuration) { [weak self] error in
            guard let self else { return }
            if let error {
                let message = Self.humanize(error)
                self.startError = message
                completionHandler(Self.failure(message))
            } else {
                self.startError = nil
                completionHandler(nil)
            }
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        guard let adapter else {
            completionHandler()
            return
        }
        adapter.stop { _ in completionHandler() }
    }

    // MARK: - App channel

    /**
     Answer the app's once-a-second stats request.

     iOS gives the host app no traffic counters, so the numbers have to be
     read from WireGuard itself. Its runtime configuration reports cumulative
     `rx_bytes` and `tx_bytes` per peer, which is exactly what the desktop
     build shows and needs no extra accounting of our own.
     */
    override func handleAppMessage(_ messageData: Data, completionHandler: ((Data?) -> Void)?) {
        guard let adapter else {
            completionHandler?(Self.stats(rx: 0, tx: 0, address: localAddress, error: startError))
            return
        }

        adapter.getRuntimeConfiguration { [weak self] config in
            guard let self else {
                completionHandler?(nil)
                return
            }
            var rx: Int64 = 0
            var tx: Int64 = 0
            if let config {
                for line in config.split(separator: "\n") {
                    if line.hasPrefix("rx_bytes="), let value = Int64(line.dropFirst(9)) {
                        rx += value
                    } else if line.hasPrefix("tx_bytes="), let value = Int64(line.dropFirst(9)) {
                        tx += value
                    }
                }
            }
            completionHandler?(Self.stats(rx: rx, tx: tx, address: self.localAddress, error: self.startError))
        }
    }

    // MARK: - Helpers

    private static func configURL(fileName: String) -> URL? {
        let fm = FileManager.default
        let base = fm.containerURL(forSecurityApplicationGroupIdentifier: AppGroup.identifier)
            ?? fm.temporaryDirectory
        return base
            .appendingPathComponent("ShineVPN", isDirectory: true)
            .appendingPathComponent("configs", isDirectory: true)
            .appendingPathComponent(fileName)
    }

    /// First address out of the `[Interface] Address` line, without its prefix
    /// length, so the UI shows `10.0.0.2` rather than `10.0.0.2/32`.
    private static func interfaceAddress(in text: String) -> String? {
        var inInterface = false
        for rawLine in text.split(separator: "\n") {
            let line = rawLine.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("[") {
                inInterface = line.lowercased().hasPrefix("[interface]")
                continue
            }
            guard inInterface else { continue }
            let lowered = line.lowercased()
            guard lowered.hasPrefix("address") else { continue }
            guard let colon = line.firstIndex(of: ":") else { continue }
            let value = line[line.index(after: colon)...]
                .trimmingCharacters(in: .whitespaces)
                .split(separator: ",")
                .first?
                .trimmingCharacters(in: .whitespaces)
                .split(separator: "/")
                .first
            if let value, !value.isEmpty { return String(value) }
        }
        return nil
    }

    private static func stats(rx: Int64, tx: Int64, address: String?, error: String?) -> Data {
        var payload: [String: Any] = ["rx": rx, "tx": tx]
        if let address, !address.isEmpty { payload["ip"] = address }
        if let error, !error.isEmpty { payload["error"] = error }
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return Data() }
        return data
    }

    private static func failure(_ message: String) -> NSError {
        NSError(
            domain: "com.shine.vpn.tunnel",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
    }

    /// Adapter errors are precise but unlovable; say what actually happened.
    private static func humanize(_ error: WireGuardAdapterError) -> String {
        switch error {
        case .cannotLocateTunnelFileDescriptor:
            return "iOS refused to create the tunnel interface."
        case .invalidState:
            return "The tunnel changed state while it was starting."
        case .dnsResolution:
            return "The server address could not be resolved. Check the endpoint in your config."
        case .setNetworkSettings:
            return "iOS refused the tunnel's network settings."
        case .startWireGuardBackend(let code):
            return "WireGuard failed to start (code \(code))."
        }
    }
}
