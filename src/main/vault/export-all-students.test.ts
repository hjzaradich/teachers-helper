// What the export writes about students: their pages, the rubrics and the work samples.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveRubric } from '../features/grading/rubrics';
import { PlainError } from '../plain-error';
import { Db } from './db';
import { ExportLeftBehindError, exportAll } from './export-all';
import { migrate } from './migrations';
import { VaultLockedError } from './vault';

const { removal } = vi.hoisted(() => ({ removal: { fails: false } }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const rm: typeof real.rm = async (path, options) => {
    if (removal.fails) throw new Error(`EPERM: ${String(path)}`);
    return real.rm(path, options);
  };
  return { ...real, rm };
});

const now = new Date(2027, 0, 4, 15, 5);
const AT = '2027-01-04T15:00:00.000Z';

let tmp: string;
let db: Db;

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'th-export-students-'));
  db = await Db.create();
  migrate(db);
});

afterEach(() => {
  removal.fails = false;
  vi.restoreAllMocks();
  db.close();
  rmSync(tmp, { recursive: true, force: true });
});

const addClass = (id: string, name = id) =>
  db.run("INSERT INTO class(id, name, position, created_at) VALUES(?, ?, 0, '')", [id, name]);
const addStudent = (code: string, name: string, ...classIds: string[]) => {
  db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES(?, ?, ?, ?, '')", [code, code, name, name]);
  for (const id of classIds) db.run('INSERT INTO enrolment(class_id, student_id) VALUES(?, ?)', [id, code]);
};
const keyOf = (id: string) => Buffer.from(`key of ${id}`.padEnd(32, '#'));
const addSample = (id: string, studentId: string, title: string, type = 'image/jpeg') =>
  db.run("INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES(?, ?, ?, ?, 1, '2027-01-04', ?, ?)", [
    id, studentId, title, type, AT, keyOf(id),
  ]);

const bytesOf = async (id: string): Promise<Uint8Array> => Buffer.from(`bytes of ${id}`);
const run = (readSample = bytesOf) => exportAll(db, tmp, now, '0.3.0', { readSample, checkOpen: () => {} });
const filesIn = (path: string) =>
  readdirSync(path, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(path, name)).isFile()).sort();
