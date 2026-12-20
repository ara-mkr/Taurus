import Foundation
import UserNotifications
import BackgroundTasks
import AVFoundation
import CallKit
import UIKit

// MARK: - Local notifications

// Everything here is a local notification scheduled on the phone: no Apple push service, no cloud. Remote wake-ups
// (a ring while the app isn't running) come from ntfy and the Twilio call the Mac already places (docs/10-phone-app.md).
enum Notifier {
    static let center = UNUserNotificationCenter.current()

    static func setUp() {
        let ack = UNNotificationAction(identifier: "ack", title: "I’m on it", options: [])
        let snooze = UNNotificationAction(identifier: "snooze", title: "Snooze 5 min", options: [])
        let ring = UNNotificationCategory(identifier: "ring", actions: [ack, snooze], intentIdentifiers: [], options: [.customDismissAction])
        // Approvals open the app on purpose: the card has to be seen whole before anything is approved.
        let approval = UNNotificationCategory(identifier: "approval", actions: [], intentIdentifiers: [], options: [])
        center.setNotificationCategories([ring, approval])
    }

    @discardableResult
    static func requestPermission() async -> Bool {
        (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    static func ring(_ r: Ring) {
        let c = UNMutableNotificationContent()
        c.title = "Taurus is calling"
        c.subtitle = r.reasonWords
        c.body = r.detail.isEmpty ? r.title : "\(r.title). \(r.detail)"
        // Critical alerts (sound through Silent) need an entitlement Apple grants case by case; time-sensitive breaks
        // through Focus once you allow it for Taurus.
        c.sound = .default
        c.interruptionLevel = .timeSensitive
        c.relevanceScore = 1
        c.categoryIdentifier = "ring"
        c.threadIdentifier = "ring"
        c.userInfo = ["ring": r.id]
        center.add(UNNotificationRequest(identifier: "ring-\(r.id)", content: c, trigger: nil))
    }

    static func clearRing(_ id: String) {
        center.removeDeliveredNotifications(withIdentifiers: ["ring-\(id)"])
    }

    static func approval(_ p: Proposal) {
        let c = UNMutableNotificationContent()
        c.title = "Waiting for your OK"
        c.body = [p.title, p.to.map { "To \($0)" }].compactMap { $0 }.joined(separator: " · ")
        c.sound = .default
        c.interruptionLevel = .timeSensitive
        c.categoryIdentifier = "approval"
        c.threadIdentifier = "approvals"
        c.userInfo = ["approval": p.id]
        center.add(UNNotificationRequest(identifier: "approval-\(p.id)", content: c, trigger: nil))
    }

    static func clearApproval(_ id: String) {
        center.removeDeliveredNotifications(withIdentifiers: ["approval-\(id)"])
    }

    // Reminders set on the Mac ("remind me at 5 to call Sam") ring on the phone at their time, even offline.
    static func syncReminders(_ reminders: [Reminder]) {
        center.getPendingNotificationRequests { pending in
            center.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier).filter { $0.hasPrefix("reminder-") })
            let now = Date()
            for r in reminders.filter({ ($0.due ?? .distantPast) > now }).prefix(40) {
                guard let due = r.due else { continue }
                let c = UNMutableNotificationContent()
                c.title = "Reminder"
                c.body = r.text
                c.sound = .default
                c.interruptionLevel = .timeSensitive
                c.threadIdentifier = "reminders"
                let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: due)
                center.add(UNNotificationRequest(identifier: "reminder-\(r.id)", content: c, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
            }
        }
    }

    // The morning brief: one notification at the time you chose, with the newest brief the phone has. If that brief is
    // older than the morning it would show on, it says only that a brief is waiting, never yesterday's words.
    static func scheduleBrief(_ text: String?, writtenAt: Date?, hour: Int, minute: Int, on: Bool) {
        center.removePendingNotificationRequests(withIdentifiers: ["brief"])
        guard on else { return }
        var parts = DateComponents(); parts.hour = hour; parts.minute = minute
        guard let fire = Calendar.current.nextDate(after: Date(), matching: parts, matchingPolicy: .nextTime) else { return }
        let fresh = writtenAt.map { fire.timeIntervalSince($0) < 14 * 3600 } ?? false
        let c = UNMutableNotificationContent()
        c.title = "Morning brief"
        c.body = fresh ? (text ?? "") : "Your brief is waiting in Taurus."
        if c.body.isEmpty { c.body = "Your brief is waiting in Taurus." }
        c.sound = .default
        c.threadIdentifier = "brief"
        let when = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: fire)
        center.add(UNNotificationRequest(identifier: "brief", content: c, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
    }
}

// Ids the phone already told you about, so a ring or an approval notifies once.
enum Seen {
    private static let key = "taurus.seen"
    static func has(_ id: String) -> Bool { (UserDefaults.standard.stringArray(forKey: key) ?? []).contains(id) }
    static func add(_ id: String) {
        var list = UserDefaults.standard.stringArray(forKey: key) ?? []
        guard !list.contains(id) else { return }
        list.append(id)
        UserDefaults.standard.set(Array(list.suffix(300)), forKey: key)
    }
}

// MARK: - Background App Refresh

// Best effort: iOS decides when (often every 15 minutes to a few hours, less on Low Power Mode). Each run checks for a
// ring that's still ringing and for approvals waiting, and refreshes reminders and the brief. Real-time wake-ups need
// Apple push (README.md, "What needs a paid account").
enum BackgroundRefresh {
    static var identifier: String { (Bundle.main.bundleIdentifier ?? "com.akhil.taurus") + ".refresh" }

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: nil) { task in
            guard let task = task as? BGAppRefreshTask else { return }
            schedule()
            let work = Task {
                await check()
                task.setTaskCompleted(success: !Task.isCancelled)
            }
            task.expirationHandler = { work.cancel() }
        }
    }

