import type { ElectronApplication, Page } from '@playwright/test';
import { addTask, completeFirstRun, expect, failWith, goTo, setNow, test, unlock } from './fixtures';

const SORRY = 'Something went wrong. Try again.';

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const addWith = (page: Page, task: object) =>
  page.evaluate((t) => (window as any).th.invoke('tasks:add', t).then(() => 'added', (e: Error) => e.message), task);

const announceChange = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['task'] }));

test('tasks are added with Enter, ticked and deleted', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const field = page.getByLabel('New task');
  await expect(page.getByText('No tasks yet.')).toBeVisible();

  await field.click();
  await page.keyboard.type('Order yeast');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Order yeast', exact: true })).toBeVisible();
  await expect(page.getByText('No tasks yet.')).toHaveCount(0);
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await page.keyboard.press('Enter'); // an empty field adds nothing and complains about nothing
  await page.keyboard.type('Label the beakers');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Order yeast' }).click();
  await expect(button(page, 'Done')).toBeFocused(); // the task went in there, and it is closed
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toHaveCount(0);
  await button(page, 'Done').click();
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeChecked();
  await expect(page.getByRole('listitem')).toContainText(['Label the beakers', 'Order yeast']); // done goes last

  const remove = page.getByRole('button', { name: 'Delete Order yeast' });
  await expect(remove).toHaveText('Delete');
  await remove.click();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(field).toBeFocused();
});

test('a due date is shown, and an unusable task is refused in a plain sentence', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const add = (task: object) => addWith(page, task);
  expect(await add({ title: 'Return the quizzes', dueDate: '2031-01-09' })).toBe('added');
  await expect(page.getByRole('listitem').filter({ hasText: 'Return the quizzes' })).toContainText('Due Jan 9, 2031');
  await expect(page.getByRole('checkbox', { name: 'Return the quizzes', exact: true })).toBeVisible();
  expect(await add({ title: 'x', dueDate: '2027-02-30' })).toBe('That due date is not a real date.');

  const long = 'x'.repeat(501);
  await page.getByLabel('New task').fill(long);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That task is too long. Keep it to 500 characters.');
  await expect(page.getByLabel('New task')).toHaveValue(long); // what she typed is not lost
});

test('a tick that is refused goes back and says so', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Order yeast');
  await app.evaluate(({ ipcMain }, message) => {
    ipcMain.removeHandler('tasks:setDone');
    ipcMain.handle('tasks:setDone', () => new Promise((done) => setTimeout(() => done({ ok: false, message }), 400)));
  }, SORRY);
  const box = page.getByRole('checkbox', { name: 'Order yeast' });
  await box.check(); // ticked at once, before the answer
  await expect(page.getByRole('alert')).toHaveText(SORRY);
  await expect(box).not.toBeChecked();
});

test('a list that cannot be read again keeps the last one on screen', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Order yeast');
  await failWith(app, 'today:get', SORRY);
  await announceChange(app);
  await expect(page.getByRole('alert')).toHaveText(SORRY);
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});

test('an older answer never replaces a newer one, and the list is read only when it changes', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  // The first backup also asks for the list again, so it has to be over before the asks are counted.
  await expect.poll(() => page.evaluate(async () => (await (window as any).th.invoke('backup:status')).lastOkAt)).not.toBeNull();
  await app.evaluate(({ ipcMain }) => {
    let calls = 0;
    (globalThis as any).listCalls = () => calls;
    ipcMain.removeHandler('today:get');
    ipcMain.handle('today:get', async () => {
      const call = ++calls;
      if (call === 1) await new Promise((done) => setTimeout(done, 600));
      const title = call === 1 ? 'older' : 'newer';
      const task = { id: title, title, dueDate: null, done: false, doneAt: null, createdAt: '', notes: '', starred: false, source: 'own', link: null };
      const empty = { today: '2027-01-08', topThree: [], due: [], prep: [], done: [], checklists: [], school: { answered: 0, total: 0 }, backup: null };
      return { ok: true, value: { ...empty, later: [task] } };
    });
  });
  await announceChange(app);
  await announceChange(app);
  await expect(page.getByRole('checkbox', { name: 'newer' })).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.getByRole('checkbox', { name: 'newer' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  expect(await app.evaluate(() => (globalThis as any).listCalls())).toBe(2);
});

test('the date moves on at midnight and when she comes back to the window', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await page.clock.install({ time: new Date(2027, 0, 8, 23, 58) });
  await page.reload();
  await expect(page.getByText('Friday, January 8')).toBeVisible();
  await page.clock.runFor('03:00');
  await expect(page.getByText('Saturday, January 9')).toBeVisible();
  await page.clock.setSystemTime(new Date(2027, 0, 11, 7)); // the Mac slept, so no timer ran
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Monday, January 11')).toBeVisible();
});

