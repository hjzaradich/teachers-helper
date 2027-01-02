import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, lastPdfText, test } from './fixtures';

const LAB = 'Gel electrophoresis lab report';
const REFUSED = 'is not marked as final. Mark it as final first.';
const PRACTICE = 'Practice class: these students are made up.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const made = (app: ElectronApplication): Promise<{ pdfs: any[]; files: any[] }> =>
  app.evaluate(() => ({ pdfs: (globalThis as any).__thTest.pdfs, files: (globalThis as any).__thTest.files }));

test('slips and the scores file wait for Final, and What came up counts students', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse', { practice: true });
  const { app, page } = ctx;
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'log') problems.push(message.text());
  });

  await goTo(page, 'Grading');
  await expect(page.getByRole('listitem', { name: LAB })).toBeVisible();
  const assignment = (await invoke(page, 'assignments:list')).find((a: any) => a.title === LAB);
  const assignmentId: string = assignment.id;
  const { id: classId, name: className } = assignment.classes[0];
  const of = { assignmentId, classId };
  const sheet = await invoke(page, 'scores:get', of);
  const students = sheet.entries.map((e: any) => e.student);
  const { criteria } = sheet.rubric;

  // The first is late, the second missing with a comment, the third excused, and all others scored.
  for (const [i, student] of students.entries()) {
    const ids = { assignmentId, studentId: student.id };
    if (i === 1) await invoke(page, 'scores:setStatus', { ...ids, status: 'missing' });
    else if (i === 2) await invoke(page, 'scores:setStatus', { ...ids, status: 'excused' });
    else {
      for (const c of criteria) {
        await invoke(page, 'scores:setLevel', { ...ids, criterionId: c.id, levelId: c.levels[1].id });
      }
    }
  }
  await invoke(page, 'scores:setLate', { assignmentId, studentId: students[0].id, late: true });
  const { id: commentId } = await invoke(page, 'comments:save', {
    id: null, kind: 'misconception', topic: 'Charge and direction', text: 'DNA moves toward the positive end.', unit: '',
  });
  const say = (studentId: string, criterionId: string | null, text: string, from: string | null = null) =>
    invoke(page, 'scores:saveComment', { id: null, assignmentId, studentId, criterionId, commentId: from, text });
  for (const i of [3, 0]) await say(students[i].id, criteria[0].id, 'DNA moves toward the positive end.', commentId);
  await say(students[0].id, null, `${'Long and <b>careful</b> work. '.repeat(60)}LASTWORD`);
  await say(students[1].id, null, 'Come and see me.');

  await page.getByRole('listitem', { name: LAB }).getByRole('link', { name: new RegExp(className) }).click();
  await expect(page.getByRole('heading', { level: 1, name: LAB })).toBeVisible();
  for (const name of ['Print slips', 'Save slips as PDF', 'Save scores file']) {
    await expect(button(page, name)).toBeDisabled();
    await expect(button(page, name)).toHaveAccessibleDescription(
      'Slips and the scores file can be made once this class is final.',
    );
  }
  // Straight to the main process, past any button.
  for (const to of ['printer', 'file']) {
    await expect(invoke(page, 'scores:printSlips', { ...of, to })).rejects.toThrow(REFUSED);
  }
  await expect(invoke(page, 'scores:exportCsv', of)).rejects.toThrow(REFUSED);
  expect(await made(app)).toEqual({ pdfs: [], files: [] });

  await page.getByRole('link', { name: 'What came up' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What came up' })).toBeVisible();
  await expect(page.getByText('Scoring is not finished.')).toBeVisible();
  await expect(page.getByText(PRACTICE)).toBeVisible();
  const topic = page.getByRole('listitem', { name: 'Charge and direction' });
  await expect(topic).toContainText('2 students');
  await expect(topic.getByRole('listitem')).toHaveText([students[0].name, students[3].name]);
  await button(page, 'Hide names').click();
  expect((await topic.getByRole('listitem').allInnerTexts()).sort()).toEqual([students[0].code, students[3].code].sort());
  await expect(page.locator('main')).not.toContainText(students[0].name);
  await page.getByRole('link', { name: 'Back to scoring', exact: true }).click();
  // The switch of the scoring screen was not changed.
  await expect(button(page, 'Hide names')).toHaveAttribute('aria-pressed', 'false');

  await button(page, 'Mark as final').click();
  await expect(page.getByText('✓ Final.')).toBeVisible();
  await button(page, 'Save slips as PDF').click();
  await expect.poll(async () => (await made(app)).pdfs.length).toBe(1);
  const text = (await lastPdfText(app)).replace(/\s+/g, ' ');
  for (const part of [students[0].name, LAB, 'Late', 'Missing', 'LASTWORD', '<b>careful</b>', 'Come and see me.', PRACTICE]) {
    expect(text).toContain(part);
  }
  expect(text).not.toContain(students[2].name);
  expect(text.split(PRACTICE)).toHaveLength(students.length);
  await button(page, 'Print slips').click();
  await expect.poll(async () => (await made(app)).pdfs.map((p) => p.to)).toEqual(['file', 'printer']);

  // Nobody can be added from here yet, so a student who joins after Final is left to the unit tests.
  await button(page, 'Save scores file').click();
  await expect.poll(async () => (await made(app)).files.length).toBe(1);
  const csv = Buffer.from((await made(app)).files[0].base64, 'base64').toString();
  const lines = csv.split('\r\n');
  expect(lines[0]).toMatch(/^\ufeffCode,Name,Status,Late,.*,Points,Out of,Percent$/);
  expect(lines).toHaveLength(students.length + 2);
  expect(lines[2]).toContain(`${students[1].code},${students[1].name},missing,,`);

  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('Score Gel');
  await page.getByRole('option', { name: `Score ${LAB}, ${className}`, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: LAB })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('option', { name: 'Comment bank', exact: true }).click();
  await expect(page).toHaveURL(/grading\/comments/);
  expect(problems.filter((p) => !p.includes(REFUSED))).toEqual([]);
});
