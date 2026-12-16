#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
npm ci --no-audit
npm run build
install_cmcomp_service() (
label=local.cmcomp.$1
domain="gui/$(id -u)"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs" data
config="$HOME/Library/LaunchAgents/$label.plist"
tmp=$(mktemp "$config.XXXXXX")
trap 'rm -f "$tmp"' EXIT
plutil -create xml1 "$tmp"
plutil -insert Label -string "$label" "$tmp"
plutil -insert WorkingDirectory -string "$PWD" "$tmp"
plutil -insert ProgramArguments -json '[]' "$tmp"
plutil -insert ProgramArguments.0 -string "$(command -v node)" "$tmp"
plutil -insert ProgramArguments.1 -string "$PWD/server.mjs" "$tmp"
plutil -insert EnvironmentVariables -json '{}' "$tmp"
plutil -insert EnvironmentVariables.CMCOMP_MODE -string "$1" "$tmp"
plutil -insert EnvironmentVariables.PORT -string "$2" "$tmp"
if [[ "$1" == web ]]; then
  plutil -insert EnvironmentVariables.TEAM_SERVER -string "${TEAM_SERVER:-http://127.0.0.1:4318}" "$tmp"
fi
plutil -insert RunAtLoad -bool YES "$tmp"
plutil -insert KeepAlive -bool YES "$tmp"
for stream in StandardOutPath StandardErrorPath; do
  plutil -insert "$stream" -string "$HOME/Library/Logs/CMComp-$1.log" "$tmp"
done
if cmp -s "$tmp" "$config" && launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl kickstart -k "$domain/$label"
else
  mv "$tmp" "$config"
  if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
  for attempt in {1..10}; do
    if launchctl bootstrap "$domain" "$config"; then break; fi
    sleep 1
  done
fi
launchctl print "$domain/$label" >/dev/null
for attempt in {1..20}; do
  if curl -fs "http://127.0.0.1:$2/api/config" >/dev/null; then
    echo "CMComp $1 http://127.0.0.1:$2/"
    exit 0
  fi
  sleep 1
done
tail "$HOME/Library/Logs/CMComp-$1.log"
exit 1
)
label=local.cmcomp.team
domain="gui/$(id -u)"
config="$HOME/Library/LaunchAgents/$label.plist"
owns_team() {
  [[ -f "$config" ]] && [[ "$(plutil -extract WorkingDirectory raw "$config")" == "$PWD" ]]
}
if [[ -z "${TEAM_SERVER:-}" || "$TEAM_SERVER" =~ ^http://(127\.0\.0\.1|localhost):4318/?$ ]]; then
  # An explicitly selected local API may already be running outside launchd.
  if [[ -n "${TEAM_SERVER:-}" ]] && ! owns_team &&
    curl -fs --max-time 3 "${TEAM_SERVER%/}/api/config" | grep -q '"teamServer"'; then
    echo "CMComp team $TEAM_SERVER"
  else
    install_cmcomp_service team 4318
  fi
elif owns_team; then
  if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
  rm -f "$config"
fi
install_cmcomp_service web 4317
mac/build.sh
