import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { shownNames } from '../src/shared/people/names';
import { completeFirstRun, expect, failWith, goTo, loadPractice, mainWindow, openCapture, setNow, test, unlock } from './fixtures';

const PRIVATE_LINE = 'Only you see this. Class view never shows it.';
const PRACTICE_LINE = 'Practice class: these students are made up.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pairs = (page: Page) => page.getByRole('list', { name: 'Kept apart' }).getByRole('listitem');
const role = (page: Page, n: number) => page.getByRole('textbox', { name: `Role ${n}`, exact: true });
const chooser = (page: Page) => page.getByRole('dialog', { name: 'Class view' });
const leaveButton = (page: Page) => button(page, 'Leave class view');
const inClassView = async (page: Page, className: string) => {
  await expect(leaveButton(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: className, exact: true })).toBeVisible();
};
const leave = async (page: Page) => {
  await leaveButton(page).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
};

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);

async function makeClass(page: Page, name: string, students: string[]): Promise<string> {
  const entries = students.map((each) => ({ name: each, sortName: each }));
  return (await invoke(page, 'classes:create', { name, students: entries, schoolOk: true })).id;
}

async function openSettings(page: Page, className: string) {
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: className, exact: true }).click();
  await page.getByRole('link', { name: 'Group settings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Group settings' })).toBeVisible();
}

async function keepApart(page: Page, first: string, second: string) {
  await page.getByLabel('Student', { exact: true }).selectOption({ label: first });
  await page.getByLabel('Apart from').selectOption({ label: second });
  await button(page, 'Keep apart').click();
}

