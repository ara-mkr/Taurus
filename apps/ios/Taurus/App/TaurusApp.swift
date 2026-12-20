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

// Three tabs (research: DESIGN_RESEARCH.md). Camera lives in the Ask composer; Settings opens from the avatar.
// On iOS 26 the system tab bar is Liquid Glass and floats over content.
struct MainView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        TabView(selection: $model.tab) {
            TodayView()
                .tabItem { Label("Today", systemImage: "sun.horizon") }
                .badge(model.approvals.count)
                .tag(AppModel.Tab.today)

            AskView()
                .tabItem { Label("Ask", systemImage: "sparkle") }
                .tag(AppModel.Tab.ask)

            HealthView()
                .tabItem { Label("Health", systemImage: "heart") }
                .tag(AppModel.Tab.health)
        }
        .tint(p.accent)
        .onChange(of: model.tab) { _, _ in Haptic.selection() }
        .sheet(isPresented: $model.showSettings) {
            SettingsView()
                .environmentObject(model)
                .environment(\.palette, p)
                .presentationDragIndicator(.visible)
        }
        .alert("Taurus", isPresented: Binding(get: { model.notice != nil }, set: { if !$0 { model.notice = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.notice ?? "")
        }
    }
}

// "Can't reach your Mac": a small pop-out under the status bar, never a strip over content.
// Retry reopens the live stream; X hides it until the link comes back and drops again.
struct OfflineToast: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "wifi.slash")
                .font(Sym.font(15))
                .foregroundStyle(p.ink2)
            Text("Mac offline")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(p.ink)
                .accessibilityLabel("Can’t reach your Mac")
            Button {
                Haptic.selection()
                model.retry()
            } label: {
                Text("Retry")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(p.onAccent)
                    .padding(.horizontal, 12)
                    .frame(height: 28)
                    .background(p.accent, in: Capsule())
            }
            .buttonStyle(.plain)
            Button {
                Haptic.selection()
                model.offlineDismissed = true
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(p.ink2)
                    .frame(width: 28, height: 28)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Dismiss")
        }
        .padding(.leading, 14)
        .padding(.trailing, 6)
        .padding(.vertical, 6)
        .glass(Capsule())
        .shadow(color: .black.opacity(0.3), radius: 16, y: 6)
        .accessibilityElement(children: .contain)
    }
}
