## Quick Installation

RackSmith **1.2.0** includes automatic local Docker agent setup. See [automatic Docker agent installation, upgrades and recovery](DOCKER-INTEGRATION.md). The normal guided installer provisions local Docker monitoring automatically; every inventory platform also has an in-app Setup Guide.

With Docker installed:

```sh
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --simple --latest
```

`--simple` is the default: LAN access, detected host address and port 3000. No networking questions. The final terminal banner shows the URL and temporary password. `--advanced` asks for access mode, port and browser URL; it also works when piping the installer. Explicit `--mode`, `--url`, `--port`, `--bind` and `--timezone` options remain available. If address detection is ambiguous, supply `--url` or use advanced mode. Existing installations retain their configuration.

Fresh installs resolve GitHub’s latest published stable release and save its exact image version. `--latest` also upgrades an existing installation while preserving its credentials, URL and volumes. Without `--latest` or `--image`, rerunning the installer preserves the existing image. `--image` pins a specific version/digest and cannot be combined with `--latest`. If release lookup fails, installation stops with an error rather than selecting an old version. The selected image is printed before a fresh installation starts.

Full removal, including all RackSmith data and backups, without an archive:

```sh
cd ~ && sudo racksmith uninstall --all --remove-docker-agent
```

Advanced installation:

```sh
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --advanced --latest
```

Remove containers while retaining data, settings and backups:

```sh
sudo racksmith uninstall --confirm
```

Full removal if the management command is missing or outdated:

```sh
cd ~ && curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/uninstall.sh | sudo bash -s -- --all --remove-docker-agent
```

`--all` confirms permanent deletion and does not create an archive. The original `uninstall --purge --confirm` also remains supported. See `sudo racksmith --help` for every management option. Both install modes show the URL and temporary password after a fresh interactive installation.

# Install RackSmith on a Linux server

RackSmith uses two containers: the dashboard and a private PostgreSQL database. Docker Engine runs containers; the Docker Compose plugin starts and connects this stack. You need both, plus Python 3.9+, curl and your distribution's timezone data. Ubuntu and Debian are the primary installer targets; amd64 and arm64 images are available.

## 1. Check Docker

```bash
sudo docker info
sudo docker compose version
```

