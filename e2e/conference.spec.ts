// Conference sheets, on the made-up practice class and on a class made on the spot.
import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const PRACTICE = 'Practice class: these students are made up.';
/** Has strengths, scores, more than two samples and a goal. */
const FULL = 'Priya Raman';
const LOST = 'You changed this sheet, so it is not approved any more.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const pdfCount = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as any).__thTest.pdfs.length);

/** The text of each page of the PDF that was made last. */
async function lastPages(app: ElectronApplication): Promise<string[]> {
  const base64: string = await app.evaluate(() => (globalThis as any).__thTest.pdfs.at(-1).base64);
  const { extractText } = await import('unpdf');
  const { text } = await extractText(new Uint8Array(Buffer.from(base64, 'base64')), { mergePages: false });
  return text.map((page) => page.replace(/\s+/g, ' '));
}

/** Warnings and errors of the window. A refusal that a test asks for is not one. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'log') problems.push(message.text());
  });
  return problems;
}

/** By way of Classes: a hash set while Today is shown makes the router warn. */
async function open(page: Page, path: string) {
  await goTo(page, 'Classes');
  await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
  await page.evaluate((to) => void (location.hash = to), path);
}
async function openSheet(page: Page, studentId: string) {
  await open(page, `/classes/students/${studentId}/conference`);
  await expect(button(page, 'Start again')).toBeVisible();
}
const lockNow = async (page: Page) => {
  await button(page, 'Lock').click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
};

async function practice(ctx: { app: ElectronApplication; page: Page }) {
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  // Loaded just after first run.
  const find = async () => (await invoke(page, 'students:list')).find(({ name }: { name: string }) => name === FULL);
  await expect.poll(find).toBeTruthy();
  const student = await find();
  const { classes } = await invoke(page, 'students:get', { id: student.id });
  return { id: student.id as string, classId: classes[0].id as string, className: classes[0].name as string };
}

test('a sheet is printed once she has approved it, and not after a change', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  const problems = watch(page);
  const { id, className } = await practice(ctx);

  await open(page, `/classes/students/${id}`);
  await page.getByRole('link', { name: 'Conference sheet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Conference sheet' })).toBeVisible();
  await expect(page.getByText(PRACTICE)).toBeVisible();
  await expect(page.getByText(FULL)).toBeVisible();
  // Drafted by opening it, with where each line comes from.
  await expect(field(page, 'Strength 1')).not.toHaveValue('');
  await expect(page.getByText(/^From: /).first()).toBeVisible();
  await expect(page.getByRole('img', { name: /^Grades from 0 to 100 percent: / })).toBeVisible();
  await expect(button(page, 'Print')).toBeDisabled();
  await expect(button(page, 'Save as PDF')).toBeDisabled();

  // Straight to the main process, past any button.
  for (const to of ['printer', 'file']) {
    await expect(invoke(page, 'conference:print', { studentIds: [id], to })).rejects.toThrow(
      `The conference sheet of ${FULL} is not approved. Approve it first.`,
    );
  }
  expect(await pdfCount(app)).toBe(0);

  await field(page, 'Strength 1').fill('Explains osmosis to others.');
  // At once, before the 800 ms are over: what is approved is what she sees.
  await button(page, 'Approve').click();
  await expect(page.getByText('Approved. It can be printed.')).toBeVisible();
  await button(page, 'Save as PDF').click();
  await expect.poll(() => pdfCount(app)).toBe(1);
  const pages = await lastPages(app);
  expect(pages).toHaveLength(1);
  const sheet = await invoke(page, 'conference:get', { studentId: id });
  for (const part of [
    FULL, className, 'Explains osmosis to others.', 'Strengths', 'Grades over time', String(sheet.content.trend[0].percent),
    'Missing work', 'Work samples', 'Next goal', sheet.content.goal.text, 'Notes', PRACTICE,
  ]) {
    expect(pages[0]).toContain(part);
  }
  for (const part of [sheet.student.code, 'From:', 'Comment on', 'Page 1']) expect(pages[0]).not.toContain(part);

  await field(page, 'Next goal').pressSequentially(' More');
  await expect(page.getByText(LOST)).toBeVisible();
  await expect(button(page, 'Print')).toBeDisabled();
  await expect.poll(async () => (await invoke(page, 'conference:get', { studentId: id })).approvedAt).toBeNull();
  await expect(invoke(page, 'conference:print', { studentIds: [id], to: 'file' })).rejects.toThrow('not approved');
  expect(await pdfCount(app)).toBe(1);
  expect(problems).toEqual([]);
});

