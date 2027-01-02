import type { Page } from '@playwright/test';
import { completeFirstRun, expect, failWith, goTo, lastNotes, loadPractice, test, unlock } from './fixtures';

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
  await page.locator('.back').getByRole('link', { name: 'Back to scoring' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Aa poster' })).toBeVisible();
  // It is still there until she discards it.
  await editRubric.click();
  await notice.getByRole('button', { name: 'Discard these changes' }).click();
  await button(page, 'Discard changes').click();
  await expect(notice).toHaveCount(0);
  await page.getByRole('group', { name: 'Criterion 1' }).getByLabel('Name').fill('Question');
  await button(page, 'Save').click();
  await expect(criterion(page, /^Question/)).toBeVisible();

  await page.locator('.back').getByRole('link', { name: 'Back to assignments' }).click();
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

/** Everything on the page that could hold a name: the HTML with its attributes, and what is in the fields. */
const onThePage = async (page: Page) =>
  (await page.content()) +
  (await page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>('input, textarea')].map((field) => field.value).join('\n'),
  ));

/** The names of the class that stand on the page: full, preferred, first or last. */
const namesOnThePage = async (page: Page, sheet: any) => {
  const text = await onThePage(page);
  return sheet.entries
    .flatMap(({ student }: any) => [student.name, student.preferredName, ...student.name.split(' ')])
    .filter((name: string) => name && new RegExp(`(?<![\\p{L}-])${name}(?![\\p{L}-])`, 'u').test(text));
};

const toggle = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const rows = (page: Page) => page.locator('.grade-by-criterion .grade-score-row');

test('with names hidden there is no name on the page, and what she types is stored with the name', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { page } = ctx;
  const problems = watchLog(page);
  await openScoring(page);
  const sheet = await stored(page);
  const [first, second] = sheet.entries.map((e: any) => e.student);
  const called = first.preferredName || first.name.split(' ')[0];
  await expect(current(page)).toBeFocused();

  // One comment with the student's own name, and one that names a classmate.
  await page.keyboard.press('c');
  await page.keyboard.type(`${first.name}, see me.`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('c');
  await page.keyboard.type(`Worked with ${second.name}.`);
  await page.keyboard.press('Escape');
  expect(await namesOnThePage(page, sheet)).not.toEqual([]);

  await toggle(page, 'Hide names').click();
  await expect(toggle(page, 'Hide names')).toHaveAttribute('aria-pressed', 'true');
  await expect(current(page)).toBeFocused();
  await expect(page.getByRole('heading', { level: 2, name: first.code })).toBeVisible();
  // The order is not that of the class.
  const codes = sheet.entries.map((e: any) => e.student.code);
  const shown = await page.locator('.grade-roster button > span:first-child').allInnerTexts();
  const order = shown.map((text) => text.replace('▸ ', '').trim());
  expect([...order].sort()).toEqual([...codes].sort());
  expect(order).not.toEqual(codes);
  expect(await namesOnThePage(page, sheet)).toEqual([]);

  const boxes = page.getByRole('textbox');
  await expect(boxes).toHaveCount(1);
  await expect(boxes).toHaveValue('{name}, see me.');
  await expect(page.getByText('This comment names a classmate. Show names to read it.')).toBeVisible();
  await boxes.click();
  await boxes.press('End');
  await page.keyboard.type(' Bring it, {name}.');
  await expect.poll(async () => (await stored(page)).entries[0].comments[0].text).toBe(
    `${first.name}, see me. Bring it, ${called}.`,
  );
  await page.keyboard.press('Escape');
  await expect(boxes).toHaveValue('{name}, see me. Bring it, {name}.');

  // A note names the student, so there is none.
  await expect(button(page, 'Note N')).toBeDisabled();
  await page.keyboard.press('n');
  await expect(page.locator('.grade-note')).toHaveCount(0);
  await expect(page.getByText('N note is off while names are hidden', { exact: false })).toBeVisible();

  await page.keyboard.press('/');
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(page.getByRole('option').first()).toContainText('{name}');
  expect(await namesOnThePage(page, sheet)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByText(/students are still to score/).click();
  expect(await namesOnThePage(page, sheet)).toEqual([]);

  // A change that fails, and the other way of scoring.
  await failWith(ctx.app, 'scores:setLate', 'The disk is full.');
  await page.keyboard.press('l');
  await expect(page.getByRole('alert')).toHaveText(`The change for ${first.code} was not saved. The disk is full.`);
  await toggle(page, 'By criterion').click();
  await expect(rows(page)).toHaveCount(30);
  await expect(current(page)).toBeFocused();
  await expect(current(page)).toHaveAccessibleName(first.code);
  expect(await namesOnThePage(page, sheet)).toEqual([]);

  // The switch stays on over a lock, and goes back and forth without storing {name}.
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await openScoring(page);
  await expect(toggle(page, 'Hide names')).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle(page, 'By criterion')).toHaveAttribute('aria-pressed', 'true');
  await toggle(page, 'Hide names').click();
  await expect(current(page)).toHaveAccessibleName(first.name);
  expect(JSON.stringify((await stored(page)).entries[0].comments)).not.toContain('{name}');
  expect(problems.filter((p) => !p.includes('The disk is full.'))).toEqual([]);
});

