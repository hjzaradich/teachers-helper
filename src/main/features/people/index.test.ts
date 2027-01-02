import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcInvoke, IpcReply } from '../../../shared/ipc-contract';
import { practiceClasses } from '../../content/practice';
import { configureIpc } from '../../ipc/register';
import { keepDraft } from '../../repos/drafts';
import { resolvePaths } from '../../paths';
import type { PrintDoc } from '../../printing/printer';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerPeople } from '.';
import { loadPractice, planSamples } from './practice';
import { seedStarters } from './seed';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  nativeImage: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

let root: string;
let vault: Vault;
let changed: string[][];
let steps: string[];
let held: Promise<unknown>[];
let removing: () => void;
let printed: { title: string; to: string }[];
let time: Date;

const ask = async <K extends keyof IpcInvoke>(channel: K, payload?: unknown) =>
  (await listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload)) as IpcReply<IpcInvoke[K][1]>;
const value = async <K extends keyof IpcInvoke>(channel: K, payload?: unknown) => {
  const reply = await ask(channel, payload);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-people-'));
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  await vault.create('correct horse', 'AAAAAAAAAAAAAAAAAAAAAAAA');
  changed = [];
  steps = [];
  printed = [];
  held = [];
  removing = () => {};
  time = new Date('2027-01-08T15:00:00');
  const write = vault.write.bind(vault);
  vi.spyOn(vault, 'write').mockImplementation((fn, tables) => {
    changed.push(tables);
    steps.push('rows');
    return write(fn, tables);
  });
  const flush = vault.flush.bind(vault);
  vi.spyOn(vault, 'flush').mockImplementation(async () => {
    await flush();
    steps.push('flushed');
  });
  configureIpc({ isUnlocked: () => true });
  registerPeople({
    vault,
    clock: { now: () => time },
    paths: resolvePaths(join(root, 'user'), join(root, 'documents')),
    onDay: () => {},
    holdQuit: (work: Promise<unknown>) => (held.push(work), work),
    attachments: {
      write: async () => {},
      remove: async (ids: string[]) => {
        removing();
        steps.push(`files ${ids.join()}`);
      },
    },
    printer: {
      output: async (doc: PrintDoc, to: string) => {
        printed.push({ title: doc.title, to });
        return { savedAs: null };
      },
    },
  } as unknown as FeatureContext);
});

afterEach(async () => {
  await vault.lock();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const typed = { name: 'Ana Ruiz', sortName: 'Ruiz, Ana' };
const makeClass = async (name = 'P1') =>
  (await value('classes:create', { name, students: [typed], schoolOk: true })).id;
const onlyStudent = async () => (await value('students:list'))[0]!.id;
const addSample = (studentId: string) =>
  vault.write(
    (db) =>
      db.run(
        `INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES('sm', ?, 'Graph', 'image/jpeg', 1, '', '', x'00')`,
        [studentId],
      ),
    ['sample'],
  );

describe('the people channels', () => {
  it('makes a class, tells the screens, and remembers the confirmation', async () => {
    expect(await value('classes:schoolOk')).toBe(false);
    const id = await makeClass();
    expect(await value('classes:schoolOk')).toBe(true);
    expect(changed[0]).toEqual(expect.arrayContaining(['class', 'student', 'enrolment', 'app_value']));
    expect(await value('classes:get', { id })).toMatchObject({ info: { name: 'P1' }, students: [typed], former: [] });
    expect(await value('classes:list')).toMatchObject([{ id, students: 1 }]);
  });

  it('enrols by id, removes, and renames', async () => {
    const id = await makeClass();
    const other = (await value('classes:create', { name: 'P2', students: [], schoolOk: false })).id;
    const studentId = await onlyStudent();
    await value('classes:addStudents', { id: other, students: [{ ...typed, studentId }] });
    await value('classes:removeStudent', { id, studentId });
    await value('classes:rename', { id, name: 'Period 1' });
    await value('students:update', { id: studentId, name: 'Ana Ruiz', sortName: 'Ruiz, Ana', preferredName: 'Annie', pronunciation: '' });
    expect(await value('students:get', { id: studentId })).toMatchObject({ preferredName: 'Annie', classes: [{ id: other, name: 'P2' }] });
    expect((await value('classes:get', { id })).former).toHaveLength(1);
  });

  it.each(['classes:delete', 'students:delete'] as const)('%s removes rows, saves, and only then the files', async (channel) => {
    const classId = await makeClass();
    const studentId = await onlyStudent();
    addSample(studentId);
    steps.length = 0;
    await value(channel, { id: channel === 'classes:delete' ? classId : studentId });
    expect(steps).toEqual(['rows', 'flushed', 'files sm']);
    expect(held).toHaveLength(1); // a quit waits for it
    expect(await value('students:list')).toEqual([]);
  });

  it('says that only a file was left, and not that the deletion failed', async () => {
    await makeClass();
    const studentId = await onlyStudent();
    addSample(studentId);
    removing = () => {
      throw Object.assign(new Error('no'), { code: 'EACCES' });
    };
    expect(await ask('students:delete', { id: studentId })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^That is deleted, but the encrypted file of a work sample could not be removed yet\./),
    });
    expect(await value('students:list')).toEqual([]);
  });

  it('keeps and gives back what is typed, telling only of the draft', async () => {
    const draft = { name: 'P1', form: { pasted: 'Ana', edits: { 'Ana#0': { same: { name: 'ana', id: null } } } } };
    await value('classes:setDraft', { classId: null, draft });
    expect(changed).toEqual([['draft']]);
    expect(await value('classes:getDraft', { classId: null })).toEqual(draft);
    await makeClass();
    expect(await value('classes:getDraft', { classId: null })).toBeNull();
    expect(changed[1]).toContain('draft');
  });

  it('prints the code list', async () => {
    const id = await makeClass();
    expect(await value('classes:printCodes', { id, to: 'file' })).toEqual({ savedAs: null });
    expect(printed).toEqual([{ title: 'Code list, P1', to: 'file' }]);
  });

  it('refuses a request of the wrong shape', async () => {
    expect(await ask('classes:create', { name: 'P1', students: [{ name: 'A' }], schoolOk: true })).toMatchObject({ ok: false });
  });
});

