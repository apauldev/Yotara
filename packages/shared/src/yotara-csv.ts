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
export const YOTARA_IMPORT_MAX_ROWS = 20_000;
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

export type CsvDelimiter = ',' | ';' | '\t';

export interface ParseCsvTableOptions {
  delimiter?: CsvDelimiter;
  maxRows?: number;
}

/**
 * How numeric regional dates (e.g. `03/04/2026`) are read: `MDY` = month
 * first, `DMY` = day first. `auto` uses per-value evidence (a component
 * greater than 12 can only be a day) and falls back to `MDY` when a value
 * is genuinely ambiguous; callers that care should resolve `auto` first
 * with {@link inferCsvDateOrder} or an explicit user choice.
 */
export type CsvDateOrder = 'MDY' | 'DMY';

export interface ParseCsvDateOptions {
  dateOrder?: CsvDateOrder | 'auto';
  /** IANA zone used to localize zoned timestamps; defaults to the runtime zone. */
  timeZone?: string;
  /**
   * Under `dateOrder: 'auto'`, controls numeric regional dates whose month/day
   * components are both <= 12: `'mdy'` falls back to MDY (default), while
   * `'reject'` returns `undefined` so ambiguous imports warn instead of guessing.
   */
  ambiguousAuto?: 'mdy' | 'reject';
}

export interface ParsedCsvDateValue {
  /** ISO calendar date, `YYYY-MM-DD`. */
  date: string;
  /** Wall-clock time in the resolved zone, `HH:MM`, when the source carried one. */
  time?: string;
}

export interface ParseYotaraCsvOptions {
  nowIso?: string;
  /** Column delimiter; `auto` detects from the sampled rows. Defaults to `,`. */
  delimiter?: CsvDelimiter | 'auto';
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
// Strip C0/DEL control chars (keeping \t, \n, \r), zero-width spaces, and BOMs.
// ZWNJ/ZWJ (\u200C/\u200D) are deliberately preserved: they are meaningful in
// emoji sequences and scripts such as Persian, so free text must keep them.
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\uFEFF]/g;

export const YOTARA_EXPORT_FILENAME = 'yotara-export.csv';

const NOT_YOTARA_CSV_MESSAGE =
  "This doesn't look like a Yotara export. If it came from another app, use the import mapper instead.";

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
 * Checks whether a decoded CSV string exceeds `YOTARA_IMPORT_MAX_FILE_BYTES`
 * in UTF-8 without encoding short inputs unnecessarily.
 */
function exceedsMaxCsvBytes(rawText: string, maxBytes = YOTARA_IMPORT_MAX_FILE_BYTES): boolean {
  if (rawText.length > maxBytes) {
    return true;
  }
  // Every JS code unit encodes to at most 3 UTF-8 bytes (or 4 for surrogate
  // pairs, which take 2 code units = 2 bytes/code unit).
  if (rawText.length * 3 <= maxBytes) {
    return false;
  }
  return new TextEncoder().encode(rawText).byteLength > maxBytes;
}

/**
 * Parses an RFC-4180 CSV document into a 2D array of string cells while
 * enforcing input byte size, row count, column count, and per-cell length bounds.
 */
