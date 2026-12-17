import type { Priority, TaskStatus } from '../domain.js';
import type {
  CsvImportValueMap,
  CsvValueField,
  ParseCsvDateOptions,
  ParsedCsvDateValue,
} from './types.js';

export const GENERIC_PRIORITY_VALUES: Record<string, Priority> = {
  p1: 'high',
  p2: 'medium',
  p3: 'low',
  p4: 'low',
  low: 'low',
  baja: 'low',
  bajo: 'low',
  baixa: 'low',
  baixo: 'low',
  niedrig: 'low',
  bas: 'low',
  'no priority': 'low',
  'sin prioridad': 'low',
  'keine prioritat': 'low',
  medium: 'medium',
  media: 'medium',
  medio: 'medium',
  normal: 'medium',
  mittel: 'medium',
  moderado: 'medium',
  moderada: 'medium',
  high: 'high',
  alta: 'high',
  alto: 'high',
  elevado: 'high',
  elevada: 'high',
  hoch: 'high',
  eleve: 'high',
  urgent: 'high',
  urgente: 'high',
  dringend: 'high',
  critica: 'high',
  critico: 'high',
};

export const GENERIC_STATUS_VALUES: Record<string, TaskStatus> = {
  inbox: 'inbox',
  backlog: 'inbox',
  todo: 'inbox',
  open: 'inbox',
  new: 'inbox',
  pending: 'inbox',
  pendiente: 'inbox',
  'not started': 'inbox',
  'sin empezar': 'inbox',
  'in progress': 'today',
  doing: 'today',
  'en curso': 'today',
  'in bearbeitung': 'today',
  today: 'today',
  upcoming: 'upcoming',
  scheduled: 'upcoming',
  planned: 'upcoming',
  done: 'done',
  completed: 'done',
  complete: 'done',
  closed: 'done',
  finished: 'done',
  hecho: 'done',
  completado: 'done',
  completada: 'done',
  terminado: 'done',
  erledigt: 'done',
  abgeschlossen: 'done',
  archived: 'archived',
  archive: 'archived',
  archiviert: 'archived',
  archivado: 'archived',
  cancelled: 'archived',
  canceled: 'archived',
};

export const GENERIC_COMPLETED_VALUES: Record<string, string> = {
  yes: 'Yes',
  si: 'Yes',
  oui: 'Yes',
  ja: 'Yes',
  sim: 'Yes',
  true: 'Yes',
  done: 'Yes',
  completed: 'Yes',
  completado: 'Yes',
  terminado: 'Yes',
  erledigt: 'Yes',
  '1': 'Yes',
  x: 'Yes',
  no: 'No',
  non: 'No',
  nein: 'No',
  nao: 'No',
  false: 'No',
  open: 'No',
  pending: 'No',
  pendiente: 'No',
  '0': 'No',
};

function lookupValueMap(
  map: Readonly<Record<string, string>> | undefined,
  rawTrimmed: string,
): string | undefined {
  if (!map || !rawTrimmed) {
    return undefined;
  }
  if (Object.hasOwn(map, rawTrimmed)) {
    return map[rawTrimmed];
  }
  const lowered = rawTrimmed.toLowerCase();
  for (const [key, value] of Object.entries(map)) {
    if (key.toLowerCase() === lowered) {
      return value;
    }
  }
  return undefined;
}

export interface CsvVocabularyDeps {
  cleanCsvToken: (value: string) => string;
  normalizeValueKey: (value: string) => string;
  parseCsvDateValue: (raw: string, options?: ParseCsvDateOptions) => ParsedCsvDateValue | undefined;
}

/**
 * Builds the resolver for one raw status/priority/completed cell to its
 * canonical token: explicit value-map entry first (empty string = explicitly
 * ignored), then the language-agnostic generic vocabulary (plus parsed
 * date/timestamp completion values via `deps.parseCsvDateValue`).
 */
export function createResolveCsvMappedValue(deps: CsvVocabularyDeps) {
  return function resolveCsvMappedValue(
    field: CsvValueField,
    raw: string,
    valueMap?: CsvImportValueMap,
  ): string | undefined {
    const trimmed = deps.cleanCsvToken(raw);
    if (!trimmed) {
      return undefined;
    }
    const mapped = lookupValueMap(valueMap?.[field], trimmed);
    if (mapped !== undefined) {
      return mapped;
    }
    const key = deps.normalizeValueKey(trimmed);
    if (field === 'priority') {
      return GENERIC_PRIORITY_VALUES[key] ?? GENERIC_PRIORITY_VALUES[trimmed.toLowerCase()];
    }
    if (field === 'status') {
      return GENERIC_STATUS_VALUES[key] ?? GENERIC_STATUS_VALUES[trimmed.toLowerCase()];
    }
    const completed =
      GENERIC_COMPLETED_VALUES[key] ?? GENERIC_COMPLETED_VALUES[trimmed.toLowerCase()];
    if (completed !== undefined) {
      return completed;
    }
    // External tools (Asana "Completed At", Linear "Completed") store dates,
    // timestamps, or Excel serials rather than Yes/No booleans.
    return deps.parseCsvDateValue(trimmed, { dateOrder: 'MDY' }) ||
      deps.parseCsvDateValue(trimmed, { dateOrder: 'DMY' })
      ? 'Yes'
      : undefined;
  };
}

/** Builds the predicate deciding whether a value needs no user mapping UI. */
export function createIsCsvValueAutoResolved(deps: CsvVocabularyDeps) {
  const resolveValue = createResolveCsvMappedValue(deps);
  return function isCsvValueAutoResolved(
    field: CsvValueField,
    raw: string,
    valueMap?: CsvImportValueMap,
  ): boolean {
    return resolveValue(field, raw, valueMap) !== undefined;
  };
}
