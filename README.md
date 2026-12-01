# RackSmith.

A self-hosted dashboard for the servers and services in your homelab. Built with Next.js and PostgreSQL, with background monitoring and encrypted integration credentials.

## Features

- Server/service inventory, clickable monitoring views and a movable Overview dashboard.
- Proxmox node/VM/container metrics and confirmed power controls.
- UniFi network, device, client, Wi-Fi and optional WAN insights.
- TrueNAS storage/system monitoring and Technitium DNS statistics/diagnostics.
- PostgreSQL connection/query metrics with a background collector.
- Scheduled DNS, TCP, HTTPS certificate and endpoint checks without keeping a browser open.
- Confirmed incidents, failure thresholds, maintenance windows and certificate expiry alerts.
- Dark mode, UK date/time formatting, password-protected Docker access and encrypted stored credentials.
- Log Out, persistent administrator password changes, and stable release checks/installation through the Linux host manager.
- Update progress, completion screens with release notes, and automatic update notifications every minute while the dashboard is open.

## Run with Docker

On a Linux server with Docker installed, download and review the installer, then choose local-only, LAN or HTTPS proxy access:

```sh
cd ~
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh -o racksmith-install.sh &&
less racksmith-install.sh &&
sudo bash racksmith-install.sh
```

The installer generates private credentials, starts PostgreSQL and RackSmith, waits for health checks, and prints your chosen browser URL and password retrieval instructions. Every installation uses its own hostname or IP. Existing configuration and data are preserved on reruns.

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
