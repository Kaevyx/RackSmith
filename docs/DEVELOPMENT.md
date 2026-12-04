# RackSmith

A local Next.js / TypeScript dashboard backed by PostgreSQL. pgAdmin 4 is the database administration UI, not the database engine.

## Start on Windows

1. Install Node.js 20.9+ and start Docker Desktop.
2. Copy `.env.example` to `.env`. Set your PostgreSQL and pgAdmin passwords. Keep the password in `DATABASE_URL` consistent with `POSTGRES_PASSWORD` (URL-encode special characters in the connection URL).
3. Run `docker compose up -d` to start PostgreSQL and pgAdmin.
4. Run `npm.cmd install`, then `npm.cmd run dev`. Using `npm.cmd` avoids the PowerShell script execution policy error without changing your system policy.
5. Open http://localhost:3000. Add your own servers and services; no example infrastructure is inserted.

The database table is created automatically on first connection. Data persists in Docker named volumes. `docker compose down` stops the database without removing data; do not use `down -v` unless you intend to erase it.

## pgAdmin

Open http://localhost:5050 and sign in with the `.env` pgAdmin credentials. Register a server with host `postgres`, port `5432`, database `homelab`, user `homelab`, and your PostgreSQL password. An existing desktop pgAdmin installation can instead connect to host `127.0.0.1` and port `55432`.

For an existing PostgreSQL database, set `DATABASE_URL` and skip the Compose PostgreSQL service. The user needs permission to create the `entries` table.

## Features and limits

- Add, edit, and remove server/service records in PostgreSQL. Editing resets the previous check so changed endpoints are checked afresh.
- Star entries to save favorites in PostgreSQL, open them from Overview quick access, or filter to favorites. Duplicate opens a prefilled form for review before creating another entry.
- Settings includes JSON inventory export and previewed restore (up to 500 entries / 1 MB). Restore adds entries transactionally, skips matching kind + normalized URL, and preserves existing records. Backups include favorites but exclude health results, credentials, and browser preferences. Inventory URLs and descriptions are included as entered.
- Infrastructure pulse with latest-check availability counts, average successful response time, and an attention panel for failed endpoints.
- Search inventory, filter status, and open admin consoles.
- Filter Overview by server/service, sort by name/status/response time/latest check, and switch between cards and a compact list. Preferences are saved in this browser.
- Check one endpoint or the whole inventory manually. Configure each entry in Add/Edit as Manual or Automatic, with a 30-second, 1-minute, 5-minute, 15-minute, or 1-hour interval. Schedules are stored in PostgreSQL and included in inventory backups. Existing entries default to Manual. Automatic checks run in a standalone background worker while the local server is running, even when the browser is closed. Due times use the database clock and a shared advisory lock prevents overlapping manual and scheduled batches. Schedule-only edits preserve the last health result; changing an endpoint URL resets it.
- Catalog presets for Docker, n8n, UniFi, Proxmox, Nginx Proxy Manager, NetBird, and custom services.
- Manual HTTP availability checks from the app server, with 5-second timeouts, batches of five, and recorded response time/check timestamp.
- HTTP responses below 500 count as reachable, including authentication responses. This checks console reachability, not full service health. Redirects are not followed. Self-signed certificates fail verification; install a trusted certificate rather than disabling TLS verification.
- Failed checks include certificate, DNS, timeout, connection refusal, or HTTP error details. Certificate failures are labeled TLS error; TLS verification remains enabled.
- No fake metrics or sample statuses. An entry starts as not checked. Health summaries reflect the most recent manual or scheduled sample, rather than continuous packet-level monitoring.

This version manages inventory, availability, and console access. Native API controls (container lifecycle, VM management, workflow control, UniFi configuration, NetBird peers, etc.) are not implemented. No service credentials are collected.

The app binds to loopback and has no user authentication. Keep it local. Add authentication and authorization before changing the bind address or exposing it through a reverse proxy. Health checks intentionally access user-configured LAN endpoints; only trusted local users should have access. Mutating routes reject cross-origin requests.

## Monitoring

