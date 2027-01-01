import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, test, unlock } from './fixtures';

const DRAFT = 'Draft, not yet verified by you.';
const STARTS_OVER = 'The safety check starts over, because the lab changed.';
const ENZYMES = 'Enzymes and temperature';
const WILL_START_OVER = 'Saving this starts the safety check over.';
const UNSAVED = 'You have changes that are not saved.';

const openLabs = async (page: Page) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Labs', level: 1 })).toBeVisible();
};
const openLab = async (page: Page, title: string) => {
  await openLabs(page);
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
};
const editLab = async (page: Page, title: string) => {
  await openLab(page, title);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit lab' })).toBeVisible();
};
const row = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const group = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const lock = async (page: Page) => {
  await button(page, 'Lock').click();
  await expect(button(page, 'Unlock')).toBeVisible();
};

/** Answers a channel in place of the main process. */
const answerWith = (app: ElectronApplication, channel: string, value: unknown) =>
  app.evaluate(({ ipcMain }, [name, answer]) => {
    ipcMain.removeHandler(name as string);
    ipcMain.handle(name as string, () => ({ ok: true, value: answer }));
  }, [channel, value] as const);

test('the enzyme lab is there as a draft, and an edit outlasts a lock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  await openLabs(page);
  const enzymes = row(page, ENZYMES);
  await expect(enzymes).toContainText(DRAFT);
  await expect(enzymes).toContainText('Safety check 0 of 4');
  await expect(enzymes).toContainText('Why can a high fever be dangerous?');
  await expect(enzymes).toContainText('1 to 2 class periods');

  await editLab(page, ENZYMES);
  await expect(page.getByLabel('Unit')).toHaveCount(0); // nothing can list the units yet
  await page.getByLabel('Title', { exact: true }).fill('Enzymes, my way');
  await button(page, 'Add material').click();
  const added = page.getByRole('group', { name: /^Material \d+$/ }).last();
  await expect(added.getByLabel('Name')).toBeFocused();
  await page.keyboard.type('Potato');
  await added.getByLabel('Amount').fill('');
  await added.getByLabel('Amount').fill('0.25');
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Enzymes, my way', level: 1 })).toBeFocused();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText(STARTS_OVER)).toHaveCount(0); // nothing was confirmed yet
  await expect(page.getByText(DRAFT)).toBeVisible();

  await lock(page);
  await unlock(page, 'correct horse');
  await openLab(page, 'Enzymes, my way');
  await expect(page.getByRole('row', { name: /Potato/ })).toContainText('0.25');
  await expect(page.getByText('Saved.')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('the page shows the whole lab, at the level she picks', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLab(page, ENZYMES);
  for (const name of ['Equipment', 'Materials', 'Procedure', 'Data tables', 'Analysis questions', 'Hazards', 'Prep steps', 'Teacher notes']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText('Put on goggles and an apron.')).toBeVisible();
  await page.getByRole('radio', { name: 'Question only' }).check();
  await expect(page.getByText('Put on goggles and an apron.')).toHaveCount(0);
  await expect(page.getByText('Plan an experiment that answers this question')).toBeVisible();
  await page.getByRole('radio', { name: 'Full procedure' }).press('ArrowUp'); // round to the last one
  await expect(page.getByRole('radio', { name: 'Student-designed' })).toBeChecked();
  await expect(page.getByText('Choose your own question about what affects')).toBeVisible();
});

test('she verifies a starter lab by saying that she has read it', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLab(page, ENZYMES);
  const read = page.getByRole('checkbox', { name: 'I have read this lab and it suits my class' });
  await read.check();
  await expect(page.getByText(DRAFT)).toHaveCount(0);
  await openLabs(page);
  await expect(row(page, ENZYMES)).toBeVisible();
  await expect(row(page, ENZYMES)).not.toContainText(DRAFT);
  await openLab(page, ENZYMES);
  await read.uncheck();
  await expect(page.getByText(DRAFT)).toBeVisible();
});

