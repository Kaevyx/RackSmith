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

## Run with Docker

The recommended setup uses two containers: RackSmith and PostgreSQL. Download `compose.docker.yaml` into an empty folder, then run:

```sh
docker run --rm ghcr.io/kaevyx/racksmith:latest generate-config > .env.docker
docker compose --env-file .env.docker -f compose.docker.yaml up -d
```

Open **http://localhost:3000** and sign in using the generated APP_PASSWORD in .env.docker. Each installation starts with an empty inventory. Add your own servers/services and configure their integrations through Settings.

The image will be available after the first GitHub publishing workflow completes. To try the source before publication, build `racksmith:local` and follow [the local image instructions](docs/DOCKER.md#build-and-publish).

Already have PostgreSQL? Use [the docker run instructions](docs/DOCKER.md#existing-postgresql-docker-run).

## Documentation

- [Native Proxmox LXC installation (experimental)](docs/LXC.md)
- [Docker installation, backups, updates and networking](docs/DOCKER.md)
- [Local development and integration notes](docs/DEVELOPMENT.md)
- [Security model and reporting](SECURITY.md)
- [Contributing](CONTRIBUTING.md)

The default Compose binding is localhost-only. Use HTTPS or a VPN for remote access. This is a single-administrator application, not a public multi-tenant service. Keep the database and encryption-key volume backed up together. The application does not automatically renew certificates or grant itself infrastructure permissions.

## Licence

[MIT](LICENSE) · Kaevyx