test('a task edited and starred is under Top three, also after a lock', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await expect(section(page, 'Top three')).toContainText('Star a task to keep it here.');
  await addTask(page, 'Order yeast');
  await expect(section(page, 'All other tasks').getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();

  await button(page, 'Order yeast').click();
  await expect(page.getByLabel('Title')).toBeFocused();
  await page.getByLabel('Due date').fill('2031-01-09');
  await page.getByLabel('Notes').fill('Two packets');
  await button(page, 'Save').click();
  await expect(page.getByLabel('Notes')).toHaveCount(0);
  await expect(button(page, 'Order yeast')).toBeFocused();
  await expect(page.getByRole('listitem').filter({ hasText: 'Order yeast' })).toContainText('Due Jan 9, 2031');

  const star = button(page, 'Star Order yeast');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.press('Enter');
  await expect(section(page, 'Top three').getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
  await expect(star).toBeFocused();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(section(page, 'All other tasks')).toHaveCount(0);

  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await unlock(page, 'correct horse');
  await expect(section(page, 'Top three').getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
  await button(page, 'Order yeast').click();
  await expect(page.getByLabel('Due date')).toHaveValue('2031-01-09');
  await expect(page.getByLabel('Notes')).toHaveValue('Two packets');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Notes')).toHaveCount(0);
  await expect(button(page, 'Order yeast')).toBeFocused();
});

test('at midnight a task moves up, and what she is typing in it stays', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-08T23:58');
  await completeFirstRun(ctx, 'correct horse');
  expect(await addWith(page, { title: 'Order yeast', dueDate: '2027-01-09' })).toBe('added');
  await expect(section(page, 'All other tasks').getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();

  await button(page, 'Order yeast').click();
  await page.getByLabel('Notes').pressSequentially('Two packets');
  await page.keyboard.press('ArrowLeft');
  await setNow(app, '2027-01-09T00:01');
  await expect(section(page, 'Top three').getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
  await expect(page.getByLabel('Notes')).toBeFocused();
  await page.keyboard.type('!');
  await expect(page.getByLabel('Notes')).toHaveValue('Two packet!s');
});

test('a task can be linked to a unit or a lab, and the link is not lost without the lists', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await failWith(app, 'library:get', SORRY);
  await failWith(app, 'labs:list', SORRY);
  await addTask(page, 'Order yeast');

  // Neither list can be had yet. The editor still works, with nothing to link to.
  await button(page, 'Order yeast').click();
  const link = page.getByLabel('Unit or lab');
  await expect(link.getByRole('option')).toHaveText(['None']);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button(page, 'Cancel').click();

  await app.evaluate(({ ipcMain }) => {
    const unit = { id: 'u1', courseId: 'c1', name: 'Enzymes', missing: false, materials: [] };
    const courses = [{ id: 'c1', name: 'Biology', units: [unit] }];
    ipcMain.removeHandler('library:get');
    ipcMain.removeHandler('labs:list');
    ipcMain.handle('library:get', () => ({ ok: true, value: { available: true, courses, looseFiles: 0 } }));
    ipcMain.handle('labs:list', () => ({ ok: true, value: [{ id: 'l1', title: 'Gel run' }, { id: 'l2', title: 'Gel run' }] }));
  });
  await button(page, 'Order yeast').click();
  await expect(link.getByRole('option')).toHaveText(['None', 'Biology: Enzymes', 'Gel run', 'Gel run (2)']);
  await link.selectOption({ label: 'Gel run' });
  await expect(link).toHaveValue('lab:l1');

  // The lab is not in the data, so saving is refused, and what she chose stays on screen.
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toHaveText('The unit or lab for this task is no longer there.');
  await expect(link).toHaveValue('lab:l1');
  await link.selectOption({ label: 'None' });
  await page.getByLabel('Title').fill('Order more yeast');
  await page.getByLabel('Title').press('Enter');
  await expect(button(page, 'Order more yeast')).toBeFocused();

  // A lab that goes away while it is chosen stays on the menu, which must not show one thing and hold another.
  await button(page, 'Order more yeast').click();
  await link.selectOption({ label: 'Gel run' });
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    ipcMain.removeHandler('labs:list');
    ipcMain.handle('labs:list', () => ({ ok: true, value: [] }));
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['lab'] });
  });
  await expect(link.getByRole('group', { name: 'Labs' })).toHaveCount(0);
  await expect(link).toHaveValue('lab:l1');
  await expect(link.locator('option:checked')).toHaveText('Gel run');
});

