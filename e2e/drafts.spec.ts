// The list of drafts and the page of one. The test plays Claude, and answers through the folder or by hand.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import type { LabContent } from '../src/shared/content-formats';
import type { Draft, DraftInfo } from '../src/shared/contract/handoff';
import { sampleLab, sampleResult } from '../src/main/handoff/fixtures';
import { RESULT_MAX_BYTES, requestSchema, resultFileName, type HandoffResult } from '../src/main/handoff/formats';
import { captureReady, caretAtEnd, completeFirstRun, expect, goTo, setNow, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const MARKUP = '<b>Look</b> at [step 2](https://example.com) first.';
const CHECK = 'Draft from Claude. Check it before you use it.';
const LATE = 'Still nothing? Look in the Claude app: it may have a question for you.';
const NOT_ALL = 'This is not an answer from Claude, or not all of it. Bring in the whole file, or the whole text.';

const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const drafts = (page: Page) => invoke<DraftInfo[]>(page, 'drafts:list');
const stored = (page: Page, id: string) => invoke<Draft>(page, 'drafts:get', { id });
const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const handoffDir = (documentsDir: string) => path.join(documentsDir, "Teacher's Helper", 'Claude hand-off');
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const titleField = (page: Page) => page.getByLabel('Title', { exact: true });
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const notifications = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as any).__thTest.notifications as { title: string; body: string }[]);

interface Sent { batchId: string; jobs: string[] }

/** Asks for a lab about each of these, and sends them together. */
async function send(page: Page, documentsDir: string, ...ideas: string[]): Promise<Sent> {
  const jobIds: string[] = [];
  for (const idea of ideas) {
    const input = {
      unit: 'Enzymes', idea, classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
      equipment: [], budgetPerGroup: null, notes: '',
    };
    const asked = await invoke<{ jobId: string }>(page, 'handoff:ask', { jobId: null, ask: { type: 'lab-draft', unitId: null, input } });
    jobIds.push(asked.jobId);
  }
  await invoke(page, 'handoff:send', { jobIds });
  const requests = path.join(handoffDir(documentsDir), 'requests');
  for (const batchId of readdirSync(requests).filter((name) => !name.startsWith('.'))) {
    const request = requestSchema.parse(JSON.parse(readFileSync(path.join(requests, batchId, 'request.json'), 'utf8')));
    const jobs = request.jobs.map(({ id }) => id);
    if (jobs.includes(jobIds[0]!)) return { batchId, jobs };
  }
  throw new Error('The request is not in the folder');
}

const labAnswer = ({ batchId, jobs }: Sent, lab: Partial<LabContent> = {}, note = ''): HandoffResult => ({
  ...sampleResult(batchId, jobs[0]!),
  jobs: jobs.map((id, i) => ({
    id, status: 'done', note,
    output: { ...sampleLab(), title: i === 0 ? 'Foam and fever' : `Foam and fever ${i + 1}`, ...lab },
  })),
});

function saveInFolder(documentsDir: string, result: HandoffResult): void {
  const written = path.join(documentsDir, 'claude-is-writing.json');
  writeFileSync(written, JSON.stringify(result));
  renameSync(written, path.join(handoffDir(documentsDir), 'results', resultFileName(result.batchId)));
}

/** Sends a request and brings its answer in. Opens the draft. */
async function openDraft(page: Page, documentsDir: string, lab?: Partial<LabContent>, note?: string) {
  const sent = await send(page, documentsDir, 'Foam');
  await invoke(page, 'handoff:importText', { text: JSON.stringify(labAnswer(sent, lab, note)) });
  const [draft] = await drafts(page);
  await open(page, `/claude-drafts/${draft!.id}`);
  await expect(title(page)).toBeFocused();
  return { id: draft!.id, sent };
}

/** Makes a channel fail until it is called again with false. */
const breakChannel = (app: ElectronApplication, channel: string, broken: boolean) =>
  app.evaluate(({ ipcMain }, [name, isBroken]) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, any>;
    const kept = ((globalThis as any).__kept ??= new Map()) as Map<string, any>;
    if (!kept.has(name)) kept.set(name, handlers.get(name));
    handlers.set(name, isBroken ? () => ({ ok: false, message: 'The disk is full.' }) : kept.get(name));
  }, [channel, broken] as const);

const setInFront = (app: ElectronApplication, inFront: boolean) =>
  app.evaluate(({ BrowserWindow }, is) => {
    for (const win of BrowserWindow.getAllWindows()) win.isFocused = () => is;
  }, inFront);

