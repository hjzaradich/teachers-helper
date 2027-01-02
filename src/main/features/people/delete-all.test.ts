import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcInvoke, IpcReply } from '../../../shared/ipc-contract';
import { keepBackups } from '../../backup-schedule';
import { decryptBytes } from '../../crypto/envelope';
import { parseKeyFile, unlockWithPasscode } from '../../crypto/keyfile';
import { configureIpc } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { resolvePaths, type Paths } from '../../paths';
import { SafeQuit } from '../../quit';
import { keepDraft } from '../../repos/drafts';
import { Attachments, newFileKey, owedFile } from '../../vault/attachments';
import { Backups } from '../../vault/backup';
import { Db, type SqlValue } from '../../vault/db';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerPeople } from '.';
import { studentDataDeleter } from './delete-all';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, sent, waits } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  sent: [] as string[],
  waits: [] as number[],
}));

// The real one, which also notes how long it was told to wait at most.
vi.mock('../../at-most', async (original) => {
  const { atMost } = await original<typeof import('../../at-most')>();
  return { atMost: (ms: number, work: Promise<unknown>) => (waits.push(ms), atMost(ms, work)) };
});

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send: (channel: string) => sent.push(channel) } }] },
  nativeImage: { createFromBuffer: () => ({ toJPEG: () => Buffer.from('jpeg') }) },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const PASSCODE = 'correct horse';
const NAME = 'Zebulon Quist';

let root: string;
let paths: Paths;
let backupDir: string;
let vault: Vault;
let backups: Backups;
let time: Date;

const ask = async <K extends keyof IpcInvoke>(channel: K, payload?: unknown) =>
  (await listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload)) as IpcReply<IpcInvoke[K][1]>;
const value = async <K extends keyof IpcInvoke>(channel: K, payload?: unknown) => {
  const reply = await ask(channel, payload);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};
const deleteAll = (backupsToo = false, passcode = PASSCODE) => ask('students:deleteAll', { passcode, backupsToo });
const finish = (passcode = PASSCODE) => ask('students:finishDeletion', { passcode });
const DONE = { ok: true, value: { ok: true } };
const note = (from: Vault = vault) =>
  from.read((db) => db.get<{ value: string }>("SELECT value FROM app_value WHERE key = 'deletion-unfinished'")?.value);
