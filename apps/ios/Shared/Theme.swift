import CoreText
import SwiftUI
import UIKit

// MARK: - Palette

struct Palette: Equatable {
    let id: String
    let name: String
    let accent: Color
    let onAccent: Color
    let spark: Color

    let bg = Color(hex: 0x0B0D10)
    let surface = Color(hex: 0x15181D)
    let raised = Color(hex: 0x1C2027)
    let ink = Color(hex: 0xF2F4F7)
    let ink2 = Color(hex: 0x9AA3AF)
    let hairline = Color.white.opacity(0.08)
    let signal = Color(hex: 0xFF5A4D)

    // Compatibility aliases
    var border: Color { hairline }
    var rule: Color { hairline }
    var wash: Color { Color.white.opacity(0.06) }

    static let slate = Palette(id: "slate", name: "Slate", accent: Color(hex: 0x7FC1EE), onAccent: Color(hex: 0x0B0D10), spark: Color(hex: 0xFF9A52))
    static let black = Palette(id: "black", name: "Mono", accent: Color(hex: 0xE5E7EB), onAccent: Color(hex: 0x0B0D10), spark: Color(hex: 0x9AA3AF))
    static let white = Palette(id: "white", name: "Ice", accent: Color(hex: 0xA5D8FF), onAccent: Color(hex: 0x0B0D10), spark: Color(hex: 0x7FC1EE))
    static let pinkBlue = Palette(id: "pinkblue", name: "Pink", accent: Color(hex: 0xF57EB6), onAccent: Color(hex: 0x140D14), spark: Color(hex: 0x7FC1EE))
    static let crimson = Palette(id: "crimson", name: "Crimson", accent: Color(hex: 0xFF6B81), onAccent: Color(hex: 0x16090C), spark: Color(hex: 0x7FC1EE))

    static let all: [Palette] = [.slate, .black, .white, .pinkBlue, .crimson]
    static func named(_ id: String) -> Palette { all.first { $0.id == id } ?? .slate }
}

enum RingColors {
    static let red = Color(hex: 0xC2341A)
    static let dim = Color(hex: 0x9C2812)
}

extension Color {
    init(hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }
}

private struct PaletteKey: EnvironmentKey { static let defaultValue = Palette.slate }
extension EnvironmentValues {
    var palette: Palette {
        get { self[PaletteKey.self] }
        set { self[PaletteKey.self] = newValue }
    }
}

// MARK: - Type

enum Typeface {
    private static var registered = false

    static func register() {
        guard !registered else { return }
        registered = true
        for bundle in [Bundle.main, Bundle(for: BundleToken.self)] {
            if let url = bundle.url(forResource: "MonaSansVF", withExtension: "ttf") {
                CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
                return
            }
        }
    }

    static func display(_ size: CGFloat = 32, weight: CGFloat = 700, width: CGFloat = 112) -> Font {
        register()
        let wght = NSNumber(value: 0x7767_6874) // 'wght'
        let wdth = NSNumber(value: 0x7764_7468) // 'wdth'
        let descriptor = UIFontDescriptor(fontAttributes: [
            .name: "MonaSansVF-Regular",
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [wght: weight, wdth: min(125, max(75, width))],
        ])
        let font = UIFont(descriptor: descriptor, size: size)
        if font.familyName.lowercased().contains("mona") { return Font(font as CTFont) }
        return .system(size: size, weight: .bold, design: .default)
    }

    static let body = Font.system(size: 17)
    static let small = Font.system(size: 15)
    static let meta = Font.system(size: 13)
    static let caption = Font.system(size: 13)
    static let lead = Font.system(size: 17)
    static let title = Font.system(size: 20, weight: .semibold)
    static let label = Font.system(size: 13, weight: .semibold)
    static let mono = Font.system(size: 13, weight: .medium, design: .monospaced)
}

private final class BundleToken {}

// MARK: - Motion & Haptics

enum Motion {
    static let spring = Animation.spring(response: 0.35, dampingFraction: 0.85)
}

enum Haptic {
    @MainActor static func selection() {
        UISelectionFeedbackGenerator().selectionChanged()
    }
    @MainActor static func success() {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }
}

// MARK: - Surfaces

struct Panel: ViewModifier {
    @Environment(\.palette) private var p
    var fill: Color?
    var padding: CGFloat = 16

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill ?? p.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(p.hairline, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
    }
}

extension View {
    func panel(fill: Color? = nil, padding: CGFloat = 16) -> some View {
        modifier(Panel(fill: fill, padding: padding))
    }

    func floatingShadow() -> some View {
        shadow(color: Color.black.opacity(0.25), radius: 20, x: 0, y: 8)
    }
}

struct SectionLabel: View {
    @Environment(\.palette) private var p
    let text: String
    var note: String? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(text)
                .font(Typeface.label)
                .foregroundStyle(p.ink2)
            Spacer()
            if let note {
                Text(note)
                    .font(Typeface.caption)
                    .foregroundStyle(p.ink2)
            }
        }
    }
}

// MARK: - Buttons & Fields

enum HardButtonKind { case primary, secondary, accent, danger }

