// A lab from Claude, from the request to the handout. The test plays Claude, with a lab as long as a real one.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { labContentSchema, type LabContent } from '../src/shared/content-formats';
import type { Draft, DraftInfo } from '../src/shared/contract/handoff';
import type { Lab, LabSummary } from '../src/shared/contract/labs';
import { sampleResult } from '../src/main/handoff/fixtures';
import { requestSchema, resultFileName } from '../src/main/handoff/formats';
import { BIG_LAB, BIG_LAB_NOTE } from './drafts-big-lab';
import { completeFirstRun, expect, goTo, lastPdfText, test } from './fixtures';

const PASSCODE = 'correct horse';
const CHECKER = path.resolve(__dirname, '../skill/teachers-helper/scripts/check_result.py');
const UNVERIFIED = 'It arrives unverified. Its handout will not print until you have read it and done the safety check.';
const NOT_YET = 'Finish the steps under Before you print first.';
const READ = 'I have read this lab and it suits my class';
const STEPS = ['Review the Safety Data Sheets', 'Assess the risks', 'Choose safety actions', 'Do a trial run'];

const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const labsLikeIt = async (page: Page) =>
  (await invoke<LabSummary[]>(page, 'labs:list')).filter((lab) => lab.title.startsWith(BIG_LAB.title));

/** Asks for a lab on enzymes, and answers through the folder once the skill's own checker has passed the answer. */
async function bringIn(page: Page, documentsDir: string, lab: LabContent): Promise<string> {
  const dir = path.join(documentsDir, "Teacher's Helper", 'Claude hand-off');
  const input = {
    unit: 'Enzymes', idea: 'How temperature changes an enzyme', classMinutes: 50, periods: 2, groupsPerSection: 8,
    studentsPerGroup: 4, equipment: [], budgetPerGroup: 3, notes: '',
  };
  const { jobId } = await invoke<{ jobId: string }>(page, 'handoff:ask', { jobId: null, ask: { type: 'lab-draft', unitId: null, input } });
  await invoke(page, 'handoff:send', { jobIds: [jobId] });
  const batchId = readdirSync(path.join(dir, 'requests')).find((name) => !name.startsWith('.'))!;
  const requestFile = path.join(dir, 'requests', batchId, 'request.json');
  const request = requestSchema.parse(JSON.parse(readFileSync(requestFile, 'utf8')));
  const result = sampleResult(batchId, request.jobs[0]!.id, lab);
  Object.assign(result.jobs[0]!, { note: BIG_LAB_NOTE });
  const written = path.join(documentsDir, 'claude-is-writing.json');
  writeFileSync(written, JSON.stringify(result));
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
  expect(execFileSync('python3', [CHECKER, requestFile, written], { encoding: 'utf8', env })).toMatch(/^OK/);
  renameSync(written, path.join(dir, 'results', resultFileName(batchId)));
  await expect.poll(async () => (await invoke<DraftInfo[]>(page, 'drafts:list')).length, { timeout: 15_000 }).toBe(1);
  return (await invoke<DraftInfo[]>(page, 'drafts:list'))[0]!.id;
}

/** Ends on the page of the draft. Gives its id. */
async function openDraft(page: Page, documentsDir: string, lab = BIG_LAB): Promise<string> {
  const id = await bringIn(page, documentsDir, lab);
  await open(page, `/claude-drafts/${id}`);
  await expect(title(page)).toBeFocused();
  return id;
}

/** As small as the app lets her make it. */
async function makeSmallest(app: ElectronApplication, page: Page): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(100, 100));
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(800);
}

const tooWide = (page: Page) =>
  page.locator('.content').evaluate((element) => element.scrollWidth > element.clientWidth);

/** Every text in a draft. The names of units of measure are shown in other words. */
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => (key === 'unit' || key === 'per' ? [] : textsIn(inner)));
}
const inOneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

