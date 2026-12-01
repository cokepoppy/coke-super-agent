#!/bin/bash
set -euo pipefail
umask 077

release_id="$(basename "$(dirname "$0")")"
state_root="$HOME/.local/share/coke-super-agent"
artifact="$state_root/releases/$release_id"
state_file="$artifact/state.json"
launch_domain="gui/$(/usr/bin/id -u)"
label="com.coke.super-agent.api"
previous_plist="$artifact/launch-agents/previous-api.plist"
[ -r "$state_file" ] && [ -r "$previous_plist" ] || { echo "Rollback state is unavailable for $release_id." >&2; exit 1; }
exec > >(tee -a "$artifact/rollback.log") 2>&1
echo "rollback=$release_id stage=preflight api_only=true"

if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then
  /bin/launchctl bootout "$launch_domain/$label" >/dev/null 2>&1 || true
  removed=0
  for _ in $(seq 1 100); do if ! /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then removed=1; break; fi; sleep 0.3; done
  if [ "$removed" != "1" ]; then echo "API LaunchAgent remained loaded during rollback." >&2; exit 1; fi
fi
/usr/bin/install -m 0644 "$previous_plist" "$HOME/Library/LaunchAgents/$label.plist"
/bin/launchctl bootstrap "$launch_domain" "$HOME/Library/LaunchAgents/$label.plist" >/dev/null 2>&1 || true
loaded=0
for _ in $(seq 1 100); do if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then loaded=1; break; fi; sleep 0.3; done
if [ "$loaded" != "1" ]; then echo "Previous API LaunchAgent failed to register." >&2; exit 1; fi
ready=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 http://127.0.0.1:8080/health >/dev/null && curl -fsS --max-time 3 https://codex.cokeagent.com/super-agent/health >/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" != "1" ]; then echo "Rollback API health checks failed." >&2; exit 1; fi
echo "rollback=$release_id stage=complete api=200 public_health=200 previous_api_plist_restored=true"
