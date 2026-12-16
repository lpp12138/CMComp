#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p output
image="output/CMComp-macOS-$(uname -m).dmg"
temp=$(mktemp -d)
mount="$temp/volume"
cleanup() {
  if [ -d "$mount" ] && mount | grep -Fq " on $mount ("; then
    hdiutil detach "$mount" || hdiutil detach -force "$mount" || return 1
  fi
  rmdir "$mount" 2>/dev/null || true
  rm -f "$temp/CMComp.dmg"
  rmdir "$temp"
}
trap cleanup EXIT
python3 -m dmgbuild -s mac/dmg.py CMComp "$temp/CMComp.dmg"
hdiutil verify "$temp/CMComp.dmg"
hdiutil attach "$temp/CMComp.dmg" -mountpoint "$mount" -readonly -nobrowse
codesign --verify --deep --strict "$mount/CMComp.app"
test -x "$mount/CMComp.app/Contents/MacOS/CMComp"
test -s "$mount/CMComp.app/Contents/Resources/CMComp.icns"
cmp "$mount/.VolumeIcon.icns" "$mount/CMComp.app/Contents/Resources/CMComp.icns"
test "$(readlink "$mount/Applications")" = /Applications
python3 - "$mount" <<'PY'
import sys
from ds_store import DSStore
from pathlib import Path

volume = Path(sys.argv[1])
with DSStore.open(str(volume / ".DS_Store"), "r") as store:
    assert store["."]["icvl"] == (b"type", b"icnv"), store["."]["icvl"]
    assert store["."]["icvp"]["backgroundImageAlias"]
    assert store["CMComp.app"]["Iloc"] == (148, 146)
    assert store["Applications"]["Iloc"] == (452, 146)
    assert any(volume.glob(".background.*"))
PY
hdiutil detach "$mount"
mv -f "$temp/CMComp.dmg" "$image"
