import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, test, unlock } from './fixtures';

// These run on the nine starter labs that come with the app.
const HEART = 'Heart rate and recovery'; // needs a timer and a calculator, and costs nothing
const BEAKS = 'Battle of the beaks';
const ENZYMES = 'Enzymes and temperature';
const OSMOSIS = 'Osmosis in a shell-free egg';
const ONLY_MINE = 'Only labs I have the equipment for';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const titles = (page: Page) => page.getByRole('listitem').getByRole('heading', { level: 2 });
const row = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) });
const topic = (page: Page) => page.getByLabel('Topic');
const periods = (page: Page) => page.getByLabel('Class periods');
const cost = (page: Page) => page.getByLabel('Cost per group, up to');
const count = (page: Page) => page.getByRole('main').getByRole('status');
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);

const openLabs = async (page: Page) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await expect(titles(page).first()).toBeVisible();
};
const openEquipment = async (page: Page) => {
  await button(page, 'Equipment').click();
  await expect(page.getByRole('heading', { name: 'Equipment', level: 1 })).toBeVisible();
};
const backToLabs = async (page: Page) => {
  await page.getByRole('link', { name: 'Back to labs' }).click();
  await expect(page.getByRole('heading', { name: 'Labs', level: 1 })).toBeVisible();
};

/** Changes what the main process answers about the labs. */
const changeLabs = (app: ElectronApplication, labs: unknown[]) =>
  app.evaluate(({ ipcMain }, value) => {
    ipcMain.removeHandler('labs:list');
    ipcMain.handle('labs:list', () => ({ ok: true, value }));
  }, labs);

test('she ticks what one lab needs and sees that lab alone, also after a lock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  await openLabs(page);
  await expect(titles(page)).toHaveCount(9);
  await expect(count(page)).toHaveText('');
  // Before she has ticked anything, every lab would name everything.
  await expect(page.getByText('Equipment you have not checked off')).toHaveCount(0);

  await box(page, ONLY_MINE).check();
  await expect(titles(page)).toHaveCount(0);
  await expect(count(page)).toHaveText('You have not checked off any equipment yet. Choose Equipment to do that.');

  await openEquipment(page);
  await expect(box(page, 'Digital balance')).toHaveCount(1); // most labs use one
  await box(page, 'Calculator').focus();
  await page.keyboard.press('Space');
  await expect(box(page, 'Calculator')).toBeChecked();
  await expect(box(page, 'Calculator')).toBeFocused();
  await box(page, 'Timer').check();
  await backToLabs(page);
  await expect(box(page, ONLY_MINE)).toBeChecked();
  await expect(titles(page)).toHaveText([HEART]);
  await expect(count(page)).toHaveText('1 of 9 labs');

  await box(page, ONLY_MINE).uncheck();
  await expect(titles(page)).toHaveCount(9);
  await expect(row(page, HEART)).not.toContainText('not checked off');
  const beaks = row(page, BEAKS).getByText('Equipment you have not checked off');
  await expect(beaks).toContainText('Clothespin');
  await expect(beaks).not.toContainText('Timer');

  await button(page, 'Lock').click();
  await unlock(page, 'correct horse');
  await openLabs(page);
  await expect(box(page, ONLY_MINE)).not.toBeChecked();
  await box(page, ONLY_MINE).check();
  await expect(titles(page)).toHaveText([HEART]);
  await openEquipment(page);
  await box(page, 'Timer').uncheck();
  await backToLabs(page);
  await expect(titles(page)).toHaveCount(0);
  await expect(count(page)).toHaveText('No lab fits these filters.');
  expect(problems).toEqual([]);
});

test('filters work together, and one button clears them', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  await expect(page.getByLabel('Unit')).toHaveCount(0); // no lab is in one
  await expect(row(page, ENZYMES)).toContainText('$0.75 per group');
  await expect(button(page, 'Clear filters')).toHaveCount(0);

  await cost(page).fill('0.75');
  await expect(titles(page)).toHaveText([BEAKS, ENZYMES, HEART]);
  await topic(page).selectOption('Enzymes');
  await expect(titles(page)).toHaveText([ENZYMES]);
  await cost(page).fill('0.5');
  await expect(titles(page)).toHaveCount(0);
  await expect(count(page)).toHaveText('No lab fits these filters.');
  await button(page, 'Clear filters').press('Enter');
  await expect(titles(page)).toHaveCount(9);
  await expect(topic(page)).toBeFocused();
  await expect(topic(page)).toHaveValue('');
  await expect(cost(page)).toHaveValue('');
  await expect(button(page, 'Clear filters')).toHaveCount(0);

  await expect(periods(page).getByRole('option')).toHaveText(['Any', '1', '2 or fewer', '3 or fewer']);
  await periods(page).selectOption('1');
  await expect(row(page, ENZYMES)).toBeVisible(); // 1 to 2
  await expect(row(page, OSMOSIS)).toHaveCount(0); // 3
  await expect(count(page)).toHaveText('6 of 9 labs');
});

