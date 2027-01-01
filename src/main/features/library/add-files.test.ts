import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync,
  writeFileSync,
} from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addFiles } from './add-files';
import { scanLibrary } from './scan';

// What happens in place of a step on the disk, by the name of the step.
const { instead } = vi.hoisted(() => ({
  instead: new Map<string, (from: string, to: string) => Promise<void> | void>(),
}));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof fsp>();
  const wrap = <T extends (...args: never[]) => Promise<unknown>>(name: string, fn: T) =>
    (async (...args: Parameters<T>) => {
      await instead.get(name)?.(String(args[0]), String(args[1]));
      return fn(...args);
    }) as unknown as T;
  return {
    ...real,
    copyFile: wrap('copyFile', real.copyFile),
    link: wrap('link', real.link),
    readdir: wrap('readdir', real.readdir),
    rename: wrap('rename', real.rename),
  };
});
const failWith = (code: string) => () => {
  throw Object.assign(new Error(code), { code });
};

let root: string;
let unitDir: string;
let src: string;
const write = (dir: string, path: string, text = 'x') => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const read = (dir: string, path: string) => readFileSync(join(dir, path), 'utf8');
const inUnit = () => readdirSync(unitDir).sort();

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-add-'));
  unitDir = join(root, 'Library', 'Biology', 'Enzymes');
  src = join(root, 'Desktop');
  mkdirSync(unitDir, { recursive: true });
  mkdirSync(src);
});
afterEach(() => {
  instead.clear();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('never overwrites, and leaves the original alone', async () => {
  write(unitDir, 'notes.pdf', 'old');
  write(src, 'notes.pdf', 'new');
  expect(await addFiles(unitDir, [join(src, 'notes.pdf')])).toEqual({ added: 1, refused: [] });
  expect(read(unitDir, 'notes.pdf')).toBe('old');
  expect(read(unitDir, 'notes (2).pdf')).toBe('new');
  expect(read(src, 'notes.pdf')).toBe('new');
  expect(inUnit()).toHaveLength(2);
});

it('goes on after one that cannot be copied', async () => {
  write(src, 'notes.pdf');
  expect(await addFiles(unitDir, [join(src, 'gone.pdf'), join(src, 'notes.pdf')])).toEqual({ added: 1, refused: ['gone.pdf'] });
});

it('keeps the time of a file', async () => {
  write(src, 'notes.pdf');
  utimesSync(join(src, 'notes.pdf'), 1000, 1000);
  await addFiles(unitDir, [join(src, 'notes.pdf')]);
  expect(statSync(join(unitDir, 'notes.pdf')).mtimeMs).toBe(1_000_000);
});

it('takes names that differ in capitals or in how accents are stored as the same', async () => {
  for (const name of ['notes.pdf', 'NOTES (2).pdf', 'Re\u0301sume\u0301.pdf']) write(unitDir, name, 'old');
  write(src, 'Notes.pdf', 'new');
  write(src, 'R\u00e9sum\u00e9.pdf', 'new');
  expect(await addFiles(unitDir, [join(src, 'Notes.pdf'), join(src, 'R\u00e9sum\u00e9.pdf')])).toEqual({ added: 2, refused: [] });
  expect(read(unitDir, 'Notes (3).pdf')).toBe('new');
  expect(read(unitDir, 'R\u00e9sum\u00e9 (2).pdf')).toBe('new');
  expect(inUnit()).toHaveLength(5);
});

it('makes room for the number in a name that is as long as a disk allows', async () => {
  const name = `${'\u00e9'.repeat(125)}.pdf`;
  write(unitDir, name, 'old');
  write(src, name, 'new');
  expect(await addFiles(unitDir, [join(src, name)])).toEqual({ added: 1, refused: [] });
  const [added] = inUnit().filter((n) => n !== name);
  expect(added).toMatch(/^\u00e9+ \(2\)\.pdf$/);
  expect(read(unitDir, added)).toBe('new');
});

it('copies a folder with what is in it, without links and hidden files', async () => {
  write(src, 'Week 2.1/notes.pdf', 'notes');
  write(src, 'Week 2.1/old/quiz.docx', 'quiz');
  for (const hidden of ['.DS_Store', '~$quiz.docx', 'Icon\r', 'old/.git/config']) write(src, `Week 2.1/${hidden}`);
  symlinkSync('/etc/hosts', join(src, 'Week 2.1', 'hosts.txt'));
  const folder = join(src, 'Week 2.1');
  expect(await addFiles(unitDir, [folder])).toEqual({ added: 1, refused: [] });
  expect(await addFiles(unitDir, [folder])).toEqual({ added: 1, refused: [] });
  expect(inUnit()).toEqual(['Week 2.1', 'Week 2.1 (2)']);
  for (const copy of inUnit()) {
    expect(readdirSync(join(unitDir, copy), { recursive: true }).sort()).toEqual(['notes.pdf', 'old', join('old', 'quiz.docx')]);
    expect(read(unitDir, `${copy}/old/quiz.docx`)).toBe('quiz');
  }
});

it('copies what a Mac shows as one document whole', async () => {
  for (const where of ['', 'Talks/']) {
    write(src, `${where}Deck.key/Data/.hidden`);
    symlinkSync('Data', join(src, where, 'Deck.key', 'Current'));
  }
  write(unitDir, 'Deck.key', 'old');
  expect(await addFiles(unitDir, [join(src, 'Deck.key'), join(src, 'Talks')])).toEqual({ added: 2, refused: [] });
  expect(read(unitDir, 'Deck.key')).toBe('old');
  for (const copy of ['Deck (2).key', 'Talks/Deck.key']) expect(read(unitDir, `${copy}/Current/.hidden`)).toBe('x');
});

it('names a part of a folder that could not be copied, and keeps the rest', async () => {
  write(src, 'Week 2/a.pdf');
  write(src, 'Week 2/old/b.pdf');
  write(src, 'Week 2/old/c.pdf');
  write(src, 'Week 2/shut/d.pdf');
  instead.set('copyFile', (from) => void (from.endsWith('b.pdf') && failWith('EIO')()));
  instead.set('readdir', (from) => void (from.endsWith('shut') && failWith('EACCES')()));
  expect(await addFiles(unitDir, [join(src, 'Week 2')])).toEqual({
    added: 1,
    refused: ['Week 2 › old › b.pdf', 'Week 2 › shut'],
  });
  expect(readdirSync(join(unitDir, 'Week 2'), { recursive: true }).sort()).toEqual(['a.pdf', 'old', join('old', 'c.pdf')]);
});

it('refuses a link or a hidden file by name, and a folder that holds the unit', async () => {
  symlinkSync('/etc/hosts', join(src, 'hosts.txt'));
  write(src, '.secret');
  // Another way to the same folder.
  symlinkSync(root, join(root, 'way'));
  const sources = [join(src, 'hosts.txt'), join(src, '.secret'), join(root, 'Library'), join(root, 'way', 'Library', 'Biology'), unitDir];
  expect(await addFiles(unitDir, sources)).toEqual({
    added: 0,
    refused: ['hosts.txt', '.secret', 'Library', 'Biology', 'Enzymes'],
  });
  expect(inUnit()).toEqual([]);
});

it('leaves what is in the unit already where it is, and adds the same thing once', async () => {
  write(unitDir, 'notes.pdf');
  write(unitDir, 'old/quiz.pdf');
  write(src, 'lab.pdf');
  symlinkSync(root, join(root, 'way'));
  const there = ['notes.pdf', 'old', 'old/quiz.pdf'].map((path) => join(root, 'way', 'Library', 'Biology', 'Enzymes', path));
  expect(await addFiles(unitDir, there)).toEqual({ added: 0, refused: [] });
  expect(await addFiles(unitDir, [join(src, 'lab.pdf'), join(src, 'lab.pdf')])).toEqual({ added: 1, refused: [] });
  expect(inUnit()).toEqual(['lab.pdf', 'notes.pdf', 'old']);
});

it('overwrites nothing when two copies run at once', async () => {
  const sources = Array.from({ length: 8 }, (_, i) => `${i}/notes.pdf`);
  for (const source of sources) write(src, source, source);
  await Promise.all(sources.map((source) => addFiles(unitDir, [join(src, source)])));
  expect(inUnit().map((name) => read(unitDir, name)).sort()).toEqual(sources);
});

it.each([
  ['with links', null],
  ['on a disk without links', 'ENOTSUP'],
])('overwrites nothing that appears at the last moment, %s', async (_, noLinks) => {
  write(src, 'notes.pdf', 'new');
  instead.set('link', (_from, to) => {
    if (!existsSync(to) && to.endsWith('notes.pdf')) write(unitDir, 'notes.pdf', 'theirs');
    if (noLinks) failWith(noLinks)();
  });
  expect(await addFiles(unitDir, [join(src, 'notes.pdf')])).toEqual({ added: 1, refused: [] });
  expect(read(unitDir, 'notes.pdf')).toBe('theirs');
  expect(read(unitDir, 'notes (2).pdf')).toBe('new');
  expect(inUnit()).toHaveLength(2);
});

it('replaces no folder or file that appears where a folder is to go', async () => {
  write(src, 'Week 2/a.pdf', 'new');
  instead.set('rename', (_from, to) => {
    if (to.endsWith('Week 2')) write(unitDir, 'Week 2/mine.pdf', 'theirs');
    if (to.endsWith('(2)')) write(unitDir, 'Week 2 (2)', 'theirs');
  });
  expect(await addFiles(unitDir, [join(src, 'Week 2')])).toEqual({ added: 1, refused: [] });
  expect(readdirSync(join(unitDir, 'Week 2'))).toEqual(['mine.pdf']);
  expect(read(unitDir, 'Week 2 (2)')).toBe('theirs');
  expect(read(unitDir, 'Week 2 (3)/a.pdf')).toBe('new');
});

it('leaves nothing behind after a failure, and no empty file under the real name', async () => {
  write(src, 'notes.pdf');
  write(src, 'Week 2/a.pdf');
  instead.set('link', failWith('ENOTSUP'));
  instead.set('rename', failWith('EIO'));
  expect(await addFiles(unitDir, [join(src, 'notes.pdf'), join(src, 'Week 2')])).toEqual({
    added: 0,
    refused: ['notes.pdf', 'Week 2'],
  });
  expect(inUnit()).toEqual([]);
});

it('never makes the folder of a unit that is gone', async () => {
  write(src, 'notes.pdf');
  rmSync(unitDir, { recursive: true });
  expect(await addFiles(unitDir, [join(src, 'notes.pdf')])).toEqual({ added: 0, refused: ['notes.pdf'] });
  expect(existsSync(unitDir)).toBe(false);
});

it('lists nothing until it is complete, and stops at once when told to', async () => {
  write(src, 'big.mov');
  write(src, 'next.pdf');
  write(src, 'Week 2/big.mov');
  for (const sources of [['big.mov', 'next.pdf'], ['Week 2']]) {
    let begun = false;
    instead.set('copyFile', (_from, to) => {
      writeFileSync(to, 'half');
      begun = true;
      return new Promise(() => {}); // never ends
    });
    const stop = new AbortController();
    const adding = addFiles(unitDir, sources.map((name) => join(src, name)), stop.signal);
    await vi.waitFor(() => expect(begun).toBe(true));
    expect(inUnit()).toHaveLength(1);
    expect((await scanLibrary(join(root, 'Library')))!.courses[0].units).toEqual([{ folder: 'Enzymes', files: [] }]);
    stop.abort();
    expect(await adding).toEqual({ added: 0, refused: sources });
    expect(inUnit()).toEqual([]);
  }
});

it('copies a file that may not be changed', async () => {
  write(src, 'notes.pdf');
  chmodSync(join(src, 'notes.pdf'), 0o444);
  expect(await addFiles(unitDir, [join(src, 'notes.pdf')])).toEqual({ added: 1, refused: [] });
});
