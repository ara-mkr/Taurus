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

// MARK: - Capture (opened from the Ask composer's + menu)

// Full-screen camera. The photo goes back to the composer as an attachment, so the owner can add words before sending.
struct CaptureView: View {
    @Environment(\.palette) private var p
    @Environment(\.dismiss) private var dismiss
    @StateObject private var camera = CameraModel(mode: .photo)
    @State private var picked: PhotosPickerItem?
    let onPhoto: (UIImage) -> Void

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let still = camera.captured {
                Image(uiImage: still)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if camera.state == .running {
                CameraPreview(session: camera.session)
                    .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
                    .padding(.horizontal, 8)
                    .padding(.top, 60)
                    .padding(.bottom, 150)
            } else {
                VStack(spacing: 12) {
                    Image(systemName: camera.state == .denied ? "camera.badge.ellipsis" : "camera")
                        .font(.system(size: 34, weight: .light))
                        .foregroundStyle(.white.opacity(0.6))
                    Text(cameraWords)
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(.white.opacity(0.6))
                        .multilineTextAlignment(.center)
                }
                .padding(32)
            }

            VStack {
                HStack {
                    roundButton("xmark", "Close") { dismiss() }
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)

                Spacer()

                if let still = camera.captured {
                    HStack(spacing: 12) {
                        Button("Retake") { withAnimation(Motion.spring) { camera.captured = nil } }
                            .buttonStyle(.hard(.secondary))
                        Button("Use photo") {
                            onPhoto(still)
                            dismiss()
                        }
                        .buttonStyle(.hard(.primary))
                    }
                    .padding(.horizontal, 20)
                    .padding(.bottom, 24)
                } else {
                    ZStack {
                        HStack {
                            PhotosPicker(selection: $picked, matching: .images) {
                                Image(systemName: "photo.on.rectangle")
                                    .font(Sym.font(20))
                                    .foregroundStyle(.white)
                                    .frame(width: 52, height: 52)
                                    .background(Color.white.opacity(0.14), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Photos")
                            Spacer()
                        }

                        Button {
                            Haptic.selection()
                            camera.capture()
                        } label: {
                            ZStack {
                                Circle().stroke(Color.white, lineWidth: 4).frame(width: 76, height: 76)
                                Circle().fill(Color.white).frame(width: 62, height: 62)
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(camera.state != .running)
                        .opacity(camera.state == .running ? 1 : 0.35)
                        .accessibilityLabel("Take photo")
                    }
                    .padding(.horizontal, 28)
                    .padding(.bottom, 28)
                }
            }
        }
        .preferredColorScheme(.dark)
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    onPhoto(image)
                    dismiss()
                }
                picked = nil
            }
        }
    }

    private func roundButton(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(Sym.font(16))
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(Color.white.opacity(0.14), in: Circle())
                .frame(width: 44, height: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private var cameraWords: String {
        switch camera.state {
        case .denied: return "Camera access is off in Settings"
        case .unavailable: return "No camera here. Pick a photo instead."
        default: return ""
        }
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
