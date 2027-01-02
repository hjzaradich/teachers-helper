import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import type { ElectronApplication, Page } from '@playwright/test';
import { addTask, completeFirstRun, expect, goTo, mainWindow, test, unlock } from './fixtures';

test('the sidebar lists the seven areas in order and navigates', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await expect(ctx.page.getByRole('navigation').getByRole('link')).toHaveText(['Today', 'Classes', 'Grading', 'Teaching', 'Claude drafts', 'School setup', 'Settings']);
  await ctx.page.getByRole('link', { name: 'Classes' }).click();
  await expect(ctx.page.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await expect(ctx.page.getByText('No classes yet.')).toBeVisible();
});
test('the search box jumps to a screen', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await ctx.page.keyboard.press('ControlOrMeta+K'); await ctx.page.keyboard.type('sett'); await ctx.page.keyboard.press('Enter');
  await expect(ctx.page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});
test('Lock hides everything until the passcode is entered, then returns to Today', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Private thing');
  await ctx.page.getByRole('link', { name: 'Teaching' }).click();
  await ctx.page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expect(ctx.page.getByText('Private thing')).toHaveCount(0);
  await unlock(ctx.page, 'correct horse');
  await expect(ctx.page.getByRole('checkbox', { name: 'Private thing' })).toBeVisible();
});
test('closing the window keeps the app running', async ({ launchApp }) => {
  const { app } = await launchApp();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([false]);
});
test('the window reopens at its last size', async ({ launchApp, relaunch }) => {
  const { app } = await launchApp();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(850, 620));
  const again = await relaunch();
  expect(await again.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())).toEqual([850, 620]);
});
test('colors follow light and dark', async ({ launchApp }) => {
  const { page } = await launchApp();
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' }); const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' }); expect(await background()).not.toBe(light);
});

const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' });

test('first run and the unlock screen show none of the app, and the search shortcut does nothing there', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  const expectBare = async () => {
    await page.keyboard.press('ControlOrMeta+K');
    await expect(palette(page)).toHaveCount(0);
    for (const role of ['navigation', 'banner'] as const) await expect(page.getByRole(role)).toHaveCount(0);
  };
  await expect(page.getByRole('heading', { name: 'Choose a passcode' })).toBeVisible();
  await expectBare();
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Private thing');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('lock');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expectBare();
  expect(await page.content()).not.toContain('Private thing');
});