    static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func check() async {
        guard let pairing = PairingStore.load() else { return }
        let client = TaurusClient(pairing: pairing)
        if let ring = try? await client.activeRing(), ring.isRinging, !Seen.has("ring-\(ring.id)") {
            Seen.add("ring-\(ring.id)")
            Notifier.ring(ring)
            await MainActor.run { RingCaller.shared.report(ring) }
        }
        if let pending = try? await client.approvals() {
            for p in pending where !Seen.has("approval-\(p.id)") { Seen.add("approval-\(p.id)"); Notifier.approval(p) }
        }
        if let reminders = try? await client.reminders() { Notifier.syncReminders(reminders) }
        await BriefSource.refreshNotification(client)
    }
}

// The brief the phone shows and notifies: the Mac's morning brief (GET /api/morning), else the dashboard's brief line.
// The time comes from the Mac (Settings there, 8:00 unless changed) so the phone and the Mac agree.
enum BriefSource {
    struct Result {
        let greeting: String?
        let text: String
        let sections: [MorningBrief.Section]
        let at: Date?
        let hour: Int?
        let minute: Int?
    }

    static func load(_ client: TaurusClient, dashboard: Dashboard? = nil) async -> Result? {
        let morning = try? await client.morning()
        let time = morning?.settings?.time?.split(separator: ":").compactMap { Int($0) }
        let hour = time?.count == 2 ? time?[0] : nil, minute = time?.count == 2 ? time?[1] : nil
        if let brief = morning?.brief, !brief.summary.isEmpty {
            return Result(greeting: brief.greeting, text: brief.summary, sections: brief.sections ?? [], at: brief.at.flatMap(ISO.date), hour: hour, minute: minute)
        }
        let d: Dashboard?
        if let dashboard { d = dashboard } else { d = try? await client.dashboard() }
        guard let d, let text = d.brief, !text.isEmpty else { return nil }
        return Result(greeting: nil, text: text, sections: [], at: d.generatedAt.flatMap(ISO.date), hour: hour, minute: minute)
    }

    static func schedule(_ brief: Result?, _ settings: AppSettings) {
        Notifier.scheduleBrief(brief?.text, writtenAt: brief?.at, hour: brief?.hour ?? settings.briefHour,
                               minute: brief?.minute ?? settings.briefMinute, on: settings.briefOn)
    }

    static func refreshNotification(_ client: TaurusClient, dashboard: Dashboard? = nil) async {
        schedule(await load(client, dashboard: dashboard), AppSettings.load())
    }
}

// MARK: - The ring: tone and haptics

// The web ring screen's alarm (docs/10-phone-app.md): a square-wave two-tone, 880 and 660 Hz, four beeps every 1.6 s,
// with a heavy tap on each beep. Plays over the silent switch while the app is open.
final class RingAlert {
    static let shared = RingAlert()
    private var player: AVAudioPlayer?
    private var timer: Timer?
    private let haptic = UIImpactFeedbackGenerator(style: .heavy)

