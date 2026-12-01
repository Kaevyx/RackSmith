# Security

HomeLab controls and monitors privileged infrastructure. Run one installation per trusted homelab administrator. This release provides a shared administrator password, not multiple accounts or role-based permissions.

The Docker image requires APP_PASSWORD (16+ characters), generates persistent keys in /data, runs as UID/GID 1001 and does not require a Docker socket or privileged mode. Sessions use signed, HttpOnly, SameSite=Strict cookies with a 12-hour expiry. Changing APP_PASSWORD invalidates existing sessions. Login attempts have a single-instance in-memory limit; it is not a distributed abuse-prevention system.

The Compose example binds to 127.0.0.1. Use a VPN or an authenticated HTTPS reverse proxy for remote access. Set PUBLIC_URL to the exact browser-facing origin; HTTPS enables Secure cookies. Do not expose the application, PostgreSQL or pgAdmin directly to the public internet. HTTP does not encrypt passwords or session traffic.

Integration credentials are encrypted with /data/integration-key. Protect that volume and the PostgreSQL volume together. Database administrators and users with access to both can decrypt credentials. Back up the key securely; losing it makes stored integration credentials unrecoverable. Do not regenerate keys against an existing database.

The app deliberately contacts user-configured LAN endpoints. Only a trusted administrator should be able to add endpoints or integration credentials. Container DNS and routing must reach the services being monitored. Add private certificate authorities through NODE_EXTRA_CA_CERTS; never disable TLS verification.

Do not place credentials, .env files, database dumps, application volumes, logs, or screenshots of private infrastructure in issues or commits. For suspected vulnerabilities, use the repository's private vulnerability reporting feature when available; do not include exploitable details in a public issue.
## Optional host deployment manager

The guided Linux installer can run `racksmith-manager.service` as root to persist dashboard password changes and install stable releases. The app gets a read-only mount containing an authenticated Unix socket and capability token, not the Docker socket or host environment file. Socket/token access is restricted to UID 1001, which must be trusted on the host. No network listener is created.

This is a privileged component. Its API accepts only password changes and official stable-release updates, verifies the current administrator password, serialises operations with the CLI lock, and excludes passwords from job status and logs. Updates take a database/app-data backup first. The app's management routes require an authenticated session and same-origin mutation requests; authentication-disabled development cannot invoke host operations. Native LXC/manual deployments without the manager retain manual host management.

Protect host configuration, backups and the manager token. Stop/disable the service and remove the management Compose override if you do not want these in-app controls. Backups contain plaintext deployment credentials and encryption keys and should be stored securely.
