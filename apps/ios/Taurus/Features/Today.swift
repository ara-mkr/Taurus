import SwiftUI

// Today: what needs you first (approvals waiting), then the brief, what needs a reply, what's next and reminders.
// One column, the same order as the Mac's Home. Pull to refresh. A section built from sample data says so.
struct TodayView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @Environment(\.openURL) private var openURL

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                header
                if !model.approvals.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        SectionLabel(text: "Waiting for your OK", note: "\(model.approvals.count)")
                        ForEach(model.approvals) { ApprovalCard(proposal: $0) }
                    }
                }
                briefSection
                needsSection
                scheduleSection
                remindersSection
            }
            .padding(.horizontal, 20)
            .padding(.top, 16)
            .padding(.bottom, 32)
        }
        .refreshable { await model.refresh(full: true) }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                Text(greeting).font(Typeface.display(36)).foregroundStyle(p.ink).fixedSize(horizontal: false, vertical: true)
                Spacer()
                TaurusMark().frame(width: 44)
            }
            Text(Date().formatted(.dateTime.weekday(.wide).month(.wide).day()))
                .font(Typeface.label).foregroundStyle(p.ink2)
            Text(linkWords).font(Typeface.meta).foregroundStyle(model.link == .online ? p.ink2 : p.signal)
        }
    }

    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: Date())
        switch hour {
        case 5..<12: return "Good morning"
        case 12..<17: return "Good afternoon"
        default: return "Good evening"
        }
    }

    private var linkWords: String {
        let address = model.pairing?.displayAddress ?? "your Mac"
        switch model.link {
        case .online: return "Connected to \(address)"
        case .connecting, .unpaired: return "Connecting to \(address)"
        case .offline: return "Can’t reach \(address)"
        }
    }

    private func sample(_ section: String) -> String? {
        guard let state = model.dashboard?.sections?[section] else { return nil }
        return state.live ? nil : "Sample"
    }

    @ViewBuilder private var briefSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Brief", note: model.brief?.at.map { "Written \($0.formatted(date: .omitted, time: .shortened))" })
            VStack(alignment: .leading, spacing: 14) {
                if let brief = model.brief {
                    if let greeting = brief.greeting, !greeting.isEmpty {
                        Text(greeting).font(Typeface.title).foregroundStyle(p.ink)
                    }
                    Text(brief.text).font(Typeface.lead).foregroundStyle(p.ink).fixedSize(horizontal: false, vertical: true)
                    ForEach(brief.sections, id: \.self) { section in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(section.title).font(Typeface.label).foregroundStyle(p.ink2)
                            ForEach(section.items, id: \.self) { item in
                                Text(item).font(Typeface.body).foregroundStyle(p.ink).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                } else {
                    Text(model.link == .online ? "No brief yet today." : "The brief shows here once your Mac is reachable.")
                        .font(Typeface.body).foregroundStyle(p.ink2)
                }
            }
            .panel()
            todoList
        }
    }

    // The one to-do list the Mac, the brief and you share (GET /api/todos). Ticking one off changes only that list.
    @ViewBuilder private var todoList: some View {
        let open = model.todos.filter { !$0.done }
        let doneToday = model.todos.filter { $0.done }.prefix(3)
        if !model.todos.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array((open + doneToday).enumerated()), id: \.element.id) { index, todo in
                    Button { Task { await model.toggle(todo) } } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Rectangle()
                                .fill(todo.done ? p.ink : Color.clear)
                                .frame(width: 14, height: 14)
                                .overlay(Rectangle().stroke(p.ink, lineWidth: 1))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(todo.text).font(Typeface.body).foregroundStyle(todo.done ? p.ink2 : p.ink)
                                    .strikethrough(todo.done).multilineTextAlignment(.leading)
                                if let why = todo.why, !why.isEmpty, !todo.done {
                                    Text(why).font(Typeface.meta).foregroundStyle(p.ink2).multilineTextAlignment(.leading)
                                }
                            }
                            Spacer()
                        }
                        .padding(16)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(todo.done ? .isSelected : [])
                    if index < open.count + doneToday.count - 1 { Rectangle().fill(p.rule).frame(height: 1) }
                }
            }
            .panel(padding: 0)
        }
    }

    @ViewBuilder private var needsSection: some View {
        let needs = model.dashboard?.needs ?? []
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Needs a reply", note: sample("needs"))
            VStack(alignment: .leading, spacing: 0) {
                if needs.isEmpty {
                    Text("Nothing waiting.").font(Typeface.body).foregroundStyle(p.ink2).padding(16)
                }
                ForEach(Array(needs.prefix(6).enumerated()), id: \.element.id) { index, need in
                    Button {
                        if let link = need.url, let url = URL(string: link) { openURL(url) }
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(alignment: .firstTextBaseline) {
                                Text(need.who ?? need.source).font(Typeface.small.weight(.semibold)).foregroundStyle(p.ink)
                                if need.vip == true { Text("VIP").font(Typeface.label).foregroundStyle(p.signal) }
                                Spacer()
                                Text(need.source).font(Typeface.meta).foregroundStyle(p.ink2)
                            }
                            Text(need.title).font(Typeface.body).foregroundStyle(p.ink).multilineTextAlignment(.leading)
                            if let detail = need.detail, !detail.isEmpty {
                                Text(detail).font(Typeface.small).foregroundStyle(p.ink2).lineLimit(2).multilineTextAlignment(.leading)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(16)
                    }
                    .buttonStyle(.plain)
                    if index < min(needs.count, 6) - 1 { Rectangle().fill(p.rule).frame(height: 1) }
                }
            }
            .panel(padding: 0)
        }
    }

    @ViewBuilder private var scheduleSection: some View {
        let events = (model.dashboard?.schedule ?? []).filter { ($0.startDate ?? .distantPast) > Date().addingTimeInterval(-3600) }
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: "Next up", note: sample("schedule"))
            VStack(alignment: .leading, spacing: 0) {
                if events.isEmpty {
                    Text("Nothing on the calendar.").font(Typeface.body).foregroundStyle(p.ink2).padding(16)
                }
                ForEach(Array(events.prefix(6).enumerated()), id: \.element.id) { index, event in
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        Text(event.allDay == true ? "All day" : (event.startDate?.formatted(date: .omitted, time: .shortened) ?? ""))
                            .font(.system(size: 14, weight: .medium, design: .monospaced))
                            .foregroundStyle(p.ink2)
                            .frame(width: 70, alignment: .leading)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(event.title).font(Typeface.body).foregroundStyle(p.ink)
                            if let location = event.location, !location.isEmpty {
                                Text(location).font(Typeface.meta).foregroundStyle(p.ink2).lineLimit(1)
                            }
                        }
                        Spacer()
                        if let join = event.joinUrl, let url = URL(string: join) {
                            Button("Join") { openURL(url) }.buttonStyle(.hard(.accent, height: 32)).frame(width: 64)
                        }
                    }
                    .padding(16)
                    if index < min(events.count, 6) - 1 { Rectangle().fill(p.rule).frame(height: 1) }
                }
            }
            .panel(padding: 0)
        }
    }

    @ViewBuilder private var remindersSection: some View {
        let upcoming = model.reminders.filter { ($0.due ?? .distantPast) > Date() }
        if !upcoming.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                SectionLabel(text: "Reminders", note: "Ring on this phone too")
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(upcoming.prefix(6).enumerated()), id: \.element.id) { index, reminder in
                        HStack(alignment: .firstTextBaseline, spacing: 14) {
                            Text(reminder.due.map(Self.when) ?? "")
                                .font(.system(size: 14, weight: .medium, design: .monospaced))
                                .foregroundStyle(p.ink2)
                                .frame(width: 92, alignment: .leading)
                            Text(reminder.text).font(Typeface.body).foregroundStyle(p.ink)
                            Spacer()
                        }
                        .padding(16)
                        if index < min(upcoming.count, 6) - 1 { Rectangle().fill(p.rule).frame(height: 1) }
                    }
                }
                .panel(padding: 0)
            }
        }
    }

    private static func when(_ date: Date) -> String {
        Calendar.current.isDateInToday(date)
            ? date.formatted(date: .omitted, time: .shortened)
            : date.formatted(.dateTime.weekday(.abbreviated).hour().minute())
    }
}
