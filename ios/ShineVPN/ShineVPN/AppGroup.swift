import Foundation

/**
 The App Group both targets are built into.

 The main app writes configs here and the packet tunnel reads them from the
 same place, because the extension runs in its own sandbox and cannot see the
 app's container. Both targets must have this group enabled under Signing &
 Capabilities, and it must be changed to one you own before shipping.
 */
enum AppGroup {
    static let identifier = "group.com.shine.vpn"
}
