import type { BrowserWindow, Rectangle } from 'electron';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../../shared/types';
import type { SettingsStore } from '../settings';
import { bringForward, hideWindow, placeWindow, rememberBounds } from './main-window';

vi.mock('electron', () => ({ app: { isPackaged: true }, BrowserWindow: {}, protocol: {}, screen: {}, shell: {} }));

const laptop = { x: 0, y: 25, width: 1440, height: 800 };
const projector = { x: 1440, y: 0, width: 1920, height: 1080 };

describe('placeWindow', () => {
  it('puts the window back where it was, on any screen', () => {
    const onProjector = { x: 1600, y: 100, width: 1000, height: 700 };
    expect(placeWindow(onProjector, [laptop, projector])).toEqual(onProjector);
    const partlyOff = { x: -300, y: 200, width: 900, height: 700 };
    expect(placeWindow(partlyOff, [laptop])).toEqual(partlyOff);
  });

  it('keeps the size but not the position when that screen is gone', () => {
    expect(placeWindow({ x: 1600, y: 100, width: 1000, height: 700 }, [laptop])).toEqual({ width: 1000, height: 700 });
    // Only a sliver, or only the part below the title bar, cannot be dragged back.
    expect(placeWindow({ x: 1430, y: 100, width: 1000, height: 700 }, [laptop])).toEqual({ width: 1000, height: 700 });
    expect(placeWindow({ x: 100, y: -400, width: 1000, height: 700 }, [laptop])).toEqual({ width: 1000, height: 700 });
  });

  it('fits a window from a bigger screen, and is never below 800x600', () => {
    expect(placeWindow({ x: 1440, y: 0, width: 1920, height: 1080 }, [laptop])).toEqual({ width: 1440, height: 800 });
    expect(placeWindow({ x: 10, y: 30, width: 20, height: 20 }, [laptop])).toEqual({ x: 10, y: 30, width: 800, height: 600 });
    expect(placeWindow({ x: 9999, y: 30, width: 20, height: 20 }, [{ ...laptop, width: 640, height: 480 }])).toEqual({ width: 800, height: 600 });
  });
});

describe('rememberBounds', () => {
  const elsewhere = { x: -32000, y: -32000, width: 160, height: 28 };
  class FakeWindow extends EventEmitter {
    bounds: Rectangle = { x: 0, y: 0, width: 1200, height: 800 };
    minimized = false;
    fullScreen = false;
    getBounds = () => (this.minimized || this.fullScreen ? elsewhere : { ...this.bounds });
    getNormalBounds = () => ({ ...this.bounds });
    isMinimized = () => this.minimized;
    isFullScreen = () => this.fullScreen;
    moveTo(x: number) {
      this.bounds.x = x;
      this.emit('move');
    }
  }
  let win: FakeWindow;
  const update = vi.fn<(patch: Partial<Settings>) => void>();
  const savedX = () => update.mock.calls.map(([patch]) => patch.windowBounds!.x);

  beforeEach(() => {
    vi.useFakeTimers();
    update.mockReset();
    win = new FakeWindow();
    rememberBounds(win as unknown as BrowserWindow, { update } as unknown as SettingsStore);
  });
  afterEach(() => void vi.useRealTimers());

  it('writes once for a whole drag, and not at all if nothing moved', () => {
    win.emit('resize');
    vi.runAllTimers();
    for (const x of [1, 2, 3]) win.moveTo(x);
    expect(savedX()).toEqual([]);
    vi.runAllTimers();
    expect(savedX()).toEqual([3]);
  });

  it('writes at once when closed', () => {
    win.moveTo(5);
    win.emit('close');
    expect(savedX()).toEqual([5]);
    vi.runAllTimers();
    expect(savedX()).toEqual([5]);
  });

  it.each(['minimized', 'fullScreen'] as const)('keeps a move made just before it was %s, and not where it is then', (state) => {
    win.moveTo(5);
    win[state] = true;
    win.emit('resize');
    win.emit('close');
    expect(savedX()).toEqual([5]);
    vi.runAllTimers();
    expect(savedX()).toEqual([5]);
  });

  it('a settings file that cannot be written does no harm', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    update.mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    win.moveTo(5);
    win.emit('close');
    win.emit('close');
    expect(savedX()).toEqual([5, 5]);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});

describe('hideWindow', () => {
  class FakeWindow extends EventEmitter {
    visible = true;
    fullScreen = true;
    isFullScreen = () => this.fullScreen;
    setFullScreen = (on: boolean) => void (this.fullScreen = on);
    isMinimized = () => false;
    hide = () => void (this.visible = false);
    show = () => void (this.visible = true);
    focus = () => {};
  }
  const make = () => {
    const fake = new FakeWindow();
    return { fake, win: fake as unknown as BrowserWindow };
  };

  it('leaves full screen first, and hides after that', () => {
    const { fake, win } = make();
    hideWindow(win);
    expect([fake.fullScreen, fake.visible]).toEqual([false, true]);
    fake.emit('leave-full-screen');
    expect(fake.visible).toBe(false);
  });

  it('does not hide a window that was brought forward in the meantime', () => {
    const { fake, win } = make();
    hideWindow(win);
    bringForward(win);
    fake.emit('leave-full-screen');
    expect(fake.visible).toBe(true);
  });
});
