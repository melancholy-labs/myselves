import SwiftUI
import WebKit

struct ConversationWebView: NSViewRepresentable {
    let url: URL
    func makeCoordinator() -> Coordinator { Coordinator(base: url) }
    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(context.coordinator.dictation, name: "dictation")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.load(URLRequest(url: url))
        return view
    }
    func updateNSView(_ view: WKWebView, context: Context) {}
    static func dismantleNSView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.dictation.cancel()
        view.configuration.userContentController.removeScriptMessageHandler(forName: "dictation")
    }
    final class Coordinator: NSObject, WKNavigationDelegate {
        let dictation: Dictation
        let base: URL
        init(base: URL) { self.base = base; self.dictation = Dictation(base: base) }
        static func canOpenExternal(_ url: URL, userActivated: Bool) -> Bool {
            userActivated && ["https", "http", "mailto"].contains(url.scheme?.lowercased() ?? "")
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let target = action.request.url else { decisionHandler(.cancel); return }
            let local = target.scheme == base.scheme && target.host == base.host && target.port == base.port
            decisionHandler(local ? .allow : .cancel)
            if !local, action.navigationType == .linkActivated, Self.canOpenExternal(target, userActivated: true) { NSWorkspace.shared.open(target) }
        }
    }
}
