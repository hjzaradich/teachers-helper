import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, loadPractice, openCapture, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const PRACTICE = 'Practice class: these students are made up.';

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);
const idOf = async (page: Page, name: string): Promise<string> =>
  (await invoke(page, 'students:list')).find((s: { name: string }) => s.name === name).id;
const taskTitles = async (page: Page): Promise<string[]> =>
  (await invoke(page, 'tasks:list')).map((task: { title: string }) => task.title);
// The practice class comes with captured notes of its own, all from before the box opened.
let openedAt = '';
const captured = async (page: Page, name: string) =>
  (await invoke(page, 'students:timeline', { id: await idOf(page, name) })).flatMap(({ note }: any) =>
    note?.source === 'capture' && note.at > openedAt ? [note] : [],
  );

const field = (box: Page) => box.getByLabel('Student, tag, note');
const willSave = (box: Page) => box.getByTestId('will-save');
const savedLine = (box: Page) => box.getByTestId('saved');
const option = (box: Page, name: string) => box.getByRole('option', { name });
const undo = (box: Page) => box.getByRole('button', { name: 'Undo' });
const pageText = (box: Page) => box.evaluate(() => document.documentElement.outerHTML);

type Launch = () => Promise<{ app: ElectronApplication; page: Page }>;

async function start(launchApp: Launch) {
  const ctx = await launchApp();
  const problems: string[] = [];
  ctx.app.process().stderr!.on('data', (text) => {
    if (/Refused |:\w+ failed|No handler|rror occurred in handler/.test(String(text))) problems.push(String(text));
  });
  await completeFirstRun(ctx, PASSCODE);
  await loadPractice(ctx.page);
  openedAt = new Date().toISOString();
  const box = await openCapture(ctx.app);
  box.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  await expect(field(box)).toBeFocused();
  return { ...ctx, box, problems };
}

/** Holds back every answer of a channel until `release` is called with its number, from 0. */
async function hold(app: ElectronApplication, channel: string) {
  await app.evaluate(({ ipcMain }, name) => {
    const real = (ipcMain as any)._invokeHandlers.get(name);
    const waiting: (() => void)[] = ((globalThis as any).waiting = []);
    ipcMain.removeHandler(name);
    ipcMain.handle(name, async (event, req) => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return real(event, req);
    });
  }, channel);
  return {
    count: () => app.evaluate(() => (globalThis as any).waiting.length as number),
    release: (n: number) => app.evaluate((_, i) => (globalThis as any).waiting[i](), n),
  };
}

test('a line for one student becomes a note on the timeline, and the box closes', async ({ launchApp }) => {
  const { page, box, problems } = await start(launchApp);
  await field(box).fill('ada praise explained osmosis');
  await expect(willSave(box)).toHaveText('Ada Lockhart, Period 3 Biology · Praise · Explained osmosis');
  await expect(box.getByText(PRACTICE)).toBeVisible();
  const closed = box.waitForEvent('close', { timeout: 8000 });
  await field(box).press('Enter');
  await expect(savedLine(box)).toHaveText('Saved for Ada Lockhart');
  await expect(box.getByText(PRACTICE)).toBeVisible();
  await expect(field(box)).toHaveValue('');
  expect(await captured(page, 'Ada Lockhart')).toMatchObject([{ text: 'Explained osmosis', tag: { name: 'Praise' } }]);
  await page.evaluate((id) => void (location.hash = `/classes/students/${id}`), await idOf(page, 'Ada Lockhart'));
  await expect(page.getByText('Explained osmosis', { exact: true })).toBeVisible();
  await closed;
  expect(problems).toEqual([]);
});

