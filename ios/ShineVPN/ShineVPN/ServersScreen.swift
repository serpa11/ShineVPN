import SwiftUI

/**
 The Servers screen: search first, then the configs you own, then the full
 country list.

 A country with one config selects it; with several it expands to show them;
 with none it offers to import, which is the whole point of the app, so the
 list is never a dead end.
 */
struct ServersScreen: View {
    @EnvironmentObject var vm: AppModel

    var onImport: () -> Void
    var goConnect: () -> Void

    @State private var expanded: Set<String> = []
    @FocusState private var searchFocused: Bool

    private var query: String { vm.query.trimmingCharacters(in: .whitespaces) }

    private var matchedConfigs: [ConfigStore.StoredConfig] {
        guard !query.isEmpty else { return vm.configs }
        return vm.configs.filter { config in
            let country = vm.country(for: config.country)?.name ?? ""
            let hay = "\(country) \(config.country ?? "") \(config.name) \(config.endpoint ?? "")"
                .lowercased()
            return hay.contains(normalized(query))
        }
    }

    private var matchedCountries: [Country] {
        guard !query.isEmpty else { return Countries.all }
        let q = normalized(query)
        return Countries.all.filter { normalized("\($0.name) \($0.code)").contains(q) }
    }

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(alignment: .leading, spacing: 0) {
                searchHeader

                if matchedConfigs.isEmpty && matchedCountries.isEmpty {
                    Text("Nothing matches \u{201C}\(vm.query)\u{201D}.")
                        .font(.shineBody())
                        .foregroundStyle(Color.shineMuted)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 60)
                } else {
                    if !matchedConfigs.isEmpty {
                        SectionHeader(title: "Your servers", trailing: "\(matchedConfigs.count)")
                            .padding(.top, 22)
                        ForEach(matchedConfigs) { config in configRow(config) }
                    }

                    if !matchedCountries.isEmpty {
                        SectionHeader(
                            title: query.isEmpty ? "All countries" : "Countries",
                            trailing: "\(matchedCountries.count)"
                        )
                        .padding(.top, 22)

                        ForEach(matchedCountries) { country in
                            countryRow(country)
                            if expanded.contains(country.code) {
                                ForEach(vm.configs(for: country.code)) { config in
                                    configRow(config, indented: true)
                                }
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .background(Color.shineBackground.ignoresSafeArea())
    }

    // MARK: - Header

    private var searchHeader: some View {
        HStack(spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Color.shineFaint)

                TextField("", text: Binding(
                    get: { vm.query },
                    set: { vm.query = $0 }
                ), prompt: Text("Search countries")
                    .foregroundStyle(Color.shineFaint))
                    .font(.shineLabel())
                    .foregroundStyle(Color.shineText)
                    .focused($searchFocused)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)

                if !vm.query.isEmpty {
                    Button {
                        vm.query = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 14))
                            .foregroundStyle(Color.shineFaint)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(Color.shineFill)
            .clipShape(Surface.shape(Glass.smallRadius))
            .overlay(Surface.shape(Glass.smallRadius).strokeBorder(Glass.stroke, lineWidth: 1))

            ShineButton(text: "Import", action: onImport)
                .frame(width: 108)
        }
        .padding(.top, 6)
    }

    // MARK: - Rows

    private func configRow(_ config: ConfigStore.StoredConfig, indented: Bool = false) -> some View {
        let live = vm.connected && vm.tunnel.activeConfigId == config.id
        let selected = vm.selectedId == config.id

        return ServerRow(
            flag: vm.country(for: config.country)?.flag ?? config.flagFallback,
            name: vm.country(for: config.country)?.name ?? config.name,
            sub: (config.endpoint ?? "No endpoint in this config") +
                (config.peers > 1 ? " \u{B7} \(config.peers) peers" : ""),
            badge: config.country ?? "",
            action: live ? "Connected" : selected ? "Selected" : "Connect",
            selected: selected || live,
            onClick: {
                vm.select(id: config.id)
                goConnect()
            }
        )
        .padding(.leading, indented ? 22 : 0)
        .padding(.bottom, 6)
    }

    private func countryRow(_ country: Country) -> some View {
        let owned = vm.configs(for: country.code)
        let selected = owned.contains { $0.id == vm.selectedId }
        let live = vm.connected && owned.contains { $0.id == vm.tunnel.activeConfigId }

        let sub: String
        if owned.isEmpty {
            sub = "No config imported"
        } else if owned.count == 1 {
            sub = owned[0].name
        } else {
            sub = "\(owned.count) configs"
        }

        let action: String
        if owned.isEmpty { action = "Import" }
        else if live { action = "Connected" }
        else if selected { action = "Selected" }
        else { action = "Connect" }

        return ServerRow(
            flag: country.flag,
            name: country.name,
            sub: sub,
            badge: country.code,
            meta: owned.count > 1 ? "\(owned.count)" : "",
            action: action,
            selected: selected && !owned.isEmpty,
            onClick: {
                if owned.isEmpty {
                    vm.toast = "No config for \(country.name) yet. Import a .conf to unlock it."
                } else if owned.count == 1 {
                    vm.select(id: owned[0].id)
                    goConnect()
                } else if expanded.contains(country.code) {
                    expanded.remove(country.code)
                } else {
                    expanded.insert(country.code)
                }
            }
        )
        .padding(.bottom, 6)
        .opacity(owned.isEmpty ? 0.62 : 1)
    }

    // MARK: - Helpers

    /// Same normalisation the desktop build uses, so typing "usa" or "u.s.a"
    /// both find the United States.
    private func normalized(_ s: String) -> String {
        let lowered = s.lowercased()
        let scalars = lowered.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }
        return String(String.UnicodeScalarView(scalars))
    }
}
