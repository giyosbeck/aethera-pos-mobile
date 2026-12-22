#!/bin/bash
# Builds the Google Play bundle: dist/aethera-pos-play.aab (gitignored; AAB_OUT=<path> writes it elsewhere).
# Same code, key and speech engine as scripts/build-apk.sh, but the Play variant of the config (app.config.js,
# AETHERA_STORE=play): no REQUEST_INSTALL_PACKAGES, versionCode 1000 + the sideload one, so the APK self-update is off.
# Always regenerates android/ (the manifest differs from the sideload APK's): run build-apk.sh with --clean after it.
# Local gradle, not an EAS cloud build: the engine .so + model are gitignored and the keystore stays on this Mac.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CREDENTIALS="${CREDENTIALS:-$ROOT/credentials}"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
[ -f "$CREDENTIALS" ] || { echo "build-play-aab: $CREDENTIALS is missing (see credentials.example)" >&2; exit 1; }

value() { grep -E "^$1=" "$CREDENTIALS" | head -1 | cut -d= -f2-; }
for key in ANDROID_RELEASE_KEYSTORE ANDROID_RELEASE_KEY_ALIAS ANDROID_RELEASE_PASSWORD; do
  [ -n "$(value "$key")" ] || { echo "build-play-aab: $key is missing in $CREDENTIALS" >&2; exit 1; }
done
AETHERA_UPLOAD_STORE_FILE="$(value ANDROID_RELEASE_KEYSTORE)"
AETHERA_UPLOAD_KEY_ALIAS="$(value ANDROID_RELEASE_KEY_ALIAS)"
AETHERA_UPLOAD_STORE_PASSWORD="$(value ANDROID_RELEASE_PASSWORD)"
AETHERA_UPLOAD_KEY_PASSWORD="$AETHERA_UPLOAD_STORE_PASSWORD"
export AETHERA_UPLOAD_STORE_FILE AETHERA_UPLOAD_KEY_ALIAS AETHERA_UPLOAD_STORE_PASSWORD AETHERA_UPLOAD_KEY_PASSWORD
[ -f "$AETHERA_UPLOAD_STORE_FILE" ] || { echo "build-play-aab: the keystore file does not exist" >&2; exit 1; }

JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export JAVA_HOME
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export AETHERA_STORE=play

cd "$ROOT"
ENGINE="modules/tinyasr/android/src/main"
for f in jniLibs/arm64-v8a/libtinyasr_jni.so jniLibs/armeabi-v7a/libtinyasr_jni.so assets/tinyasr/uz.tzf assets/tinyasr/silero_vad.onnx; do
  [ -f "$ENGINE/$f" ] || { ./scripts/build-tinyasr-android.sh; break; }
done
npx expo prebuild --platform android --clean --no-install
./scripts/check-firebase.sh build-play-aab
rm -rf android/app/build/generated/assets/react android/app/build/generated/sourcemaps/react
(cd android && ./gradlew --no-daemon bundleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a)

AAB="android/app/build/outputs/bundle/release/app-release.aab"
# Signed with the release key (Play App Signing uses this same key, so phones that have the sideload APK can update).
SIGNED_BY="$("$JAVA_HOME/bin/keytool" -printcert -jarfile "$AAB" | grep -E 'SHA256:' | head -1 | sed -E 's/.*SHA256: *//; s/://g' | tr 'A-F' 'a-f')"
KEY="$("$JAVA_HOME/bin/keytool" -list -v -keystore "$AETHERA_UPLOAD_STORE_FILE" -alias "$AETHERA_UPLOAD_KEY_ALIAS" \
  -storepass:env AETHERA_UPLOAD_STORE_PASSWORD | grep -E 'SHA256:' | head -1 | sed -E 's/.*SHA256: *//; s/://g' | tr 'A-F' 'a-f')"
if [ -z "$SIGNED_BY" ] || [ "$SIGNED_BY" != "$KEY" ]; then
  echo "build-play-aab: the AAB is NOT signed with the release key" >&2
  exit 1
fi

# The AAB's manifest is protobuf: its strings are plain UTF-8.
[ "$(unzip -p "$AAB" base/manifest/AndroidManifest.xml | LC_ALL=C grep -acF REQUEST_INSTALL_PACKAGES)" = 0 ] \
  || { echo "build-play-aab: REQUEST_INSTALL_PACKAGES is in the Play manifest" >&2; exit 1; }
MERGED="$(find android/app/build/intermediates -path '*release*' -name AndroidManifest.xml | head -1)"
grep -q 'usesCleartextTraffic="true"' "$MERGED" \
  || { echo "build-play-aab: cleartext HTTP is not allowed in the release manifest (LAN server is http://)" >&2; exit 1; }
for permission in REQUEST_INSTALL_PACKAGES SYSTEM_ALERT_WINDOW; do
  grep -q "android.permission.$permission\"" "$MERGED" && { echo "build-play-aab: $permission in $MERGED" >&2; exit 1; }
done
CODE="$(grep -oE 'android:versionCode="[0-9]+"' "$MERGED" | grep -oE '[0-9]+')"
[ "$CODE" -ge 1000 ] || { echo "build-play-aab: versionCode $CODE is not in the Play range (1000+)" >&2; exit 1; }

CONTENTS="$(unzip -l "$AAB")"
for f in base/lib/arm64-v8a/libtinyasr_jni.so base/lib/armeabi-v7a/libtinyasr_jni.so base/assets/tinyasr/uz.tzf base/assets/tinyasr/silero_vad.onnx; do
  case "$CONTENTS" in *" $f"*) ;; *) echo "build-play-aab: $f is missing in the AAB (speech engine)" >&2; exit 1 ;; esac
done
[ "$(unzip -p "$AAB" base/assets/index.android.bundle | LC_ALL=C grep -acF '/pos/stt')" = 0 ] \
  || { echo "build-play-aab: the JS bundle still talks to the server STT (/pos/stt)" >&2; exit 1; }

OUT="${AAB_OUT:-dist/aethera-pos-play.aab}"
mkdir -p "$(dirname "$OUT")"
cp "$AAB" "$OUT"
echo "build-play-aab: $OUT ($(du -h "$OUT" | cut -f1)), versionCode $CODE, signed with the release key"
