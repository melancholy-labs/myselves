import AVFoundation
import WebKit

/// Captures a completed utterance locally. Recognition is performed by Qwen via the local server.
@MainActor
final class Dictation: NSObject, WKScriptMessageHandler, AVAudioRecorderDelegate {
    private let base: URL
    private var recorder: AVAudioRecorder?
    private var directory: URL?
    private var transcription: Task<Void, Never>?
    private var durationLimit: Task<Void, Never>?
    private var generation = 0
    private weak var view: WKWebView?
    init(base: URL) { self.base = base }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == base.scheme,
              origin.host == base.host, origin.port == base.port else { return }
        view = message.webView
        switch message.body as? String {
        case "start":
            cancel()
            let id = generation
            Task { await begin(id) }
        case "finish": finish()
        case "cancel": cancel()
        default: break
        }
    }

    private func begin(_ id: Int) async {
        let allowed = await AVCaptureDevice.requestAccess(for: .audio)
        guard id == generation else { return }
        guard allowed else { fail("시스템 설정에서 myselves의 마이크 접근을 허용해 주세요."); return }
        do {
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent("myselves-voice-" + UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            directory = folder
            let settings: [String: Any] = [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: 16000.0,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsFloatKey: false
            ]
            let capture = try AVAudioRecorder(url: folder.appendingPathComponent("utterance.wav"), settings: settings)
            capture.delegate = self
            recorder = capture
            guard capture.prepareToRecord(), capture.record() else { fail("마이크 녹음을 시작하지 못했어요."); return }
            emit(["state": "recording", "done": false, "provider": "qwen"])
            durationLimit = Task { [weak self] in
                do { try await Task.sleep(nanoseconds: 120_000_000_000) } catch { return }
                guard let self, self.generation == id else { return }
                self.finish()
            }
        } catch { fail("마이크 녹음을 준비하지 못했어요. 다른 앱의 마이크 사용과 권한을 확인해 주세요.") }
    }

    private func finish() {
        guard let capture = recorder else {
            if transcription == nil { cancel(); emit(["done": true, "provider": "qwen"]) }
            return
        }
        recorder = nil
        capture.delegate = nil
        capture.stop()
        durationLimit?.cancel()
        durationLimit = nil
        let id = generation
        do {
            let audio = try Data(contentsOf: capture.url)
            try Self.validateWAV(audio)
            cleanupFile()
            emit(["state": "transcribing", "done": false, "provider": "qwen"])
            transcription = Task { [weak self] in
                guard let self else { return }
                do {
                    var request = URLRequest(url: base.appendingPathComponent("api/transcribe"))
                    request.httpMethod = "POST"
                    request.setValue("audio/wav", forHTTPHeaderField: "Content-Type")
                    request.httpBody = audio
                    request.timeoutInterval = 95
                    let (data, response) = try await URLSession.shared.data(for: request)
                    try Task.checkCancellation()
                    guard generation == id else { return }
                    guard (response as? HTTPURLResponse)?.statusCode == 200,
                          let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                          result["provider"] as? String == "qwen",
                          let text = result["text"] as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                        fail("Qwen 음성 인식에 실패했어요. 다시 녹음하거나 텍스트로 입력해 주세요.")
                        return
                    }
                    transcription = nil
                    emit(["text": text, "done": true, "provider": "qwen", "model": result["model"] as? String ?? "qwen3-asr-flash"])
                } catch {
                    guard generation == id, !Task.isCancelled else { return }
                    fail("음성 인식 서버에 연결하지 못했어요. 다시 시도해 주세요.")
                }
            }
        } catch { fail("녹음된 소리가 없거나 파일이 너무 커요. 짧게 다시 말해 주세요.") }
    }

    func cancel() {
        generation += 1
        durationLimit?.cancel()
        durationLimit = nil
        transcription?.cancel()
        transcription = nil
        recorder?.delegate = nil
        recorder?.stop()
        recorder = nil
        cleanupFile()
    }
    private func cleanupFile() {
        if let directory { try? FileManager.default.removeItem(at: directory) }
        directory = nil
    }
    private func fail(_ reason: String) { cancel(); emit(["done": true, "error": reason, "provider": "qwen"]) }
    private func emit(_ event: [String: Any]) {
        view?.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('myselves-dictation', {detail:event}))", arguments: ["event": event], in: nil, in: .page, completionHandler: nil)
    }
    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
        Task { @MainActor [weak self] in
            guard let self, self.recorder === recorder else { return }
            self.fail("마이크 녹음 중 오류가 발생했어요. 다시 시도해 주세요.")
        }
    }
    nonisolated static func validateWAV(_ data: Data) throws {
        guard data.count > 44, data.count <= 6 * 1024 * 1024,
              data.prefix(4) == Data("RIFF".utf8), data.dropFirst(8).prefix(4) == Data("WAVE".utf8) else {
            throw NSError(domain: "MyselvesVoice", code: 1)
        }
    }
}
