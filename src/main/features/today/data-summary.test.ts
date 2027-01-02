import { createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session } from 'electron';
import { afterAll, expect, it, vi } from 'vitest';
import { addDays, localDate } from '../../../shared/dates';
import { MIN_PASSCODE_LENGTH } from '../../../shared/passcode';
import type { Settings } from '../../../shared/types';
import { encryptBytes } from '../../crypto/envelope';
import { createKeyFile } from '../../crypto/keyfile';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { resolvePaths, type Paths } from '../../paths';
import { refusePermissions } from '../../security/permissions';
import { SettingsStore } from '../../settings';
import { Attachments, newFileKey } from '../../vault/attachments';
import { Backups } from '../../vault/backup';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { dataSummary } from './data-summary';

const doc = dataSummary({ version: '9.8.7', date: '2027-03-05' });
// The words as they are read, without the markup.
const text = doc.body.text.replace(/<\/?span[^>]*>/g, '').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const folder = mkdtempSync(join(tmpdir(), 'th-summary-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

it('names the build it describes', () => {
  expect(doc.title).toBe("Teacher's Helper data handling");
  expect(text).toContain('Version 9.8.7, made March 5, 2027');
});

it.each([
  'The data file and the files of student work are encrypted with AES-256-GCM, a widely used encryption standard',
  'no network connections',
  'No field is for health, accommodations or discipline',
  'asks her to leave these out where she writes a note or a family contact',
  'she has to confirm that her school allows it',
  'The file it was made from stays where it was',
  'the old passcode and recovery code then open only backups and copies made before',
  'deletes every student, all that is kept about them, and the older copies on the Mac',
  'A task not linked to a student stays, even with a name typed in it',
  'Older backups keep the data until they are deleted, unless she ticks that those in the backup folder go too',
  'It holds everything, with the student records and student work',
  'a file of scores she saves for a spreadsheet',
  'The app records no sound',
  'on the Mac itself if it has Apple silicon, while on a Mac with an Intel processor macOS may send the audio to Apple',
  'puts no student record in a request, and the part that makes requests does not read them',
  'no account, no usage tracking (telemetry) and no update check',
  'Application Support',
  "the teacher's own Mac",
  'there is no server',
  'encrypted recovery copies beside it',
  'a list of teaching files and the words in them',
  'recovery code',
  'no one can recover the data',
  'opens in her browser',
  'the index of their text',
  'a small settings file',
  'An export she makes herself',
  'Claude is an online AI service from the company Anthropic',
  'The app itself sends nothing to it',
  'the app writes a request file and she hands it to Claude',
  'what she types in the form, the text of teaching files she chooses or such a file itself',
  'topic labels she ticks',
  'She is shown all of it first',
  'What she types and which files she chooses is up to her',
  'depends on her plan and her privacy settings there, such as “Help Improve our AI models”',
  'Requests to Claude and its answers, in the hand-off folder, until each is answered and decided, or removed. After restoring a backup she may have to clear older ones there herself',
  'lesson outlines, questions, and requests to Claude with their drafts',
  'it can show the title of a task or checklist, and the app takes it away when it locks',
  'stays in older backups and recovery copies until those are gone',
  'made before a backup is restored or when the data file was damaged do not go by themselves',
  '“Delete all student data” clears them, and so does “Someone may know my passcode” with “Delete those backups too” ticked',
  'source code is public',
])('says "%s"', (phrase) => expect(text).toContain(phrase));

it('gives the shortest passcode the app takes', () => {
  expect(text).toContain(`a passcode of at least ${MIN_PASSCODE_LENGTH} characters`);
});

it('gives the idle times the app allows', () => {
  const settings = new SettingsStore(join(folder, 'settings.json'), { autoLockMinutes: 15 } as Settings);
  const shortest = settings.update({ autoLockMinutes: 0 }).autoLockMinutes;
  const longest = settings.update({ autoLockMinutes: 10_000 }).autoLockMinutes;
  expect(text).toContain(`${shortest} to ${longest} minutes`);
});

// The two numbers are private to backup.ts, so they are found by letting it thin out years of backups.
it('says how long backups are kept', async () => {
  const dir = join(folder, 'backups');
  const now = new Date(2029, 5, 20, 12);
  // One a day, ending yesterday, since all of today's are kept.
  for (let ago = 1; ago <= 800; ago++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 12);
    const backup = join(dir, `TH-backup-${localDate(at)}T120000`);
    mkdirSync(backup, { recursive: true });
    writeFileSync(join(backup, 'manifest.json'), JSON.stringify({ createdAt: at.toISOString(), appVersion: '1', bytes: 0 }));
  }
  const backups = new Backups({ paths: { userData: folder, attachmentsDir: join(folder, 'attachments') } as Paths, getBackupDir: () => dir, clock: { now: () => now }, appVersion: '1' });
  await backups.prune();
  const kept = (await backups.list()).map(({ createdAt }) => localDate(new Date(createdAt)));
  const months = new Set(kept.map((day) => day.slice(0, 7))).size;
  // The days with no gap between them, counting back from the newest.
  const days = kept.findIndex((day, i) => day !== addDays(kept[0]!, -i));
  expect(text).toContain(`from each of the ${days} most recent days that have one`);
  expect(text).toContain(`from each of the ${months} most recent months that have one`);
});

it('no longer says that there are no student records', () => expect(text).not.toContain('no student records'));

it('names the buttons as they are on the screen', () => {
  const settings = (file: string) => readFileSync(join(__dirname, '../../../renderer/src', file), 'utf8');
  for (const [name, file] of [
    ['Delete all student data', 'features/people/StudentDataPanel.tsx'],
    ['Someone may know my passcode', 'components/SecurityPanel.tsx'],
  ] as const) {
    expect(text).toContain(`“${name}” in Settings`);
    expect(settings(file)).toContain(`'${name}'`);
  }
  expect(settings('components/SecurityPanel.tsx')).toMatch(/^\s+Delete those backups too$/m);
});

it('names everything that is kept about a student', async () => {
  const db = await Db.create();
  migrate(db);
  const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map(({ name }) => name);
  // Also what refers to a student by way of another table, as a seat does.
  const about = new Set(['student']);
  for (let before = 0; before < about.size; ) {
    before = about.size;
    for (const table of tables) {
      const parents = db.all<{ table: string }>(`PRAGMA foreign_key_list("${table}")`).map((key) => key.table);
      if (parents.some((parent) => about.has(parent))) about.add(table);
    }
  }
  const columns = db.all<{ name: string }>('PRAGMA table_info(student)').map(({ name }) => name);
  db.close();

  // A new table or column about a student fails here until the page names it.
  const said: Record<string, string> = {
    student: 'their names',
    enrolment: 'their classes',
    seat: 'seats',
    note: 'the notes the teacher writes',
    note_draft: 'the notes the teacher writes',
    score: 'scores',
    criterion_score: 'scores',
    comment_use: 'comments',
    contact: 'family contacts',
    conference_sheet: 'conference sheets',
    sample: 'pictures or PDFs of their work',
    task: 'tasks about them',
    keep_apart: 'which students to keep apart',
    group_member: 'the last groups with their roles',
    picked: 'who has been picked in class',
  };
  expect([...about].sort()).toEqual(Object.keys(said).sort());
  const saidOfColumns: Record<string, string> = {
    name: 'their names',
    sort_name: 'their names',
    preferred_name: 'their names',
    pronunciation: 'how to say them',
    code: 'a code for each student',
  };
  expect(columns.filter((name) => !['id', 'practice', 'created_at'].includes(name)).sort()).toEqual(Object.keys(saidOfColumns).sort());
  const stored = /About students: .*?\./.exec(text)![0];
  for (const phrase of [...Object.values(said), ...Object.values(saidOfColumns)]) expect(stored).toContain(phrase);
});

it('says that no field is for health, accommodations or discipline, and no column is', async () => {
  const db = await Db.create();
  migrate(db);
  const columns = db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .flatMap(({ name }) => db.all<{ name: string }>(`PRAGMA table_info("${name}")`).map((column) => `${name}.${column.name}`));
  db.close();
  // What the page says is stored has its place.
  for (const stored of ['student.name', 'seat.row', 'note.text', 'criterion_score.level_id', 'comment_use.text', 'contact.topic', 'conference_sheet.content', 'sample.key']) {
    expect(columns).toContain(stored);
  }
  expect(columns.filter((name) => /health|medic|allerg|diagnos|accommod|iep|disab|disciplin|behavio|incident/i.test(name))).toEqual([]);
});

it('says that each piece of student work has its own key, and where its copy for the backups is', async () => {
  const dir = join(folder, 'work');
  const backupDir = join(folder, 'work backups');
  const paths = resolvePaths(dir, folder);
  const files = new Attachments({ dir: paths.attachmentsDir });
  const keys = [newFileKey(), newFileKey()];
  for (const [i, key] of keys.entries()) await files.write(`sample-${i}`, 'file', key, Buffer.from(`drawing ${i}`));
  await expect(files.read('sample-0', 'file', keys[1]!)).rejects.toThrow();
  const { keyFile, dataKey } = createKeyFile('correct horse', generateRecoveryCode(), { name: 'scrypt', N: 1024, r: 8, p: 1 });
  writeFileSync(paths.vaultFile, encryptBytes(dataKey, Buffer.from('data'), 'vault'));
  writeFileSync(paths.keysFile, JSON.stringify(keyFile));
  const made = await new Backups({ paths, getBackupDir: () => backupDir, clock: { now: () => new Date() }, appVersion: '1' }).run('manual');
  expect(made).toMatchObject({ ok: true });
  expect(text).toContain('in the folder TH-attachments there, once for all backups');
  for (const i of [0, 1]) {
    const copy = readFileSync(join(backupDir, 'TH-attachments', `sample-${i}.tha`));
    expect(copy.toString('latin1')).not.toContain('drawing');
    expect(copy).toEqual(readFileSync(join(paths.attachmentsDir, `sample-${i}.tha`)));
  }
});

it('says that no sound is recorded, and a window is never given the microphone', () => {
  const session = { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() };
  refusePermissions(session as unknown as Session);
  const answer = vi.fn();
  session.setPermissionRequestHandler.mock.calls[0]![0](null, 'media', answer);
  expect(answer).toHaveBeenCalledExactlyOnceWith(false);
  expect(session.setPermissionCheckHandler.mock.calls[0]![0](null, 'media')).toBe(false);
});

// The name in the text is checked by opening what the app writes with that method, and nothing else of it.
it('names the encryption that the data is written with', () => {
  const key = randomBytes(32);
  const envelope = encryptBytes(key, Buffer.from('a task'), 'vault');
  const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(4, 16));
  decipher.setAAD(Buffer.from('vault'));
  decipher.setAuthTag(envelope.subarray(16, 32));
  expect(Buffer.concat([decipher.update(envelope.subarray(32)), decipher.final()]).toString()).toBe('a task');
});