test('a change to a hazard starts the safety check over and says so, and a new title does not', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  await editLab(page, ENZYMES);
  await page.getByLabel('Title', { exact: true }).fill('Another title');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText(STARTS_OVER)).toHaveCount(0);

  // Nothing is confirmed yet, so nothing starts over.
  const precaution = group(page, 'Hazard 1').getByLabel('What students do about it');
  await button(page, 'Edit').click();
  await precaution.fill('Wear goggles.');
  await expect(page.getByText(WILL_START_OVER)).toHaveCount(0);
  await button(page, 'Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText(STARTS_OVER)).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Assess the risks' }).check();
  await expect.poll(async () => (await invoke(page, 'labs:get', { id })).safety.risks).not.toBeNull();
  await button(page, 'Edit').click();
  await expect(page.getByText(WILL_START_OVER)).toHaveCount(0);
  await precaution.fill('Wear goggles and gloves.');
  await expect(page.getByText(WILL_START_OVER)).toBeVisible();
  await expect(button(page, 'Save')).toHaveAccessibleDescription(WILL_START_OVER);
  await precaution.fill('Wear goggles. '); // as it was, because the space is not saved
  await expect(page.getByText(WILL_START_OVER)).toHaveCount(0);
  await page.getByLabel('Title', { exact: true }).fill('Another title');
  await expect(page.getByText(WILL_START_OVER)).toHaveCount(0);
  await precaution.fill('Wear goggles and gloves.');
  await expect(page.getByText(WILL_START_OVER)).toBeVisible();
  await button(page, 'Save').click();
  await expect(page.getByText(STARTS_OVER)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Assess the risks' })).not.toBeChecked();
  // It belongs to that save, so it is gone when she comes back to the page.
  await goTo(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(page.getByRole('heading', { name: 'Another title', level: 1 })).toBeVisible();
  await expect(page.getByText(STARTS_OVER)).toHaveCount(0);
});

test('a lab of her own can be saved half written, and is verified from the start', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  await button(page, 'New lab').click();
  const title = page.getByLabel('Title', { exact: true });
  await expect(title).toBeFocused();
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('Not saved yet. “Title” cannot be empty.');
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription('Not saved yet. “Title” cannot be empty.');
  await page.keyboard.type('Pond water');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await button(page, 'Add equipment').click();
  const shared = group(page, 'Equipment 1').getByLabel('How many per group');
  await shared.fill('a few');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('Not saved yet. “How many per group” needs to be a number.');
  await expect(shared).toBeFocused();
  await shared.fill('0.5');
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Pond water', level: 1 })).toBeVisible();
  await expect(page.getByText(DRAFT)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'I have read this lab and it suits my class' })).toBeChecked();
  await expect(page.getByRole('checkbox', { checked: false })).toHaveCount(4);
  await openLabs(page);
  await expect(row(page, 'Pond water')).not.toContainText(DRAFT);
});

