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
        // Stop on the Dynamic Island or the Lock Screen runs here, in the app.
        WorkStop.handler = { await LiveWork.shared.stop() }
        return true
    }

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
        TabView(selection: $model.tab) {
            TodayView()
                .tabItem { Label("Today", systemImage: "sun.max") }
                .badge(model.approvals.count)
                .tag(AppModel.Tab.today)

            AskView()
                .tabItem { Label("Ask", systemImage: "bubble.left.and.text.bubble.right") }
                .tag(AppModel.Tab.ask)

            CameraView()
                .tabItem { Label("Camera", systemImage: "camera") }
                .tag(AppModel.Tab.camera)

            HealthView()
                .tabItem { Label("Health", systemImage: "heart") }
                .tag(AppModel.Tab.health)

            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(AppModel.Tab.settings)
        }
        .tint(p.accent)
        .onChange(of: model.tab) { _, _ in Haptic.selection() }
        .safeAreaInset(edge: .top, spacing: 0) {
            if case .offline(let why) = model.link {
                StatusStrip(text: why)
            } else {
                WorkingStrip()
            }
        }
        .alert("Taurus", isPresented: Binding(get: { model.notice != nil }, set: { if !$0 { model.notice = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.notice ?? "")
        }
    }
}

struct StatusStrip: View {
    @Environment(\.palette) private var p
    let text: String

    var body: some View {
        Text(text)
            .font(Typeface.caption.weight(.medium))
            .foregroundStyle(.white)
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 8)
            .background(p.signal)
    }
}
