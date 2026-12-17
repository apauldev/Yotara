import type { RecurrenceRule } from '../domain.js';
import type {
  CompileExternalCsvOptions,
  CsvDateOrder,
  CsvImportMappingConfig,
  CsvImportPresetRowContext,
  CsvImportRowGroups,
  CsvImportSourceRow,
  CsvImportTable,
  CsvImportTargetField,
  CsvMapperDeps,
  CsvValueField,
  CsvWarningAggregatorInstance,
  ParsedYotaraCsvImport,
} from './types.js';

const EMPTY_LABEL_SENTINELS = new Set(['n/a', 'na', 'null', 'nil', 'none', '-', '—']);
const EMPTY_PARENT_REF_SENTINELS = new Set(['null', 'nil', 'none', 'n/a', 'na', '-']);

const VALUE_FIELD_LABELS: Record<CsvValueField, string> = {
  status: 'Status',
  priority: 'Priority',
  completed: 'Completed',
};

interface PendingTask {
  rowNumber: number;
  record: Partial<Record<CsvImportTargetField, string>>;
}

function splitExternalLabelsWithDeps(
  cell: string,
  separator: CsvImportMappingConfig['labelSeparator'],
  deps: Pick<CsvMapperDeps, 'cleanCsvToken' | 'normalizeValueKey' | 'splitEscapedSemicolonTokens'>,
): string[] {
  const trimmed = deps.cleanCsvToken(cell);
  if (!trimmed) {
    return [];
  }
  let parts: string[] | undefined;
  let source = trimmed;
  if (source.startsWith('[') && source.endsWith(']')) {
    try {
      const parsed: unknown = JSON.parse(source);
      if (
        Array.isArray(parsed) &&
        parsed.every((item): item is string => typeof item === 'string')
      ) {
        parts = parsed;
      }
    } catch {
      // Unquoted bracketed arrays such as ClickUp's `[release, ops]`
    }
    if (!parts) {
      source = source.slice(1, -1).trim();
      if (!source) {
        return [];
      }
    }
  }
  if (!parts) {
    if (separator && separator !== 'auto') {
      parts =
        separator === ';' ? deps.splitEscapedSemicolonTokens(source) : source.split(separator);
    } else if (source.includes(';')) {
      parts = deps.splitEscapedSemicolonTokens(source);
    } else if (source.includes('|')) {
      parts = source.split('|');
    } else if (source.includes(',')) {
      parts = source.split(',');
    } else {
      parts = [source];
    }
  }
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const part of parts) {
    const token = deps.cleanCsvToken(part).replace(/^[@#]/, '');
    if (!token || EMPTY_LABEL_SENTINELS.has(token.toLowerCase())) {
      continue;
    }
    const key = deps.normalizeValueKey(token);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    labels.push(token);
  }
  return labels;
}

function sourceRowFromRecord(
  rowNumber: number,
  record: Partial<Record<CsvImportTargetField, string>>,
  canonicalFieldByTarget: Readonly<Record<CsvImportTargetField, string>>,
): CsvImportSourceRow {
  const fields: Record<string, string> = {};
  for (const [target, value] of Object.entries(record) as [
    CsvImportTargetField,
    string | undefined,
  ][]) {
    if (value !== undefined) {
      fields[canonicalFieldByTarget[target]] = value;
    }
  }
  return { rowNumber, get: (field: string) => fields[field] ?? '' };
}

function resolveColumnMapping(
  headers: readonly string[],
  columnMap: Readonly<Record<string, CsvImportTargetField>>,
  warnings: CsvWarningAggregatorInstance,
  YotaraCsvImportError: new (message: string) => Error,
): {
  headerIndex: Map<string, number>;
  sourceByTarget: Map<CsvImportTargetField, string>;
} {
  const headerIndex = new Map<string, number>();
  headers.forEach((header, index) => {
    if (header && !headerIndex.has(header)) {
      headerIndex.set(header, index);
    }
  });

  const sourceByTarget = new Map<CsvImportTargetField, string>();
  for (const [sourceHeader, target] of Object.entries(columnMap)) {
    if (!headerIndex.has(sourceHeader)) {
      warnings.addUnrowed(`Mapped column "${sourceHeader}" was not found in the file; ignored.`);
      continue;
    }
    if (sourceByTarget.has(target)) {
      warnings.addUnrowed(
        `Column "${sourceHeader}" also maps to ${target}; only the first mapping is used.`,
      );
      continue;
    }
    sourceByTarget.set(target, sourceHeader);
  }

  if (!sourceByTarget.has('title')) {
    throw new YotaraCsvImportError('Map a column to Title before importing.');
  }

  return { headerIndex, sourceByTarget };
}

function resolveParentReferencesByTitle(
  pendingTasks: PendingTask[],
  normalizeValueKey: (value: string) => string,
  warnings: CsvWarningAggregatorInstance,
): void {
  const knownIds = new Set(pendingTasks.map((task) => task.record.id));
  const byTitle = new Map<string, PendingTask[]>();
  for (const task of pendingTasks) {
    const titleKey = normalizeValueKey(task.record.title ?? '');
    if (!titleKey) {
      continue;
    }
    byTitle.set(titleKey, [...(byTitle.get(titleKey) ?? []), task]);
  }
  for (const task of pendingTasks) {
    const parentRef = task.record.parentTaskId?.trim();
    if (!parentRef || knownIds.has(parentRef)) {
      continue;
    }
    const matches = (byTitle.get(normalizeValueKey(parentRef)) ?? []).filter(
      (candidate) => candidate !== task,
    );
    if (matches.length === 1) {
      task.record.parentTaskId = matches[0]?.record.id;
    } else if (matches.length > 1) {
      warnings.add(
        task.rowNumber,
        `parent task "${parentRef}" is ambiguous (multiple tasks share that title); promoted to top-level task.`,
      );
      delete task.record.parentTaskId;
    } else if (EMPTY_PARENT_REF_SENTINELS.has(parentRef.toLowerCase())) {
      delete task.record.parentTaskId;
    } else {
      warnings.add(
        task.rowNumber,
        `parent task "${parentRef}" not found; promoted to top-level task.`,
      );
      delete task.record.parentTaskId;
    }
  }
}

export interface ExternalCompileDeps extends CsvMapperDeps {
  parseExternalRecurrence: (raw: string) => RecurrenceRule | undefined;
}

/**
 * Builds the external-CSV compiler: a parsed table plus a mapping config
 * in, the exact `ParsedYotaraCsvImport` the native parser produces out —
 * so the existing browser-only flow and `POST /tasks/import` are reused
 * unchanged, including cleaning, synthesis, hierarchy flattening, and
 * caps.
 */
export function createCompileExternalCsvImport(deps: ExternalCompileDeps) {
  const {
    constants,
    normalizeCsvImportRows,
    resolveCsvMappedValue,
    cleanCsvToken,
    normalizeValueKey,
    parseExternalRecurrence,
  } = deps;
  const { maxRows, canonicalFieldByTarget } = constants;

  return function compileExternalCsvImport(
    table: CsvImportTable,
    config: CsvImportMappingConfig,
    options: CompileExternalCsvOptions = {},
  ): ParsedYotaraCsvImport {
    const headers = table.headers.map((header) => String(header ?? '').trim());
    if (headers.length === 0) {
      throw new deps.YotaraCsvImportError('CSV file has no header row.');
    }
    if (table.rows.length > maxRows) {
      throw new deps.YotaraCsvImportError(
        `CSV file exceeds the ${maxRows.toLocaleString('en-US')}-row limit. Please split the CSV into smaller batches.`,
      );
    }

    const warnings = new deps.ImportWarningAggregator();
    const { headerIndex, sourceByTarget } = resolveColumnMapping(
      headers,
      config.columnMap,
      warnings,
      deps.YotaraCsvImportError,
    );

    const cellAt = (row: readonly string[], sourceHeader: string | undefined): string => {
      if (sourceHeader === undefined) {
        return '';
      }
      const index = headerIndex.get(sourceHeader);
      return index === undefined ? '' : (row[index] ?? '');
    };

    const dueDateSource = sourceByTarget.get('dueDate');
    const dateOrder: CsvDateOrder | 'auto' =
      config.dateOrder && config.dateOrder !== 'auto'
        ? config.dateOrder
        : (deps.inferCsvDateOrder(
            dueDateSource ? table.rows.map((row) => cellAt(row, dueDateSource)) : [],
          ) ?? 'auto');

    const preset = config.presetId ? deps.getCsvImportPreset(config.presetId) : undefined;
    const presetContext: CsvImportPresetRowContext = { sectionName: null, indentStack: [] };

    const idSource = sourceByTarget.get('id');
    const usedTaskIds = new Set<string>();
    for (const row of table.rows) {
      const suppliedId = cleanCsvToken(cellAt(row, idSource));
      if (suppliedId) {
        usedTaskIds.add(suppliedId);
      }
    }
    let fallbackIdSeq = 0;
    const mintFallbackTaskId = (rowNumber: number): string => {
      let candidate = `external-task-${rowNumber}`;
      while (usedTaskIds.has(candidate)) {
        fallbackIdSeq += 1;
        candidate = `external-task-${rowNumber}-${fallbackIdSeq}`;
      }
      usedTaskIds.add(candidate);
      return candidate;
    };

    const pendingTasks: PendingTask[] = [];

    table.rows.forEach((row, rowIndex) => {
      const rowNumber = rowIndex + 2 + (table.rowNumberOffset ?? 0);
      const record: Partial<Record<CsvImportTargetField, string>> = {};

      for (const [target, sourceHeader] of sourceByTarget) {
        const cell = cellAt(row, sourceHeader);
        switch (target) {
          case 'status':
          case 'priority':
          case 'completed': {
            const cleanedCell = cleanCsvToken(cell);
            if (!cleanedCell) {
              break;
            }
            const resolved = resolveCsvMappedValue(target, cleanedCell, config.valueMap);
            if (resolved === undefined) {
              warnings.add(
                rowNumber,
                `invalid ${VALUE_FIELD_LABELS[target]} "${cleanedCell}" ignored.`,
              );
            } else if (resolved !== '') {
              record[target] = resolved;
            }
            break;
          }
          case 'dueDate':
          case 'dueTime':
            break;
          case 'labels': {
            const labels = splitExternalLabelsWithDeps(cell, config.labelSeparator, deps);
            if (labels.length > 0) {
              record.labels = labels.map(deps.escapeSemicolonToken).join('; ');
            }
            break;
          }
          case 'recurrence': {
            if (!cell.trim()) {
              break;
            }
            const rule = parseExternalRecurrence(cell);
            if (rule) {
              record.recurrence = deps.formatYotaraRecurrence(rule);
            } else {
              warnings.add(rowNumber, `unsupported Recurrence "${cell.trim()}" cleared.`);
            }
            break;
          }
          default:
            record[target] = cell;
            break;
        }
      }

      let normalizedRow: Record<string, string> | undefined;
      if (preset) {
        normalizedRow = {};
        headers.forEach((header, index) => {
          const key = deps.normalizeCsvHeaderKey(header);
          if (key && normalizedRow && !Object.hasOwn(normalizedRow, key)) {
            normalizedRow[key] = row[index] ?? '';
          }
        });
      }
      const isAllDayRow = normalizedRow ? (preset?.isRowAllDay?.(normalizedRow) ?? false) : false;

      let parsedTime: string | undefined;
      const dueDateCell = cleanCsvToken(cellAt(row, dueDateSource));
      if (dueDateCell) {
        const dateInput = isAllDayRow
          ? dueDateCell.replace(
              /[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[AaPp][Mm])?(?:\s*(?:[Zz]|[+-]\d{2}:?\d{2}))?$/,
              '',
            )
          : dueDateCell;
        const parsed = deps.parseCsvDateValue(dateInput, {
          dateOrder,
          ambiguousAuto: 'reject',
          ...(isAllDayRow ? {} : { timeZone: options.timeZone }),
        });
        if (parsed) {
          record.dueDate = parsed.date;
          parsedTime = isAllDayRow ? undefined : parsed.time;
        } else {
          warnings.add(rowNumber, `invalid Due Date "${dueDateCell}" dropped.`);
        }
      }
      const dueTimeCell = cleanCsvToken(cellAt(row, sourceByTarget.get('dueTime')));
      if (dueTimeCell && !isAllDayRow) {
        const parsedTimeOfDay = deps.parseCsvTimeCell(dueTimeCell);
        if (parsedTimeOfDay && record.dueDate) {
          record.dueTime = parsedTimeOfDay;
        } else if (parsedTimeOfDay) {
          warnings.add(rowNumber, `Due Time "${dueTimeCell}" dropped without a valid Due Date.`);
        } else {
          warnings.add(rowNumber, `invalid Due Time "${dueTimeCell}" dropped.`);
        }
      }
      if (!record.dueTime && record.dueDate && parsedTime && !isAllDayRow) {
        record.dueTime = parsedTime;
      }

      if (!record.project?.trim() && config.defaultProject?.trim()) {
        record.project = config.defaultProject.trim();
      }

      if (!record.id?.trim()) {
        record.id = mintFallbackTaskId(rowNumber);
      } else {
        record.id = cleanCsvToken(record.id);
      }

      if (preset?.transformRow && normalizedRow) {
        const outcome = preset.transformRow(presetContext, normalizedRow, record);
        if (outcome.skip) {
          if (outcome.reason) {
            warnings.add(rowNumber, outcome.reason);
          }
          return;
        }
        if (outcome.overrides) {
          for (const [target, value] of Object.entries(outcome.overrides) as [
            CsvImportTargetField,
            string | undefined,
          ][]) {
            if (value !== undefined) {
              record[target] = value;
            }
          }
        }
      }

      pendingTasks.push({ rowNumber, record });
    });

    resolveParentReferencesByTitle(pendingTasks, normalizeValueKey, warnings);

    const groups: CsvImportRowGroups = {
      projects: [],
      sections: [],
      labels: [],
      tasks: pendingTasks.map((task) =>
        sourceRowFromRecord(task.rowNumber, task.record, canonicalFieldByTarget),
      ),
    };
    // External CSVs have no separate project/section/label definition rows, so
    // discovering them on task rows is expected rather than a warning.
    return normalizeCsvImportRows(groups, {
      nowIso: options.nowIso,
      warnOnSynthesizedEntities: false,
      preWarnings: warnings.toArray(Number.POSITIVE_INFINITY),
    });
  };
}
