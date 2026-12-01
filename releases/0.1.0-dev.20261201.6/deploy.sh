#!/bin/bash
set -euo pipefail
umask 077

repo_root="$(cd "$(dirname "$0")/../.." && pwd -P)"
release_id="$(basename "$(dirname "$0")")"
state_root="$HOME/.local/share/coke-super-agent"
artifact="$state_root/releases/$release_id"
env_file="$HOME/.local/share/csa-cube-node/coke-super-agent.env"
node_bin="$HOME/.local/opt/node-v24.18.0-darwin-arm64/bin/node"
launch_domain="gui/$(/usr/bin/id -u)"
label="com.coke.super-agent.api"

if [ -e "$artifact" ]; then echo "Release artifact already exists: $artifact" >&2; exit 1; fi
if [ ! -r "$env_file" ] || [ ! -x "$node_bin" ]; then echo "Application release prerequisites are missing." >&2; exit 1; fi
if [ -n "$(git -C "$repo_root" status --porcelain)" ]; then echo "Commit all source and release scripts before deployment." >&2; exit 1; fi
branch="$(git -C "$repo_root" branch --show-current)"
head_commit="$(git -C "$repo_root" rev-parse HEAD)"
upstream_commit="$(git -C "$repo_root" rev-parse '@{u}')"
main_commit="$(git -C "$repo_root" rev-parse main)"
origin_main_commit="$(git -C "$repo_root" rev-parse origin/main)"
if [ "$branch" != "codex/superagent-memory-project-routing" ] || [ "$head_commit" != "$upstream_commit" ] || [ "$main_commit" != "$origin_main_commit" ]; then
  echo "Expected the pushed feature branch and a current main branch." >&2
  exit 1
fi
cd "$repo_root"
docker info >/dev/null
free_app_kib="$(df -Pk "$state_root" | awk 'NR == 2 { print $4 }')"
if [ "$free_app_kib" -lt 1048576 ]; then echo "Application volume needs at least 1 GiB free." >&2; exit 1; fi
curl -fsS --max-time 5 http://127.0.0.1:8080/health >/dev/null
curl -fsS --max-time 5 https://codex.cokeagent.com/super-agent/health >/dev/null

active_run_count() {
  DOTENV_CONFIG_PATH="$env_file" "$node_bin" "$repo_root/node_modules/tsx/dist/cli.mjs" -e '
import mysql from "mysql2/promise";
import { config } from "./src/server/config.ts";
void (async () => {
  const db = await mysql.createConnection(config.mysql);
  const [rows] = await db.query("SELECT COUNT(*) AS n FROM runs WHERE status IN (?, ?)", ["queued", "working"]);
  console.log(Number(rows[0].n));
  await db.end();
})().catch(error => { console.error("Database run-status query failed: " + (error instanceof Error ? error.message : String(error))); process.exitCode = 1; });
'
}

waiting_run_count() {
  DOTENV_CONFIG_PATH="$env_file" "$node_bin" "$repo_root/node_modules/tsx/dist/cli.mjs" -e '
import mysql from "mysql2/promise";
import { config } from "./src/server/config.ts";
void (async () => {
  const db = await mysql.createConnection(config.mysql);
  const [rows] = await db.query("SELECT COUNT(*) AS n FROM runs WHERE status = ?", ["waiting_for_user"]);
  console.log(Number(rows[0].n));
  await db.end();
})().catch(error => { console.error("Database waiting-run query failed: " + (error instanceof Error ? error.message : String(error))); process.exitCode = 1; });
'
}

ensure_no_running_dsh() {
  local containers container pids code
  containers="$(docker ps --filter label=com.coke-super-agent.role=tenant-desktop-dsh --format '{{.Names}}')"
  while IFS= read -r container; do
    [ -n "$container" ] || continue
    if pids="$(docker exec "$container" /usr/bin/pgrep -af run-task.bundle.mjs 2>/dev/null)"; then
      if [ -n "$pids" ]; then echo "Refusing API restart: tenant DSH is active." >&2; return 1; fi
    else
      code=$?
      if [ "$code" -ne 1 ]; then echo "Could not verify tenant DSH process state." >&2; return 1; fi
    fi
  done <<< "$containers"
}

active_runs="$(active_run_count)"
if [ "$active_runs" != "0" ]; then echo "There are queued or executing Agent runs; refusing the API restart." >&2; exit 1; fi
ensure_no_running_dsh
waiting_runs="$(waiting_run_count)"

