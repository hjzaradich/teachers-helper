import type { Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, lastPdfText, loadPractice, test, unlock } from './fixtures';

const PRACTICE_LINE = 'Practice class: these students are made up.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const roster = (page: Page) => page.getByRole('list', { name: 'Students', exact: true }).getByRole('link');
const left = (page: Page) => page.getByRole('list', { name: 'Left this class', exact: true });
const paste = (page: Page) => page.getByLabel('Names, one on a line');
const read = (page: Page, n: number) => page.getByLabel(`Name ${n}`, { exact: true });

async function search(page: Page, typed: string) {
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type(typed);
  return page.getByRole('dialog', { name: 'Search' });
}

/** From the list of classes. The box for the school is there only the first time. */
async function newClass(page: Page, name: string, names: string, { first = false } = {}) {
  await goTo(page, 'Classes');
  await button(page, 'New class').click();
  await page.getByLabel('Class name').fill(name);
  await paste(page).fill(names);
  if (first) await page.getByLabel('My school allows me to keep class records in this app').check();
}

const save = async (page: Page, name: string) => {
  await button(page, 'Save class').click();
  await expect(heading(page, name)).toBeVisible();
};

test('her first class: asked about the school once, names pasted and corrected, found in the search box', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await goTo(page, 'Classes');
  await expect(page.getByText('No classes yet.')).toBeVisible();

  await newClass(page, 'Period 4', '1. Ruiz, Ana\n2. Jorden Kim\n3. Sam Lee\nSam Lee');
  await expect(page.getByText('Before you enter real students, check that your school allows it.')).toBeVisible();
  await expect(page.getByText('These names are there twice: Sam Lee. Both are kept.')).toBeVisible();
  await expect(read(page, 1)).toHaveValue('Ana Ruiz');
  await read(page, 2).fill('Jordan Kim');
  await button(page, 'Save class').click();
  await expect(page.getByRole('alert')).toHaveText('Check with your school first, and tick the box.');
  await page.getByLabel('My school allows me to keep class records in this app').check();
  await save(page, 'Period 4');

  await expect(roster(page)).toHaveText(['Jordan Kim', 'Sam Lee', 'Sam Lee', 'Ana Ruiz']);
  await expect(page.getByText(PRACTICE_LINE)).toHaveCount(0);
  for (const [name, path] of [['Seating', 'seating'], ['Conference sheets', 'conference']]) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('href', new RegExp(`/classes/.+/${path}$`));
  }
  await expect(page.getByRole('main').getByRole('link', { name: 'Class view' })).toHaveAttribute('href', /\/class-view\/.+$/);
  await page.getByRole('link', { name: 'Seating', exact: true }).click();
  await expect(heading(page, 'Seating')).toBeVisible();

  await goTo(page, 'Today');
  const palette = await search(page, 'jordan');
  await palette.getByRole('option', { name: 'Jordan Kim, Period 4', exact: true }).click();
  await expect(heading(page, 'Jordan Kim')).toBeVisible();
  expect(page.url()).toContain('#/classes/students/');

  // The two who are alike are told apart by their codes.
  await expect((await search(page, 'sam')).getByRole('option', { name: /^Sam Lee, Period 4 \([A-Z2-9]{4}\)$/ })).toHaveCount(2);
  await page.keyboard.press('Escape');

  // The school is not asked about again.
  await newClass(page, 'period 4', '');
  await expect(page.getByLabel('My school allows me to keep class records in this app')).toHaveCount(0);
  await button(page, 'Save class').click();
  await expect(page.getByRole('alert')).toHaveText('You already have a class with that name. Type another name.');
  await page.keyboard.press('Escape');
  await button(page, 'Discard').click();
  await expect(heading(page, 'Classes')).toBeVisible();
});

test('the practice class is loaded from the empty screen, says it is made up, and is removed in Settings', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await goTo(page, 'Classes');
  await button(page, 'Load the practice class').click();
  await expect(page.getByText(PRACTICE_LINE)).toBeVisible();
  await page.getByRole('link', { name: 'Period 3 Biology', exact: true }).click();
  await expect(page.getByText(PRACTICE_LINE)).toBeVisible();

  // A student of hers with the name of a made-up one is another student, and is not asked about.
  await newClass(page, 'Period 4', 'Jordan Kim', { first: true });
  await expect(page.getByRole('group', { name: /You already have/ })).toHaveCount(0);
  await save(page, 'Period 4');
  await expect(page.getByText(PRACTICE_LINE)).toHaveCount(0);

  await goTo(page, 'Settings');
  await button(page, 'Remove the practice class').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove it' }).click();
  await expect(page.getByText('The practice class is not loaded.')).toBeVisible();
  await goTo(page, 'Classes');
  await expect(page.getByRole('link', { name: /Biology|Period 4/ })).toHaveText(['Period 4']);
  await expect(page.getByText(PRACTICE_LINE)).toHaveCount(0);

  // It can come back beside a class of hers.
  await goTo(page, 'Settings');
  await button(page, 'Load the practice class').click();
  await expect(button(page, 'Remove the practice class')).toBeVisible();
});

