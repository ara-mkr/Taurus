import ActivityKit
import AppIntents
import Foundation

// "Taurus is working" on the iPhone (December 20, 2026): the job Taurus is doing on the Mac, in the Dynamic Island and on
// the Lock Screen, with the same Stop as the notch, the dashboard and the bar on the window Taurus drives. Shared by the
// app (which starts, updates and ends the activity from the server's `work` event) and the TaurusLive extension (which
// draws it). Approvals never happen here: tapping anywhere but Stop opens the app.

struct TaurusWorkAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /// The job in a few words, as the owner asked it.
        var job: String
        /// "in opentable.com", "12 helpers out".
        var place: String
        /// The helper with the pointer, and its colour as "#RRGGBB": identity on its name tag, never state.
        var helper: String?
        var colour: String?
        var stopping = false
    }
    /// The server's id for this job, so a later state for another job starts a fresh activity.
    var id: String
    var since: Date
}

/// Stop, from the island or the Lock Screen. The system runs it in the app, which asks the Mac to stop; every surface
/// clears from the Mac's answer. The extension carries the same type but no way to reach the Mac.
struct StopWorkIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Stop Taurus"
    static var description = IntentDescription("Stops what Taurus is doing on your Mac.")
    static var isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await WorkStop.run()
        return .result()
    }
}

/// Filled in by the app at launch.
enum WorkStop {
    nonisolated(unsafe) static var handler: (@Sendable () async -> Void)?
    static func run() async { await handler?() }
}

extension String {
    /// "#RRGGBB" to its parts, or nil.
    var rgb: (Double, Double, Double)? {
        guard count == 7, hasPrefix("#"), let v = UInt32(dropFirst(), radix: 16) else { return nil }
        return (Double((v >> 16) & 0xFF) / 255, Double((v >> 8) & 0xFF) / 255, Double(v & 0xFF) / 255)
    }
}