describe('notes and contacts', () => {
  let student: string;
  beforeEach(async () => {
    await makeClass();
    student = await onlyStudent();
  });

  const addNote = (source = 'page') =>
    value('notes:add', { studentId: student, tagId: null, text: 'Neat bench.', source });
  const draft = () => value('notes:getDraft', { studentId: student });
  const keep = () => value('notes:setDraft', { studentId: student, text: 'Half', tagId: null });

  it('drops the draft when the note is saved from a form, and not for a quick capture', async () => {
    await keep();
    await addNote('capture');
    expect(await draft()).toEqual({ text: 'Half', tagId: null });
    await addNote('seat');
    expect(await draft()).toBeNull();
  });

  it('brings a deleted note and contact back', async () => {
    const note = await addNote();
    const { id } = await value('contacts:save', {
      id: null, studentId: student, method: null, topic: 'Lab', outcome: '', day: '',
    });
    await value('notes:delete', { id: note.id });
    await value('contacts:delete', { id });
    expect(await value('students:timeline', { id: student })).toEqual([]);
    await value('notes:undoDelete', { id: note.id });
    await value('contacts:undoDelete', { id });
    expect((await value('students:timeline', { id: student })).map((e) => e.kind).sort()).toEqual(['contact', 'note']);
  });

  const tooLate = { ok: false, message: 'It is too late to undo. The note stays deleted.' };

  it('forgets what was deleted at a lock', async () => {
    const note = await addNote();
    await value('notes:delete', { id: note.id });
    await vault.lock();
    await vault.unlock('correct horse');
    expect(await ask('notes:undoDelete', { id: note.id })).toEqual(tooLate);
  });

  it('forgets what was deleted when the student is deleted', async () => {
    const note = await addNote();
    await value('notes:delete', { id: note.id });
    await value('students:delete', { id: student });
    expect(await ask('notes:undoDelete', { id: note.id })).toEqual(tooLate);
  });

  it('says so when a contact cannot be brought back', async () => {
    expect(await ask('contacts:undoDelete', { id: 'none' })).toEqual({
      ok: false, message: 'It is too late to undo. The contact stays deleted.',
    });
  });
});

