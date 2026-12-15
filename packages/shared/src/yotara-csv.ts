import type { Label, Project, ProjectSection, RecurrenceRule, Task } from './domain.js';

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

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const YOTARA_EXPORT_FILENAME = 'yotara-export.csv';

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
    labels: (task.labels ?? []).map((id) => labelNames.get(id) ?? id).join('; '),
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
