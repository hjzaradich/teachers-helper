import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, lastPdfText, setNow, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const ENZYMES = 'Enzymes and temperature';
const WHEN = /Friday, January 8.* at 3:00\sPM/;
const ON_PAGE = 'You have changes to this lab that are not saved yet';
const IN_LIST = 'You have a new lab that is not saved yet';
const LAB_CHANGED = 'The lab itself was changed after you began.';
const NOT_KEPT = 'What you type is not being kept at the moment. Save your changes so that you do not lose them.';
// Longer than anything waits before it is kept.
const A_WHILE = 1500;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const group = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const title = (page: Page) => page.getByLabel('Title', { exact: true });
const notice = (page: Page) => page.getByRole('region', { name: 'Not saved yet' });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const enzymesId = async (page: Page): Promise<string> =>
  (await invoke(page, 'labs:list')).find((lab: any) => lab.title === ENZYMES).id;
const keptTitle = async (page: Page, id: string | null) => (await invoke(page, 'labs:getEdit', { id }))?.draft.title;

const openLabs = async (page: Page) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Labs', level: 1 })).toBeVisible();
};
const openEnzymes = async (page: Page) => {
  await openLabs(page);
  await page.getByRole('link', { name: ENZYMES, exact: true }).click();
  await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
};
const editEnzymes = async (page: Page) => {
  await openEnzymes(page);
  await button(page, 'Edit').click();
  await expect(title(page)).toBeVisible();
};
const lockAndUnlock = async (page: Page) => {
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
};

/** Counts what is asked on a channel, and goes on as before. With `holdMs`, the answer comes that much later. */
const watch = (app: ElectronApplication, channel: string, holdMs = 0) =>
  app.evaluate(({ ipcMain }, [name, ms]) => {
    const answer = (ipcMain as any)._invokeHandlers.get(name);
    const calls = ((globalThis as any).calls ??= {});
    calls[name] = 0;
    ipcMain.removeHandler(name);
    ipcMain.handle(name, async (event, payload) => {
      calls[name] += 1;
      const reply = await answer(event, payload);
      await new Promise((resolve) => setTimeout(resolve, ms));
      return reply;
    });
  }, [channel, holdMs] as const);
const callsTo = (app: ElectronApplication, channel: string): Promise<number> =>
  app.evaluate((_, name) => (globalThis as any).calls[name], channel);

