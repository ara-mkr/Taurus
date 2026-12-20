import Foundation
import SwiftUI
import UIKit

// The phone's own settings. Taurus's real settings (lead minutes, quiet hours, VIPs) live on the Mac.
struct AppSettings: Codable, Equatable {
    var palette = "slate"
    var speakEveryAnswer = false
    var briefOn = true
    var briefHour = 7
    var briefMinute = 30
    var useCallScreen = true

    private static let key = "taurus.settings"
    static func load() -> AppSettings {
        guard let data = UserDefaults.standard.data(forKey: key), let s = try? JSONDecoder().decode(AppSettings.self, from: data) else { return AppSettings() }
        return s
    }
    func save() { UserDefaults.standard.set(try? JSONEncoder().encode(self), forKey: Self.key) }
}

@MainActor
final class AppModel: ObservableObject {
    static let shared = AppModel()

    enum Tab: String, CaseIterable, Identifiable {
        case today = "Today", ask = "Ask", health = "Health"
        var id: String { rawValue }
    }

    enum Link: Equatable {
        case unpaired, connecting, online, offline(String)
    }

    @Published private(set) var pairing: Pairing?
    @Published private(set) var session: AccountSession?
    @Published private(set) var account: CloudAccount?
    @Published var skippedAccount = false
    @Published private(set) var client: TaurusClient?
    @Published var link: Link {
        didSet { if link == .online { offlineDismissed = false } }
    }
    @Published var tab: Tab = .today
    @Published var showSettings = false
    // The owner closed the "can't reach your Mac" pop-out. It comes back only after the link is up and drops again.
    @Published var offlineDismissed = false
    @Published var approvals: [Proposal] = []
    // A ring that's ringing now: shown full screen over everything.
    @Published var ring: Ring?
    @Published var dashboard: Dashboard?
    @Published var brief: BriefSource.Result?
    @Published var reminders: [Reminder] = []
    @Published var todos: [TodoItem] = []
    @Published var lastRefresh: Date?
    @Published var notice: String?
    @Published var settings: AppSettings { didSet { settings.save() } }

    let ask = AskModel()
    private var eventsTask: Task<Void, Never>?
    private var active = true
    private var backgroundTask: UIBackgroundTaskIdentifier = .invalid

    var palette: Palette { Palette.named(settings.palette) }

    init() {
        let saved = PairingStore.load()
        pairing = saved
        client = saved.map(TaurusClient.init)
        let savedAccount = AccountStore.load()
        session = savedAccount
        account = savedAccount?.account
        link = saved == nil ? .unpaired : .connecting
        settings = AppSettings.load()
        ask.app = self
        #if DEBUG
        if Demo.active { loadDemo() }
        #endif
    }

    // MARK: Cloud Account

    func signInWithGoogle() async throws {
        let idToken = try await GoogleSignIn.signIn()
        let cloud = try CloudClient()
        let newSession = try await cloud.authenticate(idToken: idToken)
        AccountStore.save(newSession)
        session = newSession
        account = newSession.account
        skippedAccount = false

        _ = try? await cloud.registerPhone(
            token: newSession.token,
            id: AccountStore.deviceID(),
            name: UIDevice.current.name
        )

        guard let me = try? await cloud.me(token: newSession.token) else { return }
        account = me.account
        AccountStore.save(AccountSession(token: newSession.token, account: me.account))

        if pairing == nil {
            await autoPairMac(from: me.devices)
        }
    }

    func useWithoutAccount() {
        skippedAccount = true
    }

    func signOut() {
        AccountStore.clear()
        session = nil
        account = nil
    }

    private func autoPairMac(from devices: [CloudDevice]) async {
        guard let mac = devices.first(where: {
            $0.kind == "mac" &&
            !($0.lan ?? []).isEmpty &&
            !($0.pairingKey ?? "").isEmpty &&
            !($0.fingerprint ?? "").isEmpty
        }),
        let lan = mac.lan,
        let pairingKey = mac.pairingKey,
        let expectedFingerprint = mac.fingerprint else {
            return
        }

        for raw in lan {
            guard let parsed = PairingLink.parse(raw), parsed.base.scheme == "https" else { continue }
            guard let authority = try? await TaurusClient.fetchAuthority(for: parsed.base) else { continue }
            let actualFingerprint = Fingerprint.sha256(authority)
            if actualFingerprint.caseInsensitiveCompare(expectedFingerprint) != .orderedSame {
                // Fingerprint mismatch: stop immediately and fall back to manual pairing.
                notice = "Your Mac’s certificate fingerprint didn’t match the one in your account. Pair manually to verify it."
                return
            }
            if (try? await pair(Pairing(base: parsed.base, key: pairingKey, caDER: authority))) != nil {
                return
            }
        }
    }

