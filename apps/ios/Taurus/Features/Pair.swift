import SwiftUI

// First run: pair this phone with Taurus on your Mac. Scan the code on the Mac's Phone page, or paste the link.
// With HTTPS on, the app shows the Mac's certificate fingerprint for you to compare before trusting it.
struct PairView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @State private var link = ""
    @State private var key = ""
    @State private var scanning = false
    @State private var working = false
    @State private var problem: String?
    @State private var pending: PendingPairing?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                TaurusMark().frame(height: 72).padding(.top, 40)
                Text("Pair with your Mac").font(Typeface.display(38)).foregroundStyle(p.ink).fixedSize(horizontal: false, vertical: true)
                Text("Taurus runs on your Mac. On the Mac, open Taurus, then Settings, then Phone, and turn on Let my phone connect. Scan the code shown there, or paste its link.")
                    .font(Typeface.body).foregroundStyle(p.ink2)

                Button("Scan the code") { scanning = true }.buttonStyle(.hard(.primary))

                VStack(alignment: .leading, spacing: 10) {
                    SectionLabel(text: "Or paste the link")
                    TextField("https://192.168.1.20:8788/?key=…", text: $link)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .hardField()
                    if needsKey {
                        TextField("Key from the Mac’s Phone page", text: $key)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.system(size: 17, design: .monospaced))
                            .hardField()
                    }
                    Button(working ? "Pairing" : "Pair") { Task { await begin(link) } }
                        .buttonStyle(.hard(.secondary))
                        .disabled(working || link.trimmingCharacters(in: .whitespaces).isEmpty)
                }

                if let problem {
                    Text(problem).font(Typeface.body).foregroundStyle(p.signal)
                }

                Text("The phone talks to your Mac over your Wi-Fi only. The key stays in this iPhone’s Keychain.")
                    .font(Typeface.meta).foregroundStyle(p.ink2)
            }
            .padding(.horizontal, 24)
            .padding(.bottom, 32)
        }
        .sheet(isPresented: $scanning) {
            QRScannerView { code in
                link = code
                Task { await begin(code) }
            }
            .environment(\.palette, p)
        }
        .sheet(item: $pending) { item in
            FingerprintCheck(pairing: item.pairing) { trusted in
                pending = nil
                if trusted {
                    Task { await finish(item.pairing) }
                } else {
                    problem = "Not paired. If the fingerprints don’t match, something else on this Wi-Fi may be answering for your Mac."
                }
            }
            .environment(\.palette, p)
            .interactiveDismissDisabled()
        }
    }

    private var needsKey: Bool {
        guard let parsed = PairingLink.parse(link) else { return false }
        return parsed.key == nil
    }

    private func begin(_ raw: String) async {
        problem = nil
        guard let parsed = PairingLink.parse(raw) else {
            problem = "That doesn’t look like the link from your Mac’s Phone page."
            return
        }
        let typed = key.trimmingCharacters(in: .whitespaces)
        guard let pairingKey = parsed.key ?? (typed.isEmpty ? nil : typed) else {
            problem = "The link has no key. Type the key shown under the pairing link on your Mac."
            return
        }
        working = true
        defer { working = false }
        if parsed.base.scheme == "https" {
            do {
                let authority = try await TaurusClient.fetchAuthority(for: parsed.base)
                pending = PendingPairing(pairing: Pairing(base: parsed.base, key: pairingKey, caDER: authority))
            } catch {
                problem = (error as? LocalizedError)?.errorDescription ?? "Couldn’t reach your Mac: \(error.localizedDescription)"
            }
        } else {
            await finish(Pairing(base: parsed.base, key: pairingKey, caDER: nil))
        }
    }

    private func finish(_ pairing: Pairing) async {
        working = true
        defer { working = false }
        do { try await model.pair(pairing) }
        catch { problem = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
    }
}

private struct PendingPairing: Identifiable {
    let pairing: Pairing
    var id: String { pairing.fingerprint ?? pairing.host }
}

// Compare the fingerprint with the one on the Mac's Phone page before this phone trusts the Mac's certificate.
private struct FingerprintCheck: View {
    @Environment(\.palette) private var p
    let pairing: Pairing
    let done: (Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Check it’s your Mac").font(Typeface.display(30)).foregroundStyle(p.ink).padding(.top, 24)
            Text("Your Mac’s Phone page shows a fingerprint under the certificate link. It should match this one exactly.")
                .font(Typeface.body).foregroundStyle(p.ink2)
            Text(groups).font(.system(size: 16, weight: .medium, design: .monospaced)).foregroundStyle(p.ink)
                .lineSpacing(6)
                .panel()
                .textSelection(.enabled)
            Text(pairing.displayAddress).font(Typeface.label).foregroundStyle(p.ink2)
            Spacer()
            Button("It matches") { done(true) }.buttonStyle(.hard(.primary))
            Button("It doesn’t match") { done(false) }.buttonStyle(.hard(.secondary))
        }
        .padding(24)
        .background(p.bg.ignoresSafeArea())
    }

    // AB:CD:EF:… in rows of eight pairs, easier to compare by eye.
    private var groups: String {
        let pairs = (pairing.fingerprint ?? "").split(separator: ":").map(String.init)
        return stride(from: 0, to: pairs.count, by: 8).map { pairs[$0..<min($0 + 8, pairs.count)].joined(separator: ":") }.joined(separator: "\n")
    }
}
