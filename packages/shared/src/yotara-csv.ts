import type {
  Label,
  Priority,
  Project,
  ProjectColor,
  ProjectKind,
  ProjectSection,
  RecurrenceFrequency,
  RecurrenceRule,
  Task,
  TaskStatus,
} from './domain.js';
import type { LabelIcon } from './label-icons.js';

export type YotaraCsvRecordType = 'task' | 'project' | 'section' | 'label';

export const YOTARA_IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const YOTARA_IMPORT_MAX_PAYLOAD_BYTES = 25 * 1024 * 1024;
export const YOTARA_IMPORT_MAX_TASKS = 10_000;
export const YOTARA_IMPORT_MAX_PROJECTS = 1_000;
export const YOTARA_IMPORT_MAX_SECTIONS = 1_000;
export const YOTARA_IMPORT_MAX_LABELS = 1_000;
export const YOTARA_IMPORT_MAX_COLUMNS = 100;
export const YOTARA_IMPORT_MAX_CELL_CHARS = 100_000;
export const YOTARA_IMPORT_MAX_WARNINGS = 25;
export const YOTARA_IMPORT_MAX_TASK_LABELS = 50;

export interface YotaraCsvExportOptions {
  includeCompleted?: boolean;
  includeSubtasks?: boolean;
  includeDescriptions?: boolean;
  includeArchived?: boolean;
  includeRecurrence?: boolean;
}

export interface YotaraCsvExportInput {
  tasks: readonly Task[];
  projects: readonly Project[];
  sections: readonly ProjectSection[];
  labels: readonly Label[];
  options?: YotaraCsvExportOptions;
}

export interface YotaraCsvRow {
  type: YotaraCsvRecordType;
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  completed: string;
  dueDate: string;
  dueTime: string;
  project: string;
  section: string;
  labels: string;
  parentTaskId: string;
  subtasks: string;
  subtasksDone: string;
  recurrence: string;
  simpleMode: string;
  color: string;
  icon: string;
  projectKind: string;
  pinned: string;
  totalTasks: string;
  completedTasks: string;
  openTasks: string;
  order: string;
  archivedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface YotaraCsvColumnSpec {
  key: keyof YotaraCsvRow;
  label: string;
}

export interface ImportProjectInput {
  sourceId: string;
  name: string;
  description?: string;
  color?: ProjectColor;
  kind: ProjectKind;
  targetDate?: string | null;
  completed: boolean;
  completedAt?: string | null;
  archivedAt?: string | null;
  pinned: boolean;
  sortOrder: number;
}

export interface ImportSectionInput {
  sourceId: string;
  projectSourceId?: string;
  projectName: string;
  name: string;
  sortOrder: number;
}

export interface ImportLabelInput {
  name: string;
  color: string;
  icon: LabelIcon;
  pinned: boolean;
}

export interface ImportTaskInput {
  sourceId: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  completed: boolean;
  dueDate?: string;
  dueTime?: string;
  projectName?: string;
  sectionName?: string;
  labels: string[];
  parentSourceId?: string;
  recurrenceRule?: RecurrenceRule;
  simpleMode: boolean;
  order: number;
  archivedAt?: string;
}

export interface YotaraImportPayload {
  idempotencyKey: string;
  projects: ImportProjectInput[];
  sections: ImportSectionInput[];
  labels: ImportLabelInput[];
  tasks: ImportTaskInput[];
}

export interface YotaraImportResult {
  created: { projects: number; sections: number; labels: number; tasks: number };
  matched: { projects: number; sections: number; labels: number };
  warnings: string[];
}

export interface ParsedYotaraCsvImport {
  projects: ImportProjectInput[];
  sections: ImportSectionInput[];
  labels: ImportLabelInput[];
  tasks: ImportTaskInput[];
  subtaskCount: number;
  warnings: string[];
}

export interface ParseYotaraCsvOptions {
  nowIso?: string;
}

export interface YotaraCsvImportDeps {
  nameKey: (name: string) => string;
  pickLabelColorForName: (name: string) => string;
  defaultLabelIcon: LabelIcon;
  isLabelIcon: (value: string) => value is LabelIcon;
  isProjectColor: (value: string) => value is ProjectColor;
  isProjectKind: (value: string) => value is ProjectKind;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_BY_NAME = new Map<string, number>(
  WEEKDAY_NAMES.map((name, index) => [name.toLowerCase(), index]),
);
const RECURRENCE_FREQUENCIES = new Set<RecurrenceFrequency>([
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'yearly',
]);
const RECURRENCE_PATTERN =
  /^(daily|weekdays|weekly|monthly|yearly)\s+every\s+(\d+)(?:\s+on\s+([A-Za-z,]+))?(?:\s+until\s+(\d{4}-\d{2}-\d{2}))?$/i;

const REQUIRED_YOTARA_HEADERS = ['type', 'id', 'title', 'status', 'priority', 'completed'] as const;
const VALID_STATUSES = new Set<TaskStatus>(['inbox', 'today', 'upcoming', 'done', 'archived']);
const VALID_PRIORITIES = new Set<Priority>(['low', 'medium', 'high']);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const FORMULA_PREFIX_PATTERN = /^'*[=+\-@\t\r]/;
const FORMULA_ESCAPE_PATTERN = /^'+[=+\-@\t\r]/;
const PLAIN_SIGNED_NUMBER_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;
// Preserve \t, \n, and \r so multiline Markdown descriptions and TSV tabs survive.
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export const YOTARA_EXPORT_FILENAME = 'yotara-export.csv';

const NOT_YOTARA_CSV_MESSAGE =
  "This doesn't look like a Yotara export — custom CSV mapping for other apps is coming next.";

export class YotaraCsvImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YotaraCsvImportError';
  }
}

