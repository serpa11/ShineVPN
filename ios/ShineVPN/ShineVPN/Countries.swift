import Foundation

/// One entry from the shared 246-country list.
struct Country: Identifiable, Hashable {
    let code: String
    let name: String

    var id: String { code }

    /// Emoji flag from the ISO code. iOS renders regional indicator pairs
    /// correctly, which is why the Windows build uses SVGs instead.
    var flag: String {
        var out = String.UnicodeScalarView()
        for scalar in code.uppercased().unicodeScalars {
            guard (65...90).contains(scalar.value) else { continue }
            out.append(Unicode.Scalar(0x1F1E6 + scalar.value - 65)!)
        }
        return String(out)
    }
}

enum Countries {

    /// The full list, loaded once from the bundled `countries.json`.
    static let all: [Country] = {
        guard let url = Bundle.main.url(forResource: "countries", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = root["countries"] as? [[String: String]]
        else {
            assertionFailure("countries.json is missing or malformed")
            return []
        }
        return raw.compactMap { item in
            guard let code = item["code"], let name = item["name"] else { return nil }
            return Country(code: code, name: name)
        }
    }()

    private static let byCode: [String: Country] = Dictionary(
        uniqueKeysWithValues: all.map { ($0.code, $0) }
    )

    static func find(_ code: String?) -> Country? {
        guard let code, !code.isEmpty else { return nil }
        return byCode[code.uppercased()]
    }

    /// Two-letter ISO codes that are also everyday English words.
    ///
    /// Tokenising `no-country.conf` gives `["no", "country"]`, and a bare `no`
    /// would then match Norway, filing the config under the wrong country.
    /// These are skipped for *filenames* only; a `# Country: no` comment or a
    /// `no.wireguard.example` host label is deliberate and still wins.
    private static let ambiguousCodes: Set<String> = [
        "no", "in", "is", "it", "at", "be", "do", "so", "to", "my", "me", "re",
        "or", "an", "as", "by", "of", "we", "if", "on", "up", "go",
    ]

    private static func matches(_ pattern: String, in line: String) -> String? {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return nil }
        let range = NSRange(line.startIndex..., in: line)
        guard let match = re.firstMatch(in: line, range: range),
              match.range.location != NSNotFound,
              let capture = Range(match.range(at: 1), in: line)
        else { return nil }
        return String(line[capture])
    }

    /// Best-effort guess at which country a config belongs to: an explicit
    /// comment wins, then the filename, then the endpoint host. Returns nil
    /// when nothing matches so the UI can ask instead of guessing.
    static func detect(text: String, filename: String) -> String? {

        // 1. "# Country: Germany" / "; location = nl"
        for rawLine in text.split(separator: "\n", omittingEmptySubsequences: false) {
            let line = rawLine.trimmingCharacters(in: .whitespaces)
            guard line.hasPrefix("#") || line.hasPrefix(";") else { continue }
            let pattern = #"(?i)(?:#|;)\s*(?:country|location|region|server\s*location)\s*[:=]\s*(.+)$"#
            if let value = matches(pattern, in: line), let hit = lookup(value) ?? codeStrict(value) {
                return hit
            }
        }

        // 2. Filename: "de-01.conf", "Germany.conf", "us_east_1.conf"
        let base = (filename as NSString).deletingPathExtension
        let tokens = base.lowercased()
            .split { !$0.isNumber && !$0.isLetter }
            .map(String.init)

        for token in tokens where !ambiguousCodes.contains(token) {
            if let hit = codeStrict(token) { return hit }
        }
        for token in tokens { if let hit = lookup(token) { return hit } }
        if !tokens.isEmpty, let hit = lookup(tokens.joined()) { return hit }
        if tokens.count > 1, let hit = lookup("\(tokens[0]) \(tokens[1])") { return hit }

        // 3. Endpoint host: "de.wireguard.example.com". Host labels are
        //    deliberate, so they bypass the English-word filter.
        for host in endpointHosts(text) {
            for label in host.split(separator: ".").map(String.init) {
                if let hit = codeStrict(label) ?? lookup(label) { return hit }
            }
            let hostTokens = host.lowercased()
                .split { !$0.isNumber && !$0.isLetter }
                .map(String.init)
            if hostTokens.count > 1, let hit = lookup("\(hostTokens[0]) \(hostTokens[1])") { return hit }
            for token in hostTokens {
                if let hit = codeStrict(token) ?? lookup(token) { return hit }
            }
        }
        return nil
    }

    private static func codeStrict(_ value: String) -> String? {
        let v = value.trimmingCharacters(in: .whitespaces).uppercased()
        return byCode[v] != nil ? v : nil
    }

    /// Matches a full country name ("united kingdom" -> GB) or a close fragment.
    private static func lookup(_ value: String) -> String? {
        let v = value.trimmingCharacters(in: .whitespaces).lowercased()
        guard !v.isEmpty else { return nil }
        if let exact = all.first(where: { $0.name.lowercased() == v }) { return exact.code }
        return all.first(where: {
            let n = $0.name.lowercased()
            return n.contains(v) || v.contains(n)
        })?.code
    }

    /// Every `Endpoint = host:port`, host only.
    static func endpointHosts(_ text: String) -> [String] {
        text.split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { $0.lowercased().hasPrefix("endpoint") }
            .compactMap { line -> String? in
                guard let range = line.range(of: "=", options: .caseInsensitive) else { return nil }
                var host = String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces)
                if host.hasPrefix("[") {
                    // [2001:db8::1]:51820
                    host = String(host.drop(while: { $0 != "]" }).dropFirst())
                } else {
                    host = String(host.split(separator: ":").first ?? Substring(host))
                }
                return host.isEmpty ? nil : host
            }
    }

    /// First endpoint host, used for display.
    static func firstEndpoint(_ text: String) -> String? {
        endpointHosts(text).first
    }
}
