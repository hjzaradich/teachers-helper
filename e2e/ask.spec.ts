// Asking Claude for a lab: the form, the page of what goes, the sending and the steps after it.
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import type { HandoffView } from '../src/shared/contract/handoff';
import { requestSchema } from '../src/main/handoff/formats';
import { completeFirstRun, expect, failWith, goTo, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const SENTENCE = "Do my Teacher's Helper requests.";
const IDEA = 'How does temperature change how fast yeast makes foam?';

const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const invoke = <T>(page: Page, channel: string, payload?: unknown): Promise<T> =>
  page.evaluate(([name, req]) => (window as any).th.invoke(name, req), [channel, payload] as const);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const handoffDir = (documentsDir: string) => path.join(documentsDir, "Teacher's Helper", 'Claude hand-off');
const reveals = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as any).__thTest.revealCalls);

function requests(documentsDir: string) {
  const dir = path.join(handoffDir(documentsDir), 'requests');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => !name.startsWith('.')).map((name) => {
    const file = path.join(dir, name, 'request.json');
    return { file, request: requestSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) };
  });
}

/** Presses Tab until something has the focus, as she would without a mouse. */
async function tabTo(page: Page, target: ReturnType<typeof button>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('Tab does not lead there');
}

async function addUnit(page: Page, name: string): Promise<string> {
  const { courses } = await invoke<{ courses: { id: string }[] }>(page, 'library:get');
  const courseId = courses[0]?.id ?? (await invoke<{ id: string }>(page, 'library:addCourse', { name: 'Biology' })).id;
  return (await invoke<{ id: string }>(page, 'library:addUnit', { courseId, name })).id;
}

const input = (idea: string) => ({
  unit: 'Enzymes', idea, classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
  equipment: [], budgetPerGroup: null, notes: '',
});
const addJob = (page: Page, idea: string, jobId: string | null = null) =>
  invoke<{ jobId: string }>(page, 'handoff:ask', { jobId, ask: { type: 'lab-draft', unitId: null, input: input(idea) } });

/** Holds up the answers of a channel until `letGo`. The work itself is done only then, or is refused with `message`. */
const holdUp = (app: ElectronApplication, channel: string, message?: string) =>
  app.evaluate(({ ipcMain }, { name, message }) => {
    const real = (ipcMain as any)._invokeHandlers.get(name);
    const gate = new Promise<void>((resolve) => ((globalThis as any).__letGo = resolve));
    (globalThis as any).__held = 0;
    ipcMain.removeHandler(name);
    ipcMain.handle(name, async (...args) => {
      (globalThis as any).__held++;
      await gate;
      return message === undefined ? real(...args) : { ok: false, message };
    });
  }, { name: channel, message });
const letGo = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).__letGo());
const held = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as any).__held);

