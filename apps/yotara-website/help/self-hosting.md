# Self-hosting, backups, and upgrades

> Where to find the install guide, how your data is stored, and what to back up before upgrading.

Category: Self-hosting & troubleshooting
Canonical URL: https://yotara.website/help/self-hosting

Yotara is designed to be self-hosted: one SQLite database and a Docker Compose stack you control.

## Start here

The public install guide is at [yotara.website/install](https://yotara.website/install). For the full reference, read these files in the repository:

- [DOCKER.md](https://github.com/apauldev/yotara/blob/main/DOCKER.md) — Compose, environment variables, hardening, HTTPS/domains, backups, and troubleshooting
- [docs/CONFIGURATION.md](https://github.com/apauldev/yotara/blob/main/docs/CONFIGURATION.md) — every environment variable, default, and purpose
- [docs/LOCAL-ACCOUNTS.md](https://github.com/apauldev/yotara/blob/main/docs/LOCAL-ACCOUNTS.md) — running without an email provider

## Quick start

With Docker and Compose available:

```bash
docker compose up --build -d
```

Or use the prebuilt images described on the install page. Yotara serves the app on port 8080.

Set `BETTER_AUTH_SECRET` before starting — it is required, must be at least 32 random bytes (for example `openssl rand -base64 32`), and the API refuses to boot with placeholders or weak values. Then pick how accounts work:

- **Email mode** — set `RESEND_API_KEY` and `EMAIL_FROM` so sign-in verification and password-reset emails can be delivered.
- **Local accounts mode** — set `LOCAL_ACCOUNTS=true` and manage users (`create`, `reset-password`, `list`) via `docker compose exec api node apps/api/dist/scripts/manage-user.js` (or `LOCAL_ACCOUNTS=true pnpm user:manage` locally). See [docs/LOCAL-ACCOUNTS.md](https://github.com/apauldev/yotara/blob/main/docs/LOCAL-ACCOUNTS.md).

For any deployment that is not on localhost, set `APP_BASE_URL`, `FRONTEND_BASE_URL`, and `TRUSTED_ORIGINS` so cookies and CSRF checks work; see [DOCKER.md](https://github.com/apauldev/yotara/blob/main/DOCKER.md).

## Your data and backups

- Yotara stores everything in a SQLite database named `yotara.db`, inside the `yotara_api_data` volume mounted at `/app/apps/api/data`. SQLite runs in WAL mode, so expect `-wal` and `-shm` sidecar files next to it.
- To back up: stop the stack and copy the volume, or take a WAL-safe online backup with `sqlite3 .backup` from an ephemeral container. The command is in the Backups section of [DOCKER.md](https://github.com/apauldev/yotara/blob/main/DOCKER.md).
- To restore: stop the stack, put the backup file back as `yotara.db` in the data volume, and start again. If you use a host bind mount, make sure the directory is owned by UID `1000`.

## Upgrades and rollback

- Pull the new image tag or rebuild, then restart with `docker compose up -d`. Database schema updates run automatically when the API starts.
- Take a backup **before** every upgrade so you can roll back safely.
- To roll back, pin the previous image tag and start again. If a newer schema change is incompatible with the old version, restore the pre-upgrade backup first.
- The exact commands and caveats are kept up to date in [DOCKER.md](https://github.com/apauldev/yotara/blob/main/DOCKER.md).

## Secrets to handle with care

- `BETTER_AUTH_SECRET` signs sessions. Changing it signs every user out.
- `CALENDAR_ENCRYPTION_KEY` encrypts stored calendar feed URLs. When it is unset, the key is derived from `BETTER_AUTH_SECRET`. Rotating either key makes existing calendar URLs undecryptable, so remove and reconnect those feeds afterward. Set a dedicated `CALENDAR_ENCRYPTION_KEY` if you want to rotate it without affecting sessions.

## Related guides

- [Troubleshooting](/help/troubleshooting)
- [Account, sign-in, and privacy](/help/account-and-privacy)
- [Import and export](/help/import-and-export)