test('a criterion is scored down the class with one key each, and Final locks the class', async ({ launchApp }) => {
  test.slow();
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { page } = ctx;
  const problems = watchLog(page);
  await openScoring(page);
  const sheet = await stored(page);
  const { assignmentId, classId } = sheet;
  const [criterionOne, criterionTwo] = sheet.rubric.criteria;
  const ids = sheet.entries.map((e: any) => e.student.id);
  // The third is marked missing beforehand, and is passed over.
  await invoke(page, 'scores:setStatus', { assignmentId, studentId: ids[2], status: 'missing' });
  await expect(roster(page).nth(2)).toContainText('Missing');

  await toggle(page, 'By criterion').click();
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(criterionOne.name) })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Levels' }).getByRole('listitem')).toHaveCount(criterionOne.levels.length);
  await expect(current(page)).toBeFocused();
  for (let i = 0; i < 29; i++) await page.keyboard.press('3');
  await expect(current(page)).toHaveAttribute('data-student', ids[29]);
  await expect.poll(async () => (await stored(page)).entries.map((e: any) => Object.keys(e.levels).length)).toEqual(
    ids.map((_: string, i: number) => (i === 2 ? 0 : 1)),
  );

  // ↑, → and 0 keep their row, and Enter skips.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(criterionTwo.name) })).toBeVisible();
  await expect(current(page)).toHaveAttribute('data-student', ids[29]);
  for (let i = 0; i < 29; i++) await page.keyboard.press('ArrowUp');
  await expect(current(page)).toHaveAttribute('data-student', ids[0]);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(current(page)).toHaveAttribute('data-student', ids[3]);
  await page.keyboard.press('4');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('0');
  await expect(current(page)).toHaveAttribute('data-student', ids[3]);
  await expect.poll(async () => Object.keys((await stored(page)).entries[3].levels).length).toBe(1);

  // Delete pressed in another student's row, and kept: the next key is for that student.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('c');
  await page.keyboard.type('Units.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowUp');
  await expect(current(page)).toHaveAttribute('data-student', ids[3]);
  const below = page.locator(`.grade-score-row[data-student="${ids[4]}"]`);
  await below.getByRole('button', { name: 'Delete' }).click();
  await button(page, 'Keep it').click();
  await expect(current(page)).toHaveAttribute('data-student', ids[4]);
  await page.keyboard.press('2');
  await expect.poll(async () => Object.keys((await stored(page)).entries[4].levels).length).toBe(2);
  expect(Object.keys((await stored(page)).entries[3].levels)).toHaveLength(1);
  await below.getByRole('button', { name: 'Delete' }).click();
  await button(page, 'Delete comment').click();
  await page.keyboard.press('ArrowUp');
  await expect(current(page)).toHaveAttribute('data-student', ids[3]);

  // By student shows the same student and criterion.
  await page.keyboard.press('c');
  await page.keyboard.type('Label the axes.');
  await page.keyboard.press('Escape');
  await toggle(page, 'By student').click();
  await expect(page.getByText('Student 4 of 30')).toBeVisible();
  await expect(current(page).getByRole('heading')).toContainText(criterionTwo.name);

  await button(page, 'Mark as final').click();
  const final = page.getByRole('region', { name: 'Final' });
  await expect(final.getByRole('alert')).toHaveText('29 students are still to score.');
  await final.getByRole('button', { name: sheet.entries[5].student.name }).click();
  await expect(page.getByText('Student 6 of 30')).toBeVisible();
  await expect(current(page)).toBeFocused();
  await expect(current(page).getByRole('heading')).toContainText(criterionTwo.name);
  await toggle(page, 'By criterion').click();
  await final.getByRole('button', { name: sheet.entries[6].student.name }).click();
  await expect(current(page)).toHaveAttribute('data-student', ids[6]);
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(criterionTwo.name) })).toBeVisible();
  await toggle(page, 'By student').click();
  await final.getByRole('button', { name: sheet.entries[3].student.name }).click();

  for (const studentId of ids.filter((_: string, i: number) => i !== 2)) {
    await invoke(page, 'scores:setStatus', { assignmentId, studentId, status: 'excused' });
  }
  await expect(roster(page).last()).toContainText('Excused');
  await expect(final.getByRole('alert')).toHaveText('29 students are still to score.');
  // Marked at once after typing: what is typed is stored first.
  await page.getByRole('textbox').fill('Label both axes.');
  await button(page, 'Mark as final').click();
  await expect(final.getByText('✓ Final.')).toBeVisible();
  expect((await stored(page)).entries[3].comments[0].text).toBe('Label both axes.');

  // Nothing can be changed, and moving around works.
  const before = await stored(page);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Label both axes.')).toBeVisible();
  await expect(button(page, 'Missing M')).toBeDisabled();
  await expect(button(page, 'Write a comment C')).toHaveCount(0);
  await expect(button(page, 'Save to the bank')).toBeVisible();
  await roster(page).nth(3).click();
  await expect(current(page)).toBeFocused();
  for (const key of ['3', '0', 'Backspace', 'm', 'e', 'l', 'c', '/']) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Student 5 of 30')).toBeVisible();
  await toggle(page, 'By criterion').click();
  await expect(current(page)).toBeFocused();
  for (const key of ['3', '0', 'm', 'e', 'l', 'c', '/']) await page.keyboard.press(key);
  await page.keyboard.press('ArrowUp');
  await expect(current(page)).toHaveAttribute('data-student', ids[3]);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Label both axes.')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);

  await button(page, 'Reopen').click();
  await expect(
    page.getByRole('alertdialog', {
      name: 'Reopening takes these scores out of slips, exports and conference sheets until it is final again.',
    }),
  ).toBeVisible();
  await button(page, 'Keep it final').click();
  await expect(button(page, 'Reopen')).toBeFocused();
  await button(page, 'Reopen').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' }).click();
  await expect(button(page, 'Mark as final')).toBeFocused();
  await expect(page.getByRole('textbox')).toHaveCount(1);
  expect((await stored(page)).final).toBe(false);
  expect((await invoke(page, 'scores:get', { assignmentId, classId })).final).toBe(false);

  await button(page, 'Mark as final').click();
  await expect(final.getByText('✓ Final.')).toBeVisible();
  await failWith(ctx.app, 'scores:setFinal', 'The disk is full.');
  await button(page, 'Reopen').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' }).click();
  await expect(final.getByRole('alert')).toHaveText('The disk is full.');
  await expect(button(page, 'Reopen')).toBeFocused();
  expect(problems).toEqual([]);
});