test('a lab is asked for from a unit, looked at and sent, by keyboard alone', async ({ launchApp, relaunch, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const unitId = await addUnit(page, 'Enzymes');
  for (const name of ['Thermometers', 'Balance']) await invoke(page, 'labs:setOwned', { name, owned: true });
  await open(page, `/teaching/units/${unitId}`);
  await tabTo(page, link(page, 'Ask Claude for a lab'));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Ask Claude for a lab')).toBeFocused();
  await expect(page.getByText('Claude sees what you type here. Do not put in anything about a student.')).toBeVisible();
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes');
  for (const [label, value, limits] of [
    ['Minutes in a class', '50', '10 to 300.'], ['Class periods', '1', '1 to 20.'],
    ['Groups in a class', '8', '1 to 30.'], ['Students in a group', '4', '1 to 10.'],
  ] as const) {
    await expect(page.getByLabel(label)).toHaveValue(value);
    await expect(page.getByLabel(label)).toHaveAccessibleDescription(limits);
  }
  await expect(page.getByLabel('Idea')).toHaveAccessibleDescription(/Up to 2,000 characters\.$/);
  await expect(page.getByRole('checkbox', { name: 'Balance' })).toBeChecked();

  await tabTo(page, page.getByLabel('Idea'));
  await page.keyboard.type(IDEA);
  await tabTo(page, page.getByRole('checkbox', { name: 'Balance' }));
  await page.keyboard.press('Space');
  await tabTo(page, page.getByLabel('Something else you have'));
  await page.keyboard.type('Measuring cylinders');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Measuring cylinders' })).toBeChecked();
  await expect(page.getByLabel('Something else you have')).toBeFocused();
  // Not added by hand, and still not lost.
  await page.keyboard.type('Ice');
  await tabTo(page, button(page, 'Add to the outbox'));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for a lab, in Enzymes.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Now ask Claude to do it' })).toHaveCount(0);
  await tabTo(page, button(page, 'Send to Claude…'));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'What Claude gets')).toBeFocused();
  await expect(page.getByRole('definition').filter({ hasText: IDEA })).toBeVisible();
  await expect(page.getByText(/^Thermometers\s+Measuring cylinders\s+Ice$/)).toBeVisible();
  await expect(page.getByText('not said')).toHaveCount(2);
  await expect(page.getByText(/Write one complete lab/)).toBeHidden();
  await tabTo(page, page.getByText('Show the instructions too'));
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Write one complete lab/)).toBeVisible();
  expect(requests(documentsDir)).toEqual([]);
  await tabTo(page, button(page, 'Send'));
  await page.keyboard.press('Enter');

  await expect(heading(page, 'Claude drafts')).toBeFocused();
  const [sent, ...more] = requests(documentsDir);
  expect(more).toEqual([]);
  expect(sent!.request.jobs).toMatchObject([
    { title: IDEA, input: { unit: 'Enzymes', idea: IDEA, equipment: ['Thermometers', 'Measuring cylinders', 'Ice'], budgetPerGroup: null } },
  ]);
  await expect(page.getByText('Open the Claude app and start a Cowork task with your hand-off folder.')).toBeVisible();
  await expect(page.getByText(`Type: ${SENTENCE}`)).toBeVisible();
  await expect(
    page.getByText('Leave the Claude app open and your Mac awake. A lab takes about 10 minutes, and other drafts take less. You can do something else: the draft shows up here by itself.'),
  ).toBeVisible();
  await expect(page.getByText(/^These \d/)).toHaveCount(0);

  await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
  await tabTo(page, button(page, 'Copy'));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Copied.')).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(SENTENCE);
  await expect(button(page, 'Copy')).toBeFocused();

  await button(page, 'Show the folder').press('Enter');
  await expect.poll(() => reveals(app)).toEqual([handoffDir(documentsDir)]);
  await expect(button(page, 'Show the file')).toBeHidden();
  await page.getByText('Without the shared folder').click();
  await button(page, 'Show the file').press('Enter');
  await expect.poll(() => reveals(app)).toEqual([handoffDir(documentsDir), sent!.file]);

  // The steps stay until the answer is there.
  await goTo(page, 'Today');
  await goTo(page, 'Claude drafts');
  await expect(page.getByText(`Type: ${SENTENCE}`)).toBeVisible();
  const again = await relaunch(); await unlock(again.page, PASSCODE);
  await goTo(again.page, 'Claude drafts');
  await expect(again.page.getByText(`Type: ${SENTENCE}`)).toBeVisible();
});

