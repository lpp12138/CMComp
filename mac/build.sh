#!/bin/bash
set -eu
cd "$(dirname "$0")"
app="$PWD/CMComp.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
node ../scripts/mac-reader.mjs "$app/Contents/Resources"
cp Info.plist "$app/Contents/Info.plist"
if [[ "${VITE_RELEASE_TAG:-}" =~ ^release-[1-9][0-9]*$ ]]; then
  plutil -insert CMCompReleaseTag -string "$VITE_RELEASE_TAG" "$app/Contents/Info.plist"
fi
icons=$(mktemp -d)
trap 'rm -rf "$icons"' EXIT
mkdir "$icons/CMComp.iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" ../public/icon-512.png --out "$icons/CMComp.iconset/icon_${size}x${size}.png" >/dev/null
done
for size in 16 128 256; do
  pixels=$((size*2))
  cp "$icons/CMComp.iconset/icon_${pixels}x${pixels}.png" "$icons/CMComp.iconset/icon_${size}x${size}@2x.png"
done
for size in 32 512; do
  sips -z "$((size*2))" "$((size*2))" ../public/icon-512.png --out "$icons/CMComp.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons/CMComp.iconset" -o "$app/Contents/Resources/CMComp.icns"
swiftc -swift-version 5 -target "$(uname -m)-apple-macosx13.0" -O -o "$app/Contents/MacOS/CMComp" Bridge.swift Diagnostics.swift Session.swift LinkReader.swift main.swift
codesign --force --sign - "$app"
if [ "${1:-}" = --open ]; then
  open "$app"
else
  printf '%s\n' "$app"
fi
