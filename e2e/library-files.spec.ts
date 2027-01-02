import { realpathSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, test as base } from './fixtures';

// A folder outside the library, with files to add.
const test = base.extend<{ desktop: string }>({
  desktop: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'th-desktop-'));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
});

type Ctx = { app: ElectronApplication; page: Page };
const files = (page: Page) => page.getByRole('list', { name: 'Files' }).getByRole('listitem');
const fileRow = (page: Page, name: string) => files(page).filter({ hasText: name });
// The frame has one of its own, for the banners.
const status = (page: Page) => page.getByRole('main').getByRole('status');
const addButton = (page: Page) => page.getByLabel('Add files…');
const calls = (app: ElectronApplication, name: 'openedPaths' | 'previewedPaths' | 'revealCalls') =>
  expect.poll(() => app.evaluate((_, key) => (globalThis as any).__thTest[key], name));

/** Ends on the page of a new unit. Returns its folder. */
async function openUnit(ctx: Ctx, documentsDir: string): Promise<string> {
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const unitDir = path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', 'Enzymes');
  await mkdir(unitDir, { recursive: true });
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Enzymes', exact: true }).click();
  await expect(page.getByText('No files yet.')).toBeVisible();
  return realpathSync(unitDir);
}

async function put(dir: string, names: string[]): Promise<string[]> {
  const paths = names.map((name) => path.join(dir, name));
  for (const file of paths) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'x');
  }
  return paths;
}

/** What a drag from Finder does. With no `drop`, the files are still held over the window. */
async function drag(page: Page, paths: string[], { x = 600, y = 400, drop = true } = {}) {
  const client = await page.context().newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', ...(drop ? ['drop' as const] : [])] as const) {
    await client.send('Input.dispatchDragEvent', { type, x, y, data });
  }
  await client.detach();
}

test('adds files, and keeps the kind she gives one', async ({ launchApp, documentsDir, desktop }) => {
  const ctx = await launchApp();
  const unitDir = await openUnit(ctx, documentsDir);
  const { page, app } = ctx;
  await addButton(page).setInputFiles(await put(desktop, ['notes.pdf', 'Enzyme Lab.docx']));
  await expect(status(page)).toHaveText('2 items added.');
  await expect(files(page)).toHaveCount(2);
  const kind = page.getByLabel('Kind of notes.pdf');
  await expect(kind).toHaveValue('other');
  await expect(page.getByLabel('Kind of Enzyme Lab.docx')).toHaveValue('lab');

  await kind.selectOption('Reading');
  await put(unitDir, ['later.pdf']);
  await expect(files(page)).toHaveCount(3);
  await expect(kind).toHaveValue('reading');
  await page.waitForTimeout(500); // a message younger than this counts as not seen yet, and stays
  await page.getByRole('link', { name: 'Back to units' }).click();
  await page.getByRole('link', { name: 'Enzymes', exact: true }).click();
  await expect(kind).toHaveValue('reading');
  await expect(status(page)).toHaveText('');

  // The same files again: numbered copies, and the first ones stay.
  await addButton(page).setInputFiles([path.join(desktop, 'notes.pdf')]);
  await expect(fileRow(page, 'notes (2).pdf')).toBeVisible();
  expect((await readdir(unitDir)).sort()).toEqual(['Enzyme Lab.docx', 'later.pdf', 'notes (2).pdf', 'notes.pdf']);
  await addButton(page).setInputFiles([path.join(unitDir, 'notes.pdf')]);
  await expect(status(page)).toHaveText('Nothing was added, because it is in this unit already.');
  expect(await app.evaluate(() => (globalThis as any).__thTest.openedPaths)).toEqual([]);
});

test('opens, previews and shows files by keyboard and mouse', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp();
  const unitDir = await openUnit(ctx, documentsDir);
  const { page, app } = ctx;
  const [notes, script] = await put(unitDir, ['notes.pdf', 'setup.command']);
  await chmod(script, 0o755);
  await expect(files(page)).toHaveCount(2);

  await addButton(page).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(fileRow(page, 'notes.pdf')).toBeFocused();
  await page.keyboard.press('Enter');
  await calls(app, 'openedPaths').toEqual([notes]);
  await page.keyboard.press('Space');
  await calls(app, 'previewedPaths').toEqual([notes]);
  await fileRow(page, 'notes.pdf').getByText('notes.pdf').dblclick();
  await calls(app, 'openedPaths').toEqual([notes, notes]);

  // The keys of what is in the row stay its own.
  await fileRow(page, 'notes.pdf').getByRole('button', { name: 'Show in Finder' }).press('Enter');
  await calls(app, 'revealCalls').toEqual([notes]);
  await fileRow(page, 'notes.pdf').getByRole('button', { name: 'Show in Finder' }).press('Space');
  await calls(app, 'revealCalls').toEqual([notes, notes]);
  await page.getByLabel('Kind of notes.pdf').press('Space');
  await page.keyboard.press('Escape');
  await fileRow(page, 'notes.pdf').getByRole('button', { name: 'Show in Finder' }).dblclick();

  await fileRow(page, 'setup.command').press('Enter');
  await expect(page.getByRole('alert')).toHaveText(
    'This kind of file can start a program, so it is not opened from here. It is shown in Finder instead.',
  );
  await expect.poll(() => app.evaluate(() => (globalThis as any).__thTest.revealCalls.at(-1))).toBe(script);
  await calls(app, 'openedPaths').toEqual([notes, notes]);
  await calls(app, 'previewedPaths').toEqual([notes]);
});

