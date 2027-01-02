import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { UNDO_MS } from '../src/shared/people/undo';
import { completeFirstRun, expect, failWith, goTo, lastNotes, loadPractice, setNow, test, unlock } from './fixtures';

const HINT = 'Write what you saw. Leave out health, accommodations and discipline.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const noteField = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true });
const tag = (page: Page, name: string) => page.getByRole('group', { name: 'Tag' }).getByRole('button', { name });
const timeline = (page: Page) => page.getByRole('list', { name: 'Timeline' });
const entries = (page: Page) => timeline(page).locator(':scope > li');
const entry = (page: Page, text: string) => entries(page).filter({ hasText: text });
const undo = (page: Page) => button(page, 'Undo');
/** The Undo of one of the things just done. */
const undoOf = (page: Page, done: string) => page.locator('.people-undo').filter({ hasText: done }).getByRole('button');

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);

/** By way of Classes: a hash set while Today is shown makes the router warn. */
async function open(page: Page, id: string) {
  await goTo(page, 'Classes');
  await page.evaluate((to) => void (location.hash = to), `/classes/students/${id}`);
}

const setIdleSeconds = (app: ElectronApplication, seconds: number) =>
  app.evaluate((_, n) => (globalThis as any).__thTest.setIdleSeconds(n), seconds);

/**
 * Puts off for an hour the two timers that end the offer to undo, in the window and in the main process,
 * so that a slow machine does not lose the offer in the middle of a test.
 */
async function keepUndoOffered(app: ElectronApplication, page: Page) {
  const patch = (ms: number) => {
    const real = globalThis.setTimeout;
    globalThis.setTimeout = ((run: () => void, delay?: number, ...rest: []) =>
      real(run, delay === ms ? 3_600_000 : delay, ...rest)) as typeof setTimeout;
  };
  await page.evaluate(patch, UNDO_MS);
  await app.evaluate((_, ms) => {
    const real = globalThis.setTimeout;
    globalThis.setTimeout = ((run: () => void, delay?: number, ...rest: []) =>
      real(run, delay === ms ? 3_600_000 : delay, ...rest)) as typeof setTimeout;
  }, UNDO_MS);
}

/** A class of her own with two made-up students, and the page of the first. */
async function withStudent(page: Page) {
  const { id: classId } = await invoke(page, 'classes:create', {
    name: 'Period 1',
    students: [
      { name: 'Ana Ruiz', sortName: 'Ruiz, Ana' },
      { name: 'Bo Lind', sortName: 'Lind, Bo' },
    ],
    schoolOk: true,
  });
  const { students } = await invoke(page, 'classes:get', { id: classId });
  const idOf = (name: string): string => students.find((s: { name: string }) => s.name === name).id;
  await open(page, idOf('Ana Ruiz'));
  await expect(heading(page, 'Ana Ruiz')).toBeVisible();
  return { classId, ana: idOf('Ana Ruiz'), bo: idOf('Bo Lind') };
}

async function addNote(page: Page, text: string) {
  await button(page, 'Add note').click();
  await noteField(page).fill(text);
  await button(page, 'Save note').click();
  await expect(entry(page, text)).toBeVisible();
}

test('half a note and its tag are still there after the app has locked itself', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const { ana, bo } = await withStudent(page);

  await button(page, 'Add note').click();
  await expect(page.getByText(HINT)).toBeVisible();
  await expect(noteField(page)).toBeFocused();
  await page.keyboard.press('3');
  await expect(tag(page, 'Praise')).toHaveAttribute('aria-pressed', 'true');
  await expect(noteField(page)).toHaveValue('');
  await noteField(page).pressSequentially('Explained osmo');
  await expect
    .poll(() => invoke(page, 'notes:getDraft', { studentId: ana }).then((draft) => draft?.text))
    .toBe('Explained osmo');

  await setIdleSeconds(app, 901);
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible({ timeout: 5000 });
  await setIdleSeconds(app, 0);
  await unlock(page, 'correct horse');

  await open(page, bo);
  await expect(heading(page, 'Bo Lind')).toBeVisible();
  await expect(noteField(page)).toHaveCount(0);
  await open(page, ana);
  await expect(noteField(page)).toHaveValue('Explained osmo');
  await expect(tag(page, 'Praise')).toHaveAttribute('aria-pressed', 'true');

  // Saved at once, before the next draft save was due: nothing is left over.
  await noteField(page).pressSequentially('sis');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(entry(page, 'Explained osmosis')).toContainText('Praise');
  await expect(noteField(page)).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(await invoke(page, 'notes:getDraft', { studentId: ana })).toBeNull();
  await open(page, bo);
  await open(page, ana);
  await expect(heading(page, 'Ana Ruiz')).toBeVisible();
  await expect(noteField(page)).toHaveCount(0);
});