test('an edit comes back after a lock exactly as typed, and is gone once it is saved', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  const units = [{ id: 'u1', courseId: 'c1', name: 'Cells', missing: false, materials: [] }];
  await app.evaluate(({ ipcMain }, value) => {
    ipcMain.removeHandler('library:get');
    ipcMain.handle('library:get', () => ({ ok: true, value }));
  }, { available: true, courses: [{ id: 'c1', name: 'Biology', units }], looseFiles: 0 });
  const id = await enzymesId(page);

  await editEnzymes(page);
  await expect(notice(page)).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  await setNow(app, '2027-01-08T15:00');
  const tooLong = 'x'.repeat(250);
  await title(page).fill(tooLong);
  await page.getByLabel('Cost per group, in dollars').fill('0.');
  await page.getByLabel('Unit').selectOption('Biology: Cells');
  await button(page, 'Add hazard').click();
  const hazards = await page.getByRole('group', { name: /^Hazard \d+$/ }).count();
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  await setNow(app, '2027-01-08T15:20');

  await openEnzymes(page);
  await expect(page.getByText(ON_PAGE)).toContainText(WHEN);
  await button(page, 'Go on with your changes').click();
  await expect(notice(page)).toContainText(WHEN);
  await expect(notice(page)).not.toContainText(LAB_CHANGED);
  await expect(page.getByRole('heading', { name: 'Edit lab' })).toBeFocused();
  await expect(title(page)).toHaveValue(tooLong);
  await expect(page.getByLabel('Cost per group, in dollars')).toHaveValue('0.');
  await expect(page.getByLabel('Unit')).toHaveValue('u1');
  await expect(page.getByRole('group', { name: /^Hazard \d+$/ })).toHaveCount(hazards);

  // Only looking at it does not make it newer.
  await page.waitForTimeout(A_WHILE);
  expect((await invoke(page, 'labs:getEdit', { id })).keptAt).toBe(new Date('2027-01-08T15:00').toISOString());

  await title(page).fill('Shorter');
  await page.getByLabel('Unit').selectOption('No unit');
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Shorter', level: 1 })).toBeFocused();
  await expect(page.getByText(ON_PAGE)).toHaveCount(0);
  await page.waitForTimeout(A_WHILE);
  expect(await keptTitle(page, id)).toBeUndefined();
  await lockAndUnlock(page);
  await openLabs(page);
  await page.getByRole('link', { name: 'Shorter', exact: true }).click();
  await button(page, 'Edit').click();
  await expect(title(page)).toHaveValue('Shorter');
  await expect(notice(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a new lab comes back after a quit and after a crash, and the list says so', async ({ launchApp, relaunch }) => {
  let ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  await openLabs(ctx.page);
  await expect(ctx.page.getByText(IN_LIST)).toHaveCount(0);
  await button(ctx.page, 'New lab').click();
  await title(ctx.page).fill('Pond water');
  await ctx.page.waitForTimeout(1000);

  ctx = await relaunch();
  await unlock(ctx.page, PASSCODE);
  await openLabs(ctx.page);
  await expect(ctx.page.getByText(IN_LIST)).toBeVisible();
  await button(ctx.page, 'Go on with it').click();
  await expect(title(ctx.page)).toHaveValue('Pond water');
  await title(ctx.page).fill('Pond water, twice');
  await ctx.page.waitForTimeout(1200);
  ctx.app.process().kill('SIGKILL');

  ctx = await launchApp();
  await unlock(ctx.page, PASSCODE);
  await openLabs(ctx.page);
  await button(ctx.page, 'New lab').click();
  await expect(notice(ctx.page)).toBeVisible();
  await expect(title(ctx.page)).toHaveValue('Pond water, twice');
  await button(ctx.page, 'Save').click();
  await expect(ctx.page.getByRole('heading', { name: 'Pond water, twice', level: 1 })).toBeVisible();
  await openLabs(ctx.page);
  await expect(ctx.page.getByText(IN_LIST)).toHaveCount(0);
  await button(ctx.page, 'New lab').click();
  await expect(title(ctx.page)).toHaveValue('');
});

test('it is kept while she types on, and dropped once every change is undone', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { page } = ctx;
  const id = await enzymesId(page);
  await editEnzymes(page);
  await title(page).press('End');
  let typing = true;
  const typed = title(page).pressSequentially('abcdefghijklmnopqrstuvwxyz', { delay: 100 }).then(() => (typing = false));
  await expect.poll(() => keptTitle(page, id), { timeout: 1500, intervals: [50] }).toMatch(/temperaturea/);
  const early = await keptTitle(page, id);
  await expect.poll(() => keptTitle(page, id), { timeout: 1200, intervals: [50] }).not.toBe(early);
  expect(typing).toBe(true);
  await typed;
  await title(page).fill(ENZYMES);
  await expect.poll(() => keptTitle(page, id), { timeout: 500 }).toBeUndefined();

  // Undone and left before anything would be kept: still nothing stays behind.
  await title(page).fill('Changed');
  await title(page).fill(ENZYMES);
  await button(page, 'Cancel').click();
  await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
  await page.waitForTimeout(A_WHILE);
  expect(await keptTitle(page, id)).toBeUndefined();
});

test('leaving without saving drops it, and nothing late brings it back', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { page } = ctx;
  const id = await enzymesId(page);
  await editEnzymes(page);
  for (const wait of [1000, 0]) {
    await title(page).fill('Changed');
    await page.waitForTimeout(wait);
    await title(page).fill('Changed again');
    await button(page, 'Cancel').click();
    await button(page, 'Leave without saving').click();
    await expect(page.getByRole('heading', { name: ENZYMES, level: 1 })).toBeVisible();
    await page.waitForTimeout(A_WHILE);
    expect(await keptTitle(page, id)).toBeUndefined();
    await expect(page.getByText(ON_PAGE)).toHaveCount(0);
    await button(page, 'Edit').click();
    await expect(title(page)).toHaveValue(ENZYMES);
  }
});

test('typing on while it saves is kept for the saved lab, and a save that fails goes on keeping', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
  await openLabs(page);
  await button(page, 'New lab').click();
  await title(page).fill(' Pond water ');
  await page.getByLabel('Students per group').fill('many');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect.poll(() => keptTitle(page, null)).toBe(' Pond water ');

  await page.getByLabel('Students per group').fill('4');
  await watch(app, 'labs:save', A_WHILE);
  await button(page, 'Save').click();
  await expect.poll(() => callsTo(app, 'labs:save')).toBe(1);
  await title(page).fill('Pond water, later');
  const heading = page.getByRole('heading', { name: 'Pond water', level: 1 });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription('Saved. What you typed while it was being saved is not in it yet.');
  await expect(page.getByText(ON_PAGE)).toBeVisible();
  expect(await keptTitle(page, null)).toBeUndefined();
  await button(page, 'Go on with your changes').click();
  await expect(title(page)).toHaveValue('Pond water, later');
  await expect(notice(page)).not.toContainText(LAB_CHANGED);

  // Typed and taken back is nothing typed.
  await button(page, 'Save').click();
  await expect.poll(() => callsTo(app, 'labs:save')).toBe(2);
  await title(page).fill('x');
  await title(page).fill('Pond water, later');
  await expect(page.getByRole('heading', { name: 'Pond water, later', level: 1 })).toHaveAccessibleDescription('Saved.');
  await expect(page.getByText(ON_PAGE)).toHaveCount(0);

  await failWith(app, 'labs:save', 'Stop here.');
  await watch(app, 'labs:keepEdit');
  await button(page, 'Edit').click();
  await title(page).fill('Algae');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('Stop here.');
  await expect.poll(() => callsTo(app, 'labs:keepEdit')).toBe(1);
});