test('pairs are kept at once, also one with a student who left', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const id = await makeClass(page, 'Period 1', ['Ana Ruiz', 'Bo Lind', 'Cy Zhou']);
  await openSettings(page, 'Period 1');
  await expect(page.getByText(PRIVATE_LINE)).toBeVisible();
  await expect(page.getByText(PRACTICE_LINE)).toHaveCount(0);

  await button(page, 'Keep apart').click();
  await expect(page.getByRole('alert')).toHaveText('Choose two students.');
  await keepApart(page, 'Ana Ruiz', 'Ana Ruiz');
  await expect(page.getByRole('alert')).toHaveText('Choose two different students.');
  await keepApart(page, 'Ana Ruiz', 'Bo Lind');
  await expect(pairs(page)).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await keepApart(page, 'Bo Lind', 'Ana Ruiz');
  await expect(page.getByRole('alert')).toHaveText('These two are already kept apart.');

  await button(page, 'Lock').click();
  await unlock(page, 'correct horse');
  const bo = (await invoke(page, 'classes:get', { id })).students.find((s: any) => s.name === 'Bo Lind').id;
  await invoke(page, 'classes:removeStudent', { id, studentId: bo });
  await openSettings(page, 'Period 1');
  await expect(pairs(page)).toContainText('Bo Lind left this class. The pair counts again if they are added back.');
  await expect(page.getByLabel('Apart from').getByRole('option')).toHaveText(['Choose a student', 'Ana Ruiz', 'Cy Zhou']);
  await keepApart(page, 'Cy Zhou', 'Ana Ruiz');
  await expect(pairs(page)).toHaveCount(2);
  expect((await invoke(page, 'classView:getPrivate', { classId: id })).keepApart).toHaveLength(2);

  await pairs(page).filter({ hasText: 'Bo Lind' }).getByRole('button').click();
  await expect(pairs(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Keep apart' })).toBeFocused();
  expect((await invoke(page, 'classView:getPrivate', { classId: id })).keepApart).toHaveLength(1);

  // What is not saved does not look saved.
  await failWith(app, 'classView:setPrivate', 'Something went wrong. Try again.');
  await pairs(page).getByRole('button').click();
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(pairs(page)).toHaveCount(1);
});

test('roles save as they are typed, up to eight, for every class', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const one = await makeClass(page, 'Period 1', ['Ana Ruiz', 'Bo Lind']);
  await makeClass(page, 'Period 2', []);
  const roles = async () => (await invoke(page, 'classView:getPrivate', { classId: one })).roles;
  await openSettings(page, 'Period 1');
  for (const [i, name] of ['Materials', 'Recorder', 'Timekeeper', 'Reporter'].entries()) {
    await expect(role(page, i + 1)).toHaveValue(name);
  }

  // Typed, and the next button pressed at once: both count.
  await role(page, 1).fill('Equipment');
  await keepApart(page, 'Ana Ruiz', 'Bo Lind');
  await expect(pairs(page)).toHaveCount(1);
  await expect.poll(roles).toEqual(['Equipment', 'Recorder', 'Timekeeper', 'Reporter']);
  expect((await invoke(page, 'classView:getPrivate', { classId: one })).keepApart).toHaveLength(1);

  await button(page, 'Add role').click();
  await expect(role(page, 5)).toBeFocused();
  await page.keyboard.type('reporter');
  await expect(page.getByRole('alert')).toHaveText('You already have a role with that name. Type another name.');
  await role(page, 5).fill('');
  await role(page, 5).blur();
  await expect(page.getByRole('alert')).toHaveText('Type a name for the role, or remove it.');
  // A field that is removed says nothing more, and takes nothing with it.
  await button(page, 'Remove role 5').click();
  await expect(role(page, 5)).toHaveCount(0);
  await expect(page.getByText('What you typed last was not saved')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  for (let n = 5; n <= 8; n++) {
    await button(page, 'Add role').click();
    await role(page, n).fill(`Role number ${n}`);
  }
  await button(page, 'Add role').click();
  await expect(page.getByRole('alert')).toHaveText('There can be up to eight roles. Remove one first.');
  await button(page, 'Remove role 2').click();
  await expect(role(page, 8)).toHaveCount(0);

  await openSettings(page, 'Period 2');
  await expect(page.getByText('A pair needs two students. Add students to the class first.')).toBeVisible();
  await expect(role(page, 7)).toHaveValue('Role number 8');
  expect(await roles()).toEqual([
    'Equipment', 'Timekeeper', 'Reporter', 'Role number 5', 'Role number 6', 'Role number 7', 'Role number 8',
  ]);
  // Away at once: what was typed is saved as the field goes.
  await role(page, 1).fill('Supplies');
  await page.evaluate(() => void (location.hash = '/today'));
  await expect.poll(async () => (await roles())[0]).toBe('Supplies');
});

test('class view is entered from the sidebar, and asks which class only where it must', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const classView = button(page, 'Class view');

  await classView.click();
  await expect(chooser(page)).toContainText('Class view needs a class.');
  await chooser(page).getByRole('button', { name: 'Go to Classes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();

  await makeClass(page, 'Period 1', ['Ana Ruiz']);
  await classView.click();
  await inClassView(page, 'Period 1');
  await leave(page);

  const two = await makeClass(page, 'Period 2', []);
  await classView.click();
  await expect(chooser(page).getByRole('listitem')).toHaveText(['Period 1', 'Period 2']);
  await expect(chooser(page).getByText(PRACTICE_LINE)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.class-view-choice')).toHaveCount(0); // gone, and not only closed
  await expect(classView).toBeFocused();
  await page.keyboard.press('Enter');
  await chooser(page).getByRole('button', { name: 'Period 1', exact: true }).click();
  await inClassView(page, 'Period 1');
  await leave(page);

  // On a page of a class that is there, it is that one.
  for (const path of ['', '/groups', '/seating', '/conference']) {
    await page.evaluate((to) => void (location.hash = to), `/classes/${two}${path}`);
    await classView.click();
    await inClassView(page, 'Period 2');
    await leave(page);
  }
  await page.evaluate(() => void (location.hash = '/classes/notes'));
  await classView.click();
  await loadPractice(page);
  await expect(chooser(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await classView.click();
  await expect(chooser(page).getByText(PRACTICE_LINE)).toBeVisible();
  await expect(chooser(page).getByRole('listitem')).toHaveCount(7);
  await chooser(page).getByRole('button', { name: 'Cancel' }).click();

  await openSettings(page, 'Period 3 Biology');
  await expect(page.getByText(PRACTICE_LINE)).toBeVisible();
  await expect(pairs(page)).not.toHaveCount(0);
});

const TOOLS = ['Timer', 'Pick a name', 'Groups', 'Seats'];
const openTool = (page: Page, tool: string) =>
  page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name: tool, exact: true }).click();
const tool = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const names = (page: Page) => tool(page, 'Groups').getByRole('group', { name: 'Who is here' }).locator('label');
const timeIsUp = (page: Page) => page.getByTestId('time-said');
const lockScreen = (page: Page) => page.getByRole('heading', { name: "Teacher's Helper is locked" });
const hook = (app: ElectronApplication, name: string) => app.evaluate((_, key) => (globalThis as any).__thTest[key], name);
/** Counts what she would hear, in place of the sound itself. */
const listen = (page: Page) =>
  page.evaluate(() => {
    (window as any).sounds = 0;
    (window as any).AudioContext = class {
      constructor() {
        (window as any).sounds++;
        throw new Error('No sound here');
      }
    };
  });
const soundsOf = (page: Page): Promise<number> => page.evaluate(() => (window as any).sounds);
/** Takes what `failWith` or a test puts in the place of a channel away again. */
const keepHandler = async (app: ElectronApplication, channel: string) => {
  const real = await app.evaluateHandle(({ ipcMain }, name) => (ipcMain as any)._invokeHandlers.get(name), channel);
  return () =>
    app.evaluate(({ ipcMain }, [handler, name]) => void (ipcMain as any)._invokeHandlers.set(name, handler), [real, channel] as const);
};
const visibleWindows = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => win.isVisible()).length);

const lockFromMenu = async (app: ElectronApplication, page: Page) => {
  await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []);
    menu.find(({ label }) => label === 'Lock')!.click();
  });
  await expect(lockScreen(page)).toBeVisible();
};
const unlockInPlace = async (page: Page) => {
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await button(page, 'Unlock').click();
  await expect(leaveButton(page)).toBeVisible();
};

