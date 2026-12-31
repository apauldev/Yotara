# Architecture Guide — Yotara

> **Status:** Living architectural reference. Last reviewed 2026-12-11.
> **Owner:** @apauldev
>
> This document describes architecture, durable engineering decisions, and
> known risks. It is not the product roadmap. Prioritized work belongs in the
> [Yotara Roadmap GitHub Project](https://github.com/users/apauldev/projects/1)
> and its Issues.

## Current state

Yotara is a personal-first, self-hosted task manager built as a TypeScript
pnpm monorepo. The current product is substantially beyond the original MVP:

- Angular 22 frontend using standalone components, signals, lazy routes, and
  shared UI primitives.
- Fastify 5 API with a route → service → database shape.
- SQLite with Drizzle ORM, transactional multi-table writes, startup schema
  bootstrap, WAL mode with pinned concurrency pragmas, timestamp normalization,
  and database permission hardening.
- Better Auth session-cookie authentication, password reset email flow,
  account deletion, rate limiting, login lockout, and security headers.
- Email verification is enforced in production-like environments:
  `emailVerificationRequired()` in `apps/api/src/lib/auth.ts` turns it on unless
  `NODE_ENV` is explicitly `development` or `test`, `LOCAL_ACCOUNTS=true`
  (Private instance mode), or `DEV_MODE` overrides it off;
  `REQUIRE_EMAIL_VERIFICATION=true` turns it on in dev/test. Unverified
  accounts are removed on a timer by `apps/api/src/lib/email-cleanup.ts`.
  When `LOCAL_ACCOUNTS=true`, `RESEND_API_KEY` is optional, public signups and
  all email/reset/verification endpoints are blocked with `403`, and operators
  provision accounts via `apps/api/src/scripts/manage-user.ts` while rate
  limits, login lockout, CSRF, and `Secure` cookies stay active.
- Personal task views, projects and sections, labels, archive, search, subtasks,
  recurring tasks, inbound read-only ICS calendars, themes, keyboard shortcuts,
  and in-app notifications.
- Scoped Personal Access Tokens (`api_tokens`), a default-deny dual-auth seam,
  and an in-process stateless Streamable HTTP MCP server (`/mcp`) gated per
  account in Settings (experimental).
- Docker deployment behind nginx, published container images, OpenAPI docs,
  CI checks, CodeQL, gitleaks, Dependabot, and release automation.

The repository typechecks cleanly. For current suite counts, read CI or
Codecov rather than a number written down here -- prose counts go stale.

## System shape

```text
Angular frontend
  ├─ route guards, shells, pages, shared UI
  ├─ services and signals for client state
  └─ shared domain/auth package
          │ HTTP + session cookies
          ▼
Fastify API
  ├─ auth bridge and request guards
  ├─ route schemas and OpenAPI
  ├─ domain services
  └─ security/rate-limit/error plugins
          │ Drizzle
          ▼
SQLite database
```

### Frontend

`apps/frontend` owns presentation, navigation, client-side interaction state,
and API consumption. Pages compose smaller feature components; shared controls
live under `shared`. Services own API calls and reusable state rather than
leaving filtering or business rules in individual components.

Task views use server-side query parameters (`view`, `overdue`,
`completedSince`, timezone) instead of loading the entire task collection and
filtering it in the browser. Search is also server-side via
`GET /tasks/search`, with SQL relevance scoring and pagination. The remaining
bounded task collection used for subtasks and label assignment is intentional;
it is not the former unbounded expand-loop design.

### Categorization model

Projects and labels answer different questions about a task, and the product
keeps them distinct:

- **Project** — a container with a finish line. It holds tasks, belongs to a
  user, and completes when its work is done; scoping a task to one project is
  the primary structural relationship.
- **Label** — a cross-cutting condition of work (for example `Errand`,
  `Waiting`). Labels ignore project boundaries: a task can carry several,
  and a healthy system keeps the set small and meaningful (roughly 3–8 per
  user) instead of a sprawl of near-duplicates. Labels describe how the work
  feels or what it requires; they are never "where the task lives".
- **Inbox** — a view of unfiled work, not a project row: incomplete, undated
  tasks with `project_id IS NULL`. Filing, scheduling, or completing a task
  takes it out of Inbox; clearing the project on an undated task brings it back.

### API

`apps/api` keeps route handlers thin. Routes authenticate and validate input,
then delegate domain work to services. Services own authorization-aware
queries, transactions, recurrence materialization, notification behavior, and
data mapping.

Domain errors use `AppError` subclasses and are mapped by Fastify's central
error handler. Multi-table writes use SQLite transactions so task/label,
recurrence, account deletion, and related operations fail atomically.

### Shared package

`packages/shared` is the cross-runtime source of truth for domain types, DTOs,
and the Better Auth client wrapper. It must remain free of browser-only or
server-only assumptions.

## Important architectural decisions

### Personal-first product boundary

Personal mode is the supported product center. Team mode is a planned
expansion, not a reason to add enterprise workflow concepts to the personal
domain prematurely. New features should earn their place by improving
capture, focus, planning, completion, or self-hosting.

### Server-side filtering

The server filters by status, completion, due date, archive state, search
query, timezone, and label IDs (`/tasks?labelIds=…`). Multiple label IDs match
with OR by default and with AND via `labelMode=all`; the task list persists its
label filter in `?labels=id1,id2` (plus `labelMode`) so refresh and back/forward
navigation restore it. The frontend may group or decorate already-filtered
results, but it should not recreate API filtering in computed signals — the
Labels page pane, for instance, queries `labelIds` per selected label rather
than client-filtering the active-task collection.

Label management is one surface: the Labels page owns creation, editing,
pinning, merging, and deletion, while the task modal and capture bar only apply
or quick-create labels through the same API. Merging `POST /labels/:id/merge`
moves all `task_labels` associations to the target (deduplicating joins) and
deletes the source without deleting tasks.

### SQLite first

SQLite is the default because Yotara targets a self-hosted personal workload:
one portable database, low operational overhead, simple backup, and no
required database service. Any future team-mode storage change must be driven
by measured requirements rather than premature abstraction.

#### Schema upgrades and the retired Inbox project

`ensureSqliteSchema` (`apps/api/src/db/client.ts`) is the only runtime schema
authority; `schema.ts` holds the Drizzle ORM definitions, and a test
(`src/db/schema-drift.test.ts`) checks that the two agree on table and column
names. Generated Drizzle snapshots were removed because they were never applied
at boot. `ensureSqliteSchema` runs inside an immediate transaction, so a failed
migration rolls back its DDL and data writes together.

The Inbox refactor retires the legacy seeded `Inbox` project instead of deleting
it: `projects.retired_at` is set and its tasks are detached (`project_id = NULL`)
in the same transaction. Retired rows stay addressable for stale clients (task
writes resolve them to `null`) but are hidden from listings and detail routes.
Migration matches the exact original seed signature (`name = 'Inbox'` and
`description = 'Default capture space for incoming tasks.'`). Legacy rows carry
no seed-ownership marker, so an account-created project with that exact pair is
indistinguishable and is retired too — an accepted one-time limitation. The
match is intentionally not broadened to name alone.

#### Concurrency model

`createDbClient` (`apps/api/src/db/client.ts`) opens the database in WAL mode
and pins three pragmas on every connection:

- `journal_mode = WAL` — readers never block the writer and the writer never
  blocks readers.
- `synchronous = NORMAL` — skips the per-commit fsync, which is safe against
  application and OS crashes in WAL mode. A power loss can roll back the most
  recent commits, but never corrupts the database.
- `busy_timeout = 5000` — a writer waits up to five seconds for the SQLite
  write lock before failing with `SQLITE_BUSY`. The value is pinned explicitly
  rather than inherited from better-sqlite3's constructor default, and it is
  set before the schema bootstrap so startup also waits out an external
  writer.

All multi-statement write paths acquire their locks up front with immediate
transactions (`BEGIN IMMEDIATE`, or Drizzle's `{ behavior: 'immediate' }`),
which prevents lock-upgrade deadlocks.

The API runs a single synchronous connection, and better-sqlite3 is
synchronous, so in-process calls are serialized by the event loop and cannot
contend with each other. Contention is a multi-process concern: a clustered
API instance, `sqlite3` CLI or `.backup` scripts, Litestream, or test
processes sharing the file. Because a busy wait blocks the event loop of the
waiting process, the five-second ceiling is only acceptable while the app is a
single process; revisit it if process clustering is introduced.

#### Capacity expectations

These are order-of-magnitude planning estimates, not benchmark results.
Assumptions: NVMe/SSD storage, a read-heavy personal-task workload, and a
single API process.

- ~1,000 write ops/sec and >10,000 read ops/sec per node.
- 50,000–100,000 registered users and 10,000–25,000 daily active users, with
  500–1,500 concurrently active users, fit a single SQLite deployment.

Validate them against production metrics before they inform a decision; the
graduation criteria below — not these estimates — trigger a migration.

#### What breaks first

1. CPU: the single Node.js event loop. Process clustering is the first lever.
2. Write serialization: sustained writes above roughly 500 ops/sec across
   clustered processes. Busy waits block the waiting process's event loop for
   up to the timeout, so contention surfaces as latency, not errors.
3. Backup duration: once the database approaches tens of gigabytes, snapshot
   copies become a visible maintenance window.

#### PostgreSQL graduation criteria

Migrate off SQLite when one of these is measured, not projected:

1. Multi-node active-active horizontal scaling is required.
2. Team collaboration sustains >500 writes/sec and contention is measured.
3. Cross-region multi-master replication is required.

#### High availability and disaster recovery

Backups use `sqlite3 yotara.db ".backup yotara-backup.db"` (or an equivalent checkpointing backup), which
is WAL-safe while the API is running. Copying only the `.db` file is not: the
`-wal`/`-shm` sidecar files carry committed data until checkpointed. A future
continuous-replication path (sub-second snapshots to S3/R2 via Litestream) is
compatible with this setup and needs no schema changes.

### Explicit timezone handling

Calendar dates are user-facing dates, not implicit UTC instants. API calls that
interpret “today”, “upcoming”, or restoration windows carry the user's
timezone. Shared timestamp/calendar helpers should be used instead of ad-hoc
date parsing or raw UTC assumptions.

An absent timezone is not permission to approximate one. The shared helpers
fall back to UTC, and because the UTC day begins after the local day for
anyone east of Greenwich, that fallback quietly selects the wrong rows instead
of failing. Where a missing zone could produce a wrong-but-plausible answer,
either widen the affected window or reject the request; never let a fallback
decide which records a user is owed.

Persisted `user.timezone` values are validated strictly as IANA identifiers
(`apps/api/src/lib/timezone.ts`): fixed offsets (`+05:30`) and `'local'` are
rejected. Because Node's ICU `Intl.supportedValuesOf('timeZone')` omits several
canonical names (`UTC`, `Etc/UTC`, `GMT`, `Asia/Kolkata`, `Europe/Kyiv`) while
keeping legacy aliases, validation checks the allowlist first and falls back to
`Intl.DateTimeFormat` for names containing `/` — without rewriting accepted
values through `resolvedOptions().timeZone` (which can map modern names back to
legacy aliases). Token-authenticated REST reads/writes touching dates,
schedules, or completion states and MCP date-sensitive tools/prompts fall back
to `user.timezone` and fail closed (`400` or MCP tool error) when neither
`?tz=` nor `user.timezone` is set.

### Personal Access Tokens & MCP server (experimental)

Personal Access Tokens (`api_tokens`) and the in-process MCP server are
currently **experimental** (off by default per account; tool schemas and client
compatibility may evolve):

- **Credential storage & lifecycle:** tokens use a `yt_pat_` prefix with 256 bits
  of random entropy, stored strictly as a SHA-256 hex digest alongside a short
  display prefix (`apps/api/src/lib/api-token.ts`,
  `apps/api/src/services/api-token-service.ts`). Fastify redacts both
  `req.headers.authorization` and `req.headers.cookie` from logs. Creating or
  revoking tokens requires an interactive fresh session; password reset and
  password change revoke all active PATs in both email mode (`onPasswordReset`,
  `setPasswordForUser`) and local accounts mode (`auth-bridge.ts`
  `/auth/change-password`). `last_used_at` is updated atomically with a
  five-minute debounce only after policy and scope authorization succeed on both
  REST routes and `/mcp` tool/prompt handlers.
- **Default-deny dual-auth seam:** `requireAuthenticatedUser`
  (`apps/api/src/plugins/auth-required.ts`) rejects invalid `Bearer` headers
  with `401` and never falls back to session cookies. Valid PATs are denied
  (`403`) unless the route explicitly opts in via `config.tokenAuth` (verified
  by an `onRoute` policy-matrix contract test in
  `apps/api/src/plugins/auth-policy.test.ts`). Fresh-session routes run
  `requireSessionOnly` before `requireFreshSession` so PATs receive `403`.
  Token task writes validate label ownership strictly via `assertOwnedLabelIds`
  instead of silently dropping foreign IDs.
- **SQL-level search scoping:** `searchForOwner`
  (`apps/api/src/services/search-service.ts`) takes required section flags and
  omits unauthorized tables from SQL `JOIN`, `WHERE`, scoring, and
  `matchReasons` rather than post-filtering output arrays, keeping its deferred
  read-only transaction.
- **Reversible single-task Trash:** `trashTaskForOwner`
  (`apps/api/src/services/task-retention-service.ts`) shares
  `nextUniqueDeletionStamp` with `deleteProjectForOwner` inside immediate
  transactions so sequential same-millisecond trashes/retirements restore
  independently. It cascades direct subtasks, incomplete materialized
  recurrence instances, and their subtasks while preserving completed history
  and clearing due notifications. Permanent deletes, bulk exports, retention
  purges, imports, calendar sources, notifications, and account routes stay
  session-only.
- **Stateless Streamable HTTP `/mcp`:** mounted inside `buildApp()` using only
  `@modelcontextprotocol/server` and `zod` via direct
  `mcpHandler.fetch(bodylessRequest, { authInfo, parsedBody })` (no
  `reply.hijack()`, no `@modelcontextprotocol/node`/`hono` or
  `@modelcontextprotocol/fastify`) so Fastify `onSend` security headers and CORS
  remain intact. `POST /mcp` enforces instance kill-switch (`MCP_ENABLED`,
  `404`), `Host` allowlisting (`validateHostHeader` with derived origins,
  loopback, and `MCP_ALLOWED_HOSTS`, `403`), Bearer-only auth (`401`), per-token
  rate limiting (`createTokenRateLimit`, `429`), and per-account opt-in
  (`user.mcpEnabled`, default `false`, `403`). `GET` and `DELETE /mcp` return
  `404` when `MCP_ENABLED=false` and `405` (`Allow: POST`) otherwise, with
  originless `POST`/`DELETE /mcp` exempted from CSRF `requireOrigin` so clients
  receive `401`/`405` rather than `403`. In-nginx deployments proxy only exact
  `location = /mcp` with `proxy_buffering off;` (blocking `/mcp/`, `/api/mcp`,
  and `/api/mcp/` with `404`) and use `proxy_hide_header` on upstream API
  security headers (`/mcp`, `/api/`, `/api/tasks/import`, `/docs`, `/docs/`) so
  nginx emits each header once. Phase 2 uses static Bearer PAT headers (no
  RFC 9728 OAuth discovery yet): it works with header-capable local/desktop
  clients (and remote clients on public HTTPS that allow custom headers), while
  ChatGPT web/mobile and Gemini web/mobile Connected Apps require OAuth
  (Phase 3). Tools stay visible in `tools/list` and return
  `isError: true` naming missing scopes when denied. MCP task reads and write
  responses (`get_overview`, `list_tasks`, `get_task`, `search`,
  `get_project_with_sections`, `create_task`, `update_task`, `complete_task`,
  `reopen_task`, and prompts) and token-authenticated REST task responses
  (`GET /tasks`, `GET /tasks/:id`, `POST /tasks`, `PATCH /tasks/:id`,
  `GET /projects/:id/tasks`, and `GET /tasks/search`) redact
  `projectId`/`sectionId` without `projects:read` and `labels` (`[]`) without
  `labels:read`. Task, project, label, and calendar
  read tools (`get_overview`, `list_tasks`, `get_task`, `search`,
  `list_projects`, `get_project_with_sections`, `list_labels`, and
  `list_calendar_events`) include an `untrustedTextNote` marker labeling the
  content untrusted data.

### Inbound calendar integration

Calendar integration is deliberately inbound and read-only (ICS feeds fetched
into local views alongside tasks). Outbound `.ics` exports and token-authenticated
subscribed task feeds were rejected because publishing casual personal tasks to
external calendars adds complexity for low value.

### Security at deployment boundaries

The supported deployment is nginx in front of the API. The API derives
`request.ip` from `X-Forwarded-For`, and both the global IP rate limiter and
the per-IP login lockout depend on that IP being the real client address.

Proxy trust is opt-in and scoped: `apps/api/src/lib/trusted-proxy.ts` reads
`TRUST_PROXY` as a comma-separated list of addresses or CIDRs, and defaults to
`false` (no proxy trust) when unset. The bundled Compose stack sets it to the
private nginx network.

That is only safe when the proxy *overwrites* `X-Forwarded-For` with the real
client address, which the bundled `docker/nginx.conf` does
(`proxy_set_header X-Forwarded-For $remote_addr`). Note the choice of
`$remote_addr` over `$proxy_add_x_forwarded_for`: the latter appends whatever
the client sent, so a client-supplied value would survive into `request.ip`.

When Cloudflare proxies the origin (orange-cloud DNS), nginx's `$remote_addr`
is the CF edge, not the visitor. The image ships `docker/realip.conf` (loaded
from `conf.d`, so a custom server template cannot drop it), which teaches nginx
the Cloudflare hop: `set_real_ip_from` lists the Cloudflare ranges and
`real_ip_header CF-Connecting-IP` rewrites `$remote_addr` to the true client
*before* it is written into `X-Forwarded-For`. The rewrite only applies when
the TCP peer is a Cloudflare edge, so a spoofed `CF-Connecting-IP` from any
other source is ignored and the anti-spoof invariant above still holds. It is a
no-op for deployments not behind Cloudflare. A Cloudflare Tunnel is a different
case — its peer is `cloudflared`, not a Cloudflare edge, so it needs its own
`set_real_ip_from` entry; see `DOCKER.md`.

Never expose the API directly with an unscoped `trustProxy`: a client could
then forge `X-Forwarded-For`, making `request.ip` attacker-controllable and
defeating rate limiting and login-lockout scoping. If you must run without
nginx, keep `trustProxy` scoped to the proxy's subnet.

Security-sensitive behavior belongs at the boundary where it can be enforced:

- authentication and authorization in shared API guards/services;
- schema validation at routes;
- typed errors in services and centralized response mapping;
- session, email, and login rate limits in the API;
- CSP, security headers, secret checks, CodeQL, and secret scanning in the
  deployment/CI layers.

## Current strengths

- The frontend/API data-flow migration is complete: no old full-dataset view
  filtering or client-side search scorer remains.
- The task service has been decomposed into focused query, write, retention,
  policy, recurrence, and mapping modules behind a compatibility façade.
- Preferences are centralized in `PreferencesStore` rather than scattered
  `localStorage` access.
- Error handling, rate limiting, auth hardening, database hygiene, and Docker
  hardening have received focused follow-up work.
- API route tests now cover auth, tasks, projects, sections, labels, calendar,
  search, notifications, profile, health, root, and OpenAPI behavior.
- The release pipeline publishes pre-built images and gates publishing on CI.
- The project has a credible contributor path through setup documentation,
  issue templates, OpenAPI, and automated checks.

## Known risks and technical debt

These are architectural observations, not a second roadmap. Create or update
the corresponding GitHub Issue when work is ready to be prioritized.

### 1. A few UI timers are deliberate but deserve scrutiny

Timers remain for the loading indicator's minimum display duration, the change
password success close, and toast lifecycle. These are now explicit UX
policies rather than accidental synchronization, but they should stay covered
by behavior tests and must not become substitutes for state modeling. The
original failure modes are the reason this is tracked: a fixed 2000ms modal
close timer was too short on slow devices (the success message vanished before
it was read) and felt laggy on fast connections, which is exactly the kind of
UX regression fixed-duration timers cause.

### 2. Input validation should remain uniform

The API has route schemas and typed domain errors, but every new query/body
field needs runtime validation—not just TypeScript types. In particular,
timezone, enum, pagination, and free-text limits should be reviewed whenever a
route evolves.

### 3. Self-hosting remains the product's largest operational risk

Installation, upgrades, backups, restore, email configuration, and migration
recovery matter as much as feature breadth. Docker images and smoke tests help,
but changes to deployment behavior should include a documented upgrade and
rollback story.

### 4. Ownership and contributor concentration

The project still has a high single-maintainer concentration. This is less a
code smell than a continuity risk. Documentation, small well-scoped Issues,
and reviewable changes are the best current mitigation.

### 5. `katex` and `marked-katex-extension` must remain installed for `ngx-markdown`

Yotara does not enable KaTeX math rendering (`provideMarkdown()` is called with
no options and no template sets `[katex]`), and both packages have zero source
references. They are still required `devDependencies` in
`apps/frontend/package.json` because `ngx-markdown` dynamically runs
`import(/* @vite-ignore */ 'marked-katex-extension')`, which Angular's esbuild
step downlevels to a multiline `yield import(\n  /* @vite-ignore */\n  "marked-katex-extension"\n)`
that breaks `vite:import-analysis` under `ng serve` (crashing `/login` in local
dev and E2E). `marked-katex-extension` in turn statically calls
`require('katex')`, and the legacy Webpack Karma builder also tried to resolve
both statically. Do not remove either package until `ngx-markdown` is replaced
(e.g. with direct `marked` + `DOMPurify`) or the dev server stops failing on
that import. Note also that `marked-katex-extension@5.1.10` declares
`peerDependencies.katex: '>=0.16 <0.18'`, so avoid bumping `katex` past the
range `marked-katex-extension` expects without testing `ng serve` (and note
`katex@0.18.11` was deprecated as accidentally published with breaking changes).

## Architectural themes

The architectural implications behind current work. Issue numbers deliberately
live on the [roadmap board](https://github.com/users/apauldev/projects/1) and in
Issues rather than here, so this document cannot drift out of sync with them.

| Theme | Architectural implication |
|---|---|
| Frontend decomposition | Keep API clients, view state, shell chrome, templates, and date utilities separable without reintroducing duplicated filtering logic. |
| API boundary quality | Keep auth bridging, CORS, validation, and structured errors centralized and tested at the boundary. |
| Query and data scalability | Prefer SQL filtering, sorting, batching, and bounded pagination; protect the request/response contract with per-view integration tests. |
| Deployment and observability | Keep releases reproducible and make coverage, image risk, bundle growth, and production request context visible. |
| Product model and UX | Document the meaning of `done`, `archived`, and search results before adding more workflow concepts (`simpleMode` semantics are documented below). |
| Team-mode boundary | Preserve workspace-scoped seams in new code, while keeping personal mode the supported center of gravity. |

Future features such as data import, read-only project sharing, project-level
collaboration, task duplication, bulk actions, and PWA support are product Issues,
not architectural commitments. They should not change the core system shape
without an explicit design decision.

### Task `simpleMode` semantics

`tasks.simple_mode` (boolean, DB default `false`) is a per-task **"unscheduled / no due date"** flag — it does **not** hide notes, priorities, labels, subtasks, projects, or recurrence:

- **Create (`POST /tasks`):** `simpleMode: true` strips `dueDate` and `dueTime` (`apps/api/src/services/task-policy.ts`). Subtasks created with the parent inherit its `simpleMode` value.
- **Update (`PATCH /tasks/:id`):** an explicit `simpleMode: true` clears `dueDate` and `dueTime` to `null`. Omitting `simpleMode` while supplying a non-empty `dueDate` automatically flips `simpleMode` to `false` so scheduling a task is never silently dropped (`apps/api/src/services/task-write-service.ts`).
- **CSV import/export:** exported as `Yes`/`No`; imports reject rows where `simpleMode: true` is paired with a `dueDate` or `dueTime`.
- **Frontend modal default:** initialized to `task?.simpleMode ?? !initialDueDate`, so new undated tasks start with `simpleMode: true` and show the **Simple mode** pill when context metadata is displayed. Entering a due date turns it off; turning it on clears and disables the due date and due time pickers.
- **Relationship to `Inbox` / `done` / `archived`:** `simpleMode` does not control completion or archiving; undated, incomplete, unfiled tasks appear in `Inbox` regardless of whether `simpleMode` is toggled manually. User-facing overview lives in `apps/frontend/public/help-content/personalize.md`.

## Testing and verification policy

- Service tests cover domain rules and transaction behavior.
- Route tests cover authentication, validation, status codes, and response
  contracts.
- Frontend component tests assert rendered behavior and public interactions;
  avoid reaching into private fields with `as any`.
- Playwright tests cover user journeys and deployment-facing behavior.
- OpenAPI tests should be updated with route contract changes.
- A checklist item that says “verify” should become an automated test when the
  behavior is important enough to preserve.

The standard local verification command is:

```bash
pnpm typecheck
pnpm test
pnpm lint
```

## Planning and documentation policy

Do not add a sprint plan, backlog table, or "recently completed" checklist
here.

- GitHub Issues and the [Yotara Roadmap Project](https://github.com/users/apauldev/projects/1)
  own priority, status, and sequencing.
- `CHANGELOG.md` owns release-level completed work.
- `docs/ARCHITECTURE.md` (this document) owns durable architecture,
  constraints, and risks.
- `CONTRIBUTING.md`, `testing.md`, and `docs/RELEASING.md` own contributor and
  release procedures.
- `DOCKER.md` and `docs/CONFIGURATION.md` own deployment and configuration.
- `docs/AUDIT-BACKLOG.md` and `docs/ROADMAP-TODO.md` track consolidated remaining audit items and future roadmap candidates.

When a GitHub Issue changes an architectural decision, update this document in
the same change. When an Issue only tracks implementation work, leave this
document alone.

## Engineering principles

- Services fetch; components compose.
- The server owns query semantics; the client owns interaction and display.
- Use shared types and helpers instead of parallel local contracts.
- Keep multi-table writes transactional.
- Treat security assumptions as deployment documentation, not hidden magic.
- Separate behavior fixes from pure refactors when practical.
- Prefer a small, tested boundary over a clever abstraction.
- Keep the personal experience calm by default.
