#!/bin/bash
set -euo pipefail
umask 077

repo_root="$(cd "$(dirname "$0")/../.." && pwd -P)"
release_id="$(basename "$(dirname "$0")")"
state_root="$HOME/.local/share/coke-super-agent"
artifact="$state_root/releases/$release_id"
state_file="$artifact/state.json"
launch_domain="gui/$(/usr/bin/id -u)"
label="com.coke.super-agent.public-web"
if [ ! -r "$state_file" ]; then echo "No deployment state is available for $release_id." >&2; exit 1; fi
previous_target="$(python3 - "$state_file" <<'PY'
import json, pathlib, sys
state = json.loads(pathlib.Path(sys.argv[1]).read_text())
target = pathlib.Path(state["previousTarget"])
if not target.is_dir() or not (target / "web" / "index.html").is_file():
    raise SystemExit("Previous web release is missing: " + str(target))
print(target)
PY
)"
exec > >(tee -a "$artifact/rollback.log") 2>&1
echo "rollback=$release_id stage=preflight target=$previous_target"

write_web_plist() {
  target="$1"
  output="$2"
  python3 - "$repo_root/deploy/macos/$label.plist" "$target" "$output" <<'PY'
import os, pathlib, plistlib, sys, tempfile
template, target, output = map(pathlib.Path, sys.argv[1:])
source, web = target / "source", target / "web"
with template.open("rb") as f: job = plistlib.load(f)
args = list(job["ProgramArguments"])
for i, arg in enumerate(args):
    if arg.endswith("/current/source/node_modules/vite/bin/vite.js"):
        args[i] = str(source / "node_modules/vite/bin/vite.js")
    elif arg == "/Users/shangguan/.local/share/coke-super-agent/current/web":
        args[i] = str(web)
job["ProgramArguments"] = args
job["WorkingDirectory"] = str(source)
output.parent.mkdir(parents=True, exist_ok=True)
fd, tmp = tempfile.mkstemp(prefix=".plist.rollback.", dir=str(output.parent))
try:
    with os.fdopen(fd, "wb") as f: plistlib.dump(job, f, sort_keys=False)
    os.chmod(tmp, 0o644)
    os.replace(tmp, output)
finally:
    if os.path.exists(tmp): os.unlink(tmp)
PY
  /usr/bin/plutil -lint "$output"
}

write_web_plist "$previous_target" "$artifact/launch-agents/$label.rollback.plist"
python3 - "$previous_target" "$state_root/current" <<'PY'
import os, pathlib, sys
target, link = sys.argv[1], pathlib.Path(sys.argv[2])
tmp = link.with_name(".current.rollback")
try: tmp.unlink()
except FileNotFoundError: pass
os.symlink(target, tmp)
os.replace(tmp, link)
PY

if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then
  /bin/launchctl bootout "$launch_domain/$label" >/dev/null 2>&1 || true
  removed=0
  for _ in $(seq 1 100); do
    if ! /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then removed=1; break; fi
    sleep 0.3
  done
  if [ "$removed" != "1" ]; then echo "Public web LaunchAgent remained loaded after bootout." >&2; exit 1; fi
fi
/usr/bin/install -m 0644 "$artifact/launch-agents/$label.rollback.plist" "$HOME/Library/LaunchAgents/$label.plist"
bootstrap_status=0
/bin/launchctl bootstrap "$launch_domain" "$HOME/Library/LaunchAgents/$label.plist" >/dev/null 2>&1 || bootstrap_status=$?
loaded=0
for _ in $(seq 1 100); do
  if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then loaded=1; break; fi
  sleep 0.3
done
if [ "$loaded" != "1" ]; then echo "Previous public web service failed to register (bootstrap=$bootstrap_status)." >&2; exit 1; fi

ready=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 http://127.0.0.1:5174/super-agent/health >/dev/null \
    && curl -fsS --max-time 3 https://codex.cokeagent.com/super-agent/health >/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" != "1" ]; then echo "Rollback health checks failed." >&2; exit 1; fi
echo "rollback=$release_id stage=complete local_web=200 public_web=200 api_restarted=false"