test('notes are added, undone, edited, deleted, filtered and kept in order', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await setNow(app, '2027-01-04T09:00');
  const { ana } = await withStudent(page);
  await expect(page.getByText('Nothing here yet.')).toBeVisible();

  await addNote(page, 'Set up the microscope alone');
  await undo(page).click();
  await expect(entries(page)).toHaveCount(0);
  await expect(noteField(page)).toHaveValue('Set up the microscope alone');
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();

  await addNote(page, 'Asked a sharp question');
  await setNow(app, '2027-01-06T09:00');
  await addNote(page, 'Labelled both axes');
  await expect(entries(page)).toHaveText([/Labelled both axes/, /Asked a sharp question/]);
  await expect(entries(page).first()).toContainText('Jan 6, 2027');

  // An edit is kept as it is typed, and has no second copy.
  await entry(page, 'Asked a sharp question').getByRole('button', { name: 'Edit' }).click();
  await expect(noteField(page)).toHaveValue('Asked a sharp question');
  await noteField(page).fill('Asked about diffusion');
  await tag(page, 'Participation').click();
  await expect.poll(async () => (await lastNotes(page, ana))[1]).toMatchObject({
    text: 'Asked about diffusion',
    tag: { name: 'Participation' },
  });
  await button(page, 'Done').click();
  await expect(entries(page)).toHaveText([/Labelled both axes/, /Participation.*Asked about diffusion/]);

  await entry(page, 'Asked about diffusion').getByRole('button', { name: 'Delete' }).click();
  await expect(entries(page)).toHaveCount(1);
  await expect(undoOf(page, 'Note deleted.')).toBeFocused();
  await undoOf(page, 'Note deleted.').click();
  await expect(entries(page)).toHaveText([/Labelled both axes/, /Participation.*Asked about diffusion/]);

  // Undo goes away after five seconds.
  await entry(page, 'Labelled both axes').getByRole('button', { name: 'Delete' }).click();
  await expect(undoOf(page, 'Note deleted.')).toBeVisible();
  await expect(undo(page)).toHaveCount(0, { timeout: 7000 });
  await expect(entries(page)).toHaveCount(1);

  await page.getByRole('checkbox', { name: 'Notes' }).uncheck();
  await expect(entries(page)).toHaveCount(0);
  await expect(page.getByText('Nothing to show with these boxes.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Notes' }).check();
  await expect(entries(page)).toHaveCount(1);

  await button(page, 'Add note').click();
  await noteField(page).fill('Not to keep');
  await page.keyboard.press('Escape');
  await button(page, 'Discard').click();
  await expect(noteField(page)).toHaveCount(0);
  expect(await invoke(page, 'notes:getDraft', { studentId: ana })).toBeNull();

  await failWith(app, 'notes:undoDelete', 'It is too late to undo. The note stays deleted.');
  await entry(page, 'Asked about diffusion').getByRole('button', { name: 'Delete' }).click();
  await undoOf(page, 'Note deleted.').click();
  await expect(page.getByRole('alert')).toHaveText('It is too late to undo. The note stays deleted.');
});

test('a family contact is kept as it is typed, and made only when it is saved', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await setNow(app, '2027-01-08T15:00');
  const { ana } = await withStudent(page);
  const draft = () => invoke(page, 'people:getDraft', { form: 'contact', studentId: ana });

  await button(page, 'Add family contact').click();
  await expect(page.getByText('Leave out health, accommodations and discipline.')).toBeVisible();
  await button(page, 'Save contact').click();
  await expect(page.getByRole('alert')).toHaveText('Say what it was about.');
  await page.getByLabel('How').selectOption('phone');
  await page.getByLabel('Outcome').fill('Will bring them Monday');
  await page.getByLabel('Day', { exact: true }).fill('2027-01-07');
  await expect(page.getByLabel('Outcome')).toHaveAttribute('maxlength', '5000');

  // No topic yet, and the app locks.
  await button(page, 'Lock').click();
  await unlock(page, 'correct horse');
  await open(page, ana);
  await expect(page.getByLabel('How')).toHaveValue('phone');
  await expect(page.getByLabel('Outcome')).toHaveValue('Will bring them Monday');
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue('2027-01-07');
  await expect(entries(page)).toHaveCount(0);

  await page.getByLabel('What it was about').fill('Missing goggles');
  await expect.poll(draft).toMatchObject({ topic: 'Missing goggles' });
  await expect(entries(page)).toHaveCount(0);
  await button(page, 'Save contact').click();
  await expect(entry(page, 'Missing goggles')).toContainText('Phone');
  await expect(entry(page, 'Missing goggles')).toContainText('Jan 7, 2027');
  expect(await draft()).toBeNull();
  await undoOf(page, 'Contact added.').click();
  await expect(entries(page)).toHaveCount(0);

  await button(page, 'Add family contact').click();
  await page.getByLabel('What it was about').fill('Homework');
  await button(page, 'Save contact').click();
  await entry(page, 'Homework').getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Day', { exact: true }).fill('2027-01-05');
  await button(page, 'Done').click();
  await expect(entry(page, 'Homework')).toContainText('Jan 5, 2027');
  await entry(page, 'Homework').getByRole('button', { name: 'Delete' }).click();
  await expect(entries(page)).toHaveCount(0);
  await undoOf(page, 'Contact deleted.').click();
  await expect(entry(page, 'Homework')).toBeVisible();

  await button(page, 'Add family contact').click();
  await page.getByLabel('What it was about').fill('Started by mistake');
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await expect(page.getByLabel('What it was about')).toHaveCount(0);
  expect(await draft()).toBeNull();
  await expect(entries(page)).toHaveCount(1);

  // A discard that fails says so, and the form stays.
  await button(page, 'Add family contact').click();
  await page.getByLabel('What it was about').fill('Lab fee');
  const asked = await failCounting(app, 'people:setDraft');
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  expect(await asked()).toBe(1);
  await page.getByLabel('What it was about').fill('Lab fee due');
  await expect.poll(asked).toBe(2);
});

