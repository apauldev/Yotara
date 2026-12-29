# MCP & Personal Access Token Integration Plan

> **Status:** Revised active plan (all §9 decisions locked; ready for PR 0 spike / PR 1).
> **Scope:** Phase 1 (Personal Access Tokens, `user.timezone`, `user.mcpEnabled`, default-deny auth seam, complete route×scope matrix) and Phase 2 (in-process stateless Streamable HTTP MCP server on SDK v2). Phase 3 (OAuth 2.1) and Phase 4 (optional BYOK in-app AI) are deferred future work.
> **Related docs:** [ARCHITECTURE.md](../ARCHITECTURE.md) · [CONFIGURATION.md](../CONFIGURATION.md) · [LOCAL-ACCOUNTS.md](../LOCAL-ACCOUNTS.md) · [ROADMAP-TODO.md](../ROADMAP-TODO.md)

---

## 1. Goals, Non-Goals, and Why This Approach

### Goals

1. **Give Yotara standards-compliant MCP access** so users can connect their own AI assistants (Claude Code, Cursor, VS Code, Codex, local Ollama/agent setups, and remote MCP bridges) directly to their tasks, projects, sections, labels, and read-only calendar events.
2. **Ship Personal Access Tokens (PATs) as a reusable foundation** that powers both MCP and non-AI automations (scripts, CLI tools, Raycast, Apple Shortcuts, n8n, future webhooks).
3. **Preserve Yotara's core product and operational invariants**:
   - Single-process, low-memory SQLite footprint (no extra Docker container or sidecar).
   - Full parity across Email mode and Private instance mode (`LOCAL_ACCOUNTS=true`).
   - Explicit timezone handling (never silently fall back to UTC for "today" / "upcoming").
   - Default-deny authorization for tokens (adding a new route never silently exposes it to PATs).
   - Calm, sovereign, zero-telemetry experience with no mandatory cloud AI keys or subscriptions.
4. **Leave a clean upgrade path to OAuth 2.1** for browser/mobile AI connectors (Claude.ai, ChatGPT) without reworking tools or services.

### Non-Goals (v1)

- Bundled cloud LLM features, hosted AI proxies, billing, or mandatory API keys.
- Replacing Yotara's deterministic client-side quick capture (`chrono-node` + `#label`, `@project`, `!priority`).
- Exposing irreversible deletes, bulk exports, retention purges, notifications, account/profile endpoints, or calendar source management to PATs or MCP.
- Maintaining a separate MCP server process with duplicated business logic.
- OAuth 2.1 Authorization Server / consent UI (deferred to Phase 3).
- Outbound calendar writes or exposing raw ICS feed URLs/hosts (calendar feeds remain strictly read-only).

### Industry Alignment

| Platform | Remote Transport | Auth Model | Tool Style | In-App AI |
| :--- | :--- | :--- | :--- | :--- |
| **Todoist** | Streamable HTTP (`ai.todoist.net/mcp`) + local CLI | OAuth (cloud) / API key (local) | Composed workflow tools (`get-overview`, `reschedule-tasks`) | Closed cloud AI |
| **TickTick** | Streamable HTTP (`mcp.ticktick.com`) | Dual: OAuth + manual Bearer API token from Settings | Domain-grouped tools | Closed cloud AI |
| **Vikunja** *(closest peer)* | Native MCP (v2.7+) + `stdio` wrapper over v2 API | API tokens in Settings (primary) + OAuth 2.0 (PKCE) | CRUD + filter tools | None in core (community BYOK add-ons) |
| **Plane** | `stdio` (`uvx`) + Docker/Helm `/mcp` | API keys (Community) / OAuth 2.1 (Cloud/Commercial) | Resource tools | Optional/commercial |
| **Linear** | Streamable HTTP (`mcp.linear.app/mcp`) | OAuth 2.1 + DCR (read/write scopes) + API key fallback | Focused issue/cycle/search tools | Cloud-only |

Self-hosted peers converge on the same sequence: **scoped API tokens first**, **stateless Streamable HTTP MCP reusing core services**, **workflow-oriented annotated tools**, and **OAuth 2.1** once public-domain cloud connectors are needed.

---

## 2. Target Architecture

```text
Browser (Angular)                      AI Client / Automation
  │ Cookie session + Origin              │ Authorization: Bearer yt_pat_...
  ▼                                      ▼
nginx (docker/nginx.conf)
  ├─ /api/*  ──► Fastify API (cookie or Bearer, per route×scope matrix)
  └─ /mcp    ──► Fastify API (Bearer-only, stateless Streamable HTTP)
                                                   │
                                                   ▼
Fastify API (apps/api/src/server.ts)
  ├─ applyOriginCheck (cookie CSRF untouched; new Bearer exemption excludes /auth/*
  │                    and skips Sec-Fetch-Site when Origin is absent; validates Origin + Host)
  ├─ global IP rate limit (bypassed in dev mode) + per-token limiter on /mcp
  ├─ auth seam (apps/api/src/plugins/auth-required.ts) — DEFAULT-DENY FOR TOKENS
  │    ├─ session cookie (Better Auth) ──► authMethod: 'session' (full access + fresh checks)
  │    └─ Bearer yt_pat_... (SHA-256)  ──► authMethod: 'token'   (denied unless route opts in
  │                                        with explicit required scope(s))
  ├─ REST routes (complete matrix in §3.7)
  └─ /mcp (SDK v2: @modelcontextprotocol/server only; default legacy: 'stateless';
           direct handler.fetch() + parsedBody, no reply.hijack(); 18 annotated tools + 3 prompts)
          │
          ▼
Shared Domain Services (apps/api/src/services/)
  task-service · task-retention-service (+ trashTaskForOwner) · project-service
  section-service · label-service · search-service (extracted, scope-aware SQL)
  calendar-event-service · api-token-service
          │ Drizzle ORM (immediate transactions, WAL mode)
          ▼
SQLite database (existing tables + api_tokens + nullable user.timezone + user.mcpEnabled)
```

---

## 3. Phase 1 — User Timezone, `user.mcpEnabled`, Personal Access Tokens, & Default-Deny Auth Seam

### 3.1 User Timezone Preference (`user.timezone`)

Today, the `user` table in `apps/api/src/db/schema.ts` has no timezone column. Browser requests send `?tz=...`, whereas MCP clients rarely know the user's IANA zone. Per [ARCHITECTURE.md](../ARCHITECTURE.md), falling back to UTC silently returns the wrong "today" / "upcoming" rows for users east of Greenwich.

- **Schema (`apps/api/src/db/schema.ts` & `apps/api/src/db/client.ts`):**
  - Add nullable `timezone: text('timezone')` to `users` in `schema.ts`.
  - Mirror `timezone TEXT` in **both** `SQLITE_BOOTSTRAP_SQL` (`CREATE TABLE IF NOT EXISTS user ...`) **and** the `ALTER TABLE user ADD COLUMN timezone TEXT` migration guard in `ensureSqliteSchema`. (Note: `schema-drift.test.ts` checks table names, FK `ON DELETE` actions, and column names on a fresh `:memory:` DB only; the dedicated upgrade test carries `ALTER` guards, defaults, and column types.)
- **API contract:**
  - Expose `timezone: string | null` on `PublicUser` (`apps/api/src/lib/public-user.ts`) and update `AppUser` (`apps/api/src/docs/schemas/user.ts:9-42`) and `UpdateProfile` (`user.ts:132`, `additionalProperties: false`) in place. (Better Auth `user.additionalFields` in `apps/api/src/lib/auth.ts:63-77` and optional fields on `User` in `user.ts:44-67` are only needed if `/auth/get-session` itself must carry them; `GET /me` already feeds `AuthStateService`.)
  - Accept optional `timezone: string` (not `null` — see clear-vs-reseed rule below) in `PATCH /me` (`apps/api/src/routes/me.ts`). Note that Luxon's `resolveTimezone()` (`apps/api/src/lib/timezone.ts:9`) accepts fixed offsets (`+05:30`) and `'local'`, and `Intl.DateTimeFormat` alone also accepts `+05:30`. Use `Intl.supportedValuesOf('timeZone')` in an `isIanaTimezone()` helper (verified on Node `26.12.1`: accepts aliases like `Asia/Calcutta` while rejecting `+05:30` and `'local'`) and explicitly return `400` on invalid input:
    ```ts
    if (body.timezone !== undefined) {
      const resolved = resolveIanaTimezone(body.timezone);
      if (resolved === null) {
        return sendBadRequest(reply, 'timezone must be a valid IANA timezone identifier');
      }
      nextTimezone = resolved;
    }
    ```
- **Precedence vs. browser `?tz=`:**
  - Browser cookie requests continue sending the live browser `?tz=` (via `apps/frontend/src/app/shared/utils/timezone.ts`) so travellers see tasks relative to where they physically are right now. `auth-bridge.ts:423-426` login `scanDueNotifications(userId)` intentionally stays date-only without a zone.
  - `user.timezone` is the server-side default for **MCP and Bearer-token REST calls that omit `tz`** (update `routes/tasks.ts` and `routes/calendar.ts:299-302` to read `user.timezone` when `authMethod === 'token'` and `?tz=` is absent; `routes/notifications.ts` stays session-only). **Fail closed consistently:** if both `?tz=` and `user.timezone` are absent on a date-sensitive token-REST call (`GET /tasks` with `view`/`overdue`/`completedSince`, or `GET /calendar/events`), return `400` asking the caller to pass `tz` or set their timezone in Settings — never fall through to UTC.
