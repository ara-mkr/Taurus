import SwiftUI
import DeviceActivity

// The one Screen Time report Taurus shows: the app and its report extension (ScreenTimeReport/) must agree on its name.
extension DeviceActivityReport.Context {
    static let totalActivity = Self("Total Activity")
}
