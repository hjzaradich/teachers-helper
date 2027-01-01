import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, setNow, test } from './fixtures';

const APP = "Teacher's Helper";

const notifications = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as any).__thTest.notifications as { title: string; body: string }[]);

/** Long enough for the reminder to have looked at the clock, which under test it does every 200 ms. */
const aLook = (page: Page) => page.waitForTimeout(800);

/** Makes each save of the settings take half a second. */
const slowSaves = (app: ElectronApplication) =>
  app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: unknown[]) => unknown>;
    const save = handlers.get('settings:update')!;
    handlers.set('settings:update', async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return save(...args);
    });
  });

const addDue = (page: Page, title: string, dueDate: string) =>
  page.evaluate((task) => (window as any).th.invoke('tasks:add', task), { title, dueDate });

test('one reminder at the set time, naming what is due', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-04T07:00');
  await completeFirstRun(ctx, 'correct horse');
  await addDue(page, 'Order yeast', '2027-01-04');
  await aLook(page);
  expect(await notifications(app)).toEqual([]);

  await setNow(app, '2027-01-04T07:30');
  await expect.poll(() => notifications(app)).toEqual([{ title: APP, body: '1 thing is due today: Order yeast' }]);
  await setNow(app, '2027-01-04T09:00');
  await aLook(page);
  expect(await notifications(app)).toHaveLength(1);
});

test('while locked it names nothing, also for a task added a moment before', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-04T07:00');
  await completeFirstRun(ctx, 'correct horse');
  await addDue(page, 'Order yeast', '2027-01-05');
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();

  // Nothing is due today. The next morning something is, though the app has stayed locked.
  await aLook(page);
  await setNow(app, '2027-01-04T08:00');
  await aLook(page);
  expect(await notifications(app)).toEqual([]);
  await setNow(app, '2027-01-05T08:00');
  await expect
    .poll(() => notifications(app))
    .toEqual([{ title: APP, body: "Something is due today. Open Teacher's Helper to see it." }]);
});

test('the time is changed in Settings, and the reminder turned off', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-04T07:00');
  await completeFirstRun(ctx, 'correct horse');
  await addDue(page, 'Order yeast', '2027-01-04');
  await goTo(page, 'Settings');
  const panel = page.getByRole('region', { name: 'Reminders', exact: true });
  const on = panel.getByRole('checkbox', { name: 'Remind me once a day' });
  const time = panel.getByLabel('Reminder time');
  const stored = () => page.evaluate(async () => (await (window as any).th.invoke('settings:get')).reminderTime);
  await expect(on).toBeChecked();
  await expect(time).toHaveValue('07:30');

  await time.fill('08:15');
  await time.press('Enter');
  await expect.poll(stored).toBe('08:15');

  await on.click();
  await expect(on).not.toBeChecked();
  await expect(time).toBeDisabled();
  await expect(on).toBeFocused();
  expect(await stored()).toBeNull();
  await aLook(page);
  await setNow(app, '2027-01-04T09:00');
  await aLook(page);
  expect(await notifications(app)).toEqual([]);

  // The time she had is kept while the screen is open.
  await on.click();
  await expect(time).toHaveValue('08:15');
  expect(await stored()).toBe('08:15');
});

test('a typed time is saved without leaving the field, and a half-typed one is not', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await goTo(page, 'Settings');
  const panel = page.getByRole('region', { name: 'Reminders', exact: true });
  const time = panel.getByLabel('Reminder time');
  const status = panel.getByRole('status');
  const stored = () => page.evaluate(async () => (await (window as any).th.invoke('settings:get')).reminderTime);
  await expect(time).toHaveValue('07:30');
  await expect(status).toBeEmpty();

  await time.fill('08:15');
  await expect(status).toHaveText('Saved.');
  await expect(time).toBeFocused();
  await expect(time).toHaveValue('08:15');
  expect(await stored()).toBe('08:15');

  await time.press('Backspace'); // the hour
  await expect(time).toHaveValue('');
  await expect(status).toBeEmpty();
  await page.waitForTimeout(1500);
  expect(await stored()).toBe('08:15');
  await expect(time).toHaveValue(''); // what she is typing stays as it is
  await expect(status).toBeEmpty();
});

test('nothing is called saved while she is typing the next time', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await goTo(page, 'Settings');
  const panel = page.getByRole('region', { name: 'Reminders', exact: true });
  const time = panel.getByLabel('Reminder time');
  const stored = () => page.evaluate(async () => (await (window as any).th.invoke('settings:get')).reminderTime);
  await expect(time).toHaveValue('07:30');
  await slowSaves(app);
  await time.fill('08:15');
  await time.press('Enter');
  await time.press('Backspace');
  await expect.poll(stored).toBe('08:15');
  await page.waitForTimeout(300);
  await expect(panel.getByRole('status')).toBeEmpty();
});

test('a click on the switch right after typing a time is not lost', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await goTo(page, 'Settings');
  const panel = page.getByRole('region', { name: 'Reminders', exact: true });
  const on = panel.getByRole('checkbox', { name: 'Remind me once a day' });
  const time = panel.getByLabel('Reminder time');
  const stored = () => page.evaluate(async () => (await (window as any).th.invoke('settings:get')).reminderTime);
  await expect(on).toBeChecked();
  await slowSaves(app); // so that the click comes while the time is still being saved

  await time.fill('08:15');
  await on.click();
  await expect(on).not.toBeChecked();
  await expect(time).toBeDisabled();
  await expect.poll(stored).toBeNull();

  // And back and forth faster than the saves: the last choice is what stays.
  await on.click();
  await on.click();
  await on.click();
  await expect(on).toBeChecked();
  await expect.poll(stored, { timeout: 10_000 }).toBe('08:15');
  await page.waitForTimeout(1000);
  expect(await stored()).toBe('08:15');
  await expect(on).toBeChecked();
});
