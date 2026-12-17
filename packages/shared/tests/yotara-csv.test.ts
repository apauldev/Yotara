import assert from 'node:assert/strict';
import test from 'node:test';

import { pickLabelColorForName } from '../src/label-colors.ts';
import {
  type Label,
  type Project,
  type ProjectSection,
  type RecurrenceRule,
  type Task,
} from '../src/domain.ts';
import {
  YOTARA_IMPORT_MAX_CELL_CHARS,
  YOTARA_IMPORT_MAX_COLUMNS,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_ROWS,
  YOTARA_IMPORT_MAX_TASKS,
  YOTARA_IMPORT_MAX_WARNINGS,
  YotaraCsvImportError,
} from '../src/csv/constants.ts';
import { inferCsvDateOrder, parseCsvDateValue } from '../src/csv/dates.ts';
import { getYotaraCsvColumns } from '../src/csv/export.ts';
import { formatYotaraRecurrence } from '../src/csv/recurrence.ts';
import { detectCsvDelimiter } from '../src/csv/table.ts';
import { escapeCsvCell } from '../src/csv/tokens.ts';
import type { CsvImportSourceRow } from '../src/csv/types.ts';
import { ImportWarningAggregator, formatImportWarnings } from '../src/csv/warnings.ts';
import { csvTestRuntime } from './csv-test-runtime.ts';

const {
  buildYotaraCsvExportRows,
  normalizeCsvImportRows,
  parseCsvTable,
  parseYotaraCsvImport,
  parseYotaraRecurrence,
} = csvTestRuntime;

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
    'task,t-done-archived-ts,Completed Done Task,done,medium,Yes,,,,,,,2026-01-02T00:00:00.000Z',
  ].join('\n');

  const parsed = parseYotaraCsvImport(csv, { nowIso });

  // Duplicate t-root and blank-title row skipped
  assert.equal(parsed.tasks.length, 12);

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

  const doneArchivedTs = parsed.tasks.find((t) => t.sourceId === 't-done-archived-ts');
  assert.equal(doneArchivedTs?.status, 'done');
  assert.equal(doneArchivedTs?.completed, true);
  assert.equal(doneArchivedTs?.archivedAt, '2026-01-02T00:00:00.000Z');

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

test('parseCsvTable honors an explicit delimiter and rejects invalid ones', () => {
  assert.deepEqual(parseCsvTable('a;b;c\n"1;one";2;"x\ny"', { delimiter: ';' }), [
    ['a', 'b', 'c'],
    ['1;one', '2', 'x\ny'],
  ]);
  assert.deepEqual(parseCsvTable('a\tb\n1\t"x\ty"', { delimiter: '\t' }), [
    ['a', 'b'],
    ['1', 'x\ty'],
  ]);
  assert.throws(
    // Runtime delimiter guard exercised past the type checker, as an untyped caller could.
    // eslint-disable-next-line no-restricted-syntax
    () => parseCsvTable('a|b', { delimiter: '|' as never }),
    (err: unknown) =>
      err instanceof YotaraCsvImportError && /Invalid CSV delimiter/.test(err.message),
  );
});

test('detectCsvDelimiter sniffs comma, semicolon, and tab from sampled rows', () => {
  assert.equal(detectCsvDelimiter('Type,ID,Title\ntask,1,A\ntask,2,B'), ',');
  assert.equal(
    detectCsvDelimiter('TYPE;CONTENT;PRIORITY\ntask;"Buy milk, eggs";1\ntask;Call Sam;2'),
    ';',
  );
  assert.equal(detectCsvDelimiter('Title\tProject\nA\tWork\nB\tWork'), '\t');
  // A delimiter inside quotes must not outvote the real one.
  assert.equal(detectCsvDelimiter('A;B\n"x,y;z";1\n"p,q;r";2'), ';');
  // Single-column files have no delimiter evidence.
  assert.equal(detectCsvDelimiter('Title\nJust one column\nAnother'), ',');
});

