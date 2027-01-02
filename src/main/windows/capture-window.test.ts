import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptureWindow, placeBox } from './capture-window';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { made } = vi.hoisted(() => ({ made: [] as any[] }));

vi.mock('electron', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class FakeWindow extends Emitter {
    visible = false;
    destroyed = false;
    loads = 0;
    hides = 0;
    webContents = Object.assign(new Emitter(), { setWindowOpenHandler() {} });
    constructor(readonly options: object) {
      super();
      made.push(this);
    }
    loadURL = () => {
      this.loads++;
      return Promise.resolve();
    };
    isVisible = () => this.visible;
    setBounds() {}
    show() {
      this.visible = true;
    }
    focus() {}
    hide() {
      this.hides++;
      this.emit('blur'); // on a Mac, while it still counts as shown
      this.visible = false;
      this.emit('hide');
    }
    destroy() {
      this.destroyed = true;
      this.visible = false;
      this.emit('closed');
    }
  }
  return {
    app: { isPackaged: true },
    BrowserWindow: FakeWindow,
    protocol: {},
    shell: {},
    screen: {
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
      getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }),
    },
  };
});

const is = { locked: false, quitting: false, mayClose: false };
let box: CaptureWindow;
const last = () => made.at(-1);
const settle = () => vi.advanceTimersByTime(1);

beforeEach(() => {
  vi.useFakeTimers();
  made.length = 0;
  Object.assign(is, { locked: false, quitting: false, mayClose: false });
  box = new CaptureWindow({ isLocked: () => is.locked, isQuitting: () => is.quitting, mayClose: () => is.mayClose });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('is made hidden and only once, and is shown, hidden and shown again', () => {
  box.make();
  box.make();
  expect([made.length, last().options.show, box.isShown()]).toEqual([1, false, false]);
  box.show();
  expect(box.isShown()).toBe(true);
  box.hide();
  expect(box.isShown()).toBe(false);
  box.show();
  expect([box.isShown(), made.length, last().loads]).toEqual([true, 1, 1]);
});

it('is made by the shortcut if that comes first', () => {
  box.show();
  expect([made.length, box.isShown()]).toEqual([1, true]);
});

it('hides once at a click elsewhere, and keeps its page', () => {
  box.show();
  last().emit('blur');
  expect([last().hides, last().loads, box.isShown()]).toEqual([1, 1, false]);
  last().emit('blur');
  expect(last().hides).toBe(1);
});

it('is hidden and not closed by ⌘W, until the app may go', () => {
  box.show();
  const event = { preventDefault: vi.fn() };
  last().emit('close', event);
  expect([event.preventDefault.mock.calls.length, box.isShown()]).toEqual([1, false]);
  is.mayClose = true;
  last().emit('close', event);
  expect(event.preventDefault).toHaveBeenCalledTimes(1);
});

describe('at a lock', () => {
  const lock = () => {
    is.locked = true;
    box.locked();
  };

  it('loads its page anew while shown', () => {
    box.show();
    lock();
    expect([made.length, last().loads, box.isShown()]).toEqual([1, 2, true]);
  });

  it('is made anew while hidden, and after it was closed while locked', () => {
    box.make();
    lock();
    expect([made.length, made[0].destroyed, box.isShown()]).toEqual([2, true, false]);
    box.show();
    box.hide(); // half a passcode may be in it
    settle();
    expect([made.length, made[1].destroyed]).toEqual([3, true]);
  });

  it('only hides when the app is about to go, and is not made then', () => {
    box.show();
    is.quitting = true;
    lock();
    expect([made.length, last().loads, box.isShown()]).toEqual([1, 1, false]);
    last().destroy();
    box.make();
    box.show();
    expect(made.length).toBe(1);
  });

  it('makes none if there was none', () => {
    lock();
    expect(made.length).toBe(0);
  });
});

describe('a page that ends', () => {
  const endings: [string, () => void][] = [
    ['render-process-gone', () => last().webContents.emit('render-process-gone', {}, { reason: 'crashed' })],
    ['did-fail-load', () => last().webContents.emit('did-fail-load', {}, -6, 'x', 'y', true)],
  ];

  it.each(endings)('is made again, shown if it was (%s)', (_name, end) => {
    box.make();
    end();
    settle();
    expect([made.length, made[0].destroyed, box.isShown()]).toEqual([2, true, false]);
    box.show();
    end();
    settle();
    expect([made.length, box.isShown()]).toEqual([3, true]);
  });

  it('is not made again without end, but the shortcut tries again', () => {
    box.make();
    for (let i = 0; i < 20; i++) {
      endings[0]![1]();
      settle();
    }
    const tries = made.length;
    expect(tries).toBeLessThan(6);
    box.show();
    expect([made.length, box.isShown()]).toEqual([tries + 1, true]);
    vi.advanceTimersByTime(120_000);
    endings[0]![1]();
    settle();
    expect(made.length).toBe(tries + 2);
  });

  it('is left alone for a load that was called off, a frame, an old window or a quit', () => {
    box.make();
    const { webContents } = last();
    (webContents as EventEmitter).emit('did-fail-load', {}, -3, 'x', 'y', true);
    (webContents as EventEmitter).emit('did-fail-load', {}, -6, 'x', 'y', false);
    settle();
    expect(made.length).toBe(1);
    is.quitting = true;
    endings[0]![1]();
    settle();
    expect(made.length).toBe(1);
  });
});

it('goes in the middle, a third of the way down, and fits a small screen', () => {
  const { width, height } = placeBox({ x: 0, y: 0, width: 1440, height: 900 });
  expect(placeBox({ x: 1440, y: 30, width: 1920, height: 1200 })).toEqual({ x: 1440 + (1920 - width) / 2, y: 430, width, height });
  const small = placeBox({ x: 0, y: 25, width: 400, height: 300 });
  expect(small.x).toBe(0);
  expect(small.y).toBeGreaterThanOrEqual(25);
  expect(small.y + small.height).toBeLessThanOrEqual(325);
});

