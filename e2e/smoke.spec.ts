import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { addTask, completeFirstRun, expect, goTo, test, unlock } from './fixtures';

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

// This proves that the process that reads files, and what it reads PDFs with, start in the packaged app.
test('phrases inside a PDF and a Word file are found', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const unit = path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', 'Cells');
  mkdirSync(unit, { recursive: true });
  const samples = path.resolve(__dirname, '../src/main/features/library/samples');
  copyFileSync(path.join(samples, 'a.pdf'), path.join(unit, 'Reading.pdf'));
  copyFileSync(path.join(samples, 'a.docx'), path.join(unit, 'Notes.docx'));
  await goTo(page, 'Teaching');
  await expect(page.getByRole('link', { name: 'Cells', exact: true })).toBeVisible();
  const found = page.getByRole('list', { name: 'Files found' }).getByRole('listitem');
  for (const [phrase, file] of [['the second page is about diffusion', 'Reading.pdf'], ['a note on aquaporins', 'Notes.docx']] as const) {
    await page.getByRole('searchbox', { name: 'Search inside files' }).fill(phrase);
    await expect(found).toHaveCount(1);
    await expect(found).toContainText(file);
    await expect(found.locator('mark')).toHaveText(new RegExp(`^${phrase}$`, 'i'));
  }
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