/** What the file window answers from now on. */
const pickFile = (app: ElectronApplication, file: string | null) =>
  app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: chosen === null, filePaths: chosen === null ? [] : [chosen] })) as any;
  }, file);

/** A click in the middle of this, as the second one of a double-click if `count` is 2. */
async function press(page: Page, button: Locator, count: 1 | 2 = 1): Promise<void> {
  await button.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await button.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down({ clickCount: count });
  await page.mouse.up({ clickCount: count });
}

/** Two clicks on one spot, as far apart as those of a hand. */
async function doubleClick(page: Page, button: Locator): Promise<void> {
  await press(page, button);
  await page.waitForTimeout(150);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(300); // for what it must not do
}

async function drop(page: Page, on: string, ...files: { name: string; text: string }[]): Promise<void> {
  const dataTransfer = await page.evaluateHandle((all) => {
    const data = new DataTransfer();
    for (const { name, text } of all) data.items.add(new File([text], name));
    return data;
  }, files);
  for (const type of ['dragenter', 'dragover', 'drop']) await page.locator(on).first().dispatchEvent(type, { dataTransfer });
}

test('a word typed just before approving is in the lab, and Today counts the draft until then', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { id } = await openDraft(page, documentsDir);
  await goTo(page, 'Today');
  await page.getByRole('link', { name: '1 draft from Claude is waiting' }).click();
  await section(page, 'Waiting for you').getByRole('link', { name: 'Foam and fever' }).click();
  await expect(title(page)).toBeFocused();

  await caretAtEnd(titleField(page));
  await page.keyboard.type(' tonight');
  await page.getByRole('button', { name: 'Add to the lab kit' }).click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  await expect(title(page)).toHaveText('Foam and fever tonight');
  await expect(title(page)).toBeFocused();
  await expect(titleField(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to the lab' }).click();
  await expect(title(page)).toHaveText('Foam and fever tonight');
  expect(await invoke(page, 'labs:list')).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Foam and fever tonight' })]));
  expect(await stored(page, id)).toMatchObject({ state: 'approved', edited: true });
  await goTo(page, 'Today');
  await expect(page.getByText(/from Claude/)).toHaveCount(0);
});

test('a lock while she types loses no word, and neither does another screen', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { id } = await openDraft(page, documentsDir);
  await titleField(page).fill('Foam, before the lock');
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await unlock(page, PASSCODE);
  await open(page, `/claude-drafts/${id}`);
  await expect(titleField(page)).toHaveValue('Foam, before the lock');

  await titleField(page).fill('Foam, before Today');
  await goTo(page, 'Today');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  expect(await stored(page, id)).toMatchObject({ title: 'Foam, before Today' });

  // And by itself, while the cursor stays in the field.
  await open(page, `/claude-drafts/${id}`);
  await titleField(page).fill('Foam, by itself');
  await expect.poll(async () => (await stored(page, id)).title).toBe('Foam, by itself');
  await expect(titleField(page)).toBeFocused();
});

