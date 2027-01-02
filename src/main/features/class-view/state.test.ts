import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { powerSaveBlocker, type BrowserWindow } from 'electron';
import { ClassTimer } from './timer';
import { fillScreen } from './screen';

vi.mock('electron', () => {
  const blocks = new Set<number>();
  let last = 0;
  return {
    app: { isPackaged: true },
    powerSaveBlocker: {
      start: vi.fn(() => {
        blocks.add(++last);
        return last;
      }),
      stop: vi.fn((id: number) => blocks.delete(id)),
      isStarted: (id: number) => blocks.has(id),
    },
  };
});

const START = new Date('2027-01-08T10:00:00Z');
const inMinutes = (n: number) => new Date(START.getTime() + n * 60_000).toISOString();
const awake = () => vi.mocked(powerSaveBlocker.start).mock.results.some(({ value }) => powerSaveBlocker.isStarted(value));

describe('the timer', () => {
  let timer: ClassTimer;
  const ended = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    vi.clearAllMocks();
    timer = new ClassTimer({ now: () => new Date() }, ended);
  });
  afterEach(() => {
    timer.set(null);
    vi.useRealTimers();
  });

  it('holds the lock and the display until its end, and lets both go by itself', () => {
    expect([timer.isRunning(), awake()]).toEqual([false, false]);
    timer.set(inMinutes(5));
    expect([timer.isRunning(), awake(), timer.endsAt()]).toEqual([true, true, inMinutes(5)]);
    expect(powerSaveBlocker.start).toHaveBeenCalledWith('prevent-display-sleep');
    vi.advanceTimersByTime(4 * 60_000);
    expect([timer.isRunning(), awake()]).toEqual([true, true]);
    vi.advanceTimersByTime(61_000);
    expect([timer.isRunning(), awake(), timer.endsAt()]).toEqual([false, false, null]);
  });

  it('is over at the first look after a sleep past its end, whatever the poll has seen', () => {
    timer.set(inMinutes(5));
    vi.setSystemTime(new Date(inMinutes(50)));
    expect(timer.isRunning()).toBe(false);
  });

  it('tells of its end once, and of no pause or stop', () => {
    timer.set(inMinutes(5));
    timer.set(null);
    vi.advanceTimersByTime(6 * 60_000);
    expect(ended).not.toHaveBeenCalled();
    timer.set(inMinutes(10));
    vi.advanceTimersByTime(5 * 60_000);
    expect(ended.mock.calls).toEqual([[inMinutes(10)]]);
  });

  it('lets go at a pause, and keeps one block only when it is set again', () => {
    timer.set(inMinutes(5));
    timer.set(inMinutes(10));
    expect(powerSaveBlocker.start).toHaveBeenCalledTimes(1);
    timer.set(null);
    expect([timer.isRunning(), awake()]).toEqual([false, false]);
  });

  it('refuses an end further than 90 minutes ahead, and holds nothing for one that has passed', () => {
    timer.set(inMinutes(90));
    expect(() => timer.set(inMinutes(91))).toThrow('The timer can run for up to 90 minutes.');
    expect(timer.endsAt()).toBe(inMinutes(90)); // as it was
    timer.set(inMinutes(-1));
    expect([timer.isRunning(), awake()]).toEqual([false, false]);
  });
});

describe('the whole screen', () => {
  const makeWindow = (full: boolean) => {
    const win = { isFullScreen: () => full, setFullScreen: vi.fn((on: boolean) => (full = on)) };
    return { win, screen: fillScreen(() => win as unknown as BrowserWindow), isFull: () => full };
  };

  it('is filled, and given back as it was', () => {
    const { screen, isFull } = makeWindow(false);
    screen.fill();
    expect(isFull()).toBe(true);
    screen.fill(); // as after an unlock
    screen.giveBack();
    expect(isFull()).toBe(false);
  });

  it('stays full if it was before, and is left alone where class view was not on', () => {
    const { win, screen, isFull } = makeWindow(true);
    screen.giveBack();
    expect(win.setFullScreen).not.toHaveBeenCalled();
    screen.fill();
    screen.giveBack();
    expect(isFull()).toBe(true);
  });

  it('is not filled again when she has left it herself', () => {
    const { win, screen, isFull } = makeWindow(false);
    screen.fill();
    win.setFullScreen(false);
    screen.fill();
    expect(isFull()).toBe(false);
  });
});
