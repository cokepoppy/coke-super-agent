#!/bin/bash
set -euo pipefail
umask 077

repo_root="$(cd "$(dirname "$0")/../.." && pwd -P)"
release_id="$(basename "$(dirname "$0")")"
state_root="$HOME/.local/share/coke-super-agent"
artifact_root="$state_root/releases"
artifact="$artifact_root/$release_id"
env_file="$HOME/.local/share/csa-cube-node/coke-super-agent.env"
node_bin="$HOME/.local/opt/node-v24.18.0-darwin-arm64/bin/node"
launch_domain="gui/$(/usr/bin/id -u)"
label="com.coke.super-agent.public-web"
installed_plist="$HOME/Library/LaunchAgents/$label.plist"

if [ -e "$artifact" ]; then echo "Release artifacts already exist: $artifact" >&2; exit 1; fi
if [ ! -r "$env_file" ] || [ ! -x "$node_bin" ]; then echo "Application release prerequisites are missing." >&2; exit 1; fi
if [ -n "$(git -C "$repo_root" status --porcelain)" ]; then echo "Commit all source and release scripts before deployment." >&2; exit 1; fi
head_commit="$(git -C "$repo_root" rev-parse HEAD)"
branch="$(git -C "$repo_root" branch --show-current)"
upstream_commit="$(git -C "$repo_root" rev-parse '@{u}')"
main_commit="$(git -C "$repo_root" rev-parse main)"
origin_main_commit="$(git -C "$repo_root" rev-parse origin/main)"
if [ "$branch" != "codex/superagent-memory-project-routing" ] || [ "$head_commit" != "$upstream_commit" ] || [ "$main_commit" != "$origin_main_commit" ]; then
  echo "Deploy only the pushed feature branch with current main." >&2
  exit 1
fi
if [ ! -L "$state_root/current" ]; then echo "The current release pointer is missing." >&2; exit 1; fi
previous_target="$(python3 - "$state_root/current" <<'PY'
import os, pathlib, sys
p = pathlib.Path(sys.argv[1])
target = pathlib.Path(os.path.realpath(p))
if not target.is_dir() or not (target / "web" / "index.html").is_file():
    raise SystemExit("Current release target is not complete: " + str(target))
print(target)
PY
)"
free_app_kib="$(df -Pk "$state_root" | awk 'NR == 2 { print $4 }')"
if [ "$free_app_kib" -lt 1048576 ]; then echo "Application volume needs at least 1 GiB free." >&2; exit 1; fi
curl -fsS --max-time 5 http://127.0.0.1:5174/super-agent/ >/dev/null
curl -fsS --max-time 5 https://codex.cokeagent.com/super-agent/ >/dev/null

mkdir -p "$artifact_root"
mkdir -m 0700 "$artifact"
mkdir "$artifact/source" "$artifact/web" "$artifact/launch-agents"
exec > >(tee -a "$artifact/deploy.log") 2>&1
echo "release=$release_id stage=preflight branch=$branch commit=$head_commit previous=$previous_target free_app_kib=$free_app_kib api_restart=false"

git -C "$repo_root" archive "$head_commit" | tar -xf - -C "$artifact/source"
ln -s "$repo_root/node_modules" "$artifact/source/node_modules"
echo "release=$release_id stage=build-public-web"
(cd "$artifact/source" && CSA_PUBLIC_BASE_PATH=/super-agent/ npm run build -- --outDir "$artifact/web" --emptyOutDir)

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
fd, tmp = tempfile.mkstemp(prefix=".plist.", dir=str(output.parent))
try:
    with os.fdopen(fd, "wb") as f: plistlib.dump(job, f, sort_keys=False)
    os.chmod(tmp, 0o644)
    os.replace(tmp, output)
finally:
    if os.path.exists(tmp): os.unlink(tmp)
PY
  /usr/bin/plutil -lint "$output"
}

write_web_plist "$artifact" "$artifact/launch-agents/$label.plist"
python3 - "$artifact/state.json" "$previous_target" "$head_commit" <<'PY'
import json, os, pathlib, sys
path = pathlib.Path(sys.argv[1])
path.write_text(json.dumps({"release": path.parent.name, "previousTarget": sys.argv[2], "commit": sys.argv[3]}, sort_keys=True) + "\n")
os.chmod(path, 0o600)
PY
python3 - "$artifact" "$state_root/current" <<'PY'
import os, pathlib, sys
target, link = sys.argv[1], pathlib.Path(sys.argv[2])
tmp = link.with_name(".current.next")
try: tmp.unlink()
except FileNotFoundError: pass
os.symlink(target, tmp)
os.replace(tmp, link)
PY