The header notification bell lists up to 100 retained first-check and online/offline transition events. Unread/read state and the Slide-in Alerts preference are saved in this browser. Clicking a notification opens its endpoint overview. New events are polled every 5 seconds while visible and after health data refreshes; in-app banners slide in from the right, last 10 seconds, and can be dismissed. Existing events are loaded without replaying old banners, and a first-time browser starts with existing events read. Notifications are derived from retained checks rather than a permanent audit log. These are in-app alerts, not OS/browser-push or notifications while the app is closed. `node scripts/test-notifications.mjs` checks event classification and replay suppression.

The monitoring overview separates Endpoint Health, Issues & Activity, and Live Integrations. Status totals are clickable filters; endpoint cards can be searched and sorted by attention, name, response time, or latest check. Individual entries show a dedicated header, health metrics, connection details, schedule, the matching linked integration, and check history. Live monitoring shortcuts use the stored entry-to-connection association rather than platform names alone.

Settings is organised into Workspace, Connections, and Backup & Restore. Add the server/service to inventory first, select it in Connections, and link a matching connection template. Card gear buttons and per-entry Connection Settings shortcuts open the linked settings directly. Templates are available for Proxmox, UniFi, PostgreSQL, and TrueNAS; each currently supports one configured connection. Moving a template link is explicit and preserves its saved credentials. Deleting an entry unlinks its connection; credentials stay encrypted but the orphaned connection is not used for monitoring. Inventory backups exclude connection links and credentials.

PostgreSQL is represented as a server with pgAdmin as its console link. Its health check uses a native read-only SQL probe against the linked connection instead of checking the pgAdmin web page. Other entries keep HTTP availability checks.

Navigation has three destinations: Monitoring is the combined health overview; Server/Service Overview contains one entry's details, schedule, availability, and history; Proxmox Management contains cluster resources and guest power controls. Inventory cards and their activity icons both open the same per-entry overview. Manage Proxmox is the explicit route to specialist controls.

The dashboard and Monitoring overview include an issues panel for offline, unchecked, slow, and stale endpoints, plus a recent health activity feed. Default rules flag responses over 1,000 ms and checks older than 10 minutes. Configure thresholds in the panel; preferences are browser-local. Staleness is recalculated every 30 seconds while mounted. These are in-app flags, not background alerts or external notifications. Activity is derived from retained check history and links to endpoint details.

Monitoring opens with a searchable overview of all saved servers and services, with type/status filters, last response time, observed availability, HTTP status, and sample counts. Select an endpoint to open its full-page overview and check history, or select Open Cluster for the configured Proxmox connection. The dashboard includes a compact endpoint watchlist and Proxmox snapshot. Inventory endpoint status and live Proxmox resource status are separate sources; only the configured Proxmox cluster exposes resource and power controls.

Use the activity/history button on an entry to view its HTTP results, response times, failure reasons, and observed availability. Checks now persist up to 500 samples per entry in PostgreSQL (latest 100 shown in the table, 60 in the chart). History starts with new checks; previous results are not backfilled. Samples retain the URL used at the time, including after editing. Deleting an entry deletes its history. Availability is the percentage of recorded checks that responded below HTTP 500, not continuous uptime. Inventory JSON backups do not include monitoring history.

### Proxmox

Configure the URL, token ID, and secret under Settings → Proxmox Connection, then Save Connection and Test Connection. Existing `.env` settings are used until you save a connection through Settings. Database configuration takes precedence afterward, without requiring restart. Secrets use AES-256-GCM with a local `INTEGRATION_ENCRYPTION_KEY` (64 hex characters) kept outside PostgreSQL. The key must be loaded at Node startup; restart after first provisioning it. Keep the key when backing up the database; losing it makes stored secrets unreadable. The frontend never receives stored secrets, and blank secret fields preserve the current value. Inventory exports exclude integrations and secrets. Keep the app loopback-only; encryption at rest does not provide user authentication.

Settings also contains Workspace Identity; its name and description are stored in PostgreSQL and shown in the sidebar. Click the sidebar workspace to edit it.