/** What the note says a deletion that has not finished still owes, or null once it has. */
const unfinished = (from: Vault = vault) => note(from)?.split(' ')[0] ?? null;
const leftOver = (...words: RegExp[]) => {
  const inOrder = words.map((w) => w.source).join('.*');
  const message = expect.stringMatching(
    new RegExp(`^Your student records are deleted, but (?=.*press Finish deleting).*${inOrder}`),
  );
  return { ok: false, message };
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-delete-all-'));
  paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  backupDir = join(root, 'Backups');
  time = new Date('2027-01-08T15:00:00');
  const clock = { now: () => time };
  vault = new Vault(paths, { clock, kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  await vault.create(PASSCODE, 'AAAAAAAAAAAAAAAAAAAAAAAA');
  backups = new Backups({ paths, getBackupDir: () => backupDir, clock, appVersion: '0' });
  sent.length = 0;
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  register((work) => work);
});

const register = (holdQuit: FeatureContext['holdQuit']) =>
  registerPeople({
    vault,
    clock: { now: () => time },
    paths,
    backups,
    settings: { get: () => ({ backupDir }) } as unknown as FeatureContext['settings'],
    holdQuit,
    onDay: () => {},
    attachments: new Attachments({ dir: paths.attachmentsDir }),
  } as Partial<FeatureContext> as FeatureContext);

/** Registers again with the app's own way of holding a quit, and says how to ask for one. */
function quitting(limitMs: number) {
  const { holdQuit, finishBackups } = keepBackups({ vault, backups, tellChanged: () => {}, tellFailed: () => {} });
  register(holdQuit);
  const quit = vi.fn();
  const killAtQuit = vi.fn();
  const safeQuit = new SafeQuit({
    vault,
    backups,
    saveStatus: { lockRefused: () => {} },
    finishBackups,
    limitMs: () => limitMs,
    open: () => {},
    hideWindow: () => {},
    quit,
    killAtQuit,
  });
  return { ask: () => safeQuit.beforeQuit({ preventDefault: () => {} }), quit, killAtQuit };
}

afterEach(async () => {
  await vault.lock().catch(() => {});
  await backups.settled();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const rows = (db: Db, table: string) => db.all<Record<string, SqlValue>>(`SELECT * FROM "${table}" ORDER BY rowid`);

/** Every table, and of those the ones about students with the columns that name one. From the schema. */
function schema(db: Db) {
  const tables = db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .map(({ name }) => name);
  const aboutStudents = new Map<string, string[]>();
  for (const table of tables) {
    const links = db.all<{ table: string; from: string }>(`SELECT "table", "from" FROM pragma_foreign_key_list('${table}')`);
    const columns = db.all<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`).map((c) => c.name);
    const named = new Set([
      ...links.filter((link) => link.table === 'student').map((link) => link.from),
      ...columns.filter((column) => /^student(_|$)/.test(column)),
    ]);
    if (named.size > 0) aboutStudents.set(table, [...named]);
  }
  return { tables, aboutStudents };
}

/** The rows that are about a student, table by table. */
const studentRows = (db: Db) => {
  const { aboutStudents } = schema(db);
  return Object.fromEntries(
    [...aboutStudents, ['student', ['id']] as const].map(([table, columns]) => [
      table,
      db.all(`SELECT * FROM "${table}" WHERE ${columns.map((c) => `"${c}" IS NOT NULL`).join(' OR ')}`).length,
    ]),
  );
};

/** What must be the same after as before: everything else, and of the tables with both kinds the rest. */
function whatStays(db: Db) {
  const { tables, aboutStudents } = schema(db);
  return Object.fromEntries(
    tables.flatMap((table) => {
      if (table === 'student' || table === 'draft') return [];
      if (table === 'assignment_class') return [[table, rows(db, table).map((row) => ({ ...row, final_at: null }))]];
      if (table === 'task') return [[table, rows(db, table).filter((row) => row.student_id === null)]];
      return aboutStudents.has(table) ? [] : [[table, rows(db, table)]];
    }),
  );
}

const draftKeys = (db: Db) => db.all<{ key: string }>('SELECT key FROM draft ORDER BY key').map((d) => d.key);

const filesIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
    : [];

/** Every data file under a folder, opened with her passcode and the keys that are there now. */
async function dataFiles(dir: string) {
  const key = unlockWithPasscode(parseKeyFile(readFileSync(paths.keysFile, 'utf8')), PASSCODE);
  return Promise.all(
    filesIn(dir)
      .filter((file) => file.endsWith('.thdb'))
      .map(async (file) => {
        const plain = decryptBytes(key, readFileSync(file), 'vault');
        return { file, plain, db: await Db.open(plain) };
      }),
  );
}

/** Made-up students everywhere they can be, and one of her own. Says what her own is called in files. */
async function fill() {
  await value('practice:load');
  const { id: classId } = await value('classes:create', {
    name: 'Period 1',
    students: [{ name: NAME, sortName: 'Quist, Zebulon' }],
    schoolOk: true,
  });
  const zeb = (await value('classes:get', { id: classId })).students[0]!.id;
  await value('notes:add', { studentId: zeb, tagId: null, text: `${NAME} asked well.`, source: 'page' });
  await value('notes:setDraft', { studentId: zeb, text: `Half about ${NAME}`, tagId: null });
  await value('contacts:save', { id: null, studentId: zeb, method: 'phone', topic: `${NAME} at home`, outcome: '', day: '' });
  await value('people:setDraft', { form: 'contact', studentId: zeb, fields: { topic: `${NAME} again` } });
  await value('people:setDraft', { form: 'task', studentId: null, fields: { title: `Call ${NAME}` } });
  await value('people:setDraft', { form: 'tag', studentId: null, fields: { name: `Like ${NAME}` } });
  await value('classes:setDraft', {
    classId: null,
    draft: { name: 'Period 9', form: { pasted: `${NAME}\nAda Quist`, edits: {} } },
  });
  await value('classes:setDraft', { classId, draft: { name: 'Period 1', form: { pasted: NAME, edits: {} } } });
  const key = newFileKey();
  const attachments = new Attachments({ dir: paths.attachmentsDir });
  await attachments.write('own-sample', 'file', key, Buffer.from('work'));
  await attachments.write('own-sample', 'thumb', key, Buffer.from('small'));
  await attachments.write('stray', 'file', key, Buffer.from('a file whose row was never written'));
  writeFileSync(owedFile(paths.attachmentsDir), JSON.stringify([{ name: 'gone.tha', bytes: 1 }]));
  vault.write((db) => {
    const at = time.toISOString();
    db.run(
      "INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES('own-sample', ?, ?, 'image/jpeg', 4, '2027-01-08', ?, ?)",
      [zeb, `${NAME}, cells`, at, key],
    );
    db.run('INSERT INTO conference_sheet(student_id, content, updated_at) VALUES(?, ?, ?)', [zeb, NAME, at]);
    db.run('INSERT INTO picked(class_id, student_id, position) VALUES(?, ?, 0)', [classId, zeb]);
    db.run('INSERT INTO group_member(class_id, student_id, group_no) VALUES(?, ?, 1)', [classId, zeb]);
    db.run("INSERT INTO task(id, title, created_at, student_id) VALUES('t1', ?, ?, ?)", [`Call about ${NAME}`, at, zeb]);
    db.run("INSERT INTO task(id, title, created_at) VALUES('t2', 'Order slides', ?)", [at]);
    db.run(
      "INSERT INTO lab(id, title, content, source, created_at, updated_at) VALUES('lab', 'Osmosis', '{}', 'own', ?, ?)",
      [at, at],
    );
    keepDraft(db, 'lab:lab', 'half a lab', time);
    keepDraft(db, 'rubric:new', 'half a rubric', time);
    keepDraft(db, 'outline:o', 'half an outline', time);
    keepDraft(db, 'questions:q', 'half a question', time);
    keepDraft(db, 'later-feature:1', `about ${NAME}`, time);
  }, ['task']);
  await vault.flush();
  return { classId, zeb };
}

/** A backup, a snapshot, the folder from before a restore, a damaged file and one from an upgrade. */
async function oldCopies() {
  const made = await backups.run('manual');
  if (!made.ok) throw new Error(made.error);
  await vault.lock();
  await backups.restore(made.info.id);
  await vault.unlock(PASSCODE);
  copyFileSync(paths.vaultFile, join(paths.userData, 'vault.damaged-20270101T000000000Z.thdb'));
  mkdirSync(paths.snapshotsDir, { recursive: true });
  copyFileSync(paths.vaultFile, join(paths.snapshotsDir, 'vault-20270101T000000000Z.thdb'));
  time = new Date('2027-01-08T15:05:00');
  return { backup: join(backupDir, made.info.id) };
}

const ownCopies = () => readdirSync(paths.userData).filter((name) => /^pre-restore-|^vault\.damaged-/.test(name));

describe('Delete all student data', () => {
  it('finishes where there was never a work sample', async () => {
    rmSync(paths.attachmentsDir, { recursive: true, force: true });
    await value('classes:create', { name: 'Period 1', students: [{ name: NAME, sortName: NAME }], schoolOk: true });
    expect(await deleteAll()).toEqual(DONE);
    expect(unfinished()).toBeNull();
  });

  it('leaves no row about a student in any copy in the app folder, and everything else as it was', async () => {
    const { zeb } = await fill();
    const { backup } = await oldCopies();
    const before = vault.read((db) => ({ about: studentRows(db), stays: whatStays(db) }));
    // Else a table could be left as it is for want of anything in it.
    expect(Object.entries(before.about).filter(([, count]) => count === 0)).toEqual([]);
    expect(vault.read((db) => db.get('SELECT 1 FROM assignment_class WHERE final_at IS NOT NULL'))).toBeDefined();
    const staysCounts = Object.fromEntries(Object.entries(before.stays).map(([table, all]) => [table, all.length]));
    for (const table of ['class', 'assignment', 'rubric', 'tag', 'comment', 'lab', 'task', 'app_value']) {
      expect(staysCounts[table], table).toBeGreaterThan(0);
    }

    expect(await deleteAll()).toEqual(DONE);
    expect(unfinished()).toBeNull();

    const now = vault.read((db) => ({ about: studentRows(db), stays: whatStays(db), drafts: draftKeys(db) }));
    expect(Object.entries(now.about).filter(([, count]) => count > 0)).toEqual([]);
    expect(now.stays).toEqual(before.stays);
    expect(now.drafts).toEqual(['lab:lab', 'outline:o', 'questions:q', 'rubric:new']);
    expect(vault.read((db) => db.all('SELECT * FROM assignment_class WHERE final_at IS NOT NULL'))).toEqual([]);

    expect(filesIn(paths.attachmentsDir)).toEqual([]);
    expect(ownCopies()).toEqual([]);
    const kept = await dataFiles(paths.userData);
    // The data file and one new snapshot of it.
    expect(kept.map(({ file }) => file).sort()).toEqual([expect.stringMatching(/snapshots/), paths.vaultFile]);
    for (const { file, db, plain } of kept) {
      expect(Object.entries(studentRows(db)).filter(([, count]) => count > 0), file).toEqual([]);
      for (const text of [NAME, 'Ada Quist', zeb]) expect(plain.includes(text), `${text} in ${file}`).toBe(false);
      db.close();
    }
    // The old backup is still there, with the data in it.
    const [old] = await dataFiles(backup);
    expect(old!.plain.includes(NAME)).toBe(true);
    old!.db.close();
  });

  it('deletes the old backups too when asked, and makes a new one first', async () => {
    await fill();
    const { backup } = await oldCopies();
    expect(await deleteAll(true)).toEqual(DONE);
    expect(existsSync(backup)).toBe(false);
    const left = await dataFiles(backupDir);
    expect(left).toHaveLength(1);
    expect(left[0]!.plain.includes(NAME)).toBe(false);
    expect(Object.values(studentRows(left[0]!.db)).every((count) => count === 0)).toBe(true);
    left[0]!.db.close();
    expect(filesIn(join(backupDir, 'TH-attachments'))).toEqual([]);
    expect(sent).toContain('backup:changed');
  });

  it('changes nothing for a wrong passcode', async () => {
    await fill();
    const { backup } = await oldCopies();
    const state = () => ({
      rows: vault.read((db) => ({ about: studentRows(db), stays: whatStays(db), drafts: draftKeys(db) })),
      files: [paths.userData, backupDir].flatMap(filesIn).sort(),
    });
    const before = state();
    expect(await deleteAll(true, 'wrong horse')).toEqual({ ok: true, value: { ok: false } });
    expect(state()).toEqual(before);
    expect(existsSync(backup)).toBe(true);
    expect(vi.mocked(console.error).mock.calls.flat().join()).not.toContain('wrong horse');
  });

  it('forgets a deleted note that could still be undone', async () => {
    const { zeb } = await fill();
    const note = await value('notes:add', { studentId: zeb, tagId: null, text: 'Gone.', source: 'page' });
    await value('notes:delete', { id: note.id });
    expect(await deleteAll()).toEqual(DONE);
    expect(await ask('notes:undoDelete', { id: note.id })).toEqual({
      ok: false,
      message: expect.stringContaining('too late'),
    });
  });

  it('leaves the empty practice class, which can then be removed', async () => {
    await fill();
    expect(await deleteAll()).toEqual(DONE);
    expect(await value('practice:status')).toEqual({ loaded: true });
    await value('practice:remove');
    expect(await value('practice:status')).toEqual({ loaded: false });
  });

  it('is finished by a second press when a later step fails', async () => {
    await fill();
    await oldCopies();
    vi.spyOn(vault, 'removeSetAside').mockRejectedValueOnce(new Error('busy'));
    vi.spyOn(vault, 'renewSnapshots').mockRejectedValueOnce(new Error('full'));
    expect(await deleteAll()).toEqual(leftOver(/older copies/, /recent copies/));
    expect(Object.values(vault.read(studentRows)).every((count) => count === 0)).toBe(true);
    expect(ownCopies()).not.toEqual([]);
    expect(await deleteAll()).toEqual(DONE);
    expect(ownCopies()).toEqual([]);
  });

  it('removes no file while the deletion is not saved', async () => {
    await fill();
    await oldCopies();
    const copies = ownCopies();
    const attachments = filesIn(paths.attachmentsDir);
    // A folder where the data file goes: no save can replace it.
    const aside = join(root, 'aside.thdb');
    renameSync(paths.vaultFile, aside);
    mkdirSync(join(paths.vaultFile, 'in-the-way'), { recursive: true });
    expect(await deleteAll(true)).toEqual({ ok: false, message: expect.stringContaining('could not be saved') });
    expect(ownCopies()).toEqual(copies);
    expect(filesIn(paths.attachmentsDir)).toEqual(attachments);
    rmSync(paths.vaultFile, { recursive: true });
    renameSync(aside, paths.vaultFile);
    expect(await deleteAll(true)).toEqual(DONE);
  });

  it('does not claim that no file was deleted when a later save works', async () => {
    await fill();
    vi.spyOn(vault, 'flush').mockRejectedValueOnce(new Error('full'));
    const reply = await deleteAll();
    expect(reply).toEqual({ ok: false, message: expect.stringContaining('could not be saved') });
    expect(JSON.stringify(reply)).not.toContain('no file');
  });

  it('logs no more than the code of what went wrong', async () => {
    await fill();
    const failed = Object.assign(new Error(`EACCES: /somewhere/${NAME}.tha`), { code: 'EACCES' });
    vi.spyOn(vault, 'removeSetAside').mockRejectedValueOnce(failed);
    vi.spyOn(vault, 'flush').mockRejectedValueOnce(failed);
    await deleteAll();
    vi.spyOn(backups, 'removeAll').mockRejectedValueOnce(failed);
    await deleteAll(true);
    const logged = inspect(vi.mocked(console.error).mock.calls);
    expect(logged).toContain('EACCES');
    expect(logged).not.toContain(NAME);
  });

  it('keeps old backups owed until they are deleted', async () => {
    await fill();
    const { backup } = await oldCopies();
    vi.spyOn(backups, 'run').mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
    expect(await deleteAll(true)).toEqual(leftOver(/The disk is full\./));
    expect(unfinished()).toBe('backups');
    // With the box left unticked, she is not told that all is done.
    expect(await deleteAll()).toEqual(leftOver(/may still hold student data/));
    expect(unfinished()).toBe('backups');
    expect(await deleteAll(true)).toEqual(DONE);
    expect(existsSync(backup)).toBe(false);
    expect(unfinished()).toBeNull();
  });

  it('notes what is owed with the rows, so that it is there after a quit that cut it short', async () => {
    const app = quitting(1000);
    await fill();
    vi.spyOn(backups, 'removeAll').mockReturnValue(new Promise(() => {}));
    void deleteAll(true);
    await vi.waitFor(() => expect(backups.removeAll).toHaveBeenCalled(), { timeout: 5000 });
    app.ask();
    await vi.waitFor(() => expect(app.quit).toHaveBeenCalled(), { timeout: 5000 });
    const next = new Vault(paths, { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
    await next.unlock(PASSCODE);
    expect(unfinished(next)).toBe('backups');
    await next.lock();
  });

  it('tells what is still owed, but not while one is running', async () => {
    const left = async () => (await value('students:deletionLeft')).left;
    await fill();
    expect(await left()).toBeNull();
    vi.spyOn(vault, 'removeSetAside').mockRejectedValueOnce(new Error('busy'));
    await deleteAll();
    expect(await left()).toBe('copies');
    vi.spyOn(backups, 'run').mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
    const running = deleteAll(true);
    expect(await left()).toBeNull();
    sent.length = 0;
    await running;
    // The screens are told to ask again, as nothing in the data changed at the end.
    expect(sent.at(-1)).toBe('data:changed');
    expect(await left()).toBe('backups');
    expect(await deleteAll(true)).toEqual(DONE);
    expect(await left()).toBeNull();
  });

  it('keeps the old backups when no new one can be made', async () => {
    await fill();
    const { backup } = await oldCopies();
    vi.spyOn(backups, 'run').mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
    expect(await deleteAll(true)).toEqual(leftOver(/earlier backups were not deleted/, /The disk is full\./));
    expect(existsSync(backup)).toBe(true);
    expect(await deleteAll(true)).toEqual(DONE);
    expect(existsSync(backup)).toBe(false);
  });

  it('says what is left when the backup folder cannot be cleared', async () => {
    await fill();
    await oldCopies();
    vi.spyOn(backups, 'removeAll').mockRejectedValueOnce(new PlainError('The backup folder is not there.'));
    expect(await deleteAll(true)).toEqual(leftOver(/The backup folder is not there\./, /1 earlier backup is still/));
  });

  it('stops waiting for a backup folder that does not answer', async () => {
    await fill();
    const removeAll = vi.spyOn(backups, 'removeAll');
    vi.spyOn(backups, 'run').mockReturnValueOnce(new Promise(() => {}));
    const { remove } = studentDataDeleter({
      vault,
      attachments: new Attachments({ dir: paths.attachmentsDir }),
      attachmentsDir: paths.attachmentsDir,
      backups,
      backupDir: () => backupDir,
      clock: { now: () => time },
      backupLimitMs: 50,
    });
    await expect(remove({ passcode: PASSCODE, backupsToo: true })).rejects.toThrow(
      /earlier backups were not deleted.*does not answer/,
    );
    expect(removeAll).not.toHaveBeenCalled();
  });

  it('says that a renamed backup still holds the data', async () => {
    await fill();
    const { backup } = await oldCopies();
    cpSync(backup, join(backupDir, 'my copy'), { recursive: true });
    expect(await deleteAll(true)).toEqual(leftOver(/1 earlier backup is still in the backup folder/));
    expect(existsSync(join(backupDir, 'my copy'))).toBe(true);
    expect(existsSync(backup)).toBe(false);
  });

  it('is not stopped halfway by a lock', async () => {
    await fill();
    await oldCopies();
    const renew = vault.renewSnapshots.bind(vault);
    let locked: Promise<void> | undefined;
    vi.spyOn(vault, 'renewSnapshots').mockImplementationOnce(() => {
      const renewed = renew();
      locked = vault.lock();
      return renewed;
    });
    expect(await deleteAll(true)).toEqual(DONE);
    await locked;
    expect(vault.state()).toBe('locked');
    expect(ownCopies()).toEqual([]);
    expect(filesIn(paths.attachmentsDir)).toEqual([]);
    expect(filesIn(backupDir).filter((file) => file.endsWith('.thdb'))).toHaveLength(1);
    // The note could not be cleared behind the lock, and goes at the next unlock.
    await vault.unlock(PASSCODE);
    expect(unfinished()).toBeNull();
  });

  it('holds a quit until it has ended', async () => {
    const app = quitting(10_000);
    await fill();
    const { backup } = await oldCopies();
    const removeAll = backups.removeAll.bind(backups);
    vi.spyOn(backups, 'removeAll').mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return removeAll();
    });
    let there: boolean | undefined;
    app.quit.mockImplementation(() => (there = existsSync(backup)));
    const deleted = deleteAll(true);
    app.ask();
    await vi.waitFor(() => expect(app.quit).toHaveBeenCalled(), { timeout: 5000 });
    expect(there).toBe(false);
    expect(app.killAtQuit).not.toHaveBeenCalled();
    expect(await deleted).toEqual(DONE);
  });

  // No clock is read, so a slow machine cannot fail it: every wait of the quit is looked at instead, and
  // the backup folder never answers, so the quit can only come from one of them running out.
  it('holds a quit no longer than the limit when the backup folder hangs', { timeout: 120_000 }, async () => {
    const app = quitting(1000);
    await fill();
    await oldCopies();
    const removeAll = vi.spyOn(backups, 'removeAll').mockReturnValue(new Promise(() => {}));
    void deleteAll(true);
    await vi.waitFor(() => expect(removeAll).toHaveBeenCalled(), { timeout: 30_000 });
    waits.length = 0;
    app.ask();
    await vi.waitFor(() => expect(app.quit).toHaveBeenCalled(), { timeout: 30_000 });
    expect(waits.length).toBeGreaterThan(0);
    for (const ms of waits) expect(ms).toBeLessThanOrEqual(1000);
    expect(app.killAtQuit).toHaveBeenCalled();
  });

  it('refuses a second one while the first runs', async () => {
    await fill();
    const first = deleteAll();
    expect(await deleteAll()).toEqual({ ok: false, message: expect.stringContaining('already being deleted') });
    expect(await first).toEqual(DONE);
  });

  /** A deletion of which only the old backups are left, and then a class with a student of hers. */
  async function cutShort() {
    await fill();
    const { backup } = await oldCopies();
    vi.spyOn(backups, 'run').mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
    await deleteAll(true);
    expect(unfinished()).toBe('backups');
    const { id } = await value('classes:create', {
      name: 'Period 2',
      students: [{ name: 'Ada Later', sortName: 'Later, Ada' }],
      schoolOk: true,
    });
    const later = (await value('classes:get', { id })).students[0]!.id;
    await value('notes:add', { studentId: later, tagId: null, text: 'Came after.', source: 'page' });
    return { backup, later };
  }

  /** A work sample of a student, file and row. */
  async function addSample(id: string, studentId: string) {
    const key = newFileKey();
    await new Attachments({ dir: paths.attachmentsDir }).write(id, 'file', key, Buffer.from('work'));
    vault.write(
      (db) =>
        db.run(
          "INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES(?, ?, 'Graph', 'image/jpeg', 4, '2027-01-08', '', ?)",
          [id, studentId, key],
        ),
      ['sample'],
    );
  }

  it('finishes what was left without deleting anyone added since', async () => {
    const { backup, later } = await cutShort();
    await addSample('new-sample', later);
    await new Attachments({ dir: paths.attachmentsDir }).write('orphan', 'file', newFileKey(), Buffer.from('old'));
    mkdirSync(join(paths.userData, 'pre-restore-2027-01-01T000000'), { recursive: true });
    // Every row but the note itself.
    const allRows = () =>
      vault.read((db) => {
        const stays = whatStays(db);
        stays.app_value = stays.app_value!.filter((row) => row.key !== 'deletion-unfinished');
        return { about: studentRows(db), stays, drafts: draftKeys(db) };
      });
    const before = allRows();

    expect(await finish()).toEqual(DONE);

    expect(unfinished()).toBeNull();
    expect(allRows()).toEqual(before);
    expect(await value('students:list')).toMatchObject([{ name: 'Ada Later' }]);
    expect(filesIn(paths.attachmentsDir)).toEqual([join(paths.attachmentsDir, 'new-sample.tha')]);
    expect(ownCopies()).toEqual([]);
    expect(existsSync(backup)).toBe(false);
    const left = await dataFiles(backupDir);
    expect(left).toHaveLength(1);
    expect(left[0]!.plain.includes('Ada Later')).toBe(true);
    expect(left[0]!.plain.includes(NAME)).toBe(false);
    left[0]!.db.close();
  });

  it('finishes nothing for a wrong passcode', async () => {
    const { backup } = await cutShort();
    expect(await finish('wrong horse')).toEqual({ ok: true, value: { ok: false } });
    expect(unfinished()).toBe('backups');
    expect(existsSync(backup)).toBe(true);
  });

  it('says what still could not be done, and keeps it owed', async () => {
    await cutShort();
    vi.spyOn(backups, 'run').mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
    expect(await finish()).toEqual({
      ok: false,
      message: expect.stringMatching(/The disk is full\..*press Finish deleting/),
    });
    expect(unfinished()).toBe('backups');
    expect(await value('students:list')).toHaveLength(1);
  });

  it('takes the note away when she leaves the rest, and removes nothing', async () => {
    const { backup } = await cutShort();
    const before = filesIn(paths.userData).length;
    sent.length = 0;
    expect(await ask('students:leaveDeletion')).toEqual({ ok: true, value: undefined });
    expect(sent).toContain('data:changed');
    expect(unfinished()).toBeNull();
    expect(existsSync(backup)).toBe(true);
    expect(filesIn(paths.userData)).toHaveLength(before);
    expect(await value('students:list')).toHaveLength(1);
  });

  it('owes only the copies once the old backups are gone', async () => {
    await fill();
    const { backup } = await oldCopies();
    vi.spyOn(vault, 'removeSetAside').mockRejectedValueOnce(new Error('busy'));
    expect(await deleteAll(true)).toEqual(leftOver(/older copies/));
    expect(existsSync(backup)).toBe(false);
    expect(unfinished()).toBe('copies');
  });

  it('does not finish or leave one while it runs', async () => {
    await cutShort();
    const first = finish();
    const busy = { ok: false, message: expect.stringContaining('already being deleted') };
    expect(await finish()).toEqual(busy);
    expect(await deleteAll()).toEqual(busy);
    expect(await ask('students:leaveDeletion')).toEqual(busy);
    expect(await first).toEqual(DONE);
  });

  const newBackup = async () => {
    await vault.saveForCopy();
    const made = await backups.run('manual');
    if (!made.ok) throw new Error(made.error);
    return join(backupDir, made.info.id);
  };
  const on = (when: string) => (time = new Date(when));
  /** That this many backups stay because nobody can tell when they were made. */
  const unsure = (count: number) => ({
    ok: false,
    message: expect.stringMatching(
      new RegExp(`${count} backups? in your backup folder (was|were) kept, because the app cannot tell.*Leave them`),
    ),
  });

  it('removes the backups from before the deletion, and keeps those made since', async () => {
    const { backup } = await cutShort();
    on('2027-01-09T10:00:00');
    const newer = await newBackup();
    cpSync(newer, join(backupDir, 'my copy'), { recursive: true });
    on('2027-01-10T10:00:00');
    expect(await finish()).toEqual(DONE);
    expect(existsSync(backup)).toBe(false);
    expect(existsSync(newer)).toBe(true);
    expect(await value('students:list')).toMatchObject([{ name: 'Ada Later' }]);
    const [kept] = await dataFiles(newer);
    expect(kept!.plain.includes('Came after.')).toBe(true);
    kept!.db.close();
    expect(unfinished()).toBeNull();
  });

  it('keeps the newer backups after the backup of the deletion itself is restored', async () => {
    await fill();
    await oldCopies();
    const before = await backups.list();
    // A moment passes before the new backup is made, as it does outside a test.
    const save = vault.saveForCopy.bind(vault);
    vi.spyOn(vault, 'saveForCopy').mockImplementationOnce(() => (on('2027-01-08T15:06:00'), save()));
    expect(await deleteAll(true)).toEqual(DONE);
    const [own, ...others] = await backups.list();
    expect([others, before.length > 0]).toEqual([[], true]);
    on('2027-01-09T10:00:00');
    await value('classes:create', { name: 'Period 2', students: [{ name: 'Ada Later', sortName: '' }], schoolOk: true });
    const newer = await newBackup();
    on('2027-01-10T10:00:00');
    await vault.lock();
    await backups.restore(own!.id);
    await vault.unlock(PASSCODE);
    // It carries the note, which was there when it was made.
    expect(unfinished()).toBe('backups');
    expect(await finish()).toEqual(DONE);
    expect(existsSync(newer)).toBe(true);
    expect(existsSync(join(backupDir, own!.id))).toBe(true);
  });

  it('keeps every backup for a note that does not say when', async () => {
    const { backup } = await cutShort();
    vault.write((db) => db.run("UPDATE app_value SET value = 'backups' WHERE key = 'deletion-unfinished'"), []);
    expect(await value('students:deletionLeft')).toEqual({ left: 'backups' });
    on('2027-01-09T10:00:00');
    expect(await finish()).toEqual(unsure(1));
    expect(existsSync(backup)).toBe(true);
    expect(unfinished()).toBe('backups');
  });

  it.each([
    ['is set back', '2027-01-07T10:00:00', '2027-01-07T11:00:00'],
    ['was set back and is right again', '2027-01-07T10:00:00', '2027-01-12T10:00:00'],
  ])('keeps every backup when the clock %s', async (_, then, now) => {
    await fill();
    const { backup } = await oldCopies();
    vi.spyOn(backups, 'run').mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
    await deleteAll(true);
    on(then);
    await value('classes:create', { name: 'Period 2', students: [{ name: 'Ada Later', sortName: '' }], schoolOk: true });
    const newer = await newBackup();
    on(now);
    expect(await finish()).toEqual(unsure(2));
    expect([backup, newer].map((path) => existsSync(path))).toEqual([true, true]);
  });

  it('keeps a backup of the very moment of the deletion, and one still on its way', async () => {
    const { backup } = await cutShort();
    const same = await newBackup();
    const coming = join(backupDir, 'TH-backup-2027-01-08T120000');
    mkdirSync(coming);
    writeFileSync(join(coming, 'vault.thdb'), 'not all here');
    on('2027-01-09T10:00:00');
    expect(await finish()).toEqual(unsure(2));
    expect([backup, same, coming].map((path) => existsSync(path))).toEqual([false, true, true]);
    expect(unfinished()).toBe('backups');
  });

  /** Runs `step` in the middle of a finish, once the files have been listed. */
  const meanwhile = (step: () => unknown) => {
    const renew = vault.renewSnapshots.bind(vault);
    vi.spyOn(vault, 'renewSnapshots').mockImplementationOnce(async () => {
      await renew();
      await step();
    });
  };

  it('spares a sample whose row is written while it finishes', async () => {
    const { later } = await cutShort();
    const key = newFileKey();
    await new Attachments({ dir: paths.attachmentsDir }).write('coming', 'file', key, Buffer.from('work'));
    meanwhile(() =>
      vault.write(
        (db) =>
          db.run(
            "INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES('coming', ?, 'Graph', 'image/jpeg', 4, '2027-01-08', '', ?)",
            [later, key],
          ),
        ['sample'],
      ),
    );
    on('2027-01-09T10:00:00');
    expect(await finish()).toEqual(DONE);
    expect(filesIn(paths.attachmentsDir)).toEqual([join(paths.attachmentsDir, 'coming.tha')]);
  });

  it('removes no sample file if the app locks while it finishes', async () => {
    await cutShort();
    await new Attachments({ dir: paths.attachmentsDir }).write('orphan', 'file', newFileKey(), Buffer.from('old'));
    meanwhile(() => vault.lock());
    on('2027-01-09T10:00:00');
    expect(await finish()).toMatchObject({ ok: false, message: expect.stringContaining('work sample files') });
    expect(filesIn(paths.attachmentsDir)).toEqual([join(paths.attachmentsDir, 'orphan.tha')]);
    await vault.unlock(PASSCODE);
    expect(unfinished()).not.toBeNull();
  });

  /**
   * A deletion that the disk does not take, and then a backup made as the schedule makes one: from the
   * older file, which has every student in it.
   */
  async function deletedButNotSaved() {
    await fill();
    await vault.flush();
    // A folder where the new file is written first: no save works, and the old file stays.
    mkdirSync(`${paths.vaultFile}.tmp`);
    on('2027-01-08T15:05:00.000');
    expect((await deleteAll(true)).ok).toBe(false);
    on('2027-01-08T15:05:00.100');
    const files = await vault.saveForCopy();
    expect(files).toBe('behind');
    const made = await backups.run('daily');
    if (!made.ok) throw new Error(made.error);
    const stale = join(backupDir, made.info.id);
    const [held] = await dataFiles(stale);
    expect(held!.plain.includes(NAME)).toBe(true);
    held!.db.close();
    rmSync(`${paths.vaultFile}.tmp`, { recursive: true });
    return stale;
  }

  it('removes a backup made before the deletion could be saved, when finishing saves it', async () => {
    const stale = await deletedButNotSaved();
    // Nothing says when, until a save works.
    expect(note()).toBe('backups');
    on('2027-01-08T15:05:00.900');
    expect(await finish()).toEqual(DONE);
    expect(existsSync(stale)).toBe(false);
    expect(unfinished()).toBeNull();
  });

  it('goes by the first save that works, also one made before finishing', async () => {
    const stale = await deletedButNotSaved();
    // Added while the disk still holds the old data.
    await value('classes:create', { name: 'Period 2', students: [{ name: 'Ada Later', sortName: '' }], schoolOk: true });
    on('2027-01-08T15:05:00.500');
    await vault.flush(); // as the next try does by itself
    await vi.waitFor(() => expect(note()).toContain(' '));
    on('2027-01-09T10:00:00');
    const newer = await newBackup();
    on('2027-01-10T10:00:00');
    expect(await finish()).toEqual(DONE);
    expect([stale, newer].map((path) => existsSync(path))).toEqual([false, true]);
  });
});