const studentFiles = (path: string) => filesIn(path).filter((name) => /^(students|work samples)\//.test(name));
const text = (path: string, name: string) => readFileSync(join(path, name), 'utf8');

describe('students in the export', () => {
  it('writes a page under each class, and counts and lists what it wrote', async () => {
    addClass('a', 'Period 1');
    addClass('b', 'Period 2');
    addStudent('AAAA', 'Ana Ruiz', 'a', 'b');
    addStudent('BBBB', 'Bo Lind', 'b');
    addSample('s1', 'AAAA', 'Enzyme lab');
    addSample('s2', 'AAAA', 'Report', 'application/pdf');
    const { path, fileCount } = await run();
    expect(studentFiles(path)).toEqual([
      'students/Period 1/Ana Ruiz.md',
      'students/Period 2/Ana Ruiz.md',
      'students/Period 2/Bo Lind.md',
      'work samples/Ana Ruiz/Enzyme lab.jpg',
      'work samples/Ana Ruiz/Report.pdf',
    ]);
    expect(text(path, 'work samples/Ana Ruiz/Report.pdf')).toBe('bytes of s2');
    expect(text(path, 'students/Period 1/Ana Ruiz.md')).toMatch(/^\ufeff# Ana Ruiz\n/);
    expect(text(path, 'students/Period 1/Ana Ruiz.md')).toContain('work samples/Ana Ruiz/Enzyme lab.jpg');
    expect(fileCount).toBe(filesIn(path).length);
    const readme = text(path, 'README.txt');
    expect(readme).toMatch(/^students\/ {2}- {2}/m);
    expect(readme).toMatch(/^work samples\/ {2}- {2}/m);
    expect(readme).not.toContain('could not be read');
  });

  it('puts students who are in no class now in a folder of their own', async () => {
    addClass('a', 'Not in a class now');
    addStudent('AAAA', 'Ana Ruiz', 'a');
    addStudent('BBBB', 'Bo Lind', 'a');
    addStudent('CCCC', 'Cy Moss');
    db.run("UPDATE enrolment SET left_on = '2027-01-03' WHERE student_id = 'BBBB'");
    const { path } = await run();
    expect(studentFiles(path)).toEqual([
      'students/Not in a class now 2/Ana Ruiz.md',
      'students/Not in a class now/Bo Lind.md',
      'students/Not in a class now/Cy Moss.md',
    ]);
  });

  it('adds the code to both of two students with one name, on a Mac’s disk', async () => {
    addClass('a', 'Period 1');
    addClass('b', 'Period 2');
    addStudent('AAAA', 'Ana Ruiz', 'a');
    addStudent('BBBB', 'ANA RUIZ', 'b');
    addStudent('CCCC', 'Bo Lind', 'a');
    addSample('s1', 'AAAA', 'Lab');
    addSample('s2', 'BBBB', 'Lab');
    const { path } = await run();
    expect(studentFiles(path)).toEqual([
      'students/Period 1/Ana Ruiz (AAAA).md',
      'students/Period 1/Bo Lind.md',
      'students/Period 2/ANA RUIZ (BBBB).md',
      'work samples/ANA RUIZ (BBBB)/Lab.jpg',
      'work samples/Ana Ruiz (AAAA)/Lab.jpg',
    ]);
  });

  it('numbers classes and samples whose names would be one on a Mac’s disk', async () => {
    addClass('a', 'Bio A/B');
    addClass('b', 'bio a b');
    addStudent('AAAA', 'Ana Ruiz', 'a', 'b');
    addSample('s1', 'AAAA', 'Café');
    addSample('s2', 'AAAA', 'CAFE\u0301');
    addSample('s3', 'AAAA', 'Café', 'application/pdf');
    const { path } = await run();
    expect(readdirSync(join(path, 'students')).map((name) => name.toLowerCase()).sort()).toEqual(['bio a b', 'bio a b 2']);
    const samples = readdirSync(join(path, 'work samples/Ana Ruiz'));
    expect(samples).toHaveLength(3);
    expect(new Set(samples.map((name) => name.normalize('NFD').toLowerCase())).size).toBe(3);
  });

  it.each(['../../outside', '/etc/passwd', '..', '.hidden', '', 'CON', '\u200b', `${'👩🏽‍🔬'.repeat(120)}`, 'x'.repeat(5000)])(
    'keeps %j inside the folder, whatever it names',
    async (name) => {
      addClass('a', name);
      addStudent('AAAA', name, 'a');
      addStudent('BBBB', name, 'a');
      addSample('s1', 'AAAA', name);
      db.run("INSERT INTO rubric(id, title, updated_at) VALUES('r', ?, '')", [name]);
      const { path, fileCount } = await run();
      expect(readdirSync(tmp)).toEqual([relative(tmp, path)]);
      const files = filesIn(path);
      expect(files).toHaveLength(fileCount);
      expect(files.filter((file) => file.startsWith('students/'))).toHaveLength(2);
      for (const part of files.flatMap((file) => file.split('/'))) {
        expect(part).toMatch(/^[^.\s]/);
        expect(part).not.toMatch(/^con\./i);
        expect(Buffer.byteLength(part)).toBeLessThan(200);
      }
    },
  );

  it('leaves out a damaged sample, names it in the readme, and goes on', async () => {
    addClass('a', 'Period 1');
    addStudent('AAAA', 'Ana Ruiz', 'a');
    addStudent('BBBB', 'Bo Lind', 'a');
    addSample('bad', 'AAAA', 'Enzyme lab');
    addSample('good', 'BBBB', 'Cell model');
    const { path, fileCount } = await run(async (id) => {
      if (id === 'bad') throw new PlainError('This work sample could not be opened.');
      return bytesOf(id);
    });
    expect(studentFiles(path)).toEqual([
      'students/Period 1/Ana Ruiz.md',
      'students/Period 1/Bo Lind.md',
      'work samples/Bo Lind/Cell model.jpg',
    ]);
    expect(readdirSync(join(path, 'work samples'))).toEqual(['Bo Lind']);
    expect(text(path, 'README.txt')).toMatch(/could not be read, or were deleted while this export was made.*\n\nwork samples\/Ana Ruiz\/Enzyme lab\.jpg\n/);
    expect(text(path, 'students/Period 1/Ana Ruiz.md')).toContain('could not be read');
    expect(text(path, 'students/Period 1/Ana Ruiz.md')).not.toContain('Enzyme lab.jpg');
    expect(fileCount).toBe(filesIn(path).length);
  });

  it('leaves nothing when a lock ends it between two samples, and needs the data only before its first wait', async () => {
    addStudent('AAAA', 'Ana Ruiz');
    addSample('s1', 'AAAA', 'One');
    addSample('s2', 'AAAA', 'Two');
    const asked: string[] = [];
    const exporting = run(async (id) => {
      asked.push(id);
      if (asked.length === 2) {
        expect(filesIn(tmp).some((name) => name.endsWith('.jpg'))).toBe(true);
        throw new VaultLockedError();
      }
      return bytesOf(id);
    });
    db.close();
    await expect(exporting).rejects.toThrow(VaultLockedError);
    expect(asked).toHaveLength(2);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('reads one sample at a time', async () => {
    addStudent('AAAA', 'Ana Ruiz');
    for (const id of ['s1', 's2', 's3']) addSample(id, 'AAAA', id);
    let open = 0;
    await run(async (id) => {
      expect(++open).toBe(1);
      await new Promise((done) => setTimeout(done, 5));
      open--;
      return bytesOf(id);
    });
  });

  it('has the key of no sample in any file, and leaves the ones in the app alone', async () => {
    addStudent('AAAA', 'Ana Ruiz');
    for (let i = 0; i < 200; i++) addSample(`s${i}`, 'AAAA', `Sample ${i}`);
    const { path } = await run();
    for (const name of filesIn(path)) {
      const bytes = readFileSync(join(path, name));
      expect(bytes.includes('key of s')).toBe(false);
      expect(bytes.includes(keyOf('s1').toString('hex'))).toBe(false);
    }
    expect(text(path, 'tables/sample.csv').split('\r\n')[0]).toBe('\ufeffid,student_id,assignment_id,title,type,bytes,day,at');
    expect(text(path, 'README.txt')).toMatch(/exact copy of the data, apart from one thing[^]*keys/);
    expect(Buffer.from(db.get<{ key: Uint8Array }>("SELECT key FROM sample WHERE id = 's1'")!.key)).toEqual(keyOf('s1'));
    const copy = await Db.open(readFileSync(join(path, 'database.sqlite')));
    expect(copy.get('SELECT count(*) AS n, max(length(key)) AS longest FROM sample')).toEqual({ n: 200, longest: 0 });
    expect(copy.get('SELECT name FROM student')).toEqual({ name: 'Ana Ruiz' });
    copy.close();
  });

  it('logs no name when it fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    addStudent('AAAA', 'Ana Ruiz');
    addSample('s1', 'AAAA', 'Enzyme lab');
    await expect(run(async () => Promise.reject(new VaultLockedError()))).rejects.toThrow();
    expect(logged).not.toHaveBeenCalled();
  });

  it('says so, without a path, if the folder cannot be removed', async () => {
    addStudent('AAAA', 'Ana Ruiz');
    addSample('s1', 'AAAA', 'Enzyme lab');
    removal.fails = true;
    const failed = await run(async () => Promise.reject(new VaultLockedError())).catch((error: Error) => error);
    expect(failed).toBeInstanceOf(ExportLeftBehindError);
    expect((failed as Error).cause).toBeInstanceOf(VaultLockedError);
    expect((failed as ExportLeftBehindError).removal).toMatchObject({ message: expect.stringContaining('EPERM') });
    expect((failed as Error).message).not.toContain(tmp);
  });

  it('makes no folder for what there is none of', async () => {
    const { path } = await run();
    expect(readdirSync(path).sort()).toEqual(['README.txt', 'database.sqlite', 'tables']);
    expect(text(path, 'README.txt')).not.toMatch(/^(students|rubrics|work samples)\//m);
  });
});

describe('rubrics in the export', () => {
  const rubric = (title: string, description = 'All of it') =>
    saveRubric(
      db,
      {
        id: null,
        title,
        criteria: [
          { id: null, name: 'Data', weight: 2, levels: [{ id: null, points: 4, description }, { id: null, points: 1, description: '# Some' }] },
        ],
      },
      now,
    ).id;
  const assign = (id: string, rubricId: string) => {
    db.run("INSERT INTO assignment(id, title, day, created_at) VALUES(?, ?, '2027-01-04', '')", [id, `Work ${id}`]);
    db.run('UPDATE rubric SET assignment_id = ? WHERE id = ?', [id, rubricId]);
  };

  it('writes one page for each, also with one title', async () => {
    rubric('Lab report');
    rubric('LAB REPORT', 'Other');
    db.run("UPDATE rubric SET draft = 1 WHERE title = 'Lab report'");
    const { path, fileCount } = await run();
    expect(readdirSync(join(path, 'rubrics'))).toHaveLength(2);
    expect(text(path, 'rubrics/Lab report.md')).toBe(
      '\ufeffDraft, not yet verified by you.\n\n# Lab report\n\n## Data (weight 2)\n\n- 4 points: All of it\n- 1 point: # Some\n',
    );
    expect(text(path, 'README.txt')).toMatch(/^rubrics\/ {2}- {2}/m);
    expect(fileCount).toBe(filesIn(path).length);
  });

  it('writes the one of an assignment only if it is not the same as one that is there', async () => {
    rubric('Lab report');
    assign('same', rubric('Lab report'));
    assign('b', rubric('Lab report', 'As it was'));
    assign('c', rubric('Lab report', 'As it was'));
    const { path } = await run();
    expect(readdirSync(join(path, 'rubrics')).sort()).toEqual(['Lab report 2.md', 'Lab report.md']);
    expect(text(path, 'rubrics/Lab report 2.md')).toContain('\n\n- Used for: Work b\n- Used for: Work c\n\n');
    expect(text(path, 'rubrics/Lab report.md')).not.toContain('Used for');
    expect(existsSync(join(path, 'students'))).toBe(false);
  });
});
