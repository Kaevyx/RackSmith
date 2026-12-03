# Docker Engine Integration

RackSmith supports multiple Docker inventory **services**, each with its own HTTPS connection, encrypted credentials, monitoring snapshot and optional container management. The application and its background worker never mount the Docker socket or run privileged.

## Supported connections

The client uses standard Engine endpoints for version, info, container inspection/stats, images, networks and volumes. API fields are validated and unknown metrics remain unavailable. Docker Engine 29 is the initial real-engine validation target; older Engines exposing these endpoints may work but have not all been tested. Swarm services, Windows named pipes, container exec, shell commands, logs, resource creation, deletion and pruning are outside this integration.

Choose either:

- **Restricted HTTPS Agent (recommended):** run the included `scripts/docker-agent.py` on the Docker host. It allows only the monitoring endpoints and five lifecycle actions, authenticates distinct read and management tokens, and rejects arbitrary paths, methods, bodies and query parameters. It uses the host's Unix socket internally; never mount that socket in RackSmith.
- **Direct Engine · Mutual TLS:** use an already secured HTTPS Docker daemon with a client certificate/key and trusted CA. No unauthenticated HTTP daemon is supported. A direct Engine certificate usually grants broad host privileges; RackSmith's request allowlist limits what the application sends but is not a daemon-side authorization policy. Prefer an agent or an external Docker authorization plugin for independent enforcement.

For local Docker, the agent runs beside RackSmith on the same Linux machine; RackSmith connects using a private host address or DNS name. `localhost` is deliberately rejected as a remote integration target. Docker Desktop users can run the agent in a separate container with access to Desktop's Linux Engine socket. Remote hosts use the same architecture over a trusted private network or VPN, with HTTPS still enabled.

## Install the restricted agent

Install Python 3.10+ on the Linux Docker host. Copy `scripts/docker-agent.py` to `/usr/local/lib/racksmith/docker-agent.py`. The agent requires only the Python standard library. It needs permission to access the Unix socket; membership of the `docker` group itself conveys host privileges. Run it under a dedicated service account with only the files and socket access it needs.

Create a private directory and generate tokens:

```sh
sudo install -d -m 700 /etc/racksmith-docker
sudo sh -c 'umask 077; openssl rand -hex 32 > /etc/racksmith-docker/read-token'
# Optional, only if container management is wanted:
sudo sh -c 'umask 077; openssl rand -hex 32 > /etc/racksmith-docker/manage-token'
```

Provision a server certificate with a SAN matching the hostname/IP that RackSmith will use, its private key, and the full trust chain. Use an internal CA or a publicly trusted certificate. Keep the key and token files private. The agent never disables certificate verification on the client. Optional mutual TLS is enabled with `--client-ca /path/to/client-ca.pem`.

Example systemd service (replace interface, paths and account with your own):

```ini
[Unit]
Description=RackSmith Restricted Docker Agent
After=docker.service network-online.target
Requires=docker.service

[Service]
User=racksmith-docker
SupplementaryGroups=docker
ExecStart=/usr/bin/python3 /usr/local/lib/racksmith/docker-agent.py --bind 192.168.1.20 --port 9443 --certificate /etc/racksmith-docker/server.crt --private-key /etc/racksmith-docker/server.key --read-token-file /etc/racksmith-docker/read-token
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
UMask=0077

[Install]
WantedBy=multi-user.target
```

If using the service account, assign that account ownership of the credential directory/files while preserving directory mode 700 and file mode 600. Add `--manage-token-file /etc/racksmith-docker/manage-token` to opt in to host-side management. Reload systemd, enable and start the service. Bind a private/VPN interface and restrict TCP 9443 to the RackSmith host in your firewall. No Docker TCP port needs opening. Do not expose this component publicly.

The agent does not install or alter Docker daemon configuration. Removing its service and private files disables access without changing Docker resources. Its socket access is privileged even though its HTTP interface is restricted; keep the agent and host patched. Resource limits: eight concurrent Engine requests, 15-second upstream timeout, 8 MB response limit, no request bodies. Engine inspection sent through the agent excludes environment variables, commands, host configuration and health-check output.

If port 9443 is already occupied (for example by Portainer), choose another agent port with `--port 9444` and use that port in RackSmith's Docker API endpoint. The inventory Console URL and the agent API URL are separate settings.

## Configure RackSmith

1. Add a **Service**, select **Docker**, and save its console link/name.
2. Open that service's **Connection Settings**. Each Docker service has independent settings; no singleton link is moved between hosts.
3. Choose Agent or direct Engine; enter the complete HTTPS origin with port (for example `https://docker.example.net:9443`).
4. Paste the agent token, or the direct Engine client certificate/private key. Add your CA PEM if it is not trusted by the system. An agent can also require a client certificate.
5. Choose timeout and polling interval, then **Test Connection**. The detected host name, Engine version and container count come from the real API.
6. **Save Integration** to persist the encrypted credentials and start background monitoring.

Certificate and token fields are never returned to the browser. Blank fields preserve existing values only while the endpoint and connection type stay unchanged. Changing the endpoint requires fresh credentials. **Clear Saved TLS Certificates and Key** removes saved TLS material. A 64-hex-character `INTEGRATION_ENCRYPTION_KEY` is required, as with other integrations; installers already provision it.

