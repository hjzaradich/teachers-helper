// Asking Claude for questions, and for slides from an outline that she has approved.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import type { HandoffInvoke, HandoffView } from '../src/shared/contract/handoff';
import type { LessonOutline } from '../src/shared/draft-formats';
import { requestSchema } from '../src/main/handoff/formats';
import { sampleAnswer } from '../src/main/handoff/samples';
import { resolvePaths } from '../src/main/paths';
import type { Db } from '../src/main/vault/db';
import { Vault } from '../src/main/vault/vault';
import { completeFirstRun, expect, goTo, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const NO_OUTLINE = 'You have no lesson outline yet, and slides are made from one.';
const GONE = 'The outline that you chose is no longer there. Choose another one.';
const twoDays = (sampleAnswer('lesson-outline')!.jobs[0] as unknown as { output: LessonOutline }).output;
const oneDay: LessonOutline = { ...twoDays, title: 'Foam and heat', days: [{ ...twoDays.days[0]!, title: 'Heat' }] };

const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const add = (page: Page) => button(page, 'Add to the outbox');
const outlineMenu = (page: Page) => page.getByLabel('Lesson outline');
const dayMenu = (page: Page) => page.getByLabel('Slides for');
const unitMenu = (page: Page) => page.getByLabel('Your unit');
const optionsOf = (menu: ReturnType<typeof outlineMenu>) => menu.getByRole('option').allTextContents();
const chosen = (menu: ReturnType<typeof outlineMenu>) => menu.evaluate((element: HTMLSelectElement) => element.selectedOptions[0]!.text);

/** Presses Tab until something has the focus, as she would without a mouse. */
async function tabTo(page: Page, target: ReturnType<typeof button>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('Tab does not lead there');
}

async function addUnit(page: Page, name: string): Promise<string> {
  const { courses } = await invoke<{ courses: { id: string }[] }>(page, 'library:get');
  const courseId = courses[0]?.id ?? (await invoke<{ id: string }>(page, 'library:addCourse', { name: 'Biology' })).id;
  return (await invoke<{ id: string }>(page, 'library:addUnit', { courseId, name })).id;
}

/** Writes to the data of an app that is not running, the way the app itself does. */
async function write(userDataDir: string, documentsDir: string, fn: (db: Db) => void): Promise<void> {
  const vault = new Vault(resolvePaths(userDataDir, documentsDir));
  expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
  vault.write(fn, []);
  await vault.lock();
}

const saveOutline = (db: Db, id: string, content: LessonOutline, unitId: string | null) =>
  db.run("INSERT OR REPLACE INTO lesson_outline(id, unit_id, title, content, created_at, updated_at) VALUES(?, ?, ?, ?, 'then', 'now')",
    [id, unitId, content.title, JSON.stringify(content)]);

/** Has the app answer otherwise on a channel, and tell its windows that the outlines changed. */
const answer = (app: ElectronApplication, channel: string, value: unknown) =>
  app.evaluate(({ ipcMain, BrowserWindow }, [name, value]) => {
    ipcMain.removeHandler(name);
    ipcMain.handle(name, () => ({ ok: true, value }));
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('data:changed', { tables: ['lesson_outline'] });
  }, [channel, value] as const);

function sentJobs(documentsDir: string) {
  const requests = path.join(documentsDir, "Teacher's Helper", 'Claude hand-off', 'requests');
  const batches = readdirSync(requests).filter((name) => !name.startsWith('.'));
  expect(batches).toHaveLength(1);
  return requestSchema.parse(JSON.parse(readFileSync(path.join(requests, batches[0]!, 'request.json'), 'utf8'))).jobs;
}

test('questions are asked for from a unit, looked at and sent, by keyboard alone', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const unit = await addUnit(page, 'Transport');
  await open(page, `/teaching/units/${unit}`);
  await tabTo(page, link(page, 'Ask Claude for questions'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ask Claude for questions')).toBeFocused();
  await expect(page.getByText('Claude sees what you type here. Do not put in anything about a student.')).toBeVisible();
  const [name, topic] = [page.getByLabel('Name of the unit'), page.getByLabel('Topic')];
  const [hooks, checkIns] = [page.getByLabel('Opening questions'), page.getByLabel('Check-in questions')];
  await expect(name).toHaveValue('Transport');
  await expect(hooks).toHaveValue('3');
  await expect(hooks).toHaveAccessibleDescription(/0 to 20\.$/);
  await expect(checkIns).toHaveValue('8');
  await expect(checkIns).toHaveAccessibleDescription(/0 to 30\.$/);
  await expect(topic).toHaveAccessibleDescription(/Up to 500 characters\.$/);

  await name.fill(' ');
  await add(page).press('Enter');
  const neither = '“Topic” and “Name of the unit” are both empty. Fill in one of them.';
  await expect(page.getByRole('alert')).toHaveText(neither);
  await expect(topic).toBeFocused();
  await expect(topic).toHaveAccessibleDescription(new RegExp(neither));
  await page.keyboard.type('Osmosis');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await hooks.fill('0');
  await checkIns.fill('0');
  await add(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('“Opening questions” and “Check-in questions” are both 0. Ask for at least one.');
  await expect(hooks).toBeFocused();
  await checkIns.fill('5');
  await tabTo(page, add(page));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for questions, in Transport.')).toBeVisible();
  await link(page, 'Change').press('Enter');
  await expect(heading(page, 'Change your request for questions')).toBeFocused();
  await expect(topic).toHaveValue('Osmosis');
  await expect(hooks).toHaveValue('0');
  await expect(checkIns).toHaveValue('5');
  await hooks.fill('2');
  await button(page, 'Save the change').press('Enter');
  await button(page, 'Send to Claude…').press('Enter');
  await expect(heading(page, 'What Claude gets')).toBeFocused();
  await tabTo(page, button(page, 'Send'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  expect(sentJobs(documentsDir)).toMatchObject([
    { type: 'question-set', title: 'Osmosis', input: { unit: '', topic: 'Osmosis', hooks: 2, checkIns: 5, notes: '' } },
  ]);
});

test('without an outline, the form for slides leads to asking for one, in the same unit', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const unit = await addUnit(page, 'Transport');
  await open(page, `/teaching/units/${unit}`);
  await link(page, 'Ask Claude for slides').press('Enter');
  await expect(heading(page, 'Ask Claude for slides')).toBeFocused();
  await expect(page.getByText(NO_OUTLINE)).toBeVisible();
  await expect(add(page)).toHaveCount(0);
  await tabTo(page, link(page, 'Ask Claude for a lesson outline'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ask Claude for a lesson outline')).toBeFocused();
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Transport');

  // One that she came from and that is gone is not the same as having none yet.
  await open(page, '/claude-drafts/ask/slide-deck?outline=gone');
  await expect(page.getByText('The outline that you chose is no longer there, and you have no other one.')).toBeVisible();
  // And once there is one, she can go on.
  await answer(app, 'outlines:list', [{ id: 'o1', unitId: unit, title: 'Osmosis', updatedAt: 'now' }]);
  await expect(page.getByText(GONE)).toBeVisible();
  await outlineMenu(page).selectOption({ label: 'Osmosis (Biology: Transport)' });
  await expect(page.getByText(GONE)).toHaveCount(0);
  await expect(chosen(unitMenu(page))).resolves.toBe('Biology: Transport');
});

test('slides are asked for from an outline, for one day, and the outline that goes is the saved one', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const first = await launchApp(); await completeFirstRun(first, PASSCODE);
  const units = { enzymes: await addUnit(first.page, 'Enzymes'), transport: await addUnit(first.page, 'Transport') };
  const quit = () => Promise.all(appProcess.running.splice(0).map((app) => app.close()));
  await quit();
  await write(userDataDir, documentsDir, (db) => {
    saveOutline(db, 'o1', twoDays, units.transport);
    saveOutline(db, 'o2', oneDay, units.enzymes);
    saveOutline(db, 'o3', { ...oneDay, title: 'A loose one' }, null);
  });
  const second = await relaunch(); await unlock(second.page, PASSCODE);
  let { page } = second;
  const osmosis = `${twoDays.title} (Biology: Transport)`;
  await open(page, '/claude-drafts/ask/slide-deck');
  await expect(outlineMenu(page)).toHaveValue('');
  expect(await optionsOf(outlineMenu(page))).toEqual(['Choose an outline', 'A loose one', 'Foam and heat (Biology: Enzymes)', osmosis]);
  await add(page).click();
  await expect(page.getByRole('alert')).toHaveText('“Lesson outline” is not chosen yet.');
  await expect(outlineMenu(page)).toBeFocused();
  await expect(outlineMenu(page)).toHaveAccessibleDescription(/is not chosen yet\.$/);

  // From a unit, its own come first.
  await open(page, `/claude-drafts/ask/slide-deck?unit=${units.transport}`);
  await expect.poll(() => optionsOf(outlineMenu(page))).toEqual(['Choose an outline', osmosis, 'A loose one', 'Foam and heat (Biology: Enzymes)']);
  await expect(outlineMenu(page)).toHaveValue('');
  expect(await chosen(unitMenu(page))).toBe('Biology: Transport');

  // The menu keeps the focus, so that she can go on with the keys. An arrow key would open it on a Mac.
  await outlineMenu(page).focus();
  await outlineMenu(page).selectOption('o1');
  await expect(outlineMenu(page)).toHaveValue('o1');
  await expect(outlineMenu(page)).toBeFocused();
  expect(await chosen(dayMenu(page))).toBe('All days');
  await expect.poll(() => optionsOf(dayMenu(page))).toEqual(['All days', ...twoDays.days.map(({ title }) => title)]);
  await dayMenu(page).selectOption('2');
  // Another outline does not keep the day, and brings its own unit.
  await outlineMenu(page).selectOption('o2');
  await expect.poll(() => optionsOf(dayMenu(page))).toEqual(['All days', 'Day 1: Heat']);
  await expect(dayMenu(page)).toHaveValue('');
  expect(await chosen(unitMenu(page))).toBe('Biology: Enzymes');
  // One without a unit, or none at all, leaves the unit that is there.
  for (const none of ['o3', '']) {
    await outlineMenu(page).selectOption(none);
    expect(await chosen(unitMenu(page))).toBe('Biology: Enzymes');
  }

  // By the address, as from the page of an outline.
  await goTo(page, 'Today');
  await open(page, '/claude-drafts/ask/slide-deck?outline=o1');
  await expect(outlineMenu(page)).toHaveValue('o1');
  expect(await chosen(unitMenu(page))).toBe('Biology: Transport');
  await expect(outlineMenu(page)).toHaveAccessibleDescription('Claude gets it as it is when you add this request.');
  await expect.poll(() => optionsOf(dayMenu(page))).toHaveLength(3);
  await dayMenu(page).selectOption('2');
  const most = page.getByLabel('Most slides');
  await expect(most).toHaveValue('');
  await expect(most).toHaveAccessibleDescription(/3 to 40\.$/);
  await most.fill('2');
  await add(page).click();
  await expect(page.getByRole('alert')).toHaveText('“Most slides” needs to be a whole number from 3 to 40, or empty.');
  await most.fill('12');
  await add(page).press('Enter');
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for slides, in Transport.')).toBeVisible();

  // The page of what goes has all of the outline.
  await link(page, 'See what Claude gets').click();
  const told = page.locator('.ask-told');
  for (const { question, answer: text } of twoDays.days.flatMap((day) => day.segments).flatMap((part) => part.checkIns)) {
    await expect(told).toContainText(question);
    await expect(told).toContainText(text);
  }
  await expect(page.getByRole('term').filter({ hasText: /^Day/ })).toHaveText(twoDays.days.map(({ title }) => title));
  await expect(page.getByRole('definition').filter({ hasText: /^day 2$/ })).toBeVisible();

  // It is edited since, to one day. The request stays, and a change of it takes the new one.
  await quit();
  await write(userDataDir, documentsDir, (db) => saveOutline(db, 'o1', { ...oneDay, title: 'Osmosis in one day' }, units.transport));
  const third = await relaunch(); await unlock(third.page, PASSCODE);
  ({ page } = third);
  await goTo(page, 'Claude drafts');
  await expect(page.getByRole('heading', { level: 3 })).toHaveText([`${twoDays.title}, day 2`]);
  await link(page, 'Change').click();
  await expect(page.getByText('Claude gets it as it is when you save the change.')).toBeVisible();
  await expect(dayMenu(page)).toHaveValue('2');
  await expect(dayMenu(page)).toHaveAccessibleDescription('The outline has no day 2 any more. Choose the day again.');
  await button(page, 'Save the change').click();
  const noDay = '“Slides for” is a day that the outline no longer has. Choose another one.';
  await expect(page.getByRole('alert')).toHaveText(noDay);
  await expect(dayMenu(page)).toBeFocused();
  await expect(dayMenu(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(dayMenu(page)).toHaveAccessibleDescription(new RegExp(noDay));
  await dayMenu(page).selectOption('');
  expect(await optionsOf(dayMenu(page))).toEqual(['All days', 'Day 1: Heat']);
  await button(page, 'Save the change').click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Osmosis in one day']);
  await button(page, 'Send to Claude…').click();
  await button(page, 'Send').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  expect(sentJobs(documentsDir)).toMatchObject([
    { type: 'slide-deck', input: { outline: { title: 'Osmosis in one day' }, day: null, maxSlides: 12, notes: '' } },
  ]);
});

test('an outline that is gone is said to be, and an unfinished edit of one too', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const first = await launchApp(); await completeFirstRun(first, PASSCODE);
  await Promise.all(appProcess.running.splice(0).map((app) => app.close()));
  await write(userDataDir, documentsDir, (db) => {
    saveOutline(db, 'o1', twoDays, null);
    saveOutline(db, 'o2', oneDay, null);
  });
  const { app, page } = await relaunch(); await unlock(page, PASSCODE);
  const unfinished = 'This outline has an edit that is not finished. Claude gets the last whole version.';
  await open(page, '/claude-drafts/ask/slide-deck?outline=o1');
  await expect.poll(() => optionsOf(dayMenu(page))).toHaveLength(3);
  await expect(page.getByText(unfinished)).toHaveCount(0);
  const outline = await invoke<object>(page, 'outlines:get', { id: 'o1' });
  await answer(app, 'outlines:get', { ...outline, unfinished: { title: '' } });
  await expect(page.getByText(unfinished)).toBeVisible();
  await expect(outlineMenu(page)).toHaveAccessibleDescription(new RegExp(unfinished));
  await add(page).click();
  const [job] = (await expect(heading(page, 'Claude drafts')).toBeFocused(), (await invoke<HandoffView>(page, 'handoff:get')).outbox);
  expect(await invoke<HandoffInvoke['handoff:getAsk'][1]>(page, 'handoff:getAsk', { jobId: job!.id })).toEqual({
    ask: { type: 'slide-deck', unitId: null, outlineId: 'o1', day: null, maxSlides: null, notes: '' }, files: [],
  });

  await answer(app, 'outlines:list', [{ id: 'o2', unitId: null, title: 'Foam and heat', updatedAt: 'now' }]);
  await link(page, 'Change').click();
  await expect(page.getByText(GONE)).toBeVisible();
  expect(await chosen(outlineMenu(page))).toBe('An outline that is no longer there');
  await expect(dayMenu(page)).toHaveCount(0);
  await button(page, 'Save the change').click();
  await expect(page.getByRole('alert')).toHaveText('“Lesson outline” is no longer there. Choose another one.');
  await expect(outlineMenu(page)).toBeFocused();
  await outlineMenu(page).selectOption('o2');
  expect(await optionsOf(outlineMenu(page))).toEqual(['Choose an outline', 'Foam and heat']);
  await button(page, 'Save the change').click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Foam and heat']);
});

test('slides keep the notes but not the outline when she comes from another unit', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const [enzymes, transport] = [await addUnit(page, 'Enzymes'), await addUnit(page, 'Transport')];
  await answer(app, 'outlines:list', [
    { id: 'o1', unitId: transport, title: 'Osmosis', updatedAt: 'now' }, { id: 'o2', unitId: enzymes, title: 'Foam', updatedAt: 'now' },
  ]);
  await open(page, '/claude-drafts/ask/slide-deck?outline=o1');
  await page.getByLabel('Anything else').fill('Few words.');
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/slide-deck?unit=${transport}`);
  await expect(outlineMenu(page)).toHaveValue('o1');
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/slide-deck?unit=${enzymes}`);
  await expect(outlineMenu(page)).toHaveValue('');
  expect(await chosen(unitMenu(page))).toBe('Biology: Enzymes');
  await expect(page.getByLabel('Anything else')).toHaveValue('Few words.');
  await goTo(page, 'Today');
  await open(page, '/claude-drafts/ask/slide-deck?outline=o2');
  await expect(outlineMenu(page)).toHaveValue('o2');
  await expect(page.getByLabel('Anything else')).toHaveValue('Few words.');
});
