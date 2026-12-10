import XCTest
@testable import Myselves
final class MailLinkTests: XCTestCase {
 func testOnlyUserActivatedSafeSchemesOpenExternalApps() {
  for scheme in ["mailto", "https", "http"] {
   let url = URL(string: "\(scheme):test@example.com")!
   XCTAssertTrue(ConversationWebView.Coordinator.canOpenExternal(url, userActivated: true))
   XCTAssertFalse(ConversationWebView.Coordinator.canOpenExternal(url, userActivated: false))
  }
  for scheme in ["file", "javascript", "data", "tel"] {
   XCTAssertFalse(ConversationWebView.Coordinator.canOpenExternal(URL(string: "\(scheme):anything")!, userActivated: true))
  }
 }
}