/**
 * Formats a Yotara recurrence rule into a human-readable string that preserves
 * interval, weekday constraints, and end date.
 */
export function formatYotaraRecurrence(rule?: RecurrenceRule | null): string {
  if (!rule) {
    return '';
  }

  const interval = Number.isInteger(rule.interval) && rule.interval > 0 ? rule.interval : 1;
  const parts = [`${rule.frequency} every ${interval}`];

  if (rule.daysOfWeek?.length) {
    const dayTokens = [...new Set(rule.daysOfWeek)]
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      .sort((a, b) => a - b)
      .map((day) => WEEKDAY_NAMES[day]);
    if (dayTokens.length > 0) {
      parts.push(`on ${dayTokens.join(',')}`);
    }
  }

  if (rule.endDate) {
    parts.push(`until ${rule.endDate}`);
  }

  return parts.join(' ');
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/**
 * Parses a Yotara recurrence string produced by `formatYotaraRecurrence`.
 * Returns `undefined` when empty or malformed.
 */
export function parseYotaraRecurrence(raw?: string | null): RecurrenceRule | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }

  const match = RECURRENCE_PATTERN.exec(trimmed);
  if (!match) {
    return undefined;
  }

  const freqCandidate = match[1]?.toLowerCase() ?? '';
  const frequency = (RECURRENCE_FREQUENCIES as Set<string>).has(freqCandidate)
    ? (freqCandidate as RecurrenceFrequency)
    : undefined;
  if (!frequency) {
    return undefined;
  }

  const interval = Number.parseInt(match[2] ?? '', 10);
  if (!Number.isInteger(interval) || interval < 1) {
    return undefined;
  }

  const rule: RecurrenceRule = { frequency, interval };

  if (match[3]) {
    const parsedDays: number[] = [];
    for (const token of match[3].split(',')) {
      const day = WEEKDAY_BY_NAME.get(token.trim().toLowerCase());
      if (day === undefined) {
        return undefined;
      }
      parsedDays.push(day);
    }
    if (parsedDays.length > 0) {
      rule.daysOfWeek = [...new Set(parsedDays)].sort((a, b) => a - b);
    }
  }

  if (match[4]) {
    if (!isValidCalendarDate(match[4])) {
      return undefined;
    }
    rule.endDate = match[4];
  }

  return rule;
}

/**
 * Returns the ordered CSV column definitions for a unified Yotara export,
 * respecting optional column toggles.
 */
export function getYotaraCsvColumns(
  options: Pick<YotaraCsvExportOptions, 'includeDescriptions' | 'includeRecurrence'> = {},
): YotaraCsvColumnSpec[] {
  const includeDescriptions = options.includeDescriptions ?? true;
  const includeRecurrence = options.includeRecurrence ?? true;

  return [
    { key: 'type', label: 'Type' },
    { key: 'id', label: 'ID' },
    { key: 'title', label: 'Title' },
    ...(includeDescriptions ? [{ key: 'description' as const, label: 'Description' }] : []),
    { key: 'status', label: 'Status' },
    { key: 'priority', label: 'Priority' },
    { key: 'completed', label: 'Completed' },
    { key: 'dueDate', label: 'Due Date' },
    { key: 'dueTime', label: 'Due Time' },
    { key: 'project', label: 'Project' },
    { key: 'section', label: 'Section' },
    { key: 'labels', label: 'Labels' },
    { key: 'parentTaskId', label: 'Parent Task ID' },
    { key: 'subtasks', label: 'Subtasks' },
    { key: 'subtasksDone', label: 'Subtasks Done' },
    ...(includeRecurrence ? [{ key: 'recurrence' as const, label: 'Recurrence' }] : []),
    { key: 'simpleMode', label: 'Simple Mode' },
    { key: 'color', label: 'Color' },
    { key: 'icon', label: 'Icon' },
    { key: 'projectKind', label: 'Project Kind' },
    { key: 'pinned', label: 'Pinned' },
    { key: 'totalTasks', label: 'Total Tasks' },
    { key: 'completedTasks', label: 'Completed Tasks' },
    { key: 'openTasks', label: 'Open Tasks' },
    { key: 'order', label: 'Order' },
    { key: 'archivedAt', label: 'Archived At' },
    { key: 'createdAt', label: 'Created At' },
    { key: 'updatedAt', label: 'Updated At' },
  ];
}

function emptyCsvRow(type: YotaraCsvRecordType, id: string, title: string): YotaraCsvRow {
  return {
    type,
    id,
    title,
    description: '',
    status: '',
    priority: '',
    completed: '',
    dueDate: '',
    dueTime: '',
    project: '',
    section: '',
    labels: '',
    parentTaskId: '',
    subtasks: '',
    subtasksDone: '',
    recurrence: '',
    simpleMode: '',
    color: '',
    icon: '',
    projectKind: '',
    pinned: '',
    totalTasks: '',
    completedTasks: '',
    openTasks: '',
    order: '',
    archivedAt: '',
    createdAt: '',
    updatedAt: '',
  };
}

