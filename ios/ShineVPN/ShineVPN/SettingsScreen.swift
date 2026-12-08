import SwiftUI

/**
 Settings: what the app is, where the configs live, and the two switches.

 The WireGuard row of the desktop build has no equivalent here because iOS
 ships the tunnel inside the app, so there is nothing to install. Everything
 else is worded the same way, because the answer to "where did my data go" is
 the same on every platform: nowhere.
 */
struct SettingsScreen: View {
    @EnvironmentObject var vm: AppModel

    var onImport: () -> Void

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Settings")
                        .font(.shineTitle())
                        .foregroundStyle(Color.shineText)
                    Text("Everything here stays on this device. No account, no telemetry.")
                        .font(.shineBody())
                        .foregroundStyle(Color.shineMuted)
                }
                .padding(.top, 8)

                card("Tunnel") {
                    row(
                        title: "Built in",
                        sub: "Shine carries its own WireGuard tunnel, so there is nothing extra to install."
                    )
                    Divider().overlay(Glass.stroke)
                    row(
                        title: "VPN profile",
                        sub: "The profile iOS saves when you first connect. Turn it off there to remove it.",
                        trailing: AnyView(
                            GhostButton(text: "Open Settings") { openSystemSettings() }
                        )
                    )
                }

                card("Configs \u{B7} \(vm.configs.count)") {
                    row(
                        title: "Import configs",
                        sub: "Add .conf files from Files, iCloud Drive or anywhere else on this device.",
                        trailing: AnyView(ShineButton(text: "Import", action: onImport))
                    )
                    Divider().overlay(Glass.stroke)
                    row(
                        title: "Config folder",
                        sub: vm.folderPath,
                        subIsPath: true,
                        trailing: AnyView(
                            GhostButton(text: "Copy") {
                                UIPasteboard.general.string = vm.folderPath
                                vm.toast = "Path copied."
                            }
                        )
                    )
                }

                card("Preferences") {
                    row(
                        title: "Notifications",
                        sub: "Tell me when the tunnel goes up or down.",
                        trailing: AnyView(
                            ToggleSwitch(isOn: Binding(
                                get: { vm.notifications },
                                set: { vm.notifications = $0 }
                            ))
                        )
                    )
                }

                card(nil) {
                    VStack(alignment: .leading, spacing: 10) {
                        (
                            Text("Shine VPN")
                                .fontWeight(.semibold)
                                .foregroundStyle(Color.shineText)
                            + Text(" is a free VPN client that ships with no servers of its own. ")
                                .foregroundStyle(Color.shineMuted)
                            + Text("Point it at any WireGuard config and it connects; every country in the list is available the moment you have a config for it.")
                                .foregroundStyle(Color.shineMuted)
                        )
                        .font(.shineBody())
                        .fixedSize(horizontal: false, vertical: true)

                        (
                            Text("No kill switch, on purpose. ")
                                .fontWeight(.semibold)
                                .foregroundStyle(Color.shineText)
                            + Text("A correct kill switch has to rewrite the device's routing, and an interrupted teardown can leave traffic blocked with no way back. Your tunnel simply goes down if something fails.")
                                .foregroundStyle(Color.shineMuted)
                        )
                        .font(.shineBody())
                        .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 20)
            .padding(.bottom, 40)
        }
        .background(Color.shineBackground.ignoresSafeArea())
    }

    // MARK: - Pieces

    @ViewBuilder
    private func card<Content: View>(_ title: String?, @ViewBuilder content: () -> Content) -> some View {
        ShineCard {
            VStack(alignment: .leading, spacing: 14) {
                if let title {
                    Text(title)
                        .font(.shineLabel())
                        .foregroundStyle(Color.shineMuted)
                }
                content()
            }
        }
    }

    @ViewBuilder
    private func row(
        title: String,
        sub: String,
        subIsPath: Bool = false,
        trailing: AnyView? = nil
    ) -> some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.shineLabel())
                    .foregroundStyle(Color.shineText)
                Text(sub)
                    .font(.shineCaption())
                    .foregroundStyle(Color.shineFaint)
                    .lineLimit(subIsPath ? 2 : 3)
                    .truncationMode(subIsPath ? .middle : .tail)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(subIsPath ? .enabled : .disabled)
            }
            Spacer(minLength: 8)
            if let trailing { trailing }
        }
    }

    private func openSystemSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }
}

// MARK: - Toggle

/**
 The switch, drawn to match the desktop build's track rather than the system
 one, so Settings reads as the same product as the rest of the app.
 */
struct ToggleSwitch: View {
    @Binding var isOn: Bool

    var body: some View {
        Button {
            withAnimation(.spring(response: 0.3, dampingFraction: 0.68)) { isOn.toggle() }
        } label: {
            ZStack(alignment: isOn ? .trailing : .leading) {
                Capsule()
                    .fill(isOn ? Color.white : Color.white.opacity(0.14))
                Circle()
                    .fill(isOn ? Color.black : Color.white)
                    .frame(width: 20, height: 20)
                    .padding(3)
            }
            .frame(width: 48, height: 28)
            .overlay(Capsule().strokeBorder(Glass.stroke, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isOn ? "On" : "Off")
        .accessibilityValue(isOn ? "On" : "Off")
    }
}
