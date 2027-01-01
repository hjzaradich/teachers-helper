import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, test, unlock } from './fixtures';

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
  await expect(page.getByText('Earlier backups still open with the passcode or recovery code they were made with. If someone else may know your old passcode or code, press Back up now and wait until the new backup is listed. Then delete the earlier backups in Finder. You cannot go back to those days after that.')).toBeVisible();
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

const lockNow = async (page: Page) => {
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
};
const startNewCode = async (page: Page, passcode: string) => {
  await page.getByRole('button', { name: 'Make a new recovery code' }).click();
  await page.getByLabel('Your passcode', { exact: true }).fill(passcode);
  await page.getByRole('button', { name: 'Continue' }).click();
};
const useRecoveryCode = async (page: Page, code: string, passcode: string) => {
  await page.getByLabel('Recovery code').fill(code);
  await page.getByLabel('New passcode').fill(passcode); await page.getByLabel('Type it again').fill(passcode);
  await page.getByRole('button', { name: 'Set passcode and unlock' }).click();
};

test('a new recovery code takes the place of the old one at Finish', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); const { recoveryCode: old } = await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  let log = '';
  for (const stream of [app.process().stdout!, app.process().stderr!]) stream.on('data', (text) => (log += text));
  const keys = () => ['vault.keys.json', 'vault.keys.copy.json'].map((name) => readFileSync(join(userDataDir, name), 'utf8'));
  const before = keys();
  await openSettings(page);

  await startNewCode(page, 'wrong horse');
  const passcode = page.getByLabel('Your passcode', { exact: true });
  await expect(page.getByRole('alert')).toHaveText('That passcode is not right.');
  await expect(passcode).toHaveAccessibleDescription('That passcode is not right.');
  const shown = page.getByTestId('recovery-code');
  await expect(shown).toHaveCount(0);

  await passcode.fill('correct horse'); await passcode.press('Enter');
  await expect(shown).toHaveText(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
  const code = await shown.innerText();
  expect(code).not.toBe(old);
  await expect(page.getByRole('heading', { name: 'Your new recovery code' })).toBeFocused();
  await expect(page.getByText('Keep your old code until you see "New recovery code saved." After that it no longer works here, but backups you already have still need it, or the passcode you had then.')).toBeVisible();
  const finish = page.getByRole('button', { name: 'Finish' });
  await expect(finish).toBeDisabled();
  await page.getByRole('button', { name: 'Print' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__thTest.printCalls)).toBe(1);
  await page.getByLabel('I have printed or written down this code').check();
  expect(keys()).toEqual(before);

  await finish.click();
  await expect(page.getByText('New recovery code saved.')).toBeVisible();
  await expect(shown).toHaveCount(0);
  const [first, copy] = keys();
  expect(first).not.toBe(before[0]); expect(copy).toBe(first);

  await lockNow(page);
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await useRecoveryCode(page, old, 'battery staple');
  await expect(page.getByRole('alert')).toHaveText('That recovery code is not right.');
  await useRecoveryCode(page, code, 'battery staple');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  for (const secret of [old, code, 'correct horse', 'wrong horse', 'battery staple']) expect(log).not.toContain(secret);
});

test('Cancel, another screen or a lock before Finish leaves the old recovery code working', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); const { recoveryCode: old } = await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const keys = () => readFileSync(join(userDataDir, 'vault.keys.json'), 'utf8');
  const before = keys();
  const shown = page.getByTestId('recovery-code');
  const start = page.getByRole('button', { name: 'Make a new recovery code' });
  await openSettings(page);

  await start.click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(start).toBeFocused();
  await start.click();
  await expect(page.getByLabel('Your passcode')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Your passcode')).toHaveCount(0);
  await expect(start).toBeFocused();

  await startNewCode(page, 'correct horse');
  const code = await shown.innerText();
  await page.getByLabel('I have printed or written down this code').check();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(shown).toHaveCount(0);
  await expect(page.getByText('New recovery code saved.')).toHaveCount(0);

  await startNewCode(page, 'correct horse');
  await expect(shown).toBeVisible(); expect(await shown.innerText()).not.toBe(code);
  await goTo(page, 'Today'); await openSettings(page);
  await expect(start).toBeVisible(); await expect(shown).toHaveCount(0);

  await startNewCode(page, 'correct horse');
  await expect(shown).toBeVisible();
  await lockNow(page);
  expect(keys()).toBe(before);
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await useRecoveryCode(page, code, 'battery staple');
  await expect(page.getByRole('alert')).toHaveText('That recovery code is not right.');
  await useRecoveryCode(page, old, 'battery staple');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});