test('the page edits the student, adds a task, links the sheet and deletes', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana, classId } = await withStudent(page);
  await expect(page.getByText('Practice class: these students are made up.')).toHaveCount(0);

  await button(page, 'Edit details').click();
  await page.getByLabel('Name', { exact: true }).fill('Ana Ruiz Vale');
  await expect(page.getByLabel('Sorted by (last name first)')).toHaveValue('Vale, Ana Ruiz');
  await page.getByLabel('Preferred name').fill('Annie');
  await page.getByLabel('Pronunciation').fill('AH-nah');
  await button(page, 'Done').click();
  await expect(heading(page, 'Ana Ruiz Vale')).toBeVisible();
  await expect(page.getByText('Goes by Annie')).toBeVisible();
  await expect(page.getByText('Said: AH-nah')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Period 1', exact: true })).toHaveAttribute('href', `#/classes/${classId}`);
  await expect(page.getByRole('link', { name: 'Conference sheet' })).toHaveAttribute(
    'href',
    `#/classes/students/${ana}/conference`,
  );

  await button(page, 'Add a task').click();
  await page.getByLabel('Task', { exact: true }).fill('Return the field notebook');
  await button(page, 'Add task').click();
  await expect(page.getByText('Task added. You find it on Today.')).toBeVisible();
  expect(await invoke(page, 'tasks:list')).toMatchObject([
    { title: 'Return the field notebook', link: { kind: 'student', id: ana } },
  ]);

  await button(page, 'Delete student').click();
  await expect(page.getByRole('alertdialog')).toContainText(
    'Delete Ana Ruiz Vale? Their notes, scores, family contacts, work samples and the tasks about them are deleted too.',
  );
  await expect(page.getByRole('alertdialog')).toContainText('Backups made before now still hold them.');
  await button(page, 'Keep student').click();
  await button(page, 'Delete student').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete student' }).click();
  await expect(heading(page, 'Period 1')).toBeVisible();
  expect(await invoke(page, 'students:list')).toMatchObject([{ name: 'Bo Lind' }]);
  expect(await invoke(page, 'tasks:list')).toEqual([]);
});

test('a practice student is marked, and a score shows on the timeline', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await loadPractice(page);
  const students = await invoke(page, 'students:list');
  await open(page, students.find((s: { name: string }) => s.name === 'Jordan Kim').id);
  await expect(page.getByText('Practice class: these students are made up.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Notes' }).uncheck();
  await page.getByRole('checkbox', { name: 'Family contacts' }).uncheck();
  await page.getByRole('checkbox', { name: 'Work samples' }).uncheck();
  await expect(entries(page).filter({ hasText: 'Score' }).first()).toBeVisible();
  await expect(entries(page).filter({ hasText: /\d%/ }).first()).toBeVisible();
});

test('tags are added, renamed and deleted in Settings', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  await button(page, 'Add note').click();
  await noteField(page).fill('Helped a partner');
  await tag(page, 'Praise').click();
  await button(page, 'Save note').click();
  await expect(entry(page, 'Helped a partner')).toContainText('Praise');

  await goTo(page, 'Settings');
  const tags = page.getByRole('list', { name: 'Tags' }).getByRole('listitem');
  await expect(tags).toHaveCount(4);
  await page.getByLabel('New tag').fill('contact');
  await button(page, 'Add tag').click();
  await expect(page.getByRole('alert')).toHaveText('A tag cannot be called “contact”. Type another name.');
  await page.getByLabel('New tag').fill('Curiosity');
  await page.getByLabel('Tone').selectOption({ label: 'Good news' });
  await button(page, 'Add tag').click();
  await expect(tags).toHaveCount(5);
  await expect(page.getByLabel('New tag')).toHaveValue('');
  await expect(tags.last()).toContainText('Good news');

  await button(page, 'Change Curiosity').click();
  await page.getByLabel('Name of the tag').fill('Questions');
  await tags.last().getByLabel('Tone').selectOption({ label: 'A worry' });
  await button(page, 'Done').click();
  await expect(tags.last()).toContainText('Questions');
  await expect(tags.last()).toContainText('A worry');

  await button(page, 'Delete Praise').click();
  await expect(page.getByRole('alertdialog')).toContainText('Its notes stay, without a tag.');
  await button(page, 'Delete tag').click();
  await expect(tags).toHaveCount(4);
  expect(await lastNotes(page, ana)).toMatchObject([{ text: 'Helped a partner', tag: null }]);
});

test('a task about a student leads to their page from Today', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  await invoke(page, 'tasks:add', { title: 'Return the notebook', link: { kind: 'student', id: ana } });
  await goTo(page, 'Today');
  await page.getByRole('link', { name: 'Ana Ruiz', exact: true }).click();
  await expect(heading(page, 'Ana Ruiz')).toBeVisible();
});

/** Makes a channel fail, and counts how often it is asked from then on. */
async function failCounting(app: ElectronApplication, channel: string): Promise<() => Promise<number>> {
  await app.evaluate(({ ipcMain }, name) => {
    const asked = ((globalThis as any).asked ??= {});
    asked[name] = 0;
    ipcMain.removeHandler(name);
    ipcMain.handle(name, () => {
      asked[name]++;
      return { ok: false, message: 'Something went wrong. Try again.' };
    });
  }, channel);
  return () => app.evaluate((_, name) => (globalThis as any).asked[name] as number, channel);
}

const lockWhenIdle = async (ctx: { app: ElectronApplication; page: Page }) => {
  await setIdleSeconds(ctx.app, 901);
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible({ timeout: 5000 });
  await setIdleSeconds(ctx.app, 0);
  await unlock(ctx.page, 'correct horse');
};