for (const outcome of ['fails', 'works']) {
  test(`leaving while it saves is final, also if the save then ${outcome}`, async ({ launchApp }) => {
    const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
    const id = await enzymesId(page);
    if (outcome === 'fails') await failWith(app, 'labs:save', 'Stop here.');
    await watch(app, 'labs:save', 2000);
    await editEnzymes(page);
    await title(page).fill('Changed');
    await button(page, 'Save').click();
    await title(page).fill('Changed again');
    await goTo(page, 'Settings');
    await button(page, 'Leave without saving').click();
    const settings = page.getByRole('heading', { name: 'Settings', level: 1 });
    await expect(settings).toBeVisible();
    await page.waitForTimeout(2000 + A_WHILE);
    expect(await keptTitle(page, id)).toBeUndefined();
    await expect(settings).toBeVisible(); // the late answer does not take her away from it
  });
}

test('the unit she picked is not dropped without a word while the units cannot be listed', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
  const id = await enzymesId(page);
  const { content } = await invoke(page, 'labs:get', { id });
  const from = { ...content, periods: { min: '1', max: '2' }, studentsPerGroup: '4', costPerGroup: '0.75',
    equipment: [], materials: [], prepSteps: [] };
  await failWith(app, 'library:get', 'The units cannot be listed.');
  await invoke(page, 'labs:keepEdit', { id, edit: { draft: { ...from, title: 'Hers' }, pickedUnit: 'u1', from } });
  await editEnzymes(page);
  await expect(page.getByLabel('Unit')).toHaveCount(0);
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('That unit is no longer there. Choose another one.');
  await expect(title(page)).toHaveValue('Hers');
  expect(await invoke(page, 'labs:getEdit', { id })).toMatchObject({ pickedUnit: 'u1', draft: { title: 'Hers' } });

  // Once they are listed and it is not among them, the lab stays where it is.
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    ipcMain.removeHandler('library:get');
    ipcMain.handle('library:get', () => {
      (globalThis as any).listed = true;
      return { ok: true, value: { available: true, courses: [], looseFiles: 0 } };
    });
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('data:changed', { tables: ['unit'] });
  });
  await expect.poll(() => app.evaluate(() => (globalThis as any).listed)).toBe(true);
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Hers', level: 1 })).toBeVisible();
  expect((await invoke(page, 'labs:get', { id })).unitId).toBeNull();
});

test('discarding asks first, then shows the lab as it is saved', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { page } = ctx;
  const id = await enzymesId(page);
  await editEnzymes(page);
  await title(page).fill('Changed');
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  await editEnzymes(page);
  const discard = button(page, 'Discard these changes');
  await discard.click();
  await expect(button(page, 'Keep them')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(discard).toBeFocused();
  await expect(title(page)).toHaveValue('Changed');
  await title(page).fill('Changed again');
  await discard.click();
  await button(page, 'Discard changes').click();
  await expect(title(page)).toHaveValue(ENZYMES);
  await expect(title(page)).toBeFocused();
  await expect(notice(page)).toHaveCount(0);
  await page.waitForTimeout(A_WHILE);
  expect(await keptTitle(page, id)).toBeUndefined();
  await title(page).fill('Afresh'); // and it is kept again
  await expect.poll(() => keptTitle(page, id)).toBe('Afresh');
  await title(page).fill(ENZYMES);
  await button(page, 'Cancel').click(); // nothing to ask about

  await openLabs(page);
  await button(page, 'New lab').click();
  await title(page).fill('Pond water');
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  await openLabs(page);
  await button(page, 'Go on with it').click();
  await discard.click();
  await button(page, 'Discard changes').click();
  await expect(title(page)).toHaveValue('');
  await openLabs(page);
  await expect(page.getByText(IN_LIST)).toHaveCount(0);
});