The Monitoring page reads `/api2/json/cluster/resources` from one configured Proxmox cluster and displays nodes, CPU, memory, root disk, uptime, QEMU/LXC states, and storage pools. Missing API fields display as unavailable. Snapshots refresh when opening the page or clicking Refresh; they are not persisted as resource history.

1. In Proxmox, create a dedicated user such as `monitor@pve` and assign the `PVEAuditor` role at `/` with propagation.
2. Create a token such as `homelab` for that user. If privilege separation is enabled, also grant that token `PVEAuditor` at `/` with propagation; token permissions are constrained by the user's permissions.
3. Add `PROXMOX_URL=https://your-host:8006`, `PROXMOX_TOKEN_ID=monitor@pve!example`, and `PROXMOX_TOKEN_SECRET=...` to the local `.env`. Use your actual values. Restart Next.js. Keep the secret in `.env`; do not paste it into chat or use a `NEXT_PUBLIC_` variable.
4. Use a hostname matching a trusted certificate. For a private CA, set `NODE_EXTRA_CA_CERTS` to its PEM certificate path before starting Node. Certificate verification stays enabled.

Resource monitoring uses read-only requests. The token and Proxmox URL are not included in inventory backups. Resource visibility depends on token permissions. VM filesystem disk usage may require guest-agent data and is not inferred from allocated disk size.

### Proxmox guest power controls

Monitoring includes Start, Shut down, Reboot, and Force stop buttons for QEMU VMs and LXC containers. Each action requires confirmation. The backend checks the guest state before submitting, and the browser polls the returned task until it succeeds, fails, or reaches its two-minute polling limit. Pending tasks can be checked again without resubmitting. Interrupted action requests may already have been accepted by Proxmox; inspect the guest before retrying. Force stop cuts power immediately. No host power, deletion, or Docker controls are exposed.

The token and user need `VM.PowerMgmt` on the target guests. The existing `PVEVMAdmin` grants shown in this setup provide this permission. The token remains server-side, requests validate the action and guest identifiers, and cross-origin mutations are rejected. Keep this unauthenticated app bound to loopback.

Run `node scripts/test-proxmox.mjs` to validate power routing and task handling using mocked API responses; this does not change any real guests.

Proxmox API permissions and token reference: https://github.com/proxmox/pve-docs/blob/master/pveum.adoc
API explorer: https://pve.proxmox.com/pve-docs/api-viewer/

## UniFi Network

Settings → UniFi Network Connection accepts your console's HTTPS URL and a local Network integration API key. Save Connection, then Test & Discover, select a site, and save again. A single available site can be selected automatically. Keys are encrypted using the same local encryption key as Proxmox and are never returned to the browser. Blank keys preserve the saved key. Inventory exports do not contain integrations.

Open UniFi Network from Monitoring, or from the UniFi entry's overview. The console must support the official local Network Integration API at `/proxy/network/integration/v1`. A Site Manager cloud key is not a substitute for a local Network integration key. Username/password login is not used.

The network view displays adopted devices, state, firmware/update availability, and connected clients. View Stats requests a device's latest CPU, memory, and uptime readings. Unsupported or absent fields are shown as unavailable. Lists are paginated, capped at 5,000 records, and refreshed on demand. The API key's permissions determine visible sites and data. Use read-only access where offered by your UniFi version. HTTPS verification remains enabled, and credential-bearing requests never follow redirects.

Tests: `node scripts/test-unifi.mjs` uses mocked API responses. Live validation requires a key saved through Settings.

The explorer includes WAN interface definitions, device details (ports/radios/uplink), client details, networks/VLANs, and Wi-Fi broadcasts. Credential fields are removed recursively. Unsupported endpoints show errors without removing the basic device/client view. Device statistics include an expandable view of all reported fields.

Device actions include confirmed restart and PoE power cycle. Port actions require reported PoE capability. Each action can interrupt connectivity and requires a confirmation naming its target. Accepted actions are not reported as completed tasks; refresh after the device returns. The API key must permit writes. `node scripts/test-unifi-actions.mjs` validates actions using mocks only.

