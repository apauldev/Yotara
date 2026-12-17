import assert from 'node:assert/strict';
import test from 'node:test';

import {
  autoMapCsvColumns,
  buildPresetCsvMapping,
  createCompileExternalCsvImport,
  createIsCsvValueAutoResolved,
  createParseExternalRecurrence,
  createResolveCsvMappedValue,
  decodeCsvBytes,
  detectCsvImportPreset,
  disambiguateCsvHeaders,
  isNativeYotaraCsvHeaders,
  normalizeCsvHeaderKey,
  type CsvImportTable,
  type CsvMapperDeps,
} from '../src/csv-mapper.ts';
import { pickLabelColorForName } from '../src/label-colors.ts';
import { DEFAULT_LABEL_ICON, isLabelIcon } from '../src/label-icons.ts';
import { isProjectColor, isProjectKind } from '../src/domain.ts';
import { nameKey } from '../src/name-key.ts';
import {
  ImportWarningAggregator,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_ROWS,
  YOTARA_IMPORT_MAX_WARNINGS,
  YotaraCsvImportError,
  createNormalizeCsvImportRows,
  formatYotaraRecurrence,
  inferCsvDateOrder,
  parseCsvDateValue,
  parseYotaraRecurrence,
  type YotaraCsvImportDeps,
} from '../src/yotara-csv.ts';

const csvDeps: YotaraCsvImportDeps = {
  nameKey,
  pickLabelColorForName,
  defaultLabelIcon: DEFAULT_LABEL_ICON,
  isLabelIcon,
  isProjectColor,
  isProjectKind,
};

const mapperDeps: CsvMapperDeps = {
  ...csvDeps,
  normalizeCsvImportRows: createNormalizeCsvImportRows(csvDeps),
  parseCsvDateValue,
  inferCsvDateOrder,
  formatYotaraRecurrence,
  parseYotaraRecurrence,
  ImportWarningAggregator,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_ROWS,
  YOTARA_IMPORT_MAX_WARNINGS,
  YotaraCsvImportError,
};

const compile = createCompileExternalCsvImport(mapperDeps);
const parseExternalRecurrence = createParseExternalRecurrence(mapperDeps);
const resolveCsvMappedValue = createResolveCsvMappedValue(mapperDeps);
const isCsvValueAutoResolved = createIsCsvValueAutoResolved(mapperDeps);

function table(headers: string[], rows: string[][]): CsvImportTable {
  return { headers, rows };
}

test('decodeCsvBytes reads UTF-8 and falls back to windows-1252', () => {
  const utf8 = new TextEncoder().encode('café résumé');
  assert.equal(decodeCsvBytes(utf8), 'café résumé');
  assert.equal(decodeCsvBytes(new Uint8Array([99, 97, 102, 0xe9])), 'café');
});

test('normalizeCsvHeaderKey strips accents and punctuation', () => {
  assert.equal(normalizeCsvHeaderKey('Fecha de entrega'), 'fechadeentrega');
  assert.equal(normalizeCsvHeaderKey(' Parent Task-ID '), 'parenttaskid');
  assert.equal(normalizeCsvHeaderKey('Título'), 'titulo');
});

test('isNativeYotaraCsvHeaders recognizes the native export set only', () => {
  assert.equal(
    isNativeYotaraCsvHeaders(['Type', 'ID', 'Title', 'Status', 'Priority', 'Completed']),
    true,
  );
  assert.equal(isNativeYotaraCsvHeaders(['TYPE', 'CONTENT', 'PRIORITY', 'INDENT']), false);
});

test('detectCsvImportPreset recognizes Todoist and TickTick signatures', () => {
  assert.equal(
    detectCsvImportPreset(['TYPE', 'CONTENT', 'DESCRIPTION', 'PRIORITY', 'INDENT', 'DATE'])?.id,
    'todoist',
  );
  assert.equal(
    detectCsvImportPreset(['Folder Name', 'List Name', 'Title', 'taskId', 'parentId', 'Status'])
      ?.id,
    'ticktick',
  );
  assert.equal(detectCsvImportPreset(['Name', 'Notes', 'Due Date']), undefined);
});

