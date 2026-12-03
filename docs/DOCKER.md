# Running RackSmith with Docker

The installer selects the latest published stable release. The guided Linux installer now provisions local Docker monitoring automatically. See [agent setup, upgrades, trust and recovery](DOCKER-INTEGRATION.md); manual Compose/remote hosts retain their own setup steps.

Repository: https://github.com/Kaevyx/RackSmith

Image: `ghcr.io/kaevyx/racksmith` (public amd64/arm64 images).

The image contains the web app, background health worker and PostgreSQL metrics collector. PostgreSQL itself runs in a separate container or on your existing database server. A new installation starts with an empty inventory; it contains no preconfigured integrations or credentials.

## Recommended: Docker Compose

For Linux servers, use the [guided installer](INSTALL.md). It validates Docker/Compose, generates credentials, configures your own URL, waits for readiness and installs the `racksmith` management command. No fixed LAN address is used. Existing Docker installations are reused; missing Compose packages are detected from the available repository rather than assumed.

## Manual Docker Compose

Download `compose.docker.yaml` from the repository into an empty folder. Generate unique credentials locally:

```sh
umask 077
docker pull ghcr.io/kaevyx/racksmith:latest
test ! -e .env.docker && docker run --rm ghcr.io/kaevyx/racksmith:latest generate-config > .env.docker
docker compose --env-file .env.docker -f compose.docker.yaml up -d
```

Open http://localhost:3000. The generated `APP_PASSWORD` in `.env.docker` is your sign-in password. Keep that file private. On PowerShell, use `if (!(Test-Path .env.docker)) { docker pull ghcr.io/kaevyx/racksmith:latest; if ($LASTEXITCODE -ne 0) { throw "Image pull failed" }; docker run --rm ghcr.io/kaevyx/racksmith:latest generate-config | Set-Content -Encoding ascii .env.docker }`; protect it with your account’s filesystem permissions. Do not run the generate command over an existing configuration file: it replaces the generated passwords. The generated database password is hex, so it can safely appear in a PostgreSQL URL. If you choose your own database password, URL-encode reserved characters in the app's connection string.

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

Installer-managed deployments provide **Settings → Backup Library** and a default dashboard widget. Inventory exports, CLI backups and update safety backups share `<installation directory>/backups`. The library supports authenticated downloads and confirmed permanent deletion. Rerun the installer to enable the updated host manager; the app does not receive the Docker socket.

Compose creates `postgres_data` (inventory, metrics, incidents, encrypted credentials) and `app_data` (encryption/session keys). Back up both while writes are stopped, or use a PostgreSQL dump plus a secure backup of app_data. Preserve the same integration key when moving an existing database. Use `INTEGRATION_ENCRYPTION_KEY` only when intentionally importing the original 64-character hexadecimal key into a new /data volume; a mismatch with an existing saved key is refused.

Inventory JSON exports do not include credentials, metrics or cryptographic keys and are not a full backup. `docker compose down` preserves named volumes. Adding `-v` deletes them. Do not regenerate the key volume against an existing database.

The container runs as UID/GID 1001. Named volumes are configured automatically; a bind-mounted /data directory must be writable by 1001. Do not solve this by running privileged or mounting the Docker socket.

## Networking and certificates

Monitoring runs from inside the container. Confirm it can route to your LAN and resolve internal hostnames. Add a `dns:` setting to the app service if your Docker host doesn't use the intended internal resolver. An IP-based integration URL avoids a dependency on the DNS server it monitors.

For a private CA, mount a PEM bundle read-only and set `NODE_EXTRA_CA_CERTS=/run/certs/homelab-ca.pem`. Keep certificate verification enabled. Changes to certificate trust require a container restart.

## Image selection and updates

Fresh installations resolve GitHub’s latest stable release and pin the resulting version. Use `--latest` to select that release on an existing installation as well. Generated manual configuration uses the version of the image that generated it. `:latest` follows published stable releases and can change when pulled; `:edge` follows development. A published version selects a release, `:sha-…` selects a commit build, and `@sha256:…` pins an immutable digest. Use an explicitly built local image and `--local-image` only for local development or candidate testing. Existing installer reruns retain their image unless `--latest` or `--image` is supplied.

For managed Linux installations:

