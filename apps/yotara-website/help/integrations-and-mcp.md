# API tokens & AI assistants (MCP, experimental)

> Experimental: create scoped personal access tokens and connect MCP-compatible AI assistants to Yotara safely.

Category: Data & account
Canonical URL: https://yotara.website/help/integrations-and-mcp

Yotara includes **Personal Access Tokens** and a built-in **Model Context Protocol (MCP)** server (**experimental**) so you can connect compatible AI assistants (such as Claude Code, Cursor, or VS Code) and local automation scripts directly to your tasks.

> **Experimental:** Personal Access Tokens and the MCP server are currently experimental. Tool schemas, behavior, and client compatibility may change as we test with more MCP clients.

MCP access is **off by default** for every account and requires an explicit opt-in from Settings.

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

- Behind the bundled Docker Compose setup (plain HTTP on port `8080` by default), the endpoint is `http://localhost:8080/mcp` (or `https://your-host/mcp` behind your TLS reverse proxy — always `/mcp`, never `/api/mcp`).
- In local development, the endpoint points directly to the API origin (`http://localhost:3000/mcp`).

Paste the snippet into your MCP client configuration (not into a chat prompt!). Yotara uses static Bearer authentication headers in this release:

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

Instance administrators can disable MCP server-wide by setting `MCP_ENABLED=false`, or allow extra LAN/proxy hostnames with `MCP_ALLOWED_HOSTS`. See `docs/CONFIGURATION.md` for all options. If you use a custom nginx template, ensure it routes exact `location = /mcp` with `proxy_buffering off;` and `proxy_hide_header` for the four security headers (and on `/api/`, `/api/tasks/import`, `/docs`, and `/docs/` to avoid duplicates), and returns `404` for `/mcp/`, `/api/mcp`, and `/api/mcp/`.

## Troubleshooting

- **401 Unauthorized on `/mcp`:** Check that the `Authorization: Bearer yt_pat_...` header is present and the token has not expired or been revoked. Browser session cookies are not accepted on `/mcp`.
- **403 Forbidden on `/mcp`:** MCP is turned off for your account (**Settings → Integrations & AI (MCP)**), the `Host` header is not allowed (`MCP_ALLOWED_HOSTS`), or the `Origin` header is not in your trusted origins (`APP_BASE_URL`, `FRONTEND_BASE_URL`, `TRUSTED_ORIGINS`, `CORS_ORIGIN`). On REST endpoints, `403` also indicates a missing token scope.
- **404 Not Found on `/mcp`:** Your instance administrator set `MCP_ENABLED=false` (applies to `POST`, `GET`, and `DELETE /mcp`).
- **405 Method Not Allowed on `GET`/`DELETE /mcp`:** Expected — Yotara runs MCP in stateless HTTP mode using `POST /mcp`.
- **429 Too Many Requests on `/mcp`:** You exceeded the per-token request limit (`MCP_RATE_LIMIT_MAX` per `MCP_RATE_LIMIT_WINDOW_MINUTES`). Wait for the window to reset or retry with backoff.
- **Tool error naming a missing scope:** Create a new token with the named scope in **Settings → Integrations & AI (MCP)**.
