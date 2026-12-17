import type { RecurrenceFrequency, RecurrenceRule } from './domain.js';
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
  ParsedYotaraCsvImport,
} from './csv/types.js';

const DEFAULT_MAX_CSV_ROWS = 20_000;

const RRULE_WEEKDAYS: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const TEXT_WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const UNSUPPORTED_RRULE_KEYS = new Set([
  'COUNT',
  'BYMONTHDAY',
  'BYSETPOS',
  'BYMONTH',
  'BYYEARDAY',
  'BYWEEKNO',
  'BYHOUR',
  'BYMINUTE',
  'BYSECOND',
]);

/**
 * Parses an external recurrence cell into a Yotara rule: native Yotara
 * syntax, an RRULE subset (`FREQ`/`INTERVAL`/`BYDAY`/`UNTIL`; `COUNT` and
 * month/day-position keys are unsupported), and simple English text
 * ("every day", "every 2 weeks", "every Monday, Wednesday"). Anything
 * else returns `undefined` so the caller can warn and drop it.
 */
function parseExternalRecurrenceWithDeps(
  raw: string,
  deps: Pick<CsvMapperDeps, 'parseYotaraRecurrence' | 'parseCsvDateValue' | 'normalizeValueKey'>,
): RecurrenceRule | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  const native = deps.parseYotaraRecurrence(trimmed);
  if (native) {
    return native;
  }

  const rruleBody = trimmed.replace(/^RRULE:/i, '');
  if (rruleBody.includes('=')) {
    const pairs = new Map<string, string>();
    for (const part of rruleBody.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        pairs.set(part.slice(0, eq).trim().toUpperCase(), part.slice(eq + 1).trim());
      }
    }
    for (const key of pairs.keys()) {
      if (UNSUPPORTED_RRULE_KEYS.has(key)) {
        return undefined;
      }
    }
    const freqRaw = pairs.get('FREQ')?.toUpperCase();
    const frequencyByFreq: Record<string, RecurrenceFrequency> = {
      DAILY: 'daily',
      WEEKLY: 'weekly',
      WEEKDAYS: 'weekdays',
      MONTHLY: 'monthly',
      YEARLY: 'yearly',
    };
    const frequency = freqRaw ? frequencyByFreq[freqRaw] : undefined;
    if (!frequency) {
      return undefined;
    }
    const interval = pairs.has('INTERVAL') ? Number(pairs.get('INTERVAL')) : 1;
    if (!Number.isInteger(interval) || interval < 1) {
      return undefined;
    }
    const rule: RecurrenceRule = { frequency, interval };

    const byday = pairs.get('BYDAY');
    if (byday) {
      const days: number[] = [];
      for (const token of byday.split(',')) {
        const match = /^([A-Z]{2})$/.exec(token.trim().toUpperCase());
        const day = match ? RRULE_WEEKDAYS[match[1] ?? ''] : undefined;
        if (day === undefined) {
          return undefined;
        }
        days.push(day);
      }
      const sorted = [...new Set(days)].sort((a, b) => a - b);
      if (frequency === 'weekly') {
        rule.daysOfWeek = sorted;
      } else if (
        frequency === 'daily' &&
        sorted.length === 5 &&
        sorted.every((day, index) => day === index + 1)
      ) {
        rule.frequency = 'weekdays';
      } else if (sorted.length > 0) {
        return undefined;
      }
    }

    const until = pairs.get('UNTIL');
    if (until) {
      const datePart = /^\d{8}/.test(until)
        ? `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`
        : until.slice(0, 10);
      const parsed = deps.parseCsvDateValue(datePart);
      if (!parsed) {
        return undefined;
      }
      rule.endDate = parsed.date;
    }
    return rule;
  }

  const text = deps.normalizeValueKey(trimmed);
  const exactText: Record<string, RecurrenceRule> = {
    daily: { frequency: 'daily', interval: 1 },
    'every day': { frequency: 'daily', interval: 1 },
    weekday: { frequency: 'weekdays', interval: 1 },
    weekdays: { frequency: 'weekdays', interval: 1 },
    'every weekday': { frequency: 'weekdays', interval: 1 },
    weekly: { frequency: 'weekly', interval: 1 },
    'every week': { frequency: 'weekly', interval: 1 },
    monthly: { frequency: 'monthly', interval: 1 },
    'every month': { frequency: 'monthly', interval: 1 },
    yearly: { frequency: 'yearly', interval: 1 },
    annually: { frequency: 'yearly', interval: 1 },
    'every year': { frequency: 'yearly', interval: 1 },
  };
  if (exactText[text]) {
    return exactText[text];
  }

  const everyN = /^every (\d+) (day|week|month|year)s?$/.exec(text);
  if (everyN) {
    const interval = Number(everyN[1]);
    if (interval < 1) {
      return undefined;
    }
    const frequencyByUnit: Record<string, RecurrenceFrequency> = {
      day: 'daily',
      week: 'weekly',
      month: 'monthly',
      year: 'yearly',
    };
    return { frequency: frequencyByUnit[everyN[2] ?? ''] ?? 'daily', interval };
  }

  const weekdayList = text
    .replace(/^every /, '')
    .split(',')
    .map((part) => part.trim());
  if (weekdayList.length > 0 && weekdayList.every((part) => TEXT_WEEKDAYS[part] !== undefined)) {
    return {
      frequency: 'weekly',
      interval: 1,
      daysOfWeek: [...new Set(weekdayList.map((part) => TEXT_WEEKDAYS[part] ?? 0))].sort(
        (a, b) => a - b,
      ),
    };
  }

  return undefined;
}