test('a shared first name asks which one, and Enter alone saves nothing', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  await field(box).fill('jordan praise good question');
  await expect(box.getByRole('option')).toHaveText(['1Jordan Kaplan, Period 3 Biology', '2Jordan Kim, Period 3 Biology']);
  await expect(box.getByTestId('said')).toHaveText(
    'Choose a student. 1: Jordan Kaplan, Period 3 Biology. 2: Jordan Kim, Period 3 Biology.',
  );
  await field(box).press('Enter');
  await field(box).press('Alt+Digit3'); // there is no third
  await field(box).press('Enter');
  await expect(field(box)).toHaveValue('jordan praise good question');
  for (const name of ['Jordan Kaplan', 'Jordan Kim']) expect(await captured(page, name)).toEqual([]);

  await field(box).press('Alt+Digit2');
  await expect(option(box, 'Jordan Kim')).toHaveAttribute('aria-selected', 'true');
  await expect(field(box)).toHaveAttribute('aria-activedescendant', (await option(box, 'Jordan Kim').getAttribute('id'))!);
  await expect(willSave(box)).toHaveText('Jordan Kim, Period 3 Biology · Praise · Good question');
  await expect(field(box)).toHaveValue('jordan praise good question');
  await field(box).press('ArrowUp');
  await expect(option(box, 'Jordan Kaplan')).toHaveAttribute('aria-selected', 'true');
  await field(box).press('ArrowDown');
  await field(box).press('Enter');
  await expect(savedLine(box)).toHaveText('Saved for Jordan Kim');
  expect(await captured(page, 'Jordan Kim')).toMatchObject([{ text: 'Good question' }]);
  expect(await captured(page, 'Jordan Kaplan')).toEqual([]);

  // What was picked for the last line does not count for this one.
  await field(box).fill('jordan late');
  await expect(option(box, 'Jordan Kim')).toHaveAttribute('aria-selected', 'false');
  await option(box, 'Jordan Kaplan').click();
  await expect(field(box)).toBeFocused();
  await field(box).press('Enter');
  await expect(savedLine(box)).toHaveText('Saved for Jordan Kaplan');
});

test('the word contact saves a family contact', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  await field(box).fill('ada contact phoned about the lab');
  await expect(willSave(box)).toHaveText('Ada Lockhart, Period 3 Biology · Family contact · Phoned about the lab');
  await field(box).press('Enter');
  await expect(savedLine(box)).toHaveText('Saved for Ada Lockhart');
  const timeline = await invoke(page, 'students:timeline', { id: await idOf(page, 'Ada Lockhart') });
  expect(timeline.filter((e: any) => e.contact?.topic === 'Phoned about the lab')).toHaveLength(1);
});

test('a line with no student becomes a task on Today, and Undo takes it back', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  await field(box).fill('buy agar plates');
  await expect(box.getByText('No student found. Enter saves this as a task.').first()).toBeVisible();
  await expect(box.getByText(PRACTICE)).toHaveCount(0);
  await field(box).press('Enter');
  await expect(savedLine(box)).toHaveText('Saved as a task');
  const task = page.getByRole('checkbox', { name: 'buy agar plates', exact: true });
  await expect(task).toBeVisible();
  await undo(box).click();
  await expect(task).toHaveCount(0);
  await expect(savedLine(box)).toHaveText('Undone');
  // The line is back, to be put right.
  await expect(field(box)).toHaveValue('buy agar plates');
  await expect(field(box)).toBeFocused();

  await field(box).press('Enter');
  await expect(task).toBeVisible();
  await expect(field(box)).toHaveValue('');
  await field(box).press('ControlOrMeta+z');
  await expect(task).toHaveCount(0);
});

test('a name that is also a word shows whose note it is, and ⌥T keeps the whole line as a task', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  await field(box).fill('will call home');
  await expect(willSave(box)).toHaveText('Will Strand, Period 5 Biology · Call home');
  await expect(box.getByText('⌥T saves the line as a task.')).toBeVisible();
  await field(box).press('Alt+t');
  await expect(savedLine(box)).toHaveText('Saved as a task');
  expect(await taskTitles(page)).toContain('will call home');
  expect(await captured(page, 'Will Strand')).toEqual([]);
});

