import type {
  createCompileExternalCsvImport,
  createParseExternalRecurrence,
} from './csv-mapper.js';
import type { createCsvHeaderHelpers } from './csv/headers.js';
import type { createCsvPresetHelpers } from './csv/presets.js';
import type { createParseCsvTable } from './csv/table.js';
import type {
  CsvDelimiter,
  CsvImportPreset,
  CsvImportTargetField,
  CsvMapperDeps,
  ParseCsvTableOptions,
  YotaraCsvImportDeps,
} from './csv/types.js';
import type {
  createIsCsvValueAutoResolved,
  createResolveCsvMappedValue,
} from './csv/vocabularies.js';
import type {
  createBuildYotaraCsvExportRows,
  createNormalizeCsvImportRows,
  createParseYotaraCsvImport,
} from './yotara-csv.js';

export interface CsvImportWiringInput
  extends
    Pick<
      YotaraCsvImportDeps,
      | 'nameKey'
      | 'pickLabelColorForName'
      | 'defaultLabelIcon'
      | 'isLabelIcon'
      | 'isProjectColor'
      | 'isProjectKind'
      | 'YotaraCsvImportError'
      | 'ImportWarningAggregator'
      | 'cleanSingleLine'
      | 'cleanMultiline'
      | 'escapeSemicolonToken'
      | 'splitEscapedSemicolonTokens'
      | 'parseBooleanCell'
      | 'parseIntegerCell'
      | 'normalizeIsoTimestampCell'
      | 'normalizeColorHex'
      | 'normalizeDateCell'
      | 'inferCsvDateOrder'
      | 'detectCsvDelimiter'
      | 'hasExcelSepDirective'
    >,
    Pick<
      CsvMapperDeps,
      | 'parseCsvDateValue'
      | 'parseCsvTimeCell'
      | 'formatYotaraRecurrence'
      | 'parseYotaraRecurrence'
      | 'cleanCsvToken'
      | 'normalizeCsvHeaderKey'
      | 'normalizeValueKey'
      | 'maxRows'
    > {
  normalizeNativeHeaderKey: (header: string) => string;
  createParseCsvTable: typeof createParseCsvTable;
  createCsvHeaderHelpers: typeof createCsvHeaderHelpers;
  createCsvPresetHelpers: typeof createCsvPresetHelpers;
  createResolveCsvMappedValue: typeof createResolveCsvMappedValue;
  createIsCsvValueAutoResolved: typeof createIsCsvValueAutoResolved;
  createBuildYotaraCsvExportRows: typeof createBuildYotaraCsvExportRows;
  createParseYotaraCsvImport: typeof createParseYotaraCsvImport;
  createNormalizeCsvImportRows: typeof createNormalizeCsvImportRows;
  createCompileExternalCsvImport: typeof createCompileExternalCsvImport;
  createParseExternalRecurrence: typeof createParseExternalRecurrence;
  maxFileBytes?: number;
  maxColumns?: number;
  maxCellChars?: number;
}

export interface CsvImportRuntime {
  parseCsvTable: (rawText: string, options?: ParseCsvTableOptions) => string[][];
  buildYotaraCsvExportRows: ReturnType<typeof createBuildYotaraCsvExportRows>;
  parseYotaraCsvImport: ReturnType<typeof createParseYotaraCsvImport>;
  normalizeCsvImportRows: ReturnType<typeof createNormalizeCsvImportRows>;
  disambiguateCsvHeaders: (rawHeaders: readonly string[]) => string[];
  autoMapCsvColumns: (headers: readonly string[]) => Record<string, CsvImportTargetField>;
  isNativeYotaraCsvHeaders: (
    headers: readonly string[],
    rows?: readonly (readonly string[])[],
  ) => boolean;
  CSV_IMPORT_PRESETS: readonly CsvImportPreset[];
  getCsvImportPreset: (id: string) => CsvImportPreset | undefined;
  detectCsvImportPreset: (headers: readonly string[]) => CsvImportPreset | undefined;
  buildPresetCsvMapping: (
    preset: CsvImportPreset,
    headers: readonly string[],
  ) => ReturnType<ReturnType<typeof createCsvPresetHelpers>['buildPresetCsvMapping']>;
  resolveCsvMappedValue: ReturnType<typeof createResolveCsvMappedValue>;
  isCsvValueAutoResolved: ReturnType<typeof createIsCsvValueAutoResolved>;
  compileExternalCsvImport: ReturnType<typeof createCompileExternalCsvImport>;
  parseExternalRecurrence: ReturnType<typeof createParseExternalRecurrence>;
}

/**
 * Single wiring point shared by the Node entry (`index.ts`), the Angular
 * bundler entry (`frontend.ts`), and unit tests so dependency plumbing
 * isn't duplicated across entry points.
 */