test('the made-up lab is as long as the one that came in the trial', () => {
  expect(labContentSchema.parse(BIG_LAB)).toEqual(BIG_LAB);
  expect(BIG_LAB.procedures.full.steps).toHaveLength(25);
  expect(BIG_LAB.materials).toHaveLength(12);
  expect(BIG_LAB.dataTables.map(({ columns }) => columns.length)).toEqual([10, 10]);
  expect(BIG_LAB_NOTE.length).toBeGreaterThan(1600);
});

test('a lab on enzymes comes from Claude, is approved and found, and prints once she has checked it', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await openDraft(page, documentsDir);
  await expect(page.getByText(UNVERIFIED)).toBeVisible();
  await button(page, 'Add to the lab kit').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  await expect(page.getByText(UNVERIFIED)).toHaveCount(0);

  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Labs', exact: true }).click();
  await page.getByLabel('Topic').selectOption(BIG_LAB.topic);
  await expect(page.getByRole('listitem').getByRole('heading', { level: 2 })).toHaveText([BIG_LAB.title]);
  await page.getByRole('link', { name: BIG_LAB.title, exact: true }).click();
  await expect(title(page)).toHaveText(BIG_LAB.title);

  const [{ id }] = (await labsLikeIt(page)) as [LabSummary];
  const printing = { labId: id, what: 'handout', level: 'full', to: 'printer' };
  for (const step of [READ, ...STEPS]) {
    await expect(button(page, 'Print handout')).toBeDisabled();
    await expect(invoke(page, 'labs:print', printing)).rejects.toThrow(NOT_YET);
    await box(page, step).press('Space');
    await expect(box(page, step)).toBeChecked();
  }
  await button(page, 'Print handout').click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__thTest.pdfs.length)).toBe(1);
  const printed = inOneLine(await lastPdfText(app));
  expect(printed).toContain(BIG_LAB.drivingQuestion);
  expect(printed).toContain('Never close a tube with a stopper');
  expect(printed).toContain('wash your hands with soap.');
  expect(printed).not.toContain('Nearly all cells that live in air');
});

test('she sees everything she approves, in the smallest window too', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await openDraft(page, documentsDir);
  await makeSmallest(app, page);
  await expect(page.getByText('If you have fewer, let each group do two of the four temperatures')).toBeVisible();
  for (const [name, value] of [
    ['Topic', BIG_LAB.topic], ['Time', '1 to 2 class periods'], ['Students per group', '4'], ['Cost per group', '$1.85'],
  ]) {
    await expect(page.locator('dl > div').filter({ has: page.getByText(name!, { exact: true }) }).locator('dd')).toHaveText(value!);
  }

  const isTooWide = () => tooWide(page);
  let seen = '';
  for (const level of ['Full procedure', 'Question only', 'Student-designed']) {
    await page.getByRole('radio', { name: level }).check();
    seen += ` ${inOneLine(await page.locator('.lab').innerText())}`;
    expect(await isTooWide(), level).toBe(false);
  }
  await expect(title(page)).toHaveText(BIG_LAB.title);
  for (const text of textsIn({ ...BIG_LAB, title: '' })) expect(seen).toContain(inOneLine(text));
  for (const text of ['3 per group', '1 for 8 groups', '45 mL per group', '7 g per class section', '7 days before:', 'On the day:']) {
    expect(seen).toContain(text);
  }

  // The wide tables scroll by themselves, and by keyboard.
  const tables = page.getByRole('region', { name: 'Data tables', exact: true });
  await page.getByRole('radio', { name: 'Student-designed' }).focus();
  await page.keyboard.press('Tab');
  await expect(tables).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => tables.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await isTooWide()).toBe(false);
  // No word in them is broken in two.
  const broken = await tables.locator('th').evaluateAll((cells) => cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length);
  expect(broken).toBe(0);
  expect(await tables.locator('th', { hasText: 'Observations' }).evaluate((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    return range.getClientRects().length;
  })).toBe(1);
});

