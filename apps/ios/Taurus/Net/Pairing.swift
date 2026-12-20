import Foundation
import CryptoKit
import Security

// Pairing with Taurus on your Mac, the same way the phone web app pairs (docs/10-phone-app.md): the Mac's Phone page
// shows a pairing link, http(s)://<Wi-Fi address>:<port>/?key=<key>. The app keeps the address and key in the Keychain
// and sends the key in the x-taurus-key header the server already accepts (apps/server/src/index.ts). Nothing leaves
// your Wi-Fi.
//
// HTTPS: while "Let my phone connect" is on, the Mac makes its own certificate authority and answers the phone on the
// HTTPS port (plain port + 1). Instead of asking you to install a profile, the app fetches that authority's certificate
// from http://<address>:<plain port>/taurus-ca.cer, shows its SHA-256 fingerprint for you to compare with the one on
// the Mac's Phone page, and then trusts only that authority, only for that address.

struct Pairing: Codable, Equatable {
    var base: URL
    var key: String
    var caDER: Data?

    var host: String { base.host ?? "" }
    var isSecure: Bool { base.scheme == "https" }
    var fingerprint: String? { caDER.map(Fingerprint.sha256) }
    var displayAddress: String {
        var s = host
        if let port = base.port { s += ":\(port)" }
        return s
    }
}

enum PairingLink {
    // Accepts the full pairing link, or an address typed by hand ("192.168.1.20:8787"). Returns the base and the key.
    static func parse(_ raw: String) -> (base: URL, key: String?)? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if !text.contains("://") { text = "http://" + text }
        guard let parts = URLComponents(string: text), let scheme = parts.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = parts.host, !host.isEmpty else { return nil }
        var base = URLComponents()
        base.scheme = scheme
        base.host = host
        base.port = parts.port
        guard let url = base.url else { return nil }
        let key = parts.queryItems?.first(where: { $0.name == "key" })?.value
        return (url, key?.isEmpty == false ? key : nil)
    }

    // Where the Mac serves its certificate authority in the clear: the plain http port, one below the HTTPS port.
    static func certificateURL(for base: URL) -> URL? {
        guard let host = base.host else { return nil }
        var c = URLComponents()
        c.scheme = "http"
        c.host = host
        c.port = base.scheme == "https" ? (base.port ?? 8788) - 1 : base.port
        c.path = "/taurus-ca.cer"
        return c.url
    }
}

enum Fingerprint {
    // Formatted like Node's X509Certificate.fingerprint256, which is what the Mac's Phone page shows: AB:CD:…
    static func sha256(_ der: Data) -> String {
        SHA256.hash(data: der).map { String(format: "%02X", $0) }.joined(separator: ":")
    }
}

enum PairingStore {
    private static let service = "taurus.pairing"

    static func load() -> Pairing? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(Pairing.self, from: data)
    }

    static func save(_ pairing: Pairing) {
        guard let data = try? JSONEncoder().encode(pairing) else { return }
        clear()
        // After first unlock, so Background App Refresh can check for rings while the phone is locked.
        let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                   kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, kSecValueData as String: data]
        SecItemAdd(item as CFDictionary, nil)
    }

    static func clear() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] as CFDictionary)
    }
}

// Trusts the paired Mac's own certificate authority for the paired address and nothing else. Every other host gets
// the system's normal checks.
final class PinnedTrust: NSObject, URLSessionTaskDelegate {
    private let host: String
    private let anchor: SecCertificate?

    init(pairing: Pairing) {
        host = pairing.host
        anchor = pairing.caDER.flatMap { SecCertificateCreateWithData(nil, $0 as CFData) }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        evaluate(challenge, completionHandler: completionHandler)
    }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        evaluate(challenge, completionHandler: completionHandler)
    }

    private func evaluate(_ challenge: URLAuthenticationChallenge,
                          completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust else { return completionHandler(.performDefaultHandling, nil) }
        guard challenge.protectionSpace.host == host, let anchor else { return completionHandler(.performDefaultHandling, nil) }
        SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString))
        SecTrustSetAnchorCertificates(trust, [anchor] as CFArray)
        SecTrustSetAnchorCertificatesOnly(trust, true)
        var error: CFError?
        if SecTrustEvaluateWithError(trust, &error) {
            completionHandler(.useCredential, URLCredential(trust: trust))
        } else {
            completionHandler(.cancelAuthenticationChallenge, nil)
        }
    }
}
