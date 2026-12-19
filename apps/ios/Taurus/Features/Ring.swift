import SwiftUI

// Taurus calls you (docs/10-phone-app.md, "Ring: full screen in-app"): the whole screen goes Taurus red and pulses once
// every 1.6 s (still under Reduce Motion), with the two-tone alarm and a heavy tap per beep (RingAlert). "I'm on it"
// stops it on every device; "Snooze 5 min" rings again in five minutes; "Open" goes to the meeting or the email.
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
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.8).repeatForever(autoreverses: true), value: pulse)

            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .center, spacing: 10) {
                    TaurusMark(color: .white).frame(height: 20)
                    Text("Taurus").font(.system(size: 15, weight: .semibold))
                    Spacer()
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text(context.date.formatted(date: .omitted, time: .shortened))
                            .font(.system(size: 15, weight: .semibold).monospacedDigit())
                    }
                }

                Spacer(minLength: 24)

                Text(ring.reasonWords)
                    .font(.system(size: 18, weight: .semibold))
                    .opacity(0.85)
                    .padding(.bottom, 10)
                Text(ring.title)
                    .font(Typeface.display(40))
                    .lineLimit(5)
                    .minimumScaleFactor(0.6)
                    .fixedSize(horizontal: false, vertical: true)
                if !ring.detail.isEmpty {
                    Text(ring.detail)
                        .font(.system(size: 20))
                        .opacity(0.92)
                        .padding(.top, 12)
                        .fixedSize(horizontal: false, vertical: true)
                }

                Spacer(minLength: 24)

                VStack(spacing: 12) {
                    Button { model.answer(ring, snooze: false) } label: {
                        Text("I’m on it")
                            .font(.system(size: 19, weight: .bold))
                            .foregroundStyle(RingColors.red)
                            .frame(maxWidth: .infinity, minHeight: 64)
                            .background(Color.white)
                    }
                    HStack(spacing: 12) {
                        if let link = ring.url, let url = URL(string: link) {
                            Button {
                                model.answer(ring, snooze: false)
                                openURL(url)
                            } label: { outline("Open") }
                        }
                        Button { model.answer(ring, snooze: true) } label: { outline("Snooze 5 min") }
                    }
                }
                .buttonStyle(.plain)

                if let channels = ring.channels, !channels.isEmpty {
                    Text("Ringing on \(channels.joined(separator: ", ")).")
                        .font(.system(size: 15))
                        .opacity(0.85)
                        .padding(.top, 16)
                }
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 24)
            .padding(.vertical, 16)
        }
        .onAppear { pulse = true }
        .accessibilityElement(children: .contain)
    }

    private func outline(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 64)
            .overlay(Rectangle().stroke(Color.white, lineWidth: 2))
            .contentShape(Rectangle())
    }
}