struct HardButtonStyle: ButtonStyle {
    var kind: HardButtonKind = .secondary
    var height: CGFloat = 54

    func makeBody(configuration: Configuration) -> some View {
        HardButtonBody(configuration: configuration, kind: kind, height: height)
    }
}

private struct HardButtonBody: View {
    @Environment(\.palette) private var p
    @Environment(\.isEnabled) private var enabled
    let configuration: ButtonStyleConfiguration
    let kind: HardButtonKind
    let height: CGFloat

    var body: some View {
        let colours: (fill: Color, text: Color) = {
            switch kind {
            case .primary, .accent: return (p.accent, p.onAccent)
            case .secondary: return (p.raised, p.ink)
            case .danger: return (p.signal, .white)
            }
        }()
        let pressed = configuration.isPressed
        return configuration.label
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(colours.text)
            .frame(maxWidth: .infinity, minHeight: height)
            .padding(.horizontal, 16)
            .background(colours.fill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(kind == .secondary ? p.hairline : .clear, lineWidth: 1)
            )
            .scaleEffect(pressed ? 0.98 : 1)
            .opacity(enabled ? (pressed ? 0.85 : 1) : 0.4)
            .animation(Motion.spring, value: pressed)
    }
}

extension ButtonStyle where Self == HardButtonStyle {
    static func hard(_ kind: HardButtonKind = .secondary, height: CGFloat = 54) -> HardButtonStyle {
        HardButtonStyle(kind: kind, height: height)
    }
}

struct HardField: ViewModifier {
    @Environment(\.palette) private var p

    func body(content: Content) -> some View {
        content
            .font(Typeface.body)
            .foregroundStyle(p.ink)
            .tint(p.accent)
            .padding(.horizontal, 16)
            .frame(minHeight: 50)
            .background(p.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.hairline, lineWidth: 1))
    }
}

extension View {
    func hardField() -> some View { modifier(HardField()) }
}

// MARK: - Glass & icons

// Liquid Glass on iOS 26 and later; a dark material before that. Used for things that float over content:
// the composer, the connection pop-out, icon buttons in headers.
struct GlassSurface<S: Shape>: ViewModifier {
    @Environment(\.palette) private var p
    let shape: S
    var interactive = false

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        } else {
            content
                .background(.ultraThinMaterial, in: shape)
                .overlay(shape.stroke(p.hairline, lineWidth: 1))
        }
    }
}

extension View {
    func glass<S: Shape>(_ shape: S, interactive: Bool = false) -> some View {
        modifier(GlassSurface(shape: shape, interactive: interactive))
    }
}

// One weight and one size for every symbol in a control, so icons read as a single family.
enum Sym {
    static let weight: Font.Weight = .medium
    static func font(_ size: CGFloat = 17) -> Font { .system(size: size, weight: weight) }
}

// A round icon-only control: 40pt visible, 44pt to tap.
struct IconButton: View {
    @Environment(\.palette) private var p
    let symbol: String
    let label: String
    var tint: Color? = nil
    var filled = false
    let action: () -> Void

    var body: some View {
        Button {
            Haptic.selection()
            action()
        } label: {
            Image(systemName: symbol)
                .font(Sym.font(16))
                .foregroundStyle(filled ? p.onAccent : (tint ?? p.ink))
                .frame(width: 40, height: 40)
                .background(filled ? p.accent : Color.clear, in: Circle())
                .modifier(OptionalGlass(on: !filled))
                .frame(width: 44, height: 44)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

private struct OptionalGlass: ViewModifier {
    let on: Bool
    func body(content: Content) -> some View {
        if on { content.glass(Circle(), interactive: true) } else { content }
    }
}

// Fades scrolling content out under the status bar (tabs without a navigation bar get no edge effect).
struct StatusBarFade: ViewModifier {
    @Environment(\.palette) private var p
    func body(content: Content) -> some View {
        GeometryReader { geo in
            content.overlay(alignment: .top) {
                LinearGradient(colors: [p.bg, p.bg.opacity(0.9), p.bg.opacity(0)], startPoint: .top, endPoint: .bottom)
                    .frame(height: geo.safeAreaInsets.top + 12)
                    .offset(y: -geo.safeAreaInsets.top)
                    .allowsHitTesting(false)
            }
        }
    }
}

extension View {
    func statusBarFade() -> some View { modifier(StatusBarFade()) }
}

// A labelled section: small symbol plus a word, then content. No paragraph of explanation.
struct SectionHead: View {
    @Environment(\.palette) private var p
    let symbol: String
    let text: String
    var count: Int? = nil
    var tint: Color? = nil

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: symbol)
                .font(.system(size: 12, weight: .semibold))
            Text(text)
                .font(.system(size: 13, weight: .semibold))
            if let count {
                Text("\(count)")
                    .font(.system(size: 12, weight: .bold))
                    .monospacedDigit()
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background((tint ?? p.ink2).opacity(0.18), in: Capsule())
            }
            Spacer()
        }
        .foregroundStyle(tint ?? p.ink2)
        .padding(.leading, 4)
    }
}