function formatTaskLabelToken(name: string): string {
  return name.replace(/\\/g, '\\\\').replace(/;/g, '\\;');
}

function splitEscapedTaskLabels(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charAt(i);
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw.charAt(i + 1);
      if (next === ';' || next === '\\') {
        current += next;
        i += 1;
        continue;
      }
    }
    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const trimmed = current.trim();
  if (trimmed) tokens.push(trimmed);
  return tokens;
}

/**
 * Builds the normalized rows for Yotara's single unified CSV export:
 * tasks first, followed by project, section, and label definitions.
 */
export function buildYotaraCsvExportRows(input: YotaraCsvExportInput): YotaraCsvRow[] {
  const includeCompleted = input.options?.includeCompleted ?? true;
  const includeSubtasks = input.options?.includeSubtasks ?? true;
  const includeDescriptions = input.options?.includeDescriptions ?? true;
  const includeArchived = input.options?.includeArchived ?? true;
  const includeRecurrence = input.options?.includeRecurrence ?? true;

  const archivedProjectIds = new Set(
    input.projects.filter((project) => Boolean(project.archivedAt)).map((project) => project.id),
  );
  const filteredProjects = input.projects.filter(
    (project) => includeArchived || !project.archivedAt,
  );
  const includedProjectIds = new Set(filteredProjects.map((project) => project.id));

  const projectNames = new Map<string, string>(input.projects.map((p) => [p.id, p.name]));
  const sectionNames = new Map<string, string>(input.sections.map((s) => [s.id, s.name]));
  const labelNames = new Map<string, string>(input.labels.map((l) => [l.id, l.name]));

  const filteredTasks = input.tasks.filter((task) => {
    if (!includeCompleted && task.completed) return false;
    if (!includeSubtasks && task.parentId) return false;
    if (
      !includeArchived &&
      (task.archivedAt || (task.projectId && archivedProjectIds.has(task.projectId)))
    ) {
      return false;
    }
    return true;
  });

  const taskRows: YotaraCsvRow[] = filteredTasks.map((task) => ({
    ...emptyCsvRow('task', task.id, task.title),
    description: includeDescriptions ? (task.description ?? '') : '',
    status: task.status,
    priority: task.priority,
    completed: task.completed ? 'Yes' : 'No',
    dueDate: task.dueDate ?? '',
    dueTime: task.dueTime ?? '',
    project: task.projectId ? (projectNames.get(task.projectId) ?? '') : '',
    section: task.sectionId ? (sectionNames.get(task.sectionId) ?? '') : '',
    labels: (task.labels ?? [])
      .map((id) => formatTaskLabelToken(labelNames.get(id) ?? id))
      .join('; '),
    parentTaskId: task.parentId ?? '',
    subtasks: task.subtaskCount !== undefined ? String(task.subtaskCount) : '',
    subtasksDone:
      task.subtaskCompletedCount !== undefined ? String(task.subtaskCompletedCount) : '',
    recurrence: includeRecurrence ? formatYotaraRecurrence(task.recurrenceRule) : '',
    simpleMode: task.simpleMode ? 'Yes' : 'No',
    order: String(task.order),
    archivedAt: task.archivedAt ?? '',
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  }));

  const projectRows: YotaraCsvRow[] = filteredProjects.map((project) => ({
    ...emptyCsvRow('project', project.id, project.name),
    description: includeDescriptions ? (project.description ?? '') : '',
    completed: project.completedAt ? 'Yes' : 'No',
    dueDate: project.targetDate ?? '',
    project: project.name,
    color: project.color ?? '',
    projectKind: project.kind,
    pinned: project.pinned ? 'Yes' : 'No',
    totalTasks: project.taskCount !== undefined ? String(project.taskCount) : '',
    completedTasks:
      project.completedTaskCount !== undefined ? String(project.completedTaskCount) : '',
    openTasks: project.openTaskCount !== undefined ? String(project.openTaskCount) : '',
    order: String(project.sortOrder),
    archivedAt: project.archivedAt ?? '',
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  }));

  const sectionRows: YotaraCsvRow[] = input.sections
    .filter((section) => includedProjectIds.has(section.projectId))
    .map((section) => ({
      ...emptyCsvRow('section', section.id, section.name),
      project: projectNames.get(section.projectId) ?? '',
      section: section.name,
      order: String(section.sortOrder),
      createdAt: section.createdAt,
      updatedAt: section.updatedAt,
    }));

  const labelRows: YotaraCsvRow[] = input.labels.map((label) => {
    const totalTasks = label.totalTaskCount ?? label.taskCount;
    return {
      ...emptyCsvRow('label', label.id, label.name),
      color: label.color,
      icon: label.icon,
      pinned: label.pinned ? 'Yes' : 'No',
      totalTasks: totalTasks !== undefined ? String(totalTasks) : '',
      completedTasks:
        label.completedTaskCount !== undefined ? String(label.completedTaskCount) : '',
      openTasks: label.openTaskCount !== undefined ? String(label.openTaskCount) : '',
      createdAt: label.createdAt ?? '',
      updatedAt: label.updatedAt ?? '',
    };
  });

  return [...taskRows, ...projectRows, ...sectionRows, ...labelRows];
}

/**
 * Parses an RFC-4180 CSV document into a 2D array of string cells while
 * enforcing column count and per-cell length bounds.
 */