test('a cost that is not a number says so and hides nothing', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  for (const text of ['cheap', '-1']) {
    await cost(page).fill(text);
    await expect(page.getByRole('alert')).toHaveText('Type an amount in dollars, such as 2.50.');
    await expect(cost(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(titles(page)).toHaveCount(9);
  }
  await cost(page).fill('1,000');
  await expect(page.getByRole('alert')).toHaveCount(0);

  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  const { content } = await invoke(page, 'labs:get', { id });
  await invoke(page, 'labs:save', { id, content: { ...content, costPerGroup: null }, unitId: null });
  await cost(page).fill('0');
  await expect(titles(page)).toHaveText([ENZYMES, HEART]);
  await expect(row(page, ENZYMES)).toContainText('cost not known');
});

test('the filters stay while she looks at a lab, and one that no longer exists is dropped', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  await topic(page).selectOption('Enzymes');
  await page.getByRole('link', { name: ENZYMES }).click();
  await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await expect(titles(page)).toHaveText([ENZYMES]);
  await expect(topic(page)).toHaveValue('Enzymes');

  await page.getByRole('link', { name: ENZYMES }).click();
  await button(page, 'Edit').click();
  await page.getByLabel('Topic').fill('Proteins');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await expect(titles(page)).toHaveCount(9);
  await expect(topic(page)).toHaveValue('');
  await expect(count(page)).toHaveText('');
});

test('labs in units can be found by unit, and equal unit names say which course', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  const labs: any[] = await invoke(page, 'labs:list');
  const inUnit = (title: string, unitId: string) => ({ ...labs.find((lab) => lab.title === title), unitId, unitName: 'Cells' });
  await changeLabs(app, [inUnit(ENZYMES, 'u1'), inUnit(OSMOSIS, 'u2'), labs.find((lab) => lab.title === HEART)]);
  await app.evaluate(({ ipcMain }) => {
    const unit = (id: string, courseId: string) => ({ id, courseId, name: 'Cells', missing: false, materials: [] });
    const courses = [
      { id: 'c1', name: 'Biology', units: [unit('u1', 'c1')] },
      { id: 'c2', name: 'Advanced biology', units: [unit('u2', 'c2'), { ...unit('u3', 'c2'), name: 'Empty' }] },
    ];
    ipcMain.removeHandler('library:get');
    ipcMain.handle('library:get', () => ({ ok: true, value: { available: true, courses, looseFiles: 0 } }));
  });
  await openLabs(page);
  const unit = page.getByLabel('Unit');
  await expect(unit.getByRole('option')).toHaveText(['Any', 'Advanced biology: Cells', 'Biology: Cells']);
  await unit.selectOption('Biology: Cells');
  await expect(titles(page)).toHaveText([ENZYMES]);
});

test('a name she ticked stays on the list when no lab uses it, until she has unticked it and left', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  await openEquipment(page);
  await expect(box(page, 'Calculator')).toBeVisible();
  await invoke(page, 'labs:setOwned', { name: 'calculator', owned: true });
  await invoke(page, 'labs:setOwned', { name: 'Old microscope', owned: true });
  await expect(box(page, 'Calculator')).toBeChecked();
  const old = box(page, 'Old microscope');
  await expect(old).toBeChecked();
  await old.press('Space');
  await expect(old).not.toBeChecked();
  await expect.poll(async () => (await invoke(page, 'labs:equipment')).some((item: any) => item.name === 'Old microscope')).toBe(false);
  // A box she unticked by mistake is still there to tick again.
  await expect(old).toBeFocused();
  await old.press('Space');
  await expect(old).toBeChecked();
  await old.press('Space');
  await expect(old).not.toBeChecked();
  await backToLabs(page);
  await openEquipment(page);
  await expect(box(page, 'Calculator')).toBeVisible();
  await expect(old).toHaveCount(0);
});

test('a tick that could not be saved is taken back and says so', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  await openLabs(page);
  await openEquipment(page);
  await failWith(app, 'labs:setOwned', 'That did not work.');
  await box(page, 'Timer').click();
  await expect(page.getByRole('alert')).toHaveText('That did not work.');
  await expect(box(page, 'Timer')).not.toBeChecked();
});
