import SwiftUI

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
        VStack(spacing: 0) {
            Spacer()
            VStack(spacing: 18) {
                TaurusMark().frame(height: 64)
                Text("Connect your Mac")
                    .font(Typeface.display(32))
                    .foregroundStyle(p.ink)
                    .multilineTextAlignment(.center)
                Text("The code is in your Mac’s Phone settings.")
                    .font(.system(size: 15))
                    .foregroundStyle(p.ink2)
                    .multilineTextAlignment(.center)
            }
            Spacer()
            Spacer()

            VStack(spacing: 12) {
                if let problem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(p.signal)
                        .multilineTextAlignment(.center)
                }

                Button {
                    scanning = true
                } label: {
                    Label(working ? "Connecting…" : "Scan code", systemImage: "qrcode.viewfinder")
                }
                .buttonStyle(.hard(.primary))
                .disabled(working)

                TextField("", text: $link, prompt: Text("or paste link").foregroundStyle(p.ink2))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.go)
                    .onSubmit { Task { await begin(link) } }
                    .multilineTextAlignment(.center)
                    .hardField()

                if needsKey {
                    TextField("", text: $key, prompt: Text("Pairing key").foregroundStyle(p.ink2))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(Typeface.mono)
                        .submitLabel(.go)
                        .onSubmit { Task { await begin(link) } }
                        .multilineTextAlignment(.center)
                        .hardField()
                }
            }
            .padding(.bottom, 24)
        }
        .padding(.horizontal, 20)
        .background(p.bg.ignoresSafeArea())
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
                    problem = "Certificate fingerprint didn’t match."
                }
            }
            .environment(\.palette, p)
            .interactiveDismissDisabled()
            .presentationDetents([.medium, .large])
        }
    }

    private var needsKey: Bool {
        guard let parsed = PairingLink.parse(link) else { return false }
        return parsed.key == nil
    }

    private func begin(_ raw: String) async {
        problem = nil
        guard let parsed = PairingLink.parse(raw) else {
            problem = "Enter a valid pairing link from your Mac."
            return
        }
        let typed = key.trimmingCharacters(in: .whitespaces)
        guard let pairingKey = parsed.key ?? (typed.isEmpty ? nil : typed) else {
            problem = "Enter the pairing key shown on your Mac."
            return
        }
        working = true
        defer { working = false }
        if parsed.base.scheme == "https" {
            do {
                let authority = try await TaurusClient.fetchAuthority(for: parsed.base)
                pending = PendingPairing(pairing: Pairing(base: parsed.base, key: pairingKey, caDER: authority))
            } catch {
                problem = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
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

private struct FingerprintCheck: View {
    @Environment(\.palette) private var p
    let pairing: Pairing
    let done: (Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Verify your Mac")
                .font(Typeface.display(28))
                .foregroundStyle(p.ink)
                .padding(.top, 16)
            Text("Confirm this fingerprint matches your Mac.")
                .font(Typeface.small)
                .foregroundStyle(p.ink2)
            Text(groups)
                .font(Typeface.mono)
                .foregroundStyle(p.ink)
                .lineSpacing(6)
                .panel()
                .textSelection(.enabled)
            Spacer()
            Button("It matches") { done(true) }.buttonStyle(.hard(.primary))
            Button("Cancel") { done(false) }.buttonStyle(.hard(.secondary))
        }
        .padding(20)
        .background(p.bg.ignoresSafeArea())
    }

    private var groups: String {
        let pairs = (pairing.fingerprint ?? "").split(separator: ":").map(String.init)
        return stride(from: 0, to: pairs.count, by: 8).map { pairs[$0..<min($0 + 8, pairs.count)].joined(separator: ":") }.joined(separator: "\n")
    }
}
