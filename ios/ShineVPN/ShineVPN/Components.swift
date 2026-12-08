import SwiftUI

/**
 Geometry shared by every surface.

 Named rather than written out at each call site so a panel, its clip and its
 hairline can never drift apart, which is what makes stacked cards read as one
 sheet instead of a pile of rectangles.
 */
enum Surface {
    static func shape(_ radius: CGFloat = Glass.panelRadius) -> RoundedRectangle {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
    }

    static func pill() -> Capsule { Capsule(style: .continuous) }
}

// MARK: - Status pill

/// The one-line phase readout above the power button.
struct StatusPill: View {
    let text: String
    let active: Bool

    var body: some View {
        Text(text)
            .font(.shineLabel())
            .foregroundStyle(active ? Color.black : Color.shineMuted)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(active ? Color.white : Color.shineFill, in: Surface.pill())
            .overlay {
                if !active {
                    Surface.pill().strokeBorder(Glass.stroke, lineWidth: 1)
                }
            }
            .animation(.spring(response: 0.3, dampingFraction: 0.68), value: active)
    }
}

// MARK: - Buttons

/**
 The one button style used everywhere.

 A press compresses the surface slightly and springs back past its resting
 point, which is the same feel as the desktop build's hover scale but under a
 thumb rather than a cursor.
 */
struct ShineButton: View {
    let text: String
    var primary: Bool = true
    var enabled: Bool = true
    let action: () -> Void

    @State private var pressed = false

    var body: some View {
        Button(action: action) {
            Text(text)
                .font(.shineLabel())
                .foregroundStyle(primary ? Color.black : Color.shineText)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 13)
                .background(primary ? Color.white : Color.shineFill, in: Surface.shape(Glass.smallRadius))
                .overlay {
                    if !primary {
                        Surface.shape(Glass.smallRadius)
                            .strokeBorder(Glass.stroke, lineWidth: 1)
                    }
                }
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
        .scaleEffect(pressed ? 0.965 : 1)
        .animation(.spring(response: 0.26, dampingFraction: 0.55), value: pressed)
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in pressed = true }
                .onEnded { _ in pressed = false }
        )
    }
}

/// A compact, non-primary action for rows and empty states.
struct GhostButton: View {
    let text: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(text)
                .font(.shineLabel())
                .foregroundStyle(Color.shineText)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(Color.shineFill, in: Surface.shape(Glass.smallRadius))
                .overlay(
                    Surface.shape(Glass.smallRadius).strokeBorder(Glass.stroke, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Cards

/// A tappable or static glass panel. Tapping gives the same scale feedback as
/// the buttons so the whole interface answers a touch the same way.
struct ShineCard<Content: View>: View {
    var onClick: (() -> Void)?
    private let content: Content

    init(onClick: (() -> Void)? = nil, @ViewBuilder content: () -> Content) {
        self.onClick = onClick
        self.content = content()
    }

    @State private var pressed = false

    var body: some View {
        let surface = content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color.shineFill)
            .clipShape(Surface.shape())
            .overlay(Surface.shape().strokeBorder(Glass.stroke, lineWidth: 1))

        Group {
            if let onClick {
                Button(action: onClick) { surface }
                    .buttonStyle(.plain)
            } else {
                surface
            }
        }
        .scaleEffect(pressed ? 0.985 : 1)
        .animation(.spring(response: 0.26, dampingFraction: 0.6), value: pressed)
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in pressed = onClick != nil }
                .onEnded { _ in pressed = false }
        )
    }
}

/// Small grey section label above a run of rows.
struct SectionHeader: View {
    let title: String
    var trailing: String = ""

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(.shineLabel())
                .foregroundStyle(Color.shineMuted)
            Spacer(minLength: 12)
            if !trailing.isEmpty {
                Text(trailing)
                    .font(.shineCaption())
                    .foregroundStyle(Color.shineFaint)
            }
        }
        .padding(.horizontal, 4)
        .padding(.bottom, 8)
    }
}

// MARK: - Server rows

struct ServerRow: View {
    let flag: String
    let name: String
    let sub: String
    var badge: String = ""
    var meta: String = ""
    var action: String = ""
    var selected: Bool = false
    var onClick: () -> Void = {}

