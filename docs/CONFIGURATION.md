# Configuration Reference

Every environment variable the Yotara API reads, with its default and purpose.

This is the single source of truth for configuration. If you add a variable to
`apps/api/.env.example`, add it here in the same change.

Copy the example file to get started:

```bash
cp apps/api/.env.example apps/api/.env
```

Values you set in the shell take precedence over `.env` for the Docker path.

## Core

| Variable | Default | Purpose |
|:---|:---|:---|
| `DATABASE_URL` | `./data/yotara.db` | SQLite file path. The Docker Compose stack sets `./apps/api/data/yotara.db` (and `/app/apps/api/data/yotara.db` for the Hub image). The directory is created if missing. |
| `PORT` | `3000` | API listen port. |
| `HOST` | `0.0.0.0` | API bind address. |
| `NODE_ENV` | unset | Fails closed: every value other than explicit `development` or `test` (including unset or `staging`) enables `Secure` session cookies (requiring HTTPS outside `localhost`), strict CORS/CSRF defaults, `BETTER_AUTH_SECRET` validation, `RESEND_API_KEY` enforcement (unless `LOCAL_ACCOUNTS=true`), and email verification (unless `LOCAL_ACCOUNTS=true`). Compose sets `NODE_ENV=production`. |
| `APP_BASE_URL` | `http://localhost:3000` | Public API URL used for Better Auth callbacks. Docker Compose sets `http://localhost:8080`. Do **not** append `/api` — nginx strips that prefix before proxying. |
| `FRONTEND_BASE_URL` | `http://localhost:4200` in `development`/`test`; derived from `APP_BASE_URL` with a trailing `/api` removed otherwise | Public frontend URL used in verification and password-reset email links. Set this for split-origin deployments. |
| `TRUST_PROXY` | unset (no proxy trust) | Comma-separated reverse-proxy addresses or CIDRs whose `X-Forwarded-For` is trusted. The Compose stack sets `172.16.0.0/12`. |

### Why `TRUST_PROXY` matters

The API derives `request.ip` from `X-Forwarded-For`, and the global rate limiter
and per-IP login lockout depend on that IP being the real client. Only enable
`TRUST_PROXY` when a proxy you control overwrites the header — the bundled
`docker/nginx.conf` does, using `$remote_addr`. When the origin sits behind
Cloudflare, the image's `docker/realip.conf` rewrites `$remote_addr` from
`CF-Connecting-IP` first (`set_real_ip_from` + `real_ip_header`), so
`request.ip` stays the real client; do **not** instead widen `TRUST_PROXY` to
Cloudflare's ranges, which would let a client forge the header. Leaving
`TRUST_PROXY` unset is the safe default for direct access. See the security note
in [docs/ARCHITECTURE.md](./ARCHITECTURE.md#security-at-deployment-boundaries).

### SQLite storage and pragmas

The API opens every connection with `journal_mode = WAL`,
`synchronous = NORMAL`, and `busy_timeout = 5000` (see `createDbClient` in
`apps/api/src/db/client.ts`). Consequences for operating the database:

- WAL mode creates `-wal` and `-shm` sidecar files next to the database file.
  Filesystem-level copies must include or checkpoint them — copying only the
  `.db` file can silently drop committed data. Prefer `sqlite3 <db> ".backup <backup-file>"`,
  which is WAL-safe.
- `synchronous = NORMAL` is crash-safe for the application and OS; a power
  loss can roll back the most recent commits, but never corrupts the database.
- `busy_timeout = 5000` lets a writer wait up to five seconds for a lock held
  by another process (backup, CLI, clustered instance) instead of failing
  immediately.

## Authentication

| Variable | Default | Purpose |
|:---|:---|:---|
| `BETTER_AUTH_SECRET` | **required in production** | Session signing key. Must be canonical hex or Base64 representing at least 32 decoded bytes. The API refuses to boot on missing, placeholder, plain-text passphrase, malformed, or undersized values. Development and test intentionally allow it to be absent. |
| `SESSION_ABSOLUTE_MAX_DAYS` | `30` | Hard maximum session lifetime in days (clamped to `1`–`365`), regardless of activity. Sliding idle expiry remains 7 days (refreshed after 24 hours of activity); once a session exceeds this cap, it is revoked server-side and the user must sign in again. |
| `TRUSTED_ORIGINS` | `http://localhost:4200` and `http://127.0.0.1:4200` in `development`/`test`; **empty** otherwise | Comma-separated origins allowed for auth callbacks, CORS and the CSRF origin check. Must be set explicitly outside `development`/`test`. |
| `CORS_ORIGIN` | inherits `TRUSTED_ORIGINS` | Extra CORS origins, also accepted by the CSRF check. |
| `REQUIRE_EMAIL_VERIFICATION` | `false` in `development`/`test`, otherwise `true` | Force email verification on or off regardless of environment. `DEV_MODE` overrides it off. |

Wildcard origins (`*`) are rejected at boot, because a wildcard would match every
site and disable origin checking.

State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) are checked against
this allowlist using the browser's `Origin` header (falling back to `Referer`),
plus `Sec-Fetch-Site` when present. Cross-site mutations receive a `403`; safe
`GET`/`HEAD` requests are never blocked. Outside test runs (including local
development), mutations with no origin context at all are also rejected —
non-browser clients need a separate authenticated path rather than a wildcard
origin. Test runs relax only that last rule so route tests don't have to attach
browser headers.