test('a student in two classes, renaming, leaving and coming back, and deleting', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await newClass(page, 'Period 1', 'Ana Ruiz\nBo Lind', { first: true });
  await save(page, 'Period 1');

  await newClass(page, 'Period 2', 'ana ruiz\nBo Lind');
  const questions = page.getByRole('group', { name: /You already have a student called/ });
  await expect(questions).toHaveCount(2);
  await button(page, 'Save class').click();
  await expect(page.getByRole('alert')).toHaveText('Say for each student you already have whether it is the same one.');
  await questions.first().getByLabel('The same student, in Period 1').check();
  await questions.last().getByLabel('Someone else').check();
  await save(page, 'Period 2');
  await expect(roster(page)).toHaveText(['Bo Lind', 'Ana Ruiz']);
  expect(await page.evaluate(async () => (await (window as any).th.invoke('students:list')).length)).toBe(3);

  await button(page, 'Rename Bo Lind').click();
  await page.getByLabel('Name', { exact: true }).fill('Bo van Dyke');
  await expect(page.getByLabel('Sorted by (last name first)')).toHaveValue('Dyke, Bo van');
  await page.getByLabel('Sorted by (last name first)').fill('van Dyke, Bo');
  await button(page, 'Done').click();
  await expect(roster(page)).toHaveText(['Ana Ruiz', 'Bo van Dyke']);

  // A sort name of her own is not worked out again from the name.
  await button(page, 'Rename Bo van Dyke').click();
  await page.getByLabel('Name', { exact: true }).fill('Beau van Dyke');
  await expect(page.getByLabel('Sorted by (last name first)')).toHaveValue('van Dyke, Bo');
  await page.getByLabel('Name', { exact: true }).fill('Bo van Dyke');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Rename Bo van Dyke')).toBeFocused();

  await button(page, 'Remove Ana Ruiz').click();
  await expect(page.getByRole('alertdialog')).toContainText('Notes and scores are kept.');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Remove Ana Ruiz')).toBeFocused();
  await button(page, 'Remove Ana Ruiz').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(roster(page)).toHaveText(['Bo van Dyke']);
  await expect(page.getByRole('heading', { name: 'Students', exact: true })).toBeFocused();
  await expect(left(page).getByRole('link')).toHaveText(['Ana Ruiz']);
  await button(page, 'Add back Ana Ruiz').click();
  await expect(roster(page)).toHaveText(['Ana Ruiz', 'Bo van Dyke']);
  await expect(left(page)).toHaveCount(0);

  await button(page, 'Add students').click();
  await paste(page).fill('Cy Zhou');
  await page.keyboard.press('Escape');
  await button(page, 'Keep typing').click();
  await button(page, 'Add to class').click();
  await expect(roster(page)).toHaveText(['Ana Ruiz', 'Bo van Dyke', 'Cy Zhou']);
  await expect(paste(page)).toHaveCount(0);

  await button(page, 'Rename class').click();
  await page.getByLabel('Class name').fill('Period 1');
  await button(page, 'Done').click();
  await expect(page.getByRole('alert')).toHaveText('You already have a class with that name. Type another name.');
  await page.getByLabel('Class name').fill('Period 6');
  await button(page, 'Done').click();
  await expect(heading(page, 'Period 6')).toBeVisible();

  await button(page, 'Add students').click();
  await paste(page).fill('Cy Zhou');
  await page.getByLabel('The same student, in Period 6').check();
  await button(page, 'Add to class').click();
  await expect(page.getByRole('alert')).toContainText('Already in this class: Cy Zhou.');
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();

  // The question goes when the roster changes, because its number could be wrong.
  await button(page, 'Delete class').click();
  await expect(page.getByRole('alertdialog')).toContainText('2 students are in no other class');
  await button(page, 'Remove Cy Zhou').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(left(page).getByRole('link')).toHaveText(['Cy Zhou']);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // Ana is in Period 1 too, so only the other two go, the one who left included.
  await button(page, 'Delete class').click();
  await expect(page.getByRole('alertdialog')).toContainText(
    'Delete “Period 6”? 2 students are in no other class and are deleted with it',
  );
  await expect(page.getByRole('alertdialog')).toContainText('Backups made before now still hold them.');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete class' }).click();
  await expect(heading(page, 'Classes')).toBeVisible();
  await expect(page.getByRole('link', { name: /Period/ })).toHaveText(['Period 1']);
});

