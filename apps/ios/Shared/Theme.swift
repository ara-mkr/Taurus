import SwiftUI
import CoreText
import UIKit

// Taurus's look on the iPhone, matching the desktop Deck (apps/web/src/styles/deck.css): hard square edges, a 1 pt ink
// border, a hard offset shadow with no blur, SF Pro for everything you read and press, and Mona Sans only for the big
// moments (the greeting, page titles, large readouts). Dark only on the phone (owner, December 19, 2026: "dark, calm").
// Red is reserved for "needs you now": the ring screen, errors, approvals waiting.

struct Palette: Equatable {
    let id: String
    let name: String
    let bg: Color
    let surface: Color
    let ink: Color
    let ink2: Color
    let border: Color
    let accent: Color
    let onAccent: Color
    let spark: Color
    let shadow: Color

    var rule: Color { ink.opacity(0.14) }
    var wash: Color { ink.opacity(0.06) }
    // Signal red, dark-mode value from tokens.css.
    var signal: Color { Color(hex: 0xFF6A4D) }

    // The five palettes from Settings → Personalize → Colours on the Mac, in their dark form.
    static let slate = Palette(id: "slate", name: "Slate", bg: Color(hex: 0x0B0D10), surface: Color(hex: 0x16191F), ink: Color(hex: 0xE8EEF5), ink2: Color(hex: 0xA3AFBF), border: Color(hex: 0x4A576C), accent: Color(hex: 0x7FC1EE), onAccent: Color(hex: 0x0F1C28), spark: Color(hex: 0xFF9A52), shadow: Color(hex: 0x05080C))
    static let black = Palette(id: "black", name: "Black", bg: Color(hex: 0x000000), surface: Color(hex: 0x111113), ink: Color(hex: 0xF2F2F3), ink2: Color(hex: 0xA3A3A8), border: Color(hex: 0x4A4A4F), accent: Color(hex: 0x3A3A3F), onAccent: Color(hex: 0xFFFFFF), spark: Color(hex: 0xF2F2F3), shadow: Color(hex: 0x2A2A2E))
    static let white = Palette(id: "white", name: "White", bg: Color(hex: 0x181A1E), surface: Color(hex: 0x202328), ink: Color(hex: 0xF5F7FA), ink2: Color(hex: 0xA9B1BC), border: Color(hex: 0x4A505A), accent: Color(hex: 0x3A404A), onAccent: Color(hex: 0xF5F7FA), spark: Color(hex: 0xA9B1BC), shadow: Color(hex: 0x0C0D10))
    static let pinkBlue = Palette(id: "pinkblue", name: "Pink and blue", bg: Color(hex: 0x141A22), surface: Color(hex: 0x1C2430), ink: Color(hex: 0xE8EEF5), ink2: Color(hex: 0xA3AFBF), border: Color(hex: 0x4A576C), accent: Color(hex: 0xF57EB6), onAccent: Color(hex: 0x1E1420), spark: Color(hex: 0x7FC1EE), shadow: Color(hex: 0x05080C))
    static let crimson = Palette(id: "crimson", name: "Crimson", bg: Color(hex: 0x170C10), surface: Color(hex: 0x22131A), ink: Color(hex: 0xFBEFF2), ink2: Color(hex: 0xD2A7B1), border: Color(hex: 0x6B2A38), accent: Color(hex: 0x7FC1EE), onAccent: Color(hex: 0x0F1C28), spark: Color(hex: 0xFF5A74), shadow: Color(hex: 0x050203))

    static let all: [Palette] = [.slate, .black, .white, .pinkBlue, .crimson]
    static func named(_ id: String) -> Palette { all.first { $0.id == id } ?? .slate }
}

