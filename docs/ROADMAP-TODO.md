# Roadmap & Feature Todo List

Consolidated backlog of unbuilt features, performance work, and UI polish items to pick and prioritize for Yotara's roadmap (current version in [`package.json`](../package.json)).

> **Companion backlog:** Security, launch-hardening, code-quality, bug, and UX-audit items live in [docs/AUDIT-BACKLOG.md](./AUDIT-BACKLOG.md).

---

## 1. Personal-Mode Finish Line (Unbuilt Items)

> Core project lifecycle, ongoing areas, pinning, manual order, and sections already shipped. From the personal-mode completion bar, **Data Import** and **Read-Only Sharing** remain below; the capture-and-completion daily-loop items are still open and tracked in [docs/AUDIT-BACKLOG.md](./AUDIT-BACKLOG.md) §4.1.

### 1.1 Browser-Side Data Import (`Settings → Import data`)
- [ ] **Local CSV parser & limits:** Parse UTF-8 BOM, CRLF, quoted commas, escaped quotes, and multiline cells strictly in the browser (e.g. `papaparse` behind an import service; raw CSV never uploaded, logged, or persisted). Enforce client bounds (e.g. 5 MB / 10,000 rows / 100 columns / 16,384 chars per cell).
- [ ] **Generic CSV mapper:** Header alias suggestions (`title` required, `description`, `dueDate` with explicit `YYYY-MM-DD` / `MM/DD/YYYY` / `DD/MM/YYYY`, `dueTime`, `priority`, `completed`, `project`, `labels` with delimiter, 1-level `parent`, `recurrenceRule`), sample preview, and unmapped-column reporting.
- [ ] **Todoist project CSV preset:** Detect `TYPE`, `CONTENT`, `INDENT`, `PRIORITY`, `DATE`, skip `section`/`note` rows with counts, map priorities (`1→high`, `2→medium`, `3/4→low`), resolve 1-level subtask hierarchy, and clearly state Todoist export omissions (completed tasks, Inbox, assignees, comments).
- [ ] **Preview & confirmation UI:** Guided 4-step modal in Settings (one CSV per session; show counts, warnings, unsupported fields, and sample normalized tasks before writing).
- [ ] **Atomic import API:** Authenticated endpoint validating normalized payload size/fields/ownership, creating/reusing projects & labels and inserting parents before children in one transaction, with idempotency key for safe retries and CSV export formula-injection protection.

### 1.2 Read-Only Project Sharing (`/p/:slug#:secretKey`)
- [ ] **Threat model & schema:** Add share slug/secret hash fields on `projects` (128-bit cryptographic entropy), treat share URL as a bearer credential, and revoke active shares immediately on project archive/delete.
- [ ] **Zero-knowledge fragment & headers:** Keep secret in URL hash (`#secretKey`, sent via `X-Yotara-Share-Key` header so servers/logs/referrers never see it), enforce `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex`, `Referrer-Policy: no-referrer`, and `robots.txt` disallow on `/p/` / `/shared/`.
- [ ] **Optional PIN gate:** Optional 4-digit passcode prompt for sensitive shared projects with rate-limited public read endpoint and generic `404` on invalid/revoked links.
- [ ] **Owner & viewer UI:** Owner toggle, copy link, regenerate, and revoke controls in `PersonalProjectModalComponent`; distraction-free read-only `/p/:slug` page showing project info, progress (for finite projects), tasks, notes, and subtle attribution.

---

## 2. Project-Based Team Mode (Supersedes Org Workspaces)

> Lightweight collaboration at the **project** level rather than separate company workspaces, billing seats, or Jira-style workflows. Keep personal mode primary and clutter-free.

- [ ] **Phase 1 — Read-only external sharing:** Ship §1.2 above so non-registered stakeholders can follow project progress.
- [ ] **Phase 2 — Project membership (`project_members`) & task assignee (`assigneeId`):**
  - [ ] Add `owner` / `member` roles with project invite/leave/remove flows and a **Shared with me** view without switching workspaces.
  - [ ] Add nullable `tasks.assignee_id` (`ON DELETE SET NULL`), assignee selector on shared-project tasks, compact avatar/initials badge on task rows, and member-removal unassignment.
  - [ ] Surface assigned shared tasks in **Today**, **Upcoming**, and an **Assigned to me** filter, with assignment notifications.
