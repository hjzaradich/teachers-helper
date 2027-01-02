import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORDING } from '../../../shared/capture/shortcut';
import type { IpcInvoke, IpcReply } from '../../../shared/ipc-contract';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { addTask, deleteTask, listTasks, setTaskDone } from '../../repos/tasks';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { addToRoster, createClass, deleteStudent, listStudents, removeStudent } from '../people/classes';
import { deleteNote, listContacts, listNotes, listTags, saveContact, updateNote } from '../people/notes';
import { seedStarters } from '../people/seed';
import type { CaptureShortcut } from './shortcut';
import { registerCapture } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));
const hide = vi.fn();
const fit = vi.fn();
const shortcut = {
  state: () => ({ shortcut: 'Control+Alt+N', shortcutTaken: true }),
  change: vi.fn(() => false),
  pause: vi.fn(),
  resume: vi.fn(),
};

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { fromWebContents: (sender: unknown) => ({ of: sender }) },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const now = new Date('2027-01-08T15:00:00');
const secret = 'correct horse';
let root: string;
let vault: Vault;
let changed: string[][];

const ask = async <K extends keyof IpcInvoke>(channel: K, payload?: IpcInvoke[K][0]) =>
  (await listeners.get(channel)!({ senderFrame: { url: 'app://bundle/capture.html' }, sender: 'page' }, payload)) as IpcReply<IpcInvoke[K][1]>;
const value = async <K extends keyof IpcInvoke>(channel: K, payload?: IpcInvoke[K][0]) => {
  const reply = await ask(channel, payload);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};

const named = (name: string) => ({ name, sortName: name });
const makeClass = (name: string, ...students: string[]) =>
  vault.write((db) => createClass(db, { name, students: students.map(named), schoolOk: true }, now), []).id;
const idOf = (name: string) => vault.read(listStudents).find((s) => s.name === name)!.id;
const praise = () => vault.read(listTags).find((tag) => tag.name === 'Praise')!;
const notes = (id: string) => vault.read((db) => listNotes(db, id));
const contacts = (id: string) => vault.read((db) => listContacts(db, id));
const tasks = () => vault.read(listTasks);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.clearAllMocks();
  root = mkdtempSync(join(tmpdir(), 'th-capture-'));
  const paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  vault = new Vault(paths, { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  await vault.create(secret, 'AAAAAAAAAAAAAAAAAAAAAAAA');
  vault.write((db) => seedStarters(db, now), []);
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  registerCapture({ vault, clock: { now: () => now } } as unknown as FeatureContext, {
    shortcut: shortcut as unknown as CaptureShortcut,
    hide,
    fit,
  });
  changed = [];
  vault.on('changed', (tables) => void changed.push(tables));
});

