import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import type { LessonOutline } from '../src/shared/draft-formats';
import { addDraft, addJob, makeBatch, markJob } from '../src/main/features/handoff/store';
import { lessonOutlineJob, type LessonOutlineInput } from '../src/main/handoff/lesson-outline';
import { sampleAnswer, sampleRequests } from '../src/main/handoff/samples';
import { resolvePaths } from '../src/main/paths';
import { Vault } from '../src/main/vault/vault';
import { expectOnTop } from './plans-sticky';
import { completeFirstRun, expect, failWith, goTo, lastPdfText, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const LAST_WHOLE = 'Printing and slides use the last complete version.';
const [answer] = sampleAnswer('lesson-outline')!.jobs;
const outline = (answer.status === 'done' ? answer.output : null) as LessonOutline;
const input = sampleRequests()['lesson-outline']!.jobs[0]!.input as LessonOutlineInput;

type Fixtures = Pick<Parameters<Parameters<typeof test>[2]>[0], 'launchApp' | 'relaunch' | 'appProcess' | 'userDataDir' | 'documentsDir'>;
type Ctx = { app: ElectronApplication; page: Page };

const button = (within: Page | Locator, name: string) => within.getByRole('button', { name, exact: true });
const group = (within: Page | Locator, name: string) => within.getByRole('group', { name, exact: true });
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const part = (page: Page, day: number, n: number) => group(group(page, `Day ${day}`), `Part ${n}`);
const notice = (page: Page) => page.getByRole('status').filter({ hasText: LAST_WHOLE });
const titleField = (page: Page) => page.getByRole('region', { name: 'About this lesson' }).getByLabel('Title', { exact: true });
const openUnit = async (page: Page) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Cell transport', exact: true }).click();
};
const openOutline = async (page: Page, title = outline.title) => {
  await openUnit(page);
  await page.getByRole('region', { name: 'Outlines and questions' }).getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeFocused();
};
const printed = async ({ app, page }: Ctx, name = 'Print') => {
  const count = () => app.evaluate(() => (globalThis as any).__thTest.pdfs.length as number);
  const before = await count();
  await button(page, name).click();
  await expect.poll(count).toBe(before + 1);
  // A PDF breaks lines where it likes, and has another character for the dash of a range.
  return (await lastPdfText(app)).replace(/\s+/g, ' ');
};

/** The app with the sample draft waiting in the unit Cell transport. */
async function withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir }: Fixtures): Promise<Ctx> {
  const first = await launchApp(); await completeFirstRun(first, PASSCODE);
  const { id: courseId } = await invoke<{ id: string }>(first.page, 'library:addCourse', { name: 'Biology' });
  const { id: unitId } = await invoke<{ id: string }>(first.page, 'library:addUnit', { courseId, name: 'Cell transport' });
  await Promise.all(appProcess.running.splice(0).map((app) => app.close()));
  const vault = new Vault(resolvePaths(userDataDir, documentsDir));
  expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
  vault.write((db) => {
    const now = new Date();
    const job = lessonOutlineJob('outline-1', 'Lesson outline: osmosis', input);
    addJob(db, { ask: { type: 'lesson-outline', unitId, input, materialIds: [] }, job, files: [] }, now);
    makeBatch(db, [job.id], '/hand-off', now);
    markJob(db, job.id, 'answered', now);
    addDraft(db, { jobId: job.id, content: outline, note: '' }, now);
  }, []);
  await vault.lock();
  const ctx = await relaunch(); await unlock(ctx.page, PASSCODE);
  return ctx;
}

/** Approves it and opens what it became. */
async function withOutline(fixtures: Fixtures): Promise<Ctx> {
  const ctx = await withDraft(fixtures);
  const [draft] = await invoke<{ id: string }[]>(ctx.page, 'drafts:list');
  await invoke(ctx.page, 'drafts:approve', { id: draft!.id });
  await openOutline(ctx.page);
  return ctx;
}

