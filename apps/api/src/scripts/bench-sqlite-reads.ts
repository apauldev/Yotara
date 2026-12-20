import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Opt-in SQLite read-latency benchmark. Not part of CI or `pnpm test`.
 *
 * Uses a temp-file database created through `createDbClient`, so WAL and
 * pragmas match production. Measures representative read paths:
 *
 *   1. list page + count (`GET /tasks`)
 *   2. task search across tasks/projects/labels (`GET /tasks/search`)
 *   3. task detail with labels and subtask aggregate (`GET /tasks/:id`)
 *
 * The SQL mirrors the current route/service query shapes; this reports raw
 * database work, not HTTP or JSON serialization. Results are machine-specific;
 * treat them as relative, not absolute.
 *
 * Usage: pnpm --filter @yotara/api bench:sqlite:reads [-- --tasks=1000,10000,50000]
 */

const DEFAULT_TASK_COUNTS = [1000, 10000, 50000];
const RUNS = 10;
const BENCH_USER_ID = 'bench-user';
const BENCH_PROJECT_ID = 'bench-project';
const NOW = '2026-12-20T00:00:00.000Z';
const LABEL_COUNT = 5;
const TITLE_WORDS = [
  'meeting',
  'project',
  'review',
  'launch',
  'grocery',
  'exercise',
  'write',
  'plan',
  'call',
  'email',
  'report',
  'design',
  'code',
  'test',
  'deploy',
  'budget',
  'travel',
  'book',
  'learn',
  'clean',
];

type SQLiteDatabase = import('better-sqlite3').Database;

const print = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

function usage(): never {
  print('usage: tsx src/scripts/bench-sqlite-reads.ts [--tasks=1000,10000,50000]');
  process.exit(1);
}

function parseTaskCounts(argv: string[]): number[] {
  let counts = DEFAULT_TASK_COUNTS;
  for (const arg of argv) {
    if (arg === '--') {
      continue;
    }
    const match = /^--tasks=(.+)$/.exec(arg);
    if (!match) {
      usage();
    }
    counts = match[1].split(',').map((value) => Number(value.trim()));
    if (counts.some((value) => !Number.isInteger(value) || value <= 0)) {
      usage();
    }
  }
  return [...new Set(counts)].sort((a, b) => a - b);
}

const LIST_SQL = `
  SELECT * FROM tasks
  WHERE user_id = ? AND deleted_at IS NULL AND parent_id IS NULL
  ORDER BY sort_order ASC, created_at ASC
  LIMIT 50 OFFSET 0
`;

const COUNT_SQL = `
  SELECT COUNT(*) AS total FROM tasks
  WHERE user_id = ? AND deleted_at IS NULL AND parent_id IS NULL
`;

const SEARCH_TASKS_SQL = `
  SELECT
    t.id,
    MAX(
      CASE WHEN LOWER(t.title) = ? THEN 120 ELSE 0 END
      + CASE WHEN LOWER(t.title) LIKE ? ESCAPE '\\' THEN 100 ELSE 0 END
      + CASE WHEN LOWER(t.title) LIKE ? ESCAPE '\\' THEN 80 ELSE 0 END
      + CASE WHEN LOWER(t.description) LIKE ? ESCAPE '\\' THEN 50 ELSE 0 END
      + CASE WHEN LOWER(p.name) LIKE ? ESCAPE '\\' THEN 70 ELSE 0 END
      + CASE WHEN LOWER(p.description) LIKE ? ESCAPE '\\' THEN 30 ELSE 0 END
      + CASE WHEN LOWER(l.name) LIKE ? ESCAPE '\\' THEN 60 ELSE 0 END
      + CASE WHEN LOWER(t.status) LIKE ? ESCAPE '\\' THEN 40 ELSE 0 END
    ) AS score
  FROM tasks t
  LEFT JOIN projects p ON t.project_id = p.id AND p.owner_id = ? AND p.retired_at IS NULL
  LEFT JOIN task_labels tl ON t.id = tl.task_id
  LEFT JOIN labels l ON tl.label_id = l.id AND l.user_id = ?
  WHERE t.user_id = ? AND t.deleted_at IS NULL AND t.completed = 0
    AND (
      LOWER(t.title) LIKE ? ESCAPE '\\'
      OR LOWER(t.description) LIKE ? ESCAPE '\\'
      OR LOWER(p.name) LIKE ? ESCAPE '\\'
      OR LOWER(l.name) LIKE ? ESCAPE '\\'
      OR LOWER(t.status) LIKE ? ESCAPE '\\'
    )
  GROUP BY t.id
  HAVING score > 0
  ORDER BY score DESC, t.updated_at DESC
  LIMIT 50 OFFSET 0
`;

