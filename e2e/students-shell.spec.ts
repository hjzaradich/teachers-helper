import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, loadPractice, openCapture, test } from './fixtures';

const invoke = <T>(page: Page, channel: string, req?: unknown): Promise<T> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);
const classes = (page: Page) => invoke<{ id: string; name: string; practice: boolean; students: number }[]>(page, 'classes:list');
const loaded = (page: Page) => invoke<{ loaded: boolean }>(page, 'practice:status');

const PERIODS = [1, 2, 3, 5, 6].map((n) => `Period ${n} Biology`);

test('first run loads the practice class if the box stays ticked', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse', { practice: true });
  await expect.poll(async () => (await classes(ctx.page)).length).toBe(5);
  const list = await classes(ctx.page);
  expect(list.map((c) => c.name).sort()).toEqual(PERIODS);
  expect(list.every((c) => c.practice && c.students > 0)).toBe(true);
  expect(await loaded(ctx.page)).toEqual({ loaded: true });
});

test('a practice class that cannot be loaded at first run is said so', async ({ launchApp }) => {
  const ctx = await launchApp();
  await failWith(ctx.app, 'practice:load', 'Something went wrong. Please try again.');
  await completeFirstRun(ctx, 'correct horse', { practice: true });
  await expect(ctx.page.getByRole('status')).toHaveText('The practice class could not be loaded.');
});

test('without the box there is none, and it can be loaded, removed and loaded again', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  expect(await classes(page)).toEqual([]);
  await loadPractice(page);
  expect(await classes(page)).toHaveLength(5);
  await expect(loadPractice(page)).rejects.toThrow('The practice class is already loaded.');
  await invoke(page, 'practice:remove');
  expect(await classes(page)).toEqual([]);
  expect(await loaded(page)).toEqual({ loaded: false });
  await loadPractice(page);
  expect(await classes(page)).toHaveLength(5);
});

test('every new screen opens', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const screens = {
    '/classes': 'Classes',
    '/classes/students/s1': 'Student',
    '/classes/c1/conference': 'Conference sheets',
    '/classes/students/s1/conference': 'Conference sheet',
    '/grading': 'Grading',
    '/grading/rubrics': 'Grading',
  };
  for (const [path, heading] of Object.entries(screens)) {
    await page.evaluate((to) => void (location.hash = to), path);
    await expect(page.getByRole('heading', { level: 1, name: heading, exact: true }), path).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  }
  await page.evaluate(() => void (location.hash = '/classes/students/s1'));
  await expect(page.getByRole('heading', { name: 'Work samples' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'Class view' })).toBeVisible();
  await loadPractice(page);
  const [{ id, name: className }] = await classes(page);
  await page.evaluate((classId) => void (location.hash = `/class-view/${classId}`), id);
  await expect(page.getByRole('heading', { name: className })).toBeVisible();
  // The one navigation there is the choice of tools. Nothing of the sidebar or the top bar is left.
  await expect(page.getByRole('navigation')).toHaveAccessibleName('Tools');
  await expect(page.getByRole('banner')).toHaveCount(0);
  for (const name of ['Search', 'Lock']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await page.getByRole('button', { name: 'Leave class view' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Settings' }).click();
  for (const name of ['Quick capture', 'Tags', 'Student data']) {
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }
});

test('the search box keeps a class back until two letters are typed', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await loadPractice(page);
  await page.keyboard.press('ControlOrMeta+K');
  const palette = page.getByRole('dialog', { name: 'Search' });
  const option = palette.getByRole('option', { name: 'Period 3 Biology', exact: true });
  await expect(palette.getByRole('option', { name: 'Today' })).toBeVisible();
  await expect(option).toHaveCount(0);
  await page.keyboard.type('p');
  await expect(option).toHaveCount(0);
  await page.keyboard.type('e');
  await expect(option).toBeVisible();
});

const windowCount = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test('the capture window opens after first run, shut in as the main window is', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app } = ctx;
  await app.evaluate(() => (globalThis as any).__thTest.captureShortcut());
  expect(await windowCount(app)).toBe(1); // nothing during first run
  await completeFirstRun(ctx, 'correct horse');

  const capture = await openCapture(app);
  await expect(capture.getByRole('heading', { name: 'Quick capture' })).toBeVisible();
  expect(capture.url()).toBe('app://bundle/capture.html');
  expect(await windowCount(app)).toBe(2);
  expect(await openCapture(app)).toBe(capture);

  const inside = await capture.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__inline = 1';
    document.head.appendChild(script);
    window.open('app://bundle/index.html');
    return [(window as any).__inline ?? null, typeof (window as any).require, typeof (window as any).th?.invoke];
  });
  expect(inside).toEqual([null, 'undefined', 'function']);
  expect(await windowCount(app)).toBe(2);
  const picture = await app.evaluate(() => (globalThis as any).__thTest.capturePicture());
  expect(Buffer.from(picture, 'base64').subarray(1, 4).toString()).toBe('PNG');
});

test('Today and the search box say that a made-up student is made up, and only then', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const line = page.getByText('Practice class: these students are made up.');
  await loadPractice(page);
  await invoke(page, 'classes:create', { name: 'Period 9', students: [{ name: 'Ana Ruiz', sortName: 'Ruiz, Ana' }], schoolOk: true });
  const students = await invoke<{ id: string; name: string }[]>(page, 'students:list');
  const addAbout = (title: string, name: string) =>
    invoke(page, 'tasks:add', { title, link: { kind: 'student', id: students.find((s) => s.name === name)!.id } });

  await addAbout('Call back', 'Ana Ruiz');
  await expect(page.getByRole('link', { name: 'Ana Ruiz' })).toBeVisible();
  await expect(line).toHaveCount(0);
  await addAbout('Find the goggles', 'Ada Lockhart');
  await expect(line).toBeVisible();
  // Done ones are folded away, and the name with them.
  await page.getByRole('checkbox', { name: 'Find the goggles' }).click(); // not check(), as it goes at once
  await expect(page.getByRole('link', { name: 'Ada Lockhart' })).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(line).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  const box = page.getByRole('dialog', { name: 'Search' });
  const field = box.getByRole('combobox');
  await page.keyboard.press('ControlOrMeta+K');
  await expect(line).toBeHidden();
  await field.fill('ana ruiz');
  await expect(box.getByRole('option').first()).toHaveText('Ana Ruiz, Period 9');
  await field.fill('ada lockhart');
  await expect(box.getByRole('option').first()).toHaveText('Ada Lockhart, Period 3 Biology');
  await expect(box.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await expect(line).toBeVisible();
  await field.fill('settings');
  await expect(box.getByRole('option', { name: 'Settings' })).toBeVisible();
  await expect(line).toBeHidden();
});
