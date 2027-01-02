// Asking Claude for a rubric, from directions that she pastes or from a file of hers.
import { copyFile, mkdir, rm, truncate, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { HandoffView } from '../src/shared/contract/handoff';
import type { LibraryView } from '../src/shared/contract/library';
import { requestSchema } from '../src/main/handoff/formats';
import { completeFirstRun, expect, goTo, test } from './fixtures';

const PASSCODE = 'correct horse';
const DIRECTIONS = 'Build a model of a cell membrane.\nShow two proteins.';
const TEACHING_ONLY = 'Choose teaching materials only, never student work.';
const samples = path.resolve(__dirname, '../src/main/features/library/samples');

const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const way = (page: Page, name: 'Paste them here' | 'Use a file from this unit') => page.getByRole('group', { name: 'The directions' }).getByRole('radio', { name });
const pasted = (page: Page) => page.getByRole('textbox', { name: 'Directions', exact: true });
const fileMenu = (page: Page) => page.getByLabel('File with the directions');
const itselfToo = (page: Page) => page.getByRole('checkbox', { name: 'Send the file itself too' });
const assignment = (page: Page) => page.getByLabel('Assignment');
const add = (page: Page) => button(page, 'Add to the outbox');
const told = (page: Page, term: string) => page.locator('dl > div').filter({ has: page.getByRole('term').getByText(term, { exact: true }) }).getByRole('definition');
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

const listed = async (page: Page) => (await invoke<LibraryView>(page, 'library:get')).courses.flatMap((course) => course.units);

/** Puts files into units of the course Biology, each as `unit/name`. Gives the ids of the units once all are listed. */
async function fill(page: Page, documentsDir: string, files: Record<string, string | { sample: string } | { bytes: number }>) {
  for (const [name, content] of Object.entries(files)) {
    const file = unitPath(documentsDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    if (typeof content === 'object' && 'sample' in content) await copyFile(path.join(samples, content.sample), file);
    else await writeFile(file, typeof content === 'string' ? content : '');
    if (typeof content === 'object' && 'bytes' in content) await truncate(file, content.bytes);
  }
  await expect.poll(async () => (await listed(page)).flatMap((unit) => unit.materials).length).toBe(Object.keys(files).length);
  return Object.fromEntries((await listed(page)).map(({ id, name }) => [name, id])) as Record<string, string>;
}

/** What was sent: the jobs, and the folder of their files. */
function sent(documentsDir: string) {
  const requests = path.join(documentsDir, "Teacher's Helper", 'Claude hand-off', 'requests');
  const batches = readdirSync(requests).filter((name) => !name.startsWith('.'));
  expect(batches).toHaveLength(1);
  const batch = path.join(requests, batches[0]!);
  return { files: path.join(batch, 'files'), jobs: requestSchema.parse(JSON.parse(readFileSync(path.join(batch, 'request.json'), 'utf8'))).jobs };
}

test('a rubric is asked for with pasted directions, looked at and sent, by keyboard alone', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await open(page, '/claude-drafts');
  await tabTo(page, link(page, 'Ask Claude for a rubric'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ask Claude for a rubric')).toBeFocused();
  await expect(page.getByText('Claude sees what you type here. Do not put in anything about a student.')).toBeVisible();
  const [levels, points] = [page.getByLabel('Levels for each criterion'), page.getByLabel('Points in all')];
  await expect(levels).toHaveValue('4');
  await expect(levels).toHaveAccessibleDescription('2 to 6.');
  await expect(points).toHaveValue('');
  await expect(points).toHaveAccessibleDescription(/1 to 1,000\.$/);
  await expect(assignment(page)).toHaveAccessibleDescription(/Up to 200 characters\.$/);
  await expect(pasted(page)).toHaveAccessibleDescription(/Up to 50,000 characters\.$/);
  await expect(way(page, 'Paste them here')).toBeChecked();

  await tabTo(page, add(page));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('“Assignment” cannot be empty.');
  await expect(assignment(page)).toBeFocused();
  await page.keyboard.type('Cell model');
  await tabTo(page, add(page));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('“Directions” cannot be empty.');
  await expect(pasted(page)).toBeFocused();
  await page.keyboard.insertText(DIRECTIONS);
  await points.fill('100');
  await tabTo(page, add(page));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for a rubric.')).toBeVisible();
  await tabTo(page, button(page, 'Send to Claude…'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'What Claude gets')).toBeFocused();
  await expect(told(page, 'Directions')).toHaveText(DIRECTIONS);
  await expect(page.getByText('Files that go along')).toHaveCount(0);
  await tabTo(page, button(page, 'Send'));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  const { jobs, files } = sent(documentsDir);
  expect(jobs).toMatchObject([{
    type: 'rubric-draft', title: 'Cell model', attachments: [],
    input: { assignment: 'Cell model', directions: DIRECTIONS, levelsPerCriterion: 4, totalPoints: 100, notes: '' },
  }]);
  expect(existsSync(files)).toBe(false);
});

test('a Word file goes as text and a scan as a file, and she sees which before it is sent', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const units = await fill(page, documentsDir, {
    'Cells/Directions.docx': { sample: 'a.docx' },
    'Cells/Scans/Photo.png': 'The bytes of a picture',
    'Cells/Long.txt': 'Measure the cell. '.repeat(3000),
  });
  await open(page, `/teaching/units/${units.Cells}`);
  await link(page, 'Ask Claude for a rubric').press('Enter');

  const ask = async (name: string, file: string, too = false) => {
    await assignment(page).fill(name);
    await way(page, 'Use a file from this unit').check();
    await fileMenu(page).selectOption({ label: file });
    if (too) await itselfToo(page).check();
  };
  await ask('Word', 'Directions.docx');
  await expect(page.getByText(TEACHING_ONLY)).toBeVisible();
  await expect(fileMenu(page)).toHaveAccessibleDescription(/Claude gets the text of the file.*more than 50,000 characters.*the file itself.*20 MB/);
  await add(page).click();
  await expect(page.getByText('You ask for a rubric, in Cells.')).toHaveCount(1);
  for (const [name, file, too] of [['Scan', 'Photo.png in Scans', false], ['Long', 'Long.txt', false], ['Both', 'Directions.docx', true]] as const) {
    await open(page, `/claude-drafts/ask/rubric-draft?unit=${units.Cells}`);
    await ask(name, file, too);
    if (name === 'Scan') await expect(fileMenu(page)).toHaveAccessibleDescription(/^The app cannot read any text in this kind of file, so Claude gets the file itself\./);
    await add(page).click();
    await expect(page.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
  }

  await button(page, 'Send to Claude…').click();
  const request = (name: string) => page.getByRole('region', { name, exact: true });
  const fromWord = 'Directions, from your file “Directions.docx”';
  for (const name of ['Word', 'Both']) {
    await expect(request(name).getByRole('term').getByText(fromWord)).toBeVisible();
    await expect(request(name).getByRole('definition').filter({ hasText: /A note on aquaporins/i })).toBeVisible();
  }
  await expect(request('Word').getByText('Files that go along')).toHaveCount(0);
  await expect(request('Scan').getByText('In your file “Photo.png”, which goes along as it is. The app cannot read any text in it: it may be a scan or a picture, or have a password.')).toBeVisible();
  await expect(request('Long').getByText('In your file “Long.txt”, which goes along as it is. It has more than 50,000 characters.')).toBeVisible();
  for (const [name, file] of [['Scan', 'Photo.png'], ['Long', 'Long.txt'], ['Both', 'Directions.docx']] as const) {
    await expect(request(name).getByRole('button', { name: 'Open' })).toHaveAccessibleDescription(file);
  }
  await request('Scan').getByRole('button', { name: 'Open' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__thTest.openedPaths)).toEqual([expect.stringMatching(/Photo\.png$/)]);
  await button(page, 'Send').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();

  const { jobs, files } = sent(documentsDir);
  expect(jobs.map(({ title, attachments, input }) => [title, attachments, input.directions === ''])).toEqual([
    ['Word', [], false], ['Scan', ['files/Photo.png'], true], ['Long', ['files/Long.txt'], true], ['Both', ['files/Directions.docx'], false],
  ]);
  expect(readFileSync(path.join(files, 'Photo.png'), 'utf8')).toBe('The bytes of a picture');
  // With a normal chat she has to attach them herself.
  await page.getByText('Without the shared folder').click();
  await expect(page.getByText('If there is a folder named files beside it, attach what is in that too.')).toBeVisible();
});

test('only one way goes, and nothing is lost by changing to the other', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const form = (query = '') => open(page, `/claude-drafts/ask/rubric-draft${query}`);
  await form();
  await way(page, 'Use a file from this unit').check();
  await expect(fileMenu(page)).toHaveAccessibleDescription(/^You have no units yet, so there are no files to choose\./);
  const units = await fill(page, documentsDir, { 'Cells/Directions.docx': { sample: 'a.docx' }, 'Energy/Other.txt': 'Measure it.' });
  await expect(fileMenu(page)).toHaveAccessibleDescription(/^Choose your unit above to choose a file from it\./);
  await page.getByLabel('Your unit').selectOption({ label: 'Biology: Cells' });
  await assignment(page).fill('Cell model');
  await add(page).click();
  await expect(page.getByRole('alert')).toHaveText('“File with the directions” is not chosen yet.');
  await expect(fileMenu(page)).toBeFocused();
  await fileMenu(page).selectOption({ label: 'Directions.docx' });

  const fileStays = 'The file “Directions.docx” does not go to Claude. It is still chosen if you change back.';
  const textStays = 'What you pasted does not go to Claude. It is still here if you change back.';
  await way(page, 'Paste them here').check();
  await expect(page.getByText(fileStays)).toBeVisible();
  await expect(fileMenu(page)).toHaveCount(0);
  await pasted(page).fill(DIRECTIONS);
  await way(page, 'Use a file from this unit').check();
  await expect(page.getByText(textStays)).toBeVisible();
  await expect(pasted(page)).toHaveCount(0);
  expect(await fileMenu(page).evaluate((menu: HTMLSelectElement) => menu.selectedOptions[0]!.text)).toBe('Directions.docx');
  await goTo(page, 'Today');
  await form();
  await way(page, 'Paste them here').check();
  await expect(pasted(page)).toHaveValue(DIRECTIONS);
  await add(page).click();
  await expect(page.getByText('You ask for a rubric, in Cells.')).toBeVisible();
  const [job] = await outbox(page);
  expect(await invoke(page, 'handoff:getAsk', { jobId: job!.id })).toMatchObject({ ask: { materialId: null, sendFile: false, input: { directions: DIRECTIONS } }, files: [] });

  // A file belongs to its unit.
  await form(`?unit=${units.Cells}`);
  await expect(assignment(page)).toHaveValue('');
  await way(page, 'Use a file from this unit').check();
  await fileMenu(page).selectOption({ label: 'Directions.docx' });
  await page.getByLabel('Your unit').selectOption({ label: 'Biology: Energy' });
  await expect(fileMenu(page)).toHaveValue('');
  await page.getByLabel('Your unit').selectOption({ label: 'Biology: Cells' });
  await fileMenu(page).selectOption({ label: 'Directions.docx' });
  await goTo(page, 'Today');
  await form(`?unit=${units.Energy}`);
  await expect(way(page, 'Use a file from this unit')).toBeChecked();
  await expect(fileMenu(page)).toHaveValue('');
});

test('a request is changed with its file, and says if the file is gone or cannot go', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const units = await fill(page, documentsDir, {
    'Cells/Directions.docx': { sample: 'a.docx' }, 'Cells/Film.mov': { bytes: 21 * 1024 * 1024 }, 'Cells/Nothing.txt': '',
  });
  await open(page, `/claude-drafts/ask/rubric-draft?unit=${units.Cells}`);
  await assignment(page).fill('Cell model');
  await way(page, 'Use a file from this unit').check();
  for (const [name, why] of [
    ['Film.mov', 'is larger than 20 MB. Choose a smaller one, or paste the directions'],
    ['Nothing.txt', 'is empty. Choose another one'],
  ] as const) {
    await fileMenu(page).selectOption({ label: name });
    await expect(page.locator('.ask-about')).toHaveText(`This file ${why}.`);
    await add(page).click();
    await expect(page.getByRole('alert')).toHaveText(`“File with the directions” has “${name}” chosen, which ${why}.`);
    await expect(fileMenu(page)).toBeFocused();
  }
  await fileMenu(page).selectOption({ label: 'Directions.docx' });
  await itselfToo(page).check();
  await add(page).click();
  await link(page, 'Change').click();
  await expect(heading(page, 'Change your request for a rubric')).toBeFocused();
  await expect(assignment(page)).toHaveValue('Cell model');
  await expect(way(page, 'Use a file from this unit')).toBeChecked();
  await expect(itselfToo(page)).toBeChecked();

  await rm(unitPath(documentsDir, 'Cells', 'Directions.docx'));
  await expect(fileMenu(page)).toHaveAccessibleDescription(/^“Directions\.docx” is no longer in this unit\. Choose another file\./);
  await button(page, 'Save the change').click();
  await expect(page.getByRole('alert')).toHaveText('“File with the directions” has “Directions.docx” chosen, which is no longer there. Choose another one.');
  await way(page, 'Paste them here').check();
  await pasted(page).fill(DIRECTIONS);
  await button(page, 'Save the change').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await link(page, 'See what Claude gets').click();
  await expect(told(page, 'Directions')).toHaveText(DIRECTIONS);
  await expect(page.getByText('Files that go along')).toHaveCount(0);
});

test('a file that changed after she added the request goes only once she has saved that again', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const units = await fill(page, documentsDir, { 'Cells/Scan.png': 'As it was' });
  await open(page, `/claude-drafts/ask/rubric-draft?unit=${units.Cells}`);
  await assignment(page).fill('Cell model');
  await way(page, 'Use a file from this unit').check();
  await fileMenu(page).selectOption({ label: 'Scan.png' });
  await add(page).click();
  await button(page, 'Send to Claude…').click();
  await expect(heading(page, 'What Claude gets')).toBeFocused();
  await writeFile(unitPath(documentsDir, 'Cells', 'Scan.png'), 'As it is now');
  await button(page, 'Send').click();
  const changed = '“Scan.png” has changed since you added this request. Look at the file, then choose Change at the request, and Save the change.';
  await expect(page.getByRole('alert')).toHaveText(changed);
  await link(page, 'Back to Claude drafts').click();
  await expect(page.getByText(changed)).toBeVisible();
  await link(page, 'Change').click();
  await button(page, 'Save the change').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText(changed)).toHaveCount(0);
  await button(page, 'Send to Claude…').click();
  await button(page, 'Send').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  expect(readFileSync(path.join(sent(documentsDir).files, 'Scan.png'), 'utf8')).toBe('As it is now');
});
