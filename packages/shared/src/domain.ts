import type { LabelIcon } from './label-icons.js';

export const PRIORITIES = ['low', 'medium', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TASK_STATUSES = ['inbox', 'today', 'upcoming', 'done', 'archived'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const WORKSPACE_MODES = ['personal', 'team'] as const;
export type WorkspaceMode = (typeof WORKSPACE_MODES)[number];

export const PROJECT_COLORS = ['sage', 'teal', 'olive', 'clay', 'forest', 'deep-ocean'] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export function isProjectColor(value: unknown): value is ProjectColor {
  return typeof value === 'string' && (PROJECT_COLORS as readonly string[]).includes(value);
}

export const PROJECT_KINDS = ['project', 'ongoing'] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

/** Lifecycle filter for the project list (`GET /projects?status=`). */
export const PROJECT_LIST_STATUSES = ['active', 'completed', 'archived', 'all'] as const;
export type ProjectListStatus = (typeof PROJECT_LIST_STATUSES)[number];

export function isProjectKind(value: unknown): value is ProjectKind {
  return typeof value === 'string' && (PROJECT_KINDS as readonly string[]).includes(value);
}

export const RECURRENCE_FREQUENCIES = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  endDate?: string; // ISO date — repeat stops after this date
  daysOfWeek?: number[]; // 0=Sun, 1=Mon...6=Sat. For weekly with specific days or weekdays frequency
}

// ─── Core Domain Types ───────────────────────────────────────────────────────

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  workspaceMode?: WorkspaceMode;
  onboardingCompleted?: boolean;
  archiveAutoDelete?: boolean;
  createdAt: string; // ISO 8601
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  color?: ProjectColor;
  kind: ProjectKind;
  targetDate?: string | null;
  completedAt?: string | null;
  archivedAt?: string | null;
  sortOrder: number;
  pinned: boolean;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  taskCount: number;
  completedTaskCount: number;
  openTaskCount: number;
}

/**
 * An optional, flat heading inside a project. A section is a display aid only:
 * it never changes a task's status, dates, labels, or completion.
 */
export interface ProjectSection {
  id: string;
  projectId: string;
  name: string;
  sortOrder: number;
  taskCount: number;
  completedTaskCount: number;
  openTaskCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  icon: LabelIcon;
  pinned: boolean;
  userId: string;
  /** Legacy alias of totalTaskCount, kept for older API consumers. */
  taskCount?: number;
  /** Attached tasks that are open (not completed, not deleted). */
  openTaskCount?: number;
  /** Attached tasks are completed and not deleted. */
  completedTaskCount?: number;
  /** Attached tasks that are not deleted (open + completed). */
  totalTaskCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  completed: boolean;
  dueDate?: string; // ISO 8601 date string
  dueTime?: string; // 'HH:mm' local wall-clock time
  simpleMode?: boolean;
  projectId?: string;
  /** Optional section inside the project. Absent means unsectioned. */
  sectionId?: string;
  parentId?: string;
  recurrenceRule?: RecurrenceRule;
  baseTaskId?: string;
  subtaskCount?: number;
  subtaskCompletedCount?: number;
  archivedAt?: string;
  /** Set when the task sits in Trash; cleared on restore. */
  deletedAt?: string;
  /** Name of the retired project this task was deleted with (Trash listings only). */
  deletedProjectName?: string;
  permanentArchive?: boolean;
  labels?: string[]; // label IDs
  order: number;
  createdAt: string;
  updatedAt: string;
}

/** Allowed fields for bulk task updates. Excludes fields with per-task uniqueness (title, description, subtasks, parentId, recurrenceRule, order). */
export interface BatchTaskPatchDto {
  projectId?: string | null;
  sectionId?: string | null;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  status?: TaskStatus;
  completed?: boolean;
  labels?: string[];
}

/** Apply the same patch to several tasks in one request. */
export interface BatchUpdateTasksDto {
  taskIds: string[];
  patch: BatchTaskPatchDto;
}

/** Result of applying a batch update to tasks. */
export interface BatchUpdateTasksResponse {
  ok: true;
  updated: number;
  missing: string[];
}

// ─── API Response Wrappers ───────────────────────────────────────────────────

export interface ApiResponse<T> {
  data: T;
  meta?: {
    total?: number;
    page?: number;
    pageSize?: number;
  };
}

export interface PaginationMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PaginatedResponse<T> {
  data: T;
  meta: PaginationMeta;
}

export interface ApiError {
  statusCode: number;
  message: string;
  error?: string;
}

// ─── Request / DTO types ─────────────────────────────────────────────────────

export interface CreateTaskDto {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: Priority;
  dueDate?: string;
  dueTime?: string; // 'HH:mm'; requires a dueDate
  simpleMode?: boolean;
  projectId?: string | null;
  /** Assign the new task to a section of the selected project. */
  sectionId?: string | null;
  parentId?: string;
  recurrenceRule?: RecurrenceRule;
  labels?: string[];
  subtasks?: { title: string; completed?: boolean }[];
}

export interface UpdateTaskDto {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: Priority;
  dueDate?: string | null; // null clears a persisted date; undefined leaves it unchanged
  dueTime?: string | null; // null clears a persisted time; undefined leaves it unchanged
  simpleMode?: boolean;
  projectId?: string | null;
  /** `null` moves the task back to the project's unsectioned group. */
  sectionId?: string | null;
  parentId?: string | null;
  recurrenceRule?: RecurrenceRule | null;
  permanentArchive?: boolean;
  labels?: string[];
  completed?: boolean;
  order?: number;
  subtasks?: { title: string; completed?: boolean }[];
}

