import { readdir, rename } from 'node:fs/promises';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import type { SlideDeck } from '../src/shared/draft-formats';
import { addDraft, addJob, makeBatch, markJob } from '../src/main/features/handoff/store';
import { sampleAnswer, sampleRequests } from '../src/main/handoff/samples';
import { slideDeckJob, type SlideDeckInput } from '../src/main/handoff/slide-deck';
import { resolvePaths } from '../src/main/paths';
import { Vault } from '../src/main/vault/vault';
import { expectOnTop } from './plans-sticky';
import { completeFirstRun, expect, goTo, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const [answer] = sampleAnswer('slide-deck')!.jobs;
const deck: SlideDeck = { ...((answer.status === 'done' ? answer.output : null) as SlideDeck), title: 'Osmosis' };
const input = sampleRequests()['slide-deck']!.jobs[0]!.input as SlideDeckInput;

type Fixtures = Pick<Parameters<Parameters<typeof test>[2]>[0], 'launchApp' | 'relaunch' | 'appProcess' | 'userDataDir' | 'documentsDir'>;
type Ctx = { app: ElectronApplication; page: Page; unitDir: string };

const button = (within: Page | Locator, name: string) => within.getByRole('button', { name, exact: true });
const slide = (page: Page, n: number) => page.getByRole('region', { name: `Slide ${n}`, exact: true });
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const calls = (app: ElectronApplication, name: 'openedPaths' | 'revealCalls') =>
  expect.poll(() => app.evaluate((_, key) => (globalThis as any).__thTest[key], name));
const openDraft = async (page: Page) => {
  const [draft] = await invoke<{ id: string }[]>(page, 'drafts:list');
  await page.evaluate((id) => { window.location.hash = `/claude-drafts/${id}`; }, draft!.id);
  await expect(page.getByRole('heading', { level: 1, name: 'Osmosis' })).toBeFocused();
};

/** The app on the page of the sample draft, which belongs to the unit Cell transport or to none. */
async function withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir }: Fixtures, inUnit = true): Promise<Ctx> {
  const first = await launchApp(); await completeFirstRun(first, PASSCODE);
  const { id: courseId } = await invoke<{ id: string }>(first.page, 'library:addCourse', { name: 'Biology' });
  const { id: unitId } = await invoke<{ id: string }>(first.page, 'library:addUnit', { courseId, name: 'Cell transport' });
  await Promise.all(appProcess.running.splice(0).map((app) => app.close()));
  const vault = new Vault(resolvePaths(userDataDir, documentsDir));
  expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
  vault.write((db) => {
    const now = new Date();
    const job = slideDeckJob('slides-1', 'Slides: osmosis', input);
    addJob(db, { ask: { type: 'slide-deck', unitId: inUnit ? unitId : null, outlineId: '1', day: 1, maxSlides: 12, notes: '' }, job, files: [] }, now);
    makeBatch(db, [job.id], '/hand-off', now);
    markJob(db, job.id, 'answered', now);
    addDraft(db, { jobId: job.id, content: deck, note: '' }, now);
  }, []);
  await vault.lock();
  const ctx = await relaunch(); await unlock(ctx.page, PASSCODE);
  await openDraft(ctx.page);
  return { ...ctx, unitDir: realpathSync(path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', 'Cell transport')) };
}

test('slides are shown with what is only in the notes, and become a file that opens', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { app, page, unitDir } = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  await expect(page.getByText('When you approve these slides, the app makes a PowerPoint file')).toBeVisible();
  await button(page, 'Approve and make the PowerPoint file').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);
  await expect(page.locator('.plan-picture')).toHaveCount(deck.slides.length);
  for (const [i, { title, answer: right, notes, pictureIdea }] of deck.slides.entries()) {
    const picture = slide(page, i + 1).locator('.plan-picture');
    await expect(picture).toContainText(title);
    for (const hidden of [right, notes, pictureIdea].filter(Boolean)) {
      await expect(picture).not.toContainText(hidden);
      await expect(slide(page, i + 1)).toContainText(hidden);
    }
  }
  await expect(slide(page, 2).getByRole('heading', { name: 'Only in your notes' })).toBeVisible();
  await expect(slide(page, 4).getByRole('columnheader', { name: 'Right to left' })).toBeVisible();

  const file = path.join(unitDir, 'Osmosis.pptx');
  await button(page, 'Open').click();
  await calls(app, 'openedPaths').toEqual([file]);
  await button(page, 'Show in Finder').click();
  await calls(app, 'revealCalls').toEqual([file]);
  expect(await readdir(unitDir)).toEqual(['Osmosis.pptx']);

  // She gives it another name in Finder, with the page still open.
  await rename(file, path.join(unitDir, 'Water.pptx'));
  const moved = page.getByText('“Osmosis.pptx” is no longer where the app put it.');
  await expect(moved).toBeVisible();
  await expect(button(page, 'Open')).toHaveCount(0);
  await goTo(page, 'Today');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await openDraft(page);
  await moved.getByRole('link', { name: 'Cell transport' }).click();
  await expect(page.getByLabel('Kind of Water.pptx')).toHaveValue('slides');

  await rename(path.join(unitDir, 'Water.pptx'), file);
  await openDraft(page);
  await expect(button(page, 'Open')).toBeVisible();
  await expect(moved).toHaveCount(0);
});