const SEARCH_PROJECTS_SQL = `
  SELECT
    p.*,
    COALESCE(tc.task_count, 0) AS task_count,
    COALESCE(tc.completed_count, 0) AS completed_task_count,
    COALESCE(tc.open_count, 0) AS open_task_count,
    CASE WHEN LOWER(p.name) = ? THEN 120
         WHEN LOWER(p.name) LIKE ? ESCAPE '\\' THEN 100
         WHEN LOWER(p.name) LIKE ? ESCAPE '\\' THEN 80
         ELSE 0 END
    + CASE WHEN LOWER(p.description) LIKE ? ESCAPE '\\' THEN 35 ELSE 0 END
    AS score
  FROM projects p
  LEFT JOIN (
    SELECT project_id,
      SUM(CASE WHEN status <> 'archived' THEN 1 ELSE 0 END) AS task_count,
      SUM(CASE WHEN completed = 1 AND status <> 'archived' THEN 1 ELSE 0 END) AS completed_count,
      SUM(CASE WHEN completed = 0 AND status <> 'archived' THEN 1 ELSE 0 END) AS open_count
    FROM tasks
    WHERE deleted_at IS NULL AND user_id = ?
    GROUP BY project_id
  ) tc ON p.id = tc.project_id
  WHERE p.owner_id = ?
    AND p.retired_at IS NULL
    AND (
      LOWER(p.name) LIKE ? ESCAPE '\\'
      OR LOWER(p.description) LIKE ? ESCAPE '\\'
    )
  ORDER BY score DESC, p.updated_at DESC
  LIMIT 50 OFFSET 0
`;

const SEARCH_LABELS_SQL = `
  SELECT
    l.*,
    COALESCE(lc.task_count, 0) AS task_count,
    COALESCE(lc.open_task_count, 0) AS open_task_count,
    COALESCE(lc.completed_task_count, 0) AS completed_task_count,
    CASE WHEN LOWER(l.name) = ? THEN 120
         WHEN LOWER(l.name) LIKE ? ESCAPE '\\' THEN 100
         WHEN LOWER(l.name) LIKE ? ESCAPE '\\' THEN 80
         ELSE 0 END AS score
  FROM labels l
  LEFT JOIN (
    SELECT tl.label_id,
           COUNT(*) AS task_count,
           SUM(CASE WHEN t.completed = 0 THEN 1 ELSE 0 END) AS open_task_count,
           SUM(CASE WHEN t.completed = 1 THEN 1 ELSE 0 END) AS completed_task_count
    FROM task_labels tl
    JOIN tasks t ON t.id = tl.task_id
    WHERE t.deleted_at IS NULL AND t.user_id = ?
    GROUP BY tl.label_id
  ) lc ON l.id = lc.label_id
  WHERE l.user_id = ?
    AND LOWER(l.name) LIKE ? ESCAPE '\\'
  ORDER BY score DESC, l.name ASC
  LIMIT 50 OFFSET 0
`;

const TASK_DETAIL_SQL = `
  SELECT * FROM tasks
  WHERE id = ? AND user_id = ? AND deleted_at IS NULL
  LIMIT 1
`;

