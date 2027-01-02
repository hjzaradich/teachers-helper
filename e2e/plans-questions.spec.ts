import type { ElectronApplication, Locator, Page } from '@playwright/test';
import type { QuestionSet } from '../src/shared/draft-formats';
import { addDraft, addJob, makeBatch, markJob } from '../src/main/features/handoff/store';
import { questionSetJob, type QuestionSetInput } from '../src/main/handoff/question-set';
import { sampleAnswer, sampleRequests } from '../src/main/handoff/samples';
import { resolvePaths } from '../src/main/paths';
import { Vault } from '../src/main/vault/vault';
import { completeFirstRun, expect, goTo, lastPdfText, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const LAST_WHOLE = 'Printing uses the last complete version.';
const [answer] = sampleAnswer('question-set')!.jobs;
const questions = (answer.status === 'done' ? answer.output : null) as QuestionSet;
const input = sampleRequests()['question-set']!.jobs[0]!.input as QuestionSetInput;
// Left out in these tests: the third opening question and the second check-in.
const LEFT_OUT = ['hooks.2', 'checkIns.1'];
const kept = { ...questions, hooks: questions.hooks.slice(0, 2), checkIns: questions.checkIns.filter((_, i) => i !== 1) };

type Fixtures = Pick<Parameters<Parameters<typeof test>[2]>[0], 'launchApp' | 'relaunch' | 'appProcess' | 'userDataDir' | 'documentsDir'>;
type Ctx = { app: ElectronApplication; page: Page };

const button = (within: Page | Locator, name: string) => within.getByRole('button', { name, exact: true });
const group = (within: Page | Locator, name: string) => within.getByRole('group', { name, exact: true });
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const notice = (page: Page) => page.getByRole('status').filter({ hasText: LAST_WHOLE });
const choice = (page: Page, n: number, letter: string) => group(group(page, `Check-in ${n}`), `Choice ${letter}`);
const textOf = (page: Page, n: number, letter: string) => choice(page, n, letter).getByRole('textbox');
const right = (page: Page, n: number, letter: string) => choice(page, n, letter).getByRole('radio', { name: 'Right answer' });
/** A PDF breaks lines where it likes, and some brackets are read as characters without a meaning. */
const flat = (text: string) => text.replace(/[()\uE000-\uF8FF]/g, '').replace(/\s+/g, ' ');
const printed = async ({ app, page }: Ctx, name: string) => {
  const count = () => app.evaluate(() => (globalThis as any).__thTest.pdfs.length as number);
  const before = await count();
  await button(page, name).click();
  await expect.poll(count).toBe(before + 1);
  return flat(await lastPdfText(app));
};
const openDraft = async (page: Page) => {
  const [draft] = await invoke<{ id: string }[]>(page, 'drafts:list');
  await page.evaluate((id) => { window.location.hash = `/claude-drafts/${id}`; }, draft!.id);
  await expect(page.getByRole('heading', { level: 1, name: questions.title })).toBeFocused();
  return draft!.id;
};
const openSet = async (page: Page, title = questions.title) => {
  await goTo(page, 'Teaching');
  await page.getByRole('link', { name: 'Evolution', exact: true }).click();
  await page.getByRole('region', { name: 'Outlines and questions' }).getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeFocused();
};

/** The app with the sample draft waiting in the unit Evolution. */
async function withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir }: Fixtures): Promise<Ctx> {
  const first = await launchApp(); await completeFirstRun(first, PASSCODE);
  const { id: courseId } = await invoke<{ id: string }>(first.page, 'library:addCourse', { name: 'Biology' });
  const { id: unitId } = await invoke<{ id: string }>(first.page, 'library:addUnit', { courseId, name: 'Evolution' });
  await Promise.all(appProcess.running.splice(0).map((app) => app.close()));
  const vault = new Vault(resolvePaths(userDataDir, documentsDir));
  expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
  vault.write((db) => {
    const now = new Date();
    const job = questionSetJob('questions-1', 'Questions: natural selection', input);
    addJob(db, { ask: { type: 'question-set', unitId, input }, job, files: [] }, now);
    makeBatch(db, [job.id], '/hand-off', now);
    markJob(db, job.id, 'answered', now);
    addDraft(db, { jobId: job.id, content: questions, note: '' }, now);
  }, []);
  await vault.lock();
  const ctx = await relaunch(); await unlock(ctx.page, PASSCODE);
  return ctx;
}

/** Approves it without the two that are left out, and opens what it became. */
async function withSet(fixtures: Fixtures): Promise<Ctx> {
  const ctx = await withDraft(fixtures);
  const [draft] = await invoke<{ id: string }[]>(ctx.page, 'drafts:list');
  await invoke(ctx.page, 'drafts:save', { id: draft!.id, content: questions, leftOut: LEFT_OUT });
  await invoke(ctx.page, 'drafts:approve', { id: draft!.id });
  await openSet(ctx.page);
  return ctx;
}

