# myselves desktop demo

The macOS app is a SwiftUI `WindowGroup` containing a small `NSViewRepresentable` bridge to WKWebView. The existing web conversation UI remains the single UI implementation. `LocalRuntime` owns Node process startup and termination; SwiftUI owns loading/error state. No third-party Swift packages are used.

## Build and run

From the `myselves` repository:

```sh
./script/build_and_run.sh --build-only  # compile and package without opening a window
./script/build_and_run.sh               # rebuild and open the app
```

Artifact: `dist/Myselves.app` (ad-hoc signed, macOS 14+, built for the current architecture).
The Codex Run action calls the same script. Optional modes: `--verify`, `--debug`, `--logs`, `--telemetry`.
`--verify` checks process presence only, not successful page rendering or an actual conversation.

## Runtime behavior

- The app checks `http://127.0.0.1:8870/api/status` for the myselves status shape.
- If a valid server is already running, the app reuses it and does not stop that external server when quitting.
- Otherwise it starts Node with `server/index.mjs`, waits for readiness, and presents a retry screen on missing runtime, process failure, or timeout.
- Closing the final window quits the app. Quitting stops only the Node process this app started.
- The web view permits local navigation. Explicitly clicked HTTP(S) external links open in the system browser, never inside the app's privileged local view.
- Audio playback is enabled for generated conversational speech. Microphone input uses native AVAudioRecorder, mono 16 kHz 16-bit PCM WAV, then the local `/api/transcribe` endpoint calls Qwen ASR. This is completed-utterance recognition, not streaming ASR. Apple Speech is not used.
- The first recording prompts for microphone permission. Recordings are limited to 120 seconds and 6 MiB; temporary files live in a mode-0700 temporary directory and are deleted before upload or on cancellation. Cancel aborts the transcription request and ignores stale results.
- JavaScript bridge: `window.webkit.messageHandlers.dictation.postMessage("start" | "finish" | "cancel")`; `myselves-dictation` events carry `state` (`recording`/`transcribing`), `done`, `provider: "qwen"`, and final `text`/`model` or `error`. UI must show the transcript for review before sending.

The build script discovers the actual Node executable (not the shell shim). `Contents/Resources/runtime.json` stores local project and Node paths, plus port 8870. Runtime environment overrides are `MYSELVES_PROJECT_PATH`, `MYSELVES_NODE_PATH`, `MYSELVES_PORT`.

Credentials are not copied into the bundle. The Node server loads its existing private user configuration. Original records, embeddings, and the avatar remain outside the repository and bundle.

## Scope and distribution

This is a locally runnable development/demo app, not a standalone installer for another person's computer. It currently requires the source checkout, local Node installation, existing AutoRAG installation/index, and private credentials. Distribution needs bundled/runtime-managed Node and AutoRAG, onboarding for each user's data and credentials, a proper app icon, Developer ID signing, notarization, and an installation/update strategy. Ad-hoc signing does not provide trusted distribution.

Ignore `desktop/.build/` and `dist/` in Git. Neither build artifacts nor machine-specific runtime paths belong in the submission source.

## Verification

- `./script/build_and_run.sh --build-only`: successful Swift compilation, app-bundle generation, plist validation, ad-hoc signing.
- `MYSELVES_TEST_NODE="$(node -p 'process.execPath')" swift test --package-path desktop`: 5 tests passed, including a real temporary Node server started, HTTP readiness observed, and stopped without a GUI.
- Shell syntax and `codesign --verify` checked.
- No GUI was opened or browser-driven visual QA performed, per the user's code-only verification instruction. Actual microphone capture/TCC permission, WebKit audio playback and the final in-app visual appearance still require a manual demo run. WAV container validation is tested, but tests do not activate the microphone.
