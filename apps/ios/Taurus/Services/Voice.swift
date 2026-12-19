import Foundation
import Speech
import AVFoundation

// Hold to talk: Apple's speech recognition, on the iPhone itself whenever the phone supports it (no audio leaves the
// phone; only the words go to your Mac as the question).
@MainActor
final class SpeechInput: ObservableObject {
    @Published var transcript = ""
    @Published var listening = false
    @Published var level: Float = 0
    @Published var problem: String?

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))

    private func authorize() async -> Bool {
        let speech = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0 == .authorized) }
        }
        guard speech else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }

    func start() async {
        problem = nil
        guard await authorize() else {
            problem = "Allow the microphone and speech recognition for Taurus in the iPhone’s Settings."
            return
        }
        guard let recognizer, recognizer.isAvailable else {
            problem = "Speech recognition isn’t available right now. Type instead."
            return
        }
        cancel()
        transcript = ""
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker])
            try session.setActive(true, options: .notifyOthersOnDeactivation)
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else {
                problem = "This device has no microphone Taurus can use."
                return
            }
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
            request.addsPunctuation = true
            self.request = request
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
                request.append(buffer)
                let level = Self.rms(buffer)
                Task { @MainActor in self?.level = level }
            }
            engine.prepare()
            try engine.start()
            task = recognizer.recognitionTask(with: request) { [weak self] result, _ in
                guard let result else { return }
                let text = result.bestTranscription.formattedString
                Task { @MainActor in self?.transcript = text }
            }
            listening = true
        } catch {
            problem = "The microphone didn’t start: \(error.localizedDescription)"
            cancel()
        }
    }

    // Stop listening and hand back what was heard, after a short wait for the last words to settle.
    func finish() async -> String {
        guard listening else { return transcript }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        listening = false
        level = 0
        try? await Task.sleep(nanoseconds: 450_000_000)
        task?.finish()
        task = nil
        request = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        return transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func cancel() {
        if engine.isRunning { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
        task?.cancel(); task = nil
        request = nil
        listening = false
        level = 0
    }

    nonisolated private static func rms(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += data[i] * data[i] }
        let value = sqrt(sum / Float(buffer.frameLength))
        return min(1, value * 12)
    }
}

// Spoken replies: Taurus's own voice from the Mac (Kokoro, /api/speech/say) when it's loaded there, otherwise the
// iPhone's own voice. Speaks only when you asked by voice, or when "Speak every answer" is on.
@MainActor
final class Speaker: NSObject, ObservableObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    @Published var speaking = false
    private var player: AVAudioPlayer?
    private let synth = AVSpeechSynthesizer()

    override init() {
        super.init()
        synth.delegate = self
    }

    func speak(_ text: String, client: TaurusClient?) async {
        stop()
        let words = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(600))
        guard !words.isEmpty else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        speaking = true
        if let client, (try? await client.speechState())?.status == "ready", let wav = try? await client.say(words),
           let player = try? AVAudioPlayer(data: wav) {
            self.player = player
            player.delegate = self
            player.play()
            return
        }
        let utterance = AVSpeechUtterance(string: words)
        utterance.voice = AVSpeechSynthesisVoice(language: Locale.current.language.languageCode?.identifier ?? "en")
        synth.speak(utterance)
    }

    func stop() {
        player?.stop(); player = nil
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        speaking = false
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.speaking = false }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.speaking = false }
    }
}
