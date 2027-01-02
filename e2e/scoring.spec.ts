import type { Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, loadPractice, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const LAB = 'Gel electrophoresis lab report';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const watchLog = (page: Page) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'log') problems.push(message.text());
  });
  return problems;
};
const roster = (page: Page) => page.getByRole('navigation', { name: 'Students' }).getByRole('button');
const student = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const criterion = (page: Page, name: string | RegExp) => page.getByRole('group', { name });
const current = (page: Page) => page.locator('.grade-score-row[aria-current]');

const openScoring = async (page: Page) => {
  await goTo(page, 'Grading');
  await page.getByRole('listitem', { name: LAB }).getByRole('link', { name: /Period 1/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: LAB })).toBeVisible();
};

/** The stored sheet of the practice lab report in the first class. */
const stored = async (page: Page): Promise<any> => {
  const assignment = (await invoke(page, 'assignments:list')).find((a: any) => a.title === LAB);
  return invoke(page, 'scores:get', { assignmentId: assignment.id, classId: assignment.classes[0].id });
};

test('three students are scored from the keyboard, and a lock loses nothing', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { app, page } = ctx;
  const problems = watchLog(page);
  await goTo(page, 'Grading');
  await expect(page.getByText('Practice class: these students are made up.')).toBeVisible();
  await expect(page.getByRole('listitem', { name: LAB }).getByRole('link', { name: /Period 1/ })).toContainText('0 of 30 scored');
  await openScoring(page);
  await expect(page.getByText('Student 1 of 30')).toBeVisible();
  await expect(page.getByText('Practice class: these students are made up.')).toBeVisible();

  const first = await stored(page);
  const names: string[] = first.entries.map((e: any) => e.student.name);
  const { criteria } = first.rubric;
  await expect(roster(page)).toHaveCount(30);
  await expect(current(page)).toBeFocused();

  // The first student: a level for each criterion, a comment from the bank and one of her own.
  for (let i = 0; i < criteria.length; i++) await page.keyboard.press('3');
  await expect(roster(page).first()).toContainText('Scored');
  await expect(student(page, names[0]!)).toContainText('75%');
  await page.keyboard.press('/');
  const picker = page.getByRole('combobox');
  await expect(picker).toBeFocused();
  // Escape goes back to where she was.
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(current(page)).toBeFocused();
  await page.keyboard.press('/');
  await page.keyboard.type('hypothesis');
  await page.keyboard.press('Enter');
  await expect(current(page)).toBeFocused();
  await expect(current(page).getByRole('textbox')).toHaveValue(new RegExp(`^${first.entries[0].student.preferredName || names[0]!.split(' ')[0]}`));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('c');
  const overall = page.getByRole('textbox', { name: 'Overall comment' });
  await expect(overall).toBeFocused();
  // Digits and letters in a comment choose nothing.
  await page.keyboard.type('Use 2 controls, then 1 more. cmel/n', { delay: 5 });
  await page.keyboard.press('Escape');
  await expect(current(page)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.getByText('Student 2 of 30')).toBeVisible();
  for (let i = 0; i < criteria.length; i++) await page.keyboard.press('4');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Student 3 of 30')).toBeVisible();
  for (let i = 0; i < criteria.length; i++) await page.keyboard.press('2');
  await page.keyboard.press('Shift+Enter');
  await expect(page.getByText('Student 2 of 30')).toBeVisible();
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await stored(page)).entries.slice(0, 3).map((e: any) => [e.status, e.percent])).toEqual([
    ['scored', 75],
    ['scored', 100],
    ['scored', 50],
  ]);
  const [one] = (await stored(page)).entries;
  expect(one.comments.map((c: any) => [c.criterionId === null, c.commentId !== null])).toEqual([[false, true], [true, false]]);
  expect(one.comments[1].text).toBe('Use 2 controls, then 1 more. cmel/n');

  // Missing, excused, late and clearing, by their keys.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('m');
  await expect(roster(page).nth(2)).toContainText('Missing');
  await expect(button(page, 'Missing M')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('m');
  await expect(roster(page).nth(2)).toContainText('Scored');
  await page.keyboard.press('e');
  await page.keyboard.press('l');
  await expect(roster(page).nth(2)).toContainText('Excused · Late');
  await page.keyboard.press('e');
  await page.keyboard.press('l');
  await page.keyboard.press('0');
  await expect(roster(page).nth(2)).toContainText('Part scored');
  await page.keyboard.press('1');
  await expect(roster(page).nth(2)).toContainText('Scored');

  // After a click on Late, Enter still goes to the next student.
  await button(page, 'Late L').click();
  await expect(current(page)).toBeFocused();
  await button(page, 'Late L').click();

  await page.keyboard.press('n');
  const note = page.getByRole('region', { name: `Note about ${names[2]}` });
  await expect(note).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);

  // The bell rings while she is on the fourth student.
  await page.keyboard.press('Enter');
  await expect(page.getByText('Student 4 of 30')).toBeVisible();
  await page.keyboard.press('3');
  await page.keyboard.press('2');
  await page.keyboard.press('c');
  await page.keyboard.type('Label the wells', { delay: 5 });
  await page.waitForTimeout(1000);
  await app.evaluate(() => (globalThis as any).__thTest.setIdleSeconds(901));
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await app.evaluate(() => (globalThis as any).__thTest.setIdleSeconds(0));
  await unlock(page, PASSCODE);
  await openScoring(page);
  await expect(page.getByText('Student 4 of 30')).toBeVisible();
  await expect(current(page).getByRole('heading')).toContainText(criteria[2].name);
  await expect(current(page).getByRole('textbox')).toHaveValue('Label the wells');
  for (const [i, points] of [3, 2].entries()) {
    await expect(criterion(page, new RegExp(criteria[i].name)).getByRole('button', { name: new RegExp(`^${points} points`) })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }

  // Leaving it by pressing Lock at once loses nothing either.
  await current(page).getByRole('textbox').fill('Label the wells first.');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  expect((await stored(page)).entries[3].comments[0].text).toBe('Label the wells first.');
  expect(problems).toEqual([]);
});

