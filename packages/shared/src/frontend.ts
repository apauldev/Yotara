import { isProjectColor, isProjectKind } from './domain';
import { pickLabelColorForName } from './label-colors';
import { DEFAULT_LABEL_ICON, isLabelIcon } from './label-icons';
import { nameKey } from './name-key';
import { createCsvImportRuntime } from './csv-wiring';
import {
  YOTARA_IMPORT_MAX_CELL_CHARS,
  YOTARA_IMPORT_MAX_COLUMNS,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_ROWS,
  YotaraCsvImportError,
} from './csv/constants';
import {
  inferCsvDateOrder,
  normalizeDateCell,
  parseCsvDateValue,
  parseCsvTimeCell,
} from './csv/dates';
import { createCsvHeaderHelpers } from './csv/headers';
import { createCsvPresetHelpers } from './csv/presets';
import { createParseCsvTable, detectCsvDelimiter, hasExcelSepDirective } from './csv/table';
import {
  cleanCsvToken,
  cleanMultiline,
  cleanSingleLine,
  escapeSemicolonToken,
  normalizeColorHex,
  normalizeCsvHeaderKey,
  normalizeIsoTimestampCell,
  normalizeNativeHeaderKey,
  normalizeValueKey,
  parseBooleanCell,
  parseIntegerCell,
  splitEscapedSemicolonTokens,
} from './csv/tokens';
import { createIsCsvValueAutoResolved, createResolveCsvMappedValue } from './csv/vocabularies';
import { ImportWarningAggregator } from './csv/warnings';
import { createCompileExternalCsvImport, createParseExternalRecurrence } from './csv-mapper';
import {
  createBuildYotaraCsvExportRows,
  createNormalizeCsvImportRows,
  createParseYotaraCsvImport,
  formatYotaraRecurrence,
  parseYotaraRecurrence,
} from './yotara-csv';

// Bundler entry: extensionless re-exports keep Angular's webpack resolver
// happy while the Node entry stays explicit about its ESM specifiers.
export * from './auth';
export * from './default-labels';
export * from './default-projects';
export * from './label-colors';
export * from './label-icons';
export * from './name-key';
export * from './utils/email';
export * from './domain';
export type { ProjectKind } from './domain';
export { PROJECT_KINDS, isProjectKind } from './domain';

export {
  CSV_IMPORT_TARGET_FIELDS,
  YOTARA_EXPORT_FILENAME,
  YOTARA_IMPORT_MAX_CELL_CHARS,
  YOTARA_IMPORT_MAX_COLUMNS,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_LABELS,
  YOTARA_IMPORT_MAX_PAYLOAD_BYTES,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_ROWS,
  YOTARA_IMPORT_MAX_SECTIONS,
  YOTARA_IMPORT_MAX_TASKS,
  YOTARA_IMPORT_MAX_TASK_LABELS,
  YOTARA_IMPORT_MAX_WARNINGS,
  YotaraCsvImportError,
} from './csv/constants';
export { inferCsvDateOrder, parseCsvDateValue } from './csv/dates';
export { decodeCsvBytes, detectCsvDelimiter, hasExcelSepDirective } from './csv/table';
export {
  escapeCsvCell,
  escapeSec9Formula,
  normalizeCsvHeaderKey,
  unescapeSec9Formula,
} from './csv/tokens';
export { ImportWarningAggregator, formatImportWarnings } from './csv/warnings';
export { formatYotaraRecurrence, getYotaraCsvColumns, parseYotaraRecurrence } from './yotara-csv';
export type {
  CompileExternalCsvOptions,
  CsvDateOrder,
  CsvDelimiter,
  CsvImportMappingConfig,
  CsvImportPreset,
  CsvImportPresetRowContext,
  CsvImportPresetRowOutcome,
  CsvImportRowGroups,
  CsvImportSourceRow,
  CsvImportTable,
  CsvImportTargetField,
  CsvImportValueMap,
  CsvValueField,
  ImportLabelInput,
  ImportProjectInput,
  ImportSectionInput,
  ImportTaskInput,
  ParseCsvDateOptions,
  ParseCsvTableOptions,
  ParseYotaraCsvOptions,
  ParsedCsvDateValue,
  ParsedYotaraCsvImport,
  YotaraCsvColumnSpec,
  YotaraCsvExportInput,
  YotaraCsvExportOptions,
  YotaraCsvRecordType,
  YotaraCsvRow,
  YotaraImportPayload,
  YotaraImportResult,
} from './csv/types';

export const {
  parseCsvTable,
  buildYotaraCsvExportRows,
  parseYotaraCsvImport,
  normalizeCsvImportRows,
  disambiguateCsvHeaders,
  autoMapCsvColumns,
  isNativeYotaraCsvHeaders,
  CSV_IMPORT_PRESETS,
  getCsvImportPreset,
  detectCsvImportPreset,
  buildPresetCsvMapping,
  resolveCsvMappedValue,
  isCsvValueAutoResolved,
  compileExternalCsvImport,
  parseExternalRecurrence,
} = createCsvImportRuntime({
  nameKey,
  pickLabelColorForName,
  defaultLabelIcon: DEFAULT_LABEL_ICON,
  isLabelIcon,
  isProjectColor,
  isProjectKind,
  YotaraCsvImportError,
  ImportWarningAggregator,
  cleanCsvToken,
  cleanSingleLine,
  cleanMultiline,
  escapeSemicolonToken,
  splitEscapedSemicolonTokens,
  normalizeCsvHeaderKey,
  normalizeNativeHeaderKey,
  normalizeValueKey,
  parseBooleanCell,
  parseIntegerCell,
  normalizeIsoTimestampCell,
  normalizeColorHex,
  normalizeDateCell,
  parseCsvDateValue,
  parseCsvTimeCell,
  inferCsvDateOrder,
  detectCsvDelimiter,
  hasExcelSepDirective,
  formatYotaraRecurrence,
  parseYotaraRecurrence,
  createParseCsvTable,
  createCsvHeaderHelpers,
  createCsvPresetHelpers,
  createResolveCsvMappedValue,
  createIsCsvValueAutoResolved,
  createBuildYotaraCsvExportRows,
  createParseYotaraCsvImport,
  createNormalizeCsvImportRows,
  createCompileExternalCsvImport,
  createParseExternalRecurrence,
  maxFileBytes: YOTARA_IMPORT_MAX_FILE_BYTES,
  maxRows: YOTARA_IMPORT_MAX_ROWS,
  maxColumns: YOTARA_IMPORT_MAX_COLUMNS,
  maxCellChars: YOTARA_IMPORT_MAX_CELL_CHARS,
});