test('says nothing wrong while the library does not have the new file yet', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { app, page } = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const before = await invoke(page, 'library:get');
  await app.evaluate(({ ipcMain }, value) => {
    ipcMain.removeHandler('library:get');
    ipcMain.handle('library:get', () => {
      (globalThis as any).asked = ((globalThis as any).asked ?? 0) + 1;
      return { ok: true, value };
    });
  }, before);
  await button(page, 'Approve and make the PowerPoint file').click();
  await expect(page.getByText('These slides are now a PowerPoint file, “Osmosis.pptx”.')).toBeVisible();
  // It asks when the page shows the file, and again once the library has seen it.
  await expect.poll(() => app.evaluate(() => (globalThis as any).asked as number)).toBeGreaterThan(1);
  await expect(page.getByText('no longer where the app put it')).toHaveCount(0);
  await expect(button(page, 'Open')).toHaveCount(0);
});

test('slides without a unit, or without the library folder, wait on with the reason', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page, unitDir } = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir }, false);
  const approve = button(page, 'Approve and make the PowerPoint file');
  await approve.click();
  await expect(page.getByRole('alert')).toHaveText('Which unit is this for? Choose one first.');

  await page.getByLabel('Unit', { exact: true }).selectOption('Biology: Cell transport');
  const library = path.dirname(path.dirname(unitDir));
  await rename(library, `${library} away`);
  await approve.click();
  await expect(page.getByRole('alert')).toContainText('Your library folder cannot be opened.');
  await expect(approve).toBeVisible();
  await rename(`${library} away`, library);
  await approve.click();
  await expect(button(page, 'Open')).toBeVisible();
});

test('slides are changed, moved and removed on the draft page, and the file has it all', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page, unitDir } = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const fields = (n: number) => page.getByRole('group', { name: `Slide ${n}`, exact: true });
  const approve = button(page, 'Approve and make the PowerPoint file');
  await expectOnTop(approve, page.getByRole('heading', { name: 'Slide 2', exact: true }));

  await fields(2).getByLabel('Title', { exact: true }).fill('Changed here');
  await button(page, 'Move up slide 3').click();
  await button(page, 'Remove slide 4').click();
  await button(page.getByRole('alertdialog'), 'Remove slide 4').click();
  await expect(fields(deck.slides.length)).toHaveCount(0);
  const points = fields(2).getByLabel('Text, one point on each line');
  await points.press('ControlOrMeta+End');
  await page.keyboard.type(' lastword');
  await approve.dispatchEvent('click');
  await expect(page.getByText('You approved this draft.')).toBeVisible();

  const titles = deck.slides.map(({ title }) => title);
  const expected = [titles[0]!, titles[2]!, 'Changed here', ...titles.slice(4)];
  const parts = unzipSync(readFileSync(path.join(unitDir, 'Osmosis.pptx')));
  const texts = expected.map((_, i) =>
    [...strFromU8(parts[`ppt/slides/slide${i + 1}.xml`]!).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(([, text]) => text).join(' '),
  );
  expect(parts[`ppt/slides/slide${expected.length + 1}.xml`]).toBeUndefined();
  const plain = (text: string) => text.replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');
  for (const [i, title] of expected.entries()) expect(plain(texts[i]!)).toContain(title);
  expect(texts[1]).toContain(' lastword');
});
