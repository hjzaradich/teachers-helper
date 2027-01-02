import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettingsStore } from '../../settings';
import { CaptureShortcut } from './shortcut';

const { keys } = vi.hoisted(() => ({
  keys: {
    held: new Map<string, () => void>(),
    takenByOthers: new Set<string>(),
    throws: false,
  },
}));
vi.mock('electron', () => ({
  globalShortcut: {
    register: (shortcut: string, press: () => void) => {
      if (keys.throws) throw new Error('not a shortcut');
      if (keys.takenByOthers.has(shortcut) || keys.held.has(shortcut)) return false;
      keys.held.set(shortcut, press);
      return true;
    },
    unregister: (shortcut: string) => void keys.held.delete(shortcut),
  },
}));

const OLD = 'Control+Alt+N';
const NEW = 'Control+Alt+J';
let saved: string;
let heldAtSave: string[];
const update = vi.fn();
const press = vi.fn();
const changed = vi.fn();

function make() {
  const settings = { get: () => ({ shortcut: saved }), update } as unknown as SettingsStore;
  const shortcut = new CaptureShortcut({ settings, press });
  shortcut.onChange(changed);
  return shortcut;
}
const started = () => {
  const shortcut = make();
  shortcut.start();
  return shortcut;
};
const held = () => [...keys.held.keys()];

beforeEach(() => {
  keys.held.clear();
  keys.takenByOthers.clear();
  keys.throws = false;
  saved = OLD;
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  update.mockImplementation((patch: { shortcut: string }) => {
    heldAtSave = held();
    saved = patch.shortcut;
  });
});

describe('at start-up', () => {
  it('takes the saved shortcut, and lets go of it at the end', () => {
    const shortcut = started();
    keys.held.get(OLD)!();
    expect(press).toHaveBeenCalledTimes(1);
    expect(shortcut.state()).toEqual({ shortcut: OLD, shortcutTaken: false });
    shortcut.stop();
    expect(held()).toEqual([]);
  });

  it.each(['taken', 'throws'])('says so if it cannot be had (%s)', (how) => {
    if (how === 'throws') keys.throws = true;
    else keys.takenByOthers.add(OLD);
    expect(started().state()).toEqual({ shortcut: OLD, shortcutTaken: true });
    expect(changed).toHaveBeenCalled();
  });

  it('never takes one from the settings that she could not have recorded', () => {
    for (const bad of ['N', 'Super+Q', 'nonsense']) {
      saved = bad;
      keys.held.clear();
      expect(started().state()).toEqual({ shortcut: OLD, shortcutTaken: false });
      expect(held()).toEqual([OLD]);
    }
  });
});

describe('a change', () => {
  it('takes the new one first, then saves it, then lets go of the old one', () => {
    const shortcut = started();
    expect(shortcut.change(NEW)).toBe(true);
    expect(heldAtSave).toEqual([OLD, NEW]);
    expect(held()).toEqual([NEW]);
    expect(saved).toBe(NEW);
    expect(shortcut.state()).toEqual({ shortcut: NEW, shortcutTaken: false });
  });

  it.each(['taken', 'throws'])('leaves the old one if the new one cannot be had (%s)', (how) => {
    const shortcut = started();
    if (how === 'throws') keys.throws = true;
    else keys.takenByOthers.add(NEW);
    expect(shortcut.change(NEW)).toBe(false);
    expect([held(), update.mock.calls.length, shortcut.state().shortcut]).toEqual([[OLD], 0, OLD]);
  });

  it('leaves the old one if the settings cannot be written', () => {
    const shortcut = started();
    update.mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(() => shortcut.change(NEW)).toThrow('Your settings could not be saved. Try again.');
    expect(held()).toEqual([OLD]);
    expect(shortcut.state().shortcut).toBe(OLD);
  });

  it('refuses in words what the Mac needs', () => {
    const shortcut = started();
    expect(() => shortcut.change('Super+Q')).toThrow('Your Mac or this app needs that one.');
    expect(held()).toEqual([OLD]);
  });

  it('ends being taken', () => {
    keys.takenByOthers.add(OLD);
    const shortcut = started();
    changed.mockClear();
    expect(shortcut.change(NEW)).toBe(true);
    expect(shortcut.state().shortcutTaken).toBe(false);
    expect(changed).toHaveBeenCalled();
  });
});

describe('while she records', () => {
  const asking = () => new EventEmitter() as unknown as BrowserWindow;

  it('the shortcut is let go, and comes back with the same one, a refusal or a failure', () => {
    const shortcut = started();
    keys.takenByOthers.add(NEW);
    for (const end of [
      () => expect(shortcut.change(OLD)).toBe(true),
      () => expect(shortcut.change(NEW)).toBe(false),
      () => expect(() => shortcut.change('Super+Q')).toThrow(),
      () => shortcut.resume(),
    ]) {
      shortcut.pause(asking());
      expect(held()).toEqual([]);
      end();
      expect(held()).toEqual([OLD]);
    }
  });

  it('a new one takes its place', () => {
    const shortcut = started();
    shortcut.pause(asking());
    expect(shortcut.change(NEW)).toBe(true);
    shortcut.resume();
    expect(held()).toEqual([NEW]);
  });

  it('it comes back when she leaves the window, which is then no longer listened to', () => {
    const shortcut = started();
    const win = asking();
    shortcut.pause(win);
    shortcut.pause(win);
    expect(win.listenerCount('blur')).toBe(1);
    win.emit('blur');
    expect(held()).toEqual([OLD]);
    expect(win.listenerCount('blur')).toBe(0);
  });

  it('it does not come back after the end', () => {
    const shortcut = started();
    const win = asking();
    shortcut.pause(win);
    shortcut.stop();
    win.emit('blur');
    shortcut.resume();
    expect(held()).toEqual([]);
  });
});
