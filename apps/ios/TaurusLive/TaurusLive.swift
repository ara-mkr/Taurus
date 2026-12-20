import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// The Dynamic Island and Lock Screen for "Taurus is working" (Shared/WorkActivity.swift). Little text: the job, who has
// it and where, and Stop. Tapping anywhere else opens Taurus.

@main
struct TaurusLiveBundle: WidgetBundle {
    var body: some Widget { TaurusWorkLive() }
}

private let ink = Color(red: 242 / 255, green: 244 / 255, blue: 247 / 255)
private let ink2 = Color(red: 154 / 255, green: 163 / 255, blue: 175 / 255)
private let night = Color(red: 11 / 255, green: 13 / 255, blue: 16 / 255)

private func colourOf(_ hex: String?) -> Color {
    guard let c = hex?.rgb else { return ink }
    return Color(red: c.0, green: c.1, blue: c.2)
}

/// The Taurus mark: two horns over a dot, drawn, not an icon font.
private struct Horns: View {
    var size: CGFloat = 16
    var body: some View {
        Canvas { ctx, s in
            let w = s.width, h = s.height
            var horns = Path()
            horns.move(to: CGPoint(x: w * 0.12, y: h * 0.12))
            horns.addQuadCurve(to: CGPoint(x: w * 0.5, y: h * 0.62), control: CGPoint(x: w * 0.12, y: h * 0.62))
            horns.addQuadCurve(to: CGPoint(x: w * 0.88, y: h * 0.12), control: CGPoint(x: w * 0.88, y: h * 0.62))
            ctx.stroke(horns, with: .color(ink), style: StrokeStyle(lineWidth: max(1.6, w * 0.13), lineCap: .round))
            ctx.fill(Path(ellipseIn: CGRect(x: w * 0.4, y: h * 0.74, width: w * 0.2, height: w * 0.2)), with: .color(ink))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

private struct HelperTag: View {
    let name: String
    let colour: String?
    var body: some View {
        Text(name).font(.system(size: 13, weight: .semibold)).foregroundStyle(night)
            .padding(.horizontal, 7).padding(.vertical, 1)
            .background(colourOf(colour), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            .lineLimit(1)
    }
}

private struct StopButton: View {
    let stopping: Bool
    var body: some View {
        Button(intent: StopWorkIntent()) {
            Text(stopping ? "Stopping" : "Stop").font(.system(size: 15, weight: .semibold)).foregroundStyle(night)
                .padding(.horizontal, 16).frame(height: 34)
                .background(ink, in: Capsule())
        }
        .buttonStyle(.plain)
        .disabled(stopping)
        .accessibilityLabel("Stop Taurus")
    }
}

struct TaurusWorkLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TaurusWorkAttributes.self) { context in
            // Lock Screen and the banner on phones without an island.
            let s = context.state
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Horns(size: 15)
                        Text("Taurus is working").font(.system(size: 13, weight: .semibold)).foregroundStyle(ink2)
                    }
                    Text(s.job).font(.system(size: 17, weight: .semibold)).foregroundStyle(ink).lineLimit(2)
                    HStack(spacing: 6) {
                        if let h = s.helper { HelperTag(name: h, colour: s.colour) }
                        Text(s.place).font(.system(size: 13)).foregroundStyle(ink2).lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                StopButton(stopping: s.stopping)
            }
            .padding(16)
            .activityBackgroundTint(night)
            .activitySystemActionForegroundColor(ink)
            .widgetURL(URL(string: "taurus://working"))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) { Horns(size: 16); Text("Working").font(.system(size: 13, weight: .semibold)).foregroundStyle(ink2) }
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let h = s.helper { HelperTag(name: h, colour: s.colour).padding(.trailing, 4) }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack(alignment: .center, spacing: 10) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(s.job).font(.system(size: 16, weight: .semibold)).foregroundStyle(ink).lineLimit(2)
                            Text(s.place).font(.system(size: 13)).foregroundStyle(ink2).lineLimit(1)
                        }
                        Spacer(minLength: 6)
                        StopButton(stopping: s.stopping)
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Horns(size: 15)
            } compactTrailing: {
                // The helper's colour, as on its cursor; the word says what's happening.
                Text(s.stopping ? "Stopping" : "Working").font(.system(size: 13, weight: .semibold)).foregroundStyle(colourOf(s.colour))
            } minimal: {
                Horns(size: 14)
            }
            .widgetURL(URL(string: "taurus://working"))
            .keylineTint(colourOf(s.colour))
        }
    }
}
