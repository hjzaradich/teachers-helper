import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { addTask, completeFirstRun, expect, test, unlock } from './fixtures';

test('the packaged app starts', async ({ launchApp }) => {
  const { app, page } = await launchApp();
  expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
  await expect(page).toHaveTitle("Teacher's Helper");
  await expect(page.locator('#root')).not.toBeEmpty();
});

// This also proves that sql.js loads from inside the packaged app.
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

// Otherwise any program could borrow the folders that she lets this app use.
test('the packaged app does not run scripts of others', async ({ userDataDir }) => {
  const { stdout } = spawnSync(path.resolve(process.env.TH_APP_PATH!), ['-e', 'console.log("ran as node")'], {
    env: { ...process.env, TH_USER_DATA_DIR: userDataDir, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 5000, // without the script, the app itself starts
    killSignal: 'SIGKILL',
  });
  expect(stdout).not.toContain('ran as node');
});
