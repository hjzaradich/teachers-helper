import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, lastNotes, loadPractice, mainWindow, test, unlock } from './fixtures';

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

const addNote = (page: Page, name: string) => button(page, `Add note for ${name}`);
const notePanel = (page: Page) => page.getByRole('region', { name: 'Note' });

const centre = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Presses on one thing and moves to a point, without letting go. */
async function dragTo(page: Page, from: Locator, to: { x: number; y: number }) {
  const start = await centre(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
}

/** From here on each `classes:setSeat` takes `ms`, and the one numbered `failing` is refused. */
const meddleWithMoves = (app: ElectronApplication, { ms = 0, failing = 0 }) =>
  app.evaluate(
    ({ ipcMain }, [delay, bad]) => {
      const real = (ipcMain as any)._invokeHandlers.get('classes:setSeat');
      let calls = 0;
      ipcMain.removeHandler('classes:setSeat');
      ipcMain.handle('classes:setSeat', async (event, req) => {
        calls += 1;
        const refused = calls === bad;
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (refused) return { ok: false, message: 'Something went wrong. Try again.' };
        return real(event, req);
      });
    },
    [ms, failing] as const,
  );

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
  await page.keyboard.press('Tab');
  await expect(addNote(page, 'Bo Lind')).toBeFocused();
  await expect(addNote(page, 'Bo Lind')).toHaveText('Add note');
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

test('Undo after a note puts its words back into the form beside the seat', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const { idOf } = await withClass(page, ['Ana Ruiz', 'Bo Lind'], 2);
  await seat(page, 1, 1, 'Ana Ruiz').click();
  await noteField(page).fill('Shared the microscope');
  await button(page, 'Save note').click();
  await expect(page.getByText('Note saved.')).toBeVisible();
  await button(page, 'Undo').click();
  await expect(noteField(page)).toBeFocused();
  await expect(noteField(page)).toHaveValue('Shared the microscope');
  await expect(button(page, 'Undo')).toHaveCount(0);
  expect(await lastNotes(page, idOf('Ana Ruiz'))).toEqual([]);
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

test('letting go over the note panel, outside the chart or on the same seat moves nobody else', async ({
  launchApp,
}) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind', 'Cy Zhou'], 2);

  await seat(page, 1, 1, 'Ana Ruiz').click();
  await expect(noteField(page)).toBeVisible();
  await dragTo(page, button(page, 'Cy Zhou'), await centre(noteField(page)));
  await page.mouse.up();
  await expect(said(page)).toHaveText('Cancelled. Nothing moved.');
  await expect(waiting(page)).toHaveText(['Cy']);
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toBeVisible();
  await button(page, 'Cancel').click();

  await seat(page, 1, 2, 'Bo Lind').focus();
  await page.keyboard.press('Enter');
  await dragTo(page, seat(page, 1, 1, 'Ana Ruiz'), await centre(page.getByRole('heading', { name: 'Seating' })));
  await expect(said(page)).toHaveText('Dragging Ana.');
  await page.mouse.up();
  await expect(said(page)).toHaveText('Cancelled. Nothing moved.');
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toBeVisible();

  const own = await centre(seat(page, 1, 1, 'Ana Ruiz'));
  await dragTo(page, seat(page, 1, 1, 'Ana Ruiz'), { x: own.x + 20, y: own.y });
  await page.mouse.up();
  await expect(said(page)).toHaveText('Ana stays in row 1, seat 1.');
  await expect(noteField(page)).toHaveCount(0);

  await dragTo(page, seat(page, 1, 1, 'Ana Ruiz'), await centre(seat(page, 2, 1, 'empty')));
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')));
  await page.mouse.up();
  await expect(said(page)).toHaveText('Cancelled. Nothing moved.');
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toBeVisible();

  // Delete on one picked up from the list.
  await button(page, 'Cy Zhou').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Delete');
  await expect(said(page)).toHaveText('Cy stays on the list.');

  await button(page, 'Cy Zhou').dragTo(seat(page, 2, 2, 'empty'));
  await expect(seat(page, 2, 2, 'Cy Zhou')).toBeFocused();
});

test('a student who loses their seat takes the note panel with them for good', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind'], 2);

  await seat(page, 1, 2, 'Bo Lind').click();
  await expect(noteField(page)).toBeVisible();
  await page.getByLabel('Seats in a row').selectOption('1');
  await button(page, 'Make it smaller').click();
  await expect(noteField(page)).toHaveCount(0);
  await expect(said(page)).toHaveText('1 student went to the list.');
  await button(page, 'Bo Lind').dragTo(seat(page, 2, 1, 'empty'));
  await expect(seat(page, 2, 1, 'Bo Lind')).toBeVisible();
  await expect(noteField(page)).toHaveCount(0);
});

test('two changes of size made close together are both made', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  const { app, page } = ctx;
  const { id } = await withClass(page, ['Ana Ruiz']);
  await app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('classes:setGrid');
    ipcMain.removeHandler('classes:setGrid');
    ipcMain.handle('classes:setGrid', async (event, req) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return real(event, req);
    });
  });
  const size = () => invoke(page, 'classes:get', { id }).then(({ info }) => [info.seatRows, info.seatCols]);

  await page.getByLabel('Rows').selectOption('4');
  await page.getByLabel('Seats in a row').selectOption('8');
  await expect.poll(size).toEqual([4, 8]);
  await page.waitForTimeout(700);
  expect(await size()).toEqual([4, 8]);
});

