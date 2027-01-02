// Nothing about a student goes to Claude. First by looking at every byte of a request made while the practice classes are
// there, and then by looking at the code: what makes requests may not name the tables, or the features, that know students.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ask } from '../../../shared/contract/handoff';
import { practiceClasses } from '../../content/practice';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { requestSchema } from '../../handoff/formats';
import { JOB_TYPES } from '../../handoff/job-types';
import { sampleAnswer } from '../../handoff/samples';
import { resolvePaths } from '../../paths';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { Vault } from '../../vault/vault';
import type { FeatureContext, TeachingFiles } from '../context';
import { loadPractice, planSamples } from '../people/practice';
import { seedStarters } from '../people/seed';
import { buildJob } from './ask';
import { HandoffEngine } from './engine';
import { HandoffFolder } from './folder';
import { addJob, newJobId } from './store';
import { topicLabels } from './topic-labels';

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: () => {} },
}));

const now = new Date(2027, 0, 8, 15);
const UNIT = 'Enzymes';
const DIRECTIONS = 'Build a model of a cell membrane. Show two proteins.';

let root: string;
let dir: string;
let vault: Vault;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'th-no-students-'));
  dir = join(root, 'hand-off');
  mkdirSync(dir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  await vault.create('correct horse', generateRecoveryCode());
});
afterEach(async () => {
  await vault.lock();
  rmSync(root, { recursive: true, force: true });
});

const files = {
  textOf: async (id: string) => ({ text: `The text of ${id}.`, complete: true }),
  pathOf: async (id: string) => {
    const path = join(root, `${id}.docx`);
    writeFileSync(path, `The file ${id} itself.`);
    return { path, name: `${id}.docx`, bytes: 1 };
  },
} as unknown as TeachingFiles;

/** Every way to ask, with all there is to tick. */
const asks = (): Ask[] => [
  {
    type: 'lab-draft', unitId: 'u',
    input: {
      unit: UNIT, idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
      equipment: ['Goggles'], budgetPerGroup: 3, notes: 'Keep it short.',
    },
  },
  {
    type: 'lesson-outline', unitId: 'u', materialIds: ['m1', 'm2'],
    input: { topic: 'Enzymes', unit: UNIT, classMinutes: 50, days: 2, misconceptions: misconceptions(), notes: 'Keep it short.' },
  },
  { type: 'question-set', unitId: 'u', input: { unit: UNIT, topic: 'Enzymes', hooks: 3, checkIns: 8, notes: 'Keep it short.' } },
  { type: 'slide-deck', unitId: 'u', outlineId: 'o', day: null, maxSlides: 20, notes: 'Keep it short.' },
  { type: 'rubric-draft', unitId: 'u', input: rubric(DIRECTIONS), materialId: null, sendFile: false },
  { type: 'rubric-draft', unitId: 'u', input: rubric(''), materialId: 'm1', sendFile: true },
];
const rubric = (directions: string) => ({ assignment: 'Cell model', directions, levelsPerCriterion: 4, totalPoints: 100, notes: 'Keep it short.' });
/** What she can tick for an outline: the topics of her comment bank. */
const misconceptions = () => vault.read((db) => topicLabels(db, 'u')).slice(0, 20);