mkdir -p "$(dirname "$artifact")"
mkdir -m 0700 "$artifact"
mkdir "$artifact/source" "$artifact/launch-agents"
exec > >(tee -a "$artifact/deploy.log") 2>&1
echo "release=$release_id stage=preflight commit=$head_commit free_app_kib=$free_app_kib active_runs=$active_runs waiting_runs=$waiting_runs api_only=true migrations=unchanged docker_cube_mysql_static_tunnel_unchanged=true"

git -C "$repo_root" archive "$head_commit" | tar -xf - -C "$artifact/source"
ln -s "$repo_root/node_modules" "$artifact/source/node_modules"
echo "release=$release_id stage=build"
(cd "$artifact/source" && npm run build)

active_runs="$(active_run_count)"
if [ "$active_runs" != "0" ]; then echo "An Agent run started while building; refusing the API restart." >&2; exit 1; fi
ensure_no_running_dsh

cp -p "$HOME/Library/LaunchAgents/$label.plist" "$artifact/launch-agents/previous-api.plist"
python3 - "$repo_root/deploy/macos/$label.plist" "$artifact/source" "$artifact/launch-agents/$label.plist" <<'PY'
import os, pathlib, plistlib, sys, tempfile
template, source, output = map(pathlib.Path, sys.argv[1:])
with template.open("rb") as f: job = plistlib.load(f)
args = list(job["ProgramArguments"])
for i, arg in enumerate(args):
    if arg.endswith("/current/source/node_modules/tsx/dist/cli.mjs"):
        args[i] = str(source / "node_modules/tsx/dist/cli.mjs")
job["ProgramArguments"] = args
job["WorkingDirectory"] = str(source)
fd, tmp = tempfile.mkstemp(prefix=".plist.", dir=str(output.parent))
try:
    with os.fdopen(fd, "wb") as f: plistlib.dump(job, f, sort_keys=False)
    os.chmod(tmp, 0o644)
    os.replace(tmp, output)
finally:
    if os.path.exists(tmp): os.unlink(tmp)
PY
/usr/bin/plutil -lint "$artifact/launch-agents/$label.plist"
python3 - "$artifact/state.json" "$head_commit" <<'PY'
import json, os, pathlib, sys
path = pathlib.Path(sys.argv[1])
path.write_text(json.dumps({"release": path.parent.name, "commit": sys.argv[2]}, sort_keys=True) + "\n")
os.chmod(path, 0o600)
PY

restart_api() {
  local plist="$1" destination="$HOME/Library/LaunchAgents/$label.plist" removed=0 loaded=0
  if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then
    /bin/launchctl bootout "$launch_domain/$label" >/dev/null 2>&1 || true
    for _ in $(seq 1 100); do if ! /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then removed=1; break; fi; sleep 0.3; done
    if [ "$removed" != "1" ]; then echo "API LaunchAgent remained loaded." >&2; return 1; fi
  fi
  /usr/bin/install -m 0644 "$plist" "$destination"
  /bin/launchctl bootstrap "$launch_domain" "$destination" >/dev/null 2>&1 || true
  for _ in $(seq 1 100); do if /bin/launchctl print "$launch_domain/$label" >/dev/null 2>&1; then loaded=1; break; fi; sleep 0.3; done
  if [ "$loaded" != "1" ]; then echo "API LaunchAgent failed to register." >&2; return 1; fi
}

active_runs="$(active_run_count)"
if [ "$active_runs" != "0" ]; then echo "An Agent run started before restart; refusing to stop the API." >&2; exit 1; fi
ensure_no_running_dsh
echo "release=$release_id stage=api.restart"
restart_api "$artifact/launch-agents/$label.plist"
ready=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 http://127.0.0.1:8080/health >/dev/null && curl -fsS --max-time 3 https://codex.cokeagent.com/super-agent/health >/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" != "1" ]; then echo "API health check failed; run this release's rollback.sh." >&2; exit 1; fi
auth_status="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/auth/session)"
if [ "$auth_status" != "401" ]; then echo "Expected anonymous API session to return 401; got $auth_status." >&2; exit 1; fi
listener_pid="$(/usr/sbin/lsof -nP -tiTCP:8080 -sTCP:LISTEN | head -1)"
listener_cwd="$(/usr/sbin/lsof -a -p "$listener_pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)"
if [ "$listener_cwd" != "$artifact/source" ]; then echo "API listener is not running from the expected release source." >&2; exit 1; fi
echo "release=$release_id stage=complete commit=$head_commit api=200 public_health=200 anonymous_api=$auth_status listener_verified=true migrations=unchanged waiting_runs_preserved=$waiting_runs desktop_image_unchanged=true chrome_sandbox_profile=deferred_until_desktop_access"