test('a draft is approved into its unit, changed, and printed as it was typed', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const ctx = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const { page } = ctx;
  await openUnit(page);
  await expect(page.getByText('Lesson outlines and question sets that you approve will be listed here.')).toBeVisible();
  const [draft] = await invoke<{ id: string }[]>(page, 'drafts:list');
  await page.evaluate((id) => { window.location.hash = `/claude-drafts/${id}`; }, draft!.id);
  await button(page, 'Approve').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  // To be read: no fields.
  await expect(page.getByText('50 of 50 minutes')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: '5–17 min · Activity · Paper model 1: particles spreading out' })).toBeVisible();
  await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);

  await openOutline(page);
  await expect(page.getByLabel('Unit', { exact: true })).toHaveValue(/.+/);
  const day = group(page, 'Day 1');
  await expect(day.getByText('50 of 50 minutes', { exact: true })).toBeVisible();
  const first = part(page, 1, 1);
  await first.getByLabel('Minutes').fill('10');
  await expect(day.getByText('55 of 50 minutes, 5 over')).toBeVisible();
  await expect(group(page, 'Day 2').getByText('50 of 50 minutes', { exact: true })).toBeVisible();
  await expect(part(page, 1, 2).getByText('Minutes 10 to 22')).toBeVisible();
  await first.getByLabel('Title').fill('A puddle under the salad');
  const text = await printed(ctx);
  expect(text).toMatch(/ 0.?10 min · Hook · A puddle under the salad/);
  expect(text).toMatch(/ 10.?22 min · Activity/);

  // Pressed without leaving the field, as a screen reader can.
  await first.getByLabel('Title').fill('The salad again');
  await button(page, 'Save as PDF').dispatchEvent('click');
  await expect.poll(() => lastPdfText(ctx.app)).toContain('The salad again');
  await expect(notice(page)).toHaveCount(0);

  await expect(page.getByRole('link', { name: 'Ask Claude for slides' })).toHaveAttribute('href', /outline=[\w-]+&unit=[\w-]+$/);
  await page.getByRole('link', { name: 'Ask Claude for slides' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ask Claude for slides' })).toBeFocused();
});

