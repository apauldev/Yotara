const DEFAULT_MAX_WARNINGS = 25;

/**
 * Caps warning lists to `limit` entries with a trailing overflow summary line.
 */
export function formatImportWarnings(
  warnings: readonly string[],
  limit = DEFAULT_MAX_WARNINGS,
): string[] {
  if (warnings.length <= limit) {
    return [...warnings];
  }
  const remaining = warnings.length - limit;
  return [
    ...warnings.slice(0, limit),
    `+ ${remaining} more ${remaining === 1 ? 'warning' : 'warnings'}`,
  ];
}

function renderWarningGroup(group: {
  reason: string;
  rows: number[];
  unrowedCount: number;
}): string {
  const total = group.rows.length + group.unrowedCount;
  if (group.rows.length === 0) {
    return total > 1 ? `${group.reason} (x${total})` : group.reason;
  }
  if (group.rows.length === 1 && group.unrowedCount === 0) {
    return `Row ${group.rows[0]}: ${group.reason}`;
  }
  const shown = group.rows.slice(0, 3).join(', ');
  const overflow = group.rows.length > 3 ? ` (+${group.rows.length - 3} more)` : '';
  const unrowedSuffix = group.unrowedCount > 0 ? ` (x${group.unrowedCount} unrowed)` : '';
  return `Rows ${shown}${overflow}: ${group.reason}${unrowedSuffix}`;
}

/**
 * Collects per-row import warnings and collapses repeats of the same
 * reason into one line listing the affected rows, so a file with
 * thousands of identical problems (e.g. natural-language dates an
 * importer cannot parse) produces a readable preview instead of
 * thousands of near-identical strings. Reasons are the warning text
 * without any `Row N:` prefix.
 */
export class ImportWarningAggregator {
  private readonly groups = new Map<
    string,
    { reason: string; rows: number[]; unrowedCount: number }
  >();

  add(rowNumber: number, reason: string): this {
    const group = this.groupFor(reason);
    group.rows.push(rowNumber);
    return this;
  }

  addUnrowed(reason: string): this {
    this.groupFor(reason).unrowedCount += 1;
    return this;
  }

  /** Accepts an already-formatted warning, e.g. `Row 12: invalid Due Date …`. */
  addMessage(message: string): this {
    const match = /^Row (\d+):\s*(.*)$/s.exec(message);
    if (match) {
      return this.add(Number(match[1]), match[2] ?? message);
    }
    return this.addUnrowed(message);
  }

  get size(): number {
    let total = 0;
    for (const group of this.groups.values()) {
      total += group.rows.length + group.unrowedCount;
    }
    return total;
  }

  toArray(limit = DEFAULT_MAX_WARNINGS): string[] {
    const rendered: string[] = [];
    for (const group of this.groups.values()) {
      rendered.push(renderWarningGroup(group));
    }
    return formatImportWarnings(rendered, limit);
  }

  private groupFor(reason: string): { reason: string; rows: number[]; unrowedCount: number } {
    let group = this.groups.get(reason);
    if (!group) {
      group = { reason, rows: [], unrowedCount: 0 };
      this.groups.set(reason, group);
    }
    return group;
  }
}
