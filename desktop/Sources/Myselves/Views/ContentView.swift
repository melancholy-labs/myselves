import SwiftUI

struct ContentView: View {
    @ObservedObject var runtime: LocalRuntime
    var body: some View {
        Group {
            if let url = runtime.url {
                ConversationWebView(url: url)
            } else {
                VStack(spacing: 20) {
                    Text("myselves").font(.largeTitle).fontWeight(.medium)
                    if let error = runtime.error {
                        Text(error).multilineTextAlignment(.center).foregroundStyle(.secondary)
                        Button("다시 연결") { runtime.start() }.keyboardShortcut(.defaultAction)
                    } else {
                        ProgressView()
                        Text("나의 기록과 연결하고 있어요.").foregroundStyle(.secondary)
                    }
                }.padding(40).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }.task { runtime.start() }
    }
}
