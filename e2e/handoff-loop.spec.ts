// The whole loop for a lab. The test plays Claude, and has the skill's own checker look at each answer first.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import type { LabContent } from '../src/shared/content-formats';
import type { DraftInfo } from '../src/shared/contract/handoff';
import { sampleLab, sampleResult } from '../src/main/handoff/fixtures';
import { requestSchema, resultFileName } from '../src/main/handoff/formats';
import { completeFirstRun, expect, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const CHECKER = path.resolve(__dirname, '../skill/teachers-helper/scripts/check_result.py');
const MARKUP = '<b>Look</b> at [step 2](https://example.com) first.';

const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const drafts = (page: Page) => invoke<DraftInfo[]>(page, 'drafts:list');
const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const handoffDir = (documentsDir: string) => path.join(documentsDir, "Teacher's Helper", 'Claude hand-off');
const inFolder = (dir: string, name: string) => readdirSync(path.join(dir, name)).filter((one) => !one.startsWith('.'));

/** Asks for a lab and sends it, as the forms will. Gives the id of the batch. */
async function askAndSend(page: Page, dir: string): Promise<string> {
  const input = {
    unit: 'Enzymes', idea: 'Why can a high fever be dangerous?', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
    equipment: ['Thermometers'], budgetPerGroup: 2, notes: '',
  };
  const { jobId } = await invoke<{ jobId: string }>(page, 'handoff:ask', { jobId: null, ask: { type: 'lab-draft', unitId: null, input } });
  const before = existsSync(path.join(dir, 'requests')) ? inFolder(dir, 'requests') : [];
  await invoke(page, 'handoff:send', { jobIds: [jobId] });
  const [batchId, ...more] = inFolder(dir, 'requests').filter((id) => !before.includes(id));
  expect(more).toEqual([]);
  return batchId!;
}

/** Reads the request as Claude does, checks the answer with the skill's checker, and saves it in `results`. */
function answer(dir: string, batchId: string, title: string): void {
  const requestFile = path.join(dir, 'requests', batchId, 'request.json');
  const request = requestSchema.parse(JSON.parse(readFileSync(requestFile, 'utf8')));
  const lab: LabContent = { ...sampleLab(), title };
  const result = sampleResult(request.batchId, request.jobs[0]!.id, lab);
  Object.assign(result.jobs[0]!, { note: MARKUP });
  const draft = path.join(dir, '..', 'claude-is-writing.json');
  writeFileSync(draft, JSON.stringify(result, null, 2));
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
  expect(execFileSync('python3', [CHECKER, requestFile, draft], { encoding: 'utf8', env })).toMatch(/^OK/);
  renameSync(draft, path.join(dir, 'results', resultFileName(batchId)));
}

async function lock(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
}

/** From the draft to the lab, by keyboard. */
async function approve(page: Page, draft: DraftInfo): Promise<void> {
  await open(page, `/claude-drafts/${draft.id}`);
  await expect(page.getByRole('heading', { level: 1, name: draft.title })).toBeFocused();
  await expect(page.getByText('Draft from Claude. Check it before you use it.')).toBeVisible();
  await expect(page.getByText(MARKUP)).toBeVisible();
  await expect(page.getByText('Add 10 mL of peroxide to each cylinder.')).toBeVisible();
  await page.getByRole('button', { name: 'Add to the lab kit' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: draft.title })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Discard' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to the lab' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/teaching\/labs\//);
  await expect(page.getByRole('heading', { level: 1, name: draft.title })).toBeVisible();
  const labs = await invoke<{ title: string; verified: boolean }[]>(page, 'labs:list');
  expect(labs.filter(({ title }) => title === draft.title)).toMatchObject([{ verified: false }]);
}

const logged = (app: ElectronApplication) => {
  let text = '';
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (data) => (text += String(data)));
  return () => text;
};

test('a lab goes out, comes back while the app is locked, and ends in the lab kit', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const log = logged(app);
  const dir = handoffDir(documentsDir);
  const batchId = await askAndSend(page, dir);

  await lock(page);
  answer(dir, batchId, 'Foam and fever');
  await unlock(page, PASSCODE);
  await expect.poll(async () => (await drafts(page)).length).toBe(1);
  const [draft] = await drafts(page);
  await approve(page, draft!);

  await expect.poll(() => [inFolder(dir, 'requests'), inFolder(dir, 'results')]).toEqual([[], []]);
  expect(await drafts(page)).toMatchObject([{ state: 'approved' }]);
  for (const secret of ['Foam and fever', 'high fever', documentsDir]) expect(log()).not.toContain(secret);
});

test('the folder may be away while the app is locked and come back with the answer', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const dir = handoffDir(documentsDir);
  const away = path.join(documentsDir, 'away');
  const batchId = await askAndSend(page, dir);

  await lock(page);
  renameSync(dir, away);
  await unlock(page, PASSCODE);
  expect(await invoke(page, 'handoff:get')).toMatchObject({ outbox: [], sent: [{ id: batchId }], folderOk: false });
  answer(away, batchId, 'Foam, once more');
  renameSync(away, dir);
  await expect.poll(async () => (await drafts(page)).length, { timeout: 15_000 }).toBe(1);
  const [draft] = await drafts(page);
  await approve(page, draft!);
  await expect.poll(() => [inFolder(dir, 'requests'), inFolder(dir, 'results')]).toEqual([[], []]);
});
