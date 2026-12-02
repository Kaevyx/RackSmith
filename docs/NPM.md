# Nginx Proxy Manager Monitoring

RackSmith supports one linked Nginx Proxy Manager 2.x instance using its local JSON API. The integration is read-only: it cannot create, edit, delete or renew NPM resources. It has been checked against the official 2.17.0 API schemas and a disposable real 2.17.0 instance.

## Connect an instance

1. Add a **Service** with platform **Nginx Proxy Manager**, a name, and your own console URL. Existing NPM inventory entries can be reused.
2. Open its **Connection Settings**, link the NPM template if necessary, and enter the integration name, API origin, NPM account email and password.
3. Choose a 30-second, 1-minute, 5-minute or 15-minute sync interval. Enter a current authenticator code if NPM requires 2FA.
4. Use **Test Connection**, then **Save Integration**. Test results are held server-side for up to one minute so saving does not need to replay the same authenticator code.
5. Open **View NPM Monitoring**. A dashboard widget appears for saved NPM inventory entries; Arrange Widgets can hide or restore it without changing the connection or the rest of the layout.

Use your own URL, for example `https://npm.example.net` or the direct LAN administration origin `http://192.168.1.20:81`. An optional trailing `/api` is normalised. Arbitrary subpaths, URL credentials, query strings, fragments and non-HTTP protocols are rejected. No personal hostname is used as a universal default.

Connection edits keep the saved account and password when their fields are blank and the origin is unchanged. Changing the origin or account requires explicit credentials. Disconnect removes encrypted credentials, tokens and cached monitoring data while keeping the RackSmith inventory entry. Deleting the linked inventory entry removes the connection and its snapshots too.

## Least-privilege NPM account

Create a dedicated non-administrator NPM user. Give it **View** access to Proxy Hosts, Certificates, Redirection Hosts, Streams and Access Lists. Set its visibility to All only if it should monitor all resources. Counts and lists reflect what that account is allowed to see, not necessarily every resource on the server. Hidden sections may be denied; RackSmith shows an explicit unavailable/stale warning rather than inventing zero records.

## Authentication and 2FA

RackSmith exchanges credentials at `POST /api/tokens`. If NPM returns a 2FA challenge, the backend completes `POST /api/tokens/2fa` with the one-time code. Challenge tokens and full JWTs are never returned to the browser. Account email, password and JWT session are encrypted together using RackSmith's existing AES-256-GCM integration key. No new encryption system or database is introduced. Account values are not echoed back to the frontend; blank edit fields preserve them.

Valid JWTs are renewed through `GET /api/tokens` before expiry, with enough time for the chosen polling interval. If a token has already expired or has been revoked, RackSmith reauthenticates using the saved account. A 2FA-enabled account may then require a new code entered in settings. RackSmith does not store authenticator codes or seeds and cannot bypass 2FA after a prolonged outage. Authentication failures back off for 15 minutes; editing and verifying the connection can restore access sooner.

## Reported data

- Proxy hosts: domains, forward host/port/scheme, enabled state, NPM's Nginx configuration state, certificate association, WebSockets and modification time.
- Certificates: names, domains, provider, reported expiry, issuance metadata where returned, and calculated days remaining/status. Added/modified dates are not presented as issuance dates. Renewal status is explicitly Not Reported because this API does not provide a reliable renewal-state field.
- Redirections: domains, destination, HTTP redirect code, enabled/Nginx state and modification time.
- Streams: incoming/forward ports, destination, TCP/UDP flags, enabled/Nginx state and certificate association.
- Access lists: name, linked proxy count and public behaviour flags. Access-list passwords, certificate private keys, DNS-provider credentials, owner objects, raw Nginx configurations and raw upstream error text are never exposed.

Nginx online means NPM's configuration is loaded/tested; it is not an active reachability probe of the upstream application. The expiring count includes already-expired certificates with a reported expiry. Unknown fields and dates are shown as unavailable. Version comes from NPM's `/api/` health response, never from the configured URL or a hardcoded value.

## Background sync and stale data

The existing RackSmith health worker synchronises NPM independently of the browser. PostgreSQL advisory locking prevents overlapping syncs across worker and web processes. The widget and monitoring page use the same API and persisted snapshots. Manual refresh has a five-second minimum spacing and respects an upstream rate-limit cooldown. NPM Retry-After delays are bounded to one hour.

The last successful snapshot survives app restarts and NPM outages. Errors show Disconnected/Stale Data without discarding it. If only one resource section fails, its previous section data and timestamp are retained with an explicit warning. Other sections can still update. Data older than twice the configured interval is also marked stale. The worker must be running for unattended collection; the monitoring API can refresh due data when opened as well.

## Networking and TLS

Requests originate inside the RackSmith backend container. Its DNS, routes and firewall rules must reach NPM. Browser access alone does not prove backend access. `localhost` identifies RackSmith's own container and is rejected as an integration target. On a shared Docker network, use the NPM service name and internal administration port. A host-based NPM may need its LAN address or an explicitly configured Docker host-gateway mapping.

HTTPS uses normal certificate and hostname verification. Use the final origin with a trusted certificate/full chain. For a private CA, follow the existing Docker guide for a read-only CA mount and NODE_EXTRA_CA_CERTS; restart both app and worker after changing trust. Certificate verification is never disabled. HTTP is supported for trusted local Docker/LAN deployments but sends credentials without transport encryption, so prefer HTTPS.

URL checks restrict requests to fixed NPM API routes. DNS is resolved and checked on each request, then the connection is pinned to a validated address while TLS still verifies the configured hostname. Homelab private addresses are allowed; loopback, unspecified, link-local, multicast and known metadata/service addresses are blocked, including mapped IPv6 bypasses. Redirects are never followed or forwarded with credentials. DNS/connect/read timeouts and response/record limits bound failed or excessive responses. Protect RackSmith administrator access and network egress too: private-network access is intentional for a homelab manager.

## Troubleshooting

Local development (`npm run dev`) permits NPM settings and monitoring without a RackSmith login when `APP_PASSWORD` is unset and the dashboard is accessed through localhost or a loopback IP. If `APP_PASSWORD` is configured, sign in normally. Production and Docker installations always require an administrator session. Connection changes still require a same-origin request; NPM credentials remain encrypted on the server.

- **DNS Resolution Failed:** check the container resolver and search domain, or try the NPM LAN address.
- **Connection Refused/Timed Out:** check NPM's administration port, Docker network, LAN routes and firewall. Do not use the proxy-facing port if it does not route `/api` to NPM administration.
- **Redirect:** use the final HTTPS/API origin directly.
- **TLS Verification Failed:** install the correct certificate/full chain or trust your private CA. Do not disable verification.
- **Login/Token Rejected:** verify the dedicated account, password and enabled state; reauthenticate with a current 2FA code if required.
- **Permission Denied:** check View permissions and visibility for the affected resource section.
- **Rate Limit:** wait for the cooldown rather than repeatedly testing the login.
- **Stale Data:** inspect the section warning, last sync time and background worker heartbeat.

## Official references

- [NPM 2.17.0 OpenAPI schema](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/v2.17.0/backend/schema/swagger.json)
- [Token login schema](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/v2.17.0/backend/schema/paths/tokens/post.json)
- [2FA schema](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/v2.17.0/backend/schema/paths/tokens/2fa/post.json)
- [View permissions schema](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/v2.17.0/backend/schema/components/permission-object.json)