/** Opens class view for a class, and returns its students as the private screens have them. */
async function enter(page: Page, className: string) {
  const { id } = (await invoke(page, 'classes:list')).find((each: any) => each.name === className);
  const { students } = await invoke(page, 'classes:get', { id });
  await button(page, 'Class view').click();
  await expect(chooser(page).or(leaveButton(page))).toBeVisible();
  if (await chooser(page).isVisible()) await chooser(page).getByRole('button', { name: className, exact: true }).click();
  await inClassView(page, className);
  return { id, students };
}

async function startPractice(ctx: { app: ElectronApplication; page: Page }, className: string) {
  await completeFirstRun(ctx, 'correct horse');
  await loadPractice(ctx.page);
  return enter(ctx.page, className);
}

/** All that is kept about the students of a class, but for the names that may be shown. */
async function secretsOf(page: Page, students: any[]): Promise<string[]> {
  const shown = shownNames(students);
  const secrets = new Set<string>();
  for (const { id, code, name } of students) {
    secrets.add(code);
    if (shown.get(id) !== name) secrets.add(name);
    secrets.add((await invoke(page, 'students:get', { id })).pronunciation);
    for (const entry of await invoke(page, 'students:timeline', { id })) {
      if (entry.kind === 'note') secrets.add(entry.note.text).add(entry.note.tag?.name);
      if (entry.kind === 'contact') secrets.add(entry.contact.topic).add(entry.contact.outcome);
      if (entry.kind === 'sample') secrets.add(entry.sample.title);
      if (entry.kind === 'score') {
        secrets.add(entry.title);
        if (entry.percent !== null) secrets.add(`${entry.percent}%`);
        for (const comment of entry.comments) secrets.add(comment.text);
      }
    }
  }
  return [...secrets].filter(Boolean);
}

/** All that the page says: in sight, to a screen reader, in a tooltip, in a field or in any other attribute. */
const allOf = async (app: ElectronApplication, page: Page) => {
  const inPage = await page.evaluate(() => {
    const elements = [...document.querySelectorAll('*')];
    return [
      document.title,
      document.body.innerText,
      document.body.textContent,
      ...elements.flatMap((each) => [...each.attributes].map(({ value }) => value)),
      ...elements.map((each) => (each instanceof HTMLInputElement ? each.value : '')),
    ].join('\n');
  });
  const title = await (await mainWindow(app)).evaluate((win) => win.getTitle());
  return [inPage, await page.locator('body').ariaSnapshot(), title].join('\n');
};

/** Keeps watch for the app's own screens, however short they are there. */
const watchForShell = (page: Page) =>
  page.evaluate(() => {
    const seen: string[] = ((window as any).seen = []);
    const look = (node: Node) => {
      if (node instanceof Element && (node.matches('.shell, .banners p') || node.querySelector('.shell, .banners p'))) {
        seen.push(node.textContent!);
      }
    };
    new MutationObserver((changes) => changes.forEach(({ addedNodes }) => addedNodes.forEach(look))).observe(document, {
      childList: true,
      subtree: true,
    });
  });
const shellSeen = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).seen);

