import SwiftUI

// Screen Time. Apple doesn't let any app read Screen Time numbers directly. What it allows, with the Family Controls
// entitlement, is to show Apple's own report inside the app: the report is drawn by Taurus's report extension
// (ScreenTimeReport/) in a sandbox that can't send anything anywhere, so the numbers are seen by you and never by
// Taurus or your Mac. Built only with the SCREEN_TIME flag (project.yml); see README.md for the entitlement.

#if SCREEN_TIME
import FamilyControls
import DeviceActivity

struct ScreenTimeSection: View {
    @Environment(\.palette) private var p
    @ObservedObject private var center = AuthorizationCenter.shared
    @State private var problem: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Screen Time", note: "Apple’s own report")
            if center.authorizationStatus == .approved {
                DeviceActivityReport(.totalActivity, filter: filter)
                    .frame(minHeight: 360)
                    .panel(padding: 0)
                Text("Drawn by iOS inside Taurus. Taurus and your Mac never see these numbers.")
                    .font(Typeface.meta).foregroundStyle(p.ink2)
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Today’s screen time, pickups and top apps, from Apple’s Screen Time.")
                        .font(Typeface.body).foregroundStyle(p.ink)
                    Text("iOS shows the report inside Taurus. Taurus and your Mac never see the numbers.")
                        .font(Typeface.body).foregroundStyle(p.ink2)
                    Button("Allow Screen Time") {
                        Task {
                            do { try await center.requestAuthorization(for: .individual) }
                            catch { problem = "Screen Time access didn’t go through: \(error.localizedDescription). It needs Apple’s Family Controls permission for this app (README)." }
                        }
                    }
                    .buttonStyle(.hard(.primary))
                    if let problem { Text(problem).font(Typeface.meta).foregroundStyle(p.signal) }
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
            Text("This build leaves Screen Time out. It needs Apple’s Family Controls entitlement; see the README to turn it on.")
                .font(Typeface.body).foregroundStyle(p.ink2)
                .panel()
        }
    }
}
#endif
