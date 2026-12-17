import { isProjectColor, isProjectKind } from '../src/domain.ts';
import { pickLabelColorForName } from '../src/label-colors.ts';
import { DEFAULT_LABEL_ICON, isLabelIcon } from '../src/label-icons.ts';
import { nameKey } from '../src/name-key.ts';
import { createCsvImportRuntime } from '../src/csv-wiring.ts';
import { CSV_IMPORT_CONSTANTS, YotaraCsvImportError } from '../src/csv/constants.ts';
import {
  inferCsvDateOrder,
  isValidCalendarDate,
  normalizeDateCell,
  parseCsvDateValue,
  parseCsvTimeCell,
} from '../src/csv/dates.ts';
import { createBuildYotaraCsvExportRows } from '../src/csv/export.ts';
import { createCompileExternalCsvImport } from '../src/csv/external-compile.ts';
import { createCsvHeaderHelpers } from '../src/csv/headers.ts';
import { createParseYotaraCsvImport } from '../src/csv/native-import.ts';
import { createNormalizeCsvImportRows } from '../src/csv/normalize.ts';
import { createCsvPresetHelpers } from '../src/csv/presets.ts';
import {
  createParseExternalRecurrence,
  createParseYotaraRecurrence,
  formatYotaraRecurrence,
} from '../src/csv/recurrence.ts';
import {
  createDecodeCsvBytes,
  createParseCsvTable,
  detectCsvDelimiter,
  hasExcelSepDirective,
} from '../src/csv/table.ts';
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
} from '../src/csv/tokens.ts';
import {
  createIsCsvValueAutoResolved,
  createResolveCsvMappedValue,
} from '../src/csv/vocabularies.ts';
import { ImportWarningAggregator } from '../src/csv/warnings.ts';

export const csvTestRuntime = createCsvImportRuntime({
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
