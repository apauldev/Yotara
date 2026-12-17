import type { CsvDelimiter, ParseCsvTableOptions } from './types.js';

const DEFAULT_MAX_CSV_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_CSV_ROWS = 20_000;
const DEFAULT_MAX_CSV_COLUMNS = 100;
const DEFAULT_MAX_CSV_CELL_CHARS = 100_000;

const CSV_DELIMITER_CANDIDATES: readonly CsvDelimiter[] = [',', ';', '\t'];
const EXCEL_SEP_DIRECTIVE_PATTERN = /^sep=([,;\t])(?:\r\n|\r|\n|$)/i;

function isCsvDelimiter(value: string): value is CsvDelimiter {
  return value === ',' || value === ';' || value === '\t';
}

/**
 * Decodes CSV bytes with BOM-aware UTF-16 LE/BE detection first, then
 * strict UTF-8 with windows-1252 fallback (common for European Excel
 * exports saved with a `;` delimiter). Enforces the maximum file byte cap.
 */
export function decodeCsvBytes(bytes: Uint8Array, maxBytes = DEFAULT_MAX_CSV_BYTES): string {
  if (bytes.byteLength > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`CSV file exceeds the ${maxMb} MB file size limit.`);
  }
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

export function stripExcelSepDirective(rawText: string): {
  text: string;
  sepDelimiter?: CsvDelimiter;
} {
  const withoutBom = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  const match = EXCEL_SEP_DIRECTIVE_PATTERN.exec(withoutBom);
  if (!match) {
    return { text: withoutBom };
  }
  const candidate = match[1] ?? '';
  return {
    text: withoutBom.slice(match[0].length),
    sepDelimiter: isCsvDelimiter(candidate) ? candidate : undefined,
  };
}

/** True when the document opens with an Excel `sep=<char>` directive line. */
export function hasExcelSepDirective(rawText: string): boolean {
  return stripExcelSepDirective(rawText).sepDelimiter !== undefined;
}

/**
 * Sniffs the column delimiter (` , ` ; ` or tab) from the first few logical
 * rows of a CSV document, ignoring delimiter characters inside quotes.
 * Honors an Excel `sep=<char>` directive on line 1 when present.
 * The candidate appearing in the most sampled rows wins; ties break on
 * total occurrences, then on candidate order (comma first). Files with no
 * delimiter at all (single column) fall back to comma.
 */
export function detectCsvDelimiter(rawText: string): CsvDelimiter {
  const { text, sepDelimiter } = stripExcelSepDirective(rawText);
  if (sepDelimiter) {
    return sepDelimiter;
  }
  const maxSampleChars = 4096;
  const maxSampleRows = 5;

  const rowCounts: Array<Record<CsvDelimiter, number>> = [];
  let current: Record<CsvDelimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  let atFieldStart = true;

  const finishRow = () => {
    rowCounts.push(current);
    current = { ',': 0, ';': 0, '\t': 0 };
    atFieldStart = true;
  };

  const sampleLength = Math.min(text.length, maxSampleChars);
  for (let i = 0; i < sampleLength && rowCounts.length < maxSampleRows; i += 1) {
    const ch = text[i] ?? '';

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }

    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      continue;
    }

    if (isCsvDelimiter(ch)) {
      current[ch] += 1;
      atFieldStart = true;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      finishRow();
      continue;
    }

    atFieldStart = false;
  }

  if (
    rowCounts.length < maxSampleRows &&
    (current[','] > 0 || current[';'] > 0 || current['\t'] > 0)
  ) {
    finishRow();
  }

  let best: CsvDelimiter = ',';
  let bestCoverage = 0;
  let bestTotal = 0;
  for (const candidate of CSV_DELIMITER_CANDIDATES) {
    let coverage = 0;
    let total = 0;
    for (const counts of rowCounts) {
      total += counts[candidate];
      if (counts[candidate] > 0) {
        coverage += 1;
      }
    }
    if (coverage > bestCoverage || (coverage === bestCoverage && total > bestTotal)) {
      best = candidate;
      bestCoverage = coverage;
      bestTotal = total;
    }
  }

  return best;
}

/**
 * Checks whether a decoded CSV string exceeds `maxBytes` in UTF-8 without
 * encoding short inputs unnecessarily.
 */
