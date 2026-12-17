import type { CsvDateOrder, ParseCsvDateOptions, ParsedCsvDateValue } from './types.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REGIONAL_DATE_PREFIX_PATTERN = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})(?![-./]\d)/;

const ENGLISH_MONTHS: Readonly<Record<string, number>> = {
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

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function to24Hour(hour: number, ampm: string | undefined): number | undefined {
  if (ampm) {
    const marker = ampm.toLowerCase();
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    if (marker === 'pm') {
      return hour === 12 ? 12 : hour + 12;
    }
    return hour === 12 ? 0 : hour;
  }
  return hour <= 23 ? hour : undefined;
}

interface ParsedTimeParts {
  hour: number;
  minute: number;
  second: number;
}

function parseTimeParts(
  hourRaw: string | undefined,
  minuteRaw: string,
  secondRaw: string | undefined,
  ampm: string | undefined,
): ParsedTimeParts | undefined {
  const hour24 = to24Hour(Number(hourRaw ?? '0'), ampm);
  const minute = Number(minuteRaw);
  const second = secondRaw ? Number(secondRaw) : 0;
  if (hour24 === undefined || minute > 59 || second > 59) {
    return undefined;
  }
  return { hour: hour24, minute, second };
}

function formatTimeParts(parts: ParsedTimeParts): string {
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * Parses a standalone wall-clock time string (`09:30`, `9:30 AM`, `14:05:30`)
 * into canonical `HH:MM` 24-hour notation.
 */
export function parseCsvTimeCell(raw: string): string | undefined {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  const parts = parseTimeParts(match[1], match[2] ?? '', match[3], match[4]);
  return parts ? formatTimeParts(parts) : undefined;
}

/**
 * Converts an instant to a calendar date + wall-clock time in `timeZone`
 * (runtime zone when omitted). Returns `undefined` for an invalid zone.
 */
function instantToParsedDate(instantMs: number, timeZone?: string): ParsedCsvDateValue | undefined {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      ...(timeZone ? { timeZone } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(instantMs));
  } catch {
    return undefined;
  }

  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get('year');
  const month = values.get('month');
  const day = values.get('day');
  const minute = values.get('minute');
  let hour = values.get('hour');
  if (!year || !month || !day || !hour || !minute) {
    return undefined;
  }
  // Some engines report midnight as hour 24 with hour12: false.
  if (hour === '24') {
    hour = '00';
  }
  const date = `${year}-${month}-${day}`;
  return isValidCalendarDate(date) ? { date, time: `${hour}:${minute}` } : undefined;
}

/**
 * Parses the date (and optional time) forms external CSV exports use:
 * ISO dates/timestamps (`YYYY-MM-DD`, `YYYY/MM/DD`, `…T09:30:00Z`,
 * `…T09:30:00.000+0000`, `… 09:30 +02:00`) and numeric regional dates
 * (`03/04/2026`, `03.04.2026`, `2026-04-03 9:30 PM`). Fractional seconds
 * are accepted and truncated. Natural-language phrases ("next Friday",
 * "morgen") are intentionally unsupported — callers surface them as
 * dropped-date warnings. Zoned timestamps are converted into
 * `options.timeZone`; naive timestamps keep their wall-clock time.
 */
export function parseCsvDateValue(
  raw: string,
  options: ParseCsvDateOptions = {},
): ParsedCsvDateValue | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  const finish = (
    year: number,
    month: number,
    day: number,
    time: ParsedTimeParts | undefined,
    zone: string | undefined,
  ): ParsedCsvDateValue | undefined => {
    const date = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
    if (!isValidCalendarDate(date)) {
      return undefined;
    }
    if (!time) {
      return { date };
    }
    if (!zone) {
      return { date, time: formatTimeParts(time) };
    }
    const offsetMinutes = (() => {
      if (zone.toLowerCase() === 'z') {
        return 0;
      }
      const sign = zone.startsWith('-') ? -1 : 1;
      const digits = zone.slice(1).replace(':', '');
      const offsetHours = Number(digits.slice(0, 2));
      const offsetMins = Number(digits.slice(2, 4));
      if (offsetHours > 23 || offsetMins > 59) {
        return Number.NaN;
      }
      return sign * (offsetHours * 60 + offsetMins);
    })();
    if (!Number.isFinite(offsetMinutes)) {
      return undefined;
    }
    const instantMs =
      Date.UTC(year, month - 1, day, time.hour, time.minute, time.second) - offsetMinutes * 60_000;
    return instantToParsedDate(instantMs, options.timeZone);
  };

  const splitDateAndTime = (
    input: string,
  ): { dateText: string; time?: ParsedTimeParts; zone?: string } | undefined => {
    const colonIdx = input.indexOf(':');
    if (colonIdx < 0) {
      return { dateText: input };
    }
    let hourStart = colonIdx;
    while (hourStart > 0 && colonIdx - hourStart < 2 && /\d/.test(input[hourStart - 1] ?? '')) {
      hourStart -= 1;
    }
    const hourLen = colonIdx - hourStart;
    if (hourLen === 0 || hourStart === 0) {
      return undefined;
    }
    const sep = input[hourStart - 1];
    if (sep !== 'T' && sep !== ' ') {
      return undefined;
    }
    const dateText = input.slice(0, hourStart - 1).trimEnd();
    if (!dateText) {
      return undefined;
    }
    const timeTail = input.slice(hourStart);
    const timeHead = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?/.exec(timeTail);
    if (!timeHead) {
      return undefined;
    }
    let remainder = timeTail.slice(timeHead[0].length).trim();
    let ampm: string | undefined;
    const ampmPrefix = remainder.slice(0, 2).toLowerCase();
    if (ampmPrefix === 'am' || ampmPrefix === 'pm') {
      const nextCh = remainder[2];
      if (nextCh === undefined || /[\szZ+-]/.test(nextCh)) {
        ampm = remainder.slice(0, 2);
        remainder = remainder.slice(2).trim();
      }
    }
    let zone: string | undefined;
    if (remainder) {
      if (!/^(?:[Zz]|[+-]\d{2}:?\d{2})$/.test(remainder)) {
        return undefined;
      }
      zone = remainder;
    }
    const time = parseTimeParts(timeHead[1], timeHead[2] ?? '', timeHead[3], ampm);
    if (!time) {
      return undefined;
    }
    return { dateText, time, zone };
  };

  const excelSerialMatch = /^(\d{5})(?:\.(\d+))?$/.exec(trimmed);
  if (excelSerialMatch) {
    let serialDays = Number(excelSerialMatch[1]);
    // Restrict to 1970-01-01..2100-01-01 so random small/year numbers are never coerced.
    if (serialDays >= 25569 && serialDays <= 73051) {
      const fraction = excelSerialMatch[2] ? Number(`0.${excelSerialMatch[2]}`) : 0;
      let totalMinutes = fraction > 0 ? Math.round(fraction * 1440) : 0;
      if (totalMinutes >= 1440) {
        serialDays += 1;
        totalMinutes -= 1440;
      }
      const dateObj = new Date(Date.UTC(1899, 11, 30) + serialDays * 86_400_000);
      let time: ParsedTimeParts | undefined;
      if (totalMinutes > 0) {
        time = {
          hour: Math.floor(totalMinutes / 60),
          minute: totalMinutes % 60,
          second: 0,
        };
      }
      return finish(
        dateObj.getUTCFullYear(),
        dateObj.getUTCMonth() + 1,
        dateObj.getUTCDate(),
        time,
        undefined,
      );
    }
  }

  const split = splitDateAndTime(trimmed);
  if (!split) {
    return undefined;
  }
  const { dateText, time, zone } = split;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(dateText);
  if (isoMatch) {
    const [, yearRaw, monthRaw, dayRaw] = isoMatch;
    return finish(Number(yearRaw), Number(monthRaw), Number(dayRaw), time, zone);
  }

  const regionalMatch = /^(\d{1,2})([-./])(\d{1,2})\2(\d{2}|\d{4})$/.exec(dateText);
  if (regionalMatch) {
    const [, firstRaw, , secondComponentRaw, yearRaw] = regionalMatch;
    const first = Number(firstRaw);
    const second = Number(secondComponentRaw);
    let month: number;
    let day: number;
    if (options.dateOrder === 'MDY' || options.dateOrder === 'DMY') {
      month = options.dateOrder === 'MDY' ? first : second;
      day = options.dateOrder === 'MDY' ? second : first;
    } else if (first > 12 && second <= 12) {
      day = first;
      month = second;
    } else if (first <= 12 && second > 12) {
      month = first;
      day = second;
    } else if (options.ambiguousAuto === 'reject') {
      return undefined;
    } else {
      // MDY evidence, or a genuinely ambiguous value: default to MDY.
      month = first;
      day = second;
    }
    let year = Number(yearRaw);
    if (yearRaw && yearRaw.length === 2) {
      year += year <= 69 ? 2000 : 1900;
    }
    return finish(year, month, day, time, zone);
  }

  const expandTwoDigitYear = (rawYear: string): number => {
    const n = Number(rawYear);
    return rawYear.length === 2 ? n + (n <= 69 ? 2000 : 1900) : n;
  };
  const collapsedDate = dateText.replace(/\s+/g, ' ');
  const dmyMonthMatch =
    /^(\d{1,2})(?:st|nd|rd|th)?[-/ ]([A-Za-z]+)(?:, ?|[-/ ])(\d{4}|\d{2})$/i.exec(collapsedDate);
  if (dmyMonthMatch) {
    const month = ENGLISH_MONTHS[dmyMonthMatch[2]?.toLowerCase() ?? ''];
    if (month && dmyMonthMatch[3]) {
      return finish(
        expandTwoDigitYear(dmyMonthMatch[3]),
        month,
        Number(dmyMonthMatch[1]),
        time,
        zone,
      );
    }
  }

  const mdyMonthMatch =
    /^([A-Za-z]+)[-/ ](\d{1,2})(?:st|nd|rd|th)?(?:, ?|[-/ ])(\d{4}|\d{2})$/i.exec(collapsedDate);
  if (mdyMonthMatch) {
    const month = ENGLISH_MONTHS[mdyMonthMatch[1]?.toLowerCase() ?? ''];
    if (month && mdyMonthMatch[3]) {
      return finish(
        expandTwoDigitYear(mdyMonthMatch[3]),
        month,
        Number(mdyMonthMatch[2]),
        time,
        zone,
      );
    }
  }

  return undefined;
}