If Docker is missing, follow [Docker's distribution-specific instructions](https://docs.docker.com/engine/install/). The RackSmith installer does not replace an existing Docker installation.

If Docker works but Compose is missing, the installer checks the available APT packages. Ubuntu's Docker packages may offer `docker-compose-v2`; Docker's own repository offers `docker-compose-plugin`. It does not assume either is available. Run with `--install-compose` to install the detected package, or follow the suggested command yourself. On other distributions follow [Docker's Compose plugin guide](https://docs.docker.com/compose/install/linux/). Legacy `docker-compose` V1 is unsupported.

Ubuntu/Debian prerequisites, if needed:

```bash
sudo apt-get update
sudo apt-get install -y python3 curl ca-certificates tzdata
```

## 2. Download, review and install

To review the installer before running it:

```bash
cd ~
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh -o racksmith-install.sh &&
less racksmith-install.sh &&
sudo bash racksmith-install.sh --advanced
```

The bootstrap downloads the management utility and Compose template from the same resolved Git commit. These are trusted upstream code, like the application image; review `scripts/racksmith.py` in the repository too if required by your policy. No website at `racksmith.app` is required.

In advanced mode, choose **local**, **lan** or **proxy** when prompted:

- **local**: only the server itself can access `http://localhost:3000`; useful with an SSH tunnel.
- **lan**: enter the address you will use in your browser. The suggested address uses the host routing table; verify it or enter your own DNS name. Binding to `0.0.0.0` listens on every IPv4 interface, so restrict access with your network firewall. Plain HTTP sends the password over the network; use HTTPS or a VPN where appropriate.
- **proxy**: enter your HTTPS hostname. The default backend listens on `127.0.0.1:3000`, suitable for a proxy running on the host. For a proxy on another machine or in another Docker network, choose a reachable `--bind` address and restrict backend access to that proxy.

**Every installation uses its own IP address or hostname. No personal LAN address is built in.** `PUBLIC_URL` is the exact browser origin including protocol and non-default port. `BIND_ADDRESS` controls the host listener, and is a different setting: `0.0.0.0` is never a browser URL.

The installer generates strong credentials, writes `/opt/racksmith/.env.docker` with mode `600`, validates it, checks the host port, selects the image and waits for database/app readiness. PostgreSQL has **no published host port**. Bundled PostgreSQL monitoring and, on supported guided Linux installs, local Docker monitoring are registered automatically. Other integrations require their own setup.

The installer defaults to stable `1.2.0`. Select another published image with `--image ghcr.io/kaevyx/racksmith:VERSION`, or use an immutable digest. `--local-image` is available for explicitly built local images. See [image selection](DOCKER.md#image-selection-and-updates).

Rerunning installation preserves the original URL, credentials and volumes, and keeps the image unless `--image` explicitly selects another one. A failed startup retains configuration so it can be resumed. If containers/volumes already exist without their original environment file, installation refuses to invent replacement passwords. Restore the original file first.

## 3. Sign in

The final installer banner prints the browser URL and temporary administrator password directly in an interactive terminal. No extra command is needed. If you redirected output or need to recover the initial credentials, retrieve them privately on the server:

```bash
sudo grep '^APP_PASSWORD=' /opt/racksmith/.env.docker
```

Do not paste that output into support requests. Open the chosen URL and sign in. During setup, choose a new administrator password or select **Keep Temporary Password & Continue**. Skipping keeps the generated password active; you can change it later in **Settings → Account & Security**. Then personalise Settings → Workspace, add your servers/services, link integrations and choose automatic health checks as needed.

## 4. Manage the installation

```bash
sudo racksmith status
sudo racksmith doctor
sudo racksmith logs
sudo racksmith restart
sudo racksmith backup
sudo racksmith update --image ghcr.io/kaevyx/racksmith:VERSION
sudo racksmith password-reset
sudo racksmith db-password-rotate
```

The installer remembers your chosen directory/project for subsequent `racksmith` commands. To target another installation, put global options before the command, e.g. `sudo racksmith --directory /srv/racksmith --project racksmith status`. An existing Compose deployment can be adopted if `.env.docker` and `compose.docker.yaml` are in that directory and you retain its original project name. Older generated files may omit BIND_ADDRESS, APP_PORT and TZ; their original Compose defaults are retained. Do not choose a new project name for existing volumes.

`doctor` reports configuration validity, container/health state, database login, readable encryption keys, storage mounts and browser URL. It never prints environment contents, raw errors or secrets. `logs` redacts known passwords and common credential fields; inspect any support output yourself before sharing it.

`password-reset` generates a new dashboard password and recreates the app; retrieve it using the command above. `db-password-rotate` takes a backup, changes the actual PostgreSQL role password via stdin, updates the configuration and verifies startup. **Editing POSTGRES_PASSWORD alone does not change an existing database password.** If it was already edited incorrectly, restore its original value before using the rotation command.

## Backup and restore

Open **Settings → Backup Library** to see inventory JSON exports and full installation backups together. The dashboard also includes a Backup Library widget; hide or restore it through Arrange Widgets without deleting any files.

All managed backups use `<installation directory>/backups` (normally `/opt/racksmith/backups`). CLI backups, update safety backups and inventory exports use this same directory. Saving an inventory export also downloads a browser copy; the browser controls that copy's location. The library lists up to the 200 newest backups, their actual sizes and creation times. Refresh or filter by backup type, download files, review inventory imports, or permanently delete a selected backup after confirmation.

**Create Installation Backup** asks for the current administrator password. It uses the same backup command as the CLI, briefly pauses the app and shows progress while reconnecting. Full backup downloads are `.tar.gz` archives containing the named backup directory; extract it on the host before using the restore command below. Installation restore remains an explicit host command and creates a safety backup first.

**Backup Schedule** supports daily or weekly inventory JSON, full installation, or combined backups in an explicit IANA timezone. Schedules are disabled until an administrator saves and enables them with their current password. The host manager runs them every 30 seconds without requiring an open dashboard. It stores schedule settings privately without saving the entered password. Timezone data must be installed on the host (`sudo apt-get install tzdata` on Debian/Ubuntu).

The page shows the next run and keeps completion reports for the latest 100 manual or scheduled runs. Reports show success or failure, completion time, saved backup identifiers, real file sizes, and inventory counts or the exact installation files included. The notification bell and slide-in alerts link to these reports. Full backups briefly pause the app. Inventory JSON excludes credentials, history and browser-only dashboard layouts. A missed schedule runs once when the manager returns; it does not replay every missed day. Active deployment operations take priority. Spring-forward times move to the corresponding valid later time; an autumn repeated time runs once. Disabling a schedule prevents future runs and does not cancel a backup already running. Files remain until explicitly deleted; scheduling does not enable automatic retention deletion.

The library requires the updated Linux host manager. Rerun the installer on an existing Docker host to update it. Manual Docker and native LXC deployments can still download inventory exports, but these are clearly marked Download Only and are not saved to a second server directory. Full installation backups contain credentials and encryption keys. Downloads require an authenticated administrator and are never included in dashboard metadata.


`racksmith backup` briefly stops the app and its workers, writes a database dump plus the complete `/data` archive, key manifest, configuration and Compose file, then restarts the app if it was running. Backups are private directories under `/opt/racksmith/backups`; copy them to secure storage on another machine. They contain passwords and keys and are not encrypted at rest by this utility.

Restore into an already initialised installation with:

```bash
sudo racksmith restore /opt/racksmith/backups/YOUR-BACKUP --confirm
```

This replaces the managed database and app data after taking a safety backup. It validates archive paths and matching keys first. It retains the destination database password and network settings, restores the backup's administrator password and application image, and waits for health checks. This also supports migration: install an empty destination, securely copy the full backup directory there, then restore. Never restore a database without its matching encryption key.

An update takes a safety backup before pulling the explicit image. If startup fails it restores the previous image selection and attempts to restart it. Database migrations are not automatically reversed; if the old image cannot use the new schema, restore the matching pre-update backup. A failed restore leaves the app stopped; use its safety backup to recover before allowing writes.

## In-app account and update controls

Settings → **Account & Security** changes the dashboard password and offers Log Out. The header also has Log Out. Changing the password verifies the current password, updates APP_PASSWORD atomically in the host's `.env.docker`, recreates the app and invalidates existing sessions. It does not change PostgreSQL or integration credentials.

Settings → **Updates** checks GitHub's official stable releases, shows release notes and offers **Back Up & Install** for a newer version. Installation requires the current administrator password. The host job continues while the dashboard restarts, takes a full safety backup and verifies health before reporting success. Downgrades, arbitrary image sources and arbitrary host commands are not exposed through the app. CLI recovery remains available if a migration requires restoring a backup.

The dashboard checks for updates every minute while it is open. A header badge, bell notification and optional slide-in alert open the Updates screen directly. The progress screen shows release verification, backup, download, installation and health checks; download figures come from Docker's reported layers. During an app restart, the last reported progress stays visible while the page reconnects. Refreshing the browser returns to the active job. A successful update keeps its completion screen and release notes open until you select Done.

Use the profile button or **Change Password** shortcut to open Account & Security. Enter the current password, new password and confirmation, then select Save New Password. The host configuration is updated and existing sessions expire.

Detailed progress requires host manager protocol 2. Older managers continue to support updates and password changes; refresh the host manager once with the updated installer to enable detailed stage and byte reporting.

The updated Linux installer enables `racksmith-manager.service` on a systemd Docker host. The app connects to its authenticated Unix socket through a read-only `management` bind mount and a small `compose.management.yaml` override. **The Docker socket and host environment file are never mounted in the app.** The root host service is a privileged component with two fixed operations (password change and stable update); protect its files and capability token. The app runs as UID 1001, which must be trusted on this host. No TCP port is opened for the manager, and secrets are omitted from job status and logs.

For existing Docker installations, run the updated installer once with the original directory/project. It preserves the existing selected image. Upgrade older images once from the host to load these UI features:

```bash
cd ~
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh -o racksmith-install.sh &&
sudo bash racksmith-install.sh --advanced
sudo racksmith update --image ghcr.io/kaevyx/racksmith:1.2.0
```

Future stable updates can then be installed from Settings → Updates. For custom directories/projects use the same installer flags as before. `sudo racksmith enable-management` can re-enable the socket/service after restoring an installation. The manager remembers the most recent job and reports an interrupted job as failed on restart; run `racksmith doctor` before retrying.

Manual Docker setups without the manager, native LXC installs and local development can check release availability but need their host deployment tools for installation/password persistence. Authentication-disabled development does not expose host operations. To disable managed UI controls on Docker, stop/disable `racksmith-manager`, remove the `compose.management.yaml` override and recreate the app with its base Compose file.

## Uninstall without losing data

```bash
sudo racksmith uninstall --confirm
```

This removes containers and the project network. **Volumes, keys, configuration and backups stay intact.** Run installation again to resume. For permanent removal, use the full-uninstall command below.

## Advanced Options

Replace `YOUR_SERVER_IP` and `YOUR_DOMAIN` with your own values.

```bash
# LAN access
sudo bash racksmith-install.sh --mode lan --url http://YOUR_SERVER_IP:3000

# HTTPS reverse proxy
sudo bash racksmith-install.sh --mode proxy --url https://YOUR_DOMAIN

# Custom directory and local port
sudo bash racksmith-install.sh --directory /srv/racksmith --mode local --port 8080 --url http://localhost:8080 --install-compose

# Change an existing installation's browser URL
sudo racksmith configure --url https://YOUR_DOMAIN --bind 127.0.0.1
```

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Compose command missing | Use `--install-compose`, or install the available package shown by the installer. |
| Docker permission/daemon error | Start Docker, then run with `sudo`; never open socket permissions to everyone. |
| Invalid/duplicate setting | Fix the indicated line without changing existing secrets. Values must be unquoted and each key must appear once. |
| Port already in use | Fresh install: choose `--port` and matching `--url`. Existing install: use `racksmith configure --port … --url …`. |
| Database unhealthy | Run `doctor`; check host storage availability and Docker health. Do not delete the database volume. |
| Database login fails after editing env | Restore the original password, then use `db-password-rotate`. |
| App startup fails | Run `doctor` and redacted `logs`. Verify image availability and `/data` ownership (UID/GID 1001). |
| App healthy but another device cannot connect | Check the chosen IP/hostname, DNS, firewall, bind address and proxy routing. Docker health does not verify the client network. |
| Login or save reports Origin Rejected | Use the exact configured browser URL or change it with `racksmith configure --url …`. |
| Installation interrupted | Rerun with the same directory/project; saved credentials are reused. Restore original configuration if it is missing. |

Windows/macOS users can continue using [manual Docker Compose](DOCKER.md#manual-docker-compose); the management utility targets Linux and does not install Docker Desktop.

## First Sign-In and Guided Setup

The generated `APP_PASSWORD` is your temporary administrator password. Fresh interactive installs display it directly in the final completion banner. Open the displayed browser URL and sign in. New installations open setup automatically:

1. Check the official stable release. With host management connected, install an available update on this screen and follow its progress and release notes.
2. Create and confirm your own administrator password, or select **Keep Temporary Password & Continue**. Your choice survives restarts. Saving a new password during setup keeps you signed in; skipping keeps the generated password active until you change it later in Account & Security.
3. Save your workspace name and display profile; optionally upload a profile image.
4. Add your first servers/services or continue to the dashboard. Configure their API credentials later in Connection Settings. Bundled PostgreSQL monitoring is already registered.

Existing installations keep their login and workspace. The wizard does not reset existing data.

Managed password changes update `APP_PASSWORD` in `.env.docker` through the host manager. Plain Docker and native installations without that manager store a salted scrypt hash in persistent app data. Keep `/data` (or the native app-data directory) with your database backups. The original environment password stops working after a saved password change. To recover access as the host administrator, set a **different** strong `APP_PASSWORD` and recreate/restart the app; this deliberate environment change overrides the saved hash and invalidates existing sessions. Do not publish either credential or the app-data files.

The top-right profile menu provides Edit Profile, Account & Security and Log Out. The footer version and any Update Available badge open Settings → Updates.

During the first setup password change, only the initiating browser receives a renewed session. Other temporary-password sessions expire. After setup, Account & Security shows an explicit logout notice and a **Save Password & Log Out** button; password changes expire all sessions, including the initiating browser.

Password fields include a strength estimate, requirements checklist and confirmation feedback. New passwords must use 16–128 supported characters and avoid obvious common or repeated choices. The same policy is enforced by the server. A strong indicator is guidance, not a guarantee of password security.

Password validation uses local common-password/English dictionaries and pattern analysis, with explicit rejection of repeated blocks and predictable affixes. New passwords must be rated Good or Strong. No passwords are sent to external scoring or breach-check services. These rules apply to newly chosen passwords; an update does not invalidate existing administrator credentials.

On a fresh interactive Docker installation, the installer prints the browser URL and the generated temporary administrator password after health checks succeed. Rerunning it preserves existing credentials and does not display the password again. Non-interactive or redirected output provides the private retrieval command instead, keeping secrets out of unattended installation logs.

## Full Uninstall Without an Archive

`cd ~ && sudo racksmith uninstall --all --remove-docker-agent` permanently removes this RackSmith Compose project, its database/app-data volumes, configuration and backups. It creates no backup or archive. The installed manager and CLI are removed when their installation metadata matches this project. Volume ownership is checked before removal. Ordinary `uninstall --confirm` still retains data.

For older CLI installations, use the current standalone uninstaller:

```bash
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/uninstall.sh -o /tmp/racksmith-uninstall.sh && sudo bash /tmp/racksmith-uninstall.sh --purge --confirm --remove-docker-agent
```

Reinstall separately using the normal installer command.

## RackSmith System & Container

Settings → System & Container shows actual application uptime, CPU/memory, JavaScript heap, version and database health. On Docker it also reads container memory from cgroups where available. With the updated host manager it displays Docker state, health, start time, uptime, restart policy and automatic restart count. Refreshes are cached for 10 seconds; missing readings are labelled unavailable. CPU is the app process, with one core equal to 100%.

**Restart RackSmith** requires confirmation and the current administrator password. It restarts only the application container, verifies health and reconnects while preserving your sign-in. PostgreSQL and your other servers/services are not restarted. Docker’s restart count is not a full manual restart history.

After updating RackSmith, rerun the Linux installer once to upgrade the host manager and enable these controls. Existing settings/data are preserved. An older manager or manual/native installation shows application metrics and explains why Docker controls are unavailable. No Docker socket is mounted in the app.

## Inventory JSON Export & Import

Settings → Backup & Restore → **Export All Inventory** exports every saved server and service across all platforms, regardless of current filters. Version 2 includes IDs, names, platforms, URLs, hosts, descriptions, favourites, check schedules, alert thresholds, maintenance end times, workspace identity and connection-template associations. You can include this browser’s dashboard widget order/visibility. Limits are 20,000 records and 20 MB; exports are rejected rather than silently truncated.

Choose a version 1 or 2 JSON backup to see server/service counts and a searchable plan showing which records will be added, updated or kept. Existing records are kept by default. Updating matching records, replacing workspace identity and restoring the browser layout require explicit selection. Separate saved records sharing a console URL remain separate. Repeat imports match saved IDs or equivalent inventory details without creating additional duplicates.

Connection restoration preserves existing links and API credentials. New associations may require credentials in Connection Settings. JSON does not include API secrets, administrator passwords, profile images, monitoring history or live devices discovered through integrations. This flow covers saved RackSmith inventory first. For the full database, history and encryption keys, use `sudo racksmith backup` on the Docker host. All database changes within an import are transactional; a failed import is rolled back.

## Display & Regional Preferences

Settings → Workspace → Display & Regional lets you choose the display timezone, select a 12-hour or 24-hour clock, preview the result, and enable a fixed header while scrolling. Save Workspace to apply the changes. Preferences persist in the workspace database and apply throughout timestamp displays, including monitoring history, notifications, integrations and application updates. Dates remain DD/MM/YYYY. Europe/London and 24-hour time are the defaults; timezone changes handle daylight saving automatically.

Regional preferences are included in version 2 inventory JSON and are restored only when Restore Workspace & Regional Settings is selected. Older backups leave existing regional settings unchanged. CSV reports retain their explicitly labelled UTC timestamps.

RackSmith uses a dark-only interface. The Fixed Header option is a rounded teal switch; select it and save the workspace to keep the header visible while scrolling. Previously saved light-theme browser preferences are cleared automatically.

Inventory transfer has separate Export Inventory and Import Inventory views. Import accepts a file picker or drag-and-drop, then displays file details, rounded option switches and a record preview. Filter the preview by name/platform/URL or Add, Update and Keep Existing actions. These filters only change the preview; Confirm Import processes every record in the selected backup. A final summary remains visible next to the confirmation button.
