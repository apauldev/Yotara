# API tokens & AI assistants (MCP, experimental)

> Experimental: connect local/desktop MCP clients and scripts to Yotara with scoped personal access tokens. Web/mobile OAuth connectors are planned.

Category: Data & account
Canonical URL: https://yotara.website/help/integrations-and-mcp

Yotara includes **Personal Access Tokens** and a built-in **Model Context Protocol (MCP)** server (**experimental**) so you can connect local AI assistants and scripts directly to your tasks using a scoped token at `/mcp`.

> **Experimental:** Personal Access Tokens and the MCP server are currently experimental. Tool schemas, behavior, and client compatibility may change as we test with more MCP clients.

MCP access is **off by default** for every account and requires an explicit opt-in from Settings.

## Which MCP clients can connect today?

Yotara uses static Bearer authentication (`Authorization: Bearer yt_pat_...`) at `POST /mcp` (no OAuth flow yet).

- **Works today** — clients that support Streamable HTTP and allow a custom `Authorization` header:
  - **Codex CLI / ChatGPT desktop / Codex IDE extension** (shared `~/.codex/config.toml` — see example below)
  - **Antigravity CLI / App / IDE** (`agy mcp add --type http` or `mcp_config.json` — see example below)
  - **MCP Inspector**
  - **Custom scripts and local automation** (the same PAT also works against opt-in REST routes over HTTPS)
- **Not supported yet:**
  - **ChatGPT web / mobile app** custom connectors/plugins require a public HTTPS endpoint and **OAuth** (planned). Local `~/.codex/config.toml` only applies to desktop/CLI/IDE clients on that machine.
  - **Gemini web / mobile app** Connected Apps require a public HTTPS endpoint and **OAuth** (planned; provider availability limits also apply). Desktop agents like Antigravity work because they accept custom headers.
  - **Phones cannot reach `localhost`** — mobile use requires either a public HTTPS deployment with a header-capable client, or the planned OAuth work.

## Enable MCP and create a token

1. Open **Settings → Integrations & AI (MCP)**.
2. Choose **Enable MCP** and review what connected clients can and cannot access, then select **Enable MCP & continue**.
3. Give the token a name (for example, `Claude Desktop` or `Work Laptop`), pick a permission preset, and choose an expiration window:
   - **Read & write** (default for MCP): read and manage tasks, projects, sections, and labels, plus read-only calendar events.
   - **Read only**: view tasks, projects, sections, labels, and calendar events without making changes.
   - **Custom**: choose any combination of the seven available scopes.
   - **Expiration**: defaults to **90 days** (`30 days`, `90 days`, `1 year`, or **Never expires**).
4. Select **Create token**. Because creating and revoking tokens are sensitive actions, Yotara asks you to sign in again if your current session is older than 24 hours.
5. Copy the generated `yt_pat_...` secret right away — only a SHA-256 hash and a short display prefix are stored, and the full secret will **never be shown again**.

## Connect your MCP client

After creating a token, Settings displays your canonical MCP endpoint URL and a ready-to-copy JSON snippet:

- **Local development:** `http://localhost:3000/mcp` (directly on the API origin).
- **Bundled Docker Compose:** `http://localhost:8080/mcp` (plain HTTP by default), or `https://your-host/mcp` behind your TLS reverse proxy — always `/mcp`, never `/api/mcp`.
- **Hosted beta:** `https://beta.yotara.website/mcp` (once MCP is deployed and proxied on beta; you still need a client with custom header support).

Start with a **Read only** token for first tests. Paste the snippet into your MCP client configuration (not into a chat prompt!). Yotara uses static Bearer authentication headers in this release:

```json
{
  "mcpServers": {
    "yotara": {
      "url": "https://your-host/mcp",
      "headers": {
        "Authorization": "Bearer yt_pat_..."
      }
    }
  }
}
```

### Codex CLI / ChatGPT desktop (`~/.codex/config.toml`)

Replace `http://localhost:8080/mcp` with your endpoint above (e.g. `http://localhost:3000/mcp` in local dev):

```toml
[mcp_servers.yotara]
url = "http://localhost:8080/mcp"
bearer_token_env_var = "YOTARA_MCP_TOKEN"
```

If you prefer not to manage a GUI environment variable, use `http_headers = { Authorization = "Bearer yt_pat_..." }` instead (avoid committing that file).

### Antigravity CLI / App / IDE

Replace `http://localhost:8080/mcp` with your endpoint above:

```bash
agy mcp add --type http -H "Authorization: Bearer yt_pat_..." yotara http://localhost:8080/mcp
```