- **Seeding existing and CLI-created (`LOCAL_ACCOUNTS`) users (no clear-vs-reseed bug):**
  - `null` unambiguously means *"never set yet"* — Settings does **not** offer clearing back to `null` (it shows the current IANA zone selector plus a **"Use browser timezone"** button).
  - Seed during onboarding completion **and** opportunistically once on authenticated app boot when `user.timezone === null` and `tryGetUserTimezone()` passes `isIanaTimezone()` (never overwrites a user-chosen value).
- **Strict MCP resolution helper (`resolveMcpTimezone`):**
  1. Explicit `tz` tool argument → validate with `isIanaTimezone()`; if invalid, fail with an actionable validation error.
  2. Stored `user.timezone` → validate with `isIanaTimezone()`; if null/invalid, fail with an actionable error telling the user to pass `tz` or set their timezone in Settings.
  3. **Guarantee:** Every date-sensitive service call in MCP receives a verified non-null IANA zone so `todayInTimezone()` and `startOfDayInUtc()` never hit their UTC fallback.

### 3.1b Per-User MCP Opt-In (`user.mcpEnabled`)

MCP is **default off** for every account and enabled through the in-app **Connect an AI assistant** wizard (no `.env` edit or container restart needed):

- **Schema (`apps/api/src/db/schema.ts` & `apps/api/src/db/client.ts`):**
  - Add `mcpEnabled: integer('mcpEnabled', { mode: 'boolean' }).notNull().default(false)` to `users`.
  - Mirror `mcpEnabled INTEGER NOT NULL DEFAULT 0` in **both** `SQLITE_BOOTSTRAP_SQL` **and** the `ALTER TABLE user ADD COLUMN mcpEnabled INTEGER NOT NULL DEFAULT 0` guard in `ensureSqliteSchema`.
- **API contract:**
  - Expose `mcpEnabled: boolean` on `PublicUser` (`apps/api/src/lib/public-user.ts`) and update `AppUser` / `UpdateProfile` in place (`apps/api/src/docs/schemas/user.ts`).
  - Expose instance-level availability on `GET /config` under the **distinct name `mcpAvailable: boolean`** (parsed strictly from `MCP_ENABLED` — see §4.3), and add `mcpAvailable: { type: 'boolean' }` to `routes/config.ts`'s closed `properties` map (`routes/config.ts:14-26`) so Fastify doesn't silently strip it.
  - Accept optional `mcpEnabled: boolean` in `PATCH /me` (session-only). Turning `mcpEnabled` to `true` is rejected with `403` if the instance-level kill switch `MCP_ENABLED=false` is set by an operator.
- **Enforcement:**
  - Every `POST /mcp` request checks `user.mcpEnabled === true` after verifying the Bearer PAT; if `false`, reject with `403` (`"MCP access is disabled for this account. Enable it in Settings → Integrations."`).
  - Turning `mcpEnabled` off immediately stops `/mcp` access without forcing the user to revoke REST-only PATs (the wizard/Settings UI also offers one-click token revocation when disabling).
- **Why instance `MCP_ENABLED` defaults to `true` while `user.mcpEnabled` defaults to `false`:**
  - A browser wizard cannot rewrite server env vars or restart Docker containers. Defaulting `user.mcpEnabled = false` keeps MCP **off by default for every user**, while keeping `MCP_ENABLED=true` at the server lets the wizard turn it on instantly. Admins who want to forbid MCP server-wide can still set `MCP_ENABLED=false`.

### 3.2 `api_tokens` Schema

Add `apiTokens` in `apps/api/src/db/schema.ts` and mirror it in `SQLITE_BOOTSTRAP_SQL` / `ensureSqliteSchema` in `apps/api/src/db/client.ts`:

```sql
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  scopes TEXT NOT NULL,
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_api_tokens_token_hash
  ON api_tokens(token_hash);

CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id
  ON api_tokens(user_id);

CREATE INDEX IF NOT EXISTS idx_api_tokens_expires_at
  ON api_tokens(expires_at);
```

Notes:
- **Timestamps:** ISO-8601 text via `nowIsoTimestamp()` / `toIsoTimestamp()` (`apps/api/src/lib/timestamps.ts`), matching domain tables.
- **Hash, not encryption:** Unlike ICS feed URLs (`apps/api/src/lib/calendar-encryption.ts`), API tokens are one-way credentials. Store only the SHA-256 hex digest of the full token.
- **`scopes`:** JSON array of validated scope strings.
- **Default expiry:** **90 days** default in the UI dropdown (`30 days`, `90 days`, `1 year`, `Never` as explicit opt-in).
- **Active token cap:** Limit non-revoked, non-expired tokens per user (e.g., `20`).
- **Account deletion & password lifecycle:**
  - Add explicit `tx.delete(apiTokens).where(eq(apiTokens.userId, userId)).run()` inside `deleteAccountForUser()` (`apps/api/src/services/user-service.ts`) before deleting `users`, matching existing transaction ordering.
  - Also delete from `api_tokens` in `cleanupUnverifiedAccounts()` (`apps/api/src/lib/email-cleanup.ts`) defensively.
  - **Revoke all active PATs on password change or reset (email AND local modes):**
    - Email mode: call `revokeAllApiTokensForUser(userId)` inside `onPasswordReset` (`apps/api/src/lib/auth.ts:123-139`) and after `setPasswordForUser()` (`POST /me/password/set`).
    - Both modes (including `LOCAL_ACCOUNTS=true`, where `onPasswordReset` is omitted): in `apps/api/src/plugins/auth-bridge.ts:383-451`, capture `activeUserId = existingSession.user.id` alongside `activeSessionCreatedAt`, and call `revokeAllApiTokensForUser(activeUserId)` when `isChangePassword && response.status === 200` before `reply.send(text)`.

### 3.3 Token Format & Crypto Helper

Create `apps/api/src/lib/api-token.ts`:
- **Format:** `yt_pat_<base64url(32 random bytes)>` (256 bits of entropy; distinctive prefix for UI recognition and secret scanners).
- **`tokenPrefix`:** First 16 characters stored in plaintext so users can identify active tokens in Settings.
- **Hashing:** `createHash('sha256').update(rawToken, 'utf8').digest('hex')`, looked up via the `idx_api_tokens_token_hash` unique index. (No redundant `timingSafeEqual` ceremony after an indexed SHA-256 lookup.)
- **Logging:** Never log raw tokens, cookies, or full `Authorization` headers. `apps/api/src/server.ts:62` currently uses `Fastify({ logger: true, ... })` with no redaction — configure `logger: { redact: ['req.headers.authorization', 'req.headers.cookie'] }`.
- **Secret scanning:** Test files are already allowlisted in `.gitleaks.toml`. If adding a custom gitleaks rule for `yt_pat_[A-Za-z0-9_-]{32,}`, allowlist fake example tokens in `docs/`, `.env.example`, and help content.

### 3.4 Scopes & Presets

| Scope | Grants |
| :--- | :--- |
| `tasks:read` | List/get tasks (paginated, **not** `?export=true`), overview tasks section, search (tasks section only) |
| `tasks:write` | Create, update, complete, reopen, batch-update, trash (soft-delete), restore tasks |
| `projects:read` | List/get projects & sections, overview projects section, search (projects section only) |
| `projects:write` | Create/update/reorder/complete/reopen/archive/unarchive projects; create/update/reorder sections |
| `labels:read` | List labels, overview labels section, search (labels section only) |
| `labels:write` | Create/update labels |
| `calendar:read` | List read-only calendar events in a bounded date window (never source URLs or hosts) |

UI presets:
- **Read only:** `tasks:read`, `projects:read`, `labels:read`, `calendar:read`
- **Read & write (default for MCP):** all seven scopes above
- **Custom** (collapsible checkboxes)

Never assignable to any PAT: account/profile/email endpoints, password flows, token management, notifications, bulk exports, retention purges, CSV import, calendar sources, label merge, or any permanent delete.

### 3.5 `api-token-service.ts`

Create `apps/api/src/services/api-token-service.ts`:
- `createApiTokenForOwner(ownerId, { name, scopes, expiresInDays })` — validates name (non-empty, bounded length), scopes (non-empty subset of allowlist), expiry (`30 | 90 | 365 | null`: **`undefined` defaults to `90` days; explicit `null` means never expires**), enforces active cap in an immediate transaction, returns `{ token: ApiTokenSummary, secret: string }` once.
- `listApiTokensForOwner(ownerId)` — metadata only, never `tokenHash`.
- `revokeApiTokenForOwner(ownerId, tokenId)` — soft-revokes via `revokedAt`; returns `false` (`404`) when missing or owned by another user.
- `revokeAllApiTokensForUser(userId)` — stamps `revokedAt` on all active tokens (used on password change/reset).
- `verifyApiToken(rawToken)` — validates prefix, hashes, queries by `token_hash`, rejects revoked or expired tokens, returns `{ tokenId, userId, scopes }`.
- `touchApiTokenLastUsed(tokenId)` — debounced write: updates `last_used_at` only when null or older than 5 minutes.

### 3.6 Default-Deny Dual-Auth Seam (`apps/api/src/plugins/auth-required.ts`)

