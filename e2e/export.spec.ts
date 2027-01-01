import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { addTask, completeFirstRun, expect, failWith, test, unlock } from './fixtures';

test('export asks for the passcode and writes readable files', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Order yeast');
  await ctx.app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d; }, documentsDir);
  await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('wrong'); await ctx.page.getByRole('button', { name: 'Choose folder and export' }).click();
  await expect(ctx.page.getByText('That passcode is not right.')).toBeVisible();
  expect(readdirSync(documentsDir).filter((n) => n.includes('export'))).toEqual([]);
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await ctx.page.getByRole('button', { name: 'Choose folder and export' }).click();
  await expect(ctx.page.getByRole('button', { name: 'Show in Finder' })).toBeVisible();
  const folder = readdirSync(documentsDir).find((n) => n.startsWith("Teacher's Helper export"))!;
  const tasks = readFileSync(join(documentsDir, folder, 'tables/task.csv'), 'utf8');
  expect(tasks).toContain('id,title,due_date,done,created_at,notes,starred,source,unit_id,lab_id,lab_run_id,prep_days_before,done_at,student_id\r\n');
  expect(tasks).toContain('Order yeast');
  expect(readdirSync(join(documentsDir, folder, 'tables'))).toEqual(expect.arrayContaining(['course.csv', 'lab.csv', 'checklist.csv', 'student.csv', 'note.csv']));
});

const exportsIn = (dir: string) => readdirSync(dir).filter((name) => name.startsWith("Teacher's Helper export"));
const passcodeField = (page: Page) => page.getByLabel('Passcode', { exact: true });
const pickNext = (app: ElectronApplication, dir: string | null) =>
  app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d; }, dir);
const revealed = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as any).__thTest.revealCalls as string[]);

async function exportWith(page: Page, passcode: string) {
  await passcodeField(page).fill(passcode);
  await page.getByRole('button', { name: 'Choose folder and export' }).click();
}

test('a finished export can be shown in Finder, and the passcode does not stay', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('This export is not encrypted. Anyone who can open the folder can read it.')).toBeVisible();
  // Nothing has been exported yet, so there is nothing to show.
  await page.evaluate(() => (window as any).th.invoke('export:reveal', undefined));
  expect(await revealed(app)).toEqual([]);

  await pickNext(app, documentsDir);
  await exportWith(page, 'correct horse');
  await page.getByRole('button', { name: 'Show in Finder' }).click();
  const [folder] = exportsIn(documentsDir);
  await expect.poll(() => revealed(app)).toEqual([join(documentsDir, folder!)]);
  await expect(page.getByText(join(documentsDir, folder!))).toBeVisible();
  await expect(passcodeField(page)).toHaveValue('');
});

test('a cancelled folder dialog does nothing, and a folder that cannot be written is explained', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await page.getByRole('link', { name: 'Settings' }).click();

  await pickNext(app, null);
  await exportWith(page, 'correct horse');
  // The button is off while the export runs, so on again means that it has ended.
  await expect(page.getByRole('button', { name: 'Choose folder and export' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await exportWith(page, 'wrong');
  await expect(page.getByRole('alert')).toHaveText('That passcode is not right.');
  await exportWith(page, 'correct horse');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show in Finder' })).toHaveCount(0);
  expect(exportsIn(documentsDir)).toEqual([]);

  const notAFolder = join(documentsDir, 'a file');
  writeFileSync(notAFolder, '');
  await pickNext(app, notAFolder);
  await exportWith(page, 'correct horse');
  await expect(page.getByRole('alert')).toHaveText(
    'The export could not be written. Check that the folder is still there and that its disk has room.',
  );
  expect(existsSync(notAFolder)).toBe(true);
});

test('the folder is not asked for until the passcode is accepted', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await failWith(app, 'dialog:pickFolder', 'The folder was asked for.');
  await page.getByRole('link', { name: 'Settings' }).click();
  await exportWith(page, 'wrong');
  await expect(page.getByRole('alert')).toHaveText('That passcode is not right.');
  await exportWith(page, 'correct horse');
  await expect(page.getByRole('alert')).toHaveText('The folder was asked for.');
});

test('the search box opens the export with the passcode field ready', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const search = async () => {
    await page.keyboard.press('ControlOrMeta+K');
    await page.keyboard.type('export everything');
    await page.keyboard.press('Enter');
  };
  // Enough backups that their list, which arrives after the screen, pushes the export out of sight.
  await page.getByRole('link', { name: 'Settings' }).click();
  for (let made = 2; made <= 14; made++) {
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByRole('button', { name: 'Restore…' })).toHaveCount(made);
  }
  await expect(page.getByRole('button', { name: 'Choose folder and export' })).not.toBeInViewport();
  await page.getByRole('link', { name: 'Today' }).click();
  // From another screen, then again while already on Settings.
  for (let time = 0; time < 2; time++) {
    await search();
    await expect(passcodeField(page)).toBeFocused();
    await expect(page.getByRole('button', { name: 'Choose folder and export' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('heading', { name: 'Settings' }).evaluate((heading) => heading.scrollIntoView());
    await page.getByRole('heading', { name: 'Settings' }).click();
  }

  // Coming back to Settings later does not ask for the export again.
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(page.getByRole('button', { name: 'Restore…' })).toHaveCount(14);
  await expect(passcodeField(page)).not.toBeFocused();
  await expect(page.getByRole('button', { name: 'Choose folder and export' })).not.toBeInViewport();
});

test('a typed passcode is gone after a lock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await page.getByRole('link', { name: 'Settings' }).click();
  await passcodeField(page).fill('correct horse');
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  await unlock(page, 'correct horse');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(passcodeField(page)).toHaveValue('');
});

test('a lock while the folder dialog is open drops the export', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  // A folder dialog that stays open until the test answers it, and a count of the exports asked for.
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as any;
    g.exportsAsked = 0;
    ipcMain.removeHandler('dialog:pickFolder');
    ipcMain.handle('dialog:pickFolder', () => new Promise((answer) => (g.answerDialog = answer)));
    ipcMain.removeHandler('export:all');
    ipcMain.handle('export:all', () => {
      g.exportsAsked++;
      return { ok: true, value: { ok: false, reason: 'write-failed' } };
    });
  });
  await page.getByRole('link', { name: 'Settings' }).click();
  await exportWith(page, 'correct horse');
  await expect(page.getByRole('button', { name: 'Choose folder and export' })).toBeDisabled();
  await expect.poll(() => app.evaluate(() => typeof (globalThis as any).answerDialog)).toBe('function');
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  // Unlocked again, so that only the window's own care can stop the old request.
  await unlock(page, 'correct horse');
  await app.evaluate((_, dir) => (globalThis as any).answerDialog({ ok: true, value: dir }), documentsDir);
  await page.waitForTimeout(500); // long enough for a request to arrive, if one were sent
  expect(await app.evaluate(() => (globalThis as any).exportsAsked)).toBe(0);
});
