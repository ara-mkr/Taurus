import SwiftUI
import HealthKit

// MARK: - HealthKit, read only

// Reads heart rate, resting heart rate, HRV, last night's sleep, today's steps and active energy, and the week's
// workouts. Never writes to Health. The numbers stay on the phone: there is no Taurus route for health data yet
// (TODO(health-sync): if the Mac gains one, e.g. POST /api/body, send a short daily summary there; README "Requests
// for the server"). The one way they reach Taurus is "Ask Taurus about today", which you tap, and which says so.
@MainActor
final class HealthModel: ObservableObject {
    struct Workout: Identifiable { let id = UUID(); let name: String; let minutes: Int; let kcal: Int?; let date: Date }
    struct Snapshot {
        var heartRate: Double?
        var heartRateAt: Date?
        var restingHR: Double?
        var hrv: Double?
        var sleep: TimeInterval?
        var deep: TimeInterval = 0
        var rem: TimeInterval = 0
        var core: TimeInterval = 0
        var steps: Double?
        var activeEnergy: Double?
        var workouts: [Workout] = []
    }

    enum State: Equatable { case unavailable, notAsked, loading, ready, failed(String) }

    @Published var snapshot = Snapshot()
    @Published var state: State = .notAsked

    private let store = HKHealthStore()
    private let askedKey = "taurus.health.asked"

    private var readTypes: Set<HKObjectType> {
        [HKQuantityType(.heartRate), HKQuantityType(.restingHeartRate), HKQuantityType(.heartRateVariabilitySDNN),
         HKQuantityType(.stepCount), HKQuantityType(.activeEnergyBurned), HKCategoryType(.sleepAnalysis), HKObjectType.workoutType()]
    }

    init() {
        if !HKHealthStore.isHealthDataAvailable() { state = .unavailable }
        else if UserDefaults.standard.bool(forKey: askedKey) { state = .loading }
    }

    func connect() async {
        guard HKHealthStore.isHealthDataAvailable() else { state = .unavailable; return }
        do {
            try await store.requestAuthorization(toShare: [], read: readTypes)
            UserDefaults.standard.set(true, forKey: askedKey)
            await load()
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    func load() async {
        guard HKHealthStore.isHealthDataAvailable() else { state = .unavailable; return }
        state = .loading
        var s = Snapshot()
        let now = Date()
        let midnight = Calendar.current.startOfDay(for: now)
        let today = HKQuery.predicateForSamples(withStart: midnight, end: now)
        let perMinute = HKUnit.count().unitDivided(by: .minute())

        if let latest = try? await latestQuantity(.heartRate) {
            s.heartRate = latest.quantity.doubleValue(for: perMinute)
            s.heartRateAt = latest.endDate
        }
        if let resting = try? await latestQuantity(.restingHeartRate) { s.restingHR = resting.quantity.doubleValue(for: perMinute) }
        if let hrv = try? await latestQuantity(.heartRateVariabilitySDNN) { s.hrv = hrv.quantity.doubleValue(for: .secondUnit(with: .milli)) }
        if let steps = try? await sum(.stepCount, today) { s.steps = steps.doubleValue(for: .count()) }
        if let energy = try? await sum(.activeEnergyBurned, today) { s.activeEnergy = energy.doubleValue(for: .kilocalorie()) }

        // Last night: from 6 pm yesterday to now, overlapping samples from Watch and iPhone merged so nothing counts twice.
        let evening = Calendar.current.date(byAdding: .hour, value: -6, to: midnight) ?? midnight
        let night = HKQuery.predicateForSamples(withStart: evening, end: now)
        let sleepQuery = HKSampleQueryDescriptor(predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: night)],
                                                 sortDescriptors: [SortDescriptor(\.startDate)])
        if let samples = try? await sleepQuery.result(for: store), !samples.isEmpty {
            let asleepValues = HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue)
            s.sleep = Self.merged(samples.filter { asleepValues.contains($0.value) }.map { ($0.startDate, $0.endDate) })
            s.deep = Self.merged(samples.filter { $0.value == HKCategoryValueSleepAnalysis.asleepDeep.rawValue }.map { ($0.startDate, $0.endDate) })
            s.rem = Self.merged(samples.filter { $0.value == HKCategoryValueSleepAnalysis.asleepREM.rawValue }.map { ($0.startDate, $0.endDate) })
            s.core = Self.merged(samples.filter { $0.value == HKCategoryValueSleepAnalysis.asleepCore.rawValue }.map { ($0.startDate, $0.endDate) })
        }