restart_web() {
  source_plist="$1"
  destination="$HOME/Library/LaunchAgents/$label.plist"
  if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then
    /bin/launchctl bootout "$launch_domain/$label" >/dev/null 2>&1 || true
    removed=0
    for _ in $(seq 1 100); do
      if ! /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then removed=1; break; fi
      sleep 0.3
    done
    if [ "$removed" != "1" ]; then echo "LaunchAgent remained loaded after bootout." >&2; return 1; fi
  fi
  /usr/bin/install -m 0644 "$source_plist" "$destination"
  bootstrap_status=0
  /bin/launchctl bootstrap "$launch_domain" "$destination" >/dev/null 2>&1 || bootstrap_status=$?
  loaded=0
  for _ in $(seq 1 100); do
    if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then loaded=1; break; fi
    sleep 0.3
  done
  if [ "$loaded" != "1" ]; then echo "Public web LaunchAgent failed to register (bootstrap=$bootstrap_status)." >&2; return 1; fi
  echo "release=$release_id stage=launchagent.loaded bootstrap_status=$bootstrap_status"
}

asset_from_index() {
  python3 - "$1" "$2" <<'PY'
import pathlib, re, sys
html = pathlib.Path(sys.argv[1]).read_text()
extension = re.escape(sys.argv[2])
match = re.search(r'(?:src|href)="/super-agent/assets/([^"]+\.' + extension + r')"', html)
if not match: raise SystemExit("Could not find a fingerprinted asset in " + sys.argv[1])
print(match.group(1))
PY
}
require_listener_release() {
  pids="$(/usr/sbin/lsof -nP -tiTCP:5174 -sTCP:LISTEN 2>/dev/null || true)"
  count="$(printf '%s\n' "$pids" | awk 'NF { n += 1 } END { print n + 0 }')"
  if [ "$count" != "1" ]; then echo "Expected one listener on port 5174; found $count." >&2; return 1; fi
  pid="$(printf '%s\n' "$pids" | sed -n '1p')"
  actual_cwd="$(/usr/sbin/lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | sed -n '1p')"
  command_line="$(ps -p "$pid" -o command=)"
  if [ "$actual_cwd" != "$artifact/source" ] || [[ "$command_line" != *"$artifact/web"* ]]; then
    echo "Port 5174 is not served by this release (cwd=$actual_cwd)." >&2
    return 1
  fi
  echo "release=$release_id stage=listener.verified port=5174 pid=$pid cwd=$actual_cwd"
}

echo "release=$release_id stage=service.restart target=public-web only"
restart_web "$artifact/launch-agents/$label.plist"
ready=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 http://127.0.0.1:5174/super-agent/health >/dev/null \
    && curl -fsS --max-time 3 https://codex.cokeagent.com/super-agent/health >/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" != "1" ]; then echo "Web health checks failed. Run this release's rollback.sh." >&2; exit 1; fi
require_listener_release

expected_js="$(asset_from_index "$artifact/web/index.html" js)"
expected_css="$(asset_from_index "$artifact/web/index.html" css)"
local_index="$(curl -fsS --max-time 5 -H 'Cache-Control: no-cache' "http://127.0.0.1:5174/super-agent/?release=$release_id")"
public_index="$(curl -fsS --max-time 8 -H 'Cache-Control: no-cache' "https://codex.cokeagent.com/super-agent/?release=$release_id")"
if [[ "$local_index" != *"$expected_js"* || "$local_index" != *"$expected_css"* ]]; then echo "Local web index does not reference this release's assets." >&2; exit 1; fi
if [[ "$public_index" != *"$expected_js"* || "$public_index" != *"$expected_css"* ]]; then echo "Public web index does not reference this release's assets." >&2; exit 1; fi
for asset in "$expected_js" "$expected_css"; do
  expected_hash="$(shasum -a 256 "$artifact/web/assets/$asset" | awk '{print $1}')"
  public_hash="$(curl -fsS --max-time 10 "https://codex.cokeagent.com/super-agent/assets/$asset" | shasum -a 256 | awk '{print $1}')"
  if [ "$public_hash" != "$expected_hash" ]; then echo "Public asset hash mismatch: $asset" >&2; exit 1; fi
  echo "release=$release_id stage=public.asset.verified file=$asset sha256=$public_hash"
done
api_status="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/health)"
if [ "$api_status" != "200" ]; then echo "API health changed during static deployment: $api_status" >&2; exit 1; fi
echo "release=$release_id stage=complete commit=$head_commit local_web=200 public_web=200 public_assets=verified api=$api_status api_restarted=false"
