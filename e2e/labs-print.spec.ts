import type { ElectronApplication, Page } from '@playwright/test';
import { addDays, localDate } from '../src/shared/dates';
import { longDate } from '../src/shared/labs/words';
import { completeFirstRun, expect, failWith, goTo, lastPdfText, test } from './fixtures';

const ENZYMES = 'Enzymes and temperature';
const QUESTION = 'Why can a high fever be dangerous?';
const REFUSED = 'Finish the steps under Before you print first.';
const READ = 'I have read this lab and it suits my class';
const STEPS = ['Review the Safety Data Sheets', 'Assess the risks', 'Choose safety actions', 'Do a trial run'];
const today = localDate(new Date());
const date = addDays(today, 10);
const day = longDate(date, today);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const panel = (page: Page) => page.getByRole('region', { name: 'Before you print' });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const pdfs = (app: ElectronApplication): Promise<{ title: string; to: string }[]> =>
  app.evaluate(() => (globalThis as any).__thTest.pdfs.map(({ title, to }: any) => ({ title, to })));

const openEnzymes = async (page: Page) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await page.getByRole('link', { name: ENZYMES, exact: true }).click();
  await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
};

test('nothing for students prints before the safety check is done, nor after the lab has changed', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  await openEnzymes(page);
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  const run = await invoke(page, 'labs:planRun', { labId: id, date, sections: 5, groupsPerSection: 8, sparePercent: 10 });
  const requests = [
    ...['full', 'questionOnly', 'studentDesigned'].map((level) => ({ labId: id, what: 'handout', level, to: 'printer' })),
    { labId: id, what: 'handout', level: 'full', to: 'file' },
    { runId: run.id, what: 'prep-sheet', to: 'printer' },
  ];
  // Straight to the main process, past any button.
  const allRefused = async () => {
    for (const request of requests) await expect(invoke(page, 'labs:print', request)).rejects.toThrow(REFUSED);
  };
  const buttons = ['Print handout', 'Save handout as PDF', `Print prep sheet for ${day}`, `Save prep sheet as PDF for ${day}`];
  const allOff = async () => { for (const name of buttons) await expect(button(page, name)).toBeDisabled(); };

  await allRefused();
  await allOff();
  await expect(panel(page).getByRole('status').first()).toHaveText(
    `Still to do before you can print the handout and the prep sheet: Read this lab · ${STEPS.join(' · ')}`,
  );
  await expect(panel(page).getByRole('listitem').filter({ hasText: /^Dish soap$/ })).toBeVisible();
  await expect(panel(page).getByRole('listitem').filter({ hasText: /^Ice$/ })).toHaveCount(0);

  await box(page, READ).press('Space');
  await expect(panel(page).getByRole('status').first()).not.toContainText('Read this lab');
  for (const step of STEPS) {
    await allRefused();
    await allOff();
    await box(page, step).press('Space');
    await expect(box(page, step)).toBeChecked();
    await expect(panel(page).getByRole('status').first()).not.toContainText(step);
  }
  expect(await pdfs(app)).toEqual([]);

  await expect(panel(page).getByRole('status').first()).toHaveText('All steps are done. You can print the handout and the prep sheet.');
  await button(page, 'Print handout').press('Enter');
  await expect.poll(() => pdfs(app)).toHaveLength(1);
  expect(await lastPdfText(app)).toContain(QUESTION);
  expect(await lastPdfText(app)).toContain('Put on goggles and an apron.');
  await page.getByLabel('Version of the handout').selectOption('Question only');
  await button(page, 'Save handout as PDF').click();
  await expect.poll(() => pdfs(app)).toHaveLength(2);
  expect(await lastPdfText(app)).toContain('Your plan');
  await button(page, `Print prep sheet for ${day}`).click();
  await expect.poll(() => pdfs(app)).toHaveLength(3);
  expect(await lastPdfText(app)).toContain('1.32 L');
  expect((await pdfs(app)).map(({ to }) => to)).toEqual(['printer', 'file', 'printer']);

  await button(page, 'Edit').click();
  await page.getByRole('group', { name: 'Material 1', exact: true }).getByLabel('Amount').fill('31');
  await button(page, 'Save').click();
  await expect(page.getByText('The safety check starts over, because the lab changed.')).toBeVisible();
  await allRefused();
  await allOff();
  await expect(box(page, READ)).toBeChecked();
  for (const step of STEPS) await expect(box(page, step)).not.toBeChecked();
  expect(await pdfs(app)).toHaveLength(3);
  expect(problems).toEqual([]);
});

