import type { Priority, RecurrenceFrequency, RecurrenceRule, TaskStatus } from './domain.js';
import type {
  CsvDateOrder,
  CsvImportRowGroups,
  CsvImportSourceRow,
  ParseCsvDateOptions,
  ParsedCsvDateValue,
  ParsedYotaraCsvImport,
  YotaraCsvImportDeps,
} from './yotara-csv.js';

/**
 * Runtime collaborators this module needs from `yotara-csv.ts`, injected
 * by the entry points (same factory pattern as `createParseYotaraCsvImport`)
 * so this file carries only type imports across modules and stays loadable
 * by Node's type-stripping test runner straight from `src/`.
 */
export interface CsvWarningAggregatorInstance {
  add(rowNumber: number, reason: string): unknown;
  addUnrowed(reason: string): unknown;
  addMessage(message: string): unknown;
  toArray(limit?: number): string[];
}

export interface CsvMapperDeps extends YotaraCsvImportDeps {
  normalizeCsvImportRows: (
    groups: CsvImportRowGroups,
    options?: { nowIso?: string; warnOnSynthesizedEntities?: boolean },
  ) => ParsedYotaraCsvImport;
  parseCsvDateValue: (raw: string, options?: ParseCsvDateOptions) => ParsedCsvDateValue | undefined;
  inferCsvDateOrder: (values: Iterable<string>) => CsvDateOrder | undefined;
  formatYotaraRecurrence: (rule?: RecurrenceRule | null) => string;
  parseYotaraRecurrence: (raw?: string | null) => RecurrenceRule | undefined;
  ImportWarningAggregator: new () => CsvWarningAggregatorInstance;
  YotaraCsvImportError: new (message: string) => Error;
}

const INVISIBLE_CSV_CHAR_PATTERN = /[\u200B-\u200D\uFEFF]/g;

function cleanCsvToken(value: string): string {
  return value
    .replace(INVISIBLE_CSV_CHAR_PATTERN, '')
    .replace(/\u00A0+/g, ' ')
    .trim();
}

/**
 * Decodes CSV bytes with BOM-aware UTF-16 LE/BE detection first, then
 * strict UTF-8 with windows-1252 fallback (common for European Excel
 * exports saved with a `;` delimiter).
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Header matching key: lowercase, accent-stripped, punctuation removed. */
export function normalizeCsvHeaderKey(header: string): string {
  return cleanCsvToken(header)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Returns unique, non-empty display headers matching column positions so
 * duplicate or unnamed spreadsheet columns can each be mapped cleanly
 * without overwriting one another.
 */
export function disambiguateCsvHeaders(rawHeaders: readonly string[]): string[] {
  const used = new Set<string>();
  return rawHeaders.map((raw, index) => {
    const trimmed = cleanCsvToken(String(raw ?? ''));
    const base = trimmed || `Column ${index + 1}`;
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let suffix = 2;
    while (used.has(`${base} (${suffix})`)) {
      suffix += 1;
    }
    const candidate = `${base} (${suffix})`;
    used.add(candidate);
    return candidate;
  });
}

/** Value matching key: lowercase, accent-stripped, separators collapsed. */
function normalizeValueKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export type CsvImportTargetField =
  | 'title'
  | 'description'
  | 'project'
  | 'section'
  | 'labels'
  | 'status'
  | 'priority'
  | 'completed'
  | 'dueDate'
  | 'dueTime'
  | 'recurrence'
  | 'id'
  | 'parentTaskId'
  | 'archivedAt'
  | 'simpleMode'
  | 'order';

export const CSV_IMPORT_TARGET_FIELDS: readonly { key: CsvImportTargetField; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'project', label: 'Project' },
  { key: 'section', label: 'Section' },
  { key: 'labels', label: 'Labels' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'completed', label: 'Completed' },
  { key: 'dueDate', label: 'Due Date' },
  { key: 'dueTime', label: 'Due Time' },
  { key: 'recurrence', label: 'Recurrence' },
  { key: 'id', label: 'Task ID' },
  { key: 'parentTaskId', label: 'Parent Task ID' },
  { key: 'archivedAt', label: 'Archived At' },
  { key: 'simpleMode', label: 'Simple Mode' },
  { key: 'order', label: 'Order' },
];

const CANONICAL_FIELD_BY_TARGET: Record<CsvImportTargetField, string> = {
  title: 'title',
  description: 'description',
  project: 'project',
  section: 'section',
  labels: 'labels',
  status: 'status',
  priority: 'priority',
  completed: 'completed',
  dueDate: 'due date',
  dueTime: 'due time',
  recurrence: 'recurrence',
  id: 'id',
  parentTaskId: 'parent task id',
  archivedAt: 'archived at',
  simpleMode: 'simple mode',
  order: 'order',
};

export type CsvValueField = 'status' | 'priority' | 'completed';

/**
 * Raw source value -> canonical token, per value field. An empty-string
 * token means "explicitly ignore this value" (set by the mapper UI).
 */
export type CsvImportValueMap = Partial<Record<CsvValueField, Readonly<Record<string, string>>>>;

export interface CsvImportMappingConfig {
  /** Exact source header text -> Yotara target field. Unmapped headers are ignored. */
  columnMap: Readonly<Record<string, CsvImportTargetField>>;
  valueMap?: CsvImportValueMap;
  /** Preset whose row/value transforms apply, when one was detected or chosen. */
  presetId?: string;
  /** Applied to tasks whose mapped project is empty (or unmapped). */
  defaultProject?: string;
  dateOrder?: CsvDateOrder | 'auto';
  labelSeparator?: 'auto' | ',' | ';' | '|';
}

