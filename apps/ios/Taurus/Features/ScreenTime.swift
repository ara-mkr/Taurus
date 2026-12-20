import SwiftUI

#if SCREEN_TIME
import DeviceActivity
import FamilyControls

struct ScreenTimeSection: View {
    @Environment(\.palette) private var p
    @ObservedObject private var center = AuthorizationCenter.shared
    @State private var problem: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Screen Time")
            if center.authorizationStatus == .approved {
                DeviceActivityReport(.totalActivity, filter: filter)
                    .frame(minHeight: 320)
                    .panel(padding: 0)
            } else {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Apple’s Screen Time report, kept on this iPhone.")
                        .font(Typeface.small)
                        .foregroundStyle(p.ink2)
                    Button("Allow Screen Time") {
                        Task {
                            do { try await center.requestAuthorization(for: .individual) }
                            catch { problem = error.localizedDescription }
                        }
                    }
                    .buttonStyle(.hard(.secondary))
                    if let problem {
                        Text(problem).font(Typeface.caption).foregroundStyle(p.signal)
                    }
                }
                .panel()
            }
        }
    }

    private var filter: DeviceActivityFilter {
        let today = Calendar.current.dateInterval(of: .day, for: Date()) ?? DateInterval(start: Date(), duration: 86_400)
        return DeviceActivityFilter(segment: .daily(during: today))
    }
}
#else
struct ScreenTimeSection: View {
    @Environment(\.palette) private var p

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Screen Time")
            Text("Screen Time is disabled in this build.")
                .font(Typeface.small)
                .foregroundStyle(p.ink2)
                .panel()
        }
    }
}
#endif