test('what she typed stays until she adds it, also through a lock, and not after quitting', async ({ launchApp, relaunch }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const [enzymes, cells] = [await addUnit(page, 'Enzymes'), await addUnit(page, 'Cells')];
  const form = (query = '') => open(page, `/claude-drafts/ask/lab-draft${query}`);

  // Only looked at, so nothing is kept of it.
  await form(`?unit=${enzymes}`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes');
  await goTo(page, 'Today');
  await form();
  await expect(page.getByLabel('Name of the unit')).toHaveValue('');

  await page.getByLabel('Your unit').selectOption({ label: 'Biology: Enzymes' });
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes');
  await page.getByLabel('Idea').fill(IDEA);
  await page.getByLabel('Class periods').fill('2');
  await page.getByLabel('Something else you have').fill('Ice');
  await button(page, 'Add').click();
  await page.getByRole('checkbox', { name: 'Ice' }).uncheck();
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await form();
  await expect(page.getByLabel('Idea')).toHaveValue(IDEA);
  await expect(page.getByLabel('Class periods')).toHaveValue('2');
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes');
  await expect(page.getByRole('checkbox', { name: 'Ice' })).not.toBeChecked();

  // From the page of another unit it is for that one.
  await goTo(page, 'Today');
  await form(`?unit=${cells}`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Cells');
  await expect(page.getByLabel('Idea')).toHaveValue(IDEA);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);

  await button(page, 'Add to the outbox').click();
  await expect(page.getByText('You ask for a lab, in Cells.')).toBeVisible();
  await form();
  await expect(page.getByLabel('Idea')).toHaveValue('');
  await page.getByLabel('Idea').fill('Not added');
  const again = await relaunch(); await unlock(again.page, PASSCODE);
  await open(again.page, '/claude-drafts/ask/lab-draft');
  await expect(again.page.getByLabel('Idea')).toHaveValue('');
});

test('what does not fit is said at its field, and nothing is added', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await open(page, '/claude-drafts/ask/lab-draft');
  const add = button(page, 'Add to the outbox');
  const isWrong = async (label: string, text: string, choose = add) => {
    await choose.click();
    await expect(page.getByRole('alert')).toHaveText(text);
    await expect(page.getByLabel(label)).toBeFocused();
    await expect(page.getByLabel(label)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel(label)).toHaveAccessibleDescription(new RegExp(text.replace(/[.?]/g, '\\$&')));
  };
  await isWrong('Name of the unit', '“Name of the unit” cannot be empty.');
  await page.getByLabel('Name of the unit').fill('Enzymes');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await isWrong('Idea', '“Idea” cannot be empty.');
  await page.getByLabel('Idea').fill('x'.repeat(2001));
  await isWrong('Idea', '“Idea” is too long. Keep it to 2,000 characters.');
  await page.getByLabel('Idea').fill(IDEA);
  await page.getByLabel('Minutes in a class').fill('5');
  await isWrong('Minutes in a class', '“Minutes in a class” needs to be a whole number from 10 to 300.');
  await page.getByLabel('Minutes in a class').fill('90');
  await page.getByLabel('Something else you have').fill('x'.repeat(201));
  await isWrong('Something else you have', '“Something else you have” is too long. Keep it to 200 characters.');
  await page.getByLabel('Something else you have').fill('y'.repeat(201));
  await isWrong('Something else you have', '“Something else you have” is too long. Keep it to 200 characters.', button(page, 'Add'));
  await page.getByLabel('Something else you have').fill('');
  await page.getByLabel('Most to spend on one group, in dollars').fill('lots');
  await isWrong('Most to spend on one group, in dollars', '“Most to spend on one group, in dollars” needs to be a number from 0 to 1,000, or empty.');
  expect((await invoke<HandoffView>(page, 'handoff:get')).outbox).toEqual([]);
  await page.getByLabel('Most to spend on one group, in dollars').fill('2.50');
  await add.click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await link(page, 'See what Claude gets').click();
  await expect(page.getByText('$2.50')).toBeVisible();
  await expect(page.locator('.ask-told > div').filter({ hasText: 'Minutes in a class' }).getByRole('definition')).toHaveText('90');
  // For one request there is nothing to send here.
  await expect(button(page, 'Send')).toHaveCount(0);
});

