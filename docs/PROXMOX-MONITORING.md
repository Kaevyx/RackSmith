# Proxmox Monitoring

Open Monitoring → Live Integrations → Proxmox. The linked Proxmox inventory entry and its endpoint health history remain separate from these API metrics.

- Click a VM or LXC name to open its current CPU, memory, disk, uptime, network and disk I/O information, plus selected non-sensitive configuration fields.
- Open **View Storage & Backups** on a storage card for capacity, availability and reported backup archives.
- **Tasks & Backups** shows recent cluster task results, the latest visible backup task and configured backup schedules. Filter tasks by type (for example `vzdump`), guest ID, node or result. Tasks and archives are paginated; responses are bounded to 100 recent tasks and 500 archives/schedules.
- These additions are read-only. Existing guest power actions still require confirmation and their existing permissions.

Use Settings → Connections to configure the linked Proxmox HTTPS endpoint and API token. Keep TLS certificate verification enabled. Audit visibility is limited to the token's permissions: VM.Audit for guest details, Datastore.Audit for storage, and Sys.Audit for cluster-wide task visibility. Backup schedule visibility also depends on the privileges granted by your Proxmox version. A restricted token can return only its own visible tasks. Empty lists do not prove the cluster has no backups.

Details refresh every minute while the page is visible. The backend shares requests for 30 seconds and limits forced refreshes to once per 10 seconds. Each section reports unavailable data independently. Credentials and full guest configurations are never returned to the browser. Backup archive presence does not verify integrity or restore success.

## NetBird Ignored Peers

Peer Alerts now uses one compact button showing **Enabled** or **Ignored**. Click it to change the peer's alert preference. Ignored peers remain visible in monitoring.

The summary below the table shows only the ignored count. **Manage Ignored Peers** opens a centred, searchable dialog with eight peers per page and individual Restore Alerts controls. Search and pagination do not change saved preferences. Restoring a peer establishes a quiet baseline on the next background sample.

## Upgrade Notes

No database migrations or host-manager updates are required by these UI and read-only API additions. Existing layouts, connections and peer preferences are preserved. Granting broader audit permissions is optional if a section is unavailable.

Available in RackSmith v1.8.0. The standard installer upgrades an existing installation while preserving its configuration and data:

```bash
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --simple --latest
```

## Disk Usage and Capacity

Proxmox VM summary metrics do not provide guest filesystem usage. A zero disk value must not be interpreted as an empty VM disk. RackSmith shows the reported capacity separately and marks VM filesystem usage unavailable in both the guest table and detail dialog.

Running LXC containers show valid reported root-filesystem usage and percentage. A genuine reported zero is preserved. Stopped containers and missing or invalid measurements are unavailable. Disk-usage sorting keeps unavailable entries last in either direction. Additional mounts and guest filesystems are not aggregated.

Installing a guest agent alone does not populate the summary metric used by this view. Guest-agent filesystem collection is a separate capability and is not added by this fix. Storage pool capacity remains a separate metric.
