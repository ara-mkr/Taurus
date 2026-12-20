import PhotosUI
import SwiftUI
import UIKit

// MARK: - Model

@MainActor
final class AskModel: ObservableObject {
    struct Message: Identifiable {
        let id = UUID()
        var role: String
        var text: String
        var image: UIImage? = nil
        var steps: [String] = []
        var proposals: [Proposal] = []
        var failed: String? = nil
        var done = false
    }

    @Published var messages: [Message] = []
    @Published var draft = ""
    @Published var attachment: UIImage?
    @Published private(set) var busy = false
    weak var app: AppModel?
    let speaker = Speaker()
    private var current: Task<Void, Never>?

    func send(_ text: String? = nil, image: UIImage? = nil, spoken: Bool = false) {
        let words = (text ?? draft).trimmingCharacters(in: .whitespacesAndNewlines)
        let picture = image ?? attachment
        guard !busy, let client = app?.client, !words.isEmpty || picture != nil else { return }
        draft = ""
        attachment = nil
        let question = words.isEmpty ? "What is this?" : words
        let history = messages.filter { $0.failed == nil && !$0.text.isEmpty }.map { AskTurn(role: $0.role, text: $0.text) }
        let turns = Array((history + [AskTurn(role: "user", text: question)]).suffix(16))
        messages.append(Message(role: "user", text: question, image: picture))
        messages.append(Message(role: "assistant", text: ""))
        let index = messages.count - 1
        busy = true
        speaker.stop()
        let dataURL = picture.flatMap(ImageCoder.dataURL)
        current = Task { [weak self] in
            guard let self else { return }
            do {
                for try await event in client.ask(turns, image: dataURL, spoken: spoken) {
                    switch event {
                    case .text(let delta): self.messages[index].text += delta
                    case .reset: self.messages[index].text = ""
                    case .step(let step): self.messages[index].steps.append(step)
                    case .done(let answer):
                        self.messages[index].text = answer.text
                        self.messages[index].proposals = answer.proposals ?? []
                        for p in answer.proposals ?? [] { self.app?.upsert(p) }
                    case .failed(let why): self.messages[index].failed = why
                    }
                }
            } catch {
                if !Task.isCancelled {
                    self.messages[index].failed = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
                }
            }
            self.messages[index].done = true
            self.busy = false
            let reply = self.messages[index]
            if reply.failed == nil, spoken || (self.app?.settings.speakEveryAnswer ?? false) {
                await self.speaker.speak(reply.text, client: client)
            }
        }
    }

    func stop() {
        current?.cancel()
        current = nil
        busy = false
        if let last = messages.indices.last, messages[last].role == "assistant" { messages[last].done = true }
    }

    func update(_ p: Proposal) {
        for i in messages.indices {
            if let j = messages[i].proposals.firstIndex(where: { $0.id == p.id }) { messages[i].proposals[j] = p }
        }
    }

    func clear() {
        stop()
        speaker.stop()
        messages = []
        attachment = nil
    }
}

enum ImageCoder {
    static func dataURL(_ image: UIImage) -> String? {
        var side: CGFloat = 1600
        while side >= 400 {
            let scaled = resized(image, maxSide: side)
            for quality in [0.75, 0.6, 0.45] as [CGFloat] {
                if let jpeg = scaled.jpegData(compressionQuality: quality), jpeg.count < 3_000_000 {
                    return "data:image/jpeg;base64," + jpeg.base64EncodedString()
                }
            }
            side *= 0.7
        }
        return nil
    }

    static func resized(_ image: UIImage, maxSide: CGFloat) -> UIImage {
        let size = image.size
        let scale = min(1, maxSide / max(size.width, size.height))
        guard scale < 1 else { return image }
        let target = CGSize(width: size.width * scale, height: size.height * scale)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
    }
}

// MARK: - Screen

struct AskView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        AskScreen(ask: model.ask)
    }
}

