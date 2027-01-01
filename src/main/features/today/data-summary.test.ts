import { createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { MIN_PASSCODE_LENGTH } from '../../../shared/passcode';
import type { Settings } from '../../../shared/types';
import { encryptBytes } from '../../crypto/envelope';
import { SettingsStore } from '../../settings';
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
  'AES-256-GCM',
  'no network connections',
  'no student records',
  'no account, no telemetry and no update check',
  'Application Support',
  'recovery code',
  'no one can recover the data',
  'open in her browser',
  'The index of their text',
  'A small settings file',
  'An export',
  'The Claude hand-off is not in this version',
  'no student information',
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

// The name in the text is checked by opening what the app writes with that method, and nothing else of it.
it('names the encryption that the data is written with', () => {
  const key = randomBytes(32);
  const envelope = encryptBytes(key, Buffer.from('a task'), 'vault');
  const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(4, 16));
  decipher.setAAD(Buffer.from('vault'));
  decipher.setAuthTag(envelope.subarray(16, 32));
  expect(Buffer.concat([decipher.update(envelope.subarray(32)), decipher.final()]).toString()).toBe('a task');
});
