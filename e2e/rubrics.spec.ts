import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, setNow, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const DRAFT = 'Draft, not yet verified by you.';
const LAB = 'Lab report';
const MODEL = 'Scientific model or diagram';
const WORDING_ONLY = 'Scores exist, so only the wording can change.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const title = (page: Page) => page.getByLabel('Title', { exact: true });
const row = (page: Page, name: string) => page.getByRole('listitem', { name, exact: true });
const criterion = (page: Page, n: number) => page.getByRole('group', { name: `Criterion ${n}`, exact: true });
const level = (page: Page, n: number, of: number) => criterion(page, n).getByRole('group', { name: `Level ${of}`, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);

const openRubrics = async (page: Page) => {
  await goTo(page, 'Grading');
  await page.getByRole('navigation', { name: 'Grading' }).getByRole('link', { name: 'Rubrics' }).click();
  await expect(page.getByRole('link', { name: 'Rubrics' })).toHaveAttribute('aria-current', 'page');
};
const watchLog = (page: Page) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'log') problems.push(message.text());
  });
  return problems;
};

test('a starter is changed, left half-way through a lock, gone on with and saved', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const problems = watchLog(page);
  await openRubrics(page);
  await expect(row(page, LAB).getByText(DRAFT)).toBeVisible();

  await row(page, LAB).getByRole('link', { name: LAB }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit rubric' })).toBeVisible();
  await expect(title(page)).toBeFocused();
  await setNow(app, '2027-01-08T15:00');
  await title(page).fill('Lab write-up');
  await level(page, 1, 1).getByLabel('Points').fill('5');
  await level(page, 1, 1).getByLabel('Description').fill('Asks a question of their own.');
  await criterion(page, 1).getByLabel('Weight').fill('1.');
  await expect.poll(async () => (await invoke(page, 'rubrics:list')).length).toBe(4);
  const { id } = (await invoke(page, 'rubrics:list')).find((rubric: any) => rubric.title === LAB);
  await expect.poll(async () => (await invoke(page, 'rubrics:getEdit', { id }))?.draft.criteria[0].weight).toBe('1.');

  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openRubrics(page);
  await expect(row(page, LAB).getByText(/Changes not saved yet, from Friday, January 8/)).toBeVisible();
  await row(page, LAB).getByRole('link', { name: `Go on with your changes to ${LAB}` }).click();
  await expect(page.getByRole('region', { name: 'Not saved yet' })).toBeVisible();
  await expect(title(page)).toHaveValue('Lab write-up');
  await expect(level(page, 1, 1).getByLabel('Points')).toHaveValue('5');
  await expect(criterion(page, 1).getByLabel('Weight')).toHaveValue('1.');

  // Two levels with the same points are refused, and the field is shown.
  await level(page, 1, 2).getByLabel('Points').fill('5');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('Two levels of criterion 1 have the same points. Change one of them.');
  await expect(level(page, 1, 2).getByLabel('Points')).toBeFocused();
  await level(page, 1, 2).getByLabel('Points').fill('3');
  await button(page, 'Save').click();

  await expect(row(page, 'Lab write-up')).toBeVisible();
  await expect(row(page, 'Lab write-up').getByText(DRAFT)).toHaveCount(0);
  await expect(page.getByText('not saved yet', { exact: false })).toHaveCount(0);
  expect(await invoke(page, 'rubrics:getEdit', { id })).toBeNull();
  expect(problems).toEqual([]);
});

