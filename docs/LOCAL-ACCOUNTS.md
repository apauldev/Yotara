# Local Accounts Mode

Run Yotara without an email provider (`RESEND_API_KEY` not required). Accounts are provisioned and reset by the server administrator via the `manage-user` CLI, and users sign in with a plain username and password.

## When to use it

- Private homelab, LAN, VPN, or single-user self-hosted deployments where you do not want to sign up for Resend or configure DNS/SPF/DKIM.
- Small closed instances where an administrator creates accounts directly and public registration should remain disabled.

## Configuration

Set `LOCAL_ACCOUNTS=true` in `.env`:

```dotenv
BETTER_AUTH_SECRET=<output of `openssl rand -base64 32`>
LOCAL_ACCOUNTS=true
# Optional — defaults to yotara.local
# LOCAL_ACCOUNT_DOMAIN=yotara.local
```

| Variable | Default | Purpose |
|:---|:---|:---|
| `LOCAL_ACCOUNTS` | unset (`false`) | Master switch. Skips the `RESEND_API_KEY` boot check, disables email verification, disables public signups and email/reset/verification endpoints (`403`), and switches the UI to **Private instance** username login. |
| `LOCAL_ACCOUNT_DOMAIN` | `yotara.local` | Internal suffix appended to usernames (`<username>@<LOCAL_ACCOUNT_DOMAIN>`). Must contain at least one dot and a 2+ letter TLD (for example, `yotara.local` or `home.arpa`). |

> **Restart required:** Both variables are read when the API process boots (`auth.ts`, `email.ts`, `local-accounts.ts`). Always recreate or restart the API container after changing them.

## Managing Users (CLI)

Inside Docker Compose, run the compiled CLI from `/app`:

```bash
# Create an account (prompts securely for password, or use --password-stdin)
docker compose exec api node apps/api/dist/scripts/manage-user.js create --username admin --name "Admin"
echo 'StrongPass123!' | docker compose exec -T api node apps/api/dist/scripts/manage-user.js create --username admin --name "Admin" --password-stdin

# Reset a user's password (also revokes all active sessions and clears login lockouts)
docker compose exec api node apps/api/dist/scripts/manage-user.js reset-password --username admin

# List existing accounts
docker compose exec api node apps/api/dist/scripts/manage-user.js list
```

> **Note for `docker compose exec`:** `docker compose` interpolates `docker-compose.yml` on every command, so either put `BETTER_AUTH_SECRET` and `LOCAL_ACCOUNTS=true` in `.env` (recommended) or use `docker exec -it <api-container> ...` directly.

For local source checkouts outside Docker:

```bash
LOCAL_ACCOUNTS=true pnpm user:manage create --username admin --name "Admin"
LOCAL_ACCOUNTS=true pnpm user:manage reset-password --username admin
LOCAL_ACCOUNTS=true pnpm user:manage list
```

### Rules & Security

- **Passwords are never accepted on the command line** (`--password` is rejected); use `--password-stdin` or the interactive hidden prompt.
- **Password policy:** 8–128 characters, including at least one uppercase letter, lowercase letter, number, and symbol.
- **Usernames:** 1–32 characters using `[a-z0-9._-]` (no `@`, no leading/trailing `.`, no `..`), trimmed and lowercased automatically.
- **All production protections stay active:** Unlike `DEV_MODE`, local accounts mode keeps `BETTER_AUTH_SECRET` validation, CSRF/origin checks, `Secure` session cookies, global rate limiting, and IP+email login lockout fully enabled.
- **No console link leaks:** Email delivery is disabled completely (`sendEmail()` throws unconditionally, callbacks are omitted, and `/auth/sign-up/*`, `/auth/request-password-reset`, `/auth/reset-password/*`, `/auth/send-verification-email`, and `/auth/verify-email*` return `403`).

## User Experience

- **Login page:** Displays the **Private instance** badge, a **Sign in** subtitle, and **Username** + **Password** fields only (no signup link). Users enter their bare username (`admin`) without any domain suffix.
- **Forgot password:** Clicking **Forgot password?** stays on the login page and displays an inline notice: *"Contact the local administrator of this instance and ask them to reset the password for you."*
- **Settings:** Displays **Username** (`admin`) with a **Server account** badge. Users can still change their own password in Settings (`Change password`), and account deletion confirms by username.

## Mode-Switching Caveats

- Existing email-based accounts can still sign in in local mode by typing their full email address (any input containing `@` passes through verbatim).
- Changing `LOCAL_ACCOUNT_DOMAIN` after creating users does not rewrite existing `user.email` rows — users created under an older domain must sign in with their full `@<old-domain>` address or have a new account created.
