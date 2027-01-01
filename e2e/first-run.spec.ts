import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { completeFirstRun, expect, test } from './fixtures';

test('first run: passcode, recovery code, folders, then Today', async ({ launchApp, documentsDir, userDataDir }) => {
  const { app, page } = await launchApp();
  await page.getByLabel('Passcode', { exact: true }).fill('abc12'); await page.getByLabel('Type it again').fill('abc12');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await page.getByLabel('Type it again').fill('correct horse');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('recovery-code')).toHaveText(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByRole('button', { name: 'Print' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__thTest.printCalls)).toBe(1);
  await page.getByLabel('I have printed or written down this code').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(`${documentsDir}/Teacher's Helper/Library`)).toBeVisible();
  expect(existsSync(`${userDataDir}/vault.thdb`)).toBe(false);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  for (const d of ['Library', 'Backups', 'Claude hand-off']) expect(existsSync(`${documentsDir}/Teacher's Helper/${d}`)).toBe(true);
});
test('after a restart the passcode is required; a wrong one is refused', async ({ launchApp, relaunch }) => {
  await completeFirstRun(await launchApp(), 'correct horse');
  const { page } = await relaunch();
  await page.getByLabel('Passcode').fill('wrong horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('That passcode is not right.')).toBeVisible();
  await page.getByLabel('Passcode').fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
test('the recovery code opens the app and sets a new passcode', async ({ launchApp, relaunch }) => {
  const { recoveryCode } = await completeFirstRun(await launchApp(), 'correct horse');
  const { page } = await relaunch();
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode.toLowerCase());
  await page.getByLabel('New passcode').fill('battery staple'); await page.getByLabel('Type it again').fill('battery staple');
  await page.getByRole('button', { name: 'Set passcode and unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
test('data from a newer version is refused and left untouched', async ({ launchApp, relaunch, userDataDir }) => {   // Review Focus 5
  await completeFirstRun(await launchApp({ env: { TH_TEST_EXTRA_MIGRATION: '1' } }), 'correct horse');
  const { page } = await relaunch();
  const before = readFileSync(`${userDataDir}/vault.thdb`);
  await page.getByLabel('Passcode').fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Install the newest version to open it.')).toBeVisible();
  expect(readFileSync(`${userDataDir}/vault.thdb`).equals(before)).toBe(true);
});

test('a wrong recovery code and a damaged data file are each explained', async ({ launchApp, relaunch, userDataDir }) => {
  await completeFirstRun(await launchApp(), 'correct horse');
  const { page } = await relaunch();
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await page.getByLabel('Recovery code').fill('not the code');
  await page.getByLabel('New passcode').fill('battery staple');
  await page.getByLabel('Type it again').fill('battery staple');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That recovery code is not right.');

  await page.getByRole('link', { name: 'Use my passcode' }).click();
  writeFileSync(`${userDataDir}/vault.thdb`, 'garbage');
  await page.getByLabel('Passcode').fill('correct horse');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Your data file is damaged and cannot be opened.');
});

// Ends on the folders step, using only the keyboard.
async function goToFolders(page: Page) {
  await expect(page.getByLabel('Passcode', { exact: true })).toBeFocused();
  await page.keyboard.type('correct horse');
  await page.keyboard.press('Tab');
  await page.keyboard.type('correct horse');
  await page.keyboard.press('Enter');
  await page.getByLabel('I have printed or written down this code').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Where things are kept' })).toBeVisible();
}

test('Finish says what went wrong and can be clicked again', async ({ launchApp, documentsDir, userDataDir }) => {
  const { page } = await launchApp();
  await goToFolders(page);
  const finish = page.getByRole('button', { name: 'Finish' });

  writeFileSync(`${documentsDir}/Teacher's Helper`, 'a file where the folder should go');
  await finish.click();
  await expect(page.getByRole('alert')).toContainText('That folder cannot be used.');
  rmSync(`${documentsDir}/Teacher's Helper`);

  const inTheWay = `${userDataDir}/vault.thdb.tmp`;
  mkdirSync(inTheWay);
  await finish.click();
  await expect(page.getByRole('alert')).toContainText('Your data file could not be created.');
  rmdirSync(inTheWay);

  await finish.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});

test('a folder chosen in first run is used, and created only at Finish', async ({ launchApp, documentsDir, userDataDir }) => {
  const { app, page } = await launchApp();
  await goToFolders(page);
  const chosen = `${documentsDir}/My lessons`;
  const change = page.getByRole('row', { name: /Teaching library/ }).getByRole('button', { name: 'Change…' });
  await change.click(); // as if the folder window was cancelled
  await expect(page.getByText(`${documentsDir}/Teacher's Helper/Library`)).toBeVisible();
  await app.evaluate((_, dir) => { (globalThis as any).__thTest.nextFolderPick = dir; }, chosen);
  await change.click();
  await expect(page.getByText(chosen)).toBeVisible();
  for (const path of [chosen, `${documentsDir}/Teacher's Helper`, `${userDataDir}/settings.json`]) expect(existsSync(path)).toBe(false);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(existsSync(chosen)).toBe(true);
  expect(existsSync(`${documentsDir}/Teacher's Helper/Library`)).toBe(false);
  expect(JSON.parse(readFileSync(`${userDataDir}/settings.json`, 'utf8')).libraryDir).toBe(chosen);
});