- [ ] **Phase 3 — Task & project comments + `@` mentions:**
  - [ ] Add `comments` (task-scoped and project-scoped) using sanitized Markdown, timestamps, `(edited)` indicator, author/owner edit & delete, and row `commentsCount` badges.
  - [ ] Add `@` member autocomplete scoped strictly to project members, persisting mentioned user IDs and delivering in-app notifications (plus optional email alerts if mail is configured).
- [ ] **Phase 4 — Cross-user concurrency & export polish:** Validate SQLite write contention under small-team polling and include assignee/comments in exports where appropriate.
- [ ] **Optional future team/power extensions (pick if wanted):**
  - [ ] Optional list/board toggle on projects (fixed status columns, no custom workflows).
  - [ ] Personal API tokens & webhooks (`task.created`, `task.completed`, `task.assigned`).

---

## 3. Performance & Offline / PWA

> Bundle cuts, Font Awesome removal on auth, `inlineCritical`, budgets, and removing `PreloadAllModules` already shipped in PR #462.

- [ ] **Measurement harness (`Phase 0`):** Add a reproducible headless-Chrome CDP script recording TTFB, DCL, full load, LCP, resource count, and initial JS closure budget in CI.
- [ ] **Static prerendering for public/auth routes (`Phase 1`):** Evaluate `@angular/ssr` with `outputMode: "static"` (`RenderMode.Prerender` for `/login`, `/forgot-password`, `/reset-password`, `/verify-email`; `RenderMode.Client` for `**`), guard browser-only bootstrap calls (`afterNextRender`, `DOCUMENT`), and verify nginx `try_files` + `no-store` HTML caching.
- [ ] **Zoneless migration (`Phase 5`):** Incrementally audit/convert remaining `Eager` components where needed and evaluate removing `zone.js` (~36 KB savings) once templates rely cleanly on signals.
- [ ] **PWA (`#434`):** Add web app manifest, Angular service worker (`ngsw`), `SwUpdate` prompt, and nginx cache rules for an installable + offline-capable shell.

---

## 4. UI Polish & Design System (`apps/frontend`)

> The 7 accessibility items at the bottom of the prior polish list are already completed; the design-system, visual consistency, and QA items below remain.

### 4.1 Design Tokens & Visual System
- [ ] Create a single UI token map (color, spacing on a 4/8 scale, radius, elevation tiers `elevation-1/2/3`, typography scale `display/h1/h2/body/caption/overline`) and replace ad-hoc component values.
- [ ] Replace remaining hardcoded semantic colors (`#dd8b4c`, `#84a4f6`, `#c97c46`, etc.) with named tokens (`--status-overdue`, `--status-complete`, etc.).
- [ ] Normalize uppercase micro-label styles (`eyebrow`, section heading, chip text), shared chip variants (priority/status/meta/labels), modal design language, and repeated card/empty-state patterns.
- [ ] Add subtle, centralized motion durations/easings.

### 4.2 Controls, Layout & Density
- [ ] Define consistent interaction states (`default/hover/focus/active/disabled/loading/success/error`) and explicit `:focus-visible` rings everywhere without unreplaced `outline: none`.
- [ ] Ensure `44px` minimum touch targets on icon-only actions in topbar, task rows, and section tools.
- [ ] Add/finish compact density mode (card/list height reductions), align topbar grid rhythm at wide widths, and verify sticky controls (FAB, drawers) never occlude content across `320/375/768/1024/1280+`.
- [ ] Audit dark-theme parity screen-by-screen, empty/loading/error states, confirmation dialogs, and global search styling.

### 4.3 UI Verification & Regression Prevention
- [ ] Create a per-screen QA checklist (contrast WCAG AA light/dark, focus, keyboard, responsive, states, density).
- [ ] Add automated `axe` accessibility checks to CI/local test scripts.
- [ ] Add visual regression snapshots for core screens (Inbox, Today, Upcoming, Project Detail, Task Modal, Login).
