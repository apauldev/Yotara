import { DateTime } from 'luxon';
import type { RecurrenceRule } from '@yotara/shared';
import { AppError } from '../lib/app-error.js';

export function advanceDueDate(from: string, rule: RecurrenceRule): string {
  const dt = DateTime.fromISO(from, { zone: 'utc' });
  const { frequency, interval, daysOfWeek } = rule;
  const n = interval || 1;

  let next: DateTime;

  switch (frequency) {
    case 'daily': {
      next = dt.plus({ days: n });
      break;
    }
    case 'weekdays': {
      next = dt.plus({ days: 1 });
      while (next.weekday > 5) next = next.plus({ days: 1 });
      break;
    }
    case 'weekly': {
      if (daysOfWeek && daysOfWeek.length > 0) {
        // RRULE: count weeks from DTSTART (dt), find next BYDAY in week where weekNum % n === 0.
        // Offsets 1..6 all fall in week 0 (0 % n === 0); if none match, daysOfWeek only targets
        // dt's own weekday, which next recurs n weeks later.
        let matched: DateTime | null = null;
        for (let offset = 1; offset <= 6; offset += 1) {
          const candidate = dt.plus({ days: offset });
          const jsDay = candidate.weekday === 7 ? 0 : candidate.weekday;
          if (daysOfWeek.includes(jsDay)) {
            matched = candidate;
            break;
          }
        }
        next = matched ?? dt.plus({ weeks: n });
      } else {
        next = dt.plus({ weeks: n });
      }
      break;
    }
    case 'monthly': {
      next = dt.plus({ months: n });
      break;
    }
    case 'yearly': {
      next = dt.plus({ years: n });
      break;
    }
    default:
      next = dt;
  }

  const result = next.toISO({ suppressMilliseconds: true });
  if (!result) throw new AppError(500, 'Failed to format date');
  return result;
}
