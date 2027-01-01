import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scanLibrary } from './scan';

// The tests may run as root, who can read everything, so a refusal has to be made up.
const { refuse } = vi.hoisted(() => ({ refuse: new Map<string, string | (() => void)>() }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof fsp>();
  const check = (path: unknown) => {
    const answer = refuse.get(String(path));
    if (typeof answer === 'function') answer();
    else if (answer) throw Object.assign(new Error(answer), { code: answer });
  };
  const wrap = <T extends (...args: never[]) => unknown>(fn: T) =>
    (async (...args: Parameters<T>) => {
      check(args[0]);
      return fn(...args);
    }) as unknown as T;
  return { ...real, readdir: wrap(real.readdir), lstat: wrap(real.lstat), stat: wrap(real.stat) };
});

let dir: string;
const put = (path: string, text = 'x') => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const unitsOf = async () => (await scanLibrary(dir))!.courses.flatMap((c) => c.units);
const pathsIn = async () => (await unitsOf()).flatMap((u) => u.files.map((f) => f.path));

beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'th-scan-'))));
afterEach(() => {
  refuse.clear();
  rmSync(dir, { recursive: true, force: true });
});

it('lists courses, units and files, also in folders inside a unit', async () => {
  put('Biology/Enzymes/notes.pdf', 'four');
  put('Biology/Enzymes/week 2/lab.docx');
  mkdirSync(join(dir, 'Biology', 'Cells'));
  mkdirSync(join(dir, 'Chemistry'));
  utimesSync(join(dir, 'Biology/Enzymes/notes.pdf'), 1000, 1234.5678);
  expect(await scanLibrary(dir)).toEqual({
    courses: [
      {
        folder: 'Biology',
        units: [
          { folder: 'Cells', files: [] },
          {
            folder: 'Enzymes',
            files: [
              { path: 'notes.pdf', bytes: 4, modifiedMs: 1234567 },
              { path: 'week 2/lab.docx', bytes: 1, modifiedMs: expect.any(Number) },
            ],
          },
        ],
      },
      { folder: 'Chemistry', units: [] },
    ],
    looseFiles: 0,
  });
});

it('counts files outside every unit, and leaves out hidden files and links', async () => {
  put('loose.pdf');
  put('Biology/also loose.pdf');
  put('Biology/Deck.key/Data/1.jpg'); // one document on a Mac
  for (const hidden of ['.DS_Store', 'Icon\r', '~$lab.docx', '.git/config']) {
    for (const where of ['', 'Biology/', 'Biology/Enzymes/']) put(where + hidden);
  }
  symlinkSync(tmpdir(), join(dir, 'Linked course'));
  symlinkSync(tmpdir(), join(dir, 'Biology', 'Linked unit'));
  symlinkSync('/etc/hosts', join(dir, 'Biology', 'Enzymes', 'hosts.txt'));
  expect(await scanLibrary(dir)).toEqual({
    courses: [{ folder: 'Biology', units: [{ folder: 'Enzymes', files: [] }] }],
    looseFiles: 3,
  });
});

it('reads an accent stored the Mac way as the same name', async () => {
  put('Biology/Ge\u0301ne\u0301tique/Re\u0301sume\u0301.pdf');
  expect((await unitsOf())[0]).toMatchObject({ folder: 'G\u00e9n\u00e9tique', files: [{ path: 'R\u00e9sum\u00e9.pdf' }] });
});

it('lists two names that differ only in how accents are stored once', async () => {
  put('Biology/Ge\u0301n/a.pdf');
  put('Biology/G\u00e9n/a.pdf');
  expect(await unitsOf()).toHaveLength(1);
});

it('lists what a Mac shows as one document as one file', async () => {
  put('Biology/Cells/Mitosis.key/Index.zip', 'four');
  put('Biology/Cells/Mitosis.key/Data/.hidden.jpg', 'two');
  utimesSync(join(dir, 'Biology/Cells/Mitosis.key/Index.zip'), 2000, 2000);
  utimesSync(join(dir, 'Biology/Cells/Mitosis.key/Data/.hidden.jpg'), 3000, 3000);
  expect((await unitsOf())[0].files).toEqual([{ path: 'Mitosis.key', bytes: 7, modifiedMs: 3_000_000 }]);
});