const TASK_LABELS_SQL = `
  SELECT tl.label_id, l.name
  FROM task_labels tl
  INNER JOIN labels l ON l.id = tl.label_id AND l.user_id = ?
  WHERE tl.task_id = ?
`;

const SUBTASK_COUNTS_SQL = `
  SELECT
    COUNT(*) AS count,
    COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) AS completed
  FROM tasks
  WHERE parent_id = ? AND user_id = ? AND deleted_at IS NULL
`;

function seedBase(sqlite: SQLiteDatabase): void {
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
       VALUES (?, ?, ?, 1, ?, ?)`,
    )
    .run(BENCH_USER_ID, 'Benchmark User', 'benchmark@example.com', Date.now(), Date.now());
  sqlite
    .prepare(
      `INSERT INTO projects (id, owner_id, name, description, color, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'sage', ?, ?)`,
    )
    .run(BENCH_PROJECT_ID, BENCH_USER_ID, 'Benchmark Project', 'project benchmark', NOW, NOW);

  const insertLabel = sqlite.prepare(
    `INSERT INTO labels (id, user_id, name, name_norm, color, created_at, updated_at)
     VALUES (?, ?, ?, ?, '#3b82f6', ?, ?)`,
  );
  for (let i = 0; i < LABEL_COUNT; i += 1) {
    const name = `bench-label-${i}`;
    insertLabel.run(`bench-label-${i}`, BENCH_USER_ID, name, name, NOW, NOW);
  }
}

function seedTasks(sqlite: SQLiteDatabase, from: number, to: number): void {
  const insertTask = sqlite.prepare(
    `INSERT INTO tasks (
       id, user_id, title, description, status, priority, completed,
       sort_order, project_id, created_at, updated_at
     )
     VALUES (?, ?, ?, ?, 'inbox', 'medium', ?, ?, ?, ?, ?)`,
  );
  const insertTaskLabel = sqlite.prepare(
    `INSERT INTO task_labels (task_id, label_id) VALUES (?, ?)`,
  );
  const insertSubtask = sqlite.prepare(
    `INSERT INTO tasks (
       id, user_id, parent_id, title, description, status, priority, completed,
       sort_order, created_at, updated_at
     )
     VALUES (?, ?, ?, ?, ?, 'inbox', 'medium', ?, ?, ?, ?)`,
  );

  sqlite.transaction(() => {
    for (let i = from; i < to; i += 1) {
      const title = `${TITLE_WORDS[i % TITLE_WORDS.length]} ${TITLE_WORDS[(i + 3) % TITLE_WORDS.length]} task ${i}`;
      const description =
        i % 3 === 0
          ? `${TITLE_WORDS[(i + 7) % TITLE_WORDS.length]} notes about ${TITLE_WORDS[(i + 11) % TITLE_WORDS.length]}`
          : null;
      const id = `task-${i}`;
      insertTask.run(
        id,
        BENCH_USER_ID,
        title,
        description,
        i % 2,
        i,
        i % 10 === 0 ? BENCH_PROJECT_ID : null,
        NOW,
        NOW,
      );
      insertTaskLabel.run(id, `bench-label-${i % LABEL_COUNT}`);
    }

    if (from === 0) {
      // Give the task-detail benchmark a realistic subtask set to aggregate.
      for (let i = 0; i < 8; i += 1) {
        const id = `task-0-sub-${i}`;
        insertSubtask.run(
          id,
          BENCH_USER_ID,
          'task-0',
          `subtask ${i}`,
          `subtask description ${i}`,
          i % 2,
          i,
          NOW,
          NOW,
        );
        insertTaskLabel.run(id, `bench-label-${i % LABEL_COUNT}`);
      }
    }
  })();
}

function measure(run: () => unknown, runs = RUNS): number {
  run();
  const started = process.hrtime.bigint();
  for (let i = 0; i < runs; i += 1) {
    run();
  }
  return Number(process.hrtime.bigint() - started) / 1e6 / runs;
}

async function main(): Promise<void> {
  const taskCounts = parseTaskCounts(process.argv.slice(2));
  const dir = mkdtempSync(join(tmpdir(), 'yotara-bench-reads-'));
  // Keep the module-level singleton in db/client.ts off the user's real DB file.
  process.env['DATABASE_URL'] = ':memory:';
  const { createDbClient } = await import('../db/client.js');
  const client = createDbClient(join(dir, 'reads.db'));

  try {
    seedBase(client.sqlite);

    const listStmt = client.sqlite.prepare(LIST_SQL);
    const countStmt = client.sqlite.prepare(COUNT_SQL);
    const searchTasksStmt = client.sqlite.prepare(SEARCH_TASKS_SQL);
    const searchProjectsStmt = client.sqlite.prepare(SEARCH_PROJECTS_SQL);
    const searchLabelsStmt = client.sqlite.prepare(SEARCH_LABELS_SQL);
    const taskDetailStmt = client.sqlite.prepare(TASK_DETAIL_SQL);
    const taskLabelsStmt = client.sqlite.prepare(TASK_LABELS_SQL);
    const subtaskCountsStmt = client.sqlite.prepare(SUBTASK_COUNTS_SQL);

    const query = 'meeting';
    const startsWithQuery = `${query}%`;
    const likeQuery = `%${query}%`;
    const searchParams = [
      query,
      startsWithQuery,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery,
      BENCH_USER_ID,
      BENCH_USER_ID,
      BENCH_USER_ID,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery,
    ];

    print('tasks\tlist_ms\tcount_ms\tsearch_ms\tdetail_ms\tsubtasks_ms');
    let seeded = 0;
    for (const target of taskCounts) {
      seedTasks(client.sqlite, seeded, target);
      seeded = target;

      const searchTaskIds = (searchTasksStmt.all(...searchParams) as Array<{ id: string }>).map(
        (row) => row.id,
      );
      const searchTaskLabelsStmt = client.sqlite.prepare(`
        SELECT tl.task_id, tl.label_id, l.name AS label_name
        FROM task_labels tl
        INNER JOIN labels l ON l.id = tl.label_id AND l.user_id = ?
        WHERE tl.task_id IN (${searchTaskIds.map(() => '?').join(', ')})
      `);
      const searchTaskLabelsParams = [BENCH_USER_ID, ...searchTaskIds];
      const searchProjectsParams = [
        query,
        startsWithQuery,
        likeQuery,
        likeQuery,
        BENCH_USER_ID,
        BENCH_USER_ID,
        likeQuery,
        likeQuery,
      ];
      const searchLabelsParams = [
        query,
        startsWithQuery,
        likeQuery,
        BENCH_USER_ID,
        BENCH_USER_ID,
        likeQuery,
      ];

      const listMs = measure(() => listStmt.all(BENCH_USER_ID));
      const countMs = measure(() => countStmt.get(BENCH_USER_ID));
      const searchMs = measure(() => {
        searchTasksStmt.all(...searchParams);
        searchProjectsStmt.all(...searchProjectsParams);
        searchLabelsStmt.all(...searchLabelsParams);
        searchTaskLabelsStmt.all(...searchTaskLabelsParams);
      });
      const detailMs = measure(() => {
        taskDetailStmt.get('task-0', BENCH_USER_ID);
        taskLabelsStmt.all(BENCH_USER_ID, 'task-0');
      });
      const subtasksMs = measure(() => subtaskCountsStmt.get('task-0', BENCH_USER_ID));

      print(
        [
          target,
          listMs.toFixed(2),
          countMs.toFixed(2),
          searchMs.toFixed(2),
          detailMs.toFixed(2),
          subtasksMs.toFixed(2),
        ].join('\t'),
      );
    }
  } finally {
    client.sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

await main();
