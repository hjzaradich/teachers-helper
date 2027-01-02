import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { addTask, completeFirstRun, expect, failWith, goTo, test } from './fixtures';

const libraryIn = (documentsDir: string) => path.join(documentsDir, "Teacher's Helper", 'Library');
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const unitLink = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
// What a click on the window does.
const focusWindow = (app: ElectronApplication) =>
  app.evaluate(({ app: electron, BrowserWindow }) => void electron.emit('browser-window-focus', {}, BrowserWindow.getAllWindows()[0]));

async function addCourse(page: Page, name: string) {
  await page.getByLabel('New course').fill(name);
  await page.getByLabel('New course').press('Enter');
  await expect(heading(page, name)).toBeVisible();
}

async function addUnit(page: Page, course: string, name: string) {
  await page.getByLabel(`New unit in ${course}`).fill(name);
  await page.getByLabel(`New unit in ${course}`).press('Enter');
  await expect(unitLink(page, name)).toBeVisible();
}

test('a course and a unit become folders, and a file put in one shows by itself', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await goTo(page, 'Teaching');
  await expect(heading(page, 'Units')).toBeVisible();
  await expect(page.getByText('This folder is for teaching materials, not student work.')).toBeVisible();
  await expect(heading(page, 'Start with a course')).toBeVisible();
  await expect(
    page.getByText('Each folder in your library is a course, and each folder inside a course is a unit.'),
  ).toBeVisible();
  const reveals = () => app.evaluate(() => (globalThis as any).__thTest.revealCalls);
  await page.getByRole('button', { name: 'Show library in Finder' }).click();
  await expect.poll(reveals).toEqual([libraryIn(documentsDir)]);

  await addCourse(page, 'Biology');
  // On to the next step, without a click.
  await expect(page.getByLabel('New unit in Biology')).toBeFocused();
  await page.keyboard.type('Unit 3: Enzymes');
  await page.keyboard.press('Enter');
  const unitDir = path.join(libraryIn(documentsDir), 'Biology', 'Unit 3 Enzymes');
  await expect(unitLink(page, 'Unit 3: Enzymes')).toBeVisible();
  expect(existsSync(unitDir)).toBe(true);
  await expect(page.getByLabel('New unit in Biology')).toHaveValue('');

  await page.getByLabel('New unit in Biology').fill('unit 3 enzymes');
  await page.getByLabel('New unit in Biology').press('Enter');
  await expect(page.getByRole('alert')).toHaveText('There is already a folder with that name.');

  await unitLink(page, 'Unit 3: Enzymes').click();
  await expect(heading(page, 'Unit 3: Enzymes')).toBeVisible();
  await expect(page.getByText('No files yet.')).toBeVisible();
  await writeFile(path.join(unitDir, 'Enzyme Lab.docx'), 'x');
  const files = page.getByRole('list', { name: 'Files' });
  await expect(files.getByRole('listitem')).toHaveText([/^Enzyme Lab\.docx/]);

  await page.getByRole('button', { name: 'Show in Finder', exact: true }).click();
  await expect.poll(reveals).toEqual([libraryIn(documentsDir), unitDir]);

  await page.getByRole('link', { name: 'Units', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Unit 3: Enzymes' })).toContainText('1 file');
  await writeFile(path.join(libraryIn(documentsDir), 'loose.pdf'), 'x');
  await expect(
    page.getByText('1 file is not in a unit folder yet. Move it into one in Finder to see it here.'),
  ).toBeVisible();

  await expect(page.getByText('It lies directly in your library folder, or in the folder of a course.')).toBeVisible();
  await page.getByRole('button', { name: 'Show library in Finder' }).click();
  await expect.poll(async () => (await reveals()).length).toBe(3);

  // And from the search box.
  await page.getByRole('button', { name: /^Search/ }).click();
  await page.getByPlaceholder('Go to a screen or run a command').fill('enzymes');
  await page.getByRole('option', { name: 'Unit: Unit 3: Enzymes (Biology)' }).click();
  await expect(heading(page, 'Unit 3: Enzymes')).toBeVisible();
});

test('a unit whose folder is gone is marked, and can be forgotten', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await addTask(page, 'Copy notes');
  await goTo(page, 'Teaching');
  await addCourse(page, 'Biology');
  await addUnit(page, 'Biology', 'Enzymes');
  await addUnit(page, 'Biology', 'Cells');
  const course = path.join(libraryIn(documentsDir), 'Biology');
  await writeFile(path.join(course, 'Enzymes', 'notes.pdf'), 'x');
  const row = page.getByRole('listitem').filter({ hasText: 'Enzymes' });
  await expect(row).toContainText('1 file');

  // Renamed in Finder: still the same unit.
  await rename(path.join(course, 'Enzymes'), path.join(course, 'Proteins'));
  await expect(unitLink(page, 'Proteins')).toBeVisible();
  await expect(unitLink(page, 'Enzymes')).toHaveCount(0);

  await rm(path.join(course, 'Proteins'), { recursive: true });
  const missing = page.getByRole('listitem').filter({ hasText: 'Proteins' });
  await expect(missing).toContainText('Its folder cannot be found');
  await missing.getByRole('button', { name: 'Forget this unit…' }).click();
  await expect(missing.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(missing.getByRole('button', { name: 'Keep it' })).toHaveCount(0);
  await expect(missing.getByRole('button', { name: 'Forget this unit…' })).toBeFocused();
  await missing.getByRole('button', { name: 'Forget this unit…' }).click();
  await missing.getByRole('button', { name: 'Keep it' }).click();
  await expect(missing.getByRole('button', { name: 'Forget this unit…' })).toBeFocused();

  // Back in its place: no longer missing, and too late to forget.
  await missing.getByRole('button', { name: 'Forget this unit…' }).click();
  await mkdir(path.join(course, 'Proteins'));
  await focusWindow(app);
  await expect(missing).not.toContainText('Its folder cannot be found');
  await rm(path.join(course, 'Proteins'), { recursive: true });
  await missing.getByRole('button', { name: 'Forget this unit…' }).click();
  await missing.getByRole('button', { name: 'Forget unit', exact: true }).click();
  await expect(missing).toHaveCount(0);
  await expect(unitLink(page, 'Cells')).toBeVisible();
});

test('says so when the library folder is gone, keeps everything, and finds it again', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await goTo(page, 'Teaching');
  await addCourse(page, 'Biology');
  await addUnit(page, 'Biology', 'Enzymes');
  const library = libraryIn(documentsDir);
  await rename(library, `${library} away`);
  await focusWindow(app);
  await expect(heading(page, 'Your library folder cannot be opened')).toBeVisible();
  await expect(unitLink(page, 'Enzymes')).toBeVisible();
  await expect(page.getByText('Its folder cannot be found')).toHaveCount(0);
  await expect(page.getByLabel('New course')).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveText('Your library folder still cannot be opened.');
  expect(existsSync(library)).toBe(false);

  await page.getByRole('link', { name: 'Open Settings' }).click();
  await expect(heading(page, 'Settings')).toBeVisible();
  await goTo(page, 'Teaching');
  const tryAgain = page.getByRole('button', { name: 'Try again' });
  await expect(tryAgain).toBeVisible();
  await rename(`${library} away`, library);
  // The page looks for itself too, and may have found the folder by now. Then there is no button left.
  await tryAgain.evaluateAll((buttons) => buttons.forEach((button) => (button as HTMLElement).click()));
  await expect(heading(page, 'Your library folder cannot be opened')).toHaveCount(0);
  await expect(page.getByLabel('New course')).toBeVisible();
});

