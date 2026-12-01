# Running RackSmith with Docker

Repository: https://github.com/Kaevyx/RackSmith

Image: `ghcr.io/kaevyx/racksmith` (available after the publishing workflow runs).

The image contains the web app, background health worker and PostgreSQL metrics collector. PostgreSQL itself runs in a separate container or on your existing database server. A new installation starts with an empty inventory; it contains no preconfigured integrations or credentials.

## Recommended: Docker Compose

Download `compose.docker.yaml` from the repository into an empty folder. Generate unique credentials locally:

```sh
docker run --rm ghcr.io/kaevyx/racksmith:latest generate-config > .env.docker
docker compose --env-file .env.docker -f compose.docker.yaml up -d
```

Open http://localhost:3000. The generated `APP_PASSWORD` in `.env.docker` is your sign-in password. Keep that file private. Do not run the generate command over an existing configuration file: it replaces the generated passwords. The generated database password is hex, so it can safely appear in a PostgreSQL URL. If you choose your own database password, URL-encode reserved characters in the app's connection string.

The default port binding is loopback-only. For access from other devices on a trusted LAN/VPN, edit `.env.docker`:

```dotenv
BIND_ADDRESS=0.0.0.0
APP_PORT=3000
PUBLIC_URL=http://your-server-ip:3000
```

Then rerun Compose. Set PUBLIC_URL to the exact origin used in the browser, including scheme and non-default port; use one canonical address. For an HTTPS reverse proxy, use e.g. `PUBLIC_URL=https://homelab.example.com` and forward to the app's port. Use TLS or a VPN for access over untrusted networks. Do not expose PostgreSQL publicly. pgAdmin is optional and is not part of this Compose stack.

## First-run configuration

1. Sign in with APP_PASSWORD.
2. Open Settings → Workspace to set the workspace and display names.
3. Add your servers/services from Overview or the catalog.
4. Open each entry's Connection Settings and link the appropriate template.
5. Enter integration credentials in the app; they are encrypted before storage.
6. Set Automatic health checks on the entries you want monitored in the background.

Supported templates currently include Proxmox, UniFi, PostgreSQL, TrueNAS and Technitium DNS. Other platforms can be added as HTTP/HTTPS endpoints. Each integration template currently has one configured connection per installation. Authentication is a single shared administrator password, not multiple users or RBAC.

## Existing PostgreSQL: docker run

Create a private `app.env`:

```dotenv
DATABASE_URL=postgresql://homelab:URL_ENCODED_PASSWORD@YOUR_DATABASE_HOST:5432/homelab
APP_PASSWORD=YOUR_UNIQUE_PASSWORD_AT_LEAST_16_CHARACTERS
PUBLIC_URL=http://localhost:3000
```

Run:

```sh
docker run -d --name homelab --restart unless-stopped --init \
  -p 127.0.0.1:3000:3000 \
  --env-file app.env \
  -v homelab_data:/data \
  ghcr.io/kaevyx/racksmith:latest
```

On Windows PowerShell, paste the command onto one line or use backticks instead of backslashes for continuation. The database must already exist and the database user needs schema/table creation permissions. Tables are created automatically. Database host `localhost` inside the container means the container itself; use a database container's network name or the actual reachable hostname. On Docker Desktop, a service on your computer may be reachable as `host.docker.internal`.

## Persistent data and backups

Compose creates `postgres_data` (inventory, metrics, incidents, encrypted credentials) and `app_data` (encryption/session keys). Back up both while writes are stopped, or use a PostgreSQL dump plus a secure backup of app_data. Preserve the same integration key when moving an existing database. Use `INTEGRATION_ENCRYPTION_KEY` only when intentionally importing the original 64-character hexadecimal key into a new /data volume; a mismatch with an existing saved key is refused.

Inventory JSON exports do not include credentials, metrics or cryptographic keys and are not a full backup. `docker compose down` preserves named volumes. Adding `-v` deletes them. Do not regenerate the key volume against an existing database.

The container runs as UID/GID 1001. Named volumes are configured automatically; a bind-mounted /data directory must be writable by 1001. Do not solve this by running privileged or mounting the Docker socket.

## Networking and certificates

Monitoring runs from inside the container. Confirm it can route to your LAN and resolve internal hostnames. Add a `dns:` setting to the app service if your Docker host doesn't use the intended internal resolver. An IP-based integration URL avoids a dependency on the DNS server it monitors.

For a private CA, mount a PEM bundle read-only and set `NODE_EXTRA_CA_CERTS=/run/certs/homelab-ca.pem`. Keep certificate verification enabled. Changes to certificate trust require a container restart.

## Updates and operations

```sh
docker compose --env-file .env.docker -f compose.docker.yaml pull
docker compose --env-file .env.docker -f compose.docker.yaml up -d
docker compose --env-file .env.docker -f compose.docker.yaml logs --tail=100 app
```

Prefer a version tag such as `:1.0.2` for repeatable deployments. `:latest` tracks stable releases; `:edge` tracks main. Take a database/key backup before upgrading. Schema updates are additive but an older image may not understand a newer database schema; restore a matching backup when rolling back if needed.

Change APP_PASSWORD in your environment file and recreate the container to change the administrator password; existing sessions become invalid. Login attempts are rate-limited within one app process. The app is designed for one trusted administrator per installation, not public multi-tenant hosting.

The image healthcheck checks database readiness. The UI separately reports the worker heartbeat. Restart policies recover the container after Docker restarts; Docker Desktop/Engine itself must be running for monitoring to work.

## Build and publish

```sh
docker build -t racksmith:local .
```

For local Compose testing, generate .env.docker using `racksmith:local`, then change APP_IMAGE to `racksmith:local`. The image build context is an allowlist and excludes .env files, local node_modules, logs, screenshots, dumps and local database contents.

The GitHub workflow tests the app and builds linux/amd64 and linux/arm64 images. Main pushes publish `edge`; pushing `v1.0.2` publishes `1.0.2`, `1.0` and `latest` to GHCR using the repository's GITHUB_TOKEN. No Docker Hub account or registry password is required. Enable Actions and set the GHCR package visibility to Public for anonymous pulls. ARM64 publication runs in GitHub CI; local validation is on AMD64.

Before the first public release: confirm the owner is Kaevyx, choose the version tag, verify the image workflow succeeds, and make the GHCR package public. Do not commit configuration files or upload a populated /data volume.