test('a key pressed as soon as the sheet opens stays with that student', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { page } = ctx;
  await openScoring(page);
  await expect(current(page)).toBeFocused();
  await page.keyboard.press('m');
  await expect(roster(page).first()).toContainText('Missing');
  await expect(page.getByText('Student 1 of 30')).toBeVisible();
  await page.keyboard.press('m');
  await expect(roster(page).first()).toContainText('Not scored');
  await expect(page.getByText('Student 1 of 30')).toBeVisible();
});

test('comments are saved to the bank and deleted, and a score that cannot be saved is put back', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { app, page } = ctx;
  await openScoring(page);

  await button(page, 'Write a comment C').click();
  const box = current(page).getByRole('textbox');
  await expect(box).toBeFocused();
  await page.keyboard.type('Draw the table before you start.');
  await button(page, 'Save to the bank').click();
  const form = page.getByRole('form', { name: 'Save to the bank' });
  await expect(form.getByLabel('Topic')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Save to the bank')).toBeFocused();
  await button(page, 'Save to the bank').click();
  await form.getByLabel('Kind').selectOption('Next step');
  await form.getByLabel('Topic').fill('Tables');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await expect(current(page)).toBeFocused();
  expect((await invoke(page, 'comments:list')).map((c: any) => c.topic)).toContain('Tables');

  await button(page, 'Delete').click();
  await button(page, 'Delete comment').click();
  await expect(box).toHaveCount(0);
  await expect(current(page)).toBeFocused();
  await expect.poll(async () => (await stored(page)).entries[0].comments).toEqual([]);

  // An empty one that she leaves is gone.
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);

  // Also when she leaves it by clicking a level below it, and the click still counts.
  await page.keyboard.press('c');
  await expect(box).toBeFocused();
  const next = page.locator('.grade-score-row[data-row="1"]');
  await next.getByRole('button', { name: /^3 points/ }).click();
  await expect(next.getByRole('button', { name: /^3 points/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.grade-given')).toHaveCount(0);
  await expect(current(page)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(current(page)).toHaveAttribute('data-row', '0');

  await failWith(app, 'scores:setLevel', 'The disk is full.');
  await page.keyboard.press('4');
  await expect(page.getByRole('alert')).toHaveText(/^The change for .+ was not saved\. The disk is full\.$/);
  await expect(page.locator('.grade-score-row[data-row="0"] button[aria-pressed="true"]')).toHaveCount(0);
  // It stays while she goes on with other things, until she dismisses it.
  await page.keyboard.press('l');
  await expect(roster(page).first()).toContainText('Late');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await button(page, 'Dismiss').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an assignment is written, changed and deleted, and its rubric takes only wording once scored', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const problems = watchLog(page);
  await goTo(page, 'Grading');
  await button(page, 'New assignment').click();
  await expect(page.getByText('Add a class in Classes', { exact: false })).toBeVisible();

  await loadPractice(page);
  await goTo(page, 'Today');
  await goTo(page, 'Grading');
  await button(page, 'New assignment').click();
  const form = page.getByRole('form', { name: 'New assignment' });
  await expect(form.getByLabel('Title')).toBeFocused();
  await form.getByLabel('Title').fill('Aa poster');
  await form.getByLabel('Date').fill('2030-01-08');
  await form.getByLabel(/Period 1/).check();
  await form.getByRole('button', { name: 'Create assignment' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choose a rubric.');
  await form.getByLabel('Rubric').selectOption({ label: 'Lab report (draft)' });
  await form.getByRole('button', { name: 'Create assignment' }).click();
  const row = page.getByRole('listitem', { name: 'Aa poster' });
  await expect(row.getByRole('link', { name: /Period 1.*0 of 30 scored/ })).toBeVisible();

  await button(page, 'Edit Aa poster').click();
  const edit = page.getByRole('form', { name: 'Edit assignment' });
  await edit.getByLabel(/Period 2/).check();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByRole('link')).toHaveCount(2);
  await expect(button(page, 'Edit Aa poster')).toBeFocused();

  // From scoring to the assignment's own rubric and back. With a score, only the wording can change.
  await row.getByRole('link', { name: /Period 1/ }).click();
  const editRubric = page.getByRole('link', { name: 'Edit rubric' });
  await editRubric.click();
  await expect(page.getByText('This is the copy for the assignment “Aa poster”.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add criterion' })).toBeVisible();
  // A change of structure that is typed and left, before there is a score.
  const weight = page.getByRole('group', { name: 'Criterion 1' }).getByLabel('Weight');
  await weight.fill('3');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await goTo(page, 'Grading');
  await row.getByRole('link', { name: /Period 1/ }).click();
  await expect(current(page)).toBeFocused();
  await page.keyboard.press('4');
  await expect(roster(page).first()).toContainText('Part scored');
  await editRubric.click();
  const notice = page.getByRole('region', { name: 'Not saved yet' });
  await expect(notice).toContainText('Scores have been added since you began');
  await expect(page.getByText('Scores exist, so only the wording can change.')).toBeVisible();
  await expect(weight).toHaveValue('1');
  await expect(weight).not.toBeEditable();
  await expect(page.getByRole('button', { name: /^(Add|Remove) / })).toHaveCount(0);
  await page.locator('.back').getByRole('link', { name: 'Scoring' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Aa poster' })).toBeVisible();
  // It is still there until she discards it.
  await editRubric.click();
  await notice.getByRole('button', { name: 'Discard these changes' }).click();
  await button(page, 'Discard changes').click();
  await expect(notice).toHaveCount(0);
  await page.getByRole('group', { name: 'Criterion 1' }).getByLabel('Name').fill('Question');
  await button(page, 'Save').click();
  await expect(criterion(page, /^Question/)).toBeVisible();

  await page.locator('.back').getByRole('link', { name: 'Assignments' }).click();
  await button(page, 'Edit Aa poster').click();
  await edit.getByLabel(/Period 1/).uncheck();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByRole('alert')).toHaveText(/Period 1.* has work on this assignment, so it cannot be taken off\./);
  await edit.getByRole('button', { name: 'Cancel' }).click();

  await button(page, 'Delete Aa poster').click();
  await button(page, 'Keep it').click();
  await expect(button(page, 'Delete Aa poster')).toBeFocused();
  await button(page, 'Delete Aa poster').click();
  await button(page, 'Delete assignment').click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Grading' })).toBeFocused();
  expect(problems).toEqual([]);
});