test('a page of a unit that is not there says so', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await page.evaluate(() => { window.location.hash = '/teaching/units/none'; });
  await expect(page.getByText('This unit is no longer in your library.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unit');
  await page.getByRole('link', { name: 'Back to units' }).click();
  await expect(heading(page, 'Units')).toBeVisible();
});

test('a page of a unit has its title also when the library cannot be read', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await failWith(app, 'library:get', 'Something went wrong. Try again.');
  await page.evaluate(() => { window.location.hash = '/teaching/units/none'; });
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unit');
});

test('two missing units with one name can both be opened from the search box', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await goTo(page, 'Teaching');
  await addCourse(page, 'Biology');
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const unit = (id: string) => ({ id, courseId: 'c', name: 'Cells', missing: true, materials: [] });
    const courses = [{ id: 'c', name: 'Biology', units: [unit('1'), unit('2')] }];
    ipcMain.removeHandler('library:get');
    ipcMain.handle('library:get', () => ({ ok: true, value: { available: true, looseFiles: 0, courses } }));
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['unit'] });
  });
  await expect(page.getByRole('link', { name: 'Cells' })).toHaveCount(2);
  await page.getByRole('button', { name: /^Search/ }).click();
  await page.getByPlaceholder('Go to a screen or run a command').fill('cells');
  const cells = page.getByRole('option').filter({ hasText: 'Unit: Cells' });
  await expect(cells).toHaveText([
    'Unit: Cells (Biology), folder missing',
    'Unit: Cells (Biology), folder missing (2)',
  ]);
  await cells.nth(1).click();
  await expect.poll(() => page.url()).toContain('/teaching/units/2');
});
