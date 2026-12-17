import { isProjectColor, isProjectKind } from './domain.js';
import { pickLabelColorForName } from './label-colors.js';
import { DEFAULT_LABEL_ICON, isLabelIcon } from './label-icons.js';
import { nameKey } from './name-key.js';
import { createCsvImportRuntime } from './csv-wiring.js';
import { CSV_IMPORT_CONSTANTS, YotaraCsvImportError } from './csv/constants.js';
import {
  inferCsvDateOrder,
  isValidCalendarDate,
  normalizeDateCell,
  parseCsvDateValue,
  parseCsvTimeCell,
} from './csv/dates.js';
import { createBuildYotaraCsvExportRows } from './csv/export.js';
import { createCompileExternalCsvImport } from './csv/external-compile.js';
import { createCsvHeaderHelpers } from './csv/headers.js';
import { createParseYotaraCsvImport } from './csv/native-import.js';
import { createNormalizeCsvImportRows } from './csv/normalize.js';
import { createCsvPresetHelpers } from './csv/presets.js';
import {
  createParseExternalRecurrence,
  createParseYotaraRecurrence,
  formatYotaraRecurrence,
} from './csv/recurrence.js';
import {
  createDecodeCsvBytes,
  createParseCsvTable,
  detectCsvDelimiter,
  hasExcelSepDirective,
} from './csv/table.js';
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
} from './csv/tokens.js';
import { createIsCsvValueAutoResolved, createResolveCsvMappedValue } from './csv/vocabularies.js';
import { ImportWarningAggregator } from './csv/warnings.js';

// Node entry: explicit .js extensions keep the emitted ESM runnable.
export * from './auth.js';
export * from './content-security-policy.js';
export * from './default-labels.js';
export * from './default-projects.js';
export * from './label-colors.js';
export * from './label-icons.js';
export * from './name-key.js';
export * from './utils/email.js';
export * from './domain.js';
export type { ProjectKind } from './domain.js';
export { PROJECT_KINDS, isProjectKind } from './domain.js';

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
} from './csv/constants.js';
export { inferCsvDateOrder, parseCsvDateValue } from './csv/dates.js';
export { getYotaraCsvColumns } from './csv/export.js';
export { formatYotaraRecurrence } from './csv/recurrence.js';
export { detectCsvDelimiter, hasExcelSepDirective } from './csv/table.js';
export {
  escapeCsvCell,
  escapeSec9Formula,
  normalizeCsvHeaderKey,
  unescapeSec9Formula,
} from './csv/tokens.js';
export { ImportWarningAggregator, formatImportWarnings } from './csv/warnings.js';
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
} from './csv/types.js';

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
