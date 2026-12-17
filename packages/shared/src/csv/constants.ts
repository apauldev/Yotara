import type { Priority, TaskStatus } from '../domain.js';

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

export const YOTARA_EXPORT_FILENAME = 'yotara-export.csv';

export class YotaraCsvImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YotaraCsvImportError';
  }
}

export const REQUIRED_YOTARA_HEADERS = [
  'type',
  'id',
  'title',
  'status',
  'priority',
  'completed',
] as const;
export const NATIVE_ROW_TYPES: ReadonlySet<string> = new Set([
  'project',
  'section',
  'label',
  'task',
]);
export const NATIVE_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'inbox',
  'today',
  'upcoming',
  'done',
  'archived',
]);
export const NATIVE_TASK_PRIORITIES: ReadonlySet<Priority> = new Set<Priority>([
  'low',
  'medium',
  'high',
]);

export const CSV_IMPORT_TARGET_FIELDS = [
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'project', label: 'Project' },
  { key: 'section', label: 'Section' },
  { key: 'labels', label: 'Labels' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'completed', label: 'Completed' },
  { key: 'dueDate', label: 'Due Date' },
  { key: 'dueTime', label: 'Due Time' },
  { key: 'recurrence', label: 'Recurrence' },
  { key: 'id', label: 'Task ID' },
  { key: 'parentTaskId', label: 'Parent Task ID' },
  { key: 'archivedAt', label: 'Archived At' },
  { key: 'simpleMode', label: 'Simple Mode' },
  { key: 'order', label: 'Order' },
] as const;

export const CANONICAL_FIELD_BY_TARGET = {
  title: 'title',
  description: 'description',
  project: 'project',
  section: 'section',
  labels: 'labels',
  status: 'status',
  priority: 'priority',
  completed: 'completed',
  dueDate: 'due date',
  dueTime: 'due time',
  recurrence: 'recurrence',
  id: 'id',
  parentTaskId: 'parent task id',
  archivedAt: 'archived at',
  simpleMode: 'simple mode',
  order: 'order',
} as const;

export const CSV_IMPORT_CONSTANTS = {
  maxFileBytes: YOTARA_IMPORT_MAX_FILE_BYTES,
  maxPayloadBytes: YOTARA_IMPORT_MAX_PAYLOAD_BYTES,
  maxTasks: YOTARA_IMPORT_MAX_TASKS,
  maxProjects: YOTARA_IMPORT_MAX_PROJECTS,
  maxSections: YOTARA_IMPORT_MAX_SECTIONS,
  maxLabels: YOTARA_IMPORT_MAX_LABELS,
  maxColumns: YOTARA_IMPORT_MAX_COLUMNS,
  maxRows: YOTARA_IMPORT_MAX_ROWS,
  maxCellChars: YOTARA_IMPORT_MAX_CELL_CHARS,
  maxWarnings: YOTARA_IMPORT_MAX_WARNINGS,
  maxTaskLabels: YOTARA_IMPORT_MAX_TASK_LABELS,
  requiredYotaraHeaders: REQUIRED_YOTARA_HEADERS,
  nativeRowTypes: NATIVE_ROW_TYPES,
  nativeTaskStatuses: NATIVE_TASK_STATUSES,
  nativeTaskPriorities: NATIVE_TASK_PRIORITIES,
  canonicalFieldByTarget: CANONICAL_FIELD_BY_TARGET,
} as const;