test('a starter is accepted, another copied and deleted, and a new one written', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const problems = watchLog(page);
  await openRubrics(page);

  // Looking and saving nothing leaves the mark.
  await row(page, LAB).getByRole('link', { name: LAB }).click();
  await button(page, 'Save').click();
  await expect(row(page, LAB).getByText(DRAFT)).toBeVisible();
  await button(page, `This suits my class: ${LAB}`).click();
  await expect(row(page, LAB).getByText(DRAFT)).toHaveCount(0);

  await button(page, `Duplicate ${MODEL}`).click();
  const copy = `${MODEL} (copy)`;
  await expect(row(page, copy)).toBeVisible();
  await expect(row(page, copy).getByRole('link')).toBeFocused();
  await expect(row(page, copy).getByText(DRAFT)).toHaveCount(0);

  await button(page, `Delete ${MODEL}`).click();
  await button(page, 'Delete rubric').click();
  await expect(row(page, MODEL)).toHaveCount(0);
  await expect(row(page, copy)).toBeVisible();

  await button(page, 'New rubric').click();
  await title(page).fill('Exit ticket');
  await criterion(page, 1).getByLabel('Name').fill('Answer');
  await button(page, 'Add criterion').click();
  await expect(criterion(page, 2).getByLabel('Name')).toBeFocused();
  await button(page, 'Remove criterion 2').click();
  await expect(button(page, 'Add criterion')).toBeFocused();
  await button(page, 'Remove level 4 of criterion 1').click();
  await button(page, 'Add level to criterion 1').click();
  await expect(level(page, 1, 4).getByLabel('Points')).toBeFocused();
  await level(page, 1, 4).getByLabel('Points').fill('0');

  // Leaving asks first, and Escape stays.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await button(page, 'Save').click();
  await expect(row(page, 'Exit ticket')).toBeVisible();
  expect(await invoke(page, 'rubrics:getEdit', { id: null })).toBeNull();

  // A new one that is kept can be discarded.
  await button(page, 'New rubric').click();
  await title(page).fill('Half');
  await expect.poll(async () => (await invoke(page, 'rubrics:getEdit', { id: null }))?.draft.title).toBe('Half');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openRubrics(page);
  // Duplicate saves a new rubric too, and must leave the one she is writing alone.
  await button(page, 'Duplicate Exit ticket').click();
  await expect(row(page, 'Exit ticket (copy)')).toBeVisible();
  await button(page, 'Go on with it').click();
  await button(page, 'Discard these changes').click();
  await button(page, 'Discard changes').click();
  await expect(title(page)).toHaveValue('');
  await button(page, 'Cancel').click();
  await expect(page.getByRole('button', { name: 'Go on with it' })).toHaveCount(0);
  expect(problems).toEqual([]);
});

// No screen leads to an assignment's rubric yet, so the answer that names one is made up here.
// That the main process refuses more than wording is tested in rubrics.test.ts.
test('with scores, the screen lets only the wording of an assignment’s rubric change', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const problems = watchLog(page);
  const levels = [4, 1].map((points) => ({ id: `l${points}`, points, description: '' }));
  const rubric = { id: 'copy', title: 'Poster', draft: false, criteria: [{ id: 'c1', name: 'Claim', weight: 2, levels }] };
  await app.evaluate(({ ipcMain }, answers) => {
    for (const [channel, value] of Object.entries(answers)) {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, () => ({ ok: true, value }));
    }
  }, {
    'rubrics:list': [rubric],
    'rubrics:get': { rubric, assignment: { id: 'a1', title: 'Osmosis poster' }, wordingOnly: true },
  });
  await openRubrics(page);
  await row(page, 'Poster').getByRole('link', { name: 'Poster' }).click();

  await expect(page.getByText('This is the copy for the assignment “Osmosis poster”.', { exact: false })).toBeVisible();
  await expect(page.getByText(WORDING_ONLY)).toBeVisible();
  await expect(criterion(page, 1).getByLabel('Weight')).not.toBeEditable();
  await expect(level(page, 1, 1).getByLabel('Points')).not.toBeEditable();
  await expect(level(page, 1, 1).getByLabel('Description')).toBeEditable();
  await expect(criterion(page, 1).getByLabel('Name')).toBeEditable();
  await expect(page.getByRole('button', { name: /^(Add|Remove) / })).toHaveCount(0);
  await expect(page.locator('.back').getByRole('link', { name: 'Assignments' })).toBeVisible();
  expect(problems).toEqual([]);
});