Augment `FastifyRequest`:
- `userId?: string`
- `sessionCreatedAt?: Date`
- `authMethod?: 'session' | 'token'`
- `tokenId?: string`
- `tokenScopes?: ReadonlySet<string>`

**Key invariant — default-deny for tokens:**
A route authenticated by `requireAuthenticatedUser` is **session-only by default**. A Bearer PAT is rejected with `403` **unless** the route explicitly opts in with `allowTokenScopes(...)`.

Implementation:
- `requireAuthenticatedUser`:
  1. If `Authorization` starts with `Bearer `:
     - Verify via `verifyApiToken`. On invalid/revoked/expired token, return `401` with `WWW-Authenticate: Bearer realm="yotara"`. **Never fall back to cookies when an explicit `Bearer` header is invalid.**
     - Set `authMethod = 'token'`, `userId`, `tokenId`, `tokenScopes`, call `touchApiTokenLastUsed(tokenId)`.
  2. Otherwise run existing Better Auth cookie check + `revokeSessionIfPastCap`, setting `authMethod = 'session'`.
- `createRouteAuthGuard(policy)` (or Fastify route `config.tokenScopes` inspected by a `preHandler` immediately after `requireAuthenticatedUser`):
  - `'session-only'` (the **default** when omitted): rejects `authMethod === 'token'` with `403` (`"This action requires an interactive session."`).
  - `{ scopes: ApiTokenScope[]; mode?: 'all' | 'any' }`: allows sessions unconditionally; for tokens, checks `all` (default) or `any` required scope(s), returning `403` with `WWW-Authenticate: Bearer error="insufficient_scope"` when lacking scope.
- **Explicit `preHandler` ordering for fresh-session routes (e.g., `DELETE /me`, `/me/tokens` mutations):**
  ```ts
  preHandler: [requireSessionOnly, requireFreshSession, rateLimit]
  ```
  Running `requireSessionOnly` **before** `requireFreshSession` guarantees PATs receive **`403`** (not `401` from unset `request.sessionCreatedAt`, which `auth-required.ts:38` currently returns).
- **Contract test:** Mirror `openapi.test.ts`'s `onRoute` introspection in a new auth-policy test verifying every non-public route declares an explicit policy and no route accidentally inherits token access without scopes.

### 3.7 Complete Route × Scope Matrix

Every registered route in `apps/api/src/routes/` (plus new `/me/tokens` and `/mcp` routes):

#### Public / Non-App / Auth Bridge Routes

| Route | Auth Policy | Notes |
| :--- | :--- | :--- |
| `GET /` | Public | Metadata |
| `GET /health` | Public | Health check |
| `GET /config` | Public | Adds `mcpAvailable: boolean` (closed schema map updated in `routes/config.ts:14-26`) |
| `GET /dev/reset-link` | Public (local dev only) | Registered only when `isLocalDevMode()`; requires `?email` + loopback IP |
| `/auth/*` | Better Auth bridge | **Never** exempt from `applyOriginCheck` |
| `/docs`, `/docs/*` | LAN/localhost nginx gate | Swagger UI + OpenAPI JSON |

#### Account & Tokens (`routes/me.ts`, new `routes/api-tokens.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET /me` | **No** | Session-only | Discloses email address and profile |
| `GET /me/counts` | **No** | Session-only | Account metadata |
| `PATCH /me` | **No** | Session-only | Profile, preferences, avatar, `timezone`, `mcpEnabled` |
| `POST /me/password/set` | **No** | Session-only | Credential change |
| `DELETE /me` | **No** | Session-only → `requireFreshSession` → `deleteAccountRateLimit` | Permanent account deletion (`403` for PAT) |
| `GET /me/tokens` | **No** | Session-only | List PAT metadata |
| `POST /me/tokens` | **No** | Session-only → `requireFreshSession` | Mint PAT; returns secret once |
| `DELETE /me/tokens/:id` | **No** | Session-only → `requireFreshSession` | Revoke PAT |

#### Tasks & Search (`routes/tasks.ts`, `routes/search.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `POST /tasks/retention/cleanup` | **No** | Session-only | Permanently purges expired Trash/archived rows |
| `GET /tasks` | **Yes** *(except `export=true`)* | `tasks:read` | Reject `export=true` with `403` for tokens **before** `routes/tasks.ts:301-306` overrides `pageSize = 10000` / `includeSubtasks = true`; cap token `pageSize` to `100` (sessions keep `3000`). Defaults `tz` to `user.timezone` when omitted on token calls |
| `GET /tasks/:id` | **Yes** | `tasks:read` | Single task + subtask counts |
| `POST /tasks/import` | **No** | Session-only | Bulk import mutation (custom `bodyLimit`) |
| `POST /tasks/:id/trash` *(new)* | **Yes** | `tasks:write` | Soft-deletes task + subtasks + incomplete recurrence instances into 30-day Trash via `trashTaskForOwner` |
| `POST /tasks/:id/restore` | **Yes** | `tasks:write` | Restores soft-deleted task from 30-day Trash |
| `POST /tasks` | **Yes** | `tasks:write` | Rejects `baseTaskId`; validates owned **`labels`** (`maxItems: 50` in `docs/schemas/tasks.ts:79-83`, no silent drop for tokens) |
| `DELETE /tasks/completed` | **No** | Session-only | Permanent bulk deletion |
| `PATCH /tasks` | **Yes** | `tasks:write` | Atomic batch update (`taskIds` `maxItems: 100` is already global in `docs/schemas/tasks.ts:196-211`) |
| `PATCH /tasks/:id` | **Yes** | `tasks:write` | Single task update (`simpleMode` invariant enforced; validates owned `labels` for tokens) |
| `DELETE /tasks/:id` | **No** | Session-only | Permanent hard delete (cascades subtasks/instances) |
| `GET /tasks/search` | **Yes** | **Any** of `tasks:read`, `projects:read`, `labels:read` | SQL-level section filtering (§4.1); tokens never score/match unauthorized tables |

#### Projects (`routes/projects.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET /projects` | **Yes** | `projects:read` | List projects with lifecycle status filter |
| `PATCH /projects/reorder` | **Yes** | `projects:write` | Reversible manual order |
| `POST /projects` | **Yes** | `projects:write` | Create project or ongoing area |
| `GET /projects/:id` | **Yes** | `projects:read` | Single project |
| `PATCH /projects/:id` | **Yes** | `projects:write` | Edit project metadata |
| `POST /projects/:id/complete` | **Yes** | `projects:write` | Reversible (`reopen` reverses) |
| `POST /projects/:id/reopen` | **Yes** | `projects:write` | Reversible |
| `POST /projects/:id/archive` | **Yes** | `projects:write` | Reversible (`unarchive` reverses) |
| `POST /projects/:id/unarchive` | **Yes** | `projects:write` | Reversible |
| `DELETE /projects/:id` | **No** | Session-only | Accepts `?keepTasks`; retires or deletes project (out of scope for PATs in v1) |
| `GET /projects/:id/tasks` | **Yes** | **Both** `projects:read` **and** `tasks:read` | Exposes project membership and tasks |

#### Sections (`routes/sections.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET /projects/:projectId/sections` | **Yes** | `projects:read` | Ordered sections |
| `POST /projects/:projectId/sections` | **Yes** | `projects:write` | Create section |
| `PATCH /sections/reorder` | **Yes** | `projects:write` | Reversible manual order |
| `PATCH /sections/:id` | **Yes** | `projects:write` | Rename/move section |
| `DELETE /sections/:id` | **No** | Session-only | All `DELETE` routes stay session-only in v1 |

#### Labels (`routes/labels.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET /labels` | **Yes** | `labels:read` | List labels with counts |
| `POST /labels` | **Yes** | `labels:write` | Create label |
| `PATCH /labels/:id` | **Yes** | `labels:write` | Edit label |
| `POST /labels/:id/merge` | **No** | Session-only | Deletes source label irreversibly |
| `DELETE /labels/:id` | **No** | Session-only | Permanent deletion |

#### Calendar (`routes/calendar.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET /calendar/sources` | **No** | Session-only | Avoids disclosing feed hostnames to tokens |
| `POST /calendar/sources` | **No** | Session-only | Stores encrypted feed URL |
| `PATCH /calendar/sources/:id` | **No** | Session-only | Modifies feed configuration |
| `DELETE /calendar/sources/:id` | **No** | Session-only | Removes feed and cached events |
| `POST /calendar/sources/:id/refresh` | **No** | Session-only | Triggers outbound HTTP fetch |
| `GET /calendar/events` | **Yes** | `calendar:read` | Read-only events in bounded date range (defaults `tz` to `user.timezone` on token calls) |

#### Notifications (`routes/notifications.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET /notifications` | **No** | Session-only | No notification scope in v1 |
| `GET /notifications/unread-count` | **No** | Session-only | No notification scope in v1 |
| `POST /notifications/scan` | **No** | Session-only | Writes notification rows |
| `GET /notifications/next-due` | **No** | Session-only | Browser scheduler helper |
| `PATCH /notifications/read-all` | **No** | Session-only | No notification scope in v1 |
| `PATCH /notifications/:id/read` | **No** | Session-only | No notification scope in v1 |
| `DELETE /notifications/read` | **No** | Session-only | Deletes notification rows |

#### MCP (`routes/mcp.ts`)

