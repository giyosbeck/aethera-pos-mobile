#!/bin/bash
# Builds the on-device speech engine for the iPhone app: tinyasr (modules/tinyasr/vendor/tinyasr, GPL-3.0-or-later,
# Rust) for the device and the simulator → modules/tinyasr/ios/TinyASR.xcframework, and copies the Uzbek model and
# Silero VAD next to it. Outputs are gitignored; run it before `expo prebuild` / `pod install`.
#   MODELS=<dir with uz.tzf + silero_vad.onnx>  (default: Aethera Mac's model folder)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/modules/tinyasr/vendor/tinyasr"
IOS="$ROOT/modules/tinyasr/ios"
MODELS="${MODELS:-$HOME/Library/Application Support/Aethera/Models/tinyasr}"
TOOLCHAIN=1.99.1
export PATH="$HOME/.cargo/bin:/opt/homebrew/opt/rustup/bin:$PATH"
export IPHONEOS_DEPLOYMENT_TARGET=16.4

for model in uz.tzf silero_vad.onnx; do
  [ -f "$MODELS/$model" ] || { echo "build-tinyasr-ios: $MODELS/$model is missing" >&2; exit 1; }
done

# The Intel simulator too: Release builds every simulator arch, and CocoaPods copies no slice that lacks one of them.
for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
  rustup target add --toolchain "$TOOLCHAIN" "$target" >/dev/null 2>&1
  (cd "$SRC" && cargo "+$TOOLCHAIN" build --release --lib --features c-api --target "$target")
done

# Renamed: the pod's own static library is libTinyasr.a and macOS ignores case, so -ltinyasr would find the pod and
# leave every tinyasr_* symbol undefined.
LIBS="$(mktemp -d)"
trap 'rm -rf "$LIBS"' EXIT
mkdir -p "$LIBS/device" "$LIBS/sim"
cp "$SRC/target/aarch64-apple-ios/release/libtinyasr.a" "$LIBS/device/libtinyasr_engine.a"
lipo -create "$SRC/target/aarch64-apple-ios-sim/release/libtinyasr.a" "$SRC/target/x86_64-apple-ios/release/libtinyasr.a" \
  -output "$LIBS/sim/libtinyasr_engine.a"
rm -rf "$IOS/TinyASR.xcframework"
xcodebuild -create-xcframework -library "$LIBS/device/libtinyasr_engine.a" -library "$LIBS/sim/libtinyasr_engine.a" \
  -output "$IOS/TinyASR.xcframework" >/dev/null

mkdir -p "$IOS/models"
cp "$MODELS/uz.tzf" "$MODELS/silero_vad.onnx" "$IOS/models/"
echo "build-tinyasr-ios: $(du -sh "$IOS/TinyASR.xcframework" | cut -f1) engine, $(du -sh "$IOS/models" | cut -f1) models"