private struct AskScreen: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject var ask: AskModel
    @Environment(\.palette) private var p
    @StateObject private var speech = SpeechInput()
    @State private var holding = false
    @State private var photo: PhotosPickerItem?
    @State private var choosingPhoto = false
    @State private var shooting = false
    @FocusState private var typing: Bool

    private let suggestions: [(String, String)] = [
        ("calendar", "What's on today?"),
        ("envelope", "Draft a reply to my last email"),
        ("bell", "Remind me at 5 to call mom"),
    ]

    private var hasTextOrAttachment: Bool {
        !ask.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || ask.attachment != nil
    }

    var body: some View {
        VStack(spacing: 0) {
            OfflineSlot().padding(.top, 4)
            topBar

            ScrollViewReader { reader in
                ScrollView {
                    if ask.messages.isEmpty {
                        emptyState
                    } else {
                        LazyVStack(alignment: .leading, spacing: 22) {
                            ForEach(ask.messages) { message in
                                MessageView(message: message)
                                    .id(message.id)
                                    .transition(.opacity.combined(with: .move(edge: .bottom)))
                            }
                            Color.clear.frame(height: 4).id("end")
                        }
                        .padding(.horizontal, 20)
                        .padding(.vertical, 12)
                    }
                }
                .scrollIndicators(.hidden)
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: ask.messages.last?.text) { _, _ in
                    withAnimation(.easeOut(duration: 0.14)) { reader.scrollTo("end", anchor: .bottom) }
                }
                .onChange(of: ask.messages.count) { _, _ in
                    withAnimation(.easeOut(duration: 0.14)) { reader.scrollTo("end", anchor: .bottom) }
                }
            }

            if ask.messages.isEmpty && !typing && ask.attachment == nil {
                suggestionRow
            }
            composer
        }
        .background(p.bg.ignoresSafeArea())
        .photosPicker(isPresented: $choosingPhoto, selection: $photo, matching: .images)
        .fullScreenCover(isPresented: $shooting) {
            CaptureView { image in
                withAnimation(Motion.spring) { ask.attachment = image }
                typing = true
            }
            .environment(\.palette, p)
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    withAnimation(Motion.spring) { ask.attachment = image }
                }
                photo = nil
            }
        }
    }

    private var topBar: some View {
        HStack(spacing: 8) {
            if ask.messages.isEmpty {
                Color.clear.frame(width: 44, height: 44)
            } else {
                IconButton(symbol: "square.and.pencil", label: "New chat") {
                    withAnimation(Motion.spring) { ask.clear() }
                }
            }
            Spacer()
            TaurusMark().frame(height: 18).opacity(ask.messages.isEmpty ? 0 : 1)
            Spacer()
            AvatarButton()
        }
        .padding(.horizontal, 16)
        .padding(.top, 4)
    }

    private var emptyState: some View {
        VStack(spacing: 20) {
            Spacer(minLength: 120)
            TaurusMark()
                .frame(height: 52)
            Text("What can I do?")
                .font(Typeface.display(30))
                .foregroundStyle(p.ink)
        }
        .frame(maxWidth: .infinity)
    }

    private var suggestionRow: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(suggestions, id: \.1) { symbol, prompt in
                    Button {
                        Haptic.selection()
                        ask.send(prompt)
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: symbol).font(Sym.font(13)).foregroundStyle(p.ink2)
                            Text(prompt).font(.system(size: 15)).foregroundStyle(p.ink)
                        }
                        .padding(.horizontal, 14)
                        .frame(height: 38)
                        .background(p.surface, in: Capsule())
                        .overlay(Capsule().stroke(p.hairline, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .disabled(model.client == nil || ask.busy)
                }
            }
            .padding(.horizontal, 16)
        }
        .scrollIndicators(.hidden)
        .padding(.bottom, 10)
        .transition(.opacity)
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let problem = speech.problem {
                Label(problem, systemImage: "mic.slash")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(p.ink2)
                    .padding(.horizontal, 8)
            }

            VStack(alignment: .leading, spacing: 10) {
                if let image = ask.attachment {
                    ZStack(alignment: .topTrailing) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(width: 64, height: 64)
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                        Button {
                            withAnimation(Motion.spring) { ask.attachment = nil }
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 22, height: 22)
                                .background(Color.black.opacity(0.7), in: Circle())
                        }
                        .buttonStyle(.plain)
                        .offset(x: 6, y: -6)
                        .accessibilityLabel("Remove photo")
                    }
                    .padding(.leading, 6)
                    .padding(.top, 6)
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
                }

                HStack(alignment: .bottom, spacing: 6) {
                    Menu {
                        Button { shooting = true } label: { Label("Camera", systemImage: "camera") }
                        Button { choosingPhoto = true } label: { Label("Photos", systemImage: "photo.on.rectangle") }
                    } label: {
                        Image(systemName: "plus")
                            .font(Sym.font(18))
                            .foregroundStyle(p.ink)
                            .frame(width: 38, height: 38)
                            .background(p.raised, in: Circle())
                            .contentShape(Circle())
                    }
                    .accessibilityLabel("Add photo")

                    if speech.listening {
                        Text(speech.transcript.isEmpty ? "Listening…" : speech.transcript)
                            .font(Typeface.body)
                            .foregroundStyle(p.accent)
                            .lineLimit(3)
                            .frame(maxWidth: .infinity, minHeight: 38, alignment: .leading)
                            .padding(.leading, 4)
                    } else {
                        TextField("Ask Taurus", text: $ask.draft, axis: .vertical)
                            .font(Typeface.body)
                            .foregroundStyle(p.ink)
                            .tint(p.accent)
                            .lineLimit(1...6)
                            .focused($typing)
                            .submitLabel(.send)
                            .onSubmit { ask.send() }
                            .padding(.vertical, 9)
                            .padding(.leading, 4)
                    }

                    trailingButton
                }
            }
            .padding(6)
            .glass(RoundedRectangle(cornerRadius: 26, style: .continuous))
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
        .animation(Motion.spring, value: ask.attachment != nil)
        .animation(Motion.spring, value: hasTextOrAttachment)
        .animation(Motion.spring, value: ask.busy)
    }

    @ViewBuilder private var trailingButton: some View {
        if ask.busy {
            Button {
                Haptic.selection()
                ask.stop()
            } label: {
                Image(systemName: "stop.fill")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(p.bg)
                    .frame(width: 38, height: 38)
                    .background(p.ink, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Stop")
            .transition(.scale.combined(with: .opacity))
        } else if hasTextOrAttachment {
            Button {
                Haptic.selection()
                ask.send()
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(p.onAccent)
                    .frame(width: 38, height: 38)
                    .background(p.accent, in: Circle())
            }
            .buttonStyle(.plain)
            .disabled(model.client == nil)
            .accessibilityLabel("Send")
            .transition(.scale.combined(with: .opacity))
        } else {
            micButton
                .transition(.scale.combined(with: .opacity))
        }
    }

    private var micButton: some View {
        let scale = speech.listening ? 1.1 + CGFloat(speech.level) * 0.35 : 1.0
        return Image(systemName: speech.listening ? "waveform" : "mic")
            .font(Sym.font(17))
            .foregroundStyle(speech.listening ? p.onAccent : p.ink)
            .frame(width: 38, height: 38)
            .background(speech.listening ? p.accent : Color.clear, in: Circle())
            .scaleEffect(scale)
            .animation(.easeOut(duration: 0.1), value: scale)
            .contentShape(Circle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { _ in
                        guard !holding, !ask.busy else { return }
                        holding = true
                        typing = false
                        ask.speaker.stop()
                        Haptic.selection()
                        Task { await speech.start() }
                    }
                    .onEnded { _ in
                        guard holding else { return }
                        holding = false
                        Task {
                            let heard = await speech.finish()
                            if !heard.isEmpty { ask.send(heard, spoken: true) }
                        }
                    }
            )
            .accessibilityLabel("Hold to talk")
            .accessibilityAddTraits(.isButton)
    }
}

private struct MessageView: View {
    @Environment(\.palette) private var p
    let message: AskModel.Message

    var body: some View {
        if message.role == "user" {
            HStack {
                Spacer(minLength: 56)
                VStack(alignment: .trailing, spacing: 6) {
                    if let image = message.image {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(maxWidth: 220, maxHeight: 220)
                            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                    }
                    if !message.text.isEmpty {
                        Text(message.text)
                            .font(Typeface.body)
                            .foregroundStyle(p.ink)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 11)
                            .background(p.raised, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    }
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                if !message.done && message.text.isEmpty && message.failed == nil {
                    HStack(spacing: 10) {
                        ThinkingMark()
                        Text(message.steps.last ?? "Thinking")
                            .font(.system(size: 15))
                            .foregroundStyle(p.ink2)
                            .lineLimit(1)
                            .contentTransition(.opacity)
                    }
                    .animation(.easeOut(duration: 0.2), value: message.steps.count)
                } else if !message.done, let step = message.steps.last {
                    HStack(spacing: 8) {
                        ThinkingMark()
                        Text(step).font(.system(size: 13)).foregroundStyle(p.ink2).lineLimit(1)
                    }
                }

                if !message.text.isEmpty {
                    Text(markdown(message.text))
                        .font(.system(size: 17))
                        .lineSpacing(3)
                        .foregroundStyle(p.ink)
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .animation(.easeOut(duration: 0.15), value: message.text)
                }

                if let failed = message.failed {
                    Label(failed, systemImage: "exclamationmark.triangle")
                        .font(.system(size: 15))
                        .foregroundStyle(p.ink2)
                }

                ForEach(message.proposals) { proposal in
                    ApprovalCard(proposal: proposal)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func markdown(_ text: String) -> AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
    }
}

// The mark breathing while Taurus works, in place of a spinner.
private struct ThinkingMark: View {
    @Environment(\.palette) private var p
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var on = false

    var body: some View {
        TaurusMark(color: p.accent)
            .frame(width: 22)
            .opacity(on ? 1 : 0.35)
            .scaleEffect(on ? 1 : 0.9)
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.8).repeatForever(autoreverses: true), value: on)
            .onAppear { on = true }
    }
}

// MARK: - Approval card

// Taurus never approves anything by itself: Approve fires only from the owner's tap on this card.
struct ApprovalCard: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    let proposal: Proposal
    @State private var working = false
    @State private var problem: String?

    var body: some View {
        Group {
            if !proposal.isPending {
                HStack(spacing: 10) {
                    Image(systemName: statusIcon)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(statusColor)
                    Text(collapsedText)
                        .font(Typeface.small.weight(.semibold))
                        .foregroundStyle(p.ink)
                    Spacer()
                }
                .panel()
                .transition(.opacity.combined(with: .scale(scale: 0.98)))
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 10) {
                        Image(systemName: appSymbol)
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(p.signal)
                            .frame(width: 30, height: 30)
                            .background(p.signal.opacity(0.15), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(proposal.title)
                                .font(Typeface.body.weight(.semibold))
                                .foregroundStyle(p.ink)
                                .fixedSize(horizontal: false, vertical: true)
                            if let to = proposal.to {
                                Text("To \(to)")
                                    .font(Typeface.small)
                                    .foregroundStyle(p.ink2)
                                    .lineLimit(1)
                            }
                        }
                        Spacer()
                    }

                    if let text = proposal.text, !text.isEmpty {
                        Text(text)
                            .font(Typeface.small)
                            .foregroundStyle(p.ink)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(p.raised, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    if let purchase = proposal.purchase {
                        row("Item", purchase.item)
                        row("From", purchase.place)
                        row("Total", purchase.total)
                    }

                    ForEach(proposal.lines ?? [], id: \.self) { line in
                        row(line.label, line.value)
                    }

                    if let items = proposal.items, !items.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach(items) { item in
                                Text(item.title).font(Typeface.small).foregroundStyle(p.ink)
                            }
                        }
                    }

                    if let caution = proposal.caution {
                        Text(caution)
                            .font(Typeface.caption.weight(.medium))
                            .foregroundStyle(p.signal)
                    }

                    HStack(spacing: 10) {
                        Button("Decline") { act(approve: false) }
                            .buttonStyle(.hard(.secondary, height: 46))
                        Button("Approve") { act(approve: true) }
                            .buttonStyle(.hard(.primary, height: 46))
                    }
                    .disabled(working)

                    if let problem {
                        Text(problem)
                            .font(Typeface.caption)
                            .foregroundStyle(p.signal)
                    }
                }
                .panel()
            }
        }
        .animation(Motion.spring, value: proposal.state)
    }

    private var appSymbol: String {
        let name = (proposal.app ?? proposal.kind).lowercased()
        if name.contains("mail") || name.contains("gmail") || name.contains("outlook") { return "envelope.fill" }
        if name.contains("slack") || name.contains("message") || name.contains("sms") { return "message.fill" }
        if name.contains("calendar") { return "calendar" }
        if proposal.purchase != nil || name.contains("buy") { return "cart.fill" }
        return "bolt.fill"
    }

    private var collapsedText: String {
        switch proposal.state {
        case "done": return "Sent"
        case "running": return "Approved"
        case "declined": return "Declined"
        case "expired": return "Expired"
        case "failed": return "Failed"
        default: return proposal.state.capitalized
        }
    }

    private var statusIcon: String {
        switch proposal.state {
        case "done", "running": return "checkmark.circle.fill"
        case "declined": return "xmark.circle.fill"
        case "failed", "expired": return "exclamationmark.circle.fill"
        default: return "checkmark.circle.fill"
        }
    }

    private var statusColor: Color {
        switch proposal.state {
        case "done", "running": return p.accent
        case "failed": return p.signal
        default: return p.ink2
        }
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label)
                .font(Typeface.caption)
                .foregroundStyle(p.ink2)
                .frame(width: 64, alignment: .leading)
            Text(value)
                .font(Typeface.small)
                .foregroundStyle(p.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func act(approve: Bool) {
        working = true
        problem = nil
        Task {
            let err = approve ? await model.approve(proposal) : await model.decline(proposal)
            if err == nil && approve { Haptic.success() }
            problem = err
            working = false
        }
    }
}