    // MARK: Pairing

    // Checks the key against the Mac (an unpaired phone gets 401 on every route) before keeping anything.
    func pair(_ p: Pairing) async throws {
        let candidate = TaurusClient(pairing: p)
        _ = try await candidate.health()
        PairingStore.save(p)
        pairing = p
        client = candidate
        link = .connecting
        start()
        await Notifier.requestPermission()
    }

    func unpair() {
        eventsTask?.cancel(); eventsTask = nil
        PairingStore.clear()
        pairing = nil
        client = nil
        link = .unpaired
        approvals = []
        dashboard = nil
        brief = nil
        reminders = []
        todos = []
        ring = nil
        ask.clear()
        RingAlert.shared.stop()
    }

    // MARK: Live connection

    func start() {
        #if DEBUG
        if Demo.active { return }
        #endif
        guard client != nil else { return }
        listen()
        Task { await refresh() }
    }

    private func listen() {
        eventsTask?.cancel()
        eventsTask = Task { [weak self] in await self?.eventLoop() }
    }

    // The same live stream every open Taurus screen keeps (GET /api/ring/stream), reconnecting with backoff.
    private func eventLoop() async {
        var wait: UInt64 = 1
        while !Task.isCancelled {
            guard let client else { return }
            do {
                for try await (event, data) in client.events() {
                    if link != .online { link = .online }
                    wait = 1
                    handle(event, data)
                }
            } catch {
                if Task.isCancelled { return }
                link = .offline((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
            }
            try? await Task.sleep(nanoseconds: wait * 1_000_000_000)
            wait = min(wait * 2, 30)
        }
    }

    private func handle(_ event: String, _ data: Data) {
        switch event {
        case "ring": if let r = try? JSONDecoder().decode(Ring.self, from: data) { received(r) }
        case "approval": if let p = try? JSONDecoder().decode(Proposal.self, from: data) { upsert(p) }
        default: break
        }
    }

    func received(_ r: Ring) {
        if r.isRinging {
            let isNew = ring?.id != r.id
            ring = r
            if active {
                RingAlert.shared.start()
            } else if isNew {
                if !Seen.has("ring-\(r.id)") { Seen.add("ring-\(r.id)"); Notifier.ring(r) }
                if settings.useCallScreen { RingCaller.shared.report(r) }
            }
        } else if ring?.id == r.id {
            ring = nil
            RingAlert.shared.stop()
            Notifier.clearRing(r.id)
            RingCaller.shared.end(ringID: r.id)
        }
    }

    func upsert(_ p: Proposal) {
        if p.isPending {
            if let i = approvals.firstIndex(where: { $0.id == p.id }) {
                approvals[i] = p
            } else {
                approvals.insert(p, at: 0)
                if !active, !Seen.has("approval-\(p.id)") { Seen.add("approval-\(p.id)"); Notifier.approval(p) }
            }
        } else {
            approvals.removeAll { $0.id == p.id }
            Notifier.clearApproval(p.id)
        }
        ask.update(p)
    }

    // MARK: Actions the owner takes

    // "I'm on it" or "Snooze 5 min", from the ring screen, a notification, or the iPhone call screen.
    func answer(_ r: Ring, snooze: Bool, fromCall: Bool = false) {
        if ring?.id == r.id { ring = nil }
        RingAlert.shared.stop()
        Notifier.clearRing(r.id)
        if !fromCall { RingCaller.shared.end(ringID: r.id) }
        Task {
            do { _ = try await client?.answerRing(r.id, snooze: snooze) }
            catch { notice = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
        }
    }

    func answerRing(id: String, snooze: Bool) async {
        if ring?.id == id { ring = nil }
        RingAlert.shared.stop()
        _ = try? await client?.answerRing(id, snooze: snooze)
    }

    // Approve and Decline run only from the owner's own tap on a card he can see whole. Returns an error to show.
    func approve(_ p: Proposal) async -> String? {
        guard let client else { return "Pair with your Mac first." }
        do { upsert(try await client.approve(p)); return nil }
        catch { return (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
    }

    func decline(_ p: Proposal) async -> String? {
        guard let client else { return "Pair with your Mac first." }
        do { upsert(try await client.decline(p)); return nil }
        catch { return (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
    }

    func testRing() async -> String? {
        guard let client else { return "Pair with your Mac first." }
        do { received(try await client.testRing()); return nil }
        catch { return (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
    }

    // MARK: Refresh

    func refresh(full: Bool = false) async {
        guard let client else { return }
        do {
            dashboard = try await client.dashboard(refresh: full)
            if link != .online { link = .online }
        } catch {
            link = .offline((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
            return
        }
        if let pending = try? await client.approvals() {
            approvals = pending
            for p in pending { Seen.add("approval-\(p.id)") }
        }
        if let list = try? await client.reminders() {
            reminders = list.sorted { ($0.due ?? .distantFuture) < ($1.due ?? .distantFuture) }
            Notifier.syncReminders(list)
        }
        if let list = try? await client.todos() { todos = list }
        brief = await BriefSource.load(client, dashboard: dashboard)
        rescheduleBrief()
        if let r = try? await client.activeRing(), r.isRinging { received(r) }
        lastRefresh = Date()
    }

    #if DEBUG
    // Screenshot mode (launch argument -demo): sample data, no network, no ring sound. Debug builds only.
    func loadDemo() {
        if Demo.welcome || Demo.pair {
            pairing = nil; client = nil; session = nil; account = nil; link = .unpaired
            skippedAccount = Demo.pair
            return
        }
        let fake = Pairing(base: URL(string: "https://taurus-mac.local:7443")!, key: "demo", caDER: nil)
        pairing = fake
        client = TaurusClient(pairing: fake)
        account = CloudAccount(email: "owner@example.com", name: "Akhil", picture: nil, createdAt: nil, lastSeenAt: nil)
        link = Demo.offline ? .offline("Can’t reach your Mac") : .online
        approvals = Demo.approvals
        dashboard = Demo.dashboard
        brief = Demo.brief
        reminders = Demo.reminders
        todos = Demo.todos
        if let t = Demo.tab { tab = t }
        if Demo.chat { ask.messages = Demo.messages(approvals.first) }
        if Demo.ringing { ring = Demo.ring }
        if Demo.settings { showSettings = true }
    }
    #endif

    // Retry from the connection pop-out: reopen the live stream and reload.
    func retry() {
        guard client != nil else { return }
        link = .connecting
        listen()
        Task { await refresh() }
    }

    func rescheduleBrief() { BriefSource.schedule(brief, settings) }

    // Ticking off one of your own to-dos on the Mac's shared list. Nothing leaves the Mac.
    func toggle(_ todo: TodoItem) async {
        guard let client else { return }
        do { todos = try await client.setTodo(todo.id, done: !todo.done) }
        catch { notice = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
    }

    // MARK: App life

    func scene(_ phase: ScenePhase) {
        switch phase {
        case .active:
            active = true
            if backgroundTask != .invalid { UIApplication.shared.endBackgroundTask(backgroundTask); backgroundTask = .invalid }
            if ring != nil { RingAlert.shared.start() }
            if client != nil {
                if eventsTask == nil || link != .online { listen() }
                Task { await refresh() }
            }
        case .background:
            active = false
            RingAlert.shared.stop()
            // Keep the live stream open for the time iOS allows after you leave the app (about 30 seconds), so a ring
            // that arrives right then still becomes the iPhone call screen. After that, Background App Refresh.
            backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "taurus.listen") { [weak self] in
                Task { @MainActor in
                    guard let self else { return }
                    UIApplication.shared.endBackgroundTask(self.backgroundTask)
                    self.backgroundTask = .invalid
                }
            }
            BackgroundRefresh.schedule()
        default:
            break
        }
    }

    // A tap on a notification.
    func opened(ring id: String) async {
        if ring?.id != id, let r = try? await client?.activeRing(), r.isRinging { received(r) }
    }
}
