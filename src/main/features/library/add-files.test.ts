import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync,
  writeFileSync,
} from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlainError } from '../../plain-error';
import { addBytes, addFiles } from './add-files';
import { scanLibrary } from './scan';

// Ends as soon as it is so. A busy machine can take seconds for what is a moment elsewhere.
const SOON = { timeout: 10_000, interval: 5 };
vi.setConfig({ testTimeout: 30_000 });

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
    cp: wrap('cp', real.cp),
    link: wrap('link', real.link),
    mkdir: wrap('mkdir', real.mkdir),
    open: wrap('open', real.open),
    readdir: wrap('readdir', real.readdir),
    rename: wrap('rename', real.rename),
    writeFile: wrap('writeFile', real.writeFile),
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

it('gives a number to a long name in which a dot is no start of an extension', async () => {
  for (const name of [`1. ${'x'.repeat(252)}`, `1.${'x'.repeat(253)}`, 'Unit 1. Cells and how they live']) {
    write(unitDir, name, 'old');
    write(src, name, 'new');
    expect(await addFiles(unitDir, [join(src, name)])).toEqual({ added: 1, refused: [] });
    const [added] = inUnit().filter((n) => n.endsWith(' (2)'));
    expect(read(unitDir, added)).toBe('new');
    expect(read(unitDir, name)).toBe('old');
    rmSync(join(unitDir, added));
  }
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

it('leaves no half of a document in a folder that it adds', async () => {
  write(src, 'Week 2/Deck.key/Index.zip');
  write(src, 'Week 2/clip.mov');
  write(src, 'Week 2/notes.pdf');
  instead.set('cp', (_from, to) => {
    write(to, 'Index.zip', 'half');
    failWith('EIO')();
  });
  instead.set('copyFile', (from, to) => {
    if (!from.endsWith('clip.mov')) return;
    writeFileSync(to, 'half');
    failWith('EIO')();
  });
  const { added, refused } = await addFiles(unitDir, [join(src, 'Week 2')]);
  expect([added, refused.sort()]).toEqual([1, ['Week 2 › Deck.key', 'Week 2 › clip.mov']]);
  expect(readdirSync(join(unitDir, 'Week 2'))).toEqual(['notes.pdf']);
});

it('keeps the first of two that the disk takes for one name', async () => {
  write(src, 'Week 2/Deck.key/Index.zip');
  write(src, 'Week 2/notes.pdf');
  // As if it had been copied under another spelling just before.
  instead.set('mkdir', (to) => void (to.endsWith('Deck.key') && write(to, 'first')));
  instead.set('copyFile', (_from, to) => void (to.endsWith('notes.pdf') && writeFileSync(to, 'first')));
  const { added, refused } = await addFiles(unitDir, [join(src, 'Week 2')]);
  expect([added, refused.sort()]).toEqual([1, ['Week 2 › Deck.key', 'Week 2 › notes.pdf']]);
  expect(readdirSync(join(unitDir, 'Week 2', 'Deck.key'))).toEqual(['first']);
  expect(read(unitDir, 'Week 2/notes.pdf')).toBe('first');
});

it('keeps the first of two with one name also when the second cannot be read', async () => {
  write(src, 'Week 2/notes.pdf', 'second');
  instead.set('open', (from) => void (from.endsWith('notes.pdf') && write(join(unitDir, inUnit()[0]), 'notes.pdf', 'first')));
  instead.set('copyFile', failWith('EIO'));
  expect(await addFiles(unitDir, [join(src, 'Week 2')])).toEqual({ added: 1, refused: ['Week 2 › notes.pdf'] });
  expect(read(unitDir, 'Week 2/notes.pdf')).toBe('first');
});

it('takes a Finder alias for the link that it is', async () => {
  const alias = 'book\0\0\0\0mark\0\0\0\0and where it leads';
  write(src, 'notes.pdf', alias);
  write(src, 'Week 2/lab.docx', alias);
  write(src, 'Week 2/bookmark.txt', 'bookmark');
  expect(await addFiles(unitDir, [join(src, 'notes.pdf'), join(src, 'Week 2')])).toEqual({ added: 1, refused: ['notes.pdf'] });
  expect(readdirSync(join(unitDir, 'Week 2'))).toEqual(['bookmark.txt']);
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
  instead.set('mkdir', (to) => {
    if (to.endsWith('Week 2')) mkdirSync(to); // an empty one
    if (to.endsWith('(2)')) write(unitDir, 'Week 2 (2)', 'theirs');
  });
  instead.set('rename', (_from, to) => void (to.endsWith('(3)') && write(to, 'mine.pdf', 'theirs')));
  expect(await addFiles(unitDir, [join(src, 'Week 2')])).toEqual({ added: 1, refused: [] });
  expect(readdirSync(join(unitDir, 'Week 2'))).toEqual([]);
  expect(read(unitDir, 'Week 2 (2)')).toBe('theirs');
  expect(readdirSync(join(unitDir, 'Week 2 (3)'))).toEqual(['mine.pdf']);
  expect(readdirSync(join(unitDir, 'Week 2 (4)'))).toEqual(['a.pdf']);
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
    await vi.waitFor(() => expect(begun).toBe(true), SOON);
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

const bytes = (text: string) => new TextEncoder().encode(text);

it('writes a new file, and never over another', async () => {
  const paths = [];
  for (const text of ['one', 'two']) paths.push(await addBytes(unitDir, 'Enzymes.pptx', bytes(text)));
  expect(paths).toEqual([join(unitDir, 'Enzymes.pptx'), join(unitDir, 'Enzymes (2).pptx')]);
  expect([read(unitDir, 'Enzymes.pptx'), read(unitDir, 'Enzymes (2).pptx')]).toEqual(['one', 'two']);
  expect(inUnit()).toHaveLength(2);
});

it.each([
  ['a way out of the folder', '../../Cells: what/why?.pptx', 'Cells whatwhy.pptx'],
  ['a name that would be hidden', '.~$Cells.pptx', '_~$Cells.pptx'],
  ['a dot that is no ending', '1. Cells and membranes', '1. Cells and membranes'],
  ['a name that a Mac takes for a document before the ending', 'Notes.key.pptx', 'Notes.key.pptx'],
  ['a name with nothing to read in it', '???.pptx', 'Slides.pptx'],
  ['another kind of file without a name', '… !.pdf', 'File.pdf'],
  ['text that runs backwards', 'lab\u202efdp\u200b.pptx', 'labfdp.pptx'],
  ['a hidden sign in the ending', 'lab.pp\u200dtx', 'lab.pptx'],
  ['an emoji made of several', 'DNA 👩🏽\u200d🔬\u200d.pptx', 'DNA 👩🏽\u200d🔬.pptx'],
  ['an emoji that is cut', `a${'👩\u200d🔬'.repeat(40)}.pptx`, `a${'👩\u200d🔬'.repeat(21)}.pptx`],
  ['a long title', `${'é'.repeat(300)}.pptx`, `${'é'.repeat(80)}.pptx`],
])('makes the name of a new file safe: %s', async (_, wanted, name) => {
  expect(await addBytes(unitDir, wanted, bytes('x'))).toBe(join(unitDir, name));
  expect(inUnit()).toEqual([name]);
});

it('removes what a crash left more than a day ago, and nothing else', async () => {
  const left = '.adding-0b0c7a3e-5d0e-4a8e-9a53-3c1f3a5e7d11';
  const others = ['.adding-', '.adding-mine', '.DS_Store'];
  write(src, 'notes.pdf');
  const addings = [() => addFiles(unitDir, [join(src, 'notes.pdf')]), () => addBytes(unitDir, 'a.pptx', bytes('x'))];
  for (const add of addings) {
    write(unitDir, `${left}/part.pdf`);
    for (const other of others) write(unitDir, other);
    // The time of the original says nothing about when the copy was made.
    utimesSync(join(unitDir, left), 1000, 1000);
    await add();
    expect(inUnit()).toContain(left);
    const soon = Date.now() + 25 * 60 * 60 * 1000;
    vi.spyOn(Date, 'now').mockReturnValue(soon);
    await add();
    vi.mocked(Date.now).mockRestore();
    expect(inUnit()).not.toContain(left);
    expect(inUnit()).toEqual(expect.arrayContaining(others));
  }
});

it('leaves no half file when the disk is full, and says so without logging the name', async () => {
  instead.set('writeFile', (to) => {
    writeFileSync(to, 'ha');
    failWith('ENOSPC')();
  });
  const adding = addBytes(unitDir, 'Enzymes.pptx', bytes('half'));
  await expect(adding).rejects.toBeInstanceOf(PlainError);
  await expect(adding).rejects.toThrow('disk is full');
  expect(inUnit()).toEqual([]);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain('ENOSPC');
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('Enzymes');
});

it('stops writing a new file when the app quits', async () => {
  const quit = new AbortController();
  instead.set('writeFile', (to) => {
    writeFileSync(to, 'ha');
    quit.abort();
    return new Promise(() => {});
  });
  await expect(addBytes(unitDir, 'Enzymes.pptx', bytes('half'), quit.signal)).rejects.toBeInstanceOf(PlainError);
  expect(inUnit()).toEqual([]);
});
