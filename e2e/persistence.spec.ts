import { mkdirSync, readFileSync, rmdirSync } from 'node:fs';
import { addTask, completeFirstRun, expect, test, unlock } from './fixtures';

test('a task survives quitting and reopening, and is not readable on disk', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await addTask(ctx.page, 'Ask office about roster export');
  await ctx.page.getByRole('checkbox', { name: 'Ask office about roster export' }).click();
  await expect(ctx.page.getByRole('button', { name: 'Done', exact: true })).toBeFocused(); // saved, and moved
  const { page } = await relaunch(); await unlock(page, 'correct horse');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Ask office about roster export' })).toBeChecked();
  expect(readFileSync(`${userDataDir}/vault.thdb`).includes('roster export')).toBe(false);
});
test('killing the app around a save never damages the data file', async ({ launchApp, relaunch }) => {       // Review Focus 1
  let ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  for (let i = 1; i <= 3; i++) {
    await addTask(ctx.page, `task ${i}`);
    await ctx.page.waitForTimeout(i * 150);                      // 150, 300, 450 ms: before, at and after the save
    ctx.app.process().kill('SIGKILL');
    ctx = await relaunch(); await unlock(ctx.page, 'correct horse');
    expect(await ctx.page.getByRole('checkbox').count()).toBeLessThanOrEqual(i);
  }
  await expect(ctx.page.getByRole('checkbox', { name: 'task 3' })).toBeVisible();
});

test('quitting several times at once saves the last change and never shows the unlock screen', async ({ launchApp, relaunch }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  // The page may be gone before it can report what it was told, so note it where it is sent.
  let sent = '';
  ctx.app.process().stderr!.on('data', (text) => (sent += text));
  await ctx.app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    const send = webContents.send.bind(webContents);
    webContents.send = (channel, ...args) => {
      process.stderr.write(`sent ${channel}\n`);
      send(channel, ...args);
    };
  });
  const exited = new Promise<number | null>((done) => ctx.app.process().once('exit', done));
  await ctx.page.evaluate(() => (window as any).th.invoke('tasks:add', { title: 'Order yeast' }));
  // Later than this call, so that its answer is not lost when the app goes.
  await ctx.app.evaluate(({ app }) => void setTimeout(() => { app.quit(); app.quit(); setImmediate(() => app.quit()); }));
  expect(await exited).toBe(0);
  expect(sent).toContain('sent data:changed');
  expect(sent).not.toContain('sent vault:state');

  const { page } = await relaunch();
  await unlock(page, 'correct horse');
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

test('if the last save fails, quitting leaves the app open with everything in it', async ({ launchApp, relaunch, userDataDir }) => {
  const { app, page } = await launchApp();
  await completeFirstRun({ app, page }, 'correct horse');
  const inTheWay = `${userDataDir}/vault.thdb.tmp`;
  // A save from first run may be using that name just now.
  await expect(() => mkdirSync(inTheWay)).toPass();
  await addTask(page, 'Order yeast');

  await app.evaluate(({ app }) => app.quit());
  await page.waitForTimeout(500);
  await addTask(page, 'Label the beakers');

  // With the window hidden, it has to come back.
  const isVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  expect(await isVisible()).toBe(false);
  await app.evaluate(({ app }) => app.quit());
  await expect.poll(isVisible).toBe(true);
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(page.getByText('Your latest changes are not saved yet.')).toBeVisible();

  rmdirSync(inTheWay);
  const again = await relaunch();
  await unlock(again.page, 'correct horse');
  await expect(again.page.getByRole('checkbox')).toHaveCount(2);
});