test('the projector shows names and nothing else', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await setNow(app, '2027-01-08T07:00');
  await completeFirstRun(ctx, 'correct horse');
  await loadPractice(page);
  const { id } = (await invoke(page, 'classes:list')).find((each: any) => each.name === 'Period 3 Biology');
  const period3 = (await invoke(page, 'classes:get', { id })).students;
  const secrets = await secretsOf(page, period3);
  expect(secrets.length).toBeGreaterThan(period3.length * 4);
  const task = `Call home about ${period3[0].name}`;
  await invoke(page, 'tasks:add', { title: task, dueDate: '2027-01-08' });
  secrets.push(task);
  // The private screen does hold them, so that looking for them here means something.
  await page.evaluate((to) => void (location.hash = to), `/classes/students/${period3[0].id}`);
  await expect(page.getByText(period3[0].code).first()).toBeVisible();
  const check = async (where: string) => {
    const all = await allOf(app, page);
    expect(secrets.filter((secret) => all.includes(secret)), where).toEqual([]);
    expect(all.match(/\d%/), where).toBeNull();
    await expect(page.getByText(PRACTICE_LINE)).toHaveCount(1);
  };
  const box = await openCapture(app);
  expect(await visibleWindows(app)).toBe(2);

  await enter(page, 'Period 3 Biology');
  await expect.poll(() => visibleWindows(app)).toBe(1); // the box that was open went
  await setNow(app, '2027-01-08T07:30');
  await expect.poll(async () => (await hook(app, 'notifications')).length).toBe(1);
  expect((await hook(app, 'notifications'))[0].body).toBe("Something is due today. Open Teacher's Helper to see it.");
  await app.evaluate(() => (globalThis as any).__thTest.captureShortcut());
  await app.evaluate(({ app }) => void (app.emit('activate'), app.emit('second-instance')));
  expect(await visibleWindows(app)).toBe(1);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0);

  const shown = [...shownNames(period3).values()];
  for (const each of TOOLS) {
    await openTool(page, each);
    await expect(tool(page, each)).toBeVisible();
    await check(each);
    if (each === 'Pick a name') {
      await button(page, 'Pick').click();
      await expect.poll(async () => shown.includes(await tool(page, each).getByRole('status').innerText())).toBe(true);
    }
    if (each === 'Groups') {
      await expect(names(page)).toHaveText(shown.toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true })));
      await button(page, 'Make groups').click();
      await expect(page.getByRole('region', { name: /^Group \d$/ }).first()).toBeVisible();
    }
    if (each === 'Seats') {
      await expect(page.getByRole('cell').filter({ hasText: /./ })).toHaveCount(shown.length);
      await button(page, 'From the front').click();
    }
    await check(`${each}, used`);
  }
  await page.keyboard.press('Escape');
  await check('asking');
  await lockFromMenu(app, page);
  const locked = await allOf(app, page);
  expect([...secrets, ...shown].filter((secret) => locked.includes(secret))).toEqual([]);
  await unlockInPlace(page);
  await check('unlocked');
  expect(box.isClosed()).toBe(true); // made anew at the lock
});

