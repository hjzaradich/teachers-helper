import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'he said "hi"'], ['line1\nline2', null]])).toBe('a,b\r\n"x,y","he said ""hi"""\r\n"line1\nline2",\r\n');
  });

  it('writes the header line of a table without rows', () => {
    expect(toCsv(['a', 'b'], [])).toBe('a,b\r\n');
  });

  it('writes numbers as they are and blobs as base64', () => {
    expect(toCsv(['n', 'blob'], [[0, new Uint8Array([104, 105])]])).toBe('n,blob\r\n0,aGk=\r\n');
  });

  it('quotes a lone carriage return and a column name with a comma', () => {
    expect(toCsv(['a,b'], [['x\ry']])).toBe('"a,b"\r\n"x\ry"\r\n');
  });
});
