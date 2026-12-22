#!/bin/bash
# Push on Android needs Firebase inside the APK (src/data/push.ts). Without it the app builds, runs and stays silent:
# no phone ever gets a token. So a build stops here instead. Run from the repo root after `expo prebuild`; $1 = who asks.
# google-services.json is not in git: copy it from the main checkout (Firebase console → uz.aethera.pos).
set -euo pipefail
WHO="${1:-check-firebase}"
FILE=google-services.json
[ -f "$FILE" ] || { echo "$WHO: $FILE is missing in the repo root (push would be dead in this build)" >&2; exit 1; }
grep -q '"package_name": *"uz.aethera.pos"' "$FILE" || { echo "$WHO: $FILE is not for uz.aethera.pos" >&2; exit 1; }
cmp -s "$FILE" "android/app/$FILE" && grep -q 'com.google.gms.google-services' android/app/build.gradle \
  || { echo "$WHO: android/ was generated without this $FILE (run build-apk.sh with --clean)" >&2; exit 1; }