test('every list grows and shrinks by keyboard, and the focus stays with it', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  await button(page, 'New lab').click();
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
  await page.keyboard.type('Pond water');
  const full = group(page, 'Full procedure');
  await full.getByRole('button', { name: 'Add step' }).press('Enter');
  await page.keyboard.type('Collect');
  for (const text of ['Look', 'Draw']) {
    await full.getByRole('button', { name: 'Add step' }).press('Enter');
    await page.keyboard.type(text);
  }
  await full.getByRole('button', { name: 'Remove step 2' }).press('Enter');
  await expect(full.getByRole('textbox', { name: 'Step 2' })).toBeFocused();
  await expect(full.getByRole('textbox', { name: 'Step 2' })).toHaveValue('Draw');
  await full.getByRole('button', { name: 'Remove step 2' }).press('Enter');
  await expect(full.getByRole('textbox', { name: 'Step 1' })).toBeFocused();
  await full.getByRole('button', { name: 'Remove step 1' }).press('Enter');
  await expect(full.getByRole('button', { name: 'Add step' })).toBeFocused();

  await button(page, 'Add data table').press('Enter');
  const table = group(page, 'Data table 1');
  await page.keyboard.type('Counts');
  await expect(table.getByRole('button', { name: 'Add row' })).toHaveCount(0); // not before there is a column
  for (const column of ['Sample', 'Algae', 'Insects']) {
    await table.getByRole('button', { name: 'Add column' }).press('Enter');
    await page.keyboard.type(column);
  }
  await table.getByRole('button', { name: 'Add row' }).press('Enter');
  for (const cell of ['Edge', '3', '5']) { await page.keyboard.type(cell); await page.keyboard.press('Tab'); }
  await table.getByRole('button', { name: 'Remove column 2' }).press('Enter');
  await button(page, 'Save').press('Enter');
  await expect(page.getByRole('heading', { name: 'Pond water', level: 1 })).toBeVisible();
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === 'Pond water');
  const { content } = await invoke(page, 'labs:get', { id });
  expect(content.dataTables).toEqual([{ title: 'Counts', columns: ['Sample', 'Insects'], rows: [['Edge', '5']] }]);
  expect(content.procedures.full.steps).toEqual([]);
});

