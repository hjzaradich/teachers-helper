import type { ElectronApplication, Page } from '@playwright/test';
import { sampleLab } from '../src/main/handoff/fixtures';
import { labDraftJob } from '../src/main/handoff/lab-draft';
import { addDraft, addJob, decideDraft, makeBatch, markJob, newJobId } from '../src/main/features/handoff/store';
import { resolvePaths } from '../src/main/paths';
import type { Db } from '../src/main/vault/db';
import { Vault } from '../src/main/vault/vault';
import { completeFirstRun, expect, goTo, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const open = (page: Page, address: string) => page.evaluate((to) => { window.location.hash = to; }, address);
const sidebarLink = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Claude drafts', exact: true });

/** Writes to the data of an app that is not running, the way the app itself does. */
async function write(userDataDir: string, documentsDir: string, fn: (db: Db) => void): Promise<void> {
  const vault = new Vault(resolvePaths(userDataDir, documentsDir));
  expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
  vault.write(fn, []);
  await vault.lock();
}

/** A lab that was asked for and has come back. */
function receiveLab(db: Db): string {
  const now = new Date();
  const input = {
    unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
    equipment: [], budgetPerGroup: null, notes: '',
  };
  const job = labDraftJob(newJobId(), 'Foam lab', input);
  addJob(db, { ask: { type: 'lab-draft', unitId: null, input }, job, files: [] }, now);
  makeBatch(db, [job.id], '/hand-off', now);
  markJob(db, job.id, 'answered', now);
  return addDraft(db, { jobId: job.id, content: sampleLab(), note: '' }, now);
}

/** Has the app answer as if the drafts had changed, and tell its windows so. */
const setDrafts = (app: ElectronApplication, states: string[]) =>
  app.evaluate(({ ipcMain, BrowserWindow }, all) => {
    ipcMain.removeHandler('drafts:list');
    ipcMain.handle('drafts:list', () => ({
      ok: true,
      value: all.map((state, i) => ({ id: String(i), type: 'lab-draft', title: 'Foam', unitName: null, receivedAt: '', state })),
    }));
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['claude_draft'] });
  }, states);

test('each screen of the hand-off has its place, one heading with focus, and says what will be there', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  const places = [
    ['/claude-drafts', 'Claude drafts', 'Claude drafts'],
    ['/claude-drafts/ask/lab-draft', 'Ask Claude for a lab', 'Claude drafts'],
    ['/claude-drafts/ask/rubric-draft?unit=u1', 'Ask Claude for a rubric', 'Claude drafts'],
    ['/claude-drafts/ask/slide-deck?outline=o1', 'Ask Claude for slides', 'Claude drafts'],
    ['/teaching/outlines/o1', 'Lesson outline', 'Teaching'],
    ['/teaching/questions/q1', 'Question set', 'Teaching'],
  ] as const;
  for (const [address, title, area] of places) {
    await open(page, address);
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(title);
    await expect(heading).toBeFocused();
    await expect(page.locator('main .help').first()).toHaveText(/^[A-Z].*\.$/);
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: area, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  await open(page, '/claude-drafts/d1');
  await expect(page.getByRole('heading', { level: 1, name: 'Draft from Claude' })).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('That draft is no longer there.');
  for (const nowhere of ['/claude-drafts/ask', '/claude-drafts/ask/poem', '/claude-drafts/d1/more']) {
    await open(page, nowhere);
    await expect(page).toHaveURL(/#\/claude-drafts$/);
  }
});

test('the lab list leads by keyboard to asking Claude for a lab', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await open(page, '/teaching/labs');
  await page.getByRole('link', { name: 'Ask Claude for a lab' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Ask Claude for a lab' })).toBeFocused();
});

test('the page of a unit has a place for its plans, and leads to asking Claude for a lab for it', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { page } = ctx;
  await goTo(page, 'Teaching');
  for (const [field, name] of [['New course', 'Biology'], ['New unit in Biology', 'Enzymes']]) {
    await page.getByLabel(field).fill(name);
    await page.getByLabel(field).press('Enter');
  }
  await page.getByRole('link', { name: 'Enzymes', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Enzymes' })).toBeVisible();
  const unitId = new URL(page.url()).hash.split('/').at(-1)!;
  await expect(page.getByRole('region', { name: 'Outlines and questions' })).toBeVisible();
  await page.getByRole('link', { name: 'Ask Claude for a lab' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ask Claude for a lab' })).toBeFocused();
  expect(new URL(page.url()).hash).toBe(`#/claude-drafts/ask/lab-draft?unit=${unitId}`);
});

test('Today and the sidebar show the drafts that wait, and only those', async ({ launchApp, relaunch, appProcess, userDataDir, documentsDir }) => {
  const first = await launchApp(); await completeFirstRun(first, PASSCODE);
  await expect(sidebarLink(first.page)).toHaveText('Claude drafts');
  await expect(first.page.getByText(/from Claude/)).toHaveCount(0);

  await Promise.all(appProcess.running.splice(0).map((app) => app.close()));
  await write(userDataDir, documentsDir, (db) => {
    receiveLab(db);
    decideDraft(db, receiveLab(db), { state: 'discarded' }, new Date());
  });
  const { page } = await relaunch(); await unlock(page, PASSCODE);
  await expect(sidebarLink(page)).toHaveText(/^Claude drafts\s*1$/, { useInnerText: true });
  await expect(sidebarLink(page)).toHaveAccessibleDescription('1 waiting');
  await page.getByRole('link', { name: '1 draft from Claude is waiting' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Claude drafts' })).toBeFocused();
  await goTo(page, 'Today');

  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expect(page.getByText('Claude drafts')).toHaveCount(0);
});

test('the sidebar follows when the main process says that drafts changed', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await setDrafts(app, ['waiting', 'approved', 'waiting', 'discarded']);
  await expect(sidebarLink(page)).toHaveAccessibleDescription('2 waiting');
  await setDrafts(app, ['approved']);
  await expect(sidebarLink(page)).toHaveText('Claude drafts');
});

test('Today follows too', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, PASSCODE);
  const { app, page } = ctx;
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const value = {
      today: '2027-01-08', topThree: [], due: [], prep: [], later: [], done: [], checklists: [],
      school: { answered: 0, total: 0 }, drafts: 2, backup: null,
    };
    ipcMain.removeHandler('today:get');
    ipcMain.handle('today:get', () => ({ ok: true, value }));
    BrowserWindow.getAllWindows()[0].webContents.send('data:changed', { tables: ['claude_draft'] });
  });
  await expect(page.getByRole('link', { name: '2 drafts from Claude are waiting' })).toBeVisible();
});
