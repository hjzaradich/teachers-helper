import { realpathSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, test } from './fixtures';

const DONT_ALLOW =
  "If your Mac asked about your Documents folder and you chose Don't Allow, turn it on in System Settings, Privacy & Security, Files and Folders, then quit and reopen the app.";
const samples = path.resolve(__dirname, '../src/main/features/library/samples');
const field = (page: Page) => page.getByRole('searchbox', { name: 'Search inside files' });
const found = (page: Page) => page.getByRole('list', { name: 'Files found' }).getByRole('listitem');
const calls = (app: ElectronApplication, name: 'openedPaths' | 'previewedPaths' | 'revealCalls') =>
  expect.poll(() => app.evaluate((_, key) => (globalThis as any).__thTest[key], name));
/** How many index processes the app has. */
const indexProcesses = (app: ElectronApplication) =>
  app.evaluate(({ app: electron }) => electron.getAppMetrics().filter(({ name }) => name === 'Library index').length);

type Answer = { names?: string[]; error?: string; incomplete?: boolean; looking?: boolean; stillReading?: number; readerDown?: boolean; notRead?: number };
/** From now on every search gets this answer. */
const answerWith = (app: ElectronApplication, { names = [], error, ...rest }: Answer) =>
  app.evaluate(({ ipcMain }, { names, error, rest }) => {
    const hits = names.map((name) => ({ materialId: name, unitId: 'u', name, unitName: 'Enzymes', courseName: 'Biology', snippet: null }));
    const value = { hits, more: false, incomplete: false, looking: false, stillReading: 0, readerDown: false, notRead: 0, ...rest };
    ipcMain.removeHandler('library:search');
    ipcMain.handle('library:search', () => (error ? { ok: false, message: error } : { ok: true, value }));
  }, { names, error, rest });
/** As when something in the library changed. */
const changeLibrary = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['material'] }));

/** The folder of the course, with each file in its unit. */
async function fill(documentsDir: string, files: Record<string, string | { sample: string }>): Promise<string> {
  const course = path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology');
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(course, name);
    await mkdir(path.dirname(file), { recursive: true });
    if (typeof content === 'string') await writeFile(file, content);
    else await copyFile(path.join(samples, content.sample), file);
  }
  return realpathSync(course);
}

test('finds a phrase inside a file, opens it, and follows what changes on the disk', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await goTo(page, 'Teaching');
  await expect(page.getByRole('heading', { name: 'Start with a course' })).toBeVisible();
  await expect(field(page)).toHaveCount(0);
  expect(await indexProcesses(app)).toBe(0);
  const course = await fill(documentsDir, {
    'Membranes/Transport notes.docx': { sample: 'a.docx' },
    'Enzymes/Reading.pdf': { sample: 'a.pdf' },
  });
  await expect(page.getByRole('link', { name: 'Membranes', exact: true })).toBeVisible();

  await field(page).fill('a note on Aquaporins');
  await expect(found(page)).toHaveCount(1);
  await expect(found(page)).toContainText('Transport notes.docx');
  await expect(found(page)).toContainText('Biology');
  await expect(found(page).locator('mark')).toHaveText('A note on aquaporins');
  await expect(page.getByRole('link', { name: 'Enzymes', exact: true })).toHaveCount(0);
  expect(page.url()).not.toMatch(/aquaporins/i);
  await field(page).press('ArrowDown');
  await expect(found(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const notes = path.join(course, 'Membranes', 'Transport notes.docx');
  await calls(app, 'openedPaths').toEqual([notes]);

  // Without typing again.
  await field(page).fill('salt water');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'No files found. Only PDF, newer Word and PowerPoint (.docx, .pptx), text and web page files are searched inside. Scans, older files and files with a password are found by name.',
  );
  await copyFile(path.join(samples, 'table.docx'), notes);
  await expect(found(page).locator('mark')).toHaveText('Salt water');

  await field(page).fill('reading');
  await expect(found(page)).toHaveText([/Reading\.pdf/]);
  await writeFile(path.join(course, 'Enzymes', 'Reading.pdf'), '%PDF-1.7 damaged');
  await field(page).fill('membrane');
  await expect(found(page)).toHaveCount(0);
  await field(page).fill('reading');
  await expect(found(page)).toHaveText([/Reading\.pdf/]);
  await expect(found(page).locator('.snippet')).toHaveCount(0);

  await found(page).getByRole('link', { name: 'Enzymes' }).click();
  await expect(page.getByRole('heading', { name: 'Enzymes' })).toBeVisible();
  expect(await indexProcesses(app)).toBe(1);
});

