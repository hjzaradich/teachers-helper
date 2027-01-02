import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASS_VIEW_CHANNELS } from '../../../shared/contract/class-view';
import { FIRST_ROLES } from '../../../shared/class-view/roles';
import type { IpcInvoke, IpcReply } from '../../../shared/ipc-contract';
import { shownNames } from '../../../shared/people/names';
import { classViewState } from '../../class-view-state';
import { practiceClasses } from '../../content/practice';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { addStudents, createClass, deleteClass, deleteStudent, getClass, listClasses, removeStudent, setSeat } from '../people/classes';
import { loadPractice, planSamples } from '../people/practice';
import { seedStarters } from '../people/seed';
import { registerClassView } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  powerSaveBlocker: { start: () => 1, stop: () => {} },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const now = new Date('2027-01-08T15:00:00');
const GONE = 'That class is not there any more. Go back to Classes.';
const OFF = 'Class view is not on for this class. Open it again.';
const fours = { by: 'size', size: 4 } as const;
let root: string;
let vault: Vault;
let classView: FeatureContext['classView'];
let holds: (() => boolean)[];

const ask = async <K extends keyof IpcInvoke>(channel: K, payload?: IpcInvoke[K][0]) =>
  (await listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload)) as IpcReply<IpcInvoke[K][1]>;
const value = async <K extends keyof IpcInvoke>(channel: K, payload?: IpcInvoke[K][0]) => {
  const reply = await ask(channel, payload);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};

/** A class of made-up students, and their ids in the order given. */
function makeClass(name: string, ...names: string[]) {
  const students = names.map((each) => ({ name: each, sortName: each }));
  const { id } = vault.write((db) => createClass(db, { name, students, schoolOk: true }, now), []);
  const roster = vault.read((db) => getClass(db, id)).students;
  return { id, ids: names.map((each) => roster.find((student) => student.name === each)!.id) };
}
const leaves = (classId: string, studentId: string) => vault.write((db) => removeStudent(db, classId, studentId, now), []);
const returns = (classId: string, studentId: string) =>
  vault.write((db) => addStudents(db, classId, [{ name: 'x', sortName: '', studentId }], now), []);
const keepApart = (classId: string, pairs: [string, string][], roles: string[] = []) =>
  value('classView:setPrivate', { classId, keepApart: pairs, roles });
const sorted = (pairs: [string, string][]) => pairs.map((pair) => [...pair].sort());

function loadPracticeClasses() {
  vault.write((db) => {
    seedStarters(db, now);
    loadPractice(db, practiceClasses, planSamples(practiceClasses, (png) => png), '2027-01-08', now);
  }, []);
  return vault.read(listClasses);
}

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-class-view-'));
  const paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  vault = new Vault(paths, { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  await vault.create('correct horse', 'AAAAAAAAAAAAAAAAAAAAAAAA');
  classView = classViewState();
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  holds = [];
  registerClassView({
    vault,
    classView,
    clock: { now: () => new Date() },
    mainWindow: () => null,
    holdLock: (fn: () => boolean) => holds.push(fn),
  } as unknown as FeatureContext);
});

