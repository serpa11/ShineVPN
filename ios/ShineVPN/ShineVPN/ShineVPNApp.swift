import SwiftUI
import UniformTypeIdentifiers

@main
struct ShineVPNApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                // Always dark, matching the desktop build and keeping the glass
                // surfaces reading the same on every screen.
                .preferredColorScheme(.dark)
        }
    }
}
