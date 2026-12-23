# Audit & Code Quality Backlog

Consolidated open items from Yotara's security, launch-hardening, code-quality, UX, and issue-triage audits, verified against the current release (see [`package.json`](../package.json)). Everything already shipped from those audits has been removed.

> **Scope:** Security, ops hardening, code quality, open bugs, and UX/a11y polish from prior audits. Product features and future roadmap work live separately.

---

## 1. Security & Launch Hardening

### 1.1 Application & CI Security
- [ ] **Session token hashing & cookie prefix hardening:** Sessions currently enforce a 7-day idle timeout, a 30-day hard cap (`SESSION_ABSOLUTE_MAX_DAYS`), daily expired/capped pruning, and a 24-hour fresh-session check on destructive/credential ops. Remaining follow-ups: hash `session.token` at rest (via Better Auth adapter/hook) and evaluate `__Host-` / `SameSite=Strict` cookie tightening.
- [ ] **CI security & E2E gates (`CI-2`):** Remove `continue-on-error: true` from `pnpm audit --audit-level=high` in `.github/workflows/ci.yml` and cover `email-first.spec.ts` in CI.
- [ ] **Frontend spec typechecking & white-box guard (`FE-6` / `CI-2`):** Include `src/**/*.spec.ts` in `apps/frontend/tsconfig.typecheck.json`, tighten `scripts/check-whitebox-baseline.mjs` to catch aliased `(component as any)` and bracket indexing, and burn down the 78 existing `componentInstance as any` casts.

### 1.2 Beta EC2 & Infrastructure (`beta.yotara.website`)
- [ ] **Uptime + backup heartbeat:** Add an external monitor on `https://beta.yotara.website/api/health` and a missed-backup heartbeat ping in `scripts/ec2-backup.sh` / `/etc/cron.d/yotara-backup`.
- [ ] **Offsite encrypted backups + restore drill:** Configure `AGE_RECIPIENT` and `S3_BUCKET` (e.g. R2) in `/etc/cron.d/yotara-backup` (private key kept off EC2) and run `scripts/ec2-restore-test.sh` to verify restore integrity.
- [ ] **Cloudflare edge rules:** Enable Bot Fight Mode and a generous WAF rate-limit rule on `/api/auth/*` (sized for CGNAT users).
- [ ] **Server hygiene:** Set `/opt/backups` file permissions to `640`/`600`, disable `PermitRootLogin` and remove `/root/.ssh/authorized_keys`, optionally enable `ufw` default-deny, and re-run `pnpm deploy:check`.
- [ ] **Marketing site crawler policy:** Define AI-crawler rules in `apps/yotara-website/robots.txt` ~~and decide on `llms.txt`~~ (`apps/yotara-website/llms.txt` added).

---

## 2. Code Quality & Architecture Debt

### 2.1 Backend (`apps/api`)
- [ ] **OpenAPI vs. DTO contract (`BE-4`):** Contract tests now guard the emitted spec (`apps/api/src/docs/openapi.test.ts`: route coverage, `$ref` integrity, shared-enum parity incl. route parameters, example validity, representative live responses), and enum arrays are derived from `@yotara/shared`. Remaining: the domain schemas under `apps/api/src/docs/schemas/` are still hand-maintained literals — derive them from the shared DTO types (`packages/shared/src/domain.ts`) — and live-response validation still skips the remaining routes (calendar source mutations, project lifecycle/detail, section update/delete/reorder, label merge, task detail/delete/restore, import/export, notification per-id read, account/password endpoints).
- [ ] **Search mapper deduplication (`BE-6`):** Reuse `task-mapper.ts` and project mappers in `apps/api/src/routes/search.ts` instead of maintaining duplicate row mappers.
- [ ] **Standardize errors & auth guards (`BE-7`):** Standardize on `AppError` (replace the remaining `42` `sendNotFound`/`sendBadRequest` and `33` `sendUnauthorized` calls in `routes/`) and remove unreachable `if (!request.userId)` branches (`10` in `routes/tasks.ts`, `7` in `routes/notifications.ts`, `1` in `routes/search.ts`).
- [ ] **Split complexity hotspots (`BE-8`):** ~~`docs/openapi.ts` is done (97-line entry point; schemas split under `docs/schemas/`).~~ Remaining: break up `lib/calendar-parse.ts` (1,027 lines), `db/client.ts` (990), `routes/tasks.ts` (760), and `lib/calendar-fetch.ts` (719).
- [ ] **API test isolation & factories (`BE-9`):** Extract shared `createAuthedApp()` / `signUpAndGetCookie()` helpers and make `db/test-db.ts` setup explicit instead of relying on import side effects.

