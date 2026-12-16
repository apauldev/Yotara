import { isProjectColor, isProjectKind } from './domain';
import { pickLabelColorForName } from './label-colors';
import { DEFAULT_LABEL_ICON, isLabelIcon } from './label-icons';
import { nameKey } from './name-key';
import {
  createCompileExternalCsvImport,
  createIsCsvValueAutoResolved,
  createParseExternalRecurrence,
  createResolveCsvMappedValue,
  type CsvMapperDeps,
} from './csv-mapper';
import {
  ImportWarningAggregator,
  YotaraCsvImportError,
  createNormalizeCsvImportRows,
  createParseYotaraCsvImport,
  formatYotaraRecurrence,
  inferCsvDateOrder,
  parseCsvDateValue,
  parseYotaraRecurrence,
  type YotaraCsvImportDeps,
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
export * from './yotara-csv';
export * from './csv-mapper';
export type { ProjectKind } from './domain';
export { PROJECT_KINDS, isProjectKind } from './domain';

const yotaraCsvImportDeps: YotaraCsvImportDeps = {
  nameKey,
  pickLabelColorForName,
  defaultLabelIcon: DEFAULT_LABEL_ICON,
  isLabelIcon,
  isProjectColor,
  isProjectKind,
};

export const parseYotaraCsvImport = createParseYotaraCsvImport(yotaraCsvImportDeps);
export const normalizeCsvImportRows = createNormalizeCsvImportRows(yotaraCsvImportDeps);

const csvMapperDeps: CsvMapperDeps = {
  ...yotaraCsvImportDeps,
  normalizeCsvImportRows,
  parseCsvDateValue,
  inferCsvDateOrder,
  formatYotaraRecurrence,
  parseYotaraRecurrence,
  ImportWarningAggregator,
  YotaraCsvImportError,
};

export const compileExternalCsvImport = createCompileExternalCsvImport(csvMapperDeps);
export const parseExternalRecurrence = createParseExternalRecurrence(csvMapperDeps);
export const resolveCsvMappedValue = createResolveCsvMappedValue(csvMapperDeps);
export const isCsvValueAutoResolved = createIsCsvValueAutoResolved(csvMapperDeps);