Generate a secret with:

```bash
openssl rand -hex 32     # canonical hex
openssl rand -base64 32  # canonical Base64
```

Sessions expire after 7 days of inactivity (sliding renewal every 24 hours) and
are always revoked after `SESSION_ABSOLUTE_MAX_DAYS` (default 30 days)
regardless of activity. Destructive or credential-changing actions
(`DELETE /me`, `POST /auth/change-password`) also
require a fresh session (signed in within the last 24 hours), otherwise the
API responds with `403`.

## Rate limiting and lockout

| Variable | Default | Purpose |
|:---|:---|:---|
| `RATE_LIMIT_MAX` | `200` | Global requests allowed per IP per window. Bypassed when dev mode is on (`DEV_MODE=true`). |
| `RATE_LIMIT_WINDOW_MINUTES` | `1` | Length of the global rate-limit window, in minutes. |
| `PASSWORD_LOCKOUT_ATTEMPTS` | `3` | Failed password attempts before lockout. Lockout is keyed by (IP, email). |
| `PASSWORD_LOCKOUT_MINUTES` | `5` | Lockout duration, in minutes. |
| `DELETE_ACCOUNT_RATE_LIMIT_MAX` | `5` | Account-deletion attempts allowed per window. |
| `DELETE_ACCOUNT_RATE_LIMIT_WINDOW_MINUTES` | `15` | Account-deletion rate-limit window, in minutes. |
| `EMAIL_RATE_IP_CAP` | `5` | Verification/reset emails allowed per IP. |
| `SIGNUP_IP_BAN_MS` | `86400000` (24 hours) | How long an IP is banned after tripping the signup honeypot, in milliseconds. |

## Email

