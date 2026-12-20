import SwiftUI

struct RingScreen: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL
    let ring: Ring
    @State private var pulse = false

    var body: some View {
        ZStack {
            (pulse ? RingColors.dim : RingColors.red)
                .ignoresSafeArea()
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: pulse)

            VStack(spacing: 0) {
                Spacer(minLength: 24)

                ZStack {
                    Circle()
                        .fill(Color.white.opacity(pulse ? 0.22 : 0.12))
                        .frame(width: 112, height: 112)
                        .scaleEffect(pulse ? 1.08 : 0.96)
                        .animation(reduceMotion ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: pulse)
                    TaurusMark(color: .white)
                        .frame(height: 44)
                }
                .padding(.bottom, 28)

                Text(ring.reasonWords.uppercased())
                    .font(.system(size: 13, weight: .semibold))
                    .tracking(1.4)
                    .foregroundStyle(.white.opacity(0.85))
                    .padding(.bottom, 10)

                Text(ring.title)
                    .font(Typeface.display(34))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .lineLimit(4)
                    .minimumScaleFactor(0.65)
                    .padding(.horizontal, 28)

                if !ring.detail.isEmpty {
                    Text(ring.detail)
                        .font(Typeface.body)
                        .foregroundStyle(.white.opacity(0.9))
                        .multilineTextAlignment(.center)
                        .padding(.top, 12)
                        .padding(.horizontal, 32)
                }

                Spacer()

                if let link = ring.url, let url = URL(string: link) {
                    Button("Open") {
                        model.answer(ring, snooze: false)
                        openURL(url)
                    }
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 24)
                    .padding(.vertical, 10)
                    .background(Color.white.opacity(0.16), in: Capsule())
                    .buttonStyle(.plain)
                    .padding(.bottom, 28)
                }

                HStack(spacing: 56) {
                    VStack(spacing: 10) {
                        Button { model.answer(ring, snooze: true) } label: {
                            Image(systemName: "moon.zzz.fill")
                                .font(.system(size: 26, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 76, height: 76)
                                .background(Color.white.opacity(0.22), in: Circle())
                        }
                        .buttonStyle(.plain)
                        Text("Snooze")
                            .font(Typeface.small.weight(.medium))
                            .foregroundStyle(.white.opacity(0.9))
                    }

                    VStack(spacing: 10) {
                        Button { model.answer(ring, snooze: false) } label: {
                            Image(systemName: "checkmark")
                                .font(.system(size: 28, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 76, height: 76)
                                .background(Color(hex: 0x34C759), in: Circle())
                        }
                        .buttonStyle(.plain)
                        Text("I’m on it")
                            .font(Typeface.small.weight(.medium))
                            .foregroundStyle(.white.opacity(0.9))
                    }
                }
                .padding(.bottom, 44)
            }
        }
        .onAppear { pulse = true }
        .accessibilityElement(children: .contain)
    }
}
