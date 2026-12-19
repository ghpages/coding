#!/usr/bin/env bash
set -euo pipefail

# Builds the static DartPad Flutter WebWorker SDK bundle (DartPad SDK Protocol v1.0)
# containing: worker.js, worker.wasm, sandbox.js, sdk.tar, version.json, and Flutter Web assets.
#
# Requirements:
#   - Dart SDK >= 3.12 (https://dart.dev/get-dart)
#
# Usage:
#   ./scripts/build-flutter-sdk.sh [output-dir] [channel]
#   ./scripts/build-flutter-sdk.sh dist-flutter-sdk stable
#
# Hosting (zero backend, pure Flutter Webapp preview):
#   1. Cloudflare R2 (recommended, free 10 GB, zero egress, supports >25 MB sdk.tar):
#        Upload dist-flutter-sdk/ to an R2 bucket with public access + CORS AllowOrigin: *
#        Set VITE_FLUTTER_SDK_URL=https://<your-bucket>.r2.dev/dartpad/flutter
#   2. Dedicated GitHub Pages repo (free, 100 MB per-file limit, CORS * by default):
#        Push dist-flutter-sdk/ to a repo with GitHub Pages enabled
#        Set VITE_FLUTTER_SDK_URL=https://<org>.github.io/<repo>

OUT_DIR="${1:-dist-flutter-sdk}"
CHANNEL="${2:-stable}"

if ! command -v dart >/dev/null 2>&1; then
  echo "Error: 'dart' CLI not found. Install Dart SDK >= 3.12 first." >&2
  exit 1
fi

TMP_WORK="$(mktemp -d)"
trap 'rm -rf "$TMP_WORK"' EXIT

cat > "$TMP_WORK/pubspec.yaml" <<'EOF'
name: dartpad_sdk_builder
environment:
  sdk: '>=3.12.0 <4.0.0'
dependencies:
  dartpad: ^0.2.2
EOF

echo "Resolving package:dartpad..."
(cd "$TMP_WORK" && dart pub get)

ABS_OUT="$(mkdir -p "$OUT_DIR" && cd "$OUT_DIR" && pwd)"
echo "Generating Flutter DartPad SDK bundle (channel=$CHANNEL) into $ABS_OUT..."
(
  cd "$TMP_WORK"
  dart run dartpad setup flutter \
    --channel="$CHANNEL" \
    --web-sdk=copy \
    --output="$ABS_OUT"
)

echo ""
echo "Done! Generated static DartPad Flutter SDK bundle at: $ABS_OUT"
ls -lh "$ABS_OUT"
