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

  it('writes a cell that a spreadsheet would run as plain text', () => {
    expect(toCsv(['a'], [['=1+1'], ['-5'], ['- wore goggles'], ['@x'], ['+1 idea']])).toBe("a\r\n'=1+1\r\n-5\r\n'- wore goggles\r\n'@x\r\n'+1 idea\r\n");
  });

  it('does the same for a cell that starts with a tab or a return, inside its quotes where it has them', () => {
    expect(toCsv(['a'], [['\t=1'], ['\r=1'], ['=A1,B1']])).toBe('a\r\n\'\t=1\r\n"\'\r=1"\r\n"\'=A1,B1"\r\n');
  });

  it('never marks a number or a blob, and leaves text that is only a number', () => {
    // The byte f8 is "+A==" in base64.
    expect(toCsv(['n', 'blob', 't', 'u'], [[-5, new Uint8Array([0xf8]), '+1.5', '-2e3']])).toBe('n,blob,t,u\r\n-5,+A==,+1.5,-2e3\r\n');
  });
});
