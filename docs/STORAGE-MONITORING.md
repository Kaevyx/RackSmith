# Storage Usage

Overview → Storage Usage → Manage Monitors lets you watch up to 12 TrueNAS filesystem datasets or Proxmox storage resources. Search by name or mount path, then click Watch. Selections are saved in the workspace database. Remove only removes the monitor, never storage or data. Deleting the inventory entry removes its monitors; unlinking its integration leaves a clearly disconnected monitor that can be removed.

The widget uses the same APIs as full monitoring, refreshes every minute while visible, and supports manual refresh. TrueNAS samples are shared with the full monitoring page through its existing cache. You can hide or restore Storage Usage through Arrange Widgets without deleting selections. Existing widget order and hidden preferences are preserved.

## What the measurements mean

- TrueNAS: dataset used space, available space, and percentage of used plus available space. Dataset usage includes child datasets and snapshots. A breakdown shows own dataset data, children and snapshots when the API provides them. Quotas and reservations can affect available space; this is not necessarily physical pool capacity.
- Proxmox: storage used and total capacity reported by the cluster API. This measures the whole mounted filesystem, potentially shared with other directories or storage definitions.
- Proxmox watched cards and Storage Details: safely projected configured path/server/export/share and the sum of sizes of listed backup archive files. Missing sizes or a 500-record result are labelled partial/limited. Archive presence does not verify integrity or a successful restore.

GB is displayed using 1,024³ bytes. Unknown, disconnected and unavailable data is not converted to zero. Do not sum overlapping parent/child datasets or shared mounts.

## `/mnt/pve/NAS-Backups/`

This follows Proxmox's default mount naming. Watch the `NAS-Backups` storage on its relevant node to see filesystem capacity. Open its Storage Details in Proxmox Monitoring to inspect the configured NFS server and export. Match that export to the native mount path of a dataset listed in TrueNAS Monitoring, then watch that dataset for its ZFS usage breakdown.

The widget labels Proxmox's default path as a convention, not a verified mount location. Custom mount paths and non-directory storage types can differ.

An ordinary directory is not a dataset: `statfs` reports its containing filesystem, not the recursive size of its files. Exact arbitrary-subfolder measurements are not collected by this feature. Prefer an existing dedicated backup dataset; creating or moving datasets is not performed by RackSmith. A separately permissioned recursive collector would be needed for arbitrary directories.

## Permissions and limits

Existing verified HTTPS connections and server-side credentials are reused. No credentials, shell command execution, arbitrary file reads, share edits or recursive filesystem scans are exposed. TrueNAS requires dataset query permission and returns up to 100 datasets per sample. Proxmox export configuration requires storage audit visibility; unavailable sections remain labelled. Saved monitor identifiers do not grant access to local files.
