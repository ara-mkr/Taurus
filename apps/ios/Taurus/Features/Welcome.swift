import SwiftUI

struct WelcomeView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @State private var working = false
    @State private var problem: String?

    var body: some View {
        ZStack {
            p.bg.ignoresSafeArea()
            VStack(spacing: 0) {
                Spacer()
                VStack(spacing: 18) {
                    TaurusMark()
                        .frame(height: 112)
                    Text("Taurus")
                        .font(Typeface.display(44))
                        .foregroundStyle(p.ink)
                    Text("Your AI, on your Mac and in your pocket.")
                        .font(Typeface.body)
                        .foregroundStyle(p.ink2)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 28)
                Spacer()
                Spacer()
                VStack(spacing: 14) {
                    if let problem {
                        Text(problem)
                            .font(Typeface.meta)
                            .foregroundStyle(p.signal)
                            .multilineTextAlignment(.center)
                    }
                    Button {
                        Task { await signIn() }
                    } label: {
                        HStack(spacing: 12) {
                            GoogleLogo()
                                .frame(width: 20, height: 20)
                            Text(working ? "Signing in…" : "Continue with Google")
                                .font(.system(size: 16, weight: .semibold))
                        }
                        .foregroundStyle(Color(hex: 0x111113))
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .background(Color.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .disabled(working)

                    Button("Use without an account") {
                        model.useWithoutAccount()
                    }
                    .font(Typeface.body)
                    .foregroundStyle(p.ink2)
                    .padding(.vertical, 8)
                    .buttonStyle(.plain)
                    .disabled(working)
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 36)
            }
        }
    }

    private func signIn() async {
        problem = nil
        working = true
        defer { working = false }
        do {
            try await model.signInWithGoogle()
        } catch CloudError.cancelled {
            return
        } catch {
            problem = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }
}

private struct GoogleLogo: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width
            let h = size.height
            let center = CGPoint(x: w / 2, y: h / 2)
            let radius = min(w, h) * 0.4
            let lineWidth = min(w, h) * 0.2

            func arc(start: Double, end: Double, color: Color) {
                var path = Path()
                path.addArc(center: center, radius: radius, startAngle: .degrees(start), endAngle: .degrees(end), clockwise: false)
                context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: lineWidth, lineCap: .butt))
            }

            arc(start: -45, end: 48, color: Color(hex: 0x4285F4))
            arc(start: 45, end: 150, color: Color(hex: 0x34A853))
            arc(start: 148, end: 215, color: Color(hex: 0xFBBC05))
            arc(start: 212, end: 318, color: Color(hex: 0xEA4335))

            var bar = Path()
            bar.move(to: CGPoint(x: center.x, y: center.y))
            bar.addLine(to: CGPoint(x: center.x + radius + lineWidth * 0.45, y: center.y))
            context.stroke(bar, with: .color(Color(hex: 0x4285F4)), style: StrokeStyle(lineWidth: lineWidth, lineCap: .butt))
        }
    }
}