function exceedsMaxCsvBytes(rawText: string, maxBytes: number): boolean {
  if (rawText.length > maxBytes) {
    return true;
  }
  if (rawText.length * 3 <= maxBytes) {
    return false;
  }
  return new TextEncoder().encode(rawText).byteLength > maxBytes;
}

export interface CsvTableDeps {
  YotaraCsvImportError: new (message: string) => Error;
  maxFileBytes?: number;
  maxRows?: number;
  maxColumns?: number;
  maxCellChars?: number;
}

/**
 * Builds the RFC-4180 CSV parser enforcing input byte size, row count,
 * column count, and per-cell length bounds.
 */
export function createParseCsvTable(deps: CsvTableDeps) {
  const maxFileBytes = deps.maxFileBytes ?? DEFAULT_MAX_CSV_BYTES;
  const defaultMaxRows = deps.maxRows ?? DEFAULT_MAX_CSV_ROWS;
  const maxColumns = deps.maxColumns ?? DEFAULT_MAX_CSV_COLUMNS;
  const maxCellChars = deps.maxCellChars ?? DEFAULT_MAX_CSV_CELL_CHARS;

  return function parseCsvTable(rawText: string, options: ParseCsvTableOptions = {}): string[][] {
    if (exceedsMaxCsvBytes(rawText, maxFileBytes)) {
      const maxMb = Math.round(maxFileBytes / (1024 * 1024));
      throw new deps.YotaraCsvImportError(`CSV input exceeds the ${maxMb} MB file size limit.`);
    }
    if (rawText.includes('\0')) {
      throw new deps.YotaraCsvImportError('File contains binary data and cannot be parsed as CSV.');
    }

    const maxRows = options.maxRows ?? defaultMaxRows;

    // An Excel `sep=` directive declares the delimiter when the caller did
    // not pass an explicit one; an explicit option always wins.
    const { text, sepDelimiter } = stripExcelSepDirective(rawText);
    const delimiter = options.delimiter ?? sepDelimiter ?? ',';
    if (delimiter !== ',' && delimiter !== ';' && delimiter !== '\t') {
      throw new deps.YotaraCsvImportError('Invalid CSV delimiter; expected ",", ";", or tab.');
    }
    if (text.trim().length === 0) {
      return [];
    }

    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;

    const pushCell = () => {
      if (row.length + 1 > maxColumns) {
        throw new deps.YotaraCsvImportError(`CSV file exceeds the ${maxColumns}-column limit.`);
      }
      row.push(cell);
      cell = '';
    };

    const pushRow = () => {
      if (row.length === 1 && row[0] === '') {
        row = [];
        return;
      }
      if (rows.length + 1 > maxRows) {
        throw new deps.YotaraCsvImportError(
          `CSV file exceeds the ${maxRows.toLocaleString('en-US')}-row limit. Please split the CSV into smaller batches.`,
        );
      }
      rows.push(row);
      row = [];
    };

    const appendChar = (ch: string) => {
      if (cell.length + ch.length > maxCellChars) {
        throw new deps.YotaraCsvImportError(
          `Cell exceeds the ${maxCellChars.toLocaleString('en-US')}-character limit at row ${rows.length + 1}, column ${row.length + 1}.`,
        );
      }
      cell += ch;
    };

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i] ?? '';

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            appendChar('"');
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          appendChar(ch);
        }
        continue;
      }

      if (ch === '"') {
        if (cell.length === 0) {
          inQuotes = true;
        } else {
          appendChar(ch);
        }
        continue;
      }

      if (ch === delimiter) {
        pushCell();
        continue;
      }

      if (ch === '\r') {
        if (text[i + 1] === '\n') {
          i += 1;
        }
        pushCell();
        pushRow();
        continue;
      }

      if (ch === '\n') {
        pushCell();
        pushRow();
        continue;
      }

      appendChar(ch);
    }

    if (inQuotes) {
      throw new deps.YotaraCsvImportError(
        `Malformed CSV: unclosed quoted field starting before row ${rows.length + 1}.`,
      );
    }

    if (cell.length > 0 || row.length > 0) {
      pushCell();
      pushRow();
    }

    return rows;
  };
}
