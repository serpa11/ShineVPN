import SwiftUI
import UniformTypeIdentifiers

/**
 The shell: three tabs, one shared file importer, one shared toast.

 The desktop build uses a sidebar; a bottom tab bar is the same three
 destinations in the shape iOS expects, and on iOS 26 the system draws it as
 Liquid Glass for free.
 */
struct RootView: View {
    @EnvironmentObject var vm: AppModel

    enum Tab: Hashable { case connect, servers, settings }

    @State private var tab: Tab = .connect
    @State private var showImporter = false

    var body: some View {
        ZStack {
            Color.shineBackground.ignoresSafeArea()

            TabView(selection: $tab) {
                ConnectScreen(
                    onImport: { showImporter = true },
                    onPickServers: { tab = .servers },
                    onOpenFolder: { copyFolderPath() }
                )
                .tabItem { Label("Connect", systemImage: "shield") }
                .tag(Tab.connect)

                ServersScreen(
                    onImport: { showImporter = true },
                    goConnect: { tab = .connect }
                )
                .tabItem { Label("Servers", systemImage: "globe") }
                .tag(Tab.servers)

                SettingsScreen(onImport: { showImporter = true })
                    .tabItem { Label("Settings", systemImage: "gearshape") }
                    .tag(Tab.settings)
            }
        }
        // `.item` rather than a `.conf` type: the extension is only a hint and
        // the content decides, exactly like the desktop import dialog's
        // "All files" filter.
        .fileImporter(
            isPresented: $showImporter,
            allowedContentTypes: [.item],
            allowsMultipleSelection: true
        ) { result in
            if case let .success(urls) = result, !urls.isEmpty {
                vm.importFiles(urls)
            }
        }
        .overlay(alignment: .bottom) { toastView }
        .onChange(of: vm.toast) { _, newValue in
            guard newValue != nil else { return }
            Task {
                try? await Task.sleep(nanoseconds: 2_600_000_000)
                if vm.toast == newValue { vm.toast = nil }
            }
        }
    }

    private var toastView: some View {
        Group {
            if let text = vm.toast {
                Toast(text: text)
                    .padding(.bottom, 96)
                    .transition(.opacity.combined(with: .scale(scale: 0.95)))
            }
        }
        .animation(.spring(response: 0.32, dampingFraction: 0.7), value: vm.toast)
    }

    /// iOS has no way to open a sandboxed container in Files, so the closest
    /// honest answer to "where are my configs" is putting the path on the
    /// clipboard.
    private func copyFolderPath() {
        UIPasteboard.general.string = vm.folderPath
        vm.toast = "Path copied."
    }
}