test('texts without a space do not make the page wider than the smallest window', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const unbroken = JSON.parse(JSON.stringify(BIG_LAB), (key, value: unknown) =>
    typeof value === 'string' && key !== 'unit' && key !== 'per' ? 'x'.repeat(100) : value) as LabContent;
  await openDraft(page, documentsDir, unbroken);
  await makeSmallest(app, page);
  expect(await tooWide(page)).toBe(false);
  await button(page, 'Add to the lab kit').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  expect(await tooWide(page)).toBe(false);
});

test('Add and edit takes the newest title to the editor, and leaves her there', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const id = await openDraft(page, documentsDir);
  const field = page.getByLabel('Title', { exact: true });
  await field.fill('');
  await button(page, 'Add and edit').click();
  await expect(page.getByRole('alert')).toHaveText('The title is missing. Type one, then add the lab again.');
  await expect(page).toHaveURL(new RegExp(`#/claude-drafts/${id}$`));
  expect(await labsLikeIt(page)).toEqual([]);

  await field.fill(`${BIG_LAB.title}, mine`);
  // Two clicks, as far apart as those of a hand. By the second one the editor is there, with its own buttons.
  const { x, y, width, height } = (await button(page, 'Add and edit').boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await expect(page.getByRole('heading', { name: 'Edit lab' })).toBeVisible();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(300); // for what it must not do
  const [lab, ...more] = await labsLikeIt(page);
  expect(more).toEqual([]);
  await expect(page).toHaveURL(new RegExp(`#/teaching/labs/${lab!.id}/edit$`));
  await expect(field).toHaveValue(`${BIG_LAB.title}, mine`);
  await expect(page.getByLabel('Topic')).toHaveValue(BIG_LAB.topic);
  expect(await invoke<Lab>(page, 'labs:get', { id: lab!.id })).toMatchObject({ source: 'claude', verified: false });
  expect(await invoke<Draft>(page, 'drafts:get', { id })).toMatchObject({ state: 'approved', becameId: lab!.id });
});

test('Add and edit does not pull her back from where she went while it was working', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await openDraft(page, documentsDir);
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, any>;
    const approve = handlers.get('drafts:approve')!;
    handlers.set('drafts:approve', async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return approve(...args);
    });
  });
  await button(page, 'Add and edit').click();
  await goTo(page, 'Today');
  await expect.poll(() => labsLikeIt(page)).toHaveLength(1);
  await page.waitForTimeout(300); // for what it must not do
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});

test('only a lab that waits says how it arrives and can be added to be edited', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const id = await openDraft(page, documentsDir);
  await button(page, 'Discard').click();
  await expect(page.getByText('You discarded this draft.')).toBeVisible();
  await expect(page.getByText(UNVERIFIED)).toHaveCount(0);
  await expect(button(page, 'Add and edit')).toHaveCount(0);
  await button(page, 'Bring it back').click();
  await expect(page.getByText(UNVERIFIED)).toBeVisible();

  // The main process says that this draft is another kind.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, any>;
    const get = handlers.get('drafts:get')!;
    handlers.set('drafts:get', async (...args: unknown[]) => {
      const answer = await get(...args);
      return { ...answer, value: { ...answer.value, type: 'rubric-draft' } };
    });
  });
  await open(page, '/claude-drafts');
  await open(page, `/claude-drafts/${id}`);
  await expect(button(page, 'Add to my rubrics')).toBeVisible();
  await expect(page.getByText(UNVERIFIED)).toHaveCount(0);
  await expect(button(page, 'Add and edit')).toHaveCount(0);
});

test('an approved draft says so when its lab was deleted since', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const id = await openDraft(page, documentsDir);
  await button(page, 'Add to the lab kit').click();
  await page.getByRole('link', { name: 'Go to the lab' }).click();
  await button(page, 'Delete').click();
  await button(page, 'Delete lab').click();
  await expect(title(page)).toHaveText('Labs');
  await open(page, `/claude-drafts/${id}`);
  await expect(page.getByRole('status').filter({ hasText: 'You approved this draft.' })).toHaveText(
    'You approved this draft. That lab is no longer there.',
  );
  await expect(page.getByRole('link', { name: 'Go to the lab' })).toHaveCount(0);
});
