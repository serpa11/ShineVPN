# Shine VPN

A free VPN for **Windows**, **Android** and **iOS** that ships with **no servers
of its own**. You bring a WireGuard config, it becomes your server, and every
country in the list unlocks the moment you have a config for it.

Real WireGuard only. There is no simulated connection anywhere in this
codebase: nothing connects until a real config with real keys is imported, and
if it cannot connect it says so rather than pretending.

---

## No kill switch, on purpose

A correct kill switch has to rewrite the routing table so traffic cannot escape
the tunnel, then undo that on a clean shutdown. If the process dies in the
middle of the teardown, the routes stay blocked with nothing left to unblock
them, and the machine is offline until it is rebooted.

Shine simply goes down if something fails. This is stated in Settings rather
than buried, because "no kill switch" should be a decision you can see, not a
surprise you discover during an outage.

---

## Platforms

| | Windows | Android | iOS |
| --- | --- | --- | --- |
| UI | Electron | Jetpack Compose | SwiftUI |
| Tunnel | Drives the official WireGuard client | `com.wireguard.android:tunnel` | `NEPacketTunnelProvider` + `wireguard-apple` |
| Min version | Windows 10 | Android 12 (API 31) | iOS 17 |
| Status | Builds and runs | Builds (APK) | Source complete, needs Xcode |

All three read the same country list from
[`shine-vpn/shared/countries.json`](shine-vpn/shared/countries.json)
(246 countries and territories).

---

## Windows

Requires Node.js.

```powershell
cd shine-vpn/desktop
npm install
npm start          # run
npm run build      # NSIS installer into release/
```

`build/icon.ico` is committed, so a normal build needs nothing extra. `npm run
icon` regenerates it: the script draws the power glyph itself rather than
reading an image, because the repo has no bitmap asset to start from.

The app drives the official WireGuard client, so it has to be installed once.
It is free and open source; Settings shows where it found it and offers to
download it if missing.

**Config detection** accepts `.conf`, `.cfg`, `.ini`, `.txt` and extensionless
files, and decides by content rather than by extension, because providers name
things however they like. It also handles:

- **UTF-16LE, UTF-16BE and UTF-8-with-BOM files.** Notepad's "Unicode" option
  writes UTF-16LE, which decodes to NUL bytes as UTF-8, makes `[Interface]`
  never match, and gets the file rejected as garbage.
- **Ambiguous filenames.** `no-country.conf` must not be read as Norway, so
  filename tokens are matched against a deny list while comments and endpoint
  hosts still match normally.
- **Wrong key length.** Real WireGuard keys are 32 bytes, which base64-encodes
  to 43 characters plus one `=`. An earlier regex required exactly 42
  characters and rejected every real config at connect time.

## Android

```powershell
cd shine-vpn/android
powershell -ExecutionPolicy Bypass -File build-apk.ps1
#   -> app\build\outputs\apk\debug\app-debug.apk
```

`-Release` builds a release APK, `-Install` also installs it over `adb`.
The script locates the JDK, Gradle and Android SDK itself and takes
`-JavaHome` / `-Gradle` / `-Sdk` to override.

A release APK is signed with `android/shine-release.keystore`, whose path and
passwords are read from `android/keystore.properties`. Both files are
gitignored, so the key never enters history. Neither is required to build:
without them the release build falls back to the debug key instead of failing,
and a fresh clone still compiles.

- **minSdk 31**, i.e. Android 12 and up. Android 11 and below are not
  supported.
- Compose BOM `2026.06.01`, Material 3 with dynamic (Material You) dark colour
  and expressive shapes.
- No `material-icons-extended`: core icons only, which keeps the APK to about
  42 MB including WireGuard's native libraries.
- **No ICMP ping.** Android cannot send ICMP without root, so the server list
  has no latency column. Handshake time is measured for real after a
  connection is up rather than estimated.
- Tunnel names are capped at 15 characters by `Tunnel.NAME_MAX_LENGTH`, so
  long config names are truncated with a hash suffix.

## iOS

See [`ios/ShineVPN/README.md`](ios/ShineVPN/README.md).

Two targets: the app and a packet tunnel extension. Liquid Glass is real from
iOS 26 and falls back to a frosted material below that, with the same layout.

The one step that is not optional: `WireGuardKit` links `wireguard-go-bridge`
and **SwiftPM cannot build it**, so an External Build System target runs `make`
in the package checkout before the extension links. The project ships that
target already configured; you need Go installed. The iOS README has the exact
settings.

---

## Repository layout

```
shine-vpn/
  shared/          countries.json, shared by all three platforms
  desktop/         Windows (Electron)
  android/         Android (Kotlin + Compose)
ios/ShineVPN/      iOS (SwiftUI + packet tunnel extension)
```

| Path | What |
| --- | --- |
| `shine-vpn/shared/countries.json` | Canonical 246-country list |
| `shine-vpn/desktop/scripts/sync-shared.js` | Copies it to `desktop/src/shared/` |
| `shine-vpn/desktop/scripts/fetch-flags.js` | Downloads SVG flags for Windows (no flag-emoji font there) |

Android and iOS derive flag emoji from the ISO code, so they need no images.

## License

MIT.