test('what is typed into a roster is still there after a lock', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const lockAndUnlock = async () => {
    await button(page, 'Lock').click();
    await unlock(page, 'correct horse');
    await goTo(page, 'Classes');
  };

  await newClass(page, 'Period 1', 'Ana Ruiz\nJorden Kim', { first: true });
  await read(page, 2).fill('Jordan Kim');
  await lockAndUnlock();
  await expect(page.getByText('You have a new class that is not saved yet.')).toBeVisible();
  await button(page, 'Go on with it').click();
  await expect(page.getByLabel('Class name')).toHaveValue('Period 1');
  await expect(paste(page)).toHaveValue('Ana Ruiz\nJorden Kim');
  await expect(read(page, 2)).toHaveValue('Jordan Kim');
  await page.getByLabel('My school allows me to keep class records in this app').check();
  await save(page, 'Period 1');
  await goTo(page, 'Classes');
  await expect(page.getByRole('link', { name: 'Period 1', exact: true })).toBeVisible();
  await expect(page.getByText('You have a new class that is not saved yet.')).toHaveCount(0);

  const open = () => page.getByRole('link', { name: 'Period 1', exact: true }).click();
  await open();
  await button(page, 'Add students').click();
  await paste(page).fill('Sam Le');
  await read(page, 1).fill('Sam Lee');
  await lockAndUnlock();
  await open();
  await expect(read(page, 1)).toHaveValue('Sam Lee');

  // Discarded on purpose, it does not come back.
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await lockAndUnlock();
  await open();
  await expect(button(page, 'Add students')).toBeVisible();
  await expect(paste(page)).toHaveCount(0);

  // Nor once it is added.
  await button(page, 'Add students').click();
  await expect(paste(page)).toHaveValue('');
  await paste(page).fill('Sam Lee');
  await button(page, 'Add to class').click();
  await expect(roster(page)).toHaveCount(3);
  await lockAndUnlock();
  await open();
  await expect(roster(page)).toHaveCount(3);
  await expect(paste(page)).toHaveCount(0);

  await goTo(page, 'Classes');
  await button(page, 'New class').click();
  await page.getByLabel('Class name').fill('Period 2');
  await page.keyboard.press('Escape');
  await button(page, 'Discard').click();
  await expect(heading(page, 'Classes')).toBeVisible();
  await expect(page.getByText('You have a new class that is not saved yet.')).toHaveCount(0);
});

test('a restored add-students form gives back the focus, and is still kept after a discard fails', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const open = async () => {
    await goTo(page, 'Classes');
    await page.getByRole('link', { name: 'Period 1', exact: true }).click();
  };
  const startAdding = async () => {
    await button(page, 'Add students').click();
    await paste(page).fill('Sam Le');
    await button(page, 'Lock').click();
    await unlock(page, 'correct horse');
    await open();
    await expect(paste(page)).toHaveValue('Sam Le');
  };
  await newClass(page, 'Period 1', 'Ana Ruiz', { first: true });
  await save(page, 'Period 1');

  await startAdding();
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await expect(button(page, 'Add students')).toBeFocused();

  await startAdding();
  // From here on a draft is refused, and it is counted how often one is sent.
  await app.evaluate(({ ipcMain }) => {
    (globalThis as any).draftsSent = 0;
    ipcMain.removeHandler('classes:setDraft');
    ipcMain.handle('classes:setDraft', () => {
      (globalThis as any).draftsSent++;
      return { ok: false, message: 'Something went wrong. Try again.' };
    });
  });
  const sent = () => app.evaluate(() => (globalThis as any).draftsSent as number);
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  expect(await sent()).toBe(1);
  await paste(page).fill('Sam Lee');
  await expect.poll(sent).toBe(2);
});