export interface CsvImportTable {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

const REQUIRED_NATIVE_HEADERS = ['type', 'id', 'title', 'status', 'priority', 'completed'];

/** True when the headers are Yotara's native export set (fast path, no mapper). */
export function isNativeYotaraCsvHeaders(headers: readonly string[]): boolean {
  const normalized = new Set(
    headers.map((header) => cleanCsvToken(header).toLowerCase().replace(/\s+/g, ' ')),
  );
  return REQUIRED_NATIVE_HEADERS.every((required) => normalized.has(required));
}

// ---------------------------------------------------------------------------
// Value resolution
// ---------------------------------------------------------------------------

const GENERIC_PRIORITY_VALUES: Record<string, Priority> = {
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

const GENERIC_STATUS_VALUES: Record<string, TaskStatus> = {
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

const GENERIC_COMPLETED_VALUES: Record<string, string> = {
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

const ISO_COMPLETED_DATE_RE =
  /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([AaPp][Mm])?\s*([Zz]|[+-]\d{2}:?\d{2})?)?$/;
const REGIONAL_COMPLETED_DATE_RE =
  /^(\d{1,2})([-./])(\d{1,2})\2(\d{2}|\d{4})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([AaPp][Mm])?\s*([Zz]|[+-]\d{2}:?\d{2})?)?$/;

function isValidMonthDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= maxDay;
}

function hasValidOptionalTimeAndZone(
  hourRaw: string | undefined,
  minuteRaw: string | undefined,
  secondRaw: string | undefined,
  ampm: string | undefined,
  zone: string | undefined,
): boolean {
  if (minuteRaw !== undefined) {
    const hour = Number(hourRaw);
    const minute = Number(minuteRaw);
    const second = secondRaw ? Number(secondRaw) : 0;
    if (ampm) {
      if (hour < 1 || hour > 12) return false;
    } else if (hour > 23) {
      return false;
    }
    if (minute > 59 || second > 59) return false;
  }
  if (zone && zone.toLowerCase() !== 'z') {
    const digits = zone.slice(1).replace(':', '');
    if (Number(digits.slice(0, 2)) > 23 || Number(digits.slice(2, 4)) > 59) {
      return false;
    }
  }
  return true;
}

const COMPLETED_MONTH_NAMES: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function looksLikeCompletedDateValue(trimmed: string): boolean {
  const iso = ISO_COMPLETED_DATE_RE.exec(trimmed);
  if (iso) {
    const year = Number(iso[1]);
    return (
      isValidMonthDay(year, Number(iso[2]), Number(iso[3])) &&
      hasValidOptionalTimeAndZone(iso[4], iso[5], iso[6], iso[7], iso[8])
    );
  }
  const dmyMonth =
    /^(\d{1,2})[-\s]+([A-Za-z]+)[-\s,]+(\d{2}|\d{4})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([AaPp][Mm])?\s*([Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(
      trimmed,
    );
  if (dmyMonth) {
    const month = COMPLETED_MONTH_NAMES[dmyMonth[2]?.toLowerCase() ?? ''];
    if (month) {
      const year = dmyMonth[3].length === 2 ? 2000 + Number(dmyMonth[3]) : Number(dmyMonth[3]);
      return (
        isValidMonthDay(year, month, Number(dmyMonth[1])) &&
        hasValidOptionalTimeAndZone(dmyMonth[4], dmyMonth[5], dmyMonth[6], dmyMonth[7], dmyMonth[8])
      );
    }
  }
  const mdyMonth =
    /^([A-Za-z]+)[-\s]+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,\s*|[-\s]+)(\d{2}|\d{4})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([AaPp][Mm])?\s*([Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(
      trimmed,
    );
  if (mdyMonth) {
    const month = COMPLETED_MONTH_NAMES[mdyMonth[1]?.toLowerCase() ?? ''];
    if (month) {
      const year = mdyMonth[3].length === 2 ? 2000 + Number(mdyMonth[3]) : Number(mdyMonth[3]);
      return (
        isValidMonthDay(year, month, Number(mdyMonth[2])) &&
        hasValidOptionalTimeAndZone(mdyMonth[4], mdyMonth[5], mdyMonth[6], mdyMonth[7], mdyMonth[8])
      );
    }
  }
  const reg = REGIONAL_COMPLETED_DATE_RE.exec(trimmed);
  if (!reg) {
    return false;
  }
  const first = Number(reg[1]);
  const second = Number(reg[3]);
  const year = reg[4].length === 2 ? 2000 + Number(reg[4]) : Number(reg[4]);
  return (
    (isValidMonthDay(year, first, second) || isValidMonthDay(year, second, first)) &&
    hasValidOptionalTimeAndZone(reg[5], reg[6], reg[7], reg[8], reg[9])
  );
}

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

/**
 * Resolves one raw status/priority/completed cell to its canonical token:
 * explicit value-map entry first (empty string = explicitly ignored),
 * then the language-agnostic generic vocabulary. `undefined` means the
 * value is unrecognized and the normalizer's default should apply.
 */
export function resolveCsvMappedValue(
  field: CsvValueField,
  raw: string,
  valueMap?: CsvImportValueMap,
): string | undefined {
  const trimmed = cleanCsvToken(raw);
  if (!trimmed) {
    return undefined;
  }
  const mapped = lookupValueMap(valueMap?.[field], trimmed);
  if (mapped !== undefined) {
    return mapped;
  }
  const key = normalizeValueKey(trimmed);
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
  // External tools (Asana "Completed At", Linear "Completed") store timestamps
  // rather than Yes/No booleans; non-empty valid dates mean the task was completed.
  return looksLikeCompletedDateValue(trimmed) ? 'Yes' : undefined;
}

/** Whether this value needs no user decision (preset/generic resolution covers it). */
export function isCsvValueAutoResolved(
  field: CsvValueField,
  raw: string,
  valueMap?: CsvImportValueMap,
): boolean {
  return resolveCsvMappedValue(field, raw, valueMap) !== undefined;
}

// ---------------------------------------------------------------------------
// Recurrence
// ---------------------------------------------------------------------------

const RRULE_WEEKDAYS: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const TEXT_WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const UNSUPPORTED_RRULE_KEYS = new Set([
  'COUNT',
  'BYMONTHDAY',
  'BYSETPOS',
  'BYMONTH',
  'BYYEARDAY',
  'BYWEEKNO',
  'BYHOUR',
  'BYMINUTE',
  'BYSECOND',
]);

/**
 * Parses an external recurrence cell into a Yotara rule: native Yotara
 * syntax, an RRULE subset (`FREQ`/`INTERVAL`/`BYDAY`/`UNTIL`; `COUNT` and
 * month/day-position keys are unsupported), and simple English text
 * ("every day", "every 2 weeks", "every Monday, Wednesday"). Anything
 * else returns `undefined` so the caller can warn and drop it.
 */
function parseExternalRecurrenceWithDeps(
  raw: string,
  deps: Pick<CsvMapperDeps, 'parseYotaraRecurrence' | 'parseCsvDateValue'>,
): RecurrenceRule | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  const native = deps.parseYotaraRecurrence(trimmed);
  if (native) {
    return native;
  }

  const rruleBody = trimmed.replace(/^RRULE:/i, '');
  if (rruleBody.includes('=')) {
    const pairs = new Map<string, string>();
    for (const part of rruleBody.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        pairs.set(part.slice(0, eq).trim().toUpperCase(), part.slice(eq + 1).trim());
      }
    }
    for (const key of pairs.keys()) {
      if (UNSUPPORTED_RRULE_KEYS.has(key)) {
        return undefined;
      }
    }
    const freqRaw = pairs.get('FREQ')?.toUpperCase();
    const frequencyByFreq: Record<string, RecurrenceFrequency> = {
      DAILY: 'daily',
      WEEKLY: 'weekly',
      WEEKDAYS: 'weekdays',
      MONTHLY: 'monthly',
      YEARLY: 'yearly',
    };
    const frequency = freqRaw ? frequencyByFreq[freqRaw] : undefined;
    if (!frequency) {
      return undefined;
    }
    const interval = pairs.has('INTERVAL') ? Number(pairs.get('INTERVAL')) : 1;
    if (!Number.isInteger(interval) || interval < 1) {
      return undefined;
    }
    const rule: RecurrenceRule = { frequency, interval };

    const byday = pairs.get('BYDAY');
    if (byday) {
      const days: number[] = [];
      for (const token of byday.split(',')) {
        const match = /^([A-Z]{2})$/.exec(token.trim().toUpperCase());
        const day = match ? RRULE_WEEKDAYS[match[1] ?? ''] : undefined;
        if (day === undefined) {
          return undefined;
        }
        days.push(day);
      }
      const sorted = [...new Set(days)].sort((a, b) => a - b);
      if (frequency === 'weekly') {
        rule.daysOfWeek = sorted;
      } else if (
        frequency === 'daily' &&
        sorted.length === 5 &&
        sorted.every((day, index) => day === index + 1)
      ) {
        rule.frequency = 'weekdays';
      } else if (sorted.length > 0) {
        return undefined;
      }
    }

    const until = pairs.get('UNTIL');
    if (until) {
      const datePart = /^\d{8}/.test(until)
        ? `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`
        : until.slice(0, 10);
      const parsed = deps.parseCsvDateValue(datePart);
      if (!parsed) {
        return undefined;
      }
      rule.endDate = parsed.date;
    }
    return rule;
  }

  const text = normalizeValueKey(trimmed);
  const exactText: Record<string, RecurrenceRule> = {
    daily: { frequency: 'daily', interval: 1 },
    'every day': { frequency: 'daily', interval: 1 },
    weekday: { frequency: 'weekdays', interval: 1 },
    weekdays: { frequency: 'weekdays', interval: 1 },
    'every weekday': { frequency: 'weekdays', interval: 1 },
    weekly: { frequency: 'weekly', interval: 1 },
    'every week': { frequency: 'weekly', interval: 1 },
    monthly: { frequency: 'monthly', interval: 1 },
    'every month': { frequency: 'monthly', interval: 1 },
    yearly: { frequency: 'yearly', interval: 1 },
    annually: { frequency: 'yearly', interval: 1 },
    'every year': { frequency: 'yearly', interval: 1 },
  };
  if (exactText[text]) {
    return exactText[text];
  }

  const everyN = /^every (\d+) (day|week|month|year)s?$/.exec(text);
  if (everyN) {
    const interval = Number(everyN[1]);
    if (interval < 1) {
      return undefined;
    }
    const frequencyByUnit: Record<string, RecurrenceFrequency> = {
      day: 'daily',
      week: 'weekly',
      month: 'monthly',
      year: 'yearly',
    };
    return { frequency: frequencyByUnit[everyN[2] ?? ''] ?? 'daily', interval };
  }

  const weekdayList = text
    .replace(/^every /, '')
    .split(',')
    .map((part) => part.trim());
  if (weekdayList.length > 0 && weekdayList.every((part) => TEXT_WEEKDAYS[part] !== undefined)) {
    return {
      frequency: 'weekly',
      interval: 1,
      daysOfWeek: [...new Set(weekdayList.map((part) => TEXT_WEEKDAYS[part] ?? 0))].sort(
        (a, b) => a - b,
      ),
    };
  }

  return undefined;
}

/** Binds {@link parseExternalRecurrenceWithDeps} to the entry-point deps. */
export function createParseExternalRecurrence(
  deps: Pick<CsvMapperDeps, 'parseYotaraRecurrence' | 'parseCsvDateValue'>,
) {
  return (raw: string): RecurrenceRule | undefined => parseExternalRecurrenceWithDeps(raw, deps);
}

// ---------------------------------------------------------------------------
// Header auto-mapping
// ---------------------------------------------------------------------------

const HEADER_SYNONYMS: Record<string, CsvImportTargetField> = {};

function defineHeaderSynonyms(target: CsvImportTargetField, keys: readonly string[]): void {
  for (const key of keys) {
    HEADER_SYNONYMS[key] = target;
  }
}

defineHeaderSynonyms('title', [
  'title',
  'titulo',
  'titre',
  'titel',
  'name',
  'taskname',
  'tasktitle',
  'nombre',
  'nom',
  'subject',
  'asunto',
  'itemname',
  'cardname',
  'heading',
]);
defineHeaderSynonyms('description', [
  'description',
  'descripcion',
  'beschreibung',
  'descricao',
  'detalles',
  'details',
  'notes',
  'note',
  'notas',
  'content',
  'contenido',
  'body',
  'taskdescription',
  'taskcontent',
]);
defineHeaderSynonyms('project', [
  'project',
  'proyecto',
  'projet',
  'projekt',
  'projeto',
  'projectname',
  'listname',
  'list',
]);
defineHeaderSynonyms('section', [
  'section',
  'seccion',
  'column',
  'columnname',
  'group',
  'grupo',
  'rubro',
]);
defineHeaderSynonyms('labels', [
  'labels',
  'label',
  'etiquetas',
  'etiqueta',
  'tags',
  'tag',
  'marcadores',
]);
defineHeaderSynonyms('status', ['status', 'estado', 'estatut', 'statut', 'estatus']);
defineHeaderSynonyms('priority', [
  'priority',
  'prioridad',
  'priorite',
  'prioritat',
  'prioridade',
  'prio',
]);
defineHeaderSynonyms('completed', [
  'completed',
  'completado',
  'completada',
  'complete',
  'abgeschlossen',
  'erledigt',
  'done',
]);
defineHeaderSynonyms('dueDate', [
  'duedate',
  'fechalimite',
  'fechadevencimiento',
  'fechadeentrega',
  'vencimiento',
  'deadline',
  'faelligkeitsdatum',
  'duedatetime',
  'due',
  'date',
  'fecha',
  'datum',
  'prazo',
]);
defineHeaderSynonyms('dueTime', ['duetime', 'hora', 'horario', 'time', 'heure']);
defineHeaderSynonyms('recurrence', [
  'recurrence',
  'recurrencia',
  'repeticion',
  'wiederholung',
  'recorrencia',
  'repeat',
  'repetir',
]);
defineHeaderSynonyms('id', ['id', 'taskid', 'cardid', 'itemid', 'identifier']);
defineHeaderSynonyms('parentTaskId', ['parenttaskid', 'parentid', 'parentissue', 'parenttask']);
defineHeaderSynonyms('archivedAt', ['archivedat', 'archived', 'archiviert']);
defineHeaderSynonyms('simpleMode', ['simplemode']);
defineHeaderSynonyms('order', ['order', 'orden', 'sort', 'sortorder', 'reihenfolge']);

function autoTargetForNormalizedHeader(normalized: string): CsvImportTargetField | undefined {
  const exact = HEADER_SYNONYMS[normalized];
  if (exact) {
    return exact;
  }
  if (normalized.includes('parent')) {
    return 'parentTaskId';
  }
  if (normalized.includes('due') && (normalized.includes('time') || normalized.includes('hora'))) {
    return 'dueTime';
  }
  if (normalized.includes('duedate') || normalized.includes('deadline')) {
    return 'dueDate';
  }
  if (normalized.includes('desc') || normalized.includes('note')) {
    return 'description';
  }
  if (normalized.includes('label') || normalized.includes('tag')) {
    return 'labels';
  }
  if (normalized.includes('prior')) {
    return 'priority';
  }
  if (normalized.includes('complet')) {
    return 'completed';
  }
  if (
    normalized.includes('status') ||
    normalized.includes('estado') ||
    normalized.includes('statut')
  ) {
    return 'status';
  }
  if (
    normalized.includes('project') ||
    normalized.includes('proyecto') ||
    normalized.includes('projekt')
  ) {
    return 'project';
  }
  if (normalized.includes('section') || normalized.includes('seccion')) {
    return 'section';
  }
  if (normalized.endsWith('title') || normalized === 'name') {
    return 'title';
  }
  if (
    normalized.includes('recurr') ||
    normalized.includes('repeat') ||
    normalized.includes('wiederhol')
  ) {
    return 'recurrence';
  }
  return undefined;
}

/** Best-effort column map for arbitrary headers; first claim on a target wins. */
export function autoMapCsvColumns(
  headers: readonly string[],
): Record<string, CsvImportTargetField> {
  const columnMap: Record<string, CsvImportTargetField> = {};
  const claimed = new Set<CsvImportTargetField>();
  for (const header of headers) {
    const target = autoTargetForNormalizedHeader(normalizeCsvHeaderKey(header));
    if (target && !claimed.has(target)) {
      claimed.add(target);
      columnMap[header] = target;
    }
  }
  return columnMap;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export interface CsvImportPresetRowContext {
  /** Current Todoist section name, or `null` before the first section row. */
  sectionName: string | null;
  /** Last task source id per INDENT depth (index = indent - 1). */
  indentStack: string[];
}

export interface CsvImportPresetRowOutcome {
  skip?: boolean;
  /** Aggregated warning reason recorded when the row is skipped. */
  reason?: string;
  overrides?: Partial<Record<CsvImportTargetField, string>>;
}

export interface CsvImportPreset {
  id: string;
  label: string;
  /** Normalized header keys that must all be present to detect this preset. */
  signature: readonly string[];
  /** Normalized header key -> target field. */
  columnMap: Readonly<Record<string, CsvImportTargetField>>;
  valueMap?: CsvImportValueMap;
  labelSeparator?: CsvImportMappingConfig['labelSeparator'];
  /** True when the row represents an all-day item whose UTC midnight timestamp must not timezone-shift. */
  isRowAllDay?: (normalizedRow: Readonly<Record<string, string>>) => boolean;
  transformRow?: (
    context: CsvImportPresetRowContext,
    normalizedRow: Readonly<Record<string, string>>,
    base: Readonly<Partial<Record<CsvImportTargetField, string>>>,
  ) => CsvImportPresetRowOutcome;
}

function escapeCanonicalLabelToken(token: string): string {
  return token.replace(/\\/g, '\\\\').replace(/;/g, '\\;');
}

function extractTodoistAtLabels(content: string): { title: string; labels: string[] } {
  const labels: string[] = [];
  const title = content
    .replace(/(?:^|\s)@([^\s@]+)/g, (_match, label: string) => {
      labels.push(label);
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { title, labels };
}

const TODOIST_PRESET: CsvImportPreset = {
  id: 'todoist',
  label: 'Todoist',
  signature: ['type', 'content', 'indent', 'priority'],
  columnMap: {
    content: 'title',
    description: 'description',
    priority: 'priority',
    date: 'dueDate',
  },
  valueMap: {
    // Todoist priorities are inverted: 1 is highest, 4 is the default.
    priority: { '1': 'high', '2': 'medium', '3': 'low', '4': 'low' },
  },
  transformRow: (context, raw, base) => {
    const type = normalizeValueKey(raw['type'] ?? '');
    const content = raw['content'] ?? base.title ?? '';

    if (type === 'section') {
      context.sectionName = content.trim() || null;
      context.indentStack = [];
      return { skip: true };
    }
    if (type === 'note') {
      return { skip: true, reason: 'Todoist note row skipped.' };
    }
    if (type && type !== 'task') {
      return { skip: true, reason: `Unknown Todoist row type "${type}" skipped.` };
    }

    const overrides: Partial<Record<CsvImportTargetField, string>> = {};

    const indentParsed = Number.parseInt(raw['indent'] ?? '', 10);
    const indent = Number.isInteger(indentParsed) && indentParsed >= 1 ? indentParsed : 1;
    if (indent >= 2) {
      let parent: string | undefined;
      for (let depth = indent - 2; depth >= 0; depth -= 1) {
        if (context.indentStack[depth]) {
          parent = context.indentStack[depth];
          break;
        }
      }
      if (parent) {
        overrides.parentTaskId = parent;
      }
    }
    if (base.id) {
      context.indentStack[indent - 1] = base.id;
      context.indentStack.length = indent;
    }

    const titleSource = base.title ?? content;
    const { title, labels } = extractTodoistAtLabels(titleSource);
    if (labels.length > 0) {
      overrides.title = title;
      const existing = splitEscapedSemicolonLabels(base.labels ?? '')
        .map((token) => token.trim())
        .filter(Boolean);
      const mergedLabels: string[] = [];
      const seenLabelKeys = new Set<string>();
      for (const token of [...existing, ...labels]) {
        const key = normalizeValueKey(token);
        if (seenLabelKeys.has(key)) continue;
        seenLabelKeys.add(key);
        mergedLabels.push(token);
      }
      overrides.labels = mergedLabels.map(escapeCanonicalLabelToken).join('; ');
    }

    if (!base.section?.trim() && context.sectionName) {
      overrides.section = context.sectionName;
    }

    return { overrides };
  },
};

const TICKTICK_PRESET: CsvImportPreset = {
  id: 'ticktick',
  label: 'TickTick',
  signature: ['taskid', 'listname', 'title', 'status'],
  columnMap: {
    listname: 'project',
    title: 'title',
    tags: 'labels',
    content: 'description',
    duedate: 'dueDate',
    repeat: 'recurrence',
    priority: 'priority',
    status: 'status',
    order: 'order',
    columnname: 'section',
    taskid: 'id',
    parentid: 'parentTaskId',
  },
  valueMap: {
    // TickTick priorities run 0 (none) / 1 (low) / 3 (medium) / 5 (high);
    // statuses are 0 (open) / 2 (completed) / -1 (archived).
    priority: { '0': 'low', '1': 'low', '3': 'medium', '5': 'high' },
    status: { '0': 'inbox', '2': 'done', '-1': 'archived' },
  },
  labelSeparator: ',',
  isRowAllDay: (raw) => {
    const flag = normalizeValueKey(raw['isallday'] ?? '');
    return flag === 'true' || flag === 'yes' || flag === '1';
  },
};

export const CSV_IMPORT_PRESETS: readonly CsvImportPreset[] = [TODOIST_PRESET, TICKTICK_PRESET];

export function getCsvImportPreset(id: string): CsvImportPreset | undefined {
  return CSV_IMPORT_PRESETS.find((preset) => preset.id === id);
}

/** Detects a known source app from its signature headers, if any. */
export function detectCsvImportPreset(headers: readonly string[]): CsvImportPreset | undefined {
  const normalized = new Set(headers.map((header) => normalizeCsvHeaderKey(header)));
  return CSV_IMPORT_PRESETS.find((preset) =>
    preset.signature.every((required) => normalized.has(required)),
  );
}

/** Builds the initial mapping config for a preset against a file's actual headers. */
export function buildPresetCsvMapping(
  preset: CsvImportPreset,
  headers: readonly string[],
): CsvImportMappingConfig {
  const columnMap: Record<string, CsvImportTargetField> = {};
  for (const header of headers) {
    const target = preset.columnMap[normalizeCsvHeaderKey(header)];
    if (target && !Object.hasOwn(columnMap, header)) {
      columnMap[header] = target;
    }
  }
  const valueMap: CsvImportValueMap = {};
  if (preset.valueMap) {
    for (const [field, entries] of Object.entries(preset.valueMap) as [
      CsvValueField,
      Readonly<Record<string, string>>,
    ][]) {
      valueMap[field] = { ...entries };
    }
  }
  return {
    columnMap,
    valueMap,
    presetId: preset.id,
    ...(preset.labelSeparator ? { labelSeparator: preset.labelSeparator } : {}),
  };
}

// ---------------------------------------------------------------------------
// Compilation to the canonical ParsedYotaraCsvImport shape
// ---------------------------------------------------------------------------

export interface CompileExternalCsvOptions {
  timeZone?: string;
  nowIso?: string;
}

function splitEscapedSemicolonLabels(cell: string): string[] {
  const tokens: string[] = [];
  let current = '';
  for (let i = 0; i < cell.length; i += 1) {
    const ch = cell.charAt(i);
    if (ch === '\\' && i + 1 < cell.length) {
      const next = cell.charAt(i + 1);
      if (next === ';' || next === '\\') {
        current += next;
        i += 1;
        continue;
      }
    }
    if (ch === ';') {
      tokens.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  tokens.push(current);
  return tokens;
}

const EMPTY_LABEL_SENTINELS = new Set(['n/a', 'na', 'null', 'nil', 'none', '-', '—']);

function splitExternalLabels(
  cell: string,
  separator: CsvImportMappingConfig['labelSeparator'],
): string[] {
  const trimmed = cleanCsvToken(cell);
  if (!trimmed) {
    return [];
  }
  let parts: string[] | undefined;
  let source = trimmed;
  if (source.startsWith('[') && source.endsWith(']')) {
    try {
      const parsed: unknown = JSON.parse(source);
      if (
        Array.isArray(parsed) &&
        parsed.every((item): item is string => typeof item === 'string')
      ) {
        parts = parsed;
      }
    } catch {
      // Unquoted bracketed arrays such as ClickUp's `[release, ops]`
    }
    if (!parts) {
      source = source.slice(1, -1).trim();
      if (!source) {
        return [];
      }
    }
  }
  if (!parts) {
    if (separator && separator !== 'auto') {
      parts = separator === ';' ? splitEscapedSemicolonLabels(source) : source.split(separator);
    } else if (source.includes(';')) {
      parts = splitEscapedSemicolonLabels(source);
    } else if (source.includes('|')) {
      parts = source.split('|');
    } else if (source.includes(',')) {
      parts = source.split(',');
    } else {
      parts = [source];
    }
  }
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const part of parts) {
    const token = cleanCsvToken(part).replace(/^[@#]/, '');
    if (!token || EMPTY_LABEL_SENTINELS.has(token.toLowerCase())) {
      continue;
    }
    const key = normalizeValueKey(token);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    labels.push(token);
  }
  return labels;
}

function parseDueTimeCell(cell: string): string | undefined {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/.exec(cell.trim());
  if (!match) {
    return undefined;
  }
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;
  const ampm = match[4]?.toLowerCase();
  if (ampm) {
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    hour = ampm === 'pm' ? (hour === 12 ? 12 : hour + 12) : hour === 12 ? 0 : hour;
  } else if (hour > 23) {
    return undefined;
  }
  if (minute > 59 || second > 59) {
    return undefined;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function sourceRowFromRecord(
  rowNumber: number,
  record: Partial<Record<CsvImportTargetField, string>>,
): CsvImportSourceRow {
  const fields: Record<string, string> = {};
  for (const [target, value] of Object.entries(record) as [
    CsvImportTargetField,
    string | undefined,
  ][]) {
    if (value !== undefined) {
      fields[CANONICAL_FIELD_BY_TARGET[target]] = value;
    }
  }
  return { rowNumber, get: (field: string) => fields[field] ?? '' };
}

const VALUE_FIELD_LABELS: Record<CsvValueField, string> = {
  status: 'Status',
  priority: 'Priority',
  completed: 'Completed',
};

/**
 * Builds the external-CSV compiler: a parsed table plus a mapping config
 * in, the exact `ParsedYotaraCsvImport` the native parser produces out —
 * so the existing browser-only flow and `POST /tasks/import` are reused
 * unchanged, including cleaning, synthesis, hierarchy flattening, and
 * caps. Dates must be pre-parsed here (see `CsvImportSourceRow`).
 */
export function createCompileExternalCsvImport(deps: CsvMapperDeps) {
  const normalizeCsvImportRows = deps.normalizeCsvImportRows;

  return function compileExternalCsvImport(
    table: CsvImportTable,
    config: CsvImportMappingConfig,
    options: CompileExternalCsvOptions = {},
  ): ParsedYotaraCsvImport {
    const headers = table.headers.map((header) => String(header ?? '').trim());
    if (headers.length === 0) {
      throw new deps.YotaraCsvImportError('CSV file has no header row.');
    }

    const warnings = new deps.ImportWarningAggregator();
    const headerIndex = new Map<string, number>();
    headers.forEach((header, index) => {
      if (header && !headerIndex.has(header)) {
        headerIndex.set(header, index);
      }
    });

    const sourceByTarget = new Map<CsvImportTargetField, string>();
    for (const [sourceHeader, target] of Object.entries(config.columnMap)) {
      if (!headerIndex.has(sourceHeader)) {
        warnings.addUnrowed(`Mapped column "${sourceHeader}" was not found in the file; ignored.`);
        continue;
      }
      if (sourceByTarget.has(target)) {
        warnings.addUnrowed(
          `Column "${sourceHeader}" also maps to ${target}; only the first mapping is used.`,
        );
        continue;
      }
      sourceByTarget.set(target, sourceHeader);
    }

    if (!sourceByTarget.has('title')) {
      throw new deps.YotaraCsvImportError('Map a column to Title before importing.');
    }

    const cellAt = (row: readonly string[], sourceHeader: string | undefined): string => {
      if (sourceHeader === undefined) {
        return '';
      }
      const index = headerIndex.get(sourceHeader);
      return index === undefined ? '' : (row[index] ?? '');
    };

    // Resolve the date order once for the whole file: explicit choice wins,
    // otherwise infer from unambiguous values, else the parser's fallback.
    const dueDateSource = sourceByTarget.get('dueDate');
    const dateOrder: CsvDateOrder | 'auto' =
      config.dateOrder && config.dateOrder !== 'auto'
        ? config.dateOrder
        : (deps.inferCsvDateOrder(
            dueDateSource ? table.rows.map((row) => cellAt(row, dueDateSource)) : [],
          ) ?? 'auto');

    const preset = config.presetId ? getCsvImportPreset(config.presetId) : undefined;
    const presetContext: CsvImportPresetRowContext = { sectionName: null, indentStack: [] };

    interface PendingTask {
      rowNumber: number;
      record: Partial<Record<CsvImportTargetField, string>>;
    }
    const pendingTasks: PendingTask[] = [];

    table.rows.forEach((row, rowIndex) => {
      const rowNumber = rowIndex + 2;
      const record: Partial<Record<CsvImportTargetField, string>> = {};

      for (const [target, sourceHeader] of sourceByTarget) {
        const cell = cellAt(row, sourceHeader);
        switch (target) {
          case 'status':
          case 'priority':
          case 'completed': {
            const cleanedCell = cleanCsvToken(cell);
            if (!cleanedCell) {
              break;
            }
            const resolved = resolveCsvMappedValue(target, cleanedCell, config.valueMap);
            if (resolved === undefined) {
              warnings.add(
                rowNumber,
                `invalid ${VALUE_FIELD_LABELS[target]} "${cleanedCell}" ignored.`,
              );
            } else if (resolved !== '') {
              record[target] = resolved;
            }
            break;
          }
          case 'dueDate':
          case 'dueTime':
            // Handled together below, once both cells are known.
            break;
          case 'labels': {
            const labels = splitExternalLabels(cell, config.labelSeparator);
            if (labels.length > 0) {
              record.labels = labels.map(escapeCanonicalLabelToken).join('; ');
            }
            break;
          }
          case 'recurrence': {
            if (!cell.trim()) {
              break;
            }
            const rule = parseExternalRecurrenceWithDeps(cell, deps);
            if (rule) {
              record.recurrence = deps.formatYotaraRecurrence(rule);
            } else {
              warnings.add(rowNumber, `unsupported Recurrence "${cell.trim()}" cleared.`);
            }
            break;
          }
          default:
            record[target] = cell;
            break;
        }
      }

      let normalizedRow: Record<string, string> | undefined;
      if (preset) {
        normalizedRow = {};
        headers.forEach((header, index) => {
          const key = normalizeCsvHeaderKey(header);
          if (key && normalizedRow && !Object.hasOwn(normalizedRow, key)) {
            normalizedRow[key] = row[index] ?? '';
          }
        });
      }
      const isAllDayRow = normalizedRow ? (preset?.isRowAllDay?.(normalizedRow) ?? false) : false;

      // Due date/time are resolved together so a timestamp's time part can
      // fill `due time` when the file has no separate time column. All-day
      // preset rows (e.g. TickTick `Is All Day = true`) keep their calendar
      // date without shifting UTC midnight across timezones or emitting dueTime.
      let parsedTime: string | undefined;
      const dueDateCell = cleanCsvToken(cellAt(row, dueDateSource));
      if (dueDateCell) {
        const dateInput = isAllDayRow
          ? dueDateCell.replace(
              /[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[AaPp][Mm])?(?:\s*(?:[Zz]|[+-]\d{2}:?\d{2}))?$/,
              '',
            )
          : dueDateCell;
        const parsed = deps.parseCsvDateValue(dateInput, {
          dateOrder,
          ...(isAllDayRow ? {} : { timeZone: options.timeZone }),
        });
        if (parsed) {
          record.dueDate = parsed.date;
          parsedTime = isAllDayRow ? undefined : parsed.time;
        } else {
          warnings.add(rowNumber, `invalid Due Date "${dueDateCell}" dropped.`);
        }
      }
      const dueTimeCell = cleanCsvToken(cellAt(row, sourceByTarget.get('dueTime')));
      if (dueTimeCell && !isAllDayRow) {
        const parsedTimeOfDay = parseDueTimeCell(dueTimeCell);
        if (parsedTimeOfDay && record.dueDate) {
          record.dueTime = parsedTimeOfDay;
        } else if (parsedTimeOfDay) {
          warnings.add(rowNumber, `Due Time "${dueTimeCell}" dropped without a valid Due Date.`);
        } else {
          warnings.add(rowNumber, `invalid Due Time "${dueTimeCell}" dropped.`);
        }
      }
      if (!record.dueTime && record.dueDate && parsedTime && !isAllDayRow) {
        record.dueTime = parsedTime;
      }

      if (!record.project?.trim() && config.defaultProject?.trim()) {
        record.project = config.defaultProject.trim();
      }

      if (!record.id?.trim()) {
        record.id = `external-task-${rowNumber}`;
      } else {
        record.id = record.id.trim();
      }

      if (preset?.transformRow && normalizedRow) {
        const outcome = preset.transformRow(presetContext, normalizedRow, record);
        if (outcome.skip) {
          if (outcome.reason) {
            warnings.add(rowNumber, outcome.reason);
          }
          return;
        }
        if (outcome.overrides) {
          for (const [target, value] of Object.entries(outcome.overrides) as [
            CsvImportTargetField,
            string | undefined,
          ][]) {
            if (value !== undefined) {
              record[target] = value;
            }
          }
        }
      }

      pendingTasks.push({ rowNumber, record });
    });

    // Parent references may be IDs or (Asana-style) parent titles. Resolve
    // titles here so the normalizer — and the server's strict hierarchy
    // check — only ever see valid source ids.
    const knownIds = new Set(pendingTasks.map((task) => task.record.id));
    const byTitle = new Map<string, PendingTask[]>();
    for (const task of pendingTasks) {
      const titleKey = normalizeValueKey(task.record.title ?? '');
      if (!titleKey) {
        continue;
      }
      byTitle.set(titleKey, [...(byTitle.get(titleKey) ?? []), task]);
    }
    const EMPTY_PARENT_REF_SENTINELS = new Set(['null', 'nil', 'none']);
    for (const task of pendingTasks) {
      const parentRef = task.record.parentTaskId?.trim();
      if (!parentRef || knownIds.has(parentRef)) {
        continue;
      }
      const matches = (byTitle.get(normalizeValueKey(parentRef)) ?? []).filter(
        (candidate) => candidate !== task,
      );
      if (matches.length === 1) {
        task.record.parentTaskId = matches[0]?.record.id;
      } else if (matches.length > 1) {
        warnings.add(
          task.rowNumber,
          `parent task "${parentRef}" is ambiguous (multiple tasks share that title); promoted to top-level task.`,
        );
        delete task.record.parentTaskId;
      } else if (EMPTY_PARENT_REF_SENTINELS.has(parentRef.toLowerCase())) {
        delete task.record.parentTaskId;
      } else {
        warnings.add(
          task.rowNumber,
          `parent task "${parentRef}" not found; promoted to top-level task.`,
        );
        delete task.record.parentTaskId;
      }
    }

    const groups: CsvImportRowGroups = {
      projects: [],
      sections: [],
      labels: [],
      tasks: pendingTasks.map((task) => sourceRowFromRecord(task.rowNumber, task.record)),
    };
    // External CSVs have no separate project/section/label definition rows, so
    // discovering them on task rows is expected rather than a warning.
    const parsed = normalizeCsvImportRows(groups, {
      nowIso: options.nowIso,
      warnOnSynthesizedEntities: false,
    });
    return { ...parsed, warnings: [...warnings.toArray(), ...parsed.warnings] };
  };
}
