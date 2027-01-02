import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test as base, _electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';

type Ctx = { app: ElectronApplication; page: Page };
type LaunchOptions = { env?: Record<string, string>; args?: string[] };

type Fixtures = {
  userDataDir: string;
  documentsDir: string;
  appProcess: AppProcess;
  launchApp: (opts?: LaunchOptions) => Promise<Ctx>;
  relaunch: (opts?: LaunchOptions) => Promise<Ctx>;
  launchSecondCopy: () => Promise<number>;
};

// How to start the app on this test's folders, and what has been started.
type AppProcess = {
  executablePath: string | undefined; // unset to run the build output
  args: string[];
  env: (extra?: Record<string, string>) => Record<string, string>;
  running: ElectronApplication[];
  copies: ChildProcess[];
  /** What the app has written to its log. */
  log: string[];
};

const projectRoot = path.resolve(__dirname, '..');

// Chromium refuses to sandbox a root process.
const sandboxArgs = process.getuid?.() === 0 ? ['--no-sandbox'] : [];

// A packaged app to test, in place of the build output.
const packagedApp = process.env.TH_APP_PATH ? path.resolve(process.env.TH_APP_PATH) : undefined;

async function useTempDir(prefix: string, use: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  await use(dir);
  await rm(dir, { recursive: true, force: true });
}

async function launch({ executablePath, args, env, running, log }: AppProcess, opts: LaunchOptions = {}): Promise<Ctx> {
  const app = await _electron.launch({ executablePath, args: [...args, ...(opts.args ?? [])], env: env(opts.env) });
  running.push(app);
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (data) => log.push(String(data)));
  return { app, page: await app.firstWindow() };
}

/** GitHub keeps only what is printed, so a failure there says what the app logged and what was on the page. */
async function explainFailure({ running, log }: AppProcess) {
  console.log(`The app's log:\n${log.join('').slice(-6000)}`);
  for (const page of running.flatMap((app) => app.windows())) {
    const shown = await page.locator('body').ariaSnapshot({ timeout: 2000 }).catch(String);
    console.log(`On the page:\n${shown.slice(0, 6000)}`);
  }
}

async function closeAll(running: ElectronApplication[]) {
  // close() resolves at once for an app that has already exited.
  await Promise.all(running.splice(0).map((app) => app.close()));
}

export const test = base.extend<Fixtures>({
  userDataDir: async ({}, use) => useTempDir('th-data-', use),
  documentsDir: async ({}, use) => useTempDir('th-docs-', use),

  appProcess: async ({ userDataDir, documentsDir }, use, testInfo) => {
    const appProcess: AppProcess = {
      executablePath: packagedApp,
      args: packagedApp ? sandboxArgs : [...sandboxArgs, projectRoot],
      env: (extra) => ({
        // Without a UTF-8 locale, Chromium on Linux does not find files with accents in their names.
        LC_ALL: 'C.UTF-8',
        ...(process.env as Record<string, string>),
        TH_USER_DATA_DIR: userDataDir,
        TH_DOCUMENTS_DIR: documentsDir,
        TH_E2E: '1',
        ...extra,
      }),
      running: [],
      copies: [],
      log: [],
    };
    await use(appProcess);
    if (testInfo.status !== testInfo.expectedStatus) await explainFailure(appProcess);
    for (const copy of appProcess.copies) copy.kill('SIGKILL');
    await closeAll(appProcess.running);
  },

  launchApp: async ({ appProcess }, use) => {
    await use((opts) => launch(appProcess, opts));
  },

  relaunch: async ({ appProcess }, use) => {
    await use(async (opts) => {
      await closeAll(appProcess.running);
      return launch(appProcess, opts);
    });
  },

  launchSecondCopy: async ({ appProcess }, use) => {
    // In Node, the electron package exports the path of the program.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronPath = appProcess.executablePath ?? (require('electron') as string);
    await use(
      () =>
        new Promise<number>((resolve, reject) => {
          const copy = spawn(electronPath, appProcess.args, { env: appProcess.env(), stdio: 'ignore' });
          appProcess.copies.push(copy);
          copy.on('error', reject);
          copy.on('exit', (code, signal) =>
            code === null ? reject(new Error(`second copy ended by ${signal}`)) : resolve(code),
          );
        }),
    );
  },
});

// The helpers up to addTask also run on the packaged app, which has no test hooks.

/** Goes through first run and ends on Today. Without `practice` the data starts empty of students. */
export async function completeFirstRun(
  { page }: Ctx,
  passcode: string,
  { practice = false } = {},
): Promise<{ recoveryCode: string }> {
  await page.getByLabel('Passcode', { exact: true }).fill(passcode);
  await page.getByLabel('Type it again').fill(passcode);
  await page.getByRole('button', { name: 'Continue' }).click();
  const recoveryCode = await page.getByTestId('recovery-code').innerText();
  await page.getByLabel('I have printed or written down this code').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Load a practice class of made-up students').setChecked(practice);
  await page.getByRole('button', { name: 'Finish' }).click();
  // Makes the keys, fills the data and saves it all, which a busy machine takes seconds for.
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible({ timeout: 15_000 });
  return { recoveryCode };
}

