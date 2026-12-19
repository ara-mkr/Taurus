import SwiftUI
import AVFoundation
import PhotosUI
import UIKit

// MARK: - Capture

// One camera session, used two ways: taking a photo to ask Taurus about, and reading the pairing QR code on the Mac's
// Phone page. Photos stay in memory and go only to your Mac, with your question.
final class CameraModel: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate, AVCaptureMetadataOutputObjectsDelegate {
    enum Mode { case photo, qr }
    enum State: Equatable { case idle, running, denied, unavailable }

    @Published var state: State = .idle
    @Published var captured: UIImage?
    @Published var code: String?

    let session = AVCaptureSession()
    private let photoOutput = AVCapturePhotoOutput()
    private let metadataOutput = AVCaptureMetadataOutput()
    private let queue = DispatchQueue(label: "taurus.camera")
    private var configured = false
    let mode: Mode

    init(mode: Mode) {
        self.mode = mode
        super.init()
    }

    func start() {
        Task {
            let allowed: Bool
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized: allowed = true
            case .notDetermined: allowed = await AVCaptureDevice.requestAccess(for: .video)
            default: allowed = false
            }
            guard allowed else { await MainActor.run { self.state = .denied }; return }
            queue.async { self.configureAndRun() }
        }
    }

    func stop() {
        queue.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    private func configureAndRun() {
        if !configured {
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                  let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else {
                DispatchQueue.main.async { self.state = .unavailable }
                return
            }
            session.beginConfiguration()
            session.sessionPreset = mode == .photo ? .photo : .high
            session.addInput(input)
            if mode == .photo, session.canAddOutput(photoOutput) {
                session.addOutput(photoOutput)
            } else if mode == .qr, session.canAddOutput(metadataOutput) {
                session.addOutput(metadataOutput)
                metadataOutput.setMetadataObjectsDelegate(self, queue: .main)
                metadataOutput.metadataObjectTypes = [.qr]
            }
            session.commitConfiguration()
            configured = true
        }
        session.startRunning()
        DispatchQueue.main.async { self.state = .running }
    }

    func capture() {
        guard state == .running else { return }
        photoOutput.capturePhoto(with: AVCapturePhotoSettings(), delegate: self)
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard let data = photo.fileDataRepresentation(), let image = UIImage(data: data) else { return }
        DispatchQueue.main.async { self.captured = image }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard code == nil, let value = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
        code = value
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        stop()
    }
}

struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.preview.session = session
        view.preview.videoGravity = .resizeAspectFill
        view.backgroundColor = .black
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}
}

// MARK: - Camera tab

// Point the camera at something and ask Taurus about it. The picture goes to your Mac with the question, through the
// same /api/ask route the Mac's camera uses, and the answer opens in Ask.
struct CameraView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @StateObject private var camera = CameraModel(mode: .photo)
    @State private var question = ""
    @State private var picked: PhotosPickerItem?
    @State private var chosen: UIImage?

    private var still: UIImage? { chosen ?? camera.captured }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Camera").font(Typeface.display(34)).foregroundStyle(p.ink)

            ZStack {
                Rectangle().fill(Color.black)
                if let still {
                    Image(uiImage: still).resizable().scaledToFill()
                } else if camera.state == .running {
                    CameraPreview(session: camera.session)
                } else {
                    Text(cameraWords).font(Typeface.body).foregroundStyle(p.ink2).multilineTextAlignment(.center).padding(24)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()
            .overlay(Rectangle().stroke(p.border, lineWidth: 1))
            .background(Rectangle().fill(p.shadow).offset(x: 3, y: 3))

            if still != nil {
                TextField("What do you want to know?", text: $question, axis: .vertical)
                    .lineLimit(1...3)
                    .padding(.vertical, 12)
                    .hardField()
                HStack(spacing: 12) {
                    Button("Retake") { chosen = nil; camera.captured = nil; question = "" }.buttonStyle(.hard(.secondary))
                    Button("Ask Taurus") { send() }.buttonStyle(.hard(.primary)).disabled(model.client == nil || model.ask.busy)
                }
            } else {
                HStack(spacing: 12) {
                    PhotosPicker(selection: $picked, matching: .images) { Text("Choose a photo") }
                        .buttonStyle(.hard(.secondary))
                    Button("Take photo") { camera.capture() }
                        .buttonStyle(.hard(.primary))
                        .disabled(camera.state != .running)
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 16)
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) { chosen = image }
                picked = nil
            }
        }
    }

    private var cameraWords: String {
        switch camera.state {
        case .denied: return "Taurus can’t use the camera. Allow it in the iPhone’s Settings, under Taurus."
        case .unavailable: return "This device has no camera. Choose a photo instead."
        default: return "Starting the camera"
        }
    }

    private func send() {
        guard let still else { return }
        model.ask.send(question.isEmpty ? "What is this?" : question, image: still)
        chosen = nil
        camera.captured = nil
        question = ""
        model.tab = .ask
    }
}

// MARK: - QR scanner for pairing

struct QRScannerView: View {
    @Environment(\.palette) private var p
    @Environment(\.dismiss) private var dismiss
    @StateObject private var camera = CameraModel(mode: .qr)
    let found: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Scan the code").font(Typeface.display(28)).foregroundStyle(p.ink)
                Spacer()
                Button("Cancel") { dismiss() }.buttonStyle(.hard(.secondary, height: 36)).frame(width: 90)
            }
            Text("On your Mac: Taurus, Settings, Phone. Point the camera at the code there.")
                .font(Typeface.body).foregroundStyle(p.ink2)
            ZStack {
                Rectangle().fill(Color.black)
                if camera.state == .running {
                    CameraPreview(session: camera.session)
                } else {
                    Text(scannerWords).font(Typeface.body).foregroundStyle(p.ink2).multilineTextAlignment(.center).padding(24)
                }
            }
            .aspectRatio(1, contentMode: .fit)
            .overlay(Rectangle().stroke(p.border, lineWidth: 1))
            Spacer()
        }
        .padding(20)
        .background(p.bg.ignoresSafeArea())
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: camera.code) { _, value in
            guard let value else { return }
            found(value)
            dismiss()
        }
    }

    private var scannerWords: String {
        switch camera.state {
        case .denied: return "Allow the camera for Taurus in the iPhone’s Settings, or paste the link instead."
        case .unavailable: return "This device has no camera. Paste the link instead."
        default: return "Starting the camera"
        }
    }
}
