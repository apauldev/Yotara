import type {
  Priority,
  ProjectColor,
  ProjectKind,
  RecurrenceRule,
  Task,
  Project,
  ProjectSection,
  Label,
  TaskStatus,
} from '../domain.js';
import type { LabelIcon } from '../label-icons.js';

export type YotaraCsvRecordType = 'task' | 'project' | 'section' | 'label';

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
 * with `inferCsvDateOrder` or an explicit user choice.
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

export interface CsvImportConstants {
  maxFileBytes: number;
  maxPayloadBytes: number;
  maxTasks: number;
  maxProjects: number;
  maxSections: number;
  maxLabels: number;
  maxColumns: number;
  maxRows: number;
  maxCellChars: number;
  maxWarnings: number;
  maxTaskLabels: number;
  requiredYotaraHeaders: readonly string[];
  nativeRowTypes: ReadonlySet<string>;
  nativeTaskStatuses: ReadonlySet<TaskStatus>;
  nativeTaskPriorities: ReadonlySet<Priority>;
  canonicalFieldByTarget: Readonly<Record<CsvImportTargetField, string>>;
}

export interface CsvWarningAggregatorInstance {
  add(rowNumber: number, reason: string): unknown;
  addUnrowed(reason: string): unknown;
  addMessage(message: string): unknown;
  toArray(limit?: number): string[];
}

export interface YotaraCsvImportDeps {
  constants: CsvImportConstants;
  nameKey: (name: string) => string;
  pickLabelColorForName: (name: string) => string;
  defaultLabelIcon: LabelIcon;
  isLabelIcon: (value: string) => value is LabelIcon;
  isProjectColor: (value: string) => value is ProjectColor;
  isProjectKind: (value: string) => value is ProjectKind;
  YotaraCsvImportError: new (message: string) => Error;
  ImportWarningAggregator: new () => CsvWarningAggregatorInstance;
  cleanSingleLine: (value: string) => string;
  cleanMultiline: (value: string) => string | undefined;
  escapeSemicolonToken: (value: string) => string;
  splitEscapedSemicolonTokens: (raw: string, options?: { trimAndFilter?: boolean }) => string[];
  parseBooleanCell: (raw: string) => boolean | undefined;
  parseIntegerCell: (raw: string, fallback: number) => number;
  normalizeIsoTimestampCell: (raw: string) => string | undefined;
  normalizeColorHex: (raw: string) => string | undefined;
  normalizeDateCell: (raw: string, regionalOrder?: CsvDateOrder | 'auto') => string | undefined;
  inferCsvDateOrder: (values: Iterable<string>) => CsvDateOrder | undefined;
  detectCsvDelimiter: (rawText: string) => CsvDelimiter;
  hasExcelSepDirective: (rawText: string) => boolean;
  parseCsvTable: (rawText: string, options?: ParseCsvTableOptions) => string[][];
  formatYotaraRecurrence: (rule?: RecurrenceRule | null) => string;
  parseYotaraRecurrence: (raw?: string | null) => RecurrenceRule | undefined;
}

export interface CsvImportSourceRow {
  rowNumber: number;
  get: (field: string) => string;
}

export interface CsvImportRowGroups {
  projects: CsvImportSourceRow[];
  sections: CsvImportSourceRow[];
  labels: CsvImportSourceRow[];
  tasks: CsvImportSourceRow[];
}

export type CsvImportTargetField =
  | 'title'
  | 'description'
  | 'project'
  | 'section'
  | 'labels'
  | 'status'
  | 'priority'
  | 'completed'
  | 'dueDate'
  | 'dueTime'
  | 'recurrence'
  | 'id'
  | 'parentTaskId'
  | 'archivedAt'
  | 'simpleMode'
  | 'order';

export type CsvValueField = 'status' | 'priority' | 'completed';

/**
 * Raw source value -> canonical token, per value field. An empty-string
 * token means "explicitly ignore this value" (set by the mapper UI).
 */
