// A rubric from Claude, from its directions to a student's score. The test plays Claude.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { Draft, DraftInfo } from '../src/shared/contract/handoff';
import type { Rubric } from '../src/shared/contract/grading';
import { requestSchema, resultFileName } from '../src/main/handoff/formats';
import { caretAtEnd, completeFirstRun, expect, goTo, loadPractice, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const TITLE = 'Cell membrane model project';
const FIRST = 'Model: membrane parts';
const CHECKER = path.resolve(__dirname, '../skill/teachers-helper/scripts/check_result.py');
const SAMPLE = path.resolve(__dirname, '../src/main/handoff/samples/rubric-draft/result.json');

const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const criterion = (page: Page, n: number) => page.getByRole('group', { name: `Criterion ${n}`, exact: true });
const level = (page: Page, n: number, of: number) => criterion(page, n).getByRole('group', { name: `Level ${of}`, exact: true });
const rubrics = (page: Page) => invoke<Rubric[]>(page, 'rubrics:list');
const theirs = async (page: Page) => (await rubrics(page)).filter((rubric) => rubric.title === TITLE);

/** Asks for the sample rubric, answers it through the folder, and opens the draft. Gives its id. */
async function openDraft(page: Page, documentsDir: string): Promise<string> {
  const dir = path.join(documentsDir, "Teacher's Helper", 'Claude hand-off');
  const input = {
    assignment: 'Cell membrane model', directions: 'Build a 3D model of a cell membrane.', levelsPerCriterion: 4,
    totalPoints: 40, notes: '',
  };
  const ask = { type: 'rubric-draft', unitId: null, input, materialId: null, sendFile: false };
  const { jobId } = await invoke<{ jobId: string }>(page, 'handoff:ask', { jobId: null, ask });
  await invoke(page, 'handoff:send', { jobIds: [jobId] });
  const batchId = readdirSync(path.join(dir, 'requests')).find((name) => !name.startsWith('.'))!;
  const requestFile = path.join(dir, 'requests', batchId, 'request.json');
  const request = requestSchema.parse(JSON.parse(readFileSync(requestFile, 'utf8')));
  const result = JSON.parse(readFileSync(SAMPLE, 'utf8')) as { batchId: string; jobs: { id: string }[] };
  result.batchId = batchId;
  result.jobs[0]!.id = request.jobs[0]!.id;
  const written = path.join(documentsDir, 'claude-is-writing.json');
  writeFileSync(written, JSON.stringify(result));
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
  expect(execFileSync('python3', [CHECKER, requestFile, written], { encoding: 'utf8', env })).toMatch(/^OK/);
  renameSync(written, path.join(dir, 'results', resultFileName(batchId)));
  await expect.poll(async () => (await invoke<DraftInfo[]>(page, 'drafts:list')).length, { timeout: 15_000 }).toBe(1);
  const [{ id }] = (await invoke<DraftInfo[]>(page, 'drafts:list')) as [DraftInfo];
  await open(page, `/claude-drafts/${id}`);
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeFocused();
  return id;
}

test('a rubric from Claude is approved and used for an assignment on a practice class', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await loadPractice(page);
  const id = await openDraft(page, documentsDir);
  await expect(page.getByText('Total: 40 points')).toBeVisible();
  await expect(page.getByText('From your directions: “Explain how the structure of the bilayer')).toBeVisible();
  await expect(page.getByText('under Rubrics once it is approved')).toBeVisible();
  await expect(button(page, 'Add criterion')).toHaveCount(0);
  await button(page, 'Add to my rubrics').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  // Read only now.
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: FIRST })).toBeVisible();

  await page.getByRole('link', { name: 'Go to the rubric' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit rubric' })).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(TITLE);
  await expect(page.getByText('Draft, not yet verified by you.')).toHaveCount(0);

  await goTo(page, 'Grading');
  await page.getByRole('link', { name: 'New assignment' }).or(button(page, 'New assignment')).click();
  const form = page.getByRole('form', { name: 'New assignment' });
  await form.getByLabel('Title').fill('Membrane model');
  await form.getByLabel('Rubric').selectOption({ label: TITLE });
  await form.getByRole('checkbox', { name: /\(practice\)/ }).first().check();
  await button(page, 'Create assignment').click();
  await page.getByRole('listitem', { name: 'Membrane model' }).getByRole('link', { name: /0 of \d+ scored/ }).click();
  await expect(page.getByText(FIRST).first()).toBeVisible();
  // The third key for each of the six criteria: 6 points of 8 and 3 of 4, which is 30 of 40.
  await expect(page.locator('.grade-score-row[aria-current]')).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press('3');
  await expect(page.getByText('75%').first()).toBeVisible();

  const [{ id: rubricId }] = (await theirs(page)) as [Rubric];
  await invoke(page, 'rubrics:delete', { id: rubricId });
  await open(page, `/claude-drafts/${id}`);
  await expect(page.getByText('That rubric is no longer there.')).toBeVisible();
});