test('parseYotaraCsvImport accepts an explicit or auto-detected delimiter', () => {
  const semicolonCsv = [
    'Type;ID;Title;Status;Priority;Completed',
    'task;t-1;Semicolon Task;inbox;high;No',
  ].join('\n');

  const explicit = parseYotaraCsvImport(semicolonCsv, { delimiter: ';' });
  assert.equal(explicit.tasks[0]?.title, 'Semicolon Task');

  const auto = parseYotaraCsvImport(semicolonCsv, { delimiter: 'auto' });
  assert.equal(auto.tasks[0]?.title, 'Semicolon Task');
});

test('parseCsvDateValue parses ISO dates and timestamps', () => {
  assert.deepEqual(parseCsvDateValue('2026-03-04'), { date: '2026-03-04' });
  assert.deepEqual(parseCsvDateValue('2026/03/04'), { date: '2026-03-04' });
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00'), {
    date: '2026-03-04',
    time: '09:30',
  });
  assert.deepEqual(parseCsvDateValue('2026-03-04 9:30 PM'), {
    date: '2026-03-04',
    time: '21:30',
  });
});

test('parseCsvDateValue converts zoned timestamps into the requested zone', () => {
  assert.deepEqual(parseCsvDateValue('2026-01-01T01:00:00Z', { timeZone: 'America/New_York' }), {
    date: '2025-12-31',
    time: '20:00',
  });
  assert.deepEqual(parseCsvDateValue('2026-01-01T20:00:00Z', { timeZone: 'Asia/Tokyo' }), {
    date: '2026-01-02',
    time: '05:00',
  });
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00+02:00', { timeZone: 'UTC' }), {
    date: '2026-03-04',
    time: '07:30',
  });
});

test('parseCsvDateValue parses numeric regional dates per the resolved order', () => {
  assert.deepEqual(parseCsvDateValue('03/04/2026', { dateOrder: 'MDY' }), { date: '2026-03-04' });
  assert.deepEqual(parseCsvDateValue('03/04/2026', { dateOrder: 'DMY' }), { date: '2026-04-03' });
  assert.deepEqual(parseCsvDateValue('04.03.2026', { dateOrder: 'DMY' }), { date: '2026-03-04' });
  // Unambiguous values decide the order themselves under `auto`.
  assert.deepEqual(parseCsvDateValue('25/03/2026'), { date: '2026-03-25' });
  assert.deepEqual(parseCsvDateValue('03/25/2026'), { date: '2026-03-25' });
  // Genuinely ambiguous values fall back to MDY under `auto`.
  assert.deepEqual(parseCsvDateValue('03/04/2026'), { date: '2026-03-04' });
  // Two-digit years pivot at 70.
  assert.deepEqual(parseCsvDateValue('03/04/26', { dateOrder: 'MDY' }), { date: '2026-03-04' });
  assert.deepEqual(parseCsvDateValue('03/04/99', { dateOrder: 'MDY' }), { date: '1999-03-04' });
  // Regional date with a wall-clock time.
  assert.deepEqual(parseCsvDateValue('04/03/2026 09:30', { dateOrder: 'DMY' }), {
    date: '2026-03-04',
    time: '09:30',
  });
});

test('parseCsvDateValue rejects invalid calendar dates, times, and natural language', () => {
  assert.equal(parseCsvDateValue('2026-02-31'), undefined);
  assert.equal(parseCsvDateValue('2026-13-01'), undefined);
  assert.equal(parseCsvDateValue('02/30/2026', { dateOrder: 'MDY' }), undefined);
  assert.equal(parseCsvDateValue('2026-03-04T25:00'), undefined);
  assert.equal(parseCsvDateValue('next Friday'), undefined);
  assert.equal(parseCsvDateValue(''), undefined);
});

test('inferCsvDateOrder decides only on unambiguous evidence', () => {
  assert.equal(inferCsvDateOrder(['03/25/2026', '04/01/2026']), 'MDY');
  assert.equal(inferCsvDateOrder(['2026-03-04', '25/03/2026']), 'DMY');
  assert.equal(inferCsvDateOrder(['25.03.2026']), 'DMY');
  assert.equal(inferCsvDateOrder(['03/04/2026', '05/06/2026']), undefined);
  assert.equal(inferCsvDateOrder(['25/03/2026', '03/25/2026']), undefined);
  assert.equal(inferCsvDateOrder(['2026-03-04']), undefined);
  assert.equal(inferCsvDateOrder([]), undefined);
});