test('resolveCsvMappedValue covers generic multilingual vocabulary and ignore sentinels', () => {
  assert.equal(resolveCsvMappedValue('priority', 'Alta'), 'high');
  assert.equal(resolveCsvMappedValue('priority', 'Baja'), 'low');
  assert.equal(resolveCsvMappedValue('status', 'En curso'), 'today');
  assert.equal(resolveCsvMappedValue('status', 'Pendiente'), 'inbox');
  assert.equal(resolveCsvMappedValue('completed', 'Sí'), 'Yes');
  assert.equal(resolveCsvMappedValue('completed', 'Nein'), 'No');
  assert.equal(resolveCsvMappedValue('status', 'Bloqueado'), undefined);
  const ignoreMap = { status: { Bloqueado: '' } };
  assert.equal(resolveCsvMappedValue('status', 'Bloqueado', ignoreMap), '');
  assert.equal(isCsvValueAutoResolved('status', 'Bloqueado', ignoreMap), true);
});

test('parseExternalRecurrence handles RRULE subsets and English text', () => {
  assert.deepEqual(parseExternalRecurrence('RRULE:FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=2'), {
    frequency: 'weekly',
    interval: 2,
    daysOfWeek: [1, 3],
  });
  assert.deepEqual(parseExternalRecurrence('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR'), {
    frequency: 'weekdays',
    interval: 1,
  });
  assert.deepEqual(parseExternalRecurrence('FREQ=MONTHLY;UNTIL=20261231'), {
    frequency: 'monthly',
    interval: 1,
    endDate: '2026-12-31',
  });
  assert.deepEqual(parseExternalRecurrence('every Monday'), {
    frequency: 'weekly',
    interval: 1,
    daysOfWeek: [1],
  });
  assert.deepEqual(parseExternalRecurrence('every 3 days'), { frequency: 'daily', interval: 3 });
  assert.deepEqual(parseExternalRecurrence('weekly every 2 on Mon'), {
    frequency: 'weekly',
    interval: 2,
    daysOfWeek: [1],
  });
  // Unsupported RRULE features and garbage drop instead of guessing.
  assert.equal(parseExternalRecurrence('FREQ=DAILY;COUNT=10'), undefined);
  assert.equal(parseExternalRecurrence('FREQ=MONTHLY;BYMONTHDAY=1'), undefined);
  assert.equal(parseExternalRecurrence('whenever possible'), undefined);
});

test('Todoist preset compiles sections, INDENT subtasks, notes, and @labels', () => {
  const headers = ['TYPE', 'CONTENT', 'DESCRIPTION', 'PRIORITY', 'INDENT', 'DATE'];
  const preset = detectCsvImportPreset(headers);
  assert.ok(preset);

  const parsed = compile(
    table(headers, [
      ['section', 'Work', '', '', '', ''],
      ['task', 'Buy milk @home', '2%', '1', '1', '2026-03-04'],
      ['task', 'Sub task', '', '3', '2', ''],
      ['note', 'a note', '', '', '', ''],
      ['task', 'File taxes', '', '4', '1', 'demain'],
      ['section', 'Personal', '', '', '', ''],
      ['task', 'Call mom', '', '2', '1', ''],
    ]),
    { ...buildPresetCsvMapping(preset, headers), defaultProject: 'Imported' },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.tasks.length, 4);
  assert.deepEqual(
    parsed.projects.map((project) => project.name),
    ['Imported'],
  );
  assert.deepEqual(parsed.sections.map((section) => section.name).sort(), ['Personal', 'Work']);

  const buy = parsed.tasks.find((task) => task.title === 'Buy milk');
  assert.ok(buy);
  assert.equal(buy.priority, 'high');
  assert.equal(buy.dueDate, '2026-03-04');
  assert.equal(buy.projectName, 'Imported');
  assert.equal(buy.sectionName, 'Work');
  assert.deepEqual(buy.labels, ['home']);

  const sub = parsed.tasks.find((task) => task.title === 'Sub task');
  assert.ok(sub);
  assert.equal(sub.parentSourceId, buy.sourceId);
  assert.equal(sub.priority, 'low');
  assert.equal(sub.sectionName, 'Work');

  const taxes = parsed.tasks.find((task) => task.title === 'File taxes');
  assert.ok(taxes);
  assert.equal(taxes.priority, 'low');
  assert.equal(taxes.dueDate, undefined);
  assert.equal(taxes.sectionName, 'Work');

  const call = parsed.tasks.find((task) => task.title === 'Call mom');
  assert.ok(call);
  assert.equal(call.priority, 'medium');
  assert.equal(call.sectionName, 'Personal');

  assert.ok(
    parsed.warnings.includes('Row 5: Todoist note row skipped.'),
    `expected note warning in ${JSON.stringify(parsed.warnings)}`,
  );
  assert.ok(
    parsed.warnings.includes('Row 6: invalid Due Date "demain" dropped.'),
    `expected date warning in ${JSON.stringify(parsed.warnings)}`,
  );
});

