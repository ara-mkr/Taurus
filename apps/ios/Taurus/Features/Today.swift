import SwiftUI

struct TodayView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @Environment(\.openURL) private var openURL

    private var upcomingEvents: [CalendarEvent] {
        Array((model.dashboard?.schedule ?? [])
            .filter { ($0.startDate ?? .distantPast) > Date().addingTimeInterval(-3600) }
            .prefix(3))
    }

    private var inboxNeeds: [Need] {
        Array((model.dashboard?.needs ?? []).prefix(5))
    }

    private var visibleTodos: [TodoItem] {
        let open = model.todos.filter { !$0.done }
        let done = model.todos.filter { $0.done }.prefix(3)
        return open + done
    }

    private var upcomingReminders: [Reminder] {
        Array(model.reminders.filter { ($0.due ?? .distantPast) > Date() }.prefix(5))
    }

    private var nothing: Bool {
        model.approvals.isEmpty && model.brief == nil && visibleTodos.isEmpty && upcomingEvents.isEmpty && inboxNeeds.isEmpty && upcomingReminders.isEmpty
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                ScreenHeader(title: greeting, subtitle: Date().formatted(.dateTime.weekday(.wide).month(.abbreviated).day()))

                if !model.approvals.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        SectionHead(symbol: "hand.raised.fill", text: "Needs you", count: model.approvals.count, tint: p.signal)
                        ForEach(model.approvals) { proposal in
                            ApprovalCard(proposal: proposal)
                                .transition(.opacity.combined(with: .move(edge: .top)))
                        }
                    }
                    .animation(Motion.spring, value: model.approvals.map(\.id))
                }

                if model.brief != nil || !visibleTodos.isEmpty {
                    briefCard
                }

                if !upcomingEvents.isEmpty {
                    nextCard
                }

                if !inboxNeeds.isEmpty {
                    inboxCard
                }

                if !upcomingReminders.isEmpty {
                    remindersCard
                }

                if nothing {
                    VStack(spacing: 14) {
                        TaurusMark(color: p.ink2.opacity(0.5)).frame(height: 40)
                        Text(model.link == .online ? "All clear" : "Waiting for your Mac")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundStyle(p.ink2)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 120)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 32)
        }
        .scrollIndicators(.hidden)
        .statusBarFade()
        .background(p.bg.ignoresSafeArea())
        .refreshable { await model.refresh(full: true) }
    }

    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: Date())
        let name = model.account?.name?.split(separator: " ").first.map(String.init)
        let base: String
        switch hour {
        case 5..<12: base = "Morning"
        case 12..<17: base = "Afternoon"
        default: base = "Evening"
        }
        return name.map { "\(base), \($0)" } ?? "Good \(base.lowercased())"
    }

    private var briefCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHead(symbol: "sparkle", text: "Brief")
            VStack(alignment: .leading, spacing: 0) {
                if let brief = model.brief {
                    Text(brief.text)
                        .font(.system(size: 17, weight: .regular))
                        .lineSpacing(3)
                        .foregroundStyle(p.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(16)
                }

                if model.brief != nil && !visibleTodos.isEmpty {
                    Rectangle().fill(p.hairline).frame(height: 1)
                }

                ForEach(Array(visibleTodos.enumerated()), id: \.element.id) { index, todo in
                    Button {
                        Haptic.selection()
                        Task { await model.toggle(todo) }
                    } label: {
                        HStack(spacing: 12) {
                            ZStack {
                                Circle()
                                    .stroke(todo.done ? p.accent : p.ink2.opacity(0.6), lineWidth: 1.5)
                                    .frame(width: 22, height: 22)
                                if todo.done {
                                    Circle()
                                        .fill(p.accent)
                                        .frame(width: 22, height: 22)
                                    Image(systemName: "checkmark")
                                        .font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(p.onAccent)
                                }
                            }
                            .animation(Motion.spring, value: todo.done)

                            Text(todo.text)
                                .font(Typeface.body)
                                .foregroundStyle(todo.done ? p.ink2 : p.ink)
                                .strikethrough(todo.done)
                                .multilineTextAlignment(.leading)
                            Spacer()
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 14)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if index < visibleTodos.count - 1 {
                        Rectangle().fill(p.hairline).frame(height: 1).padding(.leading, 50)
                    }
                }
            }
            .panel(padding: 0)
        }
    }

    private var nextCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHead(symbol: "calendar", text: "Next")
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(upcomingEvents.enumerated()), id: \.element.id) { index, event in
                    HStack(spacing: 12) {
                        Text(event.allDay == true ? "All day" : (event.startDate?.formatted(date: .omitted, time: .shortened) ?? ""))
                            .font(.system(size: 15, weight: .medium))
                            .monospacedDigit()
                            .foregroundStyle(p.ink2)
                            .frame(width: 80, alignment: .leading)
                        Text(event.title)
                            .font(Typeface.body)
                            .foregroundStyle(p.ink)
                            .lineLimit(1)
                        Spacer()
                        if let join = event.joinUrl, let url = URL(string: join) {
                            Button { openURL(url) } label: {
                                Label("Join", systemImage: "video.fill")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(p.onAccent)
                                    .padding(.horizontal, 12)
                                    .frame(height: 30)
                                    .background(p.accent, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(16)
                    if index < upcomingEvents.count - 1 {
                        Rectangle().fill(p.hairline).frame(height: 1)
                    }
                }
            }
            .panel(padding: 0)
        }
    }

    private var inboxCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHead(symbol: "tray", text: "Inbox")
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(inboxNeeds.enumerated()), id: \.element.id) { index, need in
                    let sender = need.who ?? need.source
                    Button {
                        if let link = need.url, let url = URL(string: link) { openURL(url) }
                    } label: {
                        HStack(spacing: 12) {
                            Circle()
                                .fill(need.vip == true ? p.signal.opacity(0.2) : p.raised)
                                .frame(width: 36, height: 36)
                                .overlay {
                                    Text(initials(for: sender))
                                        .font(Typeface.caption.weight(.semibold))
                                        .foregroundStyle(need.vip == true ? p.signal : p.ink)
                                }
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text(sender)
                                        .font(Typeface.small.weight(.semibold))
                                        .foregroundStyle(p.ink)
                                    Spacer()
                                    Text(need.source)
                                        .font(Typeface.caption)
                                        .foregroundStyle(p.ink2)
                                }
                                Text(need.title)
                                    .font(Typeface.small)
                                    .foregroundStyle(p.ink2)
                                    .lineLimit(1)
                            }
                        }
                        .padding(16)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    if index < inboxNeeds.count - 1 {
                        Rectangle().fill(p.hairline).frame(height: 1).padding(.leading, 64)
                    }
                }
            }
            .panel(padding: 0)
        }
    }

    private var remindersCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHead(symbol: "bell", text: "Reminders")
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(upcomingReminders.enumerated()), id: \.element.id) { index, reminder in
                    HStack(spacing: 12) {
                        Text(reminder.due.map(Self.when) ?? "")
                            .font(.system(size: 15, weight: .medium))
                            .monospacedDigit()
                            .foregroundStyle(p.ink2)
                            .frame(width: 80, alignment: .leading)
                        Text(reminder.text)
                            .font(Typeface.body)
                            .foregroundStyle(p.ink)
                            .lineLimit(1)
                        Spacer()
                    }
                    .padding(16)
                    if index < upcomingReminders.count - 1 {
                        Rectangle().fill(p.hairline).frame(height: 1)
                    }
                }
            }
            .panel(padding: 0)
        }
    }

    private func initials(for name: String) -> String {
        let parts = name.split(separator: " ").prefix(2)
        let chars = parts.compactMap { $0.first }
        return chars.isEmpty ? "T" : String(chars).uppercased()
    }

    private static func when(_ date: Date) -> String {
        Calendar.current.isDateInToday(date)
            ? date.formatted(date: .omitted, time: .shortened)
            : date.formatted(.dateTime.weekday(.abbreviated).hour().minute())
    }
}
