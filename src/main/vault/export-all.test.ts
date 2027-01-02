import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blankLab } from '../../shared/lab-record';
import { saveLab } from '../features/labs/labs';
import { Db } from './db';
import { exportAll as exportWith } from './export-all';
import { migrate } from './migrations';

const now = new Date(2027, 0, 4, 15, 5);
const NAME = "Teacher's Helper export 2027-01-04 1505";
const TABLES = [
  'app_value', 'assignment', 'assignment_class', 'checklist', 'checklist_item', 'checklist_template',
  'checklist_template_item', 'class', 'claude_draft', 'comment', 'comment_use', 'conference_sheet',
  'contact', 'course', 'criterion', 'criterion_score', 'draft', 'enrolment',
  'group_member', 'handoff_batch', 'handoff_job', 'keep_apart', 'lab', 'lab_run',
  'lab_safety', 'lesson_outline', 'level', 'material', 'note', 'note_draft',
  'owned_equipment', 'picked', 'question_set', 'rubric', 'sample', 'school_answer',
  'school_date', 'score', 'seat', 'starter_seed', 'student', 'tag',
  'task', 'unit',
];

let tmp: string;
let db: Db;

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'th-export-'));
  db = await Db.create();
  migrate(db);
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const noSamples = async (): Promise<Uint8Array> => {
  throw new Error('There is no sample to read');
};
const exportAll = (from: Db, dir: string, at: Date, version: string, readSample = noSamples) =>
  exportWith(from, dir, at, version, { readSample, checkOpen: () => {} });

const addLab = (title: string) => saveLab(db, { id: null, content: blankLab(title), unitId: null }, now);

