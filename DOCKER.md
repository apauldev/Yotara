# Docker Deployment

This document covers the Docker setup for Yotara.

## Architecture

Two-container setup:

- **api**: Fastify + SQLite + Better Auth
- **frontend**: Angular served by Nginx, proxying API traffic to the API container

## Endpoints

| URL | Description |
|:---|:---|
| `http://localhost:8080` | Frontend |
| `http://localhost:8080/api` | API requests |
| `http://localhost:8080/docs` | Swagger UI |
| `http://localhost:8080/docs/openapi.json` | OpenAPI spec |

Data persists in the named Docker volume `yotara_api_data` (mounted at `/app/apps/api/data`).

## Requirements

- Docker
- Docker Compose

## Pre-built images (Docker Hub)

Yotara publishes multi-platform images (amd64 & arm64) to Docker Hub on every release:

- [`apauldev2/yotara-api`](https://hub.docker.com/r/apauldev2/yotara-api) — Fastify + SQLite + Better Auth
- [`apauldev2/yotara-frontend`](https://hub.docker.com/r/apauldev2/yotara-frontend) — Angular served by Nginx

Use the [self-host compose file](./docker-compose.selfhost.yml) for the quickest start:

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/apauldev/yotara/main/docker-compose.selfhost.yml
cat <<EOF > .env
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
LOCAL_ACCOUNTS=true
EOF
chmod 600 .env
docker compose up -d
docker compose exec api node apps/api/dist/scripts/manage-user.js create --username admin --name "Admin"
```

It pulls the published images pinned to the released version, so a rollback is a
one-line change. `docker-compose.hub.yml` is the maintainer's own beta host
config — it mounts host-specific TLS paths and is not meant for self-hosting.

**No email provider / Private instance (`LOCAL_ACCOUNTS=true`):** Ideal for personal or closed servers. The API
skips `RESEND_API_KEY`, blocks public signups and email/reset/verification endpoints, and keeps all
production protections active. See [docs/LOCAL-ACCOUNTS.md](./docs/LOCAL-ACCOUNTS.md) for CLI
commands (`create`, `reset-password`, `list`).

**Email-based signups (Resend):** Omit `LOCAL_ACCOUNTS` and set `RESEND_API_KEY` plus
`EMAIL_FROM` in `.env` instead. Without `LOCAL_ACCOUNTS=true`, the API refuses to boot in
production without `RESEND_API_KEY` — create a free key at
[resend.com](https://resend.com), and set `EMAIL_FROM` to a sender address verified in
your Resend account (the fallback `noreply@email.yotara.website` belongs to the maintainer's
account and will fail with your key; use `onboarding@resend.dev` when testing to your own
Resend email).

For a local evaluation instance with email-first testing without Resend, set `DEV_MODE=true`
plus `ALLOW_DEV_MODE_IN_PRODUCTION=true` in `.env` — verification links will print to
`docker compose logs api` instead. Never enable dev mode on a publicly reachable server.

The rest of this document covers building from source, domain/HTTPS setup, and backups.

## Quick Start

```bash
pnpm docker:up       # Build and start
pnpm smoke:docker    # Verify stack
pnpm docker:down     # Stop
```

Or using Docker Compose directly:

```bash
docker compose up --build -d
docker compose down
```

## Smoke Test

`pnpm smoke:docker` verifies:

- `/` returns `200`
- `/api/health` returns `200`
- `/docs` returns Swagger UI HTML
- `/docs/openapi.json` returns API spec JSON
- `/api/tasks` returns `401 Unauthorized` when not signed in

## Environment Variables

`BETTER_AUTH_SECRET` is **required** — `docker compose config` fails with a clear error if
it is unset, and the API refuses to boot with placeholders, plain-text passphrases,
malformed values, or values representing fewer than 32 bytes. This secret signs session tokens; without a
strong unique value, an attacker can forge sessions for any account.

Generate it on every fresh deploy and store it in `.env` (or pass via env) — never commit a real value:

```bash
cat <<EOF > .env
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
LOCAL_ACCOUNTS=true
# Or omit LOCAL_ACCOUNTS and provide Resend credentials instead:
# RESEND_API_KEY=re_your_key_here
# EMAIL_FROM=noreply@yourdomain.com
EOF
chmod 600 .env
docker compose up -d
```

Production accepts canonical hex or Base64 representing at least 32 decoded random bytes.
The validator cannot prove how a value was generated, so use a cryptographically secure
random generator rather than a hand-written value.

In email mode (the default), `RESEND_API_KEY` is mandatory in production: the API refuses
to boot without it because signup verification and password reset depend on email
delivery. Create a free key at [resend.com](https://resend.com), and set `EMAIL_FROM` to
a sender address you have verified there (otherwise the default
`noreply@email.yotara.website` will fail with your key). Set `LOCAL_ACCOUNTS=true` to run
without any email provider instead (see [docs/LOCAL-ACCOUNTS.md](./docs/LOCAL-ACCOUNTS.md)).

| Variable | Default / Req'd | Purpose |
|:---|:---:|:---|
| `BETTER_AUTH_SECRET` | **Required** | Session signing key (canonical hex/Base64, at least 32 decoded bytes) |
| `LOCAL_ACCOUNTS` | unset (`false`) | Set to `true` to run without Resend/email; users sign in with usernames provisioned via `manage-user` |
| `LOCAL_ACCOUNT_DOMAIN` | `yotara.local` | Internal email suffix appended to usernames when `LOCAL_ACCOUNTS=true` (must contain a dot and 2+ letter TLD) |
| `RESEND_API_KEY` | **Req'd unless `LOCAL_ACCOUNTS=true`** | Resend API key for verification and password-reset emails; the API refuses to boot in production without it in email mode |
| `EMAIL_FROM` | `noreply@email.yotara.website` | Outgoing email sender; **must** be changed to an address verified with your Resend account |
| `DATABASE_URL` | `./apps/api/data/yotara.db` (`docker-compose.yml`) / `/app/apps/api/data/yotara.db` (`docker-compose.selfhost.yml`) | SQLite path inside the API container (both resolve to `/app/apps/api/data/yotara.db`) |
| `APP_BASE_URL` | `http://localhost:8080` | Public URL for Better Auth callbacks. Set to your `https://` origin on non-localhost deploys. Do **not** append `/api` — nginx strips that prefix before proxying |
| `FRONTEND_BASE_URL` | `http://localhost:8080` | Public frontend URL used in verification and password-reset email links |
| `TRUSTED_ORIGINS` | `http://localhost:8080` | Allowed auth/CORS/CSRF origins. Must match your public origin on non-localhost deploys |
| `TRUST_PROXY` | `172.16.0.0/12` in Compose | Trusted reverse-proxy IPs/CIDRs; unset for direct API access |
| `PORT` | `3000` | API container port |
| `CONTENT_SECURITY_POLICY` | *(see below)* | Override the CSP for both nginx and the API |
| `CALENDAR_ENCRYPTION_KEY` | unset | Encrypts calendar source URLs at rest. When unset the key is derived from `BETTER_AUTH_SECRET`, so rotating the session secret means re-adding every calendar feed |
| `ALLOW_INSECURE_CALENDAR_URLS` | unset (`false`) | Allows plain `http://` calendar feed URLs for a feed on a trusted LAN. The server refuses to fetch any address that resolves to a loopback, private, link-local, or cloud-metadata target |

This table covers the variables that matter for the Docker deployment. For the complete
reference — including `FRONTEND_BASE_URL`, `HOST`, `DEV_MODE`, and the rate-limit and
lockout tuning knobs — see
[docs/CONFIGURATION.md](./docs/CONFIGURATION.md). It is the single source of truth, and CI
verifies it stays in sync with `apps/api/.env.example`.

### Secret validation by environment

- `NODE_ENV=production` (the Compose default): `BETTER_AUTH_SECRET` is mandatory and must
  satisfy the generated hex/Base64 contract before the API serves traffic.
- `NODE_ENV=development` or `test`: the API intentionally permits a missing secret for
  local development and automated tests.
- `DEV_MODE` is separate from secret validation. In production it requires the explicit
  `ALLOW_DEV_MODE_IN_PRODUCTION=true` opt-in and disables several auth protections; do not
  enable it on a public deployment.

To verify the boot guard and valid-secret control:

```bash
pnpm --filter @yotara/api exec tsx --test src/lib/auth-secret.test.ts src/lib/security-audit.test.ts
```

### Optional hosted legal content

The default `docker-compose.yml` does not mount legal documents, so generic self-hosted
instances do not display Yotara's hosted-beta terms. The Hub deployment can optionally
mount operator-provided documents at `/opt/yotara/legal`:

```yaml
services:
  frontend:
    volumes:
      - /opt/yotara/legal:/usr/share/nginx/html/legal:ro
```

The frontend displays the beta Terms of Service during sign-up only when
`/legal/terms.json` exists and contains a valid document. The repository's canonical
beta document is [`legal/beta/terms.json`](./legal/beta/terms.json); copy it to the
EC2 host before recreating the frontend container:

From the repository checkout, copy the canonical document to the EC2 host and install it
with restricted ownership and permissions:

```bash
scp legal/beta/terms.json yotara:/tmp/yotara-terms.json
ssh yotara 'sudo install -d -o root -g root -m 755 /opt/yotara/legal && sudo install -o root -g root -m 644 /tmp/yotara-terms.json /opt/yotara/legal/terms.json && rm -f /tmp/yotara-terms.json'
```

Recreate the frontend container after copying the Hub Compose file and legal document.

This mount is an opt-in deployment setting, not part of the frontend image. Self-hosted
operators may leave it absent or replace the file with their own terms and privacy
notice. Yotara's hosted-beta terms apply only to the Yotara-operated beta and do not
impose legal terms on independent installations.

### Content-Security-Policy

The CSP is a single source of truth set once in `docker-compose.yml` (both `api` and
`frontend` services). Override it to allow a CDN, external fonts, or custom integrations:

```bash
export CONTENT_SECURITY_POLICY="default-src 'self' https://cdn.example.com"
docker compose up -d
```

This single variable propagates to both the API's Fastify `onSend` hook and nginx's
`envsubst`-rendered config. There is no second copy to update.

Profile photos are stored as `data:` URLs in `user.image` and rendered with `app-avatar`. If
you override the CSP, keep `img-src 'self' data:` in the directive, or avatars will silently
fall back to initials.

## Security Hardening

The Docker stack is hardened out of the box:

| Hardening | Description |
|:---|:---|
| **Session token key required** | `BETTER_AUTH_SECRET` must be set; compose refuses to start without it |
| **Security headers** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Content-Security-Policy` on every response (mirrored by the API hook) |
| **Swagger UI gated** | `/docs` restricted to localhost + private LAN (10/8, 172.16/12, 192.168/16) at the nginx level |
| **Account lockout scoped by IP** | Lockout keyed by (client IP, email) — an attacker can't lock a victim from a different IP |
| **Per-email rate limiting** | Max 3 signup/reset emails per hour per email address |
| **Global rate limiting** | 200 requests/min per IP by default (`apps/api/src/server.ts`), configurable via `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MINUTES` |

### Deployment constraints

The API keys rate-limiting and lockout off `request.ip`, which it derives from
`X-Forwarded-For`. Proxy trust is opt-in: `apps/api/src/lib/trusted-proxy.ts` reads
`TRUST_PROXY` as a comma-separated list of addresses or CIDRs and trusts nothing when it
is unset. The bundled Compose stack scopes it to the private nginx network.

**Never expose the API container directly to the internet.** The bundled nginx proxy
(`docker/nginx.conf`) must sit in front, because it overwrites `X-Forwarded-For` with the
real client address (`$remote_addr`). Running the API bare — or trusting a wide proxy
range — makes `request.ip` attacker-controllable, defeating per-IP lockout and rate
limiting.

### Behind a CDN or another proxy

The real-IP handling ships in the image (`docker/realip.conf`, loaded from `conf.d`), so it
applies even when a deployment bind-mounts its own `default.conf.template`. If the origin
is behind the orange-cloud proxy, nginx rewrites `$remote_addr` from `CF-Connecting-IP`
before writing `X-Forwarded-For`, and `request.ip` is the real visitor with no extra
configuration.

A **Cloudflare Tunnel** is a different case. `cloudflared` connects from a localhost or
private address, which is not a Cloudflare edge, so the realip rule does not match and
every visitor would appear as that single address — collapsing per-IP lockout and rate
limiting into one shared key. For a tunnel, add `set_real_ip_from <cloudflared source>`
plus `real_ip_header CF-Connecting-IP` in an extra `conf.d` include.

For any other reverse proxy in front of the bundled nginx, keep `TRUST_PROXY` pointed at
the bundled nginx (Fastify's direct peer) and recover the real client at nginx instead:
add the outer proxy to `set_real_ip_from` and set the matching `real_ip_header` in a
`conf.d` include. Do **not** repoint `TRUST_PROXY` at the outer proxy — nginx stays
Fastify's peer, and nginx overwrites `X-Forwarded-For` with its own `$remote_addr`, so
replacing it would make `request.ip` the outer proxy address (or the nginx address).

## Override Without Editing the Compose File

Create a `docker-compose.override.yml` in the project root (Docker Compose merges it
automatically with `docker-compose.yml`):

```yaml
services:
  frontend:
    ports:
      - "9091:80"   # Change host port without editing the base file
  api:
    environment:
      RATE_LIMIT_MAX: "100"
```

### Public & Domain Deployments (HTTPS and Origins)

- **HTTPS is required outside `localhost`.** `NODE_ENV=production` enables `Secure` session cookies, so browsers will refuse to store or send session cookies over plain `http://` on a remote server IP or LAN hostname. Put a TLS-terminating reverse proxy (Caddy, nginx + certbot, Traefik, or Cloudflare Tunnel) in front of port `8080`.
- **Set all three origin variables.** Add your public `https://` origin (no trailing slash or `/api`) to `.env`:

  ```dotenv
  APP_BASE_URL=https://tasks.example.com
  FRONTEND_BASE_URL=https://tasks.example.com
  TRUSTED_ORIGINS=https://tasks.example.com
  ```

  Leaving these at `http://localhost:8080` causes CSRF checks to reject mutations with `403` and puts `localhost` URLs inside verification emails.
- **Host bind mounts need UID `1000`.** If you replace `yotara_api_data:/app/apps/api/data` with a host directory (e.g. `./data:/app/apps/api/data`), run `chown 1000:1000 ./data` before starting. The API container runs as non-root `node` (UID `1000`) with `read_only: true` and `cap_drop: ALL`.

## Upgrading, backups, and rollback

### Backups

The `api` container does not include the `sqlite3` CLI, and SQLite runs in WAL mode (`-wal` and `-shm` sidecar files). Either stop the stack before copying the volume, or run a WAL-safe online backup via an ephemeral Alpine container (replace `<project>` with your Compose directory prefix from `docker volume ls`):

```bash
docker run --rm \
  -v <project>_yotara_api_data:/data:ro \
  -v "$(pwd)":/backups \
  alpine:3.21 sh -c 'apk add --no-cache sqlite >/dev/null && sqlite3 /data/yotara.db ".backup /backups/yotara-backup.db"'
```

See [`scripts/ec2-backup.sh`](./scripts/ec2-backup.sh) for an example with integrity verification, optional `age` encryption, and S3 upload.

### Restoring a backup

1. Stop the stack: `docker compose down`.
2. Put the backup file back as `yotara.db` in `/app/apps/api/data` (the `yotara_api_data` volume, or your host bind mount). Remove any stale `yotara.db-wal` and `yotara.db-shm` sidecar files next to it so SQLite does not replay changes from the old database.
3. If you use a host bind mount (`./data:/app/apps/api/data`), run `chown 1000:1000 ./data` first — the API runs as non-root UID `1000`.
4. Start the stack again: `docker compose up -d`.

Before starting, verify the backup with `sqlite3 yotara-backup.db "PRAGMA integrity_check;"` and expect `ok`.

### Upgrading

1. Take a backup (above) before every upgrade.
2. Pull the new image tags (prebuilt images) or rebuild from source (`docker compose up --build -d`), then start the stack.
3. The API creates missing tables and applies additive column migrations automatically at startup (`apps/api/src/db/client.ts`); no manual migration step is required. Check `docker compose logs api` for a clean boot and confirm `/api/health` responds.

### Rolling back

- Pin the previous image tag in your compose file and run `docker compose up -d` to start that version again. Keep the compose file's image tags in version control (or backed up alongside the database) so a rollback is a tag change.
- Schema changes are additive and run automatically, but if an older version cannot read a newer database, restore the pre-upgrade backup (above) first, then start the old version.
- `scripts/deploy.mjs --rollback` automates this for the maintainer's beta host; self-hosters follow the same steps manually.

### Rotating secrets

- **`BETTER_AUTH_SECRET`** — changing it invalidates every active session, so users sign in again. Generate a new value with `openssl rand -base64 32` in `.env` and restart the API. When `CALENDAR_ENCRYPTION_KEY` is unset, the calendar key is derived from this secret, so rotating it also makes stored calendar feed URLs undecryptable (see below).
- **`CALENDAR_ENCRYPTION_KEY`** — encrypts calendar source URLs at rest. Existing ciphertexts can only be decrypted with the key that wrote them, so after rotating either key, remove the affected sources in **Settings → Calendars** and reconnect them. Set a dedicated `CALENDAR_ENCRYPTION_KEY` up front if you want to rotate the session secret independently.

See [`docs/CONFIGURATION.md`](./docs/CONFIGURATION.md) for every variable and its validation rules.

## Troubleshooting

### Build fails with TypeScript errors

The API build requires the root `tsconfig.base.json`. Ensure you're building from the repository root:

```bash
docker compose up --build
```

### Port 8080 already in use

Change the port mapping in `docker-compose.yml`:

```yaml
services:
  frontend:
    ports:
      - "9090:80"  # Change 8080 to 9090
```

### API container crashes on startup

Check logs:

```bash
docker compose logs api
```

Common causes:
- Missing `BETTER_AUTH_SECRET` environment variable
- Missing `RESEND_API_KEY` in email mode (set `LOCAL_ACCOUNTS=true` to run without an email provider, or see [Environment Variables](#environment-variables))
- Invalid `LOCAL_ACCOUNT_DOMAIN` when `LOCAL_ACCOUNTS=true` (must contain a dot and ≥2-letter TLD, e.g. `yotara.local`)
- SQLite directory not writable

### Database not persisting

The API stores data in a named volume. To reset the database:

```bash
docker compose down -v  # -v removes volumes
docker compose up --build
```

### Frontend can't reach API

Verify the Nginx proxy is configured correctly:

```bash
docker compose exec frontend cat /etc/nginx/conf.d/default.conf
```

The proxy pass should point to `http://api:3000`.

### Slow first build

The first build compiles TypeScript and installs dependencies. Subsequent builds use Docker cache. Use `--mount=type=cache` in Dockerfile for faster rebuilds.

### Checking container health

```bash
docker compose ps           # Show container status
docker compose logs -f      # Follow all logs
docker compose exec api sh  # Shell into API container
```

## Production Considerations

- **`BETTER_AUTH_SECRET` is required** — set it on every deploy via `export BETTER_AUTH_SECRET=...` or a `.env` file. Compose fails fast if it is missing, and the API refuses to start with the old placeholder. Never commit a real value.
- Use HTTPS with a reverse proxy (Traefik, Caddy, nginx). The nginx config has an HSTS comment for enabling once TLS is terminated at nginx.
- `NODE_ENV=production` is baked into the Dockerfile — session cookies are `Secure` and the boot guard is active by default in the container.
- Configure backups for the Docker volume (`yotara_api_data` contains the SQLite database) and take a backup before every upgrade — see [Upgrading, backups, and rollback](#upgrading-backups-and-rollback).

## API Entry Point

The API entry point is at:

```
apps/api/dist/server.js
```

This is the compiled output. The Dockerfile builds TypeScript before starting the server.
