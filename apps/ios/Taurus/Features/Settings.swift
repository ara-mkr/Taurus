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
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                Text("Settings").font(Typeface.display(34)).foregroundStyle(p.ink)
                accountSection
                macSection
                colours
                ringSection
                briefSection
                answersSection
                Text("Taurus for iPhone \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                    .font(Typeface.meta).foregroundStyle(p.ink2)
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 32)
        }
        .task { await readNotifications() }
        .confirmationDialog("Unpair this phone from your Mac?", isPresented: $confirmUnpair, titleVisibility: .visible) {
            Button("Unpair", role: .destructive) { model.unpair() }
        } message: {
            Text("The key is removed from this phone. Pair again from the Phone page on your Mac.")
        }
    }

    private var accountSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Account")
            VStack(alignment: .leading, spacing: 12) {
                if let account = model.account {
                    HStack(spacing: 14) {
                        AsyncImage(url: account.picture.flatMap(URL.init(string:))) { phase in
                            switch phase {
                            case .success(let image):
                                image.resizable().scaledToFill()
                            default:
                                Circle()
                                    .fill(p.wash)
                                    .overlay {
                                        Text(String((account.name ?? account.email).prefix(1)).uppercased())
                                            .font(Typeface.title)
                                            .foregroundStyle(p.ink)
                                    }
                            }
                        }
                        .frame(width: 44, height: 44)
                        .clipShape(Circle())

                        VStack(alignment: .leading, spacing: 2) {
                            if let name = account.name, !name.isEmpty {
                                Text(name).font(Typeface.body.weight(.semibold)).foregroundStyle(p.ink)
                            }
                            Text(account.email).font(Typeface.small).foregroundStyle(p.ink2)
                        }
                    }
                    Button("Sign out") { model.signOut() }.buttonStyle(.hard(.secondary))
                } else {
                    Text("Not signed in").font(Typeface.body).foregroundStyle(p.ink2)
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
                    .buttonStyle(.hard(.secondary))
                    .disabled(signingIn)
                    if let accountProblem {
                        Text(accountProblem).font(Typeface.meta).foregroundStyle(p.signal)
                    }
                }
            }
            .panel()
        }
    }

    private var macSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Your Mac", note: linkWord)
            VStack(alignment: .leading, spacing: 10) {
                Text(model.pairing?.displayAddress ?? "Not paired").font(.system(size: 17, weight: .semibold, design: .monospaced)).foregroundStyle(p.ink)
                Text(model.pairing?.isSecure == true ? "Encrypted. This phone trusts only your Mac’s own certificate." : "Plain http on your Wi-Fi. Turn on Let my phone connect on the Mac for encryption, then pair again.")
                    .font(Typeface.small).foregroundStyle(p.ink2)
                if let fingerprint = model.pairing?.fingerprint {
                    Text(fingerprint).font(.system(size: 13, design: .monospaced)).foregroundStyle(p.ink2).textSelection(.enabled)
                }
                if case .offline(let why) = model.link {
                    Text(why).font(Typeface.meta).foregroundStyle(p.signal)
                }
                Button("Unpair") { confirmUnpair = true }.buttonStyle(.hard(.secondary))
            }
            .panel()
        }
    }

    private var linkWord: String {
        switch model.link {
        case .online: return "Connected"
        case .offline: return "Can’t reach"
        default: return "Connecting"
        }
    }

    private var colours: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Colours", note: "Same as on the Mac")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                ForEach(Palette.all, id: \.id) { palette in
                    PaletteChoice(palette: palette, on: model.settings.palette == palette.id) {
                        model.settings.palette = palette.id
                    }
                }
            }
        }
    }

    private var ringSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "When Taurus calls", note: notificationWord)
            VStack(alignment: .leading, spacing: 14) {
                Text("A ring fills this screen while Taurus is open. In the background you get a time-sensitive notification, and, when iOS lets the app run, the iPhone’s own call screen. Your Mac still sends ntfy and places the Twilio call if you don’t answer.")
                    .font(Typeface.small).foregroundStyle(p.ink2)
                Toggle("Use the iPhone call screen", isOn: $model.settings.useCallScreen)
                    .font(Typeface.body).foregroundStyle(p.ink).tint(p.accent)
                if notifications == .denied {
                    Button("Turn on notifications in Settings") {
                        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                    }
                    .buttonStyle(.hard(.accent))
                } else if notifications == .notDetermined {
                    Button("Allow notifications") { Task { await Notifier.requestPermission(); await readNotifications() } }
                        .buttonStyle(.hard(.accent))
                }
                Button("Ring me now") {
                    Task { ringProblem = await model.testRing() }
                }
                .buttonStyle(.hard(.primary))
                .disabled(model.client == nil)
                Text("Sends the Mac’s test ring to every Taurus screen, this one included.").font(Typeface.meta).foregroundStyle(p.ink2)
                if let ringProblem { Text(ringProblem).font(Typeface.meta).foregroundStyle(p.signal) }
            }
            .panel()
        }
    }

    private var notificationWord: String {
        switch notifications {
        case .authorized, .provisional, .ephemeral: return "Notifications on"
        case .denied: return "Notifications off"
        default: return "Notifications not set"
        }
    }

    private var briefSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Morning brief")
            VStack(alignment: .leading, spacing: 14) {
                Toggle("Notify me with the brief", isOn: $model.settings.briefOn)
                    .font(Typeface.body).foregroundStyle(p.ink).tint(p.accent)
                if let hour = model.brief?.hour, let minute = model.brief?.minute {
                    Text("At \(String(format: "%d:%02d", hour, minute)), the time set on your Mac. Change it there, in Settings.")
                        .font(Typeface.small).foregroundStyle(p.ink2)
                } else {
                    DatePicker("At", selection: briefTime, displayedComponents: .hourAndMinute)
                        .font(Typeface.body).foregroundStyle(p.ink).tint(p.accent)
                        .disabled(!model.settings.briefOn)
                }
            }
            .panel()
            .onChange(of: model.settings) { _, _ in model.rescheduleBrief() }
        }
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

    private var answersSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Answers")
            VStack(alignment: .leading, spacing: 10) {
                Toggle("Speak every answer", isOn: $model.settings.speakEveryAnswer)
                    .font(Typeface.body).foregroundStyle(p.ink).tint(p.accent)
                Text("Answers to questions you asked out loud are always spoken. Taurus uses its own voice from your Mac when it’s loaded there, and the iPhone’s voice otherwise.")
                    .font(Typeface.small).foregroundStyle(p.ink2)
            }
            .panel()
        }
    }

    private func readNotifications() async {
        notifications = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }
}

private struct PaletteChoice: View {
    @Environment(\.palette) private var p
    let palette: Palette
    let on: Bool
    let pick: () -> Void

    var body: some View {
        Button(action: pick) {
            HStack(spacing: 10) {
                HStack(spacing: 0) {
                    Rectangle().fill(palette.bg)
                    Rectangle().fill(palette.accent)
                    Rectangle().fill(palette.spark)
                }
                .frame(width: 36, height: 18)
                .overlay(Rectangle().stroke(palette.border, lineWidth: 1))
                Text(palette.name).font(Typeface.small.weight(on ? .semibold : .regular)).foregroundStyle(on ? p.onAccent : p.ink)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 46)
            .background(on ? p.accent : p.surface)
            .overlay(Rectangle().stroke(on ? p.accent : p.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
