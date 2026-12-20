# SQLite Query Cleanup & Read Benchmark

- **Date:** 2026-12-20
- **Status:** Draft for review
- **Prerequisite:** PR #537 (`refactor/openapi-and-sqlite`) merged, then local `main` fast-forwarded to `origin/main`.
- **Branch:** `chore/sqlite-query-cleanup` (cut from the updated `main`)
- **Commits:** one per part below (`docs:`, `fix(api):`, `refactor(api):`, `chore(api):`)

## In plain terms

Two small, behavior-preserving cleanups in the API query layer, plus a read-latency benchmark so future database work is driven by measurements instead of guesses:

1. The task-detail endpoint currently loads every subtask row (and all their labels) just to count them. Replace that with one aggregate query.
2. The search endpoint wraps synchronous SQLite calls in `Promise.all`. Replace that with a single synchronous read transaction so the query is honest about how SQLite works and all reads share one snapshot.
3. Add an opt-in read benchmark script recording baseline timings for the hot read paths.

No FTS5, no new indexes, no schema migrations, no API/OpenAPI changes.

## Why / evidence (measured 2026-12-20)

In-memory SQLite via `createDbClient(':memory:')`, synthetic tasks, same query shapes as `routes/search.ts` and `services/task-query-service.ts`, 15-run averages:

| tasks | search LIKE | list | count | trash | subtask aggregate |
| --- | --- | --- | --- | --- | --- |
| 1,000 | 0.37 ms | 0.09 ms | 0.04 ms | ~0 ms | 0.04 ms |
| 10,000 | 3.26 ms | 0.57 ms | 0.37 ms | ~0 ms | 0.38 ms |
| 50,000 | 16.24 ms | 3.24 ms | 2.28 ms | ~0 ms | 1.85 ms |

Method/caveats: in-memory, synthetic, excludes serialization and attached labels. Slow disks will raise absolute numbers, but the order of magnitude leaves ample headroom. Plans use the existing `idx_tasks_owner_deleted` / `idx_tasks_owner_project_order` / `idx_tasks_owner_deleted_due_date` indexes.

Current code facts:

- `GET /tasks/:id` (`apps/api/src/routes/tasks.ts:388-390`) calls `listSubtasks()` (`apps/api/src/services/task-query-service.ts:273-283`), which selects every subtask row and then calls `getLabelsForTasks()` only to compute `subtaskCount` and `subtaskCompletedCount`. The route is the only production caller. All other references to retire with it: the `apps/api/src/services/task-service.ts:7` re-export and direct tests in `apps/api/src/services/task-query-service.test.ts:169` and `apps/api/src/services/task-service.test.ts:162, 898, 925, 938`.
- `apps/api/src/routes/search.ts:310` awaits `Promise.all([...])` around `db.all(...)` calls. The database handle is typed `BaseSQLiteDatabase<'sync', ...>` (`apps/api/src/db/client.ts:960-964`), so better-sqlite3 executes those queries synchronously and back-to-back; `Promise.all` adds nothing.
- There are no existing route-level tests asserting `subtaskCount` / `subtaskCompletedCount` on `GET /tasks/:id`.

## Non-goals (explicitly out of scope)

Do not include any of these in this slice:

- FTS5 / trigram search, search ranking changes, or extracting a search service for a future FTS swap.
- New partial indexes, changes to `idx_tasks_owner_deleted_due_date`, or new `EXPLAIN QUERY PLAN` assertions for speculative indexes.
- Declaring raw-SQL tables (`login_attempts`, `email_sends`, `blocked_ips`) in `apps/api/src/db/schema.ts`; they are deliberately raw-SQL managed (`apps/api/src/db/schema-drift.test.ts:11-12`).
- Removing `date(due_date)` expression indexing or normalizing legacy `due_date` values. Writes currently store `dueDate` verbatim (`task-write-service.ts:94`), existing tests intentionally pass ISO timestamps (`task-service.test.ts:292,314`, `task-write-service.test.ts:107,182`), and no boot migration normalizes the column. Revisit only as a separate PR with a data migration, write-path validation, index migration, and legacy-data regression test.
- Versioned migrations or a large `ensureSqliteSchema()` refactor (`docs/ARCHITECTURE.md:145-151` records the deliberate schema-authority design and its migration tests).
- `tasks.user_id NOT NULL` (account deletion already deletes tasks first at `user-service.ts:127`; the change needs a risky SQLite table rebuild for no functional gain).
- BE-6 search mapper dedup — separate follow-up PR (see below).

