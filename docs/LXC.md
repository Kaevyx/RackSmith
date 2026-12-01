# Run RackSmith in a Proxmox LXC

RackSmith can run natively with Node.js, PostgreSQL and systemd. Docker and nesting are not required. The installer is experimental until installation, reboot and upgrade have been verified on a real Proxmox host.

## Create the container

Create a **dedicated, unprivileged Debian 13 LXC** in Proxmox. Start with **2 CPU cores, 4 GB RAM, 1 GB swap and a 16 GB disk**; source builds need more memory than normal operation. Give it a stable LAN address, working DNS and outbound HTTPS access to GitHub, npm, Node.js and Debian package repositories. Keep nesting disabled.

Open the container's console as root. All commands below run **inside the container**, never in the Proxmox host shell or Windows PowerShell.

## Install

Download and inspect the installer from the RackSmith repository:

```bash
apt-get update && apt-get install -y curl ca-certificates
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/scripts/install-lxc.sh -o /root/install-racksmith.sh
less /root/install-racksmith.sh
PUBLIC_URL=http://YOUR-CONTAINER-IP:3000 bash /root/install-racksmith.sh --inside-lxc v1.0.3
```

Replace `YOUR-CONTAINER-IP` with the container's address. `PUBLIC_URL` is the exact browser-facing origin; if using a reverse proxy, supply its HTTPS origin instead, such as `https://racksmith.example.com`. The installer validates that it is running in an LXC on Debian 13, installs Node.js 24 and PostgreSQL, builds the pinned release and starts the app plus both background workers under a dedicated `racksmith` user.

The dashboard listens on port **3000** on the container's interfaces. PostgreSQL uses the Debian default local-only listener. Allow port 3000 only from your LAN/VPN or reverse proxy. Use HTTPS for regular remote access; plain HTTP exposes the login password to the network.

Read the generated login password locally as root:

```bash
grep '^APP_PASSWORD=' /etc/racksmith/environment
```

Open the configured `PUBLIC_URL`, sign in and add your servers/services. Credentials are unique to each installation. Do not post the environment file or command output publicly.

## Operation and updates

```bash
systemctl status racksmith
journalctl -u racksmith -n 100 --no-pager
systemctl restart racksmith
curl --fail http://127.0.0.1:3000/api/health
```

Before upgrading, take a Proxmox backup and a database backup. Download and inspect the installer again, then run it with the desired published stable tag:

```bash
bash /root/install-racksmith.sh --inside-lxc v1.0.3
```

An update builds the release while the existing service remains available, then switches `/opt/racksmith/current`. A failed build leaves the running release intact. A failed post-start readiness check restores the previous application when available. This is an application rollback, **not** a database rollback; restore the matching backup if a future schema migration requires it. Old release directories are retained for recovery and can be removed manually once no longer needed; never remove the target of `current`.

The original environment file is preserved. To change the browser URL or login password, edit `/etc/racksmith/environment` as root and restart `racksmith`. Use a password of at least 16 characters. Changing the password invalidates existing sessions. Keep the file mode `600`; use unquoted `KEY=value` lines without shell commands.

## Backups

Keep these together:

- A PostgreSQL dump of database `racksmith`.
- `/var/lib/racksmith/`, including `integration-key` and `session-key`.
- `/etc/racksmith/environment`.

For a consistent maintenance backup, stop the app, create the dump, archive its keys/configuration and restart it:

```bash
umask 077
systemctl stop racksmith
runuser -u postgres -- pg_dump -Fc racksmith > /root/racksmith.dump
tar -czf /root/racksmith-config.tar.gz /etc/racksmith /var/lib/racksmith
systemctl start racksmith
```

Copy both files to secure backup storage and test restoration. Losing the integration encryption key makes stored integration credentials unreadable. This creates a fresh installation; it does not migrate an existing Docker database automatically.

## Community Scripts listing

RackSmith is not currently listed or endorsed by Community Scripts. As checked on 1 December 2026, its [new-script requirements](https://github.com/community-scripts/DevScripts/blob/main/.github/pull_request_template.md) include an application age of at least six months, 1,000+ GitHub stars, active maintenance and official release tarballs. RackSmith is too new to qualify.

Once eligible, a separate installer pair using the project's shared helpers must be submitted to [DevScripts](https://github.com/community-scripts/DevScripts), tested on real Proxmox/Incus containers, and reviewed before promotion. Our standalone installer is maintained in this repository and is not a Community Scripts submission. Do not describe it as an official Community Scripts installer.
