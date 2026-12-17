import type {
  CsvImportMappingConfig,
  CsvImportPreset,
  CsvImportTargetField,
  CsvImportValueMap,
  CsvValueField,
} from './types.js';

export interface CsvPresetHelperDeps {
  normalizeCsvHeaderKey: (header: string) => string;
  normalizeValueKey: (value: string) => string;
  escapeSemicolonToken: (value: string) => string;
  splitEscapedSemicolonTokens: (raw: string, options?: { trimAndFilter?: boolean }) => string[];
}

function extractTodoistAtLabels(content: string): { title: string; labels: string[] } {
  const labels: string[] = [];
  const title = content
    .replace(/(?:^|\s)@([^\s@]+)/g, (_match, label: string) => {
      labels.push(label);
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { title, labels };
}

export function createCsvPresetHelpers(deps: CsvPresetHelperDeps) {
  const TODOIST_PRESET: CsvImportPreset = {
    id: 'todoist',
    label: 'Todoist',
    signature: ['type', 'content', 'indent', 'priority'],
    columnMap: {
      content: 'title',
      description: 'description',
      priority: 'priority',
      date: 'dueDate',
    },
    valueMap: {
      // Todoist priorities are inverted: 1 is highest, 4 is the default.
      priority: { '1': 'high', '2': 'medium', '3': 'low', '4': 'low' },
    },
    transformRow: (context, raw, base) => {
      const type = deps.normalizeValueKey(raw['type'] ?? '');
      const content = raw['content'] ?? base.title ?? '';

      if (type === 'section') {
        context.sectionName = content.trim() || null;
        context.indentStack = [];
        return { skip: true };
      }
      if (type === 'note') {
        return { skip: true, reason: 'Todoist note row skipped.' };
      }
      if (type && type !== 'task') {
        return { skip: true, reason: `Unknown Todoist row type "${type}" skipped.` };
      }

      const overrides: Partial<Record<CsvImportTargetField, string>> = {};

      const indentParsed = Number.parseInt(raw['indent'] ?? '', 10);
      const indent = Number.isInteger(indentParsed) && indentParsed >= 1 ? indentParsed : 1;
      if (indent >= 2) {
        let parent: string | undefined;
        for (let depth = indent - 2; depth >= 0; depth -= 1) {
          if (context.indentStack[depth]) {
            parent = context.indentStack[depth];
            break;
          }
        }
        if (parent) {
          overrides.parentTaskId = parent;
        }
      }
      if (base.id) {
        context.indentStack[indent - 1] = base.id;
        context.indentStack.length = indent;
      }

      const titleSource = base.title ?? content;
      const { title, labels } = extractTodoistAtLabels(titleSource);
      if (labels.length > 0) {
        overrides.title = title;
        const existing = deps
          .splitEscapedSemicolonTokens(base.labels ?? '', { trimAndFilter: true })
          .filter(Boolean);
        const mergedLabels: string[] = [];
        const seenLabelKeys = new Set<string>();
        for (const token of [...existing, ...labels]) {
          const key = deps.normalizeValueKey(token);
          if (seenLabelKeys.has(key)) continue;
          seenLabelKeys.add(key);
          mergedLabels.push(token);
        }
        overrides.labels = mergedLabels.map(deps.escapeSemicolonToken).join('; ');
      }

      if (!base.section?.trim() && context.sectionName) {
        overrides.section = context.sectionName;
      }

      return { overrides };
    },
  };

  const TICKTICK_PRESET: CsvImportPreset = {
    id: 'ticktick',
    label: 'TickTick',
    signature: ['taskid', 'listname', 'title', 'status'],
    columnMap: {
      listname: 'project',
      title: 'title',
      tags: 'labels',
      content: 'description',
      duedate: 'dueDate',
      repeat: 'recurrence',
      priority: 'priority',
      status: 'status',
      order: 'order',
      columnname: 'section',
      taskid: 'id',
      parentid: 'parentTaskId',
    },
    valueMap: {
      // TickTick priorities run 0 (none) / 1 (low) / 3 (medium) / 5 (high);
      // statuses are 0 (open) / 2 (completed) / -1 (archived).
      priority: { '0': 'low', '1': 'low', '3': 'medium', '5': 'high' },
      status: { '0': 'inbox', '2': 'done', '-1': 'archived' },
    },
    labelSeparator: ',',
    isRowAllDay: (raw) => {
      const flag = deps.normalizeValueKey(raw['isallday'] ?? '');
      return flag === 'true' || flag === 'yes' || flag === '1';
    },
  };

  const CSV_IMPORT_PRESETS: readonly CsvImportPreset[] = [TODOIST_PRESET, TICKTICK_PRESET];

  function getCsvImportPreset(id: string): CsvImportPreset | undefined {
    return CSV_IMPORT_PRESETS.find((preset) => preset.id === id);
  }

  /** Detects a known source app from its signature headers, if any. */
  function detectCsvImportPreset(headers: readonly string[]): CsvImportPreset | undefined {
    const normalized = new Set(headers.map((header) => deps.normalizeCsvHeaderKey(header)));
    return CSV_IMPORT_PRESETS.find((preset) =>
      preset.signature.every((required) => normalized.has(required)),
    );
  }

  /** Builds the initial mapping config for a preset against a file's actual headers. */
  function buildPresetCsvMapping(
    preset: CsvImportPreset,
    headers: readonly string[],
  ): CsvImportMappingConfig {
    const columnMap: Record<string, CsvImportTargetField> = {};
    for (const header of headers) {
      const target = preset.columnMap[deps.normalizeCsvHeaderKey(header)];
      if (target && !Object.hasOwn(columnMap, header)) {
        columnMap[header] = target;
      }
    }
    const valueMap: CsvImportValueMap = {};
    if (preset.valueMap) {
      for (const [field, entries] of Object.entries(preset.valueMap) as [
        CsvValueField,
        Readonly<Record<string, string>>,
      ][]) {
        valueMap[field] = { ...entries };
      }
    }
    return {
      columnMap,
      valueMap,
      presetId: preset.id,
      ...(preset.labelSeparator ? { labelSeparator: preset.labelSeparator } : {}),
    };
  }

  return {
    CSV_IMPORT_PRESETS,
    getCsvImportPreset,
    detectCsvImportPreset,
    buildPresetCsvMapping,
  };
}
