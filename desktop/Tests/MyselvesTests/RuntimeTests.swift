import XCTest
@testable import Myselves
final class RuntimeTests: XCTestCase {
    func testConfigurationRejectsUntrustedPathsAndPorts() {
        XCTAssertThrowsError(try RuntimeConfiguration(projectPath: "relative", nodePath: "/usr/bin/node", port: 8870).validate())
        XCTAssertThrowsError(try RuntimeConfiguration(projectPath: "/missing", nodePath: "/missing/node", port: 80).validate())
    }
    func testOnlyMyselvesStatusIsAccepted() {
        XCTAssertFalse(LocalRuntime.validStatus(Data("{\"ok\":true}".utf8)))
        XCTAssertFalse(LocalRuntime.validStatus(Data("not json".utf8)))
        XCTAssertTrue(LocalRuntime.validStatus(Data("{\"agent\":{},\"qwen\":{},\"models\":[]}".utf8)))
    }
}

extension RuntimeTests {
    @MainActor
    func testOwnedServerStartsAndStopsWithoutOpeningAWindow() async throws {
        let node = ProcessInfo.processInfo.environment["MYSELVES_TEST_NODE"] ?? "/opt/homebrew/bin/node"
        guard FileManager.default.isExecutableFile(atPath: node) else { throw XCTSkip("Set MYSELVES_TEST_NODE to run lifecycle smoke test") }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder.appendingPathComponent("server"), withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let source = "import http from 'node:http';http.createServer((q,s)=>{s.setHeader('Content-Type','application/json');s.end(JSON.stringify({agent:{},qwen:{},models:[]}))}).listen(process.env.PORT,'127.0.0.1');"
        try source.write(to: folder.appendingPathComponent("server/index.mjs"), atomically: true, encoding: .utf8)
        let runtime = LocalRuntime(configuration: .init(projectPath: folder.path, nodePath: node, port: 18997))
        runtime.start()
        defer { runtime.stop() }
        for _ in 0..<100 {
            if runtime.url != nil || runtime.error != nil { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTAssertNil(runtime.error)
        XCTAssertNotNil(runtime.url)
        runtime.stop()
        XCTAssertNil(runtime.url)
        try await Task.sleep(nanoseconds: 200_000_000)
        var request = URLRequest(url: URL(string: "http://127.0.0.1:18997/api/status")!)
        request.timeoutInterval = 1
        let response = try? await URLSession.shared.data(for: request)
        XCTAssertNil(response, "Owned child process should stop on app termination")
    }
}