afterEach(async () => {
  await vault.lock();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('keep-apart pairs', () => {
  it('keeps a pair once, whichever way around it is given', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy');
    const [a, b, c] = ids as [string, string, string];
    await keepApart(id, [[a, b], [b, a], [a, b], [c, a]]);
    expect(sorted((await value('classView:getPrivate', { classId: id })).keepApart)).toEqual(sorted([[a, b], [c, a]]));
    await keepApart(id, [[b, a]]);
    expect(sorted((await value('classView:getPrivate', { classId: id })).keepApart)).toEqual(sorted([[a, b]]));
  });

  it('keeps nobody apart from themselves, and only students of the class', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo');
    const [stranger] = makeClass('P2', 'Di').ids;
    const [a, b] = ids as [string, string];
    await keepApart(id, [[a, b]]);
    await expect(keepApart(id, [[a, a]])).rejects.toThrow('Choose two different students.');
    await expect(keepApart(id, [[a, stranger!]])).rejects.toThrow('That student is not in this class now.');
    expect((await value('classView:getPrivate', { classId: id })).keepApart).toHaveLength(1);
  });

  it('ignores a pair with a student who left, loses it at no save, and minds it again when they are back', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy');
    const [a, b, c] = ids as [string, string, string];
    await keepApart(id, [[a, b]]);
    await value('classView:enter', { classId: id });
    const oneGroup = { classId: id, size: { by: 'count', count: 1 }, here: ids } as const;
    expect((await value('classView:makeGroups', { ...oneGroup, here: [...ids] })).allKeptApart).toBe(false);

    leaves(id, b);
    const made = await value('classView:makeGroups', { ...oneGroup, here: [...ids] });
    expect(made.allKeptApart).toBe(true);
    expect(made.members.map((member) => member.studentId)).toEqual([a, c]);
    const kept = await value('classView:getPrivate', { classId: id });
    expect(sorted(kept.keepApart)).toEqual(sorted([[a, b]]));
    await keepApart(id, [...kept.keepApart, [a, c]]);
    expect((await value('classView:getPrivate', { classId: id })).keepApart).toHaveLength(2);
    // A new pair with someone who left is not taken.
    await expect(keepApart(id, [...kept.keepApart, [b, c]])).rejects.toThrow('That student is not in this class now.');
    await keepApart(id, kept.keepApart);

    returns(id, b);
    expect((await value('classView:makeGroups', { ...oneGroup, here: [...ids] })).allKeptApart).toBe(false);
    vault.write((db) => deleteStudent(db, b), []);
    expect((await value('classView:getPrivate', { classId: id })).keepApart).toEqual([]);
  });

  it('is refused for a class that is gone', async () => {
    const { id } = makeClass('P1', 'Ana');
    vault.write((db) => deleteClass(db, id), []);
    await expect(value('classView:getPrivate', { classId: id })).rejects.toThrow(GONE);
    await expect(keepApart(id, [])).rejects.toThrow(GONE);
  });
});

describe('roles', () => {
  it('starts with four, and is one list for all classes', async () => {
    const one = makeClass('P1', 'Ana');
    const two = makeClass('P2', 'Bo');
    expect(FIRST_ROLES).toEqual(['Materials', 'Recorder', 'Timekeeper', 'Reporter']);
    expect((await value('classView:getPrivate', { classId: one.id })).roles).toEqual(FIRST_ROLES);
    await keepApart(one.id, [], [' Safety ', 'Recorder']);
    expect((await value('classView:getPrivate', { classId: two.id })).roles).toEqual(['Safety', 'Recorder']);
    await keepApart(one.id, [], []);
    expect((await value('classView:getPrivate', { classId: two.id })).roles).toEqual([]);
  });

  it.each([
    [Array.from({ length: 9 }, (_, i) => `Role ${i}`), 'There can be up to eight roles. Remove one first.'],
    [['Recorder', ' '], 'Type a name for the role, or remove it.'],
    [['Recorder', 'recorder '], 'You already have a role with that name. Type another name.'],
    [['x'.repeat(41)], 'Use up to 40 letters for a role.'],
  ])('refuses %j in words, and keeps what was there', async (roles, message) => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo');
    await expect(keepApart(id, [[ids[0]!, ids[1]!]], roles)).rejects.toThrow(message);
    expect(await value('classView:getPrivate', { classId: id })).toEqual({ keepApart: [], roles: FIRST_ROLES });
  });
});

