import type { Priority, ProjectColor, ProjectKind, RecurrenceRule, TaskStatus } from '../domain.js';
import type { LabelIcon } from '../label-icons.js';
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
  YotaraCsvImportDeps,
} from './types.js';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface ProvisionalTask {
  rowNumber: number;
  task: ImportTaskInput;
}

interface WarningCollector {
  push: (message: string) => void;
}

/**
 * Reserves explicit row IDs upfront so generated synthetic IDs never collide
 * with an explicit ID appearing later in the file.
 */
function createIdReserver(
  rows: readonly CsvImportSourceRow[],
  cleanSingleLine: (value: string) => string,
): (base: string) => string {
  const reserved = new Set<string>();
  for (const row of rows) {
    const rawId = cleanSingleLine(row.get('id'));
    if (rawId) reserved.add(rawId);
  }
  return (base: string): string => {
    let candidate = base;
    let seq = 0;
    while (reserved.has(candidate)) {
      seq += 1;
      candidate = `${base}-${seq}`;
    }
    reserved.add(candidate);
    return candidate;
  };
}

function normalizeProjectRows(
  rawProjects: readonly CsvImportSourceRow[],
  deps: YotaraCsvImportDeps,
  warnings: WarningCollector,
  nowIso: string,
  dateOrder: CsvDateOrder | 'auto' | undefined,
): {
  projects: ImportProjectInput[];
  projectByKey: Map<string, ImportProjectInput>;
  mintProjectSourceId: (base: string) => string;
} {
  const {
    nameKey,
    isProjectKind,
    isProjectColor,
    cleanSingleLine,
    cleanMultiline,
    parseBooleanCell,
    parseIntegerCell,
    normalizeIsoTimestampCell,
    normalizeDateCell,
  } = deps;

  const projects: ImportProjectInput[] = [];
  const projectByKey = new Map<string, ImportProjectInput>();
  const seenProjectIds = new Set<string>();
  const mintProjectSourceId = createIdReserver(rawProjects, cleanSingleLine);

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
        warnings.push(`Row ${row.rowNumber}: invalid project target date "${rawTarget}" dropped.`);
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

  return { projects, projectByKey, mintProjectSourceId };
}

