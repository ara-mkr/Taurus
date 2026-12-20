#if DEBUG
import Foundation
import UIKit

// Sample data for screenshots in the Simulator. Launch with `-demo` plus any of:
// -demoTab today|ask|health, -demoChat, -demoOffline, -demoRing, -demoSettings, -demoEmpty, -demoWelcome, -demoPair.
// Never compiled into a release build.
enum Demo {
    private static let args = ProcessInfo.processInfo.arguments
    static let active = args.contains("-demo")
    static let offline = args.contains("-demoOffline")
    static let chat = args.contains("-demoChat")
    static let ringing = args.contains("-demoRing")
    static let settings = args.contains("-demoSettings")
    static let empty = args.contains("-demoEmpty")
    static let welcome = args.contains("-demoWelcome")
    static let pair = args.contains("-demoPair")
    static var tab: AppModel.Tab? {
        guard let i = args.firstIndex(of: "-demoTab"), i + 1 < args.count else { return nil }
        return AppModel.Tab.allCases.first { $0.rawValue.lowercased() == args[i + 1].lowercased() }
    }

    private static func decode<T: Decodable>(_ json: String) -> T {
        try! JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private static func iso(_ minutes: Double) -> String {
        ISO8601DateFormatter().string(from: Date().addingTimeInterval(minutes * 60))
    }

    static var approvals: [Proposal] {
        if empty { return [] }
        return [decode("""
        {"id":"p1","kind":"email","app":"Gmail","title":"Reply to Priya","to":"priya@studio.co",
         "text":"Thursday at 3 works. I’ll bring the revised deck.","state":"pending","digest":"d1"}
        """)]
    }

    static var dashboard: Dashboard {
        if empty { return decode("{}") }
        return decode("""
        {"schedule":[
          {"id":"e1","title":"Design review","start":"\(iso(25))","end":"\(iso(55))","joinUrl":"https://meet.google.com/abc","source":"google"},
          {"id":"e2","title":"Lunch with Sam","start":"\(iso(150))","end":"\(iso(210))","source":"google"},
          {"id":"e3","title":"Gym","start":"\(iso(420))","end":"\(iso(480))","source":"google"}],
         "needs":[
          {"id":"n1","title":"Contract redlines for Friday","who":"Maya Chen","source":"Gmail","vip":true},
          {"id":"n2","title":"Can you look at the launch copy?","who":"Jordan Lee","source":"Slack"},
          {"id":"n3","title":"Your order has shipped","who":"Apple","source":"Gmail"}]}
        """)
    }

    static var brief: BriefSource.Result? {
        if empty { return nil }
        return BriefSource.Result(greeting: nil, text: "Light morning. Design review in 25 minutes, then lunch with Sam. Maya needs the redlines by Friday.", sections: [], at: Date(), hour: 7, minute: 30)
    }

    static var reminders: [Reminder] {
        if empty { return [] }
        return [decode("""
        {"id":"r1","text":"Call mom","dueAt":"\(iso(300))"}
        """)]
    }

    static var todos: [TodoItem] {
        if empty { return [] }
        return [
            decode(#"{"id":"t1","text":"Send Maya the redlines","done":false}"#),
            decode(#"{"id":"t2","text":"Book flights for March","done":false}"#),
            decode(#"{"id":"t3","text":"Renew passport","done":true}"#),
        ]
    }

    static var ring: Ring {
        decode("""
        {"id":"ring1","title":"Design review","detail":"Starts in 2 minutes","reason":"meeting","at":"\(iso(0))","state":"ringing","url":"https://meet.google.com/abc"}
        """)
    }

    @MainActor static func messages(_ proposal: Proposal?) -> [AskModel.Message] {
        var a = AskModel.Message(role: "assistant", text: "Priya asked if Thursday works for the deck review. You’re free 2–5pm, so I drafted a yes.")
        a.done = true
        a.proposals = proposal.map { [$0] } ?? []
        var b = AskModel.Message(role: "assistant", text: "**Design review** at 10:30, **lunch with Sam** at 12:30, gym at 6. Nothing else needs you before noon.")
        b.done = true
        return [
            AskModel.Message(role: "user", text: "What’s on today?"),
            b,
            AskModel.Message(role: "user", text: "Reply to Priya, say Thursday works"),
            a,
        ]
    }
}
#endif
