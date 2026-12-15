import { escapeCsvCell } from '@yotara/shared';

export interface CsvColumn<T> {
  key: keyof T;
  label: string;
  format?: (row: T) => string;
}

export function downloadCsv<T>(data: T[], columns: CsvColumn<T>[], filename: string): void {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const rows = data.map((row) =>
    columns
      .map((col) => {
        const value = col.format ? col.format(row) : String(row[col.key] ?? '');
        return escapeCsvCell(value);
      })
      .join(','),
  );
  const bom = '\uFEFF';
  const csv = bom + header + '\n' + rows.join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
