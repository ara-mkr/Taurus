import HealthKit
import SwiftUI

// MARK: - HealthKit, read only

@MainActor
final class HealthModel: ObservableObject {
    struct Workout: Identifiable {
        let id = UUID()
        let type: HKWorkoutActivityType
        let name: String
        let minutes: Int
        let kcal: Int?
        let date: Date
    }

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
        var restingHRSeries: [Double] = []
        var hrvSeries: [Double] = []
        var stepsSeries: [Double] = []
        var energySeries: [Double] = []
        var workouts: [Workout] = []
    }

    enum State: Equatable { case unavailable, notAsked, loading, ready, failed(String) }

    @Published var snapshot = Snapshot()
    @Published var state: State = .notAsked

    private let store = HKHealthStore()
    private let askedKey = "taurus.health.asked"

    private var readTypes: Set<HKObjectType> {
        [
            HKQuantityType(.heartRate),
            HKQuantityType(.restingHeartRate),
            HKQuantityType(.heartRateVariabilitySDNN),
            HKQuantityType(.stepCount),
            HKQuantityType(.activeEnergyBurned),
            HKCategoryType(.sleepAnalysis),
            HKObjectType.workoutType(),
        ]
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
        let cal = Calendar.current
        let midnight = cal.startOfDay(for: now)
        let today = HKQuery.predicateForSamples(withStart: midnight, end: now)
        let perMinute = HKUnit.count().unitDivided(by: .minute())
        let msUnit = HKUnit.secondUnit(with: .milli)

        if let latest = try? await latestQuantity(.heartRate) {
            s.heartRate = latest.quantity.doubleValue(for: perMinute)
            s.heartRateAt = latest.endDate
        }
        if let resting = try? await latestQuantity(.restingHeartRate) { s.restingHR = resting.quantity.doubleValue(for: perMinute) }
        if let hrv = try? await latestQuantity(.heartRateVariabilitySDNN) { s.hrv = hrv.quantity.doubleValue(for: msUnit) }
        if let steps = try? await sum(.stepCount, today) { s.steps = steps.doubleValue(for: .count()) }
        if let energy = try? await sum(.activeEnergyBurned, today) { s.activeEnergy = energy.doubleValue(for: .kilocalorie()) }

        // 7-day series for sparklines
        s.restingHRSeries = (try? await dailyAverage(.restingHeartRate, unit: perMinute)) ?? []
        s.hrvSeries = (try? await dailyAverage(.heartRateVariabilitySDNN, unit: msUnit)) ?? []
        s.stepsSeries = (try? await dailySum(.stepCount, unit: .count())) ?? []
        s.energySeries = (try? await dailySum(.activeEnergyBurned, unit: .kilocalorie())) ?? []

        // Last night's sleep
        let evening = cal.date(byAdding: .hour, value: -6, to: midnight) ?? midnight
        let night = HKQuery.predicateForSamples(withStart: evening, end: now)
        let sleepQuery = HKSampleQueryDescriptor(
            predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: night)],
            sortDescriptors: [SortDescriptor(\.startDate)]
        )
        if let samples = try? await sleepQuery.result(for: store), !samples.isEmpty {
            let asleepValues = HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue)
            s.sleep = Self.merged(samples.filter { asleepValues.contains($0.value) }.map { ($0.startDate, $0.endDate) })
            s.deep = Self.merged(samples.filter { $0.value == HKCategoryValueSleepAnalysis.asleepDeep.rawValue }.map { ($0.startDate, $0.endDate) })
            s.rem = Self.merged(samples.filter { $0.value == HKCategoryValueSleepAnalysis.asleepREM.rawValue }.map { ($0.startDate, $0.endDate) })
            s.core = Self.merged(samples.filter { $0.value == HKCategoryValueSleepAnalysis.asleepCore.rawValue }.map { ($0.startDate, $0.endDate) })
        }

        let week = HKQuery.predicateForSamples(withStart: cal.date(byAdding: .day, value: -7, to: now), end: now)
        let workoutQuery = HKSampleQueryDescriptor(predicates: [.workout(week)], sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)], limit: 5)
        if let workouts = try? await workoutQuery.result(for: store) {
            s.workouts = workouts.map { w in
                let kcal = w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
                return Workout(type: w.workoutActivityType, name: Self.name(w.workoutActivityType), minutes: Int(w.duration / 60), kcal: kcal.map { Int($0) }, date: w.endDate)
            }
        }
        snapshot = s
        state = .ready
    }

    private func latestQuantity(_ id: HKQuantityTypeIdentifier) async throws -> HKQuantitySample? {
        let query = HKSampleQueryDescriptor(
            predicates: [.quantitySample(type: HKQuantityType(id))],
            sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)],
            limit: 1
        )
        return try await query.result(for: store).first
    }

    private func sum(_ id: HKQuantityTypeIdentifier, _ predicate: NSPredicate) async throws -> HKQuantity? {
        let query = HKStatisticsQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(id), predicate: predicate), options: .cumulativeSum)
        return try await query.result(for: store)?.sumQuantity()
    }

    private func dailySum(_ id: HKQuantityTypeIdentifier, unit: HKUnit) async throws -> [Double] {
        let cal = Calendar.current
        let today = cal.startOfDay(for: Date())
        guard let start = cal.date(byAdding: .day, value: -6, to: today) else { return [] }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: Date())
        let query = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(id), predicate: predicate),
            options: .cumulativeSum,
            anchorDate: start,
            intervalComponents: DateComponents(day: 1)
        )
        let collection = try await query.result(for: store)
        return collection.statistics().map { $0.sumQuantity()?.doubleValue(for: unit) ?? 0 }
    }

    private func dailyAverage(_ id: HKQuantityTypeIdentifier, unit: HKUnit) async throws -> [Double] {
        let cal = Calendar.current
        let today = cal.startOfDay(for: Date())
        guard let start = cal.date(byAdding: .day, value: -6, to: today) else { return [] }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: Date())
        let query = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(id), predicate: predicate),
            options: .discreteAverage,
            anchorDate: start,
            intervalComponents: DateComponents(day: 1)
        )
        let collection = try await query.result(for: store)
        return collection.statistics().compactMap { $0.averageQuantity()?.doubleValue(for: unit) }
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

    static func symbol(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: return "figure.run"
        case .walking: return "figure.walk"
        case .cycling: return "figure.outdoor.cycle"
        case .swimming: return "figure.pool.swim"
        case .hiking: return "figure.hiking"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "dumbbell.fill"
        case .highIntensityIntervalTraining: return "flame.fill"
        case .yoga: return "figure.yoga"
        case .rowing: return "figure.rower"
        case .soccer: return "figure.soccer"
        case .basketball: return "figure.basketball"
        case .tennis: return "figure.tennis"
        default: return "figure.mixed.cardio"
        }
    }

    static func hm(_ t: TimeInterval) -> String {
        let minutes = Int(t / 60)
        return "\(minutes / 60)h \(minutes % 60)m"
    }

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
            VStack(alignment: .leading, spacing: 24) {
                ScreenHeader(title: "Health")

                content
                ScreenTimeSection()
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 32)
        }
        .scrollIndicators(.hidden)
        .statusBarFade()
        .background(p.bg.ignoresSafeArea())
        .refreshable { await health.load() }
        .task { if health.state == .loading { await health.load() } }
    }

    @ViewBuilder private var content: some View {
        switch health.state {
        case .unavailable:
            Text("Apple Health isn’t available on this device.")
                .font(Typeface.body)
                .foregroundStyle(p.ink2)
                .panel()
        case .notAsked:
            VStack(spacing: 18) {
                Image(systemName: "heart.text.square")
                    .font(.system(size: 40, weight: .light))
                    .foregroundStyle(p.accent)
                    .symbolRenderingMode(.hierarchical)
                Text("Read-only. Stays on this iPhone.")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(p.ink2)
                Button("Connect Apple Health") { Task { await health.connect() } }
                    .buttonStyle(.hard(.primary))
            }
            .frame(maxWidth: .infinity)
            .panel(padding: 24)
        case .failed(let why):
            VStack(alignment: .leading, spacing: 12) {
                Text(why).font(Typeface.small).foregroundStyle(p.signal)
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
            sleepCard(s)

            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                MetricTile(symbol: "heart", label: "Resting", value: s.restingHR.map { "\(Int($0))" }, unit: "bpm", series: s.restingHRSeries, color: p.accent)
                MetricTile(symbol: "waveform.path.ecg", label: "HRV", value: s.hrv.map { "\(Int($0))" }, unit: "ms", series: s.hrvSeries, color: p.spark)
                MetricTile(symbol: "figure.walk", label: "Steps", value: s.steps.map { Int($0).formatted() }, unit: "", series: s.stepsSeries, color: p.accent)
                MetricTile(symbol: "flame", label: "Active", value: s.activeEnergy.map { "\(Int($0))" }, unit: "kcal", series: s.energySeries, color: p.spark)
            }

            if !s.workouts.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    SectionHead(symbol: "figure.run", text: "Workouts")
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(s.workouts.enumerated()), id: \.element.id) { index, w in
                            HStack(spacing: 12) {
                                Image(systemName: HealthModel.symbol(w.type))
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(p.accent)
                                    .frame(width: 28)
                                Text(w.name)
                                    .font(Typeface.body)
                                    .foregroundStyle(p.ink)
                                Spacer()
                                Text("\(w.minutes)m\(w.kcal.map { " · \($0) kcal" } ?? "")")
                                    .font(Typeface.mono)
                                    .foregroundStyle(p.ink2)
                                Text(w.date.formatted(.dateTime.weekday(.abbreviated)))
                                    .font(Typeface.caption)
                                    .foregroundStyle(p.ink2)
                                    .frame(width: 34, alignment: .trailing)
                            }
                            .padding(16)
                            if index < s.workouts.count - 1 {
                                Rectangle().fill(p.hairline).frame(height: 1)
                            }
                        }
                    }
                    .panel(padding: 0)
                }
            }

            if !health.summary.isEmpty {
                Button {
                    model.ask.send("Here are my health numbers: \(health.summary) What stands out, and what should I do today?")
                    model.tab = .ask
                } label: {
                    Label("Ask about today", systemImage: "sparkle")
                }
                .buttonStyle(.hard(.secondary))
                .disabled(model.client == nil || model.ask.busy)
            }
        }
        .redacted(reason: health.state == .loading ? .placeholder : [])
    }

    private func sleepCard(_ s: HealthModel.Snapshot) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHead(symbol: "bed.double", text: "Sleep")
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(s.sleep.map(HealthModel.hm) ?? "No data")
                    .font(Typeface.display(36))
                    .foregroundStyle(p.ink)
                    .monospacedDigit()
            }
            let total = max(1, s.deep + s.core + s.rem)
            if s.sleep != nil {
                GeometryReader { geo in
                    HStack(spacing: 3) {
                        if s.deep > 0 {
                            RoundedRectangle(cornerRadius: 4)
                                .fill(p.accent)
                                .frame(width: max(8, geo.size.width * (s.deep / total)))
                        }
                        if s.core > 0 {
                            RoundedRectangle(cornerRadius: 4)
                                .fill(p.accent.opacity(0.45))
                                .frame(width: max(8, geo.size.width * (s.core / total)))
                        }
                        if s.rem > 0 {
                            RoundedRectangle(cornerRadius: 4)
                                .fill(p.spark)
                                .frame(width: max(8, geo.size.width * (s.rem / total)))
                        }
                    }
                }
                .frame(height: 10)

                HStack(spacing: 16) {
                    stageLegend("Deep", HealthModel.hm(s.deep), p.accent)
                    stageLegend("Core", HealthModel.hm(s.core), p.accent.opacity(0.45))
                    stageLegend("REM", HealthModel.hm(s.rem), p.spark)
                }
            }
        }
        .panel()
    }

    private func stageLegend(_ name: String, _ value: String, _ color: Color) -> some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text("\(name) \(value)")
                .font(Typeface.caption)
                .foregroundStyle(p.ink2)
        }
    }
}