describe('exportAll', () => {
  it('writes every table, a plain database and a readme', async () => {
    db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04T08:00:00Z')");
    const { path, fileCount } = await exportAll(db, tmp, new Date(2027, 0, 4, 15, 5), '0.1.0');
    expect(basename(path)).toBe("Teacher's Helper export 2027-01-04 1505");
    expect(readdirSync(join(path, 'tables')).sort()).toEqual(TABLES.map((name) => `${name}.csv`).sort());
    // The tables, the database and the readme.
    expect(fileCount).toBe(TABLES.length + 2);
    expect(readFileSync(join(path, 'tables/task.csv'), 'utf8')).toBe('\ufeffid,title,due_date,done,created_at,notes,starred,source,unit_id,lab_id,lab_run_id,prep_days_before,done_at,student_id\r\n1,Order yeast,,0,2027-01-04T08:00:00Z,,0,own,,,,,,\r\n');
    expect(readFileSync(join(path, 'database.sqlite')).subarray(0, 15).toString()).toBe('SQLite format 3');
  });

  it('says in the readme what each file is, that it is not encrypted, when and by which version', async () => {
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    const readme = readFileSync(join(path, 'README.txt'), 'utf8');
    for (const part of ['tables/task.csv', 'database.sqlite', 'README.txt', 'not encrypted', '2027-01-04 15:05', '0.1.0']) {
      expect(readme).toContain(part);
    }
  });

  it('says in the readme what the database copy is, and why some cells start with an apostrophe', async () => {
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    const readme = readFileSync(join(path, 'README.txt'), 'utf8');
    expect(readme).toContain('database.sqlite is an exact copy');
    expect(readme).toContain('apostrophe');
    expect(readme).toContain('only a number gets no apostrophe');
  });

  it('writes a header line for a table without rows, and leaves out the tables SQLite keeps for itself', async () => {
    db.run('CREATE TABLE counted(id INTEGER PRIMARY KEY AUTOINCREMENT, zebra TEXT, apple TEXT)');
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    expect(readdirSync(join(path, 'tables')).sort()).toEqual([...TABLES, 'counted'].map((name) => `${name}.csv`).sort());
    expect(readFileSync(join(path, 'tables/counted.csv'), 'utf8')).toBe('\ufeffid,zebra,apple\r\n');
  });

  it('has read everything before it first waits, so the data can be closed from then on', async () => {
    db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04T08:00:00Z')");
    addLab('Enzymes');
    const exporting = exportAll(db, tmp, now, '0.1.0');
    db.close();
    const { path } = await exporting;
    expect(readFileSync(join(path, 'tables/task.csv'), 'utf8')).toContain('Order yeast');
    expect(existsSync(join(path, 'labs/Enzymes.md'))).toBe(true);
  });

  it('never writes into or over what is already there', async () => {
    mkdirSync(join(tmp, NAME));
    writeFileSync(join(tmp, NAME, 'mine.txt'), 'keep');
    writeFileSync(join(tmp, `${NAME} 2`), 'a file with that name');
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    expect(basename(path)).toBe(`${NAME} 3`);
    expect(readdirSync(join(tmp, NAME))).toEqual(['mine.txt']);
    expect(readFileSync(join(tmp, `${NAME} 2`), 'utf8')).toBe('a file with that name');
  });

  it('removes its half-made folder, and only that, when writing fails', async () => {
    mkdirSync(join(tmp, NAME));
    // A name that no file can have.
    db.run('CREATE TABLE "no/such/place"(a)');
    await expect(exportAll(db, tmp, now, '0.1.0')).rejects.toThrow('ENOENT');
    expect(readdirSync(tmp)).toEqual([NAME]);
  });

  it('does not make the chosen folder again if it has gone', async () => {
    const gone = join(tmp, 'unplugged');
    await expect(exportAll(db, gone, now, '0.1.0')).rejects.toThrow('ENOENT');
    expect(existsSync(gone)).toBe(false);
  });

  it('writes a page for each lab, which the readme and the count include', async () => {
    addLab('A/B: "test"');
    addLab('Enzymes');
    const { path, fileCount } = await exportAll(db, tmp, now, '0.1.0');
    expect(readdirSync(join(path, 'labs')).sort()).toEqual(['A B test.md', 'Enzymes.md']);
    expect(readFileSync(join(path, 'labs/Enzymes.md'), 'utf8')).toMatch(/^\ufeff# Enzymes\n/);
    expect(fileCount).toBe(TABLES.length + 4);
    expect(readFileSync(join(path, 'README.txt'), 'utf8')).toMatch(/^labs\/ {2}- {2}one page for each lab/m);
  });

  it('gives labs a file each, also if a Mac would see their names as equal', async () => {
    for (const title of ['Yeast', 'Yeast', 'YEAST', 'Yeast 2', 'Caf\u00e9', 'Cafe\u0301', 'Stra\u00dfe', 'STRASSE']) addLab(title);
    const { path, fileCount } = await exportAll(db, tmp, now, '0.1.0');
    const names = readdirSync(join(path, 'labs'));
    expect(names).toHaveLength(8);
    expect(new Set(names.map((name) => name.normalize('NFC').toUpperCase())).size).toBe(8);
    expect(names).toEqual(expect.arrayContaining(['Yeast.md', 'Yeast 2.md', 'YEAST 3.md']));
    expect(fileCount).toBe(TABLES.length + 2 + 8);
  });

  it.each([
    ['STRASSE', 'STRA\u1e9eE'],
    ['Stra\u00dfe', 'STRA\u1e9eE'],
    ['Yeast', 'Ye\u00adast'],
    ['Yeast', 'Yeast\u200b'],
    ['Heart \u2764', 'Heart \u2764\ufe0f'],
  ])('writes both %j and %j, which are one name to a Mac', async (first, second) => {
    addLab(first);
    addLab(second);
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    const names = readdirSync(join(path, 'labs'));
    expect(names).toHaveLength(2);
    expect(names.filter((name) => name.endsWith(' 2.md'))).toHaveLength(1);
  });

  it('writes everything else if labs cannot be read, and says which ones', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    addLab('Enzymes');
    addLab('Osmosis');
    const { id } = addLab('Secret yeast');
    const { id: half } = addLab('Secret pond');
    const missing = { ...blankLab('Secret pond'), prepSteps: undefined };
    db.run('UPDATE lab SET content = ? WHERE id = ?', ['{"title": "Secret yeast", "topic', id]);
    db.run('UPDATE lab SET content = ? WHERE id = ?', [JSON.stringify(missing), half]);
    const { path, fileCount } = await exportAll(db, tmp, now, '0.1.0');
    expect(readdirSync(join(path, 'labs')).sort()).toEqual(['Enzymes.md', 'Osmosis.md', 'Secret pond.md', 'Secret yeast.md']);
    expect(fileCount).toBe(TABLES.length + 2 + 4);
    expect(existsSync(join(path, 'database.sqlite'))).toBe(true);
    expect(readdirSync(join(path, 'tables'))).toHaveLength(TABLES.length);
    const page = readFileSync(join(path, 'labs/Secret yeast.md'), 'utf8');
    expect(page).toMatch(/^\ufeffThis lab could not be read/);
    expect(page).toContain('\n{"title": "Secret yeast", "topic\n');
    expect(readFileSync(join(path, 'labs/Secret pond.md'), 'utf8')).toContain(JSON.stringify(missing));
    const readme = readFileSync(join(path, 'README.txt'), 'utf8');
    expect(readme).toContain('could not be read');
    expect(readme).toMatch(/^labs\/Secret pond\.md\nlabs\/Secret yeast\.md$/m);
    expect(readme).not.toContain('Enzymes');
    expect(logged).toHaveBeenCalled();
    expect(logged.mock.calls.flat().map(String).join()).not.toMatch(/secret|topic|pond/i);
    logged.mockRestore();
  });

  it('says nothing of unreadable labs if there are none', async () => {
    addLab('Enzymes');
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    expect(readFileSync(join(path, 'README.txt'), 'utf8')).not.toContain('could not be read');
  });

  it('makes no folder for labs, and does not name one, if there are none', async () => {
    const { path } = await exportAll(db, tmp, now, '0.1.0');
    expect(existsSync(join(path, 'labs'))).toBe(false);
    expect(readFileSync(join(path, 'README.txt'), 'utf8')).not.toContain('labs/');
  });
});