test('typing goes on at once, keeps the last note and keeps the box open', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  await field(box).fill('ada first note');
  await field(box).press('Enter');
  await expect(savedLine(box)).toHaveText('Saved for Ada Lockhart');
  await field(box).pressSequentially('ada second');
  await expect(undo(box)).toBeVisible();
  await field(box).press('ControlOrMeta+z'); // undoes typing, not the note
  await field(box).fill('ada second');
  await expect(undo(box)).toHaveCount(0, { timeout: 7000 });
  await expect(field(box)).toHaveValue('ada second');
  expect(await captured(page, 'Ada Lockhart')).toHaveLength(1);
});

test('a name alone, or nothing, is not saved', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  const before = await taskTitles(page);
  await field(box).press('Enter');
  await field(box).press('Alt+t');
  await field(box).fill('ada praise');
  await field(box).press('Enter');
  await expect(box.getByRole('alert')).toHaveText('Type the note after the name.');
  await expect(field(box)).toHaveValue('ada praise');
  expect(await captured(page, 'Ada Lockhart')).toEqual([]);
  expect(await taskTitles(page)).toEqual(before);
});

test('an old answer never shows for a new line, and Enter waits for the right one', async ({ launchApp }) => {
  const { app, page, box } = await start(launchApp);
  const reads = await hold(app, 'capture:read');
  await field(box).fill('bianca praise helped');
  await field(box).fill('ada praise helped');
  await expect.poll(reads.count).toBe(2);
  await field(box).press('Enter');
  await field(box).press('Enter');
  await reads.release(1);
  await expect(savedLine(box)).toHaveText('Saved for Ada Lockhart');
  await reads.release(0);
  await expect.poll(() => captured(page, 'Ada Lockhart')).toHaveLength(1);
  await expect(willSave(box)).toHaveCount(0);
  expect(await captured(page, 'Bianca Moretti')).toEqual([]);
});

test('what is typed while a line is being saved is the next line, and a double Enter saves once', async ({ launchApp }) => {
  const { app, page, box } = await start(launchApp);
  const saves = await hold(app, 'capture:save');
  await field(box).fill('ada praise helped');
  await field(box).press('Enter');
  await field(box).press('Enter');
  await expect.poll(saves.count).toBe(1);
  await field(box).pressSequentially('bianca');
  await saves.release(0);
  await expect(savedLine(box)).toHaveText('Saved for Ada Lockhart');
  await expect(field(box)).toHaveValue('bianca');
  await expect(willSave(box)).toContainText('Bianca Moretti');
  expect(await saves.count()).toBe(1);
  expect(await captured(page, 'Ada Lockhart')).toHaveLength(1);
});

test('a save that fails keeps the line and says why', async ({ launchApp }) => {
  const { app, page, box } = await start(launchApp);
  const ada = await idOf(page, 'Ada Lockhart');
  await failWith(app, 'capture:save', 'Something went wrong. Try again.');
  await field(box).fill('ada praise helped');
  await field(box).press('Enter');
  await expect(box.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(field(box)).toHaveValue('ada praise helped');
  await field(box).fill('ada praise helped again');
  await expect(box.getByRole('alert')).toHaveCount(0);
  await expect(willSave(box)).toBeVisible();

  // A student who goes while the box is open is no longer offered.
  await invoke(page, 'students:delete', { id: ada });
  await expect(box.getByText('No student found. Enter saves this as a task.').first()).toBeVisible();
});

test('an undo of something changed since is refused in words', async ({ launchApp }) => {
  const { page, box } = await start(launchApp);
  await field(box).fill('ada praise helped');
  await field(box).press('Enter');
  await expect(undo(box)).toBeVisible();
  const [entry] = (await invoke(page, 'students:timeline', { id: await idOf(page, 'Ada Lockhart') })).filter(
    (e: any) => e.note?.source === 'capture',
  );
  await invoke(page, 'notes:update', { id: entry.note.id, tagId: null, text: 'Helped a lot' });
  await undo(box).click();
  await expect(box.getByRole('alert')).toContainText('This was changed after it was saved, so it stays.');
  await box.waitForTimeout(5500);
  await expect(box.getByRole('alert')).toBeVisible(); // the box did not close on it
});

test('Escape closes and clears, and composing keys do nothing', async ({ launchApp }) => {
  const { app, page, box, problems } = await start(launchApp);
  await field(box).fill('ada praise helped');
  await expect(willSave(box)).toBeVisible();
  await field(box).evaluate((input) => {
    for (const key of ['Enter', 'Escape']) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, isComposing: true, bubbles: true, cancelable: true }));
    }
  });
  await expect(field(box)).toHaveValue('ada praise helped');
  const closed = box.waitForEvent('close');
  await box.keyboard.press('Escape').catch(() => {}); // the page goes before the key is up
  await closed;
  expect(await captured(page, 'Ada Lockhart')).toEqual([]);
  await expect(field(await openCapture(app))).toHaveValue('');
  expect(problems).toEqual([]);
});

