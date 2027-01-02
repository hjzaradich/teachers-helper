import type { Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, loadPractice, test, unlock } from './fixtures';

const PRIVATE_LINE = 'Only you see this. Class view never shows it.';
const PRACTICE_LINE = 'Practice class: these students are made up.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pairs = (page: Page) => page.getByRole('list', { name: 'Kept apart' }).getByRole('listitem');
const role = (page: Page, n: number) => page.getByRole('textbox', { name: `Role ${n}`, exact: true });
const chooser = (page: Page) => page.getByRole('dialog', { name: 'Class view' });
const inClassView = (page: Page, id: string) => expect(page).toHaveURL(new RegExp(`#/class-view/${id}$`));

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);

async function makeClass(page: Page, name: string, students: string[]): Promise<string> {
  const entries = students.map((each) => ({ name: each, sortName: each }));
  return (await invoke(page, 'classes:create', { name, students: entries, schoolOk: true })).id;
}

async function openSettings(page: Page, className: string) {
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: className, exact: true }).click();
  await page.getByRole('link', { name: 'Group settings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Group settings' })).toBeVisible();
}

async function keepApart(page: Page, first: string, second: string) {
  await page.getByLabel('Student', { exact: true }).selectOption({ label: first });
  await page.getByLabel('Apart from').selectOption({ label: second });
  await button(page, 'Keep apart').click();
}

