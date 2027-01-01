import type { Page } from '@playwright/test';
import { addDays, localDate } from '../src/shared/dates';
import { longDate, ROUNDED_NOTE } from '../src/shared/labs/words';
import { completeFirstRun, expect, failWith, goTo, test } from './fixtures';

const ENZYMES = 'Enzymes and temperature';
const today = localDate(new Date());
const inDays = (days: number) => addDays(today, days);
const written = (date: string) => longDate(date, today);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const amounts = (page: Page) => page.getByRole('table', { name: 'Materials for all sections, with the spare' });
const equipment = (page: Page) => page.getByRole('table', { name: 'Equipment, used again by each section' });
const row = (page: Page, name: string) => amounts(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
const runs = (page: Page) => page.getByRole('list', { name: 'Planned runs' }).getByRole('listitem');
const notice = (page: Page) => page.getByRole('region', { name: 'Planned runs' }).getByRole('status').first(); // each run has one too
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const prepDates = async (page: Page): Promise<string[]> =>
  (await invoke(page, 'tasks:list')).filter((task: any) => task.source === 'lab-prep').map((task: any) => task.dueDate).sort();

const openEnzymes = async (page: Page) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await page.getByRole('link', { name: ENZYMES, exact: true }).click();
  await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
};
const plan = async (page: Page, date: string) => {
  await button(page, 'Plan a run').click();
  await page.getByLabel('Date').fill(date);
  await button(page, 'Save this run').click();
};

test('she plans the enzyme lab, sees the amounts as she types, and gets dated prep tasks', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  await openEnzymes(page);
  await expect(page.getByText('Draft, not yet verified by you.')).toBeVisible(); // which does not stop her
  await expect(page.getByText('Nothing planned yet.')).toBeVisible();

  await button(page, 'Plan a run').press('Enter');
  await expect(page.getByLabel('Date')).toBeFocused();
  await expect(page.getByLabel('Spare, in percent')).toHaveValue('10');
  await page.getByLabel('Class sections').fill('5');
  await page.getByLabel('Groups in each section').fill('8');
  await expect(row(page, 'Hydrogen peroxide, 3%')).toContainText('1.32 L');
  await expect(page.getByText(ROUNDED_NOTE)).toBeVisible();
  await expect(row(page, 'Hydrogen peroxide, 3%')).toContainText('Read its Safety Data Sheet.');
  await expect(row(page, 'Hydrogen peroxide, 3%')).toContainText('Do not buy hair developer');
  await expect(row(page, 'Masking tape for labels')).toContainText('2');
  await expect(equipment(page).getByRole('row', { name: /^Hot plate 1 / })).toBeVisible();
  await page.getByLabel('Groups in each section').fill('9');
  await expect(row(page, 'Hydrogen peroxide, 3%')).toContainText('1.49 L');
  await expect(equipment(page).getByRole('row', { name: /^Hot plate 2 / })).toBeVisible();
  await page.getByLabel('Spare, in percent').fill('0');
  await expect(row(page, 'Hydrogen peroxide, 3%')).toContainText('1.35 L');
  expect(await prepDates(page)).toEqual([]);

  await page.getByLabel('Date').fill(inDays(7));
  await page.getByLabel('Date').press('Enter');
  await expect(notice(page)).toHaveText(`Planned for ${written(inDays(7))}. Its 7 prep tasks are on Today.`);
  await expect(page.getByRole('heading', { name: 'Planned runs' })).toBeFocused();
  await expect(runs(page)).toHaveCount(1);
  await expect(runs(page)).toContainText(written(inDays(7)));
  await expect(runs(page)).toContainText('5 sections · 9 groups in each · 0% spare');
  expect(await prepDates(page)).toEqual([0, 0, 5, 6, 7, 7, 7].map(inDays));

  await expect(amounts(page)).toHaveCount(0);
  await button(page, `Amounts for ${written(inDays(7))}`).press('Enter');
  await expect(row(page, 'Hydrogen peroxide, 3%')).toContainText('1.35 L');
  await button(page, `Amounts for ${written(inDays(7))}`).press('Enter');
  await expect(amounts(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('she moves a run, then deletes it after being asked, and its tasks follow', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openEnzymes(page);
  await button(page, 'Plan a run').click();
  await page.getByLabel('Groups in each section').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Groups in each section')).toHaveCount(0);
  await expect(button(page, 'Plan a run')).toBeFocused();
  await plan(page, inDays(10));
  await plan(page, inDays(30));
  await expect(runs(page)).toHaveCount(2);

  const move = button(page, `Move the run on ${written(inDays(10))}`);
  await move.press('Enter');
  await expect(page.getByLabel('New date')).toBeFocused();
  await expect(page.getByLabel('New date')).toHaveValue(inDays(10));
  await page.keyboard.press('Escape');
  await expect(move).toBeFocused();
  await move.press('Enter');
  await page.getByLabel('New date').fill(inDays(40));
  await button(page, 'Save new date').click();
  await expect(notice(page)).toHaveText(`Moved to ${written(inDays(40))}. Prep tasks that are not done moved with it.`);
  await expect(page.getByRole('heading', { name: 'Planned runs' })).toBeFocused();
  await expect(runs(page).first()).toContainText(written(inDays(30)));
  await expect(runs(page).last()).toContainText(written(inDays(40)));
  expect(await prepDates(page)).toEqual([23, 23, 28, 29, 30, 30, 30, 33, 33, 38, 39, 40, 40, 40].map(inDays));

  const remove = button(page, `Delete the run on ${written(inDays(40))}`);
  await remove.press('Enter');
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText(`Delete the run on ${written(inDays(40))}? Its prep tasks go too`);
  await button(page, 'Keep it').press('Enter');
  await expect(remove).toBeFocused();
  await expect(runs(page)).toHaveCount(2);
  await remove.press('Enter');
  await button(page, 'Delete run').click();
  await expect(runs(page)).toHaveCount(1);
  await expect(notice(page)).toHaveText(`The run on ${written(inDays(40))} and its prep tasks are deleted.`);
  await expect(page.getByRole('heading', { name: 'Planned runs' })).toBeFocused();
  expect(await prepDates(page)).toEqual([23, 23, 28, 29, 30, 30, 30].map(inDays));
});

test('planning late says how many prep tasks were put on today for that', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openEnzymes(page);
  await plan(page, inDays(3));
  await expect(notice(page)).toHaveText(
    `Planned for ${written(inDays(3))}. Its 7 prep tasks are on Today. 2 of them are due today, because their day has passed.`,
  );
  expect(await prepDates(page)).toEqual([0, 0, 1, 2, 3, 3, 3].map(inDays));
});

test('after prep steps change, she is told that planned runs keep their tasks', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const stays = page.getByText('Planned runs keep the prep tasks they have. To get the new ones, delete the run and plan it again.');
  const step = page.getByRole('group', { name: 'Prep step 1', exact: true });
  await openEnzymes(page);
  await button(page, 'Edit').click();
  await step.getByLabel('Days before the lab').fill('8');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(stays).toHaveCount(0); // nothing is planned

  await plan(page, inDays(10));
  await expect(runs(page)).toHaveCount(1);
  await button(page, 'Edit').click();
  await page.getByLabel('Topic').fill('Something else');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(stays).toHaveCount(0);

  for (const [label, text] of [['What to do', 'Order the yeast'], ['Days before the lab', '9']] as const) {
    const before = await prepDates(page);
    await button(page, 'Edit').click();
    await step.getByLabel(label).fill(text);
    await button(page, 'Save').click();
    await expect(stays).toBeVisible();
    await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toHaveAccessibleDescription(/Planned runs keep the prep tasks/);
    expect(await prepDates(page)).toEqual(before);
  }
});

