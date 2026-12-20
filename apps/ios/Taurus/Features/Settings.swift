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
            .navigationBarTitleDisplayMode(.large)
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
                Button(signingIn ? "Signing in…" : "Continue with Google") {
                    Task {
                        accountProblem = nil
                        signingIn = true
                        defer { signingIn = false }
                        do { try await model.signInWithGoogle() }
                        catch CloudError.cancelled { return }
                        catch { accountProblem = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
                    }
                }
                .foregroundStyle(p.accent)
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
                Text(model.pairing?.displayAddress ?? "Not paired")
                    .font(Typeface.mono)
                    .foregroundStyle(p.ink)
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
            Toggle("Use iPhone call screen", isOn: $model.settings.useCallScreen)
                .tint(p.accent)
                .onChange(of: model.settings.useCallScreen) { _, _ in Haptic.selection() }
                .listRowBackground(p.surface)

            if notifications == .denied {
                Button("Enable notifications in Settings") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
                .foregroundStyle(p.accent)
                .listRowBackground(p.surface)
            } else if notifications == .notDetermined {
                Button("Allow notifications") {
                    Task { await Notifier.requestPermission(); await readNotifications() }
                }
                .foregroundStyle(p.accent)
                .listRowBackground(p.surface)
            }

            Button("Ring me now") {
                Task { ringProblem = await model.testRing() }
            }
            .foregroundStyle(p.accent)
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
            HStack(spacing: 16) {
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
                }
                Spacer()
            }
            .padding(.vertical, 4)
            .listRowBackground(p.surface)
        }
    }

    private var briefSection: some View {
        Section("Morning brief") {
            Toggle("Notify me with the brief", isOn: $model.settings.briefOn)
                .tint(p.accent)
                .onChange(of: model.settings.briefOn) { _, _ in Haptic.selection() }
                .listRowBackground(p.surface)

            if let hour = model.brief?.hour, let minute = model.brief?.minute {
                HStack {
                    Text("Time").foregroundStyle(p.ink)
                    Spacer()
                    Text(String(format: "%d:%02d", hour, minute))
                        .font(Typeface.mono)
                        .foregroundStyle(p.ink2)
                }
                .listRowBackground(p.surface)
            } else {
                DatePicker("Time", selection: briefTime, displayedComponents: .hourAndMinute)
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
            Toggle("Speak every answer", isOn: $model.settings.speakEveryAnswer)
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
