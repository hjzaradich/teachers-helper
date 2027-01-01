import type { ElectronApplication } from '@playwright/test';
import { addTask, completeFirstRun, expect, failWith, test } from './fixtures';

const SORRY = 'Something went wrong. Please try again.';

const announceChange = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['task'] }));

test('tasks are added with Enter, ticked and deleted', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const field = page.getByLabel('New task');
  await expect(page.getByText('No tasks yet.')).toBeVisible();

  await field.click();
  await page.keyboard.type('Order yeast');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Order yeast', exact: true })).toBeVisible();
  await expect(page.getByText('No tasks yet.')).toHaveCount(0);
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await page.keyboard.press('Enter'); // an empty field adds nothing and complains about nothing
  await page.keyboard.type('Label the beakers');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Order yeast' }).check();
  await expect(page.getByRole('listitem')).toContainText(['Label the beakers', 'Order yeast']); // done goes last
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeFocused();

  const remove = page.getByRole('button', { name: 'Delete Order yeast' });
  await expect(remove).toHaveText('Delete');
  await remove.click();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(field).toBeFocused();
});

test('a due date is shown, and an unusable task is refused in a plain sentence', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const add = (task: object) =>
    page.evaluate((t) => (window as any).th.invoke('tasks:add', t).then(() => 'added', (e: Error) => e.message), task);
  expect(await add({ title: 'Return the quizzes', dueDate: '2031-01-09' })).toBe('added');
  await expect(page.getByRole('listitem')).toContainText('Due Jan 9, 2031');
  await expect(page.getByRole('checkbox', { name: 'Return the quizzes', exact: true })).toBeVisible();
  expect(await add({ title: 'x', dueDate: '2027-02-30' })).toBe('That due date is not a real date.');

  const long = 'x'.repeat(501);
  await page.getByLabel('New task').fill(long);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That task is too long. Keep it to 500 characters.');
  await expect(page.getByLabel('New task')).toHaveValue(long); // what she typed is not lost
});

test('a tick that is refused goes back and says so', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Order yeast');
  await app.evaluate(({ ipcMain }, message) => {
    ipcMain.removeHandler('tasks:setDone');
    ipcMain.handle('tasks:setDone', () => new Promise((done) => setTimeout(() => done({ ok: false, message }), 400)));
  }, SORRY);
  const box = page.getByRole('checkbox', { name: 'Order yeast' });
  await box.check(); // ticked at once, before the answer
  await expect(page.getByRole('alert')).toHaveText(SORRY);
  await expect(box).not.toBeChecked();
});

test('a list that cannot be read again keeps the last one on screen', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Order yeast');
  await failWith(app, 'tasks:list', SORRY);
  await announceChange(app);
  await expect(page.getByRole('alert')).toHaveText(SORRY);
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

test('an older answer never replaces a newer one, and the list is read only when it changes', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await app.evaluate(({ ipcMain }) => {
    let calls = 0;
    (globalThis as any).listCalls = () => calls;
    ipcMain.removeHandler('tasks:list');
    ipcMain.handle('tasks:list', async () => {
      const call = ++calls;
      if (call === 1) await new Promise((done) => setTimeout(done, 600));
      const title = call === 1 ? 'older' : 'newer';
      return { ok: true, value: [{ id: title, title, dueDate: null, done: false, createdAt: '' }] };
    });
  });
  await announceChange(app);
  await announceChange(app);
  await expect(page.getByRole('checkbox', { name: 'newer' })).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.getByRole('checkbox', { name: 'newer' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  expect(await app.evaluate(() => (globalThis as any).listCalls())).toBe(2);
});

test('the date moves on at midnight and when she comes back to the window', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await page.clock.install({ time: new Date(2027, 0, 8, 23, 58) });
  await page.reload();
  await expect(page.getByText('Friday, January 8')).toBeVisible();
  await page.clock.runFor('03:00');
  await expect(page.getByText('Saturday, January 9')).toBeVisible();
  await page.clock.setSystemTime(new Date(2027, 0, 11, 7)); // the Mac slept, so no timer ran
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Monday, January 11')).toBeVisible();
});