afterEach(async () => {
  await vault.lock();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('reading a line', () => {
  it('finds the student, the tag and the text', async () => {
    makeClass('P1', 'Ana Ruiz');
    expect(await value('capture:read', { line: 'ana praise helped' })).toEqual({
      who: {
        kind: 'one',
        student: { id: idOf('Ana Ruiz'), name: 'Ana Ruiz', preferredName: '', className: 'P1', practice: false },
      },
      tag: praise(),
      contact: false,
      text: 'Helped',
      named: 'ana',
    });
  });

  it('offers a student in two classes once, and one in no class never', async () => {
    const p1 = makeClass('P1', 'Ana Ruiz', 'Bo Lind');
    const p2 = makeClass('P2');
    const ana = idOf('Ana Ruiz');
    vault.write((db) => addToRoster(db, p2, [{ ...named('Ana Ruiz'), studentId: ana }], now), []);
    vault.write((db) => removeStudent(db, p1, idOf('Bo Lind'), now), []);
    expect((await value('capture:read', { line: 'ana' })).who).toMatchObject({ student: { id: ana, className: 'P1, P2' } });
    expect((await value('capture:read', { line: 'bo' })).who).toEqual({ kind: 'none' });
  });

  it('tells equal names apart by class, and by code in the same class', async () => {
    makeClass('P1', 'Ana Ruiz', 'Ana Ruiz');
    makeClass('P2', 'Ana Ruiz');
    const { who } = await value('capture:read', { line: 'ana ruiz' });
    const codes = vault.read(listStudents).filter((s) => s.classNames[0] === 'P1').map((s) => `P1 (${s.code})`);
    expect(who.kind === 'choose' && who.options.map((s) => s.className).sort()).toEqual([...codes, 'P2'].sort());
  });
});

describe('saving a line', () => {
  let ana: string;
  beforeEach(() => {
    makeClass('P1', 'Ana Ruiz');
    ana = idOf('Ana Ruiz');
    changed = [];
  });
  const saveNote = (text = 'Helped') => value('capture:save', { as: 'note', studentId: ana, tagId: praise().id, text });

  it('saves a note, which can be undone once', async () => {
    const { undoId, savedFor } = await saveNote();
    expect(savedFor).toBe('Ana Ruiz');
    expect(notes(ana)).toMatchObject([{ text: 'Helped', source: 'capture', tag: { name: 'Praise' }, day: '2027-01-08' }]);
    await value('capture:undo', { undoId });
    expect(notes(ana)).toEqual([]);
    expect(changed).toEqual([['note'], ['note']]);
    await expect(value('capture:undo', { undoId })).rejects.toThrow('It is too late to undo that here.');
  });

  it('saves a family contact, which can be undone once', async () => {
    const { undoId, savedFor } = await value('capture:save', { as: 'contact', studentId: ana, tagId: null, text: 'Phoned home' });
    expect(savedFor).toBe('Ana Ruiz');
    expect(contacts(ana)).toMatchObject([{ topic: 'Phoned home', outcome: '', method: null, day: '2027-01-08' }]);
    await value('capture:undo', { undoId });
    expect(contacts(ana)).toEqual([]);
    expect(changed).toEqual([['contact'], ['contact']]);
    await expect(value('capture:undo', { undoId })).rejects.toThrow('It is too late');
  });

  it('saves a task, which can be undone once', async () => {
    const { undoId } = await value('capture:save', { as: 'task', studentId: null, text: ' buy agar ' });
    expect(tasks()).toMatchObject([{ title: 'buy agar', source: 'own', notes: '' }]);
    await value('capture:undo', { undoId });
    expect(tasks()).toEqual([]);
    expect(changed).toEqual([['task'], ['task']]);
    await expect(value('capture:undo', { undoId })).rejects.toThrow('It is too late');
  });

  it('links a task to the student it names, so that it goes with them', async () => {
    const input = { as: 'task', studentId: ana, text: 'ana needs goggles' } as const;
    const { undoId, savedFor } = await value('capture:save', input);
    expect(savedFor).toBe('Ana Ruiz');
    expect(tasks()).toMatchObject([{ title: 'ana needs goggles', link: { kind: 'student', id: ana } }]);
    await value('capture:undo', { undoId });
    expect(tasks()).toEqual([]);

    const again = await value('capture:save', input);
    vault.write((db) => deleteStudent(db, ana), []);
    expect(tasks()).toEqual([]);
    await expect(value('capture:undo', { undoId: again.undoId })).rejects.toThrow('That was deleted already.');
    await expect(value('capture:save', input)).rejects.toThrow(
      'That student is not there any more. Check the line and save it again.',
    );
    expect(tasks()).toEqual([]);
  });

  it('keeps an undo that failed for another reason, to be tried again', async () => {
    const { undoId } = await saveNote();
    vi.spyOn(vault, 'write').mockImplementationOnce(() => {
      throw new Error('disk');
    });
    await expect(value('capture:undo', { undoId })).rejects.toThrow('Something went wrong. Try again.');
    await value('capture:undo', { undoId });
    expect(notes(ana)).toEqual([]);
  });

  it('undoes only the one asked for', async () => {
    const first = await saveNote('First');
    await saveNote('Second');
    await value('capture:undo', { undoId: first.undoId });
    expect(notes(ana).map((note) => note.text)).toEqual(['Second']);
  });

  it('keeps all of a line that is too long for a title', async () => {
    const text = `${'word '.repeat(200)}end`;
    await value('capture:save', { as: 'contact', studentId: ana, tagId: null, text });
    await value('capture:save', { as: 'task', studentId: null, text });
    const [contact] = contacts(ana);
    expect(contact!.outcome).toBe(text);
    expect([...contact!.topic].length).toBeLessThanOrEqual(200);
    expect(contact!.topic).toMatch(/^word .*…$/);
    expect(tasks()[0]!.notes).toBe(text);
    expect([...tasks()[0]!.title].length).toBeLessThanOrEqual(500);
  });

  it('refuses an empty line and one over the length of a note', async () => {
    const all = [
      { as: 'note', studentId: ana, tagId: null },
      { as: 'contact', studentId: ana, tagId: null },
      { as: 'task', studentId: null },
    ] as const;
    for (const input of all) {
      await expect(value('capture:save', { ...input, text: '  ' })).rejects.toThrow('Type something to save first.');
      await expect(value('capture:save', { ...input, text: 'a'.repeat(5001) })).rejects.toThrow(
        'That line is too long. Keep it to 5,000 characters.',
      );
    }
    expect(changed).toEqual([]);
  });

  it('refuses a student who is gone', async () => {
    vault.write((db) => deleteStudent(db, ana), []);
    for (const as of ['note', 'contact'] as const) {
      await expect(value('capture:save', { as, studentId: ana, tagId: null, text: 'Helped' })).rejects.toThrow(
        'That student is not there any more. Choose another one, or press ⌥T to save this as a task.',
      );
    }
  });

  it('says which of two students with one name it was saved for', async () => {
    makeClass('P2', 'Ana Ruiz');
    expect((await saveNote()).savedFor).toBe('Ana Ruiz, P1');
  });

  it('refuses to undo what was edited since', async () => {
    const edited = 'This was changed after it was saved, so it stays.';
    const note = await saveNote();
    vault.write((db) => updateNote(db, { id: notes(ana)[0]!.id, tagId: null, text: 'Helped' }), []);
    await expect(value('capture:undo', { undoId: note.undoId })).rejects.toThrow(edited);
    await expect(value('capture:undo', { undoId: note.undoId })).rejects.toThrow('It is too late');
    expect(notes(ana)).toHaveLength(1);

    const contact = await value('capture:save', { as: 'contact', studentId: ana, tagId: null, text: 'Phoned' });
    vault.write((db) => saveContact(db, { ...contacts(ana)[0]!, outcome: 'Agreed' }, now), []);
    await expect(value('capture:undo', { undoId: contact.undoId })).rejects.toThrow(edited);
    expect(contacts(ana)).toHaveLength(1);

    const task = await value('capture:save', { as: 'task', studentId: null, text: 'Buy agar' });
    vault.write((db) => setTaskDone(db, tasks()[0]!.id, true, now), []);
    await expect(value('capture:undo', { undoId: task.undoId })).rejects.toThrow(edited);
    expect(tasks()).toHaveLength(1);
  });

  it('says so if what it would undo was deleted already', async () => {
    const note = await saveNote();
    vault.write((db) => deleteNote(db, notes(ana)[0]!.id), []);
    await expect(value('capture:undo', { undoId: note.undoId })).rejects.toThrow('That was deleted already.');
    const task = await value('capture:save', { as: 'task', studentId: null, text: 'Buy agar' });
    vault.write((db) => {
      deleteTask(db, tasks()[0]!.id);
      addTask(db, { title: 'Buy agar' }, now);
    }, []);
    await expect(value('capture:undo', { undoId: task.undoId })).rejects.toThrow('That was deleted already.');
    expect(tasks()).toHaveLength(1);
  });

  it('forgets what could be undone at a lock', async () => {
    const { undoId } = await saveNote();
    await vault.lock();
    for (const reply of [await ask('capture:undo', { undoId }), await ask('capture:read', { line: 'ana' })]) {
      expect(reply).toEqual({ ok: false, message: "Teacher's Helper is locked." });
    }
    await vault.unlock(secret);
    await expect(value('capture:undo', { undoId })).rejects.toThrow('It is too late');
    expect(notes(ana)).toHaveLength(1);
  });
});

it('says how things are and closes while locked too', async () => {
  const state = { suggestDictation: false, shortcut: 'Control+Alt+N', shortcutTaken: true };
  expect(await value('capture:state')).toEqual({ locked: false, ...state });
  await vault.lock();
  expect(await value('capture:state')).toEqual({ locked: true, ...state });
  await value('capture:close');
  expect(hide).toHaveBeenCalledOnce();
});

it('passes on the height of the page, while locked too', async () => {
  await vault.lock();
  await value('capture:fit', { height: 210 });
  expect(fit).toHaveBeenCalledExactlyOnceWith('page', 210);
  for (const height of [NaN, Infinity, '210']) {
    expect(await ask('capture:fit', { height } as never)).toMatchObject({ ok: false });
  }
});

it('changes the shortcut, lets go of it while she records one, and takes it back at a lock', async () => {
  expect(await value('capture:setShortcut', { shortcut: 'Control+Alt+J' })).toEqual({ ok: false });
  expect(shortcut.change).toHaveBeenCalledExactlyOnceWith('Control+Alt+J');
  expect(await value('capture:setShortcut', { shortcut: RECORDING })).toEqual({ ok: true });
  expect(shortcut.pause).toHaveBeenCalledExactlyOnceWith({ of: 'page' });
  expect(shortcut.change).toHaveBeenCalledTimes(1);
  await vault.lock();
  expect(shortcut.resume).toHaveBeenCalledOnce();
  expect(await ask('capture:setShortcut', { shortcut: 'Control+Alt+J' })).toMatchObject({ ok: false });
});
