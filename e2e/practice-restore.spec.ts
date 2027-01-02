// The practice class has work samples, so it shows that they survive a backup, their removal and a restore.
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decryptBytes } from '../src/main/crypto/envelope';
import { parseKeyFile, unlockWithPasscode } from '../src/main/crypto/keyfile';
import { Attachments } from '../src/main/vault/attachments';
import { Db } from '../src/main/vault/db';
import { completeFirstRun, expect, goTo, loadPractice, test } from './fixtures';

/**
 * The work samples as they can be opened: each sample row's file, with that row's key. No screen shows
 * them yet, so this reads the app's own files, with the passcode.
 */
async function samplesOnDisk(userDataDir: string): Promise<Record<string, string>> {
  const keyFile = parseKeyFile(readFileSync(`${userDataDir}/vault.keys.json`, 'utf8'));
  const dataKey = unlockWithPasscode(keyFile, 'correct horse');
  const db = await Db.open(decryptBytes(dataKey, readFileSync(`${userDataDir}/vault.thdb`), 'vault'));
  const rows = db.all<{ id: string; key: Uint8Array; bytes: number }>('SELECT id, key, bytes FROM sample');
  db.close();
  const files = new Attachments({ dir: `${userDataDir}/attachments` });
  const found: Record<string, string> = {};
  for (const { id, key, bytes } of rows) {
    const picture = await files.read(id, 'file', key);
    const whole = picture?.length === bytes && picture.subarray(0, 2).equals(Buffer.from([0xff, 0xd8]));
    found[id] = whole ? createHash('sha256').update(picture).digest('hex') : 'cannot be opened';
  }
  return found;
}

test('the practice class comes back from a backup with its work samples', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await loadPractice(page);
  await goTo(page, 'Settings');
  const restores = page.getByRole('button', { name: 'Restore…' });
  await expect(restores).toHaveCount(1); // the first unlock's, from before the class was loaded
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(restores).toHaveCount(2);
  const before = await samplesOnDisk(userDataDir);
  expect(Object.keys(before).length).toBeGreaterThan(30);
  expect(Object.values(before)).not.toContain('cannot be opened');

  await page.evaluate(() => (window as any).th.invoke('practice:remove'));
  expect(readdirSync(`${userDataDir}/attachments`)).toEqual([]);

  // The list is newest first, and removing the class made no backup.
  await restores.first().click();
  await page.getByRole('region', { name: 'Backups' }).getByLabel('Passcode').fill('correct horse');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).th.invoke('practice:status'))).toEqual({ loaded: true });
  expect(await samplesOnDisk(userDataDir)).toEqual(before);
  await expect(page.getByText(/work sample file/)).toHaveCount(0);
});