/** Binds {@link parseExternalRecurrenceWithDeps} to the entry-point deps. */
export function createParseExternalRecurrence(
  deps: Pick<CsvMapperDeps, 'parseYotaraRecurrence' | 'parseCsvDateValue' | 'normalizeValueKey'>,
) {
  return (raw: string): RecurrenceRule | undefined => parseExternalRecurrenceWithDeps(raw, deps);
}

// ---------------------------------------------------------------------------
// Compilation to the canonical ParsedYotaraCsvImport shape
// ---------------------------------------------------------------------------

const EMPTY_LABEL_SENTINELS = new Set(['n/a', 'na', 'null', 'nil', 'none', '-', '—']);

const CANONICAL_FIELD_BY_TARGET: Record<CsvImportTargetField, string> = {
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
};

const VALUE_FIELD_LABELS: Record<CsvValueField, string> = {
  status: 'Status',
  priority: 'Priority',
  completed: 'Completed',
};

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
): CsvImportSourceRow {
  const fields: Record<string, string> = {};
  for (const [target, value] of Object.entries(record) as [
    CsvImportTargetField,
    string | undefined,
  ][]) {
    if (value !== undefined) {
      fields[CANONICAL_FIELD_BY_TARGET[target]] = value;
    }
  }
  return { rowNumber, get: (field: string) => fields[field] ?? '' };
}

/**
 * Builds the external-CSV compiler: a parsed table plus a mapping config
 * in, the exact `ParsedYotaraCsvImport` the native parser produces out —
 * so the existing browser-only flow and `POST /tasks/import` are reused
 * unchanged, including cleaning, synthesis, hierarchy flattening, and
 * caps. Dates must be pre-parsed here (see `CsvImportSourceRow`).
 */
export function createCompileExternalCsvImport(deps: CsvMapperDeps) {
  const { normalizeCsvImportRows, resolveCsvMappedValue, cleanCsvToken, normalizeValueKey } = deps;

  return function compileExternalCsvImport(
    table: CsvImportTable,
    config: CsvImportMappingConfig,
    options: CompileExternalCsvOptions = {},
  ): ParsedYotaraCsvImport {
    const headers = table.headers.map((header) => String(header ?? '').trim());
    if (headers.length === 0) {
      throw new deps.YotaraCsvImportError('CSV file has no header row.');
    }
    const maxRows = deps.maxRows ?? DEFAULT_MAX_CSV_ROWS;
    if (table.rows.length > maxRows) {
      throw new deps.YotaraCsvImportError(
        `CSV file exceeds the ${maxRows.toLocaleString('en-US')}-row limit. Please split the CSV into smaller batches.`,
      );
    }

    const warnings = new deps.ImportWarningAggregator();
    const headerIndex = new Map<string, number>();
    headers.forEach((header, index) => {
      if (header && !headerIndex.has(header)) {
        headerIndex.set(header, index);
      }
    });

    const sourceByTarget = new Map<CsvImportTargetField, string>();
    for (const [sourceHeader, target] of Object.entries(config.columnMap)) {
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
      throw new deps.YotaraCsvImportError('Map a column to Title before importing.');
    }

    const cellAt = (row: readonly string[], sourceHeader: string | undefined): string => {
      if (sourceHeader === undefined) {
        return '';
      }
      const index = headerIndex.get(sourceHeader);
      return index === undefined ? '' : (row[index] ?? '');
    };

    // Resolve the date order once for the whole file: explicit choice wins,
    // otherwise infer from unambiguous values, else the parser's fallback.
    const dueDateSource = sourceByTarget.get('dueDate');
    const dateOrder: CsvDateOrder | 'auto' =
      config.dateOrder && config.dateOrder !== 'auto'
        ? config.dateOrder
        : (deps.inferCsvDateOrder(
            dueDateSource ? table.rows.map((row) => cellAt(row, dueDateSource)) : [],
          ) ?? 'auto');

    const preset = config.presetId ? deps.getCsvImportPreset(config.presetId) : undefined;
    const presetContext: CsvImportPresetRowContext = { sectionName: null, indentStack: [] };

    // Reserve all caller-supplied IDs upfront so fallback IDs generated for
    // blank rows can never collide with an explicit ID later in the file.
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

    interface PendingTask {
      rowNumber: number;
      record: Partial<Record<CsvImportTargetField, string>>;
    }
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
            // Handled together below, once both cells are known.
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
            const rule = parseExternalRecurrenceWithDeps(cell, deps);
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

      // Due date/time are resolved together so a timestamp's time part can
      // fill `due time` when the file has no separate time column. All-day
      // preset rows (e.g. TickTick `Is All Day = true`) keep their calendar
      // date without shifting UTC midnight across timezones or emitting dueTime.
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

    // Parent references may be IDs or (Asana-style) parent titles. Resolve
    // titles here so the normalizer — and the server's strict hierarchy
    // check — only ever see valid source ids.
    const knownIds = new Set(pendingTasks.map((task) => task.record.id));
    const byTitle = new Map<string, PendingTask[]>();
    for (const task of pendingTasks) {
      const titleKey = normalizeValueKey(task.record.title ?? '');
      if (!titleKey) {
        continue;
      }
      byTitle.set(titleKey, [...(byTitle.get(titleKey) ?? []), task]);
    }
    const EMPTY_PARENT_REF_SENTINELS = new Set(['null', 'nil', 'none', 'n/a', 'na', '-']);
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

    const groups: CsvImportRowGroups = {
      projects: [],
      sections: [],
      labels: [],
      tasks: pendingTasks.map((task) => sourceRowFromRecord(task.rowNumber, task.record)),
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