```sh
sudo racksmith update --image ghcr.io/kaevyx/racksmith:VERSION
sudo racksmith backup
sudo racksmith doctor
sudo racksmith password-reset
sudo racksmith db-password-rotate
```

Replace VERSION with an actual published version. See [backup/restore and safe uninstall](INSTALL.md#backup-and-restore). The utility validates the seven settings in `.env.docker`, rejects duplicate/malformed assignments, and never executes the file as a shell script. Secrets are generated locally and omitted from diagnostics. Custom Compose features remain an advanced manual workflow.

Changing POSTGRES_PASSWORD in an environment file **does not** update the password in an existing PostgreSQL volume. Managed installations should use `racksmith db-password-rotate`, which changes PostgreSQL itself and the configuration together. Never delete a volume to fix a password mismatch.

For manually managed Compose installations:

```sh
docker compose --env-file .env.docker -f compose.docker.yaml pull
docker compose --env-file .env.docker -f compose.docker.yaml up -d
docker compose --env-file .env.docker -f compose.docker.yaml logs --tail=100 app
```

Prefer a version tag such as `:1.0.3` for repeatable deployments. `:latest` tracks stable releases; `:edge` tracks main. Take a database/key backup before upgrading. Schema updates are additive but an older image may not understand a newer database schema; restore a matching backup when rolling back if needed.

Change APP_PASSWORD in your environment file and recreate the container to change the administrator password; existing sessions become invalid. Login attempts are rate-limited within one app process. The app is designed for one trusted administrator per installation, not public multi-tenant hosting.

The image healthcheck checks database readiness. The UI separately reports the worker heartbeat. Restart policies recover the container after Docker restarts; Docker Desktop/Engine itself must be running for monitoring to work.

## Build and publish

```sh
docker build -t racksmith:local .
```

For local Compose testing, generate .env.docker using `racksmith:local`, then change APP_IMAGE to `racksmith:local`. The image build context is an allowlist and excludes .env files, local node_modules, logs, screenshots, dumps and local database contents.

The GitHub workflow tests the app and builds linux/amd64 and linux/arm64 images. Main pushes publish `edge`; pushing `v1.0.3` publishes `1.0.3`, `1.0` and `latest` to GHCR using the repository's GITHUB_TOKEN. No Docker Hub account or registry password is required. Enable Actions and set the GHCR package visibility to Public for anonymous pulls. ARM64 publication runs in GitHub CI; local validation is on AMD64.

Before the first public release: confirm the owner is Kaevyx, choose the version tag, verify the image workflow succeeds, and make the GHCR package public. Do not commit configuration files or upload a populated /data volume.

## Environment reference

| Setting | Purpose |
| --- | --- |
| APP_IMAGE | Explicit official image tag or immutable digest. |
| POSTGRES_PASSWORD | Generated database credential; use db-password-rotate after first boot. |
| APP_PASSWORD | Shared dashboard administrator password, at least 16 characters. |
| PUBLIC_URL | Exact canonical browser origin using your own hostname/IP and port. |
| BIND_ADDRESS | Host IPv4 listener: 127.0.0.1 for host-only, 0.0.0.0 for all interfaces, or a specific host address. |
| APP_PORT | Host port forwarded to container port 3000. |
| TZ | IANA timezone; installer defaults to UTC and accepts e.g. Europe/London. |

The installer creates all seven settings. Manual Compose uses its template defaults for omitted non-secret values. PostgreSQL port 5432 is not published. The container loopback address is separate from the Docker host's LAN address.

## Automatic PostgreSQL Monitoring

Bundled deployments register their PostgreSQL server and enable its dashboard widget automatically, including on upgrade. A dedicated account receives `pg_monitor`, a connection limit, read-only defaults and a statement timeout. Its random password is encrypted with the persistent integration key in `/data`. Existing monitoring connections are preserved. The app never returns credentials with dashboard metrics.

Use **Arrange Widgets** to hide or restore PostgreSQL Monitoring. Hiding it leaves the connection intact. Deleting its server removes the connection; a startup marker preserves that intentional removal. Re-add and link a PostgreSQL server through Connection Settings to reconnect. Preserve both database and app-data volumes when upgrading.

Manual update checks have a shared 15-second cooldown. The UI distinguishes the last completed check from the last GitHub contact; automatic checks reuse release metadata for up to one minute.
