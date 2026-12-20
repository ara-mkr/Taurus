import Foundation

enum TaurusError: LocalizedError {
    case server(String)
    case unauthorized
    case unreachable(String)
    case badResponse

    var errorDescription: String? {
        switch self {
        case .server(let message): return message
        case .unauthorized: return "Your Mac didn’t accept this phone’s key. Pair again from the Phone page on your Mac."
        case .unreachable(let why): return "Can’t reach your Mac. Taurus runs on your Mac; open it there and check this phone is on the same Wi-Fi. (\(why))"
        case .badResponse: return "Your Mac sent something this app didn’t understand. Update Taurus on both."
        }
    }
}

// Talks to the Taurus server on the owner's Mac using the routes the phone web app already uses. Every request carries
// the pairing key (x-taurus-key) and, for writes, the x-taurus header the server requires (index.ts).
final class TaurusClient {
    let pairing: Pairing
    private let session: URLSession
    private let longSession: URLSession
    private let trust: PinnedTrust

    init(pairing: Pairing) {
        self.pairing = pairing
        trust = PinnedTrust(pairing: pairing)
        let quick = URLSessionConfiguration.ephemeral
        quick.timeoutIntervalForRequest = 20
        quick.httpCookieStorage = nil
        quick.waitsForConnectivity = false
        session = URLSession(configuration: quick, delegate: trust, delegateQueue: nil)
        let long = URLSessionConfiguration.ephemeral
        // The ring stream beats every 25 s; an answer may think quietly for a while between steps.
        long.timeoutIntervalForRequest = 300
        long.timeoutIntervalForResource = 24 * 3600
        long.httpCookieStorage = nil
        longSession = URLSession(configuration: long, delegate: trust, delegateQueue: nil)
    }

    deinit {
        session.invalidateAndCancel()
        longSession.invalidateAndCancel()
    }

    // MARK: Plumbing