test('an edit of a note survives a lock, and Cancel brings back what it said', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  await addNote(page, 'Asked a sharp question');
  const said = async () => (await lastNotes(page, ana))[0]!.text;
  const edit = () => entries(page).first().getByRole('button', { name: 'Edit' }).click();

  await edit();
  await expect(noteField(page)).toHaveAttribute('maxlength', '5000');
  await noteField(page).fill('Asked about diffusion');
  await expect.poll(said).toBe('Asked about diffusion');
  await lockWhenIdle(ctx);
  await open(page, ana);
  await expect(entries(page)).toHaveText([/Asked about diffusion/]);

  // Clearing the field and pausing saves what is left on the way.
  await edit();
  await noteField(page).fill('Ask');
  await expect.poll(said).toBe('Ask');
  await noteField(page).fill('');
  await button(page, 'Cancel').click();
  await expect(page.getByRole('alertdialog')).toContainText('Discard your changes?');
  await button(page, 'Discard changes').click();
  await expect(entries(page)).toHaveText([/Asked about diffusion/]);
  await page.waitForTimeout(1000);
  expect(await said()).toBe('Asked about diffusion');

  // One press of Escape throws nothing away.
  await edit();
  await noteField(page).fill('Something else');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Keep typing')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(noteField(page)).toHaveValue('Something else');
  await page.keyboard.press('Escape');
  await button(page, 'Discard changes').click();
  await expect(entries(page)).toHaveText([/Asked about diffusion/]);
  expect(await said()).toBe('Asked about diffusion');

  // With nothing changed there is nothing to ask.
  await edit();
  await page.keyboard.press('Escape');
  await expect(noteField(page)).toHaveCount(0);
});

test('what Done refused is not said about other words, and Keep typing returns to the field', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  await withStudent(page);
  await addNote(page, 'Asked a sharp question');
  await entries(page).first().getByRole('button', { name: 'Edit' }).click();

  const refused = page.getByText('Type the note first.');
  await noteField(page).fill('');
  await button(page, 'Done').click();
  await expect(refused).toBeVisible();
  await noteField(page).fill('Asked a better one');
  await expect(refused).toHaveCount(0);

  for (const leave of [() => page.keyboard.press('Escape'), () => button(page, 'Cancel').click()]) {
    await noteField(page).focus();
    await leave();
    await button(page, 'Keep typing').click();
    await expect(noteField(page)).toBeFocused();
  }
});

test('two things undone in turn can both be taken back, and a digit chooses from a tag button', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await keepUndoOffered(app, page);
  await withStudent(page);
  await addNote(page, 'First note');
  await addNote(page, 'Second note');
  for (const text of ['First note', 'Second note']) {
    await entry(page, text).getByRole('button', { name: 'Delete' }).click();
    await expect(entry(page, text)).toHaveCount(0);
  }
  const deleted = page.locator('.people-undo').filter({ hasText: 'Note deleted.' }).getByRole('button');
  await expect(deleted).toHaveCount(2);
  await deleted.first().click();
  await expect(entries(page)).toHaveCount(1);
  await deleted.click();
  await expect(entries(page)).toHaveCount(2);

  await button(page, 'Add note').click();
  await tag(page, 'Praise').focus();
  await page.keyboard.press('2');
  await expect(tag(page, 'Participation')).toHaveAttribute('aria-pressed', 'true');
});

test('details and tag names are saved as typed, and an empty name is not', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  const student = () => invoke(page, 'students:get', { id: ana });

  await button(page, 'Edit details').click();
  await page.getByLabel('Name', { exact: true }).fill('Ana Vale');
  await expect.poll(student).toMatchObject({ name: 'Ana Vale', sortName: 'Vale, Ana' });
  await page.getByLabel('Name', { exact: true }).fill('');
  await expect(page.getByText('Type a name. An empty name is not saved.')).toBeVisible();
  await page.getByLabel('Preferred name').fill('Annie');
  await expect.poll(student).toMatchObject({ name: 'Ana Ruiz', preferredName: 'Annie' });
  await page.getByLabel('Name', { exact: true }).fill('Ana Bell');
  await expect.poll(student).toMatchObject({ name: 'Ana Bell' });
  await lockWhenIdle(ctx);
  await open(page, ana);
  await expect(heading(page, 'Ana Bell')).toBeVisible();

  await goTo(page, 'Settings');
  const names = async () => (await invoke(page, 'tags:list')).map((t: { name: string }) => t.name);
  await button(page, 'Change Praise').click();
  await page.getByLabel('Name of the tag').fill('');
  await expect(page.getByText('Type a name. An empty name is not saved.')).toBeVisible();
  await page.getByLabel('Name of the tag').fill('Kudos');
  await expect.poll(names).toContain('Kudos');
  await page.getByLabel('Name of the tag').fill('Concern');
  await button(page, 'Done').click();
  await expect(page.getByRole('alert')).toHaveText('You already have a tag with that name. Type another name.');
});