### 2.2 Frontend (`apps/frontend`)
- [ ] **Split god components (`FE-1`):** Extract presentational subcomponents from `settings-page` (1,189 lines; ~~`settings-data-section` extracted~~), `capture-bar` (1,337), `personal-task-card` (1,303), `personal-task-modal` (1,133), `task-quick-actions-menu` (1,065), `startup-wizard` (1,021), and `auth-shell` (775).
- [ ] **Shell deduplication & team-mode stub (`FE-3`):** Share shell primitives between `personal-shell` and `auth-shell`, and remove or replace the unused `workspaceMode: 'team'` route/shell stub (`auth-shell.component.ts` / `workspace-mode.guard.ts`).
- [ ] **Signal inputs/outputs (`FE-4`):** Incrementally migrate `@Input`/`@Output` decorators to `input()`/`output()`/`model()` (`38` signal APIs across `10` files so far; `290` decorators across `43` files remain).

### 2.3 Cross-Cutting, Tooling & CI
- [ ] **Deduplicate shared logic (`CC-1`):** Move shared avatar MIME/magic-byte validation (`apps/api/src/lib/avatar.ts` vs. `apps/frontend/src/app/shared/utils/avatar.ts`), identical `fetchRecentlyCompletedTasks$` / `getArchivedTasks` calls in `task-api.service.ts`, and duplicate hardcoded-color regex guards (`scripts/eslint-no-hardcoded-color.mjs` vs. `apps/frontend/stylelint-no-hardcoded-color.mjs`) into shared helpers.
- [ ] **Unused dependencies (`CC-2`):** Verify `ngx-markdown` dynamic import usage and remove unused `katex`, `marked-katex-extension`, and `@tailwindcss/upgrade`.
- [ ] **HTTP credentials interceptor (`CC-3`):** Centralize the `63` `withCredentials: true` options across core frontend services into an interceptor or base HTTP client.
- [ ] **E2E against production build (`TC-3`):** Run Playwright E2E against the built static bundle instead of `ng serve` + `tsx watch`, add 1 CI retry, and replace API log scraping in `global-setup.ts`.
- [ ] **Marketing site guardrails (`DC-7`):** Bring `apps/yotara-website/` under lint/format/CI checks and reduce duplicated nav/footer HTML in static pages (~~shared layout helpers in `scripts/website-layout.mjs` and `website:content:check` script exist for generated blog/help pages~~; not yet wired into CI).
- [ ] **Markdown format check (`TC-5`):** Remove `*.md` from `.prettierignore` or add a docs formatting check in CI.

---

## 3. Open Bugs & Small Hygiene

