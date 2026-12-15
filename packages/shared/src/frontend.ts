import { isProjectColor, isProjectKind } from './domain';
import { pickLabelColorForName } from './label-colors';
import { DEFAULT_LABEL_ICON, isLabelIcon } from './label-icons';
import { nameKey } from './name-key';
import { createParseYotaraCsvImport } from './yotara-csv';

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
export type { ProjectKind } from './domain';
export { PROJECT_KINDS, isProjectKind } from './domain';

export const parseYotaraCsvImport = createParseYotaraCsvImport({
  nameKey,
  pickLabelColorForName,
  defaultLabelIcon: DEFAULT_LABEL_ICON,
  isLabelIcon,
  isProjectColor,
  isProjectKind,
});
