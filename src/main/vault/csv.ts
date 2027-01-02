import type { SqlValue } from './db';

// A spreadsheet runs a cell that starts like this as a formula.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?$/i;

/**
 * RFC 4180 with CRLF line ends. null is an empty field, and a blob is written as base64. Text that a
 * spreadsheet would run gets an apostrophe in front; numbers and blobs never do.
 */
export function toCsv(columns: string[], rows: SqlValue[][]): string {
  return [columns, ...rows].map((row) => `${row.map(field).join(',')}\r\n`).join('');
}

function field(value: SqlValue): string {
  if (value === null) return '';
  let text = value instanceof Uint8Array ? Buffer.from(value).toString('base64') : String(value);
  if (typeof value === 'string' && FORMULA_START.test(value) && !PLAIN_NUMBER.test(value)) text = `'${value}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
