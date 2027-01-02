// Every kind of draft in one go: from a unit to Claude and back, with slides made from the outline that came of it. The test
// plays Claude. Each form has tests of its own, so here the requests are added without them.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { Ask, DraftInfo, HandoffView } from '../src/shared/contract/handoff';
import type { LibraryView } from '../src/shared/contract/library';
import { sampleLab } from '../src/main/handoff/fixtures';
import { requestSchema, resultFileName, type HandoffJob } from '../src/main/handoff/formats';
import { sampleAnswer } from '../src/main/handoff/samples';
import { completeFirstRun, expect, goTo, test } from './fixtures';

const DIRECTIONS = 'Build a model of a cell membrane. Show two proteins.';

const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const drafts = (page: Page) => invoke<DraftInfo[]>(page, 'drafts:list');
const seen = (dir: string) => readdirSync(dir).filter((name) => !name.startsWith('.'));

const outputs: Record<string, unknown> = {
  'lab-draft': sampleLab(),
  ...Object.fromEntries(
    ['lesson-outline', 'question-set', 'rubric-draft', 'slide-deck'].map((type) => {
      const [answer] = sampleAnswer(type)!.jobs;
      return [type, answer!.status === 'done' ? answer!.output : null];
    }),
  ),
};
const titleOf = (type: string) => (outputs[type] as { title: string }).title;

/** Answers the one request in the folder as Claude would, and gives its jobs. */
function answer(dir: string, failing?: string): HandoffJob[] {
  const [batchId, ...more] = seen(path.join(dir, 'requests'));
  expect(more).toEqual([]);
  const { jobs } = requestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'requests', batchId!, 'request.json'), 'utf8')));
  const entries = jobs.map(({ id, type }) =>
    type === failing ? { id, status: 'failed', reason: 'The directions are too short.' } : { id, status: 'done', note: 'Check it.', output: outputs[type] },
  );
  const written = path.join(dir, '..', 'claude-is-writing.json');
  writeFileSync(written, JSON.stringify({ format: 'teachers-helper/result', version: 1, batchId, jobs: entries }));
  renameSync(written, path.join(dir, 'results', resultFileName(batchId!)));
  return jobs;
}

async function sendAll(page: Page): Promise<void> {
  await goTo(page, 'Claude drafts');
  await button(page, 'Send to Claude…').click();
  await expect(heading(page, 'What Claude gets')).toBeVisible();
  await expect(page.getByText('Help Improve our AI models')).toBeVisible();
  await button(page, 'Send').click();
  await expect(heading(page, 'Claude drafts')).toBeVisible();
}

async function approve(page: Page, type: string, label: string): Promise<void> {
  await goTo(page, 'Claude drafts');
  await page.getByRole('link', { name: titleOf(type), exact: true }).click();
  await expect(heading(page, titleOf(type))).toBeVisible();
  await button(page, label).click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
}

test('a unit’s drafts of every kind go out, come back, and end where they belong', async ({ launchApp, documentsDir }) => {
  test.setTimeout(90_000);
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const ours = path.join(documentsDir, "Teacher's Helper");
  const unitDir = path.join(ours, 'Library', 'Biology', 'Cells');
  const dir = path.join(ours, 'Claude hand-off');
  mkdirSync(unitDir, { recursive: true });
  writeFileSync(path.join(unitDir, 'Directions.txt'), DIRECTIONS);
  const units = async () => (await invoke<LibraryView>(page, 'library:get')).courses.flatMap((course) => course.units);
  await expect.poll(async () => (await units())[0]?.materials.length).toBe(1);
  const [{ id: unitId, materials }] = (await units()) as [LibraryView['courses'][number]['units'][number]];
  const materialId = materials[0]!.id;

  const notes = '';
  const asks: Ask[] = [
    { type: 'lab-draft', unitId, input: { unit: 'Cells', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4, equipment: [], budgetPerGroup: null, notes } },
    { type: 'lesson-outline', unitId, input: { topic: 'Membranes', unit: 'Cells', classMinutes: 50, days: 2, misconceptions: [], notes }, materialIds: [materialId] },
    { type: 'question-set', unitId, input: { unit: 'Cells', topic: 'Membranes', hooks: 3, checkIns: 8, notes } },
    { type: 'rubric-draft', unitId, input: { assignment: 'Cell model', directions: '', levelsPerCriterion: 4, totalPoints: null, notes }, materialId, sendFile: false },
  ];
  for (const ask of asks) await invoke(page, 'handoff:ask', { jobId: null, ask });
  await sendAll(page);

  const sent = answer(dir, 'rubric-draft');
  expect(sent.map(({ type }) => type).sort()).toEqual(asks.map(({ type }) => type).sort());
  expect(sent.find(({ type }) => type === 'rubric-draft')!.input).toMatchObject({ directions: DIRECTIONS });
  expect(sent.find(({ type }) => type === 'lesson-outline')!.input).toMatchObject({ materials: [{ title: 'Directions.txt', text: DIRECTIONS }] });
  await expect.poll(async () => (await drafts(page)).length, { timeout: 15_000 }).toBe(3);

  // The search box finds what waits.
  await button(page, 'Search').click();
  await page.keyboard.type(titleOf('lab-draft'));
  await expect(page.getByRole('option', { name: `${titleOf('lab-draft')} (draft from Claude)` })).toBeVisible();
  await page.keyboard.press('Escape');

  await approve(page, 'lab-draft', 'Add to the lab kit');
  await approve(page, 'lesson-outline', 'Approve');
  await approve(page, 'question-set', 'Approve');

  await goTo(page, 'Claude drafts');
  await expect(page.getByText('The directions are too short.')).toBeVisible();
  await button(page, 'Ask again').click();
  await expect.poll(async () => (await invoke<HandoffView>(page, 'handoff:get')).outbox.length).toBe(1);
  await expect.poll(() => [seen(path.join(dir, 'requests')), seen(path.join(dir, 'results'))]).toEqual([[], []]);

  // Slides, from the approved outline, which the search box finds too.
  await button(page, 'Search').click();
  await page.keyboard.type(titleOf('lesson-outline'));
  await page.getByRole('option', { name: titleOf('lesson-outline') }).click();
  await expect(heading(page, titleOf('lesson-outline'))).toBeVisible();
  await page.getByRole('link', { name: 'Ask Claude for slides' }).click();
  await button(page, 'Add to the outbox').click();
  await expect(heading(page, 'Claude drafts')).toBeVisible();
  await sendAll(page);
  const again = answer(dir);
  expect(again.map(({ type }) => type).sort()).toEqual(['rubric-draft', 'slide-deck']);
  expect(again.find(({ type }) => type === 'slide-deck')!.input).toMatchObject({ outline: { title: titleOf('lesson-outline') } });
  await expect.poll(async () => (await drafts(page)).filter(({ state }) => state === 'waiting').length, { timeout: 15_000 }).toBe(2);
  await approve(page, 'rubric-draft', 'Add to my rubrics');
  await approve(page, 'slide-deck', 'Approve and make the PowerPoint file');

  expect(seen(unitDir).filter((name) => name.endsWith('.pptx'))).toHaveLength(1);
  expect((await invoke<{ title: string }[]>(page, 'rubrics:list')).map(({ title }) => title)).toContain(titleOf('rubric-draft'));
  await expect.poll(() => [seen(path.join(dir, 'requests')), seen(path.join(dir, 'results'))]).toEqual([[], []]);
  expect(seen(dir).sort()).toEqual(['requests', 'results']);
  expect(await invoke<HandoffView>(page, 'handoff:get')).toMatchObject({ outbox: [], sent: [], failed: [] });
});