test('the search box works from the keyboard and gives focus back', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const field = page.getByLabel('New task');
  await field.focus();
  await page.keyboard.press('ControlOrMeta+K');
  await expect(palette(page).getByRole('combobox', { name: 'Search' })).toBeFocused();
  // Each once and in this order. What the features add is for their own tests.
  const own = ['Today', 'Classes', 'Grading', 'Teaching', 'Claude drafts', 'School setup', 'Settings', 'Units', 'Labs', 'Solution calculator', 'Lock', 'Back up now', 'Export everything'];
  await expect.poll(async () => (await palette(page).getByRole('option').allInnerTexts()).filter((label) => own.includes(label))).toEqual(own);
  await page.keyboard.type('zzz');
  await expect(palette(page).getByText('Nothing matches that.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette(page)).toHaveCount(0);
  await expect(field).toBeFocused();

  const search = page.getByRole('button', { name: 'Search' });
  await search.click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Classes' })).toHaveAttribute('aria-current', 'page');
  await expect(search).toBeFocused();
});

test('the search box opens each place in Teaching', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  for (const [label, address] of [['Solution calculator', 'calculator'], ['Labs', 'labs'], ['Units', 'units']]) {
    await page.keyboard.press('ControlOrMeta+K');
    await page.keyboard.type(label);
    await palette(page).getByRole('option', { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/teaching/${address}$`));
    const place = page.getByRole('navigation', { name: 'Teaching' }).getByRole('link', { name: label, exact: true });
    await expect(place).toHaveAttribute('aria-current', 'page');
  }
});

test('the search box opens again in the very moment it closes', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await page.keyboard.press('ControlOrMeta+K');
  // The page hears that a dialog has closed a little later than it closes.
  await palette(page).getByRole('option', { name: 'Labs', exact: true }).evaluate((option: HTMLElement) => {
    option.click();
    const onMac = navigator.platform.startsWith('Mac');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: onMac, ctrlKey: !onMac }));
  });
  await expect(page).toHaveURL(/#\/teaching\/labs$/);
  await page.waitForTimeout(300); // long enough for a late close to arrive
  await expect(palette(page).getByRole('combobox', { name: 'Search' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(palette(page)).toHaveCount(0);
});

test('what the search box would open is in sight once she has typed', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  // A label of two lines among many that match, which once left the list scrolled past its start.
  await page.evaluate(async () => {
    const { invoke } = (window as any).th;
    const course = await invoke('library:addCourse', { name: 'Environmental science, second semester' });
    await invoke('library:addUnit', { courseId: course.id, name: 'Ecosystems of the schoolyard' });
  });
  await page.keyboard.press('ControlOrMeta+K');
  await expect(palette(page).getByRole('option', { name: /^Unit: Ecosystems/ })).toBeAttached();
  await page.keyboard.type('en');
  const first = palette(page).getByRole('option').first();
  await expect(first).toHaveText('Checklist: End of the week');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(first).toBeInViewport({ ratio: 1 });
});

const isVisible = async (app: ElectronApplication) => (await mainWindow(app)).evaluate((win) => win.isVisible());

const clickLockInMenu = (app: ElectronApplication) =>
  app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []);
    items.find((item) => item.label === 'Lock')!.click();
  });

const NOT_SAVED = "Your latest changes are not saved yet. Teacher's Helper will keep trying.";

test('a failed save is shown, also in a window that loads later, until a save works', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const inTheWay = `${userDataDir}/vault.thdb.tmp`;
  // A save from first run may be using that name just now.
  await expect(() => mkdirSync(inTheWay)).toPass();
  await addTask(page, 'Order yeast');
  await expect(page.getByText(NOT_SAVED)).toBeVisible();
  await page.reload();
  await expect(page.getByText(NOT_SAVED)).toBeVisible();
  await page.getByRole('button', { name: 'Lock', exact: true }).click(); // refused for the same reason
  await page.waitForTimeout(300);
  await expect(page.getByText(NOT_SAVED)).toBeVisible();
  await expect(page.getByText('It did not lock, so your data is still open.')).toBeVisible();
  rmdirSync(inTheWay);
  await addTask(page, 'Label the beakers');
  await expect(page.getByText(NOT_SAVED)).toHaveCount(0);
});

// The data file is fine here, so only the lock itself knows that something went wrong.
test('a lock or quit that cannot write the keys file says so and stays open', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const inTheWay = `${userDataDir}/vault.keys.json.tmp`;
  const banner = page.getByText(NOT_SAVED);
  const hide = async () => (await mainWindow(app)).evaluate((win) => win.close());
  const attempts = [
    () => page.getByRole('button', { name: 'Lock', exact: true }).click(),
    async () => { await hide(); await clickLockInMenu(app); },
    async () => { await hide(); await app.evaluate(({ app }) => app.quit()); },
  ];
  for (const [i, attempt] of attempts.entries()) {
    rmSync(`${userDataDir}/vault.keys.json`);
    mkdirSync(inTheWay);
    await attempt();
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(i < 2 ? 'It did not lock' : 'It did not close');
    await expect.poll(() => isVisible(app)).toBe(true);
    const dataFile = readFileSync(`${userDataDir}/vault.thdb`);
    await addTask(page, `Task ${i}`);
    await expect.poll(() => readFileSync(`${userDataDir}/vault.thdb`).equals(dataFile)).toBe(false);
    await page.waitForTimeout(200);
    await expect(banner, 'the data was saved, but the keys file still is not').toBeVisible();
    rmdirSync(inTheWay);
    await clickLockInMenu(app);
    await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
    await unlock(page, 'correct horse');
    await expect(banner, `after attempt ${i + 1}`).toHaveCount(0);
  }
});

test('a window left on a screen that is gone comes back in sight, at its size', async ({ launchApp, userDataDir }) => {
  writeFileSync(`${userDataDir}/settings.json`, JSON.stringify({ windowBounds: { x: 20000, y: 300, width: 900, height: 650 } }));
  const { app } = await launchApp();
  const { bounds, area } = await app.evaluate(({ BrowserWindow, screen }) => ({
    bounds: BrowserWindow.getAllWindows()[0].getBounds(),
    area: screen.getPrimaryDisplay().workArea,
  }));
  expect([bounds.width, bounds.height]).toEqual([900, 650]);
  expect(bounds.x).toBeLessThan(area.x + area.width);
});

test('the window size is kept without waiting for a quit, and only once it changes', async ({ launchApp, userDataDir }) => {
  const { app, page } = await launchApp();
  const file = `${userDataDir}/settings.json`;
  await page.waitForTimeout(1000);
  expect(existsSync(file)).toBe(false);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(850, 620));
  await expect.poll(() => existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).windowBounds).toMatchObject({ width: 850, height: 620 });
});

test('a screen that fails says so in a sentence, and the rest goes on working', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const logged: string[] = [];
  page.on('console', (message) => message.type() === 'error' && logged.push(message.text()));
  // An answer that no screen can draw.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('backup:list');
    ipcMain.handle('backup:list', () => ({ ok: true, value: { length: 1 } }));
  });
  await goTo(page, 'Settings');
  await expect(page.getByRole('alert')).toHaveText('This screen could not be shown. Open another one, or try this one again.');
  await expect(page.getByText(/TypeError|is not a function|Unexpected/)).toHaveCount(0);
  expect(logged.join()).toContain('A screen could not be shown');
  await goTo(page, 'Classes');
  await expect(page.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await goTo(page, 'Settings');
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await unlock(page, 'correct horse');
});
