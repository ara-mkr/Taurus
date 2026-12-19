import Foundation

// The server's own JSON, as apps/server/src/types.ts defines it. Only the fields the phone shows are decoded; anything
// else the server adds later is ignored, and most fields are optional so an older or newer Mac never breaks the phone.

struct ProposalLine: Codable, Hashable { let label: String; let value: String }

struct Proposal: Codable, Identifiable, Hashable {
    struct Purchase: Codable, Hashable { let item: String; let place: String; let total: String }
    struct Item: Codable, Hashable, Identifiable { let id: String; let title: String; let link: String?; let lines: [ProposalLine]? }

    let id: String
    let kind: String
    let app: String?
    let title: String
    let to: String?
    let text: String?
    let lines: [ProposalLine]?
    let purchase: Purchase?
    let caution: String?
    let editable: Bool?
    let from: String?
    let createdAt: String?
    let expiresAt: String?
    let state: String
    let digest: String
    let result: String?
    let open: String?
    let items: [Item]?

    var isPending: Bool { state == "pending" }
    var expires: Date? { expiresAt.flatMap(ISO.date) }
}

struct Ring: Codable, Identifiable, Hashable {
    let id: String
    let title: String
    let detail: String
    let reason: String // meeting | vip | manual | test
    let at: String
    let state: String  // ringing | acknowledged | snoozed | escalated
    let url: String?
    let channels: [String]?

    var isRinging: Bool { state == "ringing" || state == "escalated" }
    var reasonWords: String {
        switch reason {
        case "meeting": return "Meeting"
        case "vip": return "From a VIP"
        case "test": return "Test ring"
        default: return "Needs you"
        }
    }
}

struct AskTurn: Codable, Hashable { let role: String; let text: String }

struct AskAnswer: Codable { let provider: String?; let text: String; let proposals: [Proposal]? }

// One line of the streamed ask (index.ts, streamAsk): text pieces, a reset, steps, then done or error.
enum AskEvent {
    case text(String)
    case reset
    case step(String)
    case done(AskAnswer)
    case failed(String)
}

struct Need: Codable, Identifiable, Hashable {
    let id: String; let title: String; let who: String?; let detail: String?; let source: String; let at: String?; let url: String?; let vip: Bool?
}

struct CalendarEvent: Codable, Identifiable, Hashable {
    let id: String; let title: String; let start: String; let end: String; let allDay: Bool?; let location: String?; let joinUrl: String?; let url: String?; let source: String
    var startDate: Date? { ISO.date(start) }
}

struct BodyNumbers: Codable, Hashable {
    let recovery: Double?; let sleepMinutes: Double?; let hrv: Double?; let restingHr: Double?; let steps: Double?; let sources: [String]?
}

struct SectionState: Codable, Hashable { let live: Bool; let sources: [String]?; let errors: [String]? }

struct Dashboard: Codable {
    let generatedAt: String?
    let brief: String?
    let briefBy: String?
    let needs: [Need]?
    let schedule: [CalendarEvent]?
    let body: BodyNumbers?
    let sections: [String: SectionState]?
}

struct Reminder: Codable, Identifiable, Hashable {
    let id: String; let text: String; let dueAt: String; let repeat_: String?; let firedAt: String?
    enum CodingKeys: String, CodingKey { case id, text, dueAt, repeat_ = "repeat", firedAt }
    var due: Date? { ISO.date(dueAt) }
}

struct WindowsState: Codable { let reminders: [Reminder]? }

struct SpeechState: Codable { let status: String; let on: Bool? }

struct HealthInfo: Codable { let app: String; let version: String? }

// The morning brief (December 19, 2026). The main session is adding GET /api/brief with a to-do list; until it lands on
// this branch the phone falls back to the dashboard's brief line. TODO(brief): confirm the final shape once
// /api/brief is merged (expected: { text, todos: [{ id, text, done }], at }).
struct Brief: Codable {
    struct Todo: Codable, Identifiable, Hashable { let id: String; let text: String; let done: Bool? }
    let text: String
    let todos: [Todo]?
    let at: String?
}

struct ServerError: Codable { let error: String }

enum ISO {
    private static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f
    }()
    private static let plain = ISO8601DateFormatter()
    static func date(_ s: String) -> Date? { withFraction.date(from: s) ?? plain.date(from: s) }
}