test('a change made just before approving is in the rubric', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await openDraft(page, documentsDir);
  await caretAtEnd(criterion(page, 1).getByLabel('Weight'));
  await criterion(page, 1).getByLabel('Weight').pressSequentially('.5'); // 1.5
  await expect(criterion(page, 1).getByLabel('Weight')).toHaveValue('1.5');
  await expect(page.getByText('Total: 44 points')).toBeVisible();
  await level(page, 2, 1).getByLabel('Description').fill('Shows both, each where it works.');
  await button(page, 'Add to my rubrics').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  const [rubric] = await theirs(page);
  expect(rubric!.criteria[0]!.weight).toBe(1.5);
  expect(rubric!.criteria[1]!.levels[0]!.description).toBe('Shows both, each where it works.');
});

test('what cannot be read as a number is kept, through leaving and a lock, and named', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const id = await openDraft(page, documentsDir);
  await level(page, 1, 2).getByLabel('Points').fill('abc');
  await expect(page.getByText('The total cannot be worked out while a number cannot be read.')).toBeVisible();
  await goTo(page, 'Today');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible(); // once it is saved
  await open(page, `/claude-drafts/${id}`);
  await expect(level(page, 1, 2).getByLabel('Points')).toHaveValue('abc');

  // Also right after typing.
  await criterion(page, 2).getByLabel('Weight').fill('two');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await open(page, `/claude-drafts/${id}`);
  await expect(criterion(page, 2).getByLabel('Weight')).toHaveValue('two');
  await expect(level(page, 1, 2).getByLabel('Points')).toHaveValue('abc');

  await button(page, 'Add to my rubrics').click();
  await expect(page.getByRole('alert')).toHaveText('The points in criterion 1 must be numbers from 0 to 100.');
  expect(await theirs(page)).toEqual([]);
  expect((await invoke<Draft>(page, 'drafts:get', { id })).state).toBe('waiting');

  // Removing levels and criteria leaves each one its own directions.
  await level(page, 1, 2).getByLabel('Points').fill('6');
  await button(page, 'Remove criterion 2').click();
  await expect(criterion(page, 2).getByLabel('Name')).toBeFocused();
  await expect(criterion(page, 2).getByLabel('Name')).toHaveValue('Model: labels and picture sources');
  await expect(page.locator('.handoff-basis').nth(1)).toContainText('a label or key for every part');
  await button(page, 'Add level to criterion 1').click();
  await expect(level(page, 1, 5).getByLabel('Points')).toBeFocused();
  await button(page, 'Add to my rubrics').click();
  await expect(page.getByRole('alert')).toHaveText('The points in criterion 1 must be numbers from 0 to 100.');
  await button(page, 'Remove level 5 of criterion 1').click();
  await button(page, 'Add to my rubrics').click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  expect((await theirs(page))[0]!.criteria).toHaveLength(5);
});
