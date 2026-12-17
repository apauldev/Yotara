import type {
  CsvDateOrder,
  CsvImportRowGroups,
  CsvImportSourceRow,
  ParseYotaraCsvOptions,
  ParsedYotaraCsvImport,
  YotaraCsvImportDeps,
} from './types.js';

const NOT_YOTARA_CSV_MESSAGE =
  "This doesn't look like a Yotara export. If it came from another app, use the import mapper instead.";

export interface NativeCsvImportDeps extends YotaraCsvImportDeps {
  normalizeCsvImportRows: (
    groups: CsvImportRowGroups,
    options?: Pick<ParseYotaraCsvOptions, 'nowIso'> & {
      warnOnSynthesizedEntities?: boolean;
      dateOrder?: CsvDateOrder | 'auto';
      preWarnings?: readonly string[];
    },
  ) => ParsedYotaraCsvImport;
}

/**
 * Parses and normalizes a `yotara-export.csv` string into validated import
 * entities ready for preview and `POST /tasks/import`. Detects the native
 * header set, splits rows by `Type`, and delegates to the shared
 * normalization core.
 */
export function createParseYotaraCsvImport(deps: NativeCsvImportDeps) {
  const {
    constants,
    normalizeCsvImportRows,
    detectCsvDelimiter,
    parseCsvTable,
    YotaraCsvImportError,
    cleanSingleLine,
    hasExcelSepDirective,
    inferCsvDateOrder,
    ImportWarningAggregator,
  } = deps;
  const { requiredYotaraHeaders } = constants;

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

    for (const required of requiredYotaraHeaders) {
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
