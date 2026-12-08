import SwiftUI

/**
 Liquid Glass, with a graceful fallback.

 Everything in this file is guarded with `#available(iOS 26.0, *)`, so the
 same code compiles and runs on iOS 17 through 25 using a frosted material
 that reads the same, and picks up the real glass the moment it is available.

 iOS 26 renamed what used to be "materials" into layered glass with real
 refraction; the shapes below are what give the interface its depth.
 */
enum Glass {

    /// Panel corner radius. Kept consistent so every surface lines up.
    static let panelRadius: CGFloat = 24
    static let smallRadius: CGFloat = 14
    static let pillRadius: CGFloat = 999

    /// Hairline that sits on top of glass, matching `border-white/10`.
    static let stroke = Color.white.opacity(0.12)

    static var isAvailable: Bool {
        if #available(iOS 26.0, *) { return true }
        return false
    }
}

extension Shape {
    /// The continuous-corner shape everything uses, so corners never look
    /// clipped at large radii.
    static func panel(_ radius: CGFloat = Glass.panelRadius) -> RoundedRectangle {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
    }
}

extension View {

    /**
     A floating glass panel.

     On iOS 26 this is real Liquid Glass: the surface refracts what is behind
     it and picks up a specular highlight along its edge. Below that it is a
     frosted material with the same hairline, so the layout never changes.
     */
    @ViewBuilder
    func glassPanel(radius: CGFloat = Glass.panelRadius, interactive: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        if #available(iOS 26.0, *) {
            self.glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        } else {
            self
                .background(.ultraThinMaterial, in: shape)
                .overlay(shape.strokeBorder(Glass.stroke, lineWidth: 1))
        }
    }

    /**
     The backdrop behind a screen: near-black with a soft wash, so the glass
     panels have something to refract.
     */
    @ViewBuilder
    func glassBackdrop() -> some View {
        if #available(iOS 26.0, *) {
            self.background {
                ZStack {
                    Color.black
                    LinearGradient(
                        colors: [.white.opacity(0.06), .clear, .white.opacity(0.03)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                }
                .glassBackgroundEffect()
            }
        } else {
            self.background {
                ZStack {
                    Color.black
                    LinearGradient(
                        colors: [.white.opacity(0.06), .clear, .white.opacity(0.03)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                }
            }
        }
    }

    /**
     Groups neighbouring glass surfaces so they merge into one continuous
     sheet instead of stacking, which is what makes the effect read as glass
     rather than as translucent rectangles.
     */
    @ViewBuilder
    func glassGroup() -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffectContainer { self }
        } else {
            self
        }
    }

    /// Emphasised glass: the surface you are meant to touch right now.
    @ViewBuilder
    func glassInteractive(radius: CGFloat = Glass.panelRadius) -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular.interactive(), in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        } else {
            self.glassPanel(radius: radius, interactive: true)
        }
    }
}

// MARK: - Typography

extension Font {
    /// Tightened display type, matching the desktop build's `-0.01em`.
    static func shineTitle() -> Font { .system(size: 30, weight: .semibold, design: .default) }
    static func shineHeadline() -> Font { .system(size: 22, weight: .semibold) }
    static func shineBody() -> Font { .system(size: 15, weight: .regular) }
    static func shineCaption() -> Font { .system(size: 12.5, weight: .regular) }
    static func shineLabel() -> Font { .system(size: 14, weight: .medium) }
}

// MARK: - Colour

extension Color {
    /// Pure black page, same as the Windows build.
    static let shineBackground = Color.black
    static let shineText = Color.white
    static let shineMuted = Color.white.opacity(0.62)
    static let shineFaint = Color.white.opacity(0.42)
    static let shineLine = Color.white.opacity(0.10)
    static let shineFill = Color.white.opacity(0.05)
}