// The ring screen's own colours (docs/10-phone-app.md): Taurus red, pulsing to the darker red.
enum RingColors {
    static let red = Color(hex: 0xC2341A)
    static let dim = Color(hex: 0x9C2812)
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: 1)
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

    // Mona Sans (GitHub, SIL OFL 1.1, Shared/Fonts/MonaSans-OFL-1.1.txt) ships as one variable font: width 75-125,
    // weight 200-900. Registered from the bundle at first use so the app and the Screen Time extension share it.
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

    // A display moment: Mona Sans, expanded (118%) and heavy (720), like `.display` in tokens.css.
    static func display(_ size: CGFloat, weight: CGFloat = 720, width: CGFloat = 118) -> Font {
        register()
        let wght = NSNumber(value: 0x7767_6874) // 'wght'
        let wdth = NSNumber(value: 0x7764_7468) // 'wdth'
        let descriptor = UIFontDescriptor(fontAttributes: [
            .name: "MonaSansVF-Regular",
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [wght: weight, wdth: min(125, max(75, width))],
        ])
        let font = UIFont(descriptor: descriptor, size: size)
        // If the font didn't load, UIKit hands back the system font: still a good wide headline.
        if font.familyName.lowercased().contains("mona") { return Font(font as CTFont) }
        return .system(size: size, weight: .heavy, design: .default).width(.expanded)
    }

    // SF Pro sizes from tokens.css: 13 is the floor, 15 is body.
    static let meta = Font.system(size: 13)
    static let small = Font.system(size: 14)
    static let body = Font.system(size: 15)
    static let lead = Font.system(size: 17)
    static let title = Font.system(size: 20, weight: .semibold)
    // Labels in the Deck's monospace.
    static let label = Font.system(size: 13, weight: .medium, design: .monospaced)
}

private final class BundleToken {}

// MARK: - Surfaces

// A Deck window: square, surface fill, 1 pt border, hard 3 pt offset shadow.
struct Panel: ViewModifier {
    @Environment(\.palette) private var p
    var fill: Color?
    var padding: CGFloat = 16
    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill ?? p.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(p.ink.opacity(0.08), lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
    }
}

extension View {
    func panel(fill: Color? = nil, padding: CGFloat = 16) -> some View { modifier(Panel(fill: fill, padding: padding)) }
}

// A label above a section, in the Deck's monospace, sentence case (no all-caps labels).
struct SectionLabel: View {
    @Environment(\.palette) private var p
    let text: String
    var note: String? = nil
    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(text).font(Typeface.label).foregroundStyle(p.ink)
            Spacer()
            if let note { Text(note).font(Typeface.meta).foregroundStyle(p.ink2) }
        }
    }
}

// MARK: - Buttons

enum HardButtonKind { case primary, secondary, accent, danger }

// Square buttons with the hard shadow; pressing pushes the button into its shadow in the same frame.
struct HardButtonStyle: ButtonStyle {
    var kind: HardButtonKind = .secondary
    var height: CGFloat = 48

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
            case .primary: return (p.accent, p.onAccent)
            case .secondary: return (p.surface, p.ink)
            case .accent: return (p.accent, p.onAccent)
            case .danger: return (p.signal, Color.black)
            }
        }()
        let pressed = configuration.isPressed
        return configuration.label
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(colours.text)
            .frame(maxWidth: .infinity, minHeight: max(height, 50))
            .padding(.horizontal, 14)
            .background(colours.fill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(kind == .secondary ? p.ink.opacity(0.1) : .clear, lineWidth: 1))
            .scaleEffect(pressed ? 0.97 : 1)
            .opacity(enabled ? (pressed ? 0.85 : 1) : 0.4)
            .animation(.spring(response: 0.3, dampingFraction: 0.8), value: pressed)
    }
}

extension ButtonStyle where Self == HardButtonStyle {
    static func hard(_ kind: HardButtonKind = .secondary, height: CGFloat = 48) -> HardButtonStyle { HardButtonStyle(kind: kind, height: height) }
}

// A square text field in the Deck's style.
struct HardField: ViewModifier {
    @Environment(\.palette) private var p
    func body(content: Content) -> some View {
        content
            .font(Typeface.lead)
            .foregroundStyle(p.ink)
            .tint(p.accent)
            .padding(.horizontal, 16)
            .frame(minHeight: 50)
            .background(p.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.ink.opacity(0.08), lineWidth: 1))
    }
}

extension View {
    func hardField() -> some View { modifier(HardField()) }
}
