import type { ElectronApplication, Page } from '@playwright/test';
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

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);

/** By way of Classes: a hash set while Today is shown makes the router warn. */
async function open(page: Page, id: string) {
  await goTo(page, 'Classes');
  await page.evaluate((to) => void (location.hash = to), `/classes/students/${id}`);
}

const setIdleSeconds = (app: ElectronApplication, seconds: number) =>
  app.evaluate((_, n) => (globalThis as any).__thTest.setIdleSeconds(n), seconds);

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
  await expect(undo(page)).toBeFocused();
  await undo(page).click();
  await expect(entries(page)).toHaveText([/Labelled both axes/, /Participation.*Asked about diffusion/]);

  // Undo goes away after five seconds.
  await entry(page, 'Labelled both axes').getByRole('button', { name: 'Delete' }).click();
  await expect(undo(page)).toBeVisible();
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
  await undo(page).click();
  await expect(page.getByRole('alert')).toHaveText('It is too late to undo. The note stays deleted.');
});

test('a family contact is kept as it is typed, edited and undone', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  await setNow(app, '2027-01-08T15:00');
  const { ana } = await withStudent(page);
  const contacts = async () =>
    (await invoke(page, 'students:timeline', { id: ana })).filter((e: any) => e.kind === 'contact').map((e: any) => e.contact);

  await button(page, 'Add family contact').click();
  await button(page, 'Save contact').click();
  await expect(page.getByRole('alert')).toHaveText('Say what it was about.');
  await page.getByLabel('How').selectOption('phone');
  await page.getByLabel('What it was about').fill('Missing goggles');
  await page.getByLabel('Outcome').fill('Will bring them Monday');
  await expect.poll(contacts).toMatchObject([{ topic: 'Missing goggles', outcome: 'Will bring them Monday' }]);
  await button(page, 'Save contact').click();
  await expect(entries(page)).toHaveCount(1);
  await expect(entry(page, 'Missing goggles')).toContainText('Phone');
  await expect(entry(page, 'Missing goggles')).toContainText('Jan 8, 2027');

  await entry(page, 'Missing goggles').getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Day', { exact: true }).fill('2027-01-05');
  await button(page, 'Done').click();
  await expect(entry(page, 'Missing goggles')).toContainText('Jan 5, 2027');

  await entry(page, 'Missing goggles').getByRole('button', { name: 'Delete' }).click();
  await expect(entries(page)).toHaveCount(0);
  await undo(page).click();
  await expect(entry(page, 'Missing goggles')).toBeVisible();

  await button(page, 'Add family contact').click();
  await page.getByLabel('What it was about').fill('Started by mistake');
  await expect.poll(async () => (await contacts()).length).toBe(2);
  await button(page, 'Cancel').click();
  await button(page, 'Discard').click();
  await expect(entries(page)).toHaveCount(1);
  expect((await contacts()).length).toBe(1);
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
  await button(page, 'Save details').click();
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
  await button(page, 'Save tag').click();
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