test('it says so if the lab was changed since she began', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { page } = ctx;
  const id = await enzymesId(page);
  await editEnzymes(page);
  await title(page).fill('Hers');
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  const { draft, pickedUnit, from } = await invoke(page, 'labs:getEdit', { id });
  const { content } = await invoke(page, 'labs:get', { id });
  await invoke(page, 'labs:save', { id, content: { ...content, topic: 'Changed elsewhere' }, unitId: null });
  await invoke(page, 'labs:keepEdit', { id, edit: { draft, pickedUnit, from } });
  await editEnzymes(page);
  await expect(notice(page)).toContainText(LAB_CHANGED);
  await expect(notice(page)).toContainText('Saving replaces the lab with what is on this screen.');
  // Still so after she has typed more and come back once more.
  await page.getByLabel('Driving question').fill('Why?');
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  await editEnzymes(page);
  await expect(notice(page)).toContainText(LAB_CHANGED);
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Hers', level: 1 })).toBeVisible();
  const saved = (await invoke(page, 'labs:get', { id })).content;
  expect(saved).toMatchObject({ title: 'Hers', topic: content.topic, drivingQuestion: 'Why?' });
});

test('an edit that is undone down to the lab of today leaves nothing of the one before', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { page } = ctx;
  const id = await enzymesId(page);
  await editEnzymes(page);
  await title(page).fill('Hers');
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  const { draft, from } = await invoke(page, 'labs:getEdit', { id });
  await invoke(page, 'labs:keepEdit', { id, edit: { draft, from: { ...from, topic: 'Another topic' } } });
  await editEnzymes(page);
  await expect(notice(page)).toContainText(LAB_CHANGED);
  await title(page).fill(ENZYMES);
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(() => keptTitle(page, id)).toBeUndefined();
  // What she types now began from the lab as it is.
  await title(page).fill('Afresh');
  await expect.poll(() => keptTitle(page, id)).toBe('Afresh');
  await lockAndUnlock(page);
  await editEnzymes(page);
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).not.toContainText(LAB_CHANGED);
});

test('with an unfinished edit, the saved lab prints and its safety check stays', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
  const id = await enzymesId(page);
  await invoke(page, 'labs:setVerified', { id, verified: true });
  for (const { key } of await invoke(page, 'labs:safetySteps')) {
    await invoke(page, 'labs:confirmSafety', { id, step: key, confirmed: true });
  }
  const before = await invoke(page, 'labs:get', { id });
  await editEnzymes(page);
  await page.getByLabel('Driving question').fill('Unfinished question');
  await group(page, 'Hazard 1').getByLabel('What students do about it').fill('Unfinished precaution');
  await page.waitForTimeout(1000);
  await lockAndUnlock(page);
  await openEnzymes(page);
  await expect(page.getByText(ON_PAGE)).toContainText('They are not on this page or in what you print.');
  await button(page, 'Print handout').click();
  await expect.poll(() => lastPdfText(app).catch(() => '')).toContain(before.content.drivingQuestion);
  expect(await lastPdfText(app)).not.toContain('Unfinished');
  expect(await invoke(page, 'labs:get', { id })).toEqual(before);

  await button(page, 'Delete').click();
  await button(page, 'Delete lab').click();
  await expect(page.getByRole('heading', { name: 'Labs', level: 1 })).toBeVisible();
  expect(await keptTitle(page, id)).toBeUndefined();
});

test('if it cannot be kept she is told once, and can type on and save', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
  await failWith(app, 'labs:keepEdit', 'No.');
  await editEnzymes(page);
  await title(page).fill('Changed');
  await expect(page.getByRole('alert')).toHaveText(NOT_KEPT);
  await expect(title(page)).toBeFocused();
  await page.getByRole('alert').evaluate((element) => { (window as any).told = element; });
  await title(page).pressSequentially(' again and again', { delay: 100 });
  await expect(title(page)).toHaveValue('Changed again and again');
  // The same element: one that is put in anew would be read out again.
  expect(await page.getByRole('alert').evaluate((element) => element === (window as any).told)).toBe(true);
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Changed again and again', level: 1 })).toBeVisible();
});

test('what could not be kept is tried again by itself, less and less often', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE); const { app, page } = ctx;
  const id = await enzymesId(page);
  await app.evaluate(({ ipcMain }) => {
    (globalThis as any).keepEdit = (ipcMain as any)._invokeHandlers.get('labs:keepEdit');
  });
  await failWith(app, 'labs:keepEdit', 'No.');
  await watch(app, 'labs:keepEdit');
  await editEnzymes(page);
  await title(page).fill('Changed');
  await expect(page.getByRole('alert')).toHaveText(NOT_KEPT);
  await page.waitForTimeout(6000); // it tries 0.7, 2.1, 4.9 and 10.5 seconds after she typed
  expect(await callsTo(app, 'labs:keepEdit')).toBe(3);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('labs:keepEdit');
    ipcMain.handle('labs:keepEdit', (globalThis as any).keepEdit);
  });
  await expect.poll(() => keptTitle(page, id), { timeout: 12_000 }).toBe('Changed');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
