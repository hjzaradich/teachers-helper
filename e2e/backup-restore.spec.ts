import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { ElectronApplication, Page } from '@playwright/test';
import { addTask, completeFirstRun, expect, mainWindow, test, unlock } from './fixtures';

test('a backup brings the data back after the data files are lost', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Order yeast');
  await ctx.page.getByRole('link', { name: 'Settings' }).click(); await ctx.page.getByRole('button', { name: 'Back up now' }).click();
  await expect(ctx.page.getByRole('button', { name: 'Restore…' })).toHaveCount(2);   // the first-unlock backup, then this one with the task in it
  await ctx.app.close(); rmSync(`${userDataDir}/vault.thdb`); rmSync(`${userDataDir}/vault.keys.json`); rmSync(`${userDataDir}/vault.keys.copy.json`);
  const { page } = await relaunch();
  await page.getByRole('link', { name: 'Restore from a backup' }).click();
  await page.getByRole('button', { name: 'Restore…' }).first().click();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});
test('a damaged data file offers a recent copy', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Order yeast');
  await ctx.app.close(); writeFileSync(`${userDataDir}/vault.thdb`, 'garbage');
  const { page } = await relaunch();
  await page.getByLabel('Passcode').fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Your data file is damaged. Choose a copy to restore.')).toBeVisible();
  await page.getByRole('button', { name: 'Restore…' }).first().click();
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});
test('an unusable backup folder shows a warning and the app keeps working', async ({ launchApp, documentsDir }) => {   // Review Focus 2
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await expect(ctx.page.getByText(/Last backup: /)).toBeVisible();                 // the first-unlock backup has finished writing
  await restoreButtons(ctx.page).click();
  await expect(passcodeField(ctx.page)).toBeFocused();
  await ctx.page.keyboard.press('Escape');
  await expect(passcodeField(ctx.page)).toHaveCount(0);
  await expect(restoreButtons(ctx.page)).toBeFocused();
  const backups = `${documentsDir}/Teacher's Helper/Backups`;
  rmSync(backups, { recursive: true }); writeFileSync(backups, 'not a folder');
  await ctx.page.getByRole('button', { name: 'Back up now' }).click();
  await expect(ctx.page.getByText('The backup did not work. Check the backup folder in Settings.')).toBeVisible();
  await expect(ctx.page.getByText('The backup folder cannot be used.')).toBeVisible();
  await expect(ctx.page.getByText(/Last backup that worked: /)).toBeVisible();
  await ctx.page.getByRole('link', { name: 'Today' }).click(); await addTask(ctx.page, 'Still works');
});

const FAILED = 'The backup did not work. Check the backup folder in Settings.';
const backupFolder = (documentsDir: string) => `${documentsDir}/Teacher's Helper/Backups`;
const backupsIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((name) => existsSync(`${dir}/${name}/manifest.json`)) : []);
const restoreButtons = (page: Page) => page.getByRole('button', { name: 'Restore…' });
// The field of a restore form. Settings has a second passcode field, for the export.
const passcodeField = (page: Page) => page.locator('.copies').getByLabel('Passcode', { exact: true });
const pickNext = (app: ElectronApplication, dir: string) =>
  app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d; }, dir);

async function giveSecret(page: Page, secret: string) {
  await passcodeField(page).fill(secret);
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
}

test('the warning stays in a window that loads later, until a backup works', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const dir = backupFolder(documentsDir);
  await expect.poll(() => backupsIn(dir)).toHaveLength(1);
  rmSync(dir, { recursive: true }); writeFileSync(dir, 'not a folder');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('back up');
  await page.keyboard.press('Enter');
  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('The backup folder cannot be used.');
  await page.reload();
  await expect(page.getByText(FAILED)).toBeVisible();
  rmSync(dir);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.getByText(/Last backup: /)).toBeVisible();
  await expect(page.getByText(FAILED)).toHaveCount(0);
});

