#!/bin/bash
set -eu
cd "$(dirname "$0")"
app="$PWD/CMComp.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp Info.plist "$app/Contents/Info.plist"
swiftc -swift-version 5 -target "$(uname -m)-apple-macosx13.0" -O -o "$app/Contents/MacOS/CMComp" Bridge.swift main.swift
codesign --force --sign - "$app"
if [ "${1:-}" = --open ]; then
  open "$app"
else
  printf '%s\n' "$app"
fi
