// Asking Claude for a lesson outline, with files of the unit.
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { HandoffView } from '../src/shared/contract/handoff';
import type { LibraryView } from '../src/shared/contract/library';
import { requestSchema } from '../src/main/handoff/formats';
import { completeFirstRun, expect, goTo, test } from './fixtures';

const PASSCODE = 'correct horse';
const TOPIC = 'Why do plant cells not burst in pure water?';
const ONLY_THE_BEGINNING = 'Only the beginning of this file goes to Claude.';
const samples = path.resolve(__dirname, '../src/main/features/library/samples');

const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const picker = (page: Page) => page.getByRole('group', { name: 'Files from this unit' });
const tick = (page: Page, name: string) => picker(page).getByRole('checkbox', { name, exact: true });
const add = (page: Page) => button(page, 'Add to the outbox');
const outbox = async (page: Page) => (await invoke<HandoffView>(page, 'handoff:get')).outbox;
const unitPath = (documentsDir: string, ...names: string[]) => path.join(documentsDir, "Teacher's Helper", 'Library', 'Biology', ...names);

/** Presses Tab until something has the focus, as she would without a mouse. */
async function tabTo(page: Page, target: ReturnType<typeof button>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('Tab does not lead there');
}

/** Puts files into units of the course Biology, each as `unit/name`, and waits until all are listed. Gives the ids of the units. */
async function fill(page: Page, documentsDir: string, files: Record<string, string | { sample: string }>, units: string[] = []) {
  for (const unit of units) await mkdir(unitPath(documentsDir, unit), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const file = unitPath(documentsDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    if (typeof content === 'string') await writeFile(file, content);
    else await copyFile(path.join(samples, content.sample), file);
  }
  const listed = async () => (await invoke<LibraryView>(page, 'library:get')).courses.flatMap((course) => course.units);
  await expect.poll(async () => (await listed()).flatMap((unit) => unit.materials).length).toBe(Object.keys(files).length);
  await expect.poll(async () => (await listed()).map(({ name }) => name)).toEqual(expect.arrayContaining(units));
  return Object.fromEntries((await listed()).map(({ id, name }) => [name, id])) as Record<string, string>;
}

test('an outline is asked for with files of the unit, looked at and sent, by keyboard alone', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const units = await fill(page, documentsDir, {
    'Transport/Reading.docx': { sample: 'a.docx' },
    'Transport/Week 1/Long notes.txt': 'Water moves. '.repeat(6000),
    'Transport/Membrane.png': 'x',
    'Transport/Old quiz.doc': 'x',
    'Transport/Nothing.txt': '',
  });
  await open(page, `/teaching/units/${units.Transport}`);
  await tabTo(page, link(page, 'Ask Claude for a lesson outline'));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Ask Claude for a lesson outline')).toBeFocused();
  await expect(page.getByText('Claude sees what you type here. Do not put in anything about a student.')).toBeVisible();
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Transport');
  for (const [label, value, limits] of [['Minutes in a class', '50', '10 to 300.'], ['Days', '1', '1 to 10.']] as const) {
    await expect(page.getByLabel(label)).toHaveValue(value);
    await expect(page.getByLabel(label)).toHaveAccessibleDescription(limits);
  }
  await expect(page.getByLabel('Topic')).toHaveAccessibleDescription(/Up to 500 characters\.$/);
  await expect(page.getByLabel('Anything else')).toHaveAccessibleDescription(/Up to 2,000 characters\.$/);

  await expect(picker(page).getByText('Tick teaching materials only, never student work.')).toBeVisible();
  await expect(picker(page)).toHaveAccessibleDescription(/never student work\..*up to 20 files.*20,000 characters.*100,000/);
  await expect(picker(page).getByRole('checkbox')).toHaveCount(5);
  await expect(picker(page).getByRole('checkbox', { checked: true })).toHaveCount(0);
  for (const [name, why] of [
    ['Membrane.png', 'The app cannot read any text in this kind of file.'],
    ['Old quiz.doc', 'The app cannot read this kind of file. Save it as a PDF and tick that.'],
    ['Nothing.txt', 'This file is empty.'],
  ] as const) {
    await expect(tick(page, name)).toBeDisabled();
    await expect(tick(page, name)).toHaveAccessibleDescription(why);
    await expect(picker(page).getByText(why)).toBeVisible();
  }
  await expect(tick(page, 'Long notes.txt in Week 1')).toHaveAccessibleDescription(ONLY_THE_BEGINNING);

  // Nothing is ticked by going through the form, and the topic is needed.
  await tabTo(page, add(page));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('“Topic” cannot be empty.');
  await expect(page.getByLabel('Topic')).toBeFocused();
  await page.keyboard.type(TOPIC);
  await tabTo(page, page.getByLabel('Days'));
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('2');
  await tabTo(page, tick(page, 'Long notes.txt in Week 1'));
  await page.keyboard.press('Space');
  await page.keyboard.press('Shift+Tab');
  await expect(tick(page, 'Reading.docx')).toBeFocused();
  await page.keyboard.press('Space');
  await tabTo(page, add(page));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for a lesson outline, in Transport.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: TOPIC })).toBeVisible();
  await expect(link(page, 'Ask Claude for a lesson outline')).toBeVisible();
  await tabTo(page, button(page, 'Send to Claude…'));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'What Claude gets')).toBeFocused();
  await expect(page.getByRole('term').filter({ hasText: 'Your file' })).toHaveText(['Your file “Long notes.txt”', 'Your file “Reading.docx”']);
  await expect(page.getByRole('definition').filter({ hasText: ONLY_THE_BEGINNING })).toHaveText(/^Only the beginning of this file goes to Claude\.\s+Water moves\./);
  await expect(page.getByRole('definition').filter({ hasText: /A note on aquaporins/i })).toBeVisible();
  await tabTo(page, button(page, 'Send'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Claude drafts')).toBeFocused();

  const requests = path.join(documentsDir, "Teacher's Helper", 'Claude hand-off', 'requests');
  const [batch, ...more] = readdirSync(requests).filter((name) => !name.startsWith('.'));
  expect(more).toEqual([]);
  const { jobs } = requestSchema.parse(JSON.parse(readFileSync(path.join(requests, batch!, 'request.json'), 'utf8')));
  expect(jobs).toMatchObject([{
    type: 'lesson-outline', title: TOPIC, attachments: [],
    input: {
      topic: TOPIC, unit: 'Transport', classMinutes: 50, days: 2, misconceptions: [], notes: '',
      materials: [{ title: 'Long notes.txt', complete: false }, { title: 'Reading.docx', complete: true }],
    },
  }]);
  expect(existsSync(path.join(requests, batch!, 'files'))).toBe(false);
});