test('a new task and a new tag are still there after a lock', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  const lock = async () => {
    await button(page, 'Lock').click();
    // Settings has a passcode field of its own, so the lock screen is waited for.
    await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
    await unlock(page, 'correct horse');
  };
  const taskField = page.getByLabel('Task', { exact: true });

  await button(page, 'Add a task').click();
  await taskField.fill('Return the');
  await page.getByLabel('Due date').fill('2027-02-01');
  await goTo(page, 'Settings');
  await page.getByLabel('New tag').fill('Curio');
  await page.getByLabel('Tone').selectOption({ label: 'Good news' });
  await lock();

  await goTo(page, 'Settings');
  await expect(page.getByLabel('New tag')).toHaveValue('Curio');
  await expect(page.getByLabel('Tone')).toHaveValue('positive');
  await button(page, 'Add tag').click();
  await expect(page.getByLabel('New tag')).toHaveValue('');
  await open(page, ana);
  await expect(taskField).toHaveValue('Return the');
  await expect(page.getByLabel('Due date')).toHaveValue('2027-02-01');
  await button(page, 'Add task').click();
  await expect(page.getByText('Task added. You find it on Today.')).toBeVisible();
  await lock();
  await open(page, ana);
  await expect(heading(page, 'Ana Ruiz')).toBeVisible();
  await expect(taskField).toHaveCount(0);

  await button(page, 'Add a task').click();
  await expect(taskField).toHaveValue('');
  await taskField.fill('Not this one');
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  expect(await invoke(page, 'people:getDraft', { form: 'task', studentId: ana })).toBeNull();
  await goTo(page, 'Settings');
  await expect(page.getByLabel('New tag')).toHaveValue('');
});

const discardChanges = async (page: Page) => {
  await button(page, 'Cancel').click();
  await button(page, 'Discard changes').click();
};

test('Cancel puts back the details and the tag as they were', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  const student = () => invoke(page, 'students:get', { id: ana });
  const name = page.getByLabel('Name', { exact: true });
  const sorted = page.getByLabel('Sorted by (last name first)');

  await button(page, 'Edit details').click();
  await name.fill('Ana Va');
  await page.getByLabel('Pronunciation').fill('AH-nah');
  await expect.poll(student).toMatchObject({ name: 'Ana Va', pronunciation: 'AH-nah' });
  await discardChanges(page);
  await expect(name).toHaveCount(0);
  expect(await student()).toMatchObject({ name: 'Ana Ruiz', sortName: 'Ruiz, Ana', pronunciation: '' });

  await button(page, 'Edit details').click();
  await button(page, 'Cancel').click();
  await expect(name).toHaveCount(0);

  // A sort name typed while the name is empty is hers.
  await button(page, 'Edit details').click();
  await name.fill('');
  await sorted.fill('Zed, Ana');
  await expect.poll(student).toMatchObject({ name: 'Ana Ruiz', sortName: 'Zed, Ana' });
  await button(page, 'Done').click();
  await expect(name).toHaveCount(0);
  expect(await student()).toMatchObject({ name: 'Ana Ruiz', sortName: 'Zed, Ana' });

  await goTo(page, 'Settings');
  const tags = async () => (await invoke(page, 'tags:list')).map((t: any) => `${t.name} ${t.tone}`);
  await button(page, 'Change Praise').click();
  await page.getByLabel('Name of the tag').fill('Prai');
  await expect.poll(tags).toContain('Prai positive');
  await page.getByLabel('Name of the tag').fill('Concern');
  await page.getByRole('list', { name: 'Tags' }).getByLabel('Tone').selectOption({ label: 'Neutral' });
  await page.keyboard.press('Escape');
  await button(page, 'Discard changes').click();
  await expect(page.getByLabel('Name of the tag')).toHaveCount(0);
  expect(await tags()).toContain('Praise positive');
});

/** Answers as before, but late, as a busy main process would. Only for a draft that is being dropped. */
const dropSlowly = (app: ElectronApplication) =>
  app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('people:setDraft');
    ipcMain.removeHandler('people:setDraft');
    ipcMain.handle('people:setDraft', async (event, payload: any) => {
      const reply = await real(event, payload);
      if (payload.fields === null) await new Promise((done) => setTimeout(done, 1500));
      return reply;
    });
  });

test('what is typed while a draft is being dropped does not bring it back', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const { ana } = await withStudent(page);
  await dropSlowly(app);
  const draft = (form: string, studentId: string | null) => invoke(page, 'people:getDraft', { form, studentId });

  /** Saves or cancels the form, and types while the draft is on its way out. */
  const typeWhileClosing = async (close: string, field: Locator, form: string, studentId: string | null) => {
    await field.fill('Half');
    await button(page, close).click();
    if (close === 'Cancel') await button(page, 'Discard').click();
    await expect.poll(() => draft(form, studentId)).toBeNull();
    await field.press('End');
    await field.pressSequentially('x');
    await page.waitForTimeout(2000);
    expect(await draft(form, studentId)).toBeNull();
  };

  await button(page, 'Add a task').click();
  await typeWhileClosing('Add task', page.getByLabel('Task', { exact: true }), 'task', ana);
  await button(page, 'Add a task').click();
  await typeWhileClosing('Cancel', page.getByLabel('Task', { exact: true }), 'task', ana);
  await button(page, 'Add family contact').click();
  await typeWhileClosing('Save contact', page.getByLabel('What it was about'), 'contact', ana);
  await goTo(page, 'Settings');
  await typeWhileClosing('Add tag', page.getByLabel('New tag'), 'tag', null);
});

const found = (page: Page) => page.getByRole('list', { name: 'Found notes' }).getByRole('listitem');
const words = (page: Page) => page.getByLabel('Words in the note or name');

