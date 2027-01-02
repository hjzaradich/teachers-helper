// From a note in passing to a page for the family, and back to nothing. Everything here is real: the made-up
// practice class, the files and every channel.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { decryptBytes } from '../src/main/crypto/envelope';
import { parseKeyFile, unlockWithPasscode } from '../src/main/crypto/keyfile';
import { Db } from '../src/main/vault/db';
import { completeFirstRun, expect, goTo, lastNotes, lastPdfText, openCapture, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const PRACTICE = 'Practice class: these students are made up.';
const LAB = 'Gel electrophoresis lab report';
const WHO = 'Priya Raman';
const NOTE = 'Explained the gel to her table';
const OWN_COMMENT = 'Say which lane is the ladder.';
const PICTURE = path.resolve(__dirname, '../src/main/content/practice/samples/enzyme-graph.png');

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const invoke = (page: Page, channel: string, payload?: unknown): Promise<any> =>
  page.evaluate(([c, p]) => (window as any).th.invoke(c, p), [channel, payload] as const);
const current = (page: Page) => page.locator('.grade-score-row[aria-current]');

/** What the app and its window complain about from now on. */
function problemsOf({ app, page }: { app: ElectronApplication; page: Page }): string[] {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() !== 'log') problems.push(message.text()); });
  app.process().stderr!.on('data', (text) => { if (/no handler|error occurred in handler|:\w+ failed/i.test(String(text))) problems.push(String(text)); });
  return problems;
}

async function searchBox(page: Page, text: string) {
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type(text);
}

async function openStudent(page: Page) {
  await searchBox(page, WHO);
  await page.getByRole('option', { name: WHO }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: WHO })).toBeVisible();
}

async function openScoring(page: Page) {
  await goTo(page, 'Grading');
  await page.getByRole('listitem', { name: LAB }).getByRole('link', { name: /Period 1/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: LAB })).toBeVisible();
}

async function lockAndUnlock(page: Page) {
  await button(page, 'Lock').click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expect(page.getByText(WHO)).toHaveCount(0);
  await unlock(page, PASSCODE);
}

/** Every row of the data file on the disk, by table, and the file itself as it is once decrypted. */
async function onDisk(userDataDir: string) {
  const keys = unlockWithPasscode(parseKeyFile(readFileSync(path.join(userDataDir, 'vault.keys.json'), 'utf8')), PASSCODE);
  const file = decryptBytes(keys, readFileSync(path.join(userDataDir, 'vault.thdb')), 'vault');
  const db = await Db.open(file);
  const names = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map(({ name }) => name);
  const tables = Object.fromEntries(names.map((name) => [name, db.all(`SELECT * FROM "${name}"`)]));
  db.close();
  return { tables, file: file.toString('utf8') };
}