test('a file that cannot go along is named, and keeps its tick until she takes it off', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const units = await fill(page, documentsDir, {
    'Transport/Reading.docx': { sample: 'a.docx' },
    'Transport/Locked.pdf': { sample: 'locked.pdf' },
    'Transport/Notes.txt': 'Cell walls.',
  });
  await open(page, `/claude-drafts/ask/lesson-outline?unit=${units.Transport}`);
  await page.getByLabel('Topic').fill(TOPIC);
  for (const name of ['Reading.docx', 'Locked.pdf', 'Notes.txt']) await tick(page, name).check();
  // Only reading it tells.
  await add(page).click();
  await expect(page.getByRole('alert')).toHaveText(
    '“Locked.pdf” has no text that can be read. It may be a scan or a picture, or have a password. Ask without it, or use another file.',
  );
  await expect(tick(page, 'Locked.pdf')).toBeChecked();
  await tick(page, 'Locked.pdf').uncheck();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await rm(unitPath(documentsDir, 'Transport', 'Notes.txt'));
  await expect(picker(page).getByText('This file is no longer in this unit.')).toBeVisible();
  await expect(tick(page, 'Notes.txt')).toBeChecked();
  await add(page).click();
  await expect(page.getByRole('alert')).toHaveText(
    '“Files from this unit” has “Notes.txt” ticked, which is no longer there. Take off its tick. If you put the file back, tick it again.',
  );
  await expect(picker(page)).toBeFocused();
  expect(await outbox(page)).toEqual([]);
  await tick(page, 'Notes.txt').press('Space');
  await expect(tick(page, 'Notes.txt')).toHaveCount(0);
  await expect(picker(page)).toBeFocused();
  // Put back, it has to be ticked again, as the sentence says.
  await writeFile(unitPath(documentsDir, 'Transport', 'Notes.txt'), 'Cell walls.');
  await expect(tick(page, 'Notes.txt')).not.toBeChecked();
  await add(page).click();
  await expect(page.getByText('You ask for a lesson outline, in Transport.')).toBeVisible();
});

