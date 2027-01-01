import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, setNow, test } from './fixtures';

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const STARTER = 'Start of the week';
const FIRST_ITEM = "Check the week's plans against the school calendar";

const openChecklists = (page: Page) => page.getByRole('link', { name: 'All checklists' }).click();

test('a starter is turned on, ticked, started again next week, and an item made into a task', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-04T09:00'); // a Monday
  await completeFirstRun(ctx, 'correct horse');
  await openChecklists(page);
  const list = region(page, STARTER);
  await expect(list).toContainText('Draft, not yet verified by you.');
  await expect(list).toContainText('Every Monday');
  await list.getByRole('checkbox', { name: 'Repeat automatically' }).click();
  await expect(list).toContainText('Started Monday, January 4, 2027');

  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: `${STARTER} 0 of 5` })).toBeVisible();
  await openChecklists(page);
  await list.getByRole('checkbox', { name: FIRST_ITEM }).click();
  await expect(list).toContainText('1 of 5 done');
  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: `${STARTER} 1 of 5` })).toBeVisible();
  await openChecklists(page);
  await expect(list.getByRole('checkbox', { name: FIRST_ITEM })).toBeChecked();

  await setNow(app, '2027-01-11T09:00');
  await expect(list).toContainText('Started Monday, January 11, 2027');
  await expect(list.getByRole('checkbox', { name: FIRST_ITEM })).not.toBeChecked();
  await list.getByText('Earlier', { exact: true }).click();
  await expect(list.getByRole('group')).toContainText('January 4');
  await expect(list.getByRole('group')).toContainText('1 of 5 done');

  await list.getByRole('button', { name: `Make a task: ${FIRST_ITEM}` }).click();
  await expect(list.getByLabel('Due date (optional)')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list.getByRole('status')).toHaveText('Added to your tasks.');
  await expect(list.getByRole('button', { name: `Make a task: ${FIRST_ITEM}` })).toBeFocused();
  await expect(list.getByRole('checkbox', { name: FIRST_ITEM })).not.toBeChecked();
  const tasks = await page.evaluate(async () => (await (window as any).th.invoke('today:get')).later);
  expect(tasks).toMatchObject([{ title: FIRST_ITEM, source: 'checklist', dueDate: null }]);
});

test('her own checklist is written, changed and deleted', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await openChecklists(page);
  const newButton = page.getByRole('button', { name: 'New checklist' });
  await newButton.click();
  await expect(page.getByLabel('Title')).toBeFocused();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toHaveText('Give the checklist a title.');
  await page.getByLabel('Title').fill('Field trip');
  await page.getByLabel('Repeats').selectOption({ label: 'Only when you start it' });
  await page.getByLabel('Items, one on each line').fill('Book the bus\nCollect forms\n');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(newButton).toBeFocused();

  const list = region(page, 'Field trip');
  await expect(list).not.toContainText('Draft');
  await expect(list.getByRole('checkbox')).toHaveCount(0); // no switch, and nothing started yet
  await list.getByRole('button', { name: 'Start now' }).click();
  await expect(list.getByRole('checkbox')).toHaveCount(2);

  await list.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Title').fill('Museum trip');
  await page.keyboard.press('Enter');
  const renamed = region(page, 'Museum trip');
  await expect(renamed.getByRole('button', { name: 'Edit' })).toBeFocused();
  await expect(renamed).toContainText('Field trip'); // the one in use keeps its name

  await renamed.getByRole('button', { name: 'Delete' }).click();
  await expect(renamed.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(renamed.getByRole('button', { name: 'Delete' })).toBeFocused();
  await renamed.getByRole('button', { name: 'Delete' }).click();
  await renamed.getByRole('button', { name: 'Delete checklist' }).click();
  await expect(renamed).toHaveCount(0);
  await expect(newButton).toBeFocused();
});

test('school dates are typed in Settings, and what waited for them starts', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-04T09:00');
  await completeFirstRun(ctx, 'correct horse');
  await openChecklists(page);
  await page.getByRole('button', { name: 'New checklist' }).click();
  await page.getByLabel('Title').fill('Pack up the year');
  await page.getByLabel('Repeats').selectOption({ label: 'Two weeks before the last day of school' });
  await page.getByLabel('Items, one on each line').fill('Return the books');
  await page.getByRole('button', { name: 'Save' }).click();
  const list = region(page, 'Pack up the year');
  await list.getByRole('checkbox', { name: 'Repeat automatically' }).click();
  await expect(list).toContainText('needs your school dates');
  await list.getByRole('link', { name: 'Settings' }).click();

  const panel = region(page, 'School dates');
  await panel.getByLabel('First day of school').fill('2026-08-17');
  await panel.getByLabel('Last day of school').fill('2026-08-01');
  await panel.getByRole('button', { name: 'Save school dates' }).click();
  await expect(panel.getByRole('alert')).toHaveText('The last day of school cannot be before the first day.');
  await panel.getByLabel('Last day of school').fill('2027-01-18');
  await panel.getByRole('button', { name: 'Add a grading period' }).click();
  await expect(panel.getByLabel('Grading period 1 starts')).toBeFocused();
  await panel.getByLabel('Grading period 1 starts').fill('2027-01-25');
  await panel.getByRole('button', { name: 'Save school dates' }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved.');

  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: 'Pack up the year 0 of 1' })).toBeVisible();
  await goTo(page, 'Settings');
  await expect(panel.getByLabel('Last day of school')).toHaveValue('2027-01-18');
  await expect(panel.getByLabel('Grading period 1 starts')).toHaveValue('2027-01-25');
  await panel.getByRole('button', { name: 'Remove grading period 1' }).click();
  await expect(panel.getByRole('button', { name: 'Add a grading period' })).toBeFocused();
});