test('lines, points and samples are chosen, and all is there after a lock', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  const problems = watch(page);
  const { id } = await practice(ctx);
  await openSheet(page, id);
  const first = await field(page, 'Strength 1').inputValue();
  const second = await field(page, 'Strength 2').inputValue();
  await button(page, 'Move strength 2 up').click();
  await expect(field(page, 'Strength 1')).toHaveValue(second);
  await expect(field(page, 'Strength 1')).toBeFocused();
  await expect(field(page, 'Strength 2')).toHaveValue(first);
  while ((await page.getByRole('textbox', { name: /^Strength/ }).count()) > 1) {
    await button(page, 'Remove strength 2').click();
    await button(page, 'Remove').click();
  }
  await button(page, 'Add a strength').click();
  await expect(field(page, 'Strength 2')).toBeFocused();
  await field(page, 'Strength 2').fill('Hers\nalone');
  await expect(field(page, 'Strength 2')).toHaveValue('Hers alone');
  await expect(page.getByText(/^From: /)).toHaveCount(2); // the first strength and the goal

  const points = page.getByRole('group', { name: 'Grades over time' }).getByRole('checkbox');
  const count = await points.count();
  await points.first().uncheck();
  await points.first().check();
  await points.nth(1).uncheck();

  const samples = page.getByRole('group', { name: 'Work samples' }).getByRole('checkbox');
  await expect(samples.and(page.locator(':checked'))).toHaveCount(2);
  const free = samples.and(page.locator(':not(:checked)')).first();
  await expect(free).toBeDisabled();
  await samples.and(page.locator(':checked')).first().uncheck();
  await expect(free).toBeEnabled();

  await button(page, 'Approve').click();
  await expect(page.getByText('Approved. It can be printed.')).toBeVisible();
  // Nothing changes when it is typed and taken back at once.
  await field(page, 'Strength 2').press('End');
  await page.keyboard.type('x');
  await page.keyboard.press('Backspace');
  await expect(page.getByText('Approved. It can be printed.')).toBeVisible();

  await field(page, 'Next goal').fill('Typed just before the bell');
  await lockNow(page);
  await unlock(page, PASSCODE);
  await openSheet(page, id);
  await expect(field(page, 'Next goal')).toHaveValue('Typed just before the bell');
  await expect(field(page, 'Strength 2')).toHaveValue('Hers alone');
  await expect(points).toHaveCount(count);
  await expect(points.nth(1)).not.toBeChecked();
  await expect(samples.and(page.locator(':checked'))).toHaveCount(1);
  await expect(button(page, 'Print')).toBeDisabled();
  await expect(page.getByText('was not saved')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('scores that changed are marked and brought in, and Start again asks first', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  const { id, classId } = await practice(ctx);
  await openSheet(page, id);
  const before = await invoke(page, 'conference:get', { studentId: id });
  await field(page, 'Next goal').fill('Her own goal');
  await button(page, 'Approve').click();
  await expect(page.getByText('Approved. It can be printed.')).toBeVisible();
  await expect(page.getByText('Scores have changed')).toHaveCount(0);

  const assignment = (await invoke(page, 'assignments:list')).find(
    ({ title }: { title: string }) => title === before.content.trend[0].title,
  );
  for (const each of assignment.classes) {
    await invoke(page, 'scores:setFinal', { assignmentId: assignment.id, classId: each.id, final: false });
  }
  await expect(page.getByText('Scores have changed since you wrote this.')).toBeVisible();
  // What she approved has a score that is not final any more.
  await expect(page.getByText('It can be printed once you bring in the new scores.')).toBeVisible();
  await button(page, 'Print').click();
  await expect(page.getByRole('alert')).toContainText(`The conference sheet of ${FULL} shows work that is not final any more.`);
  await expect(page.getByRole('alert')).toContainText('Bring in the new scores');
  expect(await pdfCount(app)).toBe(0);
  await field(page, 'Strength 1').fill('Typed just before');
  await button(page, 'Bring in the new scores').click();
  await expect(page.getByText('Scores have changed')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Grades over time' }).getByRole('checkbox')).toHaveCount(before.content.trend.length - 1);
  await expect(field(page, 'Next goal')).toHaveValue('Her own goal');
  await expect(field(page, 'Strength 1')).toHaveValue('Typed just before');
  await expect(button(page, 'Print')).toBeDisabled();

  await button(page, 'Start again').click();
  await expect(page.getByRole('alertdialog')).toContainText('Start again?');
  await page.keyboard.press('Escape');
  await expect(field(page, 'Next goal')).toHaveValue('Her own goal');
  await button(page, 'Start again').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Start again' }).click();
  await expect(field(page, 'Next goal')).not.toHaveValue('Her own goal');
  await expect(field(page, 'Strength 1')).not.toHaveValue('Typed just before');
  // What was typed before does not come back with a late save.
  await page.waitForTimeout(1000);
  expect((await invoke(page, 'conference:get', { studentId: id })).content.goal.text).not.toBe('Her own goal');
  await expect(page.getByText('was not saved')).toHaveCount(0);

  await page.getByRole('link', { name: 'Back to the student' }).click();
  await expect(page.getByRole('heading', { level: 1, name: FULL })).toBeVisible();
  await open(page, `/classes/${classId}/conference`);
  await page.getByRole('link', { name: FULL }).click();
  await page.getByRole('link', { name: 'Back to the conference sheets' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Conference sheets' })).toBeVisible();
});

test('a line stays one paragraph with the cursor where it was, and a question about one that moves goes', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  const { id } = await practice(ctx);
  await openSheet(page, id);
  const first = field(page, 'Strength 1');
  await first.fill('Careful work');
  const at = (place: number) => first.evaluate((text: HTMLTextAreaElement, to) => text.setSelectionRange(to, to), place);
  await at(7);
  await page.keyboard.press('Enter');
  await page.keyboard.type('!');
  await expect(first).toHaveValue('Careful! work');
  await first.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', ' and\r\n\r\nneat');
    text.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await page.keyboard.type('?');
  await expect(first).toHaveValue('Careful! and neat? work');

  await button(page, 'Remove strength 2').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await button(page, 'Move strength 2 up').click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(field(page, 'Strength 2')).toHaveValue('Careful! and neat? work');
});

test('nothing can be typed while the sheet is replaced, and nothing is lost if that fails', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  const { id } = await practice(ctx);
  await openSheet(page, id);
  const drafted = await field(page, 'Next goal').inputValue();
  /** Holds the answer back until it is let go, and then gives it or an error. */
  await app.evaluate(({ ipcMain }) => {
    const real = (ipcMain as any)._invokeHandlers.get('conference:draft');
    ipcMain.removeHandler('conference:draft');
    ipcMain.handle('conference:draft', async (event, payload) => {
      const fails = await new Promise((letGo) => ((globalThis as any).__letGo = letGo));
      return fails ? { ok: false, message: 'It did not work.' } : real(event, payload);
    });
  });
  const startAgain = async () => {
    await button(page, 'Start again').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('[inert]').getByLabel('Next goal')).toHaveCount(1);
  };
  const letGo = (fails: boolean) => app.evaluate((_, value) => (globalThis as any).__letGo(value), fails);

  await field(page, 'Next goal').fill('Her own goal');
  await startAgain();
  await letGo(true);
  await expect(page.getByText('It did not work.')).toBeVisible();
  await expect(page.locator('[inert]')).toHaveCount(0);
  await field(page, 'Next goal').fill('Her own goal, longer');
  await expect.poll(async () => (await invoke(page, 'conference:get', { studentId: id })).content.goal.text).toBe('Her own goal, longer');
  await startAgain();
  await letGo(false);
  await expect(field(page, 'Next goal')).toHaveValue(drafted);
  await expect(page.locator('[inert]')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect((await invoke(page, 'conference:get', { studentId: id })).content.goal.text).toBe(drafted);
});

test('a class gets its drafts at once, and one PDF with a page for each approved sheet', async ({ launchApp }) => {
  test.setTimeout(90_000);
  const ctx = await launchApp();
  const { app, page } = ctx;
  const problems = watch(page);
  const { id, classId } = await practice(ctx);
  await open(page, `/classes/${classId}`);
  await page.getByRole('link', { name: 'Conference sheets' }).click();
  const rows = page.getByRole('list', { name: 'Students' }).getByRole('listitem');
  const list = await invoke(page, 'conference:list', { classId });
  await expect(rows).toHaveCount(list.length);
  await expect(rows.filter({ hasText: 'No sheet' })).toHaveCount(list.length);
  await expect(button(page, 'Print the approved ones')).toBeDisabled();

  // One of hers is there already, and stays as it is.
  const mine = await invoke(page, 'conference:draft', { studentId: id, replace: false });
  await invoke(page, 'conference:save', { studentId: id, content: { ...mine.content, goal: { text: 'Mine', sources: [] } } });
  await invoke(page, 'conference:setApproved', { studentId: id, approved: true });
  await expect(rows.filter({ hasText: 'Approved' })).toHaveCount(1);
  await button(page, 'Draft the ones that have none').click();
  await expect(page.getByText(`${list.length - 1} sheets drafted.`)).toBeVisible();
  await expect(rows.filter({ hasText: 'Draft' })).toHaveCount(list.length - 1);
  await expect(button(page, 'Draft the ones that have none')).toBeDisabled();
  await expect(button(page, 'Draft the ones that have none')).toBeFocused();
  expect(await invoke(page, 'conference:get', { studentId: id })).toMatchObject({ content: { goal: { text: 'Mine' } } });

  const others: string[] = list.map((row: any) => row.student.id).filter((each: string) => each !== id);
  await expect(invoke(page, 'conference:print', { studentIds: [id, others[0]], to: 'file' })).rejects.toThrow('not approved');
  expect(await pdfCount(app)).toBe(0);
  for (const studentId of others.slice(0, 2)) await invoke(page, 'conference:setApproved', { studentId, approved: true });
  await expect(rows.filter({ hasText: 'Approved' })).toHaveCount(3);
  await button(page, 'Save the approved ones as PDF').click();
  // The made-up samples get their thumbnails first.
  await expect.poll(() => pdfCount(app), { timeout: 15_000 }).toBe(1);
  expect(await lastPages(app)).toHaveLength(3);

  // The whole class, which has to be made within the time a PDF may take. Not by the button, because
  // the thumbnails of everybody would take longer than all the rest.
  for (const studentId of others) await invoke(page, 'conference:setApproved', { studentId, approved: true });
  await expect(rows.filter({ hasText: 'Approved' })).toHaveCount(list.length);
  await invoke(page, 'conference:print', { studentIds: list.map((row: any) => row.student.id), to: 'printer' });
  const pages = await lastPages(app);
  expect(pages).toHaveLength(list.length);
  for (const [i, row] of list.entries()) expect(pages[i]).toContain(row.student.name);
  expect(problems).toEqual([]);
});

/** A picture as the window would keep it, higher than wide. */
const portrait = (page: Page, color: string): Promise<number[]> =>
  page.evaluate(async (fill) => {
    const canvas = new OffscreenCanvas(300, 600);
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = fill;
    pen.fillRect(0, 0, 300, 600);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())];
  }, color);