export function parseCsvTable(rawText: string, options: ParseCsvTableOptions = {}): string[][] {
  if (exceedsMaxCsvBytes(rawText)) {
    const maxMb = Math.round(YOTARA_IMPORT_MAX_FILE_BYTES / (1024 * 1024));
    throw new YotaraCsvImportError(`CSV input exceeds the ${maxMb} MB file size limit.`);
  }
  if (rawText.includes('\0')) {
    throw new YotaraCsvImportError('File contains binary data and cannot be parsed as CSV.');
  }

  const maxRows = options.maxRows ?? YOTARA_IMPORT_MAX_ROWS;

  // An Excel `sep=` directive declares the delimiter when the caller did
  // not pass an explicit one; an explicit option always wins.
  const { text, sepDelimiter } = stripExcelSepDirective(rawText);
  const delimiter = options.delimiter ?? sepDelimiter ?? ',';
  if (delimiter !== ',' && delimiter !== ';' && delimiter !== '\t') {
    throw new YotaraCsvImportError('Invalid CSV delimiter; expected ",", ";", or tab.');
  }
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
        `CSV file exceeds the ${YOTARA_IMPORT_MAX_COLUMNS}-column limit.`,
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
    if (rows.length + 1 > maxRows) {
      throw new YotaraCsvImportError(
        `CSV file exceeds the ${maxRows.toLocaleString('en-US')}-row limit. Please split the CSV into smaller batches.`,
      );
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

    if (ch === delimiter) {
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

const CSV_DELIMITER_CANDIDATES: readonly CsvDelimiter[] = [',', ';', '\t'];
const EXCEL_SEP_DIRECTIVE_PATTERN = /^sep=([,;\t])(?:\r\n|\r|\n|$)/i;

function isCsvDelimiter(value: string): value is CsvDelimiter {
  return value === ',' || value === ';' || value === '\t';
}

function stripExcelSepDirective(rawText: string): {
  text: string;
  sepDelimiter?: CsvDelimiter;
} {
  const withoutBom = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  const match = EXCEL_SEP_DIRECTIVE_PATTERN.exec(withoutBom);
  if (!match) {
    return { text: withoutBom };
  }
  const candidate = match[1] ?? '';
  return {
    text: withoutBom.slice(match[0].length),
    sepDelimiter: isCsvDelimiter(candidate) ? candidate : undefined,
  };
}

/** True when the document opens with an Excel `sep=<char>` directive line. */
export function hasExcelSepDirective(rawText: string): boolean {
  return stripExcelSepDirective(rawText).sepDelimiter !== undefined;
}

/**
 * Sniffs the column delimiter (` , ` ; ` or tab) from the first few logical
 * rows of a CSV document, ignoring delimiter characters inside quotes.
 * Honors an Excel `sep=<char>` directive on line 1 when present.
 * The candidate appearing in the most sampled rows wins; ties break on
 * total occurrences, then on candidate order (comma first). Files with no
 * delimiter at all (single column) fall back to comma.
 */
export function detectCsvDelimiter(rawText: string): CsvDelimiter {
  const { text, sepDelimiter } = stripExcelSepDirective(rawText);
  if (sepDelimiter) {
    return sepDelimiter;
  }
  const maxSampleChars = 4096;
  const maxSampleRows = 5;

  const rowCounts: Array<Record<CsvDelimiter, number>> = [];
  let current: Record<CsvDelimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  let atFieldStart = true;

  const finishRow = () => {
    rowCounts.push(current);
    current = { ',': 0, ';': 0, '\t': 0 };
    atFieldStart = true;
  };

  const sampleLength = Math.min(text.length, maxSampleChars);
  for (let i = 0; i < sampleLength && rowCounts.length < maxSampleRows; i += 1) {
    const ch = text[i] ?? '';

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }

    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      continue;
    }

    if (isCsvDelimiter(ch)) {
      current[ch] += 1;
      atFieldStart = true;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      finishRow();
      continue;
    }

    atFieldStart = false;
  }

  if (
    rowCounts.length < maxSampleRows &&
    (current[','] > 0 || current[';'] > 0 || current['\t'] > 0)
  ) {
    finishRow();
  }

  let best: CsvDelimiter = ',';
  let bestCoverage = 0;
  let bestTotal = 0;
  for (const candidate of CSV_DELIMITER_CANDIDATES) {
    let coverage = 0;
    let total = 0;
    for (const counts of rowCounts) {
      total += counts[candidate];
      if (counts[candidate] > 0) {
        coverage += 1;
      }
    }
    if (coverage > bestCoverage || (coverage === bestCoverage && total > bestTotal)) {
      best = candidate;
      bestCoverage = coverage;
      bestTotal = total;
    }
  }

  return best;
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
    .replace(/[\r\n\t\u00A0]+/g, ' ')
    .trim();
}

function cleanMultiline(value: string): string | undefined {
  const cleaned = unescapeSec9Formula(value.replace(CONTROL_CHAR_PATTERN, ''));
  return cleaned.trim().length > 0 ? cleaned : undefined;
}

function parseBooleanCell(raw: string): boolean | undefined {
  const normalized = raw.replace(CONTROL_CHAR_PATTERN, '').trim().toLowerCase();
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

function normalizeDateCell(raw: string, regionalOrder?: CsvDateOrder | 'auto'): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (isValidCalendarDate(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const candidate = trimmed.slice(0, 10);
    return isValidCalendarDate(candidate) ? candidate : undefined;
  }
  if (regionalOrder) {
    return parseCsvDateValue(trimmed, { dateOrder: regionalOrder, ambiguousAuto: 'reject' })?.date;
  }
  return undefined;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function to24Hour(hour: number, ampm: string | undefined): number | undefined {
  if (ampm) {
    const marker = ampm.toLowerCase();
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    if (marker === 'pm') {
      return hour === 12 ? 12 : hour + 12;
    }
    return hour === 12 ? 0 : hour;
  }
  return hour <= 23 ? hour : undefined;
}

interface ParsedTimeParts {
  hour: number;
  minute: number;
  second: number;
}

function parseTimeParts(
  hourRaw: string | undefined,
  minuteRaw: string,
  secondRaw: string | undefined,
  ampm: string | undefined,
): ParsedTimeParts | undefined {
  const hour24 = to24Hour(Number(hourRaw ?? '0'), ampm);
  const minute = Number(minuteRaw);
  const second = secondRaw ? Number(secondRaw) : 0;
  if (hour24 === undefined || minute > 59 || second > 59) {
    return undefined;
  }
  return { hour: hour24, minute, second };
}

function formatTimeParts(parts: ParsedTimeParts): string {
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * Converts an instant to a calendar date + wall-clock time in `timeZone`
 * (runtime zone when omitted). Returns `undefined` for an invalid zone.
 */
function instantToParsedDate(instantMs: number, timeZone?: string): ParsedCsvDateValue | undefined {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      ...(timeZone ? { timeZone } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(instantMs));
  } catch {
    return undefined;
  }

  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get('year');
  const month = values.get('month');
  const day = values.get('day');
  const minute = values.get('minute');
  let hour = values.get('hour');
  if (!year || !month || !day || !hour || !minute) {
    return undefined;
  }
  // Some engines report midnight as hour 24 with hour12: false.
  if (hour === '24') {
    hour = '00';
  }
  const date = `${year}-${month}-${day}`;
  return isValidCalendarDate(date) ? { date, time: `${hour}:${minute}` } : undefined;
}

/**
 * Parses the date (and optional time) forms external CSV exports use:
 * ISO dates/timestamps (`YYYY-MM-DD`, `YYYY/MM/DD`, `…T09:30:00Z`,
 * `…T09:30:00.000+0000`, `… 09:30 +02:00`) and numeric regional dates
 * (`03/04/2026`, `03.04.2026`, `2026-04-03 9:30 PM`). Fractional seconds
 * are accepted and truncated. Natural-language phrases ("next Friday",
 * "morgen") are intentionally unsupported — callers surface them as
 * dropped-date warnings. Zoned timestamps are converted into
 * `options.timeZone`; naive timestamps keep their wall-clock time.
 */
export function parseCsvDateValue(
  raw: string,
  options: ParseCsvDateOptions = {},
): ParsedCsvDateValue | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  const finish = (
    year: number,
    month: number,
    day: number,
    time: ParsedTimeParts | undefined,
    zone: string | undefined,
  ): ParsedCsvDateValue | undefined => {
    const date = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
    if (!isValidCalendarDate(date)) {
      return undefined;
    }
    if (!time) {
      return { date };
    }
    if (!zone) {
      return { date, time: formatTimeParts(time) };
    }
    const offsetMinutes = (() => {
      if (zone.toLowerCase() === 'z') {
        return 0;
      }
      const sign = zone.startsWith('-') ? -1 : 1;
      const digits = zone.slice(1).replace(':', '');
      const offsetHours = Number(digits.slice(0, 2));
      const offsetMins = Number(digits.slice(2, 4));
      if (offsetHours > 23 || offsetMins > 59) {
        return Number.NaN;
      }
      return sign * (offsetHours * 60 + offsetMins);
    })();
    if (!Number.isFinite(offsetMinutes)) {
      return undefined;
    }
    const instantMs =
      Date.UTC(year, month - 1, day, time.hour, time.minute, time.second) - offsetMinutes * 60_000;
    return instantToParsedDate(instantMs, options.timeZone);
  };

  const splitDateAndTime = (
    input: string,
  ): { dateText: string; time?: ParsedTimeParts; zone?: string } | undefined => {
    const colonIdx = input.indexOf(':');
    if (colonIdx < 0) {
      return { dateText: input };
    }
    let hourStart = colonIdx;
    while (hourStart > 0 && colonIdx - hourStart < 2 && /\d/.test(input[hourStart - 1] ?? '')) {
      hourStart -= 1;
    }
    const hourLen = colonIdx - hourStart;
    if (hourLen === 0 || hourStart === 0) {
      return undefined;
    }
    const sep = input[hourStart - 1];
    if (sep !== 'T' && sep !== ' ') {
      return undefined;
    }
    const dateText = input.slice(0, hourStart - 1).trimEnd();
    if (!dateText) {
      return undefined;
    }
    const timeTail = input.slice(hourStart);
    const timeHead = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?/.exec(timeTail);
    if (!timeHead) {
      return undefined;
    }
    let remainder = timeTail.slice(timeHead[0].length).trim();
    let ampm: string | undefined;
    const ampmPrefix = remainder.slice(0, 2).toLowerCase();
    if (ampmPrefix === 'am' || ampmPrefix === 'pm') {
      const nextCh = remainder[2];
      if (nextCh === undefined || /[\szZ+-]/.test(nextCh)) {
        ampm = remainder.slice(0, 2);
        remainder = remainder.slice(2).trim();
      }
    }
    let zone: string | undefined;
    if (remainder) {
      if (!/^(?:[Zz]|[+-]\d{2}:?\d{2})$/.test(remainder)) {
        return undefined;
      }
      zone = remainder;
    }
    const time = parseTimeParts(timeHead[1], timeHead[2], timeHead[3], ampm);
    if (!time) {
      return undefined;
    }
    return { dateText, time, zone };
  };

  const excelSerialMatch = /^(\d{5})(?:\.(\d+))?$/.exec(trimmed);
  if (excelSerialMatch) {
    let serialDays = Number(excelSerialMatch[1]);
    // Restrict to 1970-01-01..2100-01-01 so random small/year numbers are never coerced.
    if (serialDays >= 25569 && serialDays <= 73051) {
      const fraction = excelSerialMatch[2] ? Number(`0.${excelSerialMatch[2]}`) : 0;
      let totalMinutes = fraction > 0 ? Math.round(fraction * 1440) : 0;
      if (totalMinutes >= 1440) {
        serialDays += 1;
        totalMinutes -= 1440;
      }
      const dateObj = new Date(Date.UTC(1899, 11, 30) + serialDays * 86_400_000);
      let time: ParsedTimeParts | undefined;
      if (totalMinutes > 0) {
        time = {
          hour: Math.floor(totalMinutes / 60),
          minute: totalMinutes % 60,
          second: 0,
        };
      }
      return finish(
        dateObj.getUTCFullYear(),
        dateObj.getUTCMonth() + 1,
        dateObj.getUTCDate(),
        time,
        undefined,
      );
    }
  }

  const split = splitDateAndTime(trimmed);
  if (!split) {
    return undefined;
  }
  const { dateText, time, zone } = split;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(dateText);
  if (isoMatch) {
    const [, yearRaw, monthRaw, dayRaw] = isoMatch;
    return finish(Number(yearRaw), Number(monthRaw), Number(dayRaw), time, zone);
  }

  const regionalMatch = /^(\d{1,2})([-./])(\d{1,2})\2(\d{2}|\d{4})$/.exec(dateText);
  if (regionalMatch) {
    const [, firstRaw, , secondComponentRaw, yearRaw] = regionalMatch;
    const first = Number(firstRaw);
    const second = Number(secondComponentRaw);
    let month: number;
    let day: number;
    if (options.dateOrder === 'MDY' || options.dateOrder === 'DMY') {
      month = options.dateOrder === 'MDY' ? first : second;
      day = options.dateOrder === 'MDY' ? second : first;
    } else if (first > 12 && second <= 12) {
      day = first;
      month = second;
    } else if (first <= 12 && second > 12) {
      month = first;
      day = second;
    } else if (options.ambiguousAuto === 'reject') {
      return undefined;
    } else {
      // MDY evidence, or a genuinely ambiguous value: default to MDY.
      month = first;
      day = second;
    }
    let year = Number(yearRaw);
    if (yearRaw.length === 2) {
      year += year <= 69 ? 2000 : 1900;
    }
    return finish(year, month, day, time, zone);
  }

  const expandTwoDigitYear = (rawYear: string): number => {
    const n = Number(rawYear);
    return rawYear.length === 2 ? n + (n <= 69 ? 2000 : 1900) : n;
  };
  const collapsedDate = dateText.replace(/\s+/g, ' ');
  const dmyMonthMatch =
    /^(\d{1,2})(?:st|nd|rd|th)?[-/ ]([A-Za-z]+)(?:, ?|[-/ ])(\d{4}|\d{2})$/i.exec(collapsedDate);
  if (dmyMonthMatch) {
    const month = ENGLISH_MONTHS[dmyMonthMatch[2]?.toLowerCase() ?? ''];
    if (month) {
      return finish(
        expandTwoDigitYear(dmyMonthMatch[3]),
        month,
        Number(dmyMonthMatch[1]),
        time,
        zone,
      );
    }
  }

  const mdyMonthMatch =
    /^([A-Za-z]+)[-/ ](\d{1,2})(?:st|nd|rd|th)?(?:, ?|[-/ ])(\d{4}|\d{2})$/i.exec(collapsedDate);
  if (mdyMonthMatch) {
    const month = ENGLISH_MONTHS[mdyMonthMatch[1]?.toLowerCase() ?? ''];
    if (month) {
      return finish(
        expandTwoDigitYear(mdyMonthMatch[3]),
        month,
        Number(mdyMonthMatch[2]),
        time,
        zone,
      );
    }
  }

  return undefined;
}

const ENGLISH_MONTHS: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const REGIONAL_DATE_PREFIX_PATTERN = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})(?![-./]\d)/;