test('a recovery code that stopped working is reported until there is a new one', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await lockNow(page);
  for (const name of ['vault.keys.json', 'vault.keys.copy.json']) {
    const keys = JSON.parse(readFileSync(join(userDataDir, name), 'utf8'));
    const { wrapped } = keys.recovery;
    keys.recovery.wrapped = `${wrapped.slice(0, 40)}${wrapped[40] === 'A' ? 'B' : 'A'}${wrapped.slice(41)}`;
    writeFileSync(join(userDataDir, name), JSON.stringify(keys));
  }
  await unlock(page, 'correct horse');
  const warning = page.getByText('Your recovery code may no longer work');
  await expect(warning).toBeVisible();
  await page.reload();
  await expect(warning).toBeVisible();
  await openSettings(page); await startNewCode(page, 'correct horse');
  await page.getByLabel('I have printed or written down this code').check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('New recovery code saved.')).toBeVisible();
  await expect(warning).toHaveCount(0);
});

test('a new recovery code that cannot be saved says so', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await openSettings(page);
  await startNewCode(page, 'correct horse');
  await page.getByLabel('I have printed or written down this code').check();
  // The passcode can be changed further up while the code is shown.
  await page.getByLabel('Current passcode').fill('correct horse'); await page.getByLabel('New passcode').fill('battery staple');
  await page.getByLabel('Type it again').fill('battery staple'); await page.getByRole('button', { name: 'Change passcode' }).click();
  await expect(page.getByText('Passcode changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('alert')).toHaveText('Your passcode has changed, so this code was not saved. Cancel and start again.');
  await failWith(app, 'vault:changeRecoveryCode', 'The disk is full.');
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('alert')).toHaveText('The disk is full.');
  await expect(page.getByTestId('recovery-code')).toBeVisible();
});

test('only the code is on the printed page, in Settings as in first run', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  const printed = async () => {
    const base64 = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({})).toString('base64'));
    const { extractText } = await import('unpdf');
    const { text, totalPages } = await extractText(new Uint8Array(Buffer.from(base64, 'base64')), { mergePages: true });
    return { words: text.replace(/\s+/g, ' ').trim(), totalPages };
  };
  const today = new Date().toLocaleDateString('en-US', { dateStyle: 'long' });
  const only = (heading: string, code: string) => ({
    words: `Teacher's Helper, ${today} ${heading} ${code} If you forget your passcode, this code is the only way back to your data. Nobody else has it.`,
    totalPages: 1,
  });
  const shown = page.getByTestId('recovery-code');
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await page.getByLabel('Type it again').fill('correct horse');
  await page.getByRole('button', { name: 'Continue' }).click();
  const first = await shown.innerText();
  expect(await printed()).toEqual(only('Your recovery code', first));
  await page.getByLabel('I have printed or written down this code').check();
  await page.getByRole('button', { name: 'Continue' }).click(); await page.getByRole('button', { name: 'Finish' }).click();

  await openSettings(page);
  await startNewCode(page, 'correct horse');
  const second = await shown.innerText();
  expect(await printed()).toEqual(only('Your new recovery code', second));
});

test('the channels for a new recovery code refuse while locked', async ({ launchApp }) => {
  const ctx = await launchApp(); const { recoveryCode } = await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await lockNow(page);
  for (const [channel, more] of [['vault:checkPasscode', {}], ['vault:changeRecoveryCode', { recoveryCode }]] as const) {
    const refusal = await page.evaluate(([name, rest]) =>
      (window as any).th.invoke(name, { passcode: 'correct horse', ...(rest as object) }).catch((e: Error) => e.message), [channel, more] as const);
    expect(refusal).toBe("Teacher's Helper is locked.");
  }
  await unlock(page, 'correct horse');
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