test('files belong to a unit, so no tick stays when she takes another one', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const form = (query = '') => open(page, `/claude-drafts/ask/lesson-outline${query}`);
  await form();
  await expect(picker(page).getByText('You have no units yet, so there are no files to tick.')).toBeVisible();

  const units = await fill(page, documentsDir, { 'Transport/Notes.txt': 'Cell walls.', 'Enzymes/Foam.txt': 'Foam.' }, ['Cells']);
  await expect(picker(page).getByText('Choose your unit above to tick files from it.')).toBeVisible();
  const choose = (name: string) => page.getByLabel('Your unit').selectOption({ label: name });
  await choose('Biology: Transport');
  await page.getByLabel('Topic').fill(TOPIC);
  await tick(page, 'Notes.txt').check();
  await goTo(page, 'Today');
  await form();
  await expect(tick(page, 'Notes.txt')).toBeChecked();
  // The same unit again is no change.
  await goTo(page, 'Today');
  await form(`?unit=${units.Transport}`);
  await expect(tick(page, 'Notes.txt')).toBeChecked();

  await choose('Biology: Enzymes');
  await expect(tick(page, 'Foam.txt')).not.toBeChecked();
  await expect(picker(page).getByRole('checkbox')).toHaveCount(1);
  await choose('Biology: Transport');
  await expect(tick(page, 'Notes.txt')).not.toBeChecked();
  await choose('Biology: Cells');
  await expect(picker(page).getByText('There are no files in this unit yet.')).toBeVisible();
  await choose('No unit');
  await expect(picker(page).getByText('Choose your unit above to tick files from it.')).toBeVisible();

  // From the page of another unit, too.
  await choose('Biology: Transport');
  await tick(page, 'Notes.txt').check();
  await goTo(page, 'Today');
  await form(`?unit=${units.Enzymes}`);
  await expect(page.getByLabel('Topic')).toHaveValue(TOPIC);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes');
  await expect(picker(page).getByRole('checkbox')).toHaveCount(1);
  await add(page).click();
  await expect(page.getByText('You ask for a lesson outline, in Enzymes.')).toBeVisible();
  const [job] = await outbox(page);
  expect(await invoke(page, 'handoff:getAsk', { jobId: job!.id })).toMatchObject({ ask: { unitId: units.Enzymes, materialIds: [] }, files: [] });

  await rm(unitPath(documentsDir, 'Enzymes'), { recursive: true });
  await form(`?unit=${units.Enzymes}`);
  await expect(picker(page).getByText('The folder of this unit cannot be found just now, so its files cannot be read.')).toBeVisible();
});

test('a request in the outbox is changed with its ticks, and says if a file has gone since', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const units = await fill(page, documentsDir, { 'Transport/Notes.txt': 'Cell walls. '.repeat(2000), 'Transport/Reading.docx': { sample: 'a.docx' }, 'Transport/More.txt': 'More.' });
  await open(page, `/claude-drafts/ask/lesson-outline?unit=${units.Transport}`);
  await page.getByLabel('Topic').fill(TOPIC);
  for (const name of ['Reading.docx', 'Notes.txt']) await tick(page, name).check();
  await add(page).click();
  await link(page, 'Change').click();
  await expect(heading(page, 'Change your request for a lesson outline')).toBeFocused();
  await expect(page.getByLabel('Topic')).toHaveValue(TOPIC);
  for (const [name, ticked] of [['Reading.docx', true], ['Notes.txt', true], ['More.txt', false]] as const) {
    await expect(tick(page, name)).toBeChecked({ checked: ticked });
  }
  // Its size did not tell before it was read.
  const wasCut = 'Only the beginning of this file was in the request.';
  await expect(tick(page, 'Notes.txt')).toHaveAccessibleDescription(wasCut);
  await expect(page.getByText(wasCut)).toHaveCount(1);
  await button(page, 'Cancel').click();

  await rm(unitPath(documentsDir, 'Transport', 'Notes.txt'));
  await expect.poll(async () => (await invoke<LibraryView>(page, 'library:get')).courses[0]!.units[0]!.materials.length).toBe(2);
  await link(page, 'Change').click();
  await expect(tick(page, 'Reading.docx')).toBeChecked();
  const gone = tick(page, 'Notes.txt');
  await expect(gone).toBeChecked();
  await expect(gone).toHaveAccessibleDescription('This file is no longer in this unit.');
  await button(page, 'Save the change').click();
  await expect(page.getByRole('alert')).toHaveText(
    '“Files from this unit” has “Notes.txt” ticked, which is no longer there. Take off its tick. If you put the file back, tick it again.',
  );
  await gone.click(); // and its row goes
  await expect(gone).toHaveCount(0);
  await button(page, 'Save the change').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await link(page, 'See what Claude gets').click();
  await expect(page.getByRole('term').filter({ hasText: 'Your file' })).toHaveText(['Your file “Reading.docx”']);
});

