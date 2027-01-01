import { expect, test } from './fixtures';

test("opens one window titled Teacher's Helper", async ({ launchApp }) => {
  const { app, page } = await launchApp();
  await expect(page).toHaveTitle("Teacher's Helper");
  await expect(page.locator('#root')).not.toBeEmpty();
  expect(app.windows()).toHaveLength(1);
});

// Review Focus 4: two copies must never write the same data file.
test('a second copy exits and the first keeps its single window', async ({ launchApp, launchSecondCopy }) => {
  const { app } = await launchApp();
  expect(await launchSecondCopy()).toBe(0);
  expect(app.windows()).toHaveLength(1);
});

test('a second copy brings a hidden window forward', async ({ launchApp, launchSecondCopy }) => {
  const { app } = await launchApp();
  const isVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  expect(await isVisible()).toBe(false);
  expect(await launchSecondCopy()).toBe(0);
  await expect.poll(isVisible).toBe(true);
  expect(app.windows()).toHaveLength(1);
});
