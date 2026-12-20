import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

struct CloudAccount: Codable, Equatable {
    let email: String
    let name: String?
    let picture: String?
    let createdAt: String?
    let lastSeenAt: String?
}

struct CloudDevice: Codable, Equatable, Identifiable {
    let id: String
    let kind: String
    let name: String
    let lan: [String]?
    let pairingKey: String?
    let fingerprint: String?
    let updatedAt: String?
}

struct AccountSession: Codable, Equatable {
    let token: String
    let account: CloudAccount
}

enum CloudError: LocalizedError {
    case notConfigured
    case cancelled
    case oauth(String)
    case server(String)
    case unauthorized
    case badResponse

    var errorDescription: String? {
        switch self {
        case .notConfigured: return "Google sign-in is not configured in this build."
        case .cancelled: return nil
        case .oauth(let msg): return msg
        case .server(let msg): return msg
        case .unauthorized: return "Your session expired. Sign in again."
        case .badResponse: return "Taurus Cloud sent an unexpected response."
        }
    }
}

enum CloudConfig {
    static var clientID: String? {
        let value = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String
        return value?.isEmpty == false ? value : nil
    }

    static var urlScheme: String? {
        guard let types = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]],
              let schemes = types.first?["CFBundleURLSchemes"] as? [String],
              let first = schemes.first, !first.isEmpty else { return nil }
        return first
    }

    static var cloudURL: URL? {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "TaurusCloudURL") as? String, !raw.isEmpty else { return nil }
        return URL(string: raw)
    }
}

enum AccountStore {
    private static let sessionService = "taurus.account"
    private static let deviceService = "taurus.device-id"

    static func load() -> AccountSession? {
        guard let data = readKeychain(service: sessionService) else { return nil }
        return try? JSONDecoder().decode(AccountSession.self, from: data)
    }

    static func save(_ session: AccountSession) {
        guard let data = try? JSONEncoder().encode(session) else { return }
        writeKeychain(service: sessionService, data: data)
    }

    static func clear() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: sessionService] as CFDictionary)
    }

    static func deviceID() -> String {
        if let data = readKeychain(service: deviceService),
           let existing = String(data: data, encoding: .utf8), !existing.isEmpty {
            return existing
        }
        let fresh = UUID().uuidString.lowercased()
        if let data = fresh.data(using: .utf8) {
            writeKeychain(service: deviceService, data: data)
        }
        return fresh
    }

    private static func readKeychain(service: String) -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess else { return nil }
        return item as? Data
    }

    private static func writeKeychain(service: String, data: Data) {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] as CFDictionary)
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: data,
        ]
        SecItemAdd(item as CFDictionary, nil)
    }
}

final class CloudClient {
    private let base: URL
    private let session: URLSession

    init(base: URL? = CloudConfig.cloudURL) throws {
        guard let base else { throw CloudError.notConfigured }
        self.base = base
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 20
        config.httpCookieStorage = nil
        session = URLSession(configuration: config)
    }

    deinit {
        session.invalidateAndCancel()
    }

    func authenticate(idToken: String) async throws -> AccountSession {
        struct Body: Encodable { let idToken: String }
        return try await send("/v1/auth/google", method: "POST", body: Body(idToken: idToken))
    }

    func registerPhone(token: String, id: String, name: String) async throws -> [CloudDevice] {
        struct Body: Encodable { let id: String; let kind = "phone"; let name: String }
        struct Response: Decodable { let devices: [CloudDevice] }
        let res: Response = try await send("/v1/devices", method: "POST", token: token, body: Body(id: id, name: name))
        return res.devices
    }

    func me(token: String) async throws -> (account: CloudAccount, devices: [CloudDevice]) {
        struct Response: Decodable { let account: CloudAccount; let devices: [CloudDevice] }
        let res: Response = try await send("/v1/me", method: "GET", token: token)
        return (res.account, res.devices)
    }

    private func send<T: Decodable>(_ path: String, method: String, token: String? = nil) async throws -> T {
        try await perform(makeRequest(path, method: method, token: token, bodyData: nil))
    }

    private func send<T: Decodable, B: Encodable>(_ path: String, method: String, token: String? = nil, body: B) async throws -> T {
        let data = try JSONEncoder().encode(body)
        return try await perform(makeRequest(path, method: method, token: token, bodyData: data))
    }