test('an emptied title is kept, and approving says that it is missing', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { id } = await openDraft(page, documentsDir);
  const add = page.getByRole('button', { name: 'Add to the lab kit' });
  await titleField(page).fill('');
  await add.click();
  await expect(page.getByRole('alert')).toHaveText('The title is missing. Type one, then add the lab again.');
  expect(await stored(page, id)).toMatchObject({ state: 'waiting', content: { title: '' }, title: 'Foam and fever' });
  await expect(title(page)).toHaveText('Foam and fever');
  await titleField(page).fill('Foam again');
  await add.click();
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('nothing goes ahead with an older text when a change cannot be saved', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const { id } = await openDraft(page, documentsDir);
  await breakChannel(app, 'drafts:save', true);
  await titleField(page).fill('Foam, not saved');
  const nothingDone = page.getByText('Nothing was done, because your last change could not be saved. Try again.');
  for (const name of ['Add to the lab kit', 'Add and edit', 'Discard']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(nothingDone).toBeVisible();
    await expect(page.getByText('What you typed last is not saved yet. The disk is full.')).toBeVisible();
    expect(await stored(page, id)).toMatchObject({ state: 'waiting', title: 'Foam and fever' });
  }

  await goTo(page, 'Today');
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('What you typed last could not be saved.');
  await question.getByRole('button', { name: 'Stay here' }).click();
  await expect(question).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  await expect(titleField(page)).toHaveValue('Foam, not saved');
  await goTo(page, 'Today');
  await question.getByRole('button', { name: 'Leave anyway' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText('What you typed last was not saved. The disk is full.')).toBeVisible();

  // Once it can be saved again, the next press does it.
  await open(page, `/claude-drafts/${id}`);
  await titleField(page).fill('Foam, saved late');
  await page.getByRole('button', { name: 'Add to the lab kit' }).click();
  await expect(nothingDone).toBeVisible();
  await breakChannel(app, 'drafts:save', false);
  await page.getByRole('button', { name: 'Add to the lab kit' }).press('Enter');
  await expect(page.getByText('You approved this draft.')).toBeVisible();
  expect(await stored(page, id)).toMatchObject({ state: 'approved', title: 'Foam, saved late' });
});

test('a newer version leaves the page as it is, and leads on', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { sent } = await openDraft(page, documentsDir);
  await invoke(page, 'handoff:importText', { text: JSON.stringify(labAnswer(sent, { title: 'Second version', summary: 'Another summary.' })) });
  await expect(page.getByRole('status').filter({ hasText: 'Claude has sent a newer version of this draft.' })).toBeVisible();
  await expect(title(page)).toHaveText('Foam and fever');
  await expect(page.getByText(sampleLab().summary)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to the lab kit' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to the newer version' }).click();
  await expect(title(page)).toHaveText('Second version');
  await expect(title(page)).toBeFocused();
  await expect(page.getByText(CHECK)).toBeVisible();
});

test('what she was typing when a newer version came stays on the page, and she is told that it is not saved', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { sent } = await openDraft(page, documentsDir);
  const second = JSON.stringify(labAnswer(sent, { title: 'Second version' }));
  await titleField(page).fill('My own words');
  await invoke(page, 'handoff:importText', { text: second });
  await expect(page.getByRole('link', { name: 'Go to the newer version' })).toBeVisible();
  await expect(title(page)).toHaveText('My own words');
  await expect(page.getByRole('alert')).toHaveText('What you typed last is not saved yet. Claude has sent a newer version of this draft.');
  await page.getByRole('link', { name: 'Go to the newer version' }).click();
  await page.getByRole('button', { name: 'Leave anyway' }).click();
  await expect(title(page)).toHaveText('Second version');
});

test('what Claude wrote is shown as plain text, with what to look at first', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await openDraft(page, documentsDir, { summary: MARKUP, hazards: [] }, MARKUP);
  await expect(section(page, "Claude's note")).toContainText(MARKUP);
  await expect(page.locator('.lab').getByText(MARKUP)).toBeVisible();
  await expect(page.getByRole('link', { name: 'step 2' })).toHaveCount(0);

  // No lab has anything to look at first. As if it had, and that went by the title.
  await expect(section(page, 'Look at these first')).toHaveCount(0);
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, any>;
    const get = handlers.get('drafts:get')!;
    handlers.set('drafts:get', async (...args: unknown[]) => {
      const answer = await get(...args);
      const words = answer.value.content.title;
      return { ...answer, value: { ...answer.value, lookAt: words === 'Fine' ? [] : [`<i>${words}</i> is odd.`] } };
    });
  });
  await titleField(page).fill('Foam');
  await expect(section(page, 'Look at these first').getByRole('listitem')).toHaveText(['<i>Foam</i> is odd.']);
  await titleField(page).fill('Fine');
  await expect(section(page, 'Look at these first')).toHaveCount(0);
});