describe('class view', () => {
  it('is on from entering to leaving, and off after a class that is gone', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo');
    expect(await value('classView:current')).toBeNull();
    for (const refused of [
      ask('classView:pick', { classId: id }),
      ask('classView:makeGroups', { classId: id, size: fours, here: ids }),
    ]) {
      expect(await refused).toEqual({ ok: false, message: OFF });
    }
    await value('classView:enter', { classId: id });
    expect(classView.isOn()).toBe(true);
    expect(await value('classView:current')).toEqual({ classId: id, endsAt: null });
    // Only for the class that is shown.
    const other = makeClass('P2', 'Di');
    expect(await ask('classView:pick', { classId: other.id })).toEqual({ ok: false, message: OFF });

    await value('classView:leave');
    expect(classView.isOn()).toBe(false);
    expect(await value('classView:current')).toBeNull();
    expect(await ask('classView:pick', { classId: id })).toEqual({ ok: false, message: OFF });

    await value('classView:enter', { classId: id });
    vault.write((db) => deleteClass(db, id), []);
    // The window may still be on the projector, so class view stays on until it says that it has left.
    expect(await ask('classView:enter', { classId: id })).toEqual({ ok: false, message: GONE });
    expect(classView.isOn()).toBe(true);
    expect(await value('classView:current')).toEqual({ classId: id, endsAt: null });
    await value('classView:leave');
    expect(classView.isOn()).toBe(false);
    // One that was never in it is not in it after a refusal.
    expect(await ask('classView:enter', { classId: id })).toEqual({ ok: false, message: GONE });
    expect(classView.isOn()).toBe(false);
    expect(await value('classView:current')).toBeNull();
  });

  it('runs a timer that holds off the lock, until it is stopped or class view is left', async () => {
    const { id } = makeClass('P1', 'Ana');
    const held = () => holds.some((holds) => holds());
    const endsAt = new Date(Date.now() + 60_000).toISOString();
    expect(await ask('classView:timer', { endsAt })).toMatchObject({ ok: false });
    await value('classView:enter', { classId: id });
    expect(await ask('classView:timer', { endsAt: 'soon' })).toMatchObject({ ok: false });
    expect(held()).toBe(false);
    await value('classView:timer', { endsAt });
    expect(held()).toBe(true);
    // Entered again, as after an unlock, it goes on.
    await value('classView:enter', { classId: id });
    expect(await value('classView:current')).toEqual({ classId: id, endsAt });
    await value('classView:timer', { endsAt: null });
    expect(held()).toBe(false);
    await value('classView:timer', { endsAt });
    await value('classView:leave');
    expect(held()).toBe(false);
  });

  it('calls on nobody who is away, and gives them their turn when they are back', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy');
    const pick = async (here: string[]) => (await value('classView:pick', { classId: id, here }))?.studentId;
    await value('classView:enter', { classId: id });
    expect(await pick([])).toBeUndefined();
    const first = [await pick(ids.slice(1)), await pick(ids.slice(1))];
    expect(first.sort()).toEqual(ids.slice(1).sort());
    expect(await pick(ids)).toBe(ids[0]);
  });

  it('gives the names for a projector, the seats and who is made up', async () => {
    const { id, ids } = makeClass('P1', 'Zoe Abel', 'Ana Ruiz', 'Ana Smith', 'Cy Zhou');
    vault.write((db) => setSeat(db, id, ids[0]!, { row: 1, col: 2 }), []);
    leaves(id, ids[3]!);
    expect(await value('classView:enter', { classId: id })).toEqual({
      className: 'P1',
      practice: false,
      rows: 6,
      cols: 6,
      students: [
        { id: ids[1], shownName: 'Ana R.', seat: null },
        { id: ids[2], shownName: 'Ana S.', seat: null },
        { id: ids[0], shownName: 'Zoe', seat: { row: 1, col: 2 } },
      ],
      groups: [],
    });
  });

  it('picks everyone once before anyone twice, also through leaving and a lock', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy', 'Di');
    const picked: string[] = [];
    for (let i = 0; i < 3; i++) {
      await value('classView:enter', { classId: id });
      picked.push((await value('classView:pick', { classId: id }))!.studentId);
      await value('classView:leave');
    }
    await vault.lock();
    await vault.unlock('correct horse');
    await value('classView:enter', { classId: id });
    picked.push((await value('classView:pick', { classId: id }))!.studentId);
    expect([...picked].sort()).toEqual([...ids].sort());
    expect((await value('classView:pick', { classId: id }))!.studentId).not.toBe(picked[3]);
    for (const student of ids) leaves(id, student);
    expect(await value('classView:pick', { classId: id })).toBeNull();
  });

  it('groups only those who are here and in the class, and keeps the grouping for next time', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy', 'Di', 'Ed');
    const [a, b, c, d] = ids as [string, string, string, string];
    await value('classView:enter', { classId: id });
    leaves(id, d);
    const made = await value('classView:makeGroups', { classId: id, size: { by: 'size', size: 3 }, here: [a, b, c, d, 'nobody'] });
    expect(made.members.map((member) => member.studentId)).toEqual([a, b, c]);
    expect(made.members.map((member) => member.role).sort()).toEqual(['Materials', 'Recorder', 'Timekeeper']);
    expect((await value('classView:enter', { classId: id })).groups).toEqual(made.members);
    // Nobody here is nothing to remember.
    expect(await value('classView:makeGroups', { classId: id, size: fours, here: [] })).toEqual({ members: [], allKeptApart: true });
    leaves(id, a);
    expect((await value('classView:enter', { classId: id })).groups.map((member) => member.studentId)).toEqual([b, c]);
  });

  it('says nothing of a pair it could not keep apart, and keeps the last grouping', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy');
    await value('classView:enter', { classId: id });
    const before = (await value('classView:makeGroups', { classId: id, size: { by: 'count', count: 1 }, here: ids })).members;
    await keepApart(id, [[ids[0]!, ids[1]!]]);
    expect(await value('classView:makeGroups', { classId: id, size: { by: 'count', count: 1 }, here: ids })).toEqual({
      members: [],
      allKeptApart: false,
    });
    await keepApart(id, []);
    expect((await value('classView:enter', { classId: id })).groups).toEqual(before);
  });

  it('shows no last grouping that holds a pair to keep apart, also once a student is back', async () => {
    const { id, ids } = makeClass('P1', 'Ana', 'Bo', 'Cy');
    const [a, b] = ids as [string, string];
    const groups = async () => (await value('classView:enter', { classId: id })).groups;
    await value('classView:enter', { classId: id });
    await value('classView:makeGroups', { classId: id, size: { by: 'count', count: 1 }, here: ids });
    expect(await groups()).toHaveLength(3);
    await keepApart(id, [[b, a]]);
    expect(await groups()).toEqual([]);
    leaves(id, b);
    expect(await groups()).toHaveLength(2);
    // Who left is in no group any more, so coming back brings no pair together.
    returns(id, b);
    expect((await groups()).map((member) => member.studentId)).not.toContain(b);
  });

  it('puts nobody in an order that depends on the pairs', async () => {
    const names = Array.from({ length: 24 }, (_, i) => `S${String.fromCharCode(97 + i)}`);
    const { id, ids } = makeClass('P1', ...names);
    const last = ids.at(-1)!;
    const open = await value('classView:enter', { classId: id });
    await keepApart(id, ids.slice(0, 5).map((other) => [last, other]));
    expect((await value('classView:enter', { classId: id })).students).toEqual(open.students);
    for (let i = 0; i < 20; i++) {
      const { members, allKeptApart } = await value('classView:makeGroups', { classId: id, size: fours, here: [...ids].reverse() });
      expect(allKeptApart).toBe(true);
      const inOrder = [...members].sort((a, b) => a.group - b.group || ids.indexOf(a.studentId) - ids.indexOf(b.studentId));
      expect(members).toEqual(inOrder);
    }
  });
});