test('a click on the title of an open task closes it only if nothing has changed', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Order yeast');
  const title = button(page, 'Order yeast');
  const notes = page.getByLabel('Notes');

  await title.click();
  await title.click();
  await expect(notes).toHaveCount(0);
  await expect(title).toBeFocused();

  await title.click();
  await notes.fill('Two packets');
  await title.click();
  await expect(notes).toHaveValue('Two packets');
  await expect(page.getByLabel('Title')).toBeFocused();
  await title.press('Enter'); // from the keyboard too
  await expect(notes).toHaveValue('Two packets');
  await expect(page.getByLabel('Title')).toBeFocused();

  // Again in the same moment that focus arrives, before the page has taken note of it.
  await title.evaluate((opener: HTMLElement) => {
    const again = () => queueMicrotask(() => { opener.focus(); opener.click(); });
    document.querySelector('[data-control="edit-title"]')!.addEventListener('focus', again, { once: true });
    opener.focus();
    opener.click();
  });
  await expect(page.getByLabel('Title')).toBeFocused();
});

test('saving a linked task while the lists are missing leaves the link alone', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await failWith(app, 'library:get', SORRY);
  await failWith(app, 'labs:list', SORRY);
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const task = {
      id: 't1', title: 'Order yeast', dueDate: null, done: false, doneAt: null, createdAt: '', notes: '', starred: false,
      source: 'own', link: { kind: 'lab', id: 'l1', title: 'Gel run' },
    };
    const value = { today: '2027-01-08', topThree: [], due: [], prep: [], later: [task], done: [], checklists: [], school: { answered: 0, total: 0 }, backup: null };
    ipcMain.removeHandler('today:get');
    ipcMain.handle('today:get', () => ({ ok: true, value }));
    ipcMain.removeHandler('tasks:update');
    ipcMain.handle('tasks:update', (_event, request) => {
      (globalThis as any).updateRequest = request;
      return { ok: true };
    });
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['task'] });
  });

  await button(page, 'Order yeast').click();
  const link = page.getByLabel('Unit or lab');
  await expect(link.getByRole('option')).toHaveText(['None', 'Gel run']);
  await expect(link).toHaveValue('lab:l1');
  await page.getByLabel('Title').fill('Order more yeast');
  await button(page, 'Save').click();
  await expect(page.getByLabel('Title')).toHaveCount(0);
  expect(await app.evaluate(() => (globalThis as any).updateRequest)).toStrictEqual({ id: 't1', title: 'Order more yeast' });
});

