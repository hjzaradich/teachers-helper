import { expect, test } from './fixtures';

test('the packaged app starts', async ({ launchApp }) => {
  const { app, page } = await launchApp();
  expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
  await expect(page).toHaveTitle("Teacher's Helper");
  await expect(page.locator('#root')).not.toBeEmpty();
});
