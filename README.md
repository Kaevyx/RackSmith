# RackSmith.

A self-hosted dashboard for the servers and services in your homelab. Built with Next.js and PostgreSQL, with background monitoring and encrypted integration credentials.

## Features

- In-app Setup Guides for every server/service platform, including endpoint-only instructions for custom entries.
- Automatic local restricted Docker agent installation, verified HTTPS, encrypted registration and host lifecycle controls. See [Docker setup](docs/DOCKER-INTEGRATION.md).

- Server/service inventory, clickable monitoring views and a movable Overview dashboard.
- Complete saved-inventory JSON export, searchable import preview, repeat-import matching and optional workspace/layout restoration.
- Proxmox node/VM/container metrics and confirmed power controls.
- [Docker Engine monitoring](docs/DOCKER-INTEGRATION.md) across multiple hosts, with encrypted HTTPS connections, a restricted host agent and confirmed, audited container controls.
- UniFi network, device, client, Wi-Fi and optional WAN insights.
- TrueNAS storage/system monitoring and Technitium DNS statistics/diagnostics.
- Docker container resource history and optional, bounded log access through verified HTTPS.
- NetBird Cloud background peer monitoring, offline/recovery alerts, dashboard widget and encrypted access tokens.
- PostgreSQL connection/query metrics with a background collector.
- Scheduled DNS, TCP, HTTPS certificate and endpoint checks without keeping a browser open.
- Confirmed incidents, failure thresholds, maintenance windows and certificate expiry alerts.
- RackSmith application/container metrics and confirmed application-only restart through the Linux host manager.
- Searchable incident history with status filters, duration/date sorting and filtered CSV reports.
- Dark-only interface, configurable display timezone/clock format, fixed-header preference, UK date formatting, password-protected Docker access and encrypted stored credentials.
- Log Out, persistent administrator password changes, and stable release checks/installation through the Linux host manager.
- Update progress, completion screens with release notes, and automatic update notifications every minute while the dashboard is open.

## Run with Docker

On a Linux server with Docker installed, use the simple installer:

```sh
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --simple --latest
```

Simple mode detects your LAN address and uses port 3000, with no networking questions. The final completion banner displays your browser URL and temporary administrator password directly in the terminal. First sign-in guides you through choosing your own password. Existing configuration and data are preserved on reruns. Credentials are omitted from redirected installer output.

For local-only access, a reverse proxy or a custom port, use advanced mode:

```sh
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --advanced --latest
```

Fresh installs resolve GitHub’s latest published stable release and save its exact image version. `--latest` also upgrades an existing installation while preserving its credentials, URL and volumes. Without `--latest` or `--image`, rerunning the installer preserves the existing image. `--image` pins a specific version/digest and cannot be combined with `--latest`. If release lookup fails, installation stops with an error rather than selecting an old version. The selected image is printed before a fresh installation starts.

You can also explicitly request simple mode with `sudo bash -s -- --simple`. You can also download and review the script before running it. Keep LAN access on a trusted network; use HTTPS or a VPN for remote access.

To completely uninstall RackSmith, including its database, settings and backups (no archive):

```sh
cd ~ && sudo racksmith uninstall --all --remove-docker-agent
```

To remove only containers and keep your database, settings and backups:

```sh
sudo racksmith uninstall --confirm
```

If the installed management command is unavailable or outdated, use the standalone full uninstaller:

```sh
cd ~ && curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/uninstall.sh | sudo bash -s -- --all --remove-docker-agent
```

Use `sudo racksmith --help` for all management commands. Full removal explicitly chooses `--remove-docker-agent` or `--keep-docker-agent`. Removing the agent never removes other Docker resources. The longer `uninstall --purge --confirm` remains supported with that explicit agent choice.

Use `sudo racksmith status`, `sudo racksmith doctor` and `sudo racksmith backup` to manage the stack. Updates require an explicit image choice and take a safety backup. See the [beginner installation guide](docs/INSTALL.md) for prerequisites, LAN/proxy access, updates, password rotation and restore.

Windows/macOS: use [manual Docker Compose](docs/DOCKER.md#manual-docker-compose). Already have PostgreSQL? Use [the docker run instructions](docs/DOCKER.md#existing-postgresql-docker-run).

## Documentation

- [Linux installation and management](docs/INSTALL.md)

- [Native Proxmox LXC installation (experimental)](docs/LXC.md)
- [Docker installation, backups, updates and networking](docs/DOCKER.md)
- [Local development and integration notes](docs/DEVELOPMENT.md)
- [Security model and reporting](SECURITY.md)
- [Contributing](CONTRIBUTING.md)

The default Compose binding is localhost-only. Use HTTPS or a VPN for remote access. This is a single-administrator application, not a public multi-tenant service. Keep the database and encryption-key volume backed up together. The application does not automatically renew certificates or grant itself infrastructure permissions.

## Licence

[MIT](LICENSE) · Kaevyx

See [Nginx Proxy Manager monitoring](docs/NPM.md) for read-only API setup, 2FA, permissions and networking.