test('ImportWarningAggregator collapses repeated reasons by row', () => {
  const aggregator = new ImportWarningAggregator();
  aggregator.add(2, 'invalid Due Date "demain" dropped.');
  assert.deepEqual(aggregator.toArray(), ['Row 2: invalid Due Date "demain" dropped.']);

  aggregator.add(5, 'invalid Due Date "demain" dropped.');
  aggregator.add(9, 'invalid Due Date "demain" dropped.');
  assert.deepEqual(aggregator.toArray(), ['Rows 2, 5, 9: invalid Due Date "demain" dropped.']);
  assert.equal(aggregator.size, 3);

  const manyRows = new ImportWarningAggregator();
  for (const row of [2, 3, 4, 5, 6]) {
    manyRows.add(row, 'invalid Priority "x" defaulted to "medium".');
  }
  assert.deepEqual(manyRows.toArray(), [
    'Rows 2, 3, 4 (+2 more): invalid Priority "x" defaulted to "medium".',
  ]);
});

test('ImportWarningAggregator keeps unrowed messages and parses formatted rows', () => {
  const aggregator = new ImportWarningAggregator();
  aggregator.addUnrowed('File-level problem.');
  aggregator.addUnrowed('File-level problem.');
  aggregator.addMessage('Row 7: unknown Type "note"; row skipped.');
  aggregator.addMessage('Something else entirely.');

  assert.equal(aggregator.size, 4);
  assert.deepEqual(aggregator.toArray(), [
    'File-level problem. (x2)',
    'Row 7: unknown Type "note"; row skipped.',
    'Something else entirely.',
  ]);
});

test('ImportWarningAggregator caps the rendered list like formatImportWarnings', () => {
  const aggregator = new ImportWarningAggregator();
  for (let row = 2; row <= 31; row += 1) {
    aggregator.add(row, `Distinct problem ${row}.`);
  }
  const rendered = aggregator.toArray();
  assert.equal(rendered.length, 26);
  assert.equal(rendered[25], '+ 5 more warnings');
});

test('normalizeCsvImportRows normalizes grouped canonical rows without CSV text', () => {
  const sourceRow = (rowNumber: number, fields: Record<string, string>): CsvImportSourceRow => ({
    rowNumber,
    get: (field: string) => fields[field] ?? '',
  });

  const parsed = normalizeCsvImportRows(
    {
      projects: [],
      sections: [],
      labels: [],
      tasks: [
        sourceRow(2, {
          id: 'ext-1',
          title: 'Root',
          status: 'inbox',
          priority: 'high',
          completed: 'No',
          project: 'Imported',
          section: 'Todo',
          labels: 'urgent; home',
          'due date': '2026-03-04',
        }),
        sourceRow(3, {
          id: 'ext-2',
          title: 'Child',
          status: 'inbox',
          priority: 'medium',
          completed: 'No',
          'parent task id': 'ext-1',
        }),
        sourceRow(4, {
          id: 'ext-3',
          title: 'Orphan',
          status: 'inbox',
          priority: 'low',
          completed: 'No',
          'parent task id': 'missing',
        }),
      ],
    },
    { nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.projects[0]?.name, 'Imported');
  assert.equal(parsed.sections[0]?.name, 'Todo');
  assert.deepEqual(
    parsed.labels.map((label) => label.name),
    ['urgent', 'home'],
  );
  assert.equal(parsed.subtaskCount, 1);

  const child = parsed.tasks.find((task) => task.sourceId === 'ext-2');
  assert.ok(child);
  assert.equal(child.parentSourceId, 'ext-1');
  assert.equal(child.projectName, 'Imported');
  assert.equal(child.sectionName, 'Todo');

  // Orphans are promoted before the payload reaches the server's strict
  // hierarchy validation, which would otherwise reject the whole import.
  const orphan = parsed.tasks.find((task) => task.sourceId === 'ext-3');
  assert.ok(orphan);
  assert.equal(orphan.parentSourceId, undefined);
});

test('parseCsvDateValue accepts fractional seconds and lowercase z', () => {
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00.000Z', { timeZone: 'UTC' }), {
    date: '2026-03-04',
    time: '09:30',
  });
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00.000+0000', { timeZone: 'UTC' }), {
    date: '2026-03-04',
    time: '09:30',
  });
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00.5+02:00', { timeZone: 'UTC' }), {
    date: '2026-03-04',
    time: '07:30',
  });
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00z', { timeZone: 'UTC' }), {
    date: '2026-03-04',
    time: '09:30',
  });
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00.123'), {
    date: '2026-03-04',
    time: '09:30',
  });
  assert.deepEqual(parseCsvDateValue('03/04/2026 09:30:00.500', { dateOrder: 'MDY' }), {
    date: '2026-03-04',
    time: '09:30',
  });
});