test('a note and a scored lab report become a printed conference sheet, and the practice class goes without a trace', async ({
  launchApp, userDataDir, documentsDir,
}) => {
  test.setTimeout(180_000);
  const ctx = await launchApp();
  const { app, page } = ctx;
  const problems = problemsOf(ctx);
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  const practice = () => invoke(page, 'practice:status');
  await expect.poll(practice).toEqual({ loaded: true });
  const student = (await invoke(page, 'students:list')).find(({ name }: { name: string }) => name === WHO);

  // In passing: one line, by the shortcut.
  const box = await openCapture(app);
  const line = box.getByLabel('Student, tag, note');
  await line.fill('priya praise explained the gel to her table');
  await expect(box.getByTestId('will-save')).toHaveText(`${WHO}, Period 1 Biology · Praise · ${NOTE}`);
  await expect(box.getByText(PRACTICE)).toBeVisible();
  await line.press('Enter');
  await expect(box.getByTestId('saved')).toHaveText(`Saved for ${WHO}`);
  await line.press('Escape');

  // A whole class from the keyboard. Every student gets a level for each criterion.
  await openScoring(page);
  const roster = page.getByRole('navigation', { name: 'Students' }).getByRole('button');
  const total = await roster.count();
  expect(total).toBe(30);
  const names = (await roster.allInnerTexts()).map((text) => text.replace('▸', '').trim().split('\n')[0]!.trim());
  const criteria = await page.locator('.grade-score-row').count() - 1;
  await expect(page.getByText(PRACTICE)).toBeVisible();
  const fromBank = async (words: string) => {
    await page.keyboard.press('/');
    await expect(page.getByRole('combobox')).toBeFocused();
    await page.keyboard.type(words);
    await page.keyboard.press('Enter');
    await expect(current(page)).toBeFocused();
  };
  const half = Math.floor(total / 2);
  for (const [i, name] of names.entries()) {
    await expect(page.getByText(`Student ${i + 1} of ${total}`)).toBeVisible();
    await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
    if (i === 3) {
      // Away that day.
      await page.keyboard.press('m');
    } else {
      for (let n = 0; n < criteria; n++) await page.keyboard.press(name === WHO ? '4' : '3');
    }
    if (name === WHO) {
      await fromBank('hypothesis is clear');
      await page.keyboard.press('c');
      await page.keyboard.type(OWN_COMMENT);
      await page.keyboard.press('Escape');
    }
    if (i % 10 === 5) await fromBank('distance on a gel');
    if (i === half) {
      // The bell rings in the middle of it.
      await lockAndUnlock(page);
      await openScoring(page);
      await expect(page.getByText(`Student ${i + 1} of ${total}`)).toBeVisible();
      await expect(current(page)).toBeFocused();
    }
    if (i < total - 1) await page.keyboard.press('Enter');
  }
  await expect(page.getByText(/still to score/)).toHaveCount(0);
  await expect(roster.filter({ hasText: 'Scored' })).toHaveCount(total - 1);
  await button(page, 'Mark as final').click();
  await expect(page.getByText('✓ Final.')).toBeVisible();

  await link(page, 'What came up').click();
  const topic = page.getByRole('listitem', { name: 'Distance on a gel' });
  await expect(topic).toContainText('3 students');
  for (const i of [5, 15, 25]) await expect(topic).toContainText(names[i]!);
  await expect(page.getByText(PRACTICE)).toBeVisible();

  // All of it is on one page.
  await openStudent(page);
  await expect(page.getByText(PRACTICE)).toBeVisible();
  const timeline = page.getByRole('list', { name: 'Timeline', exact: true }).getByRole('listitem');
  await expect(timeline.first()).toContainText(NOTE);
  await expect(timeline.first()).toContainText('Praise');
  const score = timeline.filter({ hasText: LAB });
  await expect(score).toContainText('100%');
  await expect(score).toContainText('Priya, your hypothesis is clear');
  await expect(score).toContainText(OWN_COMMENT);
  await expect(score).not.toContainText('Not final yet');
  expect((await lastNotes(page, student.id))[0]).toMatchObject({ text: NOTE, source: 'capture', tag: { name: 'Praise' } });

  const samples = page.getByRole('list', { name: 'Work samples' }).getByRole('group');
  const before = await samples.count();
  await page.getByLabel('Attach work sample').setInputFiles([PICTURE]);
  await expect(samples).toHaveCount(before + 1);
  const added = page.getByRole('group', { name: 'enzyme-graph', exact: true });
  await expect.poll(() => added.getByRole('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  // The sheet for the family, with what she wrote in passing and where it came from.
  await link(page, 'Conference sheet').click();
  const strength = page.getByRole('textbox', { name: 'Strength 1', exact: true });
  await expect(strength).toHaveValue(NOTE);
  await expect(strength).toHaveAccessibleDescription(/^From: Praise note, /);
  const from = await page.getByRole('textbox', { name: /^Strength/ }).evaluateAll((all) => all.map((each) => (each as HTMLTextAreaElement).value));
  expect(from[1]).toContain('Priya, your hypothesis is clear');
  await page.getByRole('textbox', { name: 'Next goal' }).fill('Label every lane of the gel.');
  await lockAndUnlock(page);
  await openStudent(page);
  await link(page, 'Conference sheet').click();
  await expect(strength).toHaveValue(NOTE);
  await expect(page.getByRole('textbox', { name: 'Next goal' })).toHaveValue('Label every lane of the gel.');
  await expect(button(page, 'Print')).toBeDisabled();
  await button(page, 'Approve').click();
  await button(page, 'Print').click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__thTest.pdfs.map((pdf: any) => pdf.to))).toEqual(['printer']);
  const paper = (await lastPdfText(app)).replace(/\s+/g, ' ');
  for (const part of [WHO, NOTE, 'Label every lane of the gel.', 'enzyme-graph', PRACTICE]) expect(paper).toContain(part);
  expect(paper).not.toContain('Praise note');

  // Out as ordinary files.
  await app.evaluate((_, dir) => { (globalThis as any).__thTest.nextFolderPick = dir; }, documentsDir);
  await goTo(page, 'Settings');
  await page.getByLabel('Passcode', { exact: true }).fill(PASSCODE);
  await button(page, 'Choose folder and export').click();
  await expect(button(page, 'Show in Finder')).toBeVisible();
  const exported = path.join(documentsDir, readdirSync(documentsDir).find((name) => name.startsWith("Teacher's Helper export"))!);
  const pages = readdirSync(path.join(exported, 'students'), { recursive: true, encoding: 'utf8' });
  const own = readFileSync(path.join(exported, 'students', pages.find((name) => name.includes(WHO))!), 'utf8');
  for (const part of [NOTE, LAB, OWN_COMMENT, 'enzyme-graph', PRACTICE]) expect(own).toContain(part);

  // A backup that holds the work samples, which the folder beside the backups then has.
  const backups = path.join(documentsDir, "Teacher's Helper", 'Backups');
  const shared = path.join(backups, 'TH-attachments');
  const made = () => readdirSync(backups).filter((name) => name.startsWith('TH-backup'));
  const earlier = made().length;
  await button(page, 'Back up now').click();
  await expect(page.getByRole('button', { name: 'Restore…' })).toHaveCount(earlier + 1);
  expect(readdirSync(shared).length).toBeGreaterThan(30);

  const madeUp: string[] = [...(await invoke(page, 'students:list')), ...(await invoke(page, 'classes:list'))].map(({ name }) => name);
  expect(madeUp.length).toBeGreaterThan(150);
  await button(page, 'Remove the practice class').click();
  await button(page, 'Remove it').click();
  await expect(page.getByText('The practice class is not loaded.')).toBeVisible();
  // The old backups hold the class until she deletes them. The next backup then clears what only they needed.
  for (const name of made()) rmSync(path.join(backups, name), { recursive: true });
  await button(page, 'Back up now').click();
  await expect.poll(() => made().length).toBe(1);
  await expect.poll(() => (existsSync(shared) ? readdirSync(shared) : [])).toEqual([]);
  expect(readdirSync(path.join(userDataDir, 'attachments'))).toEqual([]);

  // Nothing on any screen, nor by searching.
  await goTo(page, 'Classes');
  await expect(page.getByText('Period 1 Biology')).toHaveCount(0);
  await expect(page.getByText(PRACTICE)).toHaveCount(0);
  await goTo(page, 'Grading');
  await expect(page.getByText('No assignments yet.')).toBeVisible();
  await goTo(page, 'Today');
  await searchBox(page, 'Priya');
  await expect(page.getByRole('option', { name: /Priya/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await searchBox(page, 'Find notes');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Find notes' })).toBeVisible();
  await page.getByLabel('Words in the note or name').fill('gel');
  await expect(page.getByText('No notes found.')).toBeVisible();
  const again = await openCapture(app);
  await again.getByLabel('Student, tag, note').fill('priya praise helped');
  await expect(again.getByText('No student found. Enter saves this as a task.').first()).toBeVisible();
  await again.keyboard.press('Escape');

  // Nor in any table, or between the rows.
  const { tables, file } = await onDisk(userDataDir);
  for (const table of [
    'class', 'student', 'enrolment', 'seat', 'note', 'note_draft', 'contact', 'assignment', 'assignment_class', 'score',
    'criterion_score', 'comment_use', 'sample', 'conference_sheet', 'keep_apart', 'picked', 'group_member', 'draft', 'task',
  ]) {
    expect(tables[table], table).toEqual([]);
  }
  expect([...madeUp, LAB, NOTE, OWN_COMMENT].filter((words) => file.includes(words))).toEqual([]);
  expect(problems).toEqual([]);
});