test('a key held down changes one thing only, in both ways of scoring', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { page } = ctx;
  await openScoring(page);
  await expect(current(page)).toBeFocused();
  // A second down without an up is what a held key sends.
  const hold = async (key: string) => {
    await page.keyboard.down(key);
    await page.keyboard.down(key);
    await page.keyboard.down(key);
    await page.keyboard.up(key);
  };
  const first = async () => (await stored(page)).entries[0];

  await hold('3');
  await hold('l');
  await expect.poll(async () => (await first()).late).toBe(true);
  expect(Object.keys((await first()).levels)).toHaveLength(1);
  await hold('m');
  await expect.poll(async () => (await first()).status).toBe('missing');

  await toggle(page, 'By criterion').click();
  await expect(current(page)).toBeFocused();
  await hold('e');
  await expect.poll(async () => (await first()).status).toBe('excused');
  await hold('l');
  await expect.poll(async () => (await first()).late).toBe(false);
});

test('a note written while scoring can be taken back, in both ways of scoring', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { page } = ctx;
  await openScoring(page);
  const { id } = (await stored(page)).entries[0].student;
  const earlier = (await lastNotes(page, id)).length;
  const words = page.getByRole('textbox', { name: 'Note', exact: true });
  const saveAndUndo = async () => {
    await expect(current(page)).toBeFocused();
    await page.keyboard.press('n');
    await words.fill('Labeled every well');
    await button(page, 'Save note').click();
    await expect(page.getByText('Note saved.')).toBeInViewport();
    await expect(current(page)).toBeFocused();
    expect(await lastNotes(page, id)).toHaveLength(earlier + 1);
    await button(page, 'Undo').click();
    await expect(words).toBeFocused();
    await expect(words).toHaveValue('Labeled every well');
    expect(await lastNotes(page, id)).toHaveLength(earlier);
    await button(page, 'Cancel').click();
    await button(page, 'Discard').click();
  };
  await saveAndUndo();
  await toggle(page, 'By criterion').click();
  await saveAndUndo();
});

