#!/bin/bash
# Builds the signed release APK: dist/aethera-pos.apk (gitignored; APK_OUT=<path> writes a test build elsewhere). The keystore path, alias and password come from
# ./credentials into the gradle process's environment only (never written into android/). `--clean` regenerates
# android/ from app.json (needed after a native change); without it only the JS bundle and resources are rebuilt.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CREDENTIALS="$ROOT/credentials"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
[ -f "$CREDENTIALS" ] || { echo "build-apk: $CREDENTIALS is missing (see credentials.example)" >&2; exit 1; }

value() { grep -E "^$1=" "$CREDENTIALS" | head -1 | cut -d= -f2-; }
for key in ANDROID_RELEASE_KEYSTORE ANDROID_RELEASE_KEY_ALIAS ANDROID_RELEASE_PASSWORD; do
  [ -n "$(value "$key")" ] || { echo "build-apk: $key is missing in $CREDENTIALS" >&2; exit 1; }
done
AETHERA_UPLOAD_STORE_FILE="$(value ANDROID_RELEASE_KEYSTORE)"
AETHERA_UPLOAD_KEY_ALIAS="$(value ANDROID_RELEASE_KEY_ALIAS)"
AETHERA_UPLOAD_STORE_PASSWORD="$(value ANDROID_RELEASE_PASSWORD)"
AETHERA_UPLOAD_KEY_PASSWORD="$AETHERA_UPLOAD_STORE_PASSWORD"
export AETHERA_UPLOAD_STORE_FILE AETHERA_UPLOAD_KEY_ALIAS AETHERA_UPLOAD_STORE_PASSWORD AETHERA_UPLOAD_KEY_PASSWORD
[ -f "$AETHERA_UPLOAD_STORE_FILE" ] || { echo "build-apk: the keystore file does not exist" >&2; exit 1; }

# React Native's gradle plugin supports JDK 17; the machine default may be newer.
JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export JAVA_HOME
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

cd "$ROOT"
# The on-device speech engine (libtinyasr_jni.so + Uzbek model) is gitignored: build it when this checkout has none.
ENGINE="modules/tinyasr/android/src/main"
for f in jniLibs/arm64-v8a/libtinyasr_jni.so jniLibs/armeabi-v7a/libtinyasr_jni.so assets/tinyasr/uz.tzf assets/tinyasr/silero_vad.onnx; do
  [ -f "$ENGINE/$f" ] || { ./scripts/build-tinyasr-android.sh; break; }
done
if [ "${1:-}" = "--clean" ] || [ ! -d android ]; then
  npx expo prebuild --platform android --clean --no-install
fi
./scripts/check-firebase.sh build-apk
# Gradle does not see env changes (EXPO_PUBLIC_*) and would reuse the last JS bundle: always bundle again.
rm -rf android/app/build/generated/assets/react android/app/build/generated/sourcemaps/react
# 32-bit ARM too: cheap restaurant tablets often run a 32-bit Android.
(cd android && ./gradlew --no-daemon assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a)

APK="android/app/build/outputs/apk/release/app-release.apk"
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
SIGNED_BY="$("$BT/apksigner" verify --print-certs "$APK" | grep -E 'SHA-256 digest' | head -1 | sed -E 's/.*: //')"
KEY="$("$JAVA_HOME/bin/keytool" -list -v -keystore "$AETHERA_UPLOAD_STORE_FILE" -alias "$AETHERA_UPLOAD_KEY_ALIAS" \
  -storepass:env AETHERA_UPLOAD_STORE_PASSWORD | grep -E 'SHA256:' | head -1 | sed -E 's/.*SHA256: *//; s/://g' | tr 'A-F' 'a-f')"
if [ -z "$SIGNED_BY" ] || [ "$SIGNED_BY" != "$KEY" ]; then
  echo "build-apk: the APK is NOT signed with the release key" >&2
  exit 1
fi
MANIFEST="$(find android/app/build/intermediates -path '*release*' -name AndroidManifest.xml | head -1)"
grep -q 'usesCleartextTraffic="true"' "$MANIFEST" \
  || { echo "build-apk: cleartext HTTP is not allowed in the release manifest (LAN server is http://)" >&2; exit 1; }
# Without it Android refuses to open the installer for the in-app APK update (src/data/apk-update.tsx).
grep -q 'android.permission.REQUEST_INSTALL_PACKAGES' "$MANIFEST" \
  || { echo "build-apk: REQUEST_INSTALL_PACKAGES is missing in the release manifest (run with --clean)" >&2; exit 1; }

# The APK update feed is baked into the bundle: a phone with a wrong one never updates again.
FEED="${EXPO_PUBLIC_APK_FEED_URL:-https://updates.aethera.uz/pos/android/latest.json}"
# grep -c reads to the end (grep -q would close the pipe early and fail the pipeline under pipefail).
[ "$(unzip -p "$APK" assets/index.android.bundle | LC_ALL=C grep -acF "$FEED")" != 0 ] \
  || { echo "build-apk: the JS bundle does not contain the APK feed $FEED" >&2; exit 1; }

# Voice order runs on the phone: the engine for both ABIs and the model must be inside, and no audio may go to a server.
CONTENTS="$(unzip -l "$APK")"
for f in lib/arm64-v8a/libtinyasr_jni.so lib/armeabi-v7a/libtinyasr_jni.so assets/tinyasr/uz.tzf assets/tinyasr/silero_vad.onnx; do
  case "$CONTENTS" in *" $f"*) ;; *) echo "build-apk: $f is missing in the APK (speech engine)" >&2; exit 1 ;; esac
done
[ "$(unzip -p "$APK" assets/index.android.bundle | LC_ALL=C grep -acF '/pos/stt')" = 0 ] \
  || { echo "build-apk: the JS bundle still talks to the server STT (/pos/stt)" >&2; exit 1; }

OUT="${APK_OUT:-dist/aethera-pos.apk}"
mkdir -p "$(dirname "$OUT")"
cp "$APK" "$OUT"
echo "build-apk: $OUT ($(du -h "$OUT" | cut -f1)), signed with the release key, feed $FEED"