test('on the draft page questions are left out, moved and kept again, and only kept ones are saved', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page } = await withDraft({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const id = await openDraft(page);
  const opening = (n: number) => group(page, `Opening question ${n}`);
  const keep = (within: Locator) => within.getByRole('checkbox', { name: 'Keep' });
  const question = (within: Locator) => within.getByLabel('Question', { exact: true });
  await keep(opening(3)).uncheck();
  await button(page, 'Move up opening question 3').click();
  await button(page, 'Insert below opening question 1').click();
  const added = { question: 'What is new here?', howToUse: 'In pairs.', listenFor: 'Anything.' };
  await question(opening(2)).fill(added.question);
  await opening(2).getByLabel('How to run it').fill(added.howToUse);
  await opening(2).getByLabel('Listen for').fill(added.listenFor);
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openDraft(page);
  await expect(question(opening(3))).toHaveValue(questions.hooks[2]!.question);
  await expect(keep(opening(3))).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Keep', checked: false })).toHaveCount(1);

  await keep(opening(3)).check();
  await keep(opening(4)).uncheck();
  await keep(group(page, 'Check-in 2')).uncheck();
  const last = group(page, 'Check-in 1').getByLabel('Why', { exact: true });
  await last.press('ControlOrMeta+End');
  await page.keyboard.type(' Last');
  // Pressed without leaving the field, as a screen reader can.
  await button(page, 'Approve').dispatchEvent('click');
  await expect(page.getByText('You approved this draft.')).toBeVisible();

  const { becameId } = await invoke<{ becameId: string }>(page, 'drafts:get', { id });
  const { content } = await invoke<{ content: QuestionSet }>(page, 'questions:get', { id: becameId });
  const checkIns = questions.checkIns.filter((_, i) => i !== 1);
  expect(content).toEqual({
    title: questions.title,
    hooks: [questions.hooks[0], added, questions.hooks[2]],
    checkIns: [{ ...checkIns[0], explanation: `${checkIns[0]!.explanation} Last` }, ...checkIns.slice(1)],
  });
  // Now only to be read, with what was left out and the right choices in words.
  await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Left out', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('listitem').filter({ hasText: 'Right answer' })).toHaveText(
    questions.checkIns.filter(({ choices }) => choices.length > 0).map((checkIn) => `${checkIn.answer} ✓ Right answer`),
  );

  await openSet(page);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  for (const [i, { choices, answer: text }] of checkIns.entries()) {
    if (choices.length > 0) await expect(right(page, i + 1, 'ABCD'[choices.indexOf(text)]!)).toBeChecked();
    else await expect(group(page, `Check-in ${i + 1}`).getByLabel('Answer', { exact: true })).toHaveValue(text);
  }
});