- [ ] **Unverified legacy login error (`#399`):** `handleFailedSignIn` in `apps/api/src/plugins/auth-bridge.ts:127-130` returns `'Invalid email or password.'` / `'Invalid username or password.'` even when Better Auth rejects with `EMAIL_NOT_VERIFIED` for unverified legacy accounts (`emailVerified = 0`).
- [ ] **Reset-link expiry mismatch (`#371`):** `dev-reset-store.ts` expires dev links in 10 minutes while production reset tokens last 1 hour (`resetPasswordTokenExpiresIn: 3600` in `auth.ts`, matching the email copy) and a dev-only line in `forgot-password.component.ts` still says "15 minutes" — align the dev store and its copy, or document the different windows.
- [ ] **Recurring `"every other <X> on <day>"` parser (`#394`):** `RECURRING_BEFORE_PATTERN` in `task-due-date-parser.ts` misses non-adjacent `"every other ... on <day>"` phrases.
- [ ] **Docker smoke IPv4/IPv6 check (`#402`):** Verify `localhost:3000` health/smoke checks in `scripts/docker-smoke.sh` and `scripts/docker-api-smoke.sh` work cleanly on dual-stack hosts.
- [ ] **Small docs & test hygiene:** Add a pre-release verification checklist to `docs/RELEASING.md` (`#172`), add missing invalid-priority POST/PATCH payload tests (`#12`; ~~empty-title POST/PATCH/modal and invalid-priority query-param tests exist~~), and adopt or retire unused `hlmBtn` (`#55`).

---

## 4. UX & Accessibility Audit Items

### 4.1 Core Task Flow & Capture
- [ ] **1-click completion by default:** Change `PreferencesStore.skipCompleteConfirm` default from `false` to `true` (retaining the Undo toast~~; clarifying the inverted Settings toggle label~~ — Settings toggle already reads `"Ask before completing tasks"`).
- [ ] **Preserve view context on FAB create:** In `task-list-page.component.ts`, `openCreateTaskModal()` passes no arguments, causing tasks created via `+` FAB on **Today** to land in Inbox without today's date. Seed `today` (~~selected Calendar date on Calendar already wired via `calendar-header` "New task" button~~).
- [ ] **Quick capture on Today & Upcoming:** Mount `<app-capture-bar>` on Today and Upcoming views (currently restricted to `@if (viewMode() === 'inbox')`).
- [ ] **Subtasks & Markdown ergonomics:** ~~Allow continuous subtask entry without closing the inline input after one item~~ (done for draft subtasks in `personal-task-modal.component.ts`), add collapsible subtasks in list views, and add `Cmd/Ctrl+B`, `Cmd/Ctrl+I`, `Cmd/Ctrl+K` shortcuts in `markdown-editor.component.ts`.
- [ ] **Calendar clarity:** Show a clear cursor/tooltip explaining why recurring tasks cannot be dragged, and consider showing completed tasks on past calendar days by default (Calendar Logbook; an opt-in `"Show done"` toggle via `showDoneCalendar` already exists, default `false`).

### 4.2 Navigation, IA & Accessibility
- [ ] **Actionable notifications + bell icon:** Replace `faEnvelope` with `faBell` in `personal-shell` and `notifications-page`, and navigate to/open `notif.taskId` on notification click instead of only marking read.
- [ ] **Eliminate dual search bar on `/search`:** Coordinate topbar search and `search-page.component.html` so two search bars are not stacked vertically.
- [ ] **Simplify profile menu:** Remove the redundant `"Stay signed in"` dismiss button and simplify the profile popover.
- [ ] **Add skip link & fix heading hierarchy:** Add a `"Skip to main content"` link in `personal-shell.component.html`, and resolve the duplicate `<h1>` in personal mode (both the shell weekday `<h1>` in `personal-shell.component.html:23` and `page-header.component.html:13` render `<h1>`).
- [ ] **Touch targets & dark-theme contrast:** ~~Ensure compact task-card checkboxes/actions meet $\ge 44 \times 44\text{px}$ tap targets on touch viewports~~ (done on `personal-task-card`, `task-quick-actions-menu`, and `personal-shell` icon buttons; `calendar-task-chip` touch checkbox is still `2.4rem`), and increase contrast between `--surface-card` and `--surface-container-low` in dark themes (`dark-forest`, `midnight-amethyst`, `deep-trench`, `ember-hearth`).
