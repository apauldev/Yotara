import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isProjectColor,
  isProjectKind,
  type Label,
  type Project,
  type ProjectSection,
  type RecurrenceRule,
  type Task,
} from '../src/domain.ts';
import { pickLabelColorForName } from '../src/label-colors.ts';
import { DEFAULT_LABEL_ICON, isLabelIcon } from '../src/label-icons.ts';
import { nameKey } from '../src/name-key.ts';
import {
  buildYotaraCsvExportRows,
  createParseYotaraCsvImport,
  escapeCsvCell,
  formatImportWarnings,
  formatYotaraRecurrence,
  getYotaraCsvColumns,
  parseCsvTable,
  parseYotaraRecurrence,
  YOTARA_IMPORT_MAX_CELL_CHARS,
  YOTARA_IMPORT_MAX_COLUMNS,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_TASKS,
  YotaraCsvImportError,
} from '../src/yotara-csv.ts';

const parseYotaraCsvImport = createParseYotaraCsvImport({
  nameKey,
  pickLabelColorForName,
  defaultLabelIcon: DEFAULT_LABEL_ICON,
  isLabelIcon,
  isProjectColor,
  isProjectKind,
});

function serializeRowsForTest(
  rows: ReturnType<typeof buildYotaraCsvExportRows>,
  columns: ReturnType<typeof getYotaraCsvColumns>,
): string {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const body = rows.map((row) =>
    columns.map((c) => escapeCsvCell(String(row[c.key] ?? ''))).join(','),
  );
  return '\uFEFF' + [header, ...body].join('\r\n');
}

test('formatYotaraRecurrence and parseYotaraRecurrence round-trip all frequencies', () => {
  const rules: RecurrenceRule[] = [
    { frequency: 'daily', interval: 1 },
    { frequency: 'weekdays', interval: 1 },
    { frequency: 'weekly', interval: 2, daysOfWeek: [5, 1, 3], endDate: '2026-12-31' },
    { frequency: 'monthly', interval: 3, endDate: '2027-06-01' },
    { frequency: 'yearly', interval: 1 },
  ];

  for (const rule of rules) {
    const formatted = formatYotaraRecurrence(rule);
    const parsed = parseYotaraRecurrence(formatted);
    assert.deepEqual(parsed, {
      ...rule,
      ...(rule.daysOfWeek ? { daysOfWeek: [...rule.daysOfWeek].sort((a, b) => a - b) } : {}),
    });
  }
});

test('parseYotaraRecurrence returns undefined on invalid input', () => {
  assert.equal(parseYotaraRecurrence(''), undefined);
  assert.equal(parseYotaraRecurrence('hourly every 1'), undefined);
  assert.equal(parseYotaraRecurrence('weekly every 0'), undefined);
  assert.equal(parseYotaraRecurrence('weekly every 1 on Funday'), undefined);
  assert.equal(parseYotaraRecurrence('daily every 1 until 2026-02-31'), undefined);
});

test('getYotaraCsvColumns toggles Description and Recurrence columns', () => {
  const all = getYotaraCsvColumns();
  assert.ok(all.some((col) => col.label === 'Description'));
  assert.ok(all.some((col) => col.label === 'Recurrence'));
  assert.ok(all.some((col) => col.label === 'Due Time'));
  assert.ok(all.some((col) => col.label === 'Section'));
  assert.ok(all.some((col) => col.label === 'Total Tasks'));
  assert.ok(all.some((col) => col.label === 'Completed Tasks'));
  assert.ok(all.some((col) => col.label === 'Open Tasks'));

  const minimal = getYotaraCsvColumns({
    includeDescriptions: false,
    includeRecurrence: false,
  });
  assert.equal(
    minimal.some((col) => col.label === 'Description'),
    false,
  );
  assert.equal(
    minimal.some((col) => col.label === 'Recurrence'),
    false,
  );
});

