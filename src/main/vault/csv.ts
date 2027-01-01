import type { SqlValue } from './db';

/** RFC 4180 with CRLF line ends. null is an empty field, and a blob is written as base64. */
export function toCsv(columns: string[], rows: SqlValue[][]): string {
  return [columns, ...rows].map((row) => `${row.map(field).join(',')}\r\n`).join('');
}

function field(value: SqlValue): string {
  if (value === null) return '';
  const text = value instanceof Uint8Array ? Buffer.from(value).toString('base64') : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
