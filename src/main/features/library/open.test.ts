import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import type * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlainError } from '../../plain-error';
import { isAlias } from './alias';
import { isExecutable, materialPath, mayOpen, whyNotOpen } from './open';

const platform = vi.hoisted(() => ({ isMac: true }));
vi.mock('../../platform', () => platform);
const reads = vi.hoisted((): string[] => []);
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof fsp>();
  const open: typeof real.open = (...args) => {
    reads.push(String(args[0]));
    return real.open(...args);
  };
  return { ...real, open };
});

let root: string;
let libraryDir: string;
let unitDir: string;
const at = (path: string) => ({ courseFolder: 'Biology', unitFolder: 'Enzymes', path });
const put = (path: string) => {
  mkdirSync(dirname(join(unitDir, path)), { recursive: true });
  writeFileSync(join(unitDir, path), 'x');
};

beforeEach(() => {
  platform.isMac = true;
  reads.length = 0;
  root = realpathSync(mkdtempSync(join(tmpdir(), 'th-open-')));
  libraryDir = join(root, 'Library');
  unitDir = join(libraryDir, 'Biology', 'Enzymes');
  mkdirSync(unitDir, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('finds a file, also in a folder inside the unit', async () => {
  put('week 2/notes.pdf');
  expect(await materialPath(libraryDir, at('week 2/notes.pdf'))).toBe(join(unitDir, 'week 2', 'notes.pdf'));
});

it('finds a name that the disk spells another way', async () => {
  put('Ge\u0301ne\u0301tique/Re\u0301sume\u0301.pdf');
  expect(await materialPath(libraryDir, at('G\u00e9n\u00e9tique/r\u00e9sum\u00e9.pdf'))).toBe(
    join(unitDir, 'Ge\u0301ne\u0301tique', 'Re\u0301sume\u0301.pdf'),
  );
});

it('finds a file in a library that is reached through a link', async () => {
  put('notes.pdf');
  symlinkSync(libraryDir, join(root, 'way'));
  expect(await materialPath(join(root, 'way'), at('notes.pdf'))).toBe(join(unitDir, 'notes.pdf'));
});

it('will not follow a link out of the library', async () => {
  symlinkSync('/etc/hosts', join(unitDir, 'x.txt'));
  await expect(materialPath(libraryDir, at('x.txt'))).rejects.toThrow(PlainError);
  // The same when a folder on the way has become one.
  mkdirSync(join(root, 'Library elsewhere', 'Enzymes'), { recursive: true });
  writeFileSync(join(root, 'Library elsewhere', 'Enzymes', 'notes.pdf'), 'x');
  rmSync(join(libraryDir, 'Biology'), { recursive: true });
  symlinkSync(join(root, 'Library elsewhere'), join(libraryDir, 'Biology'));
  await expect(materialPath(libraryDir, at('notes.pdf'))).rejects.toThrow(PlainError);
});

it('will not follow a link to something else in the library either', async () => {
  put('notes.txt');
  put('other.txt');
  put('NOTES 2.txt');
  rmSync(join(unitDir, 'notes.txt'));
  for (const to of ['other.txt', join(unitDir, 'other.txt')]) {
    symlinkSync(to, join(unitDir, 'notes.txt'));
    await expect(materialPath(libraryDir, at('notes.txt'))).rejects.toThrow(/link to something else/);
    rmSync(join(unitDir, 'notes.txt'));
  }
  // Names that differ only in capitals can be two files.
  symlinkSync('NOTES 2.txt', join(unitDir, 'notes 2.txt'));
  await expect(materialPath(libraryDir, at('notes 2.txt'))).rejects.toThrow(PlainError);

  for (const folder of ['Biology/Enzymes', 'Biology']) {
    mkdirSync(join(libraryDir, 'Chemistry', 'Enzymes'), { recursive: true });
    writeFileSync(join(libraryDir, 'Chemistry', 'notes.txt'), 'x');
    writeFileSync(join(libraryDir, 'Chemistry', 'Enzymes', 'notes.txt'), 'x');
    rmSync(join(libraryDir, folder), { recursive: true });
    symlinkSync(join(libraryDir, 'Chemistry'), join(libraryDir, folder));
    await expect(materialPath(libraryDir, at('notes.txt')), folder).rejects.toThrow(/link to something else/);
    rmSync(join(libraryDir, folder));
    mkdirSync(join(libraryDir, folder), { recursive: true });
  }
});

it('says so if a file, or a folder on the way to it, is gone', async () => {
  for (const path of ['notes.pdf', 'week 2/notes.pdf', '../Enzymes', '..']) {
    await expect(materialPath(libraryDir, at(path)), path).rejects.toThrow(/cannot be found/);
  }
  put('week 2');
  await expect(materialPath(libraryDir, at('week 2/notes.pdf'))).rejects.toThrow(PlainError);
  rmSync(libraryDir, { recursive: true });
  await expect(materialPath(libraryDir, at('notes.pdf'))).rejects.toThrow(PlainError);
});

it('opens documents, and no programs, scripts or links', () => {
  for (const name of ['notes.pdf', 'Lab.DOCX', 'Deck.key', 'clip.mov', 'no extension', 'v1.2 notes']) {
    expect(mayOpen(`/Library/${name}`), name).toBe(true);
  }
  const programs =
    'app command sh zsh terminal workflow scpt pkg dmg jar js py exe bat cmd ps1 msi vbs ' +
    'tool action applescript osascript mpkg mjs cjs pl rb php scr com hta lnk reg msc jse vbe wsf wsh ' +
    'inetloc fileloc desktop appimage webloc url bash csh ksh fish ' +
    'pyw pyc tcsh jnlp mobileconfig ftploc afploc vncloc scptd';
  for (const extension of programs.split(' ')) {
    expect(mayOpen(`/Library/notes.pdf.${extension}`), extension).toBe(false);
    expect(mayOpen(`/Library/X.${extension.toUpperCase()}`), extension).toBe(false);
  }
  expect(mayOpen('/Library/run.exe. ')).toBe(false);
});

it('opens a file marked as a program only if its name says that it is a document', () => {
  expect(mayOpen('/Library/run', true)).toBe(false);
  expect(mayOpen('/Library/run.thing', true)).toBe(false);
  // Everything copied from a USB stick can be marked like this.
  for (const name of ['notes.PDF', 'lab.docx', 'photo.jpg', 'data.csv']) expect(mayOpen(name, true), name).toBe(true);
});

it('knows a Finder alias by how it starts', async () => {
  put('notes.pdf');
  put('Deck.key/Index.zip');
  writeFileSync(join(unitDir, 'alias.pdf'), 'book\0\0\0\0mark\0\0\0\0and where it leads');
  expect(await isAlias(join(unitDir, 'alias.pdf'))).toBe(true);
  expect(await isAlias(join(unitDir, 'notes.pdf'))).toBe(false);
  expect(await isAlias(join(unitDir, 'Deck.key'))).toBe(false);
});

it('reads nothing of a file that still has to be downloaded', async () => {
  // A file with a size and nothing on the disk looks the same.
  const away = (name: string) => {
    put(name);
    truncateSync(join(unitDir, name), 0);
    truncateSync(join(unitDir, name), 5000);
    return join(unitDir, name);
  };
  expect(await whyNotOpen(away('notes.PDF'))).toBeNull();
  expect(await whyNotOpen(away('notes'))).toBe('away');
  expect(await whyNotOpen(away('notes.thing'))).toBe('away');
  expect(await whyNotOpen(away('setup.command'))).toBe('program');
  expect(reads).toEqual([]);
  put('Deck.key/Index.zip');
  put('other.thing');
  expect(await whyNotOpen(join(unitDir, 'Deck.key'))).toBeNull();
  expect(await whyNotOpen(join(unitDir, 'other.thing'))).toBeNull();
  expect(reads).toEqual([join(unitDir, 'other.thing')]);
});

it('looks for that mark on a Mac only, and not on folders', async () => {
  put('run');
  put('plain');
  put('Deck.key/Index.zip');
  chmodSync(join(unitDir, 'run'), 0o755);
  chmodSync(join(unitDir, 'plain'), 0o644);
  expect(await isExecutable(join(unitDir, 'run'))).toBe(true);
  expect(await isExecutable(join(unitDir, 'plain'))).toBe(false);
  expect(await isExecutable(join(unitDir, 'Deck.key'))).toBe(false);
  platform.isMac = false;
  expect(await isExecutable(join(unitDir, 'run'))).toBe(false);
});
