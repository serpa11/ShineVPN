# Shine VPN for iOS

SwiftUI app plus a `NEPacketTunnelProvider` extension that holds the real tun
interface. There are no Shine servers: the app reads a WireGuard config you
import, hands it to WireGuard's own adapter, and that is the whole product.

- **Deployment target:** iOS 17.0
- **Liquid Glass:** real from iOS 26 up, via `if #available(iOS 26.0, *)`
  guards in `ShineVPN/Glass.swift`. On iOS 17 through 25 the same layout renders
  with a frosted material, so nothing changes but the surface.
- **Targets:** `ShineVPN` (the app) and `ShineVPNTunnel` (the packet tunnel).

---

## 1. Open and resolve packages

```
open ios/ShineVPN/ShineVPN.xcodeproj
```

The project references `https://git.zx2c4.com/wireguard-apple` on the `master`
branch. Xcode resolves it on first open and clones it into
`SourcePackages/checkouts/wireguard-apple`.

---

## 2. Build `wireguard-go` (required, one time)

`WireGuardKit` links against `wireguard-go-bridge`, but Swift Package Manager
**cannot build it** — this is an upstream limitation, not something this project
can fix. Until it is built, the tunnel target fails to link with undefined
symbols for `wgTurnOn`, `wgTurnOff`, and friends.

The project already contains the `WireGuardGoBridgeiOS` target for this, set up
exactly as upstream describes:

| Setting | Value |
| --- | --- |
| Type | External Build System |
| Build tool | `/usr/bin/make` |
| Directory | `${BUILD_DIR%Build/*}SourcePackages/checkouts/wireguard-apple/Sources/WireGuardKitGo` |
| `SDKROOT` | `iphoneos` |

`ShineVPNTunnel` declares a target dependency on it, so Xcode runs `make` in
that directory before linking. You need **Go 1.19 or newer** installed:

```
brew install go
```

If the package has not been fetched yet, resolve it first (step 1) — the
directory above only exists once SPM has cloned the checkout.

> The path is resolved relative to `BUILD_DIR`, so it works from any DerivedData
> location. If Xcode reports the directory does not exist, run
> **File > Packages > Resolve Package Versions** and build again.

---

## 3. Signing

Both targets need your team, and both must share the App Group:

1. Select the **ShineVPN** target → *Signing & Capabilities* → pick your team.
   Bundle identifier `com.shine.vpn` will need changing to one you own.
2. Do the same for **ShineVPNTunnel** (`com.shine.vpn.tunnel`).
3. On **both** targets, add the **App Groups** capability and enable
   `group.com.shine.vpn`.

If you change the group, change it in one place:

```swift
// ShineVPN/AppGroup.swift
static let identifier = "group.com.shine.vpn"
```

`TunnelManager.providerBundleID` must match the extension's bundle identifier:

```swift
// ShineVPN/TunnelManager.swift
static let providerBundleID = "com.shine.vpn.tunnel"
```

The extension entitlement also carries
`com.apple.developer.networking.networkextension = packet-tunnel-provider`,
which is what lets iOS offer the VPN consent prompt on first connect.

---

## 4. Build and run

Select the **ShineVPN** scheme and a simulator, then Run. On a real device the
first tap of the power button asks for permission to add the VPN configuration.

---

## How a connection actually works

1. You import a `.conf`. `ConfigStore` copies it into the app group and records
   its country in `index.json`.
2. Pressing Connect writes the config as UTF-8 into the app group and asks
   `NETunnelProviderManager` to start, passing the file name in
   `providerConfiguration`.
3. `PacketTunnelProvider` reads that file, parses it with
   `TunnelConfiguration(from:)`, and starts `WireGuardAdapter`.
4. Once a second the app sends a message over `handleAppMessage`; the extension
   replies with `rx_bytes` / `tx_bytes` read from WireGuard's own runtime
   configuration, plus the interface address.

Nothing in that chain reports a state the OS has not already reported. The pill
and the button read `NEVPNStatus` directly.

### Config encoding

`ConfigStore.decode` handles UTF-16LE, UTF-16BE, UTF-8 with a BOM, and UTF-16
with no BOM at all (detected by counting NUL bytes in the first 512). This
matters because Notepad's "Unicode" option writes UTF-16LE, and decoding that as
UTF-8 produces NUL bytes that make `[Interface]` never match — the file then
gets rejected as "not a WireGuard config".

---

## No kill switch, on purpose

A correct kill switch rewrites the device's routing so traffic cannot escape the
tunnel, and has to undo that on a clean shutdown. If the process dies mid
teardown, the routes stay blocked with nothing left to unblock them, and the
device is offline until the network is reset. Shine simply goes down if
something fails. This is stated in Settings rather than hidden.

---

## Project layout

```
ShineVPN.xcodeproj/
ShineVPN/                     app target
  ShineVPNApp.swift           @main
  RootView.swift              tabs, file importer, toast
  ConnectScreen.swift         status, power button, stats
  ServersScreen.swift         search, your servers, country list
  SettingsScreen.swift        rows, switches, about
  Components.swift            buttons, cards, rows, power button
  Glass.swift                 Liquid Glass + pre-26 fallback
  AppModel.swift              observable state
  ConfigStore.swift           import, validation, encoding fixes
  TunnelManager.swift         NETunnelProviderManager + live stats
  Countries.swift             246 countries, detection, flags
  AppGroup.swift              shared container id
  countries.json              shared with Windows and Android
ShineVPNTunnel/               extension target
  PacketTunnelProvider.swift  WireGuardAdapter lifecycle + stats
```
