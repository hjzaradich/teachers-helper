import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, loadPractice, test, unlock } from './fixtures';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);

const DONE = 'All student data is deleted.';
const form = (page: Page) => page.getByRole('form', { name: 'Delete all student data' });
const passcode = (page: Page) => page.getByLabel('Your passcode');
const confirm = (page: Page) => button(page, 'Delete all student data for good');
const students = (page: Page): Promise<unknown[]> => invoke(page, 'students:list');

/** The practice class, a class of her own with a made-up student, and Settings open. */
async function withStudents(page: Page) {
  await loadPractice(page);
  await invoke(page, 'classes:create', {
    name: 'Period 1',
    students: [{ name: 'Zebulon Quist', sortName: 'Quist, Zebulon' }],
    schoolOk: true,
  });
  await goTo(page, 'Settings');
}

test('all student data goes only with the passcode, and the screen says when it is done', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await withStudents(page);
  const before = (await students(page)).length;

  await button(page, 'Delete all student data').click();
  await expect(passcode(page)).toBeFocused();
  await expect(form(page)).toContainText('These stay: your classes, without students');
  await expect(form(page)).toContainText('Backups made before today still hold this data.');
  await expect(page.getByLabel('Delete those backups too')).not.toBeChecked();
  await expect(confirm(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(form(page)).toHaveCount(0);
  await expect(button(page, 'Delete all student data')).toBeFocused();

  await button(page, 'Delete all student data').click();
  await passcode(page).fill('wrong horse');
  await confirm(page).click();
  await expect(form(page)).toContainText('That passcode is not right, so nothing was deleted.');
  expect(await students(page)).toHaveLength(before);

  await passcode(page).fill('correct horse');
  await page.getByLabel('Delete those backups too').check();
  await confirm(page).click();
  await expect(page.getByText(DONE)).toBeFocused();
  await expect(form(page)).toHaveCount(0);
  expect(await students(page)).toEqual([]);
  expect(await invoke(page, 'backup:list', {})).toHaveLength(1);

  // The made-up classes are still there, empty, and can be removed.
  await button(page, 'Remove the practice class').click();
  await button(page, 'Remove it').click();
  await expect(page.getByText('The practice class is not loaded.')).toBeVisible();
  expect(await invoke(page, 'classes:list')).toMatchObject([{ name: 'Period 1', students: 0 }]);
});

test('a lock right after the button still ends with it done, and said', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await withStudents(page);

  await button(page, 'Delete all student data').click();
  await passcode(page).fill('correct horse');
  // Both in one turn of the page, so that the lock is asked for while the deletion runs.
  await form(page).evaluate((node: HTMLFormElement) => {
    node.requestSubmit();
    void (window as any).th.invoke('vault:lock');
  });
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await unlock(page, 'correct horse');
  await expect(page.getByText(DONE)).toBeVisible();
  expect(await students(page)).toEqual([]);
});
