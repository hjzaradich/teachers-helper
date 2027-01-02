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

test('an answer that is too long says so, is kept on leaving the screen, and is dropped at a lock', async ({ launchApp }) => {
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
  await expect(field(page, GRADEBOOK)).toHaveValue('');
  await expect(alert).toHaveCount(0);

  await field(page, GRADEBOOK).fill(long);
  await expect(alert).toBeVisible();
  await field(page, GRADEBOOK).fill('Short enough');
  await expect(alert).toHaveCount(0);
  await expect.poll(() => saved(page, 'gradebook')).toBe('Short enough');
});

// The menu item locks from the main process, so the field does not lose focus first. What was typed in
// the last moment is then sent after the lock and refused. Kept, it could overwrite a restored answer.
test('nothing typed stays in the window after a lock that takes no focus from the field', async ({ launchApp }) => {
  const { page } = await start(launchApp);
  await field(page, GRADEBOOK).fill('Saved before');
  await expect.poll(() => saved(page, 'gradebook')).toBe('Saved before');
  await field(page, GRADEBOOK).fill('x'.repeat(5001)); // refused whenever it is sent, before the lock or after
  await page.evaluate(() => (window as any).th.invoke('vault:lock'));
  await unlock(page, PASSCODE);
  await goTo(page, 'School setup');
  await expect(field(page, GRADEBOOK)).toHaveValue('Saved before');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await goTo(page, 'Today');
  expect(await saved(page, 'gradebook')).toBe('Saved before');
});

test('typing on while a save comes back loses nothing', async ({ launchApp }) => {
  const { app, page } = await start(launchApp);
  // A slow save, so that its answer comes while she types.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: unknown[]) => unknown>;
    const save = handlers.get('school:setAnswer')!;
    const sent: string[] = ((globalThis as any).sentAnswers = []);
    handlers.set('school:setAnswer', async (...args) => {
      sent.push((args[1] as { answer: string }).answer);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return save(...args);
    });
  });
  const text = 'A gradebook that takes files, and that the whole school uses';
  await field(page, GRADEBOOK).pressSequentially(text, { delay: 50 }); // about 3 seconds
  await expect(field(page, GRADEBOOK)).toHaveValue(text);
  await expect.poll(() => saved(page, 'gradebook')).toBe(text);
  await expect(field(page, GRADEBOOK)).toHaveValue(text);
  await expect(field(page, GRADEBOOK)).toBeFocused();
  const sent: string[] = await app.evaluate(() => (globalThis as any).sentAnswers);
  expect(sent.length).toBeGreaterThan(2);
  expect(sent.every((answer) => text.startsWith(answer))).toBe(true);
});

test('the summary for whoever approves apps is one page, and can be printed or saved', async ({ launchApp }) => {
  const { app, page } = await start(launchApp);
  await expect(page.getByRole('heading', { name: 'For whoever approves apps at your school' })).toBeVisible();
  const version = await app.evaluate(({ app }) => app.getVersion());

  await page.getByRole('button', { name: 'Save as PDF' }).click();
  await expect.poll(() => printed(app)).toEqual(['file']);
  const text = (await lastPdfText(app)).replace(/\s+/g, ' ');
  for (const phrase of ['AES-256-GCM', 'no network connections', 'puts no student record in a request', `Version ${version}`]) {
    expect(text).toContain(phrase);
  }
  expect(text).toContain('Page 1 of 1');
  await expect(page.getByRole('button', { name: 'Save as PDF' })).toBeFocused();

  await page.getByRole('button', { name: 'Print', exact: true }).press('Enter');
  await expect.poll(() => printed(app)).toEqual(['file', 'printer']);

  // Said as for a lab: the name, without the folder.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('dataSummary:print');
    ipcMain.handle('dataSummary:print', () => ({ ok: true, value: { savedAs: '/some/folder/Summary.pdf' } }));
  });
  await page.getByRole('button', { name: 'Save as PDF' }).click();
  await expect(page.getByText('Saved as “Summary.pdf”.', { exact: true })).toBeVisible();
});