Resource lists use compact, searchable cards with status filters and sorting. Select a Wi-Fi broadcast or network for a centred detail/editor dialog. Supported edits are name, enabled state, and Wi-Fi SSID visibility. Review and explicitly confirm before applying. The server fetches current settings, rejects conflicting edited fields, and preserves other supported fields and secrets server-side. Wi-Fi edits are refused if existing credentials are masked/missing, for enterprise security modes, or for controller-managed resources that cannot be safely preserved. WAN definitions remain read-only. VLAN, DHCP, passwords, security modes, firewall edits, and deletions are not exposed. `node scripts/test-unifi-edit.mjs` tests edits with simulated responses only.

### WAN / ISP metrics

The official local `/sites/{siteId}/wans` endpoint exposes interface definitions (IDs/names), not full ISP health, public IP, failover history, or live speed-test data. Device details and uplink statistics provide additional link information where supported.

For WAN health, optionally save a separate Site Manager cloud API key in Settings → UniFi WAN Insights. It is encrypted independently of the local Network key. The dashboard requests `https://api.ui.com/v1/isp-metrics/5m?duration=24h` with verified TLS and no redirects. Select the matching cloud host/site and WAN; cloud IDs are separate from local IDs. The view displays returned ISP/ASN, average/max latency, loss, throughput, uptime/downtime, and a latency chart. Missing metrics remain unavailable. Cloud sampling is not live traffic monitoring; units not specified by the API are shown as reported. No WAN setting is changed.

Official API reference: https://developer.ui.com/network/v10.0.162

## PostgreSQL monitoring

Settings → PostgreSQL Monitoring stores an encrypted password for a dedicated `pg_monitor` account. Database Performance (from Monitoring) shows sessions, locks/blocking PIDs, connections, cache hits, transactions, storage/table/index sizes, and optional `pg_stat_statements` aggregates. Query text is hidden by default and fetched only after explicitly enabling the checkbox. Query text is never stored in history or inventory exports. No cancel, terminate, or SQL execution UI is provided.

The local setup helper `node --env-file=.env scripts/setup-database-monitor.mjs` creates `homelab_monitor`, grants `pg_monitor` and CONNECT, applies default read-only transactions and a statement timeout, and stores its generated password encrypted. It preserves an existing connection and refuses to overwrite an existing unmanaged role. Run only against your own database using an administrative connection.

Compose enables `pg_stat_statements` preload for PostgreSQL 17; recreating the PostgreSQL container briefly interrupts connections. Create the extension in each monitored database using an admin connection. Monitoring works without it, but statement-call rates and slow-statement aggregates remain unavailable. Counter rates require consecutive samples with unchanged resets/server start. Statement statistics are aggregated, not a log of each application HTTP request.

`npm.cmd run monitor` runs a standalone collector independent of the browser. It samples every minute, stores numeric/counter data in the application database, and retains 7 days. The UI shows the most recent 288 samples. Gaps indicate the collector or target was unavailable. On Windows a hidden collector process was started during setup; it is not a Windows startup service and must be restarted after reboot. Log output is under `.logs/` and excludes credentials/query text. Stop the owned process with Task Manager or Ctrl+C when run in a terminal. A database advisory lock avoids simultaneous samples across collectors.

Tests: `node scripts/test-database-monitor.mjs` uses fake query responses. SQL reads are scoped to the configured database except the server-wide connection count. Keep remote database TLS enabled with a trusted certificate; no-TLS mode is intended for loopback/private deployment.

## TrueNAS monitoring

Settings → TrueNAS Connection accepts the HTTPS console URL, API mode, and encrypted API key. Choose WebSocket JSON-RPC for TrueNAS 25.04/25.10, or legacy REST for CORE 13 / SCALE 24.10 and earlier. These modes are explicit because APIs differ by version; newer releases may require updated authentication. The 25.x mode uses `/api/current` and `auth.login_with_api_key` (deprecated for removal in 27). Legacy REST is not used automatically for modern versions.