test('Undo of a note stays at the criterion she has gone on to', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { page } = ctx;
  await openScoring(page);
  const second = (await stored(page)).rubric.criteria[1];
  await toggle(page, 'By criterion').click();
  await expect(current(page)).toBeFocused();
  const who = (await current(page).getAttribute('data-student'))!;
  await page.keyboard.press('n');
  await page.getByRole('textbox', { name: 'Note', exact: true }).fill('Labeled every well');
  await button(page, 'Save note').click();
  await expect(current(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  const title = page.getByRole('heading', { level: 2, name: new RegExp(second.name) });
  await expect(title).toBeVisible();
  await button(page, 'Undo').click();
  await expect(page.getByRole('textbox', { name: 'Note', exact: true })).toHaveValue('Labeled every well');
  await expect(current(page)).toHaveAttribute('data-student', who);
  await expect(title).toBeVisible();
});

test('a change lost after she has left says that the student is made up', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const { app, page } = ctx;
  await openScoring(page);
  const { name } = (await stored(page)).entries[0].student;
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('scores:setLevel');
    ipcMain.handle('scores:setLevel', async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return { ok: false, message: 'The disk is full.' };
    });
  });
  await expect(current(page)).toBeFocused();
  await page.keyboard.press('3');
  await goTo(page, 'Settings');
  const banners = page.locator('.banners');
  await expect(banners).toContainText(`The change for ${name} was not saved. The disk is full.`);
  await expect(banners.getByText('Practice class: these students are made up.')).toBeVisible();
  await goTo(page, 'Today');
  await button(page, 'Lock').click();
  await unlock(page, PASSCODE);
  await expect(banners.getByText('Practice class: these students are made up.')).toHaveCount(0);
});
