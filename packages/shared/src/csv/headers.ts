import type { CsvImportTargetField } from './types.js';

const REQUIRED_NATIVE_HEADERS = ['type', 'id', 'title', 'status', 'priority', 'completed'];
const NATIVE_ROW_TYPES = new Set(['project', 'section', 'label', 'task']);
const NATIVE_TASK_STATUSES = new Set(['inbox', 'today', 'upcoming', 'done', 'archived']);
const NATIVE_TASK_PRIORITIES = new Set(['low', 'medium', 'high']);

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

export interface CsvHeaderHelperDeps {
  cleanCsvToken: (value: string) => string;
  normalizeCsvHeaderKey: (header: string) => string;
  normalizeNativeHeaderKey: (header: string) => string;
}

export function createCsvHeaderHelpers(deps: CsvHeaderHelperDeps) {
  /**
   * Returns unique, non-empty display headers matching column positions so
   * duplicate or unnamed spreadsheet columns can each be mapped cleanly
   * without overwriting one another.
   */
  function disambiguateCsvHeaders(rawHeaders: readonly string[]): string[] {
    const used = new Set<string>();
    return rawHeaders.map((raw, index) => {
      const trimmed = deps.cleanCsvToken(String(raw ?? ''));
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

  /** Best-effort column map for arbitrary headers; first claim on a target wins. */
  function autoMapCsvColumns(headers: readonly string[]): Record<string, CsvImportTargetField> {
    const columnMap: Record<string, CsvImportTargetField> = {};
    const claimed = new Set<CsvImportTargetField>();
    for (const header of headers) {
      const target = autoTargetForNormalizedHeader(deps.normalizeCsvHeaderKey(header));
      if (target && !claimed.has(target)) {
        claimed.add(target);
        columnMap[header] = target;
      }
    }
    return columnMap;
  }

  /**
   * True when the file looks like Yotara's native export set (fast path, no
   * mapper). When data rows are provided, also verifies `Type` and task
   * `Status`/`Priority` values use Yotara's vocabulary so external CSVs
   * sharing these six common column names route to the mapper UI instead.
   */
  function isNativeYotaraCsvHeaders(
    headers: readonly string[],
    rows?: readonly (readonly string[])[],
  ): boolean {
    const indexByHeader = new Map<string, number>();
    headers.forEach((header, index) => {
      const key = deps.normalizeNativeHeaderKey(header);
      if (key && !indexByHeader.has(key)) {
        indexByHeader.set(key, index);
      }
    });
    const typeIdx = indexByHeader.get('type');
    const statusIdx = indexByHeader.get('status');
    const priorityIdx = indexByHeader.get('priority');
    if (
      !REQUIRED_NATIVE_HEADERS.every((required) => indexByHeader.has(required)) ||
      typeIdx === undefined ||
      statusIdx === undefined ||
      priorityIdx === undefined
    ) {
      return false;
    }
    if (!rows || rows.length === 0) {
      return true;
    }

    let sawNonEmptyRow = false;
    let sawValidType = false;
    for (const row of rows) {
      if (row.some((cell) => deps.cleanCsvToken(cell) !== '')) {
        sawNonEmptyRow = true;
      }
      const typeVal = deps.cleanCsvToken(row[typeIdx] ?? '').toLowerCase();
      if (typeVal) {
        if (!NATIVE_ROW_TYPES.has(typeVal)) {
          return false;
        }
        sawValidType = true;
      }
      if (!typeVal || typeVal === 'task') {
        const statusVal = deps.cleanCsvToken(row[statusIdx] ?? '').toLowerCase();
        if (statusVal && !NATIVE_TASK_STATUSES.has(statusVal)) {
          return false;
        }
        const priorityVal = deps.cleanCsvToken(row[priorityIdx] ?? '').toLowerCase();
        if (priorityVal && !NATIVE_TASK_PRIORITIES.has(priorityVal)) {
          return false;
        }
      }
    }

    return !sawNonEmptyRow || sawValidType;
  }

  return {
    disambiguateCsvHeaders,
    autoMapCsvColumns,
    isNativeYotaraCsvHeaders,
  };
}