TrueNAS Storage shows system info, pool health/capacity, disks, the first 100 datasets, services, and alerts. Requests are read-only, TLS is verified, and missing permissions are shown per section. No pool, disk, dataset, or system changes are exposed. Use a dedicated account with the read roles needed by your version. Live validation requires your actual hostname/version and key; enter secrets through Settings. `node scripts/test-truenas.mjs` tests both API modes using mocks.

## Build commands

`npm run typecheck` and `npm run build` check the application. `npm start` serves a production build locally.

Framework reference: https://nextjs.org/docs/app/getting-started/route-handlers
pgAdmin container reference: https://www.pgadmin.org/docs/pgadmin4/latest/container_deployment.html

## Background Health Checks

`npm.cmd run dev` and `npm.cmd start` now launch Next.js plus the health worker. The worker checks automatic entries every five seconds for due schedules (30 seconds to one hour) and stores the same results as Check Now. Manual entries remain manual. Closing the browser does not stop checks; stopping the local server, database or computer does. This is not a Windows startup service. Run `npm.cmd run monitor:health` separately if you want checks without Next.js. A singleton database advisory lock makes duplicate worker launches harmless. The existing database metrics collector (`npm.cmd run monitor`) is separate.

Overview and Monitoring display a worker heartbeat, including stopped/error state. DNS uses the manager computer’s OS resolver (including hosts-file resolution); TCP tests the endpoint port; HTTPS verifies certificate trust and hostname and records expiry/issuer; HTTP probes the configured URL without following redirects. Each stage has a five-second timeout, so a full check may take longer than five seconds. HTTP 4xx is reachable with a warning; HTTP 5xx is offline. Certificates expiring within 30 days warn without taking an otherwise responding endpoint offline. HTTP/IP endpoints explicitly skip inapplicable stages. PostgreSQL uses its linked database host/port and read-only SELECT 1, with TLS negotiated by the PostgreSQL driver rather than a raw HTTPS handshake. No TLS verification is disabled.

Latest diagnostic cards appear on each endpoint overview. Expand View Check Diagnostics on history rows for recorded stage results. Previous samples remain available without diagnostics. History retains up to 500 samples per entry; these are samples, not an uninterrupted uptime guarantee. Refresh History keeps existing content mounted while fetching to preserve scroll position, including refresh failures.

Validation: `node scripts/test-health-checks.mjs` uses temporary loopback HTTP/TCP fixtures and simulated database locks to check success, failure, TLS expiry warnings, native SQL targeting and due-only scheduling.

## Confirmed Incidents and Maintenance

Each endpoint now defaults to three consecutive failed checks before creating an incident or bell/slide-in outage alert. The live Online/Offline badge always reflects the latest probe, so a first failure can show Offline while confirmation is pending. Set a threshold from 1 to 10 on the endpoint overview under Alert Policy & Maintenance. Manual checks count as well as automatic checks; a successful check resets the streak and resolves an open incident once. The confirmation delay depends on the configured interval and probe duration.

Incident History is available as an Overview widget, on the Monitoring overview, and on each endpoint. It records first failure, confirmation, original/latest error, duration and recovery. Incidents are independent of the 500-sample check history; the newest 100 are shown. Tracking starts with checks made after this feature is enabled. Older raw transitions are not backfilled into incidents. Notifications now use confirmed incident/recovery events rather than every raw health transition. Alerts remain local to this app; no external email/push delivery is configured.

Maintenance windows last 15 minutes, 1 hour, 4 hours or 24 hours. Probes and check history continue, while outage/recovery notifications and monitoring issue flags are suppressed. Starting maintenance closes a currently open incident with an explicit maintenance resolution (not a recovery). Expiry or End Maintenance Now starts a fresh failure streak. Cards display a Maintenance badge. Endpoint URL/type changes reset the tracked streak and close incidents for the old target without a recovery alert. Deleting an inventory entry also removes its related incident history. Alert thresholds/maintenance are not included in inventory-only backups.

`node --env-file=.env scripts/test-incidents.mjs` checks real persistence against a uniquely named temporary schema and local HTTP fixture, then removes only that schema. It covers thresholds, recovery, de-duplication, maintenance/expiry, target changes and incident durability.
## HTTPS Certificate Monitoring

