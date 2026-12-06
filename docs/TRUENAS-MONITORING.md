# TrueNAS Monitoring

Link a TrueNAS server in Settings → Connections, then configure its HTTPS endpoint, API mode and API key. Modern JSON-RPC uses verified WSS; legacy installations use the selected REST API. Use a dedicated key with read permissions for the sections you need. Do not disable certificate verification.

Open Monitoring → Live Integrations → TrueNAS:

- Pool cards show reported health, capacity and scrub/resilver state. Click a card for scan errors, timestamps and vdev/disk topology.
- Resource tabs cover datasets, disks, services, alerts, periodic snapshot schedules, replication tasks and scrub schedules.
- Search, sort and pagination keep each tab compact, with ten rows per page. View Details opens a centred, scrollable dialog.
- Dataset details include reported capacity properties, quotas, compression, encryption/locked state and read-only settings. These are informational; encryption keys are never displayed.
- Snapshot, replication and scrub information describes configured work. Task state is included only when the API reports it. Schedules do not establish backup integrity or recoverability.

The existing backend is shared by manual refresh and visible-page polling every minute. A 30-second cache coalesces requests; manual refresh has a 10-second minimum interval. Connection changes and disconnects invalidate cached data. A failed refresh clearly labels any retained snapshot as potentially out of date. Unsupported or denied sections show Unavailable rather than zero or healthy.

Each section is bounded to 100 returned records. The UI is not an exhaustive inventory of larger TrueNAS installations. Query methods request a server-side limit where supported; dataset results do not recursively retrieve children in modern mode. This feature does not collect historical performance samples or SMART temperatures.

All new operations are read-only. Full middleware responses, replication SSH credentials and encryption configuration are excluded through field allowlists. No pool, disk, dataset, service or scheduled-task changes are exposed.

No database migration or host-manager update is required. Existing connections, encrypted credentials, inventory and dashboard preferences are preserved. Additional section visibility depends on API support and the key's read roles. Available in RackSmith v1.9.0.

Use Settings → Updates or the standard installer to upgrade while preserving configuration and volumes:

```bash
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --simple --latest
```

## Dashboard Storage Usage

Use Overview → Storage Usage → Manage Monitors to save dataset selections. Dataset details now include own data, child dataset and snapshot usage when reported. See [Storage Monitoring](STORAGE-MONITORING.md) for Proxmox mount paths, backup archive totals and the distinction between dataset and arbitrary directory usage.