describe('drafts of short forms', () => {
  let student: string;
  beforeEach(async () => {
    await makeClass();
    student = await onlyStudent();
  });

  const fields = { topic: 'Goggles' };
  const keep = (form: string, studentId: string | null) => value('people:setDraft', { form, studentId, fields });
  const kept = (form: string, studentId: string | null) => value('people:getDraft', { form, studentId });
  const draftKeys = () => vault.read((db) => db.all<{ key: string }>('SELECT key FROM draft').map((d) => d.key));

  it('keeps one for each form and student, until it is dropped', async () => {
    await keep('contact', student);
    await keep('tag', null);
    expect(await kept('contact', student)).toEqual(fields);
    expect(await kept('tag', null)).toEqual(fields);
    expect(await kept('task', student)).toBeNull();
    await value('people:setDraft', { form: 'contact', studentId: student, fields: null });
    expect(await kept('contact', student)).toBeNull();
  });

  it('keeps nothing for a student who is not there', async () => {
    await keep('task', 'nobody');
    expect(draftKeys()).toEqual([]);
  });

  it('refuses too many fields, or a field far too long', async () => {
    const set = (given: Record<string, string>) =>
      ask('people:setDraft', { form: 'tag', studentId: null, fields: given });
    expect((await set(Object.fromEntries([...'abcdefghi'].map((k) => [k, ''])))).ok).toBe(false);
    expect((await set({ name: 'a'.repeat(10_001) })).ok).toBe(false);
    expect(draftKeys()).toEqual([]);
  });

  it('goes with its student', async () => {
    await keep('contact', student);
    await value('students:delete', { id: student });
    expect(draftKeys()).toEqual([]);
  });

  it('goes with the practice class, and so do names typed for a practice class', async () => {
    vault.write((db) => {
      db.run("INSERT INTO class(id, name, position, practice, created_at) VALUES('pc', 'Practice 1', 9, 1, '')");
      db.run("INSERT INTO student(id, code, name, sort_name, practice, created_at) VALUES('ps', 'PPPP', 'Bo Lind', '', 1, '')");
      keepDraft(db, 'roster:pc', '{}', new Date());
      keepDraft(db, 'roster:new', '{}', new Date());
    }, ['draft']);
    await keep('contact', 'ps');
    await keep('task', student);
    await value('practice:remove');
    expect(draftKeys().sort()).toEqual([`people:task:${student}`, 'roster:new']);
  });
});

describe('finding notes and who has none', () => {
  it('counts local days from the clock, also across a change to summer time', async () => {
    vi.stubEnv('TZ', 'America/New_York');
    const classId = await makeClass();
    const studentId = await onlyStudent();
    time = new Date('2027-03-13T23:30:00');
    await value('notes:add', { studentId, tagId: null, text: 'Seen', source: 'page' });
    // Seven times 24 hours before this is still March 12.
    time = new Date('2027-03-20T00:30:00');
    changed = [];
    await value('notes:setUnnoticedDays', { days: 7 });
    expect(changed).toEqual([['app_value']]);
    expect(await value('notes:unnoticed', { classId })).toEqual({ days: 7, students: [] });
    time = new Date('2027-03-21T00:30:00');
    expect((await value('notes:unnoticed', { classId })).students).toMatchObject([{ lastNoteDay: '2027-03-13' }]);
    expect(await ask('notes:setUnnoticedDays', { days: 121 })).toEqual({ ok: false, message: 'Choose from 1 to 120 days.' });
  });

  it('answers a search', async () => {
    await makeClass();
    await value('notes:add', { studentId: await onlyStudent(), tagId: null, text: 'Seen', source: 'page' });
    const found = await value('notes:search', { text: 'seen', tagId: null, classId: null, from: null, to: null });
    expect(found).toMatchObject({ more: false, notes: [{ text: 'Seen', studentName: 'Ana Ruiz' }] });
  });
});

describe('what is saved takes its draft with it', () => {
  let classId: string;
  beforeEach(async () => {
    classId = await makeClass();
  });
  const keys = () => vault.read((db) => db.all<{ key: string }>('SELECT key FROM draft').map((d) => d.key));
  const keep = (form: string, studentId: string | null) =>
    value('people:setDraft', { form, studentId, fields: { topic: 'Half' } });

  it('drops the draft of a contact in the step that saves it', async () => {
    const studentId = await onlyStudent();
    await keep('contact', studentId);
    changed = [];
    await value('contacts:save', { id: null, studentId, method: null, topic: 'Lab', outcome: '', day: '' });
    expect(keys()).toEqual([]);
    expect(changed).toEqual([['contact', 'draft']]);
  });

  it('drops the draft of a new tag in the step that saves it', async () => {
    await keep('tag', null);
    changed = [];
    await value('tags:save', { id: null, name: 'Curiosity', tone: 'neutral' });
    expect(keys()).toEqual([]);
    expect(changed).toEqual([expect.arrayContaining(['tag', 'draft'])]);
  });

  const roster = { name: '', form: { pasted: 'Bo Lind', edits: {} } };
  const keptNames = () => value('classes:getDraft', { classId });

  it('drops the names to add in the step that adds them', async () => {
    await value('classes:setDraft', { classId, draft: roster });
    changed = [];
    await value('classes:addStudents', { id: classId, students: [{ name: 'Bo Lind', sortName: 'Lind, Bo' }] });
    expect(await keptNames()).toBeNull();
    expect(changed).toEqual([expect.arrayContaining(['enrolment', 'draft'])]);
  });

  it('keeps the names to add when a student who left is added back', async () => {
    const studentId = await onlyStudent();
    await value('classes:removeStudent', { id: classId, studentId });
    await value('classes:setDraft', { classId, draft: roster });
    await value('classes:addStudents', { id: classId, students: [{ ...typed, studentId }] });
    expect(await keptNames()).toEqual(roster);
  });
});