export function parseCsvTable(rawText: string): string[][] {
  if (rawText.includes('\0')) {
    throw new YotaraCsvImportError('File contains binary data and cannot be parsed as CSV.');
  }

  const text = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  if (text.trim().length === 0) {
    return [];
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const pushCell = () => {
    if (row.length + 1 > YOTARA_IMPORT_MAX_COLUMNS) {
      throw new YotaraCsvImportError(
        `${NOT_YOTARA_CSV_MESSAGE} (exceeded ${YOTARA_IMPORT_MAX_COLUMNS}-column limit)`,
      );
    }
    row.push(cell);
    cell = '';
  };

  const pushRow = () => {
    if (row.length === 1 && row[0] === '') {
      row = [];
      return;
    }
    rows.push(row);
    row = [];
  };

  const appendChar = (ch: string) => {
    if (cell.length + ch.length > YOTARA_IMPORT_MAX_CELL_CHARS) {
      throw new YotaraCsvImportError(
        `Cell exceeds the ${YOTARA_IMPORT_MAX_CELL_CHARS.toLocaleString('en-US')}-character limit at row ${rows.length + 1}, column ${row.length + 1}.`,
      );
    }
    cell += ch;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          appendChar('"');
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        appendChar(ch);
      }
      continue;
    }

    if (ch === '"') {
      if (cell.length === 0) {
        inQuotes = true;
      } else {
        appendChar(ch);
      }
      continue;
    }

    if (ch === ',') {
      pushCell();
      continue;
    }

    if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      pushCell();
      pushRow();
      continue;
    }

    if (ch === '\n') {
      pushCell();
      pushRow();
      continue;
    }

    appendChar(ch);
  }

  if (inQuotes) {
    throw new YotaraCsvImportError(
      `Malformed CSV: unclosed quoted field starting before row ${rows.length + 1}.`,
    );
  }

  if (cell.length > 0 || row.length > 0) {
    pushCell();
    pushRow();
  }

  return rows;
}

/**
 * Neutralizes spreadsheet formula injection (SEC-9) while doubling any leading
 * apostrophe before a formula trigger so literal `'=note` values round-trip cleanly.
 */
export function escapeSec9Formula(value: string): string {
  return FORMULA_PREFIX_PATTERN.test(value) && !PLAIN_SIGNED_NUMBER_PATTERN.test(value)
    ? `'${value}`
    : value;
}