test('the other lists, checklists, school setup and the backup warning are shown', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const warning = page.getByRole('link', { name: 'The last backup is more than three days old.' });
  await expect(section(page, 'Checklists').getByRole('link', { name: 'All checklists' })).toBeVisible();

  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const task = (title: string, more: object) => ({
      id: title, title, dueDate: '2027-01-14', done: false, doneAt: null, createdAt: '', notes: '', starred: false,
      source: 'own', link: null, ...more,
    });
    const value = {
      today: '2027-01-08',
      topThree: [],
      due: [task('Grade the quiz', {})],
      prep: [task('Mix 3% peroxide', { source: 'lab-prep', link: { kind: 'lab', id: 'l1', title: 'Enzymes' } })],
      later: [],
      done: [],
      checklists: [{ id: 'w', templateId: 't', title: 'Weekly', done: 3, total: 7 }],
      school: { answered: 5, total: 14 },
      backup: { lastOkAt: '2027-01-02T08:00:00Z' },
    };
    ipcMain.removeHandler('today:get');
    ipcMain.handle('today:get', () => ({ ok: true, value }));
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['task'] });
  });
  await expect(section(page, 'Due')).toContainText('Grade the quiz');
  await expect(section(page, 'Lab prep').getByRole('listitem')).toContainText('Thu');
  await expect(section(page, 'Lab prep')).toContainText('Enzymes: Mix 3% peroxide');
  await expect(section(page, 'Checklists').getByRole('listitem')).toHaveText([/Weekly\s*3 of 7/, /New school\s*5 of 14/]);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Top three', 'Due', 'Lab prep', 'Checklists']);

  await section(page, 'Checklists').getByRole('link', { name: /^New school/ }).click();
  await expect(page.getByRole('heading', { name: 'School setup' })).toBeVisible();
  await page.goBack();
  await section(page, 'Checklists').getByRole('link', { name: /^Weekly/ }).click();
  await expect(page.getByRole('heading', { name: 'Checklists' })).toBeVisible();
  await page.goBack();
  await warning.click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('a checklist on Today leads to that checklist', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await page.evaluate(async () => {
    const { invoke } = (window as any).th;
    const repeat = { kind: 'manual' };
    const { id } = await invoke('checklists:saveTemplate', { id: null, title: 'Field trip', repeat, items: ['Permission slips'] });
    await invoke('checklists:startNow', { templateId: id });
  });
  await section(page, 'Checklists').getByRole('link', { name: /^Field trip/ }).click();
  const heading = page.getByRole('heading', { name: 'Field trip', level: 2 });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
});

test('a first backup that has never worked is not called an old one', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const value = {
      today: '2027-01-08', topThree: [], due: [], prep: [], later: [], done: [], checklists: [],
      school: { answered: 0, total: 0 }, backup: { lastOkAt: null },
    };
    ipcMain.removeHandler('today:get');
    ipcMain.handle('today:get', () => ({ ok: true, value }));
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['task'] });
  });
  await expect(page.getByRole('link', { name: 'The last backup did not work.' })).toBeVisible();
  await expect(page.getByText('more than three days old')).toHaveCount(0);
});

test('a prep task shows its weekday only in the week ahead, and moves on at midnight', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-08T23:58'); // a Friday
  await completeFirstRun(ctx, 'correct horse');
  // Lab prep comes with a planned lab, so the days are put in by hand, and the day is the app's own.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: unknown[]) => unknown>;
    const today = handlers.get('today:get')!;
    const prep = ['2027-01-07', '2027-01-08', '2027-01-14', '2027-01-15'].map((dueDate) => ({
      id: dueDate, title: `Prep ${dueDate}`, dueDate, done: false, doneAt: null, createdAt: '', notes: '',
      starred: false, source: 'lab-prep', link: null,
    }));
    handlers.set('today:get', async (...args) => {
      const answer = (await today(...args)) as { value: object };
      return { ...answer, value: { ...answer.value, prep } };
    });
  });
  await announceChange(app);
  const days = section(page, 'Lab prep').getByRole('listitem');
  await expect(days).toContainText(['Overdue, Jan 7', 'Fri', 'Thu', 'Jan 15']);
  await expect(page.getByRole('checkbox', { name: 'Prep 2027-01-07' })).toHaveAccessibleDescription('Overdue, Jan 7');
  await setNow(app, '2027-01-09T00:01');
  await expect(days).toContainText(['Overdue, Jan 7', 'Overdue, Jan 8', 'Thu', 'Fri']);
});

test('deleting a task that has notes asks once', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  expect(await addWith(page, { title: 'Order yeast', notes: 'Two packets' })).toBe('added');
  const remove = button(page, 'Delete Order yeast');
  const question = page.getByRole('alertdialog');
  await remove.click();
  await expect(question).toContainText('notes');
  await expect(button(page, 'Keep it')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(remove).toBeFocused();
  await remove.press('Enter');
  await button(page, 'Delete task').click();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByLabel('New task')).toBeFocused();
});