test('parseCsvDateValue rejects out-of-range UTC offsets instead of shifting silently', () => {
  assert.equal(parseCsvDateValue('2026-03-04T09:30:00+99:99', { timeZone: 'UTC' }), undefined);
  assert.equal(parseCsvDateValue('2026-03-04T09:30:00+00:60', { timeZone: 'UTC' }), undefined);
  assert.equal(parseCsvDateValue('2026-03-04T09:30:00+24:00', { timeZone: 'UTC' }), undefined);
  assert.deepEqual(parseCsvDateValue('2026-03-04T09:30:00+23:59', { timeZone: 'UTC' }), {
    date: '2026-03-03',
    time: '09:31',
  });
});

test('parseYotaraCsvImport groups repeated per-row warnings into reason lines', () => {
  const csv = [
    'Type,ID,Title,Status,Priority,Completed,Due Date',
    ...Array.from({ length: 8 }, (_, i) => `task,t-${i},Task ${i},inbox,bogus,No,demain`),
    'note,,,,,,',
    'note,,,,,,',
    'note,,,,,,',
    'note,,,,,,',
  ].join('\n');

  const parsed = parseYotaraCsvImport(csv);

  assert.equal(parsed.tasks.length, 8);
  assert.deepEqual(parsed.warnings, [
    'Rows 10, 11, 12 (+1 more): unknown Type "note"; row skipped.',
    'Rows 2, 3, 4 (+5 more): invalid Due Date "demain" dropped.',
    'Rows 2, 3, 4 (+5 more): invalid Priority "bogus" defaulted to "medium".',
  ]);
});

test('parseYotaraCsvImport summarizes synthesized entities so they never crowd out error warnings', () => {
  const fiftyTwoLabels = Array.from({ length: 52 }, (_, i) => `l${i}`).join('; ');
  const csv = [
    'Type,ID,Title,Status,Priority,Completed,Due Date,Labels,Parent Task ID',
    `task,t-1,Root,inbox,medium,No,demain,"${fiftyTwoLabels}",missing-parent`,
  ].join('\n');

  const parsed = parseYotaraCsvImport(csv);

  assert.ok(parsed.warnings.some((w) => w.includes('invalid Due Date "demain" dropped')));
  assert.ok(parsed.warnings.some((w) => w.includes('exceeded 50 labels')));
  assert.ok(parsed.warnings.some((w) => w.includes('parent task "missing-parent" not found')));
  assert.ok(
    parsed.warnings.some((w) =>
      w.includes('synthesized 51 missing labels referenced without a label row'),
    ),
  );
  assert.ok(parsed.warnings.length <= 5);
});

test('detectCsvDelimiter and parseCsvTable strip Excel sep= directives and honor sep= by default', () => {
  const raw = '\uFEFFsep=;\r\nTitle;Notes\r\n"Alpha, beta";ok\r\n';
  const delimiter = detectCsvDelimiter(raw);
  assert.equal(delimiter, ';');
  assert.deepEqual(parseCsvTable(raw), [
    ['Title', 'Notes'],
    ['Alpha, beta', 'ok'],
  ]);
  assert.deepEqual(parseCsvTable(raw, { delimiter: ',' }), [['Title;Notes'], ['Alpha, beta;ok']]);
});