const topics = (page: Page) => page.getByRole('group', { name: 'Things students got wrong before' });
const topicSummary = (page: Page) => page.locator('summary', { hasText: 'Things students got wrong before' });
const topic = (page: Page, name: string) => topics(page).getByRole('checkbox', { name, exact: true });
const learn = (page: Page, name: string, unit = '') =>
  invoke<{ id: string }>(page, 'comments:save', { id: null, kind: 'misconception', topic: name, text: 'Words that stay here.', unit });

test('topics of the comment bank go as the words she ticks, those of the unit offered first', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const units = await fill(page, documentsDir, {}, ['Transport']);
  await learn(page, 'Water pulls itself', 'transport');
  await learn(page, 'A graph is a picture');
  await open(page, `/claude-drafts/ask/lesson-outline?unit=${units.Transport}`);
  await page.getByLabel('Topic').fill(TOPIC);
  await tabTo(page, topicSummary(page));
  await page.keyboard.press('Enter');
  await expect(topics(page).getByRole('paragraph').first()).toHaveText('Only these words go to Claude. Do not tick a topic that names a student.');
  await expect(topics(page)).toHaveAccessibleDescription(/names a student\. Tick up to 20 of them\.$/);
  await expect(topics(page).getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(topics(page).getByRole('listitem').first()).toHaveText('Water pulls itself');
  // It stays open with another unit, which has another order.
  await page.getByLabel('Your unit').selectOption({ label: 'No unit' });
  await expect(topics(page).getByRole('listitem').first()).toHaveText('A graph is a picture');
  await page.getByLabel('Your unit').selectOption({ label: 'Biology: Transport' });
  await expect(topics(page).getByRole('listitem').first()).toHaveText('Water pulls itself');
  await topicSummary(page).focus();
  await page.keyboard.press('Tab');
  await expect(topic(page, 'Water pulls itself')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(topicSummary(page)).toHaveText('Things students got wrong before (1 ticked)');

  const boxes = topics(page).getByRole('checkbox');
  for (let i = 1; i <= 20; i++) await boxes.nth(i).check();
  await topicSummary(page).click(); // closed
  await add(page).click();
  await expect(page.getByRole('alert')).toHaveText('“Things students got wrong before” has 21 topics ticked. Keep it to 20.');
  await expect(topics(page)).toBeFocused();
  for (let i = 1; i <= 20; i++) await boxes.nth(i).uncheck();
  await topic(page, 'A graph is a picture').check();
  // One that she deletes from the bank meanwhile is offered no more, and does not go.
  const bank = await invoke<{ id: string; topic: string }[]>(page, 'comments:list');
  await invoke(page, 'comments:delete', { id: bank.find((one) => one.topic === 'A graph is a picture')!.id });
  await expect(topic(page, 'A graph is a picture')).toHaveCount(0);
  await expect(topicSummary(page)).toHaveText('Things students got wrong before (1 ticked)');
  await add(page).click();
  await link(page, 'See what Claude gets').click();
  await expect(page.getByRole('definition').getByText('Water pulls itself', { exact: true })).toBeVisible();
  await expect(page.getByText('Words that stay here.')).toHaveCount(0);

  // In the request that has it, it can stay or go.
  await invoke(page, 'comments:delete', { id: bank.find((one) => one.topic === 'Water pulls itself')!.id });
  await link(page, 'Back to Claude drafts').click();
  await link(page, 'Change').click();
  await expect(topic(page, 'Water pulls itself')).toBeChecked();
  await expect(topic(page, 'Water pulls itself')).toHaveAccessibleDescription('This topic is no longer in your comment bank.');
  await page.getByLabel('Days').fill('2');
  await button(page, 'Save the change').click();
  const [job] = await outbox(page);
  expect(await invoke(page, 'handoff:getAsk', { jobId: job!.id })).toMatchObject({ ask: { input: { days: 2, misconceptions: ['Water pulls itself'] } } });
  await open(page, `/claude-drafts/ask/lesson-outline?unit=${units.Transport}`);
  await expect(topicSummary(page)).toBeVisible();
  await topicSummary(page).click();
  await expect(topic(page, 'Water pulls itself')).toHaveCount(0);

  for (const { id } of await invoke<{ id: string }[]>(page, 'comments:list')) await invoke(page, 'comments:delete', { id });
  await expect(topicSummary(page)).toHaveCount(0);
});