test('a request in the outbox can be changed and removed', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await invoke(page, 'labs:setOwned', { name: 'Balance', owned: true });
  const { jobId } = await addJob(page, 'Foam');
  await goTo(page, 'Claude drafts');
  await link(page, 'Change').press('Enter');
  await expect(heading(page, 'Change your request for a lab')).toBeFocused();
  await expect(page.getByLabel('Idea')).toHaveValue('Foam');
  // It was not in the request.
  await expect(page.getByRole('checkbox', { name: 'Balance' })).not.toBeChecked();
  await page.getByLabel('Idea').fill('Thrown away');
  await button(page, 'Cancel').click();
  await expect(page.getByRole('heading', { level: 3, name: 'Foam' })).toBeVisible();
  await link(page, 'Change').click();
  await expect(page.getByLabel('Idea')).toHaveValue('Foam');
  await page.getByLabel('Idea').fill('Gas in bread dough');
  await button(page, 'Save the change').click();
  await expect(page.getByRole('heading', { level: 3, name: 'Gas in bread dough' })).toBeVisible();
  expect((await invoke<HandoffView>(page, 'handoff:get')).outbox).toMatchObject([{ id: jobId }]);

  await button(page, 'Remove').press('Enter');
  await expect(button(page, 'Keep it')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Remove')).toBeFocused();
  await button(page, 'Remove').press('Enter');
  await button(page, 'Remove it').press('Enter');
  await expect(page.getByText('What you ask Claude for will wait here until you send it.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Not sent yet' })).toBeFocused();

  // Addresses of something that is gone, of another kind, and of a kind without a form.
  await open(page, `/claude-drafts/ask/lab-draft?job=${jobId}`);
  await expect(page.getByRole('alert')).toHaveText('That request is no longer there.');
  await open(page, `/claude-drafts/ask/send?job=${jobId}`);
  await expect(page.getByRole('alert')).toHaveText('That request is no longer there.');
  await open(page, '/claude-drafts/ask/send');
  await expect(page.getByText('There is nothing in the outbox to send.')).toBeVisible();
  const other = await addJob(page, 'Foam');
  await open(page, `/claude-drafts/ask/rubric-draft?job=${other.jobId}`);
  await expect(heading(page, 'Change your request for a rubric')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a change in the outbox is shown before anything goes, and several are sent once and added up', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const { jobId } = await addJob(page, 'Foam');
  await addJob(page, 'Gas');
  await open(page, '/claude-drafts/ask/send');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Foam', 'Gas']);

  const changed = 'Your requests have changed since you opened this page, so nothing was sent. Here they are as they are now.';
  await addJob(page, 'Foam and salt', jobId);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Foam', 'Gas']);
  await button(page, 'Send').click();
  await expect(page.getByRole('alert')).toHaveText(changed);
  await expect(heading(page, 'What Claude gets')).toBeFocused();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Foam and salt', 'Gas']);
  // A short look, as someone has who reads it. A click right away is ignored: see the next test.
  await page.waitForTimeout(1100);
  await addJob(page, 'Starch');
  await button(page, 'Send').click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Foam and salt', 'Gas', 'Starch']);
  expect(requests(documentsDir)).toEqual([]);

  await page.waitForTimeout(1100);
  // Three clicks at once, as from an impatient hand.
  await button(page, 'Send').evaluate((element: HTMLElement) => { for (let i = 0; i < 3; i++) element.click(); });
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('These 3 will take about 30 minutes.')).toBeVisible();
  const sent = requests(documentsDir);
  expect(sent.map(({ request }) => request.jobs.map(({ title }) => title))).toEqual([['Foam and salt', 'Gas', 'Starch']]);

  // Shown where the file is, or said in a sentence if it is not.
  renameSync(sent[0]!.file, `${sent[0]!.file}.away`);
  await page.getByText('Without the shared folder').click();
  await button(page, 'Show the file').click();
  await expect(page.getByRole('alert')).toHaveText('The file of this request is not in the hand-off folder any more.');
  expect(await reveals(app)).toEqual([]);
});

test('without the hand-off folder nothing is sent, and the page leads to Settings', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await addJob(page, 'Foam');
  const dir = handoffDir(documentsDir);
  renameSync(dir, `${dir} away`);
  await open(page, '/claude-drafts/ask/send');
  await expect(page.getByText(/^Your hand-off folder cannot be found/)).toBeVisible();
  await button(page, 'Send').click();
  await expect(page.getByRole('alert')).toHaveText('Nothing was sent, because your hand-off folder cannot be found.');
  await link(page, 'Open Settings').click();
  await expect(heading(page, 'Settings')).toBeVisible();

  // Gone only as it was being sent: the reason stays with the request.
  renameSync(`${dir} away`, dir);
  await open(page, '/claude-drafts/ask/send');
  await expect(button(page, 'Send')).toBeVisible();
  renameSync(dir, `${dir} away`);
  await invoke(page, 'handoff:get').then(({ outbox }: any) =>
    page.evaluate((id) => (window as any).th.invoke('handoff:send', { jobIds: [id] }).catch(() => {}), outbox[0].id));
  await goTo(page, 'Claude drafts');
  await expect(page.getByText(/^The hand-off folder is not there\./)).toBeVisible();

  renameSync(`${dir} away`, dir);
  await failWith(app, 'handoff:send', 'The disk is full.');
  await open(page, '/claude-drafts/ask/send');
  await button(page, 'Send').click();
  await expect(page.getByRole('alert')).toHaveText('The disk is full.');
  await expect(heading(page, 'What Claude gets')).toBeVisible();
});

test('the second click of a double click never sends a page that has just changed', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const { jobId } = await addJob(page, 'Foam');
  await open(page, '/claude-drafts/ask/send');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Foam']);
  await addJob(page, 'Foam and salt', jobId);
  await button(page, 'Send').evaluate(async (element: HTMLElement) => {
    element.click();
    while (!document.querySelector('main [role=alert]')) await new Promise((resolve) => setTimeout(resolve, 1));
    element.click();
  });
  await page.waitForTimeout(500);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Foam and salt']);
  await expect(page.getByRole('alert')).toHaveText(/^Your requests have changed/);
  expect(requests(documentsDir)).toEqual([]);
  await page.waitForTimeout(600);
  await button(page, 'Send').click();
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  expect(requests(documentsDir)).toHaveLength(1);
});

