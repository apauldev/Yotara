import { isProjectColor, isProjectKind } from './domain.js';
import { pickLabelColorForName } from './label-colors.js';
import { DEFAULT_LABEL_ICON, isLabelIcon } from './label-icons.js';
import { nameKey } from './name-key.js';
import {
  createCompileExternalCsvImport,
  createIsCsvValueAutoResolved,
  createParseExternalRecurrence,
  createResolveCsvMappedValue,
  type CsvMapperDeps,
} from './csv-mapper.js';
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
} from './yotara-csv.js';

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
export * from './yotara-csv.js';
export * from './csv-mapper.js';
export type { ProjectKind } from './domain.js';
export { PROJECT_KINDS, isProjectKind } from './domain.js';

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
