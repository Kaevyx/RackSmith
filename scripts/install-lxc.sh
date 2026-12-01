#!/usr/bin/env bash
# RackSmith native installer. Run INSIDE a dedicated Debian 13 LXC, never on the host.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/bin:/usr/bin:/bin"

if [[ ${EUID} -ne 0 ]]; then echo 'Run as root inside the LXC.' >&2; exit 1; fi
if [[ ${1:-} != '--inside-lxc' ]]; then
  echo 'Usage: PUBLIC_URL=http://CONTAINER-IP:3000 bash install-lxc.sh --inside-lxc [v1.0.3]' >&2
  exit 1
fi
if [[ $(systemd-detect-virt --container 2>/dev/null || true) != lxc ]]; then
  echo 'This installer only runs inside an LXC container, never on the Proxmox host.' >&2; exit 1
fi
# shellcheck source=/dev/null
source /etc/os-release
if [[ $ID != debian || $VERSION_ID != 13 ]]; then echo 'Debian 13 is required.' >&2; exit 1; fi
version=${2:-v1.0.3}
if [[ ! $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then echo 'Specify a stable release tag such as v1.0.3.' >&2; exit 1; fi
if [[ ! -f /etc/racksmith/environment && -z ${PUBLIC_URL:-} ]]; then
  echo 'Set PUBLIC_URL to the exact browser-facing origin, for example http://192.0.2.10:3000.' >&2; exit 1
fi
exec 9>/run/racksmith-install.lock
flock -n 9 || { echo 'Another RackSmith install/update is running.' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl xz-utils openssl postgresql postgresql-contrib build-essential
systemctl enable --now postgresql

# Use the official Node.js 24 Linux distribution and its published SHA-256 manifest.
case $(dpkg --print-architecture) in
  amd64) node_arch=x64 ;;
  arm64) node_arch=arm64 ;;
  *) echo 'Only amd64 and arm64 are supported.' >&2; exit 1 ;;