test('TickTick preset compiles lists, columns, numeric codes, tags, and RRULE repeats', () => {
  const headers = [
    'Folder Name',
    'List Name',
    'Title',
    'Tags',
    'Content',
    'Is Check list',
    'Start Date',
    'Due Date',
    'Repeat',
    'Priority',
    'Status',
    'Completed Time',
    'Order',
    'Column Name',
    'taskId',
    'parentId',
  ];
  const preset = detectCsvImportPreset(headers);
  assert.ok(preset);

  const parsed = compile(
    table(headers, [
      [
        '',
        'Work',
        'Plan sprint',
        'a,b',
        'desc',
        '',
        '',
        '25/03/2026',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=2',
        '5',
        '0',
        '',
        '3',
        'Doing',
        'tt-1',
        '',
      ],
      ['', 'Work', 'Sub step', '', '', '', '', '', '', '0', '2', '', '4', 'Doing', 'tt-2', 'tt-1'],
      [
        '',
        'Personal',
        'Done thing',
        '@x, a',
        '',
        '',
        '',
        '04/03/2026',
        '',
        '3',
        '2',
        '',
        '1',
        '',
        'tt-3',
        '',
      ],
    ]),
    buildPresetCsvMapping(preset, headers),
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.deepEqual(
    parsed.projects.map((project) => project.name),
    ['Work', 'Personal'],
  );

  const plan = parsed.tasks.find((task) => task.sourceId === 'tt-1');
  assert.ok(plan);
  assert.equal(plan.priority, 'high');
  assert.equal(plan.status, 'inbox');
  // 25/03/2026 is unambiguous DMY evidence, so 04/03/2026 reads as DMY too.
  assert.equal(plan.dueDate, '2026-03-25');
  assert.deepEqual(plan.recurrenceRule, {
    frequency: 'weekly',
    interval: 2,
    daysOfWeek: [1, 3],
  });
  assert.equal(plan.description, 'desc');
  assert.equal(plan.projectName, 'Work');
  assert.equal(plan.sectionName, 'Doing');
  assert.deepEqual(plan.labels, ['a', 'b']);

  const sub = parsed.tasks.find((task) => task.sourceId === 'tt-2');
  assert.ok(sub);
  assert.equal(sub.parentSourceId, 'tt-1');
  assert.equal(sub.priority, 'low');
  assert.equal(sub.status, 'done');
  assert.equal(sub.completed, true);
  assert.equal(sub.sectionName, 'Doing');

  const done = parsed.tasks.find((task) => task.sourceId === 'tt-3');
  assert.ok(done);
  assert.equal(done.dueDate, '2026-03-04');
  assert.equal(done.priority, 'medium');
  assert.equal(done.projectName, 'Personal');
  assert.deepEqual(done.labels, ['x', 'a']);
});

test('generic auto-mapper handles a Spanish CSV end to end', () => {
  const headers = [
    'Título',
    'Descripción',
    'Proyecto',
    'Estado',
    'Completado',
    'Fecha de entrega',
    'Columna extra',
  ];
  const parsed = compile(
    table(headers, [
      ['Comprar pan', 'En el súper', 'Casa', 'Pendiente', 'Sí', '25/03/2026', 'zzz'],
    ]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.tasks.length, 1);
  const task = parsed.tasks[0];
  assert.ok(task);
  assert.equal(task.title, 'Comprar pan');
  assert.equal(task.description, 'En el súper');
  assert.equal(task.projectName, 'Casa');
  assert.equal(task.dueDate, '2026-03-25');
  assert.equal(task.completed, true);
  assert.equal(task.status, 'done');
});

test('parent references resolve by title and ambiguous or missing parents promote', () => {
  const headers = ['Name', 'Parent task', 'Project'];
  const parsed = compile(
    table(headers, [
      ['Parent A', '', 'P'],
      ['Dup', '', 'P'],
      ['Dup', '', 'P'],
      ['Child of A', 'Parent A', 'P'],
      ['Child of Dup', 'Dup', 'P'],
      ['Orphan', 'Ghost', 'P'],
    ]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  const parentA = parsed.tasks.find((task) => task.title === 'Parent A');
  assert.ok(parentA);
  const childA = parsed.tasks.find((task) => task.title === 'Child of A');
  assert.equal(childA?.parentSourceId, parentA.sourceId);

  const childDup = parsed.tasks.find((task) => task.title === 'Child of Dup');
  assert.equal(childDup?.parentSourceId, undefined);

  const orphan = parsed.tasks.find((task) => task.title === 'Orphan');
  assert.equal(orphan?.parentSourceId, undefined);

  assert.ok(parsed.warnings.some((warning) => warning.includes('ambiguous')));
  assert.ok(parsed.warnings.some((warning) => warning.includes('not found')));
});

test('an explicit label separator overrides auto-detection', () => {
  const headers = ['Title', 'Labels'];
  const parsed = compile(table(headers, [['Tabbed', 'a;b']]), {
    columnMap: { Title: 'title', Labels: 'labels' },
    labelSeparator: ',',
  });

  assert.deepEqual(parsed.tasks[0]?.labels, ['a;b']);
});

test('compiling without a Title mapping fails loudly', () => {
  assert.throws(
    () => compile(table(['Name'], [['x']]), { columnMap: {} }),
    (err: unknown) => err instanceof Error && /Map a column to Title/.test(err.message),
  );
});

test('compiled timestamps split into due date and due time', () => {
  const headers = ['Name', 'Due Date'];
  const parsed = compile(
    table(headers, [['Stamped task', '2026-03-04T09:30:00.000Z']]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC' },
  );
  assert.equal(parsed.tasks[0]?.dueDate, '2026-03-04');
  assert.equal(parsed.tasks[0]?.dueTime, '09:30');
});

test('disambiguateCsvHeaders gives empty and duplicate headers unique column labels', () => {
  assert.deepEqual(disambiguateCsvHeaders(['', 'Date', 'Date', 'Date (2)', '']), [
    'Column 1',
    'Date',
    'Date (2)',
    'Date (2) (2)',
    'Column 5',
  ]);
});

test('Todoist preset handles indent skips and preserves escaped semicolons alongside @labels', () => {
  const headers = ['TYPE', 'CONTENT', 'PRIORITY', 'INDENT', 'Labels'];
  const preset = detectCsvImportPreset(headers);
  assert.ok(preset);

  const mapping = {
    ...buildPresetCsvMapping(preset, headers),
    columnMap: { ...buildPresetCsvMapping(preset, headers).columnMap, Labels: 'labels' as const },
    defaultProject: 'Work',
  };

  const parsed = compile(
    table(headers, [
      ['task', 'Parent @home', '1', '1', 'Ops\\; urgent'],
      ['task', 'Deep skipped child', '2', '3', ''],
    ]),
    mapping,
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  const parent = parsed.tasks.find((task) => task.title === 'Parent');
  const child = parsed.tasks.find((task) => task.title === 'Deep skipped child');
  assert.ok(parent);
  assert.ok(child);
  assert.equal(child.parentSourceId, parent.sourceId);
  assert.deepEqual(parent.labels, ['Ops; urgent', 'home']);
});

test('TickTick preset keeps Is All Day UTC-midnight dates unshifted and strips dueTime', () => {
  const headers = [
    'Folder Name',
    'List Name',
    'Title',
    'Due Date',
    'Priority',
    'Status',
    'Is All Day',
    'taskId',
    'parentId',
  ];
  const preset = detectCsvImportPreset(headers);
  assert.ok(preset);

  const parsed = compile(
    table(headers, [
      ['', 'Work', 'All day report', '2026-06-06T00:00:00+0000', '0', '0', 'true', 'tt-all', ''],
      ['', 'Work', 'Timed call', '2026-06-06T18:30:00+0000', '3', '0', 'false', 'tt-timed', ''],
    ]),
    buildPresetCsvMapping(preset, headers),
    { timeZone: 'America/New_York', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  const allDay = parsed.tasks.find((task) => task.sourceId === 'tt-all');
  const timed = parsed.tasks.find((task) => task.sourceId === 'tt-timed');
  assert.ok(allDay);
  assert.ok(timed);
  assert.equal(allDay.dueDate, '2026-06-06');
  assert.equal(allDay.dueTime, undefined);
  assert.equal(timed.dueDate, '2026-06-06');
  assert.equal(timed.dueTime, '14:30');
});

test('Completed At timestamps resolve to completed without triggering invalid value warnings', () => {
  assert.equal(resolveCsvMappedValue('completed', '2026-05-10T12:30:00.000Z'), 'Yes');
  assert.equal(resolveCsvMappedValue('completed', '10.05.2026 09:30'), 'Yes');
  assert.equal(isCsvValueAutoResolved('completed', '2026-05-03T12:00:00Z'), true);
  assert.equal(resolveCsvMappedValue('completed', '31/02/2026'), undefined);
  assert.equal(resolveCsvMappedValue('completed', '2026-02-29'), undefined);

  const headers = ['Task ID', 'Name', 'Completed At', 'Due Date'];
  const parsed = compile(
    table(headers, [
      ['a-1', 'Done via timestamp', '2026-05-10T12:30:00.000Z', '2026-06-01'],
      ['a-2', 'Still open', '', '2026-06-02'],
    ]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  const done = parsed.tasks.find((task) => task.sourceId === 'a-1');
  const open = parsed.tasks.find((task) => task.sourceId === 'a-2');
  assert.equal(done?.completed, true);
  assert.equal(done?.status, 'done');
  assert.equal(open?.completed, false);
  assert.equal(open?.status, 'upcoming');
  assert.deepEqual(parsed.warnings, []);
});

test('handles ClickUp null parent sentinel, bracketed/hashed tags, and dueTime without dueDate', () => {
  const headers = ['Task ID', 'Task Name', 'Parent ID', 'Tags', 'Due Time'];
  const parsed = compile(
    table(headers, [
      ['cu-1', 'Root release', 'null', '[release, ops]', '10:00'],
      ['cu-2', 'Empty brackets', 'none', '[]', ''],
      ['cu-3', 'Json tags & hashtags', 'nil', '["#urgent", "C#"]', ''],
    ]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.tasks[0]?.parentSourceId, undefined);
  assert.equal(parsed.tasks[0]?.dueTime, undefined);
  assert.deepEqual(parsed.tasks[0]?.labels, ['release', 'ops']);
  assert.deepEqual(parsed.tasks[1]?.labels, []);
  assert.deepEqual(parsed.tasks[2]?.labels, ['urgent', 'C#']);

  assert.deepEqual(parsed.warnings, ['Row 2: Due Time "10:00" dropped without a valid Due Date.']);
});

test('external compile suppresses entity synthesis noise so real errors remain visible past 25 labels', () => {
  const manyLabels = Array.from({ length: 52 }, (_, i) => `l${i}`).join(', ');
  const headers = ['Title', 'Project', 'Labels', 'Due Date'];
  const parsed = compile(
    table(headers, [['Loaded task', 'BigProj', manyLabels, 'next Friday']]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.labels.length, 51);
  assert.equal(parsed.tasks[0]?.labels.length, 50);
  assert.ok(parsed.warnings.some((w) => w.includes('invalid Due Date "next Friday" dropped')));
  assert.ok(parsed.warnings.some((w) => w.includes('exceeded 50 labels')));
  assert.ok(!parsed.warnings.some((w) => w.includes('synthesized')));
});

test('decodeCsvBytes decodes UTF-16 LE and BE BOM exports cleanly', () => {
  const sample = 'Title\tProject\n🚀 Launch\tWork\n';
  const le = new Uint8Array(2 + sample.length * 2);
  le[0] = 0xff;
  le[1] = 0xfe;
  const be = new Uint8Array(2 + sample.length * 2);
  be[0] = 0xfe;
  be[1] = 0xff;
  for (let i = 0; i < sample.length; i += 1) {
    const code = sample.charCodeAt(i);
    le[2 + i * 2] = code & 0xff;
    le[2 + i * 2 + 1] = (code >> 8) & 0xff;
    be[2 + i * 2] = (code >> 8) & 0xff;
    be[2 + i * 2 + 1] = code & 0xff;
  }

  assert.equal(decodeCsvBytes(le), sample);
  assert.equal(decodeCsvBytes(be), sample);
});

test('strips zero-width spaces, skips sentinel labels, and resolves P1-P4 and month-name completed dates', () => {
  const rawHeaders = ['Title\u00A0', '\u200BStatus', 'Priority', 'Labels', 'Completed At'];
  const headers = disambiguateCsvHeaders(rawHeaders);
  assert.deepEqual(headers, ['Title', 'Status', 'Priority', 'Labels', 'Completed At']);

  const parsed = compile(
    table(headers, [
      ['Review\u00A0spec', '\u200Btoday', 'P1', 'ops,\u200Burgent, N/A, -', ''],
      ['Low P4 task', 'done', 'P4', 'none', 'Jun 16, 2026'],
      ['Completed dash', '', 'P2', '', '15-Jun-2026'],
    ]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.tasks[0]?.title, 'Review spec');
  assert.equal(parsed.tasks[0]?.status, 'today');
  assert.equal(parsed.tasks[0]?.priority, 'high');
  assert.equal(parsed.tasks[0]?.completed, false);
  assert.deepEqual(parsed.tasks[0]?.labels, ['ops', 'urgent']);
  assert.equal(parsed.tasks[1]?.priority, 'low');
  assert.equal(parsed.tasks[1]?.completed, true);
  assert.equal(parsed.tasks[1]?.status, 'done');
  assert.deepEqual(parsed.tasks[1]?.labels, []);
  assert.equal(parsed.tasks[2]?.priority, 'medium');
  assert.equal(parsed.tasks[2]?.completed, true);
  assert.equal(parsed.tasks[2]?.status, 'done');
  assert.deepEqual(parsed.warnings, []);
});

test('preserves ZWJ emojis/ZWNJ, drops ambiguous auto dates, aligns sep= row numbers, and resolves Completed serials', () => {
  assert.equal(resolveCsvMappedValue('completed', '46188'), 'Yes');
  assert.equal(resolveCsvMappedValue('completed', 'Jun 16TH, 2026'), 'Yes');
  assert.equal(isCsvValueAutoResolved('completed', '15/Jun/2026'), true);

  const headers = ['Title', 'Description', 'Labels', 'Due Date', 'Completed At', 'Parent Task ID'];
  const parsed = compile(
    {
      ...table(headers, [
        ['👩‍💻 report', 'می‌خواهم\u200B ok 👨‍👩‍👧', '👩‍💻', '03/04/2026', '46188', 'n/a'],
        ['Second row', 'desc', '', '2026-06-15', '', '-'],
      ]),
      rowNumberOffset: 1,
    },
    { columnMap: autoMapCsvColumns(headers), dateOrder: 'auto' },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  // ZWJ emojis and ZWNJ preserved; ZWSP stripped; sentinel parents cleared silently
  assert.equal(parsed.tasks[0]?.title, '👩‍💻 report');
  assert.equal(parsed.tasks[0]?.description, 'می‌خواهم ok 👨‍👩‍👧');
  assert.deepEqual(parsed.tasks[0]?.labels, ['👩‍💻']);
  assert.equal(parsed.tasks[0]?.parentSourceId, undefined);
  assert.equal(parsed.tasks[1]?.parentSourceId, undefined);
  assert.equal(parsed.tasks[0]?.completed, true);
  assert.equal(parsed.tasks[0]?.dueDate, undefined);
  // rowNumberOffset: 1 aligns row 0 with file line 3 ("sep=" on line 1, headers on line 2)
  assert.deepEqual(parsed.warnings, ['Row 3: invalid Due Date "03/04/2026" dropped.']);
});

test('isNativeYotaraCsvHeaders rejects external files sharing native column names with non-Yotara values', () => {
  const nativeHeaders = ['Type', 'ID', 'Title', 'Status', 'Priority', 'Completed'];
  assert.equal(
    isNativeYotaraCsvHeaders(nativeHeaders, [
      ['PROJECT', 'p-1', 'Work', 'active', 'medium', 'FALSE'],
      ['TASK', 't-1', 'Do thing', 'today', 'high', 'FALSE'],
    ]),
    true,
  );
  // External CSV using non-Yotara Type (Story/Bug) or non-Yotara Status (In Progress)
  assert.equal(
    isNativeYotaraCsvHeaders(nativeHeaders, [['Bug', '1', 'Fix crash', 'inbox', 'high', 'No']]),
    false,
  );
  assert.equal(
    isNativeYotaraCsvHeaders(nativeHeaders, [
      ['task', '1', 'Build UI', 'In Progress', 'Urgent', 'No'],
    ]),
    false,
  );
  // Regression: mixed/appended rows past row 100 with non-Yotara values still reject fast path.
  const paddedRows = Array.from({ length: 105 }, (_, i) => [
    'task',
    `t-${i + 1}`,
    `Task ${i + 1}`,
    'inbox',
    'medium',
    'No',
  ]);
  paddedRows.push(['task', 't-106', 'Late external row', 'In Progress', 'medium', 'No']);
  assert.equal(isNativeYotaraCsvHeaders(nativeHeaders, paddedRows), false);
});

test('reserves supplied task IDs so generated fallback IDs never collide and drop rows', () => {
  const headers = ['ID', 'Title'];
  const parsed = compile(
    table(headers, [
      ['', 'Generated fallback row'],
      ['external-task-2', 'Explicit colliding row'],
    ]),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.tasks.length, 2);
  assert.equal(parsed.tasks[0]?.title, 'Generated fallback row');
  assert.equal(parsed.tasks[1]?.sourceId, 'external-task-2');
  assert.equal(parsed.tasks[1]?.title, 'Explicit colliding row');
  assert.notEqual(parsed.tasks[0]?.sourceId, parsed.tasks[1]?.sourceId);
  assert.deepEqual(parsed.warnings, []);
});

test('decodeCsvBytes and compileExternalCsvImport enforce byte-size and row-count caps', () => {
  const oversized = new Uint8Array(YOTARA_IMPORT_MAX_FILE_BYTES + 1);
  assert.throws(() => decodeCsvBytes(oversized), /10 MB/);

  const tooManyRows = Array.from({ length: YOTARA_IMPORT_MAX_ROWS + 1 }, (_, i) => [`Task ${i}`]);
  assert.throws(
    () => compile(table(['Title'], tooManyRows), { columnMap: { Title: 'title' } }),
    (err: unknown) => err instanceof YotaraCsvImportError && /20,000-row limit/.test(err.message),
  );
});

test('compileExternalCsvImport enforces a single 25-warning cap across mapper and normalizer warnings', () => {
  const headers = ['ID', 'Title', 'Status', 'Parent Task ID'];
  const rows = Array.from({ length: 30 }, (_, i) => [
    `t-${i}`,
    `Task ${i}`,
    `CustomState-${i}`,
    `missing-parent-${i}`,
  ]);
  const parsed = compile(
    table(headers, rows),
    { columnMap: autoMapCsvColumns(headers) },
    { timeZone: 'UTC', nowIso: '2026-12-15T10:00:00.000Z' },
  );

  assert.equal(parsed.warnings.length, YOTARA_IMPORT_MAX_WARNINGS + 1);
  assert.equal(parsed.warnings[parsed.warnings.length - 1], '+ 35 more warnings');
});