test('sending that ends after she has gone elsewhere leaves her there', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await addJob(page, 'Foam');
  await open(page, '/claude-drafts/ask/send');
  await holdUp(app, 'handoff:send');
  await button(page, 'Send').click();
  await expect(page.getByText('Sending…')).toBeVisible();
  await goTo(page, 'Today');
  await letGo(app);
  await expect.poll(() => requests(documentsDir).length).toBe(1);
  await page.waitForTimeout(300);
  await expect(heading(page, 'Today')).toBeVisible();
});

test('a request that takes long to add is added once, also if she leaves and comes back', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const form = () => open(page, '/claude-drafts/ask/lab-draft');
  await form();
  await page.getByLabel('Name of the unit').fill('Enzymes');
  await page.getByLabel('Idea').fill('Foam');
  await holdUp(app, 'handoff:ask');
  await button(page, 'Add to the outbox').click();
  await expect(page.getByRole('status').filter({ hasText: 'Adding to the outbox…' })).toBeVisible();
  await goTo(page, 'Today');
  await form();
  await expect(page.getByLabel('Idea')).toHaveValue('Foam');
  await expect(page.getByText('Adding to the outbox…')).toBeVisible();
  await button(page, 'Add to the outbox').click();
  await letGo(app);
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Foam']);
  expect(await held(app)).toBe(1);
  await form();
  await expect(page.getByLabel('Idea')).toHaveValue('');
});

test('what she types while a request is being added is not lost', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await open(page, '/claude-drafts/ask/lab-draft');
  await page.getByLabel('Name of the unit').fill('Enzymes');
  await page.getByLabel('Idea').fill('Foam');
  await holdUp(app, 'handoff:ask');
  await button(page, 'Add to the outbox').click();
  await page.getByLabel('Idea').fill('Foam and salt');
  await letGo(app);
  await expect(page.getByRole('status').filter({ hasText: 'Added without what you typed since. That is still here, and adding it makes another request.' })).toBeVisible();
  await expect(page.getByLabel('Idea')).toHaveValue('Foam and salt');
  await goTo(page, 'Claude drafts');
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Foam']);
  await open(page, '/claude-drafts/ask/lab-draft');
  await expect(page.getByLabel('Idea')).toHaveValue('Foam and salt');
});

test('a refusal that comes while she is elsewhere is told in the outbox and at the form, also after a lock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const refusal = page.getByRole('alert').filter({ hasText: 'Your request for a lab was not added.' });
  await open(page, '/claude-drafts/ask/lab-draft');
  await page.getByLabel('Name of the unit').fill('Enzymes');
  await page.getByLabel('Idea').fill('Foam');
  await holdUp(app, 'handoff:ask', 'The file is gone.');
  await button(page, 'Add to the outbox').click();
  await goTo(page, 'Claude drafts');
  await expect(heading(page, 'Claude drafts')).toBeVisible();
  await expect(refusal).toHaveCount(0);
  await letGo(app);
  await expect(refusal).toBeVisible();
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await goTo(page, 'Claude drafts');
  await expect(refusal).toBeVisible();
  await link(page, 'Back to the form').press('Enter');
  await expect(heading(page, 'Ask Claude for a lab')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('The file is gone.');
  await expect(page.getByLabel('Idea')).toHaveValue('Foam');

  // It stands until she does something about it.
  await goTo(page, 'Claude drafts');
  await expect(refusal).toBeVisible();
  await link(page, 'Back to the form').click();
  await page.getByLabel('Idea').fill('Foam and salt');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await goTo(page, 'Claude drafts');
  await expect(heading(page, 'Claude drafts')).toBeVisible();
  await expect(refusal).toHaveCount(0);
});

test('a refused change of a request is told in the outbox too, and is gone with the request', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await addJob(page, 'Foam');
  await goTo(page, 'Claude drafts');
  await failWith(app, 'handoff:ask', 'The file is gone.');
  await link(page, 'Change').click();
  await button(page, 'Save the change').click();
  await expect(page.getByRole('alert')).toHaveText('The file is gone.');
  await link(page, 'Back to Claude drafts').click();
  const refusal = page.getByRole('alert').filter({ hasText: 'The change to your request for a lab was not saved.' });
  await expect(refusal).toBeVisible();
  await link(page, 'Back to the form').click();
  await expect(heading(page, 'Change your request for a lab')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('The file is gone.');
  await button(page, 'Cancel').click();
  await expect(heading(page, 'Claude drafts')).toBeVisible();
  await expect(refusal).toHaveCount(0);

  await link(page, 'Change').click();
  await button(page, 'Save the change').click();
  await link(page, 'Back to Claude drafts').click();
  await expect(refusal).toBeVisible();
  await button(page, 'Remove').click();
  await button(page, 'Remove it').click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(0);
  await expect(refusal).toHaveCount(0);
});