    func start() {
        guard player == nil else { return }
        #if DEBUG
        if Demo.active { return } // never sound the alarm in screenshot mode
        #endif
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        player = try? AVAudioPlayer(data: Self.tone)
        player?.numberOfLoops = -1
        player?.volume = 0.8
        player?.play()
        haptic.prepare()
        var beat = 0
        timer = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
            if beat % 6 < 4 { self?.haptic.impactOccurred() }
            beat += 1
        }
    }

    func stop() {
        player?.stop(); player = nil
        timer?.invalidate(); timer = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // 1.6 s of 16-bit mono PCM at 22 050 Hz, wrapped as a WAV.
    static let tone: Data = {
        let rate = 22_050, total = Int(1.6 * Double(rate))
        var samples = [Int16](repeating: 0, count: total)
        for beep in 0..<4 {
            let freq = beep % 2 == 0 ? 880.0 : 660.0
            let start = Int(Double(beep) * 0.3 * Double(rate)), length = Int(0.2 * Double(rate)), fade = Int(0.005 * Double(rate))
            for i in 0..<length {
                let t = Double(i) / Double(rate)
                let square: Double = sin(2 * .pi * freq * t) >= 0 ? 1 : -1
                let envelope = min(1, Double(min(i, length - i)) / Double(fade))
                samples[start + i] = Int16(square * envelope * 0.28 * Double(Int16.max))
            }
        }
        var data = Data()
        func put<T: FixedWidthInteger>(_ v: T) { var le = v.littleEndian; data.append(Data(bytes: &le, count: MemoryLayout<T>.size)) }
        data.append(contentsOf: Array("RIFF".utf8)); put(UInt32(36 + total * 2))
        data.append(contentsOf: Array("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
        put(UInt32(rate)); put(UInt32(rate * 2)); put(UInt16(2)); put(UInt16(16))
        data.append(contentsOf: Array("data".utf8)); put(UInt32(total * 2))
        for s in samples { put(s) }
        return data
    }()
}

// MARK: - The ring: the iPhone's own call screen

// When a ring reaches the app while it's in the background (the live stream still open, or Background App Refresh),
// Taurus calls you through CallKit: the iPhone's own incoming-call screen, caller "Taurus". Picking up says the alert
// out loud and tells the Mac "I'm on it"; declining snoozes it for 5 minutes, like the Twilio call.
// Without Apple's VoIP push (paid account plus a push sender) this can't start a call when the app isn't running.
final class RingCaller: NSObject, CXProviderDelegate, AVSpeechSynthesizerDelegate {
    static let shared = RingCaller()
    private let provider: CXProvider
    private let controller = CXCallController()
    private let voice = AVSpeechSynthesizer()
    private var calls: [UUID: Ring] = [:]
    private var answered: Set<UUID> = []
    private var pendingHangUp: UUID?

    override init() {
        let config = CXProviderConfiguration()
        config.supportsVideo = false
        config.maximumCallGroups = 1
        config.maximumCallsPerCallGroup = 1
        config.supportedHandleTypes = [.generic]
        config.includesCallsInRecents = false
        provider = CXProvider(configuration: config)
        super.init()
        provider.setDelegate(self, queue: nil)
        voice.delegate = self
        voice.usesApplicationAudioSession = true
    }

    func report(_ ring: Ring) {
        guard ring.isRinging, !calls.values.contains(where: { $0.id == ring.id }) else { return }
        let uuid = UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: "Taurus")
        update.localizedCallerName = "Taurus: \(ring.title)"
        update.hasVideo = false
        update.supportsHolding = false
        update.supportsDTMF = false
        calls[uuid] = ring
        provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            if error != nil { self?.calls[uuid] = nil }
        }
    }

    // Answered on another device, or on the app's own ring screen.
    func end(ringID: String) {
        for (uuid, ring) in calls where ring.id == ringID {
            provider.reportCall(with: uuid, endedAt: nil, reason: .answeredElsewhere)
            calls[uuid] = nil
        }
    }

    func providerDidReset(_ provider: CXProvider) { calls.removeAll(); answered.removeAll() }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        answered.insert(action.callUUID)
        if let ring = calls[action.callUUID] {
            Task { @MainActor in AppModel.shared.answer(ring, snooze: false, fromCall: true) }
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        if let ring = calls[action.callUUID], !answered.contains(action.callUUID) {
            Task { @MainActor in AppModel.shared.answer(ring, snooze: true, fromCall: true) }
        }
        calls[action.callUUID] = nil
        answered.remove(action.callUUID)
        voice.stopSpeaking(at: .immediate)
        action.fulfill()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        guard let call = calls.first(where: { answered.contains($0.key) }) else { return }
        let uuid = call.key, ring = call.value
        let words = AVSpeechUtterance(string: "This is Taurus. \(ring.title). \(ring.detail)")
        words.voice = AVSpeechSynthesisVoice(language: "en-US")
        pendingHangUp = uuid
        voice.speak(words)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        guard let uuid = pendingHangUp else { return }
        pendingHangUp = nil
        controller.request(CXTransaction(action: CXEndCallAction(call: uuid))) { _ in }
    }
}
