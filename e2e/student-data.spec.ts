import { rename, rm, writeFile } from 'node:fs/promises';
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
  await expect(form(page)).toContainText('A name that you typed in a comment in the bank or in one of those tasks stays too, so look through them.');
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

test('a deletion that did not finish is said after a restart, until it is finished', async ({
  launchApp,
  relaunch,
}) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  await withStudents(ctx.page);
  const { backupDir } = await invoke(ctx.page, 'settings:get');
  await invoke(ctx.page, 'backup:runNow');
  const [old] = await invoke(ctx.page, 'backup:list', {});
  // A file where the backup folder was: no backup can be made, so no old one is removed.
  await rename(backupDir, `${backupDir}-away`);
  await writeFile(backupDir, '');

  await button(ctx.page, 'Delete all student data').click();
  await passcode(ctx.page).fill('correct horse');
  await ctx.page.getByLabel('Delete those backups too').check();
  await confirm(ctx.page).click();
  await expect(form(ctx.page)).toContainText('Your earlier backups were not deleted');

  await rm(backupDir);
  await rename(`${backupDir}-away`, backupDir);
  const { page } = await relaunch();
  await unlock(page, 'correct horse');
  expect(await students(page)).toEqual([]);

  const said = 'Old backups may still hold student data. To finish, open Settings, Student data.';
  const banner = page.getByRole('status').filter({ hasText: said });
  await expect(banner).toBeVisible();

  // Nothing of it may be on the projector: opening class view, and unlocking while it is up.
  const [{ id: classId }] = await invoke(page, 'classes:list');
  await page.evaluate((id) => void (location.hash = `/class-view/${id}`), classId);
  const leave = button(page, 'Leave class view');
  await expect(leave).toBeVisible();
  await expect(page.getByText('student data')).toHaveCount(0);
  await invoke(page, 'vault:lock');
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expect(page.getByText('student data')).toHaveCount(0);
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await button(page, 'Unlock').click();
  await expect(leave).toBeVisible();
  // Long enough for a banner to have come, as the one above did.
  await page.waitForTimeout(500);
  await expect(page.getByText('student data')).toHaveCount(0);
  await leave.click();
  await expect(banner).toBeVisible();

  // A class made since, with a student of hers, is hers to keep.
  await invoke(page, 'classes:create', {
    name: 'Period 2',
    students: [{ name: 'Ada Later', sortName: 'Later, Ada' }],
    schoolOk: true,
  });
  await goTo(page, 'Settings');
  const panel = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Student data' }) });
  await expect(panel).toContainText(said);
  await expect(button(page, 'Leave them')).toBeVisible();
  await button(page, 'Delete all student data').click();
  await expect(form(page)).toContainText('This deletes every student, also those you added since');
  await button(page, 'Cancel').click();

  await button(page, 'Finish deleting').click();
  const finishing = page.getByRole('form', { name: 'Finish deleting' });
  await expect(passcode(page)).toBeFocused();
  await expect(finishing).toContainText('The older copies of your data on this Mac go too, also those made since.');
  await expect(finishing).toContainText('the backups made before the deletion are deleted. Those made since stay.');
  await passcode(page).fill('wrong horse');
  await finishing.getByRole('button', { name: 'Finish deleting' }).click();
  await expect(finishing).toContainText('That passcode is not right, so nothing was deleted.');
  await passcode(page).fill('correct horse');
  await finishing.getByRole('button', { name: 'Finish deleting' }).click();
  await expect(page.getByText('What was left is deleted.')).toBeFocused();
  await expect(page.getByText(said)).toHaveCount(0);
  await expect(button(page, 'Finish deleting')).toHaveCount(0);
  expect(await students(page)).toMatchObject([{ name: 'Ada Later' }]);
  // The backup from before the deletion is gone. Any made since, as at the quit, may stay.
  const ids = (await invoke(page, 'backup:list', {})).map((info: { id: string }) => info.id);
  expect(ids.length).toBeGreaterThan(0);
  expect(ids).not.toContain(old.id);
});

test('Leave them takes the note of an unfinished deletion away, and removes nothing', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await withStudents(page);
  const { backupDir } = await invoke(page, 'settings:get');
  await invoke(page, 'backup:runNow');
  await rename(backupDir, `${backupDir}-away`);
  await writeFile(backupDir, '');
  await button(page, 'Delete all student data').click();
  await passcode(page).fill('correct horse');
  await page.getByLabel('Delete those backups too').check();
  await confirm(page).click();
  await expect(form(page)).toContainText('press Finish deleting');
  await button(page, 'Cancel').click();
  await rm(backupDir);
  await rename(`${backupDir}-away`, backupDir);
  const backups = (await invoke(page, 'backup:list', {})).length;

  await button(page, 'Leave them').click();
  await expect(page.getByText('Old backups may still hold student data.')).toHaveCount(0);
  await expect(button(page, 'Leave them')).toHaveCount(0);
  await expect(button(page, 'Delete all student data')).toBeFocused();
  expect(await invoke(page, 'backup:list', {})).toHaveLength(backups);
});

test('Keep it after asking to remove the practice class returns to the button', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await withStudents(page);
  await button(page, 'Remove the practice class').click();
  await button(page, 'Keep it').click();
  await expect(button(page, 'Remove the practice class')).toBeFocused();
});