test('what she types is there after a lock, and an unfinished edit leaves the last complete version to print', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const ctx = await withOutline({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const { app, page } = ctx;
  await part(page, 2, 1).getByLabel('You do').fill('Hold up a glass of water.');
  // Two lines that are not things yet, and one that is.
  await part(page, 2, 1).getByLabel('Needed, one thing on each line').fill('Board\n\nGlass of water\n');
  await expect(part(page, 2, 1).getByLabel('Needed, one thing on each line')).toHaveValue('Board\n\nGlass of water\n');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openOutline(page);
  await expect(part(page, 2, 1).getByLabel('You do')).toHaveValue('Hold up a glass of water.');
  await expect(part(page, 2, 1).getByLabel('Needed, one thing on each line')).toHaveValue('Board\nGlass of water');

  // A lock from the menu, with the cursor still in the field: at most the last 800 ms go.
  await part(page, 2, 1).getByLabel('You do').fill('Hold up two glasses.');
  await page.waitForTimeout(900);
  await page.evaluate(() => (window as any).th.invoke('vault:lock'));
  await unlock(page, PASSCODE);
  await openOutline(page);
  await expect(part(page, 2, 1).getByLabel('You do')).toHaveValue('Hold up two glasses.');

  const title = part(page, 1, 3).getByLabel('Title');
  await part(page, 1, 3).getByLabel('Students do').fill('Point at the table.');
  await title.fill('');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openOutline(page);
  await expect(title).toHaveValue('');
  await expect(part(page, 1, 3).getByLabel('Students do')).toHaveValue('Point at the table.');
  await expect(notice(page)).toContainText('Day 1, part 3 needs a title.');
  const before = await printed(ctx);
  expect(before).toContain('What does "even" mean?');
  expect(before).toContain('Hold up two glasses.');

  await title.fill('Even?');
  await expect(notice(page)).toHaveCount(0);
  expect(await printed(ctx)).toContain('Point at the table.');

  // While it cannot be saved, nothing old is printed in its place.
  await failWith(app, 'outlines:save', 'The disk is full.');
  await title.fill('Never saved');
  await button(page, 'Print').click();
  await expect(page.getByText('Nothing was printed, because what you typed last is not saved.')).toBeVisible();
  await expect(page.getByText('What you typed last is not saved. The disk is full.')).toBeVisible();
});

test('an unfinished outline says so also while saving fails, and Print tries again', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const ctx = await withOutline({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const { app, page } = ctx;
  const title = part(page, 1, 3).getByLabel('Title');
  await title.fill('');
  await button(page, 'Lock').click();
  await app.evaluate(({ ipcMain }) => { (globalThis as any).save = (ipcMain as any)._invokeHandlers.get('outlines:save'); });
  await failWith(app, 'outlines:save', 'The disk is full.');
  await unlock(page, PASSCODE);
  await openOutline(page);
  await expect(notice(page)).toContainText('Day 1, part 3 needs a title. Your changes are kept.');
  expect(await printed(ctx)).toContain('What does "even" mean?');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await title.fill('Even?');
  await button(page, 'Print').click();
  await expect(page.getByText('Nothing was printed, because what you typed last is not saved.')).toBeVisible();
  await expect(page.getByText('What you typed last is not saved. The disk is full.')).toBeVisible();
  await expect(notice(page)).not.toContainText('Your changes are kept');

  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('outlines:save');
    ipcMain.handle('outlines:save', (globalThis as any).save);
  });
  expect(await printed(ctx)).toContain('Even?');
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('parts are moved, added and removed by keyboard, and the focus goes along', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const ctx = await withOutline({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const { page } = ctx;
  const dayOne = outline.days[0]!.segments;
  const titleOf = (n: number) => part(page, 1, n).getByLabel('Title');
  await button(page, 'Move up part 3 of day 1').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Move up part 2 of day 1')).toBeFocused();
  await expect(titleOf(2)).toHaveValue(dayOne[2]!.title);
  await expect(part(page, 1, 2).getByLabel('Question')).toHaveValue(dayOne[2]!.checkIns[0]!.question);
  await expect(part(page, 1, 2).getByText('Minutes 5 to 10')).toBeVisible();
  await page.keyboard.press('Enter');
  // At the top there is no further up.
  await expect(button(page, 'Move down part 1 of day 1')).toBeFocused();
  await expect(titleOf(1)).toHaveValue(dayOne[2]!.title);

  await button(page, 'Insert below part 1 of day 1').focus();
  await page.keyboard.press('Enter');
  await expect(titleOf(2)).toBeFocused();
  await expect(notice(page)).toContainText('Day 1, part 2 needs');
  // One without words in it goes at once.
  await button(page, 'Remove part 2 of day 1').focus();
  await page.keyboard.press('Enter');
  await expect(titleOf(2)).toBeFocused();
  await expect(titleOf(2)).toHaveValue(dayOne[0]!.title);
  await expect(notice(page)).toHaveCount(0);

  await button(page, 'Remove part 2 of day 1').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Keep it')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Remove part 2 of day 1')).toBeFocused();
  await page.keyboard.press('Enter');
  await button(page, 'Remove part 2').focus();
  await page.keyboard.press('Enter');
  await expect(titleOf(2)).toHaveValue(dayOne[1]!.title);
  await expect(titleOf(2)).toBeFocused();
  await expect(group(page, 'Day 1').getByText('45 of 50 minutes, 5 under')).toBeVisible();
  const text = await printed(ctx);
  expect(text).toMatch(/ 0.?5 min · Discussion/);
  expect(text).not.toContain(dayOne[0]!.title);
});

test('a question about removing stays with the part it is about when days move', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page } = await withOutline({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const [one, two] = outline.days.map(({ segments }) => segments[1]!.title) as [string, string];
  const question = (day: number, n: number) => part(page, day, n).getByRole('alertdialog');
  await button(page, 'Remove part 2 of day 1').click();
  await expect(question(1, 2)).toBeVisible();
  await button(page, 'Move down day 1').click();
  await expect(button(page, 'Move up day 2')).toBeFocused();
  await expect(part(page, 1, 2).getByLabel('Title')).toHaveValue(two);
  await expect(question(1, 2)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveText(/^Remove part 2 of day 2 /);

  await button(page, 'Insert below day 1').click();
  await expect(group(page, 'Day 2').getByLabel('Title of the day')).toBeFocused();
  await expect(group(page, 'Day 2').getByRole('alertdialog')).toHaveCount(0);
  await expect(part(page, 3, 2).getByLabel('Title')).toHaveValue(one);
  await button(question(3, 2), 'Remove part 2').click();
  await expect(part(page, 3, 2).getByLabel('Title')).toHaveValue(outline.days[0]!.segments[2]!.title);
  await expect(part(page, 1, 2).getByLabel('Title')).toHaveValue(two);

  // A check-in with text in it asks too, and one without does not.
  const checkIn = 'check-in 1 of part 2 of day 3';
  await button(page, `Insert below ${checkIn}`).click();
  await button(page, 'Remove check-in 2 of part 2 of day 3').click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await button(page, `Remove ${checkIn}`).click();
  await button(page, 'Keep it').click();
  await expect(button(page, `Remove ${checkIn}`)).toBeFocused();
});

test('an outline can change its unit, is listed under the units once that is deleted, and asks before it goes', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page } = await withOutline({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  await titleField(page).fill('Water on the move');
  await expect(page.getByRole('heading', { level: 1, name: 'Water on the move' })).toBeVisible();
  const without = page.getByRole('region', { name: 'Outlines and questions without a unit' });
  await page.getByLabel('Unit', { exact: true }).selectOption('No unit');
  await goTo(page, 'Teaching');
  await without.getByRole('link', { name: 'Water on the move' }).click();
  await page.getByLabel('Unit', { exact: true }).selectOption('Biology: Cell transport');
  await goTo(page, 'Teaching');
  await expect(page.getByRole('link', { name: 'Cell transport', exact: true })).toBeVisible();
  await expect(without).toHaveCount(0);

  // Its unit goes while she is on the page and has typed.
  await openOutline(page, 'Water on the move');
  await titleField(page).fill('Water moves');
  await titleField(page).fill('Water on the move');
  const slides = page.getByRole('link', { name: 'Ask Claude for slides' });
  await expect(slides).toHaveAttribute('href', /&unit=/);
  const unitId = await page.getByLabel('Unit', { exact: true }).inputValue();
  await rm(path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', 'Cell transport'), { recursive: true });
  await expect(page.getByLabel('Unit', { exact: true })).toContainText('folder missing');
  await invoke(page, 'library:forgetUnit', { id: unitId });
  await expect(slides).toHaveAttribute('href', /outline=[\w-]+$/);
  await goTo(page, 'Teaching');
  await without.getByRole('link', { name: 'Water on the move' }).click();
  await expect(page.getByRole('link', { name: 'Ask Claude for slides' })).toHaveAttribute('href', /outline=[\w-]+$/);

  const address = new URL(page.url()).hash;
  await button(page, 'Delete').click();
  await expect(page.getByText('Delete “Water on the move”? You cannot get it back.')).toBeVisible();
  await button(page, 'Keep it').click();
  await expect(button(page, 'Delete')).toBeFocused();
  await button(page, 'Delete').click();
  await button(page, 'Delete it').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Units' })).toBeVisible();
  await expect(without).toHaveCount(0);
  await page.evaluate((to) => { window.location.hash = to; }, address);
  await expect(page.getByRole('heading', { level: 1, name: 'Lesson outline' })).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('That outline is no longer there.');
});

test('a draft that lacks a title waits until it has one, and nothing on its page is hidden', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page } = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const [draft] = await invoke<{ id: string }[]>(page, 'drafts:list');
  const openDraft = () => page.evaluate((id) => { window.location.hash = `/claude-drafts/${id}`; }, draft!.id);
  await openDraft();
  const heading = (n: number) => page.getByRole('heading', { name: `Day ${n}`, exact: true });
  await expectOnTop(button(page, 'Approve'), heading(2));
  // What is off is drawn in a layer of its own, and still goes under the heading of its day.
  await expectOnTop(page.locator('.plan-rows-2 > li > div > .plan-row-head').first(), button(page, 'Move up part 1 of day 1'));

  await part(page, 1, 4).getByLabel('Students do').focus();
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const hidden = await page.evaluate(() => {
      const focused = document.activeElement!;
      const over = focused.closest('.plan-rows-2 > li')?.querySelector(':scope > div > .plan-row-head');
      return over ? over.getBoundingClientRect().bottom - focused.getBoundingClientRect().top : 0;
    });
    expect(hidden, `field ${i + 1} back`).toBeLessThanOrEqual(0);
  }

  // Forward through all of it, to the bar: the line with the cursor is the first one of a text area.
  await titleField(page).focus();
  const behind: string[] = [];
  const isInBar = () => page.evaluate(() => document.activeElement!.closest('.handoff-bar') !== null);
  const scrolled = () => page.evaluate(() => document.querySelector('.content')!.scrollTop);
  let before = await scrolled();
  for (let i = 0; i < 400 && !(await isInBar()); i += 1) {
    before = await scrolled();
    await page.keyboard.press('Tab');
    const hidden = await page.evaluate(() => {
      const field = document.activeElement!;
      const firstLine = field.getBoundingClientRect().top + 30;
      return field.tagName === 'TEXTAREA' && firstLine > document.querySelector('.handoff-bar')!.getBoundingClientRect().top;
    });
    if (hidden) behind.push(`field ${i + 1}`);
  }
  expect(behind).toEqual([]);
  // The bar is in sight already, so nothing moves when a button in it gets the focus.
  await expect(button(page, 'Discard')).toBeFocused();
  expect(await scrolled()).toBe(before);
  await page.locator('.content').evaluate((element) => element.scrollTo(0, 1000));
  before = await scrolled();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Approve')).toBeFocused();
  expect(await scrolled()).toBe(before);

  await titleField(page).fill('');
  await button(page, 'Approve').click();
  await expect(page.getByRole('alert')).toHaveText('The outline needs a title.');
  await goTo(page, 'Today');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await openDraft();
  await expect(titleField(page)).toHaveValue('');
  await titleField(page).fill('Water on the move');
  await button(page, 'Approve').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();

  await openOutline(page, 'Water on the move');
  await titleField(page).fill('');
  await expect(notice(page)).toBeVisible();
  await expectOnTop(page.locator('.plan-state'), heading(2));
});
