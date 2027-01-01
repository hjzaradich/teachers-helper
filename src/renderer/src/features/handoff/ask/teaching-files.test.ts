import { describe, expect, it } from 'vitest';
import { isSurelyCut, whyNoText } from './teaching-files';

const file = (name: string, bytes = 1000) => ({ name, bytes });
const SAVE_AS_PDF = 'The app cannot read this kind of file. Save it as a PDF and tick that.';

// Which types have text is held to what the library reads in ask.test.ts of the main process.
describe('a file without text', () => {
  it('is said with what to do about it', () => {
    for (const name of ['a.doc', 'a.PPT', 'a.rtf', 'a.pages', 'a.key', 'a.odt', 'a.xlsx']) expect(whyNoText(file(name))).toBe(SAVE_AS_PDF);
    for (const name of ['a.png', 'a.mp4', 'a']) expect(whyNoText(file(name))).toBe('The app cannot read any text in this kind of file.');
    expect(whyNoText(file('a.docx', 0))).toBe('This file is empty.');
  });
});

it('knows from the size that plain text is too long, and claims nothing for what can be either', () => {
  // A character takes up to three bytes.
  expect(['a.txt', 'a.md', 'a.CSV'].map((name) => [60_000, 60_001].map((bytes) => isSurelyCut(file(name, bytes))))).toEqual(
    Array(3).fill([false, true]),
  );
  for (const name of ['a.pdf', 'a.docx', 'a.html', 'a.png']) expect(isSurelyCut(file(name, 9_000_000))).toBe(false);
});