test('export -> CSV -> parseYotaraCsvImport round-trips tasks, projects, sections, labels, formulas, and recurrences', () => {
  const projects: Project[] = [
    {
      id: 'proj-1',
      name: 'Work',
      description: 'Client work',
      color: 'teal',
      kind: 'project',
      targetDate: '2026-12-31',
      sortOrder: 0,
      pinned: true,
      ownerId: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      taskCount: 3,
      completedTaskCount: 1,
      openTaskCount: 2,
    },
    {
      id: 'proj-done',
      name: 'Done Project',
      kind: 'project',
      completedAt: '2026-03-01T00:00:00.000Z',
      sortOrder: 1,
      pinned: false,
      ownerId: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      taskCount: 0,
      completedTaskCount: 0,
      openTaskCount: 0,
    },
    {
      id: 'proj-empty',
      name: 'Empty Project',
      kind: 'ongoing',
      color: 'deep-ocean',
      sortOrder: 2,
      pinned: false,
      ownerId: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      taskCount: 0,
      completedTaskCount: 0,
      openTaskCount: 0,
    },
  ];

  const sections: ProjectSection[] = [
    {
      id: 'sec-1',
      projectId: 'proj-1',
      name: 'In Progress',
      sortOrder: 0,
      taskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'sec-empty',
      projectId: 'proj-1',
      name: 'Empty Section',
      sortOrder: 1,
      taskCount: 0,
      completedTaskCount: 0,
      openTaskCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const labels: Label[] = [
    {
      id: 'lbl-1',
      name: 'urgent',
      color: '#d44d3c',
      icon: 'flame',
      pinned: true,
      userId: 'user-1',
      totalTaskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
    },
    {
      id: 'lbl-unused',
      name: 'unused-tag',
      color: '#82d7a9',
      icon: 'tag',
      pinned: false,
      userId: 'user-1',
      totalTaskCount: 0,
      completedTaskCount: 0,
      openTaskCount: 0,
    },
  ];

  const tasks: Task[] = [
    {
      id: 'task-1',
      title: '=SUM(A1, B2) <3 <div> "quoted"',
      description: '- Line 1\n- Line 2 with "quotes" and, commas',
      status: 'upcoming',
      priority: 'high',
      completed: false,
      dueDate: '2026-06-15',
      dueTime: '09:30',
      projectId: 'proj-1',
      sectionId: 'sec-1',
      labels: ['lbl-1'],
      recurrenceRule: {
        frequency: 'weekly',
        interval: 2,
        daysOfWeek: [1, 3, 5],
        endDate: '2027-01-01',
      },
      simpleMode: false,
      order: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'task-sub',
      title: '+follow up child',
      status: 'done',
      priority: 'low',
      completed: true,
      parentId: 'task-1',
      projectId: 'proj-1',
      sectionId: 'sec-1',
      order: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'task-arch',
      title: '@archived note',
      status: 'archived',
      priority: 'medium',
      completed: true,
      archivedAt: '2026-02-10T12:00:00.000Z',
      order: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const rows = buildYotaraCsvExportRows({ tasks, projects, sections, labels });
  const csv = serializeRowsForTest(rows, getYotaraCsvColumns());
  const nowIso = '2026-12-15T10:00:00.000Z';
  const parsed = parseYotaraCsvImport(csv, { nowIso });

  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.projects.length, 3);
  assert.equal(parsed.sections.length, 2);
  assert.equal(parsed.labels.length, 2);
  assert.equal(parsed.tasks.length, 3);
  assert.equal(parsed.subtaskCount, 1);

  const importedDoneProj = parsed.projects.find((p) => p.name === 'Done Project');
  assert.ok(importedDoneProj);
  assert.equal(importedDoneProj.completed, true);
  assert.equal(importedDoneProj.completedAt, nowIso);

  const importedTask1 = parsed.tasks.find((t) => t.sourceId === 'task-1');
  assert.ok(importedTask1);
  assert.equal(importedTask1.title, '=SUM(A1, B2) <3 <div> "quoted"');
  assert.equal(importedTask1.description, '- Line 1\n- Line 2 with "quotes" and, commas');
  assert.equal(importedTask1.dueDate, '2026-06-15');
  assert.equal(importedTask1.dueTime, '09:30');
  assert.equal(importedTask1.projectName, 'Work');
  assert.equal(importedTask1.sectionName, 'In Progress');
  assert.deepEqual(importedTask1.labels, ['urgent']);
  assert.deepEqual(importedTask1.recurrenceRule, {
    frequency: 'weekly',
    interval: 2,
    daysOfWeek: [1, 3, 5],
    endDate: '2027-01-01',
  });

  const importedChild = parsed.tasks.find((t) => t.sourceId === 'task-sub');
  assert.ok(importedChild);
  assert.equal(importedChild.title, '+follow up child');
  assert.equal(importedChild.parentSourceId, 'task-1');

  const importedArch = parsed.tasks.find((t) => t.sourceId === 'task-arch');
  assert.ok(importedArch);
  assert.equal(importedArch.title, '@archived note');
  assert.equal(importedArch.status, 'archived');
  assert.equal(importedArch.archivedAt, '2026-02-10T12:00:00.000Z');
});

test('parseYotaraCsvImport normalizes subtasks, duplicates, synthesized entities, and Status/Completed combinations', () => {
  const nowIso = '2026-12-15T10:00:00.000Z';
  const csv = [
    'Type,ID,Title,Status,Priority,Completed,Due Date,Due Time,Project,Section,Labels,Parent Task ID,Archived At',
    'task,t-root,Root Task,inbox,high,No,,,SynthProj,SynthSec,fresh-tag,,',
    'task,t-child,Child Task,inbox,medium,No,,,,,,"t-root",',
    'task,t-grand,Grandchild Task,inbox,low,No,,,,,,"t-child",',
    'task,t-orphan,Orphan Task,inbox,medium,No,,,,,,"missing-parent",',
    'task,t-root,Duplicate Root,inbox,low,No,,,,,,,',
    'task,,No Title Task,inbox,low,No,,,,,,,',
    'task,t-empty-title,"   ",inbox,low,No,,,,,,,',
    'task,t-time-only,Time Without Date,inbox,badprio,No,,08:30,,,,,',
    'task,t-arch-no,Archived With No,inbox,medium,No,,,,, , ,2026-01-01T00:00:00.000Z',
    'task,t-arch-inferred,Archived Without Timestamp,archived,medium,Yes,,,,,,,',
    'task,t-arch-unarchive,Unarchived Task,archived,medium,No,,,,,,,',
    'task,t-comp-override,Completed Overrides Inbox,inbox,medium,Yes,,,,,,,',
    'task,t-done-reopen,Done But Not Completed,done,medium,No,2026-12-20,,,,,,',
  ].join('\n');

  const parsed = parseYotaraCsvImport(csv, { nowIso });

  // Duplicate t-root and blank-title row skipped
  assert.equal(parsed.tasks.length, 11);

  // Synthesized project, section, and label
  assert.equal(parsed.projects.length, 1);
  assert.equal(parsed.projects[0]?.name, 'SynthProj');
  assert.equal(parsed.projects[0]?.kind, 'project');
  assert.equal(parsed.projects[0]?.color, undefined);
  assert.equal(parsed.sections.length, 1);
  assert.equal(parsed.sections[0]?.name, 'SynthSec');
  assert.equal(parsed.labels.length, 1);
  assert.equal(parsed.labels[0]?.name, 'fresh-tag');
  assert.equal(parsed.labels[0]?.color, pickLabelColorForName('fresh-tag'));
  assert.equal(parsed.labels[0]?.icon, 'tag');

  // Grandchild flattened to root and inherits root project/section
  const grand = parsed.tasks.find((t) => t.sourceId === 't-grand');
  assert.ok(grand);
  assert.equal(grand.parentSourceId, 't-root');
  assert.equal(grand.projectName, 'SynthProj');
  assert.equal(grand.sectionName, 'SynthSec');

  // Orphan promoted to top-level
  const orphan = parsed.tasks.find((t) => t.sourceId === 't-orphan');
  assert.ok(orphan);
  assert.equal(orphan.parentSourceId, undefined);

  // Blank ID synthesized cleanly
  const blankIdTask = parsed.tasks.find((t) => t.title === 'No Title Task');
  assert.ok(blankIdTask);
  assert.ok(blankIdTask.sourceId.startsWith('synthetic-task-'));

  // Due time without date dropped; invalid priority defaulted
  const timeOnly = parsed.tasks.find((t) => t.sourceId === 't-time-only');
  assert.ok(timeOnly);
  assert.equal(timeOnly.dueTime, undefined);
  assert.equal(timeOnly.priority, 'medium');

  // Status x Completed x ArchivedAt matrix
  const archNo = parsed.tasks.find((t) => t.sourceId === 't-arch-no');
  assert.equal(archNo?.status, 'archived');
  assert.equal(archNo?.completed, true);
  assert.equal(archNo?.archivedAt, '2026-01-01T00:00:00.000Z');

  const archInferred = parsed.tasks.find((t) => t.sourceId === 't-arch-inferred');
  assert.equal(archInferred?.status, 'archived');
  assert.equal(archInferred?.completed, true);
  assert.equal(archInferred?.archivedAt, nowIso);

  const archUnarchive = parsed.tasks.find((t) => t.sourceId === 't-arch-unarchive');
  assert.equal(archUnarchive?.status, 'done');
  assert.equal(archUnarchive?.completed, false);
  assert.equal(archUnarchive?.archivedAt, undefined);

  const compOverride = parsed.tasks.find((t) => t.sourceId === 't-comp-override');
  assert.equal(compOverride?.status, 'done');
  assert.equal(compOverride?.completed, true);

  const doneReopen = parsed.tasks.find((t) => t.sourceId === 't-done-reopen');
  assert.equal(doneReopen?.status, 'done');
  assert.equal(doneReopen?.completed, false);

  assert.ok(parsed.warnings.length > 0);
});

test('parseYotaraCsvImport enforces format detection, NUL guard, column cap, cell cap, and entity caps', () => {
  assert.throws(
    () => parseCsvTable('a,b\0c'),
    (err: unknown) => err instanceof YotaraCsvImportError && /binary/i.test(err.message),
  );

  assert.throws(
    () => parseYotaraCsvImport('Name,Notes\nDo thing,Fast\n'),
    (err: unknown) =>
      err instanceof YotaraCsvImportError &&
      err.message.includes("doesn't look like a Yotara export"),
  );

  const tooManyCols = Array.from({ length: YOTARA_IMPORT_MAX_COLUMNS + 1 }, (_, i) => `c${i}`).join(
    ',',
  );
  assert.throws(
    () => parseYotaraCsvImport(tooManyCols),
    (err: unknown) => err instanceof YotaraCsvImportError && /100-column limit/.test(err.message),
  );

  const hugeCell = 'x'.repeat(YOTARA_IMPORT_MAX_CELL_CHARS + 1);
  assert.throws(
    () =>
      parseYotaraCsvImport(
        `Type,ID,Title,Description,Status,Priority,Completed\ntask,1,A,${hugeCell},inbox,low,No`,
      ),
    (err: unknown) => err instanceof YotaraCsvImportError && /100,000-character/.test(err.message),
  );

  const header = 'Type,ID,Title,Status,Priority,Completed';
  const tooManyProjects = [
    header,
    ...Array.from(
      { length: YOTARA_IMPORT_MAX_PROJECTS + 1 },
      (_, i) => `project,p-${i},Proj ${i},,,`,
    ),
  ].join('\n');
  assert.throws(
    () => parseYotaraCsvImport(tooManyProjects),
    (err: unknown) =>
      err instanceof YotaraCsvImportError && /1,000-project limit/.test(err.message),
  );

  const tooManyTasks = [
    header,
    ...Array.from(
      { length: YOTARA_IMPORT_MAX_TASKS + 1 },
      (_, i) => `task,t-${i},Task ${i},inbox,low,No`,
    ),
  ].join('\n');
  assert.throws(
    () => parseYotaraCsvImport(tooManyTasks),
    (err: unknown) => err instanceof YotaraCsvImportError && /10,000-task limit/.test(err.message),
  );
});

test('formatImportWarnings caps displayed warnings at 25 with overflow summary', () => {
  const warnings = Array.from({ length: 28 }, (_, i) => `Warning ${i + 1}`);
  const capped = formatImportWarnings(warnings);
  assert.equal(capped.length, 26);
  assert.equal(capped[24], 'Warning 25');
  assert.equal(capped[25], '+ 3 more warnings');
});

test('export -> parseYotaraCsvImport preserves semicolons and backslashes in label names', () => {
  const labels: Label[] = [
    {
      id: 'lbl-semi',
      name: 'Ops; urgent',
      color: '#d44d3c',
      icon: 'flame',
      pinned: false,
      userId: 'u1',
    },
    {
      id: 'lbl-slash',
      name: 'Team\\Core',
      color: '#a5d3e1',
      icon: 'tag',
      pinned: false,
      userId: 'u1',
    },
  ];
  const tasks: Task[] = [
    {
      id: 'task-semi',
      title: 'Verify escaping',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      labels: ['lbl-semi', 'lbl-slash'],
      order: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const columns = getYotaraCsvColumns({ includeDescriptions: false, includeRecurrence: false });
  const rows = buildYotaraCsvExportRows({ tasks, projects: [], sections: [], labels });
  const csv = serializeRowsForTest(rows, columns);
  const parsed = parseYotaraCsvImport(csv);

  assert.equal(parsed.labels.length, 2);
  assert.deepEqual(parsed.tasks[0]?.labels, ['Ops; urgent', 'Team\\Core']);
});

test('export -> parseYotaraCsvImport preserves literal apostrophes before formula prefixes', () => {
  const tasks: Task[] = [
    {
      id: 't-eq',
      title: '=cmd',
      description: "'=literal note",
      status: 'inbox',
      priority: 'low',
      completed: false,
      order: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 't-apo-eq',
      title: "'=note",
      description: "''+double",
      status: 'inbox',
      priority: 'low',
      completed: false,
      order: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 't-plain-apo',
      title: "'tis regular",
      status: 'inbox',
      priority: 'low',
      completed: false,
      order: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const columns = getYotaraCsvColumns({ includeDescriptions: true, includeRecurrence: false });
  const rows = buildYotaraCsvExportRows({ tasks, projects: [], sections: [], labels: [] });
  const csv = serializeRowsForTest(rows, columns);
  const parsed = parseYotaraCsvImport(csv);

  assert.equal(parsed.tasks[0]?.title, '=cmd');
  assert.equal(parsed.tasks[0]?.description, "'=literal note");
  assert.equal(parsed.tasks[1]?.title, "'=note");
  assert.equal(parsed.tasks[1]?.description, "''+double");
  assert.equal(parsed.tasks[2]?.title, "'tis regular");
});

test('export -> parseYotaraCsvImport preserves leading and trailing whitespace in task descriptions', () => {
  const indentedMarkdown = '    const x = 1;\n\n  trailing line  ';
  const tasks: Task[] = [
    {
      id: 't-indent',
      title: 'Indented code',
      description: indentedMarkdown,
      status: 'inbox',
      priority: 'medium',
      completed: false,
      order: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 't-blank-desc',
      title: 'Blank description',
      description: '   \n  ',
      status: 'inbox',
      priority: 'low',
      completed: false,
      order: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const columns = getYotaraCsvColumns({ includeDescriptions: true, includeRecurrence: false });
  const rows = buildYotaraCsvExportRows({ tasks, projects: [], sections: [], labels: [] });
  const csv = serializeRowsForTest(rows, columns);
  const parsed = parseYotaraCsvImport(csv);

  assert.equal(parsed.tasks[0]?.description, indentedMarkdown);
  assert.equal(parsed.tasks[1]?.description, undefined);
});
