import { completeFirstRun, expect, goTo, test } from './fixtures';

test('Teaching opens on units and leads to labs and the calculator', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await goTo(page, 'Teaching');
  await expect(page.getByRole('link', { name: 'Units' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Labs' }).click(); await expect(page).toHaveURL(/#\/teaching\/labs/);
  await page.getByRole('link', { name: 'Solution calculator' }).click(); await expect(page).toHaveURL(/#\/teaching\/calculator/);
  await expect(page.getByRole('link', { name: 'Teaching', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('the page of one unit, one lab and the checklists each have a place', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  for (const [address, link] of [['/teaching/units/u1', 'Units'], ['/teaching/labs/l1', 'Labs'], ['/today/checklists', 'Today']] as const) {
    await page.evaluate((to) => { window.location.hash = to; }, address);
    await expect(page.getByRole('link', { name: link, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(new RegExp(`#${address}$`));
  }
  await page.evaluate(() => { window.location.hash = '/teaching/nowhere'; });
  await expect(page).toHaveURL(/#\/teaching\/units$/);
});