test('the unit is changed on the page, and a kind that needs one asks for it', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await goTo(page, 'Teaching');
  for (const [field, name] of [['New course', 'Biology'], ['New unit in Biology', 'Enzymes']]) {
    await page.getByLabel(field!).fill(name!);
    await page.getByLabel(field!).press('Enter');
  }
  await expect(page.getByRole('link', { name: 'Enzymes', exact: true })).toBeVisible();
  const { id } = await openDraft(page, documentsDir);
  const unit = page.getByLabel('Unit', { exact: true });
  await expect(unit).toHaveValue('');
  await breakChannel(app, 'drafts:setUnit', true);
  await unit.selectOption('Biology: Enzymes');
  await expect(page.getByRole('alert')).toHaveText('The disk is full.');
  await expect(unit).toHaveValue('');
  await breakChannel(app, 'drafts:setUnit', false);
  await unit.selectOption('Biology: Enzymes');
  await expect.poll(async () => (await stored(page, id)).unitName).toBe('Enzymes');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await unit.selectOption('No unit');
  await expect.poll(async () => (await stored(page, id)).unitId).toBeNull();

  // Slides are not built yet, so the main process says that this draft is some.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, any>;
    const get = handlers.get('drafts:get')!;
    handlers.set('drafts:get', async (...args: unknown[]) => {
      const answer = await get(...args);
      return { ...answer, value: { ...answer.value, type: 'slide-deck', content: null } };
    });
  });
  await open(page, '/claude-drafts');
  await open(page, `/claude-drafts/${id}`);
  await page.getByRole('button', { name: 'Approve and make the PowerPoint file' }).click();
  await expect(page.getByRole('alert')).toHaveText('Which unit is this for? Choose one first.');
  await expect(unit).toBeFocused();
  await expect(unit).toHaveAccessibleDescription('Which unit is this for? Choose one first.');
  expect(await stored(page, id)).toMatchObject({ state: 'waiting' });
});

test('each list says how things stand, and what can be done about it', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await goTo(page, 'Claude drafts');
  await expect(page.getByText('No drafts yet.')).toBeVisible();
  for (const name of ['Waiting for Claude', 'Claude could not do these', 'Waiting for you', 'Approved and discarded']) {
    await expect(section(page, name)).toHaveCount(0);
  }

  const minutesAgo = (n: number) => setNow(app, new Date(Date.now() - n * 60_000).toISOString());
  await minutesAgo(45.5);
  const old = await send(page, documentsDir, 'An old one');
  await minutesAgo(12.5);
  await send(page, documentsDir, 'A new one');
  const both = await send(page, documentsDir, 'Too hard', 'Too dear');
  await setNow(app, null);
  await expect(page.getByText('No drafts yet.')).toHaveCount(0);
  const waiting = section(page, 'Waiting for Claude');
  const row = (name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(row('A new one')).toContainText('Sent 12 minutes ago. Claude takes about 10 minutes for a lab.');
  await expect(row('A new one')).not.toContainText(LATE);
  await expect(row('A new one').getByRole('button')).toHaveCount(0);
  await expect(row('An old one')).toContainText(`Sent 45 minutes ago.`);
  await expect(row('An old one')).toContainText(LATE);

  await row('An old one').getByRole('button', { name: 'Stop waiting' }).click();
  await page.getByRole('button', { name: 'Keep waiting' }).press('Escape');
  await expect(row('An old one').getByRole('button', { name: 'Stop waiting' })).toBeFocused();
  await row('An old one').getByRole('button', { name: 'Stop waiting' }).click();
  await page.getByRole('button', { name: 'Stop waiting for it' }).click();
  await expect(row('An old one')).toHaveCount(0);
  await expect(page.getByText('The app no longer waits for “An old one”.')).toBeVisible();
  await expect(title(page)).toBeFocused();
  expect(old.jobs).toHaveLength(1);

  const failed = { ...labAnswer(both), jobs: both.jobs.map((id) => ({ id, status: 'failed' as const, reason: `No: ${MARKUP}` })) };
  await invoke(page, 'handoff:importText', { text: JSON.stringify(failed) });
  const cannot = section(page, 'Claude could not do these');
  await expect(cannot.getByText(`No: ${MARKUP}`)).toHaveCount(2);
  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  await expect(row('Too hard').getByRole('button', { name: 'Ask again' })).toHaveAccessibleDescription('Too hard');
  await row('Too hard').getByRole('button', { name: 'Ask again' }).click();
  await expect(page.getByText('“Too hard” is ready to send again. It is under “Not sent yet”.')).toBeVisible();
  await expect(cannot.getByRole('listitem')).toHaveCount(1);
  expect(await invoke(page, 'handoff:get')).toMatchObject({ outbox: [{ title: 'Too hard' }] });
  await row('Too dear').getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Remove request' }).click();
  await expect(cannot).toHaveCount(0);

  renameSync(handoffDir(documentsDir), path.join(documentsDir, 'away'));
  await goTo(page, 'Today');
  await goTo(page, 'Claude drafts');
  await expect(page.getByText('The hand-off folder cannot be found')).toBeVisible();
});

