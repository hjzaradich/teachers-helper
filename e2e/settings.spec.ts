import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, test } from './fixtures';

test('idle minutes are kept between 5 and 60', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await ctx.page.getByRole('link', { name: 'Settings' }).click();
  const field = ctx.page.getByLabel('Lock after idle minutes');
  await field.fill('3'); await field.blur(); await expect(field).toHaveValue('5');
  await field.fill('61'); await field.blur(); await expect(field).toHaveValue('60');
});
test('changing the passcode takes effect at the next unlock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.page.getByLabel('Current passcode').fill('correct horse'); await ctx.page.getByLabel('New passcode').fill('battery staple');
  await ctx.page.getByLabel('Type it again').fill('battery staple'); await ctx.page.getByRole('button', { name: 'Change passcode' }).click();
  await expect(ctx.page.getByText('Passcode changed.')).toBeVisible();
  await ctx.page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();   // Settings, with its three passcode fields, is gone
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await ctx.page.getByRole('button', { name: 'Unlock' }).click();
  await expect(ctx.page.getByText('That passcode is not right.')).toBeVisible();
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('battery staple'); await ctx.page.getByRole('button', { name: 'Unlock' }).click();
  await expect(ctx.page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
test('a folder can be changed and is created if missing', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d + '/Elsewhere'; }, documentsDir);
  await ctx.page.getByRole('row', { name: /Teaching library/ }).getByRole('button', { name: 'Change…' }).click();
  await expect(ctx.page.getByText(`${documentsDir}/Elsewhere`)).toBeVisible();
  expect(existsSync(`${documentsDir}/Elsewhere`)).toBe(true);
});

const openSettings = (page: Page) => page.getByRole('link', { name: 'Settings' }).click();
const pickNext = (app: ElectronApplication, dir: string | null) =>
  app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d; }, dir);
const changeFolder = (page: Page, row: RegExp) =>
  page.getByRole('row', { name: row }).getByRole('button', { name: 'Change…' }).click();
const backupsIn = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((name) => existsSync(join(dir, name, 'manifest.json'))) : [];

test('idle minutes are saved on Enter, and the field goes back to what is stored', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await openSettings(page);
  const field = page.getByLabel('Lock after idle minutes');
  const stored = () => JSON.parse(readFileSync(join(userDataDir, 'settings.json'), 'utf8')).autoLockMinutes;
  await expect(field).toHaveValue('15');

  await field.fill('20'); await field.press('Enter');
  await expect.poll(stored).toBe(20);
  await expect(field).toBeFocused();
  await field.fill(''); await field.blur();
  await expect(field).toHaveValue('20');
  await field.fill(''); await field.pressSequentially('e'); await field.press('Enter'); // not a number
  await expect(field).toHaveValue('20');
  await field.fill('7.6'); await field.press('Enter');
  await expect(field).toHaveValue('8');
  expect(stored()).toBe(8);
});

test('a passcode change that cannot be made says why, and the passcode stays', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await openSettings(page);
  const current = page.getByLabel('Current passcode');
  const next = page.getByLabel('New passcode');
  const again = page.getByLabel('Type it again');
  const button = page.getByRole('button', { name: 'Change passcode' });

  await current.fill('correct horse'); await next.fill('short'); await again.fill('short'); await button.click();
  await expect(page.getByRole('alert')).toHaveText('At least 6 characters.');
  await expect(next).toHaveAccessibleDescription('At least 6 characters.');

  await next.fill('battery staple'); await again.fill('battery');
  await expect(again).toHaveAccessibleDescription('The two passcodes do not match yet.');
  await expect(button).toBeDisabled();

  await current.fill('wrong horse'); await again.fill('battery staple'); await button.click();
  await expect(page.getByRole('alert')).toHaveText('That passcode is not right.');
  await expect(current).toHaveAccessibleDescription('That passcode is not right.');
  await expect(page.getByText('Passcode changed.')).toHaveCount(0);

  await current.fill('correct horse'); await button.click();
  await expect(page.getByText('Passcode changed.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  for (const field of [current, next, again]) await expect(field).toHaveValue('');
  await expect(page.getByText('Earlier backups still open with the passcode they were made with, or with your recovery code.')).toBeVisible();
  await current.fill('b');
  await expect(page.getByText('Passcode changed.')).toHaveCount(0);
});

test('a passcode cannot be changed while locked', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  const refusal = await page.evaluate(() =>
    (window as any).th.invoke('vault:changePasscode', { current: 'correct horse', next: 'battery staple' }).catch((e: Error) => e.message),
  );
  expect(refusal).toBe("Teacher's Helper is locked.");
});

test('a folder that cannot be used is refused, and the old one stays', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await openSettings(page);
  const notAFolder = join(documentsDir, 'a file');
  writeFileSync(notAFolder, '');
  await pickNext(app, notAFolder);
  await changeFolder(page, /Claude hand-off/);
  await expect(page.getByRole('alert')).toContainText('That folder cannot be used.');
  await expect(page.getByRole('row', { name: /Claude hand-off/ })).toContainText(`${documentsDir}/Teacher's Helper/Claude hand-off`);
});

test('a new backup folder gets a backup at once, and the warning about the old one goes', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const old = `${documentsDir}/Teacher's Helper/Backups`;
  await openSettings(page);
  await expect(page.getByRole('button', { name: 'Restore…' })).toHaveCount(1);
  await expect(page.getByText('Earlier backups stay in the old folder.')).toBeVisible();
  rmSync(old, { recursive: true }); writeFileSync(old, 'not a folder');
  await page.getByRole('button', { name: 'Back up now' }).click();
  const warning = page.getByText('The backup did not work. Check the backup folder in Settings.');
  await expect(warning).toBeVisible();

  const chosen = join(documentsDir, 'Other backups');
  await pickNext(app, chosen);
  await changeFolder(page, /Backups/);
  await expect.poll(() => backupsIn(chosen)).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Restore…' })).toHaveCount(1);
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  // A folder that has one from today is listed, and gets no other.
  const another = join(documentsDir, 'Empty for now');
  mkdirSync(another);
  await pickNext(app, another);
  await changeFolder(page, /Backups/);
  await expect.poll(() => backupsIn(another)).toHaveLength(1);
  await pickNext(app, chosen);
  await changeFolder(page, /Backups/);
  await expect(page.getByRole('row', { name: /Backups/ })).toContainText(chosen);
  await page.waitForTimeout(500); // long enough for a backup to be made, if one were
  expect(backupsIn(chosen)).toHaveLength(1);
});

test('About shows the version', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await openSettings(ctx.page);
  const version = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf8')).version;
  await expect(ctx.page.getByRole('region', { name: 'About' })).toContainText(`Version ${version}`);
  // Each once and in this order. The sections that the features add are for their own tests.
  const own = ['Folders', 'Security', 'Backups', 'Export everything', 'About'];
  await expect.poll(async () => (await ctx.page.getByRole('heading', { level: 2 }).allInnerTexts()).filter((heading) => own.includes(heading))).toEqual(own);
});
