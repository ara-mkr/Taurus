import ActivityKit
import Foundation
import SwiftUI

// What Taurus is doing on the Mac (the server's work.ts, December 20, 2026), on this iPhone: a Live Activity in the
// Dynamic Island and on the Lock Screen while a job runs, and a strip at the top of the app. Both come from the `work`
// event on the same live stream the rings use, and both end the moment the Mac says the job stopped, wherever Stop was
// pressed. Stop here asks the Mac; nothing is approved from the island.

struct WorkNow: Codable, Equatable {
    struct Helper: Codable, Equatable { let name: String; let colour: String }
    let id: String
    let job: String
    let kind: String
    let `where`: String?
    let helper: Helper?
    let helpers: Int?
    let since: String

    /// "in opentable.com", "12 helpers out".
    var place: String {
        if kind == "swarm" { return "\(helpers.map(String.init) ?? "Several") helpers out" }
        if let w = `where`, !w.isEmpty { return "in \(w)" }
        return kind == "app" ? "in an app" : "in its browser"
    }
}

struct WorkState: Codable, Equatable {
    let now: WorkNow?
    let seq: Int
}

@MainActor
final class LiveWork: ObservableObject {
    static let shared = LiveWork()
    @Published private(set) var now: WorkNow?
    @Published private(set) var stopping = false
    private var seq = -1
    private var activity: Activity<TaurusWorkAttributes>?

    /// A `work` event from the Mac.
    func apply(_ data: Data) {
        guard let state = try? JSONDecoder().decode(WorkState.self, from: data) else { return }
        apply(state)
    }

    func apply(_ state: WorkState) {
        // A reconnect starts the count again from the Mac's own number; an older message never wins otherwise.
        if state.seq < seq, state.seq > 1 { return }
        seq = state.seq
        if state.now?.id != now?.id { stopping = false }
        now = state.now
        Task { await show(state.now) }
    }

    /// A new connection: the Mac sends its current state first.
    func reconnected() { seq = -1 }

    /// Stop, from the app's strip or the island (StopWorkIntent). Every surface clears when the Mac answers.
    func stop() async {
        guard now != nil, let client = AppModel.shared.client else { return }
        stopping = true
        await show(now)
        struct Reply: Decodable { let work: WorkState }
        if let reply = try? await client.post("/api/work/stop", ["from": "phone"], as: Reply.self) {
            apply(reply.work)
        } else {
            stopping = false
            await show(now)
            AppModel.shared.notice = "Couldn’t reach your Mac to stop Taurus."
        }
    }

    private func content(_ n: WorkNow) -> ActivityContent<TaurusWorkAttributes.ContentState> {
        let state = TaurusWorkAttributes.ContentState(job: n.job, place: n.place, helper: n.helper?.name, colour: n.helper?.colour, stopping: stopping)
        // If the Mac goes quiet (this app asleep, no news), the system shows it as out of date after a while.
        return ActivityContent(state: state, staleDate: Date().addingTimeInterval(15 * 60))
    }

    private func show(_ n: WorkNow?) async {
        // Adopt one left over from before the app last quit.
        if activity == nil { activity = Activity<TaurusWorkAttributes>.activities.first }
        guard let n else {
            for a in Activity<TaurusWorkAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
            activity = nil
            return
        }
        if let a = activity, a.attributes.id == n.id, a.activityState == .active {
            await a.update(content(n))
            return
        }
        for a in Activity<TaurusWorkAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
        activity = nil
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let since = ISO8601DateFormatter().date(from: n.since) ?? Date()
        activity = try? Activity.request(attributes: TaurusWorkAttributes(id: n.id, since: since), content: content(n), pushType: nil)
    }
}

/// The strip at the top of the app while Taurus works on the Mac: the job, who has it, and Stop.
struct WorkingStrip: View {
    @ObservedObject var work = LiveWork.shared
    @Environment(\.palette) private var p

    var body: some View {
        if let n = work.now {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(n.job).font(.system(size: 15, weight: .semibold)).foregroundStyle(p.ink).lineLimit(1)
                    HStack(spacing: 6) {
                        if let h = n.helper {
                            Text(h.name).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(hex: 0x0B0D10))
                                .padding(.horizontal, 7).padding(.vertical, 1)
                                .background(h.colour.rgb.map { Color(red: $0.0, green: $0.1, blue: $0.2) } ?? p.ink, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                        }
                        Text(n.place).font(.system(size: 13)).foregroundStyle(p.ink2).lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                Button { Task { await work.stop() } } label: {
                    Text(work.stopping ? "Stopping" : "Stop").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color(hex: 0x0B0D10))
                        .padding(.horizontal, 16).frame(height: 34)
                        .background(p.ink, in: Capsule())
                }
                .buttonStyle(.plain)
                .disabled(work.stopping)
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
            .background(p.surface)
            .overlay(alignment: .bottom) { Rectangle().fill(p.hairline).frame(height: 0.5) }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Taurus is working: \(n.job)")
        }
    }
}
