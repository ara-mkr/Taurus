import SwiftUI
import PhotosUI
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

    // Sends a question (typed, spoken or with a picture) and streams the answer in as Taurus writes it.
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
                if !Task.isCancelled { self.messages[index].failed = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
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

// Pictures go to the Mac as a data URL (the server takes PNG, JPEG or WebP under 4 MB, ai.ts imageParts).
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
    @FocusState private var typing: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text("Ask").font(Typeface.display(34)).foregroundStyle(p.ink)
                Spacer()
                if ask.busy {
                    Button("Stop") { ask.stop() }.buttonStyle(.hard(.secondary, height: 34)).frame(width: 80)
                } else if !ask.messages.isEmpty {
                    Button("Clear") { ask.clear() }.buttonStyle(.hard(.secondary, height: 34)).frame(width: 80)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 8)

            ScrollViewReader { reader in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 18) {
                        if ask.messages.isEmpty { emptyState }
                        ForEach(ask.messages) { message in
                            MessageView(message: message).id(message.id)
                        }
                        Color.clear.frame(height: 4).id("end")
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 12)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: ask.messages.last?.text) { _, _ in withAnimation(.easeOut(duration: 0.14)) { reader.scrollTo("end", anchor: .bottom) } }
                .onChange(of: ask.messages.count) { _, _ in withAnimation(.easeOut(duration: 0.14)) { reader.scrollTo("end", anchor: .bottom) } }
            }

            composer
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) { ask.attachment = image }
                photo = nil
            }
        }
    }

    private var emptyState: some View {
        VStack(alignment: .leading, spacing: 14) {
            TaurusMark().frame(height: 56).padding(.top, 24)
            Text("Ask Taurus anything.").font(Typeface.display(26)).foregroundStyle(p.ink)
            Text("Type, or hold the button below and talk. Anything Taurus wants to send, buy or post comes back here as a card, and waits for you.")
                .font(Typeface.body).foregroundStyle(p.ink2)
        }
    }

    private var composer: some View {
        VStack(spacing: 10) {
            if let problem = speech.problem {
                Text(problem).font(Typeface.meta).foregroundStyle(p.signal).frame(maxWidth: .infinity, alignment: .leading)
            }
            if let image = ask.attachment {
                HStack(spacing: 12) {
                    Image(uiImage: image).resizable().scaledToFill().frame(width: 56, height: 56).clipped()
                        .overlay(Rectangle().stroke(p.border, lineWidth: 1))
                    Text("Picture attached").font(Typeface.small).foregroundStyle(p.ink2)
                    Spacer()
                    Button("Remove") { ask.attachment = nil }.font(Typeface.small).foregroundStyle(p.ink)
                }
            }
            HStack(alignment: .bottom, spacing: 10) {
                TextField("Ask Taurus", text: $ask.draft, axis: .vertical)
                    .lineLimit(1...5)
                    .focused($typing)
                    .submitLabel(.send)
                    .onSubmit { ask.send() }
                    .padding(.vertical, 12)
                    .hardField()
                Button("Send") { ask.send() }
                    .buttonStyle(.hard(.primary))
                    .frame(width: 76)
                    .disabled(ask.busy || (ask.draft.trimmingCharacters(in: .whitespaces).isEmpty && ask.attachment == nil))
            }
            HStack(spacing: 10) {
                talkButton
                PhotosPicker(selection: $photo, matching: .images) {
                    Text("Photo")
                }
                .buttonStyle(.hard(.secondary))
                .frame(width: 92)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 12)
        .background(p.bg)
        .overlay(alignment: .top) { Rectangle().fill(p.rule).frame(height: 1) }
    }

    // Hold to talk: press and hold, speak, let go to send. The bars carry meaning: they move with your voice.
    private var talkButton: some View {
        HStack(spacing: 10) {
            LevelBars(level: speech.level, on: speech.listening)
            Text(speech.listening ? (speech.transcript.isEmpty ? "Listening" : speech.transcript) : "Hold to talk")
                .lineLimit(1)
                .truncationMode(.head)
        }
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(speech.listening ? p.onAccent : p.ink)
        .frame(maxWidth: .infinity, minHeight: 48)
        .padding(.horizontal, 12)
        .background(speech.listening ? p.accent : p.surface)
        .overlay(Rectangle().stroke(speech.listening ? p.accent : p.border, lineWidth: 1))
        .background(Rectangle().fill(p.shadow).offset(x: holding ? 1 : 3, y: holding ? 1 : 3))
        .offset(x: holding ? 2 : 0, y: holding ? 2 : 0)
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    guard !holding, !ask.busy else { return }
                    holding = true
                    typing = false
                    ask.speaker.stop()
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

private struct LevelBars: View {
    let level: Float
    let on: Bool
    private let weights: [CGFloat] = [0.55, 1, 0.8, 0.45]
    private let resting: [CGFloat] = [6, 12, 9, 5]

    var body: some View {
        HStack(alignment: .center, spacing: 2) {
            ForEach(0..<4, id: \.self) { i in
                Rectangle()
                    .frame(width: 3, height: on ? max(4, 18 * CGFloat(level) * weights[i]) : resting[i])
            }
        }
        .frame(width: 20, height: 18)
        .animation(.easeOut(duration: 0.09), value: level)
    }
}

private struct MessageView: View {
    @Environment(\.palette) private var p
    let message: AskModel.Message

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(message.role == "user" ? "You" : "Taurus").font(Typeface.label).foregroundStyle(p.ink2)
            if let image = message.image {
                Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 220)
                    .overlay(Rectangle().stroke(p.border, lineWidth: 1))
            }
            if message.role == "assistant", !message.done {
                ForEach(Array(message.steps.suffix(3).enumerated()), id: \.offset) { _, step in
                    Text(step).font(Typeface.label).foregroundStyle(p.ink2)
                }
                if message.text.isEmpty && message.failed == nil {
                    Text("Thinking").font(Typeface.body).foregroundStyle(p.ink2)
                }
            }
            if !message.text.isEmpty {
                Text(markdown(message.text))
                    .font(message.role == "user" ? Typeface.lead.weight(.medium) : Typeface.lead)
                    .foregroundStyle(p.ink)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let failed = message.failed {
                Text(failed).font(Typeface.body).foregroundStyle(p.signal)
            }
            ForEach(message.proposals) { proposal in
                ApprovalCard(proposal: proposal)
            }
        }
    }

    private func markdown(_ text: String) -> AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
    }
}

