#!/usr/bin/env bash
# Download and run with sudo bash uninstall.sh --purge --confirm for a full reset.
set -Eeuo pipefail
umask 077
if [[ ${EUID} -ne 0 ]]; then echo 'Run with sudo bash uninstall.sh.' >&2; exit 1; fi
if [[ $(uname -s) != Linux ]]; then echo 'This uninstaller targets Linux Docker installations.' >&2; exit 1; fi
for dependency in python3 curl; do command -v "$dependency" >/dev/null || { echo "Missing $dependency" >&2; exit 1; }; done
bundle=$(mktemp -d)
trap 'rm -rf -- "$bundle"' EXIT
curl -fsSL --retry 3 https://api.github.com/repos/Kaevyx/RackSmith/commits/main -o "$bundle/commit.json"
revision=$(python3 -c 'import json,sys,re; s=json.load(open(sys.argv[1]))["sha"]; assert re.fullmatch("[a-f0-9]{40}",s); print(s)' "$bundle/commit.json")
for file in racksmith.py image_progress.py docker_agent_install.py docker-agent.py; do
  curl -fsSL --retry 3 "https://raw.githubusercontent.com/Kaevyx/RackSmith/$revision/scripts/$file" -o "$bundle/$file"
done
if [[ -f /usr/local/lib/racksmith/installation.json ]]; then cp /usr/local/lib/racksmith/installation.json "$bundle/installation.json"; fi
python3 "$bundle/racksmith.py" uninstall "$@"
