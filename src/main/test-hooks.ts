import { app } from 'electron';
import { seededRandom } from '../shared/class-view/test-random';
import type { Random } from '../shared/class-view/pick';
import type { PrintDoc } from './printing/printer';
import { samplePrintDoc } from './printing/sample';
import { latestVersion, MIGRATIONS, type Migration } from './vault/migrations';

// What end-to-end tests can read and set, as globalThis.__thTest.
type TestHooks = {
  openExternalCalls: string[];
  printCalls: number;
  revealCalls: string[];
  nextFolderPick: string | null;
  /** How long a backup can hold up a quit, in place of the real limit. */
  backupLimitMs: number | null;
  setIdleSeconds(n: number): void;
  /** Stops the app's clock at this time. Null starts the real one again. Timers and auto-lock go on as they were. */
  setNow(iso: string | null): void;
  /** Files that would have been opened or shown in Quick Look. */
  openedPaths: string[];
  previewedPaths: string[];
  pdfs: { title: string; base64: string; to: 'printer' | 'file' }[];
  /** Files other than PDFs that would have been saved. */
  files: { title: string; base64: string }[];
  notifications: { title: string; body: string }[];
  /** Makes a PDF of a document with every building block, and adds it to `pdfs`. */
  printSample(landscape?: boolean): Promise<unknown>;
  /** Does what the capture shortcut does. */
  captureShortcut(): void;
  /** The capture window as it looks, a PNG in base64. */
  capturePicture(): Promise<string>;
  /** Makes what is picked by chance the same on every run. Null goes back to chance. */
  setRandom(seed: number | null): void;
  /** True while the app keeps the display awake. Set by what does that. */
  powerBlocked: boolean;
};

// Zero until a test says otherwise, so that an untouched test machine never locks the app by itself.
let idleSeconds = 0;

let stoppedAt: number | null = null;
let afterSetNow = () => {};
let print: (doc: PrintDoc) => Promise<unknown> = async () => {};
let capture: { shortcut(): void; picture(): Promise<string> };
let random: Random | null = null;

/** Null except in an unpackaged app started by the tests. */
export const testHooks: TestHooks | null =
  process.env.TH_E2E === '1' && !app.isPackaged
    ? {
        openExternalCalls: [],
        printCalls: 0,
        revealCalls: [],
        nextFolderPick: null,
        backupLimitMs: null,
        setIdleSeconds: (n) => (idleSeconds = n),
        setNow: (iso) => {
          const time = iso === null ? null : new Date(iso).getTime();
          if (Number.isNaN(time)) throw new Error(`Not a time: ${iso}`);
          stoppedAt = time;
          afterSetNow();
        },
        openedPaths: [],
        previewedPaths: [],
        pdfs: [],
        files: [],
        notifications: [],
        printSample: (landscape) => print({ ...samplePrintDoc(), landscape }),
        captureShortcut: () => capture.shortcut(),
        capturePicture: () => capture.picture(),
        setRandom: (seed) => (random = seed === null ? null : seededRandom(seed)),
        powerBlocked: false,
      }
    : null;

if (testHooks) Object.assign(globalThis, { __thTest: testHooks });

/** The idle time as the tests have it, or null to use the real one. */
export const idleSecondsOverride = (): number | null => (testHooks ? idleSeconds : null);

/** The time as the tests have it, or null to use the real one. */
export const nowOverride = (): Date | null => (stoppedAt === null ? null : new Date(stoppedAt));

/** Calls `fn` whenever a test has set the time. */
export const onSetNow = (fn: () => void): void => void (afterSetNow = fn);

/** What `printSample` prints with. */
export const onPrintSample = (fn: typeof print): void => void (print = fn);

/** What `captureShortcut` and `capturePicture` do. */
export const onCapture = (hooks: typeof capture): void => void (capture = hooks);

/** Chance as the tests have it, or null to use Math.random. */
export const randomOverride = (): Random | null => random;

/** With TH_TEST_EXTRA_MIGRATION=1, one migration more than this version has, to make data from a "newer" one. */
export function testMigrations(): Migration[] | undefined {
  if (!testHooks || process.env.TH_TEST_EXTRA_MIGRATION !== '1') return undefined;
  return [...MIGRATIONS, { version: latestVersion() + 1, name: 'test', up() {} }];
}