test('a discarded draft is brought back, from its page or from the list', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await openDraft(page, documentsDir);
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('You discarded this draft.')).toBeVisible();
  await expect(title(page)).toBeFocused();
  await page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.getByText(CHECK)).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('You discarded this draft.')).toBeVisible();

  await page.getByRole('link', { name: 'Back to Claude drafts' }).click();
  const older = section(page, 'Approved and discarded');
  await expect(older.getByRole('listitem')).toHaveCount(0);
  await expect(section(page, 'Waiting for you')).toHaveCount(0);
  await older.getByRole('button', { name: 'Approved and discarded' }).press('Enter');
  await expect(older.getByRole('listitem')).toContainText('Discarded.');
  await older.getByRole('button', { name: 'Bring back' }).click();
  await expect(section(page, 'Waiting for you').getByRole('link', { name: 'Foam and fever' })).toBeVisible();
  await expect(older).toHaveCount(0);
  await expect(title(page)).toBeFocused();
});

test('a double-click decides once', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { id } = await openDraft(page, documentsDir);
  const state = async () => (await stored(page, id)).state;
  await doubleClick(page, page.getByRole('button', { name: 'Discard' }));
  expect(await state()).toBe('discarded');
  await doubleClick(page, page.getByRole('button', { name: 'Bring it back' }));
  expect(await state()).toBe('waiting');
  expect(await invoke<unknown[]>(page, 'labs:list')).not.toContainEqual(expect.objectContaining({ title: 'Foam and fever' }));
  await doubleClick(page, page.getByRole('button', { name: 'Add to the lab kit' }));
  expect(await state()).toBe('approved');
});

test('the second click of a double-click does nothing to the row that moved up', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const failing = await send(page, documentsDir, 'Too hard', 'Too dear');
  await invoke(page, 'handoff:importText', {
    text: JSON.stringify({ ...labAnswer(failing), jobs: failing.jobs.map((id) => ({ id, status: 'failed', reason: 'No.' })) }),
  });
  const two = await send(page, documentsDir, 'One', 'Two');
  await invoke(page, 'handoff:importText', { text: JSON.stringify(labAnswer(two)) });
  for (const { id } of await drafts(page)) await invoke(page, 'drafts:discard', { id });
  await goTo(page, 'Claude drafts');
  await page.getByRole('button', { name: 'Approved and discarded' }).click();
  for (const name of ['Ask again', 'Bring back']) {
    const buttons = page.getByRole('button', { name, exact: true });
    await expect(buttons).toHaveCount(2);
    await press(page, buttons.first());
    await expect(buttons).toHaveCount(1);
    await press(page, buttons, 2);
    await page.waitForTimeout(300);
    await expect(buttons).toHaveCount(1);
    await press(page, buttons);
    await expect(buttons).toHaveCount(0);
  }
});

test('an answer that comes while she is asked whether to stop waiting puts the focus on the title', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await setNow(app, new Date(Date.now() - 45 * 60_000).toISOString());
  const sent = await send(page, documentsDir, 'Foam');
  await setNow(app, null);
  await goTo(page, 'Claude drafts');
  await page.getByRole('button', { name: 'Stop waiting' }).click();
  await expect(page.getByRole('button', { name: 'Keep waiting' })).toBeFocused();
  await invoke(page, 'handoff:importText', { text: JSON.stringify(labAnswer(sent)) });
  await expect(section(page, 'Waiting for you')).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(title(page)).toBeFocused();
});

test('a unit that could not be saved is told of also after she has left the page', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await goTo(page, 'Teaching');
  for (const [field, name] of [['New course', 'Biology'], ['New unit in Biology', 'Enzymes']]) {
    await page.getByLabel(field!).fill(name!);
    await page.getByLabel(field!).press('Enter');
  }
  await expect(page.getByRole('link', { name: 'Enzymes', exact: true })).toBeVisible();
  await openDraft(page, documentsDir);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('drafts:setUnit');
    ipcMain.handle('drafts:setUnit', async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return { ok: false, message: 'The disk is full.' };
    });
  });
  await page.getByLabel('Unit', { exact: true }).selectOption('Biology: Enzymes');
  await goTo(page, 'Today');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText('The unit you chose last was not saved. The disk is full.')).toBeVisible();
});

