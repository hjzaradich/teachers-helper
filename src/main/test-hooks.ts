import { app } from 'electron';

// What end-to-end tests can read and set, as globalThis.__thTest.
type TestHooks = {
  openExternalCalls: string[];
  printCalls: number;
  nextFolderPick: string | null;
  setIdleSeconds(n: number): void;
};

let idleSeconds: number | null = null;

/** Null except in an unpackaged app started by the tests. */
export const testHooks: TestHooks | null =
  process.env.TH_E2E === '1' && !app.isPackaged
    ? {
        openExternalCalls: [],
        printCalls: 0,
        nextFolderPick: null,
        setIdleSeconds: (n) => (idleSeconds = n),
      }
    : null;

if (testHooks) Object.assign(globalThis, { __thTest: testHooks });

/** The idle time a test has set, or null to use the real one. */
export const idleSecondsOverride = (): number | null => idleSeconds;
