#!/bin/bash
# Builds the on-device speech engine for the APK: tinyasr (modules/tinyasr/vendor/tinyasr, GPL-3.0-or-later, Rust) +
# the JNI bridge (modules/tinyasr/android/src/main/jni) → jniLibs/<abi>/libtinyasr_jni.so, and copies the Uzbek model
# and Silero VAD into the module's assets. Outputs are gitignored; scripts/build-apk.sh runs this when they are missing.
#   MODELS=<dir with uz.tzf + silero_vad.onnx>  (default: Aethera Mac's model folder)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MOD="$ROOT/modules/tinyasr"
SRC="$MOD/vendor/tinyasr"
JNI="$MOD/android/src/main/jni"
LIBS="$MOD/android/src/main/jniLibs"
ASSETS="$MOD/android/src/main/assets/tinyasr"
MODELS="${MODELS:-$HOME/Library/Application Support/Aethera/Models/tinyasr}"
NDK="${ANDROID_NDK_HOME:-$HOME/Library/Android/sdk/ndk/27.1.12297006}"
BIN="$NDK/toolchains/llvm/prebuilt/darwin-x86_64/bin"
API=24 # the app's minSdk
TOOLCHAIN=1.99.1
export PATH="$HOME/.cargo/bin:/opt/homebrew/opt/rustup/bin:$PATH"

[ -d "$BIN" ] || { echo "build-tinyasr: NDK not found at $NDK" >&2; exit 1; }
for model in uz.tzf silero_vad.onnx; do
  [ -f "$MODELS/$model" ] || { echo "build-tinyasr: $MODELS/$model is missing" >&2; exit 1; }
done

build() { # <abi> <rust target> <clang prefix>
  local abi="$1" target="$2" cc="$BIN/$3$API-clang"
  rustup target add --toolchain "$TOOLCHAIN" "$target" >/dev/null
  (cd "$SRC" && cargo "+$TOOLCHAIN" build --release --lib --features c-api --target "$target")
  mkdir -p "$LIBS/$abi"
  # 16 KB pages: Android 15+ devices may use them. Only the JNI_* symbols are exported.
  "$cc" -shared -fPIC -O2 -I"$SRC/include" "$JNI/tinyasr_jni.c" "$SRC/target/$target/release/libtinyasr.a" \
    -o "$LIBS/$abi/libtinyasr_jni.so" -landroid -llog -lm -ldl \
    -Wl,-soname,libtinyasr_jni.so -Wl,-z,max-page-size=16384 -Wl,--gc-sections -Wl,--exclude-libs,ALL
  "$BIN/llvm-strip" --strip-unneeded "$LIBS/$abi/libtinyasr_jni.so"
  echo "build-tinyasr: $abi $(du -h "$LIBS/$abi/libtinyasr_jni.so" | cut -f1)"
}

build arm64-v8a aarch64-linux-android aarch64-linux-android
# Cheap restaurant phones may run 32-bit Android (the APK ships armeabi-v7a too); NEON is part of that ABI.
CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_RUSTFLAGS="-C target-feature=+neon" build armeabi-v7a armv7-linux-androideabi armv7a-linux-androideabi

mkdir -p "$ASSETS"
cp "$MODELS/uz.tzf" "$MODELS/silero_vad.onnx" "$ASSETS/"
echo "build-tinyasr: assets $(du -sh "$ASSETS" | cut -f1) (uz.tzf + silero_vad.onnx)"