test('a unit and a title that both could not be saved are both told of', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await openDraft(page, documentsDir);
  await breakChannel(app, 'drafts:save', true);
  // It fails when the test says so.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('drafts:setUnit');
    ipcMain.handle('drafts:setUnit', async () => {
      await new Promise((resolve) => ((globalThis as any).__failUnit = resolve));
      return { ok: false, message: 'The disk is full.' };
    });
  });
  // There is no unit to choose yet, so the page is given one.
  await page.getByLabel('Unit', { exact: true }).evaluate((select) => select.append(new Option('Enzymes', 'u')));
  await page.getByLabel('Unit', { exact: true }).selectOption('Enzymes');
  await titleField(page).fill('Foam, not saved');
  await goTo(page, 'Today');
  await page.getByRole('button', { name: 'Leave anyway' }).click();
  const lostTitle = page.getByText('What you typed last was not saved. The disk is full.');
  await expect(lostTitle).toBeVisible();
  await app.evaluate(() => (globalThis as any).__failUnit());
  await expect(page.getByText('The unit you chose last was not saved. The disk is full.')).toBeVisible();
  await expect(lostTitle).toBeVisible();
});

for (const { type, channel, address, link, gone } of [
  { type: 'lesson-outline', channel: 'outlines:list', address: 'outlines', link: 'Go to the outline', gone: 'That outline is no longer there.' },
  { type: 'question-set', channel: 'questions:list', address: 'questions', link: 'Go to the questions', gone: 'That question set is no longer there.' },
]) {
  test(`an approved ${type} leads on to what it became, or says that it is gone`, async ({ launchApp, documentsDir }) => {
    const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
    const { app, page } = ctx;
    const { id } = await openDraft(page, documentsDir);
    // Approving one is not built yet, so the main process says that this draft is one and is approved.
    await app.evaluate(({ ipcMain }, asType) => {
      const handlers = (ipcMain as any)._invokeHandlers as Map<string, any>;
      const get = handlers.get('drafts:get')!;
      handlers.set('drafts:get', async (...args: unknown[]) => {
        const answer = await get(...args);
        return { ...answer, value: { ...answer.value, type: asType, state: 'approved', becameId: 'became-1' } };
      });
    }, type);
    const answerWith = (answer: unknown) =>
      app.evaluate(({ ipcMain }, [name, given]) => {
        ipcMain.removeHandler(name as string);
        ipcMain.handle(name as string, () => given);
      }, [channel, answer] as const);
    const reopen = async () => {
      await open(page, '/claude-drafts');
      await expect(title(page)).toHaveText('Claude drafts');
      await open(page, `/claude-drafts/${id}`);
    };
    const state = page.getByRole('status').filter({ hasText: 'You approved this draft.' });

    await reopen(); // there is no such thing in the data
    await expect(state).toHaveText(`You approved this draft. ${gone}`);
    await answerWith({ ok: false, message: 'This is not ready yet.' });
    await reopen();
    await expect(state).toHaveText(`You approved this draft. ${link}`);
    await answerWith({ ok: true, value: [{ id: 'became-1', unitId: null, title: 'Foam', updatedAt: '2027-01-06T09:00:00Z' }] });
    await reopen();
    await expect(state).toHaveText(`You approved this draft. ${link}`);
    await page.getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(new RegExp(`#/teaching/${address}/became-1$`));
  });
}

test('the clock goes on while the list is open', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await send(page, documentsDir, 'Foam');
  await captureReady(app);
  await page.clock.install();
  await goTo(page, 'Claude drafts');
  await expect(section(page, 'Waiting for Claude')).toContainText('Sent just now.');
  await page.clock.runFor('31:00');
  await expect(section(page, 'Waiting for Claude')).toContainText(LATE);
});