test('an unlock or a loaded page goes straight to class view, and banners wait until it is left', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await startPractice(ctx, 'Period 2 Biology');
  await watchForShell(page);
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await page.evaluate(() => history.back());
  await page.evaluate(() => void (location.hash = '/classes'));
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('backup:error', { message: 'The backup did not work.' });
      win.webContents.send('save:error', { message: 'This is not saved yet.' });
    }
  });
  await page.waitForTimeout(300);
  await inClassView(page, 'Period 2 Biology');
  expect(await shellSeen(page)).toEqual([]);

  await leave(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page.getByText('The backup did not work.')).toBeVisible();
  await expect(page.getByText('This is not saved yet.')).toBeVisible();
  expect(await invoke(page, 'classView:current')).toBeNull();

  // Loaded again with Today in the address.
  await enter(page, 'Period 2 Biology');
  await page.evaluate(() => void (location.hash = '/today'));
  await page.addInitScript(() => {
    const seen: boolean[] = ((window as any).seen = []);
    new MutationObserver(() => document.querySelector('.shell') && seen.push(true)).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await inClassView(page, 'Period 2 Biology');
  expect(await shellSeen(page)).toEqual([]);

  // A class that is gone by the time of the unlock: nothing of it is there, and Today waits for her click.
  const { classId } = await invoke(page, 'classView:current');
  await invoke(page, 'classes:delete', { id: classId });
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await expect(page.getByRole('alert')).toContainText('That class is not there any more.');
  await app.evaluate(() => (globalThis as any).__thTest.captureShortcut());
  expect(await visibleWindows(app)).toBe(1);
  expect(await shellSeen(page)).toEqual([]);
  await leave(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  expect(await invoke(page, 'classView:current')).toBeNull();
  await openCapture(app);
  await expect.poll(() => visibleWindows(app)).toBe(2);
});

test('a running timer holds off the lock until it ends, and goes on through a lock', async ({ launchApp }) => {
  test.setTimeout(90_000);
  const ctx = await launchApp();
  const { app, page } = ctx;
  await page.clock.install();
  await startPractice(ctx, 'Period 1 Biology');
  const idle = (seconds: number) => app.evaluate((_, n) => (globalThis as any).__thTest.setIdleSeconds(n), seconds);
  const clock = page.getByRole('timer');
  const later = async (minutes: number) => {
    const now = await page.evaluate(() => Date.now());
    await setNow(app, new Date(now + minutes * 60_000).toISOString());
  };
  await listen(page);
  const sounds = () => soundsOf(page);

  await page.getByLabel('Minutes').fill('91');
  await button(page, 'Start').click();
  await expect(page.getByRole('alert')).toHaveText('Type a whole number of minutes, from 1 to 90.');
  await page.getByLabel('Minutes').fill('90');
  await page.keyboard.press('Enter');
  await expect(clock).toHaveText(/^(90:00|89:5\d)$/);
  await expect(button(page, 'Pause')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await idle(901);
  await page.waitForTimeout(1500);
  await expect(clock).toBeVisible();
  expect(await hook(app, 'powerBlocked')).toBe(true);

  // A pause lets go of both, and it then locks. The time that was left is there afterwards.
  await idle(0);
  await button(page, 'Pause').click();
  await expect.poll(() => hook(app, 'powerBlocked')).toBe(false);
  const left = await clock.innerText();
  await idle(901);
  await expect(lockScreen(page)).toBeVisible();
  await idle(0);
  await unlockInPlace(page);
  await expect(clock).toHaveText(left);
  await button(page, 'Stop').click();

  // The end comes from the main process, also while it is locked.
  await button(page, '5 minutes').click();
  await expect(clock).toHaveText(/^(5:00|4:5\d)$/);
  await idle(901);
  await page.waitForTimeout(800);
  await expect(lockScreen(page)).toHaveCount(0);
  await later(6);
  await expect(lockScreen(page)).toBeVisible();
  await expect.poll(() => hook(app, 'powerBlocked')).toBe(false);
  await setNow(app, null);
  await idle(0);
  await unlockInPlace(page);
  await expect(timeIsUp(page)).toHaveText('Time is up');
  expect(await sounds()).toBe(1);

  // One that is running goes on through a lock, and in the other tools.
  await button(page, '5 minutes').click();
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await openTool(page, 'Seats');
  await expect(page.getByText(/^(5:00|4:\d\d)$/)).toBeVisible();
  await expect(timeIsUp(page)).toBeEmpty();
  await page.clock.runFor(5 * 60_000);
  await expect(timeIsUp(page)).toHaveText('Time is up');
  expect(await sounds()).toBe(2);

  await openTool(page, 'Timer');
  await expect(page.locator('.class-view-up')).toHaveText('Time is up');
  await page.getByLabel('Play a sound at the end').uncheck();
  await button(page, '1 minute').click();
  await expect(timeIsUp(page)).toBeEmpty();
  await page.clock.runFor(61_000);
  await expect(timeIsUp(page)).toHaveText('Time is up');
  expect(await sounds()).toBe(2);

  // Leaving stops it.
  await button(page, '10 minutes').click();
  await expect.poll(() => hook(app, 'powerBlocked')).toBe(true);
  await leave(page);
  expect(await hook(app, 'powerBlocked')).toBe(false);
  await enter(page, 'Period 1 Biology');
  await expect(clock).toHaveText('0:00');
});

test('thirty picks are thirty students', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  const { students } = await startPractice(ctx, 'Period 1 Biology');
  await openTool(page, 'Pick a name');
  const name = tool(page, 'Pick a name').getByRole('status');
  const picked: string[] = [];
  for (let i = 0; i < 30; i++) {
    await button(page, 'Pick').click();
    await expect(name).not.toHaveText(picked.at(-1) ?? '');
    picked.push(await name.innerText());
  }
  expect(picked.toSorted()).toEqual([...shownNames(students).values()].sort());
});

test('groups keep the pairs apart, without those who are away', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  const { id, students } = await startPractice(ctx, 'Period 5 Biology');
  const shown = shownNames(students);
  const { keepApart: pairs } = await invoke(page, 'classView:getPrivate', { classId: id });
  expect(pairs.length).toBeGreaterThan(0);
  const away = students.find((each: any) => !pairs.flat().includes(each.id));
  const groups = page.getByRole('region', { name: /^Group \d+$/ });
  const made = async () =>
    (await groups.all()).reduce<Promise<string[][]>>(
      async (all, group) => [...(await all), await group.locator('li span:first-child').allInnerTexts()],
      Promise.resolve([]),
    );

  await openTool(page, 'Groups');
  const tickOf = () => names(page).filter({ hasText: new RegExp(`^${shown.get(away.id)}$`) }).getByRole('checkbox');
  await tickOf().uncheck();
  await expect(button(page, 'Who is here: 31 of 32')).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await button(page, 'Make groups').click();
    await expect(groups).toHaveCount(8);
    const all = await made();
    expect(all.flat()).toHaveLength(31);
    expect(all.flat()).not.toContain(shown.get(away.id));
    for (const [a, b] of pairs) {
      expect(all.filter((group) => group.includes(shown.get(a)!) && group.includes(shown.get(b)!))).toEqual([]);
    }
  }
  await expect(groups.first()).toContainText(/Materials|Recorder|Timekeeper|Reporter/);
  const last = await made();

  // Nothing tells which pair it was, and no groups are shown.
  await page.getByLabel('Number of groups').check();
  await page.getByLabel('How many').fill('1');
  await button(page, 'Make groups').click();
  await expect(tool(page, 'Groups').getByRole('status')).toHaveText('Try again with other sizes');
  await expect(groups).toHaveCount(0);

  // Who is away stays so in the other tools, and through a lock.
  await openTool(page, 'Pick a name');
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await openTool(page, 'Groups');
  expect(await made()).toEqual(last);
  await button(page, 'Who is here: 31 of 32').click();
  await expect(tickOf()).not.toBeChecked();
  // Escape closes the list, and does not ask as well.
  await page.keyboard.press('Escape');
  await expect(names(page)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await leave(page);

  await enter(page, 'Period 5 Biology');
  await openTool(page, 'Groups');
  await expect(page.getByText('From last time')).toBeVisible();
  expect(await made()).toEqual(last);
  await expect(button(page, 'Who is here: 32 of 32')).toBeVisible();
});

