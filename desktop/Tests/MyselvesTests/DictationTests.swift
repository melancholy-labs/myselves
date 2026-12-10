import XCTest
@testable import Myselves
final class DictationTests: XCTestCase {
    func testRejectsEmptyWrongContainerAndOversizeAudio() {
        XCTAssertThrowsError(try Dictation.validateWAV(Data()))
        XCTAssertThrowsError(try Dictation.validateWAV(Data(repeating: 0, count: 128)))
        var header = Data("RIFF0000WAVE".utf8)
        header.append(Data(repeating: 0, count: 6 * 1024 * 1024))
        XCTAssertThrowsError(try Dictation.validateWAV(header))
    }
    func testAcceptsBoundedWAVContainer() {
        var audio = Data("RIFF0000WAVE".utf8)
        audio.append(Data(repeating: 0, count: 100))
        XCTAssertNoThrow(try Dictation.validateWAV(audio))
    }
}