test('a move made while another is being saved is made after it', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind'], 2);
  await meddleWithMoves(app, { ms: 1500 });

  await seat(page, 1, 1, 'Ana Ruiz').dragTo(seat(page, 2, 1, 'empty'));
  await seat(page, 1, 2, 'Bo Lind').dragTo(seat(page, 2, 2, 'empty'));
  await expect(seat(page, 2, 1, 'Ana Ruiz')).toBeVisible();
  await expect(seat(page, 2, 2, 'Bo Lind')).toBeVisible();
  await expect(said(page)).toHaveText('Bo is in row 2, seat 2.');
});

test('a move that fails is still said after a waiting one is made', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind'], 2);
  await meddleWithMoves(app, { ms: 1000, failing: 1 });

  await seat(page, 1, 1, 'Ana Ruiz').dragTo(seat(page, 2, 1, 'empty'));
  await seat(page, 1, 2, 'Bo Lind').dragTo(seat(page, 2, 2, 'empty'));
  await expect(said(page)).toHaveText('Bo is in row 2, seat 2.');
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(seat(page, 1, 1, 'Ana Ruiz')).toBeVisible();

  // The next move that she makes clears it.
  await seat(page, 1, 1, 'Ana Ruiz').dragTo(seat(page, 2, 1, 'empty'));
  await expect(seat(page, 2, 1, 'Ana Ruiz')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a fill made while the chart is being made smaller fills the smaller chart', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind']);
  await app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('classes:setGrid');
    ipcMain.removeHandler('classes:setGrid');
    ipcMain.handle('classes:setGrid', async (event, req) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return real(event, req);
    });
  });

  await page.getByLabel('Seats in a row').selectOption('1');
  await button(page, 'Fill by last name').click();
  await expect(said(page)).toHaveText('Seated 2 students.');
  await expect(seat(page, 1, 1, 'Bo Lind')).toBeVisible();
  await expect(seat(page, 2, 1, 'Ana Ruiz')).toBeVisible();
});

test('a fill that fails part of the way says how many were seated', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind', 'Cy Zhou']);
  await meddleWithMoves(app, { failing: 2 });

  await button(page, 'Fill by last name').click();
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(said(page)).toHaveText('Seated 1 of 3 students, then stopped.');
});

test('in a small window the chart scrolls sideways and the note panel stays inside', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await (await mainWindow(app)).evaluate((win) => win.setContentSize(800, 600));
  const names = Array.from({ length: 12 }, (_, i) => `Pupil${i + 1} Test`);
  const { id, idOf } = await withClass(page, names);
  await invoke(page, 'classes:setGrid', { id, rows: 2, cols: 12 });
  for (const col of [0, 11]) {
    await invoke(page, 'classes:setSeat', { id, studentId: idOf(names[col]!), seat: { row: 0, col } });
  }
  const first = seat(page, 1, 1, 'Pupil1 Test');
  const last = seat(page, 1, 12, 'Pupil12 Test');
  expect((await first.boundingBox())!.width).toBeGreaterThanOrEqual(72);

  for (const each of [last, first]) {
    await each.click();
    await expect(noteField(page)).toBeVisible();
    const box = (await notePanel(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(800);
    await button(page, 'Cancel').click();
  }

  // Add note covers no other seat.
  await first.focus();
  const add = (await addNote(page, 'Pupil1 Test').boundingBox())!;
  const below = (await seat(page, 2, 1, 'empty').boundingBox())!;
  const beside = (await seat(page, 1, 2, 'empty').boundingBox())!;
  expect(add.y + add.height).toBeLessThanOrEqual(below.y);
  expect(add.x + add.width).toBeLessThanOrEqual(beside.x);
  await page.screenshot({ path: 'test-results/seating-narrow.png' });
});

test('two students with one name are told apart by their codes on the chart', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  const { id } = await withClass(page, ['Jordan Kim', 'Jordan Kim']);
  const { students } = await invoke(page, 'classes:get', { id });
  const [first, second] = students.map((s: any) => `Jordan Kim (${s.code})`);
  await invoke(page, 'classes:setSeat', { id, studentId: students[0].id, seat: { row: 0, col: 0 } });

  await expect(seat(page, 1, 1, first)).toBeVisible();
  await expect(button(page, second)).toBeVisible();
  await seat(page, 1, 1, first).focus();
  await addNote(page, first).click();
  await expect(notePanel(page).getByRole('heading', { name: first, exact: true })).toBeVisible();
});

test('a note saved late does not close the form of the next student', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await withClass(page, ['Ana Ruiz', 'Bo Lind'], 2);
  await app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('notes:add');
    ipcMain.removeHandler('notes:add');
    ipcMain.handle('notes:add', async (event, req) => {
      await new Promise((resolve) => ((globalThis as any).saveNow = resolve));
      const reply = await real(event, req);
      (globalThis as any).saved = true;
      return reply;
    });
  });

  await seat(page, 1, 1, 'Ana Ruiz').click();
  await noteField(page).fill('Clear labels');
  await button(page, 'Save note').click();
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).saveNow)).toBe(true);
  await seat(page, 1, 2, 'Bo Lind').click();
  await expect(notePanel(page).getByRole('heading', { name: 'Bo Lind' })).toBeVisible();
  await app.evaluate(() => (globalThis as any).saveNow());
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).saved)).toBe(true);
  // Long enough for the window to have acted on the answer.
  await page.waitForTimeout(500);
  await expect(notePanel(page).getByRole('heading', { name: 'Bo Lind' })).toBeVisible();
});
