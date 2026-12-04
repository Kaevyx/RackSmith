# Technitium DNS Monitoring

Add and link a Technitium server, then open its Connection Settings. Use the actual API origin (normally port 5380 or your trusted HTTPS proxy), saved DNS server IP and a dedicated API token. Tokens remain encrypted and are sent only in the Authorization header.

## Monitoring Navigation

Monitoring detail pages now group All Monitoring, Setup Guide and View Linked Entry together. The view context label sits below the controls, so it does not create a large gap between buttons. This shared layout applies to all server/service monitoring views.

## Zones and Records

The new Zones & Records section lists visible authoritative zones with reported type, enabled state, DNSSEC status, SOA serial and sync/expiry warnings. Search and ten-zone pages keep the directory compact. Older unpaginated API responses are filtered and paginated locally.

Click a zone to inspect its records in a centred dialog. Search by name/data, filter record type and page through ten records at a time. Inspect opens selected TTL, DNSSEC, timestamps and allowlisted record-data fields. The response is limited to the first 1,000 records and clearly marks truncation. Unsupported record configuration fields remain available in the Technitium console; forwarding credentials, TSIG keys and application configuration are not proxied.

Statistics require Dashboard View permission. Listing zones requires Zones View and per-zone View; inspecting records requires the zone's View permission. Missing access produces a clear unavailable state. No Modify permission is required for these additions.

## Direct Record Lookup

Query A, AAAA, CNAME, MX, TXT, NS, SOA, SRV or CAA records against the configured DNS server IP. Queries run from RackSmith, return up to 100 answers and use bounded DNS timeouts. The browser cannot choose another resolver. No API token is needed for the DNS protocol query itself.

ENODATA means no record of that type, not that the DNS server is offline. ENOTFOUND means name not found. Direct DNS answers, configured authoritative records and HTTP console availability are separate signals. The existing system-versus-Technitium comparison and inventory hostname checks remain available.

## Refresh and Upgrade

Statistics refresh every minute while the page is visible. API snapshots use a 30-second cache and ten-second manual refresh minimum. Zones and records are refreshed on demand. Requests share the existing backend connection and safe field projections. Errors retain clearly labelled previous statistics; changing periods clears old-period data and ignores late responses.

Monitoring and inspection are read-only. The optional Add DNS Record flow below performs only explicitly confirmed A/AAAA creation; zone configuration, reverse records and blocking rules are not changed. No database migration or host-manager update is required; existing connections and preferences are preserved.

These changes are prepared locally for the next release. After publication, update through Settings → Updates or run:

```bash
curl -fsSL https://raw.githubusercontent.com/Kaevyx/RackSmith/main/install.sh | sudo bash -s -- --simple --latest
```

Before publication this command installs the currently released version, not these pending features.

## Add an Address Record from Diagnostics

When both direct A and AAAA lookups report ENOTFOUND or ENODATA and no address is returned, the result offers **Add DNS Record**. Timeout, refused and server-failure results do not offer creation as a suggested fix.

Choose an existing, enabled, non-internal primary zone and enter an IPv4 A or IPv6 AAAA address and TTL. The most specific matching zone is selected first. Review the exact hostname, zone, type, address and TTL, then confirm creation. The token must have per-zone View and Modify permission; zone listing also needs Zones View.

The backend validates hostname/zone membership and IP family, checks the current zone and records, and rejects existing records of the same address type or any CNAME. Requests from RackSmith are serialised per server/hostname. Technitium receives a fixed POST with overwrite, PTR creation, reverse-zone creation and SVCB/HTTPS hint updates disabled. Changes made simultaneously outside RackSmith are not covered by its lock.

A successful request is checked against the configured record and diagnostics are refreshed. Verification failures are shown explicitly. A network interruption may occur after creation; inspect the zone before retrying. No automatic retries are performed. Negative DNS caching can delay visible resolution even after the record has been created. Creation attempts appear in the Activity Log.

This flow does not create zones, edit/delete records or manage non-address record types. Read-only monitoring keys can continue to browse, but cannot create records without the zone's Modify permission.