        let week = HKQuery.predicateForSamples(withStart: Calendar.current.date(byAdding: .day, value: -7, to: now), end: now)
        let workoutQuery = HKSampleQueryDescriptor(predicates: [.workout(week)], sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)], limit: 5)
        if let workouts = try? await workoutQuery.result(for: store) {
            s.workouts = workouts.map { w in
                let kcal = w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
                return Workout(name: Self.name(w.workoutActivityType), minutes: Int(w.duration / 60), kcal: kcal.map { Int($0) }, date: w.endDate)
            }
        }
        snapshot = s
        state = .ready
    }

    private func latestQuantity(_ id: HKQuantityTypeIdentifier) async throws -> HKQuantitySample? {
        let query = HKSampleQueryDescriptor(predicates: [.quantitySample(type: HKQuantityType(id))],
                                            sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)], limit: 1)
        return try await query.result(for: store).first
    }

    private func sum(_ id: HKQuantityTypeIdentifier, _ predicate: NSPredicate) async throws -> HKQuantity? {
        let query = HKStatisticsQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(id), predicate: predicate), options: .cumulativeSum)
        return try await query.result(for: store)?.sumQuantity()
    }

    private static func merged(_ intervals: [(Date, Date)]) -> TimeInterval {
        var total: TimeInterval = 0
        var current: (Date, Date)?
        for (start, end) in intervals.sorted(by: { $0.0 < $1.0 }) {
            if let c = current, start <= c.1 {
                current = (c.0, max(c.1, end))
            } else {
                if let c = current { total += c.1.timeIntervalSince(c.0) }
                current = (start, end)
            }
        }
        if let c = current { total += c.1.timeIntervalSince(c.0) }
        return total
    }

    private static func name(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: return "Run"
        case .walking: return "Walk"
        case .cycling: return "Ride"
        case .swimming: return "Swim"
        case .hiking: return "Hike"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "Strength"
        case .highIntensityIntervalTraining: return "HIIT"
        case .yoga: return "Yoga"
        case .rowing: return "Row"
        case .soccer: return "Soccer"
        case .basketball: return "Basketball"
        case .tennis: return "Tennis"
        default: return "Workout"
        }
    }

    static func hm(_ t: TimeInterval) -> String {
        let minutes = Int(t / 60)
        return "\(minutes / 60) h \(minutes % 60) m"
    }

    // One plain paragraph, the same numbers the screen shows.
    var summary: String {
        let s = snapshot
        var parts: [String] = []
        if let sleep = s.sleep { parts.append("slept \(Self.hm(sleep)) last night (deep \(Self.hm(s.deep)), REM \(Self.hm(s.rem)))") }
        if let r = s.restingHR { parts.append("resting heart rate \(Int(r)) bpm") }
        if let h = s.hrv { parts.append("HRV \(Int(h)) ms") }
        if let steps = s.steps { parts.append("\(Int(steps)) steps so far today") }
        if let e = s.activeEnergy { parts.append("\(Int(e)) kcal active energy") }
        if let w = s.workouts.first { parts.append("last workout: \(w.name), \(w.minutes) min, \(w.date.formatted(date: .abbreviated, time: .omitted))") }
        return parts.isEmpty ? "" : parts.joined(separator: "; ") + "."
    }
}

// MARK: - Screen