Overview has a movable HTTPS Certificates widget; Monitoring shows the full searchable certificate list with a Needs Attention filter. Cards open the linked endpoint and show expiry, issuer and last verified time. HTTP and native PostgreSQL endpoints are excluded from this HTTPS inventory. Only verified HTTPS handshakes update certificate state. If a later check fails, the last verified data remains explicitly labelled; it is not proof that the currently served certificate is unchanged.

The health worker stores certificate warnings at 30, 14 and 7 days remaining and at expiry. It emits only the most urgent milestone reached at the time of a check, once per endpoint URL, expiry date and milestone. There is no replay of less-urgent milestones when an endpoint is first discovered near expiry. Maintenance suppresses certificate alerts while still updating certificate state; the next check after maintenance can emit the current milestone. Renewal to a new expiry date creates a fresh milestone cycle. No certificate is renewed or changed by this feature.

Warnings join confirmed incident/recovery notifications in the local bell, using amber styling. Slide-in banners appear only while the app is open. Detection requires checks to run (automatic worker or manual checks); turning off the local server or using manual-only entries means no continuous certificate checking. `node --env-file=.env scripts/test-certificates.mjs` tests warning milestones, deduplication, maintenance, renewal and last-verified data in an isolated schema.


## Activity Log and Backup Details

Settings → Activity Log records inventory and workspace edits, integration configuration, imports/exports, manual checks, alert policy changes, host operations and monitoring status transitions. Requests accepted by asynchronous workers are labelled Accepted; host completion/failure is recorded separately. App events are kept in PostgreSQL for 90 days. Host history is retained in the private management directory (up to 1,000 operations); backup run reports retain the most recent 100 runs. The log is operational history, not a tamper-proof compliance ledger. Log writes must not prevent an otherwise valid action when storage is unavailable; a generic server-side warning reports this condition.

Credentials, request/response bodies, SQL text and backup file contents are never logged. Private activity requires an administrator session (or loopback development access). Older actions cannot be reconstructed; backups without recorded trigger/result data show Not Recorded rather than an assumed result.

Backup Library provides Details beside Download, with manual/scheduled/update safety triggers, execution timestamps, success/failure, file names and sizes, and inventory counts. Failed runs remain visible without a saved file. Full backup manifests record source and execution status; incomplete/failed manifests are rejected by restore. Older complete manifests remain compatible.

Host completion history and new backup metadata require the matching updated Linux host manager; updating only the application image cannot update the host Python service. Use the approved release installer on the same directory/project once these changes are released. No live deployment or release is performed by the local feature tests.


Host activity attribution is captured from the server-side workspace profile when a job is submitted and persisted with the job. Importing host history must not substitute the current profile name. Older host events without recorded initiator data are labelled User (Name Not Recorded); previously inferred names on those events are cleared without deleting the events. Scheduled jobs remain System events.

The Overview Docker widget uses the existing Docker snapshot and action API. It respects host management permission, restricted-agent container labels, connection freshness and current container state. Every state change requires a confirmation dialog. A state change while that dialog is open disables its outdated action. Backend permissions, host/container identity checks, rate limits and auditing still apply.


## Overview Layout and Changelog

Overview uses a responsive widget grid, quick section navigation and an inventory preview of six matching entries. Show More expands that preview; the Services and Servers pages continue to show the complete matching directory. Existing widget order/visibility preferences are retained, and new widgets are appended to saved layouts rather than resetting them. Compact widgets pair only when adjacent; unpaired widgets fill the row. Hidden or unavailable widgets are omitted from section navigation.

The default-enabled RackSmith Changelog widget reads the installed version’s release notes from the existing /api/system/updates endpoint, reusing release-note caching and the shared renderer. A newer available version links to Update Settings rather than being presented as installed. Full notes open in a centred native dialog, and the widget supports loading, unavailable/cached states and explicit refresh. It can be hidden/restored through Arrange Widgets. No separate release polling service or credentials are introduced.


The Integration Catalog uses a compact header, a consistent-height connection strip and a paired Setup Guide/Add action row. Cards stretch together within each grid row so their outer edges and actions align. Unadded integrations show a factual Not Added Yet state; multiple saved entries remain accessible in a bounded, themed scrolling strip. Server/service filtering and per-entry monitoring/settings actions are unchanged.


