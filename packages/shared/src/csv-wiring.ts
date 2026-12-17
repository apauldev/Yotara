import type { createBuildYotaraCsvExportRows } from './csv/export.js';
import type { createCompileExternalCsvImport } from './csv/external-compile.js';
import type { createCsvHeaderHelpers } from './csv/headers.js';
import type { createParseYotaraCsvImport } from './csv/native-import.js';
import type { createNormalizeCsvImportRows } from './csv/normalize.js';
import type { createCsvPresetHelpers } from './csv/presets.js';
import type {
  createParseExternalRecurrence,
  createParseYotaraRecurrence,
} from './csv/recurrence.js';
import type { createDecodeCsvBytes, createParseCsvTable } from './csv/table.js';
import type {
  CsvDelimiter,
  CsvImportConstants,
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
      | 'formatYotaraRecurrence'
    >,
    Pick<
      CsvMapperDeps,
      | 'parseCsvDateValue'
      | 'parseCsvTimeCell'
      | 'cleanCsvToken'
      | 'normalizeCsvHeaderKey'
      | 'normalizeValueKey'
    > {
  constants: CsvImportConstants;
  isValidCalendarDate: (dateStr: string) => boolean;
  normalizeNativeHeaderKey: (header: string) => string;
  createDecodeCsvBytes: typeof createDecodeCsvBytes;
  createParseCsvTable: typeof createParseCsvTable;
  createParseYotaraRecurrence: typeof createParseYotaraRecurrence;
  createCsvHeaderHelpers: typeof createCsvHeaderHelpers;
  createCsvPresetHelpers: typeof createCsvPresetHelpers;
  createResolveCsvMappedValue: typeof createResolveCsvMappedValue;
  createIsCsvValueAutoResolved: typeof createIsCsvValueAutoResolved;
  createBuildYotaraCsvExportRows: typeof createBuildYotaraCsvExportRows;
  createParseYotaraCsvImport: typeof createParseYotaraCsvImport;
  createNormalizeCsvImportRows: typeof createNormalizeCsvImportRows;
  createCompileExternalCsvImport: typeof createCompileExternalCsvImport;
  createParseExternalRecurrence: typeof createParseExternalRecurrence;
}

export interface CsvImportRuntime {
  decodeCsvBytes: (bytes: Uint8Array, maxBytes?: number) => string;
  parseCsvTable: (rawText: string, options?: ParseCsvTableOptions) => string[][];
  parseYotaraRecurrence: ReturnType<typeof createParseYotaraRecurrence>;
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
  const { constants } = input;
  const decodeCsvBytes = input.createDecodeCsvBytes({ constants });
  const parseCsvTable = input.createParseCsvTable({
    YotaraCsvImportError: input.YotaraCsvImportError,
    constants,
  });
  const parseYotaraRecurrence = input.createParseYotaraRecurrence({
    isValidCalendarDate: input.isValidCalendarDate,
  });

  const yotaraDeps: YotaraCsvImportDeps = {
    constants,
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
    formatYotaraRecurrence: input.formatYotaraRecurrence,
    parseYotaraRecurrence,
  };

  const buildYotaraCsvExportRows = input.createBuildYotaraCsvExportRows({
    escapeSemicolonToken: input.escapeSemicolonToken,
    formatYotaraRecurrence: input.formatYotaraRecurrence,
  });
  const normalizeCsvImportRows = input.createNormalizeCsvImportRows(yotaraDeps);
  const parseYotaraCsvImport = input.createParseYotaraCsvImport({
    ...yotaraDeps,
    normalizeCsvImportRows,
  });

  const headerHelpers = input.createCsvHeaderHelpers({
    constants,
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
  const parseExternalRecurrence = input.createParseExternalRecurrence({
    parseYotaraRecurrence,
    parseCsvDateValue: input.parseCsvDateValue,
    normalizeValueKey: input.normalizeValueKey,
  });

  const mapperDeps: CsvMapperDeps = {
    constants,
    normalizeCsvImportRows,
    parseCsvDateValue: input.parseCsvDateValue,
    inferCsvDateOrder: input.inferCsvDateOrder,
    parseCsvTimeCell: input.parseCsvTimeCell,
    formatYotaraRecurrence: input.formatYotaraRecurrence,
    parseYotaraRecurrence,
    cleanCsvToken: input.cleanCsvToken,
    normalizeCsvHeaderKey: input.normalizeCsvHeaderKey,
    normalizeValueKey: input.normalizeValueKey,
    escapeSemicolonToken: input.escapeSemicolonToken,
    splitEscapedSemicolonTokens: input.splitEscapedSemicolonTokens,
    getCsvImportPreset: presetHelpers.getCsvImportPreset,
    resolveCsvMappedValue,
    ImportWarningAggregator: input.ImportWarningAggregator,
    YotaraCsvImportError: input.YotaraCsvImportError,
  };

  return {
    decodeCsvBytes,
    parseCsvTable,
    parseYotaraRecurrence,
    buildYotaraCsvExportRows,
    parseYotaraCsvImport,
    normalizeCsvImportRows,
    ...headerHelpers,
    ...presetHelpers,
    resolveCsvMappedValue,
    isCsvValueAutoResolved,
    compileExternalCsvImport: input.createCompileExternalCsvImport({
      ...mapperDeps,
      parseExternalRecurrence,
    }),
    parseExternalRecurrence,
  };
}
