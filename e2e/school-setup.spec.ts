import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, lastPdfText, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const GRADEBOOK = /^Which gradebook/;
const PLATFORM = /^Which learning platform/;

const field = (page: Page, name: RegExp) => page.getByRole('textbox', { name });
const saved = (page: Page, key: string) =>
  page.evaluate(
    async (k) => (await (window as any).th.invoke('school:get')).find((q: any) => q.key === k).answer as string,
    key,
  );
const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock', exact: true });

const printed = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as any).__thTest.pdfs.map((pdf: { to: string }) => pdf.to));

async function start(launchApp: () => Promise<{ app: ElectronApplication; page: Page }>) {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE);
  await goTo(ctx.page, 'School setup');
  return ctx;
}

test('an answer typed just before Lock is there after unlocking', async ({ launchApp }) => {
  const { page } = await start(launchApp);
  await expect(page.getByText('Write about the school here, not about students.')).toBeVisible();
  await expect(page.getByText('0 of 14 answered')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(14);
  await expect(field(page, GRADEBOOK)).toHaveAccessibleDescription(/Why it matters.*What it switches on/);

  await field(page, GRADEBOOK).fill('A gradebook that takes files');
  await lockButton(page).click();
  await unlock(page, PASSCODE);
  // Before going back to the screen, so that only a save made before the lock can count.
  await expect(page.getByRole('link', { name: 'New school 1 of 14' })).toBeVisible();
  await goTo(page, 'School setup');
  await expect(field(page, GRADEBOOK)).toHaveValue('A gradebook that takes files');
  await expect(page.getByText('1 of 14 answered')).toBeVisible();
});

test('an answer is saved after a pause, on leaving the screen, and removed when cleared', async ({ launchApp }) => {
  const { page } = await start(launchApp);
  await field(page, GRADEBOOK).pressSequentially('Typed and left there');
  await expect.poll(() => saved(page, 'gradebook')).toBe('Typed and left there');
  await expect(field(page, GRADEBOOK)).toBeFocused();
  await expect(page.getByText('1 of 14 answered')).toBeVisible();

  await field(page, PLATFORM).fill('Typed on the way out');
  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: 'New school 2 of 14' })).toBeVisible();

  await goTo(page, 'School setup');
  await expect(field(page, PLATFORM)).toHaveValue('Typed on the way out');
  await field(page, PLATFORM).fill('');
  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: 'New school 1 of 14' })).toBeVisible();
});

test('an answer that is too long says so, and is kept through leaving and locking', async ({ launchApp }) => {
  const { page } = await start(launchApp);
  const long = 'x'.repeat(5001);
  await field(page, GRADEBOOK).fill(long);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('over 5,000 characters, so it is not saved');
  await expect(field(page, GRADEBOOK)).toHaveAttribute('aria-invalid', 'true');
  await expect(field(page, GRADEBOOK)).toHaveValue(long);

  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: 'New school 0 of 14' })).toBeVisible();
  await goTo(page, 'School setup');
  await expect(field(page, GRADEBOOK)).toHaveValue(long);
  await expect(alert).toBeVisible();
  await lockButton(page).click();
  await unlock(page, PASSCODE);
  await goTo(page, 'School setup');
  await expect(field(page, GRADEBOOK)).toHaveValue(long);

  await field(page, GRADEBOOK).fill('Short enough');
  await expect(alert).toHaveCount(0);
  await expect.poll(() => saved(page, 'gradebook')).toBe('Short enough');
});

// The menu item locks from the main process, so the field does not lose focus first.
test('a lock that takes no focus from the field loses nothing that was typed', async ({ launchApp }) => {
  const { page } = await start(launchApp);
  await field(page, GRADEBOOK).fill('Typed as the menu locked');
  await page.evaluate(() => (window as any).th.invoke('vault:lock'));
  await unlock(page, PASSCODE);
  await goTo(page, 'School setup');
  await expect(field(page, GRADEBOOK)).toHaveValue('Typed as the menu locked');
  await expect.poll(() => saved(page, 'gradebook')).toBe('Typed as the menu locked');
});

test('the summary for whoever approves apps is one page, and can be printed or saved', async ({ launchApp }) => {
  const { app, page } = await start(launchApp);
  await expect(page.getByRole('heading', { name: 'For whoever approves apps at your school' })).toBeVisible();
  const version = await app.evaluate(({ app }) => app.getVersion());

  await page.getByRole('button', { name: 'Save as PDF' }).click();
  await expect.poll(() => printed(app)).toEqual(['file']);
  const text = (await lastPdfText(app)).replace(/\s+/g, ' ');
  for (const phrase of ['AES-256-GCM', 'no network connections', 'no student records', `Version ${version}`]) {
    expect(text).toContain(phrase);
  }
  expect(text).toContain('Page 1 of 1');
  await expect(page.getByRole('button', { name: 'Save as PDF' })).toBeFocused();

  await page.getByRole('button', { name: 'Print', exact: true }).press('Enter');
  await expect.poll(() => printed(app)).toEqual(['file', 'printer']);
});