export type CsvImportValueMap = Partial<Record<CsvValueField, Readonly<Record<string, string>>>>;

export interface CsvImportMappingConfig {
  /** Exact source header text -> Yotara target field. Unmapped headers are ignored. */
  columnMap: Readonly<Record<string, CsvImportTargetField>>;
  valueMap?: CsvImportValueMap;
  /** Preset whose row/value transforms apply, when one was detected or chosen. */
  presetId?: string;
  /** Applied to tasks whose mapped project is empty (or unmapped). */
  defaultProject?: string;
  dateOrder?: CsvDateOrder | 'auto';
  labelSeparator?: 'auto' | ',' | ';' | '|';
}

export interface CsvImportTable {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  /**
   * Extra lines stripped before the header row (e.g. an Excel `sep=`
   * directive). Warning row numbers are offset by this so they match
   * line numbers in the source file. Defaults to 0.
   */
  rowNumberOffset?: number;
}

export interface CsvImportPresetRowContext {
  /** Current Todoist section name, or `null` before the first section row. */
  sectionName: string | null;
  /** Last task source id per INDENT depth (index = indent - 1). */
  indentStack: string[];
}

export interface CsvImportPresetRowOutcome {
  skip?: boolean;
  /** Aggregated warning reason recorded when the row is skipped. */
  reason?: string;
  overrides?: Partial<Record<CsvImportTargetField, string>>;
}

export interface CsvImportPreset {
  id: string;
  label: string;
  /** Normalized header keys that must all be present to detect this preset. */
  signature: readonly string[];
  /** Normalized header key -> target field. */
  columnMap: Readonly<Record<string, CsvImportTargetField>>;
  valueMap?: CsvImportValueMap;
  labelSeparator?: CsvImportMappingConfig['labelSeparator'];
  /** True when the row represents an all-day item whose UTC midnight timestamp must not timezone-shift. */
  isRowAllDay?: (normalizedRow: Readonly<Record<string, string>>) => boolean;
  transformRow?: (
    context: CsvImportPresetRowContext,
    normalizedRow: Readonly<Record<string, string>>,
    base: Readonly<Partial<Record<CsvImportTargetField, string>>>,
  ) => CsvImportPresetRowOutcome;
}

export interface CompileExternalCsvOptions {
  timeZone?: string;
  nowIso?: string;
}

export interface CsvMapperDeps {
  constants: CsvImportConstants;
  normalizeCsvImportRows: (
    groups: CsvImportRowGroups,
    options?: {
      nowIso?: string;
      warnOnSynthesizedEntities?: boolean;
      preWarnings?: readonly string[];
    },
  ) => ParsedYotaraCsvImport;
  parseCsvDateValue: (raw: string, options?: ParseCsvDateOptions) => ParsedCsvDateValue | undefined;
  inferCsvDateOrder: (values: Iterable<string>) => CsvDateOrder | undefined;
  parseCsvTimeCell: (raw: string) => string | undefined;
  formatYotaraRecurrence: (rule?: RecurrenceRule | null) => string;
  parseYotaraRecurrence: (raw?: string | null) => RecurrenceRule | undefined;
  cleanCsvToken: (value: string) => string;
  normalizeCsvHeaderKey: (header: string) => string;
  normalizeValueKey: (value: string) => string;
  escapeSemicolonToken: (value: string) => string;
  splitEscapedSemicolonTokens: (raw: string, options?: { trimAndFilter?: boolean }) => string[];
  getCsvImportPreset: (id: string) => CsvImportPreset | undefined;
  resolveCsvMappedValue: (
    field: CsvValueField,
    raw: string,
    valueMap?: CsvImportValueMap,
  ) => string | undefined;
  ImportWarningAggregator: new () => CsvWarningAggregatorInstance;
  YotaraCsvImportError: new (message: string) => Error;
}