    var body: some View {
        Button(action: onClick) {
            HStack(spacing: 12) {
                Text(flag)
                    .font(.system(size: 22))
                    .frame(width: 30, height: 30)

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(name)
                            .font(.shineLabel())
                            .foregroundStyle(Color.shineText)
                            .lineLimit(1)
                        if !badge.isEmpty {
                            Text(badge)
                                .font(.shineCaption())
                                .foregroundStyle(Color.shineFaint)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.shineFill, in: Surface.pill())
                        }
                    }
                    if !sub.isEmpty {
                        Text(sub)
                            .font(.shineCaption())
                            .foregroundStyle(Color.shineFaint)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                }

                Spacer(minLength: 8)

                if !meta.isEmpty {
                    Text(meta)
                        .font(.shineCaption())
                        .foregroundStyle(Color.shineFaint)
                }

                if !action.isEmpty {
                    Text(action)
                        .font(.shineCaption())
                        .foregroundStyle(selected ? Color.shineText : Color.shineMuted)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(
                            selected ? Color.white.opacity(0.14) : Color.shineFill,
                            in: Surface.pill()
                        )
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Empty state

struct EmptyState: View {
    let title: String
    let message: String
    var actionText: String?
    var onAction: (() -> Void)?

    var body: some View {
        VStack(spacing: 10) {
            Text(title)
                .font(.shineHeadline())
                .foregroundStyle(Color.shineText)
            Text(message)
                .font(.shineBody())
                .foregroundStyle(Color.shineMuted)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let actionText, let onAction {
                ShineButton(text: actionText, action: onAction)
                    .frame(maxWidth: 260)
                    .padding(.top, 8)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
        .padding(.horizontal, 8)
    }
}

// MARK: - Power button

/// The centre of the Connect screen. Scales and tints with the tunnel state
/// and springs past its resting point on release.
struct PowerButton: View {
    let connected: Bool
    let busy: Bool
    let enabled: Bool
    let onClick: () -> Void

    @State private var pressed = false
    @State private var spin = false

    private var background: Color {
        if !enabled { return .shineFill }
        if connected { return .white }
        return .white.opacity(0.14)
    }

    private var foreground: Color {
        if !enabled { return .shineFaint }
        if connected { return .black }
        return .white
    }

    var body: some View {
        Button(action: onClick) {
            ZStack {
                Circle()
                    .fill(background)
                    .overlay(Circle().strokeBorder(Glass.stroke, lineWidth: 1))

                if busy {
                    Circle()
                        .trim(from: 0, to: 0.28)
                        .stroke(Color.white.opacity(0.85), style: StrokeStyle(lineWidth: 2.4, lineCap: .round))
                        .frame(width: 30, height: 30)
                        .rotationEffect(.degrees(spin ? 360 : 0))
                } else {
                    Image(systemName: "power")
                        .font(.system(size: 34, weight: .regular))
                        .foregroundStyle(foreground)
                }
            }
            .frame(width: 132, height: 132)
        }
        .buttonStyle(.plain)
        .disabled(!enabled || busy)
        .opacity(enabled ? 1 : 0.55)
        .scaleEffect(pressed ? 0.93 : 1)
        .animation(.spring(response: 0.28, dampingFraction: 0.5), value: pressed)
        .animation(.easeInOut(duration: 0.9).repeatForever(autoreverses: false), value: spin)
        .onAppear { spin = true }
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in pressed = true }
                .onEnded { _ in pressed = false }
        )
        .accessibilityLabel(busy ? "Working" : (connected ? "Disconnect" : "Connect"))
    }
}

// MARK: - Entrance

/**
 Fade-and-pop used when a list first appears.

 Property-based rather than a conditional transition so it works the same way
 whether the view is entering or leaving, and never pops the layout.
 */
struct PopIn<Content: View>: View {
    let visible: Bool
    private let content: Content

    init(visible: Bool, @ViewBuilder content: () -> Content) {
        self.visible = visible
        self.content = content()
    }

    var body: some View {
        content
            .opacity(visible ? 1 : 0)
            .scaleEffect(visible ? 1 : 0.94, anchor: .top)
            .animation(.spring(response: 0.34, dampingFraction: 0.62), value: visible)
    }
}

// MARK: - Toast

/// Transient confirmation, same voice as the desktop build.
struct Toast: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.shineLabel())
            .foregroundStyle(Color.shineText)
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .background(.ultraThinMaterial, in: Surface.pill())
            .overlay(Surface.pill().strokeBorder(Glass.stroke, lineWidth: 1))
            .shadow(color: .black.opacity(0.5), radius: 18, y: 8)
    }
}

// MARK: - Helpers

func formatDuration(_ totalSeconds: Int) -> String {
    guard totalSeconds >= 0 else { return "0:00" }
    let h = totalSeconds / 3600
    let m = (totalSeconds % 3600) / 60
    let s = totalSeconds % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
}

/// Byte counts with the smallest unit that keeps three significant figures.
func formatBytes(_ n: Int64) -> String {
    let b = Double(n)
    switch b {
    case ..<1024:
        return "\(Int(b)) B/s"
    case ..<1_048_576:
        return String(format: "%.1f KB/s", b / 1024)
    case ..<1_073_741_824:
        return String(format: "%.1f MB/s", b / 1_048_576)
    default:
        return String(format: "%.2f GB/s", b / 1_073_741_824)
    }
}

extension ConfigStore.StoredConfig {
    /// Shown when a config has no country attached: just the file's first
    /// letter, so the row never renders an empty square.
    var flagFallback: String {
        String(name.prefix(1)).uppercased()
    }
}