| Route | Token Allowed? | Required Scope / Guard | Notes |
| :--- | :--- | :--- | :--- |
| `POST /mcp` | **Yes (Bearer-only)** | Valid PAT (`authMethod === 'token'`) + `user.mcpEnabled === true` + instance `MCP_ENABLED !== false`; cookies rejected (`401`); per-tool/prompt scope enforced | Stateless Streamable HTTP |
| `GET /mcp`, `DELETE /mcp` | — | Returns `405 Method Not Allowed` | Pure stateless mode |

### 3.8 CSRF & Origin Check (`apps/api/src/plugins/origin-check.ts`)

`origin-check.ts:63-100` currently has **no** Bearer exemption, runs as a root `onRequest` hook (so it already covers `/auth/*`, per `server.ts:72-76`) **before** token verification, and defaults `requireOrigin` to `process.env['NODE_ENV'] !== 'test'` (`origin-check.ts:65`). Add a strictly scoped exemption:
- **`/auth/*`:** **No exemption added** — remains protected by `applyOriginCheck` regardless of headers.
- **Unauthenticated / Bearer `POST /mcp` with no `Origin` and no `Referer`:** Path-scoped pass-through (also skipping the `Sec-Fetch-Site: cross-site` branch at lines `84-87` when `Origin` is absent) so MCP clients receive `401` + `WWW-Authenticate: Bearer` instead of a misleading `403` CSRF error.
- **Non-`/auth/*` API routes carrying `Authorization: Bearer ...` with no `Origin` and no `Referer`:** Skip the `Sec-Fetch-Site: cross-site` branch (`84-87`) and missing-origin rejection (`95-97`), passing through to `requireAuthenticatedUser` (which rejects invalid tokens with `401` and never falls back to cookies; browsers never auto-attach `Authorization`).
- **Any request carrying an `Origin` header (including `/mcp` and Bearer requests):** Still validate `Origin` against `getAllowedRequestOrigins()` (DNS-rebinding defense).
- **`Host` header validation on `/mcp`:** In addition to `Origin`, validate `Host` with `validateHostHeader(request.headers.host, allowedHosts)` imported directly from `@modelcontextprotocol/server` (see §4.2) because `createMcpHandler` validates neither `Host` nor `Origin` by itself. Derive `allowedHosts` from:
  1. Hostnames extracted from `getAllowedRequestOrigins()` (`TRUSTED_ORIGINS`, `CORS_ORIGIN`, `FRONTEND_BASE_URL`, `APP_BASE_URL`),
  2. Loopback names (`localhost`, `127.0.0.1`, `[::1]`), and
  3. Any extra comma-separated hostnames in optional `MCP_ALLOWED_HOSTS` (for LAN IPs or alternate reverse-proxy hostnames — safer than allowlisting all private IP ranges by default).
- **Cookie-authenticated requests:** Behavior remains **completely unchanged**.

### 3.9 CORS & Rate Limiting

- **CORS (`apps/api/src/plugins/cors.ts`):**
  - Keep explicit origin allowlist (never `*` with credentials).
  - Add `allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'MCP-Protocol-Version', 'Mcp-Method', 'Mcp-Name']` (including `'Accept'` defensively in case a browser preflight triggered by `Authorization` lists it in `Access-Control-Request-Headers`; `2026-07-28` requires `Mcp-Method` and `Mcp-Name` matching the JSON-RPC body, confirmed in PR 0) and `exposedHeaders: ['WWW-Authenticate']`. (No `Mcp-Session-Id` or `Last-Event-ID` — vestigial in stateless mode.)
- **Rate limiting (`apps/api/src/plugins/user-rate-limit.ts`):**
  - Keep the global IP limiter in `server.ts` (note: bypassed in dev mode via `server.ts:88` / `lib/dev-mode.ts:160-162`, which `/mcp` inherits).
  - Add a **`createTokenRateLimit`** helper keyed on `request.tokenId` (falling back to `request.userId`) for `/mcp` (e.g., `MCP_RATE_LIMIT_MAX=120` per minute, configurable). Do **not** assume `createUserRateLimit` is per-token — it keys solely on `request.userId` (`user-rate-limit.ts:13-40`).

### 3.10 Token Management Routes & OpenAPI

Add `apps/api/src/routes/api-tokens.ts` (all `requireAuthenticatedUser` → `requireSessionOnly`; mutations add `requireFreshSession` before handler):
- `GET /me/tokens` — list caller's tokens (metadata only).
- `POST /me/tokens` — create token; returns `201 { token, secret }` (secret shown **once**).
- `DELETE /me/tokens/:id` — revoke token (`200 { ok: true }` or `404`).

OpenAPI updates:
- `apps/api/src/docs/openapi.ts`: add `bearerAuth` (`{ type: 'http', scheme: 'bearer', bearerFormat: 'yt_pat_...' }`) under `components.securitySchemes`.
- `apps/api/src/docs/schemas/user.ts`: update `AppUser` (`:9-42`) and `UpdateProfile` (`:132`, `additionalProperties: false` — note there is no `UpdateProfileDto` schema) in place for `timezone` and `mcpEnabled`. Leave `User` (`:44-67`) untouched unless Better Auth `/auth/get-session` responses also include those fields.
- `apps/api/src/docs/schemas/index.ts`: **append** brand-new API token schemas at the end of `sharedSchemas` so existing `def-N` indices for untouched schemas do not churn.
- `apps/api/src/docs/schemas/common.ts`: add `authSessionOrBearerSecurity` for dual-auth routes.
- `apps/api/src/docs/openapi.test.ts:97`: update the existing assertion (`assert.deepEqual(spec.paths['/tasks'].get.security, [{ cookieAuth: [] }])`) to reflect `[{ cookieAuth: [] }, { bearerAuth: [] }]`.

### 3.11 Frontend Settings UI (`apps/frontend`)

- Shared types & client plumbing (all four places are required for fields to reach the UI):
  - `packages/shared/src/domain.ts`: `ApiTokenScope`, `ApiTokenSummary`, `CreateApiTokenDto`, `CreateApiTokenResponse`.
  - `packages/shared/src/auth.ts`: `ProfileResponse.user` (`:87-102`) for `timezone` / `mcpEnabled`, `ClientConfig` (`:112-119`) for `mcpAvailable`, and `AuthService.updateProfile` (`:189-201`) payload type.
  - `apps/frontend/src/app/core/services/auth-state.service.ts:310-327`: explicit payload allowlist in `AuthStateService.updateProfile`.