test('while locked the passcode comes first and no name is on the page', async ({ launchApp }) => {
  const { app, page, box } = await start(launchApp);
  await field(box).fill('ada praise helped');
  await expect(willSave(box)).toContainText('Ada Lockhart');
  await invoke(page, 'vault:lock');
  const passcode = box.getByLabel('Passcode', { exact: true });
  await expect(passcode).toBeFocused();
  expect(await pageText(box)).not.toMatch(/ada|lockhart|period|praise/i);
  await expect(box.evaluate(() => (window as any).th.invoke('capture:read', { line: 'ada' }))).rejects.toThrow(
    "Teacher's Helper is locked.",
  );

  await passcode.fill('wrong one');
  await passcode.press('Enter');
  await expect(box.getByRole('alert')).toHaveText('That passcode is not right.');
  await passcode.fill(PASSCODE);
  await passcode.press('Enter');
  await expect(field(box)).toBeFocused();
  await expect(field(box)).toHaveValue('');
  await box.keyboard.type('ada praise back again');
  await box.keyboard.press('Enter');
  await expect(savedLine(box)).toHaveText('Saved for Ada Lockhart');

  // A lock takes what was just saved off the page too. A box opened while locked also asks first.
  await invoke(page, 'vault:lock');
  await expect(passcode).toBeVisible();
  expect(await pageText(box)).not.toMatch(/ada|lockhart/i);
  const closed = box.waitForEvent('close');
  await box.keyboard.press('Escape').catch(() => {}); // the page goes before the key is up
  await closed;
  const again = await openCapture(app);
  await expect(again.getByLabel('Passcode', { exact: true })).toBeFocused();
  await unlock(page, PASSCODE);
  await expect(field(again)).toBeFocused();
});

test('data that cannot be opened here sends her to the app', async ({ launchApp }) => {
  const { app, page, box } = await start(launchApp);
  await invoke(page, 'vault:lock');
  for (const reason of ['corrupt', 'keys-unusable', 'newer-version']) {
    await app.evaluate(({ ipcMain }, why) => {
      ipcMain.removeHandler('vault:unlock');
      ipcMain.handle('vault:unlock', () => ({ ok: true, value: { ok: false, reason: why } }));
    }, reason);
    await box.getByLabel('Passcode', { exact: true }).fill(PASSCODE);
    await box.getByRole('button', { name: 'Unlock' }).click();
    await expect(box.getByRole('alert')).toHaveText(
      "Your data cannot be opened from here. Open Teacher's Helper and unlock it there to see what to do.",
    );
  }
});

test('dictation is suggested only where the Mac keeps it', async ({ launchApp }) => {
  const { app, box } = await start(launchApp);
  const tip = 'Press the microphone key to speak.';
  await expect(box.getByText(tip)).toHaveCount(0);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('capture:state');
    ipcMain.handle('capture:state', () => ({ ok: true, value: { locked: false, suggestDictation: true, shortcut: '' } }));
  });
  await box.reload();
  await expect(box.getByText(tip)).toBeVisible();
});