describe('more names than can be added at once', () => {
  const many = Array.from({ length: 501 }, (_, i) => ({ name: `Made Up ${i}`, sortName: '' }));
  const refused = {
    ok: false,
    message: 'You can add 500 names at a time. Save the first 500, then add the rest with Add students.',
  };

  it('is said in words, and adds nobody', async () => {
    expect(await ask('classes:create', { name: 'P1', students: many, schoolOk: true })).toEqual(refused);
    expect(await value('classes:list')).toEqual([]);
    const id = await makeClass();
    expect(await ask('classes:addStudents', { id, students: many })).toEqual(refused);
    expect(await value('students:list')).toHaveLength(1);
    expect((await ask('classes:addStudents', { id, students: many.slice(1) })).ok).toBe(true);
  });
});

describe('the screens are told of every table that changes', () => {
  /** Everything in each table, to see which ones a step has touched. */
  const contents = () =>
    vault.read((db) =>
      Object.fromEntries(
        db
          .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
          .map(({ name }) => [name, inspect(db.all(`SELECT * FROM "${name}"`), { depth: 3, maxArrayLength: null })]),
      ),
    );
  const uncovered = async (step: () => Promise<unknown>) => {
    const before = contents();
    changed = [];
    await step();
    const after = contents();
    const touched = Object.keys(after).filter((table) => before[table] !== after[table]);
    expect(touched.length).toBeGreaterThan(0);
    return touched.filter((table) => !changed.flat().includes(table));
  };

  /** The practice class, and with it something in nearly every table about a class or a student. */
  const practice = async () => {
    vault.write((db) => {
      seedStarters(db, time);
      loadPractice(db, practiceClasses, planSamples(practiceClasses, () => Buffer.from('jpeg')), '2027-01-08', time);
    }, []);
    const [first] = await value('classes:list');
    const { students } = await value('classes:get', { id: first!.id });
    const studentId = students[0]!.id;
    vault.write((db) => {
      db.run("INSERT INTO picked(class_id, student_id, position) VALUES(?, ?, 99)", [first!.id, studentId]);
      db.run('INSERT INTO group_member(class_id, student_id, group_no) VALUES(?, ?, 1)', [first!.id, studentId]);
      db.run("INSERT INTO task(id, title, created_at, student_id) VALUES('t1', 'Call', '', ?)", [studentId]);
    }, []);
    await value('notes:setDraft', { studentId, text: 'Half', tagId: null });
    await value('people:setDraft', { form: 'contact', studentId, fields: { topic: 'Half' } });
    return { classId: first!.id, studentId };
  };

  it('when a class is deleted', async () => {
    const { classId } = await practice();
    for (const each of await value('classes:list')) {
      expect(await uncovered(() => value('classes:delete', { id: each.id })), each.name).toEqual([]);
    }
    expect(classId).toBeTruthy();
  });

  it('when a roster changes', async () => {
    const { classId, studentId } = await practice();
    const draft = { name: '', form: { pasted: 'Bo Lind', edits: {} } };
    await value('classes:setDraft', { classId, draft });
    const add = () => value('classes:addStudents', { id: classId, students: [{ name: 'Bo Lind', sortName: '' }] });
    expect(await uncovered(add)).toEqual([]);
    expect(await uncovered(() => value('classes:removeStudent', { id: classId, studentId }))).toEqual([]);
    const back = () => value('classes:addStudents', { id: classId, students: [{ ...typed, studentId }] });
    expect(await uncovered(back)).toEqual([]);
  });
});