test('notes are found by words, tag, class and day, and lead to their student', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await setNow(app, '2026-09-30T09:00');
  const { ana, bo, classId } = await withStudent(page);
  const tags = await invoke(page, 'tags:list');
  const lab = tags.find((t: { name: string }) => t.name === 'Lab skills').id;
  const add = (studentId: string, text: string, tagId: string | null) =>
    invoke(page, 'notes:add', { studentId, text, tagId, source: 'page' });
  await add(ana, 'Safety talk before the lab', lab);
  await setNow(app, '2026-10-02T09:00');
  await add(ana, 'Checked safety goggles for the table', lab);
  await add(bo, 'Asked about diffusion', null);
  await invoke(page, 'classes:removeStudent', { id: classId, studentId: bo });
  await invoke(page, 'classes:create', { name: 'Period 2', students: [], schoolOk: true });

  await goTo(page, 'Today');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('find notes');
  await page.getByRole('option', { name: 'Find notes', exact: true }).click();
  await expect(heading(page, 'Find notes')).toBeVisible();
  await expect(found(page)).toHaveCount(3);
  await expect(words(page)).toBeFocused();

  await words(page).pressSequentially('SAFETY');
  await expect(found(page)).toHaveCount(2);
  await page.getByLabel('Tag').selectOption({ label: 'Lab skills' });
  await page.getByLabel('From').fill('2026-10-01');
  await expect(found(page)).toHaveText([/Ana Ruiz.*Oct 2, 2026.*Lab skills.*Checked safety goggles/]);
  await page.getByLabel('To', { exact: true }).fill('2026-10-01');
  await expect(found(page)).toHaveCount(0);
  await expect(page.getByText('No notes found.')).toBeVisible();

  const backwards = page.getByText('“To” is before “From”, so no day can match. Change one of them.');
  await expect(backwards).toHaveCount(0);
  await page.getByLabel('To', { exact: true }).fill('2026-09-01');
  await expect(backwards).toBeVisible();
  await expect(page.getByText('No notes found.')).toHaveCount(0);

  // From a class page that class is chosen, with those who left it.
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Period 2', exact: true }).click();
  await page.getByRole('link', { name: 'Find notes', exact: true }).click();
  await expect(page.getByLabel('Class', { exact: true }).locator('option:checked')).toHaveText('Period 2');
  await expect(page.getByText('No notes found.')).toBeVisible();
  await page.getByLabel('Class', { exact: true }).selectOption({ label: 'Period 1' });
  await expect(found(page)).toHaveCount(3);

  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Find notes', exact: true }).click();
  await words(page).fill('diffusion');
  await found(page).getByRole('link', { name: 'Bo Lind', exact: true }).click();
  await expect(heading(page, 'Bo Lind')).toBeVisible();
});

test('the found notes follow typing, and a late answer changes nothing', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const { ana } = await withStudent(page);
  await page.evaluate(async (studentId) => {
    for (let i = 0; i < 201; i++) {
      await (window as any).th.invoke('notes:add', { studentId, tagId: null, text: `Note ${i}`, source: 'page' });
    }
  }, ana);
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Find notes', exact: true }).click();
  const newest = page.getByText('Showing the newest 200. Narrow it down to see others.');
  await expect(found(page)).toHaveCount(200);
  await expect(newest).toBeVisible();

  // One search is slow.
  await app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('notes:search');
    ipcMain.removeHandler('notes:search');
    ipcMain.handle('notes:search', async (event, req) => {
      if (req.text !== 'zzz') return real(event, req);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const reply = await real(event, req);
      (globalThis as any).slowAnswered = true;
      return reply;
    });
  });
  await words(page).fill('zzz');
  // What was found stays until the new answer is there.
  await page.waitForTimeout(200);
  expect(await found(page).count()).toBe(200);
  await words(page).fill('note 200');
  await expect(found(page)).toHaveCount(1);
  await expect(newest).toHaveCount(0);
  await expect.poll(() => app.evaluate(() => (globalThis as any).slowAnswered)).toBe(true);
  await page.waitForTimeout(200);
  expect(await found(page).count()).toBe(1);

  // What an earlier search found does not stay under the error of a later one.
  await failWith(app, 'notes:search', 'Something went wrong. Try again.');
  await words(page).fill('note 1');
  await expect(page.getByText('Something went wrong. Try again.')).toBeVisible();
  await expect(found(page)).toHaveCount(0);
});

test('a note form stays when its student drops off the list of those without a note', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { bo } = await withStudent(page);
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Period 1', exact: true }).click();
  await button(page, "Who haven't I noticed?").click();
  const listed = page.getByRole('list', { name: "Who haven't I noticed?" }).getByRole('listitem');

  await button(page, 'Add note for Bo Lind').click();
  await noteField(page).fill('Half a thought');
  // As quick capture would, while the form is open.
  await invoke(page, 'notes:add', { studentId: bo, tagId: null, text: 'Seen', source: 'capture' });
  await expect(listed.filter({ hasText: 'Bo Lind' })).toHaveCount(1);
  await page.waitForTimeout(300);
  await expect(noteField(page)).toHaveValue('Half a thought');
  await expect(listed).toHaveText([/Bo Lind/, /Ana Ruiz/]);

  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await expect(listed).toHaveText([/Ana Ruiz/]);
  await expect(button(page, "Who haven't I noticed?")).toBeFocused();
});