test('the seats are turned around for her at the front of the room', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const id = await makeClass(page, 'Period 1', ['Ana Ruiz', 'Bo Lind', 'Cy Zhou']);
  const [ana, bo] = (await invoke(page, 'classes:get', { id })).students;
  await invoke(page, 'classes:setGrid', { id, rows: 2, cols: 3 });
  await invoke(page, 'classes:setSeat', { id, studentId: ana.id, seat: { row: 0, col: 0 } });
  await invoke(page, 'classes:setSeat', { id, studentId: bo.id, seat: { row: 1, col: 1 } });
  await enter(page, 'Period 1');
  await expect(page.getByText(PRACTICE_LINE)).toHaveCount(0);
  await openTool(page, 'Seats');
  const cells = page.getByRole('cell');
  const front = page.getByText('Front of the room');
  const isAbove = async () => (await front.boundingBox())!.y < (await page.getByRole('cell').first().boundingBox())!.y;
  const first = (await invoke(page, 'classes:get', { id })).students.map((each: any) => each.name);
  expect(first).toContain('Ana Ruiz');
  const shown = shownNames([ana, bo]);
  const at = (...place: string[]) => place;
  await expect(cells).toHaveText(at(shown.get(ana.id)!, '', '', '', shown.get(bo.id)!, ''));
  expect(await isAbove()).toBe(true);
  await expect(button(page, 'From the back')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'From the front').click();
  await expect(cells).toHaveText(at('', shown.get(bo.id)!, '', '', '', shown.get(ana.id)!));
  expect(await isAbove()).toBe(false);
  await expect(page.getByRole('listitem')).toHaveCount(1); // without a seat
});

test('Escape asks first, and class view that cannot be left says so', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await startPractice(ctx, 'Period 1 Biology');
  const question = page.getByRole('alertdialog');
  await openTool(page, 'Seats');
  await page.keyboard.press('Escape');
  await expect(question).toContainText('Leave class view?');
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name: 'Seats' })).toBeFocused();
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: 'Stay' }).click();
  await expect(question).toHaveCount(0);

  const putBack = await keepHandler(app, 'classView:leave');
  await failWith(app, 'classView:leave', 'Something went wrong. Try again.');
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByRole('alert')).toHaveText('Class view could not be left. Something went wrong. Try again.');
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await putBack();
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
});

