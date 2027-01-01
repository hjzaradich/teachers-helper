import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, setNow, test, unlock } from './fixtures';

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
  await expect(list).toContainText('Starts again on Monday, January 11, 2027.');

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
  await expect(page.getByRole('alertdialog')).toContainText('Delete “Museum trip”?');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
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
  await panel.getByRole('button', { name: 'Add grading period' }).click();
  await expect(panel.getByLabel('Grading period 1 starts')).toBeFocused();
  await panel.getByLabel('Grading period 1 starts').fill('2027-01-25');
  await panel.getByRole('button', { name: 'Save school dates' }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved.');

  await goTo(page, 'Today');
  await expect(page.getByRole('link', { name: 'Pack up the year 0 of 1' })).toBeVisible();
  await openChecklists(page);
  await expect(list).toContainText('To start again by itself, this needs your next school dates.');
  await goTo(page, 'Settings');
  await expect(panel.getByLabel('Last day of school')).toHaveValue('2027-01-18');
  await expect(panel.getByLabel('Grading period 1 starts')).toHaveValue('2027-01-25');
  await panel.getByRole('button', { name: 'Remove grading period 1' }).click();
  await expect(panel.getByRole('button', { name: 'Add grading period' })).toBeFocused();
});

test('Start now asks once when the checklist in use has ticks', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await openChecklists(page);
  const list = region(page, STARTER);
  const start = list.getByRole('button', { name: 'Start now' });
  const box = list.getByRole('checkbox', { name: FIRST_ITEM });
  const question = page.getByRole('alertdialog');
  await start.click();
  await expect(box).toBeVisible();
  await start.click(); // nothing is ticked, so nothing is asked
  await expect(list.getByText('Earlier', { exact: true })).toBeVisible();
  await expect(question).toHaveCount(0);

  await box.click();
  await expect(list).toContainText('1 of 5 done');
  await start.click();
  await expect(question).toContainText('1 of 5 done');
  await expect(question.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(start).toBeFocused();
  await expect(box).toBeChecked();
  await start.click();
  await question.getByRole('button', { name: 'Start a new one' }).click();
  await expect(question).toHaveCount(0);
  await expect(box).not.toBeChecked();
  await expect(start).toBeFocused();
});

test('leaving with a checklist or school dates not saved asks first', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await openChecklists(page);
  const question = page.getByRole('alertdialog', { name: 'You have changes that are not saved.' });
  const keep = question.getByRole('button', { name: 'Keep editing' });
  const heading = (name: string) => page.getByRole('heading', { name, level: 1, exact: true });
  const back = page.getByRole('link', { name: 'Back to Today' });

  // Open and untouched, and changed and put back, there is nothing to lose.
  await page.getByRole('button', { name: 'New checklist' }).click();
  await page.getByLabel('Title').fill('Trip');
  await page.getByLabel('Title').fill('');
  await back.click();
  await expect(heading('Today')).toBeVisible();

  // A new one and a changed one at once are one question.
  await openChecklists(page);
  await page.getByRole('button', { name: 'New checklist' }).click();
  const fresh = page.getByRole('form', { name: 'New checklist' });
  await fresh.getByLabel('Title').fill('Trip');
  const list = region(page, STARTER);
  await list.getByRole('button', { name: 'Edit' }).click();
  await list.getByLabel('Items, one on each line').fill('Only this');
  await back.click();
  await expect(question).toHaveCount(1);
  await expect(keep).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(list.getByLabel('Items, one on each line')).toBeFocused();
  await expect(list.getByLabel('Items, one on each line')).toHaveValue('Only this');
  // Asking to delete it does not lose what is typed either.
  await list.getByRole('button', { name: 'Delete', exact: true }).click();
  await list.getByRole('button', { name: 'Keep it' }).click();
  await expect(list.getByLabel('Items, one on each line')).toHaveValue('Only this');
  await list.getByRole('button', { name: 'Cancel' }).click();
  await goTo(page, 'Settings');
  await expect(question).toBeVisible(); // the new one is still there
  await question.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(heading('Settings')).toBeVisible();

  const panel = region(page, 'School dates');
  const firstDay = panel.getByLabel('First day of school');
  await panel.getByRole('button', { name: 'Add grading period' }).click(); // an empty one is nothing yet
  await goTo(page, 'Today');
  await expect(heading('Today')).toBeVisible();
  await goTo(page, 'Settings');
  await firstDay.fill('2026-08-17');
  await goTo(page, 'Settings'); // the same screen
  await expect(question).toHaveCount(0);
  await firstDay.focus();
  await goTo(page, 'Today');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(firstDay).toBeFocused();
  await expect(firstDay).toHaveValue('2026-08-17');
  await panel.getByRole('button', { name: 'Save school dates' }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved.');
  await goTo(page, 'Today');
  await expect(heading('Today')).toBeVisible();

  // A lock never waits for an answer.
  await goTo(page, 'Settings');
  await firstDay.fill('2026-08-18');
  await goTo(page, 'Today');
  await expect(question).toBeVisible();
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  // Settings has a passcode field of its own, so wait until it is gone.
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  await unlock(page, 'correct horse');
  await expect(question).toHaveCount(0);
  await goTo(page, 'Settings');
  await expect(firstDay).toHaveValue('2026-08-17');
});

test('the search box opens the checklists, and each one', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  // Equal titles are allowed, and the search box would take equal labels for one.
  for (const item of ['Permission slips', 'First aid kit']) {
    await page.evaluate(
      (i) => (window as any).th.invoke('checklists:saveTemplate', { id: null, title: 'Field trip', repeat: { kind: 'manual' }, items: [i] }),
      item,
    );
  }
  const search = async (text: string) => {
    await page.keyboard.press('ControlOrMeta+K');
    await page.keyboard.type(text);
  };
  await search('checklists');
  await page.getByRole('option', { name: 'Checklists', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checklists', level: 1 })).toBeVisible();

  await goTo(page, 'Today');
  await search('field trip');
  await expect(page.getByRole('option')).toHaveText(['Checklist: Field trip', 'Checklist: Field trip (2)']);
  await page.getByRole('option').nth(1).click();
  const trips = page.getByRole('heading', { name: 'Field trip', level: 2 });
  await expect(trips.nth(1)).toBeFocused();
  await expect(trips.nth(1)).toBeInViewport();

  // Also with the screen open already.
  await search('start of the week');
  await page.getByRole('option', { name: `Checklist: ${STARTER}`, exact: true }).click();
  const starter = page.getByRole('heading', { name: STARTER, level: 2 });
  await expect(starter).toBeFocused();

  // Coming back to the screen later does not ask for the checklist again.
  await goTo(page, 'Today');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(starter).toBeVisible();
  await expect(starter).not.toBeFocused();
});
