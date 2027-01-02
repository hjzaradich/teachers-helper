import type { Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, lastNotes, loadPractice, test, unlock } from './fixtures';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const seat = (page: Page, row: number, n: number, who: string) => button(page, `Row ${row}, seat ${n}: ${who}`);
const chart = (page: Page) => page.getByRole('group', { name: 'Seats' });
const waiting = (page: Page) => page.getByRole('list', { name: 'Without a seat' }).getByRole('button');
const said = (page: Page) => page.getByTestId('seating-said');
const noteField = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true });

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);

async function openChart(page: Page, className: string) {
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: className, exact: true }).click();
  await page.getByRole('link', { name: 'Seating', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Seating' })).toBeVisible();
}

/** A class of made-up students, the first `seated` of them in the front row, on its seating chart. */
async function withClass(page: Page, names: string[], seated = 0) {
  const students = names.map((name) => ({ name, sortName: name.split(' ').reverse().join(', ') }));
  const { id } = await invoke(page, 'classes:create', { name: 'Period 1', students, schoolOk: true });
  const roster = (await invoke(page, 'classes:get', { id })).students;
  const idOf = (name: string): string => roster.find((s: { name: string }) => s.name === name).id;
  for (const [col, name] of names.slice(0, seated).entries()) {
    await invoke(page, 'classes:setSeat', { id, studentId: idOf(name), seat: { row: 0, col } });
  }
  await openChart(page, 'Period 1');
  return { id, idOf };
}

async function lockAndReturn(page: Page) {
  await button(page, 'Lock').click();
  await unlock(page, 'correct horse');
  await openChart(page, 'Period 1');
}

test('students are dragged onto seats, each other and the list, and stay there through a lock', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind', 'Cy Zhou'], 2);
  await expect(page.getByText('Front of the room')).toBeVisible();
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toHaveText('Ana');
  await expect(waiting(page)).toHaveText(['Cy']);

  await seat(page, 1, 1, 'Ana Ruiz').dragTo(seat(page, 1, 2, 'Bo Lind'));
  await expect(seat(page, 1, 1, 'Bo Lind')).toBeVisible();
  await expect(seat(page, 1, 2, 'Ana Ruiz')).toBeVisible();
  await expect(said(page)).toHaveText('Ana and Bo changed places.');
  // A drag is not a click.
  await expect(noteField(page)).toHaveCount(0);

  await lockAndReturn(page);
  await expect(seat(page, 1, 1, 'Bo Lind')).toBeVisible();
  await expect(seat(page, 1, 2, 'Ana Ruiz')).toBeVisible();

  await button(page, 'Cy Zhou').dragTo(seat(page, 1, 1, 'Bo Lind'));
  await expect(seat(page, 1, 1, 'Cy Zhou')).toBeVisible();
  await expect(waiting(page)).toHaveText(['Bo']);
  await expect(said(page)).toHaveText('Cy is in row 1, seat 1. Bo went to the list.');

  await seat(page, 1, 1, 'Cy Zhou').dragTo(page.getByTestId('seating-waiting'));
  await expect(seat(page, 1, 1, 'empty')).toBeVisible();
  await expect(waiting(page)).toHaveText(['Bo', 'Cy']);

  // Escape ends a drag, and letting go then does nothing.
  const from = (await seat(page, 1, 2, 'Ana Ruiz').boundingBox())!;
  const to = (await seat(page, 2, 2, 'empty').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 10, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(said(page)).toHaveText('Cancelled. Nothing moved.');
  await expect(seat(page, 1, 2, 'Ana Ruiz')).toBeVisible();
});

test('the same moves are made by keyboard', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind', 'Cy Zhou'], 2);

  await seat(page, 1, 1, 'Ana Ruiz').focus();
  await page.keyboard.press('Enter');
  await expect(said(page)).toHaveText(
    'Picked up Ana. Move with the arrow keys, Enter puts down, Escape cancels.',
  );
  await page.keyboard.press('ArrowRight');
  await expect(said(page)).toHaveText('Row 1, seat 2, where Bo sits.');
  await page.keyboard.press('Escape');
  await expect(said(page)).toHaveText('Cancelled. Nothing moved.');
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toBeVisible();

  await seat(page, 1, 1, 'Ana Ruiz').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(seat(page, 1, 2, 'Ana Ruiz')).toBeFocused();
  await expect(seat(page, 1, 1, 'Bo Lind')).toBeVisible();

  // From the list, it starts on the first free seat.
  await button(page, 'Cy Zhou').focus();
  await page.keyboard.press('Enter');
  await expect(seat(page, 1, 3, 'empty')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(said(page)).toHaveText('Row 2, seat 3, empty.');
  await page.keyboard.press('Enter');
  await expect(seat(page, 2, 3, 'Cy Zhou')).toBeFocused();
  await expect(waiting(page)).toHaveCount(0);

  await lockAndReturn(page);
  await expect(seat(page, 1, 1, 'Bo Lind')).toBeVisible();
  await expect(seat(page, 2, 3, 'Cy Zhou')).toBeVisible();

  await seat(page, 2, 3, 'Cy Zhou').focus();
  await page.keyboard.press('Delete');
  await expect(said(page)).toHaveText('Cy went to the list.');
  await expect(waiting(page)).toHaveText(['Cy']);
});

test('a note is written beside a seat, by mouse and by keyboard', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const { idOf } = await withClass(page, ['Ana Ruiz', 'Bo Lind'], 2);

  await seat(page, 1, 1, 'Ana Ruiz').click();
  await expect(noteField(page)).toBeFocused();
  await noteField(page).fill('Shared the microscope');
  await button(page, 'Save note').click();
  await expect(noteField(page)).toHaveCount(0);
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toBeFocused();

  await seat(page, 1, 2, 'Bo Lind').focus();
  await button(page, 'Add note').focus();
  await page.keyboard.press('Enter');
  await expect(noteField(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(noteField(page)).toHaveCount(0);
  await expect(seat(page, 1, 2, 'Bo Lind')).toBeFocused();

  // Escape away from the form closes it too, and what was typed is kept.
  await seat(page, 1, 2, 'Bo Lind').click();
  await noteField(page).fill('Half a thought');
  await seat(page, 1, 1, 'Ana Ruiz').focus();
  await page.keyboard.press('Escape');
  await expect(noteField(page)).toHaveCount(0);
  await expect(seat(page, 1, 2, 'Bo Lind')).toBeFocused();
  await seat(page, 1, 2, 'Bo Lind').click();
  await expect(noteField(page)).toHaveValue('Half a thought');

  expect(await lastNotes(page, idOf('Ana Ruiz'))).toMatchObject([{ text: 'Shared the microscope', source: 'seat' }]);
  await goTo(page, 'Classes');
  await page.getByRole('link', { name: 'Period 1', exact: true }).click();
  await page.getByRole('link', { name: 'Ana Ruiz', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('Shared the microscope');
});

test('the chart is filled by last name, and asks before a smaller size unseats anyone', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind', 'Cy Zhou']);
  const rows = page.getByLabel('Rows', { exact: true });
  const across = page.getByLabel('Seats in a row');

  // Nobody is seated, so it happens at once.
  await rows.selectOption('1');
  await across.selectOption('2');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(chart(page).getByRole('button')).toHaveCount(2);

  await button(page, 'Fill by last name').click();
  await expect(seat(page, 1, 1, 'Bo Lind')).toBeVisible();
  await expect(seat(page, 1, 2, 'Ana Ruiz')).toBeVisible();
  await expect(waiting(page)).toHaveText(['Cy']);
  await expect(said(page)).toHaveText('Seated 2 students. 1 is left without a seat.');

  await across.selectOption('1');
  await expect(page.getByRole('alertdialog')).toContainText('1 student would lose their seat and go to the list.');
  await page.keyboard.press('Escape');
  await expect(across).toHaveValue('2');
  await expect(across).toBeFocused();
  await expect(seat(page, 1, 2, 'Ana Ruiz')).toBeVisible();

  await across.selectOption('1');
  await button(page, 'Make it smaller').click();
  await expect(chart(page).getByRole('button')).toHaveCount(1);
  await expect(waiting(page)).toHaveText(['Ana', 'Cy']);
});

test('a practice class says that it is made up', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await loadPractice(page);
  await openChart(page, 'Period 3 Biology');
  await expect(page.getByText('Practice class: these students are made up.')).toBeVisible();
});