test('everything fits the projector: nothing is cut off and nothing scrolls', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await loadPractice(page);
  const pictures = process.env.TH_PICTURES;
  if (pictures) mkdirSync(pictures, { recursive: true });
  const look = async (name: string) => {
    const wrong = await page.evaluate(() => {
      const clipped = [...document.querySelectorAll<HTMLElement>('.class-view, .class-view *')]
        .filter((each) => !each.matches('.read-out, .read-out *, input'))
        .filter((each) => getComputedStyle(each).display !== 'inline' && each.clientWidth > 0)
        .filter((each) => each.scrollWidth > each.clientWidth + 1 || each.scrollHeight > each.clientHeight + 1)
        .map((each) => `${each.tagName}.${each.className} ${each.scrollWidth}>${each.clientWidth} ${each.scrollHeight}>${each.clientHeight}`);
      const fits = [...document.querySelectorAll<HTMLElement>('.class-view-fit')];
      return { clipped, small: fits.filter((each) => parseFloat(getComputedStyle(each).fontSize) < 18).length };
    });
    for (const colorScheme of pictures ? (['dark', 'light'] as const) : []) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: path.join(pictures!, `${name}-${colorScheme}.png`) });
    }
    expect(wrong, name).toEqual({ clipped: [], small: 0 });
  };
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const className of ['Period 5 Biology', 'Period 6 Biology']) {
    await enter(page, className);
    await look(`${className} timer`);
    await button(page, '5 minutes').click();
    await look(`${className} timer on`);
    await openTool(page, 'Pick a name');
    await button(page, 'Pick').click();
    await expect(tool(page, 'Pick a name').getByRole('status')).not.toBeEmpty();
    await look(`${className} pick`);
    await openTool(page, 'Groups');
    await look(`${className} here`);
    await button(page, 'Make groups').click();
    await expect(page.getByRole('region', { name: 'Group 8', exact: true })).toBeVisible();
    await look(`${className} groups`);
    await page.getByLabel('Number of groups').check();
    await page.getByLabel('How many').fill('3');
    await button(page, 'Make groups').click();
    await expect(page.getByRole('region', { name: /^Group \d$/ })).toHaveCount(3);
    await look(`${className} three groups`);
    await openTool(page, 'Seats');
    await look(`${className} seats`);
    await leave(page);
  }

  // A long name is made smaller, and not cut off.
  await makeClass(page, 'Long', ['Wolfeschlegelsteinhausenbergerdorff Keihanaikukauakahihuliheekahaunaele', 'Bo Lind']);
  await enter(page, 'Long');
  await openTool(page, 'Pick a name');
  for (let i = 0; i < 2; i++) {
    await button(page, 'Pick').click();
    await expect(tool(page, 'Pick a name').getByRole('status')).not.toBeEmpty();
    await look(`long ${i}`);
  }
});

test('class view that cannot be shown after an unlock never gives way to the app, and can be tried again', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await startPractice(ctx, 'Period 2 Biology');
  const now = await invoke(page, 'classes:list');
  const { id } = now.find((each: any) => each.name === 'Period 2 Biology');
  const shown = [...shownNames((await invoke(page, 'classes:get', { id })).students).values()];
  await button(page, '10 minutes').click();
  await openTool(page, 'Groups');
  await names(page).first().getByRole('checkbox').uncheck();
  await watchForShell(page);
  const putBack = await keepHandler(app, 'classView:enter');
  await failWith(app, 'classView:enter', 'Something went wrong. Try again.');
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  // A file or link that is let go here would open.
  const dropped = await page.evaluate(() =>
    ['dragover', 'drop'].map((type) => !window.dispatchEvent(new DragEvent(type, { cancelable: true, dataTransfer: new DataTransfer() }))),
  );
  expect(dropped).toEqual([true, true]);
  const all = await allOf(app, page);
  expect(shown.filter((name) => new RegExp(`\\b${name}`).test(all))).toEqual([]);
  await button(page, 'Try again').click();
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');

  // The visit and the timer are as they were.
  await putBack();
  await button(page, 'Try again').click();
  await expect(button(page, 'Who is here: 27 of 28')).toBeVisible();
  await expect(page.getByText(/^(10:00|9:\d\d)$/)).toBeVisible();

  // A refusal because of a lock that comes just then is no reason to end the visit either.
  await lockFromMenu(app, page);
  const back = await keepHandler(app, 'classView:enter');
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('classView:enter');
    ipcMain.handle('classView:enter', async ({ sender }) => {
      setTimeout(() => sender.send('vault:state', { state: 'locked', recoveryCodeBroken: false }), 50);
      return { ok: false, message: "Teacher's Helper is locked." };
    });
  });
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await button(page, 'Unlock').click();
  await page.waitForTimeout(300);
  await expect(lockScreen(page)).toBeVisible();
  await back();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse');
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('vault:state', { state: 'unlocked', recoveryCodeBroken: false });
  });
  await expect(button(page, 'Who is here: 27 of 28')).toBeVisible();
  await expect(page.getByText(/^(10:00|9:\d\d)$/)).toBeVisible();
  expect(await shellSeen(page)).toEqual([]);

  await failWith(app, 'classView:enter', 'Something went wrong. Try again.');
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await leave(page);
  await expect.poll(() => hook(app, 'powerBlocked')).toBe(false);
});

