import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PlainError } from '../../plain-error';
import { findOnDisk, folderName, isPackage, makeFolder } from './folders';

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'th-folders-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it.each([
  ['Biology', 'Biology'],
  ['  Unit 3:  Enzymes ', 'Unit 3 Enzymes'],
  ['../..\\etc', 'etc'],
  [' . .hidden', 'hidden'],
  ['a/b\\c:d*e?f"g<h>i|j', 'abcdefghij'],
  ['Line\nbreak\u0000', 'Linebreak'],
  ['Gel\u0378run', 'Gelrun'], // a character that does not exist
  ['Ge\u0301ne\u0301tique', 'G\u00e9n\u00e9tique'],
  ['x'.repeat(300), 'x'.repeat(80)],
  [`${'x'.repeat(79)} y`, 'x'.repeat(79)],
])('%j becomes %j', (name, folder) => expect(folderName(name)).toBe(folder));

it('never cuts an emoji in half, and fits what a disk allows', () => {
  const folder = folderName('🧬'.repeat(300));
  expect(folder).toMatch(/^(🧬)+$/u);
  expect(Buffer.byteLength(folder)).toBeLessThanOrEqual(255);
});

it.each(['', '   ', '...', '/:*', '\u0007'])('refuses %j', (name) => expect(() => folderName(name)).toThrow(PlainError));

it('refuses a name that a Mac would show as a document', () => {
  expect(() => folderName('Cells.key')).toThrow(PlainError);
  expect(() => folderName('Cells.PAGES')).toThrow(PlainError);
});

it('knows the folders that a Mac shows as one thing', () => {
  for (const name of ['Deck.key', 'Song.BAND', 'Map.graffle', 'Deck.key-tef', 'Cells.playground', 'Rename.workflow']) {
    expect(isPackage(name), name).toBe(true);
  }
  for (const name of ['Biology', 'Unit 2.1', 'key', 'monkey', 'Deck.keys', 'Deck.key (2)']) expect(isPackage(name), name).toBe(false);
});

it('finds a folder however its accents and capitals are stored, the exact one first', async () => {
  mkdirSync(join(dir, 'Ge\u0301ne\u0301tique'));
  expect(await findOnDisk(dir, 'G\u00e9n\u00e9tique')).toBe(join(dir, 'Ge\u0301ne\u0301tique'));
  expect(await findOnDisk(dir, 'G\u00c9N\u00c9TIQUE')).toBe(join(dir, 'Ge\u0301ne\u0301tique'));
  expect(await findOnDisk(dir, 'Biology')).toBeNull();
  await expect(findOnDisk(join(dir, 'gone'), 'Biology')).rejects.toThrow();
});

it('makes a folder once, and never in a folder that is gone', async () => {
  await makeFolder(dir, 'Biology');
  const taken = 'There is already a folder with that name.';
  await expect(makeFolder(dir, 'Biology')).rejects.toThrow(taken);
  await expect(makeFolder(dir, 'BIOLOGY')).rejects.toThrow(taken);
  writeFileSync(join(dir, 'Notes'), '');
  await expect(makeFolder(dir, 'Notes')).rejects.toThrow(taken);
  await expect(makeFolder(join(dir, 'unplugged'), 'Biology')).rejects.toThrow(PlainError);
  expect(await findOnDisk(dir, 'unplugged')).toBeNull();
});
