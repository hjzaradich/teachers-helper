import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, test } from './fixtures';

const DRAFT = 'Draft, not yet verified by you.';
const STARTER = '{name}, your hypothesis is clear and can be tested, and you gave a reason for it.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const row = (page: Page, text: string) => page.getByRole('listitem').filter({ hasText: text });
const form = (page: Page, name: string) => page.getByRole('form', { name, exact: true });
const bank = (page: Page): Promise<{ text: string; draft: boolean }[]> =>
  page.evaluate(() => (window as any).th.invoke('comments:list'));

test('starters are accepted and changed, and comments added, filtered and deleted', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'log') problems.push(message.text());
  });
  await goTo(page, 'Grading');
  await page.getByRole('navigation', { name: 'Grading' }).getByRole('link', { name: 'Comment bank' }).click();

  await expect(row(page, STARTER).getByText(DRAFT)).toBeVisible();
  await row(page, STARTER).getByRole('button', { name: 'This suits my class' }).click();
  await expect(row(page, STARTER).getByText(DRAFT)).toHaveCount(0);
  await expect(row(page, STARTER).getByRole('button', { name: 'Edit' })).toBeFocused();

  await button(page, 'New comment').click();
  const added = form(page, 'New comment');
  await expect(added.getByLabel('Topic')).toBeFocused();
  await added.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toHaveText('Give the comment a topic.');
  await added.getByLabel('Kind').selectOption('Next step');
  await added.getByLabel('Topic').fill('Aa margins');
  await added.getByLabel('Comment').fill('{name}, leave a margin.');
  await added.getByLabel('Unit', { exact: true }).fill('Microscopes');
  // Leaving with it half written asks first.
  await goTo(page, 'Today');
  await button(page, 'Keep editing').click();
  await added.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Aa margins' }).getByText('{name}, leave a margin.')).toBeVisible();
  await expect(row(page, 'leave a margin').getByRole('button', { name: 'Edit' })).toBeFocused();
  await expect(row(page, 'leave a margin').getByText(DRAFT)).toHaveCount(0);

  await page.getByLabel('Unit', { exact: true }).selectOption('Microscopes');
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Show', { exact: true }).selectOption('Praise');
  await expect(page.getByText('No comment matches.')).toBeVisible();
  await page.getByLabel('Show', { exact: true }).selectOption('All kinds');

  await row(page, 'leave a margin').getByRole('button', { name: 'Edit' }).click();
  await form(page, 'Edit comment').getByLabel('Comment').fill('Leave a wide margin.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await form(page, 'Edit comment').getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'Leave a wide margin.')).toBeVisible();

  await row(page, 'Leave a wide margin.').getByRole('button', { name: 'Delete' }).click();
  await button(page, 'Delete comment').click();
  await expect(row(page, 'Leave a wide margin.')).toHaveCount(0);
  // It was the last of its unit, which was the one being shown.
  await expect(page.getByLabel('Unit', { exact: true })).toHaveValue('');
  await expect(row(page, STARTER)).toBeVisible();
  expect((await bank(page)).find(({ text }) => text === STARTER)?.draft).toBe(false);
  expect(problems).toEqual([]);
});
