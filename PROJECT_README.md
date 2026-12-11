# Yotara Technical Reference

The technical companion to the main repository page. For the product overview, start with [`README.md`](./README.md).

This document covers the shape of the codebase and how to work in it. Setup lives in [docs/INSTALL.md](./docs/INSTALL.md), configuration in [docs/CONFIGURATION.md](./docs/CONFIGURATION.md), and architectural decisions in [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

## Overview

Yotara is a TypeScript pnpm monorepo with four workspaces:

- `apps/frontend` — Angular 22 application (standalone components, signals, lazy routes)
- `apps/api` — Fastify API with Better Auth and SQLite
- `apps/yotara-website` — static marketing site, deployed to yotara.website
- `packages/shared` — shared domain types, DTOs, and the auth client

```text
Angular frontend (apps/frontend, :4200 / nginx :8080)
  ├─ route guards, personal/team shells, pages, shared UI
  ├─ services and signals for client state
  └─ @yotara/shared domain/auth package
          │ HTTP + session cookies
          ▼
Fastify API (apps/api, :3000)
  ├─ auth bridge (Better Auth), CORS, CSRF, rate limits
  ├─ route schemas and OpenAPI (/docs)
  └─ domain services + Drizzle ORM
          │
          ▼
SQLite database (WAL mode, single-writer immediate transactions)
```

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full architectural reference.

## Where to look

| Question | Document |
|:---|:---|
| How do I run this locally? | [docs/INSTALL.md](./docs/INSTALL.md) |
| What does this environment variable do? | [docs/CONFIGURATION.md](./docs/CONFIGURATION.md) |
| Why is it built this way? | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) |
| How do I test it? | [testing.md](./testing.md) |
| How do I deploy it? | [DOCKER.md](./DOCKER.md) |
| How do I run without an email provider? | [docs/LOCAL-ACCOUNTS.md](./docs/LOCAL-ACCOUNTS.md) |
| How do releases work? | [docs/RELEASING.md](./docs/RELEASING.md) |

## Frontend

The Angular application contains:

- Login, sign-up, email verification, and password reset flows — plus Private instance mode (`LOCAL_ACCOUNTS=true`) with username-only sign-in and an inline admin-reset notice
- Auth and onboarding guards, with workspace-mode routing and a six-step startup wizard (identity/photo, theme, workflow defaults, starter projects & labels, quick-add tips, first task)
- Personal shell with task list (Inbox, Today, Upcoming), calendar (`/calendar`), projects (`/projects`, `/projects/:id`), labels (`/labels`), archive/completed (`/archive`), search (`/search`), notifications (`/notifications`), and settings (`/settings`)
- Team shell with a dashboard
- Quick-capture bar (`#label`, `@project`, `!priority`, natural-language dates) and task detail modal for create and edit, including subtasks and recurrence
- Projects with `Project` vs `Ongoing area` kinds, target dates, Markdown descriptions, sections, completion/archival, pinning, and manual ordering
- Inbound read-only ICS calendar sync displayed alongside tasks on Today and Calendar
- Recurring tasks (daily, weekly, monthly, yearly) with month-end and leap-year handling
- Icon-first labels with a single management surface, pinned labels, merge, and quick-create from capture or the task modal
- Multi-label assignment and server-side task-list filtering (`?labels=id1,id2`, Any/All)
- Simple Mode per task and optional Daily Clarity / Yotara Journal prompts
- 9 color themes with dark mode (Floral Blossoms light, Ember Hearth warm dark)
- Markdown descriptions with a format toolbar and sanitized preview
- Full-text search across tasks, projects, and labels
- Global, task-list, and calendar keyboard shortcuts with a `?` help modal
- Data export (JSON and CSV) from settings

### Routes

`apps/frontend/src/app/app.routes.ts` is authoritative. Broadly, the shape is:

| Area | Routes | Notes |
|:---|:---|:---|
| Auth | `/login`, `/verify-email`, `/forgot-password`, `/reset-password` | `/verify-email` has no auth guard, because the emailed link is opened before a session exists. In Private instance mode (`LOCAL_ACCOUNTS=true`), signup is hidden and `/forgot-password` / `/reset-password` show an admin-contact message. |
| Onboarding | `/onboarding` | Six-step startup wizard guarded by `authGuard` and `onboardingGuard` |
| Personal shell | `/tasks`, `/calendar`, `/projects`, `/projects/:id`, `/labels`, `/archive`, `/settings`, `/notifications`, `/search` | Selected by `personalModeMatchGuard` |
| Team shell | `/dashboard` | Selected by `teamModeMatchGuard`; team mode is not yet a complete feature |
| Fallback | `**` | Animated 404 page |

`/inbox`, `/today`, and `/upcoming` are legacy paths that redirect into `/tasks` with a `view` query parameter.

## Backend

The Fastify API has a route → service → database shape. Route handlers validate input and delegate; services own queries, transactions, recurrence, and notifications.

### API reference

The endpoint reference is **generated from the route schemas** — read it from a running instance rather than from a hand-maintained list:

- Swagger UI: `http://localhost:3000/docs`
- Raw spec: `http://localhost:3000/docs/openapi.json`