/** Opens one of the areas in the sidebar. */
export const goTo = (page: Page, label: string): Promise<void> =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label, exact: true }).click();

/** Unlocks with the passcode and ends on Today. */
export async function unlock(page: Page, passcode: string): Promise<void> {
  await page.getByLabel('Passcode', { exact: true }).fill(passcode);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
}

/** Adds a task on Today and waits until it is listed. */
export async function addTask(page: Page, title: string): Promise<void> {
  const field = page.getByLabel('New task');
  await field.fill(title);
  await field.press('Enter');
  await expect(page.getByRole('checkbox', { name: title, exact: true })).toBeVisible();
}

/** Stops the app's clock at a time, as in '2027-01-04T07:30'. Null starts the real one again. */
export const setNow = (app: ElectronApplication, iso: string | null): Promise<void> =>
  app.evaluate((_, time) => (globalThis as any).__thTest.setNow(time), iso);

/** The text of the PDF that was printed or saved last. */
export async function lastPdfText(app: ElectronApplication): Promise<string> {
  const base64: string = await app.evaluate(() => {
    const last = (globalThis as any).__thTest.pdfs.at(-1);
    if (!last) throw new Error('Nothing has been printed');
    return last.base64;
  });
  const { extractText } = await import('unpdf');
  const { text } = await extractText(new Uint8Array(Buffer.from(base64, 'base64')), { mergePages: true });
  return text;
}

/** Makes the main process answer a channel with an error. */
export const failWith = (app: ElectronApplication, channel: string, message: string) =>
  app.evaluate(({ ipcMain }, [name, text]) => {
    ipcMain.removeHandler(name);
    ipcMain.handle(name, () => ({ ok: false, message: text }));
  }, [channel, message]);

/** Loads the made-up practice classes. Only while unlocked. */
export const loadPractice = (page: Page): Promise<void> =>
  page.evaluate(() => (window as any).th.invoke('practice:load'));

/** The notes on a student's timeline, newest first. */
export const lastNotes = (page: Page, studentId: string): Promise<{ text: string; source: string; tag: { name: string } | null }[]> =>
  page.evaluate(
    async (id) =>
      (await (window as any).th.invoke('students:timeline', { id })).flatMap((entry: any) => (entry.kind === 'note' ? [entry.note] : [])),
    studentId,
  );

/** The main window, in the main process. The hidden window of quick capture is there too after first run. */
export const mainWindow = (app: ElectronApplication) => app.browserWindow(app.windows()[0]!);

/**
 * Waits for the hidden window of quick capture, which is made when the data is unlocked. Call it before `page.clock.install`
 * once that is so: the clock goes into every window, and fails on one that is still loading.
 */
export async function captureReady(app: ElectronApplication): Promise<void> {
  const capture = () => app.windows().find((page) => page.url().endsWith('capture.html'));
  await expect.poll(() => capture() !== undefined).toBe(true);
  await capture()!.waitForLoadState('load');
}

/** Shows the capture window, if it is not shown, with the shortcut, and returns its page. */
export async function openCapture(app: ElectronApplication): Promise<Page> {
  const isCapture = (page: Page) => page.url().endsWith('capture.html');
  let page!: Page;
  let isShown = false;
  // It is made anew at a lock: the old one can still be listed for a moment, without its window.
  await expect(async () => {
    page = app.windows().find(isCapture)!;
    isShown = await (await app.browserWindow(page)).evaluate((win) => {
      // The app of a test that runs beside this one shares the screen, and takes the focus when its windows
      // open. Only a click on another window of this app counts as a click elsewhere.
      const hides = win.listeners('blur');
      if (!(win as any).shielded) {
        (win as any).shielded = true;
        win.removeAllListeners('blur');
        // A moment later, as a Mac takes the focus from one window before it gives it to the next.
        win.on('blur', () =>
          setTimeout(() => {
            const focused = (win.constructor as any).getFocusedWindow();
            if (focused && focused !== win) hides.forEach((hide: any) => hide());
          }, 50),
        );
      }
      return win.isVisible();
    });
  }).toPass();
  if (!isShown) await app.evaluate(() => (globalThis as any).__thTest.captureShortcut());
  return page;
}

/** Puts the typing mark after the last character. On a Mac the End key only scrolls, so no key does this everywhere. */
export async function caretAtEnd(field: Locator): Promise<void> {
  await field.focus();
  await field.evaluate((el: HTMLInputElement | HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
}

export { expect };
