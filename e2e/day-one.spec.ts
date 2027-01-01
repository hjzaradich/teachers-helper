import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { addDays, localDate } from '../src/shared/dates';
import { longDate } from '../src/shared/labs/words';
import { completeFirstRun, expect, goTo, test } from './fixtures';

// Everything here is real: the folders, the files, the starter labs and every channel.
const ENZYMES = 'Enzymes and temperature';
const UNIT = 'Unit 3: Enzymes';
const samples = path.resolve(__dirname, '../src/main/features/library/samples');
const today = localDate(new Date());

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true, level: 1 });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);

/** What the app and its window complain about from now on. */
function problemsOf({ app, page }: { app: ElectronApplication; page: Page }): string[] {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  app.process().stderr!.on('data', (text) => { if (/no handler|error occurred in handler/i.test(String(text))) problems.push(String(text)); });
  return problems;
}

async function addUnit(page: Page, course: string, unit: string) {
  await goTo(page, 'Teaching');
  await page.getByLabel('New course').fill(course);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel(`New unit in ${course}`)).toBeFocused();
  await page.keyboard.type(unit);
  await page.keyboard.press('Enter');
  await expect(link(page, unit)).toBeVisible();
}

const openLab = async (page: Page, name: string) => {
  await goTo(page, 'Teaching');
  await link(page, 'Labs').click();
  await link(page, name).click();
  await expect(title(page, name)).toBeVisible();
};

async function searchBox(page: Page, text: string, option: string) {
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type(text);
  await page.getByRole('option', { name: option, exact: true }).click();
}

test('her first day: a unit, a file found by its words, a planned lab on Today, and everything exported', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  const problems = problemsOf(ctx);
  await completeFirstRun(ctx, 'correct horse');

  await addUnit(page, 'Biology', UNIT);
  await link(page, UNIT).click();
  const original = path.join(documentsDir, 'Transport notes.docx');
  await copyFile(path.join(samples, 'a.docx'), original);
  await page.getByLabel('Add files').setInputFiles([original]);
  await expect(page.getByRole('list', { name: 'Files' }).getByRole('listitem')).toHaveText([/^Transport notes\.docx/]);
  expect(existsSync(path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', 'Unit 3 Enzymes', 'Transport notes.docx'))).toBe(true);

  await searchBox(page, 'inside', 'Search inside files');
  await expect(page.getByRole('searchbox', { name: 'Search inside files' })).toBeFocused();
  await page.keyboard.type('a note on aquaporins');
  const found = page.getByRole('list', { name: 'Files found' }).getByRole('listitem');
  await expect(found).toHaveCount(1);
  await expect(found).toContainText('Transport notes.docx');
  await expect(found.locator('mark')).toHaveText('A note on aquaporins');

  // The lab goes into the unit, which its page and the list of labs then say.
  await openLab(page, ENZYMES);
  await button(page, 'Edit').click();
  await page.getByLabel('Unit', { exact: true }).selectOption({ label: `Biology: ${UNIT}` });
  await button(page, 'Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText(`Biology: ${UNIT}`, { exact: true })).toBeVisible();
  await link(page, 'Labs').click();
  await page.getByLabel('Unit', { exact: true }).selectOption({ label: `Biology: ${UNIT}` });
  await expect(page.getByRole('main').getByRole('listitem').getByRole('heading')).toHaveText([ENZYMES]);
  await link(page, ENZYMES).click();

  // Three weeks ahead, which is further than any other date on Today.
  const date = addDays(today, 21);
  await button(page, 'Plan a run').click();
  await page.getByLabel('Date', { exact: true }).fill(date);
  await button(page, 'Save this run').click();
  await expect(page.getByText(`Planned for ${longDate(date, today)}. Its 7 prep tasks are on Today.`)).toBeVisible();

  await goTo(page, 'Today');
  const prep = region(page, 'Lab prep').getByRole('listitem');
  await expect(prep).toHaveCount(5);
  await expect(region(page, 'All other tasks').getByRole('listitem')).toHaveCount(2);
  await expect(link(page, ENZYMES)).toHaveCount(7);
  await prep.first().getByRole('link', { name: ENZYMES }).click();
  await expect(title(page, ENZYMES)).toBeVisible();

  await expect(button(page, 'Print handout')).toBeDisabled();
  await expect(button(page, 'Save handout as PDF')).toBeDisabled();
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  await expect(invoke(page, 'labs:print', { labId: id, what: 'handout', level: 'full', to: 'printer' })).rejects.toThrow(
    'Finish the steps under Before you print first.',
  );
  expect(await app.evaluate(() => (globalThis as any).__thTest.pdfs.length)).toBe(0);

  await searchBox(page, 'unit 3', `Unit: ${UNIT} (Biology)`);
  await expect(title(page, UNIT)).toBeVisible();
  await searchBox(page, 'temperature', `Open lab: ${ENZYMES}`);
  await expect(title(page, ENZYMES)).toBeVisible();

  await app.evaluate((_, dir) => { (globalThis as any).__thTest.nextFolderPick = dir; }, documentsDir);
  await searchBox(page, 'export', 'Export everything');
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await button(page, 'Choose folder and export').click();
  await expect(button(page, 'Show in Finder')).toBeVisible();
  const folder = readdirSync(documentsDir).find((name) => name.startsWith("Teacher's Helper export"))!;
  expect(readFileSync(path.join(documentsDir, folder, 'labs', `${ENZYMES}.md`), 'utf8')).toContain(`# ${ENZYMES}`);
  expect(readFileSync(path.join(documentsDir, folder, 'tables', 'unit.csv'), 'utf8')).toContain(UNIT);
  expect(problems).toEqual([]);
});

test('a task linked to a unit opens it, and menus mark a unit whose folder is gone', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await addUnit(page, 'Biology', UNIT);
  await goTo(page, 'Today');
  await page.getByLabel('New task').fill('Copy the reading');
  await page.keyboard.press('Enter');
  await button(page, 'Copy the reading').click();
  const choice = page.getByLabel('Unit or lab');
  await choice.selectOption({ label: `Biology: ${UNIT}` });
  await button(page, 'Save').click();
  await link(page, UNIT).click();
  await expect(title(page, UNIT)).toBeVisible();

  await rm(path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', 'Unit 3 Enzymes'), { recursive: true });
  await expect(page.getByText('Its folder cannot be found')).toBeVisible();
  const marked = `Biology: ${UNIT}, folder missing`;
  await goTo(page, 'Today');
  await button(page, 'Copy the reading').click();
  await expect(choice.locator('option:checked')).toHaveText(marked);
  await button(page, 'Cancel').click();
  await openLab(page, ENZYMES);
  await button(page, 'Edit').click();
  await expect(page.getByLabel('Unit', { exact: true }).getByRole('option')).toHaveText(['No unit', marked]);
});