/**
 * Infers the date order of numeric regional dates from sample values: a
 * first component above 12 can only be a day (DMY), a second component
 * above 12 can only be a day (MDY). Returns `undefined` when no sample
 * decides the order (all values ≤ 12 or no regional dates) or when
 * samples contradict each other — the caller should then ask the user
 * or fall back deliberately rather than guessing silently.
 */
export function inferCsvDateOrder(values: Iterable<string>): CsvDateOrder | undefined {
  let evidence: CsvDateOrder | undefined;
  for (const value of values) {
    const match = REGIONAL_DATE_PREFIX_PATTERN.exec(value.trim());
    if (!match) {
      continue;
    }
    const first = Number(match[1]);
    const second = Number(match[2]);
    const valueEvidence: CsvDateOrder | undefined =
      first > 12 && second <= 12 ? 'DMY' : second > 12 && first <= 12 ? 'MDY' : undefined;
    if (valueEvidence && evidence && valueEvidence !== evidence) {
      return undefined;
    }
    if (valueEvidence) {
      evidence = valueEvidence;
    }
  }
  return evidence;
}

export function normalizeDateCell(
  raw: string,
  regionalOrder?: CsvDateOrder | 'auto',
): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (isValidCalendarDate(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const candidate = trimmed.slice(0, 10);
    return isValidCalendarDate(candidate) ? candidate : undefined;
  }
  if (regionalOrder) {
    return parseCsvDateValue(trimmed, { dateOrder: regionalOrder, ambiguousAuto: 'reject' })?.date;
  }
  return undefined;
}
