import { app } from 'electron';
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
};

// Zero until a test says otherwise, so that an untouched test machine never locks the app by itself.
let idleSeconds = 0;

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
      }
    : null;

if (testHooks) Object.assign(globalThis, { __thTest: testHooks });

/** The idle time as the tests have it, or null to use the real one. */
export const idleSecondsOverride = (): number | null => (testHooks ? idleSeconds : null);

/** With TH_TEST_EXTRA_MIGRATION=1, one migration more than this version has, to make data from a "newer" one. */
export function testMigrations(): Migration[] | undefined {
  if (!testHooks || process.env.TH_TEST_EXTRA_MIGRATION !== '1') return undefined;
  return [...MIGRATIONS, { version: latestVersion() + 1, name: 'test', up() {} }];
}