export function createCsvImportRuntime(input: CsvImportWiringInput): CsvImportRuntime {
  const parseCsvTable = input.createParseCsvTable({
    YotaraCsvImportError: input.YotaraCsvImportError,
    ...(input.maxFileBytes !== undefined ? { maxFileBytes: input.maxFileBytes } : {}),
    ...(input.maxRows !== undefined ? { maxRows: input.maxRows } : {}),
    ...(input.maxColumns !== undefined ? { maxColumns: input.maxColumns } : {}),
    ...(input.maxCellChars !== undefined ? { maxCellChars: input.maxCellChars } : {}),
  });

  const yotaraDeps: YotaraCsvImportDeps = {
    nameKey: input.nameKey,
    pickLabelColorForName: input.pickLabelColorForName,
    defaultLabelIcon: input.defaultLabelIcon,
    isLabelIcon: input.isLabelIcon,
    isProjectColor: input.isProjectColor,
    isProjectKind: input.isProjectKind,
    YotaraCsvImportError: input.YotaraCsvImportError,
    ImportWarningAggregator: input.ImportWarningAggregator,
    cleanSingleLine: input.cleanSingleLine,
    cleanMultiline: input.cleanMultiline,
    escapeSemicolonToken: input.escapeSemicolonToken,
    splitEscapedSemicolonTokens: input.splitEscapedSemicolonTokens,
    parseBooleanCell: input.parseBooleanCell,
    parseIntegerCell: input.parseIntegerCell,
    normalizeIsoTimestampCell: input.normalizeIsoTimestampCell,
    normalizeColorHex: input.normalizeColorHex,
    normalizeDateCell: input.normalizeDateCell,
    inferCsvDateOrder: input.inferCsvDateOrder,
    detectCsvDelimiter: input.detectCsvDelimiter as (rawText: string) => CsvDelimiter,
    hasExcelSepDirective: input.hasExcelSepDirective,
    parseCsvTable,
  };

  const buildYotaraCsvExportRows = input.createBuildYotaraCsvExportRows({
    escapeSemicolonToken: input.escapeSemicolonToken,
  });
  const parseYotaraCsvImport = input.createParseYotaraCsvImport(yotaraDeps);
  const normalizeCsvImportRows = input.createNormalizeCsvImportRows(yotaraDeps);

  const headerHelpers = input.createCsvHeaderHelpers({
    cleanCsvToken: input.cleanCsvToken,
    normalizeCsvHeaderKey: input.normalizeCsvHeaderKey,
    normalizeNativeHeaderKey: input.normalizeNativeHeaderKey,
  });
  const presetHelpers = input.createCsvPresetHelpers({
    normalizeCsvHeaderKey: input.normalizeCsvHeaderKey,
    normalizeValueKey: input.normalizeValueKey,
    escapeSemicolonToken: input.escapeSemicolonToken,
    splitEscapedSemicolonTokens: input.splitEscapedSemicolonTokens,
  });

  const vocabularyDeps = {
    cleanCsvToken: input.cleanCsvToken,
    normalizeValueKey: input.normalizeValueKey,
    parseCsvDateValue: input.parseCsvDateValue,
  };
  const resolveCsvMappedValue = input.createResolveCsvMappedValue(vocabularyDeps);
  const isCsvValueAutoResolved = input.createIsCsvValueAutoResolved(vocabularyDeps);

  const mapperDeps: CsvMapperDeps = {
    normalizeCsvImportRows,
    parseCsvDateValue: input.parseCsvDateValue,
    inferCsvDateOrder: input.inferCsvDateOrder,
    parseCsvTimeCell: input.parseCsvTimeCell,
    formatYotaraRecurrence: input.formatYotaraRecurrence,
    parseYotaraRecurrence: input.parseYotaraRecurrence,
    cleanCsvToken: input.cleanCsvToken,
    normalizeCsvHeaderKey: input.normalizeCsvHeaderKey,
    normalizeValueKey: input.normalizeValueKey,
    escapeSemicolonToken: input.escapeSemicolonToken,
    splitEscapedSemicolonTokens: input.splitEscapedSemicolonTokens,
    getCsvImportPreset: presetHelpers.getCsvImportPreset,
    resolveCsvMappedValue,
    ImportWarningAggregator: input.ImportWarningAggregator,
    YotaraCsvImportError: input.YotaraCsvImportError,
    ...(input.maxRows !== undefined ? { maxRows: input.maxRows } : {}),
  };

  return {
    parseCsvTable,
    buildYotaraCsvExportRows,
    parseYotaraCsvImport,
    normalizeCsvImportRows,
    ...headerHelpers,
    ...presetHelpers,
    resolveCsvMappedValue,
    isCsvValueAutoResolved,
    compileExternalCsvImport: input.createCompileExternalCsvImport(mapperDeps),
    parseExternalRecurrence: input.createParseExternalRecurrence(mapperDeps),
  };
}