## Work breakdown

### Part 1 — Aggregate subtask counts for task detail

- **Commit:** `fix(api): aggregate subtask counts for task detail`
- **Outcome:** `GET /tasks/:id` returns the same `subtaskCount` / `subtaskCompletedCount` using one aggregate query; no subtask rows or labels are loaded for counting.
- **Files to read:**
  - `apps/api/src/routes/tasks.ts:358-394`
  - `apps/api/src/services/task-query-service.ts:242-283`
  - `apps/api/src/services/task-mapper.ts`
  - `apps/api/src/services/task-service.ts:1-8` (re-export at line 7)
  - `apps/api/src/routes/tasks.test.ts`
  - `apps/api/src/services/task-query-service.test.ts` (`listSubtasks` test at line 169)
  - `apps/api/src/services/task-service.test.ts` (`listSubtasks` tests at lines 162, 898, 925, 938)
- **Changes:**
  - Add `getSubtaskCountsForTask(parentId, ownerId)` in `task-query-service.ts` returning `{ count, completedCount }` via a single `SELECT COUNT(*), COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) ...` filtered by `parent_id`, `user_id`, and `deleted_at IS NULL`.
  - Use it in the `/tasks/:id` handler in place of `listSubtasks()`.
  - Remove the now-unused `listSubtasks()` and its `task-service.ts:7` re-export; replace or retire the direct `listSubtasks` tests at `task-query-service.test.ts:169` and `task-service.test.ts:162, 898, 925, 938` with tests for the new aggregate helper (drop cases that only exercised full-row listing).
  - Add route tests:
    - parent with open, completed, soft-deleted, and other-user subtasks returns only owned non-deleted counts;
    - parent with no subtasks returns `0` / `0`;
    - missing task still returns 404.
- **Exclusions:** No change to the list endpoint (`GET /tasks`) subtask fields, no schema/OpenAPI changes, no new indexes.
- **Definition of done:**
  - New route and service tests pass and cover empty, deleted, completed, and cross-user cases.
  - No `listSubtasks` references remain anywhere (route, `task-service.ts` re-export, or tests).
  - `pnpm --filter @yotara/api test`, `pnpm --filter @yotara/api typecheck`, and `pnpm --filter @yotara/api docs:check` pass.

### Part 2 — Single read transaction for search

- **Commit:** `refactor(api): run search reads in one transaction`
- **Outcome:** The search handler performs its task/project/label queries (including the follow-up label lookup) inside one synchronous `db.transaction(...)` so all reads share one SQLite snapshot; response JSON is byte-for-byte equivalent.
- **Files to read:**
  - `apps/api/src/routes/search.ts:278-501` (queries at 310-439)
  - `apps/api/src/routes/search.test.ts` (21 tests)
  - `apps/api/src/db/client.ts:954-965` (sync `Database` type)
- **Changes:**
  - Replace the `await Promise.all([...])` block with synchronous `tx.all(...)` calls inside a single `db.transaction((tx) => { ... })` callback.
  - Move the label-map lookup into the same transaction; keep the non-transaction response mapping logic unchanged.
  - Keep `normalizeQuery`, scoring, pagination, ordering, and response shapes identical.
- **Exclusions:** No SQL/ranking changes, no FTS, no mapper dedup, no new search service module, no route/schema changes.
- **Definition of done:**
  - All existing search tests pass unchanged.
  - `pnpm --filter @yotara/api test`, `pnpm --filter @yotara/api typecheck`, and `pnpm --filter @yotara/api docs:check` pass.

### Part 3 — Read-latency benchmark baseline