test('a tool that cannot be drawn leaves a way out, and is drawn again after a lock', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await makeClass(page, 'Period 1', ['Ana Ruiz']);
  const putBack = await keepHandler(app, 'classView:enter');
  const spoil = () =>
    app.evaluate(({ ipcMain }) => {
      const real = (ipcMain as any)._invokeHandlers.get('classView:enter');
      (ipcMain as any)._invokeHandlers.set('classView:enter', async (...args: unknown[]) => {
        const reply = await real(...args);
        return { ...reply, value: { ...reply.value, students: null } };
      });
    });
  await spoil();
  await enter(page, 'Period 1');
  await watchForShell(page);
  await openTool(page, 'Pick a name');
  await expect(page.getByRole('alert')).toHaveText('Class view could not be shown.');
  expect(await allOf(app, page)).not.toContain('Ana');
  await putBack();
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await expect(tool(page, 'Pick a name')).toBeVisible();
  expect(await shellSeen(page)).toEqual([]);

  await spoil();
  await lockFromMenu(app, page);
  await unlockInPlace(page);
  await expect(page.getByRole('alert')).toHaveText('Class view could not be shown.');
  await leave(page);
  expect(await invoke(page, 'classView:current')).toBeNull();
});

test('the main process tells a hidden window that time is up, and a refused pause or stop changes nothing', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await makeClass(page, 'Period 1', ['Ana Ruiz']);
  await enter(page, 'Period 1');
  await listen(page);
  await button(page, '1 minute').click();
  await expect(button(page, 'Pause')).toBeVisible();

  const putBack = await keepHandler(app, 'classView:timer');
  await failWith(app, 'classView:timer', 'Something went wrong. Try again.');
  for (const name of ['Pause', 'Stop']) {
    await button(page, name).click();
    await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
    await expect(page.getByRole('timer')).toHaveAttribute('data-at', 'running');
  }
  await putBack();

  // By its own count the page has most of the minute left, so only the main process can have said it.
  await (await mainWindow(app)).evaluate((win) => win.hide());
  await setNow(app, new Date(Date.now() + 61_000).toISOString());
  await expect(timeIsUp(page)).toHaveText('Time is up', { timeout: 3000 });
  expect(await soundsOf(page)).toBe(1);
  await page.waitForTimeout(700);
  expect(await soundsOf(page)).toBe(1);
});

test('what was not saved is still said after a lock in class view', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await loadPractice(page);
  const className = 'Period 1 Biology';
  const { id } = (await invoke(page, 'classes:list')).find((each: any) => each.name === className);
  const { students } = await invoke(page, 'classes:get', { id });
  // These two fail once she has gone to another screen.
  await app.evaluate(({ ipcMain }) => {
    for (const channel of ['scores:setLevel', 'samples:add']) {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return { ok: false, message: 'The disk is full.' };
      });
    }
  });
  await goTo(page, 'Classes');
  await page.evaluate((to) => void (location.hash = to), `/classes/students/${students[0].id}`);
  const picture = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 40;
      canvas.getContext('2d')!.fillRect(0, 0, 40, 40);
      return canvas.toDataURL('image/png').split(',')[1]!;
    }),
    'base64',
  );
  await page.getByLabel('Attach work sample').setInputFiles([{ name: 'leaf.png', mimeType: 'image/png', buffer: picture }]);
  await expect(page.getByText('Attaching')).toBeVisible();
  await goTo(page, 'Grading');
  await page.getByRole('listitem', { name: 'Gel electrophoresis lab report' }).getByRole('link', { name: /Period 1/ }).click();
  await expect(page.locator('.grade-score-row[aria-current]')).toBeFocused();
  await page.keyboard.press('3');
  await openSettings(page, className);
  await failWith(app, 'classView:setPrivate', 'Something went wrong. Try again.');
  await role(page, 1).fill('Equipment');
  await enter(page, className);
  const lost = [
    page.getByText('What you typed last was not saved.'),
    page.getByText('The change for a student was not saved. The disk is full.'),
    page.getByText('Look at which work samples are there, and attach the rest again.'),
  ];
  const banners = page.locator('.banners');
  const nothingSaid = async () => {
    await expect(page.getByText(/not saved|could not be attached|work sample/)).toHaveCount(0);
  };
  await page.waitForTimeout(2000); // until all three have failed
  await nothingSaid();
  // Twice, as the second time there is less left to go by.
  for (let i = 0; i < 2; i++) {
    await lockFromMenu(app, page);
    await nothingSaid();
    await unlockInPlace(page);
    await nothingSaid();
  }
  await leave(page);
  for (const line of lost) await expect(line).toBeVisible();
  const said = await banners.innerText();
  const shown = shownNames(students);
  for (const { id: studentId, name, code } of students) {
    for (const secret of [name, code, shown.get(studentId)!]) expect(said).not.toContain(secret);
  }
  expect(said).not.toContain('Open the page of that student');
  // Nobody is named, so nobody is said to be made up.
  expect(said).not.toContain('Practice class');
  // Seen by now, they go at the next lock as always.
  await lockFromMenu(app, page);
  await unlock(page, 'correct horse');
  await expect(banners).toBeEmpty();
});
