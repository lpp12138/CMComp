#!/bin/bash
set -eu
cd "$(dirname "$0")"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
swiftc -swift-version 5 Bridge.swift LinkWindow.swift BridgeTests.swift -o "$temp/BridgeTests"
"$temp/BridgeTests" "$@"
plutil -lint Info.plist
