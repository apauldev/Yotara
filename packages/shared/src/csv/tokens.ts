const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const FORMULA_PREFIX_PATTERN = /^'*[=+\-@\t\r]/;
const FORMULA_ESCAPE_PATTERN = /^'+[=+\-@\t\r]/;
const PLAIN_SIGNED_NUMBER_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;

// Strip zero-width spaces and BOMs from tokens; preserve ZWNJ/ZWJ, which
// are meaningful in emoji sequences and scripts such as Persian.
const INVISIBLE_CSV_CHAR_PATTERN = /[\u200B\uFEFF]/g;

// Strip C0/DEL control chars (keeping \t, \n, \r), zero-width spaces, and BOMs.
// ZWNJ/ZWJ (\u200C/\u200D) are deliberately preserved in free text.
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\uFEFF]/g;

/**
 * Neutralizes spreadsheet formula injection (SEC-9) while doubling any leading
 * apostrophe before a formula trigger so literal `'=note` values round-trip cleanly.
 */
export function escapeSec9Formula(value: string): string {
  return FORMULA_PREFIX_PATTERN.test(value) && !PLAIN_SIGNED_NUMBER_PATTERN.test(value)
    ? `'${value}`
    : value;
}

/** Formats a single CSV cell with SEC-9 formula escaping and RFC-4180 quoting. */
export function escapeCsvCell(value: string): string {
  const safeValue = escapeSec9Formula(value);
  if (
    safeValue.includes(',') ||
    safeValue.includes('"') ||
    safeValue.includes('\n') ||
    safeValue.includes('\r')
  ) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

/** Reverses a single SEC-9 leading-apostrophe escape added by `escapeSec9Formula`. */
export function unescapeSec9Formula(value: string): string {
  return FORMULA_ESCAPE_PATTERN.test(value) ? value.slice(1) : value;
}

/** Strips invisible BOM/ZWSP characters and normalizes NBSPs in a single token. */
export function cleanCsvToken(value: string): string {
  return value
    .replace(INVISIBLE_CSV_CHAR_PATTERN, '')
    .replace(/\u00A0+/g, ' ')
    .trim();
}

/** Cleans a single-line CSV cell (un-escaping SEC-9, stripping control chars, collapsing whitespace). */
export function cleanSingleLine(value: string): string {
  return unescapeSec9Formula(value.replace(CONTROL_CHAR_PATTERN, ''))
    .replace(/[\r\n\t\u00A0]+/g, ' ')
    .trim();
}

/** Cleans a multi-line CSV cell while preserving leading/trailing whitespace on non-blank lines. */
export function cleanMultiline(value: string): string | undefined {
  const cleaned = unescapeSec9Formula(value.replace(CONTROL_CHAR_PATTERN, ''));
  return cleaned.trim().length > 0 ? cleaned : undefined;
}

/** Escapes `\` and `;` inside one canonical semicolon-separated label token. */
export function escapeSemicolonToken(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;');
}

/**
 * Splits a semicolon-delimited string with `\;` / `\\` escapes. When
 * `trimAndFilter` is true, each token is trimmed and empty tokens are dropped.
 */
export function splitEscapedSemicolonTokens(
  raw: string,
  options: { trimAndFilter?: boolean } = {},
): string[] {
  const tokens: string[] = [];
  let current = '';

  const pushToken = () => {
    if (options.trimAndFilter) {
      const trimmed = current.trim();
      if (trimmed) {
        tokens.push(trimmed);
      }
    } else {
      tokens.push(current);
    }
    current = '';
  };

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charAt(i);
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw.charAt(i + 1);
      if (next === ';' || next === '\\') {
        current += next;
        i += 1;
        continue;
      }
    }
    if (ch === ';') {
      pushToken();
      continue;
    }
    current += ch;
  }

  pushToken();
  return tokens;
}

/** Header matching key for external CSVs: lowercase, accent-stripped, punctuation removed. */
export function normalizeCsvHeaderKey(header: string): string {
  return cleanCsvToken(header)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** Header matching key for native Yotara CSV checks: lowercase with collapsed spaces. */
export function normalizeNativeHeaderKey(header: string): string {
  return cleanCsvToken(header).toLowerCase().replace(/\s+/g, ' ');
}

/** Value matching key: lowercase, accent-stripped, separators collapsed. */
export function normalizeValueKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function parseBooleanCell(raw: string): boolean | undefined {
  const normalized = raw.replace(CONTROL_CHAR_PATTERN, '').trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'yes' || normalized === 'true' || normalized === '1') return true;
  if (normalized === 'no' || normalized === 'false' || normalized === '0') return false;
  return undefined;
}

export function parseIntegerCell(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeIsoTimestampCell(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

export function normalizeColorHex(raw: string): string | undefined {
  const trimmed = raw.trim().toLowerCase();
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return undefined;
  }
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return trimmed;
}