test('results are walked by keyboard, and the search box leads to the field', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  const course = await fill(documentsDir, {
    'Enzymes/a &lt;lab.txt': 'x',
    'Enzymes/lab one.txt': '<img src=x onerror=alert(1)> catalase lab',
    'Enzymes/lab two.command': 'x',
  });
  const choose = async () => {
    await page.getByRole('button', { name: /^Search/ }).click();
    await page.getByPlaceholder('Go to a screen or run a command').fill('inside');
    await page.getByRole('option', { name: 'Search inside files' }).click();
  };
  await choose();
  await expect(page.getByRole('heading', { name: 'Units' })).toBeVisible();
  await expect(field(page)).toBeFocused();
  // Also with the page open already.
  await page.getByRole('link', { name: 'Enzymes', exact: true }).focus();
  await choose();
  await expect(field(page)).toBeFocused();
  // Coming back to the page later does not.
  await page.getByRole('link', { name: 'Enzymes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Enzymes', level: 1 })).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(field(page)).toBeVisible();
  await expect(field(page)).not.toBeFocused();

  await field(page).focus();
  await page.keyboard.type('lab');
  await expect(found(page)).toHaveCount(3);
  await expect(page.getByRole('main').getByRole('status')).toHaveText('3 files found.');
  await expect(page.locator('main img')).toHaveCount(0);
  await expect(found(page).filter({ hasText: 'lab one.txt' })).toContainText('<img src=x onerror=alert(1)> catalase lab');
  const one = found(page).filter({ hasText: 'lab one.txt' });
  await page.keyboard.press('ArrowDown');
  await expect(found(page).first()).toBeFocused();
  for (let i = 0; i < 2 && !(await one.evaluate((li) => li === document.activeElement)); i++) await page.keyboard.press('ArrowDown');
  await expect(one).toBeFocused();
  await page.keyboard.press('Space');
  const path1 = path.join(course, 'Enzymes', 'lab one.txt');
  await calls(app, 'previewedPaths').toEqual([path1]);
  await one.getByText('catalase').dblclick();
  await calls(app, 'openedPaths').toEqual([path1]);

  // The same sentence as on the page of the unit.
  await found(page).filter({ hasText: 'lab two.command' }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('This kind of file can start a program');
  await found(page).first().press('ArrowUp');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveValue('');
  await expect(page.getByRole('link', { name: 'Enzymes', exact: true })).toBeVisible();
});

