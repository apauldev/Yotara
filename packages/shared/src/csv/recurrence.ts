import type { RecurrenceFrequency, RecurrenceRule } from '../domain.js';
import type { CsvMapperDeps } from './types.js';

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_BY_NAME = new Map<string, number>(
  WEEKDAY_NAMES.map((name, index) => [name.toLowerCase(), index]),
);
const RECURRENCE_FREQUENCIES = new Set<RecurrenceFrequency>([
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'yearly',
]);
const RECURRENCE_PATTERN =
  /^(daily|weekdays|weekly|monthly|yearly)\s+every\s+(\d+)(?:\s+on\s+([A-Za-z,]+))?(?:\s+until\s+(\d{4}-\d{2}-\d{2}))?$/i;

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
 * Formats a Yotara recurrence rule into a human-readable string that preserves
 * interval, weekday constraints, and end date.
 */
export function formatYotaraRecurrence(rule?: RecurrenceRule | null): string {
  if (!rule) {
    return '';
  }

  const interval = Number.isInteger(rule.interval) && rule.interval > 0 ? rule.interval : 1;
  const parts = [`${rule.frequency} every ${interval}`];

  if (rule.daysOfWeek?.length) {
    const dayTokens = [...new Set(rule.daysOfWeek)]
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      .sort((a, b) => a - b)
      .map((day) => WEEKDAY_NAMES[day]);
    if (dayTokens.length > 0) {
      parts.push(`on ${dayTokens.join(',')}`);
    }
  }

  if (rule.endDate) {
    parts.push(`until ${rule.endDate}`);
  }

  return parts.join(' ');
}

/**
 * Builds the Yotara recurrence parser for strings produced by `formatYotaraRecurrence`.
 * Returns `undefined` when empty or malformed.
 */
export function createParseYotaraRecurrence(deps: {
  isValidCalendarDate: (dateStr: string) => boolean;
}) {
  return function parseYotaraRecurrence(raw?: string | null): RecurrenceRule | undefined {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return undefined;
    }

    const match = RECURRENCE_PATTERN.exec(trimmed);
    if (!match) {
      return undefined;
    }

    const freqCandidate = match[1]?.toLowerCase() ?? '';
    const frequency = (RECURRENCE_FREQUENCIES as Set<string>).has(freqCandidate)
      ? (freqCandidate as RecurrenceFrequency)
      : undefined;
    if (!frequency) {
      return undefined;
    }

    const interval = Number.parseInt(match[2] ?? '', 10);
    if (!Number.isInteger(interval) || interval < 1) {
      return undefined;
    }

    const rule: RecurrenceRule = { frequency, interval };

    if (match[3]) {
      const parsedDays: number[] = [];
      for (const token of match[3].split(',')) {
        const day = WEEKDAY_BY_NAME.get(token.trim().toLowerCase());
        if (day === undefined) {
          return undefined;
        }
        parsedDays.push(day);
      }
      if (parsedDays.length > 0) {
        rule.daysOfWeek = [...new Set(parsedDays)].sort((a, b) => a - b);
      }
    }

    if (match[4]) {
      if (!deps.isValidCalendarDate(match[4])) {
        return undefined;
      }
      rule.endDate = match[4];
    }

    return rule;
  };
}

/**
 * Parses an external recurrence cell into a Yotara rule: native Yotara
 * syntax, an RRULE subset (`FREQ`/`INTERVAL`/`BYDAY`/`UNTIL`; `COUNT` and
 * month/day-position keys are unsupported), and simple English text
 * ("every day", "every 2 weeks", "every Monday, Wednesday"). Anything
 * else returns `undefined` so the caller can warn and drop it.
 */
export function parseExternalRecurrenceWithDeps(
  raw: string,
  deps: Pick<CsvMapperDeps, 'parseYotaraRecurrence' | 'parseCsvDateValue' | 'normalizeValueKey'>,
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

  const text = deps.normalizeValueKey(trimmed);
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
  deps: Pick<CsvMapperDeps, 'parseYotaraRecurrence' | 'parseCsvDateValue' | 'normalizeValueKey'>,
) {
  return (raw: string): RecurrenceRule | undefined => parseExternalRecurrenceWithDeps(raw, deps);
}