// MARK: - Approval card

// Everything that will go out, shown exactly as it will run (types.ts Proposal). Taurus never approves anything by
// itself: Approve is the owner's own tap, and the server checks the digest so a card that changed can't be approved.
struct ApprovalCard: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    let proposal: Proposal
    @State private var working = false
    @State private var problem: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(proposal.isPending ? "Waiting for your OK" : stateWords)
                    .font(Typeface.label)
                    .foregroundStyle(proposal.isPending ? p.signal : p.ink2)
                Spacer()
                if let app = proposal.app { Text(app).font(Typeface.meta).foregroundStyle(p.ink2) }
            }
            Text(proposal.title).font(Typeface.title).foregroundStyle(p.ink).fixedSize(horizontal: false, vertical: true)
            if let to = proposal.to { row("To", to) }
            if let text = proposal.text, !text.isEmpty {
                Text(text)
                    .font(Typeface.body)
                    .foregroundStyle(p.ink)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(p.bg)
                    .overlay(Rectangle().stroke(p.rule, lineWidth: 1))
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let purchase = proposal.purchase {
                row("Item", purchase.item)
                row("From", purchase.place)
                row("Total", purchase.total)
            }
            ForEach(proposal.lines ?? [], id: \.self) { line in row(line.label, line.value) }
            if let items = proposal.items, !items.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(items) { item in
                        Text(item.title).font(Typeface.body).foregroundStyle(p.ink)
                    }
                }
            }
            if let caution = proposal.caution {
                Text(caution).font(Typeface.body.weight(.medium)).foregroundStyle(p.signal)
            }
            if proposal.isPending {
                if let expires = proposal.expires {
                    Text("Expires at \(expires.formatted(date: .omitted, time: .shortened))").font(Typeface.meta).foregroundStyle(p.ink2)
                }
                HStack(spacing: 12) {
                    Button("Decline") { act(approve: false) }.buttonStyle(.hard(.secondary))
                    Button("Approve") { act(approve: true) }.buttonStyle(.hard(.primary))
                }
                .disabled(working)
            } else if let result = proposal.result {
                Text(result).font(Typeface.body).foregroundStyle(p.ink2)
            }
            if let problem {
                Text(problem).font(Typeface.meta).foregroundStyle(p.signal)
            }
        }
        .panel()
        .overlay(alignment: .leading) {
            if proposal.isPending { Rectangle().fill(p.signal).frame(width: 3) }
        }
    }

    private var stateWords: String {
        switch proposal.state {
        case "running": return "Approved, running"
        case "done": return "Done"
        case "failed": return "Didn’t go through"
        case "declined": return "Declined"
        case "expired": return "Expired"
        default: return proposal.state.capitalized
        }
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label).font(Typeface.meta).foregroundStyle(p.ink2).frame(width: 64, alignment: .leading)
            Text(value).font(Typeface.body).foregroundStyle(p.ink).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func act(approve: Bool) {
        working = true
        problem = nil
        Task {
            problem = approve ? await model.approve(proposal) : await model.decline(proposal)
            working = false
        }
    }
}