struct HealthView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @StateObject private var health = HealthModel()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                Text("Health").font(Typeface.display(34)).foregroundStyle(p.ink)
                content
                ScreenTimeSection()
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 32)
        }
        .refreshable { await health.load() }
        .task { if health.state == .loading { await health.load() } }
    }

    @ViewBuilder private var content: some View {
        switch health.state {
        case .unavailable:
            Text("Health data isn’t available on this device.").font(Typeface.body).foregroundStyle(p.ink2).panel()
        case .notAsked:
            VStack(alignment: .leading, spacing: 14) {
                Text("See your heart, sleep and activity here.").font(Typeface.title).foregroundStyle(p.ink)
                Text("Taurus reads Apple Health and never writes to it. The numbers stay on this phone unless you ask Taurus about them.")
                    .font(Typeface.body).foregroundStyle(p.ink2)
                Button("Connect Apple Health") { Task { await health.connect() } }.buttonStyle(.hard(.primary))
            }
            .panel()
        case .failed(let why):
            VStack(alignment: .leading, spacing: 12) {
                Text(why).font(Typeface.body).foregroundStyle(p.signal)
                Button("Try again") { Task { await health.connect() } }.buttonStyle(.hard(.secondary))
            }
            .panel()
        case .loading, .ready:
            readouts
        }
    }

    private var readouts: some View {
        let s = health.snapshot
        return VStack(alignment: .leading, spacing: 16) {
            SectionLabel(text: "Last night")
            VStack(alignment: .leading, spacing: 8) {
                Readout(value: s.sleep.map(HealthModel.hm) ?? "No data", unit: s.sleep == nil ? "" : "asleep")
                if s.sleep != nil {
                    Text("Deep \(HealthModel.hm(s.deep)) · REM \(HealthModel.hm(s.rem)) · Core \(HealthModel.hm(s.core))")
                        .font(.system(size: 14, design: .monospaced)).foregroundStyle(p.ink2)
                }
            }
            .panel()

            SectionLabel(text: "Heart", note: s.heartRateAt.map { "Latest at \($0.formatted(date: .omitted, time: .shortened))" })
            HStack(spacing: 14) {
                Tile(label: "Now", value: s.heartRate.map { "\(Int($0))" }, unit: "bpm")
                Tile(label: "Resting", value: s.restingHR.map { "\(Int($0))" }, unit: "bpm")
                Tile(label: "HRV", value: s.hrv.map { "\(Int($0))" }, unit: "ms")
            }

            SectionLabel(text: "Today")
            HStack(spacing: 14) {
                Tile(label: "Steps", value: s.steps.map { Int($0).formatted() }, unit: "")
                Tile(label: "Active", value: s.activeEnergy.map { "\(Int($0))" }, unit: "kcal")
            }

            SectionLabel(text: "Workouts this week")
            VStack(alignment: .leading, spacing: 0) {
                if s.workouts.isEmpty { Text("None recorded.").font(Typeface.body).foregroundStyle(p.ink2).padding(16) }
                ForEach(Array(s.workouts.enumerated()), id: \.element.id) { index, w in
                    HStack(alignment: .firstTextBaseline) {
                        Text(w.name).font(Typeface.body).foregroundStyle(p.ink)
                        Spacer()
                        Text("\(w.minutes) min\(w.kcal.map { " · \($0) kcal" } ?? "")").font(.system(size: 14, design: .monospaced)).foregroundStyle(p.ink2)
                        Text(w.date.formatted(.dateTime.weekday(.abbreviated))).font(.system(size: 14, design: .monospaced)).foregroundStyle(p.ink2).frame(width: 40, alignment: .trailing)
                    }
                    .padding(16)
                    if index < s.workouts.count - 1 { Rectangle().fill(p.rule).frame(height: 1) }
                }
            }
            .panel(padding: 0)

            if !health.summary.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Button("Ask Taurus about today") {
                        model.ask.send("Here are my health numbers: \(health.summary) What stands out, and what should I do today?")
                        model.tab = .ask
                    }
                    .buttonStyle(.hard(.accent))
                    .disabled(model.client == nil || model.ask.busy)
                    Text("Sends these numbers to Taurus on your Mac with the question.").font(Typeface.meta).foregroundStyle(p.ink2)
                }
            }
        }
        .redacted(reason: health.state == .loading ? .placeholder : [])
    }
}

private struct Readout: View {
    @Environment(\.palette) private var p
    let value: String
    let unit: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(value).font(Typeface.display(40)).foregroundStyle(p.ink).monospacedDigit()
            if !unit.isEmpty { Text(unit).font(Typeface.body).foregroundStyle(p.ink2) }
        }
    }
}

private struct Tile: View {
    @Environment(\.palette) private var p
    let label: String
    let value: String?
    let unit: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(Typeface.label).foregroundStyle(p.ink2)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value ?? "–").font(Typeface.display(28)).foregroundStyle(p.ink).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                if !unit.isEmpty { Text(unit).font(Typeface.meta).foregroundStyle(p.ink2) }
            }
        }
        .panel(padding: 14)
    }
}
