#!/bin/bash
# Downloads the two model files the speech engine needs (Uzbek recognizer, Silero VAD) from the tinyasr repository, at the
# commit our copy of its source comes from, into .tinyasr-models/ (gitignored). Then run the build-tinyasr-* scripts with
# MODELS="$PWD/.tinyasr-models".
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMMIT=074a32767c4e9a1088355399156372b38ee09354
OUT="$ROOT/.tinyasr-models"
mkdir -p "$OUT"
for file in uz.tzf silero_vad.onnx; do
  curl -fsSL "https://raw.githubusercontent.com/dkaraush/tinyasr/$COMMIT/models/$file.gz" | gunzip > "$OUT/$file"
done
echo "fetch-tinyasr-models: $(du -sh "$OUT" | cut -f1) in $OUT"