test('who has had no note is listed on the class page, and noted there', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await setNow(app, '2027-01-07T09:00');
  const { ana, bo } = await withStudent(page);
  await invoke(page, 'notes:add', { studentId: ana, tagId: null, text: 'Seen', source: 'page' });
  await setNow(app, '2027-01-29T09:00');
  const openClass = async () => {
    await goTo(page, 'Classes');
    await page.getByRole('link', { name: 'Period 1', exact: true }).click();
    await button(page, "Who haven't I noticed?").click();
  };
  const listed = page.getByRole('list', { name: "Who haven't I noticed?" }).getByRole('listitem');
  const days = page.getByLabel('Days without a note');

  await openClass();
  await expect(days).toHaveValue('21');
  await expect(listed).toHaveText([/Bo Lind.*No note yet/, /Ana Ruiz.*Last note Jan 7, 2027/]);
  await days.selectOption('22');
  await expect(listed).toHaveText([/Bo Lind/]);

  await button(page, 'Add note for Bo Lind').click();
  await expect(noteField(page)).toBeFocused();
  await noteField(page).fill('Helped set up');
  await button(page, 'Save note').click();
  await expect(listed).toHaveCount(0);
  await expect(page.getByText('Everyone has a note from the last 22 days.')).toBeVisible();
  // The button that had the focus is gone with its row.
  await expect(button(page, "Who haven't I noticed?")).toBeFocused();
  expect(await lastNotes(page, bo)).toMatchObject([{ text: 'Helped set up', source: 'page' }]);
  // Undo brings back the row, with the words in its form.
  await undoOf(page, 'Note saved.').click();
  await expect(listed).toHaveText([/Bo Lind/]);
  await expect(noteField(page)).toHaveValue('Helped set up');
  await expect(noteField(page)).toBeFocused();
  await button(page, 'Save note').click();
  await expect(listed).toHaveCount(0);

  await button(page, 'Lock').click();
  await unlock(page, 'correct horse');
  await openClass();
  await expect(days).toHaveValue('22');
  await days.selectOption('1');
  await expect(listed).toHaveText([/Ana Ruiz/]);
  await button(page, 'Add note for Ana Ruiz').click();
  // The form waits for what was kept, and Escape is its own.
  await expect(noteField(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(noteField(page)).toHaveCount(0);
  await expect(button(page, 'Add note for Ana Ruiz')).toBeFocused();
});

test('Keep typing on the scoring screen returns to the note, so that the next words score nothing', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse', { practice: true });
  const { page } = ctx;
  await goTo(page, 'Grading');
  const lab = 'Gel electrophoresis lab report';
  await page.getByRole('listitem', { name: lab }).getByRole('link', { name: /Period 1/ }).click();
  await expect(heading(page, lab)).toBeVisible();
  /** The first student's sheet, as it is kept. */
  const sheet = async () => {
    const assignment = (await invoke(page, 'assignments:list')).find((a: any) => a.title === lab);
    const scores = await invoke(page, 'scores:get', { assignmentId: assignment.id, classId: assignment.classes[0].id });
    return scores.entries[0];
  };
  const untouched = await sheet();
  await page.keyboard.press('3');
  await expect.poll(sheet).not.toEqual(untouched);
  const scored = await sheet();

  await page.keyboard.press('n');
  await expect(noteField(page)).toBeFocused();
  await page.keyboard.type('Measured');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Keep typing')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type(' and 2 more');
  await expect(noteField(page)).toHaveValue('Measured and 2 more');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(noteField(page)).toHaveCount(0);
  expect((await lastNotes(page, scored.student.id)).map((note) => note.text)).toContain('Measured and 2 more');
  expect(await sheet()).toEqual(scored);
});

test('Keep typing returns to the field of a new contact and of a task, which asks before it is dropped', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  const forms = [
    { open: 'Add family contact', field: page.getByLabel('Outcome'), form: 'contact' },
    { open: 'Add a task', field: page.getByLabel('Task', { exact: true }), form: 'task' },
  ];
  for (const { open: name, field, form } of forms) {
    await button(page, name).click();
    await field.fill('Call');
    for (const leave of [() => page.keyboard.press('Escape'), () => button(page, 'Cancel').click()]) {
      await field.focus();
      await leave();
      await expect(page.getByRole('alertdialog')).toContainText('What you typed is lost.');
      await button(page, 'Keep typing').click();
      await expect(field).toBeFocused();
    }
    await button(page, 'Cancel').click();
    await button(page, 'Discard').click();
    await expect(field).toHaveCount(0);
    expect(await invoke(page, 'people:getDraft', { form, studentId: ana })).toBeNull();
  }
  // With nothing typed there is nothing to ask.
  await button(page, 'Add a task').click();
  await expect(page.getByLabel('Task', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Task', { exact: true })).toHaveCount(0);
});

test('an edit of a contact has Cancel, and holds back only an empty topic', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const { ana } = await withStudent(page);
  await invoke(page, 'contacts:save', {
    id: null, studentId: ana, method: 'phone', topic: 'Goggles', outcome: '', day: '2027-01-05',
  });
  const kept = async () =>
    (await invoke(page, 'students:timeline', { id: ana })).find((e: any) => e.kind === 'contact').contact;
  const topic = page.getByLabel('What it was about');
  const outcome = page.getByLabel('Outcome');
  const said = page.getByText('Say what it was about. An empty topic is not saved.');
  const edit = () => entry(page, 'Goggles').getByRole('button', { name: 'Edit' }).click();

  await edit();
  await topic.fill('');
  await expect(said).toBeVisible();
  await outcome.fill('Will bring them');
  await expect.poll(kept).toMatchObject({ topic: 'Goggles', outcome: 'Will bring them' });
  await lockWhenIdle(ctx);
  await open(page, ana);
  await expect(entry(page, 'Goggles')).toContainText('Outcome: Will bring them');

  await edit();
  await outcome.fill('Something else');
  await page.getByLabel('How').selectOption('email');
  await expect.poll(kept).toMatchObject({ method: 'email', outcome: 'Something else' });
  await discardChanges(page);
  await expect(topic).toHaveCount(0);
  expect(await kept()).toMatchObject({ method: 'phone', topic: 'Goggles', outcome: 'Will bring them' });

  // Done with an empty topic keeps the old one and the rest.
  await edit();
  await topic.fill('');
  await outcome.fill('Brought them');
  await button(page, 'Done').click();
  await expect(topic).toHaveCount(0);
  expect(await kept()).toMatchObject({ topic: 'Goggles', outcome: 'Brought them' });
});

