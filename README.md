# Yotara

<div align="center">

<img src="./docs/assets/yotara-logo.svg" alt="Yotara logo" width="100" />

<img src="./docs/assets/yotara-banner.svg" alt="Yotara banner" />

## A calm, self-hosted task manager

Yotara helps focused people capture tasks, plan their week, and finish without the noise.

[Quick Start](#quick-start) &nbsp;·&nbsp; [Docs](./PROJECT_README.md) &nbsp;·&nbsp; [Help](https://yotara.website/help) &nbsp;·&nbsp; [Demo](https://yotara.website)

<br />

<a href="https://github.com/apauldev/Yotara/actions"><img src="https://img.shields.io/github/actions/workflow/status/apauldev/Yotara/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI&color=3E7B63" alt="CI" /></a>
<a href="https://codecov.io/gh/apauldev/Yotara"><img src="https://img.shields.io/codecov/c/github/apauldev/Yotara?style=for-the-badge&logo=codecov&logoColor=white&color=7BA58D" alt="Coverage" /></a>
<a href="https://github.com/apauldev/Yotara/releases"><img src="https://img.shields.io/github/v/release/apauldev/Yotara?style=for-the-badge&logo=github&color=173F35" alt="Release" /></a>
<a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-7BA58D?style=for-the-badge&logo=opensourceinitiative&logoColor=white" alt="License" /></a>
<a href="https://github.com/apauldev/Yotara/security"><img src="https://img.shields.io/badge/security-CodeQL-1C5D4B?style=for-the-badge&logo=github&logoColor=white" alt="Security" /></a>
<a href="https://github.com/apauldev/Yotara/graphs/contributors"><img src="https://img.shields.io/github/contributors/apauldev/Yotara?style=for-the-badge&color=24473c" alt="Contributors" /></a>
<a href="https://github.com/apauldev/Yotara"><img src="https://img.shields.io/github/stars/apauldev/Yotara?style=for-the-badge&logo=github&color=B7D3C3&logoColor=173F35" alt="Stars" /></a>
<a href="https://yotara.website"><img src="https://img.shields.io/badge/website-yotara.website-173F35?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Website" /></a>
<a href="./PROJECT_README.md"><img src="https://img.shields.io/badge/docs-Project%20Guide-24473c?style=for-the-badge&logo=readme&logoColor=F7F6F2" alt="Project Guide" /></a>
<a href="./docs/ARCHITECTURE.md"><img src="https://img.shields.io/badge/architecture-Deep%20Dive-3E7B63?style=for-the-badge&logo=bookstack&logoColor=white" alt="Architecture" /></a>
<a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributing-welcome-7BA58D?style=for-the-badge&logo=github&logoColor=white" alt="Contributing" /></a>
<a href="https://github.com/apauldev/Yotara/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22"><img src="https://img.shields.io/badge/good_first_issues-hello-173F35?style=for-the-badge&logo=github&logoColor=white" alt="Good first issues" /></a>

</div>

---

## Screenshots

<p align="center">
  <img src="./apps/yotara-website/assets/today.webp" alt="Yotara today view" width="48%" />
  <img src="./apps/yotara-website/assets/project2.webp" alt="Yotara project detail view" width="48%" />
</p>

<p align="center">
  <img src="./apps/yotara-website/assets/inbox.webp" alt="Yotara inbox view" width="48%" />
</p>

<p align="center">
  <img src="./apps/yotara-website/assets/capture.webp" alt="Yotara quick capture with natural-language dates" width="80%" />
</p>

<p align="center"><sub><i>A calm, settled personal-mode experience.</i></sub></p>

---

## Who it's for

**Perfect for**

- Personal planning and daily focus
- Students, teachers, and researchers
- Consultants and freelancers
- Anyone who wants to self-host their task manager

**Not ideal for**

- Scrum or SAFe organizations
- Enterprise portfolio management
- Heavy Agile workflows

---

## What to expect

- Built for personal planning and daily focus, not enterprise portfolio management.
- Personal workspaces are the complete experience today; team mode is still early.
- Self-hosted with SQLite, so your tasks and calendar connections stay on infrastructure you control.
- Responsive layouts support desktop and phone use.

---

## Why Yotara?

Not another todo app. Not another project management suite. Something in between that respects your attention.

| Instead of... | You get... |
|:---|---|
| **Hosted task managers** (Todoist, TickTick) — polished but SaaS, subscription fatigue, your data on their servers | Self-hosted, SQLite-backed, no recurring bills, full data ownership |
| **Vikunja / Plane** — powerful but heavy, complex UI, overkill for one person | Lightweight Angular + Fastify stack, Simple Mode when you just need a list |
| **Obsidian / Notion** — infinitely flexible but infinite setup, you spend more time organizing than doing | Opinionated defaults that work out of the box. Structure without the blank-page paralysis |
| **Paper / sticky notes** — no notifications, no search, no recurring tasks | Full-text search, smart filters, recurring tasks, keyboard shortcuts — but still calm |

> **Yotara is for:** makers, writers, students, freelancers, and anyone who needs task management that stays out of the way. If you have ever felt managed by your task manager, this is the antidote.

**The Yotara experience**

- **Personal first.** Inbox, Today, and Upcoming keep the next step visible without turning your workspace into a storm of widgets.
- **Sovereign data.** Self-hosted by design on a portable SQLite + Drizzle stack, so your data, privacy, and infrastructure stay in your hands.
- **Quiet performance.** Fast interactions powered by Angular and Fastify, tuned for low-friction navigation and responsive APIs.
- **Team mode is planned.** Personal mode is the focus today; shared workspaces are a future milestone.

---

## Quick Start

Get Yotara running locally in under a minute. Requires Node `26.12.1+` and `pnpm` `10.30.3+`.

```bash
git clone https://github.com/apauldev/Yotara.git
cd Yotara
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm dev
```

`pnpm dev` starts three services in parallel from the repo root:

| Service | URL | Purpose |
|:---|:---|:---|
| **Frontend** | http://localhost:4200 | Angular dev server with hot reload |
| **API** | http://localhost:3000 | Fastify backend with auto-reload |
| **Drizzle Studio** | https://local.drizzle.studio | Database GUI for inspection |

> Note: `pnpm dev` runs three processes in parallel: `@yotara/frontend dev`, `@yotara/api dev`, and `@yotara/api db:studio` (studio is optional and only starts when available).

### Docker deployment

The stack runs behind a single nginx front on port 8080. A December 2026 sample measured ~562 MB of images (api: 457 MB, frontend: 105 MB) and ~80 MiB RAM at runtime (runs comfortably on a 512 MB host); see [PROJECT_README.md](./PROJECT_README.md#runtime-footprint-docker-on-ec2) for the measurement context.

```bash
# Generate a strong secret for signing session tokens
export BETTER_AUTH_SECRET=$(openssl rand -base64 32)

# Option A: No email provider (local accounts managed by CLI)
export LOCAL_ACCOUNTS=true

# Option B: Email verification & self-service resets via Resend (https://resend.com)
# export RESEND_API_KEY=re_your_key_here
# export EMAIL_FROM=noreply@yourdomain.com

# Build and start
docker compose up --build -d

# In local accounts mode, create your first user:
docker compose exec api node apps/api/dist/scripts/manage-user.js create --username admin --name "Admin"

# Open http://localhost:8080
```

**`BETTER_AUTH_SECRET` is mandatory.** Compose fails fast if it's unset, and the API refuses to boot with placeholders, plain-text passphrases, malformed values, or values representing fewer than 32 decoded bytes. Generate a unique canonical hex or Base64 value with `openssl rand -hex 32` or `openssl rand -base64 32`; never commit a real value.

**Choose an account mode:**
- **Local accounts mode (`LOCAL_ACCOUNTS=true`, no email provider required):** Skips `RESEND_API_KEY`, disables public signups and email resets, and lets you create/reset username accounts via `manage-user` while keeping all production security protections active. See [docs/LOCAL-ACCOUNTS.md](./docs/LOCAL-ACCOUNTS.md).
- **Email mode (default):** Requires `RESEND_API_KEY` and `EMAIL_FROM` — the API refuses to boot in production without `RESEND_API_KEY` unless `LOCAL_ACCOUNTS=true` (or `DEV_MODE=true` + `ALLOW_DEV_MODE_IN_PRODUCTION=true` for local-only evaluation). Set `EMAIL_FROM` to an address on a domain verified in your Resend account (the fallback `noreply@email.yotara.website` belongs to the maintainer's domain and will fail with your key; use `onboarding@resend.dev` when testing to your own Resend email).

For public domains, set `APP_BASE_URL`, `FRONTEND_BASE_URL`, and `TRUSTED_ORIGINS` to your `https://` URL and terminate TLS in front of port `8080` (production `Secure` cookies require HTTPS off `localhost`). See [DOCKER.md](./DOCKER.md) for full deployment details, environment variables, backups, and troubleshooting.

The stack includes security hardening by default:

- **Security headers** on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy` (single source of truth shared between the API and nginx; override once via `CONTENT_SECURITY_POLICY`)
- **Swagger UI** at `/docs` gated to localhost and private LAN ranges by default
- **Account lockout** keyed by (IP, email) — an attacker can't lock a victim from a different IP
- **Login rate limiting** with per-email attempt tracking

For the full setup guide, environment files, workspace commands, and troubleshooting, see [docs/INSTALL.md](./docs/INSTALL.md).

---

## Features

<details open>
<summary><b>Personal Productivity</b></summary>
<br />

| Feature | Description |
|:---|:---|
| **Inbox** | Capture everything now, sort later. A view of what's unfiled, not a project of its own. |
| **Today** | See tasks due today alongside events from connected calendars. Overdue work stays visible. |
| **Upcoming** | Plan your week. Tasks grouped by due date with weekly rhythm. |
| **Calendar** | Month and week views for tasks and read-only calendar events. Create or reschedule tasks from the grid. |
| **Projects** | Group work into finite Projects or Ongoing areas with sections, target dates, colors, pinning, manual order, completion, and archival. |
| **Labels** | Categorize tasks across projects with icons, colors, pinned labels, quick creation, merge, and multi-label filters. |
| **Completed** | Finished tasks land here. Clear them in bulk, restore, or permanently delete. |
| **Search** | Full-text search across tasks, projects, and labels with context highlighting. |
| **Notifications** | In-app reminders for task dates, with account and notification preferences in Settings. |

</details>

<details>
<summary><b>Smart Task Management</b></summary>
<br />

| Feature | Description |
|:---|:---|
| **Task details** | Set due dates and times, priorities, descriptions, projects, and labels. Filter by priority, project, or one or more labels. |
| **Recurring Tasks** | Daily, weekly, monthly, or yearly, including month-end and leap-year cases. |
| **Subtasks** | Break big tasks into a single level of smaller steps. |
| **Simple Mode** | Mark a task as unscheduled (clears and disables due date and due time; other fields stay available). Toggle per task. |
| **9 Themes** | Light, dark, and colorful themes, with display preferences saved in this browser. |
| **Keyboard and touch** | Global, list, and calendar keyboard shortcuts (`?` help modal), visible focus states, and touch-friendly controls for phones. |
| **Archive and recovery** | Restore archived or recently deleted work, or permanently remove it. |
| **Daily insights** | Optional Daily Clarity and Yotara Journal prompts in the task page header. |
| **In-app Help** | Bundled help center with searchable guides for capture, planning, data, and self-hosting. |

</details>

<details>
<summary><b>Calendar connections and setup</b></summary>
<br />

- **Connect an ICS feed** from Google Calendar or another ICS-compatible provider in Settings. The setup wizard also explains where to find provider links.
- **Read-only events** appear in the Calendar and Today views, with event time, location, description, and safe clickable web links.
- **Private feed URLs are protected.** Yotara encrypts them at rest, never returns them through the API, and checks destinations and redirects to prevent unsafe server-side requests.
- **Manage each source** in Settings: enable or disable it, refresh it, or remove it. Events stay separate from tasks and can only be edited in the calendar provider.
- **Choose your starting setup** in the six-step onboarding wizard, including theme, workflow defaults, starter project and labels, and optional profile photo.

</details>

<details>
<summary><b>Account and data</b></summary>
<br />

- Email mode (verification, password reset) or **Private instance** mode (`LOCAL_ACCOUNTS=true`, email-free username accounts managed via CLI), plus account preferences, profile settings, and in-app notifications.
- Export tasks (up to 10,000 at a time), projects, sections, and labels as one CSV file (`yotara-export.csv`) from Settings — with formula-injection protection — and import Yotara CSVs back or map Todoist, TickTick, and custom CSVs (experimental).
- Scoped personal access tokens and a built-in Model Context Protocol (MCP) server at `/mcp` (experimental, off by default per account) for header-capable local/desktop MCP clients and scripts (ChatGPT/Gemini web and mobile app connectors need OAuth, planned) — see [API tokens & AI assistants (MCP, experimental)](https://yotara.website/help/integrations-and-mcp).
- SQLite-backed storage and self-hosted deployment keep control of your data in your hands.

</details>

---

## Why these choices?

Yotara makes opinionated bets about its stack and deployment model. If you're curious about the reasoning:

- [Why SQLite?](https://yotara.website/blog/why-sqlite) — zero-infrastructure, trivially backup-able, fast enough for one user.
- [Why self-host?](https://yotara.website/blog/why-self-host) — your data stays on your server, no telemetry, no lock-in.
- [Designing for Focus](https://yotara.website/blog/designing-for-focus) — how the interface stays out of your way.

---

## Tech Stack

<div align="center">

| Layer | Technology |
|:---|:---|
| **Frontend** | [Angular 22](https://angular.dev) (standalone, signals, lazy routes) |
| **Backend** | [Fastify 5](https://www.fastify.io) + [TypeScript](https://www.typescriptlang.org) |
| **Auth** | [Better Auth](https://www.better-auth.com) (session cookies, CORS, CSRF) |
| **Database** | [SQLite](https://www.sqlite.org) + [Drizzle ORM](https://orm.drizzle.team) |
| **Styling** | [Tailwind CSS](https://tailwindcss.com) + CSS custom properties |
| **Icons** | [Font Awesome](https://fontawesome.com) |
| **CI/CD** | [GitHub Actions](https://github.com/features/actions) + [Docker](https://www.docker.com) |
| **Package** | [pnpm](https://pnpm.io) workspaces |

<br />

<img src="https://skillicons.dev/icons?i=angular,ts,nodejs,sqlite,tailwind,docker,githubactions" alt="Tech stack icons" />

</div>

---

## Engineering & DX

Yotara is built as a modern pnpm monorepo with shared packages, automated code quality, and consistent tooling.

- **API-first design** — fully documented OpenAPI/Swagger spec served from the Fastify backend, auto-generated.
- **Typed error system** — HTTP-status-aware error hierarchy. Meaningful 4xx responses instead of opaque 500s.
- **Docker first** — multi-stage Dockerfiles, Docker Compose, and CI smoke tests for production-ready deployment.
- **Automated releases** — semantic versioning from conventional commits. CI builds, tags, and publishes changelogs.

---

<details>
<summary><b>Project structure</b></summary>

```text
Yotara/
  apps/
    api/                Fastify + Drizzle backend
      src/
        routes/         Route handlers (tasks, projects, sections, labels, calendar, search, notifications, me)
        services/       Business logic layer
        db/             Schema, client, upgrade guards
        docs/           OpenAPI spec generation
    frontend/           Angular 22 application
      src/app/
        core/           Auth guards, services, interceptors
        features/       Feature modules (personal, onboarding, auth, help, shell, tasks, error)
        shared/         Reusable UI primitives, pipes, utils
      e2e/              Playwright specs and fixtures
    yotara-website/     Static marketing, blog, and help site (yotara.website)
  packages/
    shared/             Domain types, DTOs, CSV import/export, auth client
  docs/                 Architecture, install, configuration, backlogs
  scripts/              Dev runner, release automation, versioning
```

</details>

<details>
<summary><b>Versioning</b></summary>

Yotara follows Semantic Versioning, driven by Conventional Commits.

| Commit Type | Bump | Example |
|:---|:---:|:---|
| `feat:` | Minor | `feat: add recurring task support` |
| `fix:` | Patch | `fix: correct date overflow in February` |
| `feat!:` or `fix!:` | Major | `feat!: redesign task data model` |
| `docs:`, `refactor:`, `test:`, `chore:` | Patch | `refactor: extract PreferencesStore` |

Releases run automatically once CI passes on `main`: version bump, changelog, tag, GitHub Release, and multi-platform Docker images. See [docs/RELEASING.md](./docs/RELEASING.md) for the pipeline and troubleshooting.

</details>

---

## Contributing

Yotara is open source, and community care keeps it growing. We would love your help.

1. Start with the [Architecture Guide](./docs/ARCHITECTURE.md) to understand the lay of the land.
2. Browse [good first issues](https://github.com/apauldev/Yotara/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) to find something to work on.
3. Read the [Contributing Guide](./CONTRIBUTING.md) for setup, conventions, and PR process.

## Contributors

Yotara is built by these contributors:

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/apauldev"><img src="https://avatars.githubusercontent.com/u/6706835?v=4?s=100" width="100px;" alt="Arul"/><br /><sub><b>Arul</b></sub></a><br /><a href="https://github.com/apauldev/Yotara/commits?author=apauldev" title="Code">Code</a> <a href="https://github.com/apauldev/Yotara/commits?author=apauldev" title="Documentation">Docs</a> <a href="#design-apauldev" title="Design">Design</a> <a href="#ideas-apauldev" title="Ideas, Planning, & Feedback">Ideas</a> <a href="#maintenance-apauldev" title="Maintenance">Maintenance</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/lntutor"><img src="https://avatars.githubusercontent.com/u/1948922?v=4?s=100" width="100px;" alt="Loi Nguyen"/><br /><sub><b>Loi Nguyen</b></sub></a><br /><a href="https://github.com/apauldev/Yotara/commits?author=lntutor" title="Code">Code</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/shivansh090"><img src="https://avatars.githubusercontent.com/u/116243866?v=4?s=100" width="100px;" alt="Shivansh Vikram Singh"/><br /><sub><b>Shivansh Vikram Singh</b></sub></a><br /><a href="https://github.com/apauldev/Yotara/commits?author=shivansh090" title="Documentation">Docs</a></td>
    </tr>
  </tbody>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->

Want to see your name here? Check the [contributing guide](./CONTRIBUTING.md).

## Security

If you discover a security vulnerability, please report it privately via the [Security Policy](./SECURITY.md). Every report is taken seriously.

## License

[MIT](./LICENSE). Do what you like, just keep the license notice.

---

<div align="center">
  <br />
  <p><em>Built with care for focused work, one quiet task at a time.</em></p>
  <img src="https://capsule-render.vercel.app/api?type=rect&color=173F35&height=30&section=footer" width="100%" />
</div>
