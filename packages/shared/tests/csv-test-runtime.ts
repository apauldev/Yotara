import { isProjectColor, isProjectKind } from '../src/domain.ts';
import { pickLabelColorForName } from '../src/label-colors.ts';
import { DEFAULT_LABEL_ICON, isLabelIcon } from '../src/label-icons.ts';
import { nameKey } from '../src/name-key.ts';
import { createCsvImportRuntime } from '../src/csv-wiring.ts';
import {
  YOTARA_IMPORT_MAX_CELL_CHARS,
  YOTARA_IMPORT_MAX_COLUMNS,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_ROWS,
  YotaraCsvImportError,
} from '../src/csv/constants.ts';
import {
  inferCsvDateOrder,
  normalizeDateCell,
  parseCsvDateValue,
  parseCsvTimeCell,
} from '../src/csv/dates.ts';
import { createCsvHeaderHelpers } from '../src/csv/headers.ts';
import { createCsvPresetHelpers } from '../src/csv/presets.ts';
import { createParseCsvTable, detectCsvDelimiter, hasExcelSepDirective } from '../src/csv/table.ts';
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
import {
  createCompileExternalCsvImport,
  createParseExternalRecurrence,
} from '../src/csv-mapper.ts';
import {
  createBuildYotaraCsvExportRows,
  createNormalizeCsvImportRows,
  createParseYotaraCsvImport,
  formatYotaraRecurrence,
  parseYotaraRecurrence,
} from '../src/yotara-csv.ts';

export const csvTestRuntime = createCsvImportRuntime({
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