test('an answer is brought in as text, and each refusal is a sentence', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const sent = await send(page, documentsDir, 'Foam', 'More foam');
  const answer = labAnswer(sent);
  await goTo(page, 'Claude drafts');
  const button = page.getByRole('button', { name: 'Bring in an answer' });
  await button.press('Enter');
  await expect(page.getByRole('button', { name: 'Choose a file…' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await button.press('Enter');
  const field = page.getByLabel("Claude's answer as text");
  const bringIn = page.getByRole('button', { name: 'Bring in this text' });
  await bringIn.click();
  await expect(field).toBeFocused();
  for (const [text, said] of [
    ['x'.repeat(RESULT_MAX_BYTES + 1), 'This is too big to be an answer from Claude.'],
    ['I could not do it.', NOT_ALL],
    [JSON.stringify({ hello: 1 }), 'This is not an answer from Claude that the app can use. Ask Claude to make it again.'],
    [JSON.stringify({ ...answer, batchId: '2027-01-01-aaaaaaaa' }), 'This answers a request that this app did not send, or has deleted since.'],
    [JSON.stringify({ ...answer, version: 2 }), "This answer is for a newer version of Teacher's Helper. Install the newest version first."],
  ] as const) {
    await field.fill(text);
    await bringIn.click();
    await expect(page.getByRole('alert')).toHaveText(said);
    await expect(field).toHaveValue(text); // so that she can put it right
  }

  await field.fill(`Here you are:\n\`\`\`json\n${JSON.stringify({ ...answer, jobs: answer.jobs.slice(0, 1) })}\n\`\`\``);
  await bringIn.click();
  await expect(page.getByRole('status').filter({ hasText: '1 draft came in. 1 of your requests has no answer in this.' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(section(page, 'Waiting for Claude')).toContainText('Claude has answered others that you sent with this one');
  await expect(page.getByRole('link', { name: 'Read “Foam and fever”' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Foam and fever');
});

test('an answer is brought in as a file, chosen or dropped', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const sent = await send(page, documentsDir, 'Foam', 'More foam');
  const text = JSON.stringify(labAnswer(sent));
  const file = path.join(documentsDir, 'answer.json');
  writeFileSync(file, text);
  await goTo(page, 'Claude drafts');
  await page.getByRole('button', { name: 'Bring in an answer' }).click();
  const choose = page.getByRole('button', { name: 'Choose a file…' });

  await pickFile(app, null);
  await choose.click();
  await pickFile(app, documentsDir);
  await choose.click();
  await expect(page.getByRole('alert')).toHaveText('That file could not be read. Check that it is still there, then choose it again.');
  await drop(page, 'main', { name: 'a.json', text: 'Hello' });
  await expect(page.getByRole('alert')).toHaveText(NOT_ALL);
  await drop(page, 'main', { name: 'a.json', text }, { name: 'b.json', text });
  await expect(page.getByRole('alert')).toHaveText('Bring in one file at a time.');
  await drop(page, 'main', { name: 'big.json', text: 'x'.repeat(RESULT_MAX_BYTES + 10) });
  await expect(page.getByRole('alert')).toHaveText('This is too big to be an answer from Claude.');
  expect(await drafts(page)).toEqual([]);

  await pickFile(app, file);
  await choose.click();
  await expect(page.getByText('2 drafts came in.')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Read “/ })).toHaveCount(2);
  await expect(choose).toHaveCount(0);

  // Also beside the list, and into a field. The window stays where it is.
  await drop(page, 'nav', { name: 'a.json', text });
  await expect(page.getByText('You have this answer already.')).toBeVisible();
  await page.getByRole('button', { name: 'Bring in an answer' }).click();
  await drop(page, 'textarea', { name: 'a.json', text: 'Hello' });
  await expect(page.getByRole('alert')).toHaveText(NOT_ALL);
  await expect(page.getByLabel("Claude's answer as text")).toHaveValue('');
  await expect(page.getByText('Drop to bring in')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/claude-drafts$/);
});

test('one notification for an answer with three drafts, and none while the window is in front', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  mkdirSync(path.join(handoffDir(documentsDir), 'results'), { recursive: true });
  const first = await send(page, documentsDir, 'One');
  await setInFront(app, true);
  saveInFolder(documentsDir, labAnswer(first));
  await expect.poll(async () => (await drafts(page)).length, { timeout: 15_000 }).toBe(1);
  expect(await notifications(app)).toEqual([]);

  const three = await send(page, documentsDir, 'Two', 'Three', 'Four');
  await setInFront(app, false);
  saveInFolder(documentsDir, labAnswer(three));
  await expect.poll(async () => (await drafts(page)).length, { timeout: 15_000 }).toBe(4);
  await page.waitForTimeout(1000);
  expect(await notifications(app)).toEqual([{ title: "Teacher's Helper", body: 'A draft from Claude is ready.' }]);

  // An answer that comes while it is locked waits for her, and says nothing.
  const last = await send(page, documentsDir, 'Five');
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  saveInFolder(documentsDir, labAnswer(last));
  await page.waitForTimeout(1500);
  expect(await notifications(app)).toHaveLength(1);
  await setInFront(app, true);
  await unlock(page, PASSCODE);
  await expect.poll(async () => (await drafts(page)).length, { timeout: 15_000 }).toBe(5);
  expect(await notifications(app)).toHaveLength(1);
});