test('takes what is dropped anywhere on the page of a unit', async ({ launchApp, documentsDir, desktop }) => {
  const ctx = await launchApp();
  const unitDir = await openUnit(ctx, documentsDir);
  const { page, app } = ctx;
  await put(desktop, ['Week 2/quiz.docx', 'notes.pdf', '.hidden']);
  const ready = page.getByText('Drop to add to Enzymes');

  await drag(page, [path.join(desktop, 'notes.pdf')], { drop: false });
  await expect(ready).toBeVisible();
  await drag(page, ['Week 2', 'notes.pdf', '.hidden'].map((name) => path.join(desktop, name)), { x: 60, y: 500 });
  await expect(ready).toHaveCount(0);
  await expect(status(page)).toHaveText('2 items added.');
  await expect(page.getByRole('alert')).toHaveText('These could not be added: .hidden');
  await expect(files(page)).toHaveText([/^notes\.pdf/, /^quiz\.docx in Week 2/]);
  expect(await readFile(path.join(desktop, 'notes.pdf'), 'utf8')).toBe('x');

  // A picture from a web page has no file on the disk.
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['x'], 'picture.png'));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('alert')).toContainText('Save it on your computer first');

  await rename(unitDir, path.join(desktop, 'away'));
  await expect(page.getByText('Its folder cannot be found.')).toBeVisible();
  await expect(addButton(page)).toHaveCount(0);
  await drag(page, [path.join(desktop, 'notes.pdf')]);
  await expect(page.getByRole('alert')).toContainText('nothing was added');

  // Elsewhere nothing happens. Above all, the window does not go to the file.
  await goTo(page, 'Today');
  const before = page.url();
  await drag(page, [path.join(desktop, 'notes.pdf')]);
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(page.url()).toBe(before);
  expect(app.windows()).toHaveLength(2); // with the hidden one of quick capture
});

test('says that it is adding, also after she has been on another page', async ({ launchApp, documentsDir, desktop }) => {
  const ctx = await launchApp();
  await openUnit(ctx, documentsDir);
  const { page, app } = ctx;
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('library:addFiles');
    ipcMain.handle('library:addFiles', () => new Promise((resolve) => {
      (globalThis as any).finishAdding = () => resolve({ ok: true, value: { added: 1, refused: ['b.pdf'] } });
    }));
  });
  await addButton(page).setInputFiles(await put(desktop, ['a.pdf', 'b.pdf']));
  await expect(status(page)).toHaveText('Adding 2 items…');
  await goTo(page, 'Today');
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Enzymes', exact: true }).click();
  await expect(status(page)).toHaveText('Adding 2 items…');
  await app.evaluate(() => (globalThis as any).finishAdding());
  await expect(status(page)).toHaveText('1 item added.');
  await expect(page.getByRole('alert')).toHaveText('These could not be added: b.pdf');
});

test('takes what is dropped on a unit in the list, and says where to drop what is not', async ({ launchApp, documentsDir, desktop }) => {
  const ctx = await launchApp();
  const unitDir = await openUnit(ctx, documentsDir);
  const { page } = ctx;
  const course = path.dirname(unitDir);
  await mkdir(path.join(course, 'Cells'));
  const [notes, hidden] = await put(desktop, ['notes.pdf', '.hidden']);
  await page.getByRole('link', { name: 'Back to units' }).click();
  const row = (name: string) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) });
  const dropOn = async (on: Locator, paths: string[], drop = true) => {
    const box = (await on.boundingBox())!;
    await drag(page, paths, { x: box.x + 5, y: box.y + box.height / 2, drop });
  };
  await expect(row('Cells')).toBeVisible();

  await dropOn(row('Cells'), [notes], false);
  await expect(row('Cells')).toContainText('Drop to add');
  await expect(row('Enzymes')).not.toContainText('Drop to add');
  await dropOn(row('Cells'), [notes, hidden]);
  await expect(row('Cells')).toContainText('1 item added.');
  await expect(row('Cells').getByRole('alert')).toHaveText('These could not be added: .hidden');
  await expect(row('Cells')).toContainText('1 file');
  await expect(row('Cells')).not.toContainText('Drop to add');
  expect(await readdir(path.join(course, 'Cells'))).toEqual(['notes.pdf']);
  expect(await readdir(unitDir)).toEqual([]);

  const beside = page.getByText('Drop the files on a unit.');
  await dropOn(page.getByRole('heading', { name: 'Another course' }), [notes]);
  await expect(beside).toBeVisible();
  await dropOn(row('Enzymes'), [notes]);
  await expect(row('Enzymes')).toContainText('1 item added.');
  await expect(beside).toHaveCount(0);

  await rename(unitDir, path.join(desktop, 'away'));
  await expect(row('Enzymes')).toContainText('Its folder cannot be found.');
  await dropOn(row('Enzymes'), [notes], false);
  await expect(row('Enzymes')).not.toContainText('Drop to add');
  await dropOn(row('Enzymes'), [notes]);
  await expect(row('Enzymes').getByRole('alert')).toContainText('nothing was added');
});