test('says how many files are still being read, and asks again by itself until that is none', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await fill(documentsDir, { 'Enzymes/a.txt': 'x' });
  await goTo(page, 'Teaching');
  await expect(field(page)).toBeVisible();
  await app.evaluate(({ ipcMain }) => {
    const state = Object.assign(globalThis, { asked: [] as string[], left: 12, late: null as null | (() => void) });
    ipcMain.removeHandler('library:search');
    ipcMain.handle('library:search', async (_, { text }: { text: string }) => {
      const CALM = { incomplete: false, looking: false, readerDown: false, notRead: 0 };
      state.asked.push(text);
      if (text === 'slow') await new Promise<void>((resolve) => (state.late = resolve));
      const hits = state.left > 0 && text !== 'slow' ? [] : [{ materialId: text, unitId: 'u', name: `${text}.txt`, unitName: 'Enzymes', courseName: 'Biology', snippet: null }];
      return { ok: true, value: { ...CALM, hits, more: text === 'many', stillReading: state.left } };
    });
  });
  const set = (left: number) => app.evaluate((_, n) => void ((globalThis as any).left = n), left);
  const asked = () => app.evaluate(() => (globalThis as any).asked as string[]);

  // All keys at once, so that a slow computer cannot make a pause between them.
  await field(page).evaluate((input: HTMLInputElement) => {
    const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    for (const text of ['o', 'osm', 'osmosis']) {
      set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect(page.getByText('Still reading 12 files. More may turn up.')).toBeVisible();
  await expect(page.getByText('No files found')).toBeVisible();
  expect([...new Set(await asked())]).toEqual(['osmosis']); // once she stopped typing
  await set(1);
  await expect(page.getByText('Still reading 1 file. More may turn up.')).toBeVisible();
  await set(0);
  await expect(found(page)).toHaveText([/osmosis\.txt/]);
  await expect(page.getByText('Still reading')).toHaveCount(0);
  const { length } = await asked();
  await page.waitForTimeout(2500);
  expect(await asked()).toHaveLength(length);

  // An answer that comes after a newer one is dropped.
  await field(page).fill('slow');
  await expect.poll(async () => (await asked()).at(-1)).toBe('slow');
  await field(page).fill('many');
  await expect(found(page)).toHaveText([/many\.txt/]);
  await expect(page.getByText('More than 1 file found. Type another word to find fewer.')).toBeVisible();
  await app.evaluate(() => (globalThis as any).late());
  await page.waitForTimeout(200);
  await expect(found(page)).toHaveText([/many\.txt/]);
});

test('finds what was read earlier after a restart without the library', async ({ launchApp, relaunch, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const course = await fill(documentsDir, { 'Enzymes/a.txt': 'catalase works fast' });
  await goTo(ctx.page, 'Teaching');
  await field(ctx.page).fill('catalase');
  await expect(found(ctx.page)).toHaveCount(1);
  await ctx.page.waitForTimeout(300); // what was read is kept just after
  const again = async () => {
    const { page } = await relaunch();
    await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await goTo(page, 'Teaching');
    return page;
  };
  await rm(path.dirname(course), { recursive: true });
  const page = await again();
  await expect(page.getByRole('heading', { name: 'Your library folder cannot be opened' })).toBeVisible();
  await expect(page.getByText(DONT_ALLOW)).toBeVisible();
  await field(page).fill('catalase');
  await expect(found(page).locator('mark')).toHaveText('catalase');
  await found(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Your library folder cannot be opened.');
  await expect(page.getByRole('alert')).toContainText(DONT_ALLOW);
});

test('keeps what was found while the contents cannot be searched, and the focus when a file goes', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await fill(documentsDir, { 'Enzymes/a.txt': 'catalase works fast' });
  await goTo(page, 'Teaching');
  // The real process is ended while she looks at what it found.
  await field(page).fill('catalase');
  await expect(found(page)).toHaveCount(1);
  await field(page).press('ArrowDown');
  await found(page).evaluate((li) => void ((window as any).sameRow = li));
  await app.evaluate(({ app: electron }) => process.kill(electron.getAppMetrics().find(({ name }) => name === 'Library index')!.pid));
  await changeLibrary(app);
  await page.waitForTimeout(3000);
  expect(await found(page).evaluate((li) => li === (window as any).sameRow && li === document.activeElement)).toBe(true);

  await answerWith(app, { names: ['1', '2', '3'] });
  await changeLibrary(app);
  await expect(found(page)).toHaveCount(3);
  await found(page).nth(1).focus();
  await answerWith(app, { names: ['3'], incomplete: true });
  await changeLibrary(app);
  await page.waitForTimeout(500);
  await expect(found(page)).toHaveCount(3);
  // It asks again by itself.
  await answerWith(app, { names: ['1', '3'] });
  await expect(found(page)).toHaveCount(2);
  await expect(found(page).nth(1)).toBeFocused();
  await answerWith(app, { names: ['1'] });
  await changeLibrary(app);
  await expect(found(page)).toHaveCount(1);
  await expect(found(page)).toBeFocused();
  await answerWith(app, {});
  await changeLibrary(app);
  await expect(field(page)).toBeFocused();

  // For a new text, what has such a name, and no claim that this is all.
  await answerWith(app, { incomplete: true });
  await field(page).fill('new');
  await expect(page.getByText('No files found by name yet.')).toBeVisible();
  await expect(page.getByText('The text inside your files is still being searched. More may turn up.')).toBeVisible();
  await answerWith(app, { names: ['1'] });
  await expect(found(page)).toHaveCount(1);
  await expect(page.getByText('still being searched')).toHaveCount(0);
});

test('says why files are not found by what is in them, and asks again after a failure', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await fill(documentsDir, { 'Enzymes/a.txt': 'x' });
  await goTo(page, 'Teaching');
  const status = page.getByRole('main').getByRole('status');
  await answerWith(app, { readerDown: true });
  await field(page).fill('one');
  await expect(status).toHaveText('No files found by name.');
  await expect(page.getByText('Files can only be found by name right now. Quit and reopen the app to search inside them.')).toBeVisible();
  await answerWith(app, { notRead: 3 });
  await field(page).fill('two');
  await expect(page.getByText('3 files could not be read yet, so they can only be found by name.')).toBeVisible();
  await answerWith(app, { notRead: 1 });
  await changeLibrary(app);
  await expect(page.getByText('1 file could not be read yet, so it can only be found by name.')).toBeVisible();
  await answerWith(app, { looking: true });
  await field(page).fill('three');
  await expect(status).toHaveText('Your library is still being looked through. More may turn up.');
  // A look at a disk that hangs never ends. Its end is announced, so there is no need to ask.
  await answerWith(app, { names: ['a'], stillReading: 2 });
  await page.waitForTimeout(2500);
  await expect(found(page)).toHaveCount(0);
  await changeLibrary(app);
  await expect(found(page)).toHaveCount(1);

  // A refresh that fails leaves the list, and is tried again.
  await answerWith(app, { error: 'It did not work.' });
  await expect(page.getByRole('alert')).toHaveText('It did not work.');
  await expect(found(page)).toHaveCount(1);
  await answerWith(app, { names: ['a', 'b'] });
  await expect(found(page)).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  // A first search that fails does not leave the files of another.
  await answerWith(app, { error: 'It did not work.' });
  await field(page).fill('four');
  await expect(page.getByRole('alert')).toHaveText('It did not work.');
  await expect(found(page)).toHaveCount(0);
});

test('keeps the text while she looks at a unit, until a lock', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await fill(documentsDir, { 'Enzymes/a.txt': 'catalase' });
  await goTo(page, 'Teaching');
  await field(page).fill('catalase');
  await found(page).getByRole('link', { name: 'Enzymes' }).click();
  await expect(page.getByRole('heading', { name: 'Enzymes' })).toBeVisible();
  await page.goBack();
  await expect(field(page)).toHaveValue('catalase');
  await expect(found(page)).toHaveCount(1);
  expect(page.url()).not.toContain('catalase');
  await page.getByRole('button', { name: 'Lock' }).click();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await goTo(page, 'Teaching');
  await expect(field(page)).toHaveValue('');
});

test('tries a search that fails three more times, and again when the library changes', async ({ launchApp, documentsDir }) => {
  test.setTimeout(60_000);
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page, app } = ctx;
  await fill(documentsDir, { 'Enzymes/a.txt': 'x' });
  await goTo(page, 'Teaching');
  await expect(field(page)).toBeVisible();
  await app.evaluate(({ ipcMain }) => {
    (globalThis as any).tries = 0;
    ipcMain.removeHandler('library:search');
    ipcMain.handle('library:search', () => {
      (globalThis as any).tries++;
      return { ok: false, message: 'It did not work.' };
    });
  });
  const tries = () => app.evaluate(() => (globalThis as any).tries as number);
  await field(page).fill('osmosis');
  await expect.poll(tries, { timeout: 15_000 }).toBe(4);
  await page.waitForTimeout(2500);
  expect(await tries()).toBe(4);
  await changeLibrary(app);
  await expect.poll(tries).toBe(5);
  await expect.poll(tries).toBe(6);
  await answerWith(app, { names: ['a'] });
  await expect(found(page)).toHaveCount(1);
});
