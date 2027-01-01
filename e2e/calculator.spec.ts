import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, test } from './fixtures';

const WARNING = 'Add acid to water, never water to acid.';

async function openCalculator(page: Page) {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Solution calculator' }).click();
  await expect(page.getByRole('heading', { name: 'Solution calculator' })).toBeVisible();
}

async function fillRun(page: Page) {
  await page.getByLabel('mL for each group').fill('50');
  await page.getByLabel('Groups in each section').fill('8');
  await page.getByLabel('Class sections').fill('5');
}

const recipe = (page: Page) => page.getByRole('region', { name: 'Recipe' });
const steps = (page: Page, name: RegExp) => recipe(page).getByRole('list', { name }).getByRole('listitem');

test('a dilution by keyboard, for one group and for all', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openCalculator(page);
  await expect(page.getByRole('radio', { name: 'Dilute a stock' })).toBeChecked();
  await expect(page.getByLabel('Spare, in percent')).toHaveValue('10');
  await page.getByLabel('Stock strength (%)').fill('3');
  await page.getByLabel('Strength you want (%)').fill('1.5');
  await fillRun(page);
  await page.getByLabel('Class sections').press('Enter');

  await expect(recipe(page)).toContainText(WARNING);
  await expect(recipe(page)).toContainText('If the stock is an acid');
  await expect(recipe(page).getByRole('heading', { name: 'For all groups: 2.2 L' })).toBeVisible();
  await expect(recipe(page)).toContainText('40 groups, with 10% spare');
  await expect(steps(page, /For all groups/)).toHaveText([
    'Measure 1.1 L of the 3% stock.',
    'Add 1.1 L of water to make 2.2 L.',
  ]);
  await expect(recipe(page).getByRole('heading', { name: 'For one group: 50 mL' })).toBeVisible();
  await expect(steps(page, /For one group/)).toHaveText([
    'Measure 25 mL of the 3% stock.',
    'Add 25 mL of water to make 50 mL.',
  ]);

  // A change takes the old recipe away, so that it is never read for the new numbers.
  await page.getByRole('radio', { name: 'M', exact: true }).check();
  await expect(recipe(page)).toHaveCount(0);
  await page.getByLabel('Strength you want (M)').fill('5');
  await page.getByRole('button', { name: 'Show recipe' }).click();
  await expect(page.getByRole('alert')).toHaveText('The stock is weaker than what you want to make.');
  await expect(recipe(page)).toHaveCount(0);
});

test('the other three kinds, and a blank field', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openCalculator(page);
  const show = page.getByRole('button', { name: 'Show recipe' });
  await page.getByRole('radio', { name: 'Percent by weight' }).check();
  await page.getByLabel('Percent (grams in 100 mL)').fill('0.9');
  await show.click();
  await expect(page.getByRole('alert')).toHaveText('Fill in the mL for each group with a number.');
  await expect(recipe(page)).toHaveCount(0);

  await fillRun(page);
  await show.click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(steps(page, /For all groups/).first()).toHaveText('Weigh 19.8 g of the solid.');
  await expect(recipe(page)).toContainText(WARNING);
  await expect(recipe(page)).not.toContainText('If the stock is an acid');

  await page.getByRole('radio', { name: 'Percent by volume' }).check();
  await page.getByLabel('Percent of the volume that is the liquid').fill('70');
  await show.click();
  await expect(steps(page, /For all groups/).first()).toHaveText('Measure 1.54 L of the liquid.');
  await expect(recipe(page)).toContainText(WARNING);
  await expect(recipe(page)).toContainText(
    'If the liquid is an acid, put some of the water in the container first, pour the acid into it, then add water up to the final volume.',
  );
  await page.getByLabel('Percent of the volume that is the liquid').fill('100');
  await show.click();
  await expect(recipe(page)).toContainText('add no water');
  await expect(recipe(page)).not.toContainText('If the liquid is an acid');

  // Only plain decimal numbers, though JavaScript would read this as 16.
  await page.getByLabel('Percent of the volume that is the liquid').fill('0x10');
  await show.click();
  await expect(page.getByRole('alert')).toHaveText('Fill in the percent with a number.');

  await page.getByRole('radio', { name: 'Molar solution' }).check();
  await page.getByLabel('Molarity (M)').fill('1');
  await page.getByLabel('Molar mass (grams per mole)').fill('58.44');
  await show.click();
  await expect(steps(page, /For all groups/).first()).toHaveText('Weigh 128.57 g of the solid.');
  await expect(recipe(page)).toContainText(WARNING);

  // Too little for one group to measure does not take away the recipe for all.
  await page.getByLabel('Molarity (M)').fill('0.001');
  await show.click();
  await expect(recipe(page)).toContainText('Too small to measure for one group. Make it for everyone at once.');
  await expect(steps(page, /For one group/)).toHaveCount(0);
  await expect(steps(page, /For all groups/).first()).toHaveText('Weigh 0.13 g of the solid.');

  // 0.0064 g for everyone would be written as 0.01 g.
  await page.getByLabel('Molarity (M)').fill('0.00005');
  await show.click();
  await expect(page.getByRole('alert')).toContainText('too small to measure');
  await expect(recipe(page)).toHaveCount(0);
});