    private func request(_ path: String, method: String = "GET", body: [String: Any]? = nil, accept: String = "application/json") -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: pairing.base)!.absoluteURL)
        r.httpMethod = method
        r.setValue(pairing.key, forHTTPHeaderField: "x-taurus-key")
        r.setValue(accept, forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        if method != "GET" { r.setValue("1", forHTTPHeaderField: "x-taurus") }
        if let body {
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        return r
    }

    private func send(_ r: URLRequest) async throws -> Data {
        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: r, delegate: trust) }
        catch { throw TaurusError.unreachable((error as NSError).localizedDescription) }
        try check(response, data)
        return data
    }

    private func check(_ response: URLResponse, _ data: Data?) throws {
        guard let http = response as? HTTPURLResponse else { throw TaurusError.badResponse }
        if http.statusCode == 401 { throw TaurusError.unauthorized }
        guard (200..<300).contains(http.statusCode) else {
            if let data, let e = try? JSONDecoder().decode(ServerError.self, from: data) { throw TaurusError.server(e.error) }
            throw TaurusError.server("Your Mac answered with error \(http.statusCode).")
        }
    }

    func get<T: Decodable>(_ path: String, as type: T.Type = T.self) async throws -> T {
        try decode(try await send(request(path)))
    }

    func post<T: Decodable>(_ path: String, _ body: [String: Any] = [:], as type: T.Type = T.self) async throws -> T {
        try decode(try await send(request(path, method: "POST", body: body)))
    }

    private func decode<T: Decodable>(_ data: Data) throws -> T {
        do { return try JSONDecoder().decode(T.self, from: data) } catch { throw TaurusError.badResponse }
    }

    // MARK: Routes

    func health() async throws -> HealthInfo { try await get("/api/health") }
    func dashboard(refresh: Bool = false) async throws -> Dashboard { try await get(refresh ? "/api/dashboard?refresh" : "/api/dashboard") }
    func reminders() async throws -> [Reminder] { (try await get("/api/windows", as: WindowsState.self)).reminders ?? [] }

    // The morning brief. nil on an older Mac without the route.
    func morning() async throws -> MorningResponse? {
        do { return try await get("/api/morning", as: MorningResponse.self) }
        catch TaurusError.server(let message) where message == "Not found" { return nil }
    }

    func todos() async throws -> [TodoItem] { (try await get("/api/todos", as: TodosResponse.self)).todos }

    // Ticking off your own to-do: changes only the list on your Mac, nothing goes out.
    func setTodo(_ id: String, done: Bool) async throws -> [TodoItem] {
        let data = try await send(request("/api/todos/\(id)", method: "PATCH", body: ["done": done]))
        let response: TodosResponse = try decode(data)
        return response.todos
    }

    func approvals() async throws -> [Proposal] {
        struct R: Decodable { let pending: [Proposal] }
        return (try await get("/api/approvals", as: R.self)).pending
    }

    // Only ever called from the owner's own tap on Approve. The digest ties the approval to the exact card he saw.
    func approve(_ p: Proposal) async throws -> Proposal {
        struct R: Decodable { let proposal: Proposal }
        return (try await post("/api/approvals/\(p.id)/approve", ["digest": p.digest, "via": "phone"], as: R.self)).proposal
    }

    func decline(_ p: Proposal) async throws -> Proposal {
        struct R: Decodable { let proposal: Proposal }
        return (try await post("/api/approvals/\(p.id)/decline", ["via": "phone"], as: R.self)).proposal
    }

    func activeRing() async throws -> Ring? {
        struct R: Decodable { let ring: Ring? }
        return (try await get("/api/ring/active", as: R.self)).ring
    }

    func answerRing(_ id: String, snooze: Bool) async throws -> Ring {
        struct R: Decodable { let ring: Ring }
        return (try await post("/api/ring/\(id)/\(snooze ? "snooze" : "ack")", as: R.self)).ring
    }

    // "Ring me now": the same test ring the Mac's Phone page sends.
    func testRing() async throws -> Ring {
        struct R: Decodable { let ring: Ring }
        return (try await post("/api/ring", [:], as: R.self)).ring
    }

    func speechState() async throws -> SpeechState { try await get("/api/speech") }

    // Taurus's own voice (Kokoro on the Mac): words in, a WAV back. Nothing leaves the Mac.
    func say(_ text: String) async throws -> Data {
        try await send(request("/api/speech/say", method: "POST", body: ["text": text], accept: "audio/wav"))
    }

    // MARK: Ask, streamed

    // POST /api/ask with stream: true answers in lines of JSON: text pieces, resets, steps, then done or error.
    // via "talk" marks a spoken question, so the Mac shows it in Taurus's notch like any other spoken ask.
    func ask(_ turns: [AskTurn], image: String? = nil, spoken: Bool = false) -> AsyncThrowingStream<AskEvent, Error> {
        var body: [String: Any] = ["turns": turns.map { ["role": $0.role, "text": $0.text] }, "stream": true, "via": spoken ? "talk" : "ask"]
        if let image { body["image"] = image }
        let r = request("/api/ask", method: "POST", body: body, accept: "application/x-ndjson")
        let session = longSession
        let trust = self.trust
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let (bytes, response): (URLSession.AsyncBytes, URLResponse)
                    do { (bytes, response) = try await session.bytes(for: r, delegate: trust) }
                    catch { throw TaurusError.unreachable((error as NSError).localizedDescription) }
                    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                        var data = Data()
                        for try await byte in bytes { data.append(byte) }
                        try self.check(response, data)
                    }
                    for try await line in bytes.lines {
                        guard let data = line.data(using: .utf8),
                              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                              let type = object["type"] as? String else { continue }
                        switch type {
                        case "text": continuation.yield(.text(object["delta"] as? String ?? ""))
                        case "reset": continuation.yield(.reset)
                        case "step": continuation.yield(.step(object["text"] as? String ?? ""))
                        case "error": continuation.yield(.failed(object["error"] as? String ?? "Taurus couldn’t answer."))
                        case "done":
                            if let answer = object["answer"], let raw = try? JSONSerialization.data(withJSONObject: answer),
                               let decoded = try? JSONDecoder().decode(AskAnswer.self, from: raw) {
                                continuation.yield(.done(decoded))
                            }
                        default: break
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    // MARK: Live events

    // GET /api/ring/stream: the server-sent events every open Taurus screen listens to. "ring" carries a Ring,
    // "approval" a Proposal; a new screen first gets every ring still ringing and every approval still waiting.
    func events() -> AsyncThrowingStream<(event: String, data: Data), Error> {
        let r = request("/api/ring/stream", accept: "text/event-stream")
        let session = longSession
        let trust = self.trust
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let (bytes, response): (URLSession.AsyncBytes, URLResponse)
                    do { (bytes, response) = try await session.bytes(for: r, delegate: trust) }
                    catch { throw TaurusError.unreachable((error as NSError).localizedDescription) }
                    try self.check(response, nil)
                    var event = "message"
                    // AsyncLineSequence drops blank lines, so each data line is dispatched with the event before it.
                    for try await line in bytes.lines {
                        if line.hasPrefix("event:") {
                            event = line.dropFirst(6).trimmingCharacters(in: .whitespaces)
                        } else if line.hasPrefix("data:") {
                            let payload = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                            continuation.yield((event, Data(payload.utf8)))
                            event = "message"
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    // MARK: Pairing helpers

    // Fetches the Mac's certificate authority over plain http, for the owner to compare fingerprints before trusting it.
    static func fetchAuthority(for base: URL) async throws -> Data {
        guard let url = PairingLink.certificateURL(for: base) else { throw TaurusError.badResponse }
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10
        let (data, response) = try await URLSession(configuration: config).data(from: url)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, !data.isEmpty else {
            throw TaurusError.server("Your Mac didn’t hand over its certificate. Turn on Let my phone connect on the Mac and try again.")
        }
        return data
    }
}
