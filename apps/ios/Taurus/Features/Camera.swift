import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

// MARK: - Capture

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

struct CameraView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.palette) private var p
    @StateObject private var camera = CameraModel(mode: .photo)
    @State private var question = ""
    @State private var picked: PhotosPickerItem?
    @State private var chosen: UIImage?

    private var still: UIImage? { chosen ?? camera.captured }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let still {
                Image(uiImage: still)
                    .resizable()
                    .scaledToFill()
                    .ignoresSafeArea()
            } else if camera.state == .running {
                CameraPreview(session: camera.session)
                    .ignoresSafeArea()
            } else {
                VStack(spacing: 12) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 36))
                        .foregroundStyle(p.ink2)
                    Text(cameraWords)
                        .font(Typeface.small)
                        .foregroundStyle(p.ink2)
                        .multilineTextAlignment(.center)
                }
                .padding(32)
            }

            VStack {
                if still != nil {
                    HStack {
                        Button {
                            withAnimation(Motion.spring) {
                                chosen = nil
                                camera.captured = nil
                                question = ""
                            }
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 40, height: 40)
                                .background(Color.black.opacity(0.55), in: Circle())
                        }
                        .buttonStyle(.plain)
                        Spacer()
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 12)
                }

                Spacer()

                if still != nil {
                    HStack(spacing: 10) {
                        TextField("Ask about this…", text: $question, axis: .vertical)
                            .font(Typeface.body)
                            .foregroundStyle(p.ink)
                            .tint(p.accent)
                            .lineLimit(1...3)
                            .submitLabel(.send)
                            .onSubmit { send() }
                            .padding(.vertical, 8)
                            .padding(.leading, 8)

                        Button { send() } label: {
                            Image(systemName: "arrow.up.circle.fill")
                                .font(.system(size: 34))
                                .foregroundStyle(p.accent)
                        }
                        .buttonStyle(.plain)
                        .disabled(model.client == nil || model.ask.busy)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(p.surface.opacity(0.95), in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(p.hairline, lineWidth: 1))
                    .floatingShadow()
                    .padding(.horizontal, 20)
                    .padding(.bottom, 20)
                } else {
                    ZStack {
                        HStack {
                            PhotosPicker(selection: $picked, matching: .images) {
                                Image(systemName: "photo.on.rectangle")
                                    .font(.system(size: 20, weight: .medium))
                                    .foregroundStyle(.white)
                                    .frame(width: 48, height: 48)
                                    .background(Color.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.white.opacity(0.2), lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                            Spacer()
                        }

                        Button { camera.capture() } label: {
                            ZStack {
                                Circle()
                                    .stroke(Color.white, lineWidth: 4)
                                    .frame(width: 74, height: 74)
                                Circle()
                                    .fill(Color.white)
                                    .frame(width: 60, height: 60)
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(camera.state != .running)
                        .opacity(camera.state == .running ? 1 : 0.4)
                    }
                    .padding(.horizontal, 24)
                    .padding(.bottom, 24)
                }
            }
        }
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    withAnimation(Motion.spring) { chosen = image }
                }
                picked = nil
            }
        }
    }

    private var cameraWords: String {
        switch camera.state {
        case .denied: return "Allow camera access in Settings."
        case .unavailable: return "Camera unavailable. Choose a photo below."
        default: return "Starting camera…"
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
                Text("Scan code").font(Typeface.display(28)).foregroundStyle(p.ink)
                Spacer()
                Button("Cancel") { dismiss() }
                    .font(Typeface.small.weight(.semibold))
                    .foregroundStyle(p.ink2)
            }
            Text("Point at the QR code on your Mac’s Phone settings.")
                .font(Typeface.small)
                .foregroundStyle(p.ink2)
            ZStack {
                Color.black
                if camera.state == .running {
                    CameraPreview(session: camera.session)
                } else {
                    Text(scannerWords).font(Typeface.small).foregroundStyle(p.ink2).multilineTextAlignment(.center).padding(24)
                }
            }
            .aspectRatio(1, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(p.hairline, lineWidth: 1))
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
        case .denied: return "Allow camera access in Settings, or paste the link."
        case .unavailable: return "Camera unavailable. Paste the link instead."
        default: return "Starting camera…"
        }
    }
}
