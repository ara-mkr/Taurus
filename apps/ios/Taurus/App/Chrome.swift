import SwiftUI

// The owner's face (Google picture) or initial, top right of every tab. Opens Settings.
struct AvatarButton: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        Button {
            Haptic.selection()
            model.showSettings = true
        } label: {
            ZStack {
                if let url = model.account?.picture.flatMap(URL.init(string:)) {
                    AsyncImage(url: url) { phase in
                        if case .success(let image) = phase { image.resizable().scaledToFill() } else { initial }
                    }
                } else {
                    initial
                }
            }
            .frame(width: 34, height: 34)
            .clipShape(Circle())
            .overlay(alignment: .bottomTrailing) {
                Circle()
                    .fill(model.link == .online ? Color(hex: 0x34C759) : p.ink2)
                    .frame(width: 9, height: 9)
                    .overlay(Circle().stroke(p.bg, lineWidth: 2))
                    .offset(x: 1, y: 1)
            }
            .frame(width: 44, height: 44)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Settings")
    }

    private var initial: some View {
        Circle()
            .fill(p.raised)
            .overlay {
                if let name = model.account?.name ?? model.account?.email, let first = name.first {
                    Text(String(first).uppercased())
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(p.ink)
                } else {
                    Image(systemName: "person.fill")
                        .font(Sym.font(14))
                        .foregroundStyle(p.ink2)
                }
            }
    }
}

// Screen header shared by the tabs: small mark, title in Mona Sans, avatar.
struct ScreenHeader<Trailing: View>: View {
    @Environment(\.palette) private var p
    let title: String
    var subtitle: String? = nil
    @ViewBuilder var trailing: Trailing

    var body: some View {
        VStack(spacing: 0) {
        OfflineSlot()
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                if let subtitle {
                    Text(subtitle)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.ink2)
                        .textCase(.uppercase)
                        .tracking(0.6)
                }
                Text(title)
                    .font(Typeface.display(30))
                    .foregroundStyle(p.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            Spacer(minLength: 8)
            trailing
            AvatarButton()
        }
        }
    }
}

extension ScreenHeader where Trailing == EmptyView {
    init(title: String, subtitle: String? = nil) {
        self.title = title
        self.subtitle = subtitle
        self.trailing = EmptyView()
    }
}


// Where the "can't reach your Mac" pop-out appears: at the top of each screen, in the layout, so it pushes the
// content down instead of covering it.
struct OfflineSlot: View {
    @EnvironmentObject private var model: AppModel

    private var show: Bool {
        if case .offline = model.link { return !model.offlineDismissed }
        return false
    }

    var body: some View {
        VStack(spacing: 0) {
            if show {
                OfflineToast()
                    .frame(maxWidth: .infinity)
                    .padding(.bottom, 10)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(Motion.spring, value: show)
    }
}