esac
work=$(mktemp -d /var/tmp/racksmith-install.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
chmod 755 "$work"
if ! command -v node >/dev/null || ! command -v npm >/dev/null || [[ $(node -p 'process.versions.node.split(".")[0]') != 24 ]]; then
  curl --fail --show-error --silent --location --retry 3 https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$work/SHASUMS256.txt"
  node_archive=$(awk -v arch="$node_arch" '$2 ~ ("^node-v24\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") {print $2}' "$work/SHASUMS256.txt")
  [[ -n $node_archive && $node_archive != *$'\n'* ]] || { echo 'Cannot identify Node.js archive.' >&2; exit 1; }
  curl --fail --show-error --silent --location --retry 3 "https://nodejs.org/dist/latest-v24.x/$node_archive" -o "$work/$node_archive"
  (cd "$work"; grep -F "  $node_archive" SHASUMS256.txt | sha256sum --check --strict -)
  install -d /opt/racksmith-node
  tar -xJf "$work/$node_archive" --strip-components=1 -C /opt/racksmith-node
  ln -sfn /opt/racksmith-node/bin/node /usr/local/bin/node
  ln -sfn /opt/racksmith-node/bin/npm /usr/local/bin/npm
  ln -sfn /opt/racksmith-node/bin/npx /usr/local/bin/npx
fi
if [[ -n ${PUBLIC_URL:-} ]]; then
  node -e 'const u=new URL(process.env.PUBLIC_URL);if(!["http:","https:"].includes(u.protocol)||u.username||u.password||u.pathname!=="/"||u.search||u.hash)process.exit(1)' || { echo 'PUBLIC_URL must be an HTTP(S) origin without a path.' >&2; exit 1; }
fi
id racksmith >/dev/null 2>&1 || useradd --system --user-group --create-home --home-dir /var/lib/racksmith --shell /usr/sbin/nologin racksmith
install -d -m 700 -o racksmith -g racksmith /var/lib/racksmith
install -d -m 700 /etc/racksmith
install -d -m 755 /opt/racksmith/releases
if [[ ! -f /etc/racksmith/environment ]]; then
  # Refuse to adopt an unrelated database or change its credentials.
  if [[ $(runuser -u postgres -- psql -tAc "SELECT count(*) FROM pg_roles WHERE rolname='racksmith'") != 0 ]] ||
     [[ $(runuser -u postgres -- psql -tAc "SELECT count(*) FROM pg_database WHERE datname='racksmith'") != 0 ]]; then
    echo 'An existing racksmith database/role was found without its configuration. Restore the original environment file.' >&2; exit 1
  fi
  db_password=$(openssl rand -hex 24)
  app_password=$(openssl rand -hex 24)
  # Secrets go through stdin and a root-only file, never command arguments or logs.
  runuser -u postgres -- psql -v ON_ERROR_STOP=1 >/dev/null <<SQL
CREATE ROLE racksmith LOGIN PASSWORD '$db_password';
CREATE DATABASE racksmith OWNER racksmith;
SQL
  cat > /etc/racksmith/environment <<ENV
NODE_ENV=production
RACKSMITH_BUNDLED_POSTGRES=1
NEXT_TELEMETRY_DISABLED=1
DATABASE_URL=postgresql://racksmith:$db_password@127.0.0.1:5432/racksmith
APP_PASSWORD=$app_password
PUBLIC_URL=${PUBLIC_URL%/}
DATA_DIR=/var/lib/racksmith
PORT=3000
TZ=Europe/London
ENV
  chmod 600 /etc/racksmith/environment
  unset db_password app_password
fi

# Provision the bundled monitor as PostgreSQL administrator, without granting
# role-management privileges to the application database account.
if ! grep -q '^BUNDLED_POSTGRES_MONITOR_USER=' /etc/racksmith/environment; then
  monitor_user="racksmith_monitor_$(openssl rand -hex 6)"
  monitor_password=$(openssl rand -hex 32)
  runuser -u postgres -- psql -v ON_ERROR_STOP=1 >/dev/null <<SQL
CREATE ROLE $monitor_user LOGIN PASSWORD '$monitor_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 5;
GRANT pg_monitor TO $monitor_user;
GRANT CONNECT ON DATABASE racksmith TO $monitor_user;
ALTER ROLE $monitor_user SET default_transaction_read_only=on;
ALTER ROLE $monitor_user SET statement_timeout='5s';
SQL
  printf '\nRACKSMITH_BUNDLED_POSTGRES=1\nBUNDLED_POSTGRES_MONITOR_USER=%s\nBUNDLED_POSTGRES_MONITOR_PASSWORD=%s\n' "$monitor_user" "$monitor_password" >> /etc/racksmith/environment
  unset monitor_password monitor_user
fi

echo "Building RackSmith $version. The running release stays online during the build."
curl --fail --show-error --silent --location --retry 3 "https://github.com/Kaevyx/RackSmith/archive/refs/tags/$version.tar.gz" -o "$work/source.tar.gz"
mkdir "$work/source"
tar -xzf "$work/source.tar.gz" --strip-components=1 -C "$work/source"
chown -R racksmith:racksmith "$work/source"
# The child shell expands BUILD_DIR after dropping root privileges.
# shellcheck disable=SC2016
runuser -u racksmith -- env BUILD_DIR="$work/source" bash -ec 'cd "$BUILD_DIR"; npm ci --no-audit --no-fund; DOCKER_BUILD=1 NEXT_TELEMETRY_DISABLED=1 npm run build; node scripts/collect-licenses.mjs'
release="/opt/racksmith/releases/${version}-$(date +%s)"
install -d -m 755 "$release"
cp -a "$work/source/.next/standalone/." "$release/"
cp -a "$work/source/.next/static" "$release/.next/static"
install -d -m 755 "$release/scripts" "$release/lib"
cp "$work/source/scripts/"{container-entrypoint,health-worker,database-collector}.mjs "$release/scripts/"
cp "$work/source/lib/"*.mjs "$release/lib/"
cp "$work/source/"{LICENSE,THIRD_PARTY_NOTICES.txt} "$release/"
chown -R root:root "$release"
chmod -R u=rwX,go=rX "$release"
# Next.js may create a runtime cache; keep code and dependencies read-only.
install -d -m 755 -o racksmith -g racksmith "$release/.next/cache"
cat > /etc/systemd/system/racksmith.service <<'UNIT'
[Unit]
Description=RackSmith Dashboard and Monitoring
After=network-online.target postgresql.service
Wants=network-online.target
Requires=postgresql.service

[Service]
Type=simple
User=racksmith
Group=racksmith
WorkingDirectory=/opt/racksmith/current
EnvironmentFile=/etc/racksmith/environment
ExecStart=/usr/local/bin/node scripts/container-entrypoint.mjs
Restart=on-failure
RestartSec=5
TimeoutStopSec=15
KillMode=mixed
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
UNIT
# Existing Node 24 installations may use /usr/bin/node.
sed -i "s|ExecStart=/usr/local/bin/node |ExecStart=$(command -v node) |" /etc/systemd/system/racksmith.service
previous=$(readlink -f /opt/racksmith/current || true)
ln -s "$release" /opt/racksmith/current.next
mv -Tf /opt/racksmith/current.next /opt/racksmith/current
systemctl daemon-reload
systemctl enable racksmith
systemctl restart racksmith
healthy=0
for ((attempt=0; attempt<60; attempt++)); do
  if curl --fail --silent http://127.0.0.1:3000/api/health >/dev/null; then healthy=1; break; fi
  sleep 2
done
if [[ $healthy != 1 ]]; then
  systemctl stop racksmith
  if [[ -n $previous ]]; then ln -s "$previous" /opt/racksmith/current.rollback; mv -Tf /opt/racksmith/current.rollback /opt/racksmith/current; systemctl start racksmith; fi
  echo 'Health check failed. Previous application restored when available. Inspect: journalctl -u racksmith. Database/configuration were retained.' >&2; exit 1
fi
echo 'RackSmith is running. Browser URL and generated APP_PASSWORD are in /etc/racksmith/environment (root only).'
echo 'Updates preserve this configuration, PostgreSQL data and encryption keys. Keep a backup of all three.'