test('prints one copy with answers and one for students that gives nothing away', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const ctx = await withSet({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const { page } = ctx;
  await expect(page.getByText('The copy for students has no answers.')).toBeVisible();
  const forTeacher = await printed(ctx, 'Print with answers');
  const forStudents = await printed(ctx, 'Print for students');
  for (const { question } of [...kept.hooks, ...kept.checkIns]) {
    expect(forTeacher).toContain(flat(question));
    expect(forStudents).toContain(flat(question));
  }
  const secrets = [
    ...kept.hooks.flatMap(({ howToUse, listenFor }) => [howToUse, listenFor]),
    ...kept.checkIns.flatMap(({ choices, answer: text, explanation }) => (choices.length > 0 ? [explanation] : [text, explanation])),
  ];
  for (const secret of secrets) {
    // Enough of it to know it by, and short enough to stand on one page.
    expect(forTeacher).toContain(flat(secret).slice(0, 60));
    expect(forStudents).not.toContain(flat(secret).slice(0, 25));
  }
  expect(forTeacher).toContain(`Answer: B. ${kept.checkIns[0]!.answer}`);
  expect(forTeacher).toContain('Do not hand it out.');
  expect(forStudents).not.toMatch(/answer|Listen for|How to run|Why:|✓/i);
  for (const gone of [questions.hooks[2]!, questions.checkIns[1]!]) expect(forTeacher).not.toContain(flat(gone.question).slice(0, 60));

  // As a file too, with what was typed last.
  await group(page, 'Opening question 1').getByLabel('Question', { exact: true }).fill('What changed in the field?');
  await button(page, 'Save for students as PDF').dispatchEvent('click');
  await expect.poll(() => lastPdfText(ctx.app)).toContain('What changed in the field?');
  await button(page, 'Save with answers as PDF').click();
  await expect.poll(() => lastPdfText(ctx.app)).toContain('Do not hand it out.');
});

test('the answer follows its choice, also while two choices are the same', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const ctx = await withSet({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const { page } = ctx;
  await textOf(page, 1, 'A').fill('Water');
  await textOf(page, 1, 'B').fill('Wat');
  await textOf(page, 1, 'B').press('End');
  for (const key of 'er') await page.keyboard.press(key);
  const same = page.getByText('Choices A and B are the same. Change one of them.');
  await expect(same).toBeVisible();
  await page.keyboard.press('s');
  await expect(same).toHaveCount(0);
  await expect(right(page, 1, 'B')).toBeChecked();
  await expect(textOf(page, 1, 'A')).toHaveValue('Water');
  expect(await printed(ctx, 'Print with answers')).toContain('Answer: B. Waters');

  await button(page, 'Move up choice B of check-in 1').click();
  await expect(button(page, 'Move down choice A of check-in 1')).toBeFocused();
  await expect(right(page, 1, 'A')).toBeChecked();
  await expect(textOf(page, 1, 'A')).toHaveValue('Waters');

  // Without the right one, the page asks for another and the set is saved all the same.
  await button(page, 'Remove choice A of check-in 1').click();
  await expect(textOf(page, 1, 'A')).toBeFocused();
  const pick = page.getByText('Check-in 1: choose the right answer.');
  await expect(pick).toBeVisible();
  await expect(group(page, 'Check-in 1').getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openSet(page);
  await expect(pick).toBeVisible();
  await expect(group(page, 'Check-in 1').getByText('Answer: Waters')).toBeVisible();
  await right(page, 1, 'B').check();
  await expect(pick).toHaveCount(0);
  expect(await printed(ctx, 'Print with answers')).toContain(`Answer: B. ${kept.checkIns[0]!.choices[2]}`);
});

test('an open question gets choices and loses them by keyboard, with its answer kept', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page } = await withSet({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  // The third one that was kept is an open question.
  const text = kept.checkIns[2]!.answer;
  const checkIn = group(page, 'Check-in 3');
  const add = button(page, 'Add choice to check-in 3');
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(textOf(page, 3, 'A')).toBeFocused();
  await expect(notice(page)).toContainText('Check-in 3, choice A needs text.');
  await page.keyboard.type('Moths');
  await expect(checkIn.getByText(text)).toBeVisible();
  await expect(checkIn.getByText('Check-in 3: choose the right answer. Picking one replaces the answer above.')).toBeVisible();
  for (let n = 2; n <= 5; n += 1) {
    await add.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type(`Moths ${n}`);
  }
  await expect(add).toBeDisabled();
  await expect(notice(page)).toHaveCount(0);
  await right(page, 3, 'A').focus();
  await page.keyboard.press('Space');
  await expect(checkIn.getByText(text)).toHaveCount(0);

  for (let n = 1; n <= 5; n += 1) {
    await button(page, 'Remove choice A of check-in 3').focus();
    await page.keyboard.press('Enter');
  }
  await expect(add).toBeFocused();
  await expect(checkIn.getByLabel('Answer', { exact: true })).toHaveValue(text);

  // The arrow keys go from choice to choice, and pick.
  await right(page, 1, 'B').focus();
  await page.keyboard.press('ArrowDown');
  await expect(right(page, 1, 'C')).toBeFocused();
  await expect(right(page, 1, 'C')).toBeChecked();
  await expect(right(page, 1, 'B')).not.toBeChecked();

  await button(page, 'Move up opening question 2').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Move down opening question 1')).toBeFocused();
  await expect(group(page, 'Opening question 1').getByLabel('Question', { exact: true })).toHaveValue(kept.hooks[1]!.question);
  await button(page, 'Insert below opening question 1').focus();
  await page.keyboard.press('Enter');
  await expect(group(page, 'Opening question 2').getByLabel('Question', { exact: true })).toBeFocused();
  await expect(notice(page)).toContainText('Opening question 2 needs the question.');
  await button(page, 'Remove opening question 2').focus();
  await page.keyboard.press('Enter');
  await expect(notice(page)).toHaveCount(0);
  await button(page, 'Remove opening question 2').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toContainText('Remove opening question 2 and everything in it?');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Remove opening question 2')).toBeFocused();
});

test('a question set that is gone says so, and deleting one asks first', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const { page } = await withSet({ launchApp, relaunch, appProcess, userDataDir, documentsDir });
  const address = new URL(page.url()).hash;
  await button(page, 'Delete').click();
  await expect(page.getByText(`Delete “${questions.title}”? You cannot get it back.`)).toBeVisible();
  await button(page, 'Delete it').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Evolution' })).toBeVisible();
  await expect(page.getByRole('link', { name: questions.title })).toHaveCount(0);
  for (const to of [address, '#/teaching/questions/q1']) {
    await page.evaluate((hash) => { window.location.hash = hash; }, to);
    await expect(page.getByRole('heading', { level: 1, name: 'Question set' })).toBeFocused();
    await expect(page.getByRole('alert')).toHaveText('That question set is no longer there.');
  }
});