- New service `apps/frontend/src/app/core/services/api-token.service.ts` wrapping `/me/tokens`.
- New component `apps/frontend/src/app/features/personal/components/settings-integrations-section/` mounted inside `settings-page.component.ts` (`#integrations` — net-new anchor; fragment scrolling at `:978-990` works on the child component host):
  - Timezone selector (synced via `PATCH /me`) + **"Use browser timezone"** button (no clear-to-null option).
  - **MCP Enable & Setup Wizard** (default off — matches Yotara's guided setup style like `CalendarSourceFormComponent`):
    1. **Enable MCP:** Short summary of what connected AI clients can/cannot access (scoped, no permanent deletes, calendar read-only, revocable anytime) and toggle/button calling `PATCH /me { mcpEnabled: true }`. (Disabled with an admin notice if `GET /config` reports `mcpAvailable: false`.)
    2. **Create token:** Name, scope preset (`Read only` / `Read & write` / `Custom`), expiry (default `90 days`, options `30 days`, `90 days`, `1 year`, `Never`), one-time secret reveal card with **Copy** button and warning. **Net-new fresh-session `403` UX:** pass `X-Skip-Error: true` so `error.interceptor.ts:17-62` does not show a duplicate generic toast, and render an inline prompt to sign in again (matching `startup-wizard.component.ts:827`).
    3. **Connect your client:** Derives the canonical `/mcp` URL from `environment.apiBaseUrl` (`apps/frontend/src/environments/environment.ts` and `environment.test.ts` → `http://localhost:3000/mcp`; `environment.prod.ts` `apiBaseUrl: '/api'` → `${window.location.origin}/mcp` behind nginx). Never use `window.location.origin` blindly in dev (`:4200` is not the API) and do not advertise `/api/mcp`. Shows copy-paste HTTP MCP config JSON (pre-filled while the one-time token is still revealed), warning never to paste tokens into chat prompts, and a plain-HTTP warning off `https://` / `localhost`.
  - **When already enabled:** Shows enabled status, **Disable MCP** action (`PATCH /me { mcpEnabled: false }`, with optional button to revoke tokens), **Add another token** trigger launching steps 2–3, and the copy-paste `/mcp` snippet.
  - **API Tokens** list (always accessible for REST scripts too): name, prefix, scope badge, created/expires/last-used dates, status, **Revoke** button with confirmation.

---

## 4. Phase 2 — Stateless Streamable HTTP MCP Server (`/mcp`)

### 4.1 Pre-Refactors Before PR 4

1. **Scope-aware search extraction (`apps/api/src/services/search-service.ts`):**
   Extract inline SQL search from `apps/api/src/routes/search.ts` with explicit section authorization:
   ```ts
   export interface SearchAllowedSections {
     tasks: boolean;
     projects: boolean;
     labels: boolean;
   }

   export function searchForOwner(
     ownerId: string,
     params: { q: string; page?: number; pageSize?: number; completed?: 'true' | 'false' | 'all' },
     allowed: SearchAllowedSections,
   ): SearchResponse
   ```
   - When `allowed.projects === false`: skip the `projects` query (return `[]`), **omit** `LEFT JOIN projects` and `p.name`/`p.description` from `WHERE`, `score`, and `matchReasons`, and set `project: null` on task hits. (A `tasks:read`-only token cannot probe project names via scores or match reasons!)
   - When `allowed.labels === false`: skip the `labels` query (return `[]`), **omit** `LEFT JOIN labels` / `l.name` from `WHERE`, `score`, and `matchReasons`, and omit `task.labels` IDs (`[]`) on task hits.
   - Keep the existing **deferred** read-only transaction from `routes/search.ts:310` — in WAL mode on a single synchronous SQLite connection, a deferred read transaction provides a consistent snapshot without taking an unnecessary write lock that would block concurrent writers.
   - REST `GET /tasks/search` passes `allowed` derived from `authMethod` / `tokenScopes` (`{ tasks: true, projects: true, labels: true }` for sessions).

2. **Single-task soft-delete service (`trashTaskForOwner` in `apps/api/src/services/task-retention-service.ts`):**
   `UpdateTaskDto` has no `deletedAt` or `archived` field, and `DELETE /tasks/:id` is a hard delete cascading subtasks and recurrence instances (`task-retention-service.ts:137-165`). Add a dedicated service for reversible single-task Trash:
   ```ts
   export function trashTaskForOwner(ownerId: string, taskId: string): { trashed: number } | null
   ```
   - Runs in an immediate transaction (`BEGIN IMMEDIATE`).
   - Returns `null` (`404`) if missing, unowned, or already trashed (`deletedAt IS NOT NULL`).
   - **Shared collision-free deletion stamp (`nextUniqueDeletionStamp(tx, ownerId)`):** Inside the immediate transaction, start at `nowIsoTimestamp()` and advance by `+1 ms` while any row in `tasks` (`userId = ownerId`) has that `deleted_at` or any row in `projects` (`ownerId = ownerId`) has that `retired_at`. Also move `nowIsoTimestamp()` **inside** `deleteProjectForOwner`'s immediate transaction (`apps/api/src/services/project-service.ts:438-441`) and use the same helper there so sequential same-ms or multi-process retirements never collide with `restoreTaskForOwner`'s same-timestamp grouping (`task-retention-service.ts:229-245`).
   - **Subtask & recurrence-instance cascade:** Stamp that same `deletedAt` on:
     1. the target task,
     2. its non-deleted direct subtasks (`parentId = taskId AND deletedAt IS NULL`),
     3. any non-deleted, incomplete materialized recurrence instances (`baseTaskId = taskId AND completed = false AND deletedAt IS NULL`) — matching `deleteTaskForOwner`'s intent while preserving already-completed historical instances in Archive, and
     4. any non-deleted subtasks belonging to those matched recurrence instances (`parentId IN (instanceIds) AND deletedAt IS NULL`), so no active orphan subtasks remain under a trashed instance (Yotara enforces one level of subtasks).
     *(Trashing a subtask or single instance individually leaves its parent/template untouched.)*
   - **Notification cleanup:** Call `clearDueNotificationsForTask(client, ownerId, [taskId, ...childIds])` so trashed tasks stop firing due/overdue reminders.
   - **Archive distinction:** Yotara's `/archive` page (`archive-page.component.ts`) is the **Completed** view — `archivedAt` is derived solely from `completed: true` (`task-write-service.ts`). Do **not** add a fake `archive_task` tool setting `status: 'archived'` with `archivedAt = null`. Use `complete_task` / `reopen_task` (and optional `permanentArchive` on `update_task`).
   - **REST exposure:** Also wire `POST /tasks/:id/trash` in `apps/api/src/routes/tasks.ts` (allowed for sessions and `tasks:write` tokens) so REST automations match MCP soft-delete semantics and the UI can adopt single-task Trash cleanly later.

3. **Explicit label ownership validation helper for token/MCP writes:**
   `syncTaskLabels` (`apps/api/src/services/label-service.ts:349`) silently drops unowned or nonexistent label IDs. Add a strict pre-check helper (`assertOwnedLabelIds` or returning `droppedLabelIds`) used by `create_task` / `update_task` (and PAT callers of `POST /tasks` / `PATCH /tasks/:id`) so bad IDs fail loudly instead of silently vanishing.

### 4.2 SDK Choice, Protocol Era, & PR 0 Spike Findings (Completed 2026-12-29)

- **Why we ran PR 0:** We ran a throwaway spike (`spike/mcp-sdk-v2`, deleted after recording findings) before building PR 1–4 to de-risk mounting MCP TypeScript SDK v2 inside Yotara's Fastify 5 + TypeScript 6 + `zod` + `pnpm` workspace stack — specifically checking whether `toNodeHandler` + `reply.hijack()`, the 3-package SDK layout, `tsconfig.json`, and `2025-*` / `2026-07-28` negotiation actually worked together without surprises.
- **Decision (verified in PR 0 spike):** Install **only `@modelcontextprotocol/server`** (tested at `2.6.0`) and `zod` (matching the root `pnpm.overrides` constraint for `zod@^4.0.0`, latest tested `4.6.7`) in `apps/api/package.json`.
  - **Why we dropped `@modelcontextprotocol/fastify` (`2.0.1`):** It is a thin wrapper over `validateHostHeader`, `validateOriginHeader`, and `localhostAllowedHostnames`, all of which `@modelcontextprotocol/server` already exports directly — keeping it added a dependency for no capability gain.
  - **Why we dropped `@modelcontextprotocol/node` (`2.1.3`) and `reply.hijack()`:** It pulls in `hono` and `@hono/node-server` transitively (inflating Yotara's lean Docker image for no reason), and its `toNodeHandler` + `reply.hijack()` pattern **skips Fastify's `onSend` hook**, silently stripping `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Content-Security-Policy` headers (confirmed by spike test).
- **Protocol era & RFC 9728 boundary:** Keep v2's **default `legacy: 'stateless'` posture** (do **not** set `legacy: 'reject'`) and **default `responseMode: 'auto'`** (setting `responseMode: 'json'` logs a boot warning and is ignored on the `2025` legacy leg anyway). Both `2026-07-28` and `2025-06-18` / `2025-11-25` passed in PR 0 (`GET`/`DELETE` → `405`). **Explicit boundary:** Phase 2 uses **static Bearer PAT headers** (`Authorization: Bearer yt_pat_...`) — it does **not** serve RFC 9728 Protected Resource Metadata (`resource_metadata` in `WWW-Authenticate`) or OAuth discovery; clients must be configured with the static header. Full RFC 9728 OAuth 2.1 discovery ships in Phase 3.
- **Fastify mounting inside `buildApp()` (verified pattern):**
  - Do **not** use `createMcpFastifyApp()` and do **not** use `reply.hijack()`.
  - Validate `Host` with `validateHostHeader(request.headers.host, allowedHosts)` imported directly from `@modelcontextprotocol/server`.
  - Call **`mcpHandler.fetch(webRequest, { authInfo, parsedBody: request.body })`** where `webRequest` is a **bodyless** `new Request(url, { method, headers })`, then copy status/headers/body onto Fastify `reply` and return `reply.send(...)`. This keeps every Fastify `onSend` security header and CORS header intact automatically.
  - Pass verified auth via `authInfo: { token, clientId: userId, scopes: [...tokenScopes] }`.
- **Wire & response-format quirks confirmed in PR 0:**
  - **`2025-*` legacy stateless leg still returns `Content-Type: text/event-stream`** (`event: message\ndata: {...}\n\n`), so `proxy_buffering off;` in `docker/nginx.conf` is **genuinely required** and `mcp.test.ts` must parse both SSE (`data: ` line) and JSON.
  - **`2026-07-28` returns `application/json`** in `responseMode: 'auto'` (when no mid-call notifications are emitted) and strictly requires **`Mcp-Method`** and **`Mcp-Name`** headers matching the JSON-RPC body (missing either returns `-32020` HTTP `400`).
- **`serverInfo`:** `{ name: 'yotara', version }` read from **root `package.json`** (copied into `/app/package.json` in all stages of `apps/api/Dockerfile`). Do **not** import `APP_VERSION` (`apps/frontend/src/app/core/constants/version.ts` is frontend-only and absent from the API Docker image) and do **not** read `apps/api/package.json` (stale at `0.1.0`).
- **TypeScript 6 result:** Both `pnpm --filter @yotara/api typecheck` (`tsc --noEmit`) and `pnpm --filter @yotara/api build` (`tsc -p tsconfig.build.json`) passed **with zero changes to `apps/api/tsconfig.json`** (no `"types": ["node"]` required).
- **pnpm / lockfile gotchas confirmed in PR 0:**
  1. `@modelcontextprotocol/server@2.6.0` brings `@opentelemetry/api@1.9.1`, which changes `better-auth@1.7.28`'s peer hash in `node_modules/.pnpm`. Running `pnpm --filter @yotara/api add` alone leaves `packages/shared/node_modules/better-auth` as a **dangling symlink** (`TS2307` in `packages/shared/src/auth.ts`). Always run a full workspace **`pnpm install`** in PR 4.
  2. Root `package.json` sets `"pnpm": { "overrides": { "zod@^4.0.0": ">=4.6.6" } }`. Adding `zod` via `pnpm add` wrote `^4.6.7` in `apps/api/package.json` while the override coerced the lockfile specifier to `>=4.6.6`, failing `--frozen-lockfile`. In PR 4, match the specifier to the override (or update the override) and verify `pnpm install --frozen-lockfile` passes.
- **Not verified in PR 0 (must verify in PR 4):** The throwaway branch was deleted after recording these findings, so §4.2 serves as a provisional findings record until PR 4 lands `mcp.test.ts`. Docker daemon was stopped and `nginx` / interactive CLI clients were not available locally, so live `docker compose` / `nginx` proxy routing (especially confirming `proxy_buffering off;` on the `2025-*` SSE leg) and an interactive Claude Code / Cursor session must be verified before merging PR 4.

### 4.3 Configuration & Feature Flag

Add to `apps/api/.env.example` and `docs/CONFIGURATION.md` (verify with `pnpm docs:check:env`):
- `MCP_ENABLED` — instance-level kill switch boolean (`true` / `false`). **Strict parsing at module load:** `undefined` or `''` defaults to `true`, `'true'` enables, `'false'` disables, and any other value (e.g., typo `'fasle'`) **fails fast at boot** — matching Yotara's fail-fast config style (`BETTER_AUTH_SECRET`, `LOCAL_ACCOUNT_DOMAIN`). Per-user **`user.mcpEnabled` defaults to `false`**, so MCP is **off by default for every account** until explicitly turned on in the wizard.
- `MCP_ALLOWED_HOSTS` — optional comma-separated extra hostnames (no ports; brackets for IPv6) added to `validateHostHeader`'s allowlist alongside `getAllowedRequestOrigins()` hostnames and loopback (for LAN IPs or alternate proxy hostnames).
- `MCP_RATE_LIMIT_MAX` — requests per window per token (default `120`).
- `MCP_RATE_LIMIT_WINDOW_MINUTES` — limiter window in minutes (default `1`).

Expose **`mcpAvailable: boolean`** in `GET /config` (`apps/api/src/routes/config.ts`, **including** adding it to the closed `properties` schema map at `:14-26`).

### 4.4 `docker/nginx.conf` (and Host-Mounted Compose Note)

Add a single canonical exact-match location block matching `/api/` rules (`location = /mcp` intentionally matches `/mcp` only — `/mcp/` is not aliased):

```nginx
location = /mcp {
  client_max_body_size 1m;
  proxy_pass http://api:3000/mcp;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_buffering off;
}
```

> **Deployment caveat (`docker-compose.hub.yml:53`):** The Hub compose file mounts host-specific `/opt/yotara/nginx-ssl.conf.template` over `/etc/nginx/templates/default.conf.template`, overriding `docker/nginx.conf` baked into the frontend image (`apps/frontend/Dockerfile:41`). PR 4's deploy notes must include adding the same `location = /mcp` block to that host template out-of-repo.

### 4.5 Scope UX & Idempotency Rules

- **Tool visibility & scope enforcement (Option B, revisitable):** Keep tools visible in `tools/list` and return an **MCP tool error (`isError: true`)** naming the missing scope (e.g., `"This token lacks required scope: tasks:write. Create a Read & write token in Settings → Integrations."`) so PAT-based clients pass a clear explanation back to the model without breaking the session. Revisit SDK v2's `scopeChallenge` (`403 insufficient_scope`) if client support improves or when Phase 3 OAuth 2.1 lands.
- **Idempotency on `create_*` tools:** Omitted in v1 (no `mcp_idempotency` table). Set `idempotentHint: false` accurately on `create_*` tools so clients know not to blindly retry. Revisit only if real-world HTTP retry duplicates occur.

### 4.6 MCP Tool Surface (18 Intent-Level Tools)

All tool schemas mirror REST constraints (e.g., `labelIds` max `10` matching `MAX_LABEL_FILTER_IDS` in `routes/tasks.ts`), enforce `resolveMcpTimezone` on every date-sensitive tool, return bounded JSON + concise summary, and set accurate MCP annotations.

#### Read Tools (`readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false`)

| Tool | Scope | Service Call | Key Behavior & Bounds |
| :--- | :--- | :--- | :--- |
| `get_overview` | **Any** of `tasks:read`, `projects:read`, `labels:read`, `calendar:read` | `listTasksForOwner`, `listProjectsForOwner`, `listLabelsForOwner`, `listCalendarEventsForOwner` | Single-call snapshot; includes **only** sections the token has scope for. Requires resolved `tz` whenever tasks or calendar events are included. |
| `list_tasks` | `tasks:read` | `listTasksForOwner` | Filters: `view` (`today`/`inbox`/`upcoming`), `overdue`, `completed`, `completedSince`, `hasDueDate`, `dueFrom`/`dueTo`, `projectId`, `labelIds` (**max 10**) + `labelMode` (`any`/`all`), `priority`, `parentId`, `includeSubtasks`, `deleted`, `unassigned`, `tz` (resolved), `page`, `pageSize` (**max 100**). |
| `get_task` | `tasks:read` | `getTaskForOwner` + `getSubtaskCountsForTask` | Single task + subtask counts + optional bounded subtasks. Returns not-found for missing/unowned tasks. |
| `search` | **Any** of `tasks:read`, `projects:read`, `labels:read` | `searchForOwner` (scope-aware SQL) | `completed` (`false`/`true`/`all`), `pageSize` **max 50**. Unauthorized tables omitted from SQL `WHERE`, scoring, and `matchReasons`. |
| `list_projects` | `projects:read` | `listProjectsForOwner` | Optional `status` filter (`PROJECT_LIST_STATUSES`). |
| `get_project_with_sections` | `projects:read` *(+ `tasks:read` if `includeTasks: true`)* | `getProjectForOwner` + `listSectionsForProject` + `listTasksForOwner` | Calls positional **`listTasksForOwner(ownerId, 1, pageSize, false, undefined, { projectId })`** (`task-query-service.ts:34-41`, **max 100**), **not** `listTasksForProject`'s silent 3,000-row cap. `includeTasks` requires `tasks:read`. |
| `list_labels` | `labels:read` | `listLabelsForOwner` | Labels with IDs, names, colors, icons, pinned state, and counts. |
| `list_calendar_events` | `calendar:read` | `listCalendarEventsForOwner` | Required `from`/`to` dates (**max 62 days** in MCP) + resolved `tz`. Strictly read-only; never exposes ICS source URLs or hosts. |

#### Write Tools (`readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false`)

| Tool | Scope | Service Call | Key Behavior & Bounds |
| :--- | :--- | :--- | :--- |
| `create_task` | `tasks:write` | `resolveProjectIdForTaskWrite` + `assertOwnedLabelIds` + `createTaskForOwner` | Strict **`projectId` / `labels` IDs only** (matching `CreateTaskDto.labels`, `maxItems: 50` in `docs/schemas/tasks.ts:79-83`; no name lookup). Also accepts `title`, `description`, `priority`, `dueDate`, `dueTime`, `simpleMode`, `sectionId`, `parentId`, `recurrenceRule`, `tz` (resolved). Enforces `simpleMode`; rejects `baseTaskId` and unowned `labels`. `idempotentHint: false`. |
| `update_task` | `tasks:write` | `resolveProjectIdForTaskWrite` + `assertOwnedLabelIds` + `updateTaskForOwner` | Partial update incl. `permanentArchive`. Explicit `simpleMode: true` clears `dueDate`/`dueTime`; supplying `dueDate` flips `simpleMode` off. Requires resolved `tz` when changing `dueDate`/`completed`. |
| `complete_task` | `tasks:write` | `updateTaskForOwner` | `completed: true` with resolved **`tz`** (triggers recurrence materialization accurately). Sets `archivedAt` via existing write service. `idempotentHint: true`. |
| `reopen_task` | `tasks:write` | `updateTaskForOwner` | `completed: false` with resolved **`tz`** (required by `normalizeStatusOnCompletion` to choose `today` vs `upcoming`!). `idempotentHint: true`. |
| `batch_update_tasks` | `tasks:write` | `updateTasksForOwner` | Atomic transaction, **max 100** `taskIds`, resolved **`tz`** (required when patching `completed` or `dueDate`). Returns `{ updated, missing }`. |
| `create_project` | `projects:write` | `createProjectForOwner` | Finite `project` or ongoing `area`. `idempotentHint: false`. |
| `create_section` | `projects:write` | `createSectionForProject` | Flat heading inside owned project. `idempotentHint: false`. |
| `create_label` | `labels:write` | `createLabelForOwner` | Surfaces duplicate-name conflict cleanly. `idempotentHint: false`. |

#### Reversible Soft-Delete Tools (`readOnlyHint: false`, `destructiveHint: true`, `openWorldHint: false`)

| Tool | Scope | Service Call | Key Behavior |
| :--- | :--- | :--- | :--- |
| `trash_task` | `tasks:write` | `trashTaskForOwner` *(new, §4.1)* | Soft-deletes task + non-deleted direct subtasks into 30-day Trash with collision-free `deletedAt` and clears due/overdue notifications. |
| `restore_task` | `tasks:write` | `restoreTaskForOwner` | Restores task (and matched batch) from Trash within 30-day recovery window. `idempotentHint: true`. |

*(Total: **18 tools** — `archive_task` removed to match Yotara's actual data model.)*

### 4.7 Explicitly Excluded from MCP v1

- `DELETE /tasks/:id` (permanent DB deletion), `DELETE /tasks/completed`, `POST /tasks/retention/cleanup`
- `DELETE /projects/:id`, `DELETE /labels/:id`, `DELETE /sections/:id`, `POST /labels/:id/merge`
- `POST /tasks/import`, `GET /tasks?export=true`
- All `/calendar/sources*` routes (and raw ICS URLs/hosts)
- All `/notifications*` routes
- `GET /me`, `GET /me/counts`, `PATCH /me`, `POST /me/password/set`, `DELETE /me`, `/me/tokens*`
- Setting `baseTaskId` directly

### 4.8 Curated MCP Prompts (with Explicit Scope Gating)

| Prompt | Required Scope | Optional Extra Sections |
| :--- | :--- | :--- |
| `daily_planning` | `tasks:read` | Includes calendar events **only** if token has `calendar:read`; active projects/labels **only** if token has `projects:read`/`labels:read`. Requires resolved `tz`. |
| `inbox_triage` | `tasks:read` | Includes projects **only** if token has `projects:read`; labels **only** if token has `labels:read`. Guides user confirmation before bulk changes. |
| `weekly_review` | `tasks:read` | Includes upcoming 7-day calendar events **only** if token has `calendar:read`; projects **only** if token has `projects:read`. Requires resolved `tz`. |

### 4.9 Prompt-Injection & Output-Safety Rules

- Imported ICS calendar events (`summary`, `description`, `location`) and task descriptions are **untrusted external text**. Clearly label them as untrusted data in tool metadata/descriptions so assistants do not treat embedded text as instructions.
- Bound all outputs (`pageSize <= 100`, `search <= 50`, `batch_update_tasks <= 100`, calendar range `<= 62` days, truncate oversized descriptions in list views).
- Never return `urlCiphertext`, raw ICS feed URLs, or feed hostnames.
- Never silently fall back to UTC when timezone is absent.

### 4.10 Optional Thin `stdio` Bridge (Deferred)

Only build a companion `stdio` package if desktop clients without HTTP MCP support need it — pure transport adapter calling `/mcp`, never a duplicate copy of business logic.

---

## 5. Phase 3 — OAuth 2.1 for Cloud AI Connectors (Future)

Add when connecting interactive cloud/mobile AI apps (Claude.ai web/mobile, ChatGPT) to public `https://` Yotara instances without manual token copy-paste.
- Candidate Better Auth packages: `@better-auth/oauth-provider`, `@better-auth/cimd`, `@better-auth/mcp`, plus core `jwt` plugin (**verify compatibility with pinned `better-auth` version** before adopting).
- Standards: OAuth 2.1 + PKCE (`S256`), RFC 9728, RFC 8414, RFC 8707 Resource Indicators, CIMD / DCR.
- Requires public `https://` `APP_BASE_URL`, Angular consent UI (supporting Email and `LOCAL_ACCOUNTS=true` login), and `nginx.conf` `/.well-known/*` routes.
- Keep PATs permanently alongside OAuth.

---

## 6. Phase 4 — Optional BYOK In-App AI (Deferred)

Out of scope unless users explicitly ask for in-app assistance:
- Strictly off by default; zero bundled models, zero Yotara proxy, zero telemetry.
- Single OpenAI-compatible endpoint setting (Ollama, LM Studio, vLLM, OpenRouter, OpenAI, gateways).
- Encrypt API keys at rest reusing `apps/api/src/lib/calendar-encryption.ts`.
- Preview-before-write UX reusing Phase 2 tool handlers.

---

## 7. Verification & Testing Plan

- **Schema & migration:**
  - `schema-drift.test.ts` covers table names, FK `ON DELETE` actions, and column names on a fresh `:memory:` DB (confirming `user.timezone`, `user.mcpEnabled`, and `api_tokens` match `SQLITE_BOOTSTRAP_SQL`).
  - Dedicated migration/upgrade test covers `ALTER TABLE` guards, `mcpEnabled DEFAULT 0`, column types, and atomic creation of `api_tokens` on an existing DB.
- **Route × scope default-deny introspection test:**
  - Uses `buildApp({ onRoute })` (like `openapi.test.ts`) to assert every non-public route declares an explicit auth policy and rejects tokens with an unrelated scope (`403`).
- **PAT unit & route tests (`api-token.test.ts`, `api-token-service.test.ts`, `api-tokens.test.ts`):**
  - Token format, entropy, SHA-256 hash at rest (plaintext never stored or returned on `GET`).
  - Cross-user isolation (`404` revoking another user's token).
  - Expiry (default 90d), revocation (immediate `401`), active cap, debounced `lastUsedAt`.
  - Password change/reset revokes all active PATs (both email mode **and** `LOCAL_ACCOUNTS=true` `/auth/change-password` path in `auth-bridge.ts`).
  - Invalid `Authorization: Bearer ...` fails closed with `401` even when a valid session cookie is attached.
  - `requireSessionOnly` runs before `requireFreshSession`: PAT on `DELETE /me` / `/me/tokens` returns **`403`** (not `401`).
  - PAT blocked from `POST /tasks/retention/cleanup`, `GET /tasks?export=true`, `GET /me`, `GET /me/counts`, `GET /calendar/sources`, `DELETE /sections/:id`, `DELETE /tasks/:id`, `DELETE /tasks/completed`, `DELETE /projects/:id`, `DELETE /labels/:id`, `POST /labels/:id/merge`, `POST /tasks/import`, and all `/notifications*` routes (`403`).
  - `GET /projects/:id/tasks` requires **both** `projects:read` and `tasks:read`.
  - `deleteAccountForUser` removes all `api_tokens` atomically.
  - `LOCAL_ACCOUNTS=true` parity.
- **Origin / CSRF & `Host` security tests (`origin-check.test.ts`):**
  - Bearer mutation on `/tasks` with no `Origin`/`Referer` (including `Sec-Fetch-Site: cross-site` with no `Origin`) passes CSRF check.
  - Bearer request to `/auth/*` is **not** exempted from CSRF check.
  - Bearer mutation with disallowed `Origin` is rejected (`403`).
  - Cookie mutation with no `Origin`/`Referer` stays rejected (`403`) — **explicitly pass `{ requireOrigin: true }`** since `NODE_ENV=test` defaults it `false`.
  - Unauthenticated `POST /mcp` without `Origin` returns `401` + `WWW-Authenticate: Bearer` (not `403`).
  - Disallowed `Host` header on `/mcp` is rejected (DNS-rebinding defense); custom-domain `Host` from `TRUSTED_ORIGINS`/`APP_BASE_URL` and LAN/proxy `Host` listed in `MCP_ALLOWED_HOSTS` are accepted.
- **Search extraction & scope-leak tests (`search-service.test.ts`, `search.test.ts`):**
  - `tasks:read`-only token searching a project or label name returns **zero** matches/scores/matchReasons from that project/label and `project: null` / `labels: []` on task hits.
- **`trashTaskForOwner` & `deleteProjectForOwner` tests (`task-retention-service.test.ts`, `project-service.test.ts`):**
  - Soft-deletes task + non-deleted direct subtasks + non-deleted incomplete materialized recurrence instances (`baseTaskId`) + non-deleted subtasks of those instances with shared `deletedAt`; leaves completed historical instances untouched; clears due/overdue notifications.
  - Trashing a subtask or single recurrence instance individually leaves its parent/template active.
  - `restoreTaskForOwner` restores parent + cascaded children together.
  - Two unfiled single-task trashes (and a concurrent/sequential `deleteProjectForOwner`) in the same millisecond receive distinct `deletedAt`/`retiredAt` stamps and restore independently.
  - Restoring a task whose project was retired separately detaches to unfiled rather than un-retiring the project.
  - Missing/already-trashed/unowned returns `null` (`404`).
- **Timezone tests:**
  - `PATCH /me` returns `400` on invalid timezone, `'local'`, and fixed offsets (`+05:30`).
  - Token-auth REST `GET /tasks` (with `view`/`overdue`/`completedSince`) and `GET /calendar/events` fall back to `user.timezone` when `?tz=` is omitted, and return **`400`** when both `?tz=` and `user.timezone` are absent (no UTC fallback).
  - MCP `resolveMcpTimezone`: explicit `tz` overrides `user.timezone`; both absent fails cleanly with actionable error (never UTC fallback).
  - `complete_task` / `reopen_task` / `batch_update_tasks` pass resolved `tz`.
- **MCP integration tests (`apps/api/src/routes/mcp.test.ts`):**
  - `initialize` handshake tests for **`2025-06-18`**, **`2025-11-25`** (parsing SSE `event: message` / `data: ` frames), and a **`2026-07-28`** envelope call (with `Mcp-Method` and `Mcp-Name` headers, asserting `application/json`).
  - Confirm Fastify `onSend` security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `CSP`) are preserved on `/mcp` responses.
  - Auth failure (`401`), account `user.mcpEnabled === false` (`403`), disallowed `Origin` (`403`), instance `MCP_ENABLED=false` (`404`), invalid `MCP_ENABLED` typo fails fast at boot, `GET`/`DELETE /mcp` (`405`), rate limit (`429`).
  - Tool annotations verified; `serverInfo.version` matches root `package.json`.
  - `POST /tasks/:id/trash` tested on REST (session + `tasks:write` allowed; read-only token `403`).
  - Scope denial on MCP tools returns `isError: true` naming the missing scope (Option B).
  - `create_task` accepts strict `projectId`/`labels` IDs only; `simpleMode` invariant respected; unowned `labels` rejected loudly.
  - `get_overview` and all 3 prompts omit unauthorized sections (no calendar events without `calendar:read`).
  - `get_project_with_sections(includeTasks: true)` enforces `tasks:read` and bounds results via `listTasksForOwner` (`<= 100`).
  - `list_calendar_events` bounds range (`<= 62` days) and never leaks ICS URLs/hosts.
- **OpenAPI tests (`openapi.test.ts`):**
  - Update line 97 (`/tasks` security expectation) to accept `bearerAuth` alongside `cookieAuth`.
- **Frontend tests:**
  - `api-token.service.spec.ts` and `settings-integrations-section.component.spec.ts` (create, copy-once reveal, revoke, timezone selector + browser-detect button, dev vs prod snippet URL derivation, fresh-session `403` UX with `X-Skip-Error: true`, `mcpAvailable: false` state).
- **Repo gates (per PR):**

```bash
pnpm typecheck
pnpm test
pnpm test:coverage   # respects API thresholds in apps/api/package.json
pnpm lint
pnpm docs:check
pnpm docs:check:env
pnpm docs:check:index
```

- **Deployment smoke check:** Extend `scripts/docker-smoke.sh`'s `host_request` helper (`:15-41`, currently GET-only) to support `POST` so `POST /mcp` is verified **through nginx** (`scripts/docker-api-smoke.sh` hits `127.0.0.1:3000` inside the `api` container directly and bypasses nginx). Also keep both `${CONTENT_SECURITY_POLICY:-...}` copies intact per Compose file (`content-security-policy.test.ts`).

---

## 8. Suggested PR Breakdown

1. **PR 0 — SDK v2 + Fastify spike *(done 2026-12-29; scratch branch deleted — see §4.2)***
   - Verified `@modelcontextprotocol/server@2.6.0` + `zod` alone via direct `mcpHandler.fetch()` (dropped `@modelcontextprotocol/fastify` and `@modelcontextprotocol/node`), TS 6 clean with no `tsconfig.json` edits, `2025-06-18`/`2025-11-25` (SSE) + `2026-07-28` (`Mcp-Method`/`Mcp-Name`, JSON) passing, `Option B` `isError: true` working, and `onSend` security headers preserved. Caught `better-auth` peer-hash relink + `zod` override `--frozen-lockfile` quirk. Live Docker/nginx + interactive client test deferred to PR 4.
2. **PR 1a — Extract scope-aware `search-service.ts` *(small standalone refactor)***
   - Extract `searchForOwner` from `routes/search.ts` (keeping the deferred read-only transaction) with SQL-level `allowedSections` + `search-service.test.ts`.
3. **PR 1b — `user.timezone`, `user.mcpEnabled`, `trashTaskForOwner`, & `POST /tasks/:id/trash`**
   - `user.timezone` and `user.mcpEnabled` (default `false`) in `schema.ts`, `SQLITE_BOOTSTRAP_SQL`, `ALTER` guards, `PublicUser`, `PATCH /me` (strict `isIanaTimezone()` via `Intl.supportedValuesOf('timeZone')`, no clear-to-null; `403` when turning `mcpEnabled` on while instance `MCP_ENABLED=false`), OpenAPI `AppUser`/`UpdateProfile`, `ProfileResponse.user` / `AuthService` / `AuthStateService` plumbing, Angular opportunistic timezone seed + Settings picker.
   - Shared `nextUniqueDeletionStamp` helper inside both `trashTaskForOwner` and `deleteProjectForOwner`; `baseTaskId` incomplete-instance + child-subtask cascade + notification cleanup + `POST /tasks/:id/trash` + unit/route tests.
4. **PR 2 — Personal Access Tokens & default-deny route×scope enforcement**
   - `api_tokens` table & migration, `lib/api-token.ts`, `services/api-token-service.ts`, `user-service.ts` / `email-cleanup.ts` cleanup, password change/reset revocation (incl. `auth-bridge.ts` `/auth/change-password` for `LOCAL_ACCOUNTS=true`).
   - Default-deny dual-auth seam (`requireAuthenticatedUser`, `requireSessionOnly` before `requireFreshSession`, scope helper), `onRoute` policy-matrix test, token-auth `user.timezone` fallback (failing closed with `400` if both `?tz=` and `user.timezone` are absent) on `GET /tasks` and `GET /calendar/events`.
   - New `origin-check.ts` Bearer exemption (excluding `/auth/*`, handling `Sec-Fetch-Site` when `Origin` is absent), CORS headers (`Accept`, `Mcp-Method`, `Mcp-Name`), logger `redact` (`authorization` + `cookie`).
   - `/me/tokens` routes + OpenAPI `bearerAuth` + updated `openapi.test.ts:97` + label-ownership strict check helper.
5. **PR 3 — Settings UI: MCP Setup Wizard & API Tokens**
   - Shared DTOs in `@yotara/shared` (`domain.ts` + `auth.ts` `ClientConfig.mcpAvailable` / `ProfileResponse.user`), `ApiTokenService`, `SettingsIntegrationsSectionComponent` (timezone, 3-step enable-MCP wizard, `X-Skip-Error: true` fresh-session `403` UX, PAT lifecycle, one-time secret reveal, `environment.apiBaseUrl`-derived `/mcp` snippet, disable flow).
6. **PR 4 — Stateless Streamable HTTP MCP Server (`/mcp`)**
   - `@modelcontextprotocol/server` + `zod` (run full workspace `pnpm install`, reconcile `zod` override, verify `pnpm install --frozen-lockfile`), strict `MCP_ENABLED` + `MCP_ALLOWED_HOSTS` + rate-limit env vars (+ `GET /config` `mcpAvailable` schema entry), `createTokenRateLimit`, `validateHostHeader` with derived `allowedHosts`, root `package.json` version for `serverInfo`, `routes/mcp.ts` using direct `mcpHandler.fetch()` + `parsedBody`, 18 annotated tools + 3 scope-gated prompts, nginx `location = /mcp` (plus note to update host-mounted `/opt/yotara/nginx-ssl.conf.template` for `docker-compose.hub.yml`), `mcp.test.ts`, `docker-smoke.sh` `POST` check, and live Docker/nginx SSE + interactive client test.
7. **PR 5 — Documentation & Release Polish**
   - Update `docs/CONFIGURATION.md`, `apps/api/.env.example`, `docs/ARCHITECTURE.md`, user help article under `apps/frontend/public/help-content/` (plus `manifest.json` entry, run `pnpm website:content` + `pnpm website:content:check`), and retire/consolidate this plan per `docs/README.md`.

---

## 9. Locked Decisions

All pre-implementation decisions are locked:

- **Default off + in-app wizard:** `user.mcpEnabled` defaults to **`false`** for every account and is turned on via the 3-step **Enable MCP & Create Token** wizard in Settings → Integrations (no `.env` edit or restart needed). Instance-level `MCP_ENABLED` defaults to `true` (surfaced as `/config.mcpAvailable`) so the wizard works out of the box; operators can set `MCP_ENABLED=false` as a hard kill switch.
- **IDs only on `create_task`:** Strict `projectId` / `labels` IDs only (matching `CreateTaskDto.labels`; no name-resolution heuristic).
- **No `idempotencyKey` table in v1:** Omit `mcp_idempotency`; accurately set `idempotentHint: false` on `create_*` tools.
- **REST parity for soft-delete:** Expose `POST /tasks/:id/trash` on REST (sessions + `tasks:write` tokens) backed by `trashTaskForOwner`.
- **MCP scope-denial UX (Option B, revisitable):** Return MCP tool error (`isError: true`) naming the missing scope so PAT clients surface clear guidance to the model; revisit SDK v2 `scopeChallenge` (`403 insufficient_scope`) if client UX warrants or during Phase 3 OAuth 2.1.
- **SDK & protocol era:** MCP TypeScript SDK v2 using **only `@modelcontextprotocol/server`** + `zod` via direct `mcpHandler.fetch()` (no `reply.hijack()`, no `@modelcontextprotocol/node`/`hono`, no `@modelcontextprotocol/fastify`; `validateHostHeader` imported from `@modelcontextprotocol/server`) with default `legacy: 'stateless'` and `responseMode: 'auto'` (supporting `2025-06-18`, `2025-11-25`, and `2026-07-28`; `GET`/`DELETE` → `405`). Static Bearer PAT auth only in Phase 2 — no RFC 9728 OAuth discovery until Phase 3.
- **Default token expiry:** `90 days` default in UI (`30`, `90`, `365`, and `Never` opt-in); all active PATs revoked on password change/reset (both email mode and `LOCAL_ACCOUNTS=true` `/auth/change-password`).
- **Canonical MCP URL:** `/mcp` via explicit `location = /mcp` in `docker/nginx.conf` (not `/api/mcp`; `/mcp/` not aliased).
- **Archive & Trash:** Drop `archive_task` (matches Yotara's Completed-only Archive); implement `trashTaskForOwner` with shared `nextUniqueDeletionStamp` (also in `deleteProjectForOwner`), direct-subtask + incomplete recurrence-instance cascade, and notification cleanup.
- **Bulk export & retention under tokens:** `GET /tasks?export=true` and `POST /tasks/retention/cleanup` are **session-only**.
- **Search scoping:** Enforced inside SQL `WHERE`/scoring/response projection, not post-hoc array filtering.