it('answers nothing for the projector beyond the names, on the whole practice class', async () => {
  const MEMBER = ['studentId', 'group', 'role'];
  const ALLOWED: Partial<Record<keyof IpcInvoke, string[]>> = {
    'classView:enter': ['className', 'practice', 'rows', 'cols', 'students', 'id', 'shownName', 'seat', 'row', 'col', 'groups', ...MEMBER],
    'classView:current': ['classId', 'endsAt'],
    'classView:pick': ['studentId'],
    'classView:makeGroups': ['members', 'allKeptApart', ...MEMBER],
  };
  const keysOf = (answer: unknown): string[] =>
    answer === null || typeof answer !== 'object'
      ? []
      : Array.isArray(answer)
        ? answer.flatMap(keysOf)
        : Object.entries(answer).flatMap(([key, held]) => [key, ...keysOf(held)]);

  const tested = new Set<string>();
  for (const { id } of loadPracticeClasses()) {
    const { students } = vault.read((db) => getClass(db, id));
    const names = shownNames(students);
    const answers: unknown[] = [];
    const heard = async <K extends keyof IpcInvoke>(channel: K, payload?: IpcInvoke[K][0]) => {
      tested.add(channel);
      const answer = await value(channel, payload);
      answers.push(answer);
      expect(keysOf(answer).filter((key) => !ALLOWED[channel]?.includes(key)), channel).toEqual([]);
      return answer;
    };
    const { keepApart: pairs, roles } = await value('classView:getPrivate', { classId: id });
    tested.add('classView:getPrivate');
    await heard('classView:setPrivate', { classId: id, keepApart: pairs, roles });
    await heard('classView:enter', { classId: id });
    await heard('classView:timer', { endsAt: new Date(Date.now() + 60_000).toISOString() });
    await heard('classView:current');
    await heard('classView:pick', { classId: id });
    const here = students.map((student) => student.id);
    const groups = await heard('classView:makeGroups', { classId: id, size: fours, here });
    expect(groups).toMatchObject({ allKeptApart: true });
    await heard('classView:makeGroups', { classId: id, size: { by: 'count', count: 1 }, here });
    const data = (await heard('classView:enter', { classId: id })) as IpcInvoke['classView:enter'][1];
    await heard('classView:leave');

    expect(data.practice).toBe(true);
    expect(data.students).toHaveLength(students.length);
    expect(data.groups).toHaveLength(students.length);
    const text = JSON.stringify(answers);
    for (const student of students) {
      expect(text).not.toContain(student.code);
      if (names.get(student.id) !== student.name) expect(text).not.toContain(student.name);
    }
  }
  expect([...tested].sort()).toEqual(Object.keys(CLASS_VIEW_CHANNELS).sort());
});