/** `length` characters that end in a word to look for. */
const longText = (piece: string, length: number, end: string) => piece.repeat(length).slice(0, length - end.length - 1) + ' ' + end;

for (const [kind, piece] of [
  ['ordinary words', 'Explains clearly what the data show and why. '],
  ['capitals', 'WOMEN AND MEN WHO MAKE MAMMOTH MODELS. '],
  ['characters as wide as they are high', '漢字仮名交文'],
] as const) {
  test(`the longest sheet fits one page: ${kind}`, async ({ launchApp }) => {
    test.setTimeout(90_000);
    const ctx = await launchApp();
    const { app, page } = ctx;
    await completeFirstRun(ctx, PASSCODE);
    const name = longText(piece, 100, 'Nameend');
    const classIds: string[] = [];
    for (const n of [1, 2, 3]) {
      const { id } = await invoke(page, 'classes:create', { name: longText(piece, 100, `Class${n}`), students: [], schoolOk: true });
      classIds.push(id);
    }
    await invoke(page, 'classes:addStudents', { id: classIds[0], students: [{ name, sortName: 'A' }] });
    const [{ id }] = await invoke(page, 'students:list');
    for (const classId of classIds.slice(1)) {
      await invoke(page, 'classes:addStudents', { id: classId, students: [{ name, sortName: 'A', studentId: id }] });
    }
    const [rubric] = await invoke(page, 'rubrics:list');
    for (let n = 1; n <= 22; n++) {
      const title = longText(piece, 200, `Work${n}`);
      const day = `2026-11-${String(n).padStart(2, '0')}`;
      const { id: assignmentId } = await invoke(page, 'assignments:create', { title, day, rubricId: rubric.id, classIds: [classIds[0]] });
      const of = { assignmentId, studentId: id };
      if (n > 12) await invoke(page, 'scores:setStatus', { ...of, status: 'missing' });
      else {
        const sheet = await invoke(page, 'scores:get', { assignmentId, classId: classIds[0] });
        for (const [i, c] of sheet.rubric.criteria.entries()) {
          await invoke(page, 'scores:setLevel', { ...of, criterionId: c.id, levelId: c.levels[(n + i) % c.levels.length].id });
        }
      }
      await invoke(page, 'scores:setFinal', { assignmentId, classId: classIds[0], final: true });
    }
    for (const color of ['gray', 'silver']) {
      const jpeg = await portrait(page, color);
      await page.evaluate(
        async ([studentId, title, bytes]) => {
          const file = new Uint8Array(bytes as number[]);
          await (window as any).th.invoke('samples:add', { studentId, title, assignmentId: null, type: 'image/jpeg', bytes: file, thumb: file });
        },
        [id, longText(piece, 200, color), jpeg] as const,
      );
    }
    const { content } = await invoke(page, 'conference:draft', { studentId: id, replace: false });
    expect([content.trend.length, content.missing.length, content.sampleIds.length]).toEqual([12, 10, 2]);
    const line = (length: number, end: string) => ({ text: longText(piece, length, end), sources: [] });
    await invoke(page, 'conference:save', {
      studentId: id,
      content: { ...content, strengths: [line(300, 'End1'), line(300, 'End2'), line(300, 'End3')], goal: line(400, 'Goalend') },
    });
    await invoke(page, 'conference:setApproved', { studentId: id, approved: true });
    await invoke(page, 'conference:print', { studentIds: [id], to: 'file' });
    const pages = await lastPages(app);
    expect(pages).toHaveLength(1);
    for (const part of ['Nameend', 'End1', 'End2', 'End3', 'Goalend', 'and 4 earlier', 'Notes']) expect(pages[0]).toContain(part);
    // All of it is inside the page, with room to write below, whatever letters this machine has.
    const { getDocumentProxy } = await import('unpdf');
    const base64: string = await app.evaluate(() => (globalThis as any).__thTest.pdfs.at(-1).base64);
    const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(base64, 'base64')));
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const placeOf = (text: string) => (items.find((item) => 'str' in item && item.str === text) as { transform: number[] }).transform;
    const endOf = (word: string) => (items.findLast((item) => 'str' in item && item.str.endsWith(word)) as { transform: number[] }).transform[5]!;
    // At least one line of 24 points to write on, above the end of the page at 0.65 inch.
    expect(placeOf('Notes')[5]).toBeGreaterThan(0.65 * 72 + 30);
    const downwards = ['Nameend', 'End1', 'End2', 'End3', 'Goalend', 'Notes'].map(endOf);
    expect(downwards).toEqual([...downwards].sort((a, b) => b - a));
    // And a long line beside them does not push the samples off the paper.
    expect(placeOf('Work samples')[4]).toBeLessThan(4.5 * 72);
  });
}