test('after a save the focus is on Add note, and Undo puts the note back in the form', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await keepUndoOffered(app, page);
  const { ana } = await withStudent(page);

  await button(page, 'Add note').click();
  await noteField(page).fill('Wired the gel');
  await tag(page, 'Praise').click();
  await button(page, 'Save note').click();
  await expect(entry(page, 'Wired the gel')).toBeVisible();
  await expect(undoOf(page, 'Note saved.')).toBeVisible();
  await expect(button(page, 'Add note')).toBeFocused();
  // Typing on takes nothing back. No space, which would press the button and open a form at any moment.
  await page.keyboard.type('andthen');
  await expect(entries(page)).toHaveCount(1);

  await button(page, 'Add note').click();
  await noteField(page).fill('Since then');
  await undoOf(page, 'Note saved.').click();
  await expect(entries(page)).toHaveCount(0);
  await expect(noteField(page)).toHaveValue('Wired the gel\nSince then');
  await expect(noteField(page)).toBeFocused();
  await expect(tag(page, 'Praise')).toHaveAttribute('aria-pressed', 'true');
  expect(await invoke(page, 'notes:getDraft', { studentId: ana })).toMatchObject({ text: 'Wired the gel\nSince then' });

  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await button(page, 'Add family contact').click();
  await page.getByLabel('What it was about').fill('Homework');
  await button(page, 'Save contact').click();
  await expect(undoOf(page, 'Contact added.')).toBeVisible();
  await expect(button(page, 'Add family contact')).toBeFocused();
});

test('Undo of a saved note puts back what it says by then', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await keepUndoOffered(app, page);
  const { ana } = await withStudent(page);
  await addNote(page, 'Wired the gel');
  await entry(page, 'Wired the gel').getByRole('button', { name: 'Edit' }).click();
  await noteField(page).fill('Wired the gel well');
  await tag(page, 'Praise').click();
  await button(page, 'Done').click();
  await expect(entry(page, 'Wired the gel well')).toContainText('Praise');

  await undoOf(page, 'Note saved.').click();
  await expect(entries(page)).toHaveCount(0);
  await expect(noteField(page)).toHaveValue('Wired the gel well');
  await expect(tag(page, 'Praise')).toHaveAttribute('aria-pressed', 'true');
  expect(await invoke(page, 'notes:getDraft', { studentId: ana })).toMatchObject({ text: 'Wired the gel well' });
});

test('a note saved after its form was closed takes nothing from where she is now', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await withStudent(page);
  await app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('notes:add');
    ipcMain.removeHandler('notes:add');
    ipcMain.handle('notes:add', async (event, req) => {
      await new Promise((resolve) => ((globalThis as any).saveNow = resolve));
      return real(event, req);
    });
  });
  await button(page, 'Add note').click();
  await noteField(page).fill('Clear labels');
  await button(page, 'Save note').click();
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).saveNow)).toBe(true);
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await button(page, 'Add family contact').click();
  const topic = page.getByLabel('What it was about');
  await topic.fill('Goggles');
  await app.evaluate(() => (globalThis as any).saveNow());
  await expect(entry(page, 'Clear labels')).toBeVisible();
  await expect(topic).toBeFocused();
  await expect(undoOf(page, 'Note saved.')).toHaveCount(0);
});

test('two students with one name are told apart by their codes', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { page } = ctx;
  const named = (name: string) => ({ name, sortName: name });
  const { id } = await invoke(page, 'classes:create', {
    name: 'Period 1',
    students: [named('Jordan Kim'), named('Jordan Kim'), named('Bo Lind')],
    schoolOk: true,
  });
  const { students } = await invoke(page, 'classes:get', { id });
  const labels = students
    .filter((s: any) => s.name === 'Jordan Kim')
    .map((s: any) => `Jordan Kim (${s.code})`);

  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Period 1', exact: true }).click();
  await button(page, "Who haven't I noticed?").click();
  const gaps = page.getByRole('list', { name: "Who haven't I noticed?" });
  await expect(gaps.getByRole('link', { name: 'Bo Lind', exact: true })).toBeVisible();
  for (const label of labels) {
    await expect(gaps.getByRole('link', { name: label, exact: true })).toBeVisible();
    await expect(gaps.getByRole('button', { name: `Add note for ${label}`, exact: true })).toBeVisible();
  }

  for (const student of students) {
    await invoke(page, 'notes:add', { studentId: student.id, tagId: null, text: 'Seen', source: 'page' });
  }
  await page.getByRole('link', { name: 'Find notes' }).click();
  await expect(found(page)).toHaveCount(3);
  for (const label of [...labels, 'Bo Lind']) {
    await expect(found(page).getByRole('link', { name: label, exact: true })).toBeVisible();
  }
});