## NetBird Cloud Preview

Add a NetBird service with https://app.netbird.io as the console URL, link its connection template in Settings, then enter a Personal Access Token and use Test Connection and Save Connection. The token must be able to list peers. It is encrypted using the existing integration key and is never returned in API responses. The fixed HTTPS destination is https://api.netbird.io/api/peers; redirects are rejected. Self-hosted endpoints are not supported yet.

Live Monitoring reports actual peer status, VPN addresses, device/agent versions, groups, last-seen times and approval/login warnings. It reads the persisted background snapshot and offers manual refresh with a ten-second cooldown. Old displayed data is explicitly marked after refresh failure. Disconnect removes the stored token while preserving inventory and Cloud peers. Peer management is not available; configurable background peer alerts are described below. n8n remains Coming Soon; Custom HTTP monitoring remains supported.

Run node scripts/test-netbird.mjs for transport, response filtering and failure cases, and node scripts/test-setup-guides.mjs for setup guidance. A real account test requires the user to enter their own token through Connection Settings.


## NetBird Background Monitoring and Peer Alerts

The existing health worker runs the NetBird Cloud collector every minute, independently of the browser. The dashboard widget and full page read the same persisted snapshot. PostgreSQL advisory locks coalesce worker/manual refreshes, with a ten-second cooldown; a failed Cloud request retains the previous snapshot and never advances offline peer counters. The UI identifies stale data and API disconnection.

Peer Alerts defaults to three consecutive offline samples. The first observation of each peer is a quiet baseline; unknown or missing peers do not create outages. A confirmed offline peer emits one event, and a later connected sample emits one recovery. Alerts may be disabled or paused with a maintenance window. Policy changes reset pending/active alert state without emitting synthetic recovery events. Missing peers are removed quietly from the state map. Credential changes establish a fresh baseline. Disconnect retains inventory and historical events, but stops sampling and removes the stored token and snapshot.

Peer alert events are retained for 90 days and appear in the notification bell and slide-in banners; clicking opens NetBird monitoring. Banners require an open browser, while event recording continues in the worker. The live page shows the latest 50 events. The default-enabled NetBird widget appears when a NetBird inventory entry exists, supports existing Arrange Widgets controls and preserves saved order/visibility on upgrades. Hiding it does not disconnect monitoring.

Run node scripts/test-netbird-monitor.mjs with DATABASE_URL pointing to a disposable database for isolated schema tests of persistent background samples, thresholds, recovery, API failures, cooldown/locks, maintenance and credential changes. After changing worker code locally, restart the local health worker; container upgrades restart it automatically. Cloud peer management and self-hosted NetBird are still outside this integration.


## Docker Observability and Backup Reasons

Successful Docker samples now persist CPU/memory history, isolated by host and container and retained for seven days. The resource view aggregates actual samples into time buckets and leaves absent periods empty. Action feedback identifies the container/host and reports a refreshed state only when a post-action sample actually succeeded.

The Docker log endpoint requires local/admin access, a known selected host/container, explicit host log opt-in, bounded request rates and a fixed no-follow query. Agent requests additionally require io.racksmith.logs=true. The agent verifies the label before fetching logs and filters Docker stream framing; direct Engine responses are decoded by the server. Both enforce bounded output. Logs are not stored or included in audit metadata. Transport and label tests cover denied access and malformed/bounded streams.

NetBird ignored-peer choices persist separately from live peer snapshots. Ignored peers stay visible but never generate offline/recovery notifications. Ignore and restore reset that peer’s alert baseline, and absent peers can still be restored from the Ignored Peers list. Removing the inventory entry cascades these preferences.

Backup entries now describe their creation reason in both dashboard/library rows and Details. Updated host tooling records from/to release versions in update safety backup manifests. Older backups keep honest fallback text when target versions were not recorded. Rerun the installer on the Docker host to refresh the manager/agent scripts; an in-app image-only update cannot retroactively add metadata to existing backups.