```bash
pnpm docs:check    # Validate the spec against the routes
pnpm docs:export   # Export the spec to a file
```

Authentication is session-cookie based via Better Auth. Every application route except `/`, `/health`, and `/config` requires a session. When `LOCAL_ACCOUNTS=true`, `GET /config` advertises `accountMode: 'local'`, `RESEND_API_KEY` is optional, public signup/verify/reset endpoints return `403`, and accounts are provisioned via `pnpm user:manage` (`apps/api/dist/scripts/manage-user.js` in Docker).

### Development conventions

- Add JSON Schemas with the `withJsonResponse()` helper so the OpenAPI spec stays accurate
- Keep handlers thin; put logic in `apps/api/src/services/`
- Add route tests **colocated** with the route (`src/routes/<resource>.test.ts`)
- Use typed `AppError` subclasses; never `throw new Error('...')`

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full feature recipe and engineering principles.

## Data model

The Drizzle ORM view of the schema is defined in [`apps/api/src/db/schema.ts`](./apps/api/src/db/schema.ts), which is authoritative for field names, types, and nullability as seen by queries. The runtime authority is the bootstrap and upgrade guards in [`apps/api/src/db/client.ts`](./apps/api/src/db/client.ts); a test checks that their table and column names agree.

| Group | Tables |
|:---|:---|
| Better Auth | `user`, `session`, `account`, `verification` |
| Application | `projects`, `project_sections`, `tasks`, `labels`, `task_labels`, `calendar_sources`, `calendar_events`, `notifications` |
| Operational | `email_sends`, `blocked_ips`, `login_attempts` |

Tasks support soft delete (`deletedAt`) and an `archived` status distinct from `done`. Projects support completion (`completedAt`), archival (`archivedAt`), soft delete (`deletedAt`), and legacy Inbox retirement (`retiredAt`). Connected `calendar_sources` encrypt private feed URLs at rest.

The API bootstraps the SQLite schema on startup and enables WAL mode, so a fresh clone needs no migration step. The database defaults to `./data/yotara.db` locally.

Drizzle config:

- [`apps/api/drizzle.config.ts`](./apps/api/drizzle.config.ts) — config for Drizzle Studio (local inspection only)

```bash
pnpm --filter @yotara/api db:studio     # Inspect the data
```

## API examples

All task endpoints require a session cookie. The cookie name depends on your Better Auth setup; the examples below use the default.

### Create a task

```bash
curl -X POST http://localhost:3000/tasks \
  -H "Content-Type: application/json" \
  -b "better-auth.session_token=YOUR_TOKEN" \
  -d '{
    "title": "Write docs",
    "status": "today",
    "priority": "high"
  }'
```

### List tasks with filters

```bash
curl "http://localhost:3000/tasks?page=1&pageSize=10&status=today&priority=high" \
  -b "better-auth.session_token=YOUR_TOKEN"
```

### Update a task

```bash
curl -X PATCH http://localhost:3000/tasks/TASK_ID \
  -H "Content-Type: application/json" \
  -b "better-auth.session_token=YOUR_TOKEN" \
  -d '{ "completed": true, "priority": "low" }'
```

### Create a project

```bash
curl -X POST http://localhost:3000/projects \
  -H "Content-Type: application/json" \
  -b "better-auth.session_token=YOUR_TOKEN" \
  -d '{ "name": "Documentation", "color": "teal" }'
```

### Create a label

```bash
curl -X POST http://localhost:3000/labels \
  -H "Content-Type: application/json" \
  -b "better-auth.session_token=YOUR_TOKEN" \
  -d '{ "name": "urgent", "color": "#e74c3c" }'
```

## Code quality

- ESLint flat config: [`eslint.config.mjs`](./eslint.config.mjs)
- Prettier: [`.prettierrc.json`](./.prettierrc.json)
- Husky pre-commit runs lint-staged (eslint --fix + prettier --write)
- Husky commit-msg runs commitlint
- Frontend lint additionally runs stylelint over CSS and SCSS

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Runtime footprint (Docker on EC2)

Sampled on the live self-hosted EC2 deployment on 2026-12-11 (Docker image sizes and live container RSS; version from [`package.json`](./package.json)):

| Service | Image size | Live RAM usage |
|:---|---:|---:|
| **API** (`apauldev2/yotara-api`) | 457 MB | ~75 MiB |
| **Frontend** (`apauldev2/yotara-frontend`, nginx) | 105 MB | ~4 MiB |
| **Total** | **~562 MB** | **~80 MiB** |

The two-container stack runs comfortably on a 512 MB RAM host.

## Local development notes

- The frontend binds to `0.0.0.0:4200` and the API to `0.0.0.0:3000`
- Auth uses session cookies and browser-based flows
- Onboarding stores the workspace mode in `localStorage` through `PreferencesStore`
- Drizzle Studio is for local inspection only
- If the frontend and API run on different origins, update `APP_BASE_URL`, `TRUSTED_ORIGINS`, and `CORS_ORIGIN` together — see [docs/CONFIGURATION.md](./docs/CONFIGURATION.md)