/**
 * Infers the date order of numeric regional dates from sample values: a
 * first component above 12 can only be a day (DMY), a second component
 * above 12 can only be a day (MDY). Returns `undefined` when no sample
 * decides the order (all values ≤ 12 or no regional dates) or when
 * samples contradict each other — the caller should then ask the user
 * or fall back deliberately rather than guessing silently.
 */
export function inferCsvDateOrder(values: Iterable<string>): CsvDateOrder | undefined {
  let evidence: CsvDateOrder | undefined;
  for (const value of values) {
    const match = REGIONAL_DATE_PREFIX_PATTERN.exec(value.trim());
    if (!match) {
      continue;
    }
    const first = Number(match[1]);
    const second = Number(match[2]);
    const valueEvidence: CsvDateOrder | undefined =
      first > 12 && second <= 12 ? 'DMY' : second > 12 && first <= 12 ? 'MDY' : undefined;
    if (valueEvidence && evidence && valueEvidence !== evidence) {
      return undefined;
    }
    if (valueEvidence) {
      evidence = valueEvidence;
    }
  }
  return evidence;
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

/**
 * Collects per-row import warnings and collapses repeats of the same
 * reason into one line listing the affected rows, so a file with
 * thousands of identical problems (e.g. natural-language dates an
 * importer cannot parse) produces a readable preview instead of
 * thousands of near-identical strings. Reasons are the warning text
 * without any `Row N:` prefix.
 */
export class ImportWarningAggregator {
  private readonly groups = new Map<
    string,
    { reason: string; rows: number[]; unrowedCount: number }
  >();

  add(rowNumber: number, reason: string): this {
    const group = this.groupFor(reason);
    group.rows.push(rowNumber);
    return this;
  }

  addUnrowed(reason: string): this {
    this.groupFor(reason).unrowedCount += 1;
    return this;
  }

  /** Accepts an already-formatted warning, e.g. `Row 12: invalid Due Date …`. */
  addMessage(message: string): this {
    const match = /^Row (\d+):\s*(.*)$/s.exec(message);
    if (match) {
      return this.add(Number(match[1]), match[2] ?? message);
    }
    return this.addUnrowed(message);
  }

  get size(): number {
    let total = 0;
    for (const group of this.groups.values()) {
      total += group.rows.length + group.unrowedCount;
    }
    return total;
  }

  toArray(limit = YOTARA_IMPORT_MAX_WARNINGS): string[] {
    const rendered: string[] = [];
    for (const group of this.groups.values()) {
      rendered.push(renderWarningGroup(group));
    }
    return formatImportWarnings(rendered, limit);
  }

  private groupFor(reason: string): { reason: string; rows: number[]; unrowedCount: number } {
    let group = this.groups.get(reason);
    if (!group) {
      group = { reason, rows: [], unrowedCount: 0 };
      this.groups.set(reason, group);
    }
    return group;
  }
}

function renderWarningGroup(group: {
  reason: string;
  rows: number[];
  unrowedCount: number;
}): string {
  const total = group.rows.length + group.unrowedCount;
  if (group.rows.length === 0) {
    return total > 1 ? `${group.reason} (x${total})` : group.reason;
  }
  if (group.rows.length === 1 && group.unrowedCount === 0) {
    return `Row ${group.rows[0]}: ${group.reason}`;
  }
  const shown = group.rows.slice(0, 3).join(', ');
  const overflow = group.rows.length > 3 ? ` (+${group.rows.length - 3} more)` : '';
  const unrowedSuffix = group.unrowedCount > 0 ? ` (x${group.unrowedCount} unrowed)` : '';
  return `Rows ${shown}${overflow}: ${group.reason}${unrowedSuffix}`;
}

/**
 * One source row for the CSV import normalizer, addressed by canonical
 * (lowercase) field name: `title`, `project`, `due date`, `parent task id`,
 * and so on. Missing fields read as `''`. The native Yotara parser builds
 * these from a parsed table; external-format mappers build them from
 * their own column/value mapping, then share this exact normalization —
 * cleaning, synthesis, 1-level subtask flattening, and entity caps.
 *
 * Canonical formats are the caller's responsibility: `due date` is an ISO
 * calendar date (`YYYY-MM-DD`) and `due time` is `HH:MM` (24-hour), so
 * external mappers must pre-parse source dates with
 * `parseCsvDateValue(..., { dateOrder, timeZone })` and split the result
 * across those two fields before building rows. (A full ISO timestamp
 * supplied as `due date` is truncated to its date part and its time is
 * dropped — populate `due time` explicitly when the source carries one.)
 * Likewise `archived at` is an ISO timestamp, booleans are `Yes`/`No`,
 * and task `labels` are `;`-separated with `\;` escaping.
 */
export interface CsvImportSourceRow {
  rowNumber: number;
  get: (field: string) => string;
}

/** Source rows already grouped by record type, ready for normalization. */
export interface CsvImportRowGroups {
  projects: CsvImportSourceRow[];
  sections: CsvImportSourceRow[];
  labels: CsvImportSourceRow[];
  tasks: CsvImportSourceRow[];
}

/**
 * Builds the shared normalization core: grouped canonical source rows in,
 * validated `ParsedYotaraCsvImport` out (entity synthesis from task
 * references, Status/Completed/Archived resolution, hierarchy flattening
 * and orphan promotion so payloads satisfy the server's strict checks,
 * and entity caps). Dates arrive canonical (`YYYY-MM-DD` + separate
 * `HH:MM` due time — see {@link CsvImportSourceRow}); this core
 * deliberately does not re-parse regional formats. Injected helpers keep
 * Node ESM and bundler entry points resolving sibling modules cleanly.
 */
export function createNormalizeCsvImportRows(deps: YotaraCsvImportDeps) {
  const {
    nameKey,
    pickLabelColorForName,
    defaultLabelIcon,
    isLabelIcon,
    isProjectColor,
    isProjectKind,
  } = deps;

  return function normalizeCsvImportRows(
    groups: CsvImportRowGroups,
    options: Pick<ParseYotaraCsvOptions, 'nowIso'> & {
      warnOnSynthesizedEntities?: boolean;
      dateOrder?: CsvDateOrder | 'auto';
      preWarnings?: readonly string[];
    } = {},
  ): ParsedYotaraCsvImport {
    const nowIso = options.nowIso ?? new Date().toISOString();
    const warnOnSynthesizedEntities = options.warnOnSynthesizedEntities ?? true;
    const dateOrder = options.dateOrder;
    // Collect through the aggregator so warnings come back as grouped
    // reason lines (capped like the display lists) instead of one string
    // per affected row.
    const warningAggregator = new ImportWarningAggregator();
    const warnings = {
      push: (message: string) => {
        warningAggregator.addMessage(message);
      },
    };
    const synthesizedProjectNames: string[] = [];
    const synthesizedSectionNames: string[] = [];
    const synthesizedLabelNames: string[] = [];

    const {
      projects: rawProjects,
      sections: rawSections,
      labels: rawLabels,
      tasks: rawTasks,
    } = groups;

    const projects: ImportProjectInput[] = [];
    const projectByKey = new Map<string, ImportProjectInput>();
    const seenProjectIds = new Set<string>();
    const reservedProjectIds = new Set<string>();
    for (const row of rawProjects) {
      const rawId = cleanSingleLine(row.get('id'));
      if (rawId) reservedProjectIds.add(rawId);
    }
    const mintProjectSourceId = (base: string): string => {
      let candidate = base;
      let seq = 0;
      while (reservedProjectIds.has(candidate)) {
        seq += 1;
        candidate = `${base}-${seq}`;
      }
      reservedProjectIds.add(candidate);
      return candidate;
    };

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
        const parsedTarget = normalizeDateCell(rawTarget, dateOrder);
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
        sourceId: rawId || mintProjectSourceId(`synthetic-proj-${row.rowNumber}`),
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
    const reservedSectionIds = new Set<string>();
    for (const row of rawSections) {
      const rawId = cleanSingleLine(row.get('id'));
      if (rawId) reservedSectionIds.add(rawId);
    }
    const mintSectionSourceId = (base: string): string => {
      let candidate = base;
      let seq = 0;
      while (reservedSectionIds.has(candidate)) {
        seq += 1;
        candidate = `${base}-${seq}`;
      }
      reservedSectionIds.add(candidate);
      return candidate;
    };

    const ensureProject = (projectName: string, rowNumber?: number): ImportProjectInput => {
      const key = nameKey(projectName);
      const existing = projectByKey.get(key);
      if (existing) {
        return existing;
      }

      const synthesized: ImportProjectInput = {
        sourceId: mintProjectSourceId(`synthetic-proj-${key}`),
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
        synthesizedProjectNames.push(`"${projectName}"`);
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
        sourceId: rawId || mintSectionSourceId(`synthetic-sec-${row.rowNumber}`),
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
        sourceId: mintSectionSourceId(`synthetic-sec-${rowNumber}-${sections.length}`),
        projectSourceId: project.sourceId,
        projectName: project.name,
        name: sectionName,
        sortOrder: sections.length,
      };
      sections.push(synthesized);
      sectionByKey.set(secKey, synthesized);
      synthesizedSectionNames.push(`"${sectionName}" in "${project.name}"`);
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

    const ensureLabel = (labelName: string): ImportLabelInput => {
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
      synthesizedLabelNames.push(`"${labelName}"`);
      return synthesized;
    };

    interface ProvisionalTask {
      rowNumber: number;
      task: ImportTaskInput;
    }

    const provisionalTasks: ProvisionalTask[] = [];
    const seenTaskIds = new Set<string>();
    const reservedTaskIds = new Set<string>();
    for (const row of rawTasks) {
      const rawId = cleanSingleLine(row.get('id'));
      if (rawId) reservedTaskIds.add(rawId);
    }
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

      let sourceId = rawId;
      if (!sourceId) {
        do {
          syntheticTaskSeq += 1;
          sourceId = `synthetic-task-${syntheticTaskSeq}`;
        } while (reservedTaskIds.has(sourceId));
        reservedTaskIds.add(sourceId);
      }

      const rawDueDate = cleanSingleLine(row.get('due date'));
      let dueDate: string | undefined;
      if (rawDueDate) {
        dueDate = normalizeDateCell(rawDueDate, dateOrder);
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
          const label = ensureLabel(labelName);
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

    // Synthesized-entity summaries are assembled separately and pinned
    // ahead of the overflow line below, so the display cap applied to
    // per-row warnings can never crowd them out.
    const synthesizedSummaryLines: string[] = [];
    if (warnOnSynthesizedEntities) {
      const addSynthesizedSummary = (
        singular: string,
        plural: string,
        names: string[],
        suffix: string,
      ) => {
        if (names.length === 0) return;
        if (names.length === 1) {
          synthesizedSummaryLines.push(`synthesized missing ${singular} ${names[0]} ${suffix}.`);
          return;
        }
        const shown = names.slice(0, 3).join(', ');
        const overflow = names.length > 3 ? ` (+${names.length - 3} more)` : '';
        synthesizedSummaryLines.push(
          `synthesized ${names.length} missing ${plural} ${suffix}: ${shown}${overflow}.`,
        );
      };
      addSynthesizedSummary(
        'project',
        'projects',
        synthesizedProjectNames,
        'referenced without a project row',
      );
      addSynthesizedSummary(
        'section',
        'sections',
        synthesizedSectionNames,
        'referenced without a section row',
      );
      addSynthesizedSummary(
        'label',
        'labels',
        synthesizedLabelNames,
        'referenced without a label row',
      );
    }

    const allBodyWarnings = [
      ...(options.preWarnings ?? []),
      ...warningAggregator.toArray(Number.POSITIVE_INFINITY),
    ];
    const available = Math.max(0, YOTARA_IMPORT_MAX_WARNINGS - synthesizedSummaryLines.length);
    const shownBodyWarnings = allBodyWarnings.slice(0, available);
    const hiddenBodyCount = allBodyWarnings.length - shownBodyWarnings.length;
    const finalWarnings = [
      ...shownBodyWarnings,
      ...synthesizedSummaryLines,
      ...(hiddenBodyCount > 0
        ? [`+ ${hiddenBodyCount} more ${hiddenBodyCount === 1 ? 'warning' : 'warnings'}`]
        : []),
    ];

    return {
      projects,
      sections,
      labels,
      tasks: provisionalTasks.map((entry) => entry.task),
      subtaskCount,
      warnings: finalWarnings,
    };
  };
}

/**
 * Parses and normalizes a `yotara-export.csv` string into validated import
 * entities ready for preview and `POST /tasks/import`. Detects the native
 * header set, splits rows by `Type`, and delegates to the shared
 * normalization core ({@link createNormalizeCsvImportRows}).
 */
export function createParseYotaraCsvImport(deps: YotaraCsvImportDeps) {
  const normalizeCsvImportRows = createNormalizeCsvImportRows(deps);

  return function parseYotaraCsvImport(
    csvText: string,
    options: ParseYotaraCsvOptions = {},
  ): ParsedYotaraCsvImport {
    const delimiter =
      options.delimiter === 'auto' ? detectCsvDelimiter(csvText) : (options.delimiter ?? ',');
    const table = parseCsvTable(csvText, { delimiter });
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

    // A stripped `sep=` directive occupied file line 1, so warning row
    // numbers shift by one to stay aligned with the source file.
    const rowNumberOffset = hasExcelSepDirective(csvText) ? 1 : 0;
    const rawRows: CsvImportSourceRow[] = table.slice(1).map((cells, idx) => ({
      rowNumber: idx + 2 + rowNumberOffset,
      get: (headerLower: string) => {
        const colIdx = columnIndex.get(headerLower);
        return colIdx === undefined ? '' : (cells[colIdx] ?? '');
      },
    }));

    const groups: CsvImportRowGroups = { projects: [], sections: [], labels: [], tasks: [] };
    const typeWarnings: string[] = [];

    for (const row of rawRows) {
      const type = cleanSingleLine(row.get('type')).toLowerCase();
      if (type === 'project') {
        groups.projects.push(row);
      } else if (type === 'section') {
        groups.sections.push(row);
      } else if (type === 'label') {
        groups.labels.push(row);
      } else if (type === 'task') {
        groups.tasks.push(row);
      } else if (!type) {
        typeWarnings.push(`Row ${row.rowNumber}: missing Type value; row skipped.`);
      } else {
        typeWarnings.push(`Row ${row.rowNumber}: unknown Type "${type}"; row skipped.`);
      }
    }

    const dateValues = [
      ...groups.projects.map((row) => cleanSingleLine(row.get('due date'))),
      ...groups.tasks.map((row) => cleanSingleLine(row.get('due date'))),
    ].filter(Boolean);
    const inferredDateOrder = inferCsvDateOrder(dateValues) ?? 'auto';

    const typeWarningAggregator = new ImportWarningAggregator();
    for (const warning of typeWarnings) {
      typeWarningAggregator.addMessage(warning);
    }
    return normalizeCsvImportRows(groups, {
      nowIso: options.nowIso,
      dateOrder: inferredDateOrder,
      preWarnings: typeWarningAggregator.toArray(Number.POSITIVE_INFINITY),
    });
  };
}