/** Formats a single CSV cell with SEC-9 formula escaping and RFC-4180 quoting. */
export function escapeCsvCell(value: string): string {
  const safeValue = escapeSec9Formula(value);
  if (
    safeValue.includes(',') ||
    safeValue.includes('"') ||
    safeValue.includes('\n') ||
    safeValue.includes('\r')
  ) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

/** Reverses a single SEC-9 leading-apostrophe escape added by `escapeSec9Formula`. */
export function unescapeSec9Formula(value: string): string {
  return FORMULA_ESCAPE_PATTERN.test(value) ? value.slice(1) : value;
}

function cleanSingleLine(value: string): string {
  return unescapeSec9Formula(value.replace(CONTROL_CHAR_PATTERN, ''))
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
}

function cleanMultiline(value: string): string | undefined {
  const cleaned = unescapeSec9Formula(value.replace(CONTROL_CHAR_PATTERN, '')).trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseBooleanCell(raw: string): boolean | undefined {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'yes' || normalized === 'true' || normalized === '1') return true;
  if (normalized === 'no' || normalized === 'false' || normalized === '0') return false;
  return undefined;
}

function parseIntegerCell(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeDateCell(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (isValidCalendarDate(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const candidate = trimmed.slice(0, 10);
    return isValidCalendarDate(candidate) ? candidate : undefined;
  }
  return undefined;
}

function normalizeIsoTimestampCell(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function normalizeColorHex(raw: string): string | undefined {
  const trimmed = raw.trim().toLowerCase();
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return undefined;
  }
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return trimmed;
}

/**
 * Caps warning lists to `limit` entries with a trailing overflow summary line.
 */
export function formatImportWarnings(
  warnings: readonly string[],
  limit = YOTARA_IMPORT_MAX_WARNINGS,
): string[] {
  if (warnings.length <= limit) {
    return [...warnings];
  }
  const remaining = warnings.length - limit;
  return [
    ...warnings.slice(0, limit),
    `+ ${remaining} more ${remaining === 1 ? 'warning' : 'warnings'}`,
  ];
}

interface RawIndexedRow {
  rowNumber: number;
  get: (headerLower: string) => string;
}

/**
 * Parses and normalizes a `yotara-export.csv` string into validated import
 * entities ready for preview and `POST /tasks/import`.
 * Builds the parser for a unified Yotara CSV export using injected shared helpers
 * so both Node ESM and bundler entry points resolve sibling modules cleanly.
 */
export function createParseYotaraCsvImport(deps: YotaraCsvImportDeps) {
  const {
    nameKey,
    pickLabelColorForName,
    defaultLabelIcon,
    isLabelIcon,
    isProjectColor,
    isProjectKind,
  } = deps;

  return function parseYotaraCsvImport(
    csvText: string,
    options: ParseYotaraCsvOptions = {},
  ): ParsedYotaraCsvImport {
    const table = parseCsvTable(csvText);
    if (table.length === 0) {
      throw new YotaraCsvImportError('CSV file is empty.');
    }

    const headerRow = table[0] ?? [];
    const columnIndex = new Map<string, number>();
    for (let i = 0; i < headerRow.length; i += 1) {
      const normalizedHeader = cleanSingleLine(headerRow[i] ?? '').toLowerCase();
      if (normalizedHeader && !columnIndex.has(normalizedHeader)) {
        columnIndex.set(normalizedHeader, i);
      }
    }

    for (const required of REQUIRED_YOTARA_HEADERS) {
      if (!columnIndex.has(required)) {
        throw new YotaraCsvImportError(NOT_YOTARA_CSV_MESSAGE);
      }
    }

    const nowIso = options.nowIso ?? new Date().toISOString();
    const warnings: string[] = [];

    const rawRows: RawIndexedRow[] = table.slice(1).map((cells, idx) => ({
      rowNumber: idx + 2,
      get: (headerLower: string) => {
        const colIdx = columnIndex.get(headerLower);
        return colIdx === undefined ? '' : (cells[colIdx] ?? '');
      },
    }));

    const rawProjects: RawIndexedRow[] = [];
    const rawSections: RawIndexedRow[] = [];
    const rawLabels: RawIndexedRow[] = [];
    const rawTasks: RawIndexedRow[] = [];

    for (const row of rawRows) {
      const type = cleanSingleLine(row.get('type')).toLowerCase();
      if (type === 'project') {
        rawProjects.push(row);
      } else if (type === 'section') {
        rawSections.push(row);
      } else if (type === 'label') {
        rawLabels.push(row);
      } else if (type === 'task') {
        rawTasks.push(row);
      } else if (!type) {
        warnings.push(`Row ${row.rowNumber}: missing Type value; row skipped.`);
      } else {
        warnings.push(`Row ${row.rowNumber}: unknown Type "${type}"; row skipped.`);
      }
    }

    const projects: ImportProjectInput[] = [];
    const projectByKey = new Map<string, ImportProjectInput>();
    const seenProjectIds = new Set<string>();

    for (const row of rawProjects) {
      const name = cleanSingleLine(row.get('title')) || cleanSingleLine(row.get('project'));
      if (!name) {
        warnings.push(`Row ${row.rowNumber}: project row has no title and was skipped.`);
        continue;
      }

      const rawId = cleanSingleLine(row.get('id'));
      if (rawId && seenProjectIds.has(rawId)) {
        warnings.push(`Row ${row.rowNumber}: duplicate project ID "${rawId}" skipped.`);
        continue;
      }
      if (rawId) seenProjectIds.add(rawId);

      const key = nameKey(name);
      if (projectByKey.has(key)) {
        warnings.push(`Row ${row.rowNumber}: duplicate project name "${name}" skipped.`);
        continue;
      }

      const rawKind = cleanSingleLine(row.get('project kind')).toLowerCase();
      let kind: ProjectKind = 'project';
      if (rawKind) {
        if (isProjectKind(rawKind)) {
          kind = rawKind;
        } else {
          warnings.push(
            `Row ${row.rowNumber}: invalid project kind "${rawKind}" defaulted to "project".`,
          );
        }
      }

      const rawColor = cleanSingleLine(row.get('color')).toLowerCase();
      let color: ProjectColor | undefined;
      if (rawColor) {
        if (isProjectColor(rawColor)) {
          color = rawColor;
        } else {
          warnings.push(`Row ${row.rowNumber}: unknown project color "${rawColor}" ignored.`);
        }
      }

      const rawTarget = cleanSingleLine(row.get('due date'));
      let targetDate: string | null = null;
      if (rawTarget && kind !== 'ongoing') {
        const parsedTarget = normalizeDateCell(rawTarget);
        if (parsedTarget) {
          targetDate = parsedTarget;
        } else {
          warnings.push(
            `Row ${row.rowNumber}: invalid project target date "${rawTarget}" dropped.`,
          );
        }
      }

      const completed = parseBooleanCell(row.get('completed')) ?? false;
      const rawArchivedAt = cleanSingleLine(row.get('archived at'));
      let archivedAt: string | null = null;
      if (rawArchivedAt) {
        const parsedArchived = normalizeIsoTimestampCell(rawArchivedAt);
        if (parsedArchived) {
          archivedAt = parsedArchived;
        } else {
          warnings.push(
            `Row ${row.rowNumber}: invalid project Archived At "${rawArchivedAt}" dropped.`,
          );
        }
      }

      const project: ImportProjectInput = {
        sourceId: rawId || `synthetic-proj-${row.rowNumber}`,
        name,
        description: cleanMultiline(row.get('description')),
        ...(color ? { color } : {}),
        kind,
        targetDate,
        completed,
        completedAt: completed ? nowIso : null,
        archivedAt,
        pinned: parseBooleanCell(row.get('pinned')) ?? false,
        sortOrder: parseIntegerCell(row.get('order'), projects.length),
      };

      projects.push(project);
      projectByKey.set(key, project);
    }

    const sections: ImportSectionInput[] = [];
    const sectionByKey = new Map<string, ImportSectionInput>();
    const seenSectionIds = new Set<string>();

    const ensureProject = (projectName: string, rowNumber?: number): ImportProjectInput => {
      const key = nameKey(projectName);
      const existing = projectByKey.get(key);
      if (existing) {
        return existing;
      }

      const synthesized: ImportProjectInput = {
        sourceId: `synthetic-proj-${key}`,
        name: projectName,
        kind: 'project',
        targetDate: null,
        completed: false,
        completedAt: null,
        archivedAt: null,
        pinned: false,
        sortOrder: projects.length,
      };
      projects.push(synthesized);
      projectByKey.set(key, synthesized);
      if (rowNumber !== undefined) {
        warnings.push(
          `Row ${rowNumber}: synthesized missing project "${projectName}" referenced without a project row.`,
        );
      }
      return synthesized;
    };

    for (const row of rawSections) {
      const name = cleanSingleLine(row.get('title')) || cleanSingleLine(row.get('section'));
      const projectName = cleanSingleLine(row.get('project'));
      if (!name || !projectName) {
        warnings.push(
          `Row ${row.rowNumber}: section row requires both Title and Project; skipped.`,
        );
        continue;
      }

      const rawId = cleanSingleLine(row.get('id'));
      if (rawId && seenSectionIds.has(rawId)) {
        warnings.push(`Row ${row.rowNumber}: duplicate section ID "${rawId}" skipped.`);
        continue;
      }
      if (rawId) seenSectionIds.add(rawId);

      const project = ensureProject(projectName, row.rowNumber);
      const secKey = `${nameKey(project.name)}\u0000${nameKey(name)}`;
      if (sectionByKey.has(secKey)) {
        warnings.push(
          `Row ${row.rowNumber}: duplicate section "${name}" in project "${project.name}" skipped.`,
        );
        continue;
      }

      const section: ImportSectionInput = {
        sourceId: rawId || `synthetic-sec-${row.rowNumber}`,
        projectSourceId: project.sourceId,
        projectName: project.name,
        name,
        sortOrder: parseIntegerCell(row.get('order'), sections.length),
      };
      sections.push(section);
      sectionByKey.set(secKey, section);
    }

    const ensureSection = (
      projectName: string,
      sectionName: string,
      rowNumber: number,
    ): ImportSectionInput => {
      const project = ensureProject(projectName, rowNumber);
      const secKey = `${nameKey(project.name)}\u0000${nameKey(sectionName)}`;
      const existing = sectionByKey.get(secKey);
      if (existing) {
        return existing;
      }

      const synthesized: ImportSectionInput = {
        sourceId: `synthetic-sec-${rowNumber}-${sections.length}`,
        projectSourceId: project.sourceId,
        projectName: project.name,
        name: sectionName,
        sortOrder: sections.length,
      };
      sections.push(synthesized);
      sectionByKey.set(secKey, synthesized);
      warnings.push(
        `Row ${rowNumber}: synthesized missing section "${sectionName}" in project "${project.name}".`,
      );
      return synthesized;
    };

    const labels: ImportLabelInput[] = [];
    const labelByKey = new Map<string, ImportLabelInput>();
    const seenLabelIds = new Set<string>();

    for (const row of rawLabels) {
      const name = cleanSingleLine(row.get('title'));
      if (!name) {
        warnings.push(`Row ${row.rowNumber}: label row has no title and was skipped.`);
        continue;
      }

      const rawId = cleanSingleLine(row.get('id'));
      if (rawId && seenLabelIds.has(rawId)) {
        warnings.push(`Row ${row.rowNumber}: duplicate label ID "${rawId}" skipped.`);
        continue;
      }
      if (rawId) seenLabelIds.add(rawId);

      const key = nameKey(name);
      if (labelByKey.has(key)) {
        warnings.push(`Row ${row.rowNumber}: duplicate label "${name}" skipped.`);
        continue;
      }

      const rawColor = cleanSingleLine(row.get('color'));
      const normalizedColor = rawColor ? normalizeColorHex(rawColor) : undefined;
      if (rawColor && !normalizedColor) {
        warnings.push(
          `Row ${row.rowNumber}: invalid label color "${rawColor}" for "${name}"; using palette color.`,
        );
      }

      const rawIcon = cleanSingleLine(row.get('icon'));
      let icon: LabelIcon = defaultLabelIcon;
      if (rawIcon) {
        if (isLabelIcon(rawIcon)) {
          icon = rawIcon;
        } else {
          warnings.push(
            `Row ${row.rowNumber}: unknown label icon "${rawIcon}" for "${name}"; using "${defaultLabelIcon}".`,
          );
        }
      }

      const label: ImportLabelInput = {
        name,
        color: normalizedColor ?? pickLabelColorForName(name),
        icon,
        pinned: parseBooleanCell(row.get('pinned')) ?? false,
      };
      labels.push(label);
      labelByKey.set(key, label);
    }

    const ensureLabel = (labelName: string, rowNumber: number): ImportLabelInput => {
      const key = nameKey(labelName);
      const existing = labelByKey.get(key);
      if (existing) {
        return existing;
      }

      const synthesized: ImportLabelInput = {
        name: labelName,
        color: pickLabelColorForName(labelName),
        icon: defaultLabelIcon,
        pinned: false,
      };
      labels.push(synthesized);
      labelByKey.set(key, synthesized);
      warnings.push(
        `Row ${rowNumber}: synthesized missing label "${labelName}" referenced without a label row.`,
      );
      return synthesized;
    };

    interface ProvisionalTask {
      rowNumber: number;
      task: ImportTaskInput;
    }

    const provisionalTasks: ProvisionalTask[] = [];
    const seenTaskIds = new Set<string>();
    let syntheticTaskSeq = 0;

    for (const row of rawTasks) {
      const title = cleanSingleLine(row.get('title'));
      if (!title) {
        warnings.push(`Row ${row.rowNumber}: task row has an empty Title and was skipped.`);
        continue;
      }

      const rawId = cleanSingleLine(row.get('id'));
      if (rawId && seenTaskIds.has(rawId)) {
        warnings.push(`Row ${row.rowNumber}: duplicate task ID "${rawId}" skipped.`);
        continue;
      }
      if (rawId) {
        seenTaskIds.add(rawId);
      }

      const sourceId = rawId || `synthetic-task-${++syntheticTaskSeq}`;

      const rawDueDate = cleanSingleLine(row.get('due date'));
      let dueDate: string | undefined;
      if (rawDueDate) {
        dueDate = normalizeDateCell(rawDueDate);
        if (!dueDate) {
          warnings.push(`Row ${row.rowNumber}: invalid Due Date "${rawDueDate}" dropped.`);
        }
      }

      const rawDueTime = cleanSingleLine(row.get('due time'));
      let dueTime: string | undefined;
      if (rawDueTime) {
        if (!dueDate) {
          warnings.push(
            `Row ${row.rowNumber}: Due Time "${rawDueTime}" dropped without a valid Due Date.`,
          );
        } else if (!TIME_PATTERN.test(rawDueTime)) {
          warnings.push(`Row ${row.rowNumber}: invalid Due Time "${rawDueTime}" dropped.`);
        } else {
          dueTime = rawDueTime;
        }
      }

      const rawStatus = cleanSingleLine(row.get('status')).toLowerCase();
      const rawCompleted = cleanSingleLine(row.get('completed'));
      const parsedCompleted = parseBooleanCell(rawCompleted);
      if (rawCompleted && parsedCompleted === undefined) {
        warnings.push(
          `Row ${row.rowNumber}: invalid Completed value "${rawCompleted}" treated as No.`,
        );
      }

      let statusValid = false;
      let parsedStatus: TaskStatus = 'inbox';
      if (rawStatus) {
        if ((VALID_STATUSES as Set<string>).has(rawStatus)) {
          parsedStatus = rawStatus as TaskStatus;
          statusValid = true;
        } else {
          warnings.push(`Row ${row.rowNumber}: invalid Status "${rawStatus}" ignored.`);
        }
      }

      const rawArchivedAt = cleanSingleLine(row.get('archived at'));
      let archivedAt: string | undefined;
      if (rawArchivedAt) {
        archivedAt = normalizeIsoTimestampCell(rawArchivedAt);
        if (!archivedAt) {
          warnings.push(`Row ${row.rowNumber}: invalid Archived At "${rawArchivedAt}" dropped.`);
        }
      }

      let completed = parsedCompleted ?? (parsedStatus === 'done' || parsedStatus === 'archived');
      let status: TaskStatus;

      if (archivedAt) {
        if (parsedCompleted === false) {
          warnings.push(
            `Row ${row.rowNumber}: task has Archived At set; keeping status "archived" and completed = true.`,
          );
        }
        status = 'archived';
        completed = true;
      } else if (statusValid && parsedStatus === 'archived') {
        if (parsedCompleted === false) {
          warnings.push(
            `Row ${row.rowNumber}: Status "archived" conflicted with Completed = No; un-archiving task.`,
          );
          status = 'done'; // Server resolves done + completed=false via normalizeStatusOnCompletion(..., tz)
          completed = false;
        } else {
          status = 'archived';
          completed = true;
          archivedAt = nowIso;
        }
      } else if (completed) {
        if (statusValid && parsedStatus !== 'done') {
          warnings.push(
            `Row ${row.rowNumber}: Completed = Yes overrode Status "${parsedStatus}" to "done".`,
          );
        }
        status = 'done';
      } else if (statusValid) {
        status = parsedStatus;
      } else {
        status = dueDate ? 'upcoming' : 'inbox';
      }

      const rawPriority = cleanSingleLine(row.get('priority')).toLowerCase();
      let priority: Priority = 'medium';
      if (rawPriority) {
        if ((VALID_PRIORITIES as Set<string>).has(rawPriority)) {
          priority = rawPriority as Priority;
        } else {
          warnings.push(
            `Row ${row.rowNumber}: invalid Priority "${rawPriority}" defaulted to "medium".`,
          );
        }
      }

      const projectNameRaw = cleanSingleLine(row.get('project'));
      const sectionNameRaw = cleanSingleLine(row.get('section'));
      let projectName: string | undefined;
      let sectionName: string | undefined;

      if (projectNameRaw) {
        const project = ensureProject(projectNameRaw, row.rowNumber);
        projectName = project.name;
        if (sectionNameRaw) {
          const section = ensureSection(project.name, sectionNameRaw, row.rowNumber);
          sectionName = section.name;
        }
      } else if (sectionNameRaw) {
        warnings.push(
          `Row ${row.rowNumber}: Section "${sectionNameRaw}" dropped because task has no Project.`,
        );
      }

      const rawLabels = cleanSingleLine(row.get('labels'));
      const taskLabelNames: string[] = [];
      const taskLabelKeys = new Set<string>();
      if (rawLabels) {
        for (const labelName of splitEscapedTaskLabels(rawLabels)) {
          if (!labelName) continue;
          const label = ensureLabel(labelName, row.rowNumber);
          const key = nameKey(label.name);
          if (taskLabelKeys.has(key)) continue;
          if (taskLabelNames.length >= YOTARA_IMPORT_MAX_TASK_LABELS) {
            warnings.push(
              `Row ${row.rowNumber}: exceeded ${YOTARA_IMPORT_MAX_TASK_LABELS} labels on one task; extra labels dropped.`,
            );
            break;
          }
          taskLabelKeys.add(key);
          taskLabelNames.push(label.name);
        }
      }

      const rawRecurrence = cleanSingleLine(row.get('recurrence'));
      let recurrenceRule: RecurrenceRule | undefined;
      if (rawRecurrence) {
        recurrenceRule = parseYotaraRecurrence(rawRecurrence);
        if (!recurrenceRule) {
          warnings.push(
            `Row ${row.rowNumber}: unrecognized Recurrence "${rawRecurrence}" cleared.`,
          );
        }
      }

      const rawParentId = cleanSingleLine(row.get('parent task id'));
      const simpleMode = parseBooleanCell(row.get('simple mode')) ?? false;
      if (simpleMode) {
        dueDate = undefined;
        dueTime = undefined;
      }

      provisionalTasks.push({
        rowNumber: row.rowNumber,
        task: {
          sourceId,
          title,
          description: cleanMultiline(row.get('description')),
          status,
          priority,
          completed,
          ...(dueDate ? { dueDate } : {}),
          ...(dueTime ? { dueTime } : {}),
          ...(projectName ? { projectName } : {}),
          ...(sectionName ? { sectionName } : {}),
          labels: taskLabelNames,
          ...(rawParentId ? { parentSourceId: rawParentId } : {}),
          ...(recurrenceRule ? { recurrenceRule } : {}),
          simpleMode,
          order: parseIntegerCell(row.get('order'), provisionalTasks.length),
          ...(archivedAt ? { archivedAt } : {}),
        },
      });
    }

    if (projects.length > YOTARA_IMPORT_MAX_PROJECTS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${YOTARA_IMPORT_MAX_PROJECTS.toLocaleString('en-US')}-project limit (${projects.length} projects).`,
      );
    }
    if (sections.length > YOTARA_IMPORT_MAX_SECTIONS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${YOTARA_IMPORT_MAX_SECTIONS.toLocaleString('en-US')}-section limit (${sections.length} sections).`,
      );
    }
    if (labels.length > YOTARA_IMPORT_MAX_LABELS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${YOTARA_IMPORT_MAX_LABELS.toLocaleString('en-US')}-label limit (${labels.length} labels).`,
      );
    }
    if (provisionalTasks.length > YOTARA_IMPORT_MAX_TASKS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${YOTARA_IMPORT_MAX_TASKS.toLocaleString('en-US')}-task limit (${provisionalTasks.length} tasks).`,
      );
    }

    // Resolve subtask hierarchy: flatten depth > 1 to root ancestor, promote orphans,
    // and inherit parent Project/Section when omitted on child rows.
    const taskBySourceId = new Map<string, ProvisionalTask>(
      provisionalTasks.map((entry) => [entry.task.sourceId, entry]),
    );

    let subtaskCount = 0;
    for (const entry of provisionalTasks) {
      const parentId = entry.task.parentSourceId;
      if (!parentId) continue;

      if (parentId === entry.task.sourceId || !taskBySourceId.has(parentId)) {
        warnings.push(
          `Row ${entry.rowNumber}: parent task "${parentId}" not found in CSV; promoted to top-level task.`,
        );
        delete entry.task.parentSourceId;
        continue;
      }

      const visited = new Set<string>([entry.task.sourceId]);
      let cursorId: string | undefined = parentId;
      let depth = 0;
      let rootEntry: ProvisionalTask | undefined;
      let cycleDetected = false;

      while (cursorId) {
        if (visited.has(cursorId)) {
          cycleDetected = true;
          break;
        }
        visited.add(cursorId);
        const candidate = taskBySourceId.get(cursorId);
        if (!candidate) {
          break;
        }
        rootEntry = candidate;
        depth += 1;
        cursorId = candidate.task.parentSourceId;
      }

      if (cycleDetected || !rootEntry || rootEntry.task.sourceId === entry.task.sourceId) {
        warnings.push(
          `Row ${entry.rowNumber}: circular parent reference for "${entry.task.title}"; promoted to top-level task.`,
        );
        delete entry.task.parentSourceId;
        continue;
      }

      if (depth > 1) {
        warnings.push(
          `Row ${entry.rowNumber}: nested subtask flattened to root task "${rootEntry.task.title}".`,
        );
        entry.task.parentSourceId = rootEntry.task.sourceId;
      }

      if (!entry.task.projectName && rootEntry.task.projectName) {
        entry.task.projectName = rootEntry.task.projectName;
        if (!entry.task.sectionName && rootEntry.task.sectionName) {
          entry.task.sectionName = rootEntry.task.sectionName;
        }
      } else if (
        entry.task.projectName &&
        rootEntry.task.projectName &&
        nameKey(entry.task.projectName) !== nameKey(rootEntry.task.projectName)
      ) {
        warnings.push(
          `Row ${entry.rowNumber}: subtask project "${entry.task.projectName}" aligned to parent project "${rootEntry.task.projectName}".`,
        );
        entry.task.projectName = rootEntry.task.projectName;
        entry.task.sectionName = rootEntry.task.sectionName;
      }

      subtaskCount += 1;
    }

    return {
      projects,
      sections,
      labels,
      tasks: provisionalTasks.map((entry) => entry.task),
      subtaskCount,
      warnings,
    };
  };
}