| Variable | Default | Purpose |
|:---|:---|:---|
| `RESEND_API_KEY` | unset | [Resend](https://resend.com) API key. Required to boot in production unless `LOCAL_ACCOUNTS=true` (or `DEV_MODE=true` in non-public dev/test). In `development`/`test`, unset keys fall back to console logging. |
| `EMAIL_FROM` | `noreply@email.yotara.website` | From address for outgoing email. The default belongs to the maintainer's domain and will fail with a self-hoster's `RESEND_API_KEY` — set this to an address verified in your Resend account (or `onboarding@resend.dev` when testing to your own Resend email). |
| `LOCAL_ACCOUNTS` | unset (`false`) | Set to `true` to run without any email provider (**Private instance** mode). Skips the `RESEND_API_KEY` boot requirement, turns off email verification, blocks public signups and all reset/verification endpoints (including token redemption) with `403`, and enables username login with operator CLI provisioning (`manage-user`). Read at module load — restart required after changes. See [docs/LOCAL-ACCOUNTS.md](./LOCAL-ACCOUNTS.md). |
| `LOCAL_ACCOUNT_DOMAIN` | `yotara.local` | Internal domain suffix appended to bare usernames (`<username>@<LOCAL_ACCOUNT_DOMAIN>`) when `LOCAL_ACCOUNTS=true`. Must contain at least one dot and a 2+ letter TLD; read and validated at boot (restart required after changes). |
| `SKIP_EMAIL_DOMAIN_VALIDATION` | unset (`false`) | Emergency bypass for signup validation of disposable/dummy domains and DNS mail-server checks. Set to `true` only if DNS validation misbehaves on a public instance; restart the API process for the change to take effect. Skipped automatically in test mode, dev mode, and on non-production loopback deployments — production Docker uses a loopback `APP_BASE_URL` behind nginx and is still validated. |

## Calendar feeds

| Variable | Default | Purpose |
|:---|:---|:---|
| `CALENDAR_ENCRYPTION_KEY` | unset | Key used to encrypt calendar source URLs at rest. An ICS URL is a credential — it usually embeds a secret token — so it is stored encrypted and is never returned by the API or written to a log. Generate a unique value with `openssl rand -base64 32`; an explicitly set value must pass the same strength and placeholder checks as `BETTER_AUTH_SECRET`. When unset, the key is derived from `BETTER_AUTH_SECRET`, which keeps a self-hoster working without an extra variable but ties rotating the session secret to re-adding every calendar feed. |
| `ALLOW_INSECURE_CALENDAR_URLS` | unset (`false`) | Allows plain `http://` calendar feed URLs. Off by default: an http URL sends the secret calendar token in the clear. Only enable it for a feed served from a trusted LAN, never for a public address. The server also refuses to fetch any URL that resolves to a loopback, private, link-local, or cloud-metadata address, and re-checks every redirect hop. |

## Development mode

| Variable | Default | Purpose |
|:---|:---|:---|
| `DEV_MODE` | `true` when started via `pnpm dev`, otherwise unset | The single switch for frictionless local work. Forces email verification off, logs emails to the console even when `RESEND_API_KEY` is set, and bypasses email rate limits, the global API rate limit, login lockout, and honeypot IP bans. |
| `ALLOW_DEV_MODE_IN_PRODUCTION` | unset | Required double opt-in before `DEV_MODE` is honoured outside `development`/`test` (including `NODE_ENV=production`, `staging`, or unset). Never enable either on a public instance. |

`pnpm dev:email` runs the full email-first flow with real Resend delivery and
email verification enabled.

## Security headers

| Variable | Default | Purpose |
|:---|:---|:---|
| `CONTENT_SECURITY_POLICY` | the Compose default policy | Overrides the CSP on every response, with a single value propagating to both the API's `onSend` hook and nginx's `envsubst`-rendered config. |

## Frontend

The frontend does not read environment variables at runtime. Its API base URL is
compiled in per configuration:

| Environment | API Base URL | File |
|:---|:---|:---|
| Development | `http://localhost:3000` | `apps/frontend/src/environments/environment.ts` |
| Production | `/api` | `apps/frontend/src/environments/environment.prod.ts` |

`angular.json` swaps these via `fileReplacements`. The production value assumes
the frontend and API are served from the same origin with `/api` routed to the
backend.

The E2E suite does read a few variables — see
[testing.md](../testing.md#4-end-to-end-testing-appsfrontende2e):

| Variable | Default | Purpose |
|:---|:---|:---|
| `E2E_BASE_URL` | `http://localhost:4200` | Frontend under test. |
| `E2E_API_URL` | `http://localhost:3000` | API under test. |
| `E2E_API_LOG` | unset | Path to the API log file. Required when email verification is enabled, because setup reads the verification link from it. |

## Docker deployment

For the Compose path, `BETTER_AUTH_SECRET` is mandatory and `docker compose
config` fails fast when it is unset. In normal email mode, the API also refuses
to boot in production without `RESEND_API_KEY`; set `LOCAL_ACCOUNTS=true` if
you want to self-host without an email provider (see [Email](#email) and
[docs/LOCAL-ACCOUNTS.md](./LOCAL-ACCOUNTS.md)). See [DOCKER.md](../DOCKER.md)
for the full deployment guide, including volumes, ports, and TLS termination.

## MCP & Personal Access Tokens (experimental)

Personal Access Tokens and the built-in MCP server are currently experimental.
Individual accounts default to `mcpEnabled = false` and opt in from Settings.
Auth is static Bearer PAT only: works with header-capable local/desktop clients
(and remote clients with header support on public HTTPS); ChatGPT web/mobile and
Gemini Connected Apps require OAuth (Phase 3). `APP_BASE_URL`,
`FRONTEND_BASE_URL`, `TRUSTED_ORIGINS`, and `CORS_ORIGIN` feed `/mcp`'s `Host`
allowlist alongside `MCP_ALLOWED_HOSTS`.

| Variable | Default | Purpose |
|:---|:---|:---|
| `MCP_ENABLED` | `true` | Instance-level kill switch (`true` or `false`, strict boot validation). Individual accounts still default to `mcpEnabled = false` and opt in via **Settings → Integrations & AI (MCP)**. Exposed on `GET /config` as `mcpAvailable`. |
| `MCP_ALLOWED_HOSTS` | unset | Comma-separated extra hostnames (no ports; bracket IPv6) accepted by `/mcp`'s `Host` header validation alongside `getAllowedRequestOrigins()` hostnames and loopback (`localhost`, `127.0.0.1`, `[::1]`). Use for LAN IPs or alternate reverse-proxy hostnames. |
| `MCP_RATE_LIMIT_MAX` | `120` | Maximum `/mcp` requests per personal access token per window. |
| `MCP_RATE_LIMIT_WINDOW_MINUTES` | `1` | Window length (minutes) for the per-token `/mcp` rate limiter. |

For Hub deployments (`docker-compose.hub.yml`), the host-mounted
`/opt/yotara/nginx-ssl.conf.template` overrides the bundled `docker/nginx.conf`.
Mirror `location = /mcp` (with `proxy_buffering off;` and `proxy_hide_header`
for the four security headers) plus `location = /mcp/`, `location = /api/mcp`,
and `location = /api/mcp/` returning `404` in that template when deploying. To
avoid duplicate security headers on other proxied routes, also add the same
four `proxy_hide_header` lines to `/api/`, `/api/tasks/import`, `/docs`, and
`/docs/`.
