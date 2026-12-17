import { isProjectColor, isProjectKind } from './domain';
import { pickLabelColorForName } from './label-colors';
import { DEFAULT_LABEL_ICON, isLabelIcon } from './label-icons';
import { nameKey } from './name-key';
import { createCsvImportRuntime } from './csv-wiring';
import { CSV_IMPORT_CONSTANTS, YotaraCsvImportError } from './csv/constants';
import {
  inferCsvDateOrder,
  isValidCalendarDate,
  normalizeDateCell,
  parseCsvDateValue,
  parseCsvTimeCell,
} from './csv/dates';
import { createBuildYotaraCsvExportRows } from './csv/export';
import { createCompileExternalCsvImport } from './csv/external-compile';
import { createCsvHeaderHelpers } from './csv/headers';
import { createParseYotaraCsvImport } from './csv/native-import';
import { createNormalizeCsvImportRows } from './csv/normalize';
import { createCsvPresetHelpers } from './csv/presets';
import {
  createParseExternalRecurrence,
  createParseYotaraRecurrence,
  formatYotaraRecurrence,
} from './csv/recurrence';
import {
  createDecodeCsvBytes,
  createParseCsvTable,
  detectCsvDelimiter,
  hasExcelSepDirective,
} from './csv/table';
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
export { getYotaraCsvColumns } from './csv/export';
export { formatYotaraRecurrence } from './csv/recurrence';
export { detectCsvDelimiter, hasExcelSepDirective } from './csv/table';
export {
  escapeCsvCell,
  escapeSec9Formula,
  normalizeCsvHeaderKey,
  unescapeSec9Formula,
} from './csv/tokens';
export { ImportWarningAggregator, formatImportWarnings } from './csv/warnings';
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
  decodeCsvBytes,
  parseCsvTable,
  parseYotaraRecurrence,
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
  constants: CSV_IMPORT_CONSTANTS,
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
  isValidCalendarDate,
  parseCsvDateValue,
  parseCsvTimeCell,
  inferCsvDateOrder,
  detectCsvDelimiter,
  hasExcelSepDirective,
  formatYotaraRecurrence,
  createDecodeCsvBytes,
  createParseCsvTable,
  createParseYotaraRecurrence,
  createCsvHeaderHelpers,
  createCsvPresetHelpers,
  createResolveCsvMappedValue,
  createIsCsvValueAutoResolved,
  createBuildYotaraCsvExportRows,
  createParseYotaraCsvImport,
  createNormalizeCsvImportRows,
  createCompileExternalCsvImport,
  createParseExternalRecurrence,
});
