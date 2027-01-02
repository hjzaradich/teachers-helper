import { createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { addDays, localDate } from '../../../shared/dates';
import { MIN_PASSCODE_LENGTH } from '../../../shared/passcode';
import type { Settings } from '../../../shared/types';
import { encryptBytes } from '../../crypto/envelope';
import type { Paths } from '../../paths';
import { SettingsStore } from '../../settings';
import { Backups } from '../../vault/backup';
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
  'The data file is encrypted with AES-256-GCM, a widely used encryption standard',
  'no network connections',
  'no student records',
  'no account, no usage tracking (telemetry) and no update check',
  'Application Support',
  "the teacher's own Mac",
  'there is no server',
  'encrypted recovery copies beside it',
  'so that the app can search inside them',
  'recovery code',
  'no one can recover the data',
  'opens in her browser',
  'the index of their text',
  'A small settings file',
  'An export she makes herself',
  'Claude is an online AI service from the company Anthropic',
  'This version sends it nothing and has no way to',
  'which the teacher hands to Claude herself',
  'what she types or pastes about a lesson',
  'topic, class length, groups, equipment and budget',
  'teaching materials and topic labels',
  'will not put student records in them',
  'This page will be updated',
  'it can show the title of a task or checklist, and the app takes it away when it locks',
  'stays in older backups and recovery copies until those are gone',
  'made before a backup is restored or when the data file was damaged, stay until someone deletes them by hand',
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

// The name in the text is checked by opening what the app writes with that method, and nothing else of it.
it('names the encryption that the data is written with', () => {
  const key = randomBytes(32);
  const envelope = encryptBytes(key, Buffer.from('a task'), 'vault');
  const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(4, 16));
  decipher.setAAD(Buffer.from('vault'));
  decipher.setAuthTag(envelope.subarray(16, 32));
  expect(Buffer.concat([decipher.update(envelope.subarray(32)), decipher.final()]).toString()).toBe('a task');
});