it('says null for a library folder that is gone, is a file, or cannot be read', async () => {
  expect(await scanLibrary(join(dir, 'gone'))).toBeNull();
  put('file');
  expect(await scanLibrary(join(dir, 'file'))).toBeNull();
  refuse.set(dir, 'EACCES');
  expect(await scanLibrary(dir)).toBeNull();
});

it('marks what is there but cannot be read', async () => {
  put('Art/Color/a.pdf');
  put('Biology/Cells/a.pdf');
  put('Biology/Enzymes/a.pdf');
  put('Biology/Enzymes/week 2/b.pdf');
  put('Biology/Enzymes/c.pdf');
  refuse.set(join(dir, 'Art'), 'EACCES');
  refuse.set(join(dir, 'Biology', 'Cells'), 'EPERM');
  refuse.set(join(dir, 'Biology', 'Enzymes', 'week 2'), 'EIO');
  refuse.set(join(dir, 'Biology', 'Enzymes', 'c.pdf'), 'EIO');
  expect(await scanLibrary(dir)).toMatchObject({
    courses: [
      { folder: 'Art', units: [], unreadable: true },
      {
        folder: 'Biology',
        units: [
          { folder: 'Cells', files: [], unreadable: [''] },
          { folder: 'Enzymes', files: [{ path: 'a.pdf' }], unreadable: ['c.pdf', 'week 2'] },
        ],
      },
    ],
  });
});

it('takes what vanishes during the scan as not there', async () => {
  put('Art/Color/a.pdf');
  put('Biology/Cells/a.pdf');
  put('Biology/Enzymes/a.pdf');
  put('Biology/Enzymes/b.pdf');
  refuse.set(join(dir, 'Art'), 'ENOENT');
  refuse.set(join(dir, 'Biology', 'Cells'), 'ENOENT');
  refuse.set(join(dir, 'Biology', 'Enzymes', 'a.pdf'), 'ENOENT');
  const found = (await scanLibrary(dir))!;
  expect(found.courses).toMatchObject([{ folder: 'Biology', units: [{ folder: 'Enzymes', files: [{ path: 'b.pdf' }] }] }]);
  expect(JSON.stringify(found)).not.toContain('unreadable');
  expect(await pathsIn()).toEqual(['b.pdf']);
});

it('says null if the drive is pulled out halfway, rather than that everything was deleted', async () => {
  put('Biology/Cells/a.pdf');
  put('Biology/Enzymes/a.pdf');
  refuse.set(join(dir, 'Biology', 'Cells'), () => rmSync(dir, { recursive: true }));
  expect(await scanLibrary(dir)).toBeNull();
});

it('keeps a document that is a folder when a file inside it vanishes', async () => {
  put('Biology/Cells/Mitosis.key/Index.zip', 'four');
  put('Biology/Cells/Mitosis.key/Data/1.jpg');
  put('Biology/Cells/Mitosis.key/old/2.jpg');
  refuse.set(join(dir, 'Biology/Cells/Mitosis.key/Data/1.jpg'), 'ENOENT');
  refuse.set(join(dir, 'Biology/Cells/Mitosis.key/old'), 'ENOENT');
  expect((await unitsOf())[0].files).toMatchObject([{ path: 'Mitosis.key', bytes: 4 }]);
  refuse.set(join(dir, 'Biology/Cells/Mitosis.key'), 'ENOENT');
  expect((await unitsOf())[0].files).toEqual([]);
});

it('says how the disk spells what it lists in another way', async () => {
  put('Biology/Enzymes/notes.pdf');
  put('Biology/Ge\u0301ne\u0301tique/Re\u0301sume\u0301/a.pdf');
  const { spelled } = (await scanLibrary(dir))!;
  expect(spelled).toEqual(
    new Map([['Biology/G\u00e9n\u00e9tique/R\u00e9sum\u00e9/a.pdf', join(dir, 'Biology/Ge\u0301ne\u0301tique/Re\u0301sume\u0301/a.pdf')]]),
  );
});