export interface CreateLabelDto {
  name: string;
  color?: string;
  icon?: LabelIcon;
  pinned?: boolean;
}

export interface UpdateLabelDto {
  name?: string;
  color?: string;
  icon?: LabelIcon;
  pinned?: boolean;
}

export interface MergeLabelDto {
  targetId: string;
}

export interface LabelMergeResult {
  /** Task associations that pointed at the source label before the merge. */
  movedTaskCount: number;
}

export type LabelFilterMode = 'any' | 'all';

export interface CreateProjectDto {
  name: string;
  description?: string;
  color?: ProjectColor;
  kind?: ProjectKind;
  targetDate?: string | null;
  pinned?: boolean;
}

/** Payload emitted by the project form. `description: null` clears an existing description on edit. */
export interface ProjectFormPayload extends Omit<CreateProjectDto, 'description'> {
  description: string | null;
}

export interface UpdateProjectDto extends Omit<Partial<CreateProjectDto>, 'description' | 'color'> {
  /** `null` clears the description. */
  description?: string | null;
  /** `null` clears the color. */
  color?: ProjectColor | null;
  sortOrder?: number;
}

export interface CreateProjectSectionDto {
  name: string;
}

export interface UpdateProjectSectionDto {
  name?: string;
  sortOrder?: number;
}

export interface ReorderProjectSectionsDto {
  projectId: string;
  ids: string[];
}

// ─── Notification Types ─────────────────────────────────────────────────────

export const NOTIFICATION_TYPES = ['due_today', 'overdue', 'due_time'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface Notification {
  id: string;
  taskId: string | null;
  type: NotificationType;
  title: string;
  body: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

// ─── Search Types ───────────────────────────────────────────────────────────

export interface SearchTaskResult {
  task: Task;
  project: Project | null;
  score: number;
  matchReasons: string[];
}

export interface SearchProjectResult {
  project: Project;
  score: number;
  matchReasons: string[];
}

export interface SearchLabelResult {
  label: Label;
  score: number;
  matchReasons: string[];
}

export interface SearchResponse {
  query: string;
  normalizedQuery: string;
  tasks: SearchTaskResult[];
  projects: SearchProjectResult[];
  labels: SearchLabelResult[];
}

// ─── Calendar Types ─────────────────────────────────────────────────────────

/**
 * A connected calendar feed.
 *
 * The feed URL is a credential, so it is never part of this shape — only the
 * host it points at, which is enough for a person to recognise it.
 */
export interface CalendarSource {
  id: string;
  name: string;
  color: string;
  enabled: boolean;
  /** The host of the feed URL. The URL itself is never exposed. */
  host: string;
  /** How many events this source currently has stored. */
  eventCount: number;
  lastFetchedAt: string | null;
  lastSuccessAt: string | null;
  /** A short, safe description of the last failure. Never contains the URL. */
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCalendarSourceDto {
  /** The ICS feed URL. It is stored encrypted and never returned. */
  url: string;
  name?: string;
  color?: string;
}

export interface UpdateCalendarSourceDto {
  name?: string;
  color?: string;
  enabled?: boolean;
}

/**
 * The result of a fetch: what the sync did, not what it found.
 */
export interface CalendarSyncStatus {
  sourceId: string;
  /** How many events the source now has stored. */
  eventCount: number;
  lastFetchedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  /** True when a limit cut the stored set short. */
  truncated: boolean;
}

/**
 * An event as the reader sees it.
 *
 * `dayKeys` and the times are projected into the reader's own zone by the
 * server, so the client groups by them and never does timezone arithmetic of
 * its own.
 */
export interface CalendarEventDto {
  id: string;
  sourceId: string;
  sourceName: string;
  sourceColor: string;
  summary: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  /** The reader-local days this event occupies. One entry for an ordinary event. */
  dayKeys: string[];
  /** Reader-local start time (HH:mm). Null for an all-day event. */
  startTime: string | null;
  /** Reader-local end time (HH:mm). Null for an all-day event. */
  endTime: string | null;
  /** True when the feed gave no zone: the times are the source's own wall clock. */
  floating: boolean;
  /** The source's declared IANA zone, when it had one. */
  timezone: string | null;
  status: string | null;
}

// ─── API Token (PAT) Types ──────────────────────────────────────────────────

export const API_TOKEN_SCOPES = [
  'tasks:read',
  'tasks:write',
  'projects:read',
  'projects:write',
  'labels:read',
  'labels:write',
  'calendar:read',
] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

export const API_TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;
/** `undefined` on create defaults to 90 days; explicit `null` never expires. */
export type ApiTokenExpiryDays = (typeof API_TOKEN_EXPIRY_DAYS)[number] | null;

export const API_TOKEN_NAME_MAX_LENGTH = 80;

export interface ApiTokenSummary {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: ApiTokenScope[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateApiTokenDto {
  name: string;
  scopes: ApiTokenScope[];
  expiresInDays?: ApiTokenExpiryDays;
}

export interface CreateApiTokenResponse {
  token: ApiTokenSummary;
  secret: string;
}