test('the version on the page and the version of the handout are one choice', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openEnzymes(page);
  const version = page.getByLabel('Version of the handout');
  await version.selectOption('Question only');
  await expect(page.getByRole('radio', { name: 'Question only' })).toBeChecked();
  await expect(page.getByText('Plan an experiment that answers this question')).toBeVisible();
  await page.getByRole('radio', { name: 'Student-designed' }).check();
  await expect(version).toHaveValue('studentDesigned');
});

test('unticking a step or the reading takes printing away again, also after a lock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openEnzymes(page);
  for (const name of [READ, ...STEPS]) { await box(page, name).check(); await expect(box(page, name)).toBeChecked(); }
  for (const name of ['Do a trial run', READ]) {
    await expect(button(page, 'Print handout')).toBeEnabled();
    await box(page, name).uncheck();
    await expect(button(page, 'Print handout')).toBeDisabled();
    await box(page, name).check();
  }
  await expect(button(page, 'Print handout')).toBeEnabled();
  await button(page, 'Lock').click();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await button(page, 'Unlock').click();
  await openEnzymes(page);
  await expect(button(page, 'Print handout')).toBeEnabled();
});

test('the teacher notes print at any time, marked as a draft until she has read the lab', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  await openEnzymes(page);
  await button(page, 'Print teacher notes').click();
  await expect.poll(() => pdfs(app)).toHaveLength(1);
  expect(await lastPdfText(app)).toContain('Draft, not yet verified by you.');
  await box(page, READ).check();
  await expect(page.getByText('Draft, not yet verified by you.')).toHaveCount(0);
  await button(page, 'Save teacher notes as PDF').click();
  await expect.poll(() => pdfs(app)).toHaveLength(2);
  expect(await lastPdfText(app)).not.toContain('Draft, not yet verified by you.');

  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('labs:print');
    ipcMain.handle('labs:print', () => ({ ok: true, value: { savedAs: '/some/folder/Notes.pdf' } }));
  });
  await button(page, 'Save teacher notes as PDF').click();
  await expect(page.getByText('Saved as “Notes.pdf”.')).toBeVisible();
  await failWith(app, 'labs:print', 'Printing did not work. Please try again.');
  await button(page, 'Print teacher notes').click();
  await expect(page.getByRole('alert')).toHaveText('Printing did not work. Please try again.');
});

test('the panel says which parts of the handout a half-written lab leaves out, and still prints it', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await button(page, 'New lab').click();
  await expect(page.getByRole('region', { name: 'Equipment' })).toContainText('Your teacher handles');
  await expect(page.getByRole('region', { name: 'Materials' })).toContainText('Your teacher handles');
  await page.getByLabel('Title', { exact: true }).fill('Pond water');
  await page.getByRole('group', { name: 'Question only' }).getByLabel('What students read first').fill('Plan it.');
  await button(page, 'Save').click();
  const noHazards = panel(page).getByText('No hazards are written in this lab');
  const nothingToDo = panel(page).getByText('This version has no introduction and no steps');
  await expect(noHazards).toBeVisible();
  await expect(nothingToDo).toBeVisible();
  await page.getByLabel('Version of the handout').selectOption('Question only');
  await expect(nothingToDo).toHaveCount(0);
  for (const step of STEPS) { await box(page, step).check(); await expect(box(page, step)).toBeChecked(); }
  await button(page, 'Print handout').click();
  await expect.poll(() => pdfs(app)).toHaveLength(1);
});

test('a long title and a table with ten columns stay on the paper', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  const { id: first } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  const { content } = await invoke(page, 'labs:get', { id: first });
  const columns = Array.from({ length: 10 }, (_, i) => `Measured temperature ${i + 1}`);
  const { id } = await invoke(page, 'labs:save', {
    id: null,
    unitId: null,
    content: { ...content, title: 'W'.repeat(200), dataTables: [{ title: 'Ten', columns, rows: [Array(10).fill('0'.repeat(200))] }] },
  });
  for (const step of ['sds', 'risks', 'actions', 'trial-run']) await invoke(page, 'labs:confirmSafety', { id, step, confirmed: true });
  await invoke(page, 'labs:print', { labId: id, what: 'handout', level: 'full', to: 'file' });
  const { getDocumentProxy } = await import('unpdf');
  const base64: string = await app.evaluate(() => (globalThis as any).__thTest.pdfs.at(-1).base64);
  const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(base64, 'base64')));
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    for (const item of items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const left = item.transform[4];
      expect(left, item.str).toBeGreaterThanOrEqual(0.6 * 72 - 1);
      expect(left + item.width, item.str).toBeLessThanOrEqual(7.9 * 72 + 1);
    }
  }
});