/** All files below a folder, each with its path, as one text. */
const everythingIn = (folder: string): string =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${join(entry.parentPath, entry.name).slice(folder.length)}\n${readFileSync(join(entry.parentPath, entry.name), 'utf8')}`)
    .join('\n');

const holdsWord = (text: string, word: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text);

it('no request holds a name or a code of a student', async () => {
  const outline = (sampleAnswer('lesson-outline')!.jobs[0] as { output: unknown }).output;
  const students = vault.write((db) => {
    seedStarters(db, now);
    loadPractice(db, practiceClasses, planSamples(practiceClasses, (png) => png), '2027-01-08', now);
    db.run("INSERT INTO course(id, name, folder, position) VALUES('c', 'Biology', 'Biology', 0)");
    db.run("INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', ?, 'Enzymes', 0)", [UNIT]);
    for (const id of ['m1', 'm2']) {
      db.run("INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES(?, 'u', ?, 'other', 1, 1)", [id, `${id}.docx`]);
    }
    db.run("INSERT INTO lesson_outline(id, unit_id, title, content, created_at, updated_at) VALUES('o', 'u', 'Enzymes', ?, '', '')", [JSON.stringify(outline)]);
    return db.all<{ name: string; code: string; preferred: string }>('SELECT name, code, preferred_name AS preferred FROM student');
  }, []);
  expect(students.length).toBeGreaterThan(20);
  expect(misconceptions().length).toBeGreaterThan(0);

  const ids: string[] = [];
  for (const ask of asks()) {
    const made = await buildJob(ask, newJobId(), { vault, files });
    ids.push(vault.write((db) => addJob(db, made, now), []));
  }

  const engine = new HandoffEngine({
    ctx: { vault, clock: { now: () => now }, settings: { get: () => ({ handoffDir: dir }), onChange: () => {} }, onDay: () => {} } as unknown as FeatureContext,
    files,
    folderAt: (place) => new HandoffFolder({ dir: () => place, onResult: async () => false, onProblem: () => {} }),
  });
  await engine.send(ids);

  const [batch] = readdirSync(join(dir, 'requests'));
  const requestFile = join(dir, 'requests', batch!, 'request.json');
  const { jobs } = requestSchema.parse(JSON.parse(readFileSync(requestFile, 'utf8')));
  expect([...new Set(jobs.map(({ type }) => type))].sort()).toEqual(Object.keys(JOB_TYPES).sort());

  const sent = everythingIn(dir);
  expect(jobs.length).toBe(asks().length);
  for (const text of ['The text of m2.', DIRECTIONS, 'The file m1 itself.', ...misconceptions()]) expect(sent).toContain(text);
  // The fixed words are the same whoever is in her classes.
  const own = jobs.reduce((text, { instructions }) => text.replaceAll(JSON.stringify(instructions).slice(1, -1), ''), sent);
  expect(own.length).toBeLessThan(sent.length);
  for (const { name, code, preferred } of students) {
    expect(sent.includes(name), name).toBe(false);
    expect(holdsWord(sent, code), code).toBe(false);
    if (preferred) expect(holdsWord(own, preferred), preferred).toBe(false);
  }
});

describe('the code that makes requests and keeps drafts', () => {
  const sources = ['handoff', 'plans'].flatMap((feature) =>
    readdirSync(join(__dirname, '..', feature), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.ts$/.test(file) && !/\.test\.ts$/.test(file))
      .map((file) => ({ file: `${feature}/${file}`, text: readFileSync(join(__dirname, '..', feature, file), 'utf8') })),
  );

  it('uses no table that leads to a student', async () => {
    const db = await Db.create();
    migrate(db);
    const references = db
      .all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .flatMap(({ name }) => db.all<{ target: string }>('SELECT "table" AS target FROM pragma_foreign_key_list(?)', [name]).map(({ target }) => ({ name, target })));
    const tables = new Set(['student']);
    // A set grows while it is walked, so what leads to one of these is found too.
    for (const table of tables) for (const { name, target } of references) if (target === table && name !== 'task') tables.add(name);
    expect([...tables]).toEqual(expect.arrayContaining(['note', 'contact', 'criterion_score', 'sample', 'seat', 'comment_use']));

    const used = new RegExp(`\\b(?:FROM|JOIN|INTO|UPDATE)\\s+["\`]?(${[...tables].join('|')})\\b`, 'i');
    expect(sources.length).toBeGreaterThan(15);
    for (const { file, text } of sources) expect(used.exec(text)?.[0], file).toBeUndefined();
  });

  it('takes nothing from the features that know students, but for the one that adds a rubric', () => {
    const found = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/^import\s([^;]*?)\sfrom\s+'([^']+)'|import\('([^']+)'\)/gm)]
        .filter(([, , from, later]) => /(^|\/)(people|capture|grading|samples|conference|class-view)(\/|$)/.test((from ?? later)!))
        .map(([, names]) => `${file}: ${names}`),
    );
    expect(found.filter((one) => one !== 'handoff/approve-rubric.ts: { addClaudeRubric }')).toEqual([]);
  });
});