test('a forgotten row goes in the middle, by keyboard', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLabs(page);
  await button(page, 'New lab').click();
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
  await page.keyboard.type('Pond water');
  const full = group(page, 'Full procedure');
  for (const text of ['Collect', 'Draw']) {
    await full.getByRole('button', { name: 'Add step' }).press('Enter');
    await page.keyboard.type(text);
  }
  await full.getByRole('textbox', { name: 'Step 1' }).focus();
  await page.keyboard.press('Tab');
  await expect(full.getByRole('button', { name: 'Insert below step 1' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(full.getByRole('textbox', { name: 'Step 2' })).toBeFocused();
  await expect(full.getByRole('textbox', { name: 'Step 2' })).toHaveValue('');
  await page.keyboard.type('Look');

  await button(page, 'Add data table').press('Enter');
  const table = group(page, 'Data table 1');
  await page.keyboard.type('Counts');
  for (const column of ['Sample', 'Insects']) {
    await table.getByRole('button', { name: 'Add column' }).press('Enter');
    await page.keyboard.type(column);
  }
  await table.getByRole('button', { name: 'Add row' }).press('Enter');
  for (const cell of ['Edge', '5']) { await page.keyboard.type(cell); await page.keyboard.press('Tab'); }
  // A new column has a cell in every row, in the same place.
  await table.getByRole('button', { name: 'Insert below column 1' }).press('Enter');
  await page.keyboard.type('Algae');
  await expect(group(page, 'Row 1').getByLabel('Insects')).toHaveValue('5');
  await table.getByRole('button', { name: 'Insert below row 1' }).press('Enter');
  await expect(group(page, 'Row 2').getByLabel('Sample')).toBeFocused();
  await page.keyboard.type('Middle');
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Pond water', level: 1 })).toBeVisible();
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === 'Pond water');
  const { content } = await invoke(page, 'labs:get', { id });
  expect(content.procedures.full.steps).toEqual(['Collect', 'Look', 'Draw']);
  expect(content.dataTables).toEqual([
    { title: 'Counts', columns: ['Sample', 'Algae', 'Insects'], rows: [['Edge', '', '5'], ['Middle', '', '']] },
  ]);
});

test('leaving with changes asks first, by link, back button, search box and Cancel', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await editLab(page, ENZYMES);
  await button(page, 'Cancel').click(); // nothing changed, so nothing is asked
  await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();

  await button(page, 'Edit').click();
  const title = page.getByLabel('Title', { exact: true });
  const question = page.getByRole('alertdialog', { name: UNSAVED });
  await title.fill('Changed');
  const ways = [
    () => goTo(page, 'Settings'),
    () => page.evaluate(() => history.back()),
    async () => {
      await page.getByRole('button', { name: /^Search/ }).click();
      await page.keyboard.type('Open lab: osmosis');
      await page.keyboard.press('Enter');
    },
    () => button(page, 'Cancel').click(),
  ];
  for (const leave of ways) {
    await title.focus();
    await leave();
    await expect(question).toBeVisible();
    await expect(button(page, 'Keep editing')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(title).toHaveValue('Changed');
    await expect(page).toHaveURL(/\/edit$/);
  }
  await goTo(page, 'Settings');
  await button(page, 'Leave without saving').click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await openLab(page, ENZYMES);

  // A change that is taken back is no change.
  await button(page, 'Edit').click();
  await title.fill('Changed');
  await title.fill(ENZYMES);
  await goTo(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('changes that are not saved never hold up a lock, and are there after it', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  await editLab(page, ENZYMES);
  await page.getByLabel('Title', { exact: true }).fill('Changed');
  await expect.poll(async () => (await invoke(page, 'labs:getEdit', { id }))?.draft.title).toBe('Changed');
  await goTo(page, 'Settings');
  await expect(button(page, 'Keep editing')).toBeVisible(); // also while it asks
  await lock(page);
  await unlock(page, 'correct horse');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await editLab(page, ENZYMES);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Changed');
});

test('deleting a lab asks first and takes it off the list', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLab(page, ENZYMES);
  await button(page, 'Delete').click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('planned runs and their prep tasks');
  await expect(button(page, 'Keep it')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(button(page, 'Delete')).toBeFocused();
  await button(page, 'Delete').click();
  await button(page, 'Delete lab').click();
  await expect(page.getByRole('heading', { name: 'Labs', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Osmosis in a shell-free egg' })).toBeVisible();
  await expect(page.getByRole('link', { name: ENZYMES })).toHaveCount(0);
  await lock(page);
  await unlock(page, 'correct horse');
  await openLabs(page);
  await expect(page.getByRole('link', { name: 'Osmosis in a shell-free egg' })).toBeVisible();
  await expect(page.getByRole('link', { name: ENZYMES })).toHaveCount(0);
});

test('the search box opens each lab, also two with the same title', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  const { content } = await invoke(page, 'labs:get', { id });
  await invoke(page, 'labs:save', { id: null, content: { ...content, topic: 'The copy' }, unitId: null });
  await page.getByRole('button', { name: /^Search/ }).click();
  await page.keyboard.type(ENZYMES);
  const options = page.getByRole('option', { name: ENZYMES });
  await expect(options).toHaveCount(2);
  const seen: string[] = [];
  for (const n of [0, 1]) {
    if (n === 1) { await page.getByRole('button', { name: /^Search/ }).click(); await page.keyboard.type(ENZYMES); }
    await options.nth(n).click();
    await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
    seen.push(page.url());
  }
  expect(new Set(seen).size).toBe(2);
  await expect(page.getByText('The copy')).toBeVisible();
});

test('a lab goes in one of her units, and equal names say which course', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  const unit = (id: string, courseId: string) => ({ id, courseId, name: 'Cells', missing: false, materials: [] });
  const courses = [
    { id: 'c1', name: 'Biology', units: [unit('u1', 'c1')] },
    { id: 'c2', name: 'Advanced biology', units: [unit('u2', 'c2')] },
  ];
  await answerWith(app, 'library:get', { available: true, courses, looseFiles: 0 }).catch(() => {});
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('labs:save');
    ipcMain.handle('labs:save', (_, request) => { (globalThis as any).savedLab = request; return { ok: false, message: 'Stop here.' }; });
  });
  await editLab(page, ENZYMES);
  const picker = page.getByLabel('Unit');
  await expect(picker).toHaveValue('');
  await expect(picker.getByRole('option')).toHaveText(['No unit', 'Biology: Cells', 'Advanced biology: Cells']);
  await picker.selectOption('Advanced biology: Cells');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('Stop here.');
  await expect(page).toHaveURL(/\/edit$/); // what she typed is not lost
  expect(await app.evaluate(() => (globalThis as any).savedLab.unitId)).toBe('u2');
});

test('a lab keeps its unit when it is saved while the units cannot be listed', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  const { id } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  await answerWith(app, 'labs:get', { ...(await invoke(page, 'labs:get', { id })), unitId: 'u1' });
  await failWith(app, 'library:get', 'The units cannot be listed.');
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('labs:save');
    ipcMain.handle('labs:save', (_, request) => { (globalThis as any).savedLab = request; return { ok: false, message: 'Stop here.' }; });
  });
  await editLab(page, ENZYMES);
  await expect(page.getByLabel('Unit')).toHaveCount(0);
  await page.getByLabel('Topic').fill('Changed');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('Stop here.');
  expect(await app.evaluate(() => (globalThis as any).savedLab)).toMatchObject({ unitId: 'u1', content: { topic: 'Changed' } });
});

