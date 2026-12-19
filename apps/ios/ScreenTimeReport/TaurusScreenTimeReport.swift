import SwiftUI
import DeviceActivity

// Taurus's Screen Time report extension. iOS runs it in a sandbox with no network and no shared storage, hands it the
// day's activity, and draws what it returns inside the Taurus app. Nothing here can reach Taurus or your Mac.
@main
struct TaurusScreenTimeReport: DeviceActivityReportExtension {
    var body: some DeviceActivityReportScene {
        TotalActivityReport { summary in TotalActivityView(summary: summary) }
    }
}

struct ActivitySummary {
    struct App: Identifiable { let id = UUID(); let name: String; let duration: TimeInterval; let pickups: Int }
    var total: TimeInterval = 0
    var pickups = 0
    var notifications = 0
    var apps: [App] = []
}

struct TotalActivityReport: DeviceActivityReportScene {
    let context: DeviceActivityReport.Context = .totalActivity
    let content: (ActivitySummary) -> TotalActivityView

    func makeConfiguration(representing data: DeviceActivityResults<DeviceActivityData>) async -> ActivitySummary {
        var summary = ActivitySummary()
        var byApp: [String: (TimeInterval, Int)] = [:]
        for await device in data {
            for await segment in device.activitySegments {
                summary.total += segment.totalActivityDuration
                for await category in segment.categories {
                    for await app in category.applications {
                        let name = app.application.localizedDisplayName ?? "Other"
                        let previous = byApp[name] ?? (0, 0)
                        byApp[name] = (previous.0 + app.totalActivityDuration, previous.1 + app.numberOfPickups)
                        summary.pickups += app.numberOfPickups
                        summary.notifications += app.numberOfNotifications
                    }
                }
            }
        }
        summary.apps = byApp.map { ActivitySummary.App(name: $0.key, duration: $0.value.0, pickups: $0.value.1) }
            .sorted { $0.duration > $1.duration }
            .prefix(8)
            .map { $0 }
        return summary
    }
}

struct TotalActivityView: View {
    let summary: ActivitySummary
    private let p = Palette.slate

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Self.hm(summary.total)).font(Typeface.display(40)).foregroundStyle(p.ink).monospacedDigit()
                Text("today").font(Typeface.body).foregroundStyle(p.ink2)
            }
            HStack(spacing: 24) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Pickups").font(Typeface.label).foregroundStyle(p.ink2)
                    Text("\(summary.pickups)").font(Typeface.display(24)).foregroundStyle(p.ink)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text("Notifications").font(Typeface.label).foregroundStyle(p.ink2)
                    Text("\(summary.notifications)").font(Typeface.display(24)).foregroundStyle(p.ink)
                }
            }
            Rectangle().fill(p.rule).frame(height: 1)
            let longest = max(summary.apps.first?.duration ?? 1, 1)
            ForEach(summary.apps) { app in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(app.name).font(Typeface.body).foregroundStyle(p.ink).lineLimit(1)
                        Spacer()
                        Text(Self.hm(app.duration)).font(.system(size: 14, design: .monospaced)).foregroundStyle(p.ink2)
                    }
                    GeometryReader { geo in
                        Rectangle().fill(p.ink).frame(width: geo.size.width * app.duration / longest, height: 4)
                    }
                    .frame(height: 4)
                }
            }
            if summary.apps.isEmpty {
                Text("No activity recorded yet today.").font(Typeface.body).foregroundStyle(p.ink2)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(p.surface)
    }

    static func hm(_ t: TimeInterval) -> String {
        let minutes = Int(t / 60)
        return minutes >= 60 ? "\(minutes / 60) h \(minutes % 60) m" : "\(minutes) m"
    }
}