private struct MetricTile: View {
    @Environment(\.palette) private var p
    let symbol: String
    let label: String
    let value: String?
    let unit: String
    let series: [Double]
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(label, systemImage: symbol)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(p.ink2)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value ?? "–")
                    .font(Typeface.display(26))
                    .foregroundStyle(p.ink)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                if !unit.isEmpty {
                    Text(unit)
                        .font(Typeface.caption)
                        .foregroundStyle(p.ink2)
                }
            }
            Sparkline(values: series, color: color)
                .frame(height: 24)
        }
        .panel(padding: 14)
    }
}

private struct Sparkline: View {
    let values: [Double]
    let color: Color

    var body: some View {
        GeometryReader { geo in
            if values.count >= 2, let minV = values.min(), let maxV = values.max() {
                let span = max(maxV - minV, 1)
                Path { path in
                    for (i, val) in values.enumerated() {
                        let x = geo.size.width * CGFloat(i) / CGFloat(values.count - 1)
                        let y = geo.size.height * (1 - CGFloat((val - minV) / span))
                        if i == 0 { path.move(to: CGPoint(x: x, y: y)) }
                        else { path.addLine(to: CGPoint(x: x, y: y)) }
                    }
                }
                .stroke(color, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
            } else {
                Path { path in
                    path.move(to: CGPoint(x: 0, y: geo.size.height * 0.5))
                    path.addLine(to: CGPoint(x: geo.size.width, y: geo.size.height * 0.5))
                }
                .stroke(color.opacity(0.25), style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
            }
        }
    }
}