test('the page shows a half-written lab the way it prints', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  const { id: first } = (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES);
  const { content } = await invoke(page, 'labs:get', { id: first });
  await invoke(page, 'labs:save', {
    id: null,
    unitId: null,
    content: {
      ...content,
      title: 'Pond water',
      equipment: [{ name: 'Lens', perGroup: 0.125, note: '' }, { name: '', perGroup: 2, note: '' }],
      materials: [{ name: '', amount: 3, unit: 'g', per: 'group', sds: false, note: '' }],
      prepSteps: [{ text: 'Fill', daysBefore: 0 }, { text: '', daysBefore: 3 }, { text: 'Order', daysBefore: 9 }],
      analysisQuestions: [{ question: '', answer: 'Algae' }, { question: 'Why?', answer: '' }, { question: '', answer: '' }],
    },
  });
  await openLab(page, 'Pond water');
  const region = (name: string) => page.getByRole('region', { name, exact: true });
  await expect(region('Equipment').getByRole('row', { name: 'Lens 1 for 8 groups' })).toBeVisible();
  await expect(region('Equipment').getByRole('row', { name: 'No name yet 2 per group' })).toBeVisible();
  await expect(region('Materials').getByRole('row', { name: 'No name yet 3 g per group' })).toBeVisible();
  await expect(region('Prep steps').getByRole('listitem')).toHaveText(['9 days before: Order', 'On the day: Fill']);
  await expect(region('Analysis questions').getByRole('listitem')).toHaveText(['Why?']);
  await expect(region('Analysis questions')).toContainText('An answer that has no question yet: Algae');
  await button(page, 'Plan a run').click();
  await expect(page.getByRole('table', { name: /^Equipment, used again/ }).getByRole('row', { name: 'No name yet 16' })).toBeVisible();
  await expect(page.getByRole('table', { name: /^Materials for all/ }).getByRole('row', { name: 'No name yet 26.4 g' })).toBeVisible();
});

test('no heading of a table breaks inside a word', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await openLab(page, ENZYMES);
  for (const name of ['Name', 'Amount', 'Note', 'How many']) {
    const heading = page.getByRole('region', { name: name === 'How many' ? 'Equipment' : 'Materials', exact: true }).getByRole('columnheader', { name });
    const lines = await heading.evaluate((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return new Set([...range.getClientRects()].map(({ top }) => top)).size;
    });
    expect(lines, name).toBe(1);
  }
});

test('a lab that is not there says so', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  for (const [address, title] of [['/teaching/labs/none', 'Lab'], ['/teaching/labs/none/edit', 'Edit lab']]) {
    await page.evaluate((to) => { window.location.hash = to; }, address);
    await expect(page.getByRole('alert')).toHaveText('That lab is no longer there.');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  }
});
