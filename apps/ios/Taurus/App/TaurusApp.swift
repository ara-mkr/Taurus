import SwiftUI
import UserNotifications

@main
struct TaurusApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var model = AppModel.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environment(\.palette, model.palette)
                .preferredColorScheme(.dark)
                .onChange(of: phase) { _, now in model.scene(now) }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        Typeface.register()
        Notifier.setUp()
        UNUserNotificationCenter.current().delegate = self
        BackgroundRefresh.register()
        return true
    }

    // In the app, a ring shows its own full screen, so its banner would only repeat it.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        notification.request.content.categoryIdentifier == "ring" ? [] : [.banner, .list, .sound]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        if let id = info["ring"] as? String {
            switch response.actionIdentifier {
            case "ack": await AppModel.shared.answerRing(id: id, snooze: false)
            case "snooze", UNNotificationDismissActionIdentifier: await AppModel.shared.answerRing(id: id, snooze: true)
            default: await AppModel.shared.opened(ring: id)
            }
        } else if info["approval"] != nil {
            await MainActor.run { AppModel.shared.tab = .today }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        ZStack {
            p.bg.ignoresSafeArea()
            if model.pairing != nil {
                MainView()
            } else if model.session != nil || model.skippedAccount {
                PairView()
            } else {
                WelcomeView()
            }
        }
        .fullScreenCover(item: $model.ring) { ring in
            RingScreen(ring: ring)
                .environmentObject(model)
                .environment(\.palette, model.palette)
        }
        .onAppear { if model.pairing != nil { model.start() } }
    }
}

struct MainView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        VStack(spacing: 0) {
            if case .offline(let why) = model.link {
                StatusStrip(text: why)
            }
            Group {
                switch model.tab {
                case .today: TodayView()
                case .ask: AskView()
                case .camera: CameraView()
                case .health: HealthView()
                case .settings: SettingsView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            TabBar()
        }
        .background(p.bg.ignoresSafeArea())
        .alert("Taurus", isPresented: Binding(get: { model.notice != nil }, set: { if !$0 { model.notice = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.notice ?? "")
        }
    }
}

// Shown only while the Mac can't be reached: the one place the app talks about the connection unprompted.
struct StatusStrip: View {
    @Environment(\.palette) private var p
    let text: String
    var body: some View {
        Text(text)
            .font(Typeface.meta)
            .foregroundStyle(Color.black)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(p.signal)
    }
}

// Words, not icons (docs/11-design-rules.md): five square tabs, the one you're on filled with the palette's colour.
// The count of approvals waiting sits beside Today in red, the colour for "needs you now".
struct TabBar: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        HStack(spacing: 0) {
            ForEach(AppModel.Tab.allCases) { tab in
                let on = model.tab == tab
                Button {
                    model.tab = tab
                } label: {
                    HStack(spacing: 4) {
                        Text(tab.rawValue)
                        if tab == .today, !model.approvals.isEmpty {
                            Text("\(model.approvals.count)").foregroundStyle(on ? p.onAccent : p.signal)
                        }
                    }
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(on ? p.onAccent : p.ink2)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(on ? p.accent : Color.clear)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .background(p.surface.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(p.border).frame(height: 1) }
    }
}
