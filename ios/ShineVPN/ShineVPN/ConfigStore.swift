import Foundation

/// Local, offline store for WireGuard configs.
///
///   <app group>/configs/*.conf   your configs, copied in on import
///   <app group>/index.json       which country each config belongs to
///
/// The app group is what lets the packet tunnel extension read the same files;
/// without it the extension would have no config to bring up. Nothing leaves
/// the device either way.
final class ConfigStore {

    struct StoredConfig: Identifiable, Hashable {
        let id: String
        let name: String
        let fileName: String
        let country: String?
        let endpoint: String?
        let peers: Int
        let importedAt: Date
    }

    struct Outcome {
        let ok: Bool
        let config: StoredConfig?
        let error: String?
        let duplicate: Bool

        init(ok: Bool, config: StoredConfig? = nil, error: String? = nil, duplicate: Bool = false) {
            self.ok = ok
            self.config = config
            self.error = error
            self.duplicate = duplicate
        }
    }

    /// Must match the App Group registered on both targets, and be changed to
    /// one you own in Signing & Capabilities.
    static let appGroup = AppGroup.identifier

    static let shared = ConfigStore()

    private let root: URL
    private let configsDir: URL
    private let indexURL: URL

    init() {
        let fm = FileManager.default
        let base = fm.containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup)
            ?? fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.temporaryDirectory
        root = base.appendingPathComponent("ShineVPN", isDirectory: true)
        configsDir = root.appendingPathComponent("configs", isDirectory: true)
        indexURL = root.appendingPathComponent("index.json")
        try? fm.createDirectory(at: configsDir, withIntermediateDirectories: true)
    }

    /// Where configs live, shown in Settings so the path is never a mystery.
    var folderPath: String { configsDir.path }

    // ------------------------------------------------------------------ index

    private func loadIndex() -> [String: [String: Any]] {
        guard let data = try? Data(contentsOf: indexURL),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: [String: Any]]
        else { return [:] }
        return obj
    }

    private func saveIndex(_ index: [String: [String: Any]]) {
        guard let data = try? JSONSerialization.data(withJSONObject: index, options: [.sortedKeys]) else { return }
        try? data.write(to: indexURL, options: .atomic)
    }

    // ------------------------------------------------------------------ names

    /// Filesystem-safe and stable, so the same file always maps to the same id.
    private func sanitize(_ raw: String) -> String {
        var base = (raw as NSString).deletingPathExtension
        base = base.replacingOccurrences(of: #"[^A-Za-z0-9_=+.-]"#, with: "_")
        while base.contains("__") { base = base.replacingOccurrences(of: "__", with: "_") }
        if base.isEmpty { base = "shine" }
        if base.count <= 48 { return base }
        let hash = String(base.hashValue.magnitude, radix: 16).prefix(6)
        return String(base.prefix(48 - hash.count - 1)) + "-" + hash
    }

    // ------------------------------------------------------------------ read

    private func text(of file: String) -> String? {
        let url = configsDir.appendingPathComponent(file)
        guard let data = try? Data(contentsOf: url) else { return nil }
        return Self.decode(data)
    }

    /// Decode raw config bytes however the file was saved.
    ///
    /// Notepad's "Unicode" option writes UTF-16LE and some providers add a
    /// UTF-8 BOM; decoding either as plain UTF-8 produces NUL bytes, the
    /// section headers never match, and the file is rejected as garbage.
    static func decode(_ data: Data) -> String {
        guard data.count >= 2 else { return String(decoding: data, as: UTF8.self) }

        if data[0] == 0xFF, data[1] == 0xFE {
            return String(data: data.dropFirst(2), encoding: .utf16LittleEndian) ?? ""
        }
        if data[0] == 0xFE, data[1] == 0xFF {
            return String(data: data.dropFirst(2), encoding: .utf16BigEndian) ?? ""
        }
        if data[0] == 0xEF, data[1] == 0xBB, data[2] == 0xBF {
            return String(data: data.dropFirst(3), encoding: .utf8) ?? ""
        }

        // No BOM: UTF-16 still shows a NUL in every other byte, so sample first.
        let sample = min(data.count, 512)
        var nulEven = 0, nulOdd = 0
        for i in 0..<sample where data[i] == 0 {
            if i % 2 == 0 { nulEven += 1 } else { nulOdd += 1 }
        }
        let pairs = sample / 2
        if pairs > 0, (nulOdd * 10 / pairs > 4 || nulEven * 10 / pairs > 4) {
            let littleEndian = nulOdd >= nulEven
            let usable = sample % 2 == 0 ? sample : sample - 1
            var out = Data(capacity: usable)
            var i = 0
            while i < usable {
                let a = data[littleEndian ? i : i + 1]
                let b = data[littleEndian ? i + 1 : i]
                out.append(a)
                out.append(b)
                i += 2
            }
            return String(data: out, encoding: .utf16LittleEndian) ?? ""
        }

        return String(decoding: data, as: UTF8.self)
    }

    // ----------------------------------------------------------------- list

    private func configFiles() -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: configsDir.path)) ?? []
        return names.filter { $0.lowercased().hasSuffix(".conf") }.sorted { $0.lowercased() < $1.lowercased() }
    }

    private func describe(_ fileName: String, index: [String: [String: Any]]) -> StoredConfig? {
        let id = sanitize(fileName)
        guard let text = text(of: fileName) else { return nil }
        let binding = index[id]
        let detected = Countries.detect(text: text, filename: fileName)
        let bound = binding?["country"] as? String
        let peers = text.split(separator: "\n", omittingEmptySubsequences: false)
            .filter { $0.trimmingCharacters(in: .whitespaces).lowercased() == "[peer]" }
            .count
        let imported = (binding?["importedAt"] as? TimeInterval).map(Date.init(timeIntervalSince1970:))

        return StoredConfig(
            id: id,
            name: (fileName as NSString).deletingPathExtension,
            fileName: fileName,
            country: (bound?.isEmpty == false ? bound : detected),
            endpoint: Countries.firstEndpoint(text),
            peers: peers,
            importedAt: imported ?? (try? FileManager.default
                .attributesOfItem(atPath: configsDir.appendingPathComponent(fileName).path)[.modificationDate] as? Date)
                ?? Date(),
        )
    }

    func list() -> [StoredConfig] {
        let index = loadIndex()
        return configFiles().compactMap { describe($0, index: index) }
    }

    func textFor(id: String) -> String? {
        guard let file = configFiles().first(where: { sanitize($0) == id }) else { return nil }
        return text(of: file)
    }

    func pathFor(id: String) -> String? {
        guard let file = configFiles().first(where: { sanitize($0) == id }) else { return nil }
        return configsDir.appendingPathComponent(file).path
    }

    // --------------------------------------------------------------- import

    /// Pull a picked file into local storage, rejecting anything that is not a
    /// WireGuard config. The extension is only a hint; the content decides.
    func `import`(at url: URL, suggestedName: String?) -> Outcome {
        let accessing = url.startAccessingSecurityScopedResource()
        defer { if accessing { url.stopAccessingSecurityScopedResource() } }

        guard let data = try? Data(contentsOf: url) else {
            return Outcome(ok: false, error: "Could not read that file.")
        }
        let text = Self.decode(data)

        guard text.range(of: #"\[Interface\]"#, options: .caseInsensitive) != nil else {
            return Outcome(ok: false, error: "No [Interface] section, so this is not a WireGuard config.")
        }
        guard text.range(of: #"\[Peer\]"#, options: .caseInsensitive) != nil else {
            return Outcome(ok: false, error: "No [Peer] section, so this is not a WireGuard config.")
        }

        var name = suggestedName
            ?? url.lastPathComponent
            ?? "config.conf"
        if !(name as NSString).pathExtension.lowercased().hasSuffix("conf") {
            name += ".conf"
        }

        // Never overwrite an existing config silently.
        var target = configsDir.appendingPathComponent(name)
        let existing = (try? Data(contentsOf: target)).map { Self.decode($0) }
        if let existing, existing != text {
            let stem = (name as NSString).deletingPathExtension
            var n = 2
            while FileManager.default.fileExists(atPath: configsDir.appendingPathComponent("\(stem)-\(n).conf").path) {
                n += 1
            }
            name = "\(stem)-\(n).conf"
            target = configsDir.appendingPathComponent(name)
        } else if existing != nil {
            let index = loadIndex()
            if let config = describe(name, index: index) {
                return Outcome(ok: true, config: config, duplicate: true)
            }
        }

        do {
            try data.write(to: target, options: .atomic)
        } catch {
            return Outcome(ok: false, error: "Could not save that file.")
        }

        let index = loadIndex()
        let id = sanitize(name)
        if index[id] == nil {
            index[id] = [
                "importedAt": Date().timeIntervalSince1970,
                "country": Countries.detect(text: text, filename: name) ?? "",
            ]
            saveIndex(index)
        }

        let fresh = loadIndex()
        return Outcome(ok: true, config: describe(name, index: fresh))
    }

    // --------------------------------------------------------------- manage

    func remove(id: String) {
        guard let file = configFiles().first(where: { sanitize($0) == id }) else { return }
        try? FileManager.default.removeItem(at: configsDir.appendingPathComponent(file))
        var index = loadIndex()
        index.removeValue(forKey: id)
        saveIndex(index)
    }

    func setCountry(id: String, code: String?) {
        var index = loadIndex()
        var entry = index[id] ?? ["importedAt": Date().timeIntervalSince1970]
        if let code, !code.isEmpty {
            entry["country"] = code
        } else {
            entry.removeValue(forKey: "country")
        }
        index[id] = entry
        saveIndex(index)
    }
}
