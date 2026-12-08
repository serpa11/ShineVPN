import Foundation
import SwiftUI
import NetworkExtension

/// Single source of truth for every screen.
@MainActor
final class AppModel: ObservableObject {

    @Published private(set) var configs: [ConfigStore.StoredConfig] = []
    @Published var selectedId: String?
    @Published var query = ""
    @Published var toast: String?
    @Published private(set) var lastError: String?

    /// Persisted separately from the tunnel state: it is a preference, not
    /// something the OS reports, so it is read once and written on change.
    @Published var notifications: Bool {
        didSet { UserDefaults.standard.set(notifications, forKey: Self.notifyKey) }
    }

    private static let notifyKey = "notify"

    let tunnel = TunnelManager.shared
    private let store = ConfigStore.shared

    init() {
        notifications = UserDefaults.standard.object(forKey: Self.notifyKey) as? Bool ?? true
        refresh()
        if selectedId == nil { selectedId = configs.first?.id }
        Task { await tunnel.adopt() }
    }

    /// Choose a config without connecting. Split out from `connect` because
    /// tapping a row in Servers should only arm it; the power button commits.
    func select(id: String) {
        guard configs.contains(where: { $0.id == id }) else { return }
        selectedId = id
        lastError = nil
    }

    var connected: Bool { tunnel.isConnected }
    var busy: Bool { tunnel.isBusy }

    var phaseText: String {
        switch tunnel.status {
        case .connected: return "Connected"
        case .connecting: return "Connecting"
        case .disconnecting: return "Disconnecting"
        case .invalid: return "Not set up"
        case .reasserting: return "Reconnecting"
        default: return "Disconnected"
        }
    }

    // ------------------------------------------------------------- config io

    func refresh() {
        configs = store.list()
        if let selectedId, configs.contains(where: { $0.id == selectedId }) == false {
            self.selectedId = nil
        }
        if selectedId == nil { selectedId = configs.first?.id }
    }

    var ownedByCountry: [String: [ConfigStore.StoredConfig]] {
        Dictionary(grouping: configs, by: { $0.country ?? "" })
    }

    func importFiles(_ urls: [URL]) {
        var added = 0
        var failed = 0
        var firstError: String?
        for url in urls {
            let outcome = store.import(at: url, suggestedName: url.lastPathComponent)
            if outcome.ok { added += 1 } else {
                failed += 1
                if firstError == nil { firstError = outcome.error }
            }
        }
        refresh()
        switch (added, failed) {
        case (0, 0):
            toast = nil
        case let (n, 0):
            toast = "Imported \(n) config\(n == 1 ? "" : "s")."
        case let (n, m):
            toast = added > 0
                ? "Imported \(n) config\(n == 1 ? "" : "s"). \(m) could not be read."
                : (firstError ?? "Nothing could be imported.")
        }
    }

    func remove(id: String) {
        store.remove(id: id)
        refresh()
        toast = "Config removed."
    }

    func assignCountry(id: String, code: String?) {
        store.setCountry(id: id, code: code)
        refresh()
    }

    // -------------------------------------------------------------- tunneling

    func connect(id: String) {
        guard let config = configs.first(where: { $0.id == id }) else { return }
        guard let text = store.textFor(id: id) else {
            lastError = "That config is missing or unreadable."
            return
        }
        selectedId = id
        lastError = nil
        Task {
            do {
                try await tunnel.start(
                    configId: id,
                    configText: text,
                    displayName: config.name
                )
            } catch {
                lastError = Self.humanize(error)
            }
        }
    }

    func disconnect() {
        lastError = nil
        tunnel.stop()
    }

    func toggle(id: String) {
        if tunnel.activeConfigId == id, connected { disconnect() } else { connect(id: id) }
    }

    /// Turn system failures into something a person can act on.
    private static func humanize(_ error: Error) -> String {
        if let ne = error as? NSError, ne.domain == NEVPNErrorDomain {
            switch NEVPNError.Code(rawValue: ne.code) {
            case .configurationInvalid:
                return "That config could not be read."
            case .configurationDisabled:
                return "This VPN configuration is turned off in Settings."
            case .configurationReadWriteFailed:
                return "The VPN configuration could not be saved."
            case .configurationUnknown:
                return "iOS refused to start the VPN."
            case .providerDisconnected:
                return "The tunnel stopped unexpectedly."
            case .providerConnectionFailed:
                return "The tunnel could not connect."
            case .providerConfigurationInvalid:
                return "That config could not be read."
            case .providerConfigurationDisabled:
                return "This VPN configuration is turned off in Settings."
            default:
                break
            }
        }
        return (error as NSError).localizedDescription
    }

    // --------------------------------------------------------------- helpers

    func country(for code: String?) -> Country? { Countries.find(code) }

    func pathOf(id: String) -> String? { store.pathFor(id) }

    var folderPath: String { store.folderPath }

    var visibleCountries: [Country] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return Countries.all }
        return Countries.all.filter {
            $0.name.localizedCaseInsensitiveContains(q) ||
                $0.code.localizedCaseInsensitiveContains(q)
        }
    }

    func configs(for code: String) -> [ConfigStore.StoredConfig] {
        configs.filter { $0.country == code }
    }
}
