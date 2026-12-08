import SwiftUI

/**
 The Connect screen: status, the power button, the selected server and the
 live counters, in that order. It never shows a state the OS has not
 reported, so the pill and the button always agree with the tunnel.
 */
struct ConnectScreen: View {
    @EnvironmentObject var vm: AppModel
    @ObservedObject private var tunnel = TunnelManager.shared

    var onImport: () -> Void
    var onPickServers: () -> Void
    var onOpenFolder: () -> Void

    /// Ticks once a second while a session is running so the duration and
    /// rates stay live without polling the tunnel any faster than needed.
    @State private var tick = Date()

    private let ticker = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: 0) {
                if vm.configs.isEmpty {
                    EmptyState(
                        title: "No servers yet",
                        message: "Shine VPN is free because it ships with no servers of its own. " +
                            "Bring a WireGuard .conf and it becomes your server. " +
                            "Import one and every country unlocks.",
                        actionText: "Import configs",
                        onAction: onImport
                    )
                    .padding(.top, 40)

                    GhostButton(text: "Open config folder", action: onOpenFolder)
                        .padding(.top, 4)
                } else {
                    connectedBody
                }
            }
            .frame(maxWidth: 460)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 20)
            .padding(.top, 14)
            .padding(.bottom, 40)
        }
        .background(Color.shineBackground.ignoresSafeArea())
        .onReceive(ticker) { tick = $0 }
        .animation(.spring(response: 0.34, dampingFraction: 0.66), value: vm.connected)
    }

    // MARK: - Connected layout

    private var connectedBody: some View {
        let record = activeRecord

        return VStack(spacing: 0) {
            StatusPill(text: vm.phaseText, active: vm.connected)
                .padding(.bottom, 30)

            PowerButton(
                connected: vm.connected,
                busy: vm.busy,
                enabled: vm.selectedId != nil,
                onClick: {
                    if vm.connected { vm.disconnect() }
                    else if let id = vm.selectedId { vm.connect(id: id) }
                }
            )
            .padding(.bottom, 30)

            serverLine(record)
                .padding(.bottom, 20)

            statsGrid

            if let error = noticeText {
                notice(error)
                    .padding(.top, 16)
            }
        }
    }

    // MARK: - Server line

    @ViewBuilder
    private func serverLine(_ record: ConfigStore.StoredConfig?) -> some View {
        ShineCard(onClick: onPickServers) {
            HStack(spacing: 12) {
                Text(flag(for: record))
                    .font(.system(size: 24))
                    .frame(width: 32, height: 32)

                VStack(alignment: .leading, spacing: 3) {
                    Text(title(for: record))
                        .font(.shineLabel())
                        .foregroundStyle(Color.shineText)
                        .lineLimit(1)
                    Text(subtitle(for: record))
                        .font(.shineCaption())
                        .foregroundStyle(Color.shineFaint)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }

                Spacer(minLength: 8)

                Text("Change")
                    .font(.shineCaption())
                    .foregroundStyle(Color.shineMuted)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(Color.shineFill, in: Surface.pill())
            }
        }
    }

    private func flag(for record: ConfigStore.StoredConfig?) -> String {
        guard let record else { return "?" }
        return vm.country(for: record.country)?.flag ?? record.flagFallback
    }

    private func title(for record: ConfigStore.StoredConfig?) -> String {
        guard let record else { return "Choose a server" }
        if let code = record.country, let country = vm.country(for: code) { return country.name }
        return record.name
    }

    private func subtitle(for record: ConfigStore.StoredConfig?) -> String {
        guard let record else { return "No config selected" }
        return record.endpoint ?? "No endpoint in this config"
    }

    // MARK: - Stats

    private var statsGrid: some View {
        let on = vm.connected
        let seconds = sessionSeconds

        return VStack(spacing: 10) {
            HStack(spacing: 10) {
                stat("IP address", on ? (tunnel.ip ?? "") : "", dim: !on || tunnel.ip == nil)
                stat("Session", on ? formatDuration(seconds) : "0:00", dim: !on)
            }
            HStack(spacing: 10) {
                stat("Download", on ? formatBytes(tunnel.rxRate) : "0 B/s", dim: !on)
                stat("Upload", on ? formatBytes(tunnel.txRate) : "0 B/s", dim: !on)
            }
        }
    }

    private func stat(_ label: String, _ value: String, dim: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.shineCaption())
                .foregroundStyle(Color.shineFaint)
            Text(value.isEmpty ? " " : value)
                .font(.system(size: 15, weight: .medium, design: .monospaced))
                .foregroundStyle(dim ? Color.white.opacity(0.28) : Color.shineText)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color.shineFill)
        .clipShape(Surface.shape(Glass.smallRadius))
        .overlay(Surface.shape(Glass.smallRadius).strokeBorder(Glass.stroke, lineWidth: 1))
    }

    // MARK: - Notice

    private var noticeText: String? {
        if let error = vm.lastError, !error.isEmpty { return error }
        if tunnel.errorText != nil { return tunnel.errorText }
        return nil
    }

    private func notice(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Could not connect.")
                .font(.shineLabel())
                .foregroundStyle(Color.shineText)
            Text(text)
                .font(.shineCaption())
                .foregroundStyle(Color.shineMuted)
                .fixedSize(horizontal: false, vertical: true)

            GhostButton(text: "Try again") {
                if let id = vm.selectedId { vm.connect(id: id) }
            }
            .frame(maxWidth: 180)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Color.shineFill)
        .clipShape(Surface.shape(Glass.smallRadius))
        .overlay(Surface.shape(Glass.smallRadius).strokeBorder(Glass.stroke, lineWidth: 1))
    }

    // MARK: - Derived

    /// The config the tunnel is actually using, or the one picked for next
    /// time, so the line never claims a country the session is not in.
    private var activeRecord: ConfigStore.StoredConfig? {
        if vm.connected || vm.busy, let id = tunnel.activeConfigId {
            if let found = vm.configs.first(where: { $0.id == id }) { return found }
        }
        if let id = vm.selectedId, let found = vm.configs.first(where: { $0.id == id }) {
            return found
        }
        return vm.configs.first
    }

    private var sessionSeconds: Int {
        guard let start = tunnel.connectedAt else { return 0 }
        return max(0, Int(tick.timeIntervalSince(start)))
    }
}
