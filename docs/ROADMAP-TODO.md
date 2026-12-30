# Roadmap & Feature Todo List

Consolidated backlog of unbuilt features, performance work, and UI polish items to pick and prioritize for Yotara's roadmap (current version in [`package.json`](../package.json)).

> **Companion backlog:** Security, launch-hardening, code-quality, bug, and UX-audit items live in [docs/AUDIT-BACKLOG.md](./AUDIT-BACKLOG.md).

---

## 1. Personal-Mode Finish Line (Unbuilt Items)

> Core project lifecycle, ongoing areas, pinning, manual order, sections, and browser-side data import already shipped. From the personal-mode completion bar, **Read-Only Sharing** remains below; the capture-and-completion daily-loop items are still open and tracked in [docs/AUDIT-BACKLOG.md](./AUDIT-BACKLOG.md) §4.1.

### 1.1 Read-Only Project Sharing (`/p/:slug#:secretKey`)
- [ ] **Threat model & schema:** Add share slug/secret hash fields on `projects` (128-bit cryptographic entropy), treat share URL as a bearer credential, and revoke active shares immediately on project archive/delete.
- [ ] **Zero-knowledge fragment & headers:** Keep secret in URL hash (`#secretKey`, sent via `X-Yotara-Share-Key` header so servers/logs/referrers never see it), enforce `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex`, `Referrer-Policy: no-referrer`, and `robots.txt` disallow on `/p/` / `/shared/`.
- [ ] **Optional PIN gate:** Optional 4-digit passcode prompt for sensitive shared projects with rate-limited public read endpoint and generic `404` on invalid/revoked links.
- [ ] **Owner & viewer UI:** Owner toggle, copy link, regenerate, and revoke controls in `PersonalProjectModalComponent`; distraction-free read-only `/p/:slug` page showing project info, progress (for finite projects), tasks, notes, and subtle attribution.

---

## 2. Project-Based Team Mode (Supersedes Org Workspaces)

> Lightweight collaboration at the **project** level rather than separate company workspaces, billing seats, or Jira-style workflows. Keep personal mode primary and clutter-free.

- [ ] **Phase 1 — Read-only external sharing:** Ship §1.1 above so non-registered stakeholders can follow project progress.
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
  - [x] Personal access tokens (`api_tokens`) & in-process stateless Streamable HTTP MCP server (`/mcp`) shipped (Phase 1 & Phase 2, **experimental**).
  - [ ] Outbound webhooks (`task.created`, `task.completed`, `task.assigned`).
  - [ ] MCP follow-ups (deferred post-MVP):
    - [ ] **Phase 3 — OAuth 2.1 for cloud/mobile connectors:** unlocks ChatGPT web/mobile and Gemini web/mobile Connected Apps connectors via Better Auth OAuth 2.1 + PKCE (`S256`), RFC 9728 Protected Resource Metadata, RFC 8414, RFC 8707, CIMD/DCR, Angular consent UI, and `/.well-known/*` nginx routes (keeping PATs alongside OAuth).
    - [ ] **Phase 4 — Optional BYOK in-app AI:** Off-by-default OpenAI-compatible endpoint setting with encrypted key storage and preview-before-write UX.
    - [ ] Add `batch_create_tasks` MCP tool (atomic transaction, bounded batch size, strict `projectId`/`labels`/`tz` checks, scope-redacted responses) so multi-task plans don't require N sequential `create_task` calls.
    - [x] Add `update_project` MCP tool wrapping `updateProjectForOwner` (target date, description, name, etc.) so projects can be corrected after creation.
    - [ ] Optional `structuredContent` / `outputSchema` support on MCP tool results, optional thin `stdio` bridge package, and live interactive CLI client verification (Claude Code / Cursor) through nginx.
    - [ ] Decide whether `inbox_triage` should query `status: 'inbox', completed: false` (current behavior) or unfiled/undated `view: 'inbox'`.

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
- [x] ~~Replace remaining hardcoded semantic colors (`#dd8b4c`, `#84a4f6`, `#c97c46`, etc.) with named tokens (`--status-overdue`, `--status-complete`, etc.).~~
- [ ] Normalize uppercase micro-label styles (`eyebrow`, section heading, chip text), shared chip variants (priority/status/meta/labels), modal design language, and repeated card/empty-state patterns.
- [ ] Add subtle, centralized motion durations/easings.

### 4.2 Controls, Layout & Density
- [ ] Define consistent interaction states (`default/hover/focus/active/disabled/loading/success/error`) and explicit `:focus-visible` rings everywhere without unreplaced `outline: none` (global rule + `102` component rules exist; `21` `outline: none` declarations remain, some unreplaced such as `login.component.scss:161`).
- [ ] Ensure `44px` minimum touch targets on icon-only actions in ~~topbar, task rows, and quick-actions menu~~ (done via `2.75rem` rules); remaining: `calendar-task-chip` (`2.4rem`) and section tools audit.
- [ ] Add/finish compact density mode (card/list height reductions), align topbar grid rhythm at wide widths, and verify sticky controls (FAB, drawers) never occlude content across `320/375/768/1024/1280+`.
- [ ] Audit dark-theme parity screen-by-screen, empty/loading/error states, confirmation dialogs, and global search styling.

### 4.3 UI Verification & Regression Prevention
- [ ] Create a per-screen QA checklist (contrast WCAG AA light/dark, focus, keyboard, responsive, states, density).
- [ ] Add automated `axe` accessibility checks to CI/local test scripts.
- [ ] Add visual regression snapshots for core screens (Inbox, Today, Upcoming, Project Detail, Task Modal, Login).
