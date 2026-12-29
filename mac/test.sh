#!/bin/bash
set -eu
cd "$(dirname "$0")"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
node ../scripts/mac-reader.mjs "$temp"
swiftc -swift-version 5 Bridge.swift Diagnostics.swift Session.swift LinkReader.swift ReaderTests.swift DirectoryTests.swift BridgeTests.swift -o "$temp/BridgeTests"
"$temp/BridgeTests" "$@" "$temp"
swiftc -swift-version 5 Bridge.swift Diagnostics.swift Session.swift LinkReader.swift SessionIdleTests.swift -o "$temp/SessionIdleTests"
"$temp/SessionIdleTests"
plutil -lint Info.plist
