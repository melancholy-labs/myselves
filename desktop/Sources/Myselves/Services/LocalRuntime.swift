import Foundation
import Combine

struct RuntimeConfiguration: Decodable {
    let projectPath: String
    let nodePath: String
    let port: Int
    var url: URL { URL(string: "http://127.0.0.1:\(port)")! }
    func validate() throws {
        guard (1024...65535).contains(port), projectPath.hasPrefix("/"), nodePath.hasPrefix("/") else { throw RuntimeError.configuration }
        guard FileManager.default.fileExists(atPath: projectPath + "/server/index.mjs"), FileManager.default.isExecutableFile(atPath: nodePath) else { throw RuntimeError.missingRuntime }
    }
    static func load() throws -> Self {
        guard let file = Bundle.main.url(forResource: "runtime", withExtension: "json") else { throw RuntimeError.configuration }
        let saved = try JSONDecoder().decode(Self.self, from: Data(contentsOf: file))
        let environment = ProcessInfo.processInfo.environment
        return Self(projectPath: environment["MYSELVES_PROJECT_PATH"] ?? saved.projectPath, nodePath: environment["MYSELVES_NODE_PATH"] ?? saved.nodePath, port: Int(environment["MYSELVES_PORT"] ?? "") ?? saved.port)
    }
}
enum RuntimeError: LocalizedError {
    case configuration, missingRuntime, startup, timeout
    var errorDescription: String? {
        switch self {
        case .configuration: return "앱 실행 설정을 찾을 수 없습니다. build_and_run.sh로 다시 빌드해주세요."
        case .missingRuntime: return "Node 또는 myselves 프로젝트를 찾을 수 없습니다. 프로젝트 경로를 확인해주세요."
        case .startup: return "로컬 서버를 시작하지 못했습니다. 8870 포트가 사용 중인지 확인해주세요."
        case .timeout: return "로컬 서버 응답을 기다리다 시간이 초과되었습니다. 다시 시도해주세요."
        }
    }
}

@MainActor
final class LocalRuntime: ObservableObject {
    @Published private(set) var url: URL?
    @Published private(set) var error: String?
    @Published private(set) var starting = false
    private let configuration: RuntimeConfiguration?
    init(configuration: RuntimeConfiguration? = nil) { self.configuration = configuration }
    private var process: Process?
    private var startupTask: Task<Void, Never>?

    func start() {
        guard !starting, url == nil else { return }
        error = nil
        starting = true
        startupTask = Task {
            do {
                let config = try configuration ?? RuntimeConfiguration.load()
                try config.validate()
                if await isReady(config.url) { url = config.url; starting = false; return }
                try Task.checkCancellation()
                let child = Process()
                child.executableURL = URL(fileURLWithPath: config.nodePath)
                child.arguments = [config.projectPath + "/server/index.mjs"]
                child.currentDirectoryURL = URL(fileURLWithPath: config.projectPath)
                var environment = ProcessInfo.processInfo.environment
                environment["PORT"] = String(config.port)
                // The server reads credentials from the user's private config. Never bundle them.
                child.environment = environment
                child.standardOutput = FileHandle.nullDevice
                child.standardError = FileHandle.nullDevice
                try child.run()
                process = child
                for _ in 0..<60 {
                    try Task.checkCancellation()
                    guard child.isRunning else { throw RuntimeError.startup }
                    if await isReady(config.url) { url = config.url; starting = false; return }
                    try await Task.sleep(nanoseconds: 250_000_000)
                }
                throw RuntimeError.timeout
            } catch is CancellationError { starting = false }
            catch { self.error = error.localizedDescription; stop(); starting = false }
        }
    }
    func stop() {
        startupTask?.cancel()
        startupTask = nil
        if let child = process, child.isRunning { child.terminate() }
        process = nil
        url = nil
    }
    private func isReady(_ base: URL) async -> Bool {
        var request = URLRequest(url: base.appendingPathComponent("api/status"))
        request.timeoutInterval = 1
        guard let (data, response) = try? await URLSession.shared.data(for: request), (response as? HTTPURLResponse)?.statusCode == 200 else { return false }
        return Self.validStatus(data)
    }
    nonisolated static func validStatus(_ data: Data) -> Bool {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return json["agent"] is [String: Any] && json["qwen"] is [String: Any] && json["models"] is [[String: Any]]
    }
}