test('a change made before a lock is backed up at the next quit, and an unchanged file is not', async ({ launchApp, relaunch, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const dir = backupFolder(documentsDir);
  await expect.poll(() => backupsIn(dir)).toHaveLength(1);
  await addTask(ctx.page, 'Order yeast');
  await ctx.page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await ctx.app.close();
  expect(backupsIn(dir)).toHaveLength(2);
  const again = await relaunch(); await unlock(again.page, 'correct horse');
  await again.app.close();
  expect(backupsIn(dir)).toHaveLength(2);
});

test('in Settings a wrong passcode changes nothing, and a restore goes back to the copy', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(restoreButtons(page)).toHaveCount(1);
  await page.getByRole('link', { name: 'Today' }).click(); await addTask(page, 'Added later');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(passcodeField(page)).toHaveCount(0);
  await restoreButtons(page).click();
  await expect(passcodeField(page)).toBeFocused();
  await giveSecret(page, 'wrong horse');
  await expect(passcodeField(page)).toHaveAccessibleDescription(/That does not open this copy/);
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  // Closing the form, either way, takes the error with it.
  await passcodeField(page).press('Escape');
  await expect(passcodeField(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await restoreButtons(page).click();
  await giveSecret(page, 'wrong horse');
  await expect(passcodeField(page)).toHaveAccessibleDescription(/That does not open this copy/);
  await restoreButtons(page).click();
  await expect(passcodeField(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await restoreButtons(page).click();
  await giveSecret(page, 'correct horse');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText('No tasks yet.')).toBeVisible();
});

test('on a new computer: another folder, the recovery code, then a new passcode', async ({ launchApp, relaunch, userDataDir, documentsDir }) => {
  const ctx = await launchApp(); const { recoveryCode } = await completeFirstRun(ctx, 'correct horse');
  await addTask(ctx.page, 'Order yeast');
  await ctx.app.close();
  rmSync(userDataDir, { recursive: true }); mkdirSync(userDataDir);
  const moved = `${documentsDir}/From the old computer`;
  renameSync(backupFolder(documentsDir), moved); rmSync(`${documentsDir}/Teacher's Helper`, { recursive: true });

  const { app, page } = await relaunch();
  await page.getByRole('link', { name: 'Restore from a backup' }).click();
  await expect(page.getByText('There are no copies to restore here.')).toBeVisible();
  await pickNext(app, moved);
  await page.getByRole('button', { name: 'Choose another folder…' }).click();
  await expect(restoreButtons(page)).toHaveCount(2);
  await restoreButtons(page).first().click();
  await giveSecret(page, recoveryCode.toLowerCase());
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expect(page.getByText('Your data is restored.')).toBeVisible();
  for (const d of ['Library', 'Backups', 'Claude hand-off']) expect(existsSync(`${documentsDir}/Teacher's Helper/${d}`)).toBe(true);
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode);
  await page.getByLabel('New passcode').fill('battery staple'); await page.getByLabel('Type it again').fill('battery staple');
  await page.getByRole('button', { name: 'Set passcode and unlock' }).click();
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
  await expect(page.getByText('Your data is restored.')).toHaveCount(0);
});

test('a damaged file: an older backup asks for its own passcode, and no copies at all is explained', async ({ launchApp, relaunch, userDataDir, documentsDir }) => {
  const ctx = await launchApp(); const { recoveryCode } = await completeFirstRun(ctx, 'correct horse');
  await addTask(ctx.page, 'Order yeast');
  await ctx.app.close();
  const moved = `${documentsDir}/Moved`;
  renameSync(backupFolder(documentsDir), moved);
  rmSync(`${userDataDir}/snapshots`, { recursive: true });
  writeFileSync(`${userDataDir}/vault.thdb`, 'garbage');

  const { app, page } = await relaunch();
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode);
  await page.getByLabel('New passcode').fill('battery staple'); await page.getByLabel('Type it again').fill('battery staple');
  await page.getByRole('button', { name: 'Set passcode and unlock' }).click();
  await expect(page.getByText('Your data file is damaged. Choose a copy to restore.')).toBeVisible();
  await expect(page.getByText('There are no copies to restore here.')).toBeVisible();
  await pickNext(app, moved);
  await page.getByRole('button', { name: 'Choose another folder…' }).click();
  await restoreButtons(page).first().click();
  await expect(passcodeField(page)).toBeFocused();
  await expect(passcodeField(page)).toHaveAccessibleDescription(/That does not open this copy/);
  await giveSecret(page, recoveryCode); // left locked, so this screen must move on by itself
  await expect(page.getByLabel('Recovery code')).toBeVisible();
  await page.getByRole('link', { name: 'Use my passcode' }).click();
  await unlock(page, 'correct horse'); // the restored keys file has the passcode of its time
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

test('files damaged on disk while the app is open are repaired before they are backed up', async ({ launchApp, userDataDir, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await addTask(page, 'Order yeast');
  await expect.poll(() => backupsIn(backupFolder(documentsDir))).toHaveLength(1);
  for (const [i, file] of ['vault.thdb', 'vault.keys.json'].entries()) {
    await page.waitForTimeout(400); // past the save, which would repair the file by itself
    writeFileSync(`${userDataDir}/${file}`, 'THV1' + 'x'.repeat(500));
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(restoreButtons(page)).toHaveCount(2 * i + 2); // each restore makes one as well
    await restoreButtons(page).first().click();
    await giveSecret(page, 'correct horse');
    await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
  }
});

for (const open of [true, false]) test(`a restore over ${open ? 'open' : 'locked'} data stuck behind a hung backup does not keep the app from quitting`, async ({ launchApp, relaunch, documentsDir }) => {
  test.skip(process.platform === 'win32', 'needs a named pipe');
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const dir = backupFolder(documentsDir);
  await expect.poll(() => backupsIn(dir)).toHaveLength(1);
  await addTask(page, 'Order yeast');
  const [id] = backupsIn(dir);
  const elsewhere = `${documentsDir}/Elsewhere`;
  mkdirSync(elsewhere); renameSync(`${dir}/${id}`, `${elsewhere}/${id}`);
  mkdirSync(`${dir}/stuck`); execFileSync('mkfifo', [`${dir}/stuck/manifest.json`]);
  await app.evaluate(() => { (globalThis as any).__thTest.backupLimitMs = 1000; });
  await page.evaluate(async ([from, name, stayOpen]) => {
    const { th } = window as any;
    void th.invoke('backup:runNow').catch(() => {});
    await new Promise((done) => setTimeout(done, 300));
    if (!stayOpen) await th.invoke('vault:lock');
    void th.invoke('backup:restore', { id: name, dir: from, passcode: 'correct horse' }).catch(() => {});
  }, [elsewhere, id, open] as const);
  await page.waitForTimeout(1000); // the check of the passcode is over, and the restore waits
  await expect(page.getByRole('heading', { name: open ? 'Today' : "Teacher's Helper is locked" })).toBeVisible();
  const started = Date.now();
  const exited = new Promise((done) => app.process().once('exit', done));
  await app.evaluate(({ app }) => void setTimeout(() => app.quit()));
  await exited;
  expect(Date.now() - started).toBeLessThan(8000); // the restore itself would wait for 15 seconds
  rmSync(`${dir}/stuck`, { recursive: true });
  const again = await relaunch(); await unlock(again.page, 'correct horse');
  await expect(again.page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

test('work that a restore from Settings replaced is the newest copy in the list, and comes back from there', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const openSettings = () => page.getByRole('link', { name: 'Settings' }).click();
  await addTask(page, 'morning');
  await openSettings();
  await expect(restoreButtons(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(restoreButtons(page)).toHaveCount(2);
  await expect(page.getByText('What is in the app now is backed up first')).toBeVisible();
  await page.getByRole('link', { name: 'Today' }).click(); await addTask(page, 'afternoon work');

  await openSettings();
  await restoreButtons(page).first().click();
  await giveSecret(page, 'correct horse');
  await expect(page.getByRole('checkbox', { name: 'morning' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(1);

  await openSettings();
  await expect(restoreButtons(page)).toHaveCount(3);
  await restoreButtons(page).first().click();
  await giveSecret(page, 'correct horse');
  await expect(page.getByRole('checkbox', { name: 'afternoon work' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
});

test('a restore from Settings changes nothing if the backup folder cannot take a copy first', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const dir = backupFolder(documentsDir);
  await expect.poll(() => backupsIn(dir)).toHaveLength(1);
  await addTask(page, 'Order yeast');
  const [id] = backupsIn(dir);
  const moved = `${documentsDir}/Moved`;
  renameSync(dir, moved); writeFileSync(dir, 'not a folder');
  const answer = await page.evaluate(
    ([from, name]) =>
      (window as any).th.invoke('backup:restore', { id: name, dir: from, passcode: 'correct horse' }).catch((e: Error) => e.message),
    [moved, id],
  );
  expect(answer).toMatch(/^Nothing was restored, .* The backup folder cannot be used\./);
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

const KEYS_UNUSABLE = 'The file that unlocks your data is missing or damaged.';

test('one lost keys file is put back from its copy, and without both she is led to a backup', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); const { recoveryCode } = await completeFirstRun(ctx, 'correct horse');
  await addTask(ctx.page, 'Order yeast');
  await ctx.app.close();
  const keys = `${userDataDir}/vault.keys.json`;
  const copy = `${userDataDir}/vault.keys.copy.json`;
  writeFileSync(keys, 'garbage');
  const again = await relaunch(); await unlock(again.page, 'correct horse');
  await expect(again.page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
  expect(readFileSync(keys, 'utf8')).toBe(readFileSync(copy, 'utf8'));
  await again.app.close();

  rmSync(keys); writeFileSync(copy, 'garbage');
  const { page } = await relaunch();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('alert')).toContainText(KEYS_UNUSABLE);
  await expect(page.getByText('Your data file is damaged')).toHaveCount(0);
  await expect(restoreButtons(page).first()).toBeVisible();
  await expect(page.getByText('Automatic copy')).toHaveCount(0);

  // The recovery code leads to the same place, and opens the backup too.
  await page.getByRole('link', { name: 'Go back' }).click();
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode);
  await page.getByLabel('New passcode').fill('battery staple'); await page.getByLabel('Type it again').fill('battery staple');
  await page.getByRole('button', { name: 'Set passcode and unlock' }).click();
  await expect(page.getByRole('alert')).toContainText(KEYS_UNUSABLE);
  await restoreButtons(page).first().click();
  await expect(page.getByText('Your data is restored.')).toBeVisible();
  await page.getByRole('link', { name: 'Use my passcode' }).click();
  await unlock(page, 'correct horse');
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

const UPGRADE = { env: { TH_TEST_EXTRA_MIGRATION: '1' } };

test('an upgrade backs up the data as it was first', async ({ launchApp, relaunch, userDataDir, documentsDir }) => {
  await completeFirstRun(await launchApp(), 'correct horse');
  const dir = backupFolder(documentsDir);
  await expect.poll(() => backupsIn(dir)).toHaveLength(1);
  const { app, page } = await relaunch(UPGRADE);
  rmSync(dir, { recursive: true });
  const before = readFileSync(`${userDataDir}/vault.thdb`);
  await unlock(page, 'correct horse');
  await app.close();
  expect(backupsIn(dir)).toHaveLength(1);
  expect(readFileSync(`${dir}/${backupsIn(dir)[0]}/vault.thdb`).equals(before)).toBe(true);
});

test('an upgrade goes on without a backup folder, and says so', async ({ launchApp, relaunch, documentsDir }) => {
  await completeFirstRun(await launchApp(), 'correct horse');
  const { page } = await relaunch(UPGRADE);
  const dir = backupFolder(documentsDir);
  rmSync(dir, { recursive: true }); writeFileSync(dir, 'not a folder');
  await unlock(page, 'correct horse');
  await expect(page.getByText(FAILED)).toBeVisible();
});

test('a backup folder that does not answer holds up a quit only for a while', async ({ launchApp, relaunch, documentsDir }) => {
  test.skip(process.platform === 'win32', 'needs a named pipe');
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const dir = backupFolder(documentsDir);
  await expect.poll(() => backupsIn(dir)).toHaveLength(1);
  await addTask(page, 'Order yeast');
  // Reading a pipe that nobody writes to never ends, like a network drive that has gone away.
  mkdirSync(`${dir}/stuck`); execFileSync('mkfifo', [`${dir}/stuck/manifest.json`]);
  await app.evaluate(() => { (globalThis as any).__thTest.backupLimitMs = 1000; });
  const exited = new Promise((done) => app.process().once('exit', done));
  const main = await mainWindow(app);
  const isVisible = () => main.evaluate((win) => win.isVisible());
  await app.evaluate(({ app }) => void setTimeout(() => app.quit()));
  await expect.poll(isVisible, { intervals: [50] }).toBe(false);
  await exited;
  rmSync(`${dir}/stuck`, { recursive: true });
  const again = await relaunch(); await unlock(again.page, 'correct horse');
  await expect(again.page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});
test('a backup keeps the attachments once, brings them back, and says when one is gone', async ({ launchApp, userDataDir, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  // No screen attaches files yet. The app copies whatever is named like one of its attachments, and reads none.
  const file = `${userDataDir}/attachments/made-up.tha`;
  const bytes = 'THV1 stands in here for an encrypted work sample';
  mkdirSync(`${userDataDir}/attachments`, { recursive: true }); writeFileSync(file, bytes);
  await ctx.page.getByRole('link', { name: 'Settings' }).click(); await ctx.page.getByRole('button', { name: 'Back up now' }).click();
  await expect(ctx.page.getByRole('button', { name: 'Restore…' })).toHaveCount(2);
  const backups = `${documentsDir}/Teacher's Helper/Backups`;
  expect(readdirSync(`${backups}/TH-attachments`)).toEqual(['made-up.tha']);
  rmSync(file);

  const restoreNewest = async () => {
    await ctx.page.getByRole('button', { name: 'Restore…' }).first().click();
    await ctx.page.getByRole('region', { name: 'Backups' }).getByLabel('Passcode').fill('correct horse');
    await ctx.page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(ctx.page.getByRole('heading', { name: 'Today' })).toBeVisible();
  };
  await restoreNewest();
  await expect.poll(() => existsSync(file) && readFileSync(file, 'utf8')).toBe(bytes);
  await expect(ctx.page.getByText(/could not be found whole/)).toHaveCount(0);

  // The backup made before that restore did not have the file. The one before it does.
  rmSync(file); rmSync(`${backups}/TH-attachments/made-up.tha`);
  await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.page.getByRole('button', { name: 'Restore…' }).nth(1).click();
  await ctx.page.getByRole('region', { name: 'Backups' }).getByLabel('Passcode').fill('correct horse'); await ctx.page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(ctx.page.getByText('Your data is restored. 1 work sample file could not be found whole in the backup.', { exact: false })).toBeVisible();
  await expect(ctx.page.getByText(/restore again, before you add anything new/)).toBeVisible();
});