test('a new name for a student or a class is saved as it is typed, and a lock does not lose it', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await newClass(page, 'Period 1', 'Ana Ruiz\nBo Lind', { first: true });
  await save(page, 'Period 1');
  await newClass(page, 'Period 2', '');
  await save(page, 'Period 2');
  const lockAndReturn = async (name: string) => {
    await button(page, 'Lock').click();
    await unlock(page, 'correct horse');
    await goTo(page, 'Classes');
    await page.getByRole('link', { name, exact: true }).click();
  };

  await lockAndReturn('Period 1');
  await button(page, 'Rename Ana Ruiz').click();
  const name = page.getByLabel('Name', { exact: true });
  // Typed letter by letter, while the list puts the row in its new place.
  await name.fill('');
  await expect(page.getByText('Type a name. An empty name is not saved.')).toBeVisible();
  await name.pressSequentially('Ana Abbott', { delay: 120 });
  await expect(name).toBeFocused();
  await lockAndReturn('Period 1');
  await expect(roster(page)).toHaveText(['Ana Abbott', 'Bo Lind']);

  await button(page, 'Rename class').click();
  await page.getByLabel('Class name').fill('Period 2');
  await page.getByLabel('Class name').blur();
  await expect(page.getByRole('alert')).toHaveText('You already have a class with that name. Type another name.');
  await expect(heading(page, 'Period 1')).toBeVisible();
  await page.getByLabel('Class name').fill('');
  await expect(page.getByText('Type a name. An empty name is not saved.')).toBeVisible();
  await page.getByLabel('Class name').fill('Period 5');
  await lockAndReturn('Period 5');
  await expect(heading(page, 'Period 5')).toBeVisible();
});

test('Cancel puts back the names of a student and a class as they were', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await newClass(page, 'Period 2', '', { first: true });
  await save(page, 'Period 2');
  await newClass(page, 'Period 1', 'Ana Ruiz');
  await save(page, 'Period 1');
  const name = page.getByLabel('Name', { exact: true });
  const sorted = page.getByLabel('Sorted by (last name first)');
  const discard = async () => {
    await button(page, 'Cancel').click();
    await button(page, 'Discard changes').click();
  };

  await button(page, 'Rename Ana Ruiz').click();
  await name.fill('Ana Va');
  await name.blur();
  await expect(roster(page)).toHaveText(['Ana Va']);
  await discard();
  await expect(roster(page)).toHaveText(['Ana Ruiz']);
  await expect(button(page, 'Rename Ana Ruiz')).toBeFocused();

  await button(page, 'Rename Ana Ruiz').click();
  await name.fill('');
  await sorted.fill('Zed, Ana');
  await button(page, 'Done').click();
  await button(page, 'Rename Ana Ruiz').click();
  await expect(sorted).toHaveValue('Zed, Ana');
  await page.keyboard.press('Escape');

  await button(page, 'Rename class').click();
  await page.getByLabel('Class name').fill('Period');
  await page.getByLabel('Class name').blur();
  await expect(heading(page, 'Period')).toBeVisible();
  await page.getByLabel('Class name').fill('Period 2');
  await page.getByLabel('Class name').press('Escape');
  await button(page, 'Discard changes').click();
  await expect(heading(page, 'Period 1')).toBeVisible();
  await expect(page.getByLabel('Class name')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the code list puts names beside codes', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await loadPractice(page);
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Period 3 Biology', exact: true }).click();
  const code = await page.getByRole('listitem').filter({ hasText: 'Jordan Kim' }).locator('.code').innerText();
  await button(page, 'Print the code list').click();
  await expect.poll(() => lastPdfText(app).catch(() => '')).toContain(code);
  const text = await lastPdfText(app);
  expect(text).toContain('Jordan Kim');
  expect(text).toContain(PRACTICE_LINE);
});

test('a rename that cannot be opened can be closed', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await newClass(page, 'Period 1', 'Ana Ruiz', { first: true });
  await save(page, 'Period 1');
  await failWith(app, 'students:get', 'Something went wrong. Try again.');

  for (const close of [() => button(page, 'Cancel').click(), () => page.keyboard.press('Escape')]) {
    await button(page, 'Rename Ana Ruiz').click();
    await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
    await expect(button(page, 'Cancel')).toBeFocused();
    await close();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(button(page, 'Rename Ana Ruiz')).toBeFocused();
  }
});

test('Keep typing returns to the field of a new class and of names to add', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const keepTyping = async (field: ReturnType<Page['getByLabel']>) => {
    for (const leave of [() => page.keyboard.press('Escape'), () => button(page, 'Cancel').click()]) {
      await field.focus();
      await leave();
      await button(page, 'Keep typing').click();
      await expect(field).toBeFocused();
    }
  };
  await goTo(page, 'Classes');
  await button(page, 'New class').click();
  await page.getByLabel('Class name').fill('Period 1');
  await keepTyping(page.getByLabel('Class name'));
  await page.getByLabel('Names, one on a line').fill('Cy Zhou');
  await keepTyping(page.getByLabel('Names, one on a line'));
  await page.getByLabel('My school allows me to keep class records in this app').check();
  await button(page, 'Save class').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Period 1' })).toBeVisible();

  await button(page, 'Add students').click();
  await page.getByLabel('Names, one on a line').fill('Bo Lind');
  await keepTyping(page.getByLabel('Names, one on a line'));
});
