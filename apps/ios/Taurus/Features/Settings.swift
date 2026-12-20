import SwiftUI
import UserNotifications

struct SettingsView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @Environment(\.openURL) private var openURL
    @State private var notifications: UNAuthorizationStatus = .notDetermined
    @State private var ringProblem: String?
    @State private var accountProblem: String?
    @State private var signingIn = false
    @State private var confirmUnpair = false

    var body: some View {
        NavigationStack {
            List {
                accountSection
                macSection
                notificationsSection
                coloursSection
                briefSection
                voiceSection
                actionsSection
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(p.bg.ignoresSafeArea())
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { model.showSettings = false }
                        .fontWeight(.semibold)
                        .tint(p.accent)
                }
            }
            .toolbarColorScheme(.dark, for: .navigationBar)
            .task { await readNotifications() }
            .confirmationDialog("Unpair this phone from your Mac?", isPresented: $confirmUnpair, titleVisibility: .visible) {
                Button("Unpair", role: .destructive) { model.unpair() }
            }
        }
    }

    private var accountSection: some View {
        Section("Account") {
            if let account = model.account {
                HStack(spacing: 12) {
                    AsyncImage(url: account.picture.flatMap(URL.init(string:))) { phase in
                        switch phase {
                        case .success(let image):
                            image.resizable().scaledToFill()
                        default:
                            Circle()
                                .fill(p.raised)
                                .overlay {
                                    Text(String((account.name ?? account.email).prefix(1)).uppercased())
                                        .font(Typeface.small.weight(.semibold))
                                        .foregroundStyle(p.ink)
                                }
                        }
                    }
                    .frame(width: 40, height: 40)
                    .clipShape(Circle())

                    VStack(alignment: .leading, spacing: 2) {
                        if let name = account.name, !name.isEmpty {
                            Text(name).font(Typeface.body.weight(.semibold)).foregroundStyle(p.ink)
                        }
                        Text(account.email).font(Typeface.caption).foregroundStyle(p.ink2)
                    }
                }
                .listRowBackground(p.surface)
            } else {
                Button {
                    Task {
                        accountProblem = nil
                        signingIn = true
                        defer { signingIn = false }
                        do { try await model.signInWithGoogle() }
                        catch CloudError.cancelled { return }
                        catch { accountProblem = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
                    }
                } label: {
                    Label(signingIn ? "Signing in…" : "Continue with Google", systemImage: "person.crop.circle.badge.plus")
                        .labelStyle(Tile(color: p.accent))
                }
                .foregroundStyle(p.ink)
                .disabled(signingIn)
                .listRowBackground(p.surface)

                if let accountProblem {
                    Text(accountProblem)
                        .font(Typeface.caption)
                        .foregroundStyle(p.signal)
                        .listRowBackground(p.surface)
                }
            }
        }
    }

    private var macSection: some View {
        Section("Your Mac") {
            HStack {
                Label {
                    Text(model.pairing?.displayAddress ?? "Not paired")
                        .font(Typeface.mono)
                        .foregroundStyle(p.ink)
                        .lineLimit(1)
                } icon: {
                    Image(systemName: "desktopcomputer")
                }
                .labelStyle(Tile(color: Color(hex: 0x5E6AD2)))
                Spacer()
                HStack(spacing: 6) {
                    Circle()
                        .fill(linkColor)
                        .frame(width: 8, height: 8)
                    Text(linkWord)
                        .font(Typeface.caption)
                        .foregroundStyle(p.ink2)
                }
            }
            .listRowBackground(p.surface)

            if model.link != .online && model.pairing != nil {
                Button {
                    model.retry()
                } label: {
                    Label("Reconnect", systemImage: "arrow.clockwise").labelStyle(Tile(color: p.accent))
                }
                .foregroundStyle(p.ink)
                .listRowBackground(p.surface)
            }

            if let fingerprint = model.pairing?.fingerprint {
                Text(fingerprint)
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(p.ink2)
                    .textSelection(.enabled)
                    .listRowBackground(p.surface)
            }
        }
    }

    private var linkWord: String {
        switch model.link {
        case .online: return "Connected"
        case .offline: return "Can’t reach"
        default: return "Connecting"
        }
    }

    private var linkColor: Color {
        switch model.link {
        case .online: return Color(hex: 0x34C759)
        case .offline: return p.signal
        default: return p.ink2
        }
    }

    private var notificationsSection: some View {
        Section("Notifications") {
            Toggle(isOn: $model.settings.useCallScreen) {
                Label("Ring as a call", systemImage: "phone.fill").labelStyle(Tile(color: Color(hex: 0x34C759)))
            }
                .tint(p.accent)
                .onChange(of: model.settings.useCallScreen) { _, _ in Haptic.selection() }
                .listRowBackground(p.surface)

            if notifications == .denied {
                Button {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                } label: {
                    Label("Turn on notifications", systemImage: "bell.badge.fill").labelStyle(Tile(color: p.signal))
                }
                .foregroundStyle(p.ink)
                .listRowBackground(p.surface)
            } else if notifications == .notDetermined {
                Button {
                    Task { await Notifier.requestPermission(); await readNotifications() }
                } label: {
                    Label("Allow notifications", systemImage: "bell.badge.fill").labelStyle(Tile(color: p.signal))
                }
                .foregroundStyle(p.ink)
                .listRowBackground(p.surface)
            }

            Button {
                Task { ringProblem = await model.testRing() }
            } label: {
                Label("Test ring", systemImage: "bell.and.waves.left.and.right.fill").labelStyle(Tile(color: Color(hex: 0xFF9F0A)))
            }
            .foregroundStyle(p.ink)
            .disabled(model.client == nil)
            .listRowBackground(p.surface)

            if let ringProblem {
                Text(ringProblem)
                    .font(Typeface.caption)
                    .foregroundStyle(p.signal)
                    .listRowBackground(p.surface)
            }
        }
    }

    private var coloursSection: some View {
        Section("Colours") {
            HStack(spacing: 0) {
                ForEach(Palette.all, id: \.id) { palette in
                    let selected = model.settings.palette == palette.id
                    Button {
                        Haptic.selection()
                        model.settings.palette = palette.id
                    } label: {
                        Circle()
                            .fill(palette.accent)
                            .frame(width: 32, height: 32)
                            .overlay {
                                if selected {
                                    Circle()
                                        .stroke(Color.white, lineWidth: 2.5)
                                        .padding(-4)
                                }
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(palette.name)
                    .frame(maxWidth: .infinity)
                }
            }
            .padding(.vertical, 4)
            .listRowBackground(p.surface)
        }
    }

    private var briefSection: some View {
        Section("Brief") {
            Toggle(isOn: $model.settings.briefOn) {
                Label("Morning brief", systemImage: "sun.horizon.fill").labelStyle(Tile(color: Color(hex: 0xFF9F0A)))
            }
                .tint(p.accent)
                .onChange(of: model.settings.briefOn) { _, _ in Haptic.selection() }
                .listRowBackground(p.surface)

            if let hour = model.brief?.hour, let minute = model.brief?.minute {
                HStack {
                    Label("Time", systemImage: "clock.fill").labelStyle(Tile(color: p.ink2)).foregroundStyle(p.ink)
                    Spacer()
                    Text(String(format: "%d:%02d", hour, minute))
                        .font(Typeface.mono)
                        .foregroundStyle(p.ink2)
                }
                .listRowBackground(p.surface)
            } else {
                DatePicker(selection: briefTime, displayedComponents: .hourAndMinute) {
                    Label("Time", systemImage: "clock.fill").labelStyle(Tile(color: p.ink2))
                }
                    .tint(p.accent)
                    .disabled(!model.settings.briefOn)
                    .listRowBackground(p.surface)
            }
        }
        .onChange(of: model.settings) { _, _ in model.rescheduleBrief() }
    }

    private var briefTime: Binding<Date> {
        Binding {
            Calendar.current.date(bySettingHour: model.settings.briefHour, minute: model.settings.briefMinute, second: 0, of: Date()) ?? Date()
        } set: { date in
            let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
            model.settings.briefHour = parts.hour ?? 7
            model.settings.briefMinute = parts.minute ?? 30
        }
    }

    private var voiceSection: some View {
        Section("Voice") {
            Toggle(isOn: $model.settings.speakEveryAnswer) {
                Label("Speak answers", systemImage: "speaker.wave.2.fill").labelStyle(Tile(color: Color(hex: 0xBF5AF2)))
            }
                .tint(p.accent)
                .onChange(of: model.settings.speakEveryAnswer) { _, _ in Haptic.selection() }
                .listRowBackground(p.surface)
        }
    }

    private var actionsSection: some View {
        Section {
            if model.pairing != nil {
                Button("Unpair Mac", role: .destructive) {
                    confirmUnpair = true
                }
                .foregroundStyle(p.signal)
                .listRowBackground(p.surface)
            }
            if model.session != nil {
                Button("Sign out", role: .destructive) {
                    model.signOut()
                }
                .foregroundStyle(p.signal)
                .listRowBackground(p.surface)
            }
        }
    }

    private func readNotifications() async {
        notifications = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }
}

// iOS Settings-style row icon: a white symbol on a small rounded colour tile.
private struct Tile: LabelStyle {
    let color: Color
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 12) {
            configuration.icon
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 29, height: 29)
                .background(color, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            configuration.title
        }
    }
}