test('coming from another unit during an add is not taken for typing', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const [enzymes, cells] = [await addUnit(page, 'Enzymes'), await addUnit(page, 'Cells')];
  await open(page, `/claude-drafts/ask/lab-draft?unit=${enzymes}`);
  await page.getByLabel('Idea').fill('Foam');
  await holdUp(app, 'handoff:ask');
  await button(page, 'Add to the outbox').click();
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/lab-draft?unit=${cells}`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Cells');
  await letGo(app);
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for a lab, in Enzymes.')).toBeVisible();
  await open(page, '/claude-drafts/ask/lab-draft');
  await expect(page.getByLabel('Idea')).toHaveValue('');
});

test('coming from a third unit during an add is not taken for typing either', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const [enzymes, cells, genes] = [await addUnit(page, 'Enzymes'), await addUnit(page, 'Cells'), await addUnit(page, 'Genes')];
  await open(page, `/claude-drafts/ask/lab-draft?unit=${enzymes}`);
  await page.getByLabel('Idea').fill('Foam');
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/lab-draft?unit=${cells}`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Cells');
  await holdUp(app, 'handoff:ask');
  await button(page, 'Add to the outbox').click();
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/lab-draft?unit=${genes}`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Genes');
  await letGo(app);
  await expect(heading(page, 'Claude drafts')).toBeFocused();
  await expect(page.getByText('You ask for a lab, in Cells.')).toBeVisible();
});

test('a refusal goes when she comes from another unit, and stays with the form as it was', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  const [enzymes, cells] = [await addUnit(page, 'Enzymes'), await addUnit(page, 'Cells')];
  // Nothing typed, only what the form starts with.
  await open(page, `/claude-drafts/ask/question-set?unit=${enzymes}`);
  await failWith(app, 'handoff:ask', 'The file is gone.');
  await button(page, 'Add to the outbox').click();
  await expect(page.getByRole('alert')).toHaveText('The file is gone.');
  await goTo(page, 'Claude drafts');
  await link(page, 'Back to the form').click();
  await expect(page.getByRole('alert')).toHaveText('The file is gone.');
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes');
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/question-set?unit=${cells}`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Cells');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await goTo(page, 'Claude drafts');
  await expect(link(page, 'Ask Claude for questions')).toBeVisible();
  await expect(page.getByText('Your request for questions was not added.')).toHaveCount(0);
});

test('a unit name that she wrote stays when she comes from an outline of the same unit', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const unit = await addUnit(page, 'Enzymes');
  await open(page, `/claude-drafts/ask/lab-draft?unit=${unit}`);
  await page.getByLabel('Name of the unit').fill('Enzymes and heat');
  await goTo(page, 'Today');
  await open(page, `/claude-drafts/ask/lab-draft?unit=${unit}&outline=o1`);
  await expect(page.getByLabel('Name of the unit')).toHaveValue('Enzymes and heat');
});

test('a double click on Send to Claude… opens the page and sends nothing', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await addJob(page, 'Foam');
  await goTo(page, 'Claude drafts');
  const box = (await button(page, 'Send to Claude…').boundingBox())!;
  // Near the left end, because the other button is not as wide.
  const position = { x: 20, y: box.height / 2 };
  const [x, y] = [box.x + position.x, box.y + position.y];
  // The worst case: the button that sends comes up right under the pointer.
  await page.evaluate((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets.push(sheet);
  }, `.ask-end button { position: fixed; left: ${box.x}px; top: ${box.y}px; }`);
  await button(page, 'Send to Claude…').dblclick({ position });
  await expect(button(page, 'Send')).toBeVisible();
  await page.waitForTimeout(300);
  expect(requests(documentsDir)).toEqual([]);

  // And a page that is there before the second click comes.
  await goTo(page, 'Claude drafts');
  await expect(button(page, 'Send to Claude…')).toBeVisible();
  await page.mouse.move(x, y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await expect(button(page, 'Send')).toBeVisible();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(300);
  await expect(heading(page, 'What Claude gets')).toBeVisible();
  expect(requests(documentsDir)).toEqual([]);
  // A click of its own does send.
  await page.mouse.click(x, y);
  await expect.poll(() => requests(documentsDir).length).toBe(1);
});
