import { mkdirSync, rmdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, mainWindow, test, unlock } from './fixtures';

const locked = (page: Page) => page.getByRole('heading', { name: "Teacher's Helper is locked" });

const setIdleSeconds = (app: ElectronApplication, seconds: number) =>
  app.evaluate((_, n) => (globalThis as any).__thTest.setIdleSeconds(n), seconds);

const windowsShown = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()));

test('locks after the idle limit', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await ctx.app.evaluate(() => (globalThis as any).__thTest.setIdleSeconds(901));
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible({ timeout: 5000 });
});

for (const event of ['suspend', 'lock-screen'] as const) {
  test(`locks at once on ${event}`, async ({ launchApp }) => {
    const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
    await ctx.app.evaluate(({ powerMonitor }, name) => void powerMonitor.emit(name), event);
    await expect(locked(ctx.page)).toBeVisible({ timeout: 5000 });
    // The lock it asked for has happened, so nothing is left over to lock her out again.
    await unlock(ctx.page, 'correct horse');
    await ctx.page.waitForTimeout(1500);
    await expect(ctx.page.getByRole('heading', { name: 'Today' })).toBeVisible();
  });
}

test('a lock on sleep that cannot save is tried again, without waiting for the idle limit', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const vaultFile = path.join(userDataDir, 'vault.thdb');
  rmSync(vaultFile);
  mkdirSync(vaultFile);

  await app.evaluate(({ powerMonitor }) => void powerMonitor.emit('suspend'));
  await expect(page.getByText('Your latest changes are not saved yet.')).toHaveCount(1);
  await expect(locked(page)).toHaveCount(0);

  rmdirSync(vaultFile);
  await expect(locked(page)).toBeVisible({ timeout: 5000 });
});

test('an auto-lock that cannot save leaves a hidden window hidden, and is tried again', async ({ launchApp, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await (await mainWindow(app)).evaluate((win) => win.close());
  // A folder where the data file belongs, so that it cannot be written.
  const vaultFile = path.join(userDataDir, 'vault.thdb');
  rmSync(vaultFile);
  mkdirSync(vaultFile);

  await setIdleSeconds(app, 901);
  await expect(page.getByText('Your latest changes are not saved yet.')).toHaveCount(1);
  expect(await windowsShown(app)).toEqual([false, false]); // with that of quick capture
  await expect(locked(page)).toHaveCount(0);

  rmdirSync(vaultFile);
  await expect(locked(page)).toBeVisible({ timeout: 5000 });
  expect(await windowsShown(app)).toEqual([false, false]); // with that of quick capture
});