test('leaving Today with a task not saved asks first, and a lock does not wait', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await addTask(page, 'Order yeast');
  await addTask(page, 'Label the beakers');
  const question = page.getByRole('alertdialog', { name: 'You have changes that are not saved.' });
  const notes = page.getByLabel('Notes');
  const settings = page.getByRole('heading', { name: 'Settings', level: 1 });

  await button(page, 'Order yeast').click(); // open, with nothing typed
  await goTo(page, 'Settings');
  await expect(settings).toBeVisible();
  await goTo(page, 'Today');

  await button(page, 'Order yeast').click();
  await notes.fill('Two packets');
  const ways = [
    () => goTo(page, 'Settings'),
    () => page.evaluate(() => history.back()),
    async () => {
      await page.getByRole('button', { name: /^Search/ }).click();
      await page.keyboard.type('Settings');
      await page.keyboard.press('Enter');
    },
  ];
  for (const leave of ways) {
    await notes.focus();
    await leave();
    await expect(button(page, 'Keep editing')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(notes).toBeFocused();
    await expect(notes).toHaveValue('Two packets');
  }

  // Saved while it asks, there is nothing left to ask about.
  await goTo(page, 'Settings');
  await button(page, 'Save').click();
  await expect(question).toHaveCount(0);
  await expect(button(page, 'Order yeast')).toBeFocused();

  await button(page, 'Label the beakers').click();
  await notes.fill('In pencil');
  await goTo(page, 'Settings');
  await expect(question).toBeVisible();
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await unlock(page, 'correct horse');
  await expect(question).toHaveCount(0);
  await button(page, 'Label the beakers').click();
  await expect(notes).toHaveValue('');
  await notes.fill('In ink');
  await goTo(page, 'Settings');
  await button(page, 'Leave without saving').click();
  await expect(settings).toBeVisible();
});

test('a row links to the unit or lab of its task in every list, and the link keeps focus when the row moves', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-08T09:00');
  await completeFirstRun(ctx, 'correct horse');
  const LAB = 'Enzymes and temperature';
  const invoke = (channel: string, payload?: unknown): Promise<any> =>
    page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
  const lab = (await invoke('labs:list')).find(({ title }: { title: string }) => title === LAB);
  const { id: course } = await invoke('library:addCourse', { name: 'Biology' });
  const { id: unit } = await invoke('library:addUnit', { courseId: course, name: 'Cells' });
  await invoke('labs:planRun', { labId: lab.id, date: '2027-01-21', sections: 1, groupsPerSection: 8, sparePercent: 10 });
  const { id: quiz } = await invoke('tasks:add', { title: 'Grade the quiz' });
  await invoke('tasks:update', { id: quiz, link: { kind: 'unit', id: unit } });
  await addTask(page, 'Order yeast');

  // In Lab prep the lab comes first. Anywhere else it comes after the title.
  const prep = section(page, 'Lab prep').getByRole('listitem').first();
  await expect(prep).toHaveText(/^Thu\s*Enzymes and temperature: /);
  const [{ id: first, title }] = (await invoke('today:get')).prep;
  await invoke('tasks:setStarred', { id: first, starred: true });
  const top = section(page, 'Top three').getByRole('listitem').filter({ hasText: title });
  await expect(top.getByRole('link', { name: LAB })).toBeVisible();

  const row = page.getByRole('listitem').filter({ hasText: 'Grade the quiz' });
  const unitLink = row.getByRole('link', { name: 'Cells', exact: true });
  await expect(section(page, 'All other tasks').getByRole('listitem').filter({ hasText: 'Order yeast' }).getByRole('link')).toHaveCount(0);
  await unitLink.focus();
  await invoke('tasks:setStarred', { id: quiz, starred: true });
  await expect(section(page, 'Top three')).toContainText('Grade the quiz');
  await expect(unitLink).toBeFocused();
  await invoke('tasks:setDone', { id: quiz, done: true });
  await expect(button(page, 'Done')).toBeFocused();
  await button(page, 'Done').press('Enter');
  await expect(section(page, 'Done').getByRole('link', { name: 'Cells', exact: true })).toBeVisible();

  await button(page, 'Order yeast').click();
  await page.getByLabel('Notes').fill('Two packets');
  await unitLink.click(); // which asks first, as any way out of Today does
  await button(page, 'Leave without saving').click();
  await expect(page.getByRole('heading', { name: 'Cells', level: 1 })).toBeVisible();
});