test('pairs are kept at once, also one with a student who left', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const id = await makeClass(page, 'Period 1', ['Ana Ruiz', 'Bo Lind', 'Cy Zhou']);
  await openSettings(page, 'Period 1');
  await expect(page.getByText(PRIVATE_LINE)).toBeVisible();
  await expect(page.getByText(PRACTICE_LINE)).toHaveCount(0);

  await button(page, 'Keep apart').click();
  await expect(page.getByRole('alert')).toHaveText('Choose two students.');
  await keepApart(page, 'Ana Ruiz', 'Ana Ruiz');
  await expect(page.getByRole('alert')).toHaveText('Choose two different students.');
  await keepApart(page, 'Ana Ruiz', 'Bo Lind');
  await expect(pairs(page)).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await keepApart(page, 'Bo Lind', 'Ana Ruiz');
  await expect(page.getByRole('alert')).toHaveText('These two are already kept apart.');

  await button(page, 'Lock').click();
  await unlock(page, 'correct horse');
  const bo = (await invoke(page, 'classes:get', { id })).students.find((s: any) => s.name === 'Bo Lind').id;
  await invoke(page, 'classes:removeStudent', { id, studentId: bo });
  await openSettings(page, 'Period 1');
  await expect(pairs(page)).toContainText('Bo Lind left this class. The pair counts again if they are added back.');
  await expect(page.getByLabel('Apart from').getByRole('option')).toHaveText(['Choose a student', 'Ana Ruiz', 'Cy Zhou']);
  await keepApart(page, 'Cy Zhou', 'Ana Ruiz');
  await expect(pairs(page)).toHaveCount(2);
  expect((await invoke(page, 'classView:getPrivate', { classId: id })).keepApart).toHaveLength(2);

  await pairs(page).filter({ hasText: 'Bo Lind' }).getByRole('button').click();
  await expect(pairs(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Keep apart' })).toBeFocused();
  expect((await invoke(page, 'classView:getPrivate', { classId: id })).keepApart).toHaveLength(1);

  // What is not saved does not look saved.
  await failWith(app, 'classView:setPrivate', 'Something went wrong. Try again.');
  await pairs(page).getByRole('button').click();
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(pairs(page)).toHaveCount(1);
});

test('roles save as they are typed, up to eight, for every class', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const one = await makeClass(page, 'Period 1', ['Ana Ruiz', 'Bo Lind']);
  await makeClass(page, 'Period 2', []);
  const roles = async () => (await invoke(page, 'classView:getPrivate', { classId: one })).roles;
  await openSettings(page, 'Period 1');
  for (const [i, name] of ['Materials', 'Recorder', 'Timekeeper', 'Reporter'].entries()) {
    await expect(role(page, i + 1)).toHaveValue(name);
  }

  // Typed, and the next button pressed at once: both count.
  await role(page, 1).fill('Equipment');
  await keepApart(page, 'Ana Ruiz', 'Bo Lind');
  await expect(pairs(page)).toHaveCount(1);
  await expect.poll(roles).toEqual(['Equipment', 'Recorder', 'Timekeeper', 'Reporter']);
  expect((await invoke(page, 'classView:getPrivate', { classId: one })).keepApart).toHaveLength(1);

  await button(page, 'Add role').click();
  await expect(role(page, 5)).toBeFocused();
  await page.keyboard.type('reporter');
  await expect(page.getByRole('alert')).toHaveText('You already have a role with that name. Type another name.');
  await role(page, 5).fill('');
  await role(page, 5).blur();
  await expect(page.getByRole('alert')).toHaveText('Type a name for the role, or remove it.');
  // A field that is removed says nothing more, and takes nothing with it.
  await button(page, 'Remove role 5').click();
  await expect(role(page, 5)).toHaveCount(0);
  await expect(page.getByText('What you typed last was not saved')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  for (let n = 5; n <= 8; n++) {
    await button(page, 'Add role').click();
    await role(page, n).fill(`Role number ${n}`);
  }
  await button(page, 'Add role').click();
  await expect(page.getByRole('alert')).toHaveText('There can be up to eight roles. Remove one first.');
  await button(page, 'Remove role 2').click();
  await expect(role(page, 8)).toHaveCount(0);

  await openSettings(page, 'Period 2');
  await expect(page.getByText('A pair needs two students. Add students to the class first.')).toBeVisible();
  await expect(role(page, 7)).toHaveValue('Role number 8');
  expect(await roles()).toEqual([
    'Equipment', 'Timekeeper', 'Reporter', 'Role number 5', 'Role number 6', 'Role number 7', 'Role number 8',
  ]);
  // Away at once: what was typed is saved as the field goes.
  await role(page, 1).fill('Supplies');
  await page.evaluate(() => void (location.hash = '/today'));
  await expect.poll(async () => (await roles())[0]).toBe('Supplies');
});

test('class view is entered from the sidebar, and asks which class only where it must', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const classView = button(page, 'Class view');

  await classView.click();
  await expect(chooser(page)).toContainText('Class view needs a class.');
  await chooser(page).getByRole('button', { name: 'Go to Classes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();

  const one = await makeClass(page, 'Period 1', ['Ana Ruiz']);
  await classView.click();
  await inClassView(page, one);

  const two = await makeClass(page, 'Period 2', []);
  await page.evaluate(() => void (location.hash = '/today'));
  await classView.click();
  await expect(chooser(page).getByRole('listitem')).toHaveText(['Period 1', 'Period 2']);
  await expect(chooser(page).getByText(PRACTICE_LINE)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(chooser(page)).toHaveCount(0);
  await expect(classView).toBeFocused();
  await page.keyboard.press('Enter');
  await chooser(page).getByRole('button', { name: 'Period 1', exact: true }).click();
  await inClassView(page, one);

  // On a page of a class that is there, it is that one.
  for (const path of ['', '/groups', '/seating', '/conference']) {
    await page.evaluate((to) => void (location.hash = to), `/classes/${two}${path}`);
    await classView.click();
    await inClassView(page, two);
  }
  await page.evaluate(() => void (location.hash = '/classes/notes'));
  await classView.click();
  await loadPractice(page);
  await expect(chooser(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await classView.click();
  await expect(chooser(page).getByText(PRACTICE_LINE)).toBeVisible();
  await expect(chooser(page).getByRole('listitem')).toHaveCount(7);
  await chooser(page).getByRole('button', { name: 'Cancel' }).click();

  await openSettings(page, 'Period 3 Biology');
  await expect(page.getByText(PRACTICE_LINE)).toBeVisible();
  await expect(pairs(page)).not.toHaveCount(0);
});