test('two runs on one day can be told apart before one is deleted', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openEnzymes(page);
  const day = written(inDays(7));
  await plan(page, inDays(7));
  await expect(button(page, `Delete the run on ${day}`)).toBeVisible();
  await button(page, 'Plan a run').click();
  await page.getByLabel('Class sections').fill('3');
  await page.getByLabel('Date').fill(inDays(7));
  await button(page, 'Save this run').click();
  await expect(runs(page)).toHaveCount(2);

  const larger = `${day} (3 sections, 8 groups in each)`;
  for (const name of ['Amounts for', 'Move the run on', 'Delete the run on']) {
    await expect(button(page, `${name} ${larger}`)).toBeVisible();
    await expect(button(page, `${name} ${day} (1 section, 8 groups in each)`)).toBeVisible();
  }
  await button(page, `Delete the run on ${larger}`).click();
  await expect(page.getByRole('alertdialog')).toContainText(`Delete the run on ${larger}?`);
  await button(page, 'Delete run').click();
  await expect(notice(page)).toHaveText(`The run on ${larger} and its prep tasks are deleted.`);
  await expect(button(page, `Delete the run on ${day}`)).toBeVisible();
  await expect(runs(page)).toContainText('1 section ·');
});

test('what does not fit is said beside the field, and nothing is planned', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  await openEnzymes(page);
  await button(page, 'Plan a run').click();
  await page.getByLabel('Groups in each section').fill('31');
  await expect(amounts(page)).toHaveCount(0);
  await expect(page.getByText('“Groups in each section” cannot be more than 30.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0); // not while she types
  await page.getByLabel('Date').fill(inDays(1));
  await button(page, 'Save this run').click();
  await expect(page.getByRole('alert')).toHaveText('Not saved yet. “Groups in each section” cannot be more than 30.');
  await expect(page.getByLabel('Groups in each section')).toBeFocused();
  await page.getByLabel('Groups in each section').fill('8');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(amounts(page)).toBeVisible();

  await page.getByLabel('Date').fill('');
  await button(page, 'Save this run').click();
  await expect(page.getByRole('alert')).toHaveText('Not saved yet. “Date” needs to be a full date.');
  await expect(page.getByLabel('Date')).toBeFocused();
  await page.getByLabel('Date').fill(inDays(-1));
  await button(page, 'Save this run').click();
  await expect(page.getByRole('alert')).toHaveText('That day has passed. Choose today or a later day.');

  await button(page, 'Cancel').click();
  await expect(button(page, 'Plan a run')).toBeFocused();
  await expect(page.getByText('Nothing planned yet.')).toBeVisible();
  expect(await prepDates(page)).toEqual([]);

  await plan(page, inDays(3));
  await button(page, `Delete the run on ${written(inDays(3))}`).click();
  await failWith(app, 'labs:deleteRun', 'That did not work.');
  await button(page, 'Delete run').click();
  await expect(page.getByRole('alert')).toHaveText('That did not work.');
  await expect(runs(page)).toHaveCount(1);
});