    private func makeRequest(_ path: String, method: String, token: String?, bodyData: Data?) -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: base)!.absoluteURL)
        r.httpMethod = method
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let bodyData {
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = bodyData
        }
        return r
    }

    private func perform<T: Decodable>(_ request: URLRequest) async throws -> T {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw CloudError.badResponse }
        if http.statusCode == 401 { throw CloudError.unauthorized }
        guard (200..<300).contains(http.statusCode) else {
            if let err = try? JSONDecoder().decode(ServerError.self, from: data) {
                throw CloudError.server(err.error)
            }
            throw CloudError.server("Taurus Cloud returned error \(http.statusCode).")
        }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw CloudError.badResponse }
    }
}

@MainActor
enum GoogleSignIn {
    private static var activeSession: ASWebAuthenticationSession?
    private static var activePresenter: PresentationAnchor?

    static func signIn() async throws -> String {
        guard let clientID = CloudConfig.clientID, let scheme = CloudConfig.urlScheme else {
            throw CloudError.notConfigured
        }
        let verifier = randomBase64URL(byteCount: 48)
        let challenge = sha256Base64URL(verifier)
        let state = randomBase64URL(byteCount: 24)
        let redirectURI = "\(scheme):/oauth2redirect"

        var authComponents = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        authComponents.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email profile"),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state),
        ]
        guard let authURL = authComponents.url else { throw CloudError.notConfigured }

        let callbackURL = try await runWebAuth(url: authURL, callbackScheme: scheme)
        let items = URLComponents(url: callbackURL, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let err = items.first(where: { $0.name == "error" })?.value {
            if err == "access_denied" { throw CloudError.cancelled }
            throw CloudError.oauth("Google sign-in failed (\(err)).")
        }
        guard items.first(where: { $0.name == "state" })?.value == state,
              let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty else {
            throw CloudError.oauth("Google sign-in did not return an authorization code.")
        }

        return try await exchangeCode(code, clientID: clientID, verifier: verifier, redirectURI: redirectURI)
    }

    private static func runWebAuth(url: URL, callbackScheme: String) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let presenter = PresentationAnchor()
            let auth = ASWebAuthenticationSession(url: url, callbackURLScheme: callbackScheme) { callbackURL, error in
                activeSession = nil
                activePresenter = nil
                if let callbackURL {
                    continuation.resume(returning: callbackURL)
                } else if let asError = error as? ASWebAuthenticationSessionError, asError.code == .canceledLogin {
                    continuation.resume(throwing: CloudError.cancelled)
                } else {
                    continuation.resume(throwing: CloudError.oauth(error?.localizedDescription ?? "Google sign-in was cancelled."))
                }
            }
            auth.presentationContextProvider = presenter
            auth.prefersEphemeralWebBrowserSession = false
            activeSession = auth
            activePresenter = presenter
            if !auth.start() {
                activeSession = nil
                activePresenter = nil
                continuation.resume(throwing: CloudError.oauth("Could not open Google sign-in."))
            }
        }
    }

    private static func exchangeCode(_ code: String, clientID: String, verifier: String, redirectURI: String) async throws -> String {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var body = URLComponents()
        body.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "code_verifier", value: verifier),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "grant_type", value: "authorization_code"),
        ]
        request.httpBody = body.percentEncodedQuery?.data(using: .utf8)

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw CloudError.oauth("Could not finish Google sign-in.")
        }
        struct TokenResponse: Decodable { let id_token: String? }
        guard let decoded = try? JSONDecoder().decode(TokenResponse.self, from: data),
              let idToken = decoded.id_token, !idToken.isEmpty else {
            throw CloudError.oauth("Google did not return an ID token.")
        }
        return idToken
    }

    private static func randomBase64URL(byteCount: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: byteCount)
        _ = SecRandomCopyBytes(kSecRandomDefault, byteCount, &bytes)
        return Data(bytes).base64URLEncoded()
    }

    private static func sha256Base64URL(_ text: String) -> String {
        Data(SHA256.hash(data: Data(text.utf8))).base64URLEncoded()
    }
}

private final class PresentationAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }
}

private extension Data {
    func base64URLEncoded() -> String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
