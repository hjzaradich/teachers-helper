import type { BrowserWindow } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
import { arrivalNotice } from './arrivals';

const shown = vi.hoisted(() => [] as { body: string; listeners: Map<string, () => void> }[]);
const mac = vi.hoisted(() => ({ show: () => {} }));
vi.mock('electron', () => ({
  app: { isPackaged: true, getName: () => "Teacher's Helper" },
  Notification: class {
    static isSupported = () => true;
    listeners = new Map<string, () => void>();
    body: string;
    constructor(options: { body: string }) {
      this.body = options.body;
    }
    on(event: string, fn: () => void) {
      this.listeners.set(event, fn);
    }
    show() {
      mac.show();
      shown.push(this);
    }
  },
}));

let inFront: boolean | null;
const openMainWindow = vi.fn();
const mainWindow = () => (inFront === null ? null : ({ isFocused: () => inFront } as unknown as BrowserWindow));

beforeEach(() => {
  vi.restoreAllMocks();
  openMainWindow.mockClear();
  shown.length = 0;
  mac.show = () => {};
  inFront = false;
});

it('says once that a draft is ready, and a click opens the window', () => {
  arrivalNotice({ mainWindow, openMainWindow })();
  expect(shown.map(({ body }) => body)).toEqual(['A draft from Claude is ready.']);
  shown[0]!.listeners.get('click')!();
  expect(openMainWindow).toHaveBeenCalledOnce();
});

it('says nothing while the window is in front, and does without a window', () => {
  const tell = arrivalNotice({ mainWindow, openMainWindow });
  inFront = true;
  tell();
  expect(shown).toEqual([]);
  inFront = null;
  tell();
  expect(shown).toHaveLength(1);
});

it('does not let a failure reach the one who brings the answer in', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  mac.show = () => { throw new Error('No.'); };
  expect(arrivalNotice({ mainWindow, openMainWindow })).not.toThrow();
  expect(logged).toHaveBeenCalledOnce();
});