Authentication follows RackSmith's existing administrator sessions. Loopback development without APP_PASSWORD is supported; production always requires login. Changes require a same-origin request. Destination checks reject loopback, metadata, link-local, multicast, credentials in URLs, extra paths and redirects. DNS is validated and pinned per request; HTTPS verifies both the certificate chain and hostname. Private LAN/VPN addresses are intentional.

## Monitoring and actions

The dedicated monitoring view and dashboard widget share the same persisted backend snapshots. Select a host in either view. The widget supports Arrange Widgets visibility and ordering without resetting existing layouts. Container views support name/image search, state filters and sorting by name, state, CPU and memory. Click Details for full IDs, dates, uptime, restarts, ports, networks, volume destinations, labels and I/O counters. Image, network and volume sections are searchable and ordered by name. Host-side bind mount sources and volume filesystem paths are hidden. Arbitrary label values are hidden; only known descriptive label values are shown. Container environment variables and health-check output are never sent to the frontend.

CPU uses the Engine's current/previous CPU and system counters with online CPU count. Memory working set excludes inactive file cache (or legacy cache when reported). Network RX/TX and block I/O are cumulative counters. Missing stats are unavailable, not zero. Docker health means the container's configured health check, not an independent application probe. Started time is the current/last container start; uptime is shown only while running. Image repositories/tags and digests come from Engine data. Host daemon uptime is not fabricated.

Monitoring runs in the existing worker, independently of the browser, with two concurrent host jobs and four detail probes per host. Polling intervals are 30/60/300/900 seconds; manual refresh has a five-second minimum spacing. Requests have configured 2–30-second timeouts; sync has a two-minute work deadline. Oversized resource lists fail explicitly. The last successful snapshot survives outages, with a disconnected/stale indicator and automatic recovery. An unavailable host does not block NPM or endpoint checks. Per-container detail failures are shown explicitly; a host-level failure retains the previous snapshot.

Management is off by default. Enable it in connection settings, use a management token, and add `io.racksmith.manage=true` to containers managed through the agent. The label is a host-side allowlist and cannot be added by RackSmith. With Compose, put it under the target service's `labels` and recreate that container through your normal deployment process. The read token can never perform mutations, even if RackSmith's management checkbox is enabled.

Start, Stop, Restart, Pause and Unpause require a centered confirmation explaining the effect and identifying the host/container. Stop and restart use a fixed 10-second graceful timeout; action requests allow at least 20 seconds for a reply. Lost network replies are recorded as an unknown outcome, monitoring is refreshed, and the user is told to check the state before retrying. The backend validates the full 64-character container ID, checks ownership by inspecting it on the selected host, enforces host permission, serialises operations against sync and records pending/completed/failed/unknown audit events before refreshing monitoring. Paused/frozen processes resume only after Unpause. Read-only or stale views disable action controls. No removal or arbitrary exec endpoint exists. Audit history is available in the monitoring view; pending events after a process crash mean the outcome must be checked on Docker before retrying.

## Data and backups

Additive tables `docker_connections` and `docker_actions` are created automatically in RackSmith's existing PostgreSQL database. Connections cascade when their inventory entry is deleted. Audit records are retained with the host name when an entry is deleted. Disconnect removes the encrypted connection and cached snapshot while retaining the inventory entry and audit records. Other integrations are unchanged.

Inventory JSON preserves Docker services and dashboard visibility/order but intentionally excludes Docker API credentials and monitoring snapshots, as it does other integration secrets. Reconfigure each Docker connection after an inventory-only restore. Full installation backups include the database tables and encryption key; restore both together. Agent keys and tokens live on each Docker host and need their own private backup. Do not put keys or tokens in Git or support reports.

## Troubleshooting and validation

- **TLS error:** verify SAN, full chain, expiry and configured CA. Do not turn off verification.
- **401:** verify the agent token. A read token is sufficient for monitoring.
- **403 on action:** verify the management token, enabled setting and required container label. Direct Engine access may also be restricted by daemon authorization.
- **DNS/connection failure:** check resolution/routes from RackSmith's container, the private agent interface and firewall. Browser reachability does not prove backend access.
- **Unavailable stats:** stopped containers have no live resource usage; failed detail probes are flagged. Docker itself may omit counters.
- **Busy:** wait for the current host sync/action. A host lock prevents overlap; action rate limits also apply.
- **No widget:** add a Docker service and restore Docker Monitoring through Arrange Widgets if hidden.

Run `node --env-file=.env scripts/test-docker.mjs` for pure and isolated PostgreSQL regressions. `python scripts/check-docker-integration.py` exercises a real local Engine through a disposable authenticated HTTPS agent, creating and removing uniquely named test containers/network/volume. It changes only those test resources. The standalone fixture needs local images `python:3.12-slim`, `jc21/nginx-proxy-manager:2.17.0` (certificate generation), and `node:24-bookworm-slim` (test client), or set `RACKSMITH_DOCKER_TEST_IMAGE` to a compatible Node image. Never point tests at a production Docker host.

References: [Docker Engine API](https://docs.docker.com/reference/api/engine/), [Protect the Docker daemon socket](https://docs.docker.com/engine/security/protect-access/).