test('parseCsvDateValue accepts Excel month names, case-insensitive ordinals, slashes, and safe serial rounding', () => {
  assert.deepEqual(parseCsvDateValue('15-Jun-2026'), { date: '2026-06-15' });
  assert.deepEqual(parseCsvDateValue('15/Jun/2026'), { date: '2026-06-15' });
  assert.deepEqual(parseCsvDateValue('Jun 16, 2026'), { date: '2026-06-16' });
  assert.deepEqual(parseCsvDateValue('Jun 16TH, 2026'), { date: '2026-06-16' });
  assert.deepEqual(parseCsvDateValue('15-Jun-26'), { date: '2026-06-15' });
  assert.deepEqual(parseCsvDateValue('46188'), { date: '2026-06-15' });
  assert.deepEqual(parseCsvDateValue('46188.625'), { date: '2026-06-15', time: '15:00' });
  assert.deepEqual(parseCsvDateValue('46188.99999'), { date: '2026-06-16' });
  assert.deepEqual(parseCsvDateValue('46188.0001'), { date: '2026-06-15' });
  assert.deepEqual(parseCsvDateValue('73051'), { date: '2100-01-01' });
  assert.equal(parseCsvDateValue('73052'), undefined);
  assert.equal(parseCsvDateValue('12345'), undefined);
  assert.equal(parseCsvDateValue('99999'), undefined);
  assert.equal(parseCsvDateValue('31-Feb-2026'), undefined);

  // Pathological whitespace repetition stays linear-time (no polynomial backtracking).
  const padded = ' '.repeat(10_000);
  assert.equal(parseCsvDateValue(`2026-06-15 12:30${padded}!`), undefined);
  assert.equal(parseCsvDateValue(`15-Jun-2026${padded}!`), undefined);
  assert.equal(parseCsvDateValue(`Jun 16,${padded}2026${padded}!`), undefined);
});

test('parseYotaraCsvImport preserves regional dates when unambiguous, drops ambiguous <=12 dates, and aligns sep= row numbers', () => {
  const csv = [
    '\uFEFFsep=;',
    'Type;ID;Title;Status;Priority;Completed;Due Date;Due Time;Project',
    'TASK;t-1;First task;today;high;FALSE;06/25/2026;09:30;Work',
    'task;t-2;Second task;done;medium;TRUE;6/5/2026;;Work',
  ].join('\r\n');

  const parsed = parseYotaraCsvImport(csv, { delimiter: 'auto' });
  assert.equal(parsed.tasks[0]?.dueDate, '2026-06-25');
  assert.equal(parsed.tasks[0]?.dueTime, '09:30');
  assert.equal(parsed.tasks[1]?.dueDate, '2026-06-05');
  assert.equal(parsed.tasks[1]?.completed, true);

  const ambiguousCsv = [
    'sep=;',
    'Type;ID;Title;Status;Priority;Completed;Due Date',
    'task;t-1;Ambiguous <=12;upcoming;medium;No;03/04/2026',
    'task;t-2;Ambiguous 2;upcoming;medium;No;05/06/2026',
  ].join('\n');
  const ambiguous = parseYotaraCsvImport(ambiguousCsv, { delimiter: 'auto' });
  assert.equal(ambiguous.tasks[0]?.dueDate, undefined);
  assert.equal(ambiguous.tasks[1]?.dueDate, undefined);
  assert.ok(ambiguous.warnings.includes('Row 3: invalid Due Date "03/04/2026" dropped.'));
  assert.ok(ambiguous.warnings.includes('Row 4: invalid Due Date "05/06/2026" dropped.'));
});

test('parseYotaraCsvImport pins synthesized-entity summaries even with 30+ other warnings and avoids premature overflow', () => {
  const header = 'Type,ID,Title,Status,Priority,Completed,Project';
  const rows30 = Array.from(
    { length: 30 },
    (_, i) => `task,t-${i},Task ${i},inbox,bad-${i},No,${i === 0 ? 'MissingProj' : ''}`,
  );
  const parsed = parseYotaraCsvImport([header, ...rows30].join('\n'));
  assert.ok(
    parsed.warnings.includes(
      'synthesized missing project "MissingProj" referenced without a project row.',
    ),
  );
  assert.ok(parsed.warnings[parsed.warnings.length - 1]?.startsWith('+ '));

  // Exactly 25 lines total (24 body + 1 summary) should NOT trigger an overflow line.
  const rows24 = Array.from(
    { length: 24 },
    (_, i) => `task,t-${i},Task ${i},inbox,bad-${i},No,${i === 0 ? 'MissingProj' : ''}`,
  );
  const exactFit = parseYotaraCsvImport([header, ...rows24].join('\n'));
  assert.equal(exactFit.warnings.length, 25);
  assert.ok(!exactFit.warnings.some((w) => w.startsWith('+ ')));
});