- **Commit:** `chore(api): add SQLite read benchmarks`
- **Outcome:** An opt-in benchmark script records baseline read latency for `GET /tasks`, `GET /tasks/search`, and task detail at 1k / 10k / 50k tasks, so any future index or FTS work has a before/after baseline.
- **Files to read:**
  - `apps/api/src/scripts/bench-sqlite.ts` (existing write benchmark conventions: temp dir, `createDbClient`, CLI args, not part of CI)
  - `apps/api/package.json` scripts
- **Changes:**
  - Add `apps/api/src/scripts/bench-sqlite-reads.ts` and `"bench:sqlite:reads": "tsx src/scripts/bench-sqlite-reads.ts"` in `apps/api/package.json`. Leave `bench-sqlite.ts` and its `--txns/--multi/--workers` CLI untouched.
  - Use a temp-file database via `createDbClient(file)` (same WAL/pragmas as production), seed synthetic user/projects/labels/tasks, and measure the hot read paths (prefer end-to-end `app.inject` timings; direct query timings are acceptable if documented).
  - Print a compact table of average timings per dataset size; accept an optional `--tasks=1000,10000,50000` override; delete the temp database on exit.
  - Header comments state usage, what is measured, and that results are machine-specific and opt-in (not CI).
- **Exclusions:** No CI thresholds or assertions, no production code changes, no changes to `bench-sqlite.ts` or the existing `bench:sqlite` script/CLI contract, no `ARCHITECTURE.md` capacity edits (record measurements in the PR description if useful).
- **Definition of done:**
  - `pnpm --filter @yotara/api bench:sqlite:reads` runs to completion locally and prints timings.
  - Not wired into `pnpm test` or CI.
  - `pnpm --filter @yotara/api typecheck` and lint pass.

### Bookkeeping commits

- **First commit on branch:** `docs: add SQLite query cleanup plan` — adds this plan file and a row in the **Active plans** table in `docs/README.md` (required by `pnpm docs:check:index`).
- **Closeout (after Parts 1–3 merge):** remove this plan file and the `docs/README.md` row, per the docs rule "Retire, don't leave"; any remaining follow-ups stay in `docs/AUDIT-BACKLOG.md`.

## Dependencies and parallelism

- Part 1 (tasks route/service) and Part 2 (search route) touch disjoint files and can be done in parallel.
- Part 3 (scripts/package.json) is independent of both.
- All three fit on one branch and one PR; one commit per part. Keep commit order Part 1 → Part 2 → Part 3 for readability.
- Prerequisite: do not stack on `refactor/openapi-and-sqlite`; wait for PR #537 to merge and branch from updated `main`.

## Verification (run before opening the PR)

```bash
pnpm --filter @yotara/api test
pnpm --filter @yotara/api test:coverage
pnpm --filter @yotara/api docs:check
pnpm --filter @yotara/api bench:sqlite:reads   # manual baseline capture
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm docs:check:index
```

Expected: all pass; OpenAPI spec output unchanged (route and response schemas untouched).

## Risks and rollback

- Low risk: no schema migrations, no API contract changes, no dependency changes.
- Each commit is independently revertible.
- The main correctness risk in Part 1 is replicating `listSubtasks` filters exactly (`parent_id`, `user_id`, `deleted_at IS NULL`); the new tests cover those.
- Part 2 uses a deferred read transaction on the sync connection; in WAL mode it does not block writers.

## Follow-ups (not in this plan)

- **BE-6 search mapper dedup** (separate PR, branch `refactor/search-mapper-dedup`): reuse `task-mapper.ts` / `project-utils.ts` and extract a shared label mapper, with response-parity tests. Search rows are raw snake_case, so this needs adapters or SQL aliases; it is not a drop-in swap.
- **Revisit triggers for performance work:** only after the read benchmark or real production metrics show a hot query above an interactive threshold (e.g. p95 > 50–100 ms at expected scale) should we consider partial indexes or FTS5; Postgres migration stays gated by the measured graduation criteria in `docs/ARCHITECTURE.md`.
- **If the next goal is production readiness for a few thousand users:** the higher-value items are the ops/reliability entries in `docs/AUDIT-BACKLOG.md` §1.2 (backup heartbeat, offsite encrypted backups + restore drill, uptime monitoring).