function normalizeSectionRows(
  rawSections: readonly CsvImportSourceRow[],
  deps: YotaraCsvImportDeps,
  warnings: WarningCollector,
  ensureProject: (projectName: string, rowNumber?: number) => ImportProjectInput,
): {
  sections: ImportSectionInput[];
  sectionByKey: Map<string, ImportSectionInput>;
  mintSectionSourceId: (base: string) => string;
} {
  const { nameKey, cleanSingleLine, parseIntegerCell } = deps;
  const sections: ImportSectionInput[] = [];
  const sectionByKey = new Map<string, ImportSectionInput>();
  const seenSectionIds = new Set<string>();
  const mintSectionSourceId = createIdReserver(rawSections, cleanSingleLine);

  for (const row of rawSections) {
    const name = cleanSingleLine(row.get('title')) || cleanSingleLine(row.get('section'));
    const projectName = cleanSingleLine(row.get('project'));
    if (!name || !projectName) {
      warnings.push(`Row ${row.rowNumber}: section row requires both Title and Project; skipped.`);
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

  return { sections, sectionByKey, mintSectionSourceId };
}

function normalizeLabelRows(
  rawLabels: readonly CsvImportSourceRow[],
  deps: YotaraCsvImportDeps,
  warnings: WarningCollector,
): {
  labels: ImportLabelInput[];
  labelByKey: Map<string, ImportLabelInput>;
} {
  const {
    nameKey,
    pickLabelColorForName,
    defaultLabelIcon,
    isLabelIcon,
    cleanSingleLine,
    normalizeColorHex,
    parseBooleanCell,
  } = deps;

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

  return { labels, labelByKey };
}

function resolveTaskStatusAndCompletion(
  row: CsvImportSourceRow,
  deps: YotaraCsvImportDeps,
  warnings: WarningCollector,
  nowIso: string,
  dueDate: string | undefined,
): { status: TaskStatus; completed: boolean; archivedAt?: string } {
  const { cleanSingleLine, parseBooleanCell, normalizeIsoTimestampCell } = deps;
  const { nativeTaskStatuses } = deps.constants;

  const rawStatus = cleanSingleLine(row.get('status')).toLowerCase();
  const rawCompleted = cleanSingleLine(row.get('completed'));
  const parsedCompleted = parseBooleanCell(rawCompleted);
  if (rawCompleted && parsedCompleted === undefined) {
    warnings.push(`Row ${row.rowNumber}: invalid Completed value "${rawCompleted}" treated as No.`);
  }

  let statusValid = false;
  let parsedStatus: TaskStatus = 'inbox';
  if (rawStatus) {
    if ((nativeTaskStatuses as ReadonlySet<string>).has(rawStatus)) {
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
    if (statusValid && parsedStatus === 'done' && parsedCompleted !== false) {
      status = 'done';
      completed = true;
    } else {
      if (parsedCompleted === false) {
        warnings.push(
          `Row ${row.rowNumber}: task has Archived At set; keeping status "archived" and completed = true.`,
        );
      }
      status = 'archived';
      completed = true;
    }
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

  return { status, completed, ...(archivedAt ? { archivedAt } : {}) };
}

function resolveTaskHierarchy(
  provisionalTasks: ProvisionalTask[],
  nameKey: (name: string) => string,
  warnings: WarningCollector,
): number {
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

  return subtaskCount;
}

function buildSynthesizedSummaryLines(
  synthesizedProjectNames: string[],
  synthesizedSectionNames: string[],
  synthesizedLabelNames: string[],
): string[] {
  const lines: string[] = [];
  const addSummary = (singular: string, plural: string, names: string[], suffix: string) => {
    if (names.length === 0) return;
    if (names.length === 1) {
      lines.push(`synthesized missing ${singular} ${names[0]} ${suffix}.`);
      return;
    }
    const shown = names.slice(0, 3).join(', ');
    const overflow = names.length > 3 ? ` (+${names.length - 3} more)` : '';
    lines.push(`synthesized ${names.length} missing ${plural} ${suffix}: ${shown}${overflow}.`);
  };

  addSummary('project', 'projects', synthesizedProjectNames, 'referenced without a project row');
  addSummary('section', 'sections', synthesizedSectionNames, 'referenced without a section row');
  addSummary('label', 'labels', synthesizedLabelNames, 'referenced without a label row');
  return lines;
}

/**
 * Builds the shared normalization core: grouped canonical source rows in,
 * validated `ParsedYotaraCsvImport` out (entity synthesis from task
 * references, Status/Completed/Archived resolution, hierarchy flattening
 * and orphan promotion so payloads satisfy the server's strict checks,
 * and entity caps).
 */
export function createNormalizeCsvImportRows(deps: YotaraCsvImportDeps) {
  const {
    constants,
    nameKey,
    pickLabelColorForName,
    defaultLabelIcon,
    YotaraCsvImportError,
    ImportWarningAggregator,
    cleanSingleLine,
    cleanMultiline,
    splitEscapedSemicolonTokens,
    parseBooleanCell,
    parseIntegerCell,
    normalizeDateCell,
    parseYotaraRecurrence,
  } = deps;
  const {
    maxProjects,
    maxSections,
    maxLabels,
    maxTasks,
    maxTaskLabels,
    maxWarnings,
    nativeTaskPriorities,
  } = constants;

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

    const warningAggregator = new ImportWarningAggregator();
    const warnings: WarningCollector = {
      push: (message: string) => {
        warningAggregator.addMessage(message);
      },
    };
    const synthesizedProjectNames: string[] = [];
    const synthesizedSectionNames: string[] = [];
    const synthesizedLabelNames: string[] = [];

    const { projects, projectByKey, mintProjectSourceId } = normalizeProjectRows(
      groups.projects,
      deps,
      warnings,
      nowIso,
      dateOrder,
    );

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

    const { sections, sectionByKey, mintSectionSourceId } = normalizeSectionRows(
      groups.sections,
      deps,
      warnings,
      ensureProject,
    );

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

    const { labels, labelByKey } = normalizeLabelRows(groups.labels, deps, warnings);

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

    const provisionalTasks: ProvisionalTask[] = [];
    const seenTaskIds = new Set<string>();
    const reservedTaskIds = new Set<string>();
    for (const row of groups.tasks) {
      const rawId = cleanSingleLine(row.get('id'));
      if (rawId) reservedTaskIds.add(rawId);
    }
    let syntheticTaskSeq = 0;

    for (const row of groups.tasks) {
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

      const { status, completed, archivedAt } = resolveTaskStatusAndCompletion(
        row,
        deps,
        warnings,
        nowIso,
        dueDate,
      );

      const rawPriority = cleanSingleLine(row.get('priority')).toLowerCase();
      let priority: Priority = 'medium';
      if (rawPriority) {
        if ((nativeTaskPriorities as ReadonlySet<string>).has(rawPriority)) {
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
          if (taskLabelNames.length >= maxTaskLabels) {
            warnings.push(
              `Row ${row.rowNumber}: exceeded ${maxTaskLabels} labels on one task; extra labels dropped.`,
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

    if (projects.length > maxProjects) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${maxProjects.toLocaleString('en-US')}-project limit (${projects.length} projects).`,
      );
    }
    if (sections.length > maxSections) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${maxSections.toLocaleString('en-US')}-section limit (${sections.length} sections).`,
      );
    }
    if (labels.length > maxLabels) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${maxLabels.toLocaleString('en-US')}-label limit (${labels.length} labels).`,
      );
    }
    if (provisionalTasks.length > maxTasks) {
      throw new YotaraCsvImportError(
        `Import exceeds the ${maxTasks.toLocaleString('en-US')}-task limit (${provisionalTasks.length} tasks).`,
      );
    }

    const subtaskCount = resolveTaskHierarchy(provisionalTasks, nameKey, warnings);

    // Synthesized-entity summaries are assembled separately and pinned
    // ahead of the overflow line below, so the display cap applied to
    // per-row warnings can never crowd them out.
    const synthesizedSummaryLines = warnOnSynthesizedEntities
      ? buildSynthesizedSummaryLines(
          synthesizedProjectNames,
          synthesizedSectionNames,
          synthesizedLabelNames,
        )
      : [];

    const allBodyWarnings = [
      ...(options.preWarnings ?? []),
      ...warningAggregator.toArray(Number.POSITIVE_INFINITY),
    ];
    const available = Math.max(0, maxWarnings - synthesizedSummaryLines.length);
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
