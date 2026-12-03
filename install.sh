#!/usr/bin/env bash
# Download this file, review it, then run sudo bash install.sh [installation options].
set -Eeuo pipefail
umask 077
if [[ ${EUID} -ne 0 ]]; then echo 'Run this Linux server installer with sudo bash install-racksmith.sh.' >&2; exit 1; fi
if [[ $(uname -s) != Linux ]]; then echo 'This installer targets Linux servers. Use the manual Docker Compose guide on Windows/macOS.' >&2; exit 1; fi
for dependency in python3 curl; do
  if ! command -v "$dependency" >/dev/null; then
    echo "Missing $dependency. Install Python 3 (3.10+) and curl using your distribution package manager, then rerun. Ubuntu/Debian: sudo apt-get install python3 curl ca-certificates" >&2; exit 1
  fi
done
python3 -c 'import sys; assert sys.version_info >= (3,10)' || { echo 'Python 3.10+ is required.' >&2; exit 1; }
python3 -c 'from zoneinfo import ZoneInfo; ZoneInfo("Europe/London")' || { echo 'Timezone data is required. Ubuntu/Debian: sudo apt-get install tzdata; Alpine: sudo apk add tzdata' >&2; exit 1; }
case $(uname -m) in x86_64|aarch64|arm64) ;; *) echo 'Supported architectures: amd64 and arm64.' >&2; exit 1 ;; esac
bundle=$(mktemp -d)
trap 'rm -rf -- "$bundle"' EXIT
trap 'echo "RackSmith installation stopped before completion (exit $?). Rerun the installer to resume; existing configuration is preserved." >&2' ERR
# Resolve main once so the CLI and Compose template come from the same immutable commit.
if [[ -n ${RACKSMITH_SOURCE_REVISION:-} ]]; then
  [[ $RACKSMITH_SOURCE_REVISION =~ ^[a-f0-9]{40}$ ]] || { echo 'RACKSMITH_SOURCE_REVISION must be an immutable 40-character commit SHA.' >&2; exit 1; }
  printf '{"sha":"%s"}' "$RACKSMITH_SOURCE_REVISION" > "$bundle/commit.json"
else
  curl -fsSL --retry 3 https://api.github.com/repos/Kaevyx/RackSmith/commits/main -o "$bundle/commit.json"
fi
revision=$(python3 -c 'import json,sys,re; s=json.load(open(sys.argv[1]))["sha"]; assert re.fullmatch("[a-f0-9]{40}",s); print(s)' "$bundle/commit.json")
for file in scripts/racksmith.py scripts/manager.py scripts/image_progress.py scripts/docker-agent.py scripts/docker_agent_install.py compose.docker.yaml compose.management.yaml; do
  curl -fsSL --retry 3 "https://raw.githubusercontent.com/Kaevyx/RackSmith/$revision/$file" -o "$bundle/${file##*/}"
done
# Keep diagnostics available even if the first container start fails.
install -d -m 755 /usr/local/lib/racksmith
install -m 644 "$bundle/racksmith.py" "$bundle/manager.py" "$bundle/image_progress.py" "$bundle/docker-agent.py" "$bundle/docker_agent_install.py" "$bundle/compose.docker.yaml" "$bundle/compose.management.yaml" /usr/local/lib/racksmith/
fresh_install=$(python3 - "$@" <<'METADATA'
import argparse, json
from pathlib import Path
p = argparse.ArgumentParser(add_help=False)
metadata = Path('/usr/local/lib/racksmith/installation.json')
saved = json.loads(metadata.read_text()) if metadata.exists() else {}
p.add_argument('--directory', default=saved.get('directory', '/opt/racksmith'))
p.add_argument('--project', default=saved.get('project', 'racksmith'))
args, _ = p.parse_known_args()
print('1' if not (Path(args.directory) / '.env.docker').exists() else '0')
metadata.write_text(json.dumps({'directory': str(Path(args.directory).resolve()), 'project': args.project}))
METADATA
)
cat > /usr/local/bin/racksmith <<'WRAPPER'
#!/usr/bin/env bash
exec python3 /usr/local/lib/racksmith/racksmith.py "$@"
WRAPPER
chmod 755 /usr/local/bin/racksmith
racksmith install --defer-access-summary "$@" </dev/null
if command -v systemctl >/dev/null && [[ -d /run/systemd/system ]]; then
  racksmith enable-management </dev/null
else
  echo 'In-app deployment controls need systemd. Use racksmith commands on this host until a manager is enabled.'
fi
echo 'Management command installed: sudo racksmith --help'
if [[ $fresh_install == 1 ]]; then
  racksmith access --initial </dev/null
else
  racksmith access </dev/null
fi
