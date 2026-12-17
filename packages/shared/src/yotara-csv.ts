import type {
  Priority,
  ProjectColor,
  ProjectKind,
  RecurrenceFrequency,
  RecurrenceRule,
  TaskStatus,
} from './domain.js';
import type {
  CsvDateOrder,
  CsvImportRowGroups,
  CsvImportSourceRow,
  ImportLabelInput,
  ImportProjectInput,
  ImportSectionInput,
  ImportTaskInput,
  ParseYotaraCsvOptions,
  ParsedYotaraCsvImport,
  YotaraCsvColumnSpec,
  YotaraCsvExportInput,
  YotaraCsvExportOptions,
  YotaraCsvImportDeps,
  YotaraCsvRecordType,
  YotaraCsvRow,
} from './csv/types.js';
import type { LabelIcon } from './label-icons.js';

const MAX_TASKS = 10_000;
const MAX_PROJECTS = 1_000;
const MAX_SECTIONS = 1_000;
const MAX_LABELS = 1_000;
const MAX_WARNINGS = 25;
const MAX_TASK_LABELS = 50;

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

const NOT_YOTARA_CSV_MESSAGE =
  "This doesn't look like a Yotara export. If it came from another app, use the import mapper instead.";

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

/**
 * Builds the normalized rows for Yotara's single unified CSV export:
 * tasks first, followed by project, section, and label definitions.
 */
export function createBuildYotaraCsvExportRows(
  deps: Pick<YotaraCsvImportDeps, 'escapeSemicolonToken'>,
) {
  return function buildYotaraCsvExportRows(input: YotaraCsvExportInput): YotaraCsvRow[] {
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
        .map((id) => deps.escapeSemicolonToken(labelNames.get(id) ?? id))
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
  };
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
    YotaraCsvImportError,
    ImportWarningAggregator,
    cleanSingleLine,
    cleanMultiline,
    splitEscapedSemicolonTokens,
    parseBooleanCell,
    parseIntegerCell,
    normalizeIsoTimestampCell,
    normalizeColorHex,
    normalizeDateCell,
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
        for (const labelName of splitEscapedSemicolonTokens(rawLabels, { trimAndFilter: true })) {
          if (!labelName) continue;
          const label = ensureLabel(labelName);
          const key = nameKey(label.name);
          if (taskLabelKeys.has(key)) continue;
          if (taskLabelNames.length >= MAX_TASK_LABELS) {
            warnings.push(
              `Row ${row.rowNumber}: exceeded ${MAX_TASK_LABELS} labels on one task; extra labels dropped.`,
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

    if (projects.length > MAX_PROJECTS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${MAX_PROJECTS.toLocaleString('en-US')}-project limit (${projects.length} projects).`,
      );
    }
    if (sections.length > MAX_SECTIONS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${MAX_SECTIONS.toLocaleString('en-US')}-section limit (${sections.length} sections).`,
      );
    }
    if (labels.length > MAX_LABELS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${MAX_LABELS.toLocaleString('en-US')}-label limit (${labels.length} labels).`,
      );
    }
    if (provisionalTasks.length > MAX_TASKS) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${MAX_TASKS.toLocaleString('en-US')}-task limit (${provisionalTasks.length} tasks).`,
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
    const available = Math.max(0, MAX_WARNINGS - synthesizedSummaryLines.length);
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
  const {
    detectCsvDelimiter,
    parseCsvTable,
    YotaraCsvImportError,
    cleanSingleLine,
    hasExcelSepDirective,
    inferCsvDateOrder,
    ImportWarningAggregator,
  } = deps;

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