test('parseYotaraCsvImport reserves explicit IDs so synthetic task, project, and section IDs never collide', () => {
  const csv = [
    'Type,ID,Title,Status,Priority,Completed,Project,Section',
    'project,,Blank proj,,,No,Alpha,',
    'project,synthetic-proj-2,Explicit colliding proj,,,No,Explicit colliding proj,',
    'project,synthetic-proj-work,Existing Work,,,No,Existing Work,',
    'section,,Blank sec,,,No,Alpha,Sec A',
    'section,synthetic-sec-5,Explicit colliding sec,,,No,Alpha,Sec B',
    'task,,Blank task 1,inbox,medium,No,Work,',
    'task,synthetic-task-1,Explicit colliding task,inbox,medium,No,Alpha,Sec A',
    'task,,Blank task 2,inbox,medium,No,Alpha,Sec B',
  ].join('\n');

  const parsed = parseYotaraCsvImport(csv);
  const projectIds = parsed.projects.map((p) => p.sourceId);
  const sectionIds = parsed.sections.map((s) => s.sourceId);
  const taskIds = parsed.tasks.map((t) => t.sourceId);

  assert.equal(new Set(projectIds).size, projectIds.length);
  assert.equal(new Set(sectionIds).size, sectionIds.length);
  assert.equal(new Set(taskIds).size, taskIds.length);
  assert.ok(taskIds.includes('synthetic-task-1'));
  assert.ok(projectIds.includes('synthetic-proj-2'));
  assert.ok(projectIds.includes('synthetic-proj-work'));
  assert.ok(sectionIds.includes('synthetic-sec-5'));
  assert.equal(parsed.tasks.length, 3);
});

test('parseCsvTable enforces byte-size and row-count limits', () => {
  const oversizedAscii = 'a'.repeat(YOTARA_IMPORT_MAX_FILE_BYTES + 1);
  assert.throws(
    () => parseCsvTable(oversizedAscii),
    (err: unknown) => err instanceof YotaraCsvImportError && /10 MB/.test(err.message),
  );

  // 4M 3-byte UTF-8 chars is < 10M chars in JS string length, but > 10 MB in UTF-8 bytes.
  const oversizedUtf8 = 'é'.repeat(Math.floor(YOTARA_IMPORT_MAX_FILE_BYTES / 2) + 100);
  assert.throws(
    () => parseCsvTable(oversizedUtf8),
    (err: unknown) => err instanceof YotaraCsvImportError && /10 MB/.test(err.message),
  );

  const tooManyRows = Array.from({ length: YOTARA_IMPORT_MAX_ROWS + 1 }, (_, i) => `row-${i}`).join(
    '\n',
  );
  assert.throws(
    () => parseCsvTable(tooManyRows),
    (err: unknown) => err instanceof YotaraCsvImportError && /20,000-row limit/.test(err.message),
  );
});

test('parseYotaraCsvImport enforces unified 25-warning cap across type and body warnings while preserving pinned summaries', () => {
  const header = 'Type,ID,Title,Status,Priority,Completed,Project';
  const badTypeRows = Array.from({ length: 30 }, (_, i) => `badtype-${i},,,,`);
  const badPriorityRows = Array.from(
    { length: 30 },
    (_, i) => `task,t-${i},Task ${i},inbox,badprio-${i},No,${i === 0 ? 'MissingProj' : ''}`,
  );
  const parsed = parseYotaraCsvImport([header, ...badTypeRows, ...badPriorityRows].join('\n'));

  assert.equal(parsed.warnings.length, YOTARA_IMPORT_MAX_WARNINGS + 1);
  assert.ok(
    parsed.warnings.includes(
      'synthesized missing project "MissingProj" referenced without a project row.',
    ),
  );
  assert.equal(parsed.warnings[parsed.warnings.length - 1], '+ 36 more warnings');
});