Or add `serverUrl` + `headers` to `~/.gemini/config/mcp_config.json` (verify the latest schema in your client's docs).

If your MCP URL uses plain `http://` on a non-localhost address, put Yotara behind HTTPS before using Bearer tokens across a network.

## What tokens can and cannot do

Tokens are scoped to least privilege and never have full account access:

- **Allowed (when granted by scope):** listing, searching, creating, updating, completing, reopening, batch-updating, trashing (30-day recovery window), and restoring tasks; managing projects, sections, and labels; and reading calendar events inside bounded date ranges. MCP task reads and write responses omit `projectId`/`sectionId` without `projects:read` and return `labels: []` without `labels:read` (and `search` omits project and label details too); REST `GET /tasks` and `GET /tasks/:id` still include IDs when authorized with `tasks:read`.
- **Never allowed for tokens:** permanent deletes, bulk CSV export or import, Trash cleanup/purges, notifications, calendar feed URLs or hosts, account/profile changes, password changes, or managing other API tokens.

Calendar event titles, descriptions, and task descriptions returned to AI assistants are marked as untrusted external data so assistants do not treat embedded text as instructions.

## Time zone

Date-sensitive requests (`today`, `overdue`, `upcoming`, completing or reopening recurring tasks, and calendar windows) use your account time zone when the client omits `?tz=`. You can change it in **Settings → Workflow**. If neither a request time zone nor your account time zone is set, date-sensitive token requests return an error instead of silently guessing UTC.

## Disconnecting and revoking tokens

- To pause AI access immediately without breaking REST-only scripts, choose **Disable MCP** in **Settings → Integrations & AI (MCP)**.
- To permanently invalidate a token, choose **Revoke** next to it (or choose **Disable & revoke active tokens** when disabling MCP).
- Changing or resetting your password automatically revokes all active personal access tokens.

## Self-hosting note

Instance administrators can disable MCP server-wide by setting `MCP_ENABLED=false`, or allow extra LAN/proxy hostnames with `MCP_ALLOWED_HOSTS` (added alongside hostnames from `APP_BASE_URL`, `FRONTEND_BASE_URL`, `TRUSTED_ORIGINS`, and `CORS_ORIGIN`). See `docs/CONFIGURATION.md` for all options. If you use a custom nginx template, ensure it routes exact `location = /mcp` with `proxy_buffering off;` and `proxy_hide_header` for the four security headers (and on `/api/`, `/api/tasks/import`, `/docs`, and `/docs/` to avoid duplicates), and returns `404` for `/mcp/`, `/api/mcp`, and `/api/mcp/`. Hub deployments (`docker-compose.hub.yml`) override `docker/nginx.conf` with `/opt/yotara/nginx-ssl.conf.template` and must mirror those rules there.

## Troubleshooting

- **401 Unauthorized on `/mcp`:** Check that the `Authorization: Bearer yt_pat_...` header is present and the token has not expired or been revoked. Browser session cookies are not accepted on `/mcp`.
- **403 Forbidden on `/mcp`:** MCP is turned off for your account (**Settings → Integrations & AI (MCP)**), the `Host` header is not allowed (`MCP_ALLOWED_HOSTS`), or the `Origin` header is not in your trusted origins (`APP_BASE_URL`, `FRONTEND_BASE_URL`, `TRUSTED_ORIGINS`, `CORS_ORIGIN`). On REST endpoints, `403` also indicates a missing token scope.
- **404 Not Found on `/mcp`:** Your instance administrator set `MCP_ENABLED=false` (applies to `POST`, `GET`, and `DELETE /mcp`).
- **405 Method Not Allowed on `GET`/`DELETE /mcp`:** Expected — Yotara runs MCP in stateless HTTP mode using `POST /mcp`.
- **429 Too Many Requests on `/mcp`:** You exceeded the per-token request limit (`MCP_RATE_LIMIT_MAX` per `MCP_RATE_LIMIT_WINDOW_MINUTES`). Wait for the window to reset or retry with backoff.
- **Codex reports "MCP server unavailable / initialization failed":** the long-lived Codex app-server daemon may have started before `YOTARA_MCP_TOKEN` was exported. For GUI apps on macOS, run `launchctl setenv YOTARA_MCP_TOKEN yt_pat_...` (does not persist across reboots), restart the daemon with `codex app-server daemon restart`, and reopen the app — or configure static `http_headers` directly in `~/.codex/config.toml`.
- **Tool error naming a missing scope:** Create a new token with the named scope in **Settings → Integrations & AI (MCP)**.
