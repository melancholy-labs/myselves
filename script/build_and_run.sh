#!/usr/bin/env bash
set -euo pipefail
MODE="${1:-run}"
case "$MODE" in run|--build-only|--verify|--debug|--logs|--telemetry) ;; *) echo "usage: $0 [--build-only|--verify|--debug|--logs|--telemetry]" >&2; exit 2;; esac
NODE_BIN="${MYSELVES_NODE_PATH:-$HOME/.asdf/installs/nodejs/24.21.0/bin/node}"
if [[ ! -x "$NODE_BIN" ]]; then NODE_BIN="$(command -v node)"; fi
if [[ "$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')" != "24" ]]; then echo "Node 24 is required. Set MYSELVES_NODE_PATH to its executable." >&2; exit 1; fi
APP_NAME="Myselves"
BUNDLE_ID="today.melancholy.myselves"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_BUNDLE="$ROOT_DIR/dist/$APP_NAME.app"
APP_CONTENTS="$APP_BUNDLE/Contents"
if [[ "$MODE" != "--build-only" ]]; then pkill -x "$APP_NAME" >/dev/null 2>&1 || true; fi
swift build --package-path "$ROOT_DIR/desktop"
BUILD_DIR="$(swift build --package-path "$ROOT_DIR/desktop" --show-bin-path)"
mkdir -p "$APP_CONTENTS/MacOS" "$APP_CONTENTS/Resources"
cp "$BUILD_DIR/Myselves" "$APP_CONTENTS/MacOS/$APP_NAME"
chmod +x "$APP_CONTENTS/MacOS/$APP_NAME"
MYSELVES_BUILD_ROOT="$ROOT_DIR" MYSELVES_BUNDLE_RESOURCES="$APP_CONTENTS/Resources" "$NODE_BIN" --input-type=module - <<'JS'
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.MYSELVES_BUNDLE_RESOURCES + '/runtime.json', JSON.stringify({projectPath:process.env.MYSELVES_BUILD_ROOT,nodePath:process.execPath,port:8870}));
JS
cat > "$APP_CONTENTS/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>$APP_NAME</string>
<key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
<key>CFBundleName</key><string>myselves</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSMicrophoneUsageDescription</key><string>질문을 녹음해 Qwen 음성 인식으로 입력창에 옮깁니다.</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
/usr/bin/plutil -lint "$APP_CONTENTS/Info.plist"
/usr/bin/codesign --force --sign - "$APP_BUNDLE"
case "$MODE" in
 --build-only) echo "Built: $APP_BUNDLE";;
 --debug) lldb -- "$APP_CONTENTS/MacOS/$APP_NAME";;
 --logs) /usr/bin/open -n "$APP_BUNDLE"; /usr/bin/log stream --info --style compact --predicate "process == \"$APP_NAME\"";;
 --telemetry) /usr/bin/open -n "$APP_BUNDLE"; /usr/bin/log stream --info --style compact --predicate "subsystem == \"$BUNDLE_ID\"";;
 --verify) /usr/bin/open -n "$APP_BUNDLE"; sleep 2; pgrep -x "$APP_NAME" >/dev/null;;
 run) /usr/bin/open -n "$APP_BUNDLE";;
esac
